import { describe, it, expect } from 'vitest'
import { gameReducer, createGameStore } from '../gameStore'
import { DEFAULT_GAME_STATE } from '../../shared/types'
import type { GameState, CommandType, Player } from '../../shared/types'

const base = (): GameState => DEFAULT_GAME_STATE()
const run = (s: GameState, ...cmds: CommandType[]): GameState => cmds.reduce(gameReducer, s)
const withPeriod = (s: GameState, current: number, ms = 600_000, ot = false, otn = 0): GameState => ({
  ...s,
  period: { ...s.period, current, isOvertime: ot, overtimeNumber: otn },
  gameClock: { ...s.gameClock, displayMs: ms },
})
const pid = (s: GameState, t: 'home' | 'away' = 'home') => s[t].players[0].id

describe('1. scoped undo', () => {
  it('undoing a score leaves clocks, timeouts, possession alone', () => {
    const store = createGameStore()
    store.dispatch({ type: 'ADD_SCORE', team: 'home', points: 2 })
    store.dispatch({ type: 'START_GAME_CLOCK' })
    store.dispatch({ type: 'CLOCK_TICK', deltaMs: 5000 })
    store.dispatch({ type: 'USE_TIMEOUT', team: 'away', kind: 'full' })
    store.dispatch({ type: 'SET_POSSESSION', team: 'away' })
    const before = store.getState()
    // undo order: possession, timeout, then score -> pop two first
    store.dispatch({ type: 'UNDO' }); store.dispatch({ type: 'UNDO' })
    store.dispatch({ type: 'UNDO' })
    const s = store.getState()
    expect(s.home.score).toBe(0)
    expect(s.gameClock.displayMs).toBe(before.gameClock.displayMs)
    expect(s.events.at(-1)?.type).toBe('UNDO')
    expect(s.gameClock.running).toBe(false)
  })
  it('undo of a foul/player stat only reverts that slice', () => {
    const store = createGameStore()
    const id = pid(store.getState())
    store.dispatch({ type: 'ADD_PLAYER_FOUL', team: 'home', playerId: id })
    store.dispatch({ type: 'ADD_SCORE', team: 'home', points: 3 })
    store.dispatch({ type: 'ADD_PLAYER_REBOUND', team: 'home', playerId: id })
    store.dispatch({ type: 'UNDO' }) // rebound
    expect(store.getState().home.players[0].rebounds).toBe(0)
    expect(store.getState().home.score).toBe(3)
    expect(store.getState().home.players[0].fouls).toBe(1)
  })
  it('undo of a timeout restores that team timeouts only', () => {
    const store = createGameStore()
    store.dispatch({ type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    store.dispatch({ type: 'ADD_SCORE', team: 'away', points: 2 })
    store.dispatch({ type: 'ADD_SCORE', team: 'away', points: 1 })
    store.dispatch({ type: 'UNDO' }); store.dispatch({ type: 'UNDO' }); store.dispatch({ type: 'UNDO' })
    const s = store.getState()
    expect(s.home.timeouts.fullRemaining).toBe(base().home.timeouts.fullRemaining)
    expect(s.home.timeouts.firstHalfUsed).toBe(0)
  })
  it('ADVANCE_PERIOD undo restores period/clocks stopped, keeps later score', () => {
    const store = createGameStore()
    store.dispatch({ type: 'ADD_FOUL', team: 'home' })
    store.dispatch({ type: 'ADVANCE_PERIOD' })
    store.dispatch({ type: 'ADD_SCORE', team: 'home', points: 2 })
    store.dispatch({ type: 'START_GAME_CLOCK' })
    const adv = store.getState()
    expect(adv.period.current).toBe(2)
    // ADD_SCORE is on top; undo it and period in sequence
    store.dispatch({ type: 'UNDO' }) // score
    store.dispatch({ type: 'UNDO' }) // period
    const s = store.getState()
    expect(s.period.current).toBe(1)
    expect(s.home.fouls).toBe(1)
    expect(s.gameClock.running).toBe(false)
    expect(s.shotClock.running).toBe(false)
  })
  it('ADVANCE_PERIOD undo keeps a later edit made on top of it', () => {
    const store = createGameStore()
    store.dispatch({ type: 'ADVANCE_PERIOD' })
    store.dispatch({ type: 'SET_TEAM_CONFIG', team: 'home', config: { name: 'ZZZ' } })
    // undo stack top is ADVANCE_PERIOD (config edit not undoable)
    store.dispatch({ type: 'UNDO' })
    expect(store.getState().home.config.name).toBe('ZZZ')
    expect(store.getState().period.current).toBe(1)
  })
})

describe('2. NEW_GAME / LOAD_PRESET clear undo', () => {
  it('cannot undo into a previous game', () => {
    const store = createGameStore()
    store.dispatch({ type: 'ADD_SCORE', team: 'home', points: 3 })
    store.dispatch({ type: 'NEW_GAME', clearTeams: false })
    expect(store.canUndo()).toBe(false)
    store.dispatch({ type: 'ADD_SCORE', team: 'home', points: 2 })
    store.dispatch({ type: 'LOAD_PRESET', preset: store.getState().gameConfig })
    expect(store.canUndo()).toBe(false)
  })
})

describe('3/4/8. overtime & period advance', () => {
  it('resets overtimeUsed and gives 1 timeout at every OT start', () => {
    let s = withPeriod(base(), 4)
    s = run(s, { type: 'ADVANCE_PERIOD' })
    expect(s.period.overtimeNumber).toBe(1)
    s = run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    expect(s.home.timeouts.overtimeUsed).toBe(1)
    s = run(s, { type: 'ADVANCE_PERIOD' })
    expect(s.period.overtimeNumber).toBe(2)
    expect(s.home.timeouts.overtimeUsed).toBe(0)
    expect(s.home.timeouts.fullRemaining).toBe(1)
    s = run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    expect(s.home.timeouts.fullRemaining).toBe(0)
  })
  it('team fouls carry from Q4 into OT, but clear between regulation periods', () => {
    let s = run(withPeriod(base(), 1), { type: 'ADD_FOUL', team: 'home' }, { type: 'ADVANCE_PERIOD' })
    expect(s.home.fouls).toBe(0)
    s = run(withPeriod(base(), 4), { type: 'ADD_FOUL', team: 'home' }, { type: 'ADD_FOUL', team: 'home' }, { type: 'ADVANCE_PERIOD' })
    expect(s.period.isOvertime).toBe(true)
    expect(s.home.fouls).toBe(2)
    s = run(s, { type: 'ADD_FOUL', team: 'home' }, { type: 'ADVANCE_PERIOD' })
    expect(s.home.fouls).toBe(3)
  })
  it('ADVANCE_PERIOD stops the shot clock', () => {
    let s = base()
    s = { ...s, shotClock: { ...s.shotClock, running: true }, gameClock: { ...s.gameClock, running: true } }
    s = run(s, { type: 'ADVANCE_PERIOD' })
    expect(s.shotClock.running).toBe(false)
    expect(s.gameClock.running).toBe(false)
  })
})

describe('5. timeouts', () => {
  it('last-2-minute cap counts only timeouts inside the last 2 minutes', () => {
    let s = withPeriod(base(), 4, 600_000)
    s = run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' }, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    s = withPeriod(s, 4, 100_000)
    s = run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    expect(s.home.timeouts.secondHalfUsed).toBe(3)
    expect(s.home.timeouts.lastTwoMinUsed).toBe(1)
  })
  it('blocks a third timeout inside the last 2 minutes', () => {
    let s = withPeriod(base(), 4, 100_000)
    s = { ...s, home: { ...s.home, timeouts: { ...s.home.timeouts, fullRemaining: 3 } } }
    s = run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' }, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    const blocked = run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    expect(blocked).toBe(s)
  })
  it('refuses when nothing remains', () => {
    let s = base()
    s = { ...s, home: { ...s.home, timeouts: { ...s.home.timeouts, fullRemaining: 0, twentyRemaining: 0 } } }
    expect(run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })).toBe(s)
    expect(run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'twenty' })).toBe(s)
  })
  it('2-period presets use halves', () => {
    let s = base()
    s = { ...s, gameConfig: { ...s.gameConfig, periodCount: 2 } }
    s = run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    expect(s.home.timeouts.firstHalfUsed).toBe(1)
    s = run(s, { type: 'ADVANCE_PERIOD' })
    expect(s.period.current).toBe(2)
    expect(s.home.timeouts.secondHalfUsed).toBe(0)
    expect(s.home.timeouts.fullRemaining).toBe(3)
    s = run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    expect(s.home.timeouts.secondHalfUsed).toBe(1)
    expect(s.home.timeouts.firstHalfUsed).toBe(1)
  })
  it('RESTORE_TIMEOUT decrements the used counter so the timeout can be reused', () => {
    let s = base()
    s = run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' }, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    expect(s.home.timeouts.firstHalfUsed).toBe(2)
    s = run(s, { type: 'RESTORE_TIMEOUT', team: 'home', kind: 'full' })
    expect(s.home.timeouts.firstHalfUsed).toBe(1)
    s = run(s, { type: 'USE_TIMEOUT', team: 'home', kind: 'full' })
    expect(s.home.timeouts.firstHalfUsed).toBe(2)
  })
})

describe('6. player foul vs team foul', () => {
  it('SUBTRACT_PLAYER_FOUL on a player with 0 fouls does not change team fouls', () => {
    let s = run(base(), { type: 'ADD_FOUL', team: 'home' })
    const s2 = run(s, { type: 'SUBTRACT_PLAYER_FOUL', team: 'home', playerId: pid(s) })
    expect(s2.home.fouls).toBe(1)
    const s3 = run(s, { type: 'SUBTRACT_PLAYER_FOUL', team: 'home', playerId: 'nope' })
    expect(s3.home.fouls).toBe(1)
  })
  it('ADD_PLAYER_FOUL with an unknown player adds no team foul', () => {
    const s = run(base(), { type: 'ADD_PLAYER_FOUL', team: 'home', playerId: 'nope' })
    expect(s.home.fouls).toBe(0)
  })
})

describe('7. SWITCH_SIDES', () => {
  it('possession, arrow, timeout team and snapshots follow their team', () => {
    let s = base()
    s = run(s, { type: 'SET_TEAM_CONFIG', team: 'home', config: { name: 'AAA' } }, { type: 'SET_POSSESSION', team: 'home' })
    s = run(s, { type: 'SET_POSSESSION_ARROW', team: 'home' }, { type: 'START_TIMEOUT', team: 'home' }, { type: 'CAPTURE_PERIOD_SNAPSHOT' })
    s = run(s, { type: 'SWITCH_SIDES' })
    expect(s.away.config.name).toBe('AAA')
    expect(s.possession).toBe('away')
    expect(s.possessionArrow).toBe('away')
    expect(s.timeout?.team).toBe('away')
    expect(s.periodSnapshots.find(p => p.teamId === 'away')).toBeTruthy()
    const back = run(s, { type: 'SWITCH_SIDES' })
    expect(back.possession).toBe('home')
    expect(back.home.config.name).toBe('AAA')
  })
  it('null possession stays null', () => {
    expect(run(base(), { type: 'SWITCH_SIDES' }).possession).toBeNull()
  })
})

describe('9. validation', () => {
  it('rejects invalid team / points / stat', () => {
    const s = base()
    expect(run(s, { type: 'ADD_SCORE', team: 'x' as never, points: 2 })).toBe(s)
    expect(run(s, { type: 'ADD_SCORE', team: 'home', points: 99 as never })).toBe(s)
    expect(run(s, { type: 'ADD_SCORE', team: 'home', points: 1.5 as never })).toBe(s)
    expect(run(s, { type: 'ADD_PLAYER_POINTS', team: 'home', playerId: pid(s), points: 0 as never })).toBe(s)
    expect(run(s, { type: 'ADD_PLAYER_STAT', team: 'home', playerId: pid(s), stat: 'id' as never })).toBe(s)
    expect(run(s, { type: 'UPDATE_PLAYER_STAT', team: 'home', playerId: pid(s), stat: 'name', delta: 1 })).toBe(s)
    expect(run(s, { type: 'UPDATE_PLAYER_STAT', team: 'home', playerId: pid(s), stat: 'rebounds', delta: 1.5 })).toBe(s)
    expect(run(s, { type: 'ADD_SCORE', team: 'home', points: 3 }).home.score).toBe(3)
  })
  it('ADD_PLAYER rejects duplicates and coerces fields', () => {
    const s = base()
    const dup = { ...s.home.players[0] } as Player
    expect(run(s, { type: 'ADD_PLAYER', team: 'home', player: dup })).toBe(s)
    const raw = { id: 'new1', number: 7, name: 'Bob', points: -4 } as unknown as Player
    const s2 = run(s, { type: 'ADD_PLAYER', team: 'home', player: raw })
    const added = s2.home.players.find(p => p.id === 'new1')!
    expect(added.number).toBe('7')
    expect(added.points).toBe(0)
    expect(added.active).toBe(true)
    expect(added.substitutions).toEqual([])
  })
  it('UPDATE_PLAYER_STAT cannot touch fouls; ADD_PLAYER_STAT fouls routes through foul logic', () => {
    let s = run(base(), { type: 'ADD_PLAYER_FOUL', team: 'home', playerId: pid(base()), kind: 'technical' })
    const id = s.home.players[0].id
    expect(run(s, { type: 'UPDATE_PLAYER_STAT', team: 'home', playerId: id, stat: 'fouls', delta: -1 })).toBe(s)
    s = run(s, { type: 'ADD_PLAYER_STAT', team: 'home', playerId: id, stat: 'fouls' })
    expect(s.home.players[0].foulKinds).toHaveLength(2)
    expect(s.home.fouls).toBe(2)
  })
})
