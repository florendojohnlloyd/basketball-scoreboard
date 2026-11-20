/**
 * VolleyHands — first-person forearms clasped in a volleyball "bump" platform, coming up from
 * the bottom centre of the screen.
 *
 * Usage (inside a `position: relative | absolute` court element):
 *   <VolleyHands bumpKey={hits} side={aim} />
 *
 * Props:
 *   bumpKey  any counter; every time it CHANGES the bump animation plays once (~350 ms):
 *            arms rise, the platform tilts toward `side`, then drop back. Nothing plays on mount.
 *   side     −1 (left) … 1 (right), default 0 — which way the platform tilts.
 *   skin     optional skin tone (default #e0ac7e, same as VolleyPlayer)
 *   color    optional sleeve colour (default #2563eb)
 *   open     true = arms apart (waiting for the ball); false = hands clasped in the platform.
 *            The two forearms slide together / apart smoothly.
 *
 * Layout: the root is absolutely positioned at the bottom centre of its parent with
 * `pointer-events: none`; at rest only the fingertips peek over the bottom edge. This component
 * is drawn in screen space — it does NOT use the 40 px/m feet-origin convention of VolleyPlayer
 * (it has no feet: it is the viewer's own arms). Styles live in VolleyPlayer.css.
 */
import React, { useId, useRef } from 'react'
import { shadeColor } from './VolleyPlayer'
import './VolleyPlayer.css'

export interface VolleyHandsProps {
  bumpKey: number
  side?: number
  skin?: string
  color?: string
  open?: boolean
}

export function VolleyHands({ bumpKey, side = 0, skin = '#e0ac7e', color = '#2563eb', open = false }: VolleyHandsProps): React.ReactElement {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const id = (n: string): string => `vh${uid}-${n}`
  const url = (n: string): string => `url(#${id(n)})`
  const first = useRef(bumpKey)
  const bumping = bumpKey !== first.current
  const tilt = Number.isFinite(side) ? Math.max(-1, Math.min(1, side)) : 0

  return (
    <div className="volley-hands" aria-hidden="true">
      {/* the key remounts this node, which restarts the CSS animation on every bump */}
      <div
        key={bumpKey}
        className={`volley-hands__arms${bumping ? ' is-bump' : ''}${open ? ' is-open' : ''}`}
        style={{ ['--vh-side' as string]: String(tilt) }}
      >
        <svg viewBox="0 0 320 220" focusable="false">
          <defs>
            <linearGradient id={id('armL')} x1="0" y1="0.2" x2="1" y2="0.6">
              <stop offset="0" stopColor={shadeColor(skin, 0.3)} />
              <stop offset="0.5" stopColor={skin} />
              <stop offset="1" stopColor={shadeColor(skin, -0.3)} />
            </linearGradient>
            <linearGradient id={id('armR')} x1="0" y1="0.4" x2="1" y2="0.8">
              <stop offset="0" stopColor={shadeColor(skin, 0.12)} />
              <stop offset="0.45" stopColor={shadeColor(skin, -0.08)} />
              <stop offset="1" stopColor={shadeColor(skin, -0.42)} />
            </linearGradient>
            <radialGradient id={id('fist')} cx="0.35" cy="0.25" r="0.85">
              <stop offset="0" stopColor={shadeColor(skin, 0.32)} />
              <stop offset="0.55" stopColor={skin} />
              <stop offset="1" stopColor={shadeColor(skin, -0.38)} />
            </radialGradient>
            <linearGradient id={id('thumb')} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={shadeColor(skin, 0.34)} />
              <stop offset="0.5" stopColor={shadeColor(skin, 0.06)} />
              <stop offset="1" stopColor={shadeColor(skin, -0.32)} />
            </linearGradient>
            <linearGradient id={id('band')} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.5" stopColor="#e5eaf0" />
              <stop offset="1" stopColor="#94a3b8" />
            </linearGradient>
            <linearGradient id={id('sleeve')} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={shadeColor(color, 0.3)} />
              <stop offset="0.5" stopColor={color} />
              <stop offset="1" stopColor={shadeColor(color, -0.45)} />
            </linearGradient>
          </defs>

          {/* LEFT arm */}
          <g className="volley-hands__half is-left">
            <path d="M 132 80 C 110 120, 50 180, 20 220 L 140 220 C 150 170, 157 120, 158 80 Z" fill={url('armL')} />
            <path d="M 136 100 C 118 132, 84 176, 62 214 C 92 180, 124 136, 142 102 Z" fill="#fff" opacity={0.2} />
            <path d="M 32 198 L 145.5 198 L 140 220 L 16 220 Z" fill={url('sleeve')} />
            <path d="M 32 198 L 145.5 198" stroke="#fff" strokeOpacity={0.45} strokeWidth={2.5} strokeLinecap="round" />
            <path d="M 127 86 L 158.4 86 L 157.4 101 L 117.5 101 Q 121 93 127 86 Z" fill={url('band')} />
            <path d="M 122.5 93.5 L 158 93.5" stroke={color} strokeWidth={2.4} opacity={0.85} />
            <ellipse cx={145} cy={62} rx={18} ry={24} fill={url('fist')} />
            <path d="M 131 58 Q 138 52 146 55 M 130 68 Q 138 62 147 65" fill="none" stroke="#000" strokeOpacity={0.16} strokeWidth={1.8} strokeLinecap="round" />
            <rect x={148} y={26} width={11.5} height={42} rx={5.7} fill={url('thumb')} />
            <rect x={150.2} y={28.5} width={7} height={8.5} rx={3.2} fill="#fff" opacity={0.32} />
            <path d="M 149.5 50 L 158 50" stroke="#000" strokeOpacity={0.16} strokeWidth={1.4} strokeLinecap="round" />
          </g>
          {/* RIGHT arm */}
          <g className="volley-hands__half is-right">
            <path d="M 188 80 C 210 120, 270 180, 300 220 L 180 220 C 170 170, 163 120, 162 80 Z" fill={url('armR')} />
            <path d="M 190 102 C 204 132, 232 172, 252 204 C 226 174, 204 136, 194 104 Z" fill="#fff" opacity={0.1} />
            <path d="M 288 198 L 174.5 198 L 180 220 L 304 220 Z" fill={url('sleeve')} />
            <path d="M 288 198 L 174.5 198" stroke="#fff" strokeOpacity={0.45} strokeWidth={2.5} strokeLinecap="round" />
            <path d="M 193 86 L 161.6 86 L 162.6 101 L 202.5 101 Q 199 93 193 86 Z" fill={url('band')} />
            <path d="M 197.5 93.5 L 162 93.5" stroke={color} strokeWidth={2.4} opacity={0.85} />
            <ellipse cx={175} cy={62} rx={18} ry={24} fill={url('fist')} />
            <path d="M 189 58 Q 182 52 174 55 M 190 68 Q 182 62 173 65" fill="none" stroke="#000" strokeOpacity={0.16} strokeWidth={1.8} strokeLinecap="round" />
            <rect x={160.5} y={26} width={11.5} height={42} rx={5.7} fill={url('thumb')} />
            <rect x={162.8} y={28.5} width={7} height={8.5} rx={3.2} fill="#fff" opacity={0.26} />
            <path d="M 162 50 L 170.5 50" stroke="#000" strokeOpacity={0.16} strokeWidth={1.4} strokeLinecap="round" />
          </g>
          {/* where the arms meet — only when the hands are clasped */}
          <g className="volley-hands__seam">
            <path d="M 158 82 C 157 122, 151 170, 141 220 L 179 220 C 169 170, 163 122, 162 82 Z" fill="#000" opacity={0.28} />
            <path d="M 160 40 L 160 86" stroke="#000" strokeOpacity={0.3} strokeWidth={2} strokeLinecap="round" />
          </g>
        </svg>
      </div>
    </div>
  )
}

export default VolleyHands
