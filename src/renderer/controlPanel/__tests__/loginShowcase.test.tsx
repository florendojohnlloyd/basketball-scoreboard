// @vitest-environment jsdom
/**
 * Login showcase: a looping sports animation (not a game) shown before a sport is picked.
 */
import React from 'react'
import { render } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { LoginShowcase, showcaseAt, volleyBall, hitterAt, SHOWCASE_LOOP, VOLLEY_PLAY, VOLLEY_PLAYS } from '../components/LoginShowcase'

describe('LoginShowcase', () => {
  it('plays volleyball, then basketball, then loops', () => {
    expect(showcaseAt(0).scene).toBe('volley')
    expect(showcaseAt(VOLLEY_PLAY * VOLLEY_PLAYS + 0.1).scene).toBe('basket')
    expect(showcaseAt(SHOWCASE_LOOP + 0.1).scene).toBe('volley')
    expect(showcaseAt(SHOWCASE_LOOP + 0.1).el).toBeCloseTo(0.1)
  })
  it('each volleyball play is dig → set → jump spike over the net', () => {
    // the set goes up high, above the net
    expect(volleyBall(1.2).y).toBeGreaterThan(3)
    // the hitter is in the air at contact, and the ball is at its hand height
    const hit = hitterAt(1.6)
    expect(hit.y).toBeGreaterThan(0.6)
    expect(volleyBall(1.6).y).toBeCloseTo(3.3, 1)
    // the spike comes down steeply and clears the net (2.43 m at x = 0.5)
    let atNet = 0
    for (let c = 1.6; c < VOLLEY_PLAY; c += 0.005) { const p = volleyBall(c); if (p.x >= 0.5) { atNet = p.y; break } }
    expect(atNet).toBeGreaterThan(2.43)
    expect(volleyBall(VOLLEY_PLAY - 0.001).y).toBeLessThan(1.1)
    expect(hitterAt(0).y).toBe(0)
  })
  it('draws four players and a ball, and nothing to click', () => {
    const { container } = render(<LoginShowcase />)
    expect(container.querySelectorAll('.volley-player')).toHaveLength(4)
    expect(container.querySelector('.login-showcase__ball')).not.toBeNull()
    expect(container.querySelector('.login-showcase')!.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector('button')).toBeNull()
  })
})
