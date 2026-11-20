// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import React from 'react'
import { ballAt, seamAt, LOOP, SEG, SPORTS, SIZE, R, FLOOR_Y } from '../components/ballMorphPlay'
import { LoginBallMorph } from '../components/LoginBallMorph'

const TAU = Math.PI * 2
const samples = (n = 2000): number[] => Array.from({ length: n + 1 }, (_, i) => (i / n) * LOOP)

describe('ball morph timeline', () => {
  it('goes volleyball → basketball → pickleball → badminton → volleyball', () => {
    expect(SPORTS).toEqual(['volleyball', 'basketball', 'pickleball', 'badminton'])
    expect(ballAt(0).sport).toBe('volleyball')
    SPORTS.forEach((s, i) => {
      expect(ballAt(i * SEG + 0.5).sport).toBe(s)
      expect(ballAt(i * SEG + SEG - 0.2).sport).toBe(SPORTS[(i + 1) % SPORTS.length])
    })
  })

  it('loops without a jump (height, look, size, orientation)', () => {
    const a = ballAt(0), b = ballAt(LOOP - 1e-6)
    expect(Math.abs(a.y - b.y)).toBeLessThan(1e-3)
    expect(Math.abs(a.size - b.size)).toBeLessThan(1e-3)
    expect(b.skirt).toBeLessThan(1e-3)
    const da = ((b.spin - a.spin) % TAU + TAU) % TAU
    expect(Math.min(da, TAU - da)).toBeLessThan(1e-3)
  })

  it('has no jumps between segments either', () => {
    for (let i = 1; i < SPORTS.length; i++) {
      const a = ballAt(i * SEG - 1e-6), b = ballAt(i * SEG + 1e-6)
      expect(Math.abs(a.y - b.y)).toBeLessThan(1e-3)
      expect(Math.abs(a.size - b.size)).toBeLessThan(1e-3)
      expect(Math.abs(a.spin - b.spin)).toBeLessThan(1e-3)
      expect(Math.abs(a.skirt - b.skirt)).toBeLessThan(1e-3)
    }
  })

  it('moves smoothly and never sinks into the floor', () => {
    let prev = ballAt(0)
    for (const t of samples()) {
      const s = ballAt(t)
      expect(s.y).toBeGreaterThanOrEqual(FLOOR_Y + R * s.size - 1e-6)
      expect(Math.abs(s.y - prev.y)).toBeLessThan(0.08)
      prev = s
    }
  })

  it('bounces the basketball and the pickleball on the floor, but not the shuttlecock', () => {
    const lowest = (i: number): number => Math.min(...samples().filter(t => t >= i * SEG && t < (i + 1) * SEG).map(t => ballAt(t).y))
    expect(lowest(0)).toBeCloseTo(FLOOR_Y + R * SIZE.basketball, 2) // arriving basketball
    expect(lowest(1)).toBeCloseTo(FLOOR_Y + R * SIZE.pickleball, 2) // arriving pickleball
    expect(lowest(2)).toBeGreaterThan(FLOOR_Y + 1) // arriving shuttlecock settles
  })

  it('grows the feather skirt only for badminton and glows only while changing', () => {
    expect(ballAt(1).skirt).toBe(0)
    expect(ballAt(3 * SEG + 0.5).skirt).toBe(1)
    expect(ballAt(1).glow).toBe(0)
    expect(ballAt(2.1).glow).toBeGreaterThan(0.9)
  })

  it('moves the seam from below the ball to above it', () => {
    expect(seamAt(0)).toBeLessThan(-R)
    expect(seamAt(1)).toBeGreaterThan(R)
  })
})

describe('LoginBallMorph', () => {
  it('renders nothing and reports when WebGL is missing', () => {
    let called = false
    const { container } = render(<LoginBallMorph onUnavailable={() => { called = true }} />)
    expect(container.innerHTML).toBe('')
    expect(called).toBe(true)
  })
})
