/**
 * LoginBallMorph — the default login background: one ball in a dark studio, rendered in real time with
 * three.js. It goes round four sports: volleyball → basketball → pickleball → badminton → volleyball.
 * At each change it spins up while a glowing seam sweeps over it and turns it into the next ball; a
 * basketball or pickleball drops and bounces on a glossy floor, and for badminton the ball shrinks
 * to the cork of a shuttlecock and grows its feather skirt (timeline in ballMorphPlay.ts).
 *
 * Every look is painted onto a canvas texture (volleyball panels; pebbled basketball with its 8-panel
 * channels; holed pickleball; white cork); one standard (PBR) material blends the old and the new
 * one across the seam in its shader, so it is one ball, not two cross-faded ones. The floor
 * reflection is a mirrored copy of the ball under a semi-transparent floor.
 *
 * Without WebGL it renders nothing and calls onUnavailable. "Reduce motion" shows one still frame.
 * Rendering pauses while the window is hidden; everything is disposed on unmount.
 */
import React, { useEffect, useRef, useState } from 'react'
import type * as THREE_NS from 'three'
import { hasWebGL, reducedMotion } from './LoginArena3D'
import { ballAt, seamAt, LOOP, R, FLOOR_Y, SIZE, SPORTS, type Sport } from './ballMorphPlay'

type THREE = typeof import('three')

const TEX_W = 1024
const TEX_H = 512

/** Paints an equirectangular ball texture: `paint(d)` gets the surface direction for each pixel. */
function ballTexture(T: THREE, paint: (x: number, y: number, z: number, out: number[]) => void): THREE_NS.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = TEX_W; c.height = TEX_H
  const g = c.getContext('2d')!
  const img = g.createImageData(TEX_W, TEX_H)
  const px = [0, 0, 0]
  for (let j = 0; j < TEX_H; j++) {
    // same mapping as THREE.SphereGeometry (canvas row 0 is the top of the ball)
    const v = (j + 0.5) / TEX_H
    const sv = Math.sin(v * Math.PI), y = Math.cos(v * Math.PI)
    for (let i = 0; i < TEX_W; i++) {
      const u = (i + 0.5) / TEX_W
      const x = -Math.cos(u * Math.PI * 2) * sv
      const z = Math.sin(u * Math.PI * 2) * sv
      paint(x, y, z, px)
      const o = (j * TEX_W + i) * 4
      img.data[o] = px[0]; img.data[o + 1] = px[1]; img.data[o + 2] = px[2]; img.data[o + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** cheap repeatable noise in 0..1 from a lattice cell */
const hash = (a: number, b: number, c: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453
  return s - Math.floor(s)
}

const mix3 = (out: number[], a: readonly number[], k: number, b: readonly number[]): void => {
  out[0] = a[0] + (b[0] - a[0]) * k; out[1] = a[1] + (b[1] - a[1]) * k; out[2] = a[2] + (b[2] - a[2]) * k
}

/**
 * Classic volleyball: six panels of three strips, each panel turned against its neighbours. As on a
 * real ball the panels are not square: the long sides of a panel bow out into the ends of the
 * neighbouring panel's strips, so every seam is a curve and every strip is widest in the middle.
 */
function paintVolleyball(x: number, y: number, z: number, out: number[]): void {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z)
  const BOW = 0.22
  // how far a panel reaches over its long side, by the place along that side (0 at the corners)
  const bow = (along: number, dom: number): number => 1 + BOW * (1 - Math.min(1, (along / Math.max(dom, 1e-6)) ** 2))
  const ex = ax * bow(z, ax), ey = ay * bow(x, ay), ez = az * bow(y, az)
  let c: number, reach: number, best: number, second: number
  if (ex >= ey && ex >= ez) { c = y / ax; reach = bow(z, ax); best = ex; second = Math.max(ey, ez) }
  else if (ey >= ez) { c = z / ay; reach = bow(x, ay); best = ey; second = Math.max(ex, ez) }
  else { c = x / az; reach = bow(y, az); best = ez; second = Math.max(ex, ey) }
  // three strips of the same width at every place along the panel
  const half = Math.atan(reach)
  const a = Math.atan(c) / (half / 3) // -3..3 across the panel, strip borders at ±1
  const strip = a < -1 ? 0 : a < 1 ? 1 : 2
  // every panel has the same three colours, in the same order: yellow, white, blue
  const YELLOW = [246, 196, 34], BLUE = [28, 78, 190], WHITE = [244, 243, 236]
  const base = [YELLOW, WHITE, BLUE][strip]
  // soft panel shading so the strips read as slightly puffy
  const inStrip = (Math.min(5.999, Math.max(0, a + 3)) / 2) % 1
  const puff = 0.88 + 0.12 * Math.sin(inStrip * Math.PI)
  out[0] = base[0] * puff; out[1] = base[1] * puff; out[2] = base[2] * puff
  // seams, about the same width everywhere: between strips, and where a panel meets its neighbours
  const stripSeam = Math.min(Math.abs(a + 1), Math.abs(a - 1)) * (half / 3) * 0.8
  const panelSeam = (best - second) / 1.5
  const seam = Math.min(stripSeam, panelSeam) / 0.011
  if (seam < 1.5) mix3(out, out, 1 - Math.max(0, (seam - 1) * 2), [34, 36, 46])
  // faint leather grain
  const n = (hash(Math.floor(x * 160), Math.floor(y * 160), Math.floor(z * 160)) - 0.5) * 10
  out[0] += n; out[1] += n; out[2] += n
}

/** Distance to the nearest jittered point of a 3D cell grid (Worley noise), 0 at a pebble centre. */
function cells(x: number, y: number, z: number): number {
  const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z)
  let best = 9
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const gx = cx + i, gy = cy + j, gz = cz + k
    const dx = gx + hash(gx, gy, gz) - x, dy = gy + hash(gy, gz, gx) - y, dz = gz + hash(gz, gx, gy) - z
    const d = dx * dx + dy * dy + dz * dz
    if (d < best) best = d
  }
  return Math.sqrt(best)
}

/**
 * Basketball (the classic 8-panel ball): pebbled brown-orange leather with black channels — one
 * great circle round the middle, a second one across it, and two curved lines, one on each side,
 * running parallel to the second circle (they cross the first circle, never the second).
 */
function paintBasketball(x: number, y: number, z: number, out: number[]): void {
  const LEATHER = [186, 82, 42]
  // pebbles: round bumps with darker gaps between them
  const f = cells(x * 95, y * 95, z * 95)
  const pebble = 1.05 - 0.34 * Math.min(1, f * f * 1.6)
  out[0] = LEATHER[0] * pebble; out[1] = LEATHER[1] * pebble; out[2] = LEATHER[2] * pebble
  // the channels
  const w = 0.02
  let d = Math.min(Math.abs(y), Math.abs(x))
  const g = sideCurve(x, y, z)
  if (Math.abs(g) < 0.12) {
    // turn the level-set value into a real distance, so the line keeps its width where it slants
    const e = 0.004
    const gx = (sideCurve(x + e, y, z) - g) / e, gy = (sideCurve(x, y + e, z) - g) / e, gz = (sideCurve(x, y, z + e) - g) / e
    d = Math.min(d, Math.abs(g) / Math.max(0.5, Math.hypot(gx, gy, gz)))
  }
  if (d < w * 1.5) mix3(out, out, 1 - Math.max(0, (d - w) / (w * 0.5)), [24, 20, 20])
}

/**
 * The two curved channels of a basketball, as a level set (0 on the line). Each is a closed loop
 * round one end of the x axis that bows in towards the upright circle: seen from the front it passes
 * the middle circle a quarter of a radius from the centre, and swings out to the edge above and below
 * (measured off a photo of a real ball: 0.24 R at the middle circle, 0.68 R at the silhouette).
 */
function sideCurve(x: number, y: number, z: number): number {
  const yz = y * y + z * z
  if (yz < 1e-6) return 1
  return Math.abs(x) - (0.24 + 0.44 * Math.pow(y * y / yz, 0.85))
}

/**
 * The pickleball holes: points spread evenly over the sphere (Fibonacci). Each also has a second
 * centre, pushed a little towards the top of the ball: the part of the hole outside that second
 * circle is the cut edge of the plastic (the wall of the hole), the rest is the inside of the ball.
 */
const HOLE_N = 32
const HOLES = Array.from({ length: HOLE_N }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / HOLE_N
  const r = Math.sqrt(1 - y * y)
  const a = i * Math.PI * (3 - Math.sqrt(5))
  const p = [Math.cos(a) * r, y, Math.sin(a) * r]
  // tangent pointing up the ball (sideways at the poles)
  let t = [-p[0] * p[1], 1 - p[1] * p[1], -p[2] * p[1]]
  let tl = Math.hypot(t[0], t[1], t[2])
  if (tl < 0.2) { t = [1 - p[0] * p[0], -p[1] * p[0], -p[2] * p[0]]; tl = Math.hypot(t[0], t[1], t[2]) }
  const q = [p[0] + 0.07 * t[0] / tl, p[1] + 0.07 * t[1] / tl, p[2] + 0.07 * t[2] / tl]
  const ql = Math.hypot(q[0], q[1], q[2])
  return [p[0], p[1], p[2], q[0] / ql, q[1] / ql, q[2] / ql] as const
})
const HOLE_A = 0.17
const HOLE_COS = Math.cos(HOLE_A), EDGE_COS = Math.cos(HOLE_A + 0.022), INNER_COS = Math.cos(HOLE_A - 0.012)

/** Pickleball: lime plastic with round holes you look into (cut edge, then the darker inside). */
function paintPickleball(x: number, y: number, z: number, out: number[]): void {
  const PLASTIC = [176, 222, 44], WALL = [214, 240, 120], INSIDE = [74, 108, 22], LINE = [58, 84, 16]
  let near = -1, hole = HOLES[0]
  for (const p of HOLES) { const d = p[0] * x + p[1] * y + p[2] * z; if (d > near) { near = d; hole = p } }
  out[0] = PLASTIC[0]; out[1] = PLASTIC[1]; out[2] = PLASTIC[2]
  if (near > HOLE_COS) {
    const inner = hole[3] * x + hole[4] * y + hole[5] * z
    if (inner > INNER_COS) {
      // the inside of the ball, darker towards the far side of the hole
      const deep = Math.min(1, (inner - INNER_COS) / (1 - INNER_COS))
      mix3(out, INSIDE, 0.35 * deep, [40, 62, 12])
    } else if (inner > INNER_COS - 0.004) { out[0] = LINE[0]; out[1] = LINE[1]; out[2] = LINE[2] } // where the wall ends
    else { out[0] = WALL[0]; out[1] = WALL[1]; out[2] = WALL[2] } // the cut edge of the plastic
  } else if (near > EDGE_COS) { out[0] = LINE[0]; out[1] = LINE[1]; out[2] = LINE[2] } // outline of the hole
  const n = (hash(Math.floor(x * 220), Math.floor(y * 220), Math.floor(z * 220)) - 0.5) * 6
  out[0] += n; out[1] += n; out[2] += n
}

/** Badminton: the cork of the shuttlecock, white leather. */
function paintCork(x: number, y: number, z: number, out: number[]): void {
  const n = (hash(Math.floor(x * 140), Math.floor(y * 140), Math.floor(z * 140)) - 0.5) * 8
  out[0] = 242 + n; out[1] = 241 + n; out[2] = 236 + n
}

/** The feather skirt of the shuttlecock: 16 feathers, a gap between their round tips, two thread rings. */
function featherTexture(T: THREE): THREE_NS.CanvasTexture {
  const W = 1024, H = 256, N = 16
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  g.clearRect(0, 0, W, H)
  const fw = W / N
  for (let i = 0; i < N; i++) {
    const x0 = i * fw
    // vane: full width near the cork, a rounded tip at the open end (top of the texture = v 1)
    g.fillStyle = 'rgba(250,250,247,0.97)'
    g.beginPath()
    g.moveTo(x0 + 1, H)
    g.lineTo(x0 + 1, 46)
    g.quadraticCurveTo(x0 + fw / 2, -6, x0 + fw - 1, 46)
    g.lineTo(x0 + fw - 1, H)
    g.closePath()
    g.fill()
    // shaft
    g.strokeStyle = 'rgba(205,205,200,1)'
    g.lineWidth = 2
    g.beginPath(); g.moveTo(x0 + fw / 2, H); g.lineTo(x0 + fw / 2, 22); g.stroke()
  }
  // thread rings near the cork
  g.fillStyle = 'rgba(40,60,110,1)'
  g.fillRect(0, H - 56, W, 5)
  g.fillRect(0, H - 96, W, 4)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** a round soft spot (for the halo and the floor shadow) */
function glowTexture(T: THREE, inner: string, outer: string): THREE_NS.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  grad.addColorStop(0, inner); grad.addColorStop(1, outer)
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256)
  return new T.CanvasTexture(c)
}

const LABEL: Record<Sport, string> = { volleyball: 'VOLLEYBALL', basketball: 'BASKETBALL', pickleball: 'PICKLEBALL', badminton: 'BADMINTON' }
const PAINT: Record<Sport, (x: number, y: number, z: number, out: number[]) => void> = {
  volleyball: paintVolleyball, basketball: paintBasketball, pickleball: paintPickleball, badminton: paintCork,
}
const ROUGH: Record<Sport, number> = { volleyball: 0.42, basketball: 0.66, pickleball: 0.3, badminton: 0.55 }
/** halo and rim-light colour per ball */
const TINT: Record<Sport, number> = { volleyball: 0x3d6cff, basketball: 0xff7a1f, pickleball: 0xb6e01f, badminton: 0x7fd8ff }

export function LoginBallMorph({ onUnavailable }: { onUnavailable?: () => void }): React.ReactElement | null {
  const hostRef = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLDivElement>(null)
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

    void Promise.all([import('three'), import('three/examples/jsm/environments/RoomEnvironment.js')]).then(([T, { RoomEnvironment }]) => {
      if (!alive) return
      const disposables: Array<{ dispose: () => void }> = []
      const keep = <D extends { dispose: () => void }>(d: D): D => { disposables.push(d); return d }

      let renderer: THREE_NS.WebGLRenderer
      try {
        renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
      } catch { setDead(true); return }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.toneMapping = T.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.05
      renderer.domElement.className = 'login-arena3d__canvas'
      host.appendChild(renderer.domElement)

      const scene = new T.Scene()
      const pmrem = new T.PMREMGenerator(renderer)
      const room = new RoomEnvironment()
      const env = keep(pmrem.fromScene(room, 0.04).texture)
      pmrem.dispose()
      scene.environment = env

      const camera = new T.PerspectiveCamera(30, 1, 0.1, 100)

      // ── the ball: one material that shows the old ball above the seam and the new one below
      const TEX = Object.fromEntries(SPORTS.map(s => [s, keep(ballTexture(T, PAINT[s]))])) as Record<Sport, THREE_NS.CanvasTexture>
      const uniforms = {
        uMap1: { value: TEX.volleyball as THREE_NS.Texture },
        uMap2: { value: TEX.basketball as THREE_NS.Texture },
        uRough1: { value: ROUGH.volleyball },
        uRough2: { value: ROUGH.basketball },
        uEdge: { value: seamAt(0) },
        uGlow: { value: 0 },
        uGlowColor: { value: new T.Color(TINT.basketball) },
      }
      // `map` is only there so three.js passes the texture coordinates; the colours come from uMap1/uMap2
      const mat = keep(new T.MeshStandardMaterial({ map: TEX.volleyball, roughness: 0.45, metalness: 0, envMapIntensity: 0.7 }))
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vBallPos;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBallPos = position;')
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vBallPos;\nuniform sampler2D uMap1;\nuniform sampler2D uMap2;\nuniform float uRough1;\nuniform float uRough2;\nuniform float uEdge;\nuniform float uGlow;\nuniform vec3 uGlowColor;\nfloat ballSide;\nfloat ballBand;')
          .replace('#include <map_fragment>', `
            float wob = 0.09 * sin(vBallPos.x * 7.0 + 1.3) * sin(vBallPos.z * 6.0 - 0.4);
            float dEdge = uEdge - (vBallPos.y + wob);
            ballSide = smoothstep(-0.012, 0.012, dEdge);
            ballBand = 1.0 - smoothstep(0.0, 0.11, abs(dEdge));
            diffuseColor *= mix(texture2D(uMap1, vMapUv), texture2D(uMap2, vMapUv), ballSide);
          `)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(uRough1, uRough2, ballSide);')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uGlowColor * ballBand * uGlow * 3.0;')
      }
      const geo = keep(new T.SphereGeometry(R, 96, 64))
      const ball = new T.Mesh(geo, mat)
      scene.add(ball)

      // ── the shuttlecock's feather skirt: grows out of the cork when the ball becomes a badminton shuttle
      const featherTex = keep(featherTexture(T))
      const skirtMat = keep(new T.MeshStandardMaterial({ map: featherTex, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.75, metalness: 0, envMapIntensity: 0.6 }))
      const corkR = R * SIZE.badminton
      const skirtGeo = keep(new T.LatheGeometry([new T.Vector2(corkR * 0.84, corkR * 0.3), new T.Vector2(corkR * 2.3, corkR * 4.3)], 48))
      const skirt = new T.Mesh(skirtGeo, skirtMat)
      const shuttle = new T.Group() // leans the shuttle over; the skirt spins inside it
      shuttle.add(skirt)
      scene.add(shuttle)

      // ── the floor: dark gloss that fades out at the edges, with the ball mirrored under it
      // the reflection: same blended ball, darker (shares the seam uniforms)
      const mirrorMat = keep(mat.clone())
      mirrorMat.onBeforeCompile = mat.onBeforeCompile
      mirrorMat.color.setScalar(0.2)
      mirrorMat.envMapIntensity = 0.15
      const mirror = new T.Mesh(geo, mirrorMat)
      mirror.matrixAutoUpdate = false
      const skirtMirrorMat = keep(skirtMat.clone())
      skirtMirrorMat.color.setScalar(0.2)
      skirtMirrorMat.envMapIntensity = 0.15
      const skirtMirror = new T.Mesh(skirtGeo, skirtMirrorMat)
      skirtMirror.matrixAutoUpdate = false
      scene.add(mirror, skirtMirror)
      const reflect = new T.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * FLOOR_Y, 0, 0, 1, 0, 0, 0, 0, 1)
      const floorFade = keep(glowTexture(T, '#ffffff', '#000000'))
      const floor = new T.Mesh(
        keep(new T.CircleGeometry(7, 64)),
        // unlit, so the rim lights leave no hot spots on it
        keep(new T.MeshBasicMaterial({ color: 0x0b0f18, transparent: true, opacity: 0.9, alphaMap: floorFade, depthWrite: false })),
      )
      floor.rotation.x = -Math.PI / 2
      floor.position.y = FLOOR_Y
      scene.add(floor)
      const shadowTex = keep(glowTexture(T, 'rgba(0,0,0,0.85)', 'rgba(0,0,0,0)'))
      const shadowMat = keep(new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }))
      const shadow = new T.Mesh(keep(new T.PlaneGeometry(2.6, 2.6)), shadowMat)
      shadow.rotation.x = -Math.PI / 2
      shadow.position.y = FLOOR_Y + 0.005
      scene.add(shadow)

      // ── the halo behind the ball, and a flash of light when it transforms
      const haloTex = keep(glowTexture(T, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)'))
      const haloMat = keep(new T.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: T.AdditiveBlending }))
      const halo = new T.Sprite(haloMat)
      halo.position.z = -1.6
      scene.add(halo)

      // ── lights: warm key, and rim lights in the colour of the ball on show
      scene.add(new T.HemisphereLight(0x9fb6ff, 0x1a120a, 0.35))
      const key = new T.DirectionalLight(0xfff1de, 2.2)
      key.position.set(3, 4, 5)
      scene.add(key)
      const rimL = new T.PointLight(0xffffff, 22, 20, 1.5)
      rimL.position.set(-3.2, 1.6, -2.4)
      const rimR = new T.PointLight(0xffffff, 16, 20, 1.5)
      rimR.position.set(3.2, 1.2, -2.4)
      const flash = new T.PointLight(0xffb060, 0, 8, 2)
      flash.position.set(0, 0, 2.2)
      scene.add(rimL, rimR, flash)
      const tintFrom = new T.Color(), tintTo = new T.Color(), tint = new T.Color(), white = new T.Color(0xffffff)

      let fit = 1
      const resize = (): void => {
        const w = host.clientWidth || 800
        const h = host.clientHeight || 600
        renderer.setSize(w, h, false)
        camera.aspect = w / h
        // keep the ball and its bounce in view on tall, narrow screens
        fit = Math.max(1, 1.1 / camera.aspect)
        camera.updateProjectionMatrix()
      }
      resize()
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
      ro?.observe(host)

      const labelEl = labelRef.current
      let shownSport: Sport | null = null
      let shownPair = ''
      const euler = new T.Euler()
      const draw = (time: number, front = false): void => {
        const s = ballAt(time)
        // the two balls of this change
        const pair = s.from + s.to
        if (pair !== shownPair) {
          shownPair = pair
          uniforms.uMap1.value = TEX[s.from]; uniforms.uMap2.value = TEX[s.to]
          uniforms.uRough1.value = ROUGH[s.from]; uniforms.uRough2.value = ROUGH[s.to]
          uniforms.uGlowColor.value.set(TINT[s.to])
          tintFrom.set(TINT[s.from]); tintTo.set(TINT[s.to])
        }
        // a shuttlecock is tall: lower it so the feathers stay in the picture
        const y = s.y - 0.7 * s.skirt
        const flat = 1 - s.squash
        ball.position.set(0, y - flat * R * s.size, 0)
        euler.set(s.tilt, s.spin, 0.12, 'XYZ')
        ball.quaternion.setFromEuler(euler)
        if (front) ball.quaternion.identity() // straight on, to compare with a photo
        ball.scale.set(s.size * (1 + flat * 0.5), s.size * s.squash, s.size * (1 + flat * 0.5))
        ball.updateMatrixWorld(true)
        mirror.matrix.multiplyMatrices(reflect, ball.matrixWorld)

        skirt.visible = skirtMirror.visible = s.skirt > 0.01
        if (skirt.visible) {
          shuttle.position.set(0, y, 0)
          shuttle.rotation.set(0.25, 0, -0.45)
          shuttle.scale.setScalar(Math.max(0.01, s.skirt))
          skirt.rotation.y = s.spin * 0.5
          shuttle.updateMatrixWorld(true)
          skirtMirror.matrix.multiplyMatrices(reflect, skirt.matrixWorld)
        }

        uniforms.uEdge.value = seamAt(s.morph)
        uniforms.uGlow.value = s.glow
        const height = Math.max(0, y - (FLOOR_Y + R * s.size))
        const k = 1 / (1 + height * 0.9)
        shadow.scale.setScalar((0.7 + 0.6 * k) * (0.5 + 0.5 * s.size))
        shadowMat.opacity = 0.25 + 0.6 * k
        tint.copy(tintFrom).lerp(tintTo, s.morph)
        haloMat.color.copy(tint)
        haloMat.opacity = 0.22 + 0.5 * s.glow
        halo.position.y = y + s.skirt * 0.5
        halo.scale.setScalar(4.6 + 1.6 * s.glow)
        rimL.color.copy(tint)
        rimR.color.copy(tint).lerp(white, 0.5)
        flash.color.copy(tint).lerp(white, 0.4)
        flash.intensity = 14 * s.glow

        // slow orbit round the ball
        const a = (s.t / LOOP) * Math.PI * 2
        // the ball sits in the upper part of the picture: the headline covers the bottom
        camera.position.set(Math.sin(a) * 1.8 * fit, 0.7 + 0.3 * fit, (11.5 + 0.5 * Math.cos(a)) * fit)
        camera.lookAt(0, -0.9, 0)

        if (s.sport !== shownSport && labelEl) {
          shownSport = s.sport
          labelEl.textContent = LABEL[s.sport]
          labelEl.className = `login-morph__label is-${s.sport}`
          void labelEl.offsetWidth
          labelEl.classList.add('is-on')
        }
        renderer.render(scene, camera)
      }

      let raf = 0
      let last = performance.now()
      let sim = 0
      const loop = (now: number): void => {
        raf = 0
        if (!alive) return
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
        last = now
        if (!document.hidden) { sim += dt; draw(sim) }
        raf = window.requestAnimationFrame(loop)
      }
      if (reducedMotion()) draw(1.0) // one still frame: the volleyball
      else raf = window.requestAnimationFrame(loop)

      // lets a screenshot script put the ball at a moment of its choice
      const dbg = window as unknown as { __ballMorph?: { seek: (t: number, front?: boolean) => void } }
      dbg.__ballMorph = { seek: (t: number, front?: boolean) => { if (raf) { window.cancelAnimationFrame(raf); raf = 0 } draw(t, front) } }

      cleanup = () => {
        if (raf) window.cancelAnimationFrame(raf)
        delete dbg.__ballMorph
        ro?.disconnect()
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
    <div className="login-arena3d login-morph" aria-hidden="true">
      <div ref={hostRef} className="login-arena3d__stage" />
      <div ref={labelRef} className="login-morph__label" />
    </div>
  )
}
