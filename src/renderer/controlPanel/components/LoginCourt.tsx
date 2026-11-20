/**
 * LoginCourt — the playable hoop on the login screen.
 *
 * Works the same with a mouse or a touch screen (Pointer Events):
 *  - flick the ball up toward the hoop: where you aim is where it goes
 *  - tap the ball: a free shot at ROOKIE; from PRO on it goes straight up (aim matters)
 *  - release the ball right over the rim: dunk (ROOKIE and PRO only)
 *
 * Levels: 3 makes in a row moves you up. From PRO the hoop slides left and right and
 * keeps moving while the ball is in the air, so you have to lead it — the shot is
 * judged where the hoop is when the ball arrives. Every make gets a small rim burst
 * (confetti / shockwave / stars). Fire only starts on a streak: 3 in a row sets the ball
 * and rim on red fire, 4 turns it blue, 5+ is extreme heat with dripping lava. The fire is liquid fire drawn on a
 * canvas in court space (see liquidFire.ts), so it trails behind the ball when dragged.
 *
 * The login form drives it too: `shot` = 'scored' shoots a make, 'miss' a rim-out.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createLiquidFire, isLowEndDevice, type FireEmitter, type FirePalette, type LiquidFire } from './liquidFire'

/**
 * What the rim does after a make — picked at random each time (never the same twice in a
 * row). 'fire' and 'electric' use the liquid-fire canvas; the others are cheap CSS bursts.
 */
export type RimEffect = 'fire' | 'electric' | 'confetti' | 'shockwave' | 'stars'
export const RIM_EFFECTS: RimEffect[] = ['fire', 'electric', 'confetti', 'shockwave', 'stars']

export function pickRimEffect(prev: RimEffect | null, rnd: () => number = Math.random, from: RimEffect[] = RIM_EFFECTS): RimEffect {
  const pool = from.filter(e => e !== prev)
  return pool[Math.floor(rnd() * pool.length) % pool.length]
}

/** Rim bursts used on every make. No fire here: fire only starts with a streak (see heatTier). */
export const MAKE_EFFECTS: RimEffect[] = ['confetti', 'shockwave', 'stars']

/**
 * Streak heat: 3 in a row → red fire on ball and rim, 4 → blue fire,
 * 5 or more → extreme heat (molten lava fire that drips). Below 3 → no fire.
 */
export type HeatTier = 'red' | 'blue' | 'lava'
export function heatTier(streak: number): HeatTier | null {
  if (streak >= 5) return 'lava'
  if (streak >= 4) return 'blue'
  if (streak >= 3) return 'red'
  return null
}
const TIER_PALETTE: Record<HeatTier, FirePalette> = { red: 'red', blue: 'blue', lava: 'lava' }
const TIER_LABEL: Record<HeatTier, string> = { red: '🔥 ON FIRE', blue: '💙 BLUE FLAME', lava: '🌋 EXTREME HOT' }

const CONFETTI_COLORS = ['#f59e0b', '#ef4444', '#3b82f6', '#10b981', '#a855f7', '#f472b6']

export type ShotState = 'idle' | 'shooting' | 'scored' | 'miss'

interface Pt { x: number; y: number }
interface Sample extends Pt { t: number }
interface Frame { p: Pt; rot?: number; scale?: number; opacity?: number }

const BALL = 80 // px, ball box (big touch target)
const FIRE_MS = 2200
const MAKES_PER_LEVEL = 3
const RIM_LIFT = 34 // aim point above the rim centre

/**
 * Difficulty levels. `tolPx` = how far (px) from the rim centre the ball may arrive
 * and still drop in. `amp`/`dur` = how far and how fast the hoop slides.
 */
export const LEVELS = [
  { name: 'ROOKIE', amp: 0, dur: 0, tolPx: 70, tap: true, dunk: true, scale: 1.75 },
  { name: 'PRO', amp: 90, dur: 3.2, tolPx: 46, tap: false, dunk: true, scale: 1.75 },
  { name: 'ALL-STAR', amp: 150, dur: 2.2, tolPx: 34, tap: false, dunk: false, scale: 1.6 },
  { name: 'MVP', amp: 200, dur: 1.6, tolPx: 26, tap: false, dunk: false, scale: 1.4 },
  { name: 'LEGEND', amp: 240, dur: 1.1, tolPx: 18, tap: false, dunk: false, scale: 1.25 },
]

function bezier(a: Pt, c: Pt, b: Pt, t: number): Pt {
  const u = 1 - t
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y }
}

const tf = (p: Pt, rot = 0, scale = 1): string =>
  `translate(${p.x - BALL / 2}px, ${p.y - BALL / 2}px) rotate(${rot}deg) scale(${scale})`

export function LoginCourt({ shot, typing, onShot }: { shot: ShotState; typing: boolean; onShot?: (made: boolean, level: number) => void }): React.ReactElement {
  const courtRef = useRef<HTMLDivElement>(null)
  const rimRef = useRef<HTMLSpanElement>(null)
  const ballRef = useRef<HTMLDivElement>(null)
  const emojiRef = useRef<HTMLSpanElement>(null)
  const fireCanvasRef = useRef<HTMLCanvasElement>(null)
  const fireEngine = useRef<LiquidFire | null>(null)
  /** second, thinner layer drawn in front of the ball */
  const frontCanvasRef = useRef<HTMLCanvasElement>(null)
  const frontEngine = useRef<LiquidFire | null>(null)
  const fireRaf = useRef(0)
  /** what is burning right now, read by the fire loop */
  const burning = useRef<{ tier: HeatTier | null }>({ tier: null })
  const pos = useRef<Pt>({ x: 0, y: 0 })
  const samples = useRef<Sample[]>([])
  const start = useRef<Sample>({ x: 0, y: 0, t: 0 })
  const fireTimer = useRef<number | null>(null)
  const alive = useRef(true)
  const levelRef = useRef(1)
  const runRef = useRef(0)
  const streakRef = useRef(0)

  const [mode, setMode] = useState<'rest' | 'drag' | 'fly'>('rest')
  const [fireKey, setFireKey] = useState(0)
  const [fire, setFire] = useState(false)
  const [effect, setEffect] = useState<RimEffect>('fire')
  const effectRef = useRef<RimEffect>('fire')
  /** cheap rendering for low-end PCs (also switched on by the fire engine when frames get slow) */
  const [lite, setLite] = useState(() => isLowEndDevice())
  const liteRef = useRef(lite)
  const [streak, setStreak] = useState(0)
  const [result, setResult] = useState<{ text: string; n: number } | null>(null)
  const [played, setPlayed] = useState(false)
  const [level, setLevel] = useState(1)

  useEffect(() => () => {
    alive.current = false
    if (fireTimer.current) window.clearTimeout(fireTimer.current)
  }, [])

  const rect = (): DOMRect | null => courtRef.current?.getBoundingClientRect() ?? null

  /** Ball's resting spot: lower right of the court */
  const restPt = useCallback((): Pt => {
    const el = courtRef.current
    const w = el?.offsetWidth || 800
    const h = el?.offsetHeight || 600
    return { x: Math.round(w * 0.76), y: Math.round(h * 0.62) }
  }, [])

  /** Centre of the rim right now (the hoop may be sliding), in court coordinates */
  const rimPt = useCallback((): Pt => {
    const r = rect()
    const rim = rimRef.current?.getBoundingClientRect()
    if (!r || !rim) return { x: 200, y: 60 }
    return { x: rim.left - r.left + rim.width / 2, y: rim.top - r.top + rim.height / 2 }
  }, [])

  const place = (p: Pt, rot = 0, scale = 1, opacity = 1): void => {
    pos.current = p
    const el = ballRef.current
    if (!el) return
    el.style.transform = `translate(${p.x - BALL / 2}px, ${p.y - BALL / 2}px) scale(${scale})`
    el.style.opacity = opacity === 1 ? '' : String(opacity)
    if (emojiRef.current) emojiRef.current.style.transform = rot ? `rotate(${rot}deg)` : ''
  }

  /**
   * Liquid fire loop. Emitters are measured from the live DOM every frame, so the fire
   * follows the dribble, the drag, the shot and the sliding hoop. Blobs stay in court
   * space after they are born, which is what makes the fire drag behind the ball.
   */
  const fireLoop = useCallback((now: number): void => {
    fireRaf.current = 0
    const court = courtRef.current
    const canvas = fireCanvasRef.current
    if (!alive.current || !court || !canvas) return
    if (!fireEngine.current) fireEngine.current = createLiquidFire(canvas, { lite: liteRef.current })
    const engine = fireEngine.current
    if (!engine) return
    if (engine.isLite() && !liteRef.current) { liteRef.current = true; setLite(true) }

    const c = court.getBoundingClientRect()
    let hoop: FireEmitter | null = null
    let ball: FireEmitter | null = null
    let front: FireEmitter | null = null
    let rimDrip: FireEmitter | null = null
    let ballDrip: FireEmitter | null = null

    const tier = burning.current.tier
    const palette = tier ? TIER_PALETTE[tier] : 'fire'
    const lava = tier === 'lava'
    const blue = tier === 'blue'
    const rim = rimRef.current?.getBoundingClientRect()
    if (tier && rim && rim.width > 0) {
      const k = rim.width / 64
      hoop = {
        x: rim.left + rim.width / 2 - c.left, y: rim.top - c.top - 2 * k,
        radius: (blue ? 9 : lava ? 14 : 11) * k, spread: rim.width * 0.45, rate: blue ? 90 : lava ? 140 : 110,
        inherit: 0.3, lift: blue ? 420 : lava ? 700 : 620, life: blue ? 560 : lava ? 760 : 640,
        palette,
      }
      // extreme heat: molten lava drips off the bottom of the rim (negative lift = falls)
      if (lava) rimDrip = {
        x: rim.left + rim.width / 2 - c.left, y: rim.bottom - c.top + 2 * k,
        radius: 5 * k, spread: rim.width * 0.4, rate: liteRef.current ? 10 : 16,
        inherit: 0, lift: -900, life: 900, palette: 'lava',
      }
    }
    const em = emojiRef.current?.getBoundingClientRect()
    const hidden = Number(ballRef.current?.style.opacity || 1) < 0.35
    if (tier && em && em.width > 0 && !hidden) {
      const k = em.width / 68
      ball = {
        x: em.left + em.width / 2 - c.left, y: em.top + em.height / 2 - c.top,
        radius: (lava ? 26 : 21) * k, spread: 0, rate: lava ? 150 : 120, inherit: 0.2,
        lift: lava ? 600 : 520, life: lava ? 820 : 720, palette,
      }
      // front layer: thin tongues born low on the ball that lick up across its face
      // (skipped on low-end PCs: it doubles the fire work for a small detail)
      if (!liteRef.current) front = {
        x: ball.x, y: ball.y + em.height * 0.22,
        radius: 12 * k, spread: em.width * 0.3, rate: 58, inherit: 0.2, lift: 560, life: 460, palette,
      }
      if (lava) ballDrip = {
        x: ball.x, y: em.bottom - c.top - 4 * k,
        radius: 6 * k, spread: em.width * 0.25, rate: liteRef.current ? 8 : 14,
        inherit: 0.1, lift: -800, life: 800, palette: 'lava',
      }
    }

    let live = engine.frame(now, { hoop, ball, rimDrip, ballDrip })
    const fc = frontCanvasRef.current
    if (fc && !frontEngine.current && front) frontEngine.current = createLiquidFire(fc, { lite: liteRef.current })
    if (frontEngine.current) live = frontEngine.current.frame(now, { front }) || live
    if (live && typeof window.requestAnimationFrame === 'function') {
      fireRaf.current = window.requestAnimationFrame(fireLoop)
    }
  }, [])

  // Put the ball on its spot once laid out, and again when the window resizes
  useEffect(() => {
    const reset = (): void => { if (mode === 'rest') place(restPt()) }
    reset()
    window.addEventListener('resize', reset)
    return () => window.removeEventListener('resize', reset)
  }, [mode, restPt])

  const igniteRim = (): void => {
    const next = pickRimEffect(effectRef.current, Math.random, MAKE_EFFECTS)
    effectRef.current = next
    setEffect(next)
    setFireKey(k => k + 1)
    setFire(true)
    if (fireTimer.current) window.clearTimeout(fireTimer.current)
    fireTimer.current = window.setTimeout(() => setFire(false), FIRE_MS)
  }

  const flash = (text: string): void => setResult(r => ({ text, n: (r?.n ?? 0) + 1 }))

  /** Count a shot toward the level; returns a level-up message when one happens */
  const progress = (make: boolean): string | null => {
    if (!make) { runRef.current = 0; return null }
    runRef.current += 1
    if (runRef.current >= MAKES_PER_LEVEL && levelRef.current < LEVELS.length) {
      runRef.current = 0
      levelRef.current += 1
      setLevel(levelRef.current)
      return `LEVEL UP · ${LEVELS[levelRef.current - 1].name}`
    }
    return null
  }

  /** Animate the ball frame by frame (the hoop keeps sliding meanwhile) */
  const fly = (frame: (t: number) => Frame, ms: number): Promise<void> => new Promise(resolve => {
    if (typeof window.requestAnimationFrame !== 'function') { resolve(); return }
    const t0 = performance.now()
    const step = (now: number): void => {
      if (!alive.current) { resolve(); return }
      const t = Math.min(1, (now - t0) / ms)
      const f = frame(t)
      place(f.p, f.rot ?? 0, f.scale ?? 1, f.opacity ?? 1)
      if (t < 1) window.requestAnimationFrame(step)
      else resolve()
    }
    window.requestAnimationFrame(step)
  })

  /**
   * Shoot from `from` toward `targetX` (at rim height). Make or miss is decided where
   * the hoop is when the ball gets there, unless `force` says otherwise (login form).
   */
  const shoot = useCallback(async (from: Pt, targetX: number, opts: { force?: boolean; dunk?: boolean; fast?: boolean } = {}): Promise<void> => {
    setPlayed(true)
    setMode('fly')
    const L = LEVELS[levelRef.current - 1]
    const aimY = rimPt().y - RIM_LIFT
    const target = { x: targetX, y: aimY }
    const ctrl = { x: (from.x + targetX) / 2, y: Math.min(from.y, aimY) - Math.max(90, Math.abs(from.x - targetX) * 0.4) }
    await fly(t => ({ p: opts.dunk ? { x: from.x + (target.x - from.x) * t, y: from.y + (target.y - from.y) * t } : bezier(from, ctrl, target, t), rot: -t * 420, scale: 1 - t * 0.22 }), opts.dunk ? 240 : opts.fast ? 520 : 720)
    if (!alive.current) return

    const rim = rimPt()
    const dx = targetX - rim.x
    const make = opts.force ?? Math.abs(dx) <= L.tolPx

    // score it
    const up = opts.fast ? null : progress(make)
    onShot?.(make, levelRef.current)
    streakRef.current = make ? streakRef.current + 1 : 0
    setStreak(streakRef.current)
    if (make) {
      igniteRim()
      const n = streakRef.current
      flash(up ?? (opts.dunk ? 'DUNK!' : heatTier(n) ? `${n} IN A ROW!` : 'SWISH!'))
      // through the net, following the hoop
      await fly(t => {
        const r = rimPt()
        return { p: { x: targetX + (r.x - targetX) * Math.min(1, t * 3), y: aimY + t * 150 }, rot: -420 - t * 90, scale: 0.78, opacity: 1 - t * 0.9 }
      }, 380)
    } else {
      const side = dx === 0 ? 1 : Math.sign(dx)
      const nearRim = Math.abs(dx) <= L.tolPx * 2.4
      flash(nearRim ? 'RIM OUT' : 'AIRBALL')
      const h = courtRef.current?.offsetHeight || 600
      const off = nearRim ? { x: targetX + side * 170, y: aimY + 30 } : { x: targetX + (targetX - from.x) * 0.15, y: aimY + 60 }
      const offCtrl = { x: (targetX + off.x) / 2, y: aimY - (nearRim ? 80 : 10) }
      await fly(t => ({ p: bezier(target, offCtrl, off, t), rot: -420 + side * t * 260, scale: 0.8 }), 360)
      await fly(t => ({ p: { x: off.x + side * t * 40, y: off.y + t * (h * 0.5) }, rot: -160 + side * t * 200, scale: 0.85, opacity: 1 - t }), 420)
    }
    if (!alive.current) return

    // new ball pops in at the spot
    const el = ballRef.current
    place(restPt())
    if (el && typeof el.animate === 'function') {
      el.animate([{ transform: tf(restPt(), 0, 0.2), opacity: 0 }, { transform: tf(restPt(), 0, 1), opacity: 1 }], { duration: 320, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' })
    }
    setMode('rest')
  }, [restPt, rimPt, onShot])

  // Login form → shot
  useEffect(() => {
    if (mode !== 'rest') return
    if (shot === 'scored') void shoot(restPt(), rimPt().x, { force: true, fast: true })
    else if (shot === 'miss') void shoot(restPt(), rimPt().x + 60, { force: false, fast: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot])

  // ── Pointer (mouse + touch) ──
  const toCourt = (e: React.PointerEvent): Pt => {
    const r = rect()
    if (!r) return { x: 0, y: 0 }
    return {
      x: Math.min(Math.max(e.clientX - r.left, BALL / 2), r.width - BALL / 2),
      y: Math.min(Math.max(e.clientY - r.top, BALL / 2), r.height - BALL / 2),
    }
  }

  const onDown = (e: React.PointerEvent): void => {
    if (mode !== 'rest' || shot === 'shooting' || shot === 'scored') return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const p = toCourt(e)
    start.current = { ...p, t: performance.now() }
    samples.current = [start.current]
    setMode('drag')
    place(p, 0, 1.08)
  }

  const onMove = (e: React.PointerEvent): void => {
    if (mode !== 'drag') return
    const p = toCourt(e)
    const t = performance.now()
    samples.current = [...samples.current.filter(s => t - s.t < 160), { ...p, t }]
    place(p, 0, 1.08)
  }

  const onUp = (e: React.PointerEvent): void => {
    if (mode !== 'drag') return
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    const p = pos.current
    const now = performance.now()
    const moved = Math.hypot(p.x - start.current.x, p.y - start.current.y)
    const rim = rimPt()
    const L = LEVELS[levelRef.current - 1]
    const tapped = moved < 10 && now - start.current.t < 350
    const w = courtRef.current?.offsetWidth || 800

    // Tap: a free shot at ROOKIE; later it goes straight up
    if (tapped) { void shoot(p, L.tap ? rim.x : p.x); return }

    // Released over the rim → dunk (ROOKIE / PRO)
    if (L.dunk && Math.hypot(p.x - rim.x, p.y - (rim.y - RIM_LIFT)) < 60) { void shoot(p, rim.x, { dunk: true }); return }

    const first = samples.current[0]
    const dt = Math.max(1, now - first.t)
    let vx = (p.x - first.x) / dt
    let vy = (p.y - first.y) / dt
    // A slow drag that ends well above where it started also counts (easy on touch)
    const draggedUp = start.current.y - p.y > 40
    if (vy >= -0.25 && draggedUp) { vx = p.x - start.current.x; vy = p.y - start.current.y }
    if (vy < -0.25 || draggedUp) {
      // the flick direction, carried up to rim height, is where the ball goes
      const rise = Math.max(1, p.y - (rim.y - RIM_LIFT))
      const aimX = Math.min(Math.max(p.x + (vx / -vy) * rise * 0.6, 0), w)
      void shoot(p, L.tap ? rim.x + (aimX - rim.x) * 0.5 : aimX)
      return
    }

    // Weak release: drop the ball back to its spot
    const back = restPt()
    setMode('fly')
    void fly(t => ({ p: { x: p.x + (back.x - p.x) * t, y: p.y + (back.y - p.y) * t }, rot: t * 360 }), 420).then(() => {
      if (!alive.current) return
      place(back)
      setMode('rest')
    })
  }

  // Fire only on a streak: 3 = red, 4 = blue, 5+ = lava (ball and rim burn together)
  const tier = heatTier(streak)
  const ballOnFire = tier !== null
  const heatCls = tier ? ` heat-${tier}` : ''

  // Start the fire loop whenever something catches fire; it stops itself once the
  // last blob has burned out.
  useEffect(() => {
    burning.current = { tier }
    if (tier && !fireRaf.current && typeof window.requestAnimationFrame === 'function') {
      fireRaf.current = window.requestAnimationFrame(fireLoop)
    }
  }, [tier, fireLoop])
  useEffect(() => () => {
    if (fireRaf.current && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(fireRaf.current)
  }, [])
  const lifted = shot === 'shooting' && mode === 'rest'
  const lv = LEVELS[level - 1]

  return (
    <div ref={courtRef} className={`login-court${typing ? ' is-typing' : ''}${lite ? ' is-lite' : ''}`}>
      <div
        className={`login-hoop${ballOnFire ? ' is-fire' : ''}${heatCls}${fire ? ` fx-${effect}` : ''}${lv.amp ? ' is-moving' : ''}`}
        style={{ '--slide-amp': `${lv.amp}px`, '--slide-dur': `${lv.dur}s`, '--hoop-scale': lv.scale } as React.CSSProperties}
        aria-hidden="true"
      >
        <span className="login-hoop__board" />
        <span ref={rimRef} className="login-hoop__rim" />
        <span className={`login-hoop__net${fireKey ? ' is-swish' : ''}`} key={`net-${fireKey}`} />
        {/* CSS rim bursts (transform/opacity only — cheap on any PC) */}
        {fire && effect === 'confetti' && (
          <span className="rim-fx rim-fx--confetti" key={`fx-${fireKey}`}>
            {Array.from({ length: lite ? 10 : 18 }, (_, i) => (
              <i key={i} style={{ '--a': `${(i * 360) / (lite ? 10 : 18) + (i % 3) * 7}deg`, '--d': `${48 + (i % 4) * 14}px`, '--c': CONFETTI_COLORS[i % CONFETTI_COLORS.length], animationDelay: `${(i % 5) * 25}ms` } as React.CSSProperties} />
            ))}
          </span>
        )}
        {fire && effect === 'shockwave' && (
          <span className="rim-fx rim-fx--shockwave" key={`fx-${fireKey}`}>
            <i /><i /><i />
          </span>
        )}
        {fire && effect === 'stars' && (
          <span className="rim-fx rim-fx--stars" key={`fx-${fireKey}`}>
            {Array.from({ length: lite ? 5 : 8 }, (_, i) => (
              <i key={i} style={{ '--a': `${-160 + (i * 140) / ((lite ? 5 : 8) - 1)}deg`, '--d': `${56 + (i % 3) * 16}px`, animationDelay: `${(i % 4) * 40}ms` } as React.CSSProperties}>★</i>
            ))}
          </span>
        )}
      </div>

      {/* liquid fire for the rim and the ball, drawn in court space */}
      <canvas ref={fireCanvasRef} className="login-fire" aria-hidden="true" />
      <canvas ref={frontCanvasRef} className="login-fire login-fire--front" aria-hidden="true" />

      <span className="login-court__level" key={`lv-${level}`}>LEVEL {level} · {lv.name}</span>
      {tier && <span className={`login-court__onfire${heatCls}`} key={`heat-${tier}`}>{TIER_LABEL[tier]} · {streak}</span>}
      {result && <span className="login-court__result" key={result.n}>{result.text}</span>}
      {!played && <span className="login-court__hint">Tap or flick the ball 🏀</span>}
      {played && level > 1 && mode === 'rest' && <span className="login-court__hint">Lead the moving hoop — flick 🎯</span>}

      <div
        ref={ballRef}
        className={`login-ball login-ball--${mode}${lifted ? ' is-lifted' : ''}${ballOnFire ? ' is-onfire' : ''}${heatCls}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        role="button"
        aria-label="Shoot the ball"
        tabIndex={-1}
      >
        <span className="login-ball__sprite">
          <span ref={emojiRef} className="login-ball__emoji">🏀</span>
        </span>
        <span className="login-ball__shadow" />
      </div>
    </div>
  )
}

export default LoginCourt
