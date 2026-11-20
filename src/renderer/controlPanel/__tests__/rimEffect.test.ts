import { describe, it, expect } from 'vitest'
import { pickRimEffect, RIM_EFFECTS, type RimEffect } from '../components/LoginCourt'

describe('pickRimEffect — random rim animation after a make', () => {
  it('never repeats the previous effect', () => {
    for (const prev of RIM_EFFECTS) {
      for (let i = 0; i < 50; i++) expect(pickRimEffect(prev)).not.toBe(prev)
    }
  })

  it('can produce every effect over many makes', () => {
    const seen = new Set<RimEffect>()
    let prev: RimEffect | null = null
    for (let i = 0; i < 400; i++) { prev = pickRimEffect(prev); seen.add(prev) }
    expect(seen.size).toBe(RIM_EFFECTS.length)
  })

  it('stays in range at the edges of the random source', () => {
    expect(RIM_EFFECTS).toContain(pickRimEffect(null, () => 0))
    expect(RIM_EFFECTS).toContain(pickRimEffect('fire', () => 0.999999))
  })
})

import { heatTier, MAKE_EFFECTS } from '../components/LoginCourt'

describe('heatTier — fire only on a streak', () => {
  it('no fire below 3 in a row', () => {
    expect(heatTier(0)).toBeNull()
    expect(heatTier(1)).toBeNull()
    expect(heatTier(2)).toBeNull()
  })
  it('3 = red, 4 = blue, 5+ = lava', () => {
    expect(heatTier(3)).toBe('red')
    expect(heatTier(4)).toBe('blue')
    expect(heatTier(5)).toBe('lava')
    expect(heatTier(12)).toBe('lava')
  })
  it('a normal make never picks a fire rim effect', () => {
    let prev = null as ReturnType<typeof pickRimEffect> | null
    for (let i = 0; i < 200; i++) {
      prev = pickRimEffect(prev, Math.random, MAKE_EFFECTS)
      expect(['fire', 'electric']).not.toContain(prev)
    }
  })
})
