/**
 * LoginVolley — first-person volleyball on the login screen.
 *
 * You look down the court from your own baseline; the other player stands across the net.
 * Their shot comes to you and the ball grows as it gets closer. Click / tap it when it is
 * close (it glows) to send it back — you do not click the ball itself: move your hands
 * (mouse / finger) under it, then click to bump. The hands come together on the click and the
 * ball goes the way you were SLIDING: slide right → it goes right, slide left → left, keep
 * still → straight. Slide too hard and it goes out. On a touch screen drag your hands under
 * the ball and lift your finger to bump (the drag direction aims). Outsmart the other player: after each hit it stays near where it played the ball,
 * so send the ball to the OPPOSITE side — too far for it to run and it cannot reach it.
 * Let it pass you and the other side scores. Rally scoring, first to 7; the
 * winner of a point serves (your serve waits for your tap). Your forearms follow the mouse
 * (or your finger), lift when the ball is close and bump on every hit.
 *
 * Two ways to play:
 *  - VS CPU: the far player is the computer. It misses less the more games you win.
 *  - 2 PLAYERS (LAN / Wi-Fi): this PC can HOST (a QR code / link lets a phone or tablet on
 *    the same network join in its browser), or FIND a game hosted by the app on another PC.
 *    The host runs the game; the guest sends its hits and sees the same rally from its own
 *    side of the net (the court is mirrored). See main/volleyLinkServer.ts.
 *
 * Court maths: x = −1 … 1 across (sidelines), z = 0 (you) … 1 (far baseline), net at
 * z = 0.5, y = height in metres. `project()` turns that into screen pixels.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { VolleyPlayer } from './VolleyPlayer'
import { VolleyHands } from './VolleyHands'

const WIN_POINTS = 7
const WINS_KEY = 'loginVolley.wins'
const HALF_W = 3.6 // m, half court width (narrower than real so both net posts stay on screen)
const EYE = 2.6 // m, camera height: a little above a player, so the net sits inside the court view
const NEAR = 2 // m, from the camera to your baseline (z = 0)
const LEN = 10 // m, z = 0 … 1 (a bit shorter than real, so the far player is bigger)
const BALL_R = 0.28 // m (drawn a little bigger than a real ball)
const NET_TOP = 2.43 // m
const HIT_Y = 1.25 // m, height where shots are played
const YOUR_Z = 0.07 // where shots reach the near player
/** shots that come to a player land within ±NEAR_X, so the ball stays on screen (phones too) */
export const NEAR_X = 0.25
const BALL_PX = 100 // ball element size before scaling
/** where your serve waits: low and to the right, so it does not hide the far player */
const SERVE_POS = { x: 0.22, y: 0.95, z: YOUR_Z + 0.02 }
const FAR_SERVE_POS = { x: 0, y: 2.2, z: 0.95 }
/** the hit window, as a share of the shot's flight */
const HIT_FROM = 0.7
const HIT_TO = 1.15
/** the host accepts a guest hit a little outside the window (network delay) */
const NET_SLACK = 0.15
export const VOLLEY_GAME_PORT = 5191

type Side = 'you' | 'cpu'
export type VolleyMode = 'cpu' | 'online'
export type FarPose = 'idle' | 'run-left' | 'run-right' | 'hit' | 'serve' | 'celebrate' | 'sad'
type Phase = 'serve-you' | 'serve-cpu' | 'to-you' | 'to-cpu' | 'over' | 'lobby'
type Pt = { x: number; y: number; z: number }

export function loadVolleyWins(): number {
  try { const n = Number(window.localStorage.getItem(WINS_KEY)); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 } catch { return 0 }
}
function saveVolleyWins(n: number): void {
  try { window.localStorage.setItem(WINS_KEY, String(n)) } catch { /* storage blocked */ }
}

/** Court point → screen pixels, plus the scale (px per metre) at that depth. */
export function project(x: number, y: number, z: number, w: number, h: number): { sx: number; sy: number; k: number } {
  const d = NEAR + z * LEN
  // the smaller of height / width sets the scale, so a tall phone screen still fits the court
  const k = Math.min(h * 1.1, w * 1.05) / d
  return { sx: w / 2 + x * HALF_W * k, sy: h * 0.12 + (EYE - y) * k, k }
}

export interface Shot { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; arc: number; dur: number; out?: boolean }

/** Does this shot land outside the court? */
export function isOut(s: Shot): boolean {
  return s.out ?? Math.abs(s.x1) > 1
}

/** Extra height so the ball clears the net with room to spare. */
export function arcFor(y0: number, y1: number, hard = false): number {
  return Math.max(0.6, NET_TOP + (hard ? 0.35 : 0.9) - (y0 + y1) / 2)
}

/** Ball position along a shot; t may go past 1 (the ball keeps falling). */
export function shotPos(s: Shot, t: number): Pt {
  return {
    x: s.x0 + (s.x1 - s.x0) * t,
    y: s.y0 + (s.y1 - s.y0) * t + s.arc * 4 * t * (1 - t),
    z: s.z0 + (s.z1 - s.z0) * t,
  }
}

/** The same shot seen from the other side of the net (for the guest's view). */
export function mirrorShot(s: Shot): Shot {
  return { ...s, x0: -s.x0, z0: 1 - s.z0, x1: -s.x1, z1: 1 - s.z1 }
}

/** Your return: how far you slid (px, + = right) just before the bump → landing x on the far side. */
export function slideAim(dxPx: number, courtW: number): number {
  if (!Number.isFinite(dxPx) || courtW <= 0) return 0
  return Math.max(-1.3, Math.min(1.3, dxPx / (courtW * 0.18)))
}

/** Are your hands under the ball? (screen x of the ball vs. the hands, ball radius in px) */
export function handsOnBall(ballSx: number, handsSx: number, courtW: number, ballR: number): boolean {
  return Math.abs(ballSx - handsSx) <= Math.max(ballR * 1.8, courtW * 0.08)
}
/** the slide is measured over this much time before the bump */
const SLIDE_MS = 180

/** How often the CPU just misses an easy ball: 12 % at first, down to 4 % after 4 wins. */
export function cpuMissChance(wins: number): number {
  return Math.max(0.04, 0.12 - 0.02 * wins)
}

/** How far (in half-widths) the CPU can run while your shot flies; it gets faster as you win. */
export function cpuReach(wins: number): number {
  return Math.min(1, 0.8 + 0.03 * wins)
}
/** The CPU reaches a ball that lands this close to it (half-widths). */
export const CPU_ARM = 0.35

/** Where the CPU sends the ball: to one side of you, but never off the screen. */
export function cpuAim(r1 = Math.random(), r2 = Math.random()): number {
  return (r1 < 0.5 ? -1 : 1) * NEAR_X * (0.35 + 0.65 * r2)
}

// ── network messages (host ⇄ guest); coordinates are always in the HOST's frame ──
type GameMsg =
  | { t: 'shot'; s: Shot; to: 'to-you' | 'to-cpu' }
  | { t: 'serve'; side: Side }
  | { t: 'point'; winner: Side; why: string; you: number; cpu: number; over: boolean }
  | { t: 'hit'; aim: number; serve: boolean }

interface NetState {
  status: 'off' | 'starting' | 'hosting' | 'searching' | 'connecting' | 'playing' | 'error'
  role: 'host' | 'guest' | null
  url?: string
  qr?: string | null
  hosts?: Array<{ name: string; ip: string; port: number }>
  error?: string
}

const hasElectron = (): boolean => typeof window !== 'undefined' && !!(window as unknown as { electron?: unknown }).electron
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const link = (q: { type: string }): Promise<any> =>
  (window as unknown as { electron: { ipcRenderer: { invoke: (c: string, q: unknown) => Promise<unknown> } } }).electron.ipcRenderer.invoke('volley:link', q)

export interface LoginVolleyProps {
  onScore?: (you: number, cpu: number, wins: number, mode: VolleyMode, names: { you: string; cpu: string }) => void
  /** Phone / tablet page: join this game server right away as Player 2 (no lobby, no CPU). */
  guestUrl?: string
}

export function LoginVolley({ onScore, guestUrl }: LoginVolleyProps): React.ReactElement {
  const courtRef = useRef<HTMLDivElement>(null)
  const ballRef = useRef<HTMLDivElement>(null)
  const shadowRef = useRef<HTMLDivElement>(null)
  const farRef = useRef<HTMLDivElement>(null)
  const handsRef = useRef<HTMLDivElement>(null)
  const [dims, setDims] = useState({ w: 800, h: 600 })
  const dimsRef = useRef(dims)

  const shot = useRef<Shot | null>(null)
  const t0 = useRef(0)
  const phase = useRef<Phase>(guestUrl ? 'lobby' : 'serve-you')
  const farX = useRef(0)
  const farStart = useRef(0)
  const cpuWillMiss = useRef(false)
  const score = useRef({ you: 0, cpu: 0 })
  const wins = useRef(loadVolleyWins())
  const raf = useRef(0)
  const alive = useRef(true)
  const timers = useRef<number[]>([])
  const [, setTick] = useState(0)
  const [msg, setMsg] = useState<{ text: string; n: number } | null>(null)
  const [hint, setHint] = useState(true)
  const [ready, setReady] = useState(false) // ball is close enough to hit
  const [mode, setModeState] = useState<VolleyMode>(guestUrl ? 'online' : 'cpu')
  const modeRef = useRef<VolleyMode>(mode)
  const [net, setNetState] = useState<NetState>({ status: 'off', role: null })
  const netRef = useRef<NetState>(net)
  const ws = useRef<WebSocket | null>(null)
  const [farPose, setFarPose] = useState<FarPose>('idle')
  const [poseKey, setPoseKey] = useState(0)
  const poseTimer = useRef(0)
  const [bump, setBump] = useState({ key: 0, side: 0 })
  const [clasp, setClasp] = useState(false) // hands together only while you hit
  const claspTimer = useRef(0)

  const setNet = (n: NetState): void => { netRef.current = n; setNetState(n) }
  const isGuest = (): boolean => modeRef.current === 'online' && netRef.current.role === 'guest'
  const isHost = (): boolean => modeRef.current === 'online' && netRef.current.role === 'host'
  const names = mode === 'cpu' ? { you: 'YOU', cpu: 'CPU' } : { you: 'YOU', cpu: net.role === 'guest' ? 'P1' : 'P2' }
  const namesRef = useRef(names)
  namesRef.current = names

  const later = (fn: () => void, ms: number): void => { timers.current.push(window.setTimeout(() => { if (alive.current) fn() }, ms)) }
  const clearTimers = (): void => { timers.current.forEach(t => window.clearTimeout(t)); timers.current = [] }
  const flash = (text: string): void => setMsg(m => ({ text, n: (m?.n ?? 0) + 1 }))
  const report = (): void => {
    onScore?.(score.current.you, score.current.cpu, wins.current, modeRef.current, namesRef.current)
    setTick(t => t + 1)
  }
  const posePulse = (pose: FarPose, ms = 600): void => {
    if (pose === 'hit' || pose === 'serve') setPoseKey(k => k + 1)
    setFarPose(pose)
    window.clearTimeout(poseTimer.current)
    poseTimer.current = window.setTimeout(() => { if (alive.current) setFarPose('idle') }, ms)
  }
  const sendGame = (data: GameMsg): void => {
    const sock = ws.current
    if (sock && sock.readyState === WebSocket.OPEN) { try { sock.send(JSON.stringify({ type: 'game', data })) } catch { /* ignore */ } }
  }

  // court size → SVG lines and projection
  useEffect(() => {
    const el = courtRef.current
    if (!el) return
    const measure = (): void => {
      const d = { w: el.offsetWidth || 800, h: el.offsetHeight || 600 }
      dimsRef.current = d
      setDims(d)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /** Draw the ball (and its floor shadow) at a court point, and the far player */
  const draw = (p: Pt | null): void => {
    const { w, h } = dimsRef.current
    const b = ballRef.current
    const sh = shadowRef.current
    if (b) b.style.opacity = p ? '1' : '0'
    if (sh && !p) sh.style.opacity = '0'
    if (p && b) {
      const s = project(p.x, p.y, p.z, w, h)
      const px = BALL_R * 2 * s.k
      b.style.transform = `translate(${s.sx - BALL_PX / 2}px, ${s.sy - BALL_PX / 2}px) scale(${px / BALL_PX})`
      b.style.zIndex = p.z > 0.5 ? '2' : '6' // behind or in front of the net
      if (sh) {
        const f = project(p.x, 0, p.z, w, h)
        sh.style.transform = `translate(${f.sx - BALL_PX / 2}px, ${f.sy - BALL_PX / 8}px) scale(${px / BALL_PX}, ${(px / BALL_PX) * 0.35})`
        sh.style.zIndex = p.z > 0.5 ? '1' : '4'
        sh.style.opacity = String(Math.max(0.1, 0.5 - p.y * 0.08))
      }
    }
    const c = farRef.current
    if (c) {
      const s = project(farX.current, 0, 0.97, w, h)
      c.style.transform = `translate(${s.sx}px, ${s.sy}px) scale(${s.k / 40})`
    }
  }

  const startLoop = (): void => {
    if (raf.current || typeof window.requestAnimationFrame !== 'function') return
    raf.current = window.requestAnimationFrame(step)
  }

  /** Start a shot in the LOCAL frame; the host also tells the guest. */
  const fly = (s: Shot, to: 'to-you' | 'to-cpu'): void => {
    shot.current = s
    t0.current = performance.now()
    phase.current = to
    farStart.current = farX.current
    setReady(false)
    if (isHost()) sendGame({ t: 'shot', s, to })
    startLoop()
  }

  function cpuHit(fromX: number, fromZ: number, fromY: number, serve = false): void {
    posePulse(serve ? 'serve' : 'hit')
    const hard = !serve && Math.random() < 0.25
    const x1 = cpuAim()
    fly({ x0: fromX, y0: fromY, z0: fromZ, x1, y1: HIT_Y, z1: YOUR_Z, arc: arcFor(fromY, HIT_Y, hard), dur: hard ? 0.95 : 1.35 }, 'to-you')
  }

  const setupServe = useCallback((side: Side): void => {
    farX.current = 0
    shot.current = null
    setFarPose(side === 'cpu' ? 'serve' : 'idle')
    if (side === 'you') {
      phase.current = 'serve-you'
      setReady(true)
      draw(SERVE_POS)
    } else {
      phase.current = 'serve-cpu'
      setReady(false)
      draw(FAR_SERVE_POS)
      if (modeRef.current === 'cpu') later(() => cpuHit(farX.current, FAR_SERVE_POS.z, FAR_SERVE_POS.y, true), 900)
    }
    if (isHost()) sendGame({ t: 'serve', side })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Show a point (the host / CPU game, and the guest when told) */
  const showPoint = (winner: Side, why: string, over: boolean): void => {
    const n = namesRef.current
    const { you, cpu } = score.current
    posePulse(winner === 'cpu' ? 'celebrate' : 'sad', 1000)
    if (over) flash(you > cpu ? `YOU WIN ${you}–${cpu}! 🏆` : `${n.cpu} WINS ${cpu}–${you}`)
    else flash(winner === 'you' ? `POINT! ${why}` : `${n.cpu} POINT · ${why}`)
    report()
  }

  /** Score a point (CPU game and host only — the guest is told) */
  function point(winner: Side, why: string): void {
    phase.current = 'over'
    setReady(false)
    score.current = { ...score.current, [winner]: score.current[winner] + 1 }
    const { you, cpu } = score.current
    const over = you >= WIN_POINTS || cpu >= WIN_POINTS
    if (over && you > cpu && modeRef.current === 'cpu') { wins.current += 1; saveVolleyWins(wins.current) }
    showPoint(winner, why, over)
    if (isHost()) sendGame({ t: 'point', winner, why, you, cpu, over })
    if (over) later(() => { score.current = { you: 0, cpu: 0 }; report(); setupServe(you > cpu ? 'you' : 'cpu') }, 2200)
    else later(() => setupServe(winner), 1100)
  }

  const step = useCallback((now: number): void => {
    raf.current = 0
    const s = shot.current
    const ph = phase.current
    if (!alive.current || !s || (ph !== 'to-you' && ph !== 'to-cpu')) return
    const t = (now - t0.current) / 1000 / s.dur
    const p = shotPos(s, t)
    const guest = isGuest()

    if (ph === 'to-cpu') {
      // the far player runs to where the shot comes down (the CPU covers 1.6 half-widths
      // during the flight, so a far corner beats it; a human player always gets there)
      // (the CPU reacts a moment late and covers cpuReach() half-widths, so a ball sent to the
      // side away from it beats it; a human player always gets there)
      const goal = Math.max(-1, Math.min(1, s.x1))
      const reach = modeRef.current === 'cpu'
        ? cpuReach(wins.current) * Math.min(1, Math.max(0, (t - 0.12) / 0.88))
        : 2.4 * Math.min(1, t)
      const nextX = farStart.current + Math.max(-reach, Math.min(reach, goal - farStart.current))
      const moving = Math.abs(nextX - farX.current) > 0.002
      if (t < 0.95) setFarPose(moving ? (nextX < farX.current ? 'run-left' : 'run-right') : 'idle')
      farX.current = nextX
      if (guest) {
        // the host decides what happens; just let the ball fall until it says so
        if (p.y <= 0) { draw({ ...p, y: 0 }); return }
      } else if (modeRef.current === 'online') {
        // host: the guest has until a little after the window to hit
        if (t >= HIT_TO + NET_SLACK + 0.1 || p.y <= 0) {
          draw({ ...p, y: Math.max(0, p.y) })
          if (isOut(s)) point('cpu', 'OUT')
          else point('you', 'NICE SHOT')
          return
        }
      } else if (t >= 1) {
        const out = isOut(s)
        if (out) { if (p.y <= 0) { draw({ ...p, y: 0 }); point('cpu', 'OUT'); return } }
        else if (!cpuWillMiss.current && Math.abs(farX.current - s.x1) < CPU_ARM) {
          cpuHit(p.x, p.z, p.y)
          return
        } else if (p.y <= 0) { draw({ ...p, y: 0 }); point('you', 'NICE SHOT'); return }
      }
    } else {
      // coming to you: hittable when close. The CPU drifts a little back toward the middle
      // (but stays on its side — that is the gap to aim for)
      if (modeRef.current === 'cpu' && !guest) {
        const nextX = farStart.current * (1 - 0.3 * Math.min(1, t))
        if (t < 1) setFarPose(Math.abs(nextX - farX.current) > 0.002 ? (nextX < farX.current ? 'run-left' : 'run-right') : 'idle')
        farX.current = nextX
      }
      if (t >= HIT_FROM && t < HIT_TO) setReady(true)
      if (t >= HIT_TO) setReady(false)
      if (t >= 1.25 || p.y <= 0) {
        if (guest) { draw(null); return }
        if (isOut(s)) point('you', 'OUT')
        else point('cpu', 'MISSED')
        return
      }
    }

    draw(p)
    raf.current = window.requestAnimationFrame(step)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── network ──────────────────────────────────────────────────────────────
  /** Messages from the other side. The guest mirrors everything into its own frame. */
  const onGame = (m: GameMsg): void => {
    if (isHost()) {
      if (m.t !== 'hit') return
      const ph = phase.current
      let p: Pt
      if (m.serve && ph === 'serve-cpu') p = FAR_SERVE_POS
      else if (!m.serve && ph === 'to-cpu' && shot.current) {
        const t = (performance.now() - t0.current) / 1000 / shot.current.dur
        if (t < HIT_FROM - NET_SLACK || t >= HIT_TO + NET_SLACK) return
        p = shotPos(shot.current, Math.min(t, 1.05))
      } else return
      posePulse(m.serve ? 'serve' : 'hit')
      // the guest aimed in its own (mirrored) view → flip x into the host frame
      // the guest aimed in its own (mirrored) view → flip x into the host frame; it lands near
      // the host within ±NEAR_X so it stays on the host's screen
      const aim = -Math.max(-1.3, Math.min(1.3, Number(m.aim) || 0))
      fly({ x0: p.x, y0: p.y, z0: p.z, x1: aim * NEAR_X, y1: HIT_Y, z1: YOUR_Z, arc: arcFor(p.y, HIT_Y), dur: 1.25, out: Math.abs(aim) > 1 }, 'to-you')
      return
    }
    if (!isGuest()) return
    if (m.t === 'shot') {
      // host's 'to-you' (coming to the host) = going away from the guest, and the other way round
      const toGuest = m.to === 'to-cpu'
      if (toGuest) posePulse('hit') // the host — the far player here — just hit it
      clearTimers()
      shot.current = mirrorShot(m.s)
      t0.current = performance.now()
      phase.current = toGuest ? 'to-you' : 'to-cpu'
      farStart.current = farX.current
      setReady(false)
      setHint(false)
      startLoop()
    } else if (m.t === 'serve') {
      clearTimers()
      setupServe(m.side === 'you' ? 'cpu' : 'you') // host serving = far player serving here
    } else if (m.t === 'point') {
      phase.current = 'over'
      setReady(false)
      score.current = { you: m.cpu, cpu: m.you }
      showPoint(m.winner === 'you' ? 'cpu' : 'you', m.why, m.over)
      if (m.over) later(() => { score.current = { you: 0, cpu: 0 }; report() }, 2200)
    }
  }
  const onGameRef = useRef(onGame)
  onGameRef.current = onGame

  const closeSocket = (): void => {
    const sock = ws.current
    ws.current = null
    if (sock) { sock.onclose = null; try { sock.close() } catch { /* ignore */ } }
  }

  /** Back to the "Host / Find" panel */
  const toLobby = (n: NetState = { status: 'off', role: null }): void => {
    clearTimers()
    if (raf.current) { window.cancelAnimationFrame?.(raf.current); raf.current = 0 }
    phase.current = 'lobby'
    shot.current = null
    score.current = { you: 0, cpu: 0 }
    setReady(false)
    draw(null)
    setNet(n)
    report()
  }

  const connect = (url: string, role: 'host' | 'guest'): void => {
    closeSocket()
    let sock: WebSocket
    try { sock = new WebSocket(url) } catch { toLobby({ status: 'error', role: null, error: 'Could not connect.' }); return }
    ws.current = sock
    sock.onopen = () => sock.send(JSON.stringify({ type: 'hello', role, name: role === 'guest' ? 'Player 2' : 'Host' }))
    sock.onmessage = ev => {
      let m: { type?: string; peer?: boolean; present?: boolean; reason?: string; data?: GameMsg }
      try { m = JSON.parse(String(ev.data)) } catch { return }
      if (m.type === 'welcome') {
        if (role === 'guest') {
          setNet({ ...netRef.current, status: m.peer ? 'playing' : 'connecting', role })
          score.current = { you: 0, cpu: 0 }
          report()
        }
      } else if (m.type === 'refused') {
        toLobby({ status: 'error', role: null, error: m.reason === 'full' ? 'That game already has 2 players.' : 'Could not join.' })
      } else if (m.type === 'peer') {
        if (role === 'host') {
          if (m.present) {
            setNet({ ...netRef.current, status: 'playing', role: 'host' })
            score.current = { you: 0, cpu: 0 }
            setHint(true)
            report()
            setupServe('you')
          } else {
            toLobby({ ...netRef.current, status: 'hosting', role: 'host' })
            flash('PLAYER 2 LEFT')
          }
        } else if (!m.present) {
          toLobby({ status: 'error', role: null, error: 'The host left the game.' })
        } else setNet({ ...netRef.current, status: 'playing', role })
      } else if (m.type === 'game' && m.data) onGameRef.current(m.data)
    }
    sock.onclose = () => {
      if (ws.current !== sock) return
      ws.current = null
      toLobby({ status: 'error', role: null, error: role === 'host' ? 'Game server stopped.' : 'Connection lost.' })
    }
  }

  const hostGame = async (): Promise<void> => {
    setNet({ status: 'starting', role: 'host' })
    try {
      const r = await link({ type: 'start' })
      if (!r?.success) { setNet({ status: 'error', role: null, error: r?.error ?? 'Could not start the game.' }); return }
      setNet({ status: 'hosting', role: 'host', url: r.url, qr: r.qr })
      connect(`ws://127.0.0.1:${r.port ?? VOLLEY_GAME_PORT}/ws`, 'host')
    } catch {
      setNet({ status: 'error', role: null, error: 'Could not start the game.' })
    }
  }

  const findGames = async (): Promise<void> => {
    setNet({ status: 'searching', role: null })
    try {
      const r = await link({ type: 'discover' })
      setNet({ status: 'searching', role: null, hosts: (r?.hosts ?? []) as NetState['hosts'] })
    } catch {
      setNet({ status: 'error', role: null, error: 'Could not search the network.' })
    }
  }

  const joinGame = (ip: string, port: number): void => {
    setNet({ status: 'connecting', role: 'guest' })
    connect(`ws://${ip}:${port}/ws`, 'guest')
  }

  const leave = (): void => {
    const wasHost = netRef.current.role === 'host'
    closeSocket()
    if (wasHost && hasElectron()) void link({ type: 'stop' }).catch(() => {})
    toLobby()
  }

  const switchMode = (m: VolleyMode): void => {
    if (m === modeRef.current) return
    if (modeRef.current === 'online') leave()
    modeRef.current = m
    setModeState(m)
    clearTimers()
    if (raf.current) { window.cancelAnimationFrame?.(raf.current); raf.current = 0 }
    score.current = { you: 0, cpu: 0 }
    setMsg(null)
    setHint(true)
    if (m === 'cpu') { setNet({ status: 'off', role: null }); setupServe('you') }
    else toLobby()
    report()
  }

  // ── lifecycle ────────────────────────────────────────────────────────────
  useEffect(() => {
    alive.current = true
    if (guestUrl) { setNet({ status: 'connecting', role: 'guest' }); draw(null); connect(guestUrl, 'guest') }
    else setupServe('you')
    report()
    return () => {
      alive.current = false
      clearTimers()
      window.clearTimeout(claspTimer.current)
      if (raf.current) window.cancelAnimationFrame?.(raf.current)
      const wasHost = netRef.current.role === 'host'
      closeSocket()
      if (wasHost && hasElectron()) void link({ type: 'stop' }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // keep things in place when the window is resized between rallies
  useEffect(() => {
    if (phase.current === 'serve-you') draw(SERVE_POS)
    else if (phase.current === 'serve-cpu') draw(FAR_SERVE_POS)
    else if (phase.current === 'lobby') draw(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dims])

  // ── your arms follow the mouse / finger ─────────────────────────────────
  const trail = useRef<Array<{ x: number; t: number }>>([]) // recent hand positions (for the slide)
  const handsX = useRef(0) // hands centre, px from the middle of the court
  const moveHands = (clientX: number): void => {
    const el = handsRef.current
    const court = courtRef.current?.getBoundingClientRect()
    if (!el || !court) return
    const dx = Math.max(-court.width * 0.42, Math.min(court.width * 0.42, clientX - court.left - court.width / 2))
    handsX.current = dx
    const now = performance.now()
    trail.current.push({ x: dx, t: now })
    while (trail.current.length > 2 && now - trail.current[0].t > SLIDE_MS) trail.current.shift()
    el.style.setProperty('--hx', `${dx}px`)
    el.style.setProperty('--hr', `${(dx / court.width) * 14}deg`)
  }
  /** how far the hands slid in the last SLIDE_MS (px, + = right) */
  const slidPx = (): number => {
    const now = performance.now()
    const recent = trail.current.filter(p => now - p.t <= SLIDE_MS)
    return recent.length < 2 ? 0 : recent[recent.length - 1].x - recent[0].x
  }

  /** Bump: the hands must be under the ball while it is in reach */
  const bumpBall = (): void => {
    const ph = phase.current
    if (ph !== 'serve-you' && ph !== 'to-you') return
    const { w, h } = dimsRef.current
    let p: Pt
    if (ph === 'serve-you') p = SERVE_POS
    else {
      const s = shot.current
      if (!s) return
      const t = (performance.now() - t0.current) / 1000 / s.dur
      if (t < HIT_FROM || t >= HIT_TO) return // too early / too late
      p = shotPos(s, t)
    }
    const sp = project(p.x, p.y, p.z, w, h)
    // the serve can be bumped from anywhere; a rally ball needs your hands under it
    if (ph === 'to-you' && !handsOnBall(sp.sx, w / 2 + handsX.current, w, BALL_R * sp.k)) return
    setHint(false)
    const x1 = slideAim(slidPx(), w)
    trail.current = []
    setBump(b => ({ key: b.key + 1, side: Math.max(-1, Math.min(1, x1)) }))
    // the hands come together for the hit, then open again
    setClasp(true)
    window.clearTimeout(claspTimer.current)
    claspTimer.current = window.setTimeout(() => { if (alive.current) setClasp(false) }, 420)
    setReady(false)
    if (isGuest()) {
      // the host runs the game: send the hit, it answers with the new shot
      sendGame({ t: 'hit', aim: x1, serve: ph === 'serve-you' })
      return
    }
    cpuWillMiss.current = Math.random() < cpuMissChance(wins.current)
    if (modeRef.current === 'online') {
      // to Player 2: it lands near them, within ±NEAR_X, so it stays on their screen
      fly({ x0: p.x, y0: p.y, z0: p.z, x1: x1 * NEAR_X, y1: HIT_Y, z1: 1 - YOUR_Z, arc: arcFor(p.y, HIT_Y), dur: 1.25, out: Math.abs(x1) > 1 }, 'to-cpu')
    } else {
      const z1 = 0.75 + Math.random() * 0.2
      fly({ x0: p.x, y0: p.y, z0: p.z, x1, y1: HIT_Y, z1, arc: arcFor(p.y, HIT_Y), dur: 1.15 }, 'to-cpu')
    }
  }

  // mouse: move = hands, click = bump.  touch / pen: drag = hands, lift = bump
  const onDown = (e: React.PointerEvent): void => {
    if (e.pointerType === 'mouse') { moveHands(e.clientX); bumpBall(); return }
    trail.current = []
    moveHands(e.clientX)
  }
  const onUp = (e: React.PointerEvent): void => {
    if (e.pointerType === 'mouse') return
    moveHands(e.clientX)
    bumpBall()
  }

  // court lines in perspective
  const { w, h } = dims
  const P = (x: number, z: number): string => { const s = project(x, 0, z, w, h); return `${s.sx.toFixed(1)},${s.sy.toFixed(1)}` }
  const netL = project(-1.08, NET_TOP, 0.5, w, h)
  const netR = project(1.08, NET_TOP, 0.5, w, h)
  const netBL = project(-1.08, NET_TOP - 1, 0.5, w, h)
  const netFloorL = project(-1.08, 0, 0.5, w, h)
  const netFloorR = project(1.08, 0, 0.5, w, h)
  const { you, cpu } = score.current
  const playing = mode === 'cpu' || net.status === 'playing'
  const farColor = mode === 'cpu' ? '#dc2626' : '#ea580c'

  return (
    <div
      ref={courtRef}
      className={`login-court login-volley${ready ? ' is-ready' : ''}${guestUrl ? ' is-remote' : ''}`}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerMove={e => moveHands(e.clientX)}
    >
      <svg className="login-volley__court" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <polygon className="login-volley__floor" points={`${P(-1, 0)} ${P(1, 0)} ${P(1, 1)} ${P(-1, 1)}`} />
        <polygon className="login-volley__line" points={`${P(-1, 0)} ${P(-1, 1)} ${P(1, 1)} ${P(1, 0)}`} />
        {/* attack lines and the centre line under the net */}
        {[0.25, 0.5, 0.75].map(z => <polyline key={z} className="login-volley__line" points={`${P(-1, z)} ${P(1, z)}`} />)}
        {/* net posts */}
        <line className="login-volley__post" x1={netFloorL.sx} y1={netFloorL.sy} x2={netL.sx} y2={netL.sy - 4} />
        <line className="login-volley__post" x1={netFloorR.sx} y1={netFloorR.sy} x2={netR.sx} y2={netR.sy - 4} />
      </svg>
      {/* net (above the far half, below the near half) */}
      <div
        className="login-volley__net"
        aria-hidden="true"
        style={{ left: netL.sx, top: netL.sy, width: netR.sx - netL.sx, height: netBL.sy - netL.sy }}
      />
      {playing && (
        <div ref={farRef} className="login-volley__cpu" aria-hidden="true">
          <VolleyPlayer key={poseKey} color={farColor} label={names.cpu} pose={farPose} number={mode === 'cpu' ? 7 : 2} />
        </div>
      )}
      <div ref={shadowRef} className="login-volley__shadow" aria-hidden="true" />
      <div ref={ballRef} className="login-volley__ball" role="button" aria-label="Hit the ball" tabIndex={-1}>
        <span className="login-volley__sprite">🏐</span>
      </div>
      {/* your forearms (first person): follow the mouse, lift when the ball is close, bump on a hit */}
      <div ref={handsRef} className="login-volley__hands" aria-hidden="true">
        <VolleyHands bumpKey={bump.key} side={bump.side} color="#2563eb" open={!clasp} />
      </div>

      {playing && (
        <span className="login-volley__score" aria-live="polite">
          <b className="is-you">{you}</b><i>{names.you} · {names.cpu}</i><b className="is-cpu">{cpu}</b>
        </span>
      )}
      {!guestUrl && (
        <div className="login-volley__modes" role="tablist" aria-label="Players" onPointerDown={e => e.stopPropagation()}>
          <button type="button" role="tab" aria-selected={mode === 'cpu'} className={mode === 'cpu' ? 'is-on' : ''} onClick={() => switchMode('cpu')}>🤖 VS CPU</button>
          <button type="button" role="tab" aria-selected={mode === 'online'} className={mode === 'online' ? 'is-on' : ''} onClick={() => switchMode('online')}>📶 2 PLAYERS</button>
        </div>
      )}

      {/* ── 2 PLAYERS lobby ── */}
      {mode === 'online' && net.status !== 'playing' && (
        <div className="login-volley__lobby" onPointerDown={e => e.stopPropagation()}>
          {guestUrl ? (
            <>
              <h3>{net.status === 'error' ? 'Not connected' : 'Joining the game…'}</h3>
              <p>{net.status === 'error' ? net.error : 'Waiting for the host to start.'}</p>
              {net.status === 'error' && <button type="button" onClick={() => { setNet({ status: 'connecting', role: 'guest' }); connect(guestUrl, 'guest') }}>↻ Try again</button>}
            </>
          ) : net.status === 'hosting' || net.status === 'starting' ? (
            <>
              <h3>📡 Hosting a game</h3>
              <p>Player 2 scans this with a phone or tablet on the same Wi-Fi:</p>
              {net.qr ? <img className="login-volley__qr" src={net.qr} alt="QR code to join" /> : <div className="login-volley__qr is-empty">…</div>}
              {net.url && <code className="login-volley__url">{net.url}</code>}
              <p className="is-small">Or on another PC with this app: 2 PLAYERS → <b>Find game</b>.</p>
              <p className="login-volley__wait">Waiting for Player 2…</p>
              <button type="button" className="is-quiet" onClick={leave}>✕ Stop hosting</button>
            </>
          ) : net.status === 'searching' ? (
            <>
              <h3>🔍 Games on this network</h3>
              {!net.hosts ? <p className="login-volley__wait">Searching…</p>
                : net.hosts.length === 0 ? <p>No game found. Ask the other PC to press <b>Host game</b>, then search again.</p>
                : (
                  <div className="login-volley__hosts">
                    {net.hosts.map(hst => (
                      <button type="button" key={`${hst.ip}:${hst.port}`} onClick={() => joinGame(hst.ip, hst.port)}>
                        🏐 {hst.name} <small>{hst.ip}</small>
                      </button>
                    ))}
                  </div>
                )}
              <div className="login-volley__row">
                <button type="button" onClick={() => { void findGames() }}>↻ Search again</button>
                <button type="button" className="is-quiet" onClick={() => toLobby()}>Back</button>
              </div>
            </>
          ) : net.status === 'connecting' ? (
            <>
              <h3>Joining…</h3>
              <button type="button" className="is-quiet" onClick={leave}>Cancel</button>
            </>
          ) : (
            <>
              <h3>📶 2 Players · LAN / Wi-Fi</h3>
              {net.status === 'error' && <p className="is-error">{net.error}</p>}
              <p>Both players must be on the same network.</p>
              <div className="login-volley__row">
                <button type="button" onClick={() => { void hostGame() }} disabled={!hasElectron()}>📡 Host game</button>
                <button type="button" onClick={() => { void findGames() }} disabled={!hasElectron()}>🔍 Find game</button>
              </div>
              <p className="is-small">Host shows a QR code for a phone or tablet. Find game joins a host on another PC.</p>
            </>
          )}
        </div>
      )}
      {mode === 'online' && net.status === 'playing' && (
        <button type="button" className="login-volley__leave" onPointerDown={e => e.stopPropagation()} onClick={leave}>✕ Leave</button>
      )}

      {msg && <span className="login-court__result" key={msg.n}>{msg.text}</span>}
      {hint && playing && <span className="login-court__hint">Move your hands under the ball · click to bump · slide left / right to aim away from {names.cpu}</span>}
    </div>
  )
}

export default LoginVolley
