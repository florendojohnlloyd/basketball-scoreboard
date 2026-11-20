/**
 * VolleyPlayer — a shaded, pseudo-3D volleyball player drawn in SVG, facing the camera.
 *
 * Usage:
 *   <div ref={cpuRef} style={{ position: 'absolute', left: 0, top: 0 }}>   // parent sets the transform
 *     <VolleyPlayer color="#ef4444" label="CPU" pose="idle" />
 *   </div>
 *
 * Feet-origin convention: the root is a 0×0 absolutely positioned anchor and the point between
 * the player's FEET sits exactly at (0, 0) of the parent. The figure is authored at 40 px per
 * metre (about 78 px tall), so a parent that wants the player at screen point (feetX, feetY)
 * with `k` px per metre applies `transform: translate(feetX px, feetY px) scale(k / 40)` with
 * `transform-origin: 0 0`.
 *
 * Props:
 *   color   jersey / label colour (hex gives the best shading; any CSS colour works flat)
 *   label   small text under the feet, e.g. "CPU" or "P2"
 *   pose    'idle' | 'run-left' | 'run-right' | 'hit' | 'serve' | 'celebrate' | 'sad'
 *           (left / right are SCREEN directions). 'hit' and 'serve' play once each time the
 *           pose is entered — go back to another pose (or change `key`) to replay them.
 *           Volleyball skills (used by the login showcase): 'dig' (low forearm pass),
 *           'set' (hands over the forehead, push), 'spike' (arm cocked, then whipped through —
 *           contact at ~60 % of 0.8 s) and 'block' (both arms straight up). The jump itself is
 *           up to the parent (move the anchor up).
 *   skin    skin tone, default #e0ac7e
 *   number  jersey number, default 7
 *
 * Styles and keyframes: VolleyPlayer.css (transform / opacity only).
 */
import React, { useId } from 'react'
import './VolleyPlayer.css'

export type VolleyPose = 'idle' | 'run-left' | 'run-right' | 'hit' | 'serve' | 'celebrate' | 'sad' | 'dig' | 'set' | 'spike' | 'block'

export interface VolleyPlayerProps {
  color: string
  label: string
  pose: VolleyPose
  skin?: string
  number?: number
}

/** Mix a hex colour with white (amt > 0) or black (amt < 0). Non-hex colours are returned as they are. */
export function shadeColor(color: string, amt: number): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())
  if (!m) return color
  const hex = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1]
  const target = amt >= 0 ? 255 : 0
  const a = Math.min(1, Math.abs(amt))
  const ch = (i: number): string => {
    const v = parseInt(hex.slice(i, i + 2), 16)
    return Math.round(v + (target - v) * a).toString(16).padStart(2, '0')
  }
  return `#${ch(0)}${ch(2)}${ch(4)}`
}

/**
 * A joint: translated to its pivot, then two nested groups — `.vp-j` holds the pose angle
 * (CSS transition, so poses blend) and `.vp-a` holds the looping / one-shot keyframes.
 */
function Joint({ name, x, y, side, children }: { name: string; x: number; y: number; side?: 'l' | 'r'; children: React.ReactNode }): React.ReactElement {
  const s = side ? ` vp-side-${side}` : ''
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={`vp-j vp-j--${name}${side ? `-${side}` : ''}`}>
        <g className={`vp-a vp-a--${name}${s}`}>{children}</g>
      </g>
    </g>
  )
}

export function VolleyPlayer({ color, label, pose, skin = '#e0ac7e', number = 7 }: VolleyPlayerProps): React.ReactElement {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const id = (n: string): string => `vp${uid}-${n}`
  const url = (n: string): string => `url(#${id(n)})`

  const arm = (side: 'l' | 'r'): React.ReactElement => {
    const sx = side === 'l' ? -9.3 : 9.3
    return (
      <Joint name="ua" side={side} x={sx} y={-19.6}>
        <rect x={-2.5} y={-2} width={5} height={14.5} rx={2.5} fill={url('skin')} />
        <Joint name="fa" side={side} x={0} y={11}>
          <rect x={-2.15} y={-1.8} width={4.3} height={12.6} rx={2.15} fill={url('skin')} />
          <rect x={-2.4} y={6.6} width={4.8} height={2.3} rx={0.9} fill={url('white')} />
          <circle cx={0} cy={11.6} r={2.6} fill={url('skinBall')} />
        </Joint>
        {/* short sleeve */}
        <rect x={-3.2} y={-3.2} width={6.4} height={7.6} rx={3} fill={url('jersey')} />
        <rect x={-3.2} y={3} width={6.4} height={1.4} rx={0.7} fill={shadeColor(color, -0.45)} opacity={0.7} />
      </Joint>
    )
  }

  const leg = (side: 'l' | 'r'): React.ReactElement => {
    const hx = side === 'l' ? -5 : 5
    return (
      <Joint name="th" side={side} x={hx} y={-40}>
        <rect x={-3.3} y={-2} width={6.6} height={22.5} rx={3.3} fill={url('skin')} />
        <Joint name="sh" side={side} x={0} y={18}>
          <rect x={-2.6} y={-2} width={5.2} height={20} rx={2.6} fill={url('skin')} />
          {/* sock */}
          <rect x={-2.75} y={10.5} width={5.5} height={8} rx={1.6} fill={url('white')} />
          {/* shoe */}
          <rect x={-3.7} y={16.4} width={7.4} height={5.6} rx={2.7} fill={url('white')} />
          <rect x={-3.7} y={17.6} width={7.4} height={1.5} fill={color} opacity={0.9} />
          <rect x={-3.7} y={20.6} width={7.4} height={1.4} rx={0.7} fill="#0f172a" opacity={0.75} />
          {/* knee pad */}
          <rect x={-3.5} y={-3.6} width={7} height={7.6} rx={3.1} fill={url('pad')} />
          <ellipse cx={-1.1} cy={-1.3} rx={1.3} ry={1.7} fill="#fff" opacity={0.16} />
        </Joint>
        {/* shorts leg */}
        <rect x={-3.9} y={-2.5} width={7.8} height={10.5} rx={2.6} fill={url('shorts')} />
      </Joint>
    )
  }

  return (
    <div className={`volley-player vp--${pose}`} style={{ ['--vp-color' as string]: color }} aria-hidden="true">
      <svg className="volley-player__svg" width={120} height={150} viewBox="-60 -120 120 150" focusable="false">
        <defs>
          <linearGradient id={id('skin')} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor={shadeColor(skin, 0.28)} />
            <stop offset="0.45" stopColor={skin} />
            <stop offset="1" stopColor={shadeColor(skin, -0.38)} />
          </linearGradient>
          <radialGradient id={id('skinBall')} cx="0.36" cy="0.3" r="0.8">
            <stop offset="0" stopColor={shadeColor(skin, 0.32)} />
            <stop offset="0.5" stopColor={skin} />
            <stop offset="1" stopColor={shadeColor(skin, -0.4)} />
          </radialGradient>
          <linearGradient id={id('jersey')} x1="0" y1="0" x2="1" y2="0.6">
            <stop offset="0" stopColor={shadeColor(color, 0.3)} />
            <stop offset="0.45" stopColor={color} />
            <stop offset="1" stopColor={shadeColor(color, -0.42)} />
          </linearGradient>
          <linearGradient id={id('shorts')} x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0" stopColor="#3b4a63" />
            <stop offset="0.5" stopColor="#1e293b" />
            <stop offset="1" stopColor="#0b1220" />
          </linearGradient>
          <linearGradient id={id('white')} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.5" stopColor="#e8edf3" />
            <stop offset="1" stopColor="#9aa7b8" />
          </linearGradient>
          <linearGradient id={id('pad')} x1="0" y1="0" x2="1" y2="0.5">
            <stop offset="0" stopColor="#475569" />
            <stop offset="0.5" stopColor="#1f2937" />
            <stop offset="1" stopColor="#0b0f17" />
          </linearGradient>
          <linearGradient id={id('hair')} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#5a4030" />
            <stop offset="0.5" stopColor="#2b1d14" />
            <stop offset="1" stopColor="#120b07" />
          </linearGradient>
          <radialGradient id={id('ground')} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#000" stopOpacity="0.55" />
            <stop offset="0.6" stopColor="#000" stopOpacity="0.25" />
            <stop offset="1" stopColor="#000" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={id('fold')} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0.34" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* soft contact shadow on the floor */}
        <ellipse className="vp-shadow" cx={0} cy={0.6} rx={17} ry={3.8} fill={url('ground')} />

        <Joint name="body" x={0} y={0}>
          {leg('l')}
          {leg('r')}
          {/* shorts (pelvis) */}
          <path d="M -7.6 -43 L 7.6 -43 L 8.9 -34.5 Q 5 -33.4 1 -34.2 L 0 -36.6 L -1 -34.2 Q -5 -33.4 -8.9 -34.5 Z" fill={url('shorts')} />

          <Joint name="torso" x={0} y={-40}>
            {/* neck + head */}
            <Joint name="head" x={0} y={-22}>
              <rect x={-2.3} y={-4.5} width={4.6} height={6.5} rx={1.8} fill={shadeColor(skin, -0.22)} />
              <circle cx={-5.7} cy={-8.4} r={1.35} fill={shadeColor(skin, 0.05)} />
              <circle cx={5.7} cy={-8.4} r={1.35} fill={shadeColor(skin, -0.3)} />
              <ellipse cx={0} cy={-9} rx={5.8} ry={6.6} fill={url('skinBall')} />
              {/* hair */}
              <path d="M -6.1 -8.6 Q -7 -16.6 0 -16.5 Q 7 -16.6 6.1 -8.6 Q 5.2 -12.4 1.6 -12.9 Q -3.4 -13.4 -6.1 -8.6 Z" fill={url('hair')} />
              <path d="M -4.3 -14 Q -2 -15.9 1.2 -15.6" fill="none" stroke="#fff" strokeOpacity={0.22} strokeWidth={0.9} strokeLinecap="round" />
              {/* face */}
              <ellipse cx={-2.3} cy={-8} rx={0.72} ry={0.95} fill="#1b1410" />
              <ellipse cx={2.3} cy={-8} rx={0.72} ry={0.95} fill="#1b1410" />
              <path className="vp-mouth vp-mouth--smile" d="M -1.8 -5.2 Q 0 -3.7 1.8 -5.2" fill="none" stroke="#5b2b22" strokeWidth={0.75} strokeLinecap="round" />
              <path className="vp-mouth vp-mouth--sad" d="M -1.7 -4.3 Q 0 -5.6 1.7 -4.3" fill="none" stroke="#5b2b22" strokeWidth={0.75} strokeLinecap="round" />
            </Joint>

            {/* jersey */}
            <path
              d="M -10.6 -18.6 Q -10.6 -22.6 -6 -22.6 L -3.2 -22.6 Q 0 -19.6 3.2 -22.6 L 6 -22.6 Q 10.6 -22.6 10.6 -18.6 L 8.6 -8 L 7.4 1.2 Q 0 3.2 -7.4 1.2 L -8.6 -8 Z"
              fill={url('jersey')}
            />
            {/* darker side panels */}
            <path d="M 10.6 -18.6 L 8.6 -8 L 7.4 1.2 Q 6.2 1.6 5 1.9 L 6.4 -8 L 8.2 -21.8 Q 10.6 -21 10.6 -18.6 Z" fill="#000" opacity={0.2} />
            <path d="M -10.6 -18.6 L -8.6 -8 L -7.4 1.2 Q -6.2 1.6 -5 1.9 L -6.4 -8 L -8.2 -21.8 Q -10.6 -21 -10.6 -18.6 Z" fill="#fff" opacity={0.14} />
            {/* fold highlight + waist crease */}
            <path d="M -6.6 -20.5 Q -3.4 -13 -5.6 -1.2 Q -6.8 -8 -7.4 -13 Z" fill={url('fold')} />
            <path d="M -6.4 -3.4 Q 0 -1.4 6.6 -3.6" fill="none" stroke="#000" strokeOpacity={0.2} strokeWidth={0.8} strokeLinecap="round" />
            {/* collar */}
            <path d="M -3.6 -22.6 Q 0 -18.6 3.6 -22.6" fill="none" stroke="#fff" strokeOpacity={0.85} strokeWidth={1.1} strokeLinecap="round" />
            <text className="vp-number" x={0.3} y={-8.2} textAnchor="middle" fontSize={9.5}>{number}</text>

            {arm('l')}
            {arm('r')}
          </Joint>
        </Joint>
      </svg>
      <div className="volley-player__label">{label}</div>
    </div>
  )
}

export default VolleyPlayer
