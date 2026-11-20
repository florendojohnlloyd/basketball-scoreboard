/**
 * LoginArena3D — a real-time 3D volleyball match on the login screen (three.js), shown while no
 * game is picked. Nothing to play: two teams of six run the dig → set → jump spike → block play
 * over and over (choreography in arena3dPlay.ts), filmed like a TV broadcast / console sports game:
 *  - sculpted, skinned athletes modelled in Blender (shared/models/athlete.glb, source .blend next
 *    to it): V-neck jersey with swooshes, number on chest and back, surname on the back, shorts,
 *    elbow and knee pads, crew socks, sneakers, ponytail; every player has its own number, skin and
 *    hair colour; the libero wears another colour. If the model can't load, the older figures built
 *    from tapered limbs below are used instead
 *  - a referee on the stand at the net post, two line judges, both benches with reserves and a
 *    coach, the scorer's table, bleachers full of fans on both sides (they jump when their team
 *    scores), LED boards and a big scoreboard on each end wall
 *  - cameras: an elevated camera behind one baseline and the side broadcast camera, cutting every
 *    few plays; every spike gets slow motion, a push-in, a light trail and an impact flash
 *  - a TV score bug (HTML) on top of the picture, written straight to the DOM from the render loop
 * 🏀 / 🏐 below still start the real games.
 *
 * Kept light for office PCs: each athlete is a dozen merged meshes sharing ONE material, the
 * seated people are baked into a single mesh, the crowd is instanced, only the key light casts
 * shadows, the pixel ratio is capped.
 *
 * three.js is loaded on demand (its own chunk), so the login form shows first. Without WebGL
 * (old GPU driver, tests) it falls back to the drawn LoginShowcase. "Reduce motion" renders one
 * still frame. Rendering pauses while the window is hidden; everything is disposed on unmount.
 */
import React, { useEffect, useRef, useState } from 'react'
import type * as THREE_NS from 'three'
import { LoginShowcase } from './LoginShowcase'
import {
  playAt, scoreAt, spikeFocus, timeScale, cameraView, sideSign, legHeight, blendPose, POSES, T_CONTACT, PLAY, NET_TOP, THIGH, SHIN, ROLES,
  type FullPose, type Joint, type Team, type Role, type ScoreState,
} from './arena3dPlay'

export type THREE = typeof THREE_NS
export type Keep = (d: { dispose: () => void }) => void
type Geo = THREE_NS.BufferGeometry

/** True when this browser can make a WebGL context. */
export function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch { return false }
}

export function reducedMotion(): boolean {
  try { return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false } catch { return false }
}

export const HIP_UP = 0.05 // root (pelvis) sits this far above the hip joints

// ── who is on the court ─────────────────────────────────────────────────────
export type HairStyle = 'short' | 'buzz' | 'fade' | 'curly' | 'bun' | 'quiff' | 'bald'
/** One player: shirt number, surname, skin tone, hair, height (1 = 1.90 m). */
export interface Look { n: number; name: string; skin: number; hair: number; style: HairStyle; h: number }
export const SKIN = { fair: 0xefbf98, light: 0xe0a67a, tan: 0xc98a58, olive: 0xb17a4a, brown: 0x87512c, dark: 0x5e3822 }
export const HAIR = { black: 0x15120f, dark: 0x2a1c12, brown: 0x4a2f1b, sand: 0x8a6a3c, blond: 0xb8985a, auburn: 0x6a3018, grey: 0x8b8b8b }
export const LOOKS: Record<`${Team}-${Role}`, Look> = {
  'blue-hitter': { n: 4, name: 'REYES', skin: SKIN.tan, hair: HAIR.black, style: 'fade', h: 1.02 },
  'blue-setter': { n: 1, name: 'NAVARRO', skin: SKIN.light, hair: HAIR.dark, style: 'short', h: 0.98 },
  'blue-middle': { n: 8, name: 'OKAFOR', skin: SKIN.dark, hair: HAIR.black, style: 'buzz', h: 1.05 },
  'blue-opposite': { n: 11, name: 'LINDQVIST', skin: SKIN.fair, hair: HAIR.blond, style: 'quiff', h: 1.03 },
  'blue-libero': { n: 5, name: 'TANAKA', skin: SKIN.light, hair: HAIR.black, style: 'short', h: 0.93 },
  'blue-defender': { n: 13, name: 'MORETTI', skin: SKIN.olive, hair: HAIR.brown, style: 'curly', h: 1.0 },
  'red-hitter': { n: 7, name: 'DELGADO', skin: SKIN.olive, hair: HAIR.dark, style: 'quiff', h: 1.02 },
  'red-setter': { n: 9, name: 'KOWALSKI', skin: SKIN.fair, hair: HAIR.sand, style: 'short', h: 0.99 },
  'red-middle': { n: 2, name: 'BAPTISTE', skin: SKIN.brown, hair: HAIR.black, style: 'fade', h: 1.06 },
  'red-opposite': { n: 14, name: 'HARGROVE', skin: SKIN.light, hair: HAIR.auburn, style: 'buzz', h: 1.03 },
  'red-libero': { n: 6, name: 'SANTOS', skin: SKIN.tan, hair: HAIR.black, style: 'bun', h: 0.94 },
  'red-defender': { n: 10, name: 'ABARA', skin: SKIN.dark, hair: HAIR.black, style: 'curly', h: 1.0 },
}
const RESERVES: Record<Team, Look[]> = {
  blue: [
    { n: 3, name: 'VEGA', skin: SKIN.brown, hair: HAIR.black, style: 'buzz', h: 1 },
    { n: 12, name: 'HOLM', skin: SKIN.fair, hair: HAIR.sand, style: 'short', h: 1 },
    { n: 17, name: 'CRUZ', skin: SKIN.tan, hair: HAIR.dark, style: 'fade', h: 1 },
  ],
  red: [
    { n: 15, name: 'IBARRA', skin: SKIN.olive, hair: HAIR.black, style: 'short', h: 1 },
    { n: 18, name: 'MENSAH', skin: SKIN.dark, hair: HAIR.black, style: 'fade', h: 1 },
    { n: 21, name: 'NOVAK', skin: SKIN.light, hair: HAIR.brown, style: 'quiff', h: 1 },
  ],
}

interface TeamKit { shirt: number; panel: number; trim: number; shorts: number; stripe: number; ink: string; shoe: number }
const TEAM_KIT: Record<Team, TeamKit> = {
  blue: { shirt: 0x1746c9, panel: 0x0f1d4a, trim: 0xf1f5f9, shorts: 0x0f1d4a, stripe: 0xf1f5f9, ink: '#ffffff', shoe: 0xf4f4f5 },
  // black kit with red swooshes and trim (the team's reference design)
  red: { shirt: 0x16181d, panel: 0xc21a1a, trim: 0xc21a1a, shorts: 0x16181d, stripe: 0xc21a1a, ink: '#ffffff', shoe: 0xf4f4f5 },
}
/** The libero wears a jersey that stands out from the team's. */
const LIBERO_KIT: Record<Team, TeamKit> = {
  blue: { shirt: 0xf2c318, panel: 0x101c44, trim: 0x101c44, shorts: 0x101c44, stripe: 0xf2c318, ink: '#101c44', shoe: 0xf4f4f5 },
  red: { shirt: 0xeef0f3, panel: 0xc21a1a, trim: 0xc21a1a, shorts: 0x16181d, stripe: 0xc21a1a, ink: '#7f1010', shoe: 0xf4f4f5 },
}

// ── textures drawn on a canvas ──────────────────────────────────────────────
function courtTexture(T: THREE): THREE_NS.CanvasTexture {
  const ppm = 64 // pixels per metre
  const W = 30, H = 18 // floor size (m)
  const c = document.createElement('canvas')
  c.width = W * ppm; c.height = H * ppm
  const g = c.getContext('2d')!
  // free zone (sport flooring)
  g.fillStyle = '#1b4f7d'; g.fillRect(0, 0, c.width, c.height)
  // playing court 18 × 9: warm wood, a slightly deeper front zone, plank seams
  const x0 = (W - 18) / 2 * ppm, y0 = (H - 9) / 2 * ppm
  g.fillStyle = '#cf8a45'; g.fillRect(x0, y0, 18 * ppm, 9 * ppm)
  g.fillStyle = '#c47a37'; g.fillRect(x0 + 6 * ppm, y0, 6 * ppm, 9 * ppm)
  const r = rng(11)
  for (let y = 0; y < 9 * ppm; y += 8) {
    g.globalAlpha = 0.05 + r() * 0.07
    g.fillStyle = r() < 0.5 ? '#3b1d05' : '#ffe3b5'
    g.fillRect(x0, y0 + y, 18 * ppm, 8)
    g.globalAlpha = 0.16; g.fillStyle = '#3b1d05'
    for (let x = r() * 90; x < 18 * ppm; x += 70 + r() * 90) g.fillRect(x0 + x, y0 + y, 1.5, 8)
  }
  g.globalAlpha = 1
  // lines (5 cm)
  g.strokeStyle = '#f8fafc'; g.lineWidth = 0.05 * ppm
  g.strokeRect(x0, y0, 18 * ppm, 9 * ppm)
  for (const m of [6, 9, 12]) { g.beginPath(); g.moveTo(x0 + m * ppm, y0); g.lineTo(x0 + m * ppm, y0 + 9 * ppm); g.stroke() }
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function netTexture(T: THREE): THREE_NS.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1024; c.height = 128
  const g = c.getContext('2d')!
  g.clearRect(0, 0, c.width, c.height)
  g.strokeStyle = 'rgba(15,23,42,0.85)'; g.lineWidth = 1.6
  for (let x = 0; x <= c.width; x += 10) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, c.height); g.stroke() }
  for (let y = 0; y <= c.height; y += 10) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke() }
  g.fillStyle = '#f8fafc'; g.fillRect(0, 0, c.width, 9); g.fillRect(0, c.height - 6, c.width, 6)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}

function ballTexture(T: THREE): THREE_NS.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256; c.height = 128
  const g = c.getContext('2d')!
  const cols = ['#facc15', '#f8fafc', '#1d4ed8', '#f8fafc', '#facc15', '#f8fafc', '#1d4ed8', '#f8fafc']
  // curved panels: stripes that bend with the latitude
  for (let x = 0; x < c.width; x++) {
    for (let y = 0; y < c.height; y += 2) {
      const lat = (y / c.height - 0.5) * Math.PI
      const i = Math.floor(((x / c.width) * 8 + Math.sin(lat * 2) * 0.6 + 8) % 8)
      g.fillStyle = cols[i]; g.fillRect(x, y, 1, 2)
    }
  }
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}

export type Rect = [number, number, number, number] // u0, v0, u1, v1
export interface PrintAtlas { texture: THREE_NS.CanvasTexture; front: (n: number, ink: string) => Rect; back: (n: number, name: string, ink: string) => Rect }
/** One texture with every shirt print: chest numbers, and surname + number for the back. */
export function printAtlas(T: THREE): PrintAtlas {
  const CELL = 128, N = 8
  const c = document.createElement('canvas')
  c.width = CELL * N; c.height = CELL * N
  const g = c.getContext('2d')!
  g.textAlign = 'center'; g.textBaseline = 'middle'
  let used = 0
  const cell = (draw: (x: number, y: number) => void): Rect => {
    const i = used++ % (N * N)
    const cx = (i % N) * CELL, cy = Math.floor(i / N) * CELL
    draw(cx, cy)
    return [cx / c.width, 1 - (cy + CELL) / c.height, (cx + CELL) / c.width, 1 - cy / c.height]
  }
  const num = (n: number, ink: string, x: number, y: number, px: number): void => {
    g.font = `900 ${px}px "Arial Narrow", "Arial Black", Impact, sans-serif`
    g.lineWidth = px / 11; g.strokeStyle = ink === '#ffffff' ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.5)'
    g.strokeText(String(n), x, y); g.fillStyle = ink; g.fillText(String(n), x, y)
  }
  const texture = new T.CanvasTexture(c)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  return {
    texture,
    front: (n, ink) => cell((x, y) => num(n, ink, x + CELL / 2, y + CELL / 2 + 4, 104)),
    back: (n, name, ink) => cell((x, y) => {
      g.font = '800 30px "Arial Narrow", Arial, sans-serif'
      g.fillStyle = ink
      g.fillText(name, x + CELL / 2, y + 18, CELL - 8)
      num(n, ink, x + CELL / 2, y + 82, 90)
    }),
  }
}

// ── geometry merging: many parts → one draw call ────────────────────────────
interface Piece {
  g: Geo
  m?: THREE_NS.Matrix4
  /** vertex colour (a hex, or picked per vertex from the part's own coordinates); omit to keep the geometry's */
  color?: number | ((x: number, y: number, z: number) => number)
  rough?: number
  uv?: Rect
}
/** Merge parts into one geometry with position, normal, colour, roughness (and uv on request). */
function merge(T: THREE, pieces: Piece[], withUv = false): Geo {
  let nv = 0, ni = 0
  for (const p of pieces) { const n = p.g.getAttribute('position').count; nv += n; ni += p.g.index ? p.g.index.count : n }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), C = new Float32Array(nv * 3), R = new Float32Array(nv)
  const UV = withUv ? new Float32Array(nv * 2) : null
  const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni)
  const v = new T.Vector3(), nm = new T.Matrix3(), col = new T.Color()
  let vo = 0, io = 0
  for (const p of pieces) {
    const pos = p.g.getAttribute('position'), nor = p.g.getAttribute('normal'), uv = p.g.getAttribute('uv')
    const c0 = p.g.getAttribute('color'), r0 = p.g.getAttribute('aRough')
    if (p.m) nm.getNormalMatrix(p.m)
    for (let i = 0; i < pos.count; i++) {
      const o = (vo + i) * 3
      v.fromBufferAttribute(pos, i)
      if (p.color !== undefined) {
        col.setHex(typeof p.color === 'number' ? p.color : p.color(v.x, v.y, v.z))
        C[o] = col.r; C[o + 1] = col.g; C[o + 2] = col.b
      } else if (c0) { C[o] = c0.getX(i); C[o + 1] = c0.getY(i); C[o + 2] = c0.getZ(i) } else { C[o] = C[o + 1] = C[o + 2] = 1 }
      R[vo + i] = p.rough ?? (r0 ? r0.getX(i) : 0.7)
      if (p.m) v.applyMatrix4(p.m)
      P[o] = v.x; P[o + 1] = v.y; P[o + 2] = v.z
      if (nor) {
        v.fromBufferAttribute(nor, i)
        if (p.m) v.applyMatrix3(nm).normalize()
        N[o] = v.x; N[o + 1] = v.y; N[o + 2] = v.z
      }
      if (UV && uv) {
        const [u0, v0, u1, v1] = p.uv ?? [0, 0, 1, 1]
        UV[(vo + i) * 2] = u0 + uv.getX(i) * (u1 - u0)
        UV[(vo + i) * 2 + 1] = v0 + uv.getY(i) * (v1 - v0)
      }
    }
    if (p.g.index) { const ix = p.g.index; for (let i = 0; i < ix.count; i++) I[io++] = ix.getX(i) + vo } else { for (let i = 0; i < pos.count; i++) I[io++] = vo + i }
    vo += pos.count
  }
  const out = new T.BufferGeometry()
  out.setAttribute('position', new T.BufferAttribute(P, 3))
  out.setAttribute('normal', new T.BufferAttribute(N, 3))
  out.setAttribute('color', new T.BufferAttribute(C, 3))
  out.setAttribute('aRough', new T.BufferAttribute(R, 1))
  if (UV) out.setAttribute('uv', new T.BufferAttribute(UV, 2))
  out.setIndex(new T.BufferAttribute(I, 1))
  out.computeBoundingSphere()
  return out
}

/** One PBR material for every body: colour and roughness come from the vertices (skin, cloth, rubber …). */
export function bodyMaterial(T: THREE): THREE_NS.MeshStandardMaterial {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, envMapIntensity: 0.4 })
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aRough;\nvarying float vRough;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRough = aRough;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRough;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vRough;')
  }
  return m
}

// ── a jointed, realistically proportioned athlete (1.90 m at scale 1) ───────
export interface Figure { root: THREE_NS.Group; joints: Record<Joint, THREE_NS.Object3D>; meshes: THREE_NS.Mesh[]; h: number }
export interface Kit {
  skin: number; hair: number; style: HairStyle
  shirt: number; panel: number; trim: number
  shorts: number; stripe: number
  legs: 'shorts' | 'pants'; sleeves: 'cap' | 'long'
  pads: number | null; shoe: number; sole: number
  front?: Rect; back?: Rect
  flag?: boolean
  /** muscle: how thick the limbs, shoulders and chest are (1 = slim, the default) */
  build?: number
  h: number
}
type Profile = Array<[number, number]> // [radius, y] from the bottom up

const TORSO: Profile = [[0.001, -0.06], [0.135, -0.05], [0.158, 0], [0.162, 0.08], [0.176, 0.2], [0.194, 0.31], [0.198, 0.39], [0.182, 0.45], [0.125, 0.495], [0.07, 0.525], [0.001, 0.535]]
const TORSO_DEPTH = 0.63
const torsoR = (y: number): number => {
  for (let i = 0; i < TORSO.length - 1; i++) {
    const [r0, y0] = TORSO[i], [r1, y1] = TORSO[i + 1]
    if (y <= y1) return r0 + (r1 - r0) * Math.max(0, (y - y0) / (y1 - y0))
  }
  return 0.05
}
const PELVIS: Profile = [[0.001, -0.16], [0.1, -0.15], [0.172, -0.06], [0.174, 0.02], [0.164, 0.09], [0.001, 0.1]]
const UPPER_ARM: Profile = [[0.001, -0.345], [0.043, -0.33], [0.047, -0.28], [0.056, -0.19], [0.061, -0.11], [0.058, -0.03], [0.001, 0.01]]
const FOREARM: Profile = [[0.001, -0.29], [0.027, -0.28], [0.033, -0.23], [0.045, -0.12], [0.049, -0.06], [0.046, -0.005], [0.001, 0.03]]
const THIGH_P: Profile = [[0.001, -THIGH - 0.05], [0.06, -THIGH - 0.02], [0.066, -THIGH + 0.06], [0.086, -0.25], [0.1, -0.12], [0.098, -0.02], [0.001, 0.04]]
const SHORT_LEG: Profile = [[0.1, -0.3], [0.112, -0.29], [0.114, -0.12], [0.106, 0], [0.001, 0.05]]
const SHIN_P: Profile = [[0.001, -SHIN + 0.01], [0.033, -SHIN + 0.025], [0.041, -SHIN + 0.1], [0.06, -0.2], [0.064, -0.12], [0.06, -0.03], [0.001, 0.045]]

/** Builds people; templates are shared between all of them and thrown away after the bake. */
export function figureFactory(T: THREE, bodyMat: THREE_NS.Material, printMat: THREE_NS.Material, keep: Keep): {
  build: (kit: Kit, shadows: boolean, kept?: boolean) => Figure
  done: () => void
} {
  const tpl = new Map<string, Geo>()
  const geo = (k: string, make: () => Geo): Geo => { let g = tpl.get(k); if (!g) { g = make(); tpl.set(k, g) } return g }
  const lathe = (k: string, p: Profile, seg = 12): Geo => geo(k, () => new T.LatheGeometry(p.map(([r, y]) => new T.Vector2(r, y)), seg))
  const sphere = (seg = 12): Geo => geo(`s${seg}`, () => new T.SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.7))))
  const box = (): Geo => geo('box', () => new T.BoxGeometry(1, 1, 1))
  const cyl = (): Geo => geo('cyl', () => new T.CylinderGeometry(1, 1, 1, 12))
  const capG = (len: number): Geo => geo(`cap${len}`, () => new T.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * len))
  const e = new T.Euler(), q = new T.Quaternion(), p3 = new T.Vector3(), s3 = new T.Vector3()
  /** position, scale, rotation (radians) → matrix */
  const mat = (x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0): THREE_NS.Matrix4 =>
    new T.Matrix4().compose(p3.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s3.set(sx, sy, sz))
  const mix = (a: number, b: number, u: number): number => new T.Color(a).lerp(new T.Color(b), u).getHex()

  const build = (k: Kit, shadows: boolean, kept = true): Figure => {
    const meshes: THREE_NS.Mesh[] = []
    const seg = (parent: THREE_NS.Object3D, pieces: Piece[]): void => {
      const g = merge(T, pieces); if (kept) keep(g)
      const m = new T.Mesh(g, bodyMat)
      m.castShadow = shadows
      parent.add(m); meshes.push(m)
    }
    const joint = (parent: THREE_NS.Object3D, x: number, y: number, z: number): THREE_NS.Group => {
      const j = new T.Group(); j.position.set(x, y, z); parent.add(j); return j
    }
    const SKIN_R = 0.62, CLOTH_R = 0.82, SHOE_R = 0.42, HAIR_R = 0.62
    const shade = mix(k.skin, 0x3a1c10, 0.28) // lips, nostril shadow
    const pants = k.legs === 'pants'
    // B thickens the limbs; W widens the frame (shoulders, chest, hips) by half as much
    const B = k.build ?? 1, W = 1 + (B - 1) * 0.55

    const root = new T.Group()
    seg(root, [{ g: lathe('pelvis', PELVIS, 16), m: mat(0, 0, 0, W, 1, 0.7 * W), color: k.shorts, rough: CLOTH_R }])

    // ── torso: V shape, side panels, collar; the neck and trapezius in skin ──
    const spine = joint(root, 0, 0.05, 0)
    const shirt = (x: number, y: number, z: number): number =>
      y > 0.488 ? k.trim : y < 0.4 && y > -0.04 && Math.abs(z) < Math.abs(x) * 0.52 ? k.panel : k.shirt
    seg(spine, [
      { g: lathe('torso', TORSO, 20), m: mat(0, 0, 0, W, 1, TORSO_DEPTH * W), color: shirt, rough: CLOTH_R },
      // chest and shoulder-blade volume under the shirt
      { g: sphere(), m: mat(0, 0.33, 0.035 * W, 0.165 * W, 0.1, 0.1 * W), color: k.shirt, rough: CLOTH_R },
      { g: sphere(), m: mat(0, 0.34, -0.03 * W, 0.17 * W, 0.12, 0.1 * W), color: k.shirt, rough: CLOTH_R },
      { g: lathe('neck', [[0.085, -0.035], [0.064, 0.015], [0.058, 0.08], [0.058, 0.13]], 12), m: mat(0, 0.505, -0.005, W, 1, W), color: k.skin, rough: SKIN_R },
    ])
    if (k.front || k.back) {
      const print = (rect: Rect, w: number, h: number, cy: number, back: boolean): Piece => {
        // a patch that follows the curve of the chest / back
        const g = new T.PlaneGeometry(w, h, 8, 3)
        const pos = g.getAttribute('position')
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), y = pos.getY(i) + cy
          const r = torsoR(y)
          pos.setXYZ(i, x, y, r * TORSO_DEPTH * W * Math.sqrt(Math.max(0.05, 1 - (x / (r * W)) ** 2)) + 0.024)
        }
        g.computeVertexNormals()
        tpl.set(`print${tpl.size}`, g)
        return { g, m: back ? mat(0, 0, 0, 1, 1, 1, 0, Math.PI, 0) : undefined, uv: rect, color: 0xffffff, rough: CLOTH_R }
      }
      const pieces: Piece[] = []
      if (k.front) pieces.push(print(k.front, 0.15, 0.15, 0.3, false))
      if (k.back) pieces.push(print(k.back, 0.31, 0.31, 0.275, true))
      const g = merge(T, pieces, true); if (kept) keep(g)
      const m = new T.Mesh(g, printMat)
      spine.add(m); meshes.push(m)
    }

    // ── head: normal size, a quiet face ──
    const neck = joint(spine, 0, 0.53, 0)
    const HY = 0.165 // head centre above the neck joint (the head group is scaled up a touch)
    const head: Piece[] = [
      { g: sphere(18), m: mat(0, HY, 0, 0.09, 0.118, 0.102), color: k.skin, rough: SKIN_R },
      { g: sphere(), m: mat(0, HY - 0.062, 0.016, 0.07, 0.062, 0.078), color: k.skin, rough: SKIN_R }, // jaw + chin
      { g: sphere(8), m: mat(0, HY - 0.018, 0.1, 0.013, 0.026, 0.017), color: k.skin, rough: SKIN_R }, // nose
      { g: box(), m: mat(0, HY - 0.062, 0.089, 0.036, 0.006, 0.012), color: shade, rough: 0.5 }, // mouth
    ]
    for (const side of [-1, 1]) {
      head.push(
        { g: sphere(8), m: mat(0.034 * side, HY + 0.012, 0.087, 0.013, 0.008, 0.008), color: 0xe9e4de, rough: 0.3 },
        { g: sphere(8), m: mat(0.034 * side, HY + 0.012, 0.091, 0.0065, 0.007, 0.005), color: 0x1c130d, rough: 0.25 },
        { g: box(), m: mat(0.035 * side, HY + 0.031, 0.09, 0.03, 0.006, 0.012, 0, 0, -0.1 * side), color: mix(k.hair, k.skin, 0.2), rough: HAIR_R },
        { g: sphere(8), m: mat(0.09 * side, HY - 0.005, 0, 0.012, 0.027, 0.018), color: k.skin, rough: SKIN_R },
      )
    }
    const hair = (len: number, lift: number, color: number): Piece =>
      ({ g: capG(len), m: mat(0, HY + 0.004, -0.006, 0.094 + lift, 0.121 + lift, 0.107 + lift, -0.3), color, rough: HAIR_R })
    if (k.style === 'buzz') head.push(hair(0.5, 0.001, mix(k.hair, k.skin, 0.35)))
    else if (k.style === 'fade') head.push(hair(0.52, 0.001, mix(k.hair, k.skin, 0.45)), hair(0.34, 0.008, k.hair))
    else if (k.style !== 'bald') head.push(hair(0.5, 0.006, k.hair))
    if (k.style === 'quiff') head.push({ g: sphere(), m: mat(0, HY + 0.108, 0.04, 0.07, 0.03, 0.06, -0.3), color: k.hair, rough: HAIR_R })
    if (k.style === 'bun') head.push({ g: sphere(), m: mat(0, HY + 0.1, -0.085, 0.036, 0.036, 0.036), color: k.hair, rough: HAIR_R })
    if (k.style === 'curly') {
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2, top = i % 3 === 0
        head.push({ g: sphere(8), m: mat(Math.sin(a) * (top ? 0.035 : 0.068), HY + (top ? 0.112 : 0.078), Math.cos(a) * (top ? 0.04 : 0.078) - 0.014, 0.04), color: k.hair, rough: HAIR_R })
      }
    }
    const hs = new T.Matrix4().makeScale(1.1, 1.1, 1.1)
    for (const h of head) h.m = hs.clone().multiply(h.m!)
    seg(neck, head)

    // ── arms: deltoid, biceps, tapered forearm, hand with a thumb ──
    const arm = (side: 1 | -1): [THREE_NS.Group, THREE_NS.Group] => {
      const long = k.sleeves === 'long'
      const sh = joint(spine, 0.212 * W * side, 0.45, 0)
      seg(sh, [
        { g: sphere(), m: mat(0, -0.03, 0, 0.068 * B, 0.085, 0.072 * B), color: k.shirt, rough: CLOTH_R }, // deltoid under the sleeve
        { g: lathe('uarm', UPPER_ARM), m: mat(0, 0, 0, B, 1, B), color: long ? k.shirt : (_x, y) => (y > -0.13 ? k.shirt : k.skin), rough: long ? CLOTH_R : SKIN_R },
        { g: sphere(), m: mat(0, -0.15, 0.014 * B, 0.052 * B, 0.09, 0.052 * B), color: long ? k.shirt : k.skin, rough: long ? CLOTH_R : SKIN_R }, // biceps
      ])
      const el = joint(sh, 0, -0.31, 0)
      const fore: Piece[] = [
        { g: lathe('farm', FOREARM), m: mat(0, 0, 0, B, 1, B), color: long ? k.shirt : k.skin, rough: long ? CLOTH_R : SKIN_R },
        { g: sphere(), m: mat(0, -0.335, 0.004, 0.024 * W, 0.062, 0.042 * W), color: k.skin, rough: SKIN_R }, // palm + fingers
        { g: sphere(8), m: mat(0, -0.315, 0.04, 0.013, 0.03, 0.014, 0.5), color: k.skin, rough: SKIN_R }, // thumb
      ]
      if (k.flag && side === -1) {
        fore.push(
          { g: cyl(), m: mat(0, -0.34, 0.16, 0.008, 0.5, 0.008, Math.PI / 2 - 0.5), color: 0xd9d9d9, rough: 0.4 },
          { g: box(), m: mat(0, -0.3, 0.33, 0.006, 0.2, 0.2, -0.5), color: 0xd62828, rough: CLOTH_R },
        )
      }
      seg(el, fore)
      return [sh, el]
    }
    // ── legs: shorts, quad, knee pad, calf, sock, sneaker with a sole ──
    const leg = (side: 1 | -1): [THREE_NS.Group, THREE_NS.Group] => {
      const hip = joint(root, 0.1 * W * side, -HIP_UP, 0)
      const upper: Piece[] = [{ g: lathe('thigh', THIGH_P), m: mat(0, 0, 0, B, 1, B), color: pants ? k.shorts : k.skin, rough: pants ? CLOTH_R : SKIN_R }]
      if (!pants) upper.push({ g: lathe('short', SHORT_LEG, 20), m: mat(0, 0, 0, B, 1, B), color: (x, _y, z) => (x * side > 0.97 * Math.hypot(x, z) && x * side > 0.05 ? k.stripe : k.shorts), rough: CLOTH_R })
      seg(hip, upper)
      const knee = joint(hip, 0, -THIGH, 0)
      const lower: Piece[] = [
        { g: lathe('shin', SHIN_P), m: mat(0, 0, -0.006, B, 1, B), color: pants ? k.shorts : k.skin, rough: pants ? CLOTH_R : SKIN_R },
        { g: sphere(), m: mat(0, -0.17, -0.024 * B, 0.054 * B, 0.11, 0.05 * B), color: pants ? k.shorts : k.skin, rough: pants ? CLOTH_R : SKIN_R }, // calf
        // sneaker: upper, toe, white sole, a stripe in the team colour
        { g: sphere(), m: mat(0, -SHIN - 0.008, 0.045, 0.048, 0.042, 0.115), color: k.shoe, rough: SHOE_R },
        { g: sphere(), m: mat(0, -SHIN + 0.02, 0, 0.044, 0.05, 0.055), color: k.shoe, rough: SHOE_R },
        { g: sphere(), m: mat(0, -SHIN - 0.036, 0.046, 0.05, 0.022, 0.122), color: k.sole, rough: 0.6 },
        { g: box(), m: mat(0, -SHIN - 0.006, 0.05, 0.094, 0.018, 0.07), color: k.stripe, rough: SHOE_R },
      ]
      if (!pants) {
        lower.push({ g: cyl(), m: mat(0, -SHIN + 0.09, -0.004, 0.039 * B, 0.1, 0.039 * B), color: 0xf4f4f5, rough: CLOTH_R }) // sock
        if (k.pads !== null) lower.push({ g: sphere(), m: mat(0, -0.005, 0.02 * B, 0.064 * B, 0.08, 0.052 * B), color: k.pads, rough: 0.75 })
      }
      seg(knee, lower)
      return [hip, knee]
    }
    const [shL, elL] = arm(1)
    const [shR, elR] = arm(-1)
    const [hipL, kneeL] = leg(1)
    const [hipR, kneeR] = leg(-1)
    root.scale.setScalar(k.h)
    return { root, joints: { spine, neck, shL, elL, shR, elR, hipL, kneeL, hipR, kneeR }, meshes, h: k.h }
  }
  return { build, done: () => { tpl.forEach(g => g.dispose()); tpl.clear() } }
}

// ── the sculpted athlete from Blender (shared/models/athlete.glb) ───────────
// One skinned body (jersey, shorts, pads … are separate materials named R_<region>), the face
// (eyes, lids, brows, lips) and the ponytail. The body is modelled in an A-pose (arms 12° out);
// the bones built here sit on the same joints as the figures above and start with no rotation,
// so applyPose / place drive both kinds of figure the same way.
type BoneName = 'root' | Joint
const BONE_PARENT: Record<BoneName, BoneName | null> = {
  root: null, spine: 'root', neck: 'spine', shL: 'spine', elL: 'shL', shR: 'spine', elR: 'shR',
  hipL: 'root', kneeL: 'hipL', hipR: 'root', kneeR: 'hipR',
}
const BONES = Object.keys(BONE_PARENT) as BoneName[]
const BIND_ARM = 12 * Math.PI / 180

/** Kit colour (and roughness) for one region of the sculpted athlete. */
function regionColor(region: string, k: Kit, x: number, y: number): [number, number] {
  const pants = k.legs === 'pants', long = k.sleeves === 'long'
  const SKIN_R = 0.55, CLOTH_R = 0.82
  const mixHex = (a: number, b: number, u: number): number => {
    const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255, br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255
    return (Math.round(ar + (br - ar) * u) << 16) | (Math.round(ag + (bg - ag) * u) << 8) | Math.round(ab + (bb - ab) * u)
  }
  const official = k.panel === k.shirt
  switch (region) {
    case 'skin':
      if (long && Math.abs(x) > 0.17 && y > -0.03 && y < 0.5) return [k.shirt, CLOTH_R] // tracksuit sleeves
      if (pants && y < -0.2) return [k.shorts, CLOTH_R] // trousers
      return [k.skin, SKIN_R]
    case 'jersey': return [k.shirt, CLOTH_R]
    case 'jersey_accent': return [k.panel, CLOTH_R]
    case 'jersey_stripe': return [official ? k.shirt : 0xeef0f3, CLOTH_R]
    case 'trim': return [k.trim, CLOTH_R]
    case 'shorts': return [k.shorts, CLOTH_R]
    case 'shorts_accent': return [pants ? k.shorts : k.panel, CLOTH_R]
    case 'shorts_stripe': return [pants ? k.shorts : 0xeef0f3, CLOTH_R]
    case 'epad': return k.pads !== null ? [k.pads, 0.75] : long ? [k.shirt, CLOTH_R] : [k.skin, SKIN_R]
    case 'kpad': return pants ? [k.shorts, CLOTH_R] : k.pads !== null ? [k.pads, 0.75] : [k.skin, SKIN_R]
    case 'sock': return [pants ? k.shorts : 0xf4f4f5, CLOTH_R]
    case 'shoe': return [k.shoe, 0.42]
    case 'shoe_accent': return [k.shoe === 0x18181b ? k.sole : k.panel, 0.42]
    case 'sole': return [k.sole, 0.6]
    case 'eye': return [0xece8e2, 0.25]
    case 'iris': return [0x3a2414, 0.2]
    case 'pupil': return [0x0a0a0a, 0.15]
    case 'brow': return [mixHex(k.hair, 0x000000, 0.2), 0.7]
    case 'lip': return [mixHex(k.skin, 0xa0443a, 0.45), 0.4]
    case 'hair': return [k.hair, 0.5]
    case 'hairtie': return [official ? 0x1f2937 : k.trim, 0.6]
    default: return [0xff00ff, 0.7]
  }
}

export interface AthleteModel { scene: THREE_NS.Object3D }

/** Same contract as figureFactory, but every person is the sculpted, skinned athlete. Throws when the model is unusable. */
export function athleteFactory(T: THREE, model: AthleteModel, bodyMat: THREE_NS.Material, printMat: THREE_NS.Material, keep: Keep): {
  build: (kit: Kit, shadows: boolean, kept?: boolean) => Figure
  done: () => void
} {
  model.scene.updateMatrixWorld(true)
  // joint positions in the rest pose, straight from the Blender skeleton
  const restW = new Map<BoneName, THREE_NS.Vector3>()
  model.scene.traverse(o => { if ((o as THREE_NS.Bone).isBone && o.name in BONE_PARENT) restW.set(o.name as BoneName, o.getWorldPosition(new T.Vector3())) })
  restW.set('root', new T.Vector3(0, 0, 0))
  for (const b of BONES) if (!restW.has(b)) throw new Error(`athlete.glb: bone ${b} missing`)

  // body: one geometry with the region of every vertex; skin indices remapped to BONES
  const parts: Array<{ geo: Geo; region: string; skin: THREE_NS.SkinnedMesh | null; m: THREE_NS.Matrix4 }> = []
  model.scene.traverse(o => {
    const mesh = o as THREE_NS.Mesh
    if (!mesh.isMesh) return
    const mt = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE_NS.Material
    const sk = (mesh as THREE_NS.SkinnedMesh).isSkinnedMesh ? mesh as THREE_NS.SkinnedMesh : null
    parts.push({ geo: mesh.geometry, region: mt.name.replace(/^R_/, ''), skin: sk, m: mesh.matrixWorld.clone() })
  })
  const bodyParts = parts.filter(p => p.skin), headParts = parts.filter(p => !p.skin)
  if (!bodyParts.length) throw new Error('athlete.glb: no skinned body')
  let nv = 0, ni = 0
  for (const p of bodyParts) { nv += p.geo.getAttribute('position').count; ni += p.geo.index ? p.geo.index.count : p.geo.getAttribute('position').count }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), SI = new Uint16Array(nv * 4), SW = new Float32Array(nv * 4)
  const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni)
  const vRegion: string[] = new Array(nv)
  let vo = 0, io = 0
  const v = new T.Vector3()
  for (const p of bodyParts) {
    const pos = p.geo.getAttribute('position'), nor = p.geo.getAttribute('normal')
    const si = p.geo.getAttribute('skinIndex'), sw = p.geo.getAttribute('skinWeight')
    const remap = p.skin!.skeleton.bones.map(b => Math.max(0, BONES.indexOf(b.name as BoneName)))
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(p.m)
      P.set([v.x, v.y, v.z], (vo + i) * 3)
      if (nor) N.set([nor.getX(i), nor.getY(i), nor.getZ(i)], (vo + i) * 3)
      const idx = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)], wt = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)]
      for (let c = 0; c < 4; c++) {
        SI[(vo + i) * 4 + c] = remap[idx[c]] ?? 0
        SW[(vo + i) * 4 + c] = wt[c]
      }
      vRegion[vo + i] = p.region
    }
    if (p.geo.index) { const ix = p.geo.index; for (let i = 0; i < ix.count; i++) I[io++] = ix.getX(i) + vo } else { for (let i = 0; i < pos.count; i++) I[io++] = vo + i }
    vo += pos.count
  }
  const shared = {
    position: new T.BufferAttribute(P, 3), normal: new T.BufferAttribute(N, 3),
    skinIndex: new T.Uint16BufferAttribute(SI, 4), skinWeight: new T.BufferAttribute(SW, 4), index: new T.BufferAttribute(I, 1),
  }
  const template = new T.BufferGeometry()
  template.setAttribute('position', shared.position); template.setAttribute('normal', shared.normal); template.setIndex(shared.index)
  template.computeBoundingSphere()

  // head pieces (face + hair) in the neck bone's frame
  const neckW = restW.get('neck')!
  const toNeck = new T.Matrix4().makeTranslation(-neckW.x, -neckW.y, -neckW.z)

  // shirt prints: patches laid onto the chest / back of the sculpted body (found by casting rays at it)
  const probe = new T.Mesh(template, new T.MeshBasicMaterial())
  const ray = new T.Raycaster()
  const spineY = restW.get('spine')!.y
  const surface = (x: number, y: number, back: boolean): number => {
    ray.set(new T.Vector3(x, y, back ? -1 : 1), new T.Vector3(0, 0, back ? 1 : -1))
    const hit = ray.intersectObject(probe, false)[0]
    return hit ? hit.point.z : (back ? -0.12 : 0.12)
  }
  const patch = (w: number, h: number, cy: number, back: boolean): Geo => {
    const g = new T.PlaneGeometry(w, h, 8, 4)
    const pos = g.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), y = pos.getY(i) + cy
      const x = back ? -px : px
      pos.setXYZ(i, x, y - spineY, surface(x, y, back) + (back ? -0.004 : 0.004))
    }
    g.computeVertexNormals()
    return g
  }
  const frontPatch = patch(0.14, 0.14, 0.31, false)
  const backPatch = patch(0.27, 0.27, 0.3, true)

  const local = (b: BoneName): THREE_NS.Vector3 => {
    const par = BONE_PARENT[b]
    const d = restW.get(b)!.clone().sub(par ? restW.get(par)! : new T.Vector3())
    if (par === 'shL' || par === 'shR') d.applyAxisAngle(new T.Vector3(0, 0, 1), par === 'shL' ? -BIND_ARM : BIND_ARM)
    return d
  }

  const build = (k: Kit, shadows: boolean, kept = true): Figure => {
    const meshes: THREE_NS.Mesh[] = []
    const root = new T.Group()
    const bones = {} as Record<BoneName, THREE_NS.Bone>
    for (const b of BONES) {
      const bone = new T.Bone(); bone.name = b
      bone.position.copy(local(b))
      ;(BONE_PARENT[b] ? bones[BONE_PARENT[b]!] : root).add(bone)
      bones[b] = bone
    }
    // colour + roughness per vertex for this person
    const C = new Float32Array(nv * 3), R = new Float32Array(nv)
    const col = new T.Color()
    for (let i = 0; i < nv; i++) {
      const [hex, rough] = regionColor(vRegion[i], k, P[i * 3], P[i * 3 + 1])
      col.setHex(hex); C[i * 3] = col.r; C[i * 3 + 1] = col.g; C[i * 3 + 2] = col.b; R[i] = rough
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', shared.position); g.setAttribute('normal', shared.normal)
    g.setAttribute('skinIndex', shared.skinIndex); g.setAttribute('skinWeight', shared.skinWeight)
    g.setAttribute('color', new T.BufferAttribute(C, 3)); g.setAttribute('aRough', new T.BufferAttribute(R, 1))
    g.setIndex(shared.index)
    g.boundingSphere = template.boundingSphere!.clone()
    if (kept) keep(g)
    const body = new T.SkinnedMesh(g, bodyMat)
    body.castShadow = shadows
    body.frustumCulled = false // the limbs leave the rest-pose bounds when the athlete jumps
    root.add(body); meshes.push(body)
    // bind in the A-pose the body was modelled in
    bones.shL.rotation.z = BIND_ARM; bones.shR.rotation.z = -BIND_ARM
    root.updateMatrixWorld(true)
    body.bind(new T.Skeleton(BONES.map(b => bones[b])), body.matrixWorld)
    bones.shL.rotation.z = 0; bones.shR.rotation.z = 0

    // face + hair: rigid on the neck bone
    const headGeo = merge(T, headParts.map(p => {
      const [hex, rough] = regionColor(p.region, k, 0, 1)
      return { g: p.geo, m: toNeck.clone().multiply(p.m), color: hex, rough }
    }))
    if (kept) keep(headGeo)
    const head = new T.Mesh(headGeo, bodyMat)
    head.castShadow = shadows
    bones.neck.add(head); meshes.push(head)

    if (k.front || k.back) {
      const pieces: Piece[] = []
      if (k.front) pieces.push({ g: frontPatch, uv: k.front, color: 0xffffff, rough: 0.8 })
      if (k.back) pieces.push({ g: backPatch, uv: k.back, color: 0xffffff, rough: 0.8 })
      const pg = merge(T, pieces, true); if (kept) keep(pg)
      const pm = new T.Mesh(pg, printMat)
      bones.spine.add(pm); meshes.push(pm)
    }
    if (k.flag) {
      const flagGeo = merge(T, [
        { g: new T.CylinderGeometry(0.008, 0.008, 0.5, 8), m: new T.Matrix4().compose(new T.Vector3(0, -0.32, 0.16), new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2 - 0.5, 0, 0)), new T.Vector3(1, 1, 1)), color: 0xd9d9d9, rough: 0.4 },
        { g: new T.BoxGeometry(0.006, 0.2, 0.2), m: new T.Matrix4().compose(new T.Vector3(0, -0.28, 0.33), new T.Quaternion().setFromEuler(new T.Euler(-0.5, 0, 0)), new T.Vector3(1, 1, 1)), color: 0xd62828, rough: 0.82 },
      ])
      if (kept) keep(flagGeo)
      const fm = new T.Mesh(flagGeo, bodyMat); fm.castShadow = shadows
      bones.elR.add(fm); meshes.push(fm)
    }
    root.scale.setScalar(k.h)
    const { root: _r, ...joints } = bones
    return { root, joints, meshes, h: k.h }
  }
  return {
    build,
    done: () => { template.dispose(); frontPatch.dispose(); backPatch.dispose(); (probe.material as THREE_NS.Material).dispose() },
  }
}

/** A skinned mesh frozen in its current pose, as plain geometry in world space (for baking seated / standing people). */
function bakeSkinned(T: THREE, m: THREE_NS.SkinnedMesh): Geo {
  const src = m.geometry, pos = src.getAttribute('position')
  const out = new T.BufferGeometry()
  const P = new Float32Array(pos.count * 3), v = new T.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    m.applyBoneTransform(i, v)
    v.applyMatrix4(m.matrixWorld)
    P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z
  }
  out.setAttribute('position', new T.BufferAttribute(P, 3))
  out.setAttribute('color', src.getAttribute('color'))
  out.setAttribute('aRough', src.getAttribute('aRough'))
  out.setIndex(src.index)
  out.computeVertexNormals()
  return out
}

const D2R = Math.PI / 180
export function applyPose(a: Figure, p: FullPose): void {
  for (const k of Object.keys(a.joints) as Joint[]) {
    const [x, y, z] = p[k]
    const right = k.endsWith('R')
    a.joints[k].rotation.set(x * D2R, (right ? -y : y) * D2R, (right ? -z : z) * D2R)
  }
}
/** Stand (or sit) a figure on a surface at height `floor`, facing `yaw`. */
export function place(a: Figure, pose: FullPose, x: number, floor: number, z: number, yaw: number): void {
  applyPose(a, pose)
  a.root.position.set(x, floor + (legHeight(pose) + HIP_UP) * a.h, z)
  a.root.rotation.y = yaw
}

// ── arena: bleachers + fans, LED boards, scoreboard ─────────────────────────
const SHIRTS_BLUE = [0x1746c9, 0x2563eb, 0x1e40af, 0x3b82f6, 0xe5e7eb, 0x0f172a]
const SHIRTS_RED = [0xc21a1a, 0xdc2626, 0x991b1b, 0xef4444, 0xe5e7eb, 0x18181b]
const SHIRTS_ANY = [0x334155, 0x475569, 0x6b7280, 0x3f6212, 0x0f172a, 0xd6d3d1, 0x57534e, 0x7c2d12]
const SKINS = Object.values(SKIN)
const HAIRS = [HAIR.black, HAIR.black, HAIR.dark, HAIR.brown, HAIR.sand, HAIR.blond, HAIR.grey]

/** Tiny seeded random so the crowd looks the same every time. */
export function rng(seed: number): () => number {
  let x = seed >>> 0
  return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296 }
}

interface Crowd { update: (sec: number, score: ScoreState) => void }

/** Two stands along the sidelines: the big one across the court, a lower one under the side camera. */
function buildCrowd(T: THREE, scene: THREE_NS.Scene, keep: Keep): Crowd {
  const STEP_H = 0.45
  const STEP_D = 0.9
  const FRONT = 8.9
  const LEN = 34
  const STANDS = [{ dir: -1, rows: 8 }, { dir: 1, rows: 5 }]
  const standMat = new T.MeshStandardMaterial({ color: 0x1b2230, roughness: 0.85 }); keep(standMat)
  const edgeMat = new T.MeshStandardMaterial({ color: 0x3b4658, roughness: 0.6 }); keep(edgeMat)
  const stepGeo = new T.BoxGeometry(LEN, 1, STEP_D); keep(stepGeo)
  const edgeGeo = new T.BoxGeometry(LEN, 0.04, 0.06); keep(edgeGeo)

  const r = rng(7)
  type Fan = { x: number; y: number; z: number; team: Team | null; phase: number; s: number; yaw: number }
  const fans: Fan[] = []
  for (const st of STANDS) {
    for (let i = 0; i < st.rows; i++) {
      const h = (i + 1) * STEP_H
      const z = st.dir * (FRONT + i * STEP_D)
      const step = new T.Mesh(stepGeo, standMat)
      step.scale.y = h
      step.position.set(0, h / 2, z)
      step.receiveShadow = st.dir < 0 && i < 2
      scene.add(step)
      const edge = new T.Mesh(edgeGeo, edgeMat)
      edge.position.set(0, h, z - st.dir * STEP_D / 2)
      scene.add(edge)
      for (let x = -LEN / 2 + 0.5; x <= LEN / 2 - 0.5; x += 0.6) {
        if (r() < 0.08) continue // a few empty seats
        const side: Team = x < 0 ? 'blue' : 'red'
        const team = r() < 0.72 ? side : null
        fans.push({ x: x + (r() - 0.5) * 0.16, y: h, z: z + st.dir * 0.08, team, phase: r() * Math.PI * 2, s: 0.92 + r() * 0.16, yaw: st.dir < 0 ? 0 : Math.PI })
      }
    }
  }
  const bodyGeo = new T.CapsuleGeometry(0.17, 0.3, 3, 8); keep(bodyGeo)
  const headGeo = new T.SphereGeometry(0.105, 10, 8); keep(headGeo)
  const hairGeo = new T.SphereGeometry(0.112, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.52); keep(hairGeo)
  const armGeo = new T.CapsuleGeometry(0.042, 0.42, 2, 6); keep(armGeo)
  const clothMat = new T.MeshLambertMaterial(); keep(clothMat)
  const skinMat = new T.MeshLambertMaterial(); keep(skinMat)
  const bodies = new T.InstancedMesh(bodyGeo, clothMat, fans.length)
  const heads = new T.InstancedMesh(headGeo, skinMat, fans.length)
  const hairs = new T.InstancedMesh(hairGeo, clothMat, fans.length)
  const arms = new T.InstancedMesh(armGeo, clothMat, fans.length * 2)
  const all = [bodies, heads, hairs, arms]
  const c = new T.Color()
  fans.forEach((f, i) => {
    const pal = f.team === 'blue' ? SHIRTS_BLUE : f.team === 'red' ? SHIRTS_RED : SHIRTS_ANY
    c.setHex(pal[Math.floor(r() * pal.length)])
    bodies.setColorAt(i, c); arms.setColorAt(i * 2, c); arms.setColorAt(i * 2 + 1, c)
    heads.setColorAt(i, c.setHex(SKINS[Math.floor(r() * SKINS.length)]))
    hairs.setColorAt(i, c.setHex(HAIRS[Math.floor(r() * HAIRS.length)]))
  })
  for (const m of all) { keep(m); m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false; scene.add(m) }

  const o = new T.Object3D()
  let settled = false
  const update = (sec: number, score: ScoreState): void => {
    const cheering = score.lastPoint < 3 ? 1 - score.lastPoint / 3 : 0
    // sitting still between points: nothing to move
    if (cheering === 0 && settled) return
    settled = cheering === 0
    fans.forEach((f, i) => {
      const happy = cheering > 0 && f.team === score.lastTeam
      const jump = happy ? (0.18 + Math.abs(Math.sin(sec * 8 + f.phase)) * 0.26) * cheering : 0
      const y = f.y + 0.3 * f.s + jump
      o.scale.setScalar(f.s)
      o.position.set(f.x, y, f.z); o.rotation.set(0, f.yaw, 0); o.updateMatrix()
      bodies.setMatrixAt(i, o.matrix)
      o.position.set(f.x, y + 0.43 * f.s, f.z); o.rotation.set(-0.25, f.yaw, 0, 'YXZ'); o.updateMatrix()
      heads.setMatrixAt(i, o.matrix)
      hairs.setMatrixAt(i, o.matrix)
      // arms: down at the sides, straight up (waving) when their team scores
      for (const side of [-1, 1]) {
        const up = happy ? (Math.PI - 0.3 + Math.sin(sec * 10 + f.phase + side) * 0.25) * Math.min(1, cheering * 3) : 0.1
        o.position.set(f.x + side * 0.215 * f.s, y + 0.2 * f.s, f.z)
        o.rotation.set(0, 0, side * up, 'XYZ')
        o.translateY(-0.2 * f.s)
        o.updateMatrix()
        arms.setMatrixAt(i * 2 + (side < 0 ? 0 : 1), o.matrix)
      }
    })
    for (const m of all) m.instanceMatrix.needsUpdate = true
  }
  return { update }
}

/** Hall: walls behind the stands and the ends, LED boards round the court. */
function buildHall(T: THREE, scene: THREE_NS.Scene, keep: Keep): void {
  const wallMat = new T.MeshStandardMaterial({ color: 0x3a465c, roughness: 0.9 }); keep(wallMat)
  const bandMat = new T.MeshStandardMaterial({ color: 0x5b6f96, roughness: 0.8 }); keep(bandMat)
  const plane = new T.PlaneGeometry(1, 1); keep(plane)
  const wall = (x: number, z: number, w: number, yaw: number): void => {
    const m = new T.Mesh(plane, wallMat)
    m.scale.set(w, 16, 1); m.position.set(x, 8, z); m.rotation.y = yaw
    scene.add(m)
    const b = new T.Mesh(plane, bandMat)
    b.scale.set(w, 1.1, 1); b.position.set(x, 9.2, z); b.rotation.y = yaw
    b.translateZ(0.02)
    scene.add(b)
  }
  wall(0, -16.6, 56, 0)
  wall(0, 16.6, 56, Math.PI)
  wall(-27, 0, 34, Math.PI / 2)
  wall(27, 0, 34, -Math.PI / 2)

  const cv = document.createElement('canvas')
  cv.width = 2048; cv.height = 64
  const g = cv.getContext('2d')!
  g.fillStyle = '#050a14'; g.fillRect(0, 0, cv.width, cv.height)
  g.font = '900 38px "Arial Black", Impact, sans-serif'
  g.textBaseline = 'middle'
  for (let x = 20, i = 0; x < cv.width; i++) {
    const txt = i % 2 ? 'GAME DAY' : 'FITNESS EXCLUSIVE'
    g.fillStyle = i % 2 ? '#fbbf24' : '#f8fafc'
    g.fillText(txt, x, 34)
    x += g.measureText(txt).width + 90
  }
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; keep(tex)
  const lit = new T.MeshBasicMaterial({ map: tex, toneMapped: false }); keep(lit)
  const dark = new T.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.6 }); keep(dark)
  const geo = new T.BoxGeometry(1, 0.8, 0.08); keep(geo)
  // box faces: +x, −x, +y, −y, +z (lit), −z
  const board = (x: number, z: number, len: number, yaw: number): void => {
    const m = new T.Mesh(geo, [dark, dark, dark, dark, lit, dark])
    m.scale.x = len; m.position.set(x, 0.4, z); m.rotation.y = yaw
    scene.add(m)
  }
  board(0, -8.3, 30, 0)
  board(0, 8.3, 30, Math.PI)
  board(-12.6, 0, 13, Math.PI / 2)
  board(12.6, 0, 13, -Math.PI / 2)
}

interface Scoreboard { set: (s: ScoreState) => void }

/** The same big screen on both end walls (one texture), so every camera sees one. */
function buildScoreboard(T: THREE, scene: THREE_NS.Scene, keep: Keep): Scoreboard {
  const cv = document.createElement('canvas')
  cv.width = 1024; cv.height = 380
  const g = cv.getContext('2d')!
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; keep(tex)
  const W = 10
  const H = (W * cv.height) / cv.width
  const frameGeo = new T.BoxGeometry(W + 0.4, H + 0.4, 0.3); keep(frameGeo)
  const frameMat = new T.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.4, metalness: 0.6 }); keep(frameMat)
  const screenGeo = new T.PlaneGeometry(W, H); keep(screenGeo)
  const screenMat = new T.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }); keep(screenMat)
  for (const side of [-1, 1]) {
    const group = new T.Group()
    group.position.set(side * 26.6, 6.6, 0)
    group.rotation.y = -side * Math.PI / 2
    group.add(new T.Mesh(frameGeo, frameMat))
    const screen = new T.Mesh(screenGeo, screenMat)
    screen.position.z = 0.16
    group.add(screen)
    scene.add(group)
  }

  let last = ''
  const set = (s: ScoreState): void => {
    const flash = s.lastPoint < 1.4 ? s.lastTeam : null
    const id = [s.blue, s.red, s.set, flash].join('-')
    if (id === last) return
    last = id
    g.fillStyle = '#030712'; g.fillRect(0, 0, cv.width, cv.height)
    // LED dot texture
    g.fillStyle = 'rgba(255,255,255,0.03)'
    for (let y = 0; y < cv.height; y += 6) for (let x = (y / 6) % 2 ? 3 : 0; x < cv.width; x += 6) g.fillRect(x, y, 2, 2)
    g.textAlign = 'center'; g.textBaseline = 'middle'
    g.fillStyle = '#94a3b8'; g.font = '800 30px system-ui, "Segoe UI", sans-serif'
    g.fillText('FITNESS EXCLUSIVE  ·  VOLLEYBALL  ·  SET ' + s.set, cv.width / 2, 38)
    const team = (x: number, name: string, color: string, pts: number, lit: boolean): void => {
      g.fillStyle = color; g.fillRect(x - 200, 78, 400, 58)
      g.fillStyle = '#fff'; g.font = '900 40px "Arial Black", Impact, sans-serif'
      g.fillText(name, x, 108)
      g.fillStyle = lit ? '#fde047' : '#fbbf24'
      g.font = '900 ' + (lit ? 200 : 180) + 'px "Arial Black", Impact, sans-serif'
      g.shadowColor = lit ? '#fde047' : 'transparent'; g.shadowBlur = lit ? 30 : 0
      g.fillText(String(pts).padStart(2, '0'), x, 258)
      g.shadowBlur = 0
    }
    team(250, 'BLUE', '#1d4ed8', s.blue, flash === 'blue')
    team(cv.width - 250, 'RED', '#c81e1e', s.red, flash === 'red')
    g.fillStyle = '#475569'; g.font = '900 90px "Arial Black", Impact, sans-serif'
    g.fillText('–', cv.width / 2, 250)
    if (flash) {
      g.fillStyle = '#fde047'; g.font = '900 34px "Arial Black", Impact, sans-serif'
      g.fillText('POINT!', cv.width / 2, 345)
    }
    tex.needsUpdate = true
  }
  set({ blue: 0, red: 0, set: 1, lastPoint: Infinity, lastTeam: null })
  return { set }
}

interface Sideline { update: (sec: number, ball: { x: number; z: number }, score: ScoreState) => void }

/**
 * Everything beside the court (far sideline): the referee on the stand at the net post, two line
 * judges, both benches with three reserves and a standing coach, the scorer's table with its sign.
 * The people who only sit or stand still are baked into ONE mesh.
 */
function buildSideline(
  T: THREE, scene: THREE_NS.Scene, keep: Keep, make: (kit: Kit, shadows: boolean, kept?: boolean) => Figure,
  bodyMat: THREE_NS.Material, printMat: THREE_NS.Material, atlas: PrintAtlas,
): Sideline {
  const steel = new T.MeshStandardMaterial({ color: 0xaab4c2, roughness: 0.35, metalness: 0.7 }); keep(steel)
  const padMat = new T.MeshStandardMaterial({ color: 0x14326e, roughness: 0.7 }); keep(padMat)
  const darkMat = new T.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 }); keep(darkMat)
  const box = new T.BoxGeometry(1, 1, 1); keep(box)
  const block = (m: THREE_NS.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, shadow = false): THREE_NS.Mesh => {
    const o = new T.Mesh(box, m)
    o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = shadow
    scene.add(o)
    return o
  }
  const official: Omit<Kit, 'skin' | 'hair' | 'style' | 'h'> = {
    shirt: 0xd7dbe2, panel: 0xd7dbe2, trim: 0x1f2937, shorts: 0x1c2230, stripe: 0x1c2230,
    legs: 'pants', sleeves: 'cap', pads: null, shoe: 0x18181b, sole: 0x2a2a2e,
  }

  // referee stand behind the far post: padded post, platform, the first referee on top
  const STAND_Z = -5.95, STAND_H = 1.15
  block(steel, 0, STAND_H - 0.03, STAND_Z, 0.8, 0.06, 0.7, true)
  block(padMat, 0, STAND_H / 2, STAND_Z + 0.3, 0.5, STAND_H, 0.12, true)
  for (const x of [-0.34, 0.34]) block(steel, x, STAND_H / 2, STAND_Z - 0.3, 0.05, STAND_H, 0.05)
  block(steel, 0, STAND_H + 0.95, STAND_Z + 0.36, 0.8, 0.04, 0.04)
  for (const x of [-0.38, 0.38]) block(steel, x, STAND_H + 0.48, STAND_Z + 0.36, 0.04, 0.95, 0.04)
  const referee = make({ ...official, skin: SKIN.light, hair: HAIR.grey, style: 'short', h: 0.95 }, true)
  place(referee, POSES.stand, 0, STAND_H, STAND_Z, 0)
  scene.add(referee.root)

  // coaches: tracksuit in the team colour, standing near their bench
  const coaches = (['blue', 'red'] as Team[]).map((team, i) => {
    const kit = TEAM_KIT[team]
    const fig = make({
      skin: i ? SKIN.olive : SKIN.fair, hair: i ? HAIR.black : HAIR.grey, style: i ? 'short' : 'bald', h: 0.96,
      shirt: kit.shorts, panel: kit.shirt, trim: kit.shirt, shorts: 0x15171c, stripe: 0x15171c,
      legs: 'pants', sleeves: 'long', pads: null, shoe: 0xf4f4f5, sole: 0xe5e5e5,
    }, true)
    scene.add(fig.root)
    return { fig, team, x: sideSign(team) * 6.9, phase: i * 2.1 }
  })

  // benches + scorer's table
  const seatMat = new T.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.5 }); keep(seatMat)
  const BENCH_Z = -6.95
  const still: Figure[] = []
  for (const team of ['blue', 'red'] as Team[]) {
    const s = sideSign(team)
    block(seatMat, s * 4.3, 0.42, BENCH_Z, 3.4, 0.07, 0.42, true)
    block(seatMat, s * 4.3, 0.75, BENCH_Z - 0.2, 3.4, 0.3, 0.05)
    for (const dx of [-1.5, 1.5]) block(steel, s * 4.3 + dx, 0.2, BENCH_Z, 0.05, 0.4, 0.4)
    RESERVES[team].forEach((look, i) => {
      const kit = TEAM_KIT[team]
      const fig = make({
        ...look, ...kit, legs: 'shorts', sleeves: 'cap', pads: 0x16181d, sole: 0xf4f4f5,
        front: atlas.front(look.n, kit.ink), back: atlas.back(look.n, look.name, kit.ink),
      }, false, false)
      const pose = blendPose(POSES.sit, POSES.armsCrossed, i === 1 ? 0.25 : 0)
      place(fig, pose, s * (3.2 + i * 1.1), 0, BENCH_Z + 0.05, (i - 1) * -0.12 * s)
      still.push(fig)
    })
  }
  block(darkMat, 0, 0.38, -7.2, 2.6, 0.76, 0.6, true)
  const signCv = document.createElement('canvas')
  signCv.width = 512; signCv.height = 128
  const g = signCv.getContext('2d')!
  g.fillStyle = '#0b1220'; g.fillRect(0, 0, 512, 128)
  g.fillStyle = '#c81e1e'; g.fillRect(0, 0, 512, 10); g.fillRect(0, 118, 512, 10)
  g.fillStyle = '#f8fafc'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.font = '900 44px "Arial Black", Impact, sans-serif'
  g.fillText('FITNESS EXCLUSIVE', 256, 66, 480)
  const signTex = new T.CanvasTexture(signCv); signTex.colorSpace = T.SRGBColorSpace; keep(signTex)
  const signMat = new T.MeshBasicMaterial({ map: signTex, toneMapped: false }); keep(signMat)
  const signGeo = new T.PlaneGeometry(2.5, 0.62); keep(signGeo)
  const sign = new T.Mesh(signGeo, signMat)
  sign.position.set(0, 0.39, -6.89)
  scene.add(sign)
  // two scorers behind the table, two line judges at the far corners
  for (const [i, x] of [-0.6, 0.6].entries()) {
    const fig = make({ ...official, shirt: 0x2b3448, panel: 0x2b3448, skin: i ? SKIN.brown : SKIN.fair, hair: i ? HAIR.black : HAIR.brown, style: i ? 'buzz' : 'short', h: 0.95 }, false, false)
    place(fig, POSES.sit, x, 0, -7.6, 0)
    still.push(fig)
  }
  for (const [i, x] of [-9.9, 9.9].entries()) {
    const fig = make({ ...official, flag: true, skin: i ? SKIN.tan : SKIN.dark, hair: HAIR.black, style: i ? 'short' : 'fade', h: 0.95 }, false, false)
    place(fig, POSES.stand, x, 0, -5.3, -Math.sign(x) * 0.6)
    still.push(fig)
  }
  // bake the still people: one mesh for the bodies, one for the shirt prints
  const body: Piece[] = [], prints: Piece[] = []
  const baked: Geo[] = []
  for (const f of still) {
    f.root.updateMatrixWorld(true)
    for (const m of f.meshes) {
      if ((m as THREE_NS.SkinnedMesh).isSkinnedMesh) {
        const g = bakeSkinned(T, m as THREE_NS.SkinnedMesh); baked.push(g)
        body.push({ g })
      } else (m.material === printMat ? prints : body).push({ g: m.geometry, m: m.matrixWorld })
    }
  }
  const bodyGeo = merge(T, body); keep(bodyGeo)
  const people = new T.Mesh(bodyGeo, bodyMat)
  people.castShadow = true
  scene.add(people)
  const printGeo = merge(T, prints, true); keep(printGeo)
  scene.add(new T.Mesh(printGeo, printMat))
  still.forEach(f => f.meshes.forEach(m => m.geometry.dispose()))
  baked.forEach(g => g.dispose())

  const pose = { ...POSES.stand }
  const update = (sec: number, ball: { x: number; z: number }, score: ScoreState): void => {
    const signal = score.lastPoint < 1.6 ? smoothstep(score.lastPoint / 0.25) * (1 - smoothstep((score.lastPoint - 1.2) / 0.4)) : 0
    // referee: follows the ball with the head, points an arm at the side that won the rally
    pose.neck = [-6, Math.max(-50, Math.min(50, ball.x * 7)), 0]
    pose.shL = [-3, 0, 7 + (score.lastTeam === 'red' ? 80 * signal : 0)]
    pose.shR = [-3, 0, 7 + (score.lastTeam === 'blue' ? 80 * signal : 0)]
    pose.spine = [2 + Math.sin(sec * 0.7) * 1.5, 0, 0]
    applyPose(referee, pose)
    for (const c of coaches) {
      const happy = score.lastTeam === c.team ? signal : 0
      const p = blendPose(POSES.armsCrossed, POSES.cheer, happy)
      p.neck = [-4, Math.max(-40, Math.min(40, (ball.x - c.x) * 6)), 0]
      p.spine = [3 + Math.sin(sec * 0.9 + c.phase) * 2, 0, 0]
      place(c.fig, p, c.x + Math.sin(sec * 0.35 + c.phase) * 0.25, 0, -5.75, 0)
    }
  }
  return { update }
}
const smoothstep = (u: number): number => { const c = Math.max(0, Math.min(1, u)); return c * c * (3 - 2 * c) }

const pad2 = (n: number): string => String(n).padStart(2, '0')

export function LoginArena3D(): React.ReactElement {
  const hostRef = useRef<HTMLDivElement>(null)
  const bugRef = useRef<HTMLDivElement>(null)
  const [fallback, setFallback] = useState(() => !hasWebGL())

  useEffect(() => {
    if (fallback) return
    const host = hostRef.current
    if (!host) return
    let alive = true
    let cleanup: (() => void) | null = null

    // the sculpted athlete (Blender → glb), emitted next to the bundle
    const loadAthlete = (): Promise<AthleteModel | null> =>
      Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('@renderer/shared/models/athlete.glb?url')])
        .then(([{ GLTFLoader }, { default: url }]) => new GLTFLoader().loadAsync(new URL(url, document.baseURI).href) as Promise<AthleteModel>)
        .catch((e) => { console.warn('[LoginArena3D] athlete model not loaded:', e); return null })

    void Promise.all([import('three'), import('three/examples/jsm/environments/RoomEnvironment.js'), loadAthlete()]).then(([T, { RoomEnvironment }, athleteModel]) => {
      if (!alive) return
      const disposables: Array<{ dispose: () => void }> = []
      const keep: Keep = (d) => { disposables.push(d) }

      let renderer: THREE_NS.WebGLRenderer
      try {
        renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
      } catch { setFallback(true); return }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = T.PCFSoftShadowMap
      renderer.toneMapping = T.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.12
      renderer.domElement.className = 'login-arena3d__canvas'
      host.appendChild(renderer.domElement)

      const scene = new T.Scene()
      scene.fog = new T.Fog(0x141b28, 45, 110)
      const camera = new T.PerspectiveCamera(36, 1, 0.3, 120)

      // image-based light from a neutral "room": soft reflections on the floor, skin and shoes
      const pmrem = new T.PMREMGenerator(renderer)
      const room = new RoomEnvironment()
      const env = pmrem.fromScene(room, 0.04)
      scene.environment = env.texture
      keep(env); keep(pmrem)
      ;(room as unknown as { dispose?: () => void }).dispose?.()

      // arena lights: a bright overhead key with soft shadows, a cooler fill from the other side,
      // sky / warm floor bounce from the hemisphere light
      scene.add(new T.HemisphereLight(0xdfe9ff, 0x7a5330, 0.8))
      const key = new T.DirectionalLight(0xfff4e2, 2.3)
      key.position.set(5, 18, 8)
      key.castShadow = true
      key.shadow.mapSize.set(2048, 2048)
      Object.assign(key.shadow.camera, { left: -13, right: 13, top: 9, bottom: -9, near: 1, far: 45 })
      key.shadow.bias = -0.0004
      key.shadow.normalBias = 0.02
      key.shadow.radius = 3
      scene.add(key)
      const fill = new T.DirectionalLight(0xbcd2ff, 0.75)
      fill.position.set(-9, 10, -11)
      scene.add(fill)

      // floor + court (a little glossy, like lacquered wood)
      const courtTex = courtTexture(T); keep(courtTex)
      const floorGeo = new T.PlaneGeometry(30, 18); keep(floorGeo)
      const floorMat = new T.MeshStandardMaterial({ map: courtTex, roughness: 0.3, metalness: 0, envMapIntensity: 0.9 }); keep(floorMat)
      const floor = new T.Mesh(floorGeo, floorMat)
      floor.rotation.x = -Math.PI / 2
      floor.receiveShadow = true
      scene.add(floor)
      const outerGeo = new T.PlaneGeometry(120, 120); keep(outerGeo)
      const outerMat = new T.MeshStandardMaterial({ color: 0x1a2436, roughness: 0.8, envMapIntensity: 0.4 }); keep(outerMat)
      const outer = new T.Mesh(outerGeo, outerMat)
      outer.rotation.x = -Math.PI / 2; outer.position.y = -0.01; outer.receiveShadow = true
      scene.add(outer)

      // net and posts (net along z at x = 0)
      const postMat = new T.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.6 }); keep(postMat)
      const netTex = netTexture(T); keep(netTex)
      const netGeo = new T.PlaneGeometry(10, 1); keep(netGeo)
      const netMat = new T.MeshStandardMaterial({ map: netTex, transparent: true, side: T.DoubleSide, roughness: 0.8, alphaTest: 0.05 }); keep(netMat)
      const net = new T.Mesh(netGeo, netMat)
      net.rotation.y = Math.PI / 2
      net.position.set(0, NET_TOP - 0.5, 0)
      net.castShadow = true
      scene.add(net)
      const postGeo = new T.CylinderGeometry(0.055, 0.055, 2.6, 16); keep(postGeo)
      for (const z of [-5.1, 5.1]) {
        const post = new T.Mesh(postGeo, postMat)
        post.position.set(0, 1.3, z); post.castShadow = true
        scene.add(post)
      }
      const antGeo = new T.CylinderGeometry(0.01, 0.01, 1.8, 6); keep(antGeo)
      const antMat = new T.MeshStandardMaterial({ color: 0xef4444 }); keep(antMat)
      for (const z of [-4.5, 4.5]) { const a = new T.Mesh(antGeo, antMat); a.position.set(0, NET_TOP + 0.4, z); scene.add(a) }

      // people
      const atlas = printAtlas(T); keep(atlas.texture)
      const bodyMat = bodyMaterial(T); keep(bodyMat)
      const printMat = new T.MeshStandardMaterial({ map: atlas.texture, alphaTest: 0.45, roughness: 0.8, envMapIntensity: 0.4 }); keep(printMat)
      let factory: ReturnType<typeof figureFactory>
      try {
        factory = athleteModel ? athleteFactory(T, athleteModel, bodyMat, printMat, keep) : figureFactory(T, bodyMat, printMat, keep)
      } catch (e) {
        console.warn('[LoginArena3D] athlete model unusable, using the built-in figures:', e)
        factory = figureFactory(T, bodyMat, printMat, keep)
      }
      const athletes = new Map<string, Figure>()
      for (const team of ['blue', 'red'] as Team[]) {
        for (const role of ROLES) {
          const look = LOOKS[`${team}-${role}`]
          const kit = role === 'libero' ? LIBERO_KIT[team] : TEAM_KIT[team]
          const a = factory.build({
            ...look, ...kit, legs: 'shorts', sleeves: 'cap', pads: role === 'libero' ? 0xf4f4f5 : 0x16181d, sole: 0xf4f4f5,
            front: atlas.front(look.n, kit.ink), back: atlas.back(look.n, look.name, kit.ink),
          }, true)
          scene.add(a.root)
          athletes.set(`${team}-${role}`, a)
        }
      }
      const sideline = buildSideline(T, scene, keep, factory.build, bodyMat, printMat, atlas)
      factory.done()
      atlas.texture.needsUpdate = true

      // arena
      const crowd = buildCrowd(T, scene, keep)
      buildHall(T, scene, keep)
      const board = buildScoreboard(T, scene, keep)

      // ball
      const ballTex = ballTexture(T); keep(ballTex)
      const ballGeo = new T.SphereGeometry(0.105, 32, 20); keep(ballGeo)
      const ballMat = new T.MeshStandardMaterial({ map: ballTex, roughness: 0.45, envMapIntensity: 0.6 }); keep(ballMat)
      const ball = new T.Mesh(ballGeo, ballMat)
      ball.castShadow = true
      scene.add(ball)
      // spike effects: ghost balls (trail) and an impact ring
      const trail: THREE_NS.Mesh[] = []
      for (let i = 0; i < 7; i++) {
        const m = new T.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
        keep(m)
        const g = new T.Mesh(ballGeo, m)
        g.scale.setScalar(1 - i * 0.1)
        scene.add(g)
        trail.push(g)
      }
      const ringGeo = new T.RingGeometry(0.2, 0.26, 40); keep(ringGeo)
      const ringMat = new T.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false }); keep(ringMat)
      const ring = new T.Mesh(ringGeo, ringMat)
      scene.add(ring)
      const flashGeo = new T.CircleGeometry(0.22, 32); keep(flashGeo)
      const flashMat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false }); keep(flashMat)
      const flash = new T.Mesh(flashGeo, flashMat)
      scene.add(flash)

      let pull = 0 // how much the cameras step back on narrow pictures
      const resize = (): void => {
        const w = host.clientWidth || 800
        const h = host.clientHeight || 600
        renderer.setSize(w, h, false)
        camera.aspect = w / h
        // keep the whole rally in view on narrow screens
        camera.fov = w / h < 1 ? 50 : 36
        pull = Math.max(0, Math.min(1, 1.35 / (w / h) - 1)) * (w / h < 1 ? 0.5 : 1)
        camera.updateProjectionMatrix()
      }
      resize()
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
      ro?.observe(host)

      // TV score bug: written straight to the DOM, only when a value changes
      const bugEl = bugRef.current
      const cell = (name: string): HTMLElement | null => bugEl?.querySelector<HTMLElement>(`[data-bug="${name}"]`) ?? null
      const bugCells = { blue: cell('blue'), red: cell('red'), set: cell('set') }
      const bugRows = { blue: cell('row-blue'), red: cell('row-red') }
      const shown: Record<string, string> = {}
      const write = (k: 'blue' | 'red' | 'set', v: string): void => {
        if (shown[k] === v) return
        shown[k] = v
        const el = bugCells[k]
        if (el) el.textContent = v
      }
      const updateBug = (s: ScoreState): void => {
        write('blue', pad2(s.blue)); write('red', pad2(s.red)); write('set', 'SET ' + s.set)
        const lit = s.lastPoint < 1.6 && s.lastTeam ? s.lastTeam : ''
        if (shown.lit !== lit) {
          shown.lit = lit
          bugRows.blue?.classList.toggle('is-point', lit === 'blue')
          bugRows.red?.classList.toggle('is-point', lit === 'red')
        }
      }

      const look = new T.Vector3()
      const camPos = new T.Vector3()
      const tmp = new T.Vector3()
      let follow = { x: 0, z: 0 }
      let lastView = ''
      const draw = (sec: number): void => {
        const s = playAt(sec)
        for (const p of s.players) {
          const a = athletes.get(`${p.team}-${p.role}`)
          if (!a) continue
          a.root.position.set(p.x, (p.y + HIP_UP) * a.h, p.z)
          a.root.rotation.y = -sideSign(p.team) * (Math.PI / 2 - p.turn)
          applyPose(a, p.pose)
        }
        ball.position.set(s.ball.x, s.ball.y, s.ball.z)
        ball.rotation.x = sec * 7
        ball.rotation.z = sec * 3
        const score = scoreAt(sec)
        board.set(score)
        updateBug(score)
        crowd.update(sec, score)
        sideline.update(sec, s.ball, score)

        // cameras: cut between the baseline camera and the side camera every few plays; both
        // follow the ball a little and push in on the hitter for every spike
        const cam = cameraView(s.play)
        const id = cam.view + cam.end
        const cut = id !== lastView
        lastView = id
        const ease = cut ? 1 : 0.05
        follow = { x: follow.x + (s.ball.x - follow.x) * ease, z: follow.z + (s.ball.z - follow.z) * ease }
        const focus = spikeFocus(s.t)
        const hitter = s.players[0]
        if (cam.view === 'behind') {
          // elevated behind the baseline, a little to one side, looking down the court over the net
          const e = sideSign(cam.end)
          const back = 17.6 + pull * 6
          const near = Math.sign(hitter.x) === e ? 1 : 0.55 // push in less when the attack is at the far end
          const f = focus * near
          camPos.set(e * (back - 5.2 * f), 5.1 + pull * 1.5 - 1.5 * f, 1.5 + follow.z * 0.22 + (hitter.z * 0.5 - 1) * f)
          look.set(-e * 1.5 + follow.x * 0.1, 0.9, -0.3 + follow.z * 0.3).lerp(tmp.set(hitter.x * 0.6, 2.1, hitter.z * 0.8), f)
        } else {
          const ang = 0.5 + Math.sin(sec * 0.09) * 0.22 - focus * 0.1
          const R = 15 + pull * 6 - focus * 5
          const cx = follow.x * 0.3 + (hitter.x * 0.8 - follow.x * 0.3) * focus
          camPos.set(Math.sin(ang) * R + cx * 0.4 + focus * hitter.x * 0.5, 4.8 + pull * 2 + Math.sin(sec * 0.13) * 0.3 - focus * 0.9, Math.cos(ang) * R + focus * hitter.z * 0.4)
          look.set(cx, 1.5 + focus * 0.8, focus * hitter.z * 0.7)
        }
        camera.position.copy(camPos)
        camera.lookAt(look)
        // trail: where the ball was a moment ago (only on the spike)
        const since = s.t - T_CONTACT
        const showTrail = since > 0 && since < 0.7 ? 1 - since / 0.7 : 0
        trail.forEach((g, i) => {
          const p = playAt(sec - (i + 1) * 0.022).ball
          g.position.set(p.x, p.y, p.z)
          ;(g.material as THREE_NS.MeshBasicMaterial).opacity = showTrail * 0.5 * (1 - i / trail.length)
        })
        // impact flash + ring at the contact point
        const hitT = since >= 0 && since < 0.45 ? since / 0.45 : -1
        if (hitT >= 0) {
          const at = playAt(sec - since).ball
          ring.position.set(at.x, at.y, at.z)
          flash.position.set(at.x, at.y, at.z)
          ring.lookAt(camera.position); flash.lookAt(camera.position)
          ring.scale.setScalar(1 + hitT * 3)
          ringMat.opacity = (1 - hitT) * 0.9
          flash.scale.setScalar(1 + hitT * 1.5)
          flashMat.opacity = Math.max(0, 1 - hitT * 3) * 0.7
        } else { ringMat.opacity = 0; flashMat.opacity = 0 }
        renderer.render(scene, camera)
      }

      let raf = 0
      let last = performance.now()
      let sim = 0 // game time: runs slower during the spike (slow motion)
      const loop = (now: number): void => {
        raf = 0
        if (!alive) return
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
        last = now
        if (!document.hidden) {
          sim += dt * timeScale(sim % PLAY)
          draw(sim)
        }
        raf = window.requestAnimationFrame(loop)
      }
      if (reducedMotion()) draw(1.7) // the hitter in the air
      else raf = window.requestAnimationFrame(loop)

      cleanup = () => {
        if (raf) window.cancelAnimationFrame(raf)
        ro?.disconnect()
        scene.environment = null
        disposables.forEach(d => { try { d.dispose() } catch { /* ignore */ } })
        renderer.dispose()
        renderer.domElement.remove()
      }
    }).catch(() => { if (alive) setFallback(true) })

    return () => { alive = false; cleanup?.() }
  }, [fallback])

  if (fallback) return <LoginShowcase />
  return (
    <div className="login-arena3d" aria-hidden="true">
      <div ref={hostRef} className="login-arena3d__stage" />
      {/* TV score bug — the render loop writes the numbers (no React re-render per frame) */}
      <div ref={bugRef} className="login-arena3d__bug">
        <div className="login-arena3d__bug-head"><span>VOLLEYBALL</span><span data-bug="set">SET 1</span></div>
        <div className="login-arena3d__bug-row is-blue" data-bug="row-blue"><i /><span>BLUE</span><b data-bug="blue">00</b></div>
        <div className="login-arena3d__bug-row is-red" data-bug="row-red"><i /><span>RED</span><b data-bug="red">00</b></div>
      </div>
    </div>
  )
}

export default LoginArena3D
