import React, { useState, useEffect, useRef, useCallback } from 'react'
import type { GameState, CommandType } from '../../shared/types'
import { SCOREBOARD_STATE, SCOREBOARD_EVENT, SCOREBOARD_COMMAND, SCOREBOARD_QUERY, countSpecialFouls } from '../../shared/types'
import { formatClockPrecise } from '../shared/clockUtils'
import { useSmoothCountdownMs } from '../shared/useSmoothCountdown'

import basketballBlue from '@renderer/shared/images/jersey-blue.png'
import basketballRed from '@renderer/shared/images/jersey-red.png'
import volleyballBlue from '@renderer/shared/images/jersey-volleyball-blue.png'
import volleyballRed from '@renderer/shared/images/jersey-volleyball-red.png'
import { JerseyWithNumber } from '../controlPanel/components/PlayerCardParts'
// Full Box Score (per-quarter scores, FG%/FT%, export). It reads the control panel store,
// which mirrors the same SCOREBOARD_STATE broadcasts this window receives.
import BoxScoreView from '../controlPanel/components/BoxScoreView'
import VolleyballBoxScore from '../controlPanel/components/VolleyballBoxScore'
import { onMonitor2ViewRequest, takePendingMonitor2View, type Monitor2View } from '../shared/monitor2Link'

/** "2/4 · 50%" style shooting line; "—" before the first attempt */
function pct(made: number, att: number): string {
  if (!att) return '—'
  return `${Math.round((made / att) * 100)}%`
}

type Team = 'home' | 'away'

interface Toast {
  id: number
  text: string
  tone: 'ok' | 'warn' | 'error'
}

/** One stat-pad button: what it shows and the commands it sends for the chosen player. */
interface StatAction {
  key: string
  label: string
  short: string
  tone: 'neutral' | 'miss' | 'foul' | 'accent' | 'made'
  /** grid columns this button spans */
  span?: number
  commands: (team: Team, playerId: string) => CommandType[]
}

const STAT_ACTIONS: StatAction[] = [
  // Points are scored HERE (Monitor 2): they go to the player and to the team score.
  { key: 'fg3', label: '+3', short: '3PT made', tone: 'made', commands: (team, playerId) => [{ type: 'ADD_PLAYER_POINTS', team, playerId, points: 3 }, { type: 'ADD_PLAYER_STAT', team, playerId, stat: 'fgm' }] },
  { key: 'fg2', label: '+2', short: 'Field goal', tone: 'made', commands: (team, playerId) => [{ type: 'ADD_PLAYER_POINTS', team, playerId, points: 2 }, { type: 'ADD_PLAYER_STAT', team, playerId, stat: 'fgm' }] },
  { key: 'ft', label: '+1', short: 'Free throw', tone: 'made', commands: (team, playerId) => [{ type: 'ADD_PLAYER_POINTS', team, playerId, points: 1 }, { type: 'ADD_PLAYER_STAT', team, playerId, stat: 'ftm' }] },
  { key: 'minus', label: '−1', short: 'Point correction', tone: 'miss', commands: (team, playerId) => [{ type: 'SUBTRACT_SCORE', team }, { type: 'CREDIT_PLAYER_POINTS', team, playerId, points: -1 }] },
  { key: 'missfg', label: 'MISS', short: 'Field goal', tone: 'miss', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'fga' }] },
  { key: 'missft', label: 'MISS', short: 'Free throw', tone: 'miss', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'fta' }] },
  { key: 'reb', label: 'REB', short: 'Rebound', tone: 'neutral', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'rebounds' }] },
  { key: 'ast', label: 'AST', short: 'Assist', tone: 'neutral', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'assists' }] },
  { key: 'stl', label: 'STL', short: 'Steal', tone: 'neutral', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'steals' }] },
  { key: 'blk', label: 'BLK', short: 'Block', tone: 'neutral', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'blocks' }] },
  { key: 'to', label: 'TO', short: 'Turnover', tone: 'accent', span: 2, commands: (team, playerId) => [{ type: 'UPDATE_PLAYER_STAT', team, playerId, stat: 'turnovers', delta: 1 }] },
  { key: 'foul', label: '+FOUL', short: 'Personal', tone: 'foul', commands: (team, playerId) => [{ type: 'ADD_PLAYER_FOUL', team, playerId }] },
  // T and U also count as a personal + team foul; 2 of them (any mix) = disqualified (FIBA)
  { key: 'tech', label: '+TECH', short: 'Technical', tone: 'foul', commands: (team, playerId) => [{ type: 'ADD_PLAYER_FOUL', team, playerId, kind: 'technical' }] },
  { key: 'unsp', label: '+UNSP', short: 'Unsportsmanlike', tone: 'foul', commands: (team, playerId) => [{ type: 'ADD_PLAYER_FOUL', team, playerId, kind: 'unsportsmanlike' }] },
  { key: 'unfoul', label: '−FOUL', short: 'Undo last foul', tone: 'neutral', commands: (team, playerId) => [{ type: 'SUBTRACT_PLAYER_FOUL', team, playerId }] },
]

/** Volleyball stat pad. SPIKE (kill) also counts an attack attempt, so kill% = SPK / ATK. */
const VB_ACTIONS: StatAction[] = [
  { key: 'pt', label: '+1', short: 'Point', tone: 'made', span: 2, commands: (team, playerId) => [{ type: 'ADD_PLAYER_POINTS', team, playerId, points: 1 }] },
  { key: 'unpt', label: '−1', short: 'Point correction', tone: 'miss', commands: (team, playerId) => [{ type: 'SUBTRACT_VB_POINT', team }, { type: 'CREDIT_PLAYER_POINTS', team, playerId, points: -1, shot: 'vb' }] },
  { key: 'spike', label: 'SPIKE', short: 'Kill', tone: 'accent', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'fgm' }] },
  { key: 'ace', label: 'ACE', short: 'Service ace', tone: 'neutral', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'assists' }] },
  { key: 'block', label: 'BLOCK', short: 'Block point', tone: 'neutral', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'blocks' }] },
  { key: 'attack', label: 'ATTACK', short: 'Attempt, no kill', tone: 'miss', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'fga' }] },
  { key: 'dig', label: 'DIG', short: 'Dig', tone: 'neutral', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'rebounds' }] },
  { key: 'set', label: 'SET', short: 'Set / assist', tone: 'neutral', commands: (team, playerId) => [{ type: 'ADD_PLAYER_STAT', team, playerId, stat: 'steals' }] },
  { key: 'err', label: 'ERROR', short: 'Attack / serve error', tone: 'miss', commands: (team, playerId) => [{ type: 'UPDATE_PLAYER_STAT', team, playerId, stat: 'turnovers', delta: 1 }] },
  { key: 'fault', label: '+FAULT', short: 'Fault · logged', tone: 'foul', commands: (team, playerId) => [{ type: 'ADD_PLAYER_FOUL', team, playerId }] },
  { key: 'unfault', label: '−FAULT', short: 'Correction', tone: 'neutral', commands: (team, playerId) => [{ type: 'SUBTRACT_PLAYER_FOUL', team, playerId }] },
]

/**
 * The commands are dispatched with ipcRenderer.send — the main process listens with
 * ipcMain.on(SCOREBOARD_COMMAND). (invoke() has no handler on that channel, which is
 * why the Monitor 2 buttons used to do nothing.)
 */
function sendCommand(command: CommandType): void {
  window.electron.ipcRenderer.send(SCOREBOARD_COMMAND, command)
}

export function StatsControlApp(): React.ReactElement {
  const [gameState, setGameState] = useState<GameState | null>(null)
  const [selected, setSelected] = useState<Record<Team, string | null>>({ home: null, away: null })
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string>('')
  const [view, setView] = useState<Monitor2View>(() => takePendingMonitor2View() ?? 'record')
  const [toasts, setToasts] = useState<Toast[]>([])
  /** Phones show one team at a time so everything fits without scrolling */
  const [phoneTeam, setPhoneTeam] = useState<Team>('home')
  const [flash, setFlash] = useState<{ team: Team; id: string; n: number } | null>(null)
  const toastId = useRef(0)

  const pushToast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = ++toastId.current
    // Only the latest action is shown, so the toast never covers the stat pads
    setToasts([{ id, text, tone }])
    window.setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 2200)
  }, [])

  const loadState = useCallback(() => {
    setError('')
    window.electron.ipcRenderer
      .invoke(SCOREBOARD_QUERY, { type: 'GET_STATE' })
      .then((state: unknown) => {
        if (state) {
          setGameState(state as GameState)
          setConnected(true)
        }
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err)
        console.error('[StatsControl] Failed to get initial state:', msg)
        setError('Failed to load game state: ' + msg)
      })
  }, [])

  // ---------------------------------------------------------------------------
  // Load state & subscribe to real-time broadcasts
  // ---------------------------------------------------------------------------
  useEffect(() => {
    loadState()

    const unsubState = window.electron.ipcRenderer.on(SCOREBOARD_STATE, (rawState: unknown) => {
      if (rawState) {
        setGameState(rawState as GameState)
        setConnected(true)
        setError('')
      }
    })

    const unsubEvent = window.electron.ipcRenderer.on(SCOREBOARD_EVENT, (rawEvent: unknown) => {
      const ev = rawEvent as { type?: string; state?: GameState; name?: string; required?: string }
      if (ev?.type === 'STATE_CHANGED' && ev.state) {
        setGameState(ev.state)
        setConnected(true)
      } else if (ev?.type === 'PLAYER_FOULED_OUT') {
        pushToast(`${ev.name ?? 'Player'} ${(ev as { disqualified?: boolean }).disqualified ? 'disqualified (T/U fouls)' : 'fouled out'}`, 'warn')
      } else if (ev?.type === 'ACCESS_DENIED') {
        pushToast(`Not allowed (${ev.required ?? 'permission'}). Reopen Monitor 2 from the control panel.`, 'error')
      }
    })

    return () => {
      unsubState()
      unsubEvent()
    }
  }, [loadState, pushToast])

  // The control panel's BOX SCORE button switches this window to the Box Score view
  useEffect(() => onMonitor2ViewRequest(setView), [])

  // Drop a selection when that player leaves the roster
  useEffect(() => {
    if (!gameState) return
    setSelected(sel => {
      const next = { ...sel }
      let changed = false
      for (const team of ['home', 'away'] as const) {
        const id = sel[team]
        if (id && !gameState[team].players.some(p => p.id === id)) {
          next[team] = null
          changed = true
        }
      }
      return changed ? next : sel
    })
  }, [gameState])

  const smoothGameMs = useSmoothCountdownMs(gameState?.gameClock.displayMs ?? 0, gameState?.gameClock.running ?? false)

  // ---------------------------------------------------------------------------
  // Loading state
  // ---------------------------------------------------------------------------
  if (!gameState) {
    return (
      <div className="sc-loading">
        <div className="sc-loading__card">
          <div className="sc-loading__spinner" aria-hidden="true" />
          <h1>Player Stats · Monitor 2</h1>
          <p>{error || 'Connecting to game session…'}</p>
          {error && <button className="sc-btn sc-btn--accent" onClick={loadState}>Retry connection</button>}
        </div>
      </div>
    )
  }

  const { home, away, gameClock, shotClock, period } = gameState
  const isVB = gameState.sport === 'volleyball' && !!gameState.volleyball
  const vb = gameState.volleyball
  const actions = isVB ? VB_ACTIONS : STAT_ACTIONS
  const shotSec = Math.floor(Math.max(0, shotClock?.displayMs ?? 0) / 1000) // floor: same second as the TV + mobile viewer
  const isShotEnabled = shotClock ? shotClock.enabled !== false : true
  const shotLow = isShotEnabled && shotSec <= 5

  function runAction(team: Team, action: StatAction): void {
    const id = selected[team]
    if (!id) {
      pushToast(`Select a ${team === 'home' ? (home.config?.name || 'home') : (away.config?.name || 'away')} player first`, 'warn')
      return
    }
    const player = gameState![team].players.find(p => p.id === id)
    if (!player) return
    for (const cmd of action.commands(team, id)) sendCommand(cmd)
    const what = action.tone === 'made' ? `${action.label} ${action.short}` : isVB ? action.label : action.tone === 'miss' ? `Miss ${action.short}` : action.label
    pushToast(`#${player.number} ${player.name} · ${what}`, action.tone === 'foul' ? 'warn' : 'ok')
    setFlash(f => ({ team, id, n: (f?.n ?? 0) + 1 }))
  }

  function toggleSelect(team: Team, id: string): void {
    setSelected(sel => ({ ...sel, [team]: sel[team] === id ? null : id }))
  }

  const panel = (team: Team): React.ReactElement => {
    const ts = team === 'home' ? home : away
    const color = ts.config?.color || (team === 'home' ? '#3b82f6' : '#ef4444')
    const onFloor = ts.players.filter(p => p.active)
    const roster = onFloor.length > 0 ? onFloor : ts.players
    const selId = selected[team]
    const selPlayer = ts.players.find(p => p.id === selId) ?? null
    const jersey = isVB ? (team === 'home' ? volleyballBlue : volleyballRed) : (team === 'home' ? basketballBlue : basketballRed)

    return (
      <section className={`sc-team sc-team--${team}`} style={{ '--team': color } as React.CSSProperties}>
        <header className="sc-team__head">
          <span className="sc-team__name">{ts.config?.name || team.toUpperCase()}</span>
          <span className="sc-team__meta">{onFloor.length} on {isVB ? 'court' : 'floor'}</span>
        </header>

        <div className="sc-team__body">
          <div className="sc-roster" role="listbox" aria-label={`${team} roster`}>
            {roster.length === 0 && <div className="sc-roster__empty">No players in roster</div>}
            {roster.map(p => {
              const isSel = p.id === selId
              const isFlash = flash && flash.team === team && flash.id === p.id
              return (
                <button
                  key={isFlash ? `${p.id}-${flash!.n}` : p.id}
                  role="option"
                  aria-selected={isSel}
                  className={`sc-player${isSel ? ' is-selected' : ''}${p.fouledOut ? ' is-out' : ''}${isFlash ? ' is-flash' : ''}`}
                  onClick={() => toggleSelect(team, p.id)}
                  disabled={p.fouledOut}
                >
                  <span className="sc-player__jersey"><JerseyWithNumber src={jersey} number={p.number} /></span>
                  <span className="sc-player__info">
                    <span className="sc-player__name">{p.name}</span>
                    {isVB ? (
                      <span className="sc-player__stats">
                        <span><b>{p.points}</b> PTS</span>
                        <span className={p.fouls >= 4 ? 'is-danger' : p.fouls >= 3 ? 'is-warn' : ''}><b>{p.fouls}</b> FLT</span>
                        <span title={`Kills ${p.fgm} / attacks ${p.fga}`}><b>{pct(p.fgm, p.fga)}</b> KILL</span>
                      </span>
                    ) : (
                      <span className="sc-player__stats">
                        <span><b>{p.points}</b> PTS</span>
                        <span className={p.fouls >= 5 || p.disqualified ? 'is-danger' : p.fouls >= 4 ? 'is-warn' : ''}><b>{p.fouls}</b> PF</span>
                        {(() => {
                          const sp = countSpecialFouls(p.foulKinds)
                          if (!sp.technical && !sp.unsportsmanlike && !p.disqualified) return null
                          return (
                            <span className={sp.technical + sp.unsportsmanlike >= 1 ? 'is-danger' : ''} title="Technical / unsportsmanlike fouls">
                              {p.disqualified ? <b>DQ</b> : <>{sp.technical > 0 && <><b>{sp.technical}</b>T </>}{sp.unsportsmanlike > 0 && <><b>{sp.unsportsmanlike}</b>U</>}</>}
                            </span>
                          )
                        })()}
                        <span title={`FG ${p.fgm}/${p.fga}`}><b>{pct(p.fgm, p.fga)}</b> FG</span>
                        <span title={`FT ${p.ftm ?? 0}/${p.fta ?? 0}`}><b>{pct(p.ftm ?? 0, p.fta ?? 0)}</b> FT</span>
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="sc-pad">
            <div className={`sc-target${selPlayer ? ' is-set' : ''}`}>
              {selPlayer ? (
                <>
                  <span className="sc-target__label">Recording for</span>
                  <span className="sc-target__name">#{selPlayer.number} {selPlayer.name}</span>
                  <button className="sc-target__clear" onClick={() => toggleSelect(team, selPlayer.id)} aria-label="Clear selection">✕</button>
                </>
              ) : (
                <span className="sc-target__hint">Tap a player to start recording</span>
              )}
            </div>
            <div className="sc-pad__grid">
              {actions.map(a => (
                <button
                  key={a.key}
                  className={`sc-stat sc-stat--${a.tone}`}
                  style={a.span ? { gridColumn: `span ${a.span}` } : undefined}
                  disabled={!selPlayer}
                  onClick={() => runAction(team, a)}
                >
                  <span className="sc-stat__label">{a.label}</span>
                  <span className="sc-stat__sub">{a.short}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    )
  }

  return (
    <div className="sc-app">
      {/* ── SCORE BAR ── */}
      <header className="sc-scorebar">
        <div className="sc-scorebar__team sc-scorebar__team--home" style={{ '--team': home.config?.color || '#3b82f6' } as React.CSSProperties}>
          <div className="sc-scorebar__info">
            <span className="sc-scorebar__name">{home.config?.name || 'HOME'}</span>
            <span className="sc-scorebar__chips">
              {isVB ? (
                <>
                  <span className="sc-chip">Sets <b>{vb!.setsWon.home}</b></span>
                  <span className="sc-chip">TO <b>{2 - vb!.timeoutsUsed.home}</b></span>
                  {vb!.servingTeam === 'home' && <span className="sc-chip sc-chip--serve">Serving</span>}
                </>
              ) : (
                <>
                  <span className="sc-chip">Fouls <b>{home.fouls}</b></span>
                  <span className="sc-chip">TO <b>{home.timeouts?.fullRemaining ?? 0}</b></span>
                </>
              )}
            </span>
          </div>
          <span key={home.score} className="sc-scorebar__score">{home.score}</span>
        </div>

        {isVB ? (
        <div className="sc-scorebar__center">
          <span className="sc-scorebar__period">SET {vb!.currentSet}</span>
          <span className="sc-scorebar__clock">{vb!.setsWon.home} – {vb!.setsWon.away}</span>
          <span className="sc-scorebar__shot is-off" title="Sets won">SETS</span>
        </div>
        ) : (
        <div className="sc-scorebar__center">
          <span className="sc-scorebar__period">{period.isOvertime ? `OT${period.overtimeNumber}` : `Q${period.current}`}</span>
          <span className={`sc-scorebar__clock${gameClock.running ? ' is-running' : ''}`}>{formatClockPrecise(smoothGameMs)}</span>
          <span className={`sc-scorebar__shot${shotLow ? ' is-low' : ''}${!isShotEnabled ? ' is-off' : ''}`} title={!isShotEnabled && gameState.shotClockAuto === 'off' ? 'Shot clock off automatically: game clock ≤ shot clock' : 'Shot clock'}>
            {isShotEnabled ? String(shotSec).padStart(2, '0') : '--'}
          </span>
        </div>
        )}

        <div className="sc-scorebar__team sc-scorebar__team--away" style={{ '--team': away.config?.color || '#ef4444' } as React.CSSProperties}>
          <span key={away.score} className="sc-scorebar__score">{away.score}</span>
          <div className="sc-scorebar__info">
            <span className="sc-scorebar__name">{away.config?.name || 'AWAY'}</span>
            <span className="sc-scorebar__chips">
              {isVB ? (
                <>
                  {vb!.servingTeam === 'away' && <span className="sc-chip sc-chip--serve">Serving</span>}
                  <span className="sc-chip">TO <b>{2 - vb!.timeoutsUsed.away}</b></span>
                  <span className="sc-chip">Sets <b>{vb!.setsWon.away}</b></span>
                </>
              ) : (
                <>
                  <span className="sc-chip">TO <b>{away.timeouts?.fullRemaining ?? 0}</b></span>
                  <span className="sc-chip">Fouls <b>{away.fouls}</b></span>
                </>
              )}
            </span>
          </div>
        </div>
      </header>

      {/* ── TOOLBAR ── */}
      <div className="sc-toolbar">
        <div className="sc-toolbar__title">
          <span className={`sc-live${connected ? ' is-on' : ''}`}>{connected ? 'LIVE' : 'OFFLINE'}</span>
          <span>Player Stats · Monitor 2</span>
        </div>
        <div className="sc-toolbar__actions">
          {view === 'record' && (
            <div className="sc-teamswitch" role="tablist" aria-label="Team">
              {(['home', 'away'] as const).map(t => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={phoneTeam === t}
                  className={`sc-teamswitch__btn${phoneTeam === t ? ' is-active' : ''}`}
                  style={{ '--team': (t === 'home' ? home : away).config?.color || (t === 'home' ? '#3b82f6' : '#ef4444') } as React.CSSProperties}
                  onClick={() => setPhoneTeam(t)}
                >
                  {(t === 'home' ? home : away).config?.name || t.toUpperCase()}
                </button>
              ))}
            </div>
          )}
          <div className="sc-tabs" role="tablist" aria-label="Monitor 2 view">
            <button role="tab" aria-selected={view === 'record'} className={`sc-tab${view === 'record' ? ' is-active' : ''}`} onClick={() => setView('record')}>
              Record stats
            </button>
            <button role="tab" aria-selected={view === 'box'} className={`sc-tab${view === 'box' ? ' is-active' : ''}`} onClick={() => setView('box')}>
              Box score
            </button>
          </div>
        </div>
      </div>

      {/* ── MAIN AREA ── */}
      {view === 'record' ? (
        <main className={`sc-main phone-${phoneTeam}`} key="record">
          {panel('home')}
          {panel('away')}
        </main>
      ) : (
        <main className="sc-boxview" key="box">
          {isVB ? <VolleyballBoxScore /> : <BoxScoreView />}
        </main>
      )}

      {/* ── TOASTS ── */}
      <div className="sc-toasts" aria-live="polite">
        {toasts.map(t => <div key={t.id} className={`sc-toast sc-toast--${t.tone}`}>{t.text}</div>)}
      </div>
    </div>
  )
}
