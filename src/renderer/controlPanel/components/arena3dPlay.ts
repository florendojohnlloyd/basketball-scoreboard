/**
 * arena3dPlay — the choreography of the 3D login volleyball scene (pure maths, no three.js).
 *
 * World: metres. x runs along the court (net at x = 0, BLUE side x < 0, RED side x > 0),
 * z across the court, y up. Six players a side: three at the net (setter, middle, opposite) and
 * three in the back row (the hitter, who digs and then attacks, a libero and a defender).
 * Every PLAY seconds one team
 * attacks: its hitter DIGS the ball to the setter, the setter SETS it, the hitter runs in,
 * JUMPS and SPIKES it over the net past the other side's setter, who jumps to BLOCK; the other
 * hitter runs to where the spike lands and digs it — and that starts the next play the other
 * way. Every third play is a KILL: the spike hits the floor before the digger gets there (a
 * point for the attackers — see scoreAt) and bounces up to that player, who starts the next play.
 * The other eight players move with the play: the front-row player next to the blocker jumps with
 * it (a double block), the rest shuffle, crouch to cover and turn toward the ball; the team that
 * scores throws its arms up for a moment. cameraView() says which TV camera shows each play.
 * Positions inside a play are written in the ATTACKING team's frame: `ax` = distance from
 * the net on the attacker's side (negative = the other side).
 *
 * Bodies are posed with joint angles in degrees (see POSES); the right side mirrors the left.
 * Model space: the player faces +z, arms and legs hang along −y. Shoulder / hip x < 0 swings the
 * limb forward, elbow x < 0 bends the forearm forward / up, knee x > 0 bends the shin back,
 * spine x > 0 leans forward; shoulder / hip z > 0 spreads the limb outward.
 */

export const PLAY = 2.7
export const TEAMS = ['blue', 'red'] as const
export type Team = (typeof TEAMS)[number]
export const ROLES = ['hitter', 'setter', 'middle', 'opposite', 'libero', 'defender'] as const
export type Role = (typeof ROLES)[number]

// body measurements (m) — shared with the 3D model
export const THIGH = 0.45
export const SHIN = 0.45
export const FOOT = 0.06

const SIDES = ['spine', 'neck'] as const
const LIMBS = ['sh', 'el', 'hip', 'knee'] as const
export type Joint = (typeof SIDES)[number] | `${(typeof LIMBS)[number]}${'L' | 'R'}`
export type Vec3 = [number, number, number]
export type FullPose = Record<Joint, Vec3>
export type PoseDef = Partial<Record<(typeof SIDES)[number] | (typeof LIMBS)[number] | Joint, Vec3>>

const POSE_DEFS = {
  ready: { spine: [18, 0, 0], neck: [-12, 0, 0], sh: [-35, 0, 10], el: [-45, 0, 0], hip: [-30, 0, 6], knee: [52, 0, 0] },
  dig: { spine: [38, 0, 0], neck: [-30, 0, 0], sh: [-58, 0, -13], el: [0, 0, 0], hip: [-58, 0, 12], knee: [88, 0, 0] },
  setPrep: { spine: [-4, 0, 0], neck: [-22, 0, 0], sh: [-128, 0, 24], el: [-78, 0, 0], hip: [-14, 0, 4], knee: [24, 0, 0] },
  setPush: { spine: [-8, 0, 0], neck: [-26, 0, 0], sh: [-165, 0, 10], el: [-12, 0, 0], hip: [-4, 0, 3], knee: [6, 0, 0] },
  load: { spine: [42, 0, 0], neck: [-24, 0, 0], sh: [58, 0, 12], el: [-12, 0, 0], hip: [-68, 0, 7], knee: [98, 0, 0] },
  cock: {
    spine: [-20, 18, 0], neck: [-18, 0, 0], hip: [-28, 0, 5], knee: [78, 0, 0],
    shL: [-150, 0, 12], elL: [-14, 0, 0], shR: [-172, 0, 26], elR: [-118, 0, 0],
  },
  // the hitting arm at full stretch: the hand meets the ball here
  reach: {
    spine: [-6, 6, 0], neck: [-22, 0, 0], hip: [-20, 0, 5], knee: [60, 0, 0],
    shL: [-70, 0, 14], elL: [-30, 0, 0], shR: [-166, 0, 10], elR: [-8, 0, 0],
  },
  hit: {
    spine: [32, -10, 0], neck: [4, 0, 0], hip: [-46, 0, 5], knee: [48, 0, 0],
    shL: [-28, 0, 14], elL: [-22, 0, 0], shR: [-60, 0, 8], elR: [-8, 0, 0],
  },
  blockLoad: { spine: [22, 0, 0], neck: [-10, 0, 0], sh: [-95, 0, 16], el: [-75, 0, 0], hip: [-48, 0, 6], knee: [74, 0, 0] },
  block: { spine: [-4, 0, 0], neck: [-12, 0, 0], sh: [-176, 0, 9], el: [-4, 0, 0], hip: [-6, 0, 4], knee: [12, 0, 0] },
  land: { spine: [26, 0, 0], neck: [-10, 0, 0], sh: [-55, 0, 22], el: [-30, 0, 0], hip: [-48, 0, 8], knee: [80, 0, 0] },
  // low defensive crouch, forearms ready
  cover: { spine: [32, 0, 0], neck: [-26, 0, 0], sh: [-42, 0, -4], el: [-28, 0, 0], hip: [-62, 0, 14], knee: [100, 0, 0] },
  cheer: { spine: [-6, 0, 0], neck: [-14, 0, 0], sh: [-162, 0, 26], el: [-28, 0, 0], hip: [-4, 0, 5], knee: [8, 0, 0] },
  // people around the court: officials, coaches, the bench
  stand: { spine: [2, 0, 0], neck: [-3, 0, 0], sh: [-3, 0, 7], el: [-10, 0, 0], hip: [-2, 0, 4], knee: [4, 0, 0] },
  armsCrossed: { spine: [3, 0, 0], neck: [-4, 0, 0], sh: [-32, 0, -14], el: [-108, 0, 0], hip: [-2, 0, 5], knee: [4, 0, 0] },
  sit: { spine: [8, 0, 0], neck: [-8, 0, 0], sh: [-28, 0, 5], el: [-52, 0, 0], hip: [-86, 0, 8], knee: [86, 0, 0] },
} satisfies Record<string, PoseDef>
export type PoseName = keyof typeof POSE_DEFS

/** A pose with every joint filled in (sh / el / hip / knee set both sides). */
export function full(d: PoseDef): FullPose {
  const z: Vec3 = [0, 0, 0]
  const out = { spine: d.spine ?? z, neck: d.neck ?? z } as FullPose
  for (const l of LIMBS) {
    out[`${l}L`] = d[`${l}L`] ?? d[l] ?? z
    out[`${l}R`] = d[`${l}R`] ?? d[l] ?? z
  }
  return out
}
export const POSES: Record<PoseName, FullPose> = Object.fromEntries(
  Object.entries(POSE_DEFS).map(([k, v]) => [k, full(v as PoseDef)]),
) as Record<PoseName, FullPose>

export const smooth = (u: number): number => { const c = Math.max(0, Math.min(1, u)); return c * c * (3 - 2 * c) }
export const lerp = (a: number, b: number, u: number): number => a + (b - a) * u

export function blendPose(a: FullPose, b: FullPose, u: number): FullPose {
  const out = {} as FullPose
  for (const k of Object.keys(a) as Joint[]) out[k] = [lerp(a[k][0], b[k][0], u), lerp(a[k][1], b[k][1], u), lerp(a[k][2], b[k][2], u)]
  return out
}

type Track = Array<[number, PoseName]>
/** Pose along a key-pose track at time c (eased between keys, held at the ends). */
export function poseOnTrack(track: Track, c: number): FullPose {
  if (c <= track[0][0]) return POSES[track[0][1]]
  for (let i = 0; i < track.length - 1; i++) {
    const [t0, p0] = track[i]
    const [t1, p1] = track[i + 1]
    if (c < t1) return p0 === p1 ? POSES[p0] : blendPose(POSES[p0], POSES[p1], smooth((c - t0) / (t1 - t0)))
  }
  return POSES[track[track.length - 1][1]]
}

/** Height of the hips above the feet for a pose (so the feet stay on the floor). */
export function legHeight(p: FullPose): number {
  const r = Math.PI / 180
  const leg = (hip: Vec3, knee: Vec3): number =>
    (THIGH * Math.cos(hip[0] * r) + SHIN * Math.cos((hip[0] + knee[0]) * r)) * Math.cos(hip[2] * r) + FOOT
  return Math.max(leg(p.hipL, p.kneeL), leg(p.hipR, p.kneeR))
}

/** Running arms / legs on top of a pose. */
export function addRun(p: FullPose, phase: number, amount: number): FullPose {
  if (amount <= 0) return p
  const s = Math.sin(phase) * amount
  const kneeUp = (v: number): number => Math.max(0, v) * 55 * amount
  const out = { ...p }
  out.hipL = [p.hipL[0] - 34 * s, p.hipL[1], p.hipL[2]]
  out.hipR = [p.hipR[0] + 34 * s, p.hipR[1], p.hipR[2]]
  out.kneeL = [p.kneeL[0] + kneeUp(Math.sin(phase - 1.2)), p.kneeL[1], p.kneeL[2]]
  out.kneeR = [p.kneeR[0] + kneeUp(Math.sin(phase + Math.PI - 1.2)), p.kneeR[1], p.kneeR[2]]
  out.shL = [p.shL[0] + 38 * s, p.shL[1], p.shL[2]]
  out.shR = [p.shR[0] - 38 * s, p.shR[1], p.shR[2]]
  out.spine = [p.spine[0] + 8 * amount, p.spine[1], p.spine[2]]
  return out
}

// ── the play ──────────────────────────────────────────────────────────────
const BASE_AX = 6.0 // where a hitter waits / digs
const DIG_AX = BASE_AX - 0.4 // where the ball meets the digger's arms
const SETTER_AX = 0.9
const TAKEOFF_AX = 1.9
const CONTACT_AX = 1.6
const CONTACT_Y = 3.1
const SET_Y = 2.4
const DIG_Y = 0.72
const T_SET = 0.9
const T_HIT = 1.75
/** a kill reaches the floor at this time */
export const T_FLOOR = 2.3
const BALL_R = 0.11
const T_RUN = [0.6, 1.3] as const
const T_AIR = [1.38, 2.18] as const
const JUMP = 1.0
const T_BLOCK_AIR = [1.45, 2.15] as const
const BLOCK_JUMP = 0.62

const HITTER: Track = [[0, 'dig'], [0.25, 'dig'], [0.5, 'ready'], [1.2, 'ready'], [1.32, 'load'], [1.42, 'cock'], [1.62, 'cock'], [T_HIT, 'reach'], [1.9, 'hit'], [2.12, 'hit'], [2.3, 'land'], [2.65, 'ready']]
const SETTER: Track = [[0, 'ready'], [0.6, 'ready'], [0.8, 'setPrep'], [0.88, 'setPrep'], [1.0, 'setPush'], [1.15, 'setPush'], [1.55, 'ready']]
const BLOCKER: Track = [[0, 'ready'], [1.25, 'ready'], [1.4, 'blockLoad'], [1.52, 'block'], [2.05, 'block'], [2.22, 'land'], [2.6, 'ready']]
const DEFENDER: Track = [[0, 'ready'], [2.38, 'ready'], [2.55, 'dig'], [PLAY, 'dig']]

/** Lateral lane of play k (where its hitter digs), alternating sides. */
export const laneZ = (k: number): number => (k % 2 === 0 ? -1.6 : 1.6)
const takeoffZ = (k: number): number => laneZ(k) * 0.5

/** turn: radians the body turns away from facing the net, toward +z (to watch the ball). */
export interface PlayerState { x: number; y: number; z: number; pose: FullPose; team: Team; role: Role; turn: number }
export interface PlayState { players: PlayerState[]; ball: { x: number; y: number; z: number }; play: number; t: number }

/** Team side: blue plays on x < 0. */
export const sideSign = (team: Team): number => (team === 'blue' ? -1 : 1)

/** Ball in the attacker's frame at time c of play k: { ax, y, z }. */
export function ballInPlay(k: number, c: number): { ax: number; y: number; z: number } {
  const seg = (a: Vec3, b: Vec3, extra: number, u: number): { ax: number; y: number; z: number } =>
    ({ ax: lerp(a[0], b[0], u), y: lerp(a[1], b[1], u) + 4 * extra * u * (1 - u), z: lerp(a[2], b[2], u) })
  const dig: Vec3 = [DIG_AX, DIG_Y, laneZ(k)]
  const set: Vec3 = [SETTER_AX, SET_Y, 0]
  const contact: Vec3 = [CONTACT_AX, CONTACT_Y, takeoffZ(k)]
  const land: Vec3 = [-DIG_AX, DIG_Y, laneZ(k + 1)]
  if (isPointPlay(k) && c >= T_HIT) {
    // kill: straight down to the floor in front of the digger, then it bounces up to them
    const floor: Vec3 = [-DIG_AX + 1.1, BALL_R, laneZ(k + 1)]
    if (c < T_FLOOR) return seg(contact, floor, 0.34, (c - T_HIT) / (T_FLOOR - T_HIT))
    return seg(floor, land, 0.9, (c - T_FLOOR) / (PLAY - T_FLOOR))
  }
  if (c < T_SET) return seg(dig, set, 2.2, c / T_SET)
  if (c < T_HIT) return seg(set, contact, 1.5, (c - T_SET) / (T_HIT - T_SET))
  return seg(contact, land, 0.25, (c - T_HIT) / (PLAY - T_HIT))
}

/** Everything at time t (seconds since the scene started). */
export function playAt(t: number): PlayState {
  const tt = Math.max(0, t)
  const k = Math.floor(tt / PLAY)
  const c = tt - k * PLAY
  const att: Team = k % 2 === 0 ? 'blue' : 'red'
  const def: Team = att === 'blue' ? 'red' : 'blue'
  const sA = sideSign(att)
  const runPhase = tt * Math.PI * 2 * 2.6

  // attacking hitter
  const hRun = smooth((c - T_RUN[0]) / (T_RUN[1] - T_RUN[0]))
  const hAir = (c - T_AIR[0]) / (T_AIR[1] - T_AIR[0])
  const hAx = c < T_AIR[0] ? lerp(BASE_AX, TAKEOFF_AX, hRun) : lerp(TAKEOFF_AX, CONTACT_AX + 0.1, smooth(hAir))
  const hZ = lerp(laneZ(k), takeoffZ(k), hRun)
  const running = c > T_RUN[0] && c < T_RUN[1] - 0.06 ? Math.sin(Math.PI * (c - T_RUN[0]) / (T_RUN[1] - T_RUN[0])) : 0
  const hitter = addRun(poseOnTrack(HITTER, c), runPhase, running)
  const hY = hAir > 0 && hAir < 1 ? JUMP * 4 * hAir * (1 - hAir) : 0

  // attacking setter
  const setter = poseOnTrack(SETTER, c)

  // blocker (the defending setter): slides to block the hitter's line, leaving the angle open
  const dir = Math.sign(laneZ(k + 1) - takeoffZ(k)) || 1
  const blockZ = takeoffZ(k) - 0.3 * dir
  const slide = smooth((c - 0.9) / 0.4) * (1 - smooth((c - 2.25) / 0.4))
  const bAir = (c - T_BLOCK_AIR[0]) / (T_BLOCK_AIR[1] - T_BLOCK_AIR[0])
  const bY = bAir > 0 && bAir < 1 ? BLOCK_JUMP * 4 * bAir * (1 - bAir) : 0

  // defending hitter: from where it landed after its own attack to where this spike comes down
  const prevAx = k === 0 ? BASE_AX : CONTACT_AX + 0.1
  const prevZ = k === 0 ? laneZ(k + 1) : takeoffZ(k - 1)
  const dMove = smooth(c / 1.4)
  const dRun = k > 0 && c < 1.3 ? Math.sin(Math.PI * Math.min(1, c / 1.3)) : 0
  const defender = addRun(poseOnTrack(DEFENDER, c), runPhase + 1.3, dRun)

  const b = ballInPlay(k, c)
  const ball = { x: sA * b.ax, y: b.y, z: b.z }

  // the team that just scored throws its arms up (from the kill until early in the next play)
  const cheerOf = (team: Team): number => {
    if (isPointPlay(k) && team === att) return smooth((c - T_FLOOR) / 0.2)
    if (k > 0 && isPointPlay(k - 1) && team === def) return 1 - smooth((c - 0.3) / 0.45)
    return 0
  }
  const P = (team: Team, role: Role, ax: number, z: number, pose0: FullPose, jump = 0, turn = 0, hop = 0): PlayerState => {
    const ch = cheerOf(team)
    const pose = ch > 0 ? blendPose(pose0, POSES.cheer, role === 'hitter' ? ch * 0.6 : ch) : pose0
    const up = ch > 0 && role !== 'hitter' ? Math.abs(Math.sin(tt * 9 + hop)) * 0.16 * ch : 0
    return { team, role, pose, x: sideSign(team) * ax, z, y: legHeight(pose) + jump + up, turn }
  }
  const players = [
    P(att, 'hitter', hAx, hZ, hitter, hY),
    P(att, 'setter', SETTER_AX, 0, setter),
    P(def, 'setter', SETTER_AX - 0.3 * slide, lerp(0, blockZ, slide), poseOnTrack(BLOCKER, c), bY),
    P(def, 'hitter', lerp(prevAx, BASE_AX, dMove), lerp(prevZ, laneZ(k + 1), dMove), defender),
  ]

  // ── the other eight: they start and end every play at home, so the roles can swap ──
  const s = Math.sign(laneZ(k)) // the side of the court the attack comes down
  const bump = (u: number): number => (u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0)
  const out = 1 - smooth((c - 2.2) / 0.45)
  const env = smooth((c - 0.95) / 0.4) * out // moved for the attack
  const early = smooth((c - 0.5) / 0.6) * out // the attackers' back row moves up sooner
  const crouch = smooth((c - 1.35) / 0.3) * (1 - smooth((c - 2.3) / 0.3))
  const shuffle = 0.4 * (bump((c - 0.95) / 0.4) + bump((c - 2.2) / 0.45))
  const b2Air = (c - 0.03 - T_BLOCK_AIR[0]) / (T_BLOCK_AIR[1] - T_BLOCK_AIR[0])
  const b2Y = b2Air > 0 && b2Air < 1 ? BLOCK_JUMP * 0.94 * 4 * b2Air * (1 - b2Air) : 0
  const watch = (z: number, amount = 1): number => 0.75 * Math.tanh((ball.z - z) / 3) * amount
  const coverPose = (phase: number, run = shuffle): FullPose =>
    addRun(blendPose(POSES.ready, POSES.cover, crouch), runPhase + phase, run)
  for (const team of [att, def] as Team[]) {
    const attacking = team === att
    const phase0 = team === 'blue' ? 0 : 2.3 // each player keeps its own rhythm whatever its team is doing
    for (const role of ['middle', 'opposite'] as const) {
      const z0 = WING_Z[role]
      const near = Math.sign(z0) === s
      const ph = phase0 + (role === 'middle' ? 1.7 : 3.4)
      const sway = Math.sin(tt * 1.9 + ph) * 0.05
      if (!attacking && near) {
        // second blocker: closes the block next to the setter and jumps with it
        const z = lerp(z0, blockZ + BLOCK_GAP * s, slide)
        players.push(P(team, role, lerp(WING_AX, SETTER_AX - 0.3, slide), z + sway * (1 - slide), addRun(poseOnTrack(BLOCKER, c - 0.03), runPhase + ph, shuffle * 0.6), b2Y, watch(z, 1 - slide), ph))
      } else {
        // off the net to cover: behind the hitter (attack) or for the tip / sharp angle (defence)
        const ax = lerp(WING_AX, attacking ? (near ? 2.5 : 2.2) : 2.8, env)
        const z = lerp(z0, z0 * (attacking && near ? 1 : 0.8), env) + sway
        players.push(P(team, role, ax, z, coverPose(ph), 0, watch(z), ph))
      }
    }
    for (const role of ['libero', 'defender'] as const) {
      const z0 = BACK_Z[role]
      const near = Math.sign(z0) === s
      const ph = phase0 + (role === 'libero' ? 5.1 : 6.8)
      const sway = Math.sin(tt * 1.6 + ph) * 0.06
      const e = attacking ? early : env
      // attackers move up behind their hitter; defenders close the gap next to the digger
      const ax = lerp(BACK_AX, attacking ? 5.3 : (near ? 6.2 : 6.9), e)
      const z = lerp(z0, z0 * (attacking ? 0.8 : near ? 0.72 : 1.05), e) + sway
      const run = attacking ? 0.4 * (bump((c - 0.5) / 0.6) + bump((c - 2.2) / 0.45)) : shuffle
      players.push(P(team, role, ax, z, coverPose(ph, run), 0, watch(z), ph))
    }
  }
  return { players, ball, play: k, t: c }
}

/** Home spots of the players who are not in the dig, set, spike, block chain. */
export const WING_AX = 1.35
export const WING_Z = { middle: 2.7, opposite: -2.7 } as const
export const BACK_AX = 6.7
export const BACK_Z = { libero: 3.1, defender: -3.1 } as const
/** Distance between the two blockers' bodies (m). */
export const BLOCK_GAP = 0.78

// ── TV cameras ────────────────────────────────────────────────────────────
export interface CameraView { view: 'behind' | 'side'; end: Team }
/**
 * Which camera shows play k: three plays from behind one baseline (the end of the team that
 * attacks first in that stretch), then two from the side; the baseline camera swaps ends each time.
 */
export function cameraView(k: number): CameraView {
  const i = ((k % 5) + 5) % 5
  const start = k - i + (i < 3 ? 0 : 3)
  return { view: i < 3 ? 'behind' : 'side', end: start % 2 === 0 ? 'blue' : 'red' }
}

export const NET_TOP = 2.43

// ── score ─────────────────────────────────────────────────────────────────
/** Every third play the spike is a kill (the attacking team scores). */
export const isPointPlay = (k: number): boolean => k % 3 === 2
/** A set is played to this many points, then the score starts again. */
export const SET_POINTS = 15

export interface ScoreState { blue: number; red: number; set: number; lastPoint: number; lastTeam: Team | null }

/** Score at time t: a point counts when the kill hits the floor. lastPoint = seconds since then. */
export function scoreAt(t: number): ScoreState {
  const tt = Math.max(0, t)
  let blue = 0, red = 0, set = 1
  let lastPoint = Infinity
  let lastTeam: Team | null = null
  const k = Math.floor(tt / PLAY)
  for (let i = 2; i <= k; i += 3) {
    const at = i * PLAY + T_FLOOR
    if (at > tt) break
    const team: Team = i % 2 === 0 ? 'blue' : 'red'
    if (team === 'blue') blue++; else red++
    lastPoint = tt - at
    lastTeam = team
    if (blue >= SET_POINTS || red >= SET_POINTS) {
      // set over: the next point starts a new set (show the winning score until then)
      if (i + 3 <= k && (i + 3) * PLAY + T_FLOOR <= tt) { blue = 0; red = 0; set++ }
    }
  }
  return { blue, red, set, lastPoint, lastTeam }
}

// ── console-style replay effects ─────────────────────────────────────────
/** 0 … 1: how much the camera focuses on the spike (ramps in before contact, out after). */
export function spikeFocus(c: number): number {
  return smooth((c - 1.4) / 0.3) * (1 - smooth((c - 2.0) / 0.3))
}
/** Game speed: slow motion around the spike (down to 30 %). */
export const timeScale = (c: number): number => 1 - 0.7 * spikeFocus(c)
/** The moment of the spike contact inside a play (s). */
export const T_CONTACT = 1.75
