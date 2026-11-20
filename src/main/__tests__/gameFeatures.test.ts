/**
 * Shot clock auto-off, alternating possession, halftime/break countdown,
 * SET_GAME_OPTIONS and the scoped undo for possession / clock / fouls.
 */
import { describe, it, expect } from 'vitest'
import { gameReducer, createGameStore } from '../gameStore'
import { DEFAULT_GAME_STATE } from '../../shared/types'
import type { GameState } from '../../shared/types'

const live = (gameMs: number, shotMs: number): GameState => {
  const s = DEFAULT_GAME_STATE()
  return {
    ...s,
    gameClock: { ...s.gameClock, displayMs: gameMs, running: true },
    shotClock: { ...s.shotClock, displayMs: shotMs, running: true, enabled: true },
  }
}

describe('Shot clock auto-off', () => {
  it('turns the shot clock off once the game clock drops below it', () => {
    const s = gameReducer(live(20_050, 24_000), { type: 'CLOCK_TICK', deltaMs: 100 })
    expect(s.shotClock.enabled).toBe(false)
    expect(s.shotClockAuto).toBe('off')
    expect(s.gameClock.running).toBe(true)
  })
  it('leaves it alone while the game clock is longer', () => {
    const s = gameReducer(live(60_000, 24_000), { type: 'CLOCK_TICK', deltaMs: 100 })
    expect(s.shotClock.enabled).toBe(true)
  })
  it('does not turn it off again after the operator turns it back on', () => {
    let s = gameReducer(live(20_050, 24_000), { type: 'CLOCK_TICK', deltaMs: 100 })
    s = gameReducer(s, { type: 'SET_SHOT_CLOCK_ENABLED', enabled: true })
    s = gameReducer(
      { ...s, gameClock: { ...s.gameClock, running: true }, shotClock: { ...s.shotClock, running: true } },
      { type: 'CLOCK_TICK', deltaMs: 100 },
    )
    expect(s.shotClock.enabled).toBe(true)
    expect(s.shotClockAuto).toBe('dismissed')
  })
  it('can be switched off in the options', () => {
    let s = gameReducer(live(20_050, 24_000), { type: 'SET_GAME_OPTIONS', options: { autoShotClockOff: false } })
    s = gameReducer(s, { type: 'CLOCK_TICK', deltaMs: 100 })
    expect(s.shotClock.enabled).toBe(true)
  })
  it('the next period turns the shot clock back on', () => {
    let s = gameReducer(live(20_050, 24_000), { type: 'CLOCK_TICK', deltaMs: 100 })
    s = gameReducer(s, { type: 'ADVANCE_PERIOD' })
    expect(s.shotClock.enabled).toBe(true)
    expect(s.shotClockAuto).toBeNull()
  })
})

describe('Alternating possession', () => {
  it('first possession points the arrow at the other team', () => {
    const s = gameReducer(DEFAULT_GAME_STATE(), { type: 'SET_POSSESSION', team: 'home' })
    expect(s.possessionArrow).toBe('away')
  })
  it('jump ball gives the ball to the arrow team and flips the arrow', () => {
    let s = gameReducer(DEFAULT_GAME_STATE(), { type: 'SET_POSSESSION', team: 'home' })
    s = gameReducer(s, { type: 'USE_ALTERNATING_POSSESSION' })
    expect(s.possession).toBe('away')
    expect(s.possessionArrow).toBe('home')
  })
  it('does nothing without an arrow', () => {
    const s = DEFAULT_GAME_STATE()
    expect(gameReducer(s, { type: 'USE_ALTERNATING_POSSESSION' })).toBe(s)
  })
})

describe('Halftime / break countdown', () => {
  it('START_BREAK starts a labelled countdown and stops the clocks', () => {
    const s0 = DEFAULT_GAME_STATE()
    const s = gameReducer({ ...s0, gameClock: { ...s0.gameClock, running: true } }, { type: 'START_BREAK', seconds: 600, label: 'HALFTIME' })
    expect(s.timeout).toMatchObject({ kind: 'break', label: 'HALFTIME', remainingMs: 600_000, running: true })
    expect(s.gameClock.running).toBe(false)
  })
  it('rejects bad durations', () => {
    const s = DEFAULT_GAME_STATE()
    expect(gameReducer(s, { type: 'START_BREAK', seconds: 0, label: 'X' })).toBe(s)
  })
  it('UNDO_TIMEOUT does not cancel a break', () => {
    let s = gameReducer(DEFAULT_GAME_STATE(), { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    s = gameReducer(s, { type: 'START_BREAK', seconds: 120, label: 'BREAK' })
    s = gameReducer(s, { type: 'UNDO_TIMEOUT', team: 'home' })
    expect(s.timeout?.kind).toBe('break')
  })
})

describe('SET_GAME_OPTIONS / LOAD_PRESET', () => {
  it('changes options without touching the clock', () => {
    const s0 = DEFAULT_GAME_STATE()
    const s = gameReducer({ ...s0, gameClock: { ...s0.gameClock, displayMs: 1234 } }, { type: 'SET_GAME_OPTIONS', options: { halftimeDurationSeconds: 900 } })
    expect(s.gameConfig.halftimeDurationSeconds).toBe(900)
    expect(s.gameClock.displayMs).toBe(1234)
  })
  it('a preset keeps the options', () => {
    let s = gameReducer(DEFAULT_GAME_STATE(), { type: 'SET_GAME_OPTIONS', options: { autoShotClockOff: false } })
    s = gameReducer(s, { type: 'LOAD_PRESET', preset: { ...s.gameConfig, autoShotClockOff: undefined } })
    expect(s.gameConfig.autoShotClockOff).toBe(false)
  })
})

describe('Scoped undo (possession, clock, fouls)', () => {
  it('undoing a clock edit puts the clock back', () => {
    const store = createGameStore()
    const before = store.getState().gameClock.displayMs
    store.dispatch({ type: 'SET_GAME_CLOCK', seconds: 300 })
    store.dispatch({ type: 'UNDO' })
    expect(store.getState().gameClock.displayMs).toBe(before)
  })
  it('undoing possession restores only possession', () => {
    const store = createGameStore()
    store.dispatch({ type: 'SET_GAME_CLOCK', seconds: 300 })
    store.dispatch({ type: 'SET_POSSESSION', team: 'home' })
    store.dispatch({ type: 'UNDO' })
    expect(store.getState().possession).toBeNull()
    expect(store.getState().possessionArrow).toBeNull()
    expect(store.getState().gameClock.displayMs).toBe(300_000)
  })
  it('a team foul can be undone', () => {
    const store = createGameStore()
    store.dispatch({ type: 'ADD_FOUL', team: 'home' })
    expect(store.canUndo()).toBe(true)
    store.dispatch({ type: 'UNDO' })
    expect(store.getState().home.fouls).toBe(0)
  })
})
