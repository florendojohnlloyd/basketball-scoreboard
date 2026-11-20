/**
 * LoginHoops3D — a real-time 3D one-on-one on a street court (three.js), shown on the login screen
 * when 🏀 Basketball is picked. Nothing to play: the ball handler sizes the defender up, goes
 * crossover → between the legs → fake → behind the back, the defender trips and sits down, and the
 * handler drives and dunks (choreography in hoops3dPlay.ts). The "Play shootout" button next to the
 * sport buttons swaps this for the playable hoop (LoginCourt).
 *
 * Drawn like an anime, not like a console game: cel shading (flat tones per colour), black ink
 * outlines round the players, the ball and the hoop (three.js OutlineEffect), a bright daytime park
 * court and no tone mapping, so the colours stay flat and saturated.
 *
 * Built from the same parts as the volleyball arena (LoginArena3D): its built-in male figures (the
 * sculpted athlete from Blender is the women's volleyball player), one (cel-shaded) body material,
 * one print atlas.
 * The ball is glued to the skeleton: it travels between the real hand position and the court, so
 * it never floats away from the dribbling hand; for the dunk the whole body is moved so the hand
 * is on the rim.
 *
 * Without WebGL (old GPU driver, tests) it renders nothing and calls onUnavailable — the login
 * screen then shows the playable hoop instead. "Reduce motion" renders one still frame of the
 * dunk. Rendering pauses while the window is hidden; everything is disposed on unmount.
 */
import React, { useEffect, useRef, useState } from 'react'
import type * as THREE_NS from 'three'
import {
  hasWebGL, reducedMotion, HIP_UP, SKIN, HAIR, netTexture, printAtlas, figureFactory, athleteFactory, bodyMaterial, applyPose, place, rng,
  type THREE, type Keep, type Figure, type Kit, type AthleteModel,
} from './LoginArena3D'
import { POSES, blendPose } from './arena3dPlay'
import { hoopsAt, cameraAt, callout, fadeAt, timeScale, dunkFocus, LOOP, RIM, BALL_R, T_SLAM, type BallAnchor, type Baller, type Hand } from './hoops3dPlay'

// court (m): the rim is the origin, the baseline is behind it on +x, half court at −x
const BASELINE_X = 1.575
const HALF_X = -12.4
const HALF_W = 7.5
const KEY_X = BASELINE_X - 5.8
const KEY_W = 2.45
const ARC_R = 6.75
const ARC_Z = 6.6
// the floor plane (and its texture) covers this much
const FLOOR = { x0: -15, x1: 7, z0: -11, z1: 11 }

// forearm: the palm, and the centre of a ball held in it, measured from the elbow
const PALM = 0.34
const HELD = 0.44

/** Scenery is painted flat: no ink outline round it. */
const flat = <M extends THREE_NS.Material>(m: M): M => { m.userData.outlineParameters = { visible: false }; return m }

function courtTexture(T: THREE): THREE_NS.CanvasTexture {
  const ppm = 48
  const c = document.createElement('canvas')
  c.width = (FLOOR.x1 - FLOOR.x0) * ppm; c.height = (FLOOR.z1 - FLOOR.z0) * ppm
  const g = c.getContext('2d')!
  const X = (x: number): number => (x - FLOOR.x0) * ppm
  const Z = (z: number): number => (z - FLOOR.z0) * ppm
  const r = rng(7)
  // asphalt around the court
  g.fillStyle = '#aab1bb'; g.fillRect(0, 0, c.width, c.height)
  // the court: painted concrete, blue key, like a city park court
  g.fillStyle = '#c6ccd5'; g.fillRect(X(HALF_X), Z(-HALF_W), X(BASELINE_X) - X(HALF_X), Z(HALF_W) - Z(-HALF_W))
  // inside the arc a shade lighter
  const a0 = Math.asin(ARC_Z / ARC_R)
  const arc = (): void => {
    g.beginPath()
    g.moveTo(X(BASELINE_X), Z(-ARC_Z))
    g.lineTo(X(-Math.cos(a0) * ARC_R), Z(-ARC_Z))
    g.arc(X(0), Z(0), ARC_R * ppm, Math.PI + a0, Math.PI - a0, true)
    g.lineTo(X(BASELINE_X), Z(ARC_Z))
  }
  arc(); g.closePath(); g.fillStyle = '#d2d7df'; g.fill()
  g.fillStyle = '#8fc6ee'; g.fillRect(X(KEY_X), Z(-KEY_W), X(BASELINE_X) - X(KEY_X), Z(KEY_W) - Z(-KEY_W))
  g.beginPath(); g.arc(X(KEY_X), Z(0), 1.8 * ppm, Math.PI / 2, Math.PI * 1.5); g.fillStyle = '#8fc6ee'; g.fill()
  // worn paint: speckles and a few darker patches
  for (let i = 0; i < 12000; i++) {
    g.globalAlpha = 0.015 + r() * 0.03
    g.fillStyle = r() < 0.5 ? '#000000' : '#ffffff'
    g.fillRect(r() * c.width, r() * c.height, 1 + r() * 2, 1 + r() * 2)
  }
  for (let i = 0; i < 40; i++) {
    g.globalAlpha = 0.02 + r() * 0.03
    g.fillStyle = '#5b6675'
    g.beginPath(); g.ellipse(r() * c.width, r() * c.height, 30 + r() * 120, 12 + r() * 50, r() * 3, 0, Math.PI * 2); g.fill()
  }
  g.globalAlpha = 1
  // lines (6 cm)
  g.strokeStyle = '#ffffff'; g.lineWidth = 0.07 * ppm
  g.strokeRect(X(HALF_X), Z(-HALF_W), X(BASELINE_X) - X(HALF_X), Z(HALF_W) - Z(-HALF_W))
  g.strokeRect(X(KEY_X), Z(-KEY_W), X(BASELINE_X) - X(KEY_X), Z(KEY_W) - Z(-KEY_W))
  g.beginPath(); g.arc(X(KEY_X), Z(0), 1.8 * ppm, 0, Math.PI * 2); g.stroke()
  arc(); g.stroke()
  g.beginPath(); g.arc(X(HALF_X), Z(0), 1.8 * ppm, -Math.PI / 2, Math.PI / 2); g.stroke()
  // no-charge arc under the rim
  g.beginPath(); g.arc(X(0), Z(0), 1.25 * ppm, Math.PI / 2, Math.PI * 1.5); g.stroke()
  // court name painted near half court
  g.fillStyle = 'rgba(255,255,255,0.75)'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.font = `900 ${1.05 * ppm}px "Arial Black", Impact, sans-serif`
  g.fillText('FITNESS EXCLUSIVE', X(-9.4), Z(4.9), 5.6 * ppm)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function ballTexture(T: THREE): THREE_NS.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#f07a1c'; g.fillRect(0, 0, c.width, c.height)
  // pebbled leather
  const r = rng(3)
  for (let i = 0; i < 2500; i++) {
    g.globalAlpha = 0.05 + r() * 0.06
    g.fillStyle = r() < 0.5 ? '#7a3208' : '#f08a3c'
    g.fillRect(r() * c.width, r() * c.height, 2, 2)
  }
  g.globalAlpha = 1
  // seams: the equator, two meridians and the two curved side seams
  g.strokeStyle = '#1a0f08'; g.lineWidth = 9
  const line = (f: (x: number) => number): void => {
    g.beginPath()
    for (let x = 0; x <= c.width; x += 4) { const y = f(x); if (x === 0) g.moveTo(x, y); else g.lineTo(x, y) }
    g.stroke()
  }
  line(() => c.height / 2)
  for (const x of [0, c.width / 2, c.width]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, c.height); g.stroke() }
  line(x => c.height / 2 + Math.cos((x / c.width) * Math.PI * 4) * c.height * 0.3)
  line(x => c.height / 2 - Math.cos((x / c.width) * Math.PI * 4) * c.height * 0.3)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}

function skyTexture(T: THREE): THREE_NS.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 512
  const g = c.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, 0, c.height)
  grad.addColorStop(0, '#2f86e6')
  grad.addColorStop(0.45, '#6db6f5')
  grad.addColorStop(0.7, '#c4e6ff')
  grad.addColorStop(1, '#eaf6ff')
  g.fillStyle = grad; g.fillRect(0, 0, c.width, c.height)
  // painted clouds: flat white puffs with a pale blue underside
  const r = rng(5)
  for (let i = 0; i < 7; i++) {
    const x = r() * c.width, y = 40 + r() * 230, w = 50 + r() * 70
    for (const [dy, col] of [[5, '#cfe4f7'], [0, '#ffffff']] as Array<[number, string]>) {
      g.fillStyle = col
      for (let k = 0; k < 6; k++) {
        g.beginPath(); g.ellipse(x + (k - 2.5) * w * 0.3, y + dy + Math.sin(k * 1.9 + i) * 5, w * (0.32 + (k % 3) * 0.06), 12 + (k % 2) * 6, 0, 0, Math.PI * 2); g.fill()
      }
    }
  }
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}

/** Backboard, rim, net, pole. Returns what moves on a dunk. */
function buildHoop(T: THREE, scene: THREE_NS.Scene, keep: Keep, tones: THREE_NS.Texture): { rim: THREE_NS.Object3D; net: THREE_NS.Mesh; board: THREE_NS.Object3D } {
  const steel = new T.MeshToonMaterial({ color: 0x3d4656, gradientMap: tones }); keep(steel)
  const box = new T.BoxGeometry(1, 1, 1); keep(box)
  const part = (parent: THREE_NS.Object3D, m: THREE_NS.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE_NS.Mesh => {
    const o = new T.Mesh(box, m)
    o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true
    parent.add(o)
    return o
  }
  const POLE_X = 3.0
  part(scene, steel, POLE_X, 1.75, 0, 0.18, 3.5, 0.18)
  part(scene, steel, POLE_X, 0.06, 0, 0.7, 0.12, 0.7)
  const board = new T.Group()
  scene.add(board)
  part(board, steel, (POLE_X + 0.45) / 2, 3.4, 0, POLE_X - 0.45, 0.14, 0.14)
  const brace = part(board, steel, (POLE_X + 0.45) / 2, 2.95, 0, POLE_X - 0.3, 0.07, 0.07)
  brace.rotation.z = -0.3
  // the board: white with the shooter's square
  const cv = document.createElement('canvas')
  cv.width = 512; cv.height = 300
  const g = cv.getContext('2d')!
  g.fillStyle = '#eef2f7'; g.fillRect(0, 0, cv.width, cv.height)
  g.strokeStyle = '#111827'; g.lineWidth = 12; g.strokeRect(6, 6, cv.width - 12, cv.height - 12)
  // 1.8 × 1.05 m board, bottom edge 15 cm below the rim: the square is 0.59 × 0.45 m sitting on rim height
  const px = cv.width / 1.8
  g.strokeStyle = '#dc2626'; g.lineWidth = 0.05 * px
  g.strokeRect(cv.width / 2 - 0.295 * px, cv.height - (0.15 + 0.45) * px, 0.59 * px, 0.45 * px)
  const boardTex = new T.CanvasTexture(cv); boardTex.colorSpace = T.SRGBColorSpace; keep(boardTex)
  const face = new T.MeshToonMaterial({ map: boardTex, gradientMap: tones }); keep(face)
  const edge = new T.MeshToonMaterial({ color: 0x1f2937, gradientMap: tones }); keep(edge)
  // box faces: +x, −x (toward the court), +y, −y, +z, −z
  const panel = new T.Mesh(box, [edge, face, edge, edge, edge, edge])
  panel.scale.set(0.05, 1.05, 1.8)
  panel.position.set(0.4, RIM.y - 0.15 + 0.525, 0)
  panel.castShadow = true
  board.add(panel)

  // rim: pivots where it is bolted to the board, so it can bend on a dunk
  const rim = new T.Group()
  rim.position.set(0.375, RIM.y, 0)
  board.add(rim)
  const orange = new T.MeshToonMaterial({ color: 0xf04a12, gradientMap: tones }); keep(orange)
  const ringGeo = new T.TorusGeometry(RIM.r, 0.014, 8, 40); keep(ringGeo)
  const ring = new T.Mesh(ringGeo, orange)
  ring.rotation.x = Math.PI / 2
  ring.position.set(-0.375, 0, 0)
  ring.castShadow = true
  rim.add(ring)
  part(rim, orange, -0.075, -0.02, 0, 0.15, 0.04, 0.12)
  const netTex = netTexture(T); keep(netTex)
  netTex.wrapS = T.RepeatWrapping; netTex.repeat.set(0.35, 1)
  const netGeo = new T.CylinderGeometry(RIM.r, 0.13, 0.42, 20, 4, true); keep(netGeo)
  netGeo.translate(0, -0.21, 0)
  const netMat = flat(new T.MeshBasicMaterial({ map: netTex, transparent: true, side: T.DoubleSide, alphaTest: 0.05, color: 0xffffff })); keep(netMat)
  const net = new T.Mesh(netGeo, netMat)
  net.position.set(-0.375, 0, 0)
  rim.add(net)
  return { rim, net, board }
}

/** Chain-link fence, lamp posts and the city behind it. */
function buildPark(T: THREE, scene: THREE_NS.Scene, keep: Keep): void {
  // fence: one diamond tile, repeated
  const cv = document.createElement('canvas')
  cv.width = 64; cv.height = 64
  const g = cv.getContext('2d')!
  g.strokeStyle = 'rgba(84,96,112,0.95)'; g.lineWidth = 2.4
  g.beginPath(); g.moveTo(0, 32); g.lineTo(32, 0); g.lineTo(64, 32); g.lineTo(32, 64); g.closePath(); g.stroke()
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; keep(tex)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  const steel = flat(new T.MeshBasicMaterial({ color: 0x6b7686 })); keep(steel)
  const box = new T.BoxGeometry(1, 1, 1); keep(box)
  const plane = new T.PlaneGeometry(1, 1); keep(plane)
  const FENCE_H = 3.4
  const fence = (x: number, z: number, len: number, yaw: number): void => {
    const t = tex.clone(); t.needsUpdate = true; t.repeat.set(len / 0.22, FENCE_H / 0.22); keep(t)
    const m = flat(new T.MeshBasicMaterial({ map: t, transparent: true, side: T.DoubleSide, alphaTest: 0.3 })); keep(m)
    const o = new T.Mesh(plane, m)
    o.scale.set(len, FENCE_H, 1); o.position.set(x, FENCE_H / 2, z); o.rotation.y = yaw
    scene.add(o)
    for (let i = 0; i <= Math.round(len / 3); i++) {
      const p = new T.Mesh(box, steel)
      const d = -len / 2 + (i * len) / Math.round(len / 3)
      p.scale.set(0.07, FENCE_H + 0.1, 0.07)
      p.position.set(x + Math.cos(yaw) * d, (FENCE_H + 0.1) / 2, z - Math.sin(yaw) * d)
      scene.add(p)
    }
    const rail = new T.Mesh(box, steel)
    rail.scale.set(len, 0.06, 0.06); rail.position.set(x, FENCE_H, z); rail.rotation.y = yaw
    scene.add(rail)
  }
  fence(-4, -10.4, 24, 0)
  fence(6.6, 0, 20.8, Math.PI / 2)

  // the city: pale blocks with rows of windows, hazy in the distance (one texture, tiled per building)
  const wc = document.createElement('canvas')
  wc.width = 64; wc.height = 128
  const wg = wc.getContext('2d')!
  wg.fillStyle = '#ffffff'; wg.fillRect(0, 0, 64, 128)
  const r = rng(21)
  for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
    const lit = r()
    wg.fillStyle = lit > 0.7 ? '#b9d6ee' : '#7f9fc0'
    wg.fillRect(x * 16 + 4, y * 16 + 4, 8, 9)
  }
  const wtex = new T.CanvasTexture(wc); wtex.colorSpace = T.SRGBColorSpace; keep(wtex)
  wtex.wrapS = wtex.wrapT = T.RepeatWrapping
  const roof = flat(new T.MeshBasicMaterial({ color: 0xb7b0a6 })); keep(roof)
  const WALLS = [0xf1e6d2, 0xe6d3c0, 0xd9dee6, 0xf0d9c8, 0xcfd8e0]
  const building = (x: number, z: number, w: number, h: number, d: number): void => {
    const t = wtex.clone(); t.needsUpdate = true; t.repeat.set(Math.max(1, Math.round(w / 4)), Math.max(1, Math.round(h / 8))); keep(t)
    const m = flat(new T.MeshBasicMaterial({ map: t, color: WALLS[Math.floor(r() * WALLS.length)] })); keep(m)
    const o = new T.Mesh(box, [m, m, roof, roof, m, m])
    o.scale.set(w, h, d); o.position.set(x, h / 2, z)
    scene.add(o)
  }
  for (let i = 0; i < 12; i++) building(-34 + i * 6.6 + r() * 2, -26 - r() * 12, 5 + r() * 3, 5 + r() * 9, 6)
  for (let i = 0; i < 7; i++) building(20 + r() * 10, -22 + i * 6.5, 6, 5 + r() * 8, 5 + r() * 3)

  // lamp posts along the far fence (off: it is daytime)
  const lampMat = flat(new T.MeshBasicMaterial({ color: 0xe5e9ef })); keep(lampMat)
  for (const x of [-11.5, -3.5, 4.5]) {
    const pole = new T.Mesh(box, steel)
    pole.scale.set(0.12, 7, 0.12); pole.position.set(x, 3.5, -10.9)
    scene.add(pole)
    const head = new T.Mesh(box, lampMat)
    head.scale.set(0.7, 0.12, 0.35); head.position.set(x, 7, -10.5)
    scene.add(head)
  }
}

type Jersey = Omit<Kit, 'front' | 'back'> & { n: number; name: string; ink: string }
const PLAYERS: { handler: Jersey; defender: Jersey } = {
  // red-orange against blue, like a street-court pick-up game
  handler: {
    n: 1, name: 'JALOY', ink: '#ffffff', skin: SKIN.tan, hair: HAIR.black, style: 'fade', h: 1.0,
    shirt: 0xe8321a, panel: 0xff8a1f, trim: 0xffffff, shorts: 0x1c1f26, stripe: 0xe8321a,
    legs: 'shorts', sleeves: 'cap', pads: 0x1c1f26, shoe: 0xe8321a, sole: 0xffffff,
  },
  defender: {
    n: 7, name: 'CRUZ', ink: '#ffffff', skin: SKIN.brown, hair: HAIR.dark, style: 'short', h: 1.02,
    shirt: 0x2f7be6, panel: 0x123a8f, trim: 0xffffff, shorts: 0x123a8f, stripe: 0xffffff,
    legs: 'shorts', sleeves: 'cap', pads: 0x123a8f, shoe: 0xff8a1f, sole: 0xffffff,
  },
}
const pad2 = (n: number): string => String(Math.min(n, 99)).padStart(2, '0')

export function LoginHoops3D({ onUnavailable }: { onUnavailable?: () => void }): React.ReactElement | null {
  const hostRef = useRef<HTMLDivElement>(null)
  const callRef = useRef<HTMLDivElement>(null)
  const fadeRef = useRef<HTMLDivElement>(null)
  const dunksRef = useRef<HTMLElement>(null)
  const [dead, setDead] = useState(() => !hasWebGL())
  const gone = useRef(onUnavailable)
  gone.current = onUnavailable

  useEffect(() => { if (dead) gone.current?.() }, [dead])

  useEffect(() => {
    if (dead) return
    const host = hostRef.current
    if (!host) return
    let alive = true
    let cleanup: (() => void) | null = null

    // the sculpted men's player from Blender (shared/models/baller.glb); without it the built-in figures play
    const loadBaller = (): Promise<AthleteModel | null> =>
      Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('@renderer/shared/models/baller.glb?url')])
        .then(([{ GLTFLoader }, { default: url }]) => new GLTFLoader().loadAsync(new URL(url, document.baseURI).href) as Promise<AthleteModel>)
        .catch((err) => { console.warn('[LoginHoops3D] baller model not loaded:', err); return null })

    void Promise.all([import('three'), import('three/examples/jsm/effects/OutlineEffect.js'), import('three/examples/jsm/environments/RoomEnvironment.js'), loadBaller()]).then(([T, { OutlineEffect }, { RoomEnvironment }, ballerModel]) => {
      if (!alive) return
      const disposables: Array<{ dispose: () => void }> = []
      const keep: Keep = (d) => { disposables.push(d) }

      let renderer: THREE_NS.WebGLRenderer
      try {
        renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
      } catch { setDead(true); return }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = T.PCFShadowMap
      renderer.toneMapping = T.NoToneMapping // flat, saturated scenery
      renderer.domElement.className = 'login-arena3d__canvas'
      host.appendChild(renderer.domElement)

      const scene = new T.Scene()
      const sky = skyTexture(T); keep(sky)
      scene.background = sky
      scene.fog = new T.Fog(0xd6ecff, 35, 130)
      // ink outlines round everything that is not marked flat()
      const ink = new OutlineEffect(renderer, { defaultThickness: 0.0032, defaultColor: [0.05, 0.05, 0.08], defaultAlpha: 1 })
      // cel shading: light falls in three flat steps
      const tones = new T.DataTexture(new Uint8Array([150, 215, 255]), 3, 1, T.RedFormat)
      tones.minFilter = tones.magFilter = T.NearestFilter
      tones.needsUpdate = true
      keep(tones)
      const camera = new T.PerspectiveCamera(36, 1, 0.2, 120)

      // midday sun from the camera side (the only shadow caster) and a bright sky
      scene.add(new T.HemisphereLight(0xffffff, 0xc9d3e2, 1.5))
      const key = new T.DirectionalLight(0xffffff, 2.1)
      key.position.set(-8, 14, 8)
      key.target.position.set(-3, 0, 0)
      key.castShadow = true
      key.shadow.mapSize.set(2048, 2048)
      Object.assign(key.shadow.camera, { left: -7.5, right: 7.5, top: 6, bottom: -6, near: 1, far: 40 })
      key.shadow.bias = -0.0004
      key.shadow.normalBias = 0.02
      scene.add(key); scene.add(key.target)

      // court
      const courtTex = courtTexture(T); keep(courtTex)
      const floorGeo = new T.PlaneGeometry(FLOOR.x1 - FLOOR.x0, FLOOR.z1 - FLOOR.z0); keep(floorGeo)
      const floorMat = flat(new T.MeshLambertMaterial({ map: courtTex })); keep(floorMat)
      const floor = new T.Mesh(floorGeo, floorMat)
      floor.rotation.x = -Math.PI / 2
      floor.position.set((FLOOR.x0 + FLOOR.x1) / 2, 0, (FLOOR.z0 + FLOOR.z1) / 2)
      floor.receiveShadow = true
      scene.add(floor)
      const outerGeo = new T.PlaneGeometry(160, 160); keep(outerGeo)
      const outerMat = flat(new T.MeshLambertMaterial({ color: 0xaab1bb })); keep(outerMat)
      const outer = new T.Mesh(outerGeo, outerMat)
      outer.rotation.x = -Math.PI / 2; outer.position.y = -0.01
      scene.add(outer)

      const hoop = buildHoop(T, scene, keep, tones)
      buildPark(T, scene, keep)

      // people
      const atlas = printAtlas(T); keep(atlas.texture)
      // people: lit like in a console game (PBR skin and cloth, soft reflections), no ink outline
      const pmrem = new T.PMREMGenerator(renderer)
      const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; keep(env)
      pmrem.dispose()
      scene.environment = env
      const bodyMat = flat(bodyMaterial(T)); keep(bodyMat)
      bodyMat.envMapIntensity = 0.55
      const printMat = flat(new T.MeshBasicMaterial({ map: atlas.texture, alphaTest: 0.45 })); keep(printMat)
      // men's game: the built-in male figures (the sculpted athlete.glb is the women's volleyball player)
      let factory: ReturnType<typeof figureFactory>
      try {
        factory = ballerModel ? athleteFactory(T, ballerModel, bodyMat, printMat, keep) : figureFactory(T, bodyMat, printMat, keep)
      } catch (err) {
        console.warn('[LoginHoops3D] baller model unusable:', err)
        factory = figureFactory(T, bodyMat, printMat, keep)
      }
      const baller = (j: Jersey): Figure => {
        const { n, name, ink, ...kit } = j
        // athletes: muscular arms and legs, broad shoulders
        const f = factory.build({ ...kit, build: 1.38, front: atlas.front(n, ink), back: atlas.back(n, name, ink) }, true)
        f.root.rotation.order = 'YXZ' // turn first, then lean
        scene.add(f.root)
        return f
      }
      const handler = baller(PLAYERS.handler)
      const defender = baller(PLAYERS.defender)
      // a few people watching from the far fence
      const casual = { legs: 'pants', sleeves: 'long', pads: null, shoe: 0xf4f4f5, sole: 0xe5e5e5 } as const
      const watchers: Array<{ fig: Figure; x: number; z: number; yaw: number; phase: number; cross: number }> = [
        { skin: SKIN.light, hair: HAIR.brown, shirt: 0x7c2d12, shorts: 0x1f2937, x: -7.6, z: -9.5, yaw: 0.25, cross: 1 },
        { skin: SKIN.dark, hair: HAIR.black, shirt: 0x334155, shorts: 0x111827, x: -6.7, z: -9.7, yaw: 0.1, cross: 0 },
        { skin: SKIN.olive, hair: HAIR.dark, shirt: 0x3f6212, shorts: 0x292524, x: -1.2, z: -9.6, yaw: -0.2, cross: 0.6 },
      ].map((w, i) => {
        const fig = factory.build({ ...casual, skin: w.skin, hair: w.hair, style: 'short', build: 1.2, h: 0.95 + i * 0.03, shirt: w.shirt, panel: w.shirt, trim: w.shirt, shorts: w.shorts, stripe: w.shorts }, false)
        scene.add(fig.root)
        return { fig, x: w.x, z: w.z, yaw: w.yaw, phase: i * 2.1, cross: w.cross }
      })
      factory.done()
      atlas.texture.needsUpdate = true

      // ball + a short light trail for the quick moves
      const ballTex = ballTexture(T); keep(ballTex)
      const ballGeo = new T.SphereGeometry(BALL_R, 32, 20); keep(ballGeo)
      const ballMat = new T.MeshToonMaterial({ map: ballTex, gradientMap: tones }); keep(ballMat)
      const ball = new T.Mesh(ballGeo, ballMat)
      ball.castShadow = true
      scene.add(ball)
      const TRAIL = 7
      const trail: THREE_NS.Mesh[] = []
      const past: THREE_NS.Vector3[] = []
      for (let i = 0; i < TRAIL; i++) {
        const m = flat(new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }))
        keep(m)
        const g = new T.Mesh(ballGeo, m)
        g.scale.setScalar(0.95 - i * 0.09)
        scene.add(g)
        trail.push(g)
        past.push(new T.Vector3())
      }
      // dunk flash: an expanding ring round the rim
      const ringGeo = new T.RingGeometry(0.24, 0.3, 40); keep(ringGeo)
      const ringMat = flat(new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false })); keep(ringMat)
      const ring = new T.Mesh(ringGeo, ringMat)
      ring.rotation.x = Math.PI / 2
      ring.position.set(RIM.x, RIM.y, RIM.z)
      scene.add(ring)

      let pull = 0
      const resize = (): void => {
        const w = host.clientWidth || 800
        const h = host.clientHeight || 600
        renderer.setSize(w, h, false)
        camera.aspect = w / h
        camera.fov = w / h < 1 ? 50 : 36
        pull = Math.max(0, Math.min(1, 1.35 / (w / h) - 1)) * (w / h < 1 ? 0.5 : 1)
        camera.updateProjectionMatrix()
      }
      resize()
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
      ro?.observe(host)

      const v = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(), look = new T.Vector3()
      // ── physics on top of the choreography: the keyframed pose is a target, the body follows it
      // with weight. Every joint is a damped spring (arms and head trail and overshoot a little, legs
      // stay tight so the feet hold the floor), and the trunk leans into every change of speed.
      type Body = { q: Record<string, number[]>; w: Record<string, number[]>; x: number; z: number; vx: number; vz: number; sx: number; sz: number; lean: number[]; leanV: number[]; live: boolean }
      const bodies = new Map<Figure, Body>()
      /** [stiffness (rad/s), damping ratio] per joint */
      const SPRING: Record<string, [number, number]> = {
        spine: [13, 0.6], neck: [10, 0.5],
        shL: [15, 0.55], shR: [15, 0.55], elL: [17, 0.5], elR: [17, 0.5],
        hipL: [30, 0.9], hipR: [30, 0.9], kneeL: [34, 0.95], kneeR: [34, 0.95],
      }
      const LEAN = 3.4 // degrees of lean per m/s of speed gained
      const setBaller = (f: Figure, p: Baller, dt: number, stiff = 0): void => {
        let bd = bodies.get(f)
        if (!bd) { bd = { q: {}, w: {}, x: p.x, z: p.z, vx: 0, vz: 0, sx: 0, sz: 0, lean: [0, 0], leanV: [0, 0], live: false }; bodies.set(f, bd) }
        const pose = p.pose as unknown as Record<string, number[]>
        const jumped = Math.hypot(p.x - bd.x, p.z - bd.z) > 1.2
        if (dt <= 0 || !bd.live || jumped) {
          // a still frame, the first frame or a cut: no history to carry over
          for (const k of Object.keys(pose)) { bd.q[k] = [...pose[k]]; bd.w[k] = [0, 0, 0] }
          bd.x = p.x; bd.z = p.z; bd.vx = bd.vz = bd.sx = bd.sz = 0; bd.lean = [0, 0]; bd.leanV = [0, 0]
          bd.live = dt > 0
          applyPose(f, p.pose)
        } else {
          const steps = Math.max(1, Math.ceil(dt / 0.012)), h = dt / steps
          // speed of the body, and how much it changed over the last moment
          bd.vx = (p.x - bd.x) / dt; bd.vz = (p.z - bd.z) / dt
          bd.x = p.x; bd.z = p.z
          const follow = 1 - Math.exp(-dt * 7)
          bd.sx += (bd.vx - bd.sx) * follow; bd.sz += (bd.vz - bd.sz) * follow
          const ax = bd.vx - bd.sx, az = bd.vz - bd.sz
          const fwd = ax * Math.sin(p.yaw) + az * Math.cos(p.yaw), side = ax * Math.cos(p.yaw) - az * Math.sin(p.yaw)
          const want = [Math.max(-14, Math.min(14, fwd * LEAN)), Math.max(-12, Math.min(12, -side * LEAN))]
          const out: Record<string, number[]> = {}
          for (let n = 0; n < steps; n++) {
            for (let i = 0; i < 2; i++) {
              bd.leanV[i] += (144 * (want[i] - bd.lean[i]) - 2 * 0.6 * 12 * bd.leanV[i]) * h
              bd.lean[i] += bd.leanV[i] * h
            }
            for (const k of Object.keys(pose)) {
              const [w0, zeta] = SPRING[k] ?? [20, 0.8]
              // while the hand is on the rim (or reaching for it) the body must be where the play says
              const wn = w0 + (60 - w0) * stiff, zt = zeta + (1 - zeta) * stiff
              const q = bd.q[k] ?? (bd.q[k] = [...pose[k]]), w = bd.w[k] ?? (bd.w[k] = [0, 0, 0])
              for (let i = 0; i < 3; i++) {
                w[i] += (wn * wn * (pose[k][i] - q[i]) - 2 * zt * wn * w[i]) * h
                q[i] += w[i] * h
              }
            }
          }
          for (const k of Object.keys(pose)) out[k] = bd.q[k]
          out.spine = [bd.q.spine[0] + bd.lean[0] * (1 - stiff), bd.q.spine[1], bd.q.spine[2] + bd.lean[1] * (1 - stiff)]
          applyPose(f, out as unknown as Baller['pose'])
        }
        f.root.position.set(p.x, (p.y + HIP_UP) * f.h, p.z)
        f.root.rotation.set(p.pitch, p.yaw, p.roll)
        f.root.updateMatrixWorld(true)
      }
      /** A point on the forearm of the handler, `d` metres from the elbow, in the world. */
      const forearm = (hand: Hand, d: number, out: THREE_NS.Vector3): THREE_NS.Vector3 =>
        out.set(0, -d, 0).applyMatrix4(handler.joints[`el${hand}`].matrixWorld)
      const anchor = (an: BallAnchor, out: THREE_NS.Vector3): THREE_NS.Vector3 =>
        an.at === 'hand' ? forearm(an.hand, HELD, out) : out.set(an.x, Math.max(an.y, BALL_R), an.z)

      // captions and the dunk counter: written straight to the DOM, only when they change
      const callEl = callRef.current, fadeEl = fadeRef.current, dunksEl = dunksRef.current
      let shownCall = '', shownFade = -1, shownDunks = ''
      let lastT = 0
      let lastBall: THREE_NS.Vector3 | null = null

      const draw = (sec: number, dt: number): void => {
        const s = hoopsAt(sec)
        // near the dunk the pose is followed exactly: the hand has to meet the rim
        const exact = Math.max(s.grab, dunkFocus(s.t))
        setBaller(handler, s.handler, dt, Math.min(1, exact))
        setBaller(defender, s.defender, dt)
        // the dunking hand goes on the rim: move the whole body by what is missing
        if (s.grab > 0) {
          forearm(s.hand, PALM, v)
          handler.root.position.x += (RIM.x - RIM.r * 0.85 - v.x) * s.grab
          handler.root.position.y += (RIM.y + 0.03 - v.y) * s.grab
          handler.root.position.z += (RIM.z - v.z) * s.grab
          handler.root.updateMatrixWorld(true)
        }
        anchor(s.ball.from, a); anchor(s.ball.to, b)
        ball.position.copy(a).lerp(b, s.ball.u)
        // rolls the way it travels
        if (lastBall && dt > 0) {
          const dx = ball.position.x - lastBall.x, dz = ball.position.z - lastBall.z, dy = ball.position.y - lastBall.y
          ball.rotateOnWorldAxis(v.set(0, 0, 1), -(dx + dy * 0.6) / BALL_R * 0.5)
          ball.rotateOnWorldAxis(v.set(1, 0, 0), dz / BALL_R * 0.5)
        }
        // trail: where the ball was the last few frames, shown while it moves fast
        const cutLoop = s.t < lastT
        if (!lastBall || cutLoop) { lastBall = ball.position.clone(); past.forEach(p => p.copy(ball.position)) }
        const speed = dt > 0 ? ball.position.distanceTo(lastBall) / dt : 0
        if (dt > 0) { for (let i = TRAIL - 1; i > 0; i--) past[i].copy(past[i - 1]); past[0].copy(lastBall) }
        const glow = Math.max(0, Math.min(1, (speed - 5) / 6)) * (s.t < T_SLAM + 0.5 ? 1 : 0)
        trail.forEach((g, i) => {
          g.position.copy(past[i])
          ;(g.material as THREE_NS.MeshBasicMaterial).opacity = glow * 0.32 * (1 - i / TRAIL)
        })
        lastBall.copy(ball.position)
        lastT = s.t

        // the rim bends and springs back, the net snaps down, a ring of light
        const since = s.t - T_SLAM
        const hit = since >= 0 && since < 1.6
        hoop.rim.rotation.z = s.grab * 0.09 + (hit ? Math.sin(since * 26) * 0.05 * Math.exp(-since * 3.2) : 0)
        hoop.board.rotation.z = hit ? Math.sin(since * 34) * 0.006 * Math.exp(-since * 3) : 0
        hoop.net.scale.y = 1 + (hit ? 0.5 * Math.exp(-since * 5) * Math.abs(Math.cos(since * 14)) : 0)
        hoop.net.rotation.z = hit ? Math.sin(since * 11) * 0.22 * Math.exp(-since * 2.4) : 0
        const flashT = since >= 0 && since < 0.5 ? since / 0.5 : -1
        if (flashT >= 0) { ring.scale.setScalar(1 + flashT * 4.5); ringMat.opacity = (1 - flashT) * 0.85 } else ringMat.opacity = 0

        // watchers: shift their weight, throw their arms up for the dunk
        for (const w of watchers) {
          const wow = since > 0.15 && since < 2.6 ? Math.min(1, (since - 0.15) / 0.25) * (1 - Math.max(0, (since - 2.1) / 0.5)) : 0
          const pose = blendPose(blendPose(POSES.stand, POSES.armsCrossed, w.cross), POSES.cheer, wow)
          pose.spine = [pose.spine[0] + Math.sin(sec * 0.8 + w.phase) * 2, 0, 0]
          place(w.fig, pose, w.x, Math.abs(Math.sin(sec * 8 + w.phase)) * 0.12 * wow, w.z, w.yaw)
        }

        const shot = cameraAt(s, pull)
        const shake = hit ? Math.exp(-since * 7) * 0.05 : 0
        camera.position.set(shot.pos[0] + Math.sin(sec * 61) * shake, shot.pos[1] + Math.cos(sec * 53) * shake, shot.pos[2])
        camera.lookAt(look.set(shot.look[0], shot.look[1], shot.look[2]))
        // push in a little for the dunk
        const fov = (camera.aspect < 1 ? 50 : 36) - 4 * dunkFocus(s.t)
        if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix() }

        const text = callout(s.t)
        if (text !== shownCall) {
          shownCall = text
          if (callEl) {
            if (text) callEl.textContent = text
            callEl.classList.remove('is-on')
            if (text) { void callEl.offsetWidth; callEl.classList.add('is-on') }
            callEl.classList.toggle('is-big', /!$/.test(text))
          }
        }
        const f = Math.round(fadeAt(s.t) * 50) / 50
        if (f !== shownFade) { shownFade = f; if (fadeEl) fadeEl.style.opacity = String(f) }
        const dunks = pad2(s.loop + (s.t >= T_SLAM ? 1 : 0))
        if (dunks !== shownDunks) { shownDunks = dunks; if (dunksEl) dunksEl.textContent = dunks }
        ink.render(scene, camera)
      }

      let raf = 0
      let last = performance.now()
      let sim = 0 // game time: runs slower for the ankle breaker and the dunk
      const loop = (now: number): void => {
        raf = 0
        if (!alive) return
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
        last = now
        if (!document.hidden) {
          const step = dt * timeScale(sim % LOOP)
          sim += step
          draw(sim, step)
        }
        raf = window.requestAnimationFrame(loop)
      }
      if (reducedMotion()) draw(T_SLAM - 0.02, 0) // one still frame: the dunk
      else raf = window.requestAnimationFrame(loop)

      // lets a test or a screenshot script put the scene at a moment of its choice
      const dbg = window as unknown as { __hoops3d?: { seek: (t: number) => void } }
      dbg.__hoops3d = { seek: (t: number) => { if (raf) { window.cancelAnimationFrame(raf); raf = 0 } lastBall = null; draw(t, 0) } }

      cleanup = () => {
        if (raf) window.cancelAnimationFrame(raf)
        delete dbg.__hoops3d
        ro?.disconnect()
        scene.background = null
        scene.environment = null
        disposables.forEach(d => { try { d.dispose() } catch { /* ignore */ } })
        renderer.dispose()
        renderer.domElement.remove()
      }
    }).catch(() => { if (alive) setDead(true) })

    return () => { alive = false; cleanup?.() }
  }, [dead])

  if (dead) return null
  return (
    <div className="login-arena3d login-hoops3d" aria-hidden="true">
      <div ref={hostRef} className="login-arena3d__stage" />
      <div className="login-arena3d__bug login-hoops3d__bug">
        <div className="login-arena3d__bug-head"><span>STREETBALL</span><span>1-ON-1</span></div>
        <div className="login-arena3d__bug-row is-orange"><i /><span>DUNKS</span><b ref={dunksRef}>00</b></div>
      </div>
      {/* move captions and the fade between loops — the render loop writes them */}
      <div ref={callRef} className="login-hoops3d__call" />
      <div ref={fadeRef} className="login-hoops3d__fade" />
    </div>
  )
}

export default LoginHoops3D
