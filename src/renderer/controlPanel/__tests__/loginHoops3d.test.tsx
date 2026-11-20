// @vitest-environment jsdom
/**
 * 3D login one-on-one: the choreography maths, and what happens without WebGL.
 */
import React from 'react'
import { render } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { legHeight } from '../components/arena3dPlay'
import { hoopsAt, callout, timeScale, fadeAt, cameraAt, HOOP_POSES, TOUCHES, LOOP, RIM, T_SLAM, T_FALL, FLOOR_Y } from '../components/hoops3dPlay'
import { LoginHoops3D } from '../components/LoginHoops3D'

describe('3D one-on-one choreography', () => {
  it('standing poses keep both feet near the court', () => {
    const r = Math.PI / 180
    for (const name of ['low', 'lungeL', 'split', 'dstance', 'dlungeL', 'stumble'] as const) {
      const p = HOOP_POSES[name]
      const leg = (hip: number[], knee: number[]): number => (0.45 * Math.cos(hip[0] * r) + 0.45 * Math.cos((hip[0] + knee[0]) * r)) * Math.cos(hip[2] * r)
      expect(Math.abs(leg(p.hipL, p.kneeL) - leg(p.hipR, p.kneeR))).toBeLessThan(0.07)
      expect(legHeight(p)).toBeGreaterThan(0.5)
    }
  })
  it('the handler changes hands: crossover, between the legs, behind the back', () => {
    expect(TOUCHES.map(t => t.style).filter(s => s !== 'pound')).toEqual(['cross', 'legs', 'cross', 'back'])
    for (let i = 1; i < TOUCHES.length; i++) {
      expect(TOUCHES[i].t).toBeGreaterThan(TOUCHES[i - 1].t)
      expect(TOUCHES[i].hand !== TOUCHES[i - 1].hand).toBe(TOUCHES[i].style !== 'pound')
    }
  })
  it('the ball leaves one hand, meets the court and comes up into a hand', () => {
    const down = hoopsAt(0.2).ball, up = hoopsAt(0.45).ball
    expect(down.from).toEqual({ at: 'hand', hand: 'R' })
    expect(down.to.at).toBe('point')
    expect(up.from.at).toBe('point')
    expect(up.to).toEqual({ at: 'hand', hand: 'R' })
    const cross = hoopsAt(1.95).ball
    expect(cross.to).toEqual({ at: 'hand', hand: 'L' })
  })
  it('the defender is left behind: he sits down while the handler drives past', () => {
    const before = hoopsAt(1), after = hoopsAt(5)
    expect(before.defender.x).toBeGreaterThan(before.handler.x) // between the handler and the rim
    expect(after.handler.x).toBeGreaterThan(after.defender.x + 0.5) // beaten
    expect(after.defender.y).toBeCloseTo(FLOOR_Y)
    expect(hoopsAt(T_FALL - 0.5).defender.y).toBeGreaterThan(0.5)
  })
  it('the dunk: in the air at the rim, hand on it, the ball goes through', () => {
    const s = hoopsAt(T_SLAM)
    expect(s.handler.y - legHeight(s.handler.pose)).toBeGreaterThan(0.9)
    expect(Math.hypot(s.handler.x - RIM.x, s.handler.z - RIM.z)).toBeLessThan(0.8)
    expect(s.grab).toBeCloseTo(1)
    const through = hoopsAt(T_SLAM + 0.1).ball.to
    expect(through.at).toBe('point')
    if (through.at === 'point') { expect(Math.hypot(through.x, through.z)).toBeLessThan(RIM.r); expect(through.y).toBeLessThan(RIM.y) }
    const later = hoopsAt(T_SLAM + 2).ball.to
    if (later.at === 'point') expect(later.y).toBeLessThan(1.5)
    expect(hoopsAt(T_SLAM + 1.2).handler.y).toBeLessThan(1.05) // back on the court
  })
  it('every other loop is mirrored', () => {
    const a = hoopsAt(2.9), b = hoopsAt(LOOP + 2.9)
    expect(b.handler.z).toBeCloseTo(-a.handler.z)
    expect(b.handler.x).toBeCloseTo(a.handler.x)
    expect(b.hand).toBe('L')
    expect(b.handler.pose.hipL).toEqual(a.handler.pose.hipR)
  })
  it('captions, slow motion and the fade between loops', () => {
    expect(callout(0.5)).toBe('')
    expect(callout(1.9)).toBe('CROSSOVER')
    expect(callout(4.8)).toBe('ANKLE BREAKER!')
    expect(callout(T_SLAM + 0.2)).toBe('SLAM DUNK!')
    expect(timeScale(1)).toBe(1)
    expect(timeScale(T_SLAM - 0.05)).toBeCloseTo(0.3)
    expect(fadeAt(0)).toBe(1); expect(fadeAt(3)).toBe(0); expect(fadeAt(LOOP)).toBe(1)
    for (let t = 0; t < LOOP; t += 0.25) {
      const shot = cameraAt(hoopsAt(t))
      expect(shot.pos[1]).toBeGreaterThan(0.5)
      for (const v of [...shot.pos, ...shot.look]) expect(Number.isFinite(v)).toBe(true)
    }
  })
})

describe('LoginHoops3D', () => {
  it('without WebGL it shows nothing and says so (the login screen then shows the playable hoop)', () => {
    const gone = vi.fn()
    const { container } = render(<LoginHoops3D onUnavailable={gone} />)
    expect(container.querySelector('.login-hoops3d')).toBeNull()
    expect(gone).toHaveBeenCalled()
  })
})
