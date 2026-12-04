import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import { createClockEngine, MAX_TICK_DELTA_MS } from '../clockEngine'
import type { CommandType } from '../../shared/types'

describe('ClockEngine delta clamp', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  test('freeze does not produce a delta above the max', () => {
    const deltas: number[] = []
    const e = createClockEngine((c: CommandType) => { if (c.type === 'CLOCK_TICK') deltas.push(c.deltaMs) })
    e.startGameClock()
    vi.setSystemTime(Date.now() + 10_000)
    vi.advanceTimersByTime(100)
    e.dispose()
    expect(deltas.length).toBeGreaterThan(0)
    expect(Math.max(...deltas)).toBeLessThanOrEqual(MAX_TICK_DELTA_MS)
  })

  test('timeout ticks are clamped too', () => {
    const deltas: number[] = []
    const e = createClockEngine((c: CommandType) => { if (c.type === 'TIMEOUT_TICK') deltas.push(c.deltaMs) })
    e.startTimeoutClock()
    vi.setSystemTime(Date.now() + 60_000)
    vi.advanceTimersByTime(100)
    e.dispose()
    expect(Math.max(...deltas)).toBeLessThanOrEqual(MAX_TICK_DELTA_MS)
  })

  test('normal ticks stay ~100ms', () => {
    const deltas: number[] = []
    const e = createClockEngine((c: CommandType) => { if (c.type === 'CLOCK_TICK') deltas.push(c.deltaMs) })
    e.startGameClock()
    vi.advanceTimersByTime(300)
    e.dispose()
    expect(deltas).toEqual([100, 100, 100])
  })
})
