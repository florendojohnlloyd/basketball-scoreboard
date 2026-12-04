import React, { useState, useEffect, useRef } from 'react'
import { useControlPanelStore, sendCommand } from '../store'
import { formatClockDisplay } from '@renderer/shared/clockUtils'
import type { Player } from '@shared/types'
import { relayBuzzerService, type RelayBuzzerState } from '../hardware/relayBuzzerService'
import { TeamScorePad } from './TeamScorePad'
import './GlossyButtons.css'
import attackSound from '../../shared/sounds/attack.mp3'
import buzzerSound from '../../shared/sounds/buzzer.mp3'

interface ScoreTabProps {
  selectedPlayer: { team: 'home' | 'away'; id: string } | null
  setSelectedPlayer: (p: { team: 'home' | 'away'; id: string } | null) => void
  setShowSubModal: (t: 'home' | 'away' | null) => void
  currentTab: string
  onTabChange: (tab: string) => void
}

export function ScoreTab({
  selectedPlayer: _selectedPlayer,
  setSelectedPlayer: _setSelectedPlayer,
  setShowSubModal: _setShowSubModal,
  onTabChange,
}: ScoreTabProps): React.ReactElement {
  const gs = useControlPanelStore(s => s.gameState)
  const controlsLocked = useControlPanelStore(s => s.controlsLocked)
  const setControlsLocked = useControlPanelStore(s => s.setControlsLocked)
  const { home, away, gameClock, shotClock, period, possession } = gs

  const clockStr = formatClockDisplay(gameClock.displayMs)
  const shotSec = Math.floor(Math.max(0, shotClock?.displayMs ?? 0) / 1000) // floor: same second as the TV + mobile viewer
  const isShotEnabled = shotClock ? (shotClock.enabled !== false) : true
  // Turned off by the auto rule (game clock ≤ shot clock), not by the operator
  const isShotAutoOff = !isShotEnabled && gs.shotClockAuto === 'off'

  // Undo state
  const [canUndo, setCanUndo] = useState(false)
  const [undoDesc, setUndoDesc] = useState('')
  const [timeEditInput, setTimeEditInput] = useState('')
  const [showResetModal, setShowResetModal] = useState(false)
  const [relayState, setRelayState] = useState<RelayBuzzerState>(() => relayBuzzerService.getState())
  const timeInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const unsub = relayBuzzerService.subscribe((s) => setRelayState(s))
    return () => unsub()
  }, [])

  useEffect(() => {
    if (!showResetModal) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowResetModal(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showResetModal])

  const handleApplyTimeEdit = (customVal?: string) => {
    const val = (customVal !== undefined ? customVal : timeEditInput).trim()
    if (!val) return

    let seconds = 0
    if (val.includes(':')) {
      const parts = val.split(':')
      const mins = parseInt(parts[0], 10) || 0
      const secs = parseInt(parts[1], 10) || 0
      seconds = mins * 60 + Math.min(59, secs)
    } else {
      const num = parseInt(val, 10)
      if (!isNaN(num)) {
        seconds = num * 60
      }
    }

    if (seconds >= 0) {
      if (gameClock.running) {
        sendCommand({ type: 'STOP_GAME_CLOCK' })
        sendCommand({ type: 'STOP_SHOT_CLOCK' })
      }
      sendCommand({ type: 'SET_GAME_CLOCK', seconds })
      setTimeEditInput('')
    }
  }

  const handleResetAll = () => {
    setShowResetModal(true)
  }

  const confirmResetAll = async () => {
    setShowResetModal(false)
    try {
      sendCommand({ type: 'STOP_GAME_CLOCK' })
      sendCommand({ type: 'STOP_SHOT_CLOCK' })

      if (gs.sport === 'volleyball') {
        sendCommand({ type: 'NEW_VOLLEYBALL_GAME', clearTeams: false })
      } else {
        sendCommand({ type: 'NEW_GAME', clearTeams: false, forceReset: true })
        await window.electron.ipcRenderer.invoke('scoreboard:query', {
          type: 'NEW_GAME_CONFIRMED',
          clearTeams: false,
        }).catch(() => {})
      }

      sendCommand({ type: 'RESET_GAME_CLOCK' })
      sendCommand({ type: 'RESET_SHOT_CLOCK' })

      // Reset mid-horn: silence the relay immediately
      void relayBuzzerService.stop()

      setTimeout(() => {
        if (timeInputRef.current) {
          timeInputRef.current.focus()
          timeInputRef.current.select()
        }
      }, 60)
    } catch (err) {
      console.error('[ScoreTab] Error during Reset All:', err)
    }
  }

  useEffect(() => {
    window.electron.ipcRenderer
      .invoke('scoreboard:query', { type: 'CAN_UNDO' })
      .then((r: any) => {
        setCanUndo(r?.canUndo ?? false)
        setUndoDesc(r?.description ?? '')
      })
      .catch(() => {})
  }, [
    home.score, away.score, period.current, gs.gamePhase,
    // fouls, possession and clock / shot clock edits are undoable too
    home.fouls, away.fouls, possession, gs.possessionArrow,
    gameClock.running ? -1 : gameClock.displayMs,
    shotClock?.running ? -1 : shotClock?.displayMs, shotClock?.enabled, shotClock?.configuredDurationSeconds,
  ])

  // ── Halftime / quarter break ──
  const breakActive = gs.timeout?.kind === 'break'
  const isHalftime = !period.isOvertime && period.current === Math.max(1, gs.gameConfig.periodCount / 2)
  const startBreak = (): void => {
    if (breakActive) { sendCommand({ type: 'END_TIMEOUT' }); return }
    sendCommand(isHalftime
      ? { type: 'START_BREAK', seconds: gs.gameConfig.halftimeDurationSeconds ?? 600, label: 'HALFTIME' }
      : { type: 'START_BREAK', seconds: gs.gameConfig.quarterBreakDurationSeconds ?? 120, label: 'BREAK' })
  }

  // ── Keyboard shortcuts (Monitor 1, basketball). Ignored while typing or when locked. ──
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e: KeyboardEvent): void => {
    if (controlsLocked || showResetModal || e.repeat || e.altKey || e.metaKey) return
    const t = e.target as HTMLElement | null
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
    if (document.querySelector('[role="dialog"]')) return
    const k = e.key.toLowerCase()
    if (e.ctrlKey) {
      if (k === 'z' && canUndo) { e.preventDefault(); sendCommand({ type: 'UNDO' }) }
      return
    }
    // Space on a focused button would also "click" it on keyup → blur it so the key does one thing
    if (k === ' ' && t?.tagName === 'BUTTON') t.blur()
    const run = (fn: () => void): void => { e.preventDefault(); fn() }
    switch (k) {
      case ' ':
        return run(() => {
          if (gameClock.running) { sendCommand({ type: 'STOP_GAME_CLOCK' }); sendCommand({ type: 'STOP_SHOT_CLOCK' }) }
          else { sendCommand({ type: 'START_GAME_CLOCK' }); if (isShotEnabled) sendCommand({ type: 'START_SHOT_CLOCK' }) }
        })
      case '4': return run(() => sendCommand({ type: 'SET_SHOT_CLOCK_DURATION', seconds: 24 }))
      case '1': return run(() => sendCommand({ type: 'SET_SHOT_CLOCK_DURATION', seconds: 14 }))
      case 's': if (isShotEnabled) run(() => sendCommand({ type: shotClock?.running ? 'STOP_SHOT_CLOCK' : 'START_SHOT_CLOCK' })); return
      case 'arrowleft': return run(() => sendCommand({ type: 'SET_POSSESSION', team: possession === 'home' ? null : 'home' }))
      case 'arrowright': return run(() => sendCommand({ type: 'SET_POSSESSION', team: possession === 'away' ? null : 'away' }))
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => keyRef.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Play attack sound
  function playAttackSound(): void {
    try {
      const audio = new Audio(attackSound)
      audio.volume = 0.7
      audio.play().catch(err => console.warn('Attack sound playback failed:', err))
    } catch (err) {
      console.warn('Failed to create attack sound audio:', err)
    }
  }

  // Play buzzer sound
  function playBuzzerSound(): void {
    try {
      const audio = new Audio(buzzerSound)
      audio.volume = 0.8
      audio.play().catch(err => console.warn('Buzzer sound playback failed:', err))
    } catch (err) {
      console.warn('Failed to create buzzer sound audio:', err)
    }
  }

  const handleQuickAddStartingFive = (team: 'home' | 'away') => {
    const teamState = team === 'home' ? home : away
    for (let i = 1; i <= 5; i++) {
      const pl: Player = {
        id: `${team}-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        number: String(teamState.players.length + i),
        name: `Player ${teamState.players.length + i}`,
        fouls: 0,
        points: 0,
        rebounds: 0,
        assists: 0,
        steals: 0,
        blocks: 0,
        fga: 0,
        fgm: 0,
        fta: 0,
        ftm: 0,
        minutesPlayed: 0,
        substitutions: [],
        photoPath: null,
        active: true,
        fouledOut: false,
      }
      sendCommand({ type: 'ADD_PLAYER', team, player: pl })
    }
  }

  const handleActivateAllPlayers = (team: 'home' | 'away') => {
    const list = team === 'home' ? home.players : away.players
    list.slice(0, 5).forEach(p => {
      if (!p.active) {
        sendCommand({ type: 'TOGGLE_PLAYER_ACTIVE', team, playerId: p.id })
      }
    })
  }

  useEffect(() => {
    if (home.players.length === 0) {
      handleQuickAddStartingFive('home')
    }
    if (away.players.length === 0) {
      handleQuickAddStartingFive('away')
    }
  }, [home.players.length, away.players.length])

  useEffect(() => {
    if (home.players.length > 0 && home.players.filter(p => p.active).length === 0) {
      handleActivateAllPlayers('home')
    }
    if (away.players.length > 0 && away.players.filter(p => p.active).length === 0) {
      handleActivateAllPlayers('away')
    }
  }, [home.players, away.players])

  const homeColor = home.config.color || '#60a5fa'
  const awayColor = away.config.color || '#ef4444'

  /** Team side: score display, team fouls, timeouts. Points, fouls and stats are entered on Monitor 2 */
  const teamPad = (team: 'home' | 'away'): React.ReactElement => {
    const ts = team === 'home' ? home : away
    return (
      <TeamScorePad
        side={team}
        name={ts.config.name}
        color={team === 'home' ? homeColor : awayColor}
        sport="basketball"
        indicator={possession === team ? (team === 'home' ? '◀ POSSESSION' : 'POSSESSION ▶') : undefined}
        action={{
          label: possession === team ? (team === 'home' ? '◀ HAS POSSESSION' : 'HAS POSSESSION ▶') : (team === 'home' ? '◀ GIVE POSSESSION' : 'GIVE POSSESSION ▶'),
          active: possession === team,
          onClick: () => sendCommand({ type: 'SET_POSSESSION', team: possession === team ? null : team }),
          title: 'Possession arrow',
        }}
        timeout={{
          remaining: ts.timeouts.fullRemaining,
          onClick: () => {
            playBuzzerSound()
            relayBuzzerService.triggerBuzzer('TIMEOUT')
            sendCommand({ type: 'USE_TIMEOUT', team, kind: 'full' })
            sendCommand({ type: 'START_TIMEOUT', team })
          },
          running: !!gs.timeout && gs.timeout.kind !== 'break' && gs.timeout.team === team,
          onStop: () => sendCommand({ type: 'END_TIMEOUT' }),
          onUndo: () => sendCommand({ type: 'UNDO_TIMEOUT', team }),
          canUndo: ts.timeouts.fullRemaining < gs.gameConfig.fullTimeoutsPerTeam,
        }}
      />
    )
  }

  return (
    <div
      className="bb-score-tab"
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        height: '100%',
        maxHeight: '100%',
        width: '100%',
        background: '#0b0f17',
        padding: '6px 8px',
        gap: '6px',
        boxSizing: 'border-box',
        userSelect: 'none',
        overflow: 'hidden',
        position: 'relative',
        color: '#ffffff',
        pointerEvents: controlsLocked ? 'none' : 'auto',
      }}
    >
      {/* ── TOP BANNER: FULL WIDTH HEADER WITH SCORE CLOSE TO TEAM NAME & LARGE F/TO ── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          gap: '12px',
          padding: '6px 14px 8px 14px',
          background: '#171f2d',
          borderRadius: '10px',
          border: '1.5px solid #273449',
          borderBottom: '2.5px solid #334155',
          alignItems: 'center',
          boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
          flexShrink: 0,
        }}
      >
        {/* Home Info & Score - Score is RIGHT BESIDE Team Name */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div>
            <div style={{ fontSize: '1.55rem', color: homeColor, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em', lineHeight: 1.1 }}>
              {home.config.name}
            </div>
            <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginTop: '3px' }}>
              <span style={{ fontSize: '1.1rem', color: '#cbd5e1', fontWeight: 800 }}>
                F: <strong style={{ color: '#ef4444', fontSize: '1.3rem', fontWeight: 900 }}>{home.fouls}</strong>
              </span>
              <span style={{ fontSize: '1.1rem', color: '#cbd5e1', fontWeight: 800 }}>
                TO: <strong style={{ color: '#fcd34d', fontSize: '1.3rem', fontWeight: 900 }}>{home.timeouts.fullRemaining}</strong>
              </span>
            </div>
          </div>
          <div style={{ fontSize: '3.8rem', color: 'var(--led-red, #ef4444)', fontFamily: 'var(--font-led, "Cursed Timer ULiL", monospace)', fontWeight: 900, lineHeight: 0.9 }}>
            {home.score}
          </div>
        </div>

        {/* Center: Quarter, Game Time & Shot Clock Badge */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
          <div
            style={{
              fontSize: '1.5rem',
              color: '#f59e0b',
              fontFamily: 'var(--font-led, "Cursed Timer ULiL", monospace)',
              fontWeight: 900,
              background: '#07090e',
              padding: '4px 14px',
              borderRadius: '8px',
              border: '2px solid #f59e0b',
              lineHeight: 1.1,
              boxShadow: 'none',
              letterSpacing: '0.04em',
            }}
          >
            {period.isOvertime ? `OT${period.overtimeNumber}` : `Q${period.current}`}
          </div>
          <div
            style={{
              fontSize: '4.2rem',
              color: gameClock.running ? '#6ee7b7' : '#f59e0b',
              fontFamily: 'var(--font-led, "Cursed Timer ULiL", monospace)',
              fontWeight: 900,
              lineHeight: 0.9,
              letterSpacing: '0.08em',
              textShadow: gameClock.running ? '0 0 20px rgba(110, 231, 183, 0.45)' : '0 0 20px rgba(245, 158, 11, 0.45)',
            }}
          >
            {clockStr}
          </div>
          <div
            style={{
              fontSize: isShotAutoOff ? '1.1rem' : '2rem', // "AUTO" is wider than 2 digits
              color: !isShotEnabled ? '#475569' : (shotSec <= 5 ? '#ef4444' : '#f59e0b'),
              fontFamily: 'var(--font-led, "Cursed Timer ULiL", monospace)',
              fontWeight: 900,
              background: '#07090e',
              padding: '4px 12px',
              borderRadius: '8px',
              border: `2px solid ${shotSec <= 5 && isShotEnabled ? '#ef4444' : isShotEnabled ? '#f59e0b' : '#334155'}`,
              lineHeight: 1.1,
              boxShadow: isShotEnabled ? (shotSec <= 5 ? 'none' : 'none') : 'none',
              letterSpacing: '0.04em',
              minWidth: '48px',
              textAlign: 'center',
            }}
            title={isShotAutoOff ? 'Shot clock off automatically: game clock ≤ shot clock' : 'Shot Clock'}
          >
            {isShotEnabled ? (shotSec < 10 ? `0${shotSec}` : shotSec) : isShotAutoOff ? 'AUTO' : '--'}
          </div>
        </div>

        {/* Away Info & Score - Score is RIGHT BESIDE Team Name */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '16px' }}>
          <div style={{ fontSize: '3.8rem', color: 'var(--led-red, #ef4444)', fontFamily: 'var(--font-led, "Cursed Timer ULiL", monospace)', fontWeight: 900, lineHeight: 0.9 }}>
            {away.score}
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '1.55rem', color: awayColor, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em', lineHeight: 1.1 }}>
              {away.config.name}
            </div>
            <div style={{ display: 'flex', gap: '12px', alignItems: 'center', justifyContent: 'flex-end', marginTop: '3px' }}>
              <span style={{ fontSize: '1.1rem', color: '#cbd5e1', fontWeight: 800 }}>
                TO: <strong style={{ color: '#fcd34d', fontSize: '1.3rem', fontWeight: 900 }}>{away.timeouts.fullRemaining}</strong>
              </span>
              <span style={{ fontSize: '1.1rem', color: '#cbd5e1', fontWeight: 800 }}>
                F: <strong style={{ color: '#ef4444', fontSize: '1.3rem', fontWeight: 900 }}>{away.fouls}</strong>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ── DUAL MONITOR & VIEW MODE TOOLBAR ── */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'linear-gradient(90deg, #111723 0%, #111723 100%)',
          border: '1px solid #1e293b',
          borderRadius: '8px',
          padding: '4px 12px',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            onClick={() => window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'OPEN_STATS_CONTROL' })}
            style={{
              padding: '4px 12px',
              background: '#273449',
              color: '#f1f5f9',
              border: '1.5px solid #334155',
              borderRadius: '6px',
              fontSize: '0.95rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
            }}
            title="Open Player Stats Window on Monitor 2 (for Operator 2 - Statistician)"
          >
            📊 Open Stats Window (Monitor 2)
          </button>
          <span style={{ fontSize: '0.9rem', color: '#94a3b8', fontWeight: 600 }}>
            🖥️ <strong>Monitor 1:</strong> Score & Clocks | 🖥️ <strong>Monitor 2:</strong> Player Stats Tally
          </span>
        </div>
      </div>

      {/* ── MAIN 3-COLUMN PLAY AREA: HOME | CENTER CONSOLE | AWAY ── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1.15fr 1fr',
          gap: '12px',
          flex: '1 1 0',
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        {teamPad('home')}

        {/* ══════════ CENTER COLUMN: CONTROLS CONSOLE (100% FILLED, ZERO EMPTY GAPS) ══════════ */}
        <div
          style={{
            background: '#171f2d',
            padding: '8px',
            borderRadius: '12px',
            border: '1.5px solid #273449',
            boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            overflow: 'hidden',
            minHeight: 0,
            flex: '1.15 1 0',
          }}
        >
          {/* Row 1: Modern Shot Clock Controls Module (SA TAAS SA GITNA NG STOP BUTTON) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1.5fr 1.3fr 0.6fr',
              gap: '10px',
              flex: '1.25 1 0',
              minHeight: '52px',
              background: '#0d121b',
              padding: '4px 6px',
              borderRadius: '10px',
              border: '1.5px solid #1e293b',
              alignItems: 'center',
              boxShadow: 'inset 0 2px 8px rgba(0,0,0,0.5)',
            }}
          >
            {/* Col 1 (above START): 24s & 14s Quick Reset Buttons + shot clock PAUSE right next to 14s */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', height: '100%' }}>
              <button
                className="btn"
                style={{
                  height: '100%',
                  background: '#273449',
                  color: '#f1f5f9',
                  border: '1.5px solid #f59e0b',
                  borderRadius: '8px',
                  fontSize: '1.15rem',
                  fontWeight: 900,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
                }}
                onClick={() => sendCommand({ type: 'SET_SHOT_CLOCK_DURATION', seconds: 24 })}
                title="Set Shot Clock to 24s"
              >
                <span>24s</span>
                <span style={{ fontSize: '0.74rem', color: '#cbd5e1', fontWeight: 700 }}>RESET</span>
              </button>
              <button
                className="btn"
                style={{
                  height: '100%',
                  background: '#273449',
                  color: '#f1f5f9',
                  border: '1.5px solid #f59e0b',
                  borderRadius: '8px',
                  fontSize: '1.15rem',
                  fontWeight: 900,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
                }}
                onClick={() => sendCommand({ type: 'SET_SHOT_CLOCK_DURATION', seconds: 14 })}
                title="Set Shot Clock to 14s (Offensive Rebound)"
              >
                <span>14s</span>
                <span style={{ fontSize: '0.74rem', color: '#cbd5e1', fontWeight: 700 }}>OFF. REB</span>
              </button>
              {/* Pause / resume the shot clock only (game clock keeps its own state) */}
              <button
                className="btn"
                style={{
                  height: '100%',
                  background: shotClock?.running ? '#b33a3a' : '#1f7a57',
                  color: '#fff',
                  border: shotClock?.running ? '1.5px solid #fca5a5' : '1.5px solid #34d399',
                  borderRadius: '8px',
                  fontSize: '1rem',
                  fontWeight: 900,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
                }}
                onClick={() => sendCommand({ type: shotClock?.running ? 'STOP_SHOT_CLOCK' : 'START_SHOT_CLOCK' })}
                disabled={!isShotEnabled}
                title={shotClock?.running ? 'Pause the shot clock' : 'Resume the shot clock'}
              >
                <span>{shotClock?.running ? '⏸ SHOT' : '▶ SHOT'}</span>
                <span style={{ fontSize: '0.74rem', color: '#e2e8f0', fontWeight: 700 }}>{shotClock?.running ? 'PAUSE' : 'RESUME'}</span>
              </button>
            </div>

            {/* Col 2 (CENTER, REPLACES SHOT CLOCK): Dual POSS (Home & Away) Toggle Buttons */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', height: '100%' }}>
              <button
                className="btn"
                style={{
                  height: '100%',
                  background: possession === 'home' ? '#2f5a9e' : '#1e293b',
                  color: '#fff',
                  border: possession === 'home' ? '2px solid #60a5fa' : '1.5px solid #475569',
                  borderRadius: '8px',
                  fontSize: '1.1rem',
                  fontWeight: 900,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '2px',
                  boxShadow: possession === 'home' ? 'none' : 'none',
                }}
                onClick={() => sendCommand({ type: 'SET_POSSESSION', team: possession === 'home' ? null : 'home' })}
                title="Toggle Home Possession"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                  <span style={{ fontSize: '1.1rem' }}>{'◀︎'}</span>
                  <span>POSS</span>
                </div>
                <span style={{ fontSize: '0.78rem', color: possession === 'home' ? '#cbd5e1' : '#64748b', fontWeight: 800 }}>
                  {possession === 'home' ? 'HOME' : 'OFF'}
                </span>
              </button>

              <button
                className="btn"
                style={{
                  height: '100%',
                  background: possession === 'away' ? '#b33a3a' : '#1e293b',
                  color: '#fff',
                  border: possession === 'away' ? '2px solid #f87171' : '1.5px solid #475569',
                  borderRadius: '8px',
                  fontSize: '1.1rem',
                  fontWeight: 900,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '2px',
                  boxShadow: possession === 'away' ? 'none' : 'none',
                }}
                onClick={() => sendCommand({ type: 'SET_POSSESSION', team: possession === 'away' ? null : 'away' })}
                title="Toggle Away Possession"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                  <span>POSS</span>
                  <span style={{ fontSize: '1.1rem' }}>{'▶︎'}</span>
                </div>
                <span style={{ fontSize: '0.78rem', color: possession === 'away' ? '#fca5a5' : '#64748b', fontWeight: 800 }}>
                  {possession === 'away' ? 'AWAY' : 'OFF'}
                </span>
              </button>
            </div>

            {/* Col 3 (above RESET): shot clock ON/OFF toggle */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '10px', height: '100%' }}>
              <button
                className="btn"
                style={{
                  height: '100%',
                  background: isShotEnabled
                    ? '#1f7a57'
                    : '#475569',
                  color: '#fff',
                  border: isShotEnabled ? '1.5px solid #34d399' : '1.5px solid #64748b',
                  borderRadius: '8px',
                  fontSize: '1.05rem',
                  fontWeight: 900,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: isShotEnabled ? 'none' : 'none',
                }}
                onClick={() => sendCommand({ type: 'SET_SHOT_CLOCK_ENABLED', enabled: !isShotEnabled })}
                title={isShotEnabled ? 'Disable Shot Clock' : isShotAutoOff ? 'Shot clock off automatically (game clock ≤ shot clock). Click to turn it back on anyway.' : 'Enable Shot Clock'}
              >
                <span>{isShotEnabled ? '⚡ ON' : isShotAutoOff ? '⚪ AUTO OFF' : '⚪ OFF'}</span>
                <span style={{ fontSize: '0.74rem', color: isShotEnabled ? '#a7f3d0' : '#94a3b8', fontWeight: 700 }}>ENABLE</span>
              </button>
            </div>
          </div>

          {/* Row 2: Primary Game Clock Buttons (START / STOP / RESET - STOP IS DIRECTLY BELOW SHOT CLOCK) */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.2fr 1fr', gap: '10px', flex: '1.2 1 0', minHeight: '46px' }}>
            <button
              className="btn"
              style={{
                height: '100%',
                background: '#1f7a57',
                color: '#fff',
                border: '2px solid #34d399',
                borderRadius: '8px',
                fontWeight: 900,
                fontSize: '1.15rem',
                cursor: 'pointer',
                touchAction: 'manipulation',
                boxShadow: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
              onClick={() => {
                sendCommand({ type: 'START_GAME_CLOCK' })
                if (isShotEnabled) sendCommand({ type: 'START_SHOT_CLOCK' })
              }}
              disabled={gameClock.running}
            >
              ▶ START
            </button>
            <button
              className="btn"
              style={{
                height: '100%',
                background: '#b33a3a',
                color: '#fff',
                border: '2px solid #fca5a5',
                borderRadius: '8px',
                fontWeight: 900,
                fontSize: '1.15rem',
                cursor: 'pointer',
                touchAction: 'manipulation',
                boxShadow: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
              onClick={() => {
                sendCommand({ type: 'STOP_GAME_CLOCK' })
                sendCommand({ type: 'STOP_SHOT_CLOCK' })
              }}
              disabled={!gameClock.running}
            >
              ⏸ STOP
            </button>
            <button
              className="btn"
              style={{
                height: '100%',
                background: '#273449',
                color: '#fbbf24',
                border: '2px solid #f59e0b',
                borderRadius: '8px',
                fontWeight: 900,
                fontSize: '1.05rem',
                cursor: 'pointer',
                touchAction: 'manipulation',
                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
              }}
              onClick={() => {
                sendCommand({ type: 'RESET_GAME_CLOCK' })
                setTimeout(() => {
                  timeInputRef.current?.focus()
                  timeInputRef.current?.select()
                }, 50)
              }}
            >
              ↺ RESET
            </button>
          </div>

          {/* Row 3: Direct Time Editor */}
          <div style={{ display: 'flex', alignItems: 'stretch', gap: '6px', flex: '0.9 1 0', minHeight: '40px' }}>
            <span style={{ display: 'flex', alignItems: 'center', fontSize: '0.98rem', color: '#94a3b8', fontWeight: 800, whiteSpace: 'nowrap', paddingLeft: '4px' }}>
              SET CLOCK:
            </span>
            <input
              ref={timeInputRef}
              id="game-clock-time-input"
              type="text"
              placeholder="10:00"
              value={timeEditInput}
              onChange={(e) => setTimeEditInput(e.target.value)}
              onClick={(e) => {
                e.currentTarget.focus()
                ;(e.target as HTMLInputElement).select()
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleApplyTimeEdit()
              }}
              style={{
                width: '120px',
                height: '100%',
                padding: '2px 8px',
                background: '#07090e',
                color: '#60a5fa',
                border: '1.5px solid #60a5fa',
                borderRadius: '7px',
                fontSize: '1.35rem',
                fontFamily: 'var(--font-led, "Cursed Timer ULiL", monospace)',
                fontWeight: 900,
                textAlign: 'center',
                letterSpacing: '0.08em',
                outline: 'none',
                cursor: 'text',
                touchAction: 'manipulation',
                boxSizing: 'border-box',
              }}
              title="Type MM:SS (e.g. 10:00, 12:00, 5:00)"
            />
            <button
              type="button"
              style={{
                flex: 1,
                height: '100%',
                padding: '0 14px',
                background: '#273449',
                color: '#f1f5f9',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '7px',
                fontWeight: 900,
                fontSize: '1.08rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                touchAction: 'manipulation',
              }}
              onClick={() => handleApplyTimeEdit()}
              title="Apply entered time"
            >
              ⏱ Set Time
            </button>
          </div>

          {/* Row 5: Action Controls (4x2 Grid, 100% Filled, ZERO Gap) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gridTemplateRows: 'repeat(2, 1fr)', gap: '10px', flex: '2.8 1 0', minHeight: 0 }}>
            {/* Halftime (after Q2) or quarter break countdown on the TV; END stops it early */}
            <button
              className="btn"
              style={{ height: '100%', minHeight: '38px', padding: '2px', background: breakActive ? '#9a3232' : '#273449', color: breakActive ? '#fff' : '#fbbf24', border: breakActive ? '1.5px solid #f87171' : '1.5px solid #f59e0b', borderRadius: '7px', fontSize: '0.95rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.1 }}
              disabled={!!gs.timeout && !breakActive}
              onClick={startBreak}
              title={breakActive ? 'End the break now' : isHalftime ? 'Start the halftime countdown on the TV' : 'Start the quarter break countdown on the TV'}
            >
              {breakActive ? '⏹ END BREAK' : isHalftime ? '☕ HALFTIME' : '☕ BREAK'}
            </button>
            <button
              className="btn"
              style={{
                height: '100%',
                minHeight: '38px',
                padding: '2px',
                background: controlsLocked ? '#b33a3a' : '#1e293b',
                color: controlsLocked ? '#ffffff' : '#34d399',
                border: controlsLocked ? '2px solid #f87171' : '1.5px solid #10b981',
                borderRadius: '7px',
                fontSize: '1.05rem',
                fontWeight: 900,
                cursor: 'pointer',
                touchAction: 'manipulation',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                whiteSpace: 'nowrap',
                boxShadow: controlsLocked ? 'none' : 'none',
              }}
              onClick={() => setControlsLocked(!controlsLocked)}
              title={controlsLocked ? 'Click to Unlock Control Panel' : 'Click to Lock Control Panel against accidental touches'}
            >
              {controlsLocked ? '🔒 LOCKED' : '🔒 LOCK'}
            </button>

            <button
              className="btn"
              style={{ height: '100%', minHeight: '38px', padding: '2px', background: '#273449', color: '#f1f5f9', border: '1.5px solid #334155', borderRadius: '7px', fontSize: '1.05rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.1 }}
              onClick={() => sendCommand({ type: 'ADVANCE_PERIOD' })}
            >
              ⏭ NEXT Q
            </button>

            <button
              className="btn"
              style={{ height: '100%', minHeight: '38px', padding: '2px', background: '#273449', color: '#f1f5f9', border: '1.5px solid #334155', borderRadius: '7px', fontSize: '1.05rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.1 }}
              onClick={() => sendCommand({ type: 'SWITCH_SIDES' })}
            >
              ⇄ SWITCH
            </button>

            <button
              className="btn"
              style={{ height: '100%', minHeight: '38px', padding: '2px', background: '#273449', color: '#fbbf24', border: '1.5px solid #f59e0b', borderRadius: '7px', fontSize: '1.05rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.1 }}
              disabled={!canUndo}
              title={canUndo ? `Undo last action: ${undoDesc}` : 'Nothing to undo'}
              onClick={() => sendCommand({ type: 'UNDO' })}
            >
              ↶ UNDO
            </button>

            <button
              className="btn"
              style={{ height: '100%', minHeight: '38px', padding: '2px', background: '#273449', color: '#f1f5f9', border: '1.5px solid #334155', borderRadius: '7px', fontSize: '0.95rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.1 }}
              onClick={() => onTabChange('BOXSCORE')}
              title="Open the Box Score on Monitor 2"
            >
              📋 BOX SCORE
            </button>

            <button
              className="btn"
              style={{ height: '100%', minHeight: '38px', padding: '2px', background: '#273449', color: '#f1f5f9', border: '1.5px solid #334155', borderRadius: '7px', fontSize: '1.05rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.1 }}
              onClick={() => window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'OPEN_SCOREBOARD' })}
              title="Open Main Scoreboard TV Display"
            >
              📺 TV
            </button>

            <button
              className="btn"
              style={{ height: '100%', minHeight: '38px', padding: '2px', background: '#273449', color: '#f1f5f9', border: '1.5px solid #334155', borderRadius: '7px', fontSize: '1.05rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.1 }}
              onClick={() => window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'OPEN_STATS_CONTROL' })}
              title="Open Stats Control Panel (for multiple operators)"
            >
              📊 MONITOR 2
            </button>

            <button
              className="btn"
              style={{ height: '100%', minHeight: '38px', padding: '2px', background: '#1a6a4c', color: '#fff', border: '1.5px solid #10b981', borderRadius: '7px', fontSize: '1.05rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.1 }}
              onClick={() => window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'OPEN_SHOTCLOCK' })}
              title="Open Shot Clock TV Display"
            >
              ⏱ SHOT TV
            </button>

            <button
              className="btn"
              style={{ height: '100%', minHeight: '38px', padding: '2px', background: '#9a3232', color: '#fff', border: '1.5px solid #f87171', borderRadius: '7px', fontSize: '1.05rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.1 }}
              onClick={handleResetAll}
              title="Reset Game"
            >
              🔄 RESET
            </button>
          </div>

          {/* Row 6: Real-Time Relay & Buzzer Action Bar (Clean Grid, No Text Overflow) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'auto 1fr 0.9fr 1fr 1fr',
              alignItems: 'center',
              gap: '10px',
              width: '100%',
              padding: '2px 6px',
              flex: '0.85 1 0',
              minHeight: '34px',
              background: relayState.isBuzzing ? 'rgba(239, 68, 68, 0.25)' : 'rgba(255,255,255,0.04)',
              borderRadius: '7px',
              border: relayState.isBuzzing ? '1px solid #ef4444' : '1px solid rgba(255,255,255,0.1)',
              boxSizing: 'border-box',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '0 4px', whiteSpace: 'nowrap' }}>
              <span style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background: (relayState.connected || relayState.bridgeConnected) ? '#1f7a57' : '#64748b',
                boxShadow: (relayState.connected || relayState.bridgeConnected) ? '0 0 6px #10b981' : 'none',
                flexShrink: 0,
              }} />
              <span style={{ color: relayState.isBuzzing ? '#f87171' : '#cbd5e1', fontWeight: 800, fontSize: '0.88rem' }}>
                {relayState.isBuzzing ? 'BUZZING' : (relayState.connected || relayState.bridgeConnected) ? 'Relay OK' : 'Standby'}
              </span>
            </div>

            <button
              type="button"
              className="btn"
              style={{
                height: '100%',
                maxHeight: '30px',
                padding: '0 4px',
                background: (relayState.connected || relayState.bridgeConnected) ? '#1a6a4c' : '#1e293b',
                color: '#f1f5f9',
                border: '1px solid #334155',
                borderRadius: '5px',
                fontSize: '0.86rem',
                fontWeight: 800,
                cursor: 'pointer',
                touchAction: 'manipulation',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              onClick={() => {
                if (!relayState.connected && !relayState.bridgeConnected) {
                  relayBuzzerService.connect().catch(() => {})
                } else {
                  relayBuzzerService.disconnect().catch(() => {})
                }
              }}
            >
              {(relayState.connected || relayState.bridgeConnected) ? '🔌 DISCONN' : '🔌 USB'}
            </button>

            <button
              type="button"
              className="btn"
              style={{
                height: '100%',
                maxHeight: '30px',
                padding: '0 4px',
                background: (relayBuzzerService.getConfig().polarity || relayBuzzerService.getConfig().wiringMode) === 'NO' ? '#78350f' : '#171f2d',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.2)',
                borderRadius: '5px',
                fontSize: '0.86rem',
                fontWeight: 800,
                cursor: 'pointer',
                touchAction: 'manipulation',
                whiteSpace: 'nowrap',
              }}
              onClick={() => {
                const cur = relayBuzzerService.getConfig().polarity || relayBuzzerService.getConfig().wiringMode || 'NC'
                const next = cur === 'NC' ? 'NO' : 'NC'
                relayBuzzerService.saveConfig({ wiringMode: next, polarity: next })
              }}
              title="Toggle Relay Polarity Mode (Normally Closed vs Normally Open)"
            >
              MODE: {relayBuzzerService.getConfig().polarity || relayBuzzerService.getConfig().wiringMode || 'NC'}
            </button>

            <button
              type="button"
              className="btn"
              style={{
                height: '100%',
                maxHeight: '30px',
                padding: '0 6px',
                background: '#c4841d',
                color: '#fff',
                border: '1px solid #f59e0b',
                borderRadius: '5px',
                fontSize: '0.88rem',
                fontWeight: 800,
                cursor: 'pointer',
                touchAction: 'manipulation',
                whiteSpace: 'nowrap',
              }}
              onClick={() => {
                playBuzzerSound()
                relayBuzzerService.triggerManual(1500)
              }}
            >
              ⚡ BUZZER
            </button>

            <button
              type="button"
              className="btn"
              style={{
                height: '100%',
                maxHeight: '30px',
                padding: '0 6px',
                background: '#c4841d',
                color: '#fff',
                border: '1px solid #fbbf24',
                borderRadius: '5px',
                fontSize: '0.88rem',
                fontWeight: 800,
                cursor: 'pointer',
                touchAction: 'manipulation',
                whiteSpace: 'nowrap',
                boxShadow: 'none',
              }}
              onClick={() => playAttackSound()}
              title="Play Attack Sound (NBA Sound)"
            >
              🔊 ATTACK
            </button>
          </div>
        </div>

        {teamPad('away')}
      </div>

      {/* ── CUSTOM IN-APP RESET ALL CONFIRMATION MODAL ── */}
      {showResetModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-modal-title"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.82)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '16px',
            pointerEvents: 'auto',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowResetModal(false)
            }
          }}
        >
          <div
            style={{
              background: '#171f2d',
              border: '2px solid #ef4444',
              borderRadius: '14px',
              maxWidth: '460px',
              width: '100%',
              boxShadow: 'none',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              color: '#ffffff',
              boxSizing: 'border-box',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '10px',
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid #ef4444',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.5rem',
                  flexShrink: 0,
                }}
              >
                ⚠️
              </div>
              <div style={{ flex: 1 }}>
                <h2
                  id="reset-modal-title"
                  style={{
                    margin: 0,
                    fontSize: '1.25rem',
                    fontWeight: 900,
                    color: '#f87171',
                    letterSpacing: '0.03em',
                    textTransform: 'uppercase',
                  }}
                >
                  Reset Game to Start?
                </h2>
                <div style={{ fontSize: '0.95rem', color: '#94a3b8', marginTop: '2px' }}>
                  Confirmation required for scoreboard reset
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#64748b',
                  fontSize: '1.4rem',
                  cursor: 'pointer',
                  padding: '4px',
                  lineHeight: 1,
                }}
                title="Close"
              >
                ✕
              </button>
            </div>

            <div
              style={{
                background: 'rgba(17, 23, 35, 0.65)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '8px',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                fontSize: '0.97rem',
                color: '#cbd5e1',
                lineHeight: 1.45,
              }}
            >
              <div style={{ fontWeight: 700, color: '#f1f5f9', marginBottom: '2px' }}>
                This will reset the following game statistics:
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ color: '#ef4444' }}>●</span> Scores to <strong>0 - 0</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ color: '#ef4444' }}>●</span> Fouls to <strong>0 - 0</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ color: '#ef4444' }}>●</span> Period back to <strong>1</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ color: '#ef4444' }}>●</span> Timeouts restored
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', gridColumn: 'span 2' }}>
                  <span style={{ color: '#60a5fa' }}>●</span> Game &amp; Shot Clock to <strong>start duration</strong>
                </div>
              </div>
            </div>

            <div style={{ fontSize: '0.9rem', color: '#94a3b8', fontStyle: 'italic', padding: '0 4px' }}>
              Note: Team names, players, rosters, and configured settings will remain saved.
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                style={{
                  padding: '9px 18px',
                  background: '#1e293b',
                  color: '#e2e8f0',
                  border: '1px solid #475569',
                  borderRadius: '7px',
                  fontSize: '1rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                ✕ Cancel
              </button>
              <button
                type="button"
                onClick={() => confirmResetAll()}
                style={{
                  padding: '9px 20px',
                  background: '#b33a3a',
                  color: '#ffffff',
                  border: '1px solid #f87171',
                  borderRadius: '7px',
                  fontSize: '1rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                🔄 Yes, Reset All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default ScoreTab
