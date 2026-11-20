// @vitest-environment jsdom
/**
 * Login court: plain background by default, 🏀 / 🏐 switch the court and the game.
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { project, shotPos, arcFor, slideAim, handsOnBall, cpuMissChance, mirrorShot, isOut, cpuAim, cpuReach, CPU_ARM, NEAR_X, type Shot } from '../components/LoginVolley'

describe('First-person volleyball — maths', () => {
  it('far things are smaller and higher on screen', () => {
    const near = project(0, 0, 0.1, 800, 600)
    const far = project(0, 0, 0.95, 800, 600)
    expect(far.k).toBeLessThan(near.k)
    expect(far.sy).toBeLessThan(near.sy)
  })
  it('a shot starts and ends where it should and clears the net', () => {
    const s: Shot = { x0: 0.3, y0: 1.25, z0: 0.07, x1: -0.5, y1: 1.25, z1: 0.85, arc: arcFor(1.25, 1.25), dur: 1 }
    expect(shotPos(s, 0)).toEqual({ x: 0.3, y: 1.25, z: 0.07 })
    const end = shotPos(s, 1)
    expect(end.x).toBeCloseTo(-0.5); expect(end.z).toBeCloseTo(0.85)
    // at the net (z = 0.5) the ball is above the 2.43 m tape
    const tNet = (0.5 - 0.07) / (0.85 - 0.07)
    expect(shotPos(s, tNet).y).toBeGreaterThan(2.43)
  })
  it('the ball goes the way you slide your hands; too hard goes out', () => {
    expect(slideAim(0, 800)).toBe(0)
    expect(slideAim(80, 800)).toBeGreaterThan(0)
    expect(slideAim(-80, 800)).toBeLessThan(0)
    expect(Math.abs(slideAim(400, 800))).toBeGreaterThan(1) // out
    expect(slideAim(NaN, 800)).toBe(0)
  })
  it('you only hit the ball when your hands are under it', () => {
    expect(handsOnBall(400, 410, 800, 30)).toBe(true)
    expect(handsOnBall(400, 600, 800, 30)).toBe(false)
  })
  it('the guest sees the same shot from the other side of the net', () => {
    const s: Shot = { x0: 0.4, y0: 1.25, z0: 0.07, x1: -0.2, y1: 1.25, z1: 0.9, arc: 1.5, dur: 1.2 }
    const m = mirrorShot(s)
    for (const t of [0, 0.3, 0.5, 1]) {
      const a = shotPos(s, t), b = shotPos(m, t)
      expect(b.x).toBeCloseTo(-a.x); expect(b.z).toBeCloseTo(1 - a.z); expect(b.y).toBeCloseTo(a.y)
    }
    const back = mirrorShot(m)
    for (const k of Object.keys(s) as Array<keyof Shot>) expect(back[k] as number).toBeCloseTo(s[k] as number)
  })
  it('the CPU never sends the ball off your screen', () => {
    for (const [a, b] of [[0, 0], [0, 1], [0.99, 1], [0.6, 0.3]]) {
      const x = cpuAim(a, b)
      expect(Math.abs(x)).toBeLessThanOrEqual(NEAR_X)
      expect(Math.abs(x)).toBeGreaterThan(0)
      // at your end of the court that is well inside the view, even on a phone
      const p = project(x, 1.25, 0.07, 500, 900)
      expect(p.sx).toBeGreaterThan(40); expect(p.sx).toBeLessThan(460)
    }
  })
  it('outsmart the CPU: the far side is out of its reach, the near side is not', () => {
    const cpuAt = 0.8
    const reach = cpuReach(0) + CPU_ARM
    expect(Math.abs(-0.6 - cpuAt)).toBeGreaterThan(reach) // opposite side → it cannot get there
    expect(Math.abs(0.2 - cpuAt)).toBeLessThan(reach) // its own side → it gets it
    expect(cpuReach(10)).toBeGreaterThan(cpuReach(0))
  })
  it('a shot is out when flagged, or past the sideline', () => {
    const s: Shot = { x0: 0, y0: 1, z0: 0, x1: 0.2, y1: 1, z1: 1, arc: 1, dur: 1 }
    expect(isOut(s)).toBe(false)
    expect(isOut({ ...s, out: true })).toBe(true)
    expect(isOut({ ...s, x1: 1.2 })).toBe(true)
  })
  it('the CPU misses less as you win more', () => {
    expect(cpuMissChance(0)).toBeGreaterThan(cpuMissChance(3))
    expect(cpuMissChance(50)).toBeGreaterThan(0)
  })
})

describe('Login sport picker', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'electron', {
      value: { ipcRenderer: { invoke: vi.fn().mockResolvedValue({ hasAccounts: true }), on: vi.fn(), send: vi.fn(), removeAllListeners: vi.fn() } },
      writable: true, configurable: true,
    })
  })

  it('starts with no game, then 🏀 and 🏐 switch the court', async () => {
    const { LoginScreen } = await import('../components/LoginScreen')
    const user = userEvent.setup()
    const { container } = render(<LoginScreen onLogin={vi.fn()} />)
    const hero = container.querySelector('.login-hero')!
    expect(hero.className).toContain('sport-none')
    expect(screen.queryByLabelText('Shoot the ball')).toBeNull()
    expect(screen.queryByLabelText('Hit the ball')).toBeNull()

    await user.click(screen.getByRole('button', { name: /Basketball/ }))
    expect(hero.className).toContain('sport-basketball')
    expect(screen.getByLabelText('Shoot the ball')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Volleyball/ }))
    expect(hero.className).toContain('sport-volleyball')
    expect(screen.queryByLabelText('Shoot the ball')).toBeNull()
    expect(screen.getByLabelText('Hit the ball')).toBeTruthy()

    // same sport again → back to the plain background
    await user.click(screen.getByRole('button', { name: /Volleyball/ }))
    expect(hero.className).toContain('sport-none')
  })
})
