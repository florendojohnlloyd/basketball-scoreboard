/**
 * SevenSegmentDigit — classic 7-segment LED digit drawn with SVG polygons.
 *
 * Segment layout:      aaa
 *                     f   b
 *                      ggg
 *                     e   c
 *                      ddd
 *
 * Each segment is a hexagon with pointed ends and a small dark gap between
 * neighbours, like a real arena shot clock. Unlit segments are drawn very
 * faintly so the digit shape is visible but does not compete with lit ones.
 */
import React from 'react'

/** Digit box size in SVG user units */
export const DIGIT_W = 60
export const DIGIT_H = 100

const T = 11        // segment thickness
const GAP = 1.6     // gap between neighbouring segments
const HALF = T / 2

const X0 = HALF
const X1 = DIGIT_W - HALF
const Y0 = HALF
const Y1 = DIGIT_H / 2
const Y2 = DIGIT_H - HALF

type Segment = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g'

const ALL_SEGMENTS: Segment[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g']

function toPoints(pts: Array<[number, number]>): string {
  return pts.map(([x, y]) => `${+x.toFixed(2)},${+y.toFixed(2)}`).join(' ')
}

/** Horizontal segment between (xa, y) and (xb, y) */
function hSeg(xa: number, xb: number, y: number): string {
  const l = xa + GAP
  const r = xb - GAP
  return toPoints([[l, y], [l + HALF, y - HALF], [r - HALF, y - HALF], [r, y], [r - HALF, y + HALF], [l + HALF, y + HALF]])
}

/** Vertical segment between (x, ya) and (x, yb) */
function vSeg(x: number, ya: number, yb: number): string {
  const t = ya + GAP
  const b = yb - GAP
  return toPoints([[x, t], [x + HALF, t + HALF], [x + HALF, b - HALF], [x, b], [x - HALF, b - HALF], [x - HALF, t + HALF]])
}

const SEGMENT_POINTS: Record<Segment, string> = {
  a: hSeg(X0, X1, Y0),
  b: vSeg(X1, Y0, Y1),
  c: vSeg(X1, Y1, Y2),
  d: hSeg(X0, X1, Y2),
  e: vSeg(X0, Y1, Y2),
  f: vSeg(X0, Y0, Y1),
  g: hSeg(X0, X1, Y1),
}

const CHAR_SEGMENTS: Record<string, Segment[]> = {
  '0': ['a', 'b', 'c', 'd', 'e', 'f'],
  '1': ['b', 'c'],
  '2': ['a', 'b', 'g', 'e', 'd'],
  '3': ['a', 'b', 'g', 'c', 'd'],
  '4': ['f', 'g', 'b', 'c'],
  '5': ['a', 'f', 'g', 'c', 'd'],
  '6': ['a', 'f', 'g', 'e', 'c', 'd'],
  '7': ['a', 'b', 'c'],
  '8': ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  '9': ['a', 'b', 'c', 'd', 'f', 'g'],
  '-': ['g'],
  ' ': [],
}

interface SevenSegmentDigitProps {
  /** One character: 0-9, '-' or ' ' (blank) */
  char: string
  /** Top-left position in the parent SVG */
  x: number
  y: number
  /** Uniform scale (1 = DIGIT_W × DIGIT_H) */
  scale?: number
}

export function SevenSegmentDigit({ char, x, y, scale = 1 }: SevenSegmentDigitProps): React.ReactElement {
  const lit = CHAR_SEGMENTS[char] ?? []
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      {ALL_SEGMENTS.map(seg => (
        <polygon
          key={seg}
          points={SEGMENT_POINTS[seg]}
          className={lit.includes(seg) ? 'sc-seg sc-seg--on' : 'sc-seg sc-seg--off'}
        />
      ))}
    </g>
  )
}
