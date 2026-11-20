/**
 * volleyLinkServer — real HTTP / WebSocket / UDP on this machine:
 * serves the phone page, pairs one host with one guest, relays game messages,
 * refuses a third player, and answers "find game".
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { WebSocket } from 'ws'
import { createVolleyLinkServer, prepareVolleyHtml, isLoopback, type VolleyLinkServer } from '../volleyLinkServer'

const PORT = 5391

function open(role: 'host' | 'guest'): Promise<{ ws: WebSocket; inbox: any[]; next: (type: string) => Promise<any> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`)
    const inbox: any[] = []
    const waiters: Array<{ type: string; fn: (m: any) => void }> = []
    ws.on('message', raw => {
      const m = JSON.parse(String(raw))
      const i = waiters.findIndex(w => w.type === m.type)
      if (i >= 0) waiters.splice(i, 1)[0].fn(m)
      else inbox.push(m)
    })
    const next = (type: string): Promise<any> => new Promise(res => {
      const i = inbox.findIndex(m => m.type === type)
      if (i >= 0) res(inbox.splice(i, 1)[0])
      else waiters.push({ type, fn: res })
    })
    ws.on('open', () => { ws.send(JSON.stringify({ type: 'hello', role })); resolve({ ws, inbox, next }) })
    ws.on('error', reject)
  })
}

describe('volleyLinkServer', () => {
  let server: VolleyLinkServer
  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'volley-'))
    mkdirSync(join(dir, 'volleyGuest'))
    writeFileSync(join(dir, 'volleyGuest', 'index.html'), '<html><script src="../assets/app.js"></script></html>')
    server = createVolleyLinkServer({ rendererDir: dir, port: PORT })
    await server.start()
  })
  afterAll(async () => { await server.stop() })

  it('serves the phone page with root-relative assets', async () => {
    const res = await fetch(`http://127.0.0.1:${PORT}/`)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('/assets/app.js')
  })

  it('pairs a host and a guest and relays game messages both ways', async () => {
    const host = await open('host')
    expect((await host.next('welcome')).role).toBe('host')
    const guest = await open('guest')
    expect((await guest.next('welcome')).peer).toBe(true)
    expect((await host.next('peer')).present).toBe(true)

    host.ws.send(JSON.stringify({ type: 'game', data: { t: 'serve', side: 'you' } }))
    expect((await guest.next('game')).data).toEqual({ t: 'serve', side: 'you' })
    guest.ws.send(JSON.stringify({ type: 'game', data: { t: 'hit', offset: 0.3, serve: false } }))
    expect((await host.next('game')).data).toEqual({ t: 'hit', offset: 0.3, serve: false })

    // a third player is turned away
    const third = await open('guest')
    expect((await third.next('refused')).reason).toBe('full')

    // guest leaves → host is told
    guest.ws.close()
    expect((await host.next('peer')).present).toBe(false)
    host.ws.close()
    third.ws.close()
  })

  it('finds this host with "find game"', async () => {
    const hosts = await server.discover(800)
    expect(hosts.some(h => h.port === PORT)).toBe(true)
  })

  it('helpers', () => {
    expect(prepareVolleyHtml('src="../assets/x.js"')).toBe('src="/assets/x.js"')
    expect(isLoopback('127.0.0.1')).toBe(true)
    expect(isLoopback('::ffff:127.0.0.1')).toBe(true)
    expect(isLoopback('192.168.1.5')).toBe(false)
  })
})
