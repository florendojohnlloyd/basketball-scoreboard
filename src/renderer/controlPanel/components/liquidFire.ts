/**
 * liquidFire — a small "liquid fire" renderer for the login court.
 *
 * The fire is made of soft blobs that live in COURT space, not on the ball. Each blob
 * is born where its emitter (the ball, the rim) is right now, keeps a little of the
 * emitter's speed, then floats up and shrinks. Because old blobs stay where they were
 * born, dragging the ball left leaves the fire streaming behind it to the right, and
 * the same for every other direction.
 *
 * Two render paths:
 *  - FULL (fast PCs): blobs are drawn additively as an intensity field on a half-res
 *    canvas, then every pixel is pushed through a colour ramp (getImageData/putImageData),
 *    so overlapping blobs merge like molten drops.
 *  - LITE (low-end PCs): no per-pixel pass. Each blob is drawn straight onto the canvas
 *    with a pre-coloured sprite, at a lower resolution and with fewer blobs. It looks very
 *    close and costs a fraction of the CPU. The engine switches to LITE on its own when
 *    frames get slow, or from the start when `isLowEndDevice()` says so.
 *
 * Emitters may pick a palette: 'fire' (default), 'red' (streak of 3), 'electric' (blue, streak
 * of 4) or 'lava' (molten, streak of 5+). Every palette except 'fire' uses the sprite path,
 * so several palettes can burn at the same time.
 */

export type FirePalette = 'fire' | 'red' | 'electric' | 'blue' | 'lava'
const PALETTES: FirePalette[] = ['fire', 'red', 'electric', 'blue', 'lava']

export interface FireEmitter {
  /** centre, in CSS px relative to the canvas */
  x: number
  y: number
  /** blob radius in CSS px */
  radius: number
  /** half-width of the line the blobs are born on (0 = a point, e.g. the ball) */
  spread: number
  /** blobs per second */
  rate: number
  /** 0–1: how much of the emitter's own speed a new blob keeps */
  inherit: number
  /** upward pull, px/s² */
  lift: number
  /** blob life in ms */
  life: number
  /** colour of this emitter's blobs (default 'fire') */
  palette?: FirePalette
}

interface Blob {
  x: number; y: number; vx: number; vy: number
  r: number; age: number; life: number; lift: number; seed: number
  spark: boolean
  palette: FirePalette
}

interface EmitterState { x: number; y: number; t: number; carry: number }

const FULL_SCALE = 0.5 // internal resolution relative to CSS px
const LITE_SCALE = 0.34
const FULL_MAX_BLOBS = 420
const LITE_MAX_BLOBS = 140
/** In LITE mode emitters spawn this fraction of their blobs (each one drawn a bit bigger). */
const LITE_RATE = 0.4
/** Average frame time (ms) above which the engine drops to LITE for good. */
const SLOW_FRAME_MS = 26

/**
 * Rough low-end check: few CPU cores, little memory, or the user asked for reduced motion.
 * Used to start in LITE mode instead of waiting for slow frames.
 */
export function isLowEndDevice(): boolean {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number }
    if (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 4) return true
    if (typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 && nav.deviceMemory <= 4) return true
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  } catch { /* not in a browser */ }
  return false
}

/** Soft round sprite. `stops` = colour stops from centre to edge. */
function makeSprite(stops: Array<[number, string]>): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    for (const [at, col] of stops) grad.addColorStop(at, col)
    g.fillStyle = grad
    g.fillRect(0, 0, 64, 64)
  }
  return c
}

const WHITE_STOPS: Array<[number, string]> = [
  [0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.72)'], [0.7, 'rgba(255,255,255,0.22)'], [1, 'rgba(255,255,255,0)'],
]
/** Pre-coloured sprites for the LITE path: hot (young) and cool (old) per palette. */
const TINTS: Record<FirePalette, { hot: Array<[number, string]>; cool: Array<[number, string]> }> = {
  fire: {
    hot: [[0, 'rgba(255,236,170,0.95)'], [0.4, 'rgba(250,170,60,0.7)'], [0.75, 'rgba(232,90,40,0.25)'], [1, 'rgba(220,60,30,0)']],
    cool: [[0, 'rgba(244,120,50,0.75)'], [0.5, 'rgba(226,78,44,0.4)'], [1, 'rgba(200,50,30,0)']],
  },
  // Streak palettes are kept muted (no white-hot cores) so they are easy on the eyes:
  // the blobs are drawn additively, so bright stops quickly blow out to white.
  red: {
    hot: [[0, 'rgba(214,112,92,0.62)'], [0.4, 'rgba(184,62,52,0.45)'], [0.75, 'rgba(140,34,32,0.16)'], [1, 'rgba(120,24,24,0)']],
    cool: [[0, 'rgba(160,48,42,0.45)'], [0.5, 'rgba(118,28,28,0.22)'], [1, 'rgba(90,16,16,0)']],
  },
  lava: {
    hot: [[0, 'rgba(222,150,80,0.66)'], [0.35, 'rgba(196,96,44,0.5)'], [0.7, 'rgba(150,50,26,0.22)'], [1, 'rgba(110,26,14,0)']],
    cool: [[0, 'rgba(170,64,30,0.55)'], [0.45, 'rgba(118,34,18,0.34)'], [0.8, 'rgba(60,14,8,0.14)'], [1, 'rgba(40,8,6,0)']],
  },
  electric: {
    hot: [[0, 'rgba(240,250,255,0.95)'], [0.4, 'rgba(125,211,252,0.75)'], [0.75, 'rgba(59,130,246,0.25)'], [1, 'rgba(59,130,246,0)']],
    cool: [[0, 'rgba(96,165,250,0.7)'], [0.5, 'rgba(79,70,229,0.35)'], [1, 'rgba(79,70,229,0)']],
  },
  /** muted blue for the streak of 4 (the bright 'electric' stays for anything else) */
  blue: {
    hot: [[0, 'rgba(132,166,214,0.6)'], [0.4, 'rgba(78,116,184,0.42)'], [0.75, 'rgba(52,80,150,0.15)'], [1, 'rgba(40,60,120,0)']],
    cool: [[0, 'rgba(70,104,170,0.42)'], [0.5, 'rgba(50,66,140,0.2)'], [1, 'rgba(40,50,110,0)']],
  },
}

/** Intensity (0–255) → RGBA. Narrow blends between bands keep the edges crisp and wet. */
function makeRamp(): Uint8ClampedArray {
  const stops: Array<[number, number, number, number, number]> = [
    // at,  r,   g,   b,   a   — soft, slightly see-through: red tips, orange body, warm yellow base
    [0.00, 226, 78, 44, 0],
    [0.18, 226, 78, 44, 0],
    [0.24, 228, 82, 46, 170],
    [0.38, 234, 104, 48, 185],
    [0.52, 240, 140, 54, 195],
    [0.68, 244, 176, 66, 200],
    [0.84, 247, 204, 84, 205],
    [1.00, 249, 216, 104, 205],
  ]
  const lut = new Uint8ClampedArray(256 * 4)
  for (let i = 0; i < 256; i++) {
    const t = i / 255
    let k = 0
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++
    const a = stops[k]
    const b = stops[k + 1]
    const u = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1)))
    for (let c = 0; c < 4; c++) lut[i * 4 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * u
  }
  return lut
}

export interface LiquidFire {
  /**
   * Advance and draw one frame. `emitters` maps a stable key to its emitter, or null
   * when that source is not burning. Returns true while anything is still alive.
   */
  frame(now: number, emitters: Record<string, FireEmitter | null>): boolean
  clear(): void
  /** true once the engine runs the cheap renderer */
  isLite(): boolean
}

export function createLiquidFire(canvas: HTMLCanvasElement, opts: { lite?: boolean } = {}): LiquidFire | null {
  const out = canvas.getContext('2d')
  if (!out) return null
  let field: HTMLCanvasElement | null = null
  let fctx: CanvasRenderingContext2D | null = null

  let lite = opts.lite ?? false
  const white = makeSprite(WHITE_STOPS)
  const tinted = {} as Record<FirePalette, { hot: HTMLCanvasElement; cool: HTMLCanvasElement }>
  for (const p of PALETTES) tinted[p] = { hot: makeSprite(TINTS[p].hot), cool: makeSprite(TINTS[p].cool) }
  let ramp: Uint8ClampedArray | null = null
  const blobs: Blob[] = []
  const states = new Map<string, EmitterState>()
  let last = 0
  // frame-time watchdog (FULL → LITE)
  let slowSum = 0
  let slowN = 0

  const scale = (): number => (lite ? LITE_SCALE : FULL_SCALE)
  const maxBlobs = (): number => (lite ? LITE_MAX_BLOBS : FULL_MAX_BLOBS)

  function ensureField(): boolean {
    if (field && fctx) return true
    field = document.createElement('canvas')
    fctx = field.getContext('2d', { willReadFrequently: true })
    ramp = makeRamp()
    return !!fctx
  }

  function fit(): void {
    const s = scale()
    const w = Math.max(1, Math.round(canvas.clientWidth * s))
    const h = Math.max(1, Math.round(canvas.clientHeight * s))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    if (!lite && field && (field.width !== w || field.height !== h)) {
      field.width = w
      field.height = h
    }
  }

  function goLite(): void {
    if (lite) return
    lite = true
    // drop the extra blobs right away so the next frames are cheap
    if (blobs.length > LITE_MAX_BLOBS) blobs.splice(0, blobs.length - LITE_MAX_BLOBS)
    field = null
    fctx = null
  }

  function emit(key: string, e: FireEmitter, now: number, dt: number): void {
    let st = states.get(key)
    if (!st || now - st.t > 200) {
      st = { x: e.x, y: e.y, t: now, carry: 0 }
      states.set(key, st)
    }
    const sec = Math.max(dt, 1) / 1000
    const evx = (e.x - st.x) / sec
    const evy = (e.y - st.y) / sec
    const speed = Math.hypot(evx, evy)
    const palette = e.palette ?? 'fire'
    const rateK = lite ? LITE_RATE : 1
    const sizeK = lite ? 1.35 : 1

    // faster emitter → more blobs, so a quick drag leaves an unbroken ribbon
    st.carry += e.rate * rateK * sec * (1 + Math.min(speed / 500, 2.2))
    const n = Math.floor(st.carry)
    st.carry -= n
    const cap = maxBlobs()
    for (let i = 0; i < n && blobs.length < cap; i++) {
      const f = (i + Math.random()) / n // spread births along the path travelled this frame
      const bx = st.x + (e.x - st.x) * f
      const by = st.y + (e.y - st.y) * f
      const ang = Math.random() * Math.PI * 2
      const off = Math.random() * e.radius * 0.55
      blobs.push({
        x: bx + Math.cos(ang) * off + (Math.random() * 2 - 1) * e.spread,
        y: by + Math.sin(ang) * off * 0.6,
        vx: evx * e.inherit + (Math.random() - 0.5) * 46,
        vy: evy * e.inherit - 30 - Math.random() * 50,
        r: e.radius * sizeK * (0.7 + Math.random() * 0.6),
        age: 0,
        life: e.life * (0.65 + Math.random() * 0.7),
        lift: e.lift,
        seed: Math.random() * 6.283,
        spark: false,
        palette,
      })
    }
    // a few sparks, thrown back against the motion (electric throws more)
    const sparkP = (palette === 'electric' ? 0.3 : palette === 'lava' ? 0.22 : 0.08) + Math.min(speed / 900, 0.5)
    if (Math.random() < sparkP * (lite ? 0.6 : 1) && blobs.length < cap) {
      blobs.push({
        x: e.x + (Math.random() * 2 - 1) * (e.spread + e.radius * 0.5),
        y: e.y - Math.random() * e.radius,
        vx: -evx * 0.15 + (Math.random() - 0.5) * (palette === 'electric' ? 260 : 160),
        vy: -evy * 0.15 - 90 - Math.random() * 150,
        r: 1.2 + Math.random() * 2.2,
        age: 0,
        life: 450 + Math.random() * 450,
        lift: 140,
        seed: 0,
        spark: true,
        palette,
      })
    }
    st.x = e.x; st.y = e.y; st.t = now
  }

  function frame(now: number, emitters: Record<string, FireEmitter | null>): boolean {
    const t0 = performance.now()
    if (!lite && !ensureField()) goLite()
    fit()
    const dt = last ? Math.min(now - last, 50) : 16
    last = now
    const sec = dt / 1000
    const S = scale()

    let burning = false
    for (const key of Object.keys(emitters)) {
      const e = emitters[key]
      if (e) { emit(key, e, now, dt); burning = true } else states.delete(key)
    }

    const w = canvas.width
    const h = canvas.height
    out!.clearRect(0, 0, w, h)
    if (!lite) {
      fctx!.clearRect(0, 0, w, h)
      fctx!.globalCompositeOperation = 'lighter'
    }

    // Pass 1: move every blob; FULL fire blobs go into the intensity field
    let x0 = w, y0 = h, x1 = 0, y1 = 0
    let hasField = false
    const drag = Math.exp(-2.6 * sec)
    for (let i = blobs.length - 1; i >= 0; i--) {
      const b = blobs[i]
      b.age += dt
      if (b.age >= b.life) { blobs.splice(i, 1); continue }
      const k = b.age / b.life
      b.vx *= drag
      b.vy = b.vy * drag - b.lift * sec
      // slow sideways wobble so the column licks instead of rising dead straight
      b.x += (b.vx + Math.sin(b.seed + now * 0.009) * 26 * k) * sec
      b.y += b.vy * sec
      if (b.spark || lite || b.palette !== 'fire') continue

      const grow = Math.min(1, k * 7)
      const r = b.r * grow * (1 - k * 0.86) * 1.9 * S
      if (r < 0.6) continue
      const cx = b.x * S
      const cy = b.y * S
      fctx!.globalAlpha = 0.155 * Math.pow(1 - k, 1.25) + 0.03
      fctx!.drawImage(white, cx - r, cy - r, r * 2, r * 2)
      hasField = true
      if (cx - r < x0) x0 = cx - r
      if (cy - r < y0) y0 = cy - r
      if (cx + r > x1) x1 = cx + r
      if (cy + r > y1) y1 = cy + r
    }

    // FULL: colour only the part of the field that has fire in it
    if (!lite && hasField) {
      fctx!.globalAlpha = 1
      x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0))
      x1 = Math.min(w, Math.ceil(x1)); y1 = Math.min(h, Math.ceil(y1))
      if (x1 > x0 && y1 > y0) {
        const img = fctx!.getImageData(x0, y0, x1 - x0, y1 - y0)
        const d = img.data
        const lut = ramp!
        for (let p = 0; p < d.length; p += 4) {
          const a = d[p + 3]
          if (a === 0) continue
          const o = a * 4
          d[p] = lut[o]; d[p + 1] = lut[o + 1]; d[p + 2] = lut[o + 2]; d[p + 3] = lut[o + 3]
        }
        out!.putImageData(img, x0, y0)
      }
    }

    // Pass 2: sprite blobs (LITE fire, every electric blob) and sparks, drawn directly
    out!.globalCompositeOperation = 'lighter'
    for (const b of blobs) {
      const k = b.age / b.life
      if (b.spark) {
        const r = b.r * (1 - k) * S * 2.4
        out!.globalAlpha = (1 - k) * (b.palette === 'fire' ? 0.45 : b.palette === 'electric' ? 0.7 : 0.4)
        out!.drawImage(b.palette === 'fire' ? white : tinted[b.palette].hot, b.x * S - r, b.y * S - r, r * 2, r * 2)
        continue
      }
      if (!lite && b.palette === 'fire') continue
      const grow = Math.min(1, k * 7)
      const r = b.r * grow * (1 - k * 0.8) * 1.6 * S
      if (r < 0.6) continue
      // streak palettes a little softer so stacked blobs don't blow out to white
      const soft = b.palette === 'red' || b.palette === 'blue' || b.palette === 'lava'
      out!.globalAlpha = (soft ? 0.38 : 0.5) * Math.pow(1 - k, 1.1) + 0.04
      const spr = k < 0.45 ? tinted[b.palette].hot : tinted[b.palette].cool
      out!.drawImage(spr, b.x * S - r, b.y * S - r, r * 2, r * 2)
    }
    out!.globalAlpha = 1
    out!.globalCompositeOperation = 'source-over'

    // Watchdog: if FULL frames stay slow, switch to LITE for the rest of the session
    // (a frame is "slow" when the gap since the last one is long, or this frame alone cost > 8 ms)
    if (!lite) {
      if (dt > SLOW_FRAME_MS || performance.now() - t0 > 8) slowSum++
      slowN++
      if (slowN >= 30) {
        if (slowSum >= 15) goLite()
        slowSum = 0
        slowN = 0
      }
    }

    return burning || blobs.length > 0
  }

  function clear(): void {
    blobs.length = 0
    states.clear()
    last = 0
    out!.clearRect(0, 0, canvas.width, canvas.height)
  }

  return { frame, clear, isLite: () => lite }
}
