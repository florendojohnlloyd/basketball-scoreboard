/**
 * Unit tests for gameReducer and createGameStore.
 * Covers all 22 command variants with example-based tests.
 */
import { describe, it, expect } from 'vitest'
import { gameReducer, createGameStore } from '../gameStore'
import { DEFAULT_GAME_STATE } from '../../shared/types'
import { volleyballSetWinner } from '../../shared/types'
import type { GameState } from '../../shared/types'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
/** Default state with EMPTY rosters (the app now seeds a starting five; these tests add their own players) */
function fresh(): GameState {
  const s = DEFAULT_GAME_STATE()
  return { ...s, home: { ...s.home, players: [] }, away: { ...s.away, players: [] } }
}

// ---------------------------------------------------------------------------
// ADD_SCORE / SUBTRACT_SCORE
// ---------------------------------------------------------------------------
describe('ADD_SCORE', () => {
  it('adds 1 point to home', () => {
    const s = gameReducer(fresh(), { type: 'ADD_SCORE', team: 'home', points: 1 })
    expect(s.home.score).toBe(1)
    expect(s.away.score).toBe(0)
  })

  it('adds 2 points to away', () => {
    const s = gameReducer(fresh(), { type: 'ADD_SCORE', team: 'away', points: 2 })
    expect(s.away.score).toBe(2)
  })

  it('adds 3 points', () => {
    const s = gameReducer(fresh(), { type: 'ADD_SCORE', team: 'home', points: 3 })
    expect(s.home.score).toBe(3)
  })
})

describe('SUBTRACT_SCORE', () => {
  it('decrements score by 1', () => {
    let s = gameReducer(fresh(), { type: 'ADD_SCORE', team: 'home', points: 3 })
    s = gameReducer(s, { type: 'SUBTRACT_SCORE', team: 'home' })
    expect(s.home.score).toBe(2)
  })

  it('floors at 0 when score is already 0', () => {
    const s = gameReducer(fresh(), { type: 'SUBTRACT_SCORE', team: 'home' })
    expect(s.home.score).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// START/STOP/RESET_GAME_CLOCK
// ---------------------------------------------------------------------------
describe('Game clock toggle', () => {
  it('START_GAME_CLOCK sets running to true', () => {
    const s = gameReducer(fresh(), { type: 'START_GAME_CLOCK' })
    expect(s.gameClock.running).toBe(true)
  })

  it('STOP_GAME_CLOCK sets running to false', () => {
    let s = gameReducer(fresh(), { type: 'START_GAME_CLOCK' })
    s = gameReducer(s, { type: 'STOP_GAME_CLOCK' })
    expect(s.gameClock.running).toBe(false)
  })

  it('RESET_GAME_CLOCK resets displayMs and stops clock', () => {
    let s = gameReducer(fresh(), { type: 'START_GAME_CLOCK' })
    // Simulate some ticks
    s = gameReducer(s, { type: 'CLOCK_TICK', deltaMs: 5000 })
    s = gameReducer(s, { type: 'RESET_GAME_CLOCK' })
    expect(s.gameClock.running).toBe(false)
    expect(s.gameClock.displayMs).toBe(s.gameClock.configuredDurationMs)
  })
})

// ---------------------------------------------------------------------------
// SET_GAME_CLOCK
// ---------------------------------------------------------------------------
describe('SET_GAME_CLOCK', () => {
  it('accepts valid seconds 0–3600', () => {
    const s = gameReducer(fresh(), { type: 'SET_GAME_CLOCK', seconds: 300 })
    expect(s.gameClock.displayMs).toBe(300_000)
  })

  it('accepts boundary value 0', () => {
    const s = gameReducer(fresh(), { type: 'SET_GAME_CLOCK', seconds: 0 })
    expect(s.gameClock.displayMs).toBe(0)
  })

  it('accepts boundary value 3600', () => {
    const s = gameReducer(fresh(), { type: 'SET_GAME_CLOCK', seconds: 3600 })
    expect(s.gameClock.displayMs).toBe(3_600_000)
  })

  it('rejects negative seconds — state unchanged', () => {
    const base = fresh()
    const s = gameReducer(base, { type: 'SET_GAME_CLOCK', seconds: -1 })
    expect(s.gameClock.displayMs).toBe(base.gameClock.displayMs)
  })

  it('rejects seconds > 3600 — state unchanged', () => {
    const base = fresh()
    const s = gameReducer(base, { type: 'SET_GAME_CLOCK', seconds: 3601 })
    expect(s.gameClock.displayMs).toBe(base.gameClock.displayMs)
  })

  it('rejects non-integer seconds — state unchanged', () => {
    const base = fresh()
    const s = gameReducer(base, { type: 'SET_GAME_CLOCK', seconds: 5.5 })
    expect(s.gameClock.displayMs).toBe(base.gameClock.displayMs)
  })
})

// ---------------------------------------------------------------------------
// Shot Clock
// ---------------------------------------------------------------------------
describe('Shot clock commands', () => {
  it('START_SHOT_CLOCK sets running to true', () => {
    const s = gameReducer(fresh(), { type: 'START_SHOT_CLOCK' })
    expect(s.shotClock.running).toBe(true)
  })

  it('STOP_SHOT_CLOCK sets running to false', () => {
    let s = gameReducer(fresh(), { type: 'START_SHOT_CLOCK' })
    s = gameReducer(s, { type: 'STOP_SHOT_CLOCK' })
    expect(s.shotClock.running).toBe(false)
  })

  it('RESET_SHOT_CLOCK resets to configuredDurationSeconds * 1000 and stops', () => {
    let s = gameReducer(fresh(), { type: 'START_SHOT_CLOCK' })
    s = gameReducer(s, { type: 'CLOCK_TICK', deltaMs: 3000 })
    s = gameReducer(s, { type: 'RESET_SHOT_CLOCK' })
    expect(s.shotClock.running).toBe(false)
    expect(s.shotClock.displayMs).toBe(s.shotClock.configuredDurationSeconds * 1000)
  })

  it('SET_SHOT_CLOCK_ENABLED disables shot clock and stops it', () => {
    let s = gameReducer(fresh(), { type: 'START_SHOT_CLOCK' })
    s = gameReducer(s, { type: 'SET_SHOT_CLOCK_ENABLED', enabled: false })
    expect(s.shotClock.enabled).toBe(false)
    expect(s.shotClock.running).toBe(false)
  })

  it('SET_SHOT_CLOCK_ENABLED enables shot clock', () => {
    let s = gameReducer(fresh(), { type: 'SET_SHOT_CLOCK_ENABLED', enabled: false })
    s = gameReducer(s, { type: 'SET_SHOT_CLOCK_ENABLED', enabled: true })
    expect(s.shotClock.enabled).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// CLOCK_TICK
// ---------------------------------------------------------------------------
describe('CLOCK_TICK', () => {
  it('decrements running game clock', () => {
    let s = gameReducer(fresh(), { type: 'START_GAME_CLOCK' })
    const before = s.gameClock.displayMs
    s = gameReducer(s, { type: 'CLOCK_TICK', deltaMs: 100 })
    expect(s.gameClock.displayMs).toBe(before - 100)
  })

  it('does not decrement stopped game clock', () => {
    const s0 = fresh() // not running
    const s1 = gameReducer(s0, { type: 'CLOCK_TICK', deltaMs: 100 })
    expect(s1.gameClock.displayMs).toBe(s0.gameClock.displayMs)
  })

  it('clamps game clock at 0 and stops it', () => {
    // (START at 00:00 re-arms the full period, so run down from 1s instead)
    let s = gameReducer(fresh(), { type: 'SET_GAME_CLOCK', seconds: 1 })
    s = gameReducer(s, { type: 'START_GAME_CLOCK' })
    s = gameReducer(s, { type: 'CLOCK_TICK', deltaMs: 1500 })
    expect(s.gameClock.displayMs).toBe(0)
    expect(s.gameClock.running).toBe(false)
  })

  it('stops game clock exactly at 0 when tick matches remaining time', () => {
    let s = gameReducer(fresh(), { type: 'SET_GAME_CLOCK', seconds: 1 })
    s = gameReducer(s, { type: 'START_GAME_CLOCK' })
    s = gameReducer(s, { type: 'CLOCK_TICK', deltaMs: 1000 })
    expect(s.gameClock.displayMs).toBe(0)
    expect(s.gameClock.running).toBe(false)
  })

  it('decrements running shot clock independently', () => {
    let s = gameReducer(fresh(), { type: 'START_SHOT_CLOCK' })
    const before = s.shotClock.displayMs
    s = gameReducer(s, { type: 'CLOCK_TICK', deltaMs: 200 })
    expect(s.shotClock.displayMs).toBe(before - 200)
  })

  it('shot clock stops at 0 when it expires (violation detected in CLOCK_TICK)', () => {
    let s = gameReducer(fresh(), { type: 'RESET_SHOT_CLOCK' })
    // Set shot clock displayMs manually via state patch (for test isolation)
    s = { ...s, shotClock: { ...s.shotClock, displayMs: 100, running: true }, gameClock: { ...s.gameClock, running: true } }
    s = gameReducer(s, { type: 'CLOCK_TICK', deltaMs: 500 })
    // Shot clock violation: stops at 0 and game clock also stops
    expect(s.shotClock.displayMs).toBe(0)
    expect(s.shotClock.running).toBe(false)
    expect(s.gameClock.running).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// ADD_FOUL / SUBTRACT_FOUL
// ---------------------------------------------------------------------------
describe('Foul commands', () => {
  it('ADD_FOUL increments foul count', () => {
    const s = gameReducer(fresh(), { type: 'ADD_FOUL', team: 'home' })
    expect(s.home.fouls).toBe(1)
  })

  it('SUBTRACT_FOUL decrements foul count', () => {
    let s = gameReducer(fresh(), { type: 'ADD_FOUL', team: 'away' })
    s = gameReducer(s, { type: 'SUBTRACT_FOUL', team: 'away' })
    expect(s.away.fouls).toBe(0)
  })

  it('SUBTRACT_FOUL floors at 0', () => {
    const s = gameReducer(fresh(), { type: 'SUBTRACT_FOUL', team: 'home' })
    expect(s.home.fouls).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// USE_TIMEOUT / RESTORE_TIMEOUT
// ---------------------------------------------------------------------------
describe('Timeout commands', () => {
  it('USE_TIMEOUT decrements full timeout', () => {
    const base = fresh()
    const before = base.home.timeouts.fullRemaining
    const s = gameReducer(base, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    expect(s.home.timeouts.fullRemaining).toBe(before - 1)
  })

  it('USE_TIMEOUT floors at 0', () => {
    // USE_TIMEOUT also enforces per-half timeout limits (max 2 full timeouts in
    // the first half). Configure the game so the configured full-timeout budget
    // (2) matches the first-half allowance, so all timeouts are drainable within
    // period 1 and we can verify the count floors at 0 and never goes negative.
    const base = fresh()
    let s: GameState = {
      ...base,
      gameConfig: { ...base.gameConfig, fullTimeoutsPerTeam: 2 },
      home: {
        ...base.home,
        timeouts: { ...base.home.timeouts, fullRemaining: 2 },
      },
    }
    // Attempt to use more timeouts than exist — the count must clamp at 0.
    for (let i = 0; i < 5; i++) {
      s = gameReducer(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    }
    expect(s.home.timeouts.fullRemaining).toBe(0)
    // And it must never dip below 0.
    expect(s.home.timeouts.fullRemaining).toBeGreaterThanOrEqual(0)
  })

  it('RESTORE_TIMEOUT increments full timeout', () => {
    let s = gameReducer(fresh(), { type: 'USE_TIMEOUT', team: 'away', kind: 'full' })
    const before = s.away.timeouts.fullRemaining
    s = gameReducer(s, { type: 'RESTORE_TIMEOUT', team: 'away', kind: 'full' })
    expect(s.away.timeouts.fullRemaining).toBe(before + 1)
  })

  it('RESTORE_TIMEOUT clamps at configured maximum', () => {
    let s = fresh()
    const max = s.gameConfig.fullTimeoutsPerTeam
    for (let i = 0; i < max + 2; i++) {
      s = gameReducer(s, { type: 'RESTORE_TIMEOUT', team: 'home', kind: 'full' })
    }
    expect(s.home.timeouts.fullRemaining).toBe(max)
  })

  it('USE_TIMEOUT and RESTORE_TIMEOUT work for twenty-second kind', () => {
    // Default rules are FIBA (no 20-second timeouts) — use a config that has one
    const base = fresh()
    let s: GameState = {
      ...base,
      gameConfig: { ...base.gameConfig, twentySecTimeoutsPerTeam: 1 },
      home: { ...base.home, timeouts: { ...base.home.timeouts, twentyRemaining: 1 } },
    }
    s = gameReducer(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'twenty' })
    expect(s.home.timeouts.twentyRemaining).toBe(0)
    s = gameReducer(s, { type: 'RESTORE_TIMEOUT', team: 'home', kind: 'twenty' })
    expect(s.home.timeouts.twentyRemaining).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// ADVANCE_PERIOD
// ---------------------------------------------------------------------------
describe('ADVANCE_PERIOD', () => {
  it('increments period counter', () => {
    const s = gameReducer(fresh(), { type: 'ADVANCE_PERIOD' })
    expect(s.period.current).toBe(2)
  })

  it('stops and resets game clock', () => {
    let s = gameReducer(fresh(), { type: 'START_GAME_CLOCK' })
    s = gameReducer(s, { type: 'CLOCK_TICK', deltaMs: 5000 })
    s = gameReducer(s, { type: 'ADVANCE_PERIOD' })
    expect(s.gameClock.running).toBe(false)
    expect(s.gameClock.displayMs).toBe(s.gameClock.configuredDurationMs)
  })

  it('resets both teams foul counts to 0', () => {
    let s = gameReducer(fresh(), { type: 'ADD_FOUL', team: 'home' })
    s = gameReducer(s, { type: 'ADD_FOUL', team: 'away' })
    s = gameReducer(s, { type: 'ADVANCE_PERIOD' })
    expect(s.home.fouls).toBe(0)
    expect(s.away.fouls).toBe(0)
  })

  it('enters overtime when advancing past max regulation period', () => {
    // NBA_RULES has periodCount: 4 — advance 4 times
    let s = fresh()
    for (let i = 0; i < 4; i++) {
      s = gameReducer(s, { type: 'ADVANCE_PERIOD' })
    }
    expect(s.period.isOvertime).toBe(true)
    expect(s.period.overtimeNumber).toBe(1)
  })

  it('sets OT clock duration to overtimeDurationMinutes', () => {
    let s = fresh() // periodCount: 4
    for (let i = 0; i < 4; i++) {
      s = gameReducer(s, { type: 'ADVANCE_PERIOD' })
    }
    const expectedMs = s.gameConfig.overtimeDurationMinutes * 60 * 1000
    expect(s.gameClock.configuredDurationMs).toBe(expectedMs)
    expect(s.gameClock.displayMs).toBe(expectedMs)
  })

  it('increments overtimeNumber on successive OT periods', () => {
    let s = fresh()
    for (let i = 0; i < 5; i++) {
      s = gameReducer(s, { type: 'ADVANCE_PERIOD' })
    }
    expect(s.period.isOvertime).toBe(true)
    expect(s.period.overtimeNumber).toBe(2)
  })
})

// ---------------------------------------------------------------------------
// SET_TEAM_CONFIG
// ---------------------------------------------------------------------------
describe('SET_TEAM_CONFIG', () => {
  it('merges partial config into home team', () => {
    const s = gameReducer(fresh(), {
      type: 'SET_TEAM_CONFIG',
      team: 'home',
      config: { name: 'Lakers' },
    })
    expect(s.home.config.name).toBe('Lakers')
    expect(s.home.config.color).toBe('#3B82F6') // unchanged
  })

  it('merges partial config into away team', () => {
    const s = gameReducer(fresh(), {
      type: 'SET_TEAM_CONFIG',
      team: 'away',
      config: { color: '#FF0000', logoPath: '/img/logo.png' },
    })
    expect(s.away.config.color).toBe('#FF0000')
    expect(s.away.config.logoPath).toBe('/img/logo.png')
    expect(s.away.config.name).toBe('Away') // unchanged
  })
})

// ---------------------------------------------------------------------------
// LOAD_PRESET
// ---------------------------------------------------------------------------
describe('LOAD_PRESET', () => {
  it('replaces gameConfig with preset values', () => {
    const preset = {
      periodDurationMinutes: 10,
      periodCount: 4 as const,
      overtimeDurationMinutes: 5,
      shotClockDurationSeconds: 24,
      bonusThreshold: 4,
      fullTimeoutsPerTeam: 5,
      twentySecTimeoutsPerTeam: 0,
      foulOutLimit: 5,
      timeoutDurationSeconds: 60,
    }
    const s = gameReducer(fresh(), { type: 'LOAD_PRESET', preset })
    expect(s.gameConfig).toEqual(preset)
  })

  it('updates game clock to new period duration', () => {
    const preset = {
      periodDurationMinutes: 10,
      periodCount: 4 as const,
      overtimeDurationMinutes: 5,
      shotClockDurationSeconds: 24,
      bonusThreshold: 4,
      fullTimeoutsPerTeam: 5,
      twentySecTimeoutsPerTeam: 0,
      foulOutLimit: 5,
      timeoutDurationSeconds: 60,
    }
    const s = gameReducer(fresh(), { type: 'LOAD_PRESET', preset })
    expect(s.gameClock.configuredDurationMs).toBe(10 * 60 * 1000)
    expect(s.gameClock.displayMs).toBe(10 * 60 * 1000)
  })

  it('preserves team names when loading preset', () => {
    let s = gameReducer(fresh(), {
      type: 'SET_TEAM_CONFIG',
      team: 'home',
      config: { name: 'Warriors' },
    })
    const preset = {
      periodDurationMinutes: 12,
      periodCount: 4 as const,
      overtimeDurationMinutes: 5,
      shotClockDurationSeconds: 24,
      bonusThreshold: 5,
      fullTimeoutsPerTeam: 7,
      twentySecTimeoutsPerTeam: 1,
      foulOutLimit: 6,
      timeoutDurationSeconds: 60,
    }
    s = gameReducer(s, { type: 'LOAD_PRESET', preset })
    expect(s.home.config.name).toBe('Warriors')
  })
})

// ---------------------------------------------------------------------------
// NEW_GAME
// ---------------------------------------------------------------------------
describe('NEW_GAME', () => {
  it('resets scores to 0', () => {
    let s = gameReducer(fresh(), { type: 'ADD_SCORE', team: 'home', points: 3 })
    s = gameReducer(s, { type: 'ADD_SCORE', team: 'away', points: 2 })
    s = gameReducer(s, { type: 'NEW_GAME', clearTeams: false })
    expect(s.home.score).toBe(0)
    expect(s.away.score).toBe(0)
  })

  it('resets fouls to 0', () => {
    let s = gameReducer(fresh(), { type: 'ADD_FOUL', team: 'home' })
    s = gameReducer(s, { type: 'NEW_GAME', clearTeams: false })
    expect(s.home.fouls).toBe(0)
  })

  it('resets period to 1 and clears overtime', () => {
    let s = fresh()
    for (let i = 0; i < 4; i++) s = gameReducer(s, { type: 'ADVANCE_PERIOD' })
    s = gameReducer(s, { type: 'NEW_GAME', clearTeams: false })
    expect(s.period.current).toBe(1)
    expect(s.period.isOvertime).toBe(false)
    expect(s.period.overtimeNumber).toBe(0)
  })

  it('resets timeouts to configured maxima', () => {
    let s = gameReducer(fresh(), { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    s = gameReducer(s, { type: 'NEW_GAME', clearTeams: false })
    expect(s.home.timeouts.fullRemaining).toBe(s.gameConfig.fullTimeoutsPerTeam)
  })

  it('resets game clock to configured duration and stops it', () => {
    let s = gameReducer(fresh(), { type: 'START_GAME_CLOCK' })
    s = gameReducer(s, { type: 'CLOCK_TICK', deltaMs: 5000 })
    s = gameReducer(s, { type: 'NEW_GAME', clearTeams: false })
    expect(s.gameClock.running).toBe(false)
    expect(s.gameClock.displayMs).toBe(s.gameClock.configuredDurationMs)
  })

  it('preserves team names when clearTeams is false', () => {
    let s = gameReducer(fresh(), {
      type: 'SET_TEAM_CONFIG',
      team: 'home',
      config: { name: 'Heat' },
    })
    s = gameReducer(s, { type: 'NEW_GAME', clearTeams: false })
    expect(s.home.config.name).toBe('Heat')
  })

  it('preserves team names even when clearTeams is true (only clears logo)', () => {
    let s = gameReducer(fresh(), {
      type: 'SET_TEAM_CONFIG',
      team: 'home',
      config: { name: 'Heat', logoPath: '/logo.png' },
    })
    s = gameReducer(s, { type: 'NEW_GAME', clearTeams: true })
    // Names and colors are preserved; only logoPath is reset
    expect(s.home.config.name).toBe('Heat')
    expect(s.home.config.logoPath).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// SET_VOLUME
// ---------------------------------------------------------------------------
describe('SET_VOLUME', () => {
  it('sets volume to valid level', () => {
    const s = gameReducer(fresh(), { type: 'SET_VOLUME', level: 0.5 })
    expect(s.volume).toBe(0.5)
  })

  it('accepts boundary values 0.0 and 1.0', () => {
    let s = gameReducer(fresh(), { type: 'SET_VOLUME', level: 0.0 })
    expect(s.volume).toBe(0.0)
    s = gameReducer(s, { type: 'SET_VOLUME', level: 1.0 })
    expect(s.volume).toBe(1.0)
  })

  it('rejects volume < 0.0 — state unchanged', () => {
    const base = fresh()
    const s = gameReducer(base, { type: 'SET_VOLUME', level: -0.1 })
    expect(s.volume).toBe(base.volume)
  })

  it('rejects volume > 1.0 — state unchanged', () => {
    const base = fresh()
    const s = gameReducer(base, { type: 'SET_VOLUME', level: 1.1 })
    expect(s.volume).toBe(base.volume)
  })
})

// ---------------------------------------------------------------------------
// Immutability
// ---------------------------------------------------------------------------
describe('Reducer immutability', () => {
  it('does not mutate the input state', () => {
    const base = fresh()
    const frozen = Object.freeze({ ...base, home: Object.freeze({ ...base.home }) })
    // This should not throw even though the input is frozen
    expect(() =>
      gameReducer(frozen as GameState, { type: 'ADD_SCORE', team: 'home', points: 1 })
    ).not.toThrow()
  })

  it('returns a new object reference after every mutation', () => {
    const base = fresh()
    const next = gameReducer(base, { type: 'ADD_SCORE', team: 'home', points: 1 })
    expect(next).not.toBe(base)
  })
})

// ---------------------------------------------------------------------------
// createGameStore factory
// ---------------------------------------------------------------------------
describe('createGameStore', () => {
  it('initialises with DEFAULT_GAME_STATE when no argument given', () => {
    const store = createGameStore()
    expect(store.getState()).toEqual(DEFAULT_GAME_STATE())
  })

  it('dispatch updates and returns new state', () => {
    const store = createGameStore(fresh())
    const next = store.dispatch({ type: 'ADD_SCORE', team: 'home', points: 2 })
    expect(next.home.score).toBe(2)
    expect(store.getState().home.score).toBe(2)
  })

  it('getState returns the current state after multiple dispatches', () => {
    const store = createGameStore(fresh())
    store.dispatch({ type: 'ADD_SCORE', team: 'home', points: 1 })
    store.dispatch({ type: 'ADD_SCORE', team: 'home', points: 1 })
    expect(store.getState().home.score).toBe(2)
  })

  it('accepts a custom initial state', () => {
    const custom = DEFAULT_GAME_STATE()
    custom.volume = 0.3
    const store = createGameStore(custom)
    expect(store.getState().volume).toBe(0.3)
  })
})

// ---------------------------------------------------------------------------
// ADD_PLAYER_STAT / SUBTRACT_PLAYER_STAT (Task 42 — Requirement 13)
// ---------------------------------------------------------------------------

/** Build a fresh state with a single player added to the home team. */
function freshWithPlayer(overrides?: Partial<import('../../shared/types').Player>) {
  const s = fresh()
  const player: import('../../shared/types').Player = {
    id: 'p1', number: '10', name: 'Alice',
    fouls: 0, points: 0, rebounds: 0, assists: 0,
    active: true, fouledOut: false,
    steals: 0, blocks: 0, fga: 0, fgm: 0,
    minutesPlayed: 0, substitutions: [], photoPath: null,
    ...overrides,
  }
  return gameReducer(s, { type: 'ADD_PLAYER', team: 'home', player })
}

describe('ADD_PLAYER_STAT — steals / blocks', () => {
  it('increments steals', () => {
    const s = gameReducer(freshWithPlayer(), { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'steals' })
    expect(s.home.players[0].steals).toBe(1)
  })

  it('increments blocks', () => {
    const s = gameReducer(freshWithPlayer(), { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'blocks' })
    expect(s.home.players[0].blocks).toBe(1)
  })

  it('does not affect other stat fields', () => {
    const s = gameReducer(freshWithPlayer(), { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'steals' })
    expect(s.home.players[0].blocks).toBe(0)
    expect(s.home.players[0].fga).toBe(0)
  })
})

describe('ADD_PLAYER_STAT — FGM increments FGA atomically', () => {
  it('incrementing FGM also increments FGA by 1', () => {
    const s = gameReducer(freshWithPlayer(), { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    expect(s.home.players[0].fgm).toBe(1)
    expect(s.home.players[0].fga).toBe(1)
  })

  it('incrementing FGM twice makes fga = 2 and fgm = 2', () => {
    let s = gameReducer(freshWithPlayer(), { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    s = gameReducer(s, { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    expect(s.home.players[0].fgm).toBe(2)
    expect(s.home.players[0].fga).toBe(2)
  })

  it('incrementing FGA directly does not change FGM', () => {
    const s = gameReducer(freshWithPlayer(), { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fga' })
    expect(s.home.players[0].fga).toBe(1)
    expect(s.home.players[0].fgm).toBe(0)
  })
})

describe('SUBTRACT_PLAYER_STAT — FGM decrement also decrements FGA', () => {
  it('decrementing FGM also decrements FGA', () => {
    // Start with fgm=2, fga=3 (missed one)
    let s = freshWithPlayer({ fgm: 2, fga: 3 })
    s = gameReducer(s, { type: 'ADD_PLAYER', team: 'home', player: { id: 'dummy', number: '', name: '', fouls: 0, points: 0, rebounds: 0, assists: 0, active: true, fouledOut: false, steals: 0, blocks: 0, fga: 0, fgm: 0, minutesPlayed: 0, substitutions: [], photoPath: null } })
    // Use a fresh state with pre-set fgm/fga
    const base = fresh()
    const player: import('../../shared/types').Player = {
      id: 'p1', number: '10', name: 'Alice',
      fouls: 0, points: 0, rebounds: 0, assists: 0,
      active: true, fouledOut: false,
      steals: 0, blocks: 0, fga: 3, fgm: 2,
      minutesPlayed: 0, substitutions: [], photoPath: null,
    }
    const stateWithPlayer = gameReducer(base, { type: 'ADD_PLAYER', team: 'home', player })
    const result = gameReducer(stateWithPlayer, { type: 'SUBTRACT_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    expect(result.home.players[0].fgm).toBe(1)
    expect(result.home.players[0].fga).toBe(2)
  })

  it('FGM never exceeds FGA after decrement: fgm=1, fga=1 → both become 0', () => {
    const base = fresh()
    const player: import('../../shared/types').Player = {
      id: 'p1', number: '10', name: 'Alice',
      fouls: 0, points: 0, rebounds: 0, assists: 0,
      active: true, fouledOut: false,
      steals: 0, blocks: 0, fga: 1, fgm: 1,
      minutesPlayed: 0, substitutions: [], photoPath: null,
    }
    const s0 = gameReducer(base, { type: 'ADD_PLAYER', team: 'home', player })
    const s1 = gameReducer(s0, { type: 'SUBTRACT_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    expect(s1.home.players[0].fgm).toBe(0)
    expect(s1.home.players[0].fga).toBe(0)
    // Invariant: fgm <= fga
    expect(s1.home.players[0].fgm).toBeLessThanOrEqual(s1.home.players[0].fga)
  })

  it('FGM decrement: arbitrary increments/decrements keep fgm <= fga', () => {
    const base = fresh()
    const player: import('../../shared/types').Player = {
      id: 'p1', number: '10', name: 'Alice',
      fouls: 0, points: 0, rebounds: 0, assists: 0,
      active: true, fouledOut: false,
      steals: 0, blocks: 0, fga: 0, fgm: 0,
      minutesPlayed: 0, substitutions: [], photoPath: null,
    }
    let s = gameReducer(base, { type: 'ADD_PLAYER', team: 'home', player })
    // Do 3 FGM increments (each also increments FGA), then 1 FGA increment, then 2 FGM decrements
    s = gameReducer(s, { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    s = gameReducer(s, { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    s = gameReducer(s, { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    s = gameReducer(s, { type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fga' })
    // fga=4, fgm=3
    expect(s.home.players[0].fga).toBe(4)
    expect(s.home.players[0].fgm).toBe(3)
    s = gameReducer(s, { type: 'SUBTRACT_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    s = gameReducer(s, { type: 'SUBTRACT_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    // After 2 FGM decrements: fgm=1, fga should be 2
    expect(s.home.players[0].fgm).toBe(1)
    expect(s.home.players[0].fga).toBe(2)
    // Invariant always holds
    expect(s.home.players[0].fgm).toBeLessThanOrEqual(s.home.players[0].fga)
  })
})

describe('SUBTRACT_PLAYER_STAT — stats floored at 0', () => {
  it('subtracting steals when 0 stays at 0', () => {
    const s = gameReducer(freshWithPlayer(), { type: 'SUBTRACT_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'steals' })
    expect(s.home.players[0].steals).toBe(0)
  })

  it('subtracting blocks when 0 stays at 0', () => {
    const s = gameReducer(freshWithPlayer(), { type: 'SUBTRACT_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'blocks' })
    expect(s.home.players[0].blocks).toBe(0)
  })

  it('subtracting fga when 0 stays at 0', () => {
    const s = gameReducer(freshWithPlayer(), { type: 'SUBTRACT_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fga' })
    expect(s.home.players[0].fga).toBe(0)
  })

  it('subtracting fgm when 0 stays at 0 (fga also stays at 0)', () => {
    const s = gameReducer(freshWithPlayer(), { type: 'SUBTRACT_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'fgm' })
    expect(s.home.players[0].fgm).toBe(0)
    expect(s.home.players[0].fga).toBe(0)
  })
})

describe('NEW_GAME resets extended player stats', () => {
  it('resets steals and blocks to 0 on NEW_GAME', () => {
    const base = fresh()
    const player: import('../../shared/types').Player = {
      id: 'p1', number: '10', name: 'Alice',
      fouls: 2, points: 5, rebounds: 3, assists: 1,
      active: true, fouledOut: false,
      steals: 3, blocks: 2, fga: 5, fgm: 3,
      minutesPlayed: 0, substitutions: [], photoPath: null,
    }
    let s = gameReducer(base, { type: 'ADD_PLAYER', team: 'home', player })
    s = gameReducer(s, { type: 'NEW_GAME', clearTeams: false })
    const p = s.home.players[0]
    expect(p.steals).toBe(0)
    expect(p.blocks).toBe(0)
    expect(p.fga).toBe(0)
    expect(p.fgm).toBe(0)
    expect(p.points).toBe(0)
    expect(p.fouls).toBe(0)
  })
})

describe('TOGGLE_PLAYER_ACTIVE records SubstitutionEntry', () => {
  it('toggling active records a substitution entry with clockMs, period, and active state', () => {
    const base = fresh()
    const player: import('../../shared/types').Player = {
      id: 'p1', number: '10', name: 'Alice',
      fouls: 0, points: 0, rebounds: 0, assists: 0,
      active: true, fouledOut: false,
      steals: 0, blocks: 0, fga: 0, fgm: 0,
      minutesPlayed: 0, substitutions: [], photoPath: null,
    }
    let s = gameReducer(base, { type: 'ADD_PLAYER', team: 'home', player })
    s = gameReducer(s, { type: 'TOGGLE_PLAYER_ACTIVE', team: 'home', playerId: 'p1' })
    const p = s.home.players[0]
    expect(p.active).toBe(false)
    expect(p.substitutions).toHaveLength(1)
    expect(p.substitutions[0].active).toBe(false)
    expect(p.substitutions[0].clockMs).toBe(s.gameClock.displayMs)
    expect(p.substitutions[0].period).toBe(s.period.current)
  })

  it('toggling active twice records two substitution entries', () => {
    const base = fresh()
    const player: import('../../shared/types').Player = {
      id: 'p1', number: '10', name: 'Alice',
      fouls: 0, points: 0, rebounds: 0, assists: 0,
      active: true, fouledOut: false,
      steals: 0, blocks: 0, fga: 0, fgm: 0,
      minutesPlayed: 0, substitutions: [], photoPath: null,
    }
    let s = gameReducer(base, { type: 'ADD_PLAYER', team: 'home', player })
    s = gameReducer(s, { type: 'TOGGLE_PLAYER_ACTIVE', team: 'home', playerId: 'p1' })
    s = gameReducer(s, { type: 'TOGGLE_PLAYER_ACTIVE', team: 'home', playerId: 'p1' })
    const p = s.home.players[0]
    expect(p.active).toBe(true)
    expect(p.substitutions).toHaveLength(2)
    expect(p.substitutions[0].active).toBe(false)
    expect(p.substitutions[1].active).toBe(true)
  })
})

describe('Undo covers score & foul corrections, not per-player stats', () => {
  it('undo reverts ADD_PLAYER_POINTS', () => {
    const store = createGameStore(fresh())
    const player: import('../../shared/types').Player = {
      id: 'p1', number: '10', name: 'Alice',
      fouls: 0, points: 0, rebounds: 0, assists: 0,
      active: true, fouledOut: false,
      steals: 0, blocks: 0, fga: 0, fgm: 0,
      minutesPlayed: 0, substitutions: [], photoPath: null,
    }
    store.dispatch({ type: 'ADD_PLAYER', team: 'home', player })
    store.dispatch({ type: 'ADD_PLAYER_POINTS', team: 'home', playerId: 'p1', points: 2 })
    expect(store.getState().home.players[0].points).toBe(2)
    expect(store.getState().home.score).toBe(2)
    store.dispatch({ type: 'UNDO' })
    expect(store.getState().home.players[0].points).toBe(0)
    expect(store.getState().home.score).toBe(0)
  })

  it('ADD_PLAYER_STAT is undoable (scoped to that player)', () => {
    const store = createGameStore(fresh())
    const player: import('../../shared/types').Player = {
      id: 'p1', number: '10', name: 'Alice',
      fouls: 0, points: 0, rebounds: 0, assists: 0,
      active: true, fouledOut: false,
      steals: 0, blocks: 0, fga: 0, fgm: 0,
      minutesPlayed: 0, substitutions: [], photoPath: null,
    }
    store.dispatch({ type: 'ADD_PLAYER', team: 'home', player })
    store.dispatch({ type: 'ADD_PLAYER_STAT', team: 'home', playerId: 'p1', stat: 'steals' })
    expect(store.getState().home.players[0].steals).toBe(1)
    // Per-player stats are now undoable (scoped undo restores just that player)
    expect(store.canUndo()).toBe(true)
    store.dispatch({ type: 'UNDO' })
    expect(store.getState().home.players[0].steals).toBe(0)
  })

  it('ADD_FOUL is undoable (team foul called by mistake)', () => {
    const store = createGameStore(fresh())
    store.dispatch({ type: 'ADD_FOUL', team: 'home' })
    expect(store.getState().home.fouls).toBe(1)
    expect(store.canUndo()).toBe(true)
    store.dispatch({ type: 'UNDO' })
    expect(store.getState().home.fouls).toBe(0)
  })
})

describe('UNDO_TIMEOUT', () => {
  it('gives the timeout back, lowers the used count and ends its countdown', () => {
    let s = DEFAULT_GAME_STATE()
    const max = s.gameConfig.fullTimeoutsPerTeam
    s = gameReducer(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    s = gameReducer(s, { type: 'START_TIMEOUT', team: 'home' })
    expect(s.home.timeouts.fullRemaining).toBe(max - 1)
    expect(s.home.timeouts.firstHalfUsed).toBe(1)
    s = gameReducer(s, { type: 'UNDO_TIMEOUT', team: 'home' })
    expect(s.home.timeouts.fullRemaining).toBe(max)
    expect(s.home.timeouts.firstHalfUsed).toBe(0)
    expect(s.timeout).toBeNull()
    expect(s.events.at(-1)?.type).toBe('TIMEOUT_UNDO')
  })
  it('does nothing when no timeout was used', () => {
    const s = DEFAULT_GAME_STATE()
    expect(gameReducer(s, { type: 'UNDO_TIMEOUT', team: 'away' })).toBe(s)
  })
  it("keeps the other team's countdown running", () => {
    let s = DEFAULT_GAME_STATE()
    s = gameReducer(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    s = gameReducer(s, { type: 'USE_TIMEOUT', team: 'away', kind: 'full' })
    s = gameReducer(s, { type: 'START_TIMEOUT', team: 'away' })
    s = gameReducer(s, { type: 'UNDO_TIMEOUT', team: 'home' })
    expect(s.timeout?.team).toBe('away')
  })
})

// ---------------------------------------------------------------------------
// Player fouls carry across periods; only TEAM fouls reset
// ---------------------------------------------------------------------------
describe('ADVANCE_PERIOD keeps player fouls', () => {
  it('resets team fouls but keeps personal fouls and foul-outs', () => {
    let s = freshWithPlayer({ fouls: 4 })
    s = gameReducer(s, { type: 'ADD_PLAYER_FOUL', team: 'home', playerId: 'p1' })
    expect(s.home.players[0].fouledOut).toBe(true)
    s = gameReducer(s, { type: 'ADVANCE_PERIOD' })
    expect(s.home.fouls).toBe(0)
    expect(s.home.players[0].fouls).toBe(5)
    expect(s.home.players[0].fouledOut).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Technical / unsportsmanlike fouls (FIBA disqualification)
// ---------------------------------------------------------------------------
describe('ADD_PLAYER_FOUL kinds', () => {
  it('a technical counts as a personal and a team foul', () => {
    const s = gameReducer(freshWithPlayer(), { type: 'ADD_PLAYER_FOUL', team: 'home', playerId: 'p1', kind: 'technical' })
    expect(s.home.players[0].fouls).toBe(1)
    expect(s.home.fouls).toBe(1)
    expect(s.home.players[0].foulKinds).toEqual(['technical'])
    expect(s.home.players[0].fouledOut).toBe(false)
  })

  it.each([
    ['technical', 'technical'],
    ['unsportsmanlike', 'unsportsmanlike'],
    ['technical', 'unsportsmanlike'],
  ] as const)('%s + %s disqualifies the player', (a, b) => {
    let s = gameReducer(freshWithPlayer(), { type: 'ADD_PLAYER_FOUL', team: 'home', playerId: 'p1', kind: a })
    s = gameReducer(s, { type: 'ADD_PLAYER_FOUL', team: 'home', playerId: 'p1', kind: b })
    const p = s.home.players[0]
    expect(p.disqualified).toBe(true)
    expect(p.fouledOut).toBe(true)
    expect(p.active).toBe(false)
    expect(s.events.some(e => e.type === 'PLAYER_FOUL_OUT' && e.description.includes('DISQUALIFIED'))).toBe(true)
  })

  it('−FOUL removes the last foul and lifts the disqualification', () => {
    let s = gameReducer(freshWithPlayer(), { type: 'ADD_PLAYER_FOUL', team: 'home', playerId: 'p1', kind: 'technical' })
    s = gameReducer(s, { type: 'ADD_PLAYER_FOUL', team: 'home', playerId: 'p1', kind: 'technical' })
    s = gameReducer(s, { type: 'SUBTRACT_PLAYER_FOUL', team: 'home', playerId: 'p1' })
    const p = s.home.players[0]
    expect(p.fouls).toBe(1)
    expect(p.foulKinds).toEqual(['technical'])
    expect(p.disqualified).toBe(false)
    expect(p.fouledOut).toBe(false)
  })

  it('older players without foulKinds count earlier fouls as personal', () => {
    const s = gameReducer(freshWithPlayer({ fouls: 2 }), { type: 'ADD_PLAYER_FOUL', team: 'home', playerId: 'p1', kind: 'technical' })
    expect(s.home.players[0].foulKinds).toEqual(['personal', 'personal', 'technical'])
    expect(s.home.players[0].disqualified).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Volleyball sets: winner by points IN the set, not the match total
// ---------------------------------------------------------------------------
describe('ADVANCE_SET', () => {
  function vbWithPlayers(): GameState {
    let s = gameReducer(fresh(), { type: 'NEW_VOLLEYBALL_GAME', clearTeams: false })
    const mk = (id: string) => ({
      id, number: '1', name: id, fouls: 0, points: 0, rebounds: 0, assists: 0, active: true, fouledOut: false,
      steals: 0, blocks: 0, fga: 0, fgm: 0, minutesPlayed: 0, substitutions: [], photoPath: null,
    })
    s = gameReducer(s, { type: 'ADD_PLAYER', team: 'home', player: mk('h1') })
    s = gameReducer(s, { type: 'ADD_PLAYER', team: 'away', player: mk('a1') })
    return s
  }
  function playSet(s: GameState, home: number, away: number): GameState {
    for (let i = 0; i < home; i++) s = gameReducer(s, { type: 'ADD_PLAYER_POINTS', team: 'home', playerId: 'h1', points: 1 })
    for (let i = 0; i < away; i++) s = gameReducer(s, { type: 'ADD_PLAYER_POINTS', team: 'away', playerId: 'a1', points: 1 })
    return gameReducer(s, { type: 'ADVANCE_SET' })
  }

  it('gives the set to the team that won it even when behind on total points', () => {
    let s = playSet(vbWithPlayers(), 25, 10) // home leads the match total 25-10
    s = playSet(s, 23, 25)                   // away wins set 2; totals would be home 48 - away 35
    expect(s.volleyball!.setsWon).toEqual({ home: 1, away: 1 })
    expect(s.volleyball!.setScores).toEqual([
      { set: 1, homeScore: 25, awayScore: 10 },
      { set: 2, homeScore: 23, awayScore: 25 },
    ])
  })

  it('starts each set at 0-0 on the scoreboard', () => {
    const s = playSet(vbWithPlayers(), 25, 20)
    expect(s.home.score).toBe(0)
    expect(s.away.score).toBe(0)
    expect(s.volleyball!.currentSet).toBe(2)
  })

  it('ends the match at 3 sets and keeps the final set score on screen', () => {
    let s = vbWithPlayers()
    s = playSet(s, 25, 20)
    s = playSet(s, 25, 20)
    s = playSet(s, 25, 23)
    expect(s.gamePhase).toBe('post-game')
    expect(s.volleyball!.setsWon).toEqual({ home: 3, away: 0 })
    expect(s.volleyball!.currentSet).toBe(3)
    expect(s.home.score).toBe(25)
    // a further NEXT SET does nothing once the match is decided
    expect(gameReducer(s, { type: 'ADVANCE_SET' })).toBe(s)
  })

  it('counts the 5th set for its winner', () => {
    let s = vbWithPlayers()
    s = playSet(s, 25, 20)
    s = playSet(s, 20, 25)
    s = playSet(s, 25, 20)
    s = playSet(s, 20, 25)
    s = playSet(s, 13, 15)
    expect(s.volleyball!.setsWon).toEqual({ home: 2, away: 3 })
    expect(s.gamePhase).toBe('post-game')
  })
})

describe('volleyballSetWinner (25 / 15, win by 2)', () => {
  it.each([
    [{ home: 25, away: 23 }, 1, 'home'],
    [{ home: 25, away: 24 }, 1, null],
    [{ home: 26, away: 28 }, 2, 'away'],
    [{ home: 15, away: 13 }, 5, 'home'],
    [{ home: 15, away: 13 }, 4, null],
    [{ home: 24, away: 10 }, 1, null],
  ] as const)('%o in set %i → %s', (pts, set, want) => {
    expect(volleyballSetWinner(pts, set)).toBe(want)
  })
})
