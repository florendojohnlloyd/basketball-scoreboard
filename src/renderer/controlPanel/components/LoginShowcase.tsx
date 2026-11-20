/**
 * LoginShowcase — a looping sports animation for the login screen when no game is picked.
 * Nothing to play here. Tapping 🏀 / 🏐 in the tag line below starts the real game
 * (LoginScreen swaps this out for LoginCourt / LoginVolley).
 *
 *  - Volleyball (2 v 2): every attack is a real play — the hitter DIGS the ball up to the
 *    setter at the net, the setter SETS it high, the hitter runs in (approach), JUMPS and
 *    SPIKES it down over the net while the other side's setter jumps to BLOCK; their hitter
 *    digs it and the same play comes back the other way.
 *  - Basketball: a player dribbles in and shoots at a hoop, a defender sways nearby.
 *
 * Drawn in a simple side view: x across the stage in px, heights in metres (`s` px per metre).
 * The players are VolleyPlayer figures (feet anchor, 40 px per metre → scaled by s / 40);
 * jumps move the anchor up. Movement runs on requestAnimationFrame and writes transforms
 * directly; React only re-renders when a pose changes. With "reduce motion" it shows one
 * still frame.
 */
import React, { useEffect, useRef, useState } from 'react'
import { VolleyPlayer, type VolleyPose } from './VolleyPlayer'

type Scene = 'volley' | 'basket'
type Who = 'a' | 'b' | 'c' | 'd' // a / b = hitters (blue / red), c / d = setters (blue / red)
interface PoseState { pose: VolleyPose; key: number }

/** one volleyball attack — dig, set, spike (s) — and how many before the basketball part */
export const VOLLEY_PLAY = 2.2
export const VOLLEY_PLAYS = 4
/** one basketball attempt (s) and how many attempts before the volleyball part */
export const BASKET_CYCLE = 4.2
export const BASKET_SHOTS = 2
export const SHOWCASE_LOOP = VOLLEY_PLAY * VOLLEY_PLAYS + BASKET_CYCLE * BASKET_SHOTS

/** Which part of the loop is playing at time t (seconds), and the time inside it. */
export function showcaseAt(t: number): { scene: Scene; el: number } {
  const lt = ((t % SHOWCASE_LOOP) + SHOWCASE_LOOP) % SHOWCASE_LOOP
  const v = VOLLEY_PLAY * VOLLEY_PLAYS
  return lt < v ? { scene: 'volley', el: lt } : { scene: 'basket', el: lt - v }
}

// ── one volleyball play, in the ATTACKING side's frame (x = share of the stage width,
//    the attackers on the left half; the other side is mirrored) ──
const HITTER_BASE = 0.18 // where a hitter waits / digs
const HITTER_ATTACK = 0.34 // where the hitter takes off
const SETTER_X = 0.42 // setter, next to the net
const BLOCKER_X = 0.42 // the other setter blocks from the same spot (mirrored)
const T_SET = 0.8 // the setter's touch
const T_RUN = 0.6 // the hitter starts the approach
const T_JUMP = 1.1 // take-off
const T_SPIKE = 1.6 // contact (≈ 60 % into the 0.8 s spike pose)
const JUMP_TIME = 0.8
const JUMP_H = 0.9 // m

/** Ball position (x share, height m) at time c of a play. */
export function volleyBall(c: number): { x: number; y: number } {
  const seg = (x0: number, y0: number, x1: number, y1: number, extra: number, u: number): { x: number; y: number } =>
    ({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u + 4 * extra * u * (1 - u) })
  if (c < T_SET) return seg(HITTER_BASE, 1.0, SETTER_X, 2.5, 1.8, c / T_SET) // dig → setter
  if (c < T_SPIKE) return seg(SETTER_X, 2.5, HITTER_ATTACK + 0.015, 3.3, 1.3, (c - T_SET) / (T_SPIKE - T_SET)) // set
  return seg(HITTER_ATTACK + 0.015, 3.3, 1 - HITTER_BASE, 1.0, 0, (c - T_SPIKE) / (VOLLEY_PLAY - T_SPIKE)) // spike
}

/** The attacking hitter: x share and jump height (m). */
export function hitterAt(c: number): { x: number; y: number } {
  if (c < T_RUN) return { x: HITTER_BASE, y: 0 }
  if (c < T_JUMP) return { x: HITTER_BASE + (HITTER_ATTACK - HITTER_BASE) * ((c - T_RUN) / (T_JUMP - T_RUN)), y: 0 }
  const u = (c - T_JUMP) / JUMP_TIME
  return { x: HITTER_ATTACK, y: u < 1 ? JUMP_H * 4 * u * (1 - u) : 0 }
}


function reducedMotion(): boolean {
  try { return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false } catch { return false }
}

const IDLE: PoseState = { pose: 'idle', key: 0 }

export function LoginShowcase(): React.ReactElement {
  const stageRef = useRef<HTMLDivElement>(null)
  const ballRef = useRef<HTMLSpanElement>(null)
  const refs = { a: useRef<HTMLDivElement>(null), b: useRef<HTMLDivElement>(null), c: useRef<HTMLDivElement>(null), d: useRef<HTMLDivElement>(null) }
  const [dims, setDims] = useState({ w: 800, h: 420 })
  const dimsRef = useRef(dims)
  const [scene, setScene] = useState<Scene>('volley')
  const sceneRef = useRef<Scene>('volley')
  const [poses, setPoses] = useState<Record<Who, PoseState>>({ a: IDLE, b: IDLE, c: IDLE, d: IDLE })
  const posesRef = useRef(poses)
  const fired = useRef(new Set<string>())

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = (): void => {
      const d = { w: el.offsetWidth || 800, h: el.offsetHeight || 420 }
      dimsRef.current = d
      setDims(d)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    let raf = 0
    let alive = true
    const start = performance.now()

    const setPose = (who: Who, pose: VolleyPose, replay = false): void => {
      const cur = posesRef.current[who]
      if (cur.pose === pose && !replay) return
      posesRef.current = { ...posesRef.current, [who]: { pose, key: replay ? cur.key + 1 : cur.key } }
      setPoses(posesRef.current)
    }
    /** play a one-shot pose once per event id */
    const once = (id: string, who: Who, pose: VolleyPose): void => {
      if (fired.current.has(id)) return
      fired.current.add(id)
      setPose(who, pose, true)
    }

    const frame = (now: number): void => {
      if (!alive) return
      const { w, h } = dimsRef.current
      const s = Math.min(h / 5.6, w / 10) // px per metre
      const floor = h * 0.94
      const place = (who: Who, x: number, up = 0): void => {
        const el = refs[who].current
        if (el) el.style.transform = `translate(${x}px, ${floor - up * s}px) scale(${s / 40})`
      }
      const ball = (x: number, m: number): void => {
        const el = ballRef.current
        if (el) el.style.transform = `translate(${x}px, ${floor - m * s}px) translate(-50%, -50%)`
      }
      const { scene: sc, el } = showcaseAt((now - start) / 1000)
      if (sc !== sceneRef.current) {
        sceneRef.current = sc
        setScene(sc)
        fired.current.clear()
        for (const k of ['a', 'b', 'c', 'd'] as Who[]) setPose(k, 'idle')
      }

      if (sc === 'volley') {
        const k = Math.floor(el / VOLLEY_PLAY)
        const c = el % VOLLEY_PLAY
        const blueAttacks = k % 2 === 0
        // attacking side frame → screen x
        const X = (share: number): number => (blueAttacks ? share : 1 - share) * w
        const att: { hitter: Who; setter: Who } = blueAttacks ? { hitter: 'a', setter: 'c' } : { hitter: 'b', setter: 'd' }
        const def: { hitter: Who; setter: Who } = blueAttacks ? { hitter: 'b', setter: 'd' } : { hitter: 'a', setter: 'c' }
        const towardNet: VolleyPose = blueAttacks ? 'run-right' : 'run-left'
        const awayFromNet: VolleyPose = blueAttacks ? 'run-left' : 'run-right'
        const spikeTo = 1 - HITTER_BASE

        // attacking hitter: dig → approach → jump + spike
        const hp = hitterAt(c)
        place(att.hitter, X(hp.x), hp.y)
        once(`dig${k}`, att.hitter, 'dig')
        if (c >= T_RUN && c < T_JUMP) setPose(att.hitter, towardNet)
        if (c >= T_JUMP) once(`spike${k}`, att.hitter, 'spike')
        // attacking setter: sets
        place(att.setter, X(SETTER_X))
        if (c >= T_SET - 0.1) once(`set${k}`, att.setter, 'set')
        // blocking setter on the other side jumps with the hitter
        const bu = (c - (T_JUMP + 0.15)) / 0.7
        place(def.setter, X(1 - BLOCKER_X), bu > 0 && bu < 1 ? 0.55 * 4 * bu * (1 - bu) : 0)
        if (bu > 0 && bu < 1) once(`block${k}`, def.setter, 'block')
        else if (bu >= 1) setPose(def.setter, 'idle')
        // defending hitter runs back from its last attack, then waits to dig
        const back = Math.min(1, c / 0.8)
        const from = k === 0 ? 1 - HITTER_BASE : 1 - HITTER_ATTACK
        place(def.hitter, X(from + (spikeTo - from) * back))
        if (k > 0 && back < 1) setPose(def.hitter, awayFromNet)
        else setPose(def.hitter, 'idle')

        const bp = c >= T_SPIKE
          ? (() => { const u = (c - T_SPIKE) / (VOLLEY_PLAY - T_SPIKE); const p = volleyBall(T_SPIKE); return { x: p.x + (spikeTo - p.x) * u, y: p.y + (1.0 - p.y) * u } })()
          : volleyBall(c)
        ball(X(bp.x), bp.y)
      } else {
        const i = Math.floor(el / BASKET_CYCLE)
        const c = el % BASKET_CYCLE
        const rimX = w * 0.8
        const x0 = w * 0.2
        const x1 = w * 0.47
        place('b', w * 0.63 + Math.sin(el * 2.2) * w * 0.02)
        let px: number
        if (c < 1.8) {
          px = x0 + (x1 - x0) * (c / 1.8)
          ball(px + 0.4 * s, 0.15 + 0.85 * Math.abs(Math.cos((Math.PI * c) / 0.45)))
          setPose('a', 'run-right')
        } else if (c < 2.0) {
          px = x1
          ball(px + 0.2 * s, 1 + 1.5 * ((c - 1.8) / 0.2))
          once(`shot${i}`, 'a', 'serve')
        } else if (c < 3.1) {
          px = x1
          const u = (c - 2.0) / 1.1
          ball(px + 0.2 * s + (rimX - px - 0.2 * s) * u, 2.5 + 0.7 * u + 4 * 1.9 * u * (1 - u))
        } else if (c < 3.5) {
          px = x1
          const u = (c - 3.1) / 0.4
          ball(rimX, 3.2 - 3.05 * u * u)
          setPose('a', 'celebrate')
        } else {
          const u = (c - 3.5) / (BASKET_CYCLE - 3.5)
          px = x1 + (x0 - x1) * u
          ball(rimX - u * 0.8 * s, 0.15 + 0.6 * Math.abs(Math.sin(Math.PI * u * 2)) * (1 - u))
          setPose('a', 'run-left')
        }
        place('a', px)
      }
      raf = window.requestAnimationFrame(frame)
    }

    if (reducedMotion() || typeof window.requestAnimationFrame !== 'function') {
      frame(start + (T_SPIKE - 0.05) * 1000) // one still frame: the hitter in the air
      alive = false
    } else {
      raf = window.requestAnimationFrame(frame)
    }
    return () => { alive = false; if (raf) window.cancelAnimationFrame?.(raf) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // fixed scenery (only redrawn on resize / scene change)
  const { w, h } = dims
  const s = Math.min(h / 5.6, w / 10)
  const floor = h * 0.94
  const Y = (m: number): number => floor - m * s
  const cx = w / 2
  const rimX = w * 0.8
  const basket = scene === 'basket'
  const player = (who: Who, color: string, number: number, hidden = false): React.ReactElement => (
    <div ref={refs[who]} className="login-showcase__player" style={hidden ? { display: 'none' } : undefined}>
      <VolleyPlayer key={`${who}${poses[who].key}`} color={color} label="" pose={poses[who].pose} number={number} />
    </div>
  )

  return (
    <div className={`login-showcase is-${scene}`} aria-hidden="true">
      <div ref={stageRef} className="login-showcase__stage">
        <svg className="login-showcase__scenery" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
          <ellipse className="login-showcase__floor" cx={cx} cy={floor + 4} rx={w * 0.48} ry={Math.max(10, h * 0.05)} />
          <line className="login-showcase__line" x1={w * 0.04} y1={floor} x2={w * 0.96} y2={floor} />
          {!basket && (
            <g className="login-showcase__net">
              <line x1={cx - 0.45 * s} y1={floor + 0.25 * s} x2={cx - 0.45 * s} y2={Y(2.75)} className="is-post" />
              <line x1={cx + 0.45 * s} y1={floor - 0.25 * s} x2={cx + 0.45 * s} y2={Y(3.25)} className="is-post" />
              <polygon
                className="is-mesh"
                points={`${cx - 0.45 * s},${Y(2.43) + 0.25 * s} ${cx + 0.45 * s},${Y(2.43) - 0.25 * s} ${cx + 0.45 * s},${Y(1.43) - 0.25 * s} ${cx - 0.45 * s},${Y(1.43) + 0.25 * s}`}
              />
              <line x1={cx - 0.45 * s} y1={Y(2.43) + 0.25 * s} x2={cx + 0.45 * s} y2={Y(2.43) - 0.25 * s} className="is-tape" />
            </g>
          )}
          {basket && (
            <g className="login-showcase__hoop">
              <line x1={rimX + 1.0 * s} y1={floor} x2={rimX + 1.0 * s} y2={Y(3.7)} className="is-post" />
              <line x1={rimX + 1.0 * s} y1={Y(3.6)} x2={rimX + 0.42 * s} y2={Y(3.6)} className="is-post" />
              <rect x={rimX + 0.34 * s} y={Y(4.1)} width={0.1 * s} height={1.15 * s} rx={2} className="is-board" />
              <path d={`M ${rimX - 0.23 * s} ${Y(3.05)} L ${rimX - 0.15 * s} ${Y(2.6)} L ${rimX + 0.15 * s} ${Y(2.6)} L ${rimX + 0.23 * s} ${Y(3.05)}`} className="is-netting" />
              <ellipse cx={rimX} cy={Y(3.05)} rx={0.25 * s} ry={0.06 * s} className="is-rim" />
            </g>
          )}
        </svg>
        {player('c', '#2563eb', 1, basket)}
        {player('d', '#dc2626', 9, basket)}
        {player('a', basket ? '#f97316' : '#2563eb', basket ? 23 : 4)}
        {player('b', basket ? '#475569' : '#dc2626', basket ? 11 : 7)}
        <span ref={ballRef} className="login-showcase__ball" style={{ fontSize: `${Math.max(18, 0.55 * s)}px` }}>
          {basket ? '🏀' : '🏐'}
        </span>
      </div>
    </div>
  )
}

export default LoginShowcase
