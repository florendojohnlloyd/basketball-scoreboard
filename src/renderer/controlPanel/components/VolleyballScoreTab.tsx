import React, { useState, useEffect } from 'react'
import { useControlPanelStore, sendCommand } from '../store'
import { volleyballSetWinner, volleyballSetTarget, type Player } from '@shared/types'
import { uiConfirm } from '../../shared/uiDialog'
import { relayBuzzerService, type RelayBuzzerState } from '../hardware/relayBuzzerService'
import { openBoxScoreOnMonitor2 } from '../../shared/monitor2Link'
import { TeamScorePad } from './TeamScorePad'
import './GlossyButtons.css'

/**
 * Volleyball score panel — same layout, palette and spacing as the basketball Score tab.
 * The main panel keeps scoring, serve, timeouts and set control. Per-player stats
 * (block, ace, dig, set, spike, attack, fault) are recorded on Monitor 2, which also
 * holds the volleyball Box Score.
 */

type Team = 'home' | 'away'

interface VolleyballScoreTabProps {
  selectedPlayer: { team: Team; id: string } | null
  setSelectedPlayer: (p: { team: Team; id: string } | null) => void
  setShowSubModal?: (t: Team | null) => void
  currentTab?: string
  onTabChange?: (tab: string) => void
}

// Shared palette (same values as the basketball Score tab)
const C = {
  bg: '#0b0f17',
  panel: '#171f2d',
  panelBorder: '#273449',
  neutral: '#273449',
  neutralBorder: '#334155',
  muted: '#1e293b',
  green: '#1f7a57',
  greenBorder: '#34d399',
  amber: '#c99a3a',
  amberBorder: '#fcd34d',
  red: '#b33a3a',
  redText: '#f87171',
  text: '#f1f5f9',
  sub: '#94a3b8',
}

const GAP = '12px'

const openMonitor2 = (): void => {
  void window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'OPEN_STATS_CONTROL' })
}

/** Flat panel button used across the volleyball panel */
function Pad({
  children, onClick, disabled, tone = 'neutral', size = 'md', title, style,
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  tone?: 'neutral' | 'green' | 'amber' | 'red' | 'minus' | 'off'
  size?: 'sm' | 'md' | 'lg' | 'xl'
  title?: string
  style?: React.CSSProperties
}): React.ReactElement {
  const tones: Record<string, React.CSSProperties> = {
    neutral: { background: C.neutral, color: C.text, border: `1.5px solid ${C.neutralBorder}` },
    green: { background: C.green, color: '#fff', border: `2px solid ${C.greenBorder}` },
    amber: { background: C.amber, color: '#1c1203', border: `2px solid ${C.amberBorder}` },
    red: { background: C.red, color: '#fff', border: '1.5px solid #ef4444' },
    minus: { background: C.neutral, color: C.redText, border: `2px solid ${C.neutralBorder}` },
    off: { background: C.muted, color: '#64748b', border: '1.5px solid #475569' },
  }
  const sizes = { sm: '0.85rem', md: '0.95rem', lg: '1.35rem', xl: '2rem' }
  return (
    <button
      type="button"
      className="btn"
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{
        height: '100%',
        width: '100%',
        minHeight: 0,
        borderRadius: '10px',
        fontSize: sizes[size],
        fontWeight: 900,
        letterSpacing: '0.03em',
        cursor: disabled ? 'not-allowed' : 'pointer',
        touchAction: 'manipulation',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '4px',
        whiteSpace: 'nowrap',
        boxShadow: 'none',
        padding: '4px 8px',
        ...tones[disabled && tone !== 'minus' ? 'off' : tone],
        ...(disabled && tone === 'minus' ? { opacity: 0.5 } : null),
        ...style,
      }}
    >
      {children}
    </button>
  )
}

const Small = ({ children }: { children: React.ReactNode }): React.ReactElement => (
  <span style={{ fontSize: '0.72rem', fontWeight: 800, opacity: 0.85, letterSpacing: '0.08em' }}>{children}</span>
)

export function VolleyballScoreTab(_props: VolleyballScoreTabProps): React.ReactElement {
  const gs = useControlPanelStore(s => s.gameState)
  const controlsLocked = useControlPanelStore(s => s.controlsLocked)
  const setControlsLocked = useControlPanelStore(s => s.setControlsLocked)
  const { home, away, volleyball } = gs
  const [showResetModal, setShowResetModal] = useState(false)
  const [relayState, setRelayState] = useState<RelayBuzzerState>(() => relayBuzzerService.getState())

  useEffect(() => relayBuzzerService.subscribe(s => setRelayState(s)), [])

  const handleQuickAddStartingSix = (team: Team): void => {
    const teamState = team === 'home' ? home : away
    for (let i = 1; i <= 6; i++) {
      const pl: Player = {
        id: `${team}-vb-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        number: String(teamState.players.length + i),
        name: `Player ${teamState.players.length + i}`,
        fouls: 0, points: 0, rebounds: 0, assists: 0, steals: 0, blocks: 0, fga: 0, fgm: 0,
        minutesPlayed: 0, substitutions: [], photoPath: null, active: true, fouledOut: false,
      }
      sendCommand({ type: 'ADD_PLAYER', team, player: pl })
    }
  }

  // Monitor 2 needs a roster: load a starting six for an empty team, and put six on court
  useEffect(() => {
    for (const team of ['home', 'away'] as const) {
      const list = gs[team].players
      if (list.length === 0) { handleQuickAddStartingSix(team); continue }
      if (list.length > 0 && !list.some(p => p.active)) {
        list.slice(0, 6).forEach(p => sendCommand({ type: 'TOGGLE_PLAYER_ACTIVE', team, playerId: p.id }))
      }
    }
  }, [home.players, away.players])

  if (!volleyball) {
    return <div style={{ padding: '20px', color: '#cbd5e1' }}>Volleyball state not initialized</div>
  }

  const { currentSet, setsWon, timeoutsUsed, servingTeam } = volleyball
  const matchOver = gs.gamePhase === 'post-game'
  // FIVB: 25 points (15 in set 5) with a 2-point lead
  const setWonBy = volleyballSetWinner(volleyball.pointsCurrentSet, currentSet)

  const handleNextSet = async (): Promise<void> => {
    if (matchOver) return
    if (!setWonBy) {
      const { home: h, away: a } = volleyball.pointsCurrentSet
      const ok = await uiConfirm(
        `Set ${currentSet} is not finished yet (${h}-${a}). A set ends at ${volleyballSetTarget(currentSet)} points with a 2-point lead.\n\nFinish set ${currentSet} now anyway?`,
        { title: 'Finish set early?', okText: 'Finish set', danger: true },
      )
      if (!ok) return
    }
    sendCommand({ type: 'ADVANCE_SET' })
  }
  const homeColor = home.config.color || '#3b82f6'
  const awayColor = away.config.color || '#ef4444'
  const relayOn = relayState.connected || relayState.bridgeConnected
  const relayMode = relayBuzzerService.getConfig().polarity || relayBuzzerService.getConfig().wiringMode || 'NC'

  // ── Header pieces ──
  const teamHeader = (team: Team): React.ReactElement => {
    const ts = gs[team]
    const color = team === 'home' ? homeColor : awayColor
    const toLeft = 2 - timeoutsUsed[team]
    const info = (
      <div style={{ textAlign: team === 'home' ? 'left' : 'right' }}>
        <div style={{ fontSize: '1.55rem', color, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em', lineHeight: 1.1 }}>
          {ts.config.name}
        </div>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', justifyContent: team === 'home' ? 'flex-start' : 'flex-end', marginTop: '3px' }}>
          <span style={{ fontSize: '1.1rem', color: '#cbd5e1', fontWeight: 800 }}>
            SETS: <strong style={{ color: '#fcd34d', fontSize: '1.3rem', fontWeight: 900 }}>{setsWon[team]}</strong>
          </span>
          <span style={{ fontSize: '1.1rem', color: '#cbd5e1', fontWeight: 800 }}>
            TO: <strong style={{ color: '#fcd34d', fontSize: '1.3rem', fontWeight: 900 }}>{toLeft}</strong>
          </span>
          {servingTeam === team && (
            <span style={{ fontSize: '0.78rem', fontWeight: 900, color: '#1c1203', background: C.amber, borderRadius: '5px', padding: '2px 8px', letterSpacing: '0.08em' }}>
              🏐 SERVING
            </span>
          )}
        </div>
      </div>
    )
    const score = (
      <div style={{ fontSize: '3.8rem', color: 'var(--led-red, #ef4444)', fontFamily: 'var(--font-led, "Cursed Timer ULiL", monospace)', fontWeight: 900, lineHeight: 0.9 }}>
        {ts.score}
      </div>
    )
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: team === 'home' ? 'flex-start' : 'flex-end', gap: '16px' }}>
        {team === 'home' ? <>{info}{score}</> : <>{score}{info}</>}
      </div>
    )
  }

  // ── Team side: same TeamScorePad as basketball (players & player stats are on Monitor 2) ──
  const teamPad = (team: Team): React.ReactElement => {
    const ts = gs[team]
    const serving = servingTeam === team
    return (
      <TeamScorePad
        side={team}
        name={ts.config.name}
        color={team === 'home' ? homeColor : awayColor}
        sport="volleyball"
        indicator={serving ? '🏐 SERVING' : undefined}
        action={{
          label: serving ? '🏐 SERVING' : (team === 'home' ? '◀ SET SERVE' : 'SET SERVE ▶'),
          active: serving,
          onClick: () => sendCommand({ type: 'SET_SERVING_TEAM', team: serving ? null : team }),
          title: 'Toggle serve',
        }}
        timeout={{
          remaining: 2 - timeoutsUsed[team],
          onClick: () => sendCommand({ type: 'USE_VB_TIMEOUT', team }),
          running: !!gs.timeout && gs.timeout.kind !== 'break' && gs.timeout.team === team,
          onStop: () => sendCommand({ type: 'END_TIMEOUT' }),
        }}
      />
    )
  }

  // ── Set history (centre) ──
  const setScores = volleyball.setScores ?? []
  const setChips = [1, 2, 3, 4, 5].map(n => {
    const done = setScores.find(s => s.set === n)
    const live = n === currentSet && !done
    const h = done ? done.homeScore : live ? volleyball.pointsCurrentSet.home : null
    const a = done ? done.awayScore : live ? volleyball.pointsCurrentSet.away : null
    return { n, h, a, live, done: !!done }
  })

  return (
    <div
      className="vb-score-tab"
      style={{
        display: 'flex', flexDirection: 'column', flex: 1, height: '100%', maxHeight: '100%', width: '100%',
        background: C.bg, padding: '6px 8px', gap: '8px', boxSizing: 'border-box', userSelect: 'none',
        overflow: 'hidden', position: 'relative', color: '#ffffff', pointerEvents: controlsLocked ? 'none' : 'auto',
      }}
    >
      {/* ── TOP BANNER ── */}
      <div
        style={{
          display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: '12px', padding: '6px 14px 8px', background: C.panel,
          borderRadius: '10px', border: `1.5px solid ${C.panelBorder}`, borderBottom: '2.5px solid #334155', alignItems: 'center', flexShrink: 0,
        }}
      >
        {teamHeader('home')}
        <div
          style={{
            fontSize: '2.1rem', color: '#f59e0b', fontFamily: 'var(--font-led, "Cursed Timer ULiL", monospace)', fontWeight: 900,
            background: '#07090e', padding: '4px 24px', borderRadius: '8px', border: '2px solid #f59e0b', lineHeight: 1.1, letterSpacing: '0.06em',
          }}
        >
          SET {currentSet}
        </div>
        {teamHeader('away')}
      </div>

      {/* ── MONITOR 2 TOOLBAR (same as basketball) ── */}
      <div
        style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#111723',
          border: `1px solid ${C.muted}`, borderRadius: '8px', padding: '4px 12px', flexShrink: 0, gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            onClick={openMonitor2}
            style={{ padding: '4px 12px', background: C.neutral, color: C.text, border: `1.5px solid ${C.neutralBorder}`, borderRadius: '6px', fontSize: '0.82rem', fontWeight: 800, cursor: 'pointer', touchAction: 'manipulation' }}
            title="Open Player Stats Window on Monitor 2"
          >
            📊 Open Stats Window (Monitor 2)
          </button>
          <span style={{ fontSize: '0.78rem', color: C.sub, fontWeight: 600 }}>
            🖥️ <strong>Monitor 1:</strong> Score, Serve & Sets | 🖥️ <strong>Monitor 2:</strong> Player Stats & Box Score
          </span>
        </div>
      </div>

      {/* ── MAIN 3-COLUMN AREA ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.15fr 1fr', gap: '12px', flex: '1 1 0', minHeight: 0, overflow: 'hidden' }}>
        {teamPad('home')}

        {/* ══ CENTRE CONSOLE ══ */}
        <div
          style={{
            background: C.panel, padding: '10px', borderRadius: '12px', border: `1.5px solid ${C.panelBorder}`,
            display: 'flex', flexDirection: 'column', gap: GAP, overflow: 'hidden', minHeight: 0,
          }}
        >
          {/* Set scores */}
          <div style={{ flex: '1.1 1 0', minHeight: '96px', background: '#0d121b', border: `1px solid ${C.muted}`, borderRadius: '10px', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', fontWeight: 800, color: C.sub, letterSpacing: '0.1em' }}>
              <span>SCORE PER SET</span>
              <span>BEST OF 5</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '8px', flex: 1, minHeight: 0 }}>
              {setChips.map(s => (
                <div
                  key={s.n}
                  style={{
                    borderRadius: '8px',
                    border: s.live ? '2px solid #f59e0b' : `1px solid ${C.neutralBorder}`,
                    background: s.done ? C.neutral : 'transparent',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '2px',
                    opacity: s.h === null ? 0.45 : 1,
                  }}
                >
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: s.live ? '#fcd34d' : C.sub }}>SET {s.n}</span>
                  <span style={{ fontSize: '1.05rem', fontWeight: 900, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>
                    {s.h === null ? '–' : `${s.h}-${s.a}`}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Set / court controls */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gridTemplateRows: 'repeat(3, 1fr)', gap: GAP, flex: '3 1 0', minHeight: 0 }}>
            <Pad
              tone={setWonBy && !matchOver ? 'amber' : 'green'}
              size="lg"
              disabled={matchOver}
              onClick={() => { void handleNextSet() }}
              title={setWonBy ? `Set ${currentSet} won — finish it` : 'Advance to the next set'}
              style={{ gridColumn: 'span 2', ...(setWonBy && !matchOver ? { animation: 'vb-set-won 1.1s ease-in-out infinite' } : null) }}
            >
              <span>{matchOver ? '🏆 MATCH OVER' : setWonBy ? `✓ SET ${currentSet} WON` : '⏭ NEXT SET'}</span>
              <Small>
                {matchOver
                  ? `SETS ${setsWon.home}-${setsWon.away}`
                  : setWonBy
                    ? `${gs[setWonBy].config.name} — TAP TO FINISH SET`
                    : `FINISH SET ${currentSet} · TO ${volleyballSetTarget(currentSet)}`}
              </Small>
            </Pad>
            <Pad onClick={() => sendCommand({ type: 'SWITCH_SIDES' })} title="Switch team sides">⇄ SWITCH</Pad>

            <Pad tone={controlsLocked ? 'red' : 'neutral'} onClick={() => setControlsLocked(true)} title="Lock the control panel (password required to unlock)">
              {controlsLocked ? '🔒 LOCKED' : '🔒 LOCK'}
            </Pad>
            <Pad onClick={() => sendCommand({ type: 'UNDO' })} title="Undo last action">↶ UNDO</Pad>
            <Pad onClick={openBoxScoreOnMonitor2} title="Open the Box Score on Monitor 2" size="sm">📋 BOX SCORE</Pad>

            <Pad onClick={() => window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'OPEN_SCOREBOARD' })} title="Open scoreboard TV display">📺 TV</Pad>
            <Pad onClick={openMonitor2} title="Open Monitor 2" size="sm">🖥 MONITOR 2</Pad>
            <Pad tone="red" onClick={() => setShowResetModal(true)} title="Reset volleyball match scores">🔄 RESET</Pad>
          </div>

          {/* Relay & buzzer */}
          <div
            style={{
              display: 'grid', gridTemplateColumns: 'auto 1fr 1fr 1.2fr', alignItems: 'center', gap: '10px', padding: '6px 8px',
              flex: '0 0 auto', height: '52px', boxSizing: 'border-box',
              background: relayState.isBuzzing ? 'rgba(179, 58, 58, 0.25)' : 'rgba(255,255,255,0.04)',
              borderRadius: '8px', border: relayState.isBuzzing ? '1px solid #b33a3a' : '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '0 4px', whiteSpace: 'nowrap' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: relayOn ? '#1f7a57' : '#64748b', flexShrink: 0 }} />
              <span style={{ color: relayState.isBuzzing ? C.redText : '#cbd5e1', fontWeight: 800, fontSize: '0.76rem' }}>
                {relayState.isBuzzing ? 'BUZZING' : relayOn ? 'Relay OK' : 'Standby'}
              </span>
            </div>
            <Pad
              size="sm"
              onClick={() => { (relayOn ? relayBuzzerService.disconnect() : relayBuzzerService.connect()).catch(() => {}) }}
              style={relayOn ? { background: '#1f7a57', border: '1.5px solid #34d399', color: '#fff' } : undefined}
            >
              {relayOn ? '🔌 DISCONN' : '🔌 USB'}
            </Pad>
            <Pad
              size="sm"
              onClick={() => {
                const next = relayMode === 'NC' ? 'NO' : 'NC'
                relayBuzzerService.saveConfig({ wiringMode: next, polarity: next })
              }}
              title="Toggle relay polarity (Normally Closed / Normally Open)"
            >
              MODE: {relayMode}
            </Pad>
            <Pad size="sm" tone="amber" onClick={() => relayBuzzerService.triggerManual(1500)}>⚡ BUZZER</Pad>
          </div>
        </div>

        {teamPad('away')}
      </div>

      {/* ── RESET CONFIRMATION ── */}
      {showResetModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="vb-reset-title"
          style={{
            position: 'fixed', inset: 0, zIndex: 99999, backgroundColor: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', pointerEvents: 'auto',
          }}
          onClick={e => { if (e.target === e.currentTarget) setShowResetModal(false) }}
        >
          <div
            style={{
              backgroundColor: '#111723', border: '1.5px solid rgba(179, 58, 58, 0.6)', borderRadius: '16px', padding: '28px 32px',
              maxWidth: '480px', width: '100%', color: '#ffffff', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '18px',
            }}
          >
            <div style={{ fontSize: '2.6rem', lineHeight: 1 }}>⚠️</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <h2 id="vb-reset-title" style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800, color: C.redText }}>RESET GAME TO START?</h2>
              <p style={{ margin: 0, fontSize: '0.95rem', color: C.sub }}>Confirmation required for scoreboard reset</p>
            </div>
            <div style={{ background: 'rgba(17, 23, 35, 0.8)', border: '1px solid rgba(148, 163, 184, 0.2)', borderRadius: '10px', padding: '16px 18px', textAlign: 'left' }}>
              <div style={{ fontSize: '0.95rem', fontWeight: 700, marginBottom: '12px' }}>This will reset the following game statistics:</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '0.9rem', color: '#cbd5e1' }}>
                <span>● Scores to <strong style={{ color: '#fff' }}>0 - 0</strong></span>
                <span>● Sets to <strong style={{ color: '#fff' }}>0 - 0</strong></span>
                <span>● Set back to <strong style={{ color: '#fff' }}>1</strong></span>
                <span>● Timeouts restored</span>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b', fontStyle: 'italic', textAlign: 'left' }}>
              Note: Team names, players, rosters, and configured settings will remain saved.
            </p>
            <div style={{ display: 'flex', gap: GAP, marginTop: '6px', height: '52px' }}>
              <Pad onClick={() => setShowResetModal(false)} style={{ flex: 1 }}>✕ Cancel</Pad>
              <Pad tone="red" style={{ flex: 1 }} onClick={() => { sendCommand({ type: 'NEW_VOLLEYBALL_GAME', clearTeams: false }); setShowResetModal(false) }}>
                🔄 Yes, Reset All
              </Pad>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default VolleyballScoreTab
