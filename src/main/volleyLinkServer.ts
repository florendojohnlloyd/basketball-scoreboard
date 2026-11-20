/**
 * volleyLinkServer — 2-player volleyball over the LAN / Wi-Fi (login-screen mini game).
 *
 * The PC that presses "2 PLAYERS" becomes the HOST. This server then:
 *  - serves the volleyball page to phones / tablets:  GET /  → out/renderer/volleyGuest/index.html
 *  - relays game messages over WebSocket  /ws  between exactly one host (this PC's own
 *    login screen, connecting from 127.0.0.1) and one guest (a phone, or the app on
 *    another PC). The host runs the game; the guest only sends its hits.
 *  - answers "find game" broadcasts from other PCs running the app (UDP DISCOVERY_PORT),
 *    so they can list and join this host without typing an IP.
 *
 * Renderer access is through the IPC channel VOLLEY_LINK_CHANNEL (see registerVolleyLinkIpc):
 *   { type: 'start' } → { success, url, qr, port }   start hosting (idempotent)
 *   { type: 'stop' }  → { success }                   stop hosting
 *   { type: 'discover' } → { hosts: [{ name, ip, port }] }   look for hosts on the network
 *
 * It is only open while a game is being hosted; nothing listens otherwise.
 */
import { createServer, type Server as HttpServer } from 'http'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { hostname } from 'os'
import { createSocket, type Socket } from 'dgram'
import express from 'express'
import QRCode from 'qrcode'
import { WebSocketServer, WebSocket } from 'ws'
import { getLocalIPv4 } from './mobileViewerServer'

export const VOLLEY_LINK_CHANNEL = 'volley:link'
export const VOLLEY_GAME_PORT = 5191
export const VOLLEY_DISCOVERY_PORT = 5192
const DISCOVER_MAGIC = 'FE-VOLLEY-DISCOVER-1'
const ANNOUNCE_MAGIC = 'FE-VOLLEY-HOST-1'

export interface VolleyHostInfo { name: string; ip: string; port: number }

export interface VolleyLinkServer {
  start(): Promise<{ url: string; qr: string | null; port: number }>
  stop(): Promise<void>
  isRunning(): boolean
  discover(timeoutMs?: number): Promise<VolleyHostInfo[]>
}

type Role = 'host' | 'guest'

/** Rewrite the multi-page Vite build's `../assets/` paths so they resolve from `/`. */
export function prepareVolleyHtml(html: string): string {
  return html.replace(/(["'(])\.\.\/assets\//g, '$1/assets/')
}

export function isLoopback(ip: string): boolean {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
}

export function createVolleyLinkServer(opts: { rendererDir?: string; port?: number } = {}): VolleyLinkServer {
  const rendererDir = opts.rendererDir ?? join(__dirname, '../renderer')
  const port = opts.port ?? VOLLEY_GAME_PORT
  let http: HttpServer | null = null
  let wss: WebSocketServer | null = null
  let udp: Socket | null = null
  let host: WebSocket | null = null
  let guest: WebSocket | null = null

  const send = (ws: WebSocket | null, msg: unknown): void => {
    if (ws && ws.readyState === WebSocket.OPEN) { try { ws.send(JSON.stringify(msg)) } catch { /* ignore */ } }
  }

  function onConnection(ws: WebSocket, ip: string): void {
    let role: Role | null = null
    ws.on('message', raw => {
      let msg: { type?: string; role?: Role; name?: string; data?: unknown }
      try { msg = JSON.parse(String(raw)) } catch { return }
      if (!msg || typeof msg.type !== 'string') return
      if (!role) {
        if (msg.type !== 'hello') return
        if (msg.role === 'host') {
          // only this PC's own login screen may host
          if (!isLoopback(ip)) { send(ws, { type: 'refused', reason: 'not-local' }); ws.close(); return }
          if (host && host !== ws) { try { host.close() } catch { /* ignore */ } }
          host = ws; role = 'host'
          send(ws, { type: 'welcome', role, peer: !!guest })
        } else {
          if (guest && guest.readyState === WebSocket.OPEN) { send(ws, { type: 'refused', reason: 'full' }); ws.close(); return }
          guest = ws; role = 'guest'
          send(ws, { type: 'welcome', role, peer: !!host })
          send(host, { type: 'peer', present: true, name: String(msg.name ?? 'Player 2').slice(0, 24) })
        }
        return
      }
      // relay game messages to the other side
      if (msg.type === 'game') send(role === 'host' ? guest : host, { type: 'game', data: msg.data })
    })
    const gone = (): void => {
      if (role === 'host' && host === ws) { host = null; send(guest, { type: 'peer', present: false }) }
      if (role === 'guest' && guest === ws) { guest = null; send(host, { type: 'peer', present: false }) }
    }
    ws.on('close', gone)
    ws.on('error', gone)
  }

  function loadHtml(): string | null {
    const p = join(rendererDir, 'volleyGuest', 'index.html')
    if (!existsSync(p)) return null
    try { return prepareVolleyHtml(readFileSync(p, 'utf8')) } catch { return null }
  }

  async function start(): Promise<{ url: string; qr: string | null; port: number }> {
    const url = `http://${getLocalIPv4()}:${port}`
    if (!http) {
      const app = express()
      app.use('/assets', express.static(join(rendererDir, 'assets'), { maxAge: '1h' }))
      app.get(/.*/, (_req, res) => {
        const html = loadHtml()
        if (!html) { res.status(503).type('text/plain').send('Volleyball page not built yet. Run "npm run build" and restart the app.'); return }
        res.type('html').set('Cache-Control', 'no-store').send(html)
      })
      const server = createServer(app)
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, () => { server.off('error', reject); resolve() })
      })
      http = server
      wss = new WebSocketServer({ server, path: '/ws' })
      wss.on('connection', (ws, req) => onConnection(ws, req.socket.remoteAddress ?? ''))
      // answer "find game" from other PCs
      try {
        const sock = createSocket({ type: 'udp4', reuseAddr: true })
        sock.on('message', (buf, rinfo) => {
          if (buf.toString() !== DISCOVER_MAGIC) return
          const reply = Buffer.from(JSON.stringify({ magic: ANNOUNCE_MAGIC, name: hostname(), port }))
          sock.send(reply, rinfo.port, rinfo.address)
        })
        sock.on('error', () => { try { sock.close() } catch { /* ignore */ } udp = null })
        sock.bind(VOLLEY_DISCOVERY_PORT)
        udp = sock
      } catch { udp = null }
    }
    let qr: string | null = null
    try { qr = await QRCode.toDataURL(url, { margin: 1, width: 240 }) } catch { qr = null }
    return { url, qr, port }
  }

  async function stop(): Promise<void> {
    for (const ws of [host, guest]) { try { ws?.close() } catch { /* ignore */ } }
    host = null; guest = null
    try { udp?.close() } catch { /* ignore */ }
    udp = null
    if (wss) { try { wss.close() } catch { /* ignore */ } wss = null }
    if (http) { const s = http; http = null; await new Promise<void>(r => s.close(() => r())) }
  }

  /** Broadcast "find game" and collect the hosts that answer. */
  function discover(timeoutMs = 1500): Promise<VolleyHostInfo[]> {
    return new Promise(resolve => {
      const found = new Map<string, VolleyHostInfo>()
      let sock: Socket
      try { sock = createSocket({ type: 'udp4', reuseAddr: true }) } catch { resolve([]); return }
      const done = (): void => { try { sock.close() } catch { /* ignore */ } resolve([...found.values()]) }
      sock.on('error', done)
      sock.on('message', (buf, rinfo) => {
        try {
          const m = JSON.parse(buf.toString()) as { magic?: string; name?: string; port?: number }
          if (m.magic !== ANNOUNCE_MAGIC || typeof m.port !== 'number') return
          found.set(`${rinfo.address}:${m.port}`, { name: String(m.name ?? rinfo.address).slice(0, 40), ip: rinfo.address, port: m.port })
        } catch { /* ignore */ }
      })
      sock.bind(0, () => {
        try {
          sock.setBroadcast(true)
          const msg = Buffer.from(DISCOVER_MAGIC)
          sock.send(msg, VOLLEY_DISCOVERY_PORT, '255.255.255.255')
          // also ask this PC itself (hosting + testing on one machine)
          sock.send(msg, VOLLEY_DISCOVERY_PORT, '127.0.0.1')
        } catch { /* ignore */ }
        setTimeout(done, timeoutMs)
      })
    })
  }

  return { start, stop, isRunning: () => !!http, discover }
}

/** Wire the renderer IPC channel. Call once from the main process. */
export function registerVolleyLinkIpc(ipcMain: Electron.IpcMain, server: VolleyLinkServer): void {
  ipcMain.handle(VOLLEY_LINK_CHANNEL, async (_e, q: { type?: string }) => {
    try {
      if (q?.type === 'start') return { success: true, ...(await server.start()) }
      if (q?.type === 'stop') { await server.stop(); return { success: true } }
      if (q?.type === 'discover') return { success: true, hosts: await server.discover() }
      return { success: false, error: 'Unknown request' }
    } catch (err) {
      const e = err as NodeJS.ErrnoException
      return { success: false, error: e.code === 'EADDRINUSE' ? `Port ${VOLLEY_GAME_PORT} is already in use.` : e.message }
    }
  })
}
