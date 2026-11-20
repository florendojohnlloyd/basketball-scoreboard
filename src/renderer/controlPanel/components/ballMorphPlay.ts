/**
 * ballMorphPlay — the timeline of the login ball (LoginBallMorph), as pure maths so it can be tested
 * without WebGL.
 *
 * The ball goes round four sports: volleyball → basketball → pickleball → badminton (the cork of a
 * shuttlecock, which grows its feather skirt) → volleyball. Each change is one segment (SEG s): the
 * ball floats and turns, spins up and rises while a glowing seam sweeps over it and turns it into the
 * next one; a basketball or a pickleball then drops and bounces on the floor, a volleyball or a
 * shuttlecock settles softly. The end of the loop equals its start (same height, same ball, whole
 * extra turns only), so it repeats without a jump.
 */

export type Sport = 'volleyball' | 'basketball' | 'pickleball' | 'badminton'
export const SPORTS: readonly Sport[] = ['volleyball', 'basketball', 'pickleball', 'badminton']

export const SEG = 4.6
export const LOOP = SEG * SPORTS.length
/** Radius of a size-1 ball, and the floor height. */
export const R = 1
export const FLOOR_Y = -1.6

/** Ball size per sport (a volleyball is 1); for badminton it is the cork of the shuttlecock. */
export const SIZE: Record<Sport, number> = { volleyball: 1, basketball: 1.12, pickleball: 0.78, badminton: 0.5 }
/** How high it bounces when it arrives (0 = no bounce, it settles). */
const BOUNCE: Record<Sport, number> = { volleyball: 0, basketball: 1, pickleball: 0.7, badminton: 0 }

export interface BallState {
  /** time inside the loop */
  t: number
  /** the ball before and after the change in this segment */
  from: Sport
  to: Sport
  /** 0 = `from`, 1 = `to`; in between the seam is sweeping over the ball */
  morph: number
  /** current ball size (radius = R * size) */
  size: number
  /** 0..1, how much of the shuttlecock feather skirt is out */
  skirt: number
  /** height of the ball centre */
  y: number
  /** turn about the vertical axis (radians, grows over the loop) */
  spin: number
  /** small forward tilt of the spin axis (radians) */
  tilt: number
  /** 0..1, how bright the seam / the halo glow right now */
  glow: number
  /** vertical squash on a floor hit (1 = round) */
  squash: number
  /** which ball the label names */
  sport: Sport
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x))
/** 0 before a, 1 after b, smooth in between */
const smooth = (a: number, b: number, x: number): number => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k) }
/** smootherstep: also no jump in speed at the ends (used for the extra turns) */
const smoother = (a: number, b: number, x: number): number => { const k = clamp01((x - a) / (b - a)); return k * k * k * (k * (k * 6 - 15) + 10) }
const bump = (c: number, w: number, x: number): number => Math.exp(-(((x - c) / w) ** 2))
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k

// inside a segment (s)
const RISE = 1.2, MORPH0 = 1.6, MORPH1 = 2.6
const DROP = 2.6, HIT1 = 3.0, HIT2 = 3.55, HIT3 = 3.85, RISEN = 4.45
const TOP = 0.35

/** gentle floating while nothing else happens (one wave per segment, so every segment starts level) */
const float = (t: number): number => 0.1 * Math.sin((t / SEG) * Math.PI * 2)

/** the height path of one segment while the ball rises and comes down as the new ball */
function action(u: number, t0: number, to: Sport): number {
  const contact = FLOOR_Y + R * SIZE[to]
  const b = BOUNCE[to]
  if (u < DROP) return TOP * smooth(RISE, DROP, u)
  if (b === 0) return lerp(TOP, float(t0 + RISEN), smooth(DROP, RISEN, u)) // settles softly
  if (u < HIT1) { const k = (u - DROP) / (HIT1 - DROP); return TOP - (TOP - contact) * k * k }
  if (u < HIT2) { const k = (u - HIT1) / (HIT2 - HIT1); return contact + 0.75 * b * 4 * k * (1 - k) }
  if (u < HIT3) { const k = (u - HIT2) / (HIT3 - HIT2); return contact + 0.2 * b * 4 * k * (1 - k) }
  return lerp(contact, float(t0 + RISEN), smooth(HIT3, RISEN, u))
}

export function ballAt(time: number): BallState {
  const t = ((time % LOOP) + LOOP) % LOOP
  const i = Math.min(SPORTS.length - 1, Math.floor(t / SEG))
  const t0 = i * SEG
  const u = t - t0
  const from = SPORTS[i], to = SPORTS[(i + 1) % SPORTS.length]

  const morph = smooth(MORPH0, MORPH1, u)
  const size = lerp(SIZE[from], SIZE[to], morph)
  const skirt = from === 'badminton' ? 1 - morph : to === 'badminton' ? morph : 0

  // blend from the floating path into the action path and back
  const w = smooth(RISE, RISE + 0.4, u) * (1 - smooth(RISEN - 0.3, RISEN, u))
  const y = float(t) * (1 - w) + action(u, t0, to) * w

  // one base turn per segment plus two extra turns while changing: whole turns, so the loop closes
  const spin = Math.PI * 2 * (t / SEG + i * 2 + 2 * smoother(RISE, MORPH1 + 0.3, u))
  const glow = Math.sin(Math.PI * clamp01((u - MORPH0) / (MORPH1 - MORPH0)))
  const b = BOUNCE[to]
  const squash = b === 0 ? 1 : 1 - b * (0.16 * bump(HIT1, 0.035, u) + 0.07 * bump(HIT2, 0.03, u))
  const tilt = 0.32 + 0.08 * Math.sin((t / LOOP) * Math.PI * 2)
  return { t, from, to, morph, size, skirt, y, spin, tilt, glow, squash, sport: morph >= 0.5 ? to : from }
}

/** Where the glowing seam is, in ball coordinates (-1 = bottom, +1 = top): below it the ball is the new one. */
export const seamAt = (morph: number): number => -1.25 + 2.5 * morph
