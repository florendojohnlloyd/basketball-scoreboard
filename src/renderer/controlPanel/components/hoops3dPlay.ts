/**
 * hoops3dPlay — the choreography of the 3D login basketball scene (pure maths, no three.js).
 *
 * A one-on-one on a street court, LOOP seconds long, then it starts again (every other loop is
 * mirrored, so the moves go the other way and the ball starts in the other hand):
 *   size-up dribbles → CROSSOVER → BETWEEN THE LEGS → hard fake + BEHIND THE BACK → the defender
 *   bites, trips over his own feet and sits down (ankle breaker) → the handler drives, takes off,
 *   DUNKS with one hand, hangs on the rim, lands and turns to look back at the defender.
 *
 * World: metres, y up. The rim's centre is at x = 0, z = 0 (RIM); the court runs toward −x, the
 * backboard and the baseline are on the +x side. The handler attacks toward +x.
 * yaw is three.js rotation.y: the body faces (sin yaw, cos yaw) in (x, z). pitch > 0 leans forward,
 * roll > 0 leans to the body's right. Joint angles: see arena3dPlay.ts.
 *
 * The ball is described by anchors (a hand of the handler, or a point in the world) because the
 * hands are only known once the skeleton is posed: position = from + (to − from) · u.
 */
import { POSES, blendPose, legHeight, addRun, smooth, lerp, full, type FullPose, type PoseDef, type Vec3 } from './arena3dPlay'

export const LOOP = 9.6
export const RIM = { x: 0, y: 3.05, z: 0, r: 0.225 } as const
export const BALL_R = 0.12
/** the ball is thrown down through the rim at this time */
export const T_SLAM = 6.0
const T_OFF = 5.5 // take-off
const T_DROP = 6.45 // lets go of the rim
const T_LAND = 6.92
const JUMP = 1.0
/** the defender starts to fall here */
export const T_FALL = 4.12
/** camera cut to the look-back shot */
export const T_CUT = 7.05

const D2R = Math.PI / 180

export type Hand = 'L' | 'R'
export interface Baller { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; pose: FullPose }
export type BallAnchor = { at: 'hand'; hand: Hand } | { at: 'point'; x: number; y: number; z: number }
export interface BallState { from: BallAnchor; to: BallAnchor; u: number }
export interface HoopsState {
  handler: Baller
  defender: Baller
  ball: BallState
  /** 0 … 1: how firmly the dunking hand is on the rim (the scene moves the body so it is) */
  grab: number
  /** the hand that dunks */
  hand: Hand
  /** seconds into this loop, and which loop */
  t: number
  loop: number
}

// ── poses ───────────────────────────────────────────────────────────────────
const GUARD: PoseDef = { sh: [-32, 0, 34], el: [-68, 0, 0] }
const DEF_ARMS: PoseDef = { sh: [-32, 0, 52], el: [-58, 0, 0] }

export function mirrorPose(p: FullPose): FullPose {
  const neg = (v: Vec3): Vec3 => [v[0], -v[1], -v[2]]
  return {
    spine: neg(p.spine), neck: neg(p.neck),
    shL: p.shR, shR: p.shL, elL: p.elR, elR: p.elL, hipL: p.hipR, hipR: p.hipL, kneeL: p.kneeR, kneeR: p.kneeL,
  }
}

const lungeL = full({ ...GUARD, spine: [34, 8, 0], neck: [-26, 0, 0], hipL: [-25, 0, 48], kneeL: [20, 0, 0], hipR: [-62, 0, 4], kneeR: [100, 0, 0] })
const low = full({ ...GUARD, spine: [30, 0, 0], neck: [-24, 0, 0], hipL: [-65, 0, 14], kneeL: [70, 0, 0], hipR: [-30, 0, 16], kneeR: [85, 0, 0] })
const dlungeL = full({ ...DEF_ARMS, spine: [28, 0, 0], neck: [-24, 0, 0], hipL: [-30, 0, 50], kneeL: [25, 0, 0], hipR: [-60, 0, 8], kneeR: [95, 0, 0] })

/** Handler and defender key poses. "L" / "R" in a name = the way the body goes. */
export const HOOP_POSES = {
  low,
  lowM: mirrorPose(low),
  hesi: full({ ...GUARD, spine: [12, 0, 0], neck: [-12, 0, 0], hip: [-18, 0, 8], knee: [30, 0, 0] }),
  lungeL,
  lungeR: mirrorPose(lungeL),
  split: full({ ...GUARD, spine: [36, 0, 0], neck: [-26, 0, 0], hipL: [-50, 0, 8], kneeL: [35, 0, 0], hipR: [20, 0, 8], kneeR: [25, 0, 0] }),
  run: full({ spine: [20, 0, 0], neck: [-14, 0, 0], sh: [-10, 0, 10], el: [-75, 0, 0], hip: [-18, 0, 5], knee: [28, 0, 0] }),
  gather: full({ spine: [38, -12, 0], neck: [-22, 0, 0], shR: [-25, 0, 8], elR: [-85, 0, 0], shL: [-50, 0, -22], elL: [-85, 0, 0], hip: [-60, 0, 6], knee: [95, 0, 0] }),
  rise: full({ spine: [6, 0, 0], neck: [-20, 0, 0], shR: [-125, 0, 14], elR: [-95, 0, 0], shL: [-110, 0, -5], elL: [-95, 0, 0], hipL: [-85, 0, 6], kneeL: [100, 0, 0], hipR: [8, 0, 4], kneeR: [8, 0, 0] }),
  cock: full({ spine: [-22, 0, 0], neck: [-10, 0, 0], shR: [-175, 0, 22], elR: [-105, 0, 0], shL: [-70, 0, 45], elL: [-35, 0, 0], hipL: [-55, 0, 10], kneeL: [100, 0, 0], hipR: [15, 0, 5], kneeR: [75, 0, 0] }),
  slam: full({ spine: [18, 0, 0], neck: [8, 0, 0], shR: [-140, 0, 6], elR: [-12, 0, 0], shL: [-20, 0, 50], elL: [-30, 0, 0], hip: [-50, 0, 12], knee: [85, 0, 0] }),
  hang: full({ spine: [-5, 0, 0], neck: [-22, 0, 0], shR: [-178, 0, 4], elR: [-6, 0, 0], shL: [-15, 0, 30], elL: [-25, 0, 0], hip: [-35, 0, 10], knee: [55, 0, 0] }),
  land: POSES.land,
  flex: full({ spine: [-6, 0, 0], neck: [10, 0, 0], sh: [-25, 0, 48], el: [-105, 0, 0], hip: [-6, 0, 10], knee: [10, 0, 0] }),
  // defender
  dstance: full({ ...DEF_ARMS, spine: [26, 0, 0], neck: [-24, 0, 0], hip: [-55, 0, 24], knee: [90, 0, 0] }),
  dlungeL,
  dlungeR: mirrorPose(dlungeL),
  /** lunging to his right, right hand reaching for the ball that is no longer there */
  bite: mirrorPose(full({ spine: [44, -18, 0], neck: [-30, 0, 0], shL: [-78, 0, 10], elL: [-12, 0, 0], shR: [-10, 0, 45], elR: [-40, 0, 0], hipL: [-28, 0, 52], kneeL: [22, 0, 0], hipR: [-62, 0, 8], kneeR: [98, 0, 0] })),
  stumble: full({ spine: [-18, 22, 0], neck: [6, 0, 0], shL: [-75, 0, 70], elL: [-35, 0, 0], shR: [-40, 0, 80], elR: [-50, 0, 0], hipL: [-72, 0, 18], kneeL: [38, 0, 0], hipR: [12, 0, 12], kneeR: [70, 0, 0] }),
  /** sitting on the court, propped on the hands */
  floor: full({ spine: [-26, 0, 0], neck: [-18, 0, 0], sh: [42, 0, 24], el: [-8, 0, 0], hip: [-105, 0, 16], knee: [55, 0, 0] }),
  /** still sitting, hands on the head */
  shock: full({ spine: [-8, 0, 0], neck: [-14, 0, 0], sh: [-150, 0, 38], el: [-125, 0, 0], hip: [-105, 0, 16], knee: [55, 0, 0] }),
} satisfies Record<string, FullPose>
export type HoopPose = keyof typeof HOOP_POSES
/** Hips above the court when sitting on it. */
export const FLOOR_Y = 0.2

type PoseTrack = Array<[number, HoopPose]>
function poseAt(track: PoseTrack, t: number): FullPose {
  if (t <= track[0][0]) return HOOP_POSES[track[0][1]]
  for (let i = 0; i < track.length - 1; i++) {
    const [t0, p0] = track[i], [t1, p1] = track[i + 1]
    if (t < t1) return p0 === p1 ? HOOP_POSES[p0] : blendPose(HOOP_POSES[p0], HOOP_POSES[p1], smooth((t - t0) / (t1 - t0)))
  }
  return HOOP_POSES[track[track.length - 1][1]]
}

// ── paths: [t, x, z, turn°, lean°] ─────────────────────────────────────────
// turn = degrees turned toward +z from the direction the player normally faces; lean = roll to
// the player's right. `e` = how the segment that ENDS at this key is eased.
interface Key { t: number; v: [number, number, number, number]; e?: 'in' | 'lin' }
function along(keys: Key[], t: number): [number, number, number, number] {
  if (t <= keys[0].t) return keys[0].v
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1]
    if (t < b.t) {
      const u0 = (t - a.t) / (b.t - a.t)
      const u = b.e === 'lin' ? u0 : b.e === 'in' ? Math.pow(u0, 1.5) : smooth(u0)
      return [lerp(a.v[0], b.v[0], u), lerp(a.v[1], b.v[1], u), lerp(a.v[2], b.v[2], u), lerp(a.v[3], b.v[3], u)]
    }
  }
  return keys[keys.length - 1].v
}

const HANDLER_PATH: Key[] = [
  { t: 0, v: [-6.45, 0.25, 8, 0] },
  { t: 1.55, v: [-6.25, 0.3, 8, 4] },
  { t: 1.95, v: [-6.0, -0.6, -25, -14] }, // crossover: goes left
  { t: 2.3, v: [-5.95, -0.7, -10, -3] },
  { t: 2.62, v: [-5.85, -0.35, 5, 0] }, // between the legs
  { t: 2.9, v: [-5.75, 0.45, 22, 12] },
  { t: 3.15, v: [-5.7, 0.5, 10, 3] },
  { t: 3.42, v: [-5.55, -0.5, -32, -18] }, // hard fake left
  { t: 3.72, v: [-5.5, -0.45, -8, 0] },
  { t: 4.08, v: [-4.95, 0.95, 38, 16] }, // behind the back: explodes right, past the defender
  { t: T_OFF, v: [-1.9, 0.3, -12, 0], e: 'in' }, // the drive
  { t: T_SLAM, v: [-0.5, 0, 0, 0], e: 'lin' }, // in the air
  { t: T_DROP, v: [-0.5, 0, 0, 0] },
  { t: T_LAND, v: [-0.62, 0, 0, 0] },
  { t: 7.6, v: [-0.95, 0.1, 150, 0] }, // turns round to look back
  { t: 8.7, v: [-1.3, 0.15, 162, 0] },
]
const HANDLER_POSE: PoseTrack = [
  [0, 'low'], [1.42, 'low'], [1.62, 'hesi'], [1.95, 'lungeL'], [2.3, 'lowM'], [2.62, 'split'], [2.9, 'lungeR'], [3.15, 'low'],
  [3.42, 'lungeL'], [3.72, 'lowM'], [4.08, 'lungeR'], [4.3, 'run'], [5.26, 'run'], [5.4, 'gather'], [T_OFF + 0.04, 'rise'],
  [5.76, 'cock'], [5.92, 'cock'], [T_SLAM, 'slam'], [6.14, 'hang'], [T_DROP + 0.1, 'hang'], [T_LAND, 'land'], [7.05, 'land'], [7.5, 'flex'],
]

const DEFENDER_PATH: Key[] = [
  { t: 0, v: [-4.8, 0.2, 0, 0] },
  { t: 1.55, v: [-4.65, 0.25, 0, 0] },
  { t: 2.0, v: [-4.5, -0.5, -10, 8] }, // slides with the crossover
  { t: 2.35, v: [-4.45, -0.6, -5, 2] },
  { t: 2.95, v: [-4.35, 0.3, 8, -8] }, // back the other way, a step late
  { t: 3.2, v: [-4.3, 0.35, 5, 0] },
  { t: 3.5, v: [-4.55, -0.7, -25, 16] }, // bites on the fake
  { t: 3.8, v: [-4.5, -1.0, -30, 10] },
  { t: T_FALL, v: [-4.3, -1.25, 50, -5] }, // twists back, feet tangled
  { t: 4.6, v: [-4.15, -1.45, 120, 0] }, // sits down
  { t: 6.4, v: [-4.15, -1.45, 138, 0] },
]
const DEFENDER_POSE: PoseTrack = [
  [0, 'dstance'], [1.6, 'dstance'], [2.0, 'dlungeR'], [2.35, 'dstance'], [2.8, 'dlungeL'], [3.2, 'dstance'], [3.5, 'bite'], [3.82, 'bite'],
  [T_FALL, 'stumble'], [4.6, 'floor'], [6.15, 'floor'], [6.6, 'shock'],
]

// ── the dribble ────────────────────────────────────────────────────────────
type Style = 'pound' | 'cross' | 'legs' | 'back'
/** The ball is in `hand` at time t. f / s = where the bounce before it lands (m ahead / to the right of the handler). */
interface Touch { t: number; hand: Hand; f: number; s: number; style: Style }
export const TOUCHES: Touch[] = [
  { t: 0, hand: 'R', f: 0.38, s: 0.36, style: 'pound' },
  { t: 0.55, hand: 'R', f: 0.38, s: 0.36, style: 'pound' },
  { t: 1.1, hand: 'R', f: 0.38, s: 0.36, style: 'pound' },
  { t: 1.58, hand: 'R', f: 0.34, s: 0.4, style: 'pound' },
  { t: 1.98, hand: 'L', f: 0.5, s: 0, style: 'cross' },
  { t: 2.38, hand: 'L', f: 0.36, s: -0.38, style: 'pound' },
  { t: 2.8, hand: 'R', f: 0.02, s: 0, style: 'legs' },
  { t: 3.14, hand: 'R', f: 0.36, s: 0.38, style: 'pound' },
  { t: 3.44, hand: 'L', f: 0.46, s: 0, style: 'cross' },
  { t: 3.74, hand: 'L', f: 0.3, s: -0.4, style: 'pound' },
  { t: 4.08, hand: 'R', f: -0.42, s: 0, style: 'back' },
  { t: 4.5, hand: 'R', f: 0.7, s: 0.36, style: 'pound' },
  { t: 4.92, hand: 'R', f: 0.7, s: 0.36, style: 'pound' },
  { t: 5.3, hand: 'R', f: 0.6, s: 0.3, style: 'pound' },
]
const T_HELD = TOUCHES[TOUCHES.length - 1].t
// share of a dribble the ball spends in the hand at each end, and the moment it meets the court
const IN_HAND = 0.12

const ARM_HIGH = { sh: [-38, 0, 14] as Vec3, el: [-88, 0, 0] as Vec3 }
const ARM_LOW: Record<Style | 'catch', { sh: Vec3; el: Vec3 }> = {
  pound: { sh: [-14, 0, 12], el: [-22, 0, 0] },
  cross: { sh: [-22, 0, -18], el: [-30, 0, 0] },
  legs: { sh: [-5, 0, -8], el: [-25, 0, 0] },
  back: { sh: [30, 0, -6], el: [-35, 0, 0] },
  catch: { sh: [-20, 0, -4], el: [-36, 0, 0] },
}
const mix3 = (a: Vec3, b: Vec3, u: number): Vec3 => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]

function interval(t: number): { i: number; u: number } | null {
  if (t >= T_HELD) return null
  let i = 0
  while (i < TOUCHES.length - 2 && t >= TOUCHES[i + 1].t) i++
  return { i, u: (t - TOUCHES[i].t) / (TOUCHES[i + 1].t - TOUCHES[i].t) }
}
/** How far the pushing hand follows the ball down (0 = up, 1 = arm stretched). */
const pushReach = (u: number): number => (u < 0.2 ? smooth(u / 0.2) : 1 - 0.7 * smooth((u - 0.2) / 0.3))
const catchReach = (u: number): number => (u < 0.5 ? 0.3 : u < 0.8 ? 0.3 + 0.5 * smooth((u - 0.5) / 0.3) : 0.8 * (1 - smooth((u - 0.8) / 0.2)))

/** Put the dribbling arm(s) on top of a body pose. */
function dribbleArms(body: FullPose, t: number): FullPose {
  const out = { ...body }
  const set = (hand: Hand, lowKey: Style | 'catch', reach: number, w: number): void => {
    if (w <= 0) return
    const lo = ARM_LOW[lowKey]
    out[`sh${hand}`] = mix3(body[`sh${hand}`], mix3(ARM_HIGH.sh, lo.sh, reach), w)
    out[`el${hand}`] = mix3(body[`el${hand}`], mix3(ARM_HIGH.el, lo.el, reach), w)
  }
  const iv = interval(t)
  if (!iv) {
    // the last dribble is picked up: the hand stays on the ball while the arms go to the gather
    set(TOUCHES[TOUCHES.length - 1].hand, 'pound', 0, 1 - smooth((t - T_HELD) / 0.12))
    return out
  }
  const a = TOUCHES[iv.i], b = TOUCHES[iv.i + 1], u = iv.u
  if (a.hand === b.hand) set(a.hand, b.style, u < 0.5 ? pushReach(u) : catchReach(u), 1)
  else {
    set(a.hand, b.style, pushReach(u), 1 - smooth((u - 0.45) / 0.4))
    set(b.hand, 'catch', catchReach(u), smooth((u - 0.15) / 0.4))
  }
  return out
}

interface Spot { x: number; z: number; yaw: number; roll: number }
const handlerSpot = (t: number): Spot => {
  const [x, z, turn, lean] = along(HANDLER_PATH, t)
  return { x, z, yaw: Math.PI / 2 - turn * D2R, roll: lean * D2R }
}
const defenderSpot = (t: number): Spot => {
  const [x, z, turn, lean] = along(DEFENDER_PATH, t)
  return { x, z, yaw: -Math.PI / 2 + turn * D2R, roll: lean * D2R }
}

/** Where dribble i (the one that ends at touch i + 1) meets the court. */
function bounceSpot(i: number): BallAnchor {
  const b = TOUCHES[i + 1]
  const h = handlerSpot((TOUCHES[i].t + b.t) / 2)
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw)
  return { at: 'point', x: h.x + b.f * fx - b.s * fz, y: BALL_R, z: h.z + b.f * fz + b.s * fx }
}

// after the dunk: through the net, down to the court, then it bounces away
const T_FREE = T_SLAM + 0.03
const NET_T = 0.14
const NET_Y = RIM.y - 0.5
const G = 9.8
function freeBall(tau: number): BallAnchor {
  if (tau < NET_T) return { at: 'point', x: 0.02 * (tau / NET_T), y: lerp(RIM.y - 0.04, NET_Y, tau / NET_T), z: 0 }
  let s = tau - NET_T
  const drift = 1 - Math.exp(-s * 0.9) // slows down as it rolls
  const x = 0.02 - 0.55 * drift, z = 1.5 * drift
  let v = 3 // falling speed out of the net
  const h = NET_Y - BALL_R
  let fall = (-v + Math.sqrt(v * v + 2 * G * h)) / G
  if (s < fall) return { at: 'point', x, y: NET_Y - v * s - 0.5 * G * s * s, z }
  s -= fall
  v = (v + G * fall) * 0.62
  for (let n = 0; n < 7; n++) {
    fall = 2 * v / G
    if (s < fall) return { at: 'point', x, y: BALL_R + v * s - 0.5 * G * s * s, z }
    s -= fall
    v *= 0.62
  }
  return { at: 'point', x, y: BALL_R, z }
}

function ballAt(t: number): BallState {
  const iv = interval(t)
  if (iv) {
    const a = TOUCHES[iv.i], b = TOUCHES[iv.i + 1], u = iv.u
    const floor = bounceSpot(iv.i)
    if (u < IN_HAND) return { from: { at: 'hand', hand: a.hand }, to: floor, u: 0 }
    if (u < 0.5) return { from: { at: 'hand', hand: a.hand }, to: floor, u: Math.pow((u - IN_HAND) / (0.5 - IN_HAND), 1.25) }
    if (u < 1 - IN_HAND) return { from: floor, to: { at: 'hand', hand: b.hand }, u: 1 - Math.pow(1 - (u - 0.5) / (0.5 - IN_HAND), 1.6) }
    return { from: floor, to: { at: 'hand', hand: b.hand }, u: 1 }
  }
  const hand: BallAnchor = { at: 'hand', hand: 'R' }
  const rim: BallAnchor = { at: 'point', x: RIM.x, y: RIM.y - 0.04, z: RIM.z }
  if (t < T_FREE) return { from: hand, to: rim, u: smooth((t - (T_SLAM - 0.06)) / (T_FREE - (T_SLAM - 0.06))) }
  const p = freeBall(t - T_FREE)
  return { from: p, to: p, u: 0 }
}

function handlerAt(t: number): Baller {
  const s = handlerSpot(t)
  let pose = dribbleArms(poseAt(HANDLER_POSE, t), t)
  // small rock on the size-up, running legs on the drive (the dribbling arm stays on the ball)
  const drive = smooth((t - 4.1) / 0.25) * (1 - smooth((t - 5.22) / 0.2))
  if (drive > 0) {
    const arms = { shR: pose.shR, elR: pose.elR }
    pose = { ...addRun(pose, (t - 4.08) * Math.PI * 2 * 2.9, drive), ...arms }
  }
  const up = t < T_OFF ? 0
    : t < T_SLAM ? JUMP * (1 - Math.pow((T_SLAM - t) / (T_SLAM - T_OFF), 2))
    : t < T_DROP ? JUMP
    : t < T_LAND ? JUMP * (1 - Math.pow((t - T_DROP) / (T_LAND - T_DROP), 2))
    : 0
  const sway = t < 1.5 ? Math.sin(t * 5.7) * 0.03 : 0
  const pitch = 0.22 * smooth((t - 4.1) / 0.3) * (1 - smooth((t - 5.3) / 0.25)) // leans into the drive
    - 0.2 * smooth((t - T_SLAM) / 0.15) * (1 - smooth((t - T_DROP) / 0.3)) // legs swing through under the rim
  return { x: s.x, z: s.z + sway, y: legHeight(pose) + up, yaw: s.yaw, pitch, roll: s.roll, pose }
}

function defenderAt(t: number, h: Baller): Baller {
  const s = defenderSpot(t)
  let pose = poseAt(DEFENDER_POSE, t)
  const fall = smooth((t - T_FALL) / 0.42)
  let y: number
  if (t < T_FALL) {
    // busy feet while he guards
    pose = addRun(pose, t * 15, 0.16 * (1 - smooth((t - 3.4) / 0.3)))
    y = legHeight(pose)
  } else {
    // watches the handler go by from the floor
    const to = Math.atan2(h.x - s.x, h.z - s.z)
    let rel = to - s.yaw
    rel = Math.atan2(Math.sin(rel), Math.cos(rel))
    const look = Math.max(-65, Math.min(65, rel / D2R)) * fall
    pose = { ...pose, neck: [pose.neck[0], look, 0] }
    y = lerp(legHeight(HOOP_POSES.stumble), FLOOR_Y, fall) + 0.05 * Math.sin(Math.PI * Math.min(1, (t - T_FALL) / 0.42)) * (1 - fall)
  }
  const pitch = -0.4 * smooth((t - 3.95) / 0.3) * (1 - smooth((t - 4.35) / 0.4)) // goes over backwards
  return { x: s.x, z: s.z, y, yaw: s.yaw, pitch, roll: s.roll, pose }
}

const otherHand = (h: Hand): Hand => (h === 'L' ? 'R' : 'L')
const mirrorAnchor = (a: BallAnchor): BallAnchor => (a.at === 'hand' ? { at: 'hand', hand: otherHand(a.hand) } : { ...a, z: -a.z })
const mirrorBaller = (b: Baller): Baller => ({ ...b, z: -b.z, yaw: Math.PI - b.yaw, roll: -b.roll, pose: mirrorPose(b.pose) })

/** Everything at time `time` (seconds since the scene started). */
export function hoopsAt(time: number): HoopsState {
  const tt = Math.max(0, time)
  const loop = Math.floor(tt / LOOP)
  const t = tt - loop * LOOP
  const handler = handlerAt(t)
  const defender = defenderAt(t, handler)
  const ball = ballAt(t)
  const grab = smooth((t - (T_SLAM - 0.14)) / 0.14) * (1 - smooth((t - (T_DROP - 0.03)) / 0.1))
  if (loop % 2 === 0) return { handler, defender, ball, grab, hand: 'R', t, loop }
  return {
    handler: mirrorBaller(handler), defender: mirrorBaller(defender),
    ball: { from: mirrorAnchor(ball.from), to: mirrorAnchor(ball.to), u: ball.u },
    grab, hand: 'L', t, loop,
  }
}

// ── direction: slow motion, captions, fade, cameras ────────────────────────
/** 0 … 1 around the dunk (slow motion, camera push). */
export const dunkFocus = (t: number): number => smooth((t - 5.62) / 0.25) * (1 - smooth((t - 6.2) / 0.3))
/** Game speed: a touch slower when the defender goes down, 30 % for the dunk. */
export function timeScale(t: number): number {
  const ankle = smooth((t - 3.95) / 0.15) * (1 - smooth((t - 4.4) / 0.2))
  return 1 - 0.45 * ankle - 0.7 * dunkFocus(t)
}

const CALLS: Array<[number, number, string]> = [
  [1.72, 2.35, 'CROSSOVER'],
  [2.5, 3.05, 'BETWEEN THE LEGS'],
  [3.25, 3.8, 'HESI FAKE'],
  [3.9, 4.4, 'BEHIND THE BACK'],
  [4.4, 5.5, 'ANKLE BREAKER!'],
  [T_SLAM, 7.6, 'SLAM DUNK!'],
]
/** The caption on screen at time t of a loop (or none). */
export function callout(t: number): string {
  for (const [a, b, text] of CALLS) if (t >= a && t < b) return text
  return ''
}

/** 0 … 1: how black the picture is (the loop restarts behind a quick fade). */
export const fadeAt = (t: number): number => Math.max(1 - smooth(t / 0.35), smooth((t - (LOOP - 0.35)) / 0.35))

export interface Shot { pos: Vec3; look: Vec3 }
/**
 * The camera for a state: low from the side for the duel, tracking the drive, under the rim for
 * the dunk, then a cut to behind the defender on the floor. `pull` (0 … 1) steps back on narrow pictures.
 */
export function cameraAt(s: HoopsState, pull = 0): Shot {
  const { t, handler: h, defender: d } = s
  const back = pull * 3
  if (t >= T_CUT) {
    const side = Math.sign(d.z) || -1
    const k = t - T_CUT
    // the defender sits in the near corner of the picture, the handler stands clear of him
    return { pos: [-7.4 + k * 0.22 - back * 0.5, 1.5 + pull * 0.4, side * 1.0], look: [-1.2, 1.25, side * 0.35] }
  }
  const mx = (h.x + d.x) / 2, mz = (h.z + d.z) / 2
  const mixShot = (a: Shot, b: Shot, u: number): Shot => ({ pos: mix3(a.pos, b.pos, u), look: mix3(a.look, b.look, u) })
  const duel: Shot = { pos: [mx - 1.3 + t * 0.45, 1.9 + pull * 0.5, 5.6 + mz * 0.35 + back], look: [mx + 0.1, 0.9, mz * 0.6] }
  const drive: Shot = { pos: [h.x - 2.7, 1.7 + pull * 0.5, 4.6 + h.z * 0.4 + back], look: [h.x + 1.1, 1.45, h.z * 0.5] }
  const k = smooth((t - 5.3) / 1.2)
  const dunk: Shot = { pos: [-2.1 + 0.7 * k, 0.8, 5.3 - 0.6 * k + back], look: [-0.35, 2.3, 0] }
  return mixShot(mixShot(duel, drive, smooth((t - 4.1) / 0.6)), dunk, smooth((t - 5.2) / 0.5))
}
