/**
 * RemoteStatsServer — "Monitor 2 over LAN"
 *
 * Serves the built Stats Control (Monitor 2) renderer to a plain browser on
 * another PC in the same network, and bridges that browser to the main process
 * over a WebSocket so a second operator can record player stats while the main
 * operator keeps running the scoreboard on the server PC.
 *
 * How it works:
 *  - GET /            → the built `statsControl/index.html`, with a small shim
 *                       script injected into <head>. The shim defines
 *                       `window.electron.ipcRenderer` on top of a WebSocket, so
 *                       the unchanged Monitor 2 React bundle runs in a browser.
 *  - GET /assets/*    → the built renderer assets (JS, CSS, fonts, images).
 *  - WS  /ws          → first message must be `{ type: 'auth', pin }`. After a
 *                       successful PIN check the client receives the current
 *                       GameState and every subsequent broadcast, and may send
 *                       `{ type: 'command', command }` and
 *                       `{ type: 'query', id, query }` messages.
 *
 * The IpcRouter wires `onCommand` / `onQuery` into the same handlers the local
 * Monitor 2 window uses, so RBAC, audit and buzzer logic are shared.
 *
 * This module deliberately imports nothing from `electron` so it can be unit
 * tested under plain Node.
 */

import { createServer, type Server as HttpServer } from 'http';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { randomInt, timingSafeEqual } from 'crypto';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocketServer, WebSocket } from 'ws';
import type { GameState, CommandType, RemoteStatsStatus } from '../shared/types';
import { getLocalIPv4, listLocalIPv4s } from './mobileViewerServer';
import { REMOTE_PIN_DISABLED } from '../shared/featureFlags';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const DEFAULT_REMOTE_STATS_PORT = 8082;
export const REMOTE_STATS_PIN_LENGTH = 6;

/** Wrong-PIN throttle: this many failures from one IP → cooldown. */
/**
 * Commands a Remote Monitor 2 browser (LAN phone) may send. Derived from what
 * StatsControlApp.tsx dispatches (stat pad: points, stats, fouls, corrections).
 * Everything else (RESET_GAME, NEW_GAME, SET_TEAM_CONFIG, LOAD_PRESET, ...) needs the scoreboard PC.
 */
export const REMOTE_STATS_ALLOWED_COMMANDS: ReadonlySet<string> = new Set([
  'ADD_PLAYER_POINTS',
  'ADD_PLAYER_STAT',
  'UPDATE_PLAYER_STAT',
  'CREDIT_PLAYER_POINTS',
  'ADD_PLAYER_FOUL',
  'SUBTRACT_PLAYER_FOUL',
  'SUBTRACT_SCORE',
  'SUBTRACT_VB_POINT',
]);

/** Max accepted WebSocket frame (bytes). Remote commands are tiny JSON. */
export const WS_MAX_PAYLOAD = 64 * 1024;

/** Constant-time PIN comparison. */
export function pinsMatch(a: unknown, b: string): boolean {
  if (typeof a !== 'string') return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

const PIN_MAX_FAILURES = 5;
const PIN_COOLDOWN_MS = 30_000;

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

export type RemoteCommandHandler = (command: CommandType) => void;
export type RemoteQueryHandler = (query: { type: string; [k: string]: unknown }) => Promise<unknown>;

export interface RemoteStatsServer {
  start(port: number): Promise<void>;
  stop(): Promise<void>;
  isRunning(): boolean;
  getPort(): number;
  /** http://<lan-ipv4>:<port> while running, else null. */
  getLocalUrl(): string | null;
  getPin(): string;
  /** Replace the PIN. Already-authenticated clients stay connected. */
  setPin(pin: string): void;
  getClientCount(): number;
  getStatus(): Promise<RemoteStatsStatus>;
  /** Push a GameState to every authenticated client. */
  broadcastState(state: GameState): void;
  /** Push a SCOREBOARD_EVENT payload to every authenticated client. */
  broadcastEvent(event: { type: string; [k: string]: unknown }): void;
  /** Register the handler that receives commands from remote clients. */
  onCommand(handler: RemoteCommandHandler): void;
  /** Register the handler that answers queries from remote clients. */
  onQuery(handler: RemoteQueryHandler): void;
}

export interface RemoteStatsServerOptions {
  /** Directory holding the built renderer (`<dir>/statsControl/index.html`, `<dir>/assets`). */
  rendererDir?: string;
  /** Initial PIN; a random 6-digit PIN is generated when omitted. */
  pin?: string;
  onPortConflict?: (port: number) => void;
  /** Injectable for tests. */
  localIPv4Resolver?: () => string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function isValidRemotePort(port: number): boolean {
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}

/** PIN: 4–8 digits. */
export function isValidRemotePin(pin: string): boolean {
  return /^\d{4,8}$/.test(pin);
}

export function generateRemotePin(): string {
  let pin = '';
  for (let i = 0; i < REMOTE_STATS_PIN_LENGTH; i++) pin += String(randomInt(0, 10));
  return pin;
}

/**
 * Prepare the built Monitor 2 HTML for a browser on another machine:
 *  - inject the shim <script> as the first thing in <head> so it runs before the
 *    deferred module bundle;
 *  - rewrite the `../assets/` paths the multi-page Vite build emits so they
 *    resolve from `/`.
 */
export function prepareRemoteHtml(html: string): string {
  const withAssets = html.replace(/(["'(])\.\.\/assets\//g, '$1/assets/');
  const shimTag = '<script src="/remote-shim.js"></script>';
  if (/<head[^>]*>/i.test(withAssets)) {
    return withAssets.replace(/<head[^>]*>/i, (m) => `${m}\n    ${shimTag}`);
  }
  return `${shimTag}\n${withAssets}`;
}

function defaultRendererDir(): string {
  // out/main/index.js → out/renderer
  return join(__dirname, '../renderer');
}

// ---------------------------------------------------------------------------
// Browser shim — replaces the Electron preload for remote clients
// ---------------------------------------------------------------------------

export const REMOTE_SHIM_JS = String.raw`
(function () {
  'use strict';
  var STATE = 'scoreboard:state';
  var EVENT = 'scoreboard:event';
  var COMMAND = 'scoreboard:command';
  var QUERY = 'scoreboard:query';
  var PIN_KEY = 'liga-remote-monitor2-pin';

  var listeners = {};
  var pending = {};
  var nextId = 1;
  var ws = null;
  var authed = false;
  var reconnectDelay = 1000;
  var sendQueue = [];

  // ── Overlay (PIN prompt / connection status) ──
  var overlay = document.createElement('div');
  overlay.id = 'remote-m2-overlay';
  // top/right/bottom/left instead of "inset" so older mobile Safari (< 14.5) lays it out too.
  overlay.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:99999;display:flex;align-items:center;justify-content:center;' +
    'padding:16px;box-sizing:border-box;background:rgba(10,12,30,0.92);color:#fff;font:16px/1.4 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;';
  var card = document.createElement('div');
  card.style.cssText = 'background:#1a1a2e;border:1px solid #3a3a5e;border-radius:14px;padding:24px 20px;width:100%;' +
    'max-width:360px;box-sizing:border-box;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,0.6);';
  overlay.appendChild(card);

  function mountOverlay() {
    if (!overlay.parentNode && document.body) document.body.appendChild(overlay);
  }
  function hideOverlay() {
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }
  function showMessage(title, sub) {
    card.innerHTML = '';
    var h = document.createElement('div');
    h.style.cssText = 'font-size:20px;font-weight:700;margin-bottom:8px;';
    h.textContent = title;
    card.appendChild(h);
    if (sub) {
      var p = document.createElement('div');
      p.style.cssText = 'opacity:0.75;font-size:14px;';
      p.textContent = sub;
      card.appendChild(p);
    }
    mountOverlay();
  }
  function showPinPrompt(errorText) {
    card.innerHTML = '';
    var h = document.createElement('div');
    h.style.cssText = 'font-size:20px;font-weight:700;margin-bottom:4px;';
    h.textContent = 'Remote Monitor 2';
    var p = document.createElement('div');
    p.style.cssText = 'opacity:0.75;font-size:14px;margin-bottom:18px;';
    p.textContent = 'Enter the PIN shown in the scoreboard Settings.';
    var input = document.createElement('input');
    input.type = 'password';
    input.inputMode = 'numeric';
    input.setAttribute('pattern', '[0-9]*'); // iOS: show the number pad
    input.autocomplete = 'off';
    input.maxLength = 8;
    input.placeholder = 'PIN';
    input.style.cssText = 'width:100%;box-sizing:border-box;font-size:26px;letter-spacing:8px;text-align:center;padding:10px;' +
      'border-radius:10px;border:1px solid #4a4a7e;background:#0f0f22;color:#fff;outline:none;';
    var btn = document.createElement('button');
    btn.textContent = 'Connect';
    btn.style.cssText = 'margin-top:14px;width:100%;padding:12px;font-size:16px;font-weight:700;border:0;border-radius:10px;' +
      'background:#4f7cff;color:#fff;cursor:pointer;';
    var err = document.createElement('div');
    err.style.cssText = 'color:#ff6b6b;font-size:13px;min-height:18px;margin-top:10px;';
    err.textContent = errorText || '';
    function submit() {
      var pin = input.value.trim();
      if (!pin) return;
      try { localStorage.setItem(PIN_KEY, pin); } catch (e) {}
      showMessage('Connecting…');
      connect();
    }
    btn.onclick = submit;
    input.onkeydown = function (e) { if (e.key === 'Enter') submit(); };
    card.appendChild(h); card.appendChild(p); card.appendChild(input); card.appendChild(btn); card.appendChild(err);
    mountOverlay();
    setTimeout(function () { input.focus(); }, 0);
  }

  // Event mode: the server accepts any PIN, so never show the prompt.
  var PIN_DISABLED = window.__REMOTE_PIN_DISABLED__ === true;

  function getPin() {
    if (PIN_DISABLED) return 'open';
    try { return localStorage.getItem(PIN_KEY) || ''; } catch (e) { return ''; }
  }
  function clearPin() {
    try { localStorage.removeItem(PIN_KEY); } catch (e) {}
  }

  function emit(channel, payload) {
    var list = listeners[channel];
    if (!list) return;
    list.slice().forEach(function (fn) {
      try { fn(payload); } catch (e) { console.error('[RemoteM2] listener error', e); }
    });
  }

  function rawSend(obj) {
    if (ws && ws.readyState === 1 && authed) {
      ws.send(JSON.stringify(obj));
    } else {
      sendQueue.push(obj);
      if (sendQueue.length > 200) sendQueue.shift();
    }
  }
  function flushQueue() {
    var q = sendQueue; sendQueue = [];
    q.forEach(function (o) { ws.send(JSON.stringify(o)); });
  }

  function connect() {
    var pin = getPin();
    if (!pin) { showPinPrompt(''); return; }
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;

    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + location.host + '/ws');
    authed = false;

    ws.onopen = function () {
      ws.send(JSON.stringify({ type: 'auth', pin: pin }));
    };
    ws.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || !msg.type) return;
      switch (msg.type) {
        case 'auth-ok':
          authed = true;
          reconnectDelay = 1000;
          hideOverlay();
          flushQueue();
          break;
        case 'auth-fail':
          authed = false;
          clearPin();
          try { ws.close(); } catch (e) {}
          showPinPrompt(msg.reason === 'locked' ? 'Too many wrong attempts. Wait 30 seconds.' : 'Wrong PIN. Try again.');
          break;
        case 'state':
          emit(STATE, msg.state);
          break;
        case 'event':
          emit(EVENT, msg.event);
          break;
        case 'query-result':
        case 'query-error': {
          var p = pending[msg.id];
          if (!p) break;
          delete pending[msg.id];
          if (msg.type === 'query-result') p.resolve(msg.result);
          else p.reject(new Error(msg.error || 'Query failed'));
          break;
        }
      }
    };
    ws.onclose = function () {
      var wasAuthed = authed;
      authed = false;
      ws = null;
      // Queries sent before login are still queued and will be flushed after
      // auth, so only fail the ones that were really in flight.
      if (wasAuthed) {
        Object.keys(pending).forEach(function (id) {
          pending[id].reject(new Error('Disconnected'));
          delete pending[id];
        });
      }
      if (getPin()) {
        showMessage(wasAuthed ? 'Connection lost' : 'Scoreboard offline', 'Reconnecting to the scoreboard PC…');
        setTimeout(connect, reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, 8000);
      }
    };
    ws.onerror = function () { /* onclose follows */ };
  }

  var ipcRenderer = {
    send: function (channel, payload) {
      if (channel === COMMAND) rawSend({ type: 'command', command: payload });
      else if (channel === EVENT) rawSend({ type: 'event', event: payload });
    },
    on: function (channel, listener) {
      (listeners[channel] = listeners[channel] || []).push(listener);
      return function () { ipcRenderer.removeListener(channel, listener); };
    },
    removeListener: function (channel, listener) {
      var list = listeners[channel];
      if (!list) return;
      var i = list.indexOf(listener);
      if (i >= 0) list.splice(i, 1);
    },
    removeAllListeners: function () { /* guarded, same as the preload */ },
    invoke: function (channel, payload) {
      if (channel !== QUERY) return Promise.reject(new Error('Channel not available remotely: ' + channel));
      return new Promise(function (resolve, reject) {
        var id = nextId++;
        pending[id] = { resolve: resolve, reject: reject };
        rawSend({ type: 'query', id: id, query: payload });
        setTimeout(function () {
          if (pending[id]) { delete pending[id]; reject(new Error('Query timed out')); }
        }, 15000);
      });
    }
  };

  window.electron = {
    ipcRenderer: ipcRenderer,
    openExternal: function (url) { try { window.open(url, '_blank', 'noopener'); } catch (e) {} return Promise.resolve(); }
  };
  window.__REMOTE_MONITOR2__ = true;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { showMessage('Connecting…'); connect(); });
  } else {
    showMessage('Connecting…');
    connect();
  }
})();
`;

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

interface ClientInfo {
  authed: boolean;
  ip: string;
}

export function createRemoteStatsServer(options: RemoteStatsServerOptions = {}): RemoteStatsServer {
  const rendererDir = options.rendererDir ?? defaultRendererDir();
  const resolveIPv4 = options.localIPv4Resolver ?? getLocalIPv4;
  const onPortConflict = options.onPortConflict;

  let pin = options.pin && isValidRemotePin(options.pin) ? options.pin : generateRemotePin();
  let httpServer: HttpServer | null = null;
  let wss: WebSocketServer | null = null;
  let running = false;
  let currentPort = 0;
  const clients = new Map<WebSocket, ClientInfo>();
  const pinFailures = new Map<string, { failures: number; blockedUntil: number }>();

  let commandHandler: RemoteCommandHandler | null = null;
  let queryHandler: RemoteQueryHandler | null = null;
  let lastState: GameState | null = null;

  // ── HTML ──
  const indexPath = join(rendererDir, 'statsControl', 'index.html');
  let cachedHtml: string | null = null;
  function loadHtml(): string | null {
    if (cachedHtml) return cachedHtml;
    if (!existsSync(indexPath)) return null;
    try {
      cachedHtml = prepareRemoteHtml(readFileSync(indexPath, 'utf8'));
      return cachedHtml;
    } catch {
      return null;
    }
  }

  // ── PIN throttle ──
  function isBlocked(ip: string): boolean {
    const rec = pinFailures.get(ip);
    if (!rec) return false;
    if (Date.now() >= rec.blockedUntil && rec.failures >= PIN_MAX_FAILURES) {
      pinFailures.delete(ip);
      return false;
    }
    return rec.failures >= PIN_MAX_FAILURES && Date.now() < rec.blockedUntil;
  }
  function pruneFailures(): void {
    const now = Date.now();
    for (const [k, v] of pinFailures) {
      if (v.failures >= PIN_MAX_FAILURES && now >= v.blockedUntil) pinFailures.delete(k);
    }
    // Hard cap so a spoofing client cannot grow the map without bound.
    while (pinFailures.size > 1000) {
      const first = pinFailures.keys().next().value;
      if (first === undefined) break;
      pinFailures.delete(first);
    }
  }
  function recordFailure(ip: string): void {
    pruneFailures();
    const rec = pinFailures.get(ip) ?? { failures: 0, blockedUntil: 0 };
    rec.failures += 1;
    if (rec.failures >= PIN_MAX_FAILURES) rec.blockedUntil = Date.now() + PIN_COOLDOWN_MS;
    pinFailures.set(ip, rec);
  }
  function clearFailures(ip: string): void {
    pinFailures.delete(ip);
  }

  function safeSend(client: WebSocket, payload: unknown): void {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(JSON.stringify(payload));
      } catch {
        /* ignore */
      }
    }
  }

  function broadcastRaw(payload: unknown): void {
    if (!wss) return;
    const text = JSON.stringify(payload);
    for (const [client, info] of clients) {
      if (info.authed && client.readyState === WebSocket.OPEN) {
        try {
          client.send(text);
        } catch {
          /* ignore */
        }
      }
    }
  }

  async function handleClientMessage(client: WebSocket, info: ClientInfo, raw: unknown): Promise<void> {
    let msg: any;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    if (!info.authed) {
      if (msg.type !== 'auth') {
        safeSend(client, { type: 'auth-fail', reason: 'unauthenticated' });
        client.close();
        return;
      }
      if (isBlocked(info.ip)) {
        safeSend(client, { type: 'auth-fail', reason: 'locked' });
        client.close();
        return;
      }
      // Event mode (featureFlags.REMOTE_PIN_DISABLED): every browser on the LAN is let in.
      if (REMOTE_PIN_DISABLED || pinsMatch(msg.pin, pin)) {
        info.authed = true;
        clearFailures(info.ip);
        safeSend(client, { type: 'auth-ok' });
        // Prime the page with the latest state so it renders immediately.
        let state = lastState;
        if (!state && queryHandler) {
          try {
            state = (await queryHandler({ type: 'GET_STATE' })) as GameState;
          } catch {
            state = null;
          }
        }
        if (state) safeSend(client, { type: 'state', state });
      } else {
        recordFailure(info.ip);
        safeSend(client, { type: 'auth-fail', reason: isBlocked(info.ip) ? 'locked' : 'wrong-pin' });
        client.close();
      }
      return;
    }

    switch (msg.type) {
      case 'command': {
        if (commandHandler && msg.command && typeof msg.command.type === 'string') {
          if (!REMOTE_STATS_ALLOWED_COMMANDS.has(msg.command.type)) {
            console.warn('[RemoteStats] rejected non-allowlisted command from', info.ip, ':', msg.command.type);
            break;
          }
          try {
            commandHandler(msg.command as CommandType);
          } catch (err) {
            console.warn('[RemoteStats] command handler error:', (err as Error).message);
          }
        }
        break;
      }
      case 'query': {
        const id = msg.id;
        if (!queryHandler || !msg.query || typeof msg.query.type !== 'string') {
          safeSend(client, { type: 'query-error', id, error: 'Query not available.' });
          break;
        }
        try {
          const result = await queryHandler(msg.query);
          safeSend(client, { type: 'query-result', id, result });
        } catch (err) {
          safeSend(client, { type: 'query-error', id, error: (err as Error).message });
        }
        break;
      }
      case 'event': {
        // Remote pages may forward UI-only events (e.g. REPLAY_TRIGGER); ignored for now.
        break;
      }
      default:
        break;
    }
  }

  // ── Lifecycle ──

  async function start(port: number): Promise<void> {
    if (running) await stop();
    if (!isValidRemotePort(port)) {
      throw new Error(`Invalid port: ${port}. Must be in range 1024–65535.`);
    }

    const app = express();
    app.disable('x-powered-by');

    app.get('/remote-shim.js', (_req, res) => {
      // The flag line runs before the shim so it can skip the PIN prompt.
      const flag = REMOTE_PIN_DISABLED ? 'window.__REMOTE_PIN_DISABLED__ = true;\n' : '';
      res.type('application/javascript').set('Cache-Control', 'no-store').send(flag + REMOTE_SHIM_JS);
    });

    app.use('/assets', express.static(join(rendererDir, 'assets'), { maxAge: '1h' }));

    app.get('/health', (_req, res) => {
      res.json({ ok: true, clients: getClientCount() });
    });

    app.get(/.*/, (_req, res) => {
      const html = loadHtml();
      if (!html) {
        res
          .status(503)
          .type('text/plain')
          .send('Monitor 2 page not built yet. Run "npm run build" on the scoreboard PC and restart the app.');
        return;
      }
      res.type('html').set('Cache-Control', 'no-store').send(html);
    });

    const server = createServer(app);
    httpServer = server;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      server.on('error', (err: NodeJS.ErrnoException) => {
        if (settled) return;
        settled = true;
        httpServer = null;
        running = false;
        currentPort = 0;
        try {
          server.close();
        } catch {
          /* ignore */
        }
        if (err.code === 'EADDRINUSE') {
          if (onPortConflict) onPortConflict(port);
          reject(new Error(`REMOTE_STATS_PORT_CONFLICT: Port ${port} is already in use.`));
        } else {
          reject(err);
        }
      });
      server.listen(port, () => {
        if (settled) return;
        settled = true;
        wss = new WebSocketServer({ server, path: '/ws', maxPayload: WS_MAX_PAYLOAD });
        wss.on('connection', (client: WebSocket, req) => {
          const ip = (req.socket.remoteAddress ?? 'unknown').replace(/^::ffff:/, '');
          const info: ClientInfo = { authed: false, ip };
          clients.set(client, info);
          client.on('message', (data) => {
            void handleClientMessage(client, info, data);
          });
          client.on('close', () => {
            clients.delete(client);
          });
          client.on('error', () => {
            clients.delete(client);
          });
        });
        running = true;
        currentPort = port;
        resolve();
      });
    });
  }

  async function stop(): Promise<void> {
    if (!running && !httpServer) {
      currentPort = 0;
      return;
    }
    for (const client of clients.keys()) {
      try {
        client.close();
      } catch {
        /* ignore */
      }
    }
    clients.clear();
    if (wss) {
      await new Promise<void>((resolve) => {
        wss!.close(() => resolve());
      });
      wss = null;
    }
    if (httpServer) {
      const srv = httpServer;
      httpServer = null;
      await new Promise<void>((resolve) => {
        srv.close(() => resolve());
        // Force-close keep-alive sockets so close() does not hang.
        srv.closeAllConnections?.();
      });
    }
    running = false;
    currentPort = 0;
  }

  function isRunning(): boolean {
    return running;
  }
  function getPort(): number {
    return currentPort;
  }
  function getLocalUrl(): string | null {
    if (!running) return null;
    return `http://${resolveIPv4()}:${currentPort}`;
  }
  function getPin(): string {
    return pin;
  }
  function setPin(next: string): void {
    if (!isValidRemotePin(next)) throw new Error('PIN must be 4 to 8 digits.');
    pin = next;
    pinFailures.clear();
  }
  function getClientCount(): number {
    let n = 0;
    for (const info of clients.values()) if (info.authed) n++;
    return n;
  }
  async function getStatus(): Promise<RemoteStatsStatus> {
    const localUrl = getLocalUrl();
    let qrCodeDataUri: string | null = null;
    if (localUrl) {
      try {
        qrCodeDataUri = await QRCode.toDataURL(localUrl, { margin: 1, width: 256 });
      } catch {
        qrCodeDataUri = null;
      }
    }
    // Other LAN addresses (only for the real resolver; tests inject a fixed one)
    const otherUrls = running && !options.localIPv4Resolver
      ? listLocalIPv4s().map(a => `http://${a.address}:${currentPort}`).filter(u => u !== localUrl)
      : [];
    return { running, port: currentPort, localUrl, pin, qrCodeDataUri, clientCount: getClientCount(), otherUrls };
  }

  function broadcastState(state: GameState): void {
    lastState = state;
    broadcastRaw({ type: 'state', state });
  }
  function broadcastEvent(event: { type: string; [k: string]: unknown }): void {
    broadcastRaw({ type: 'event', event });
  }
  function onCommand(handler: RemoteCommandHandler): void {
    commandHandler = handler;
  }
  function onQuery(handler: RemoteQueryHandler): void {
    queryHandler = handler;
  }

  return {
    start,
    stop,
    isRunning,
    getPort,
    getLocalUrl,
    getPin,
    setPin,
    getClientCount,
    getStatus,
    broadcastState,
    broadcastEvent,
    onCommand,
    onQuery,
  };
}
