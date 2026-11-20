/**
 * GameStore — pure reducer + undo stack + event log.
 *
 * CLOCK_TICK commands do NOT enter the undo stack.
 * All other undoable actions push the previous state.
 */

import type {
  GameState, CommandType, TeamState, ClockState,
  ShotClockState, PeriodState, Player, GameEvent, SubstitutionEntry, FoulKind,
} from '../shared/types';
import { DEFAULT_GAME_STATE, isDisqualifiedBySpecialFouls } from '../shared/types';

const UNDO_LIMIT = 50;

// ---------------------------------------------------------------------------
// ID helper (no uuid dep)
// ---------------------------------------------------------------------------
function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------------------
// Event builder
// ---------------------------------------------------------------------------
const other = (t: 'home' | 'away'): 'home' | 'away' => (t === 'home' ? 'away' : 'home');

/** Shot clock was turned off by the auto rule → turn it back on and re-arm the rule */
function restoreAutoShotClock(state: GameState): GameState {
  if (!state.shotClockAuto) return state;
  return {
    ...state,
    shotClockAuto: null,
    shotClock: state.shotClockAuto === 'off' ? { ...state.shotClock, enabled: true } : state.shotClock,
  };
}

function makeEvent(
  state: GameState,
  type: GameEvent['type'],
  opts: Partial<Omit<GameEvent, 'id' | 'timestamp' | 'clockMs' | 'period' | 'type'>> & { description: string }
): GameEvent {
  return {
    id: uid(),
    timestamp: new Date().toISOString(),
    clockMs: state.gameClock.displayMs,
    period: state.period.current,
    type,
    ...opts,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function tickClock(clock: ClockState, delta: number): ClockState {
  if (!clock.running) return clock;
  const next = Math.max(0, clock.displayMs - delta);
  return { ...clock, displayMs: next, running: next > 0 };
}

function tickShotClock(clock: ShotClockState, delta: number): ShotClockState {
  if (!clock.running) return clock;
  const next = clock.displayMs - delta;
  if (next <= 0) {
    // Shot clock expired — stop it at 0 (violation will be handled in CLOCK_TICK)
    return { ...clock, displayMs: 0, running: false };
  }
  return { ...clock, displayMs: next };
}

function resetGameClock(clock: ClockState): ClockState {
  return { ...clock, running: false, displayMs: clock.configuredDurationMs };
}

export function resetShotClock(clock: ShotClockState): ShotClockState {
  return { ...clock, running: false, displayMs: clock.configuredDurationSeconds * 1000 };
}

/**
 * New period: TEAM fouls (bonus count) start over. Player personal fouls, foul-outs and
 * disqualifications carry through the whole game, overtime included (FIBA & NBA).
 */
function clearFouls(team: TeamState): TeamState {
  return { ...team, fouls: 0 };
}

// ---------------------------------------------------------------------------
// Pure Reducer
// ---------------------------------------------------------------------------
export function gameReducer(state: GameState, command: CommandType): GameState {
  switch (command.type) {

    // ── SCORE ──
    case 'ADD_SCORE': {
      const t = command.team;
      const ev = makeEvent(state, 'SCORE', {
        team: t, points: command.points,
        description: `${state[t].config.name} +${command.points}`,
      });
      return {
        ...state,
        [t]: { ...state[t], score: state[t].score + command.points },
        events: [...state.events, ev],
      };
    }
    case 'SUBTRACT_SCORE': {
      const t = command.team;
      const ts = state[t];
      // Selected player who actually has points → take the point off them too,
      // so player points keep adding up to the team score.
      const target = command.playerId ? ts.players.find(p => p.id === command.playerId) : undefined;
      const players = target && target.points > 0
        ? ts.players.map((p): Player => (p.id === target.id ? { ...p, points: p.points - 1 } : p))
        : ts.players;
      return {
        ...state,
        [t]: { ...ts, players, score: Math.max(0, ts.score - 1) },
      };
    }

    // ── GAME CLOCK ──
    case 'START_GAME_CLOCK': {
      // If displayMs is 0, initialize to configured duration or 10 mins (600,000 ms) so Start works
      const startMs = state.gameClock.displayMs > 0
        ? state.gameClock.displayMs
        : (state.gameClock.configuredDurationMs > 0 ? state.gameClock.configuredDurationMs : 600000);
      const shotClockReset = state.shotClock.displayMs === 0
        ? { ...state.shotClock, displayMs: state.shotClock.configuredDurationSeconds * 1000, running: true }
        : { ...state.shotClock, running: true };
      const newState = {
        ...state,
        gameClock: { ...state.gameClock, displayMs: startMs, running: true },
        shotClock: shotClockReset,
      };
      if (state.gamePhase === 'pre-game') {
        const ev = makeEvent(newState, 'GAME_START', { description: 'Game started' });
        return { ...newState, gamePhase: 'in-game', events: [...state.events, ev] };
      }
      return newState;
    }
    case 'STOP_GAME_CLOCK':
      // Pause game clock — DO NOT reset shot clock (keep current countdown)
      return {
        ...state,
        gameClock: { ...state.gameClock, running: false },
        shotClock: { ...state.shotClock, running: false },
      };
    case 'RESET_GAME_CLOCK':
      return { ...restoreAutoShotClock(state), gameClock: resetGameClock(state.gameClock) };
    case 'SET_GAME_CLOCK': {
      const { seconds } = command;
      if (!Number.isInteger(seconds) || seconds < 0 || seconds > 3600) return state;
      return { ...restoreAutoShotClock(state), gameClock: { ...state.gameClock, displayMs: seconds * 1000 } };
    }

    // ── SHOT CLOCK ──
    case 'START_SHOT_CLOCK':
      return { ...state, shotClock: { ...state.shotClock, running: true } };
    case 'STOP_SHOT_CLOCK':
      return { ...state, shotClock: { ...state.shotClock, running: false } };
    case 'RESET_SHOT_CLOCK':
      // Reset to configured duration — keep running if game clock is running (continuous play)
      return {
        ...state,
        shotClock: {
          ...state.shotClock,
          displayMs: state.shotClock.configuredDurationSeconds * 1000,
          running: state.gameClock.running,
        },
      };
    case 'SET_SHOT_CLOCK_ENABLED':
      return {
        ...state,
        shotClock: { ...state.shotClock, enabled: command.enabled, running: false },
        shotClockAuto: command.enabled && state.shotClockAuto === 'off' ? 'dismissed' : state.shotClockAuto ?? null,
      };
    case 'SET_SHOT_CLOCK_DURATION':
      // Change the configured duration and reset display — keep running state
      return {
        ...state,
        shotClock: {
          ...state.shotClock,
          configuredDurationSeconds: command.seconds,
          displayMs: command.seconds * 1000,
          // Keep the current running state: a 24/14 reset during live play
          // (steal, rebound) must not stop the shot clock.
          running: state.shotClock.running,
        },
        gameConfig: {
          ...state.gameConfig,
          shotClockDurationSeconds: command.seconds,
        },
      };

    // ── CLOCK TICK (no undo) ──
    case 'CLOCK_TICK': {
      const { deltaMs } = command;
      const newGameClock = tickClock(state.gameClock, deltaMs);
      const newShotClock = tickShotClock(state.shotClock, deltaMs);

      // 1. Period end: game clock just expired (00:00) → stop both game clock & shot clock
      if (state.gameClock.running && !newGameClock.running && newGameClock.displayMs === 0) {
        // Record the end-of-period score right away (covers the final quarter / OT too).
        // ADVANCE_PERIOD re-captures later, overwriting this with any late changes (e.g. free throws).
        return gameReducer({
          ...state,
          gameClock: newGameClock,
          shotClock: { ...newShotClock, running: false },
        }, { type: 'CAPTURE_PERIOD_SNAPSHOT' });
      }

      // 2. Shot clock violation: shot clock just expired → stop game clock (dead ball)
      if (state.shotClock.running && !newShotClock.running && newShotClock.displayMs === 0) {
        return {
          ...state,
          gameClock: { ...newGameClock, running: false },
          shotClock: newShotClock,  // stays at 0, running: false
        };
      }

      // 3. Game clock has less time left than the shot clock → shot clock is not needed
      //    (FIBA/NBA rule). Turned off once; the operator may turn it back on ('dismissed').
      if (
        state.gameConfig.autoShotClockOff !== false && !state.shotClockAuto &&
        state.sport !== 'volleyball' && newShotClock.enabled !== false &&
        newGameClock.running && newGameClock.displayMs > 0 &&
        newGameClock.displayMs < newShotClock.displayMs
      ) {
        return {
          ...state,
          gameClock: newGameClock,
          shotClock: { ...newShotClock, enabled: false, running: false },
          shotClockAuto: 'off',
        };
      }

      return {
        ...state,
        gameClock: newGameClock,
        shotClock: newShotClock,
      };
    }

    // ── FOULS (team-level) ──
    case 'ADD_FOUL': {
      const t = command.team;
      const ev = makeEvent(state, 'FOUL', {
        team: t,
        description: `${state[t].config.name} team foul #${state[t].fouls + 1}`,
      });
      return {
        ...state,
        [t]: { ...state[t], fouls: state[t].fouls + 1 },
        events: [...state.events, ev],
      };
    }
    case 'SUBTRACT_FOUL': {
      const t = command.team;
      return {
        ...state,
        [t]: { ...state[t], fouls: Math.max(0, state[t].fouls - 1) },
      };
    }

    // ── TIMEOUTS ──
    case 'USE_TIMEOUT': {
      const { team, kind } = command;
      const ts = state[team];
      const { period, gameClock } = state;

      // ── Custom timeout rules ──
      const isOT = period.isOvertime;
      const isFirstHalf = !isOT && period.current <= 2;
      const isSecondHalf = !isOT && period.current >= 3;
      const isLast2MinQ4 = period.current === 4 && !isOT && gameClock.displayMs <= 120_000;

      // Determine max allowed for current phase
      const firstHalfMax = 2;
      const secondHalfMax = 3;
      const otMax = 1;
      const last2MinMax = 2; // max 2 timeouts in last 2 min of Q4

      const { firstHalfUsed, secondHalfUsed, overtimeUsed } = ts.timeouts;

      // Check if timeout is allowed
      if (kind === 'full') {
        if (isFirstHalf && firstHalfUsed >= firstHalfMax) return state; // blocked
        if (isSecondHalf && secondHalfUsed >= secondHalfMax) return state; // blocked
        if (isOT && overtimeUsed >= otMax) return state; // blocked
        if (isLast2MinQ4 && secondHalfUsed >= last2MinMax) return state; // last 2 min restriction
      }

      const field = kind === 'full' ? 'fullRemaining' : 'twentyRemaining';
      const max = kind === 'full' ? state.gameConfig.fullTimeoutsPerTeam : state.gameConfig.twentySecTimeoutsPerTeam;
      const next = clamp(ts.timeouts[field] - 1, 0, max);

      const newTimeouts: typeof ts.timeouts = {
        ...ts.timeouts,
        [field]: next,
        firstHalfUsed: isFirstHalf && kind === 'full' ? firstHalfUsed + 1 : firstHalfUsed,
        secondHalfUsed: isSecondHalf && kind === 'full' ? secondHalfUsed + 1 : secondHalfUsed,
        overtimeUsed: isOT && kind === 'full' ? overtimeUsed + 1 : overtimeUsed,
      };

      const ev = makeEvent(state, 'TIMEOUT', {
        team,
        description: `${ts.config.name} timeout — ${next} left`,
      });
      return {
        ...state,
        [team]: { ...ts, timeouts: newTimeouts },
        events: [...state.events, ev],
      };
    }
    case 'RESTORE_TIMEOUT': {
      const { team, kind } = command;
      const ts = state[team];
      const max = kind === 'full' ? state.gameConfig.fullTimeoutsPerTeam : state.gameConfig.twentySecTimeoutsPerTeam;
      const field = kind === 'full' ? 'fullRemaining' : 'twentyRemaining';
      const next = clamp(ts.timeouts[field] + 1, 0, max);
      return {
        ...state,
        [team]: { ...ts, timeouts: { ...ts.timeouts, [field]: next } },
      };
    }

    case 'UNDO_TIMEOUT': {
      const { team } = command;
      const ts = state[team];
      const max = state.gameConfig.fullTimeoutsPerTeam;
      if (ts.timeouts.fullRemaining >= max) return state; // nothing to undo
      const { period } = state;
      const isOT = period.isOvertime;
      const isFirstHalf = !isOT && period.current <= 2;
      const dec = (n: number): number => Math.max(0, n - 1);
      const t = ts.timeouts;
      const timeouts = {
        ...t,
        fullRemaining: clamp(t.fullRemaining + 1, 0, max),
        firstHalfUsed: isFirstHalf ? dec(t.firstHalfUsed) : t.firstHalfUsed,
        secondHalfUsed: !isOT && !isFirstHalf ? dec(t.secondHalfUsed) : t.secondHalfUsed,
        overtimeUsed: isOT ? dec(t.overtimeUsed) : t.overtimeUsed,
      };
      const ev = makeEvent(state, 'TIMEOUT_UNDO', {
        team,
        description: `${ts.config.name} timeout undone — ${timeouts.fullRemaining} left`,
      });
      return {
        ...state,
        [team]: { ...ts, timeouts },
        // the countdown started by that timeout goes away too
        timeout: state.timeout?.team === team && state.timeout.kind !== 'break' ? null : state.timeout,
        events: [...state.events, ev],
      };
    }

    // ── PERIOD ──
    case 'ADVANCE_PERIOD': {
      const { period, gameConfig } = state;
      const gameClock: ClockState = { ...resetGameClock(state.gameClock) };
      let newPeriod: PeriodState;

      if (!period.isOvertime && period.current >= gameConfig.periodCount) {
        newPeriod = { ...period, current: period.current + 1, isOvertime: true, overtimeNumber: 1 };
        gameClock.configuredDurationMs = gameConfig.overtimeDurationMinutes * 60 * 1000;
        gameClock.displayMs = gameClock.configuredDurationMs;
      } else if (period.isOvertime) {
        newPeriod = { ...period, current: period.current + 1, overtimeNumber: period.overtimeNumber + 1 };
        gameClock.configuredDurationMs = gameConfig.overtimeDurationMinutes * 60 * 1000;
        gameClock.displayMs = gameClock.configuredDurationMs;
      } else {
        newPeriod = { ...period, current: period.current + 1 };
        gameClock.configuredDurationMs = gameConfig.periodDurationMinutes * 60 * 1000;
        gameClock.displayMs = gameClock.configuredDurationMs;
      }

      const ev = makeEvent(state, newPeriod.isOvertime && newPeriod.overtimeNumber === 1 ? 'OVERTIME_START' : 'PERIOD_START', {
        description: newPeriod.isOvertime ? `OT${newPeriod.overtimeNumber} starts` : `Q${newPeriod.current} starts`,
      });
      // Auto-capture period snapshot before advancing (Requirement 17)
      const stateBeforeAdvance = { ...state };
      const capturedSnap = gameReducer(stateBeforeAdvance, { type: 'CAPTURE_PERIOD_SNAPSHOT' });
      return {
        ...restoreAutoShotClock(capturedSnap),
        period: newPeriod,
        gameClock,
        home: {
          ...clearFouls(capturedSnap.home),
          timeouts: {
            ...capturedSnap.home.timeouts,
            // Reset per-half counters at Q2→Q3 transition or at OT start
            ...(capturedSnap.period.current === 2 ? { secondHalfUsed: 0 } : {}),
            ...(newPeriod.isOvertime && newPeriod.overtimeNumber === 1 ? { overtimeUsed: 0 } : {}),
            // Refresh remaining based on phase
            fullRemaining: newPeriod.isOvertime
              ? 1
              : capturedSnap.period.current === 2
                ? 3  // entering second half: 3 timeouts available
                : capturedSnap.home.timeouts.fullRemaining,
          },
        },
        away: {
          ...clearFouls(capturedSnap.away),
          timeouts: {
            ...capturedSnap.away.timeouts,
            ...(capturedSnap.period.current === 2 ? { secondHalfUsed: 0 } : {}),
            ...(newPeriod.isOvertime && newPeriod.overtimeNumber === 1 ? { overtimeUsed: 0 } : {}),
            fullRemaining: newPeriod.isOvertime
              ? 1
              : capturedSnap.period.current === 2
                ? 3
                : capturedSnap.away.timeouts.fullRemaining,
          },
        },
        events: [...capturedSnap.events, ev],
      };
    }

    // ── TEAM CONFIG ──
    case 'SET_TEAM_CONFIG': {
      const { team, config } = command;
      return {
        ...state,
        [team]: { ...state[team], config: { ...state[team].config, ...config } },
      };
    }

    // ── POSSESSION ──
    case 'SET_POSSESSION': {
      const ev = makeEvent(state, 'POSSESSION_CHANGE', {
        team: command.team ?? undefined,
        description: command.team ? `Possession → ${state[command.team].config.name}` : 'Possession cleared',
      });
      // Jump ball: the first possession given while the arrow is unset points the arrow
      // at the other team (they get the next held ball).
      const arrow = state.possessionArrow ?? null
      const possessionArrow = arrow === null && command.team ? other(command.team) : arrow
      return { ...state, possession: command.team, possessionArrow, events: [...state.events, ev] };
    }

    case 'SET_POSSESSION_ARROW':
      return { ...state, possessionArrow: command.team };

    case 'USE_ALTERNATING_POSSESSION': {
      const arrow = state.possessionArrow ?? null
      if (!arrow) return state;
      const ev = makeEvent(state, 'POSSESSION_CHANGE', {
        team: arrow,
        description: `Alternating possession → ${state[arrow].config.name}`,
      });
      return { ...state, possession: arrow, possessionArrow: other(arrow), events: [...state.events, ev] };
    }

    // ── PRESET / NEW GAME ──
    case 'LOAD_PRESET': {
      const { preset } = command;
      const durationMs = preset.periodDurationMinutes * 60 * 1000;
      return {
        ...state,
        // keep the optional options (auto shot clock off, break lengths) a preset does not carry
        gameConfig: {
          ...preset,
          autoShotClockOff: preset.autoShotClockOff ?? state.gameConfig.autoShotClockOff,
          halftimeDurationSeconds: preset.halftimeDurationSeconds ?? state.gameConfig.halftimeDurationSeconds,
          quarterBreakDurationSeconds: preset.quarterBreakDurationSeconds ?? state.gameConfig.quarterBreakDurationSeconds,
        },
        gameClock: { displayMs: durationMs, running: false, configuredDurationMs: durationMs },
        shotClock: { ...state.shotClock, displayMs: preset.shotClockDurationSeconds * 1000, running: false, configuredDurationSeconds: preset.shotClockDurationSeconds },
        home: { ...state.home, timeouts: { fullRemaining: preset.fullTimeoutsPerTeam, twentyRemaining: preset.twentySecTimeoutsPerTeam, firstHalfUsed: 0, secondHalfUsed: 0, overtimeUsed: 0 } },
        away: { ...state.away, timeouts: { fullRemaining: preset.fullTimeoutsPerTeam, twentyRemaining: preset.twentySecTimeoutsPerTeam, firstHalfUsed: 0, secondHalfUsed: 0, overtimeUsed: 0 } },
      };
    }

    case 'NEW_GAME': {
      const { clearTeams } = command;
      const cfg = state.gameConfig;
      const dur = cfg.periodDurationMinutes * 60 * 1000;
      const resetTeam = (t: TeamState): TeamState => ({
        config: clearTeams ? { name: t.config.name, color: t.config.color, logoPath: null, playerImagePath: null } : { ...t.config },
        score: 0, fouls: 0, turnovers: 0,
        timeouts: { fullRemaining: cfg.fullTimeoutsPerTeam, twentyRemaining: cfg.twentySecTimeoutsPerTeam, firstHalfUsed: 0, secondHalfUsed: 0, overtimeUsed: 0 },
        players: clearTeams ? [] : t.players.map(p => ({
          ...p,
          fouls: 0, points: 0, rebounds: 0, assists: 0,
          steals: 0, blocks: 0, fga: 0, fgm: 0, fta: 0, ftm: 0,
          fouledOut: false, active: true, foulKinds: undefined, disqualified: false,
        })),
      });
      const ev = makeEvent(state, 'GAME_RESET', { description: 'Game reset' });
      return {
        ...state,
        sport: 'basketball',  // Explicitly set to basketball
        gamePhase: 'in-game',  // Stay on in-game, skip pre-game screen
        home: resetTeam(state.home),
        away: resetTeam(state.away),
        gameClock: { displayMs: dur, running: false, configuredDurationMs: dur },
        shotClock: { displayMs: cfg.shotClockDurationSeconds * 1000, running: false, configuredDurationSeconds: cfg.shotClockDurationSeconds, enabled: true },
        period: { current: 1, format: state.period.format, isOvertime: false, overtimeNumber: 0 },
        possession: null,
        possessionArrow: null,
        shotClockAuto: null,
        timeout: null,
        events: [...state.events, ev],
        periodSnapshots: [],
        volleyball: undefined,  // Clear volleyball state
      };
    }

    // ── VOLUME ──
    case 'SET_VOLUME': {
      const { level } = command;
      if (level < 0 || level > 1) return state;
      return { ...state, volume: level };
    }

    // ── PLAYERS ──
    case 'ADD_PLAYER': {
      const { team, player } = command;
      return { ...state, [team]: { ...state[team], players: [...state[team].players, player] } };
    }
    case 'REMOVE_PLAYER': {
      const { team, playerId } = command;
      return { ...state, [team]: { ...state[team], players: state[team].players.filter(p => p.id !== playerId) } };
    }

    case 'ADD_PLAYER_FOUL': {
      const { team, playerId } = command;
      const kind: FoulKind = command.kind ?? 'personal';
      const ts = state[team];
      const limit = state.gameConfig.foulOutLimit;
      let foulOut = false;
      const players = ts.players.map((p): Player => {
        if (p.id !== playerId) return p;
        const newFouls = p.fouls + 1;
        // Older saves have no foulKinds: treat their earlier fouls as personal
        const prevKinds = p.foulKinds ?? Array<FoulKind>(p.fouls).fill('personal');
        const foulKinds = [...prevKinds, kind];
        const disqualified = isDisqualifiedBySpecialFouls(foulKinds);
        const out = newFouls >= limit || disqualified;
        foulOut = out && !p.fouledOut;
        return { ...p, fouls: newFouls, foulKinds, disqualified, active: out ? false : p.active, fouledOut: out };
      });
      const player = players.find(p => p.id === playerId);
      const kindLabel = kind === 'technical' ? 'technical foul' : kind === 'unsportsmanlike' ? 'unsportsmanlike foul' : 'foul';
      const events = [...state.events];
      events.push(makeEvent(state, 'PLAYER_FOUL', {
        team, playerId,
        playerName: player?.name,
        description: `${player?.name ?? '?'} ${kindLabel} #${player?.fouls ?? '?'}`,
      }));
      if (foulOut && player) {
        events.push(makeEvent(state, 'PLAYER_FOUL_OUT', {
          team, playerId,
          playerName: player.name,
          description: player.disqualified
            ? `⛔ ${player.name} DISQUALIFIED (technical/unsportsmanlike)`
            : `⚠️ ${player.name} FOULED OUT`,
        }));
      }
      return {
        ...state,
        [team]: { ...ts, players, fouls: ts.fouls + 1 },
        events,
      };
    }

    case 'SUBTRACT_PLAYER_FOUL': {
      const { team, playerId } = command;
      const ts = state[team];
      const limit = state.gameConfig.foulOutLimit;
      const players = ts.players.map((p): Player => {
        if (p.id !== playerId) return p;
        const newFouls = Math.max(0, p.fouls - 1);
        // Take back the most recent foul, whatever kind it was
        const foulKinds = p.foulKinds ? p.foulKinds.slice(0, newFouls) : undefined;
        const disqualified = isDisqualifiedBySpecialFouls(foulKinds);
        const out = newFouls >= limit || disqualified;
        return { ...p, fouls: newFouls, foulKinds, disqualified, fouledOut: out, active: !out ? true : p.active };
      });
      return { ...state, [team]: { ...ts, players, fouls: Math.max(0, ts.fouls - 1) } };
    }

    case 'ADD_PLAYER_POINTS': {
      const { team, playerId, points } = command;
      const ts = state[team];
      const players = ts.players.map((p): Player =>
        p.id === playerId ? { ...p, points: p.points + points } : p
      );
      const player = players.find(p => p.id === playerId);
      const ev = makeEvent(state, 'SCORE', {
        team, playerId, points, playerName: player?.name,
        description: `${player?.name ?? '?'} +${points} pts`,
      });
      const volleyball = state.volleyball ? {
        ...state.volleyball,
        pointsCurrentSet: {
          ...state.volleyball.pointsCurrentSet,
          [team]: state.volleyball.pointsCurrentSet[team] + points,
        },
      } : undefined;
      return {
        ...state,
        [team]: { ...ts, players, score: ts.score + points },
        ...(volleyball ? { volleyball } : {}),
        events: [...state.events, ev],
      };
    }

    case 'ADD_PLAYER_REBOUND': {
      const { team, playerId } = command;
      const ts = state[team];
      const players = ts.players.map((p): Player =>
        p.id === playerId ? { ...p, rebounds: p.rebounds + 1 } : p
      );
      const player = players.find(p => p.id === playerId);
      const ev = makeEvent(state, 'REBOUND', {
        team, playerId, playerName: player?.name,
        description: `${player?.name ?? '?'} +REB`,
      });
      return { ...state, [team]: { ...ts, players }, events: [...state.events, ev] };
    }

    case 'ADD_PLAYER_ASSIST': {
      const { team, playerId } = command;
      const ts = state[team];
      const players = ts.players.map((p): Player =>
        p.id === playerId ? { ...p, assists: p.assists + 1 } : p
      );
      const player = players.find(p => p.id === playerId);
      const ev = makeEvent(state, 'ASSIST', {
        team, playerId, playerName: player?.name,
        description: `${player?.name ?? '?'} +AST`,
      });
      return { ...state, [team]: { ...ts, players }, events: [...state.events, ev] };
    }

    case 'UPDATE_PLAYER_NAME': {
      const { team, playerId, name } = command;
      const players = state[team].players.map(p => p.id === playerId ? { ...p, name } : p);
      return { ...state, [team]: { ...state[team], players } };
    }

    case 'UPDATE_PLAYER_NUMBER': {
      const { team, playerId, number } = command;
      const players = state[team].players.map(p => p.id === playerId ? { ...p, number } : p);
      return { ...state, [team]: { ...state[team], players } };
    }

    case 'TOGGLE_PLAYER_ACTIVE': {
      const { team, playerId } = command;
      const ts = state[team];
      const players = ts.players.map((p): Player => {
        if (p.id !== playerId) return p;
        const newActive = !p.active;
        const entry: SubstitutionEntry = {
          clockMs: state.gameClock.displayMs,
          period: state.period.current,
          active: newActive,
        };
        return { ...p, active: newActive, substitutions: [...(p.substitutions || []), entry] };
      });
      const player = players.find(p => p.id === playerId);
      const ev = makeEvent(state, 'SUBSTITUTION', {
        team, playerId, playerName: player?.name,
        description: `${player?.name ?? '?'} ${player?.active ? 'subbed IN' : 'subbed OUT'}`,
      });
      return { ...state, [team]: { ...ts, players }, events: [...state.events, ev] };
    }

    case 'SWITCH_SIDES':
      return { ...state, home: state.away, away: state.home };

    // ── Extended Player Stats (Requirement 13) ──
    case 'CREDIT_PLAYER_POINTS': {
      // Box-score credit only: the main panel already changed the team score.
      const { team, playerId, points, shot } = command;
      const ts = state[team];
      if (!ts.players.some(p => p.id === playerId)) return state;
      const players = ts.players.map((p): Player => {
        if (p.id !== playerId) return p;
        const up = points > 0;
        const next: Player = { ...p, points: Math.max(0, p.points + points) };
        if (shot === 'fg2' || shot === 'fg3') {
          next.fgm = Math.max(0, p.fgm + (up ? 1 : -1));
          next.fga = Math.max(next.fgm, p.fga + (up ? 1 : -1));
        } else if (shot === 'ft') {
          next.ftm = Math.max(0, (p.ftm ?? 0) + (up ? 1 : -1));
          next.fta = Math.max(next.ftm ?? 0, (p.fta ?? 0) + (up ? 1 : -1));
        }
        return next;
      });
      return { ...state, [team]: { ...ts, players } };
    }

    case 'ADD_PLAYER_STAT': {
      const { team, playerId, stat } = command;
      const ts = state[team];
      const players = ts.players.map((p): Player => {
        if (p.id !== playerId) return p;
        if (stat === 'fgm') {
          // FGM increment also atomically increments FGA
          return { ...p, fgm: p.fgm + 1, fga: p.fga + 1 };
        }
        if (stat === 'ftm') {
          // FTM increment also atomically increments FTA
          return { ...p, ftm: (p.ftm ?? 0) + 1, fta: (p.fta ?? 0) + 1 };
        }
        return { ...p, [stat]: ((p[stat as keyof Player] as number) ?? 0) + 1 };
      });
      return { ...state, [team]: { ...ts, players } };
    }

    case 'SUBTRACT_PLAYER_STAT': {
      const { team, playerId, stat } = command;
      const ts = state[team];
      const players = ts.players.map((p): Player => {
        if (p.id !== playerId) return p;
        if (stat === 'fgm') {
          // FGM decrement also decrements FGA, both floored at 0,
          // and ensures FGM never exceeds FGA after decrement.
          const newFgm = Math.max(0, p.fgm - 1);
          const newFga = Math.max(newFgm, Math.max(0, p.fga - 1));
          return { ...p, fgm: newFgm, fga: newFga };
        }
        if (stat === 'ftm') {
          // FTM decrement also decrements FTA, both floored at 0,
          // and ensures FTM never exceeds FTA after decrement.
          const newFtm = Math.max(0, (p.ftm ?? 0) - 1);
          const newFta = Math.max(newFtm, Math.max(0, (p.fta ?? 0) - 1));
          return { ...p, ftm: newFtm, fta: newFta };
        }
        return { ...p, [stat]: Math.max(0, ((p[stat as keyof Player] as number) ?? 0) - 1) };
      });
      return { ...state, [team]: { ...ts, players } };
    }

    // ── UPDATE_PLAYER_STAT: For Stats Control Panel with delta changes ──
    case 'UPDATE_PLAYER_STAT': {
      const { team, playerId, stat, delta } = command;
      const ts = state[team];
      const player = ts.players.find((p) => p.id === playerId);
      if (!player) return state;

      let scoreDelta = 0;
      let foulsDelta = 0;
      let turnoversDelta = 0;

      const players = ts.players.map((p): Player => {
        if (p.id !== playerId) return p;
        
        const currentValue = (p[stat as keyof Player] as number) || 0;
        const newValue = Math.max(0, currentValue + delta);
        
        // Handle Points delta (keep team score in sync)
        if (stat === 'points') {
          scoreDelta = newValue - currentValue;
          return { ...p, points: newValue };
        }

        // Handle Fouls delta (keep team fouls in sync and check foul-out)
        if (stat === 'fouls') {
          foulsDelta = newValue - currentValue;
          const limit = state.gameConfig.foulOutLimit;
          const fouledOut = newValue >= limit;
          return { ...p, fouls: newValue, fouledOut, active: fouledOut ? false : p.active };
        }

        // Handle Turnovers
        if (stat === 'turnovers' || stat === 'to') {
          turnoversDelta = Math.max(0, ((p.turnovers as number) || 0) + delta) - ((p.turnovers as number) || 0);
          return { ...p, turnovers: Math.max(0, ((p.turnovers as number) || 0) + delta) };
        }

        // Handle FGM/FGA auto-increment
        if (stat === 'fgm') {
          if (delta > 0) {
            return { ...p, fgm: newValue, fga: p.fga + delta };
          }
          const adjFgm = Math.max(0, p.fgm + delta);
          const adjFga = Math.max(adjFgm, p.fga + delta);
          return { ...p, fgm: adjFgm, fga: adjFga };
        }
        if (stat === 'fga') {
          return { ...p, fga: newValue };
        }
        
        // Handle FTM/FTA auto-increment
        if (stat === 'ftm') {
          if (delta > 0) {
            return { ...p, ftm: newValue, fta: (p.fta ?? 0) + delta };
          }
          const adjFtm = Math.max(0, (p.ftm ?? 0) + delta);
          const adjFta = Math.max(adjFtm, (p.fta ?? 0) + delta);
          return { ...p, ftm: adjFtm, fta: adjFta };
        }
        if (stat === 'fta') {
          return { ...p, fta: newValue };
        }
        
        // Regular stats
        return { ...p, [stat]: newValue };
      });
      
      const newScore = Math.max(0, ts.score + scoreDelta);
      const newFouls = Math.max(0, ts.fouls + foulsDelta);
      const newTurnovers = Math.max(0, (ts.turnovers ?? 0) + turnoversDelta);

      return { ...state, [team]: { ...ts, players, score: newScore, fouls: newFouls, turnovers: newTurnovers } };
    }

    // ── Team Turnovers (Requirement 14) ──
    case 'ADD_TURNOVER': {
      const t = command.team;
      return {
        ...state,
        [t]: { ...state[t], turnovers: (state[t].turnovers ?? 0) + 1 },
      };
    }
    case 'SUBTRACT_TURNOVER': {
      const t = command.team;
      return {
        ...state,
        [t]: { ...state[t], turnovers: Math.max(0, (state[t].turnovers ?? 0) - 1) },
      };
    }

    // ── Timeout Countdown ──
    case 'START_TIMEOUT': {
      const durationMs = state.gameConfig.timeoutDurationSeconds * 1000;
      return {
        ...state,
        timeout: { team: command.team, remainingMs: durationMs, running: true },
        gameClock: { ...state.gameClock, running: false },
        shotClock: { ...state.shotClock, running: false },
      };
    }

    case 'SET_GAME_OPTIONS': {
      const o = command.options;
      const secs = (n: number | undefined): number | undefined =>
        n === undefined ? undefined : Number.isFinite(n) && n >= 10 && n <= 3600 ? Math.round(n) : undefined;
      const next = { ...state.gameConfig };
      if (typeof o.autoShotClockOff === 'boolean') next.autoShotClockOff = o.autoShotClockOff;
      const h = secs(o.halftimeDurationSeconds); if (h !== undefined) next.halftimeDurationSeconds = h;
      const q = secs(o.quarterBreakDurationSeconds); if (q !== undefined) next.quarterBreakDurationSeconds = q;
      return { ...state, gameConfig: next };
    }

    case 'START_BREAK': {
      const secs = Math.round(command.seconds);
      if (!Number.isFinite(secs) || secs <= 0 || secs > 3600) return state;
      return {
        ...state,
        timeout: { team: 'home', remainingMs: secs * 1000, running: true, kind: 'break', label: command.label.slice(0, 24) || 'BREAK' },
        gameClock: { ...state.gameClock, running: false },
        shotClock: { ...state.shotClock, running: false },
      };
    }

    case 'TIMEOUT_TICK': {
      if (!state.timeout || !state.timeout.running) return state;
      const next = Math.max(0, state.timeout.remainingMs - command.deltaMs);
      return {
        ...state,
        timeout: { ...state.timeout, remainingMs: next, running: next > 0 },
      };
    }

    case 'END_TIMEOUT':
      return { ...state, timeout: null };

    case 'SET_SPONSOR_LOGOS':
      return { ...state, sponsorLogos: command.logos };

    case 'LOAD_LIGA_TEAMS': {
      const { home, away, ligaId, ligaName } = command;
      return {
        ...state,
        ligaId,
        ligaName,
        home: {
          ...state.home,
          config: home.config,
          players: home.players,
          score: 0,
          fouls: 0,
          turnovers: 0,
          timeouts: { fullRemaining: state.gameConfig.fullTimeoutsPerTeam, twentyRemaining: state.gameConfig.twentySecTimeoutsPerTeam, firstHalfUsed: 0, secondHalfUsed: 0, overtimeUsed: 0 },
        },
        away: {
          ...state.away,
          config: away.config,
          players: away.players,
          score: 0,
          fouls: 0,
          turnovers: 0,
          timeouts: { fullRemaining: state.gameConfig.fullTimeoutsPerTeam, twentyRemaining: state.gameConfig.twentySecTimeoutsPerTeam, firstHalfUsed: 0, secondHalfUsed: 0, overtimeUsed: 0 },
        },
      };
    }

    // ── Period Snapshot (Requirement 17) ──
    case 'CAPTURE_PERIOD_SNAPSHOT': {
      const currentPeriod = state.period.current;
      const homeSnap = {
        period: currentPeriod,
        teamId: 'home' as const,
        teamScore: state.home.score,
        playerSnapshots: state.home.players.map(p => ({
          points: p.points,
          rebounds: p.rebounds,
          assists: p.assists,
          steals: p.steals,
          blocks: p.blocks,
          fga: p.fga,
          fgm: p.fgm,
          fta: p.fta,
          ftm: p.ftm,
          fouls: p.fouls,
          active: p.active,
          jerseyNumber: p.number || null,
          photoPath: p.photoPath ?? null,
          minutesPlayed: p.minutesPlayed,
          substitutions: p.substitutions,
        })),
      };
      const awaySnap = {
        period: currentPeriod,
        teamId: 'away' as const,
        teamScore: state.away.score,
        playerSnapshots: state.away.players.map(p => ({
          points: p.points,
          rebounds: p.rebounds,
          assists: p.assists,
          steals: p.steals,
          blocks: p.blocks,
          fga: p.fga,
          fgm: p.fgm,
          fta: p.fta,
          ftm: p.ftm,
          fouls: p.fouls,
          active: p.active,
          jerseyNumber: p.number || null,
          photoPath: p.photoPath ?? null,
          minutesPlayed: p.minutesPlayed,
          substitutions: p.substitutions,
        })),
      };
      const existing = (state.periodSnapshots ?? []).filter(
        s => s.period !== currentPeriod
      );
      return {
        ...state,
        periodSnapshots: [...existing, homeSnap, awaySnap],
      };
    }

    // ── Player Photo (Requirement 16) ──
    case 'ASSIGN_PLAYER_PHOTO': {
      const { team, playerId, photoPath } = command;
      const ts = state[team];
      const players = ts.players.map((p): Player =>
        p.id === playerId ? { ...p, photoPath } : p
      );
      return { ...state, [team]: { ...ts, players } };
    }

    case 'TOGGLE_SHOW_PHOTOS_ON_SCOREBOARD':
      return { ...state, showPhotosOnScoreboard: command.enabled };

    // ── VOLLEYBALL COMMANDS ──
    case 'NEW_VOLLEYBALL_GAME': {
      const { clearTeams } = command;
      const resetTeam = (t: TeamState): TeamState => ({
        config: clearTeams ? { name: t.config.name, color: t.config.color, logoPath: null, playerImagePath: null } : { ...t.config },
        score: 0, fouls: 0, turnovers: 0,
        timeouts: { fullRemaining: 2, twentyRemaining: 0, firstHalfUsed: 0, secondHalfUsed: 0, overtimeUsed: 0 },
        players: clearTeams ? [] : t.players.map(p => ({
          ...p,
          fouls: 0, points: 0, rebounds: 0, assists: 0,
          steals: 0, blocks: 0, fga: 0, fgm: 0, fta: 0, ftm: 0,
          fouledOut: false, active: true, foulKinds: undefined, disqualified: false,
        })),
      });
      const ev = makeEvent(state, 'GAME_START', { description: 'Volleyball game started' });
      return {
        ...state,
        sport: 'volleyball',
        gamePhase: 'in-game',
        home: resetTeam(state.home),
        away: resetTeam(state.away),
        gameClock: { ...state.gameClock, running: false, displayMs: 600000, configuredDurationMs: 600000 },
        shotClock: { ...state.shotClock, enabled: false, running: false },
        period: { current: 1, format: 'quarters', isOvertime: false, overtimeNumber: 0 },
        possession: null,
        events: [...state.events, ev],
        periodSnapshots: [],
        volleyball: {
          currentSet: 1,
          setsWon: { home: 0, away: 0 },
          timeoutsUsed: { home: 0, away: 0 },
          substitutionsUsed: { home: 0, away: 0 },
          servingTeam: null,
          pointsCurrentSet: { home: 0, away: 0 },
        },
      };
    }

    case 'ADD_VB_POINT': {
      const t = command.team;
      if (!state.volleyball) return state;

      const newPointsCurrentSet = {
        ...state.volleyball.pointsCurrentSet,
        [t]: state.volleyball.pointsCurrentSet[t] + 1,
      };

      const ev = makeEvent(state, 'SCORE', {
        team: t,
        points: 1,
        description: `${state[t].config.name} +1`,
      });

      return {
        ...state,
        [t]: { ...state[t], score: state[t].score + 1 },
        volleyball: {
          ...state.volleyball,
          pointsCurrentSet: newPointsCurrentSet,
        },
        events: [...state.events, ev],
      };
    }

    case 'SUBTRACT_VB_POINT': {
      const t = command.team;
      if (!state.volleyball) return state;
      return {
        ...state,
        [t]: { ...state[t], score: Math.max(0, state[t].score - 1) },
        volleyball: {
          ...state.volleyball,
          pointsCurrentSet: {
            ...state.volleyball.pointsCurrentSet,
            [t]: Math.max(0, state.volleyball.pointsCurrentSet[t] - 1),
          },
        },
      };
    }

    case 'ADVANCE_SET': {
      const vb = state.volleyball;
      if (!vb) return state;
      if (state.gamePhase === 'post-game') return state; // match already decided
      // Record the finished set's score (per-set points)
      const finishedSet = vb.currentSet;
      const pts = vb.pointsCurrentSet;
      const setScores = [
        ...(vb.setScores ?? []).filter(s => s.set !== finishedSet),
        { set: finishedSet, homeScore: pts.home, awayScore: pts.away },
      ];
      // The set goes to whoever scored more IN THIS SET (not the running match total).
      // The operator may close a set early (e.g. forfeit), so a plain lead counts too.
      const setWinner: 'home' | 'away' | null = pts.home > pts.away ? 'home' : pts.away > pts.home ? 'away' : null;
      const newSetsWon = setWinner
        ? { ...vb.setsWon, [setWinner]: vb.setsWon[setWinner] + 1 }
        : vb.setsWon;
      const isMatchOver = newSetsWon.home >= 3 || newSetsWon.away >= 3 || finishedSet >= 5;

      if (isMatchOver) {
        // Keep the last set's points on screen next to the final set count
        const ev = makeEvent(state, 'PERIOD_END', {
          description: `Match over — sets ${newSetsWon.home}-${newSetsWon.away}`,
        });
        return {
          ...state,
          gamePhase: 'post-game',
          volleyball: { ...vb, setsWon: newSetsWon, setScores },
          events: [...state.events, ev],
        };
      }

      const ev = makeEvent(state, 'PERIOD_START', {
        description: `Set ${finishedSet + 1} starts`,
      });
      return {
        ...state,
        // Team score on the scoreboard is the current set's points → back to 0-0
        home: { ...state.home, score: 0 },
        away: { ...state.away, score: 0 },
        volleyball: {
          ...vb,
          currentSet: finishedSet + 1,
          setsWon: newSetsWon,
          setScores,
          pointsCurrentSet: { home: 0, away: 0 },
          timeoutsUsed: { home: 0, away: 0 },
          substitutionsUsed: { home: 0, away: 0 },
        },
        events: [...state.events, ev],
      };
    }

    case 'USE_VB_TIMEOUT': {
      const { team } = command;
      if (!state.volleyball) return state;
      if (state.volleyball.timeoutsUsed[team] >= 2) return state; // blocked

      const ev = makeEvent(state, 'TIMEOUT', {
        team,
        description: `${state[team].config.name} timeout (${2 - state.volleyball.timeoutsUsed[team] - 1} left)`,
      });
      return {
        ...state,
        timeout: { team, remainingMs: 30000, running: true },
        volleyball: {
          ...state.volleyball,
          timeoutsUsed: {
            ...state.volleyball.timeoutsUsed,
            [team]: state.volleyball.timeoutsUsed[team] + 1,
          },
        },
        events: [...state.events, ev],
      };
    }


    case 'USE_VB_SUBSTITUTION': {
      const { team, playerId } = command;
      if (!state.volleyball) return state;
      if (state.volleyball.substitutionsUsed[team] >= 6) return state; // blocked

      const ts = state[team];
      const player = ts.players.find(p => p.id === playerId);
      if (!player) return state;

      const newActive = !player.active;
      const players = ts.players.map((p): Player =>
        p.id === playerId ? { ...p, active: newActive } : p
      );

      const ev = makeEvent(state, 'SUBSTITUTION', {
        team,
        playerId,
        playerName: player.name,
        description: `${player.name} ${newActive ? 'enters' : 'exits'}`,
      });

      return {
        ...state,
        [team]: { ...ts, players },
        volleyball: {
          ...state.volleyball,
          substitutionsUsed: {
            ...state.volleyball.substitutionsUsed,
            [team]: state.volleyball.substitutionsUsed[team] + 1,
          },
        },
        events: [...state.events, ev],
      };
    }

    case 'SET_SERVING_TEAM': {
      if (!state.volleyball) return state;
      const ev = makeEvent(state, 'POSSESSION_CHANGE', {
        team: command.team ?? undefined,
        description: command.team ? `Serving: ${state[command.team].config.name}` : 'Serving team cleared',
      });
      return {
        ...state,
        volleyball: {
          ...state.volleyball,
          servingTeam: command.team,
        },
        events: [...state.events, ev],
      };
    }

    case 'UNDO':
      // Handled at the store level, not in reducer
      return state;

    default:
      return state;
  }
}

// ---------------------------------------------------------------------------
// GameStore with undo stack
// ---------------------------------------------------------------------------

export interface GameStore {
  dispatch(command: CommandType): GameState;
  getState(): GameState;
  canUndo(): boolean;
  getUndoDescription(): string | null;
}

/** Commands that CAN be undone — score changes only */
const UNDOABLE = new Set<CommandType['type']>([
  'CREDIT_PLAYER_POINTS',
  'ADD_PLAYER_POINTS',
  'ADD_SCORE',
  'SUBTRACT_SCORE',
  'ADD_FOUL',
  'SUBTRACT_FOUL',
  'ADD_PLAYER_FOUL',
  'ADVANCE_PERIOD',
  'ADD_TURNOVER',
  'ADD_PLAYER_REBOUND',
  'ADD_PLAYER_ASSIST',
  'ADD_VB_POINT',
  'SUBTRACT_VB_POINT',
  'ADVANCE_SET',
  // Control-panel corrections — restored field by field (see SCOPED_UNDO)
  'SET_POSSESSION',
  'USE_ALTERNATING_POSSESSION',
  'SET_GAME_CLOCK',
  'RESET_GAME_CLOCK',
  'SET_SHOT_CLOCK_DURATION',
  'RESET_SHOT_CLOCK',
  'SET_SHOT_CLOCK_ENABLED',
]);

/**
 * Commands whose undo puts back only the part of the state they changed, so undoing a
 * clock or possession fix does not also rewind everything that happened since.
 */
const SCOPED_UNDO: Partial<Record<CommandType['type'], (cur: GameState, prev: GameState) => GameState>> = {
  SET_POSSESSION: (cur, prev) => ({ ...cur, possession: prev.possession, possessionArrow: prev.possessionArrow ?? null }),
  USE_ALTERNATING_POSSESSION: (cur, prev) => ({ ...cur, possession: prev.possession, possessionArrow: prev.possessionArrow ?? null }),
  SET_GAME_CLOCK: (cur, prev) => ({ ...cur, gameClock: { ...prev.gameClock, running: false }, shotClock: { ...cur.shotClock, running: false } }),
  RESET_GAME_CLOCK: (cur, prev) => ({ ...cur, gameClock: { ...prev.gameClock, running: false }, shotClock: { ...cur.shotClock, running: false } }),
  SET_SHOT_CLOCK_DURATION: (cur, prev) => ({ ...cur, shotClock: { ...prev.shotClock, running: cur.shotClock.running }, gameConfig: { ...cur.gameConfig, shotClockDurationSeconds: prev.gameConfig.shotClockDurationSeconds } }),
  RESET_SHOT_CLOCK: (cur, prev) => ({ ...cur, shotClock: { ...prev.shotClock, running: cur.shotClock.running } }),
  SET_SHOT_CLOCK_ENABLED: (cur, prev) => ({ ...cur, shotClock: { ...cur.shotClock, enabled: prev.shotClock.enabled, running: false }, shotClockAuto: prev.shotClockAuto ?? null }),
};

/** Human-readable descriptions for undoable commands */
const UNDO_LABELS: Record<string, string> = {
  'ADD_PLAYER_POINTS': 'Score',
  'CREDIT_PLAYER_POINTS': 'Player points',
  'ADD_SCORE': 'Score',
  'SUBTRACT_SCORE': 'Score',
  'ADD_FOUL': 'Foul',
  'SUBTRACT_FOUL': 'Foul',
  'ADD_PLAYER_FOUL': 'Foul',
  'ADVANCE_PERIOD': 'Period',
  'ADD_TURNOVER': 'Turnover',
  'ADD_PLAYER_REBOUND': 'Rebound',
  'ADD_PLAYER_ASSIST': 'Assist',
  'SET_POSSESSION': 'Possession',
  'USE_ALTERNATING_POSSESSION': 'Alternating possession',
  'SET_GAME_CLOCK': 'Clock change',
  'RESET_GAME_CLOCK': 'Clock reset',
  'SET_SHOT_CLOCK_DURATION': 'Shot clock reset',
  'RESET_SHOT_CLOCK': 'Shot clock reset',
  'SET_SHOT_CLOCK_ENABLED': 'Shot clock on/off',
}

export function createGameStore(initialState?: GameState): GameStore {
  let state: GameState = initialState ?? DEFAULT_GAME_STATE();
  const undoStack: Array<{ state: GameState; description: string; type: CommandType['type'] }> = [];

  function pushUndo(prevState: GameState, cmd: CommandType): void {
    if (!UNDOABLE.has(cmd.type)) return;
    undoStack.push({ state: prevState, description: UNDO_LABELS[cmd.type] ?? cmd.type, type: cmd.type });
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  }

  return {
    dispatch(command: CommandType): GameState {
      if (command.type === 'UNDO') {
        const prev = undoStack.pop();
        if (prev) {
          const undoEv: GameEvent = {
            id: uid(),
            timestamp: new Date().toISOString(),
            clockMs: state.gameClock.displayMs,
            period: state.period.current,
            type: 'UNDO',
            description: `Undid: ${prev.description}`,
          };
          const scoped = SCOPED_UNDO[prev.type];
          state = scoped
            ? { ...scoped(state, prev.state), events: [...state.events, undoEv] }
            : { ...prev.state, events: [...prev.state.events, undoEv] };
        }
        return state;
      }
      const prevState = state;
      state = gameReducer(state, command);
      if (state !== prevState) pushUndo(prevState, command);
      return state;
    },
    getState(): GameState { return state; },
    canUndo(): boolean { return undoStack.length > 0; },
    getUndoDescription(): string | null {
      const top = undoStack[undoStack.length - 1];
      return top ? top.description : null;
    },
  };
}
