// @vitest-environment jsdom
/**
 * 3D login arena: the volleyball choreography maths, and the fallback without WebGL.
 */
import React from 'react'
import { render, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { playAt, ballInPlay, legHeight, cameraView, POSES, PLAY, NET_TOP, ROLES, TEAMS, sideSign } from '../components/arena3dPlay'
import { LoginArena3D, LOOKS } from '../components/LoginArena3D'

describe('3D arena choreography', () => {
  it('keeps the feet on the floor in every standing pose', () => {
    for (const p of Object.values(POSES)) {
      const h = legHeight(p)
      expect(h).toBeGreaterThan(0.45)
      expect(h).toBeLessThanOrEqual(0.97)
    }
  })
  it('the spike clears the net and lands on the other side', () => {
    for (const k of [0, 1, 2]) {
      let atNet = -1
      for (let c = 1.75; c < PLAY; c += 0.002) { const b = ballInPlay(k, c); if (b.ax <= 0) { atNet = b.y; break } }
      expect(atNet).toBeGreaterThan(NET_TOP)
      expect(ballInPlay(k, PLAY - 0.001).ax).toBeLessThan(-4)
    }
  })
  it('the hitter is in the air when it hits the ball, the blocker jumps too', () => {
    const s = playAt(1.75)
    const hitter = s.players.find(p => p.role === 'hitter' && p.team === 'blue')!
    const blocker = s.players.find(p => p.role === 'setter' && p.team === 'red')!
    expect(hitter.y - legHeight(hitter.pose)).toBeGreaterThan(0.8)
    expect(blocker.y - legHeight(blocker.pose)).toBeGreaterThan(0.4)
    expect(s.ball.y).toBeGreaterThan(2.9)
  })
  it('teams take turns attacking and stay on their own side', () => {
    expect(Math.sign(playAt(0.1).ball.x)).toBe(sideSign('blue'))
    expect(Math.sign(playAt(PLAY + 0.1).ball.x)).toBe(sideSign('red'))
    for (let t = 0; t < PLAY * 4; t += 0.05) {
      for (const p of playAt(t).players) expect(Math.sign(p.x)).toBe(sideSign(p.team))
    }
  })
  it('the ball does not jump between plays', () => {
    const a = playAt(PLAY - 0.001).ball, b = playAt(PLAY + 0.001).ball
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.05)
  })
})

describe('3D arena — six a side', () => {
  it('fields six players per team, three at the net and three in the back row', () => {
    const s = playAt(0.02)
    expect(s.players).toHaveLength(12)
    for (const team of TEAMS) {
      const mine = s.players.filter(p => p.team === team)
      expect(mine.map(p => p.role).sort()).toEqual([...ROLES].sort())
      const fromNet = (role: string): number => Math.abs(mine.find(p => p.role === role)!.x)
      for (const role of ['setter', 'middle', 'opposite']) expect(fromNet(role)).toBeLessThan(3)
      for (const role of ['hitter', 'libero', 'defender']) expect(fromNet(role)).toBeGreaterThan(5)
    }
  })
  it('two front-row players block together', () => {
    const s = playAt(1.75) // blue attacks
    const up = s.players.filter(p => p.team === 'red' && p.y - legHeight(p.pose) > 0.4)
    expect(up.map(p => p.role).sort()).toEqual(['opposite', 'setter']) // the wing on the attack's side
    expect(Math.abs(up[0].z - up[1].z)).toBeGreaterThan(0.6)
    expect(Math.abs(up[0].z - up[1].z)).toBeLessThan(1)
    for (const p of up) expect(Math.abs(p.x)).toBeLessThan(1)
  })
  it('nobody jumps between plays, sinks into the floor, crosses the net or runs into a team-mate', () => {
    for (let k = 1; k <= 7; k++) {
      const a = playAt(k * PLAY - 0.001).players, b = playAt(k * PLAY + 0.001).players
      for (const p of a) {
        const q = b.find(o => o.team === p.team && o.role === p.role)!
        expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)).toBeLessThan(0.08)
      }
    }
    for (let t = 0; t < PLAY * 7; t += 0.03) {
      const ps = playAt(t).players
      for (const p of ps) {
        expect(p.y).toBeGreaterThanOrEqual(legHeight(p.pose) - 1e-9)
        expect(Math.abs(p.x)).toBeGreaterThan(0.45)
        expect(Math.abs(p.x)).toBeLessThan(9)
        expect(Math.abs(p.z)).toBeLessThan(4.5)
      }
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        expect(Math.hypot(ps[i].x - ps[j].x, ps[i].z - ps[j].z)).toBeGreaterThan(0.55)
      }
    }
  })
  it('the hitting hand is stretched up at contact', () => {
    const hitter = playAt(1.75).players[0]
    expect(hitter.role).toBe('hitter')
    expect(hitter.pose.shR[0]).toBeLessThan(-150)
    expect(hitter.pose.elR[0]).toBeGreaterThan(-20)
  })
  it('the scoring team celebrates', () => {
    const s = playAt(2 * PLAY + 2.6) // blue just scored
    const libero = s.players.find(p => p.team === 'blue' && p.role === 'libero')!
    expect(libero.pose.shL[0]).toBeLessThan(-140)
    const other = s.players.find(p => p.team === 'red' && p.role === 'libero')!
    expect(other.pose.shL[0]).toBeGreaterThan(-90)
  })
  it('every player has its own number and name; the cameras cut every few plays', () => {
    for (const team of TEAMS) {
      const looks = ROLES.map(r => LOOKS[`${team}-${r}`])
      expect(new Set(looks.map(l => l.n)).size).toBe(6)
      expect(new Set(looks.map(l => l.name)).size).toBe(6)
    }
    expect([0, 1, 2, 3, 4].map(k => cameraView(k).view)).toEqual(['behind', 'behind', 'behind', 'side', 'side'])
    expect(cameraView(0).end).toBe('blue')
    expect(cameraView(5).end).toBe('red') // the baseline camera swaps ends
    expect(cameraView(7)).toEqual(cameraView(5))
  })
})

describe('LoginArena3D', () => {
  afterEach(() => { vi.restoreAllMocks() })
  it('shows the drawn animation when WebGL is not available', () => {
    const { container } = render(<LoginArena3D />)
    expect(container.querySelector('.login-showcase')).not.toBeNull()
  })
  it('with WebGL: a decorative stage plus the TV score bug (then falls back if the renderer cannot start)', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({})) as never)
    const { container } = render(<LoginArena3D />)
    const root = container.querySelector('.login-arena3d')!
    expect(root.getAttribute('aria-hidden')).toBe('true')
    expect(root.querySelector('.login-arena3d__stage')).not.toBeNull()
    const bug = root.querySelector('.login-arena3d__bug')!
    expect(bug.textContent).toContain('BLUE')
    expect(bug.textContent).toContain('RED')
    expect(bug.querySelector('[data-bug="set"]')!.textContent).toBe('SET 1')
    expect(bug.querySelector('[data-bug="blue"]')!.textContent).toBe('00')
    expect(bug.querySelector('[data-bug="red"]')!.textContent).toBe('00')
    // jsdom has no real WebGL: the renderer fails and the drawn showcase takes over
    await waitFor(() => expect(container.querySelector('.login-showcase')).not.toBeNull(), { timeout: 8000 })
  }, 15000)
})

describe('3D arena — score and spike replay', () => {
  it('every third spike is a kill: the score goes up when it hits the floor', async () => {
    const { scoreAt, T_FLOOR } = await import('../components/arena3dPlay')
    expect(scoreAt(0)).toMatchObject({ blue: 0, red: 0, set: 1 })
    expect(scoreAt(2 * PLAY + T_FLOOR - 0.01).blue).toBe(0)
    const s = scoreAt(2 * PLAY + T_FLOOR + 0.01)
    expect(s).toMatchObject({ blue: 1, red: 0, lastTeam: 'blue' })
    expect(scoreAt(5 * PLAY + T_FLOOR + 0.01)).toMatchObject({ blue: 1, red: 1, lastTeam: 'red' })
  })
  it('a kill reaches the floor, then bounces up to the next digger', async () => {
    const { ballInPlay, T_FLOOR } = await import('../components/arena3dPlay')
    expect(ballInPlay(2, T_FLOOR).y).toBeLessThan(0.2)
    const end = ballInPlay(2, PLAY - 0.001), next = ballInPlay(3, 0)
    expect(Math.abs(-end.ax - next.ax)).toBeLessThan(0.05)
  })
  it('spikes play in slow motion', async () => {
    const { timeScale, T_CONTACT } = await import('../components/arena3dPlay')
    expect(timeScale(0.3)).toBe(1)
    expect(timeScale(T_CONTACT)).toBeCloseTo(0.3)
  })
})
