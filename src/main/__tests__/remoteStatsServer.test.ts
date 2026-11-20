/**
 * RemoteStatsServer tests â€” Monitor 2 served over LAN.
 *
 * Covers HTML/shim serving, PIN authentication and throttling, command and
 * query forwarding, state/event broadcast, and port-conflict handling.
 */

import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import WebSocket from 'ws';
import {
  createRemoteStatsServer,
  prepareRemoteHtml,
  isValidRemotePin,
  generateRemotePin,
  type RemoteStatsServer,
} from '../remoteStatsServer';
import { DEFAULT_GAME_STATE, type GameState } from '../../shared/types';
import { REMOTE_PIN_DISABLED } from '../../shared/featureFlags';

let portCounter = 19700;
const nextPort = (): number => portCounter++;

let rendererDir: string;

beforeAll(() => {
  rendererDir = mkdtempSync(join(tmpdir(), 'remote-stats-'));
  mkdirSync(join(rendererDir, 'statsControl'));
  mkdirSync(join(rendererDir, 'assets'));
  writeFileSync(
    join(rendererDir, 'statsControl', 'index.html'),
    '<!DOCTYPE html><html><head><script type="module" src="../assets/app.js"></script>' +
      '<link rel="stylesheet" href="../assets/app.css"></head><body><div id="root"></div></body></html>',
  );
  writeFileSync(join(rendererDir, 'assets', 'app.js'), 'console.log("app")');
});

afterAll(() => {
  rmSync(rendererDir, { recursive: true, force: true });
});

type Msg = { type: string; [k: string]: any };

/** Open a socket and collect every message it receives. */
function openClient(port: number): Promise<{ ws: WebSocket; messages: Msg[]; next: (type: string) => Promise<Msg> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const messages: Msg[] = [];
    const waiters: Array<{ type: string; resolve: (m: Msg) => void }> = [];
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data)) as Msg;
      const i = waiters.findIndex((w) => w.type === msg.type);
      if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
      else messages.push(msg);
    });
    const next = (type: string): Promise<Msg> => {
      const i = messages.findIndex((m) => m.type === type);
      if (i >= 0) return Promise.resolve(messages.splice(i, 1)[0]);
      return new Promise<Msg>((res, rej) => {
        waiters.push({ type, resolve: res });
        setTimeout(() => rej(new Error(`timeout waiting for ${type}`)), 2000);
      });
    };
    ws.on('open', () => resolve({ ws, messages, next }));
    ws.on('error', reject);
  });
}

describe('RemoteStatsServer', () => {
  const servers: RemoteStatsServer[] = [];
  const sockets: WebSocket[] = [];

  function makeServer(opts: Parameters<typeof createRemoteStatsServer>[0] = {}): RemoteStatsServer {
    const s = createRemoteStatsServer({ rendererDir, pin: '123456', localIPv4Resolver: () => '192.168.50.1', ...opts });
    servers.push(s);
    return s;
  }

  async function authed(port: number, pin = '123456') {
    const c = await openClient(port);
    sockets.push(c.ws);
    c.ws.send(JSON.stringify({ type: 'auth', pin }));
    await c.next('auth-ok');
    return c;
  }

  afterEach(async () => {
    for (const ws of sockets) try { ws.close(); } catch { /* ignore */ }
    sockets.length = 0;
    for (const s of servers) await s.stop();
    servers.length = 0;
  });

  // â”€â”€ Helpers â”€â”€

  it('prepareRemoteHtml injects the shim first and rewrites asset paths', () => {
    const out = prepareRemoteHtml('<html><head><script type="module" src="../assets/a.js"></script></head></html>');
    expect(out).toContain('src="/assets/a.js"');
    expect(out).not.toContain('../assets/');
    expect(out.indexOf('/remote-shim.js')).toBeLessThan(out.indexOf('/assets/a.js'));
  });

  it('validates and generates PINs', () => {
    expect(isValidRemotePin('1234')).toBe(true);
    expect(isValidRemotePin('12345678')).toBe(true);
    expect(isValidRemotePin('123')).toBe(false);
    expect(isValidRemotePin('12a456')).toBe(false);
    expect(isValidRemotePin(generateRemotePin())).toBe(true);
  });

  // â”€â”€ Lifecycle / HTTP â”€â”€

  it('starts, reports status and stops', async () => {
    const port = nextPort();
    const server = makeServer();
    await server.start(port);
    expect(server.isRunning()).toBe(true);
    expect(server.getLocalUrl()).toBe(`http://192.168.50.1:${port}`);
    const status = await server.getStatus();
    expect(status).toMatchObject({ running: true, port, pin: '123456', clientCount: 0 });
    expect(status.qrCodeDataUri).toMatch(/^data:image\/png;base64,/);
    await server.stop();
    expect(server.isRunning()).toBe(false);
    expect(server.getLocalUrl()).toBeNull();
  });

  it('serves the Monitor 2 page with the shim, the shim itself and assets', async () => {
    const port = nextPort();
    await makeServer().start(port);

    const page = await fetch(`http://127.0.0.1:${port}/`);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('/remote-shim.js');
    expect(html).toContain('/assets/app.js');

    const shim = await fetch(`http://127.0.0.1:${port}/remote-shim.js`);
    expect(shim.headers.get('content-type')).toContain('javascript');
    expect(await shim.text()).toContain('window.electron');

    const asset = await fetch(`http://127.0.0.1:${port}/assets/app.js`);
    expect(asset.status).toBe(200);
  });

  it('returns 503 when the renderer has not been built', async () => {
    const port = nextPort();
    await makeServer({ rendererDir: join(rendererDir, 'missing') }).start(port);
    const page = await fetch(`http://127.0.0.1:${port}/`);
    expect(page.status).toBe(503);
  });

  it('rejects an invalid port and reports a port conflict', async () => {
    const server = makeServer();
    await expect(server.start(80)).rejects.toThrow(/Invalid port/);

    const port = nextPort();
    await makeServer().start(port);
    const onPortConflict = vi.fn();
    const second = makeServer({ onPortConflict });
    await expect(second.start(port)).rejects.toThrow(/REMOTE_STATS_PORT_CONFLICT/);
    expect(onPortConflict).toHaveBeenCalledWith(port);
    expect(second.isRunning()).toBe(false);
  });

  // â”€â”€ Auth â”€â”€

  it('accepts the right PIN and primes the client with the current state', async () => {
    const port = nextPort();
    const server = makeServer();
    server.onQuery(async () => DEFAULT_GAME_STATE());
    await server.start(port);

    const c = await authed(port);
    const state = await c.next('state');
    expect(state.state.home.score).toBe(DEFAULT_GAME_STATE().home.score);
    expect(server.getClientCount()).toBe(1);
  });

  // PIN checks are off in event mode (featureFlags.REMOTE_PIN_DISABLED)
  it.skipIf(REMOTE_PIN_DISABLED)('rejects a wrong PIN and never forwards its commands', async () => {
    const port = nextPort();
    const server = makeServer();
    const onCommand = vi.fn();
    server.onCommand(onCommand);
    await server.start(port);

    const c = await openClient(port);
    sockets.push(c.ws);
    c.ws.send(JSON.stringify({ type: 'auth', pin: '000000' }));
    const fail = await c.next('auth-fail');
    expect(fail.reason).toBe('wrong-pin');

    const c2 = await openClient(port);
    sockets.push(c2.ws);
    c2.ws.send(JSON.stringify({ type: 'command', command: { type: 'ADD_SCORE', team: 'home', points: 2 } }));
    await c2.next('auth-fail');
    expect(onCommand).not.toHaveBeenCalled();
    expect(server.getClientCount()).toBe(0);
  });

  it.skipIf(REMOTE_PIN_DISABLED)('locks out an address after repeated wrong PINs', async () => {
    const port = nextPort();
    await makeServer().start(port);
    let last: Msg | null = null;
    for (let i = 0; i < 5; i++) {
      const c = await openClient(port);
      sockets.push(c.ws);
      c.ws.send(JSON.stringify({ type: 'auth', pin: '999999' }));
      last = await c.next('auth-fail');
    }
    expect(last!.reason).toBe('locked');

    // Even the correct PIN is refused during the cooldown.
    const c = await openClient(port);
    sockets.push(c.ws);
    c.ws.send(JSON.stringify({ type: 'auth', pin: '123456' }));
    expect((await c.next('auth-fail')).reason).toBe('locked');
  });

  it('setPin changes the accepted PIN and validates the format', async () => {
    const port = nextPort();
    const server = makeServer();
    await server.start(port);
    expect(() => server.setPin('12')).toThrow();
    server.setPin('4321');
    expect(server.getPin()).toBe('4321');
    await authed(port, '4321');
  });

  // â”€â”€ Bridge â”€â”€

  it('forwards commands from an authenticated client', async () => {
    const port = nextPort();
    const server = makeServer();
    const onCommand = vi.fn();
    server.onCommand(onCommand);
    await server.start(port);

    const c = await authed(port);
    const command = { type: 'ADD_PLAYER_POINTS', team: 'home', playerId: 'p1', points: 2 };
    c.ws.send(JSON.stringify({ type: 'command', command }));
    await vi.waitFor(() => expect(onCommand).toHaveBeenCalledWith(command));
  });

  it('answers queries and reports query failures', async () => {
    const port = nextPort();
    const server = makeServer();
    server.onQuery(async (q) => {
      if (q.type === 'BOOM') throw new Error('nope');
      return { echoed: q.type };
    });
    await server.start(port);

    const c = await authed(port);
    c.ws.send(JSON.stringify({ type: 'query', id: 7, query: { type: 'CAN_UNDO' } }));
    const ok = await c.next('query-result');
    expect(ok).toMatchObject({ id: 7, result: { echoed: 'CAN_UNDO' } });

    c.ws.send(JSON.stringify({ type: 'query', id: 8, query: { type: 'BOOM' } }));
    const err = await c.next('query-error');
    expect(err).toMatchObject({ id: 8, error: 'nope' });
  });

  it('broadcasts state and events only to authenticated clients', async () => {
    const port = nextPort();
    const server = makeServer();
    await server.start(port);

    const good = await authed(port);
    const stranger = await openClient(port);
    sockets.push(stranger.ws);

    const base = DEFAULT_GAME_STATE();
    const state: GameState = { ...base, home: { ...base.home, score: 42 } };
    server.broadcastState(state);
    server.broadcastEvent({ type: 'PLAYER_FOULED_OUT', name: 'Juan' });

    expect((await good.next('state')).state.home.score).toBe(42);
    expect((await good.next('event')).event).toMatchObject({ type: 'PLAYER_FOULED_OUT', name: 'Juan' });

    await new Promise((r) => setTimeout(r, 100));
    expect(stranger.messages).toHaveLength(0);
  });
});
