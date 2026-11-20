import { uiConfirm, uiAlert } from '../shared/uiDialog'
import React, { useState, useEffect } from 'react'
import { useControlPanelStore, sendCommand } from './store'
import type { UserSession } from './store'
import type { Player, Liga, LigaTeam, GameLogRecord, SyncRecord } from '@shared/types'
import { SCOREBOARD_EVENT, SCOREBOARD_QUERY } from '@shared/types'
import { SportSelector } from './components/SportSelector'
import SyncConflictDialog from './components/SyncConflictDialog'
import { TeamRosterModal } from './components/TeamRosterModal'
import { ScoreTab } from './components/ScoreTab'
import { VolleyballScoreTab } from './components/VolleyballScoreTab'
import { getImageUrl, readFileAsDataUrl } from '../shared/imageUtils'
import { LoginScreen } from './components/LoginScreen'
import AdvancedMetricsPanel from './components/AdvancedMetricsPanel'
import GameHistoryView from './components/GameHistoryView'
import SeasonStatsView from './components/SeasonStatsView'
import LeaderboardsView from './components/LeaderboardsView'
import { openBoxScoreOnMonitor2 } from '../shared/monitor2Link'
import ScheduleManagementView from './components/ScheduleManagementView'
import StaffManagementView from './components/StaffManagementView'
import AuditLogView from './components/AuditLogView'
import UserManagementView from './components/UserManagementView'
import BackupPanel from './components/BackupPanel'
import TournamentManager from './components/TournamentManager'
import { TimeoutSettings } from './components/TimeoutSettings'
import { RelayBuzzerSettings } from './components/RelayBuzzerSettings'
import { ColorLayoutSettings } from './components/ColorLayoutSettings'
import MobileViewerPanel from './components/MobileViewerPanel'
import RemoteStatsPanel from './components/RemoteStatsPanel'
import { ControlLockOverlay } from './components/ControlLockOverlay'
import { NavIcon } from './components/NavIcon'
import { LegendModal } from './components/LegendModal'
import './components/TournamentTab.css'
import fitnessLogo from '@renderer/shared/images/fitness-logo-dark.png'
import './App.css'
import './audio/audioEngine'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type Tab = 'SCORE' | 'ROSTER' | 'BRANDING' | 'HISTORY' | 'SEASON' | 'LEADERS' | 'AUDIT' | 'SETTINGS' | 'TOURNAMENT'
type AppScreen = 'sport-selector' | 'liga-picker' | 'liga-manage' | 'matchup-picker' | 'control-panel'

interface LigaSummary { id: string; name: string; year: number; teamCount: number; sport?: 'basketball' | 'volleyball' }

/**
 * Sport of a liga. Ligas created before the `sport` field existed fall back to
 * their name ("Volleyball League" → volleyball), then to basketball.
 */
function ligaSport(l: { name: string; sport?: 'basketball' | 'volleyball' }): 'basketball' | 'volleyball' {
  if (l.sport) return l.sport
  return /volley/i.test(l.name) ? 'volleyball' : 'basketball'
}

function sportIcon(sport: 'basketball' | 'volleyball'): string {
  return sport === 'volleyball' ? '🏐' : '🏀'
}

/** A pending sync conflict waiting for operator resolution. */
interface SyncConflictItem {
  conflictId: string
  local: SyncRecord
  remote: SyncRecord
}

// Helper: period snapshots for the game log, with the current (last) period's
// final score refreshed so the last quarter / OT is always recorded.
function withFinalPeriodSnapshot(gs: import('@shared/types').GameState): import('@shared/types').PeriodSnapshot[] {
  const current = gs.period.current
  const others = (gs.periodSnapshots ?? []).filter(s => s.period !== current)
  const snap = (team: 'home' | 'away'): import('@shared/types').PeriodSnapshot => ({
    period: current,
    teamId: team,
    teamScore: gs[team].score,
    playerSnapshots: gs[team].players.map(p => ({
      points: p.points, rebounds: p.rebounds, assists: p.assists, steals: p.steals,
      blocks: p.blocks, fga: p.fga, fgm: p.fgm, fouls: p.fouls, active: p.active,
      jerseyNumber: p.number || null, photoPath: p.photoPath ?? null,
      minutesPlayed: p.minutesPlayed, substitutions: p.substitutions,
    })),
  })
  return [...others, snap('home'), snap('away')]
}

// Helper: Build playerStats map from current GameState for game log record
function buildPlayerStats(gs: import('@shared/types').GameState): Record<string, import('@shared/types').PlayerStats> {
  const stats: Record<string, import('@shared/types').PlayerStats> = {}
  for (const team of ['home', 'away'] as const) {
    for (const p of gs[team].players) {
      stats[p.id] = {
        points: p.points,
        rebounds: p.rebounds,
        assists: p.assists,
        steals: p.steals,
        blocks: p.blocks,
        fga: p.fga,
        fgm: p.fgm,
        fouls: p.fouls,
        active: p.active,
        jerseyNumber: p.number || null,
        photoPath: p.photoPath ?? null,
        minutesPlayed: p.minutesPlayed,
        substitutions: p.substitutions ?? [],
      }
    }
  }
  return stats
}

// ---------------------------------------------------------------------------
// APP WRAPPER (Login → Liga Picker → Matchup → Control Panel)
// ---------------------------------------------------------------------------
function App(): React.ReactElement {
  const session = useControlPanelStore(s => s.session)
  const setSession = useControlPanelStore(s => s.setSession)

  function handleLogin(user: { id: string; username: string; role: string }): void {
    setSession(user as UserSession)
  }

  async function handleLogout(): Promise<void> {
    await window.electron.ipcRenderer.invoke(SCOREBOARD_QUERY, { type: 'AUTH_LOGOUT' })
    setSession(null)
  }

  if (session === null) {
    // Event mode: PLAY button instead of username/password (see shared/featureFlags.ts)
    // LoginScreen keeps the court game; in event mode it shows a PLAY button instead of the form
    return <LoginScreen onLogin={handleLogin} />
  }

  return <AuthenticatedApp session={session} onLogout={handleLogout} />
}

// ---------------------------------------------------------------------------
// AUTHENTICATED APP (Liga Picker → Matchup → Control Panel)
// ---------------------------------------------------------------------------
function AuthenticatedApp({ session: _session, onLogout }: { session: UserSession; onLogout: () => void }): React.ReactElement {
  const [screen, setScreen] = useState<AppScreen>('sport-selector')
  const [selectedSport, setSelectedSport] = useState<'basketball' | 'volleyball'>('basketball')
  const [ligas, setLigas] = useState<LigaSummary[]>([])
  const [currentLiga, setCurrentLiga] = useState<Liga | null>(null)
  const [newLigaName, setNewLigaName] = useState('')
  const [teamA, setTeamA] = useState<string>('')
  const [teamB, setTeamB] = useState<string>('')
  const [matchError, setMatchError] = useState('')
  const [rosterTeam, setRosterTeam] = useState<LigaTeam | null>(null)
  const [showScheduleView, setShowScheduleView] = useState(false)
  const [showStaffView, setShowStaffView] = useState(false)
  const [savePrompt, setSavePrompt] = useState<{
    homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; ligaId: string | null
  } | null>(null)

  // Sync conflict queue (Requirement 30, Task 67)
  // Multiple conflicts can arrive before the first is resolved; queue them.
  const [syncConflicts, setSyncConflicts] = useState<SyncConflictItem[]>([])

  // Load ligas on mount
  useEffect(() => { refreshLigas() }, [])

  // Support Ctrl+Shift+R / Ctrl+R / F5 hard reload from anywhere in the app
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCmdOrCtrl = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      if ((isCmdOrCtrl && key === 'r') || e.key === 'F5') {
        e.preventDefault()
        window.location.reload()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])



  // Listen for SAVE_GAME_LOG_PROMPT event from main process (Requirement 18)
  // Also listens for SYNC_CONFLICT events (Requirement 30, Task 67)
  useEffect(() => {
    function handleEvent(raw: unknown): void {
      const event = raw as { type: string; [k: string]: unknown }
      if (event.type === 'SAVE_GAME_LOG_PROMPT') {
        setSavePrompt({
          homeTeam: event.homeTeam as string,
          awayTeam: event.awayTeam as string,
          homeScore: event.homeScore as number,
          awayScore: event.awayScore as number,
          ligaId: event.ligaId as string | null,
        })
      }
      // Sync conflict: queue so operator can resolve one at a time (Req 30.6)
      if (event.type === 'SYNC_CONFLICT') {
        const item: SyncConflictItem = {
          conflictId: event.conflictId as string,
          local: event.local as SyncRecord,
          remote: event.remote as SyncRecord,
        }
        setSyncConflicts(prev => [...prev, item])
      }
    }
    window.electron.ipcRenderer.on(SCOREBOARD_EVENT, handleEvent)
    return () => { /* cleanup handled by renderer lifecycle */ }
  }, [])

  async function handleSaveAndNewGame(): Promise<void> {
    if (!savePrompt) return
    const gs = useControlPanelStore.getState().gameState
    // Build game log record from current state
    const record: GameLogRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ligaId: gs.ligaId ?? '',
      date: new Date().toISOString(),
      homeTeam: gs.home.config.name,
      awayTeam: gs.away.config.name,
      finalScores: { home: gs.home.score, away: gs.away.score },
      playerStats: buildPlayerStats(gs),
      events: gs.events,
      periodSnapshots: withFinalPeriodSnapshot(gs),
    }
    if (gs.ligaId) {
      await window.electron.ipcRenderer.invoke('scoreboard:query', {
        type: 'GAME_LOG_SAVE',
        record,
      })
    }
    // Now confirm the new game
    await window.electron.ipcRenderer.invoke('scoreboard:query', {
      type: 'NEW_GAME_CONFIRMED',
      clearTeams: false,
    })
    setSavePrompt(null)
  }

  async function handleDiscardAndNewGame(): Promise<void> {
    await window.electron.ipcRenderer.invoke('scoreboard:query', {
      type: 'NEW_GAME_CONFIRMED',
      clearTeams: false,
    })
    setSavePrompt(null)
  }

  function handleCancelNewGame(): void {
    setSavePrompt(null)
  }

  // Sync conflict resolution: remove the resolved conflict from the queue (Req 30, Task 67)
  function handleSyncConflictResolved(conflictId: string, _choice: 'local' | 'remote'): void {
    setSyncConflicts(prev => prev.filter(c => c.conflictId !== conflictId))
  }

  function refreshLigas(): void {
    window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'LIGA_LIST' })
      .then((result: unknown) => setLigas(result as LigaSummary[]))
      .catch(() => {})
  }

  // ══════════════════════════════════════════
  // SCREEN: SPORT SELECTOR
  // ══════════════════════════════════════════
  if (screen === 'sport-selector') {
    return (
      <SportSelector onSelectSport={(sportId) => {
        setSelectedSport(sportId as 'basketball' | 'volleyball')
        setScreen('liga-picker')
      }} />
    )
  }

  // ══════════════════════════════════════════
  // SCREEN: LIGA PICKER
  // ══════════════════════════════════════════
  if (screen === 'liga-picker') {
    return (
      <div className="liga-picker">
        <div className="liga-picker__card">
          <div className="liga-picker__logo-img">
            <img src={fitnessLogo} alt="Fitness Exclusive" className="liga-picker__brand-img" />
          </div>
          <div className="liga-picker__sport-badge">
            <span>{selectedSport === 'volleyball' ? '🏐 VOLLEYBALL' : '🏀 BASKETBALL'} SCOREBOARD SYSTEM</span>
            <button
              type="button"
              className="liga-picker__sport-switch"
              onClick={() => setScreen('sport-selector')}
              title="Change Sport"
            >
              Change Sport ▾
            </button>
          </div>

          <div className="liga-picker__actions">
            {/* NEW LIGA */}
            <div className="liga-picker__new">
              <input
                className="liga-picker__inp"
                placeholder="Liga Name (e.g. MCBL 2026)"
                value={newLigaName}
                onChange={e => setNewLigaName(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter' && newLigaName.trim()) {
                    const result = await window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'LIGA_CREATE', name: newLigaName.trim(), year: new Date().getFullYear(), sport: selectedSport }) as any
                    if (result?.success) {
                      setCurrentLiga(result.liga)
                      setNewLigaName('')
                      setScreen('liga-manage')
                      refreshLigas()
                    }
                  }
                }}
              />
              <button
                type="button"
                className="liga-picker__new-btn"
                disabled={!newLigaName.trim()}
                onClick={async () => {
                  const result = await window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'LIGA_CREATE', name: newLigaName.trim(), year: new Date().getFullYear(), sport: selectedSport }) as any
                  if (result?.success) {
                    setCurrentLiga(result.liga)
                    setNewLigaName('')
                    setScreen('liga-manage')
                    refreshLigas()
                  }
                }}
              >
                + NEW LIGA
              </button>
            </div>

            {/* LOAD LIGA */}
            {ligas.length > 0 && (
              <div className="liga-picker__list">
                <h3>📁 Load Existing Liga</h3>
                {ligas.map(l => (
                  <div key={l.id} className="liga-picker__liga-row">
                    <button
                      type="button"
                      className="liga-picker__liga-btn"
                      onClick={async () => {
                        const result = await window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'LIGA_LOAD', id: l.id }) as any
                        if (result?.success) {
                          setCurrentLiga(result.liga)
                          setScreen('matchup-picker')
                        } else {
                          void uiAlert(result?.error ?? 'Failed to load liga')
                        }
                      }}
                    >
                      <span className="liga-picker__liga-name">{l.name} <span className="liga-picker__liga-year">({l.year})</span></span>
                      <span className="liga-picker__liga-teams">{l.teamCount} {l.teamCount === 1 ? 'team' : 'teams'}</span>
                    </button>
                    <button
                      type="button"
                      className="liga-picker__liga-del"
                      title={`Delete ${l.name}`}
                      onClick={async () => {
                        if (!await uiConfirm(`Delete "${l.name}"?\n\nThis will permanently remove this liga and all its data.`)) return
                        await window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'LIGA_DELETE', id: l.id })
                        // Also reset game state so deleted liga data doesn't persist
                        sendCommand({ type: 'NEW_GAME', clearTeams: true })
                        refreshLigas()
                      }}
                    >✕</button>
                  </div>
                ))}
              </div>
            )}

            {/* TRIAL MODE */}
            <div className="liga-picker__trial-group">
              <button
                type="button"
                className="liga-picker__trial-btn"
                onClick={() => {
                  if (selectedSport === 'volleyball') {
                    sendCommand({ type: 'NEW_VOLLEYBALL_GAME', clearTeams: false })
                  } else {
                    sendCommand({ type: 'NEW_GAME', clearTeams: false })
                  }
                  setScreen('control-panel')
                }}
              >
                <span>⚡</span> TRIAL MODE (QUICK GAME)
              </button>
              <p className="liga-picker__trial-hint">Trial mode: keeps teams, resets scores</p>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ══════════════════════════════════════════
  // SCREEN: LIGA MANAGE (Add teams)
  // ══════════════════════════════════════════
  if (screen === 'liga-manage' && currentLiga) {
    // Staff Management full-screen view (Requirement 26)
    if (showStaffView) {
      return (
        <StaffManagementView
          ligaId={currentLiga.id}
          ligaName={currentLiga.name}
          onClose={() => setShowStaffView(false)}
        />
      )
    }

    // Schedule Management full-screen view (Requirement 24)
    if (showScheduleView) {
      return (
        <ScheduleManagementView
          ligaId={currentLiga.id}
          ligaName={currentLiga.name}
          teams={currentLiga.teams}
          onClose={() => setShowScheduleView(false)}
        />
      )
    }

    return (
      <div className="liga-manage">
        <div className="liga-manage__header">
          <h2>{currentLiga.name} ({currentLiga.year})</h2>
          <button className="btn btn--dark" onClick={() => setScreen('matchup-picker')}>→ Start Matchup</button>
          <button className="btn btn--dark" onClick={() => setShowScheduleView(true)}>📅 Schedule</button>
          <button className="btn btn--dark" onClick={() => setShowStaffView(true)}>👥 Staff</button>
          <button className="btn btn--dark" onClick={() => { setCurrentLiga(null); setScreen('liga-picker'); refreshLigas() }}>← Back</button>
        </div>

        <div className="liga-manage__teams">
          <h3>Registered Teams ({currentLiga.teams.length})</h3>
          {currentLiga.teams.map(t => (
            <div
              key={t.id}
              className="liga-manage__team-row liga-manage__team-row--clickable"
              onClick={() => setRosterTeam(t)}
              role="button"
              tabIndex={0}
              onKeyDown={e => e.key === 'Enter' && setRosterTeam(t)}
              aria-label={`Edit ${t.name} roster`}
            >
              <span className="liga-manage__team-name">{t.name}</span>
              <span className="liga-manage__team-players">
                {t.players.length > 0
                  ? `${t.players.length} player${t.players.length !== 1 ? 's' : ''}`
                  : '0 players'}
                <span className="liga-manage__team-arrow">›</span>
              </span>
            </div>
          ))}

          <div className="liga-manage__add">
            <input
              id="new-team-name"
              className="liga-picker__inp"
              placeholder="New Team Name"
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  const nameEl = e.currentTarget
                  const name = nameEl.value.trim()
                  if (!name) return
                  const teamIndex = currentLiga.teams.length
                  const teamColor = teamIndex === 0 ? '#60a5fa' : teamIndex === 1 ? '#ef4444' : '#1e3a8a'
                  const result = await window.electron.ipcRenderer.invoke('scoreboard:query', {
                    type: 'LIGA_ADD_TEAM',
                    ligaId: currentLiga.id,
                    team: { name, color: teamColor, logoPath: null, playerImagePath: null, players: [] }
                  }) as any
                  if (result?.success) {
                    const reload = await window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'LIGA_LOAD', id: currentLiga.id }) as any
                    if (reload?.success) setCurrentLiga(reload.liga)
                    nameEl.value = ''
                  }
                }
              }}
            />
            <button className="btn btn--green" onClick={async () => {
              const nameEl = document.getElementById('new-team-name') as HTMLInputElement
              const name = nameEl.value.trim()
              if (!name) return
              const teamIndex = currentLiga.teams.length
              const teamColor = teamIndex === 0 ? '#60a5fa' : teamIndex === 1 ? '#ef4444' : '#1e3a8a'
              const result = await window.electron.ipcRenderer.invoke('scoreboard:query', {
                type: 'LIGA_ADD_TEAM',
                ligaId: currentLiga.id,
                team: { name, color: teamColor, logoPath: null, playerImagePath: null, players: [] }
              }) as any
              if (result?.success) {
                // Reload liga
                const reload = await window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'LIGA_LOAD', id: currentLiga.id }) as any
                if (reload?.success) setCurrentLiga(reload.liga)
                nameEl.value = ''
              }
            }}>+ Add Team</button>
          </div>
        </div>

        {/* Roster modal */}
        {rosterTeam && currentLiga && (
          <TeamRosterModal
            team={rosterTeam}
            ligaId={currentLiga.id}
            onClose={() => setRosterTeam(null)}
            onUpdated={async () => {
              const reload = await window.electron.ipcRenderer.invoke('scoreboard:query', {
                type: 'LIGA_LOAD', id: currentLiga.id
              }) as any
              if (reload?.success) {
                setCurrentLiga(reload.liga)
                // Keep rosterTeam in sync with fresh data
                const fresh = reload.liga.teams.find((t: LigaTeam) => t.id === rosterTeam.id)
                if (fresh) setRosterTeam(fresh)
              }
            }}
          />
        )}
      </div>
    )
  }

  // ══════════════════════════════════════════
  // SCREEN: MATCHUP PICKER (Team A vs Team B)
  // ══════════════════════════════════════════
  if (screen === 'matchup-picker' && currentLiga) {
    const teams = currentLiga.teams
    return (
      <div className="matchup">
        <div className="matchup__card">
          <h2 className="matchup__title">{currentLiga.name}</h2>
          <p className="matchup__sub">Select today's matchup</p>

          <div className="matchup__pickers">
            <div className="matchup__pick">
              <label>Team A (Home)</label>
              <select className="matchup__select" value={teamA} onChange={e => { setTeamA(e.target.value); setMatchError('') }}>
                <option value="">— Select Team —</option>
                {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>

            <div className="matchup__vs">VS</div>

            <div className="matchup__pick">
              <label>Team B (Away)</label>
              <select className="matchup__select" value={teamB} onChange={e => { setTeamB(e.target.value); setMatchError('') }}>
                <option value="">— Select Team —</option>
                {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          </div>

          {matchError && <div className="matchup__error">{matchError}</div>}

          <button className="btn btn--green btn--lg matchup__start" onClick={() => {
            // Validation
            if (!teamA || !teamB) { setMatchError('Please select both teams'); return }
            if (teamA === teamB) { setMatchError('Team A and Team B cannot be the same team'); return }
            const tA = teams.find(t => t.id === teamA)!
            const tB = teams.find(t => t.id === teamB)!
            if (tA.players.length < 5) { setMatchError(`${tA.name} needs at least 5 players`); return }
            if (tB.players.length < 5) { setMatchError(`${tB.name} needs at least 5 players`); return }

            // Load teams into game state
            const makePlayers = (lp: typeof tA.players): Player[] =>
              lp.map((p, i) => ({
                id: p.id, number: p.number, name: p.name,
                fouls: 0, points: 0, rebounds: 0, assists: 0,
                steals: 0, blocks: 0, fga: 0, fgm: 0,
                minutesPlayed: 0, substitutions: [], photoPath: null,
                active: i < 5, fouledOut: false,
              }))

            sendCommand({
              type: 'LOAD_LIGA_TEAMS',
              home: {
                config: { name: tA.name, color: tA.color, logoPath: tA.logoPath, playerImagePath: tA.playerImagePath },
                players: makePlayers(tA.players),
              },
              away: {
                config: { name: tB.name, color: tB.color, logoPath: tB.logoPath, playerImagePath: tB.playerImagePath },
                players: makePlayers(tB.players),
              },
              ligaId: currentLiga.id,
              ligaName: currentLiga.name,
            })

            // Start appropriate game type based on selected sport
            if (selectedSport === 'volleyball') {
              sendCommand({ type: 'NEW_VOLLEYBALL_GAME', clearTeams: false })
            } else {
              sendCommand({ type: 'NEW_GAME', clearTeams: false })
            }

            setScreen('control-panel')
          }}>{sportIcon(selectedSport)} START GAME</button>

          <div className="matchup__back-row">
            <button className="btn btn--dark" onClick={() => setScreen('liga-manage')}>⚙ Manage Teams</button>
            <button className="btn btn--dark" onClick={() => { setCurrentLiga(null); setScreen('liga-picker') }}>← Back</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <>
      <ControlPanel
        onBack={() => setScreen(currentLiga ? 'matchup-picker' : 'liga-picker')}
        onSelectSportScreen={() => setScreen('sport-selector')}
        onLogout={onLogout}
        ligaId={currentLiga?.id ?? null}
        ligaName={currentLiga?.name ?? null}
        onSelectLiga={(liga) => setCurrentLiga(liga)}
        ligas={ligas}
        refreshLigas={refreshLigas}
        selectedSport={selectedSport}
      />

      {/* Save Game Log Prompt (Requirement 18) */}
      {savePrompt && (
        <div className="sub-modal" role="dialog" aria-label="Save game log">
          <div className="sub-modal__content" style={{ maxWidth: 380 }}>
            <h3 style={{ color: '#f59e0b', marginBottom: 12 }}>Save Game Log?</h3>
            <p style={{ color: '#e2e8f0', fontSize: '0.85rem', marginBottom: 16 }}>
              {savePrompt.homeTeam} {savePrompt.homeScore} — {savePrompt.awayScore} {savePrompt.awayTeam}
            </p>
            <p style={{ color: '#94a3b8', fontSize: '0.78rem', marginBottom: 16 }}>
              Would you like to save this game log before starting a new game?
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn--green" onClick={handleSaveAndNewGame}>Save &amp; New Game</button>
              <button className="btn btn--dark" onClick={handleDiscardAndNewGame}>Discard</button>
              <button className="btn btn--red" onClick={handleCancelNewGame}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Sync Conflict Resolution Dialog (Requirement 30, Task 67)
          Shows the first queued conflict; subsequent conflicts wait until this is resolved.
          While this dialog is open, the OfflineSyncService continues syncing non-conflicting records. */}
      {syncConflicts.length > 0 && (
        <SyncConflictDialog
          conflictId={syncConflicts[0].conflictId}
          local={syncConflicts[0].local}
          remote={syncConflicts[0].remote}
          onResolved={handleSyncConflictResolved}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// CONTROL PANEL
// ---------------------------------------------------------------------------
function ControlPanel({
  onBack,
  onSelectSportScreen,
  ligaId,
  ligaName,
  onSelectLiga,
  ligas,
  refreshLigas,
  selectedSport: _selectedSport,
  onLogout,
}: {
  onBack: () => void
  onSelectSportScreen?: () => void
  ligaId: string | null
  ligaName?: string | null
  onSelectLiga: (liga: Liga) => void
  ligas: LigaSummary[]
  refreshLigas: () => void
  selectedSport?: 'basketball' | 'volleyball'
  onLogout?: () => void
}): React.ReactElement {
  const gsLigaId = useControlPanelStore(s => s.gameState.ligaId)
  const gsLigaName = useControlPanelStore(s => s.gameState.ligaName)
  const [selectedLigaId, setSelectedLigaId] = useState<string | null>(ligaId || gsLigaId || null)
  const [currentLigaName, setCurrentLigaName] = useState<string | null>(ligaName || gsLigaName || null)
  const [tabLigaName, setTabLigaName] = useState('')

  useEffect(() => {
    if (ligaId) setSelectedLigaId(ligaId)
    if (ligaName) setCurrentLigaName(ligaName)
  }, [ligaId, ligaName])

  const effectiveLigaId = selectedLigaId || gsLigaId || null

  const [tab, setTab] = useState<Tab>('SCORE')
  const [showSubModal, setShowSubModal] = useState<'home' | 'away' | null>(null)
  const [selectedPlayer, setSelectedPlayer] = useState<{ team: 'home' | 'away'; id: string } | null>(null)
  const [showUserManagement, setShowUserManagement] = useState(false)
  const [showSportModal, setShowSportModal] = useState(false)
  const [showLegend, setShowLegend] = useState(false)
  const [rosterNotice, setRosterNotice] = useState<{ team: 'home' | 'away'; text: string } | null>(null)
  const [pickingTournamentLiga, setPickingTournamentLiga] = useState(false)
  const session = useControlPanelStore(s => s.session)
  const controlsLocked = useControlPanelStore(s => s.controlsLocked)
  const setControlsLocked = useControlPanelStore(s => s.setControlsLocked)

  // While locked, make the whole control panel inert (no taps AND no keyboard
  // focus), so the only way back in is the password overlay rendered on <body>.
  const cpRef = React.useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = cpRef.current
    if (!el) return
    if (controlsLocked) el.setAttribute('inert', '')
    else el.removeAttribute('inert')
  }, [controlsLocked])

  // Swipe navigation
  const touchStartRef = React.useRef<{ x: number; y: number } | null>(null)
  const ALL_TABS: Tab[] = ['SCORE', 'ROSTER', 'BRANDING', 'HISTORY', 'SEASON', 'LEADERS', 'AUDIT', 'SETTINGS', 'TOURNAMENT']
  // AUDIT tab only visible to Admin/Scorekeeper (Requirement 31)
  const canViewAudit = session?.role === 'Admin' || session?.role === 'Scorekeeper'
  const TABS = canViewAudit ? ALL_TABS : ALL_TABS.filter(t => t !== 'AUDIT')

  function handleTouchStart(e: React.TouchEvent): void {
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  function handleTouchEnd(e: React.TouchEvent): void {
    if (!touchStartRef.current) return
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y
    touchStartRef.current = null
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 80) {
      const idx = TABS.indexOf(tab)
      if (dx < 0 && idx < TABS.length - 1) setTab(TABS[idx + 1]) // swipe left → next
      if (dx > 0 && idx > 0) setTab(TABS[idx - 1])               // swipe right → prev
    }
  }

  const gs = useControlPanelStore(s => s.gameState)

  // BOXSCORE now lives on Monitor 2 (the stats operator manages player stats there)
  function handleTabChange(newTab: string): void {
    if (newTab === 'BOXSCORE') {
      openBoxScoreOnMonitor2()
    } else {
      setTab(newTab as Tab)
    }
  }

  return (
    <div
      ref={cpRef}
      className="cp"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      style={{
        background: '#0b0f17',
        position: 'relative',
        pointerEvents: controlsLocked ? 'none' : 'auto',
      }}
    >

      {/* ── NAV BAR ── */}
      <nav className="cp-tabs" aria-label="Control panel sections">
        <div className="cp-tabs__list">
          {TABS.map(t => (
            <button
              key={t}
              type="button"
              className={`cp-tabs__btn${tab === t ? ' cp-tabs__btn--active' : ''}`}
              aria-current={tab === t ? 'page' : undefined}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="cp-tabs__actions">
          {/* Global touchscreen lock — unlocking requires the signed-in user's password */}
          <button
            type="button"
            className="cp-tabs__action cp-tabs__action--lock"
            onClick={() => setControlsLocked(true)}
            title="Lock the control panel (password required to unlock)"
          >
            <NavIcon name="lock" />
            <span>Lock</span>
          </button>
          <span className="cp-tabs__divider" aria-hidden="true" />
          <button
            type="button"
            className="cp-tabs__action"
            onClick={() => window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'OPEN_SCOREBOARD' })}
            title="Open the TV scoreboard display"
          >
            <NavIcon name="tv" />
            <span>TV</span>
          </button>
          <button
            type="button"
            className="cp-tabs__action"
            onClick={() => setShowLegend(true)}
            title="What the abbreviations and button colors mean"
          >
            <NavIcon name="legend" />
            <span>Legend</span>
          </button>
          <button type="button" className="cp-tabs__action" onClick={onBack} title="Back to Liga">
            <NavIcon name="back" />
            <span>Liga</span>
          </button>
          {onLogout && (
            <button type="button" className="cp-tabs__action cp-tabs__action--danger" onClick={onLogout} title="Log out">
              <NavIcon name="logout" />
              <span>Logout</span>
            </button>
          )}
          <button
            type="button"
            className="cp-tabs__action cp-tabs__action--accent"
            onClick={() => setShowSportModal(true)}
            title="Return to sport selection"
          >
            <NavIcon name="sport" />
            <span>Select Sport</span>
          </button>
        </div>
      </nav>


      {/* ── SCORE TAB — per-button editable ── */}
      {tab === 'SCORE' && (
        <SafeWrap name="Score" resetKey={tab}>
          {gs.sport === 'volleyball'
            ? <VolleyballScoreTab selectedPlayer={selectedPlayer} setSelectedPlayer={setSelectedPlayer} setShowSubModal={setShowSubModal} currentTab={tab} onTabChange={handleTabChange} />
            : <ScoreTab selectedPlayer={selectedPlayer} setSelectedPlayer={setSelectedPlayer} setShowSubModal={setShowSubModal} currentTab={tab} onTabChange={handleTabChange} />}
        </SafeWrap>
      )}

      {/* ── ROSTER TAB ── */}
      {tab === 'ROSTER' && (
        <div className="roster-tab" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          <SafeWrap name="Roster" resetKey={tab}>
            {(['home', 'away'] as const).map(team => {
            const t = gs[team]
            // On-court limit: 5 (basketball) / 6 (volleyball). A full court must bench someone first.
            const onCourtLimit = gs.sport === 'volleyball' ? 6 : 5
            const onCourt = t.players.filter(x => x.active).length
            const courtFull = onCourt >= onCourtLimit
            return (
              <div key={team} className="roster-tab__team">
                <h3>{t.config.name} Roster <span className={`roster-tab__count${courtFull ? ' is-full' : ''}`}>{onCourt}/{onCourtLimit} on court</span></h3>
                {rosterNotice?.team === team && <div className="roster-tab__notice" role="alert">{rosterNotice.text}</div>}
                <div className="roster-tab__list">
                  {t.players.map(p => (
                    <div key={p.id} className={`roster-row${p.fouledOut ? ' roster-row--out' : ''}`}>
                      <input className="roster-row__num" defaultValue={p.number}
                        onBlur={e => sendCommand({ type: 'UPDATE_PLAYER_NUMBER', team, playerId: p.id, number: e.target.value })}
                        onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                      <input className="roster-row__name" defaultValue={p.name}
                        onBlur={e => sendCommand({ type: 'UPDATE_PLAYER_NAME', team, playerId: p.id, name: e.target.value })}
                        onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                      <span className="roster-row__stats">F:{p.fouls} P:{p.points}</span>
                      <button
                        className={`btn btn--xs btn--dark roster-row__court${!p.active && courtFull ? ' is-locked' : ''}`}
                        aria-pressed={p.active}
                        title={p.active ? 'On court — tap to bench' : courtFull ? `Court is full (${onCourtLimit}). Bench a green player first.` : 'Bench — tap to put on court'}
                        onClick={() => {
                          if (!p.active && courtFull) {
                            setRosterNotice({ team, text: `Court is full (${onCourtLimit}/${onCourtLimit}). Tap a 🟢 player to bench them first.` })
                            return
                          }
                          setRosterNotice(null)
                          sendCommand({ type: 'TOGGLE_PLAYER_ACTIVE', team, playerId: p.id })
                        }}
                      >{p.active ? '🟢' : '⚪'}</button>
                      <button className="btn btn--xs btn--red" onClick={() => sendCommand({ type: 'REMOVE_PLAYER', team, playerId: p.id })}>✕</button>
                    </div>
                  ))}
                </div>
                <button className="btn btn--dark btn--lg" onClick={() => {
                  const pl: Player = { id: `${team}-${Date.now()}-${Math.random().toString(36).slice(2,6)}`, number: String(t.players.length + 1), name: 'NEW PLAYER', fouls: 0, points: 0, rebounds: 0, assists: 0, steals: 0, blocks: 0, fga: 0, fgm: 0, minutesPlayed: 0, substitutions: [], photoPath: null, active: !courtFull, fouledOut: false }
                  sendCommand({ type: 'ADD_PLAYER', team, player: pl })
                }}>+ Add Player</button>
              </div>
            )
          })}

          {/* Advanced Metrics Panel (Req 21) */}
          <AdvancedMetricsPanel />
          </SafeWrap>
        </div>
      )}

      {/* ── BRANDING TAB ── */}
      {tab === 'BRANDING' && (
        <div className="brand-tab" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          <SafeWrap name="Branding" resetKey={tab}>
            {(['home', 'away'] as const).map(team => (
            <div key={team} className="brand-tab__team">
              <h3>{team === 'home' ? 'Home' : 'Away'} Team</h3>
              <label>Name: <input defaultValue={gs[team].config.name} onBlur={e => sendCommand({ type: 'SET_TEAM_CONFIG', team, config: { name: e.target.value } })} /></label>
              <label>Color: <input type="color" defaultValue={gs[team].config.color} onChange={e => sendCommand({ type: 'SET_TEAM_CONFIG', team, config: { color: e.target.value } })} /></label>
              
              <label>
                Logo:
                <input type="file" accept="image/*" onChange={async (e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  try {
                    const dataUrl = await readFileAsDataUrl(f)
                    sendCommand({ type: 'SET_TEAM_CONFIG', team, config: { logoPath: dataUrl } })
                  } catch {
                    const path = (f as any).path ?? f.name
                    sendCommand({ type: 'SET_TEAM_CONFIG', team, config: { logoPath: path } })
                  }
                }} />
              </label>
              {gs[team].config.logoPath && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 10px', background: '#07090e', padding: 6, borderRadius: 6 }}>
                  <img src={getImageUrl(gs[team].config.logoPath)} alt="Logo" style={{ width: 32, height: 32, objectFit: 'contain' }} />
                  <span style={{ fontSize: '0.75rem', color: '#34d399' }}>✓ Logo preview</span>
                  <button className="btn btn--xs btn--red" style={{ marginLeft: 'auto' }} onClick={() => sendCommand({ type: 'SET_TEAM_CONFIG', team, config: { logoPath: null } })}>✕</button>
                </div>
              )}

              <label>
                Player Image (PNG):
                <input type="file" accept=".png,image/png" onChange={async (e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  try {
                    const dataUrl = await readFileAsDataUrl(f)
                    sendCommand({ type: 'SET_TEAM_CONFIG', team, config: { playerImagePath: dataUrl } })
                  } catch {
                    const path = (f as any).path ?? f.name
                    sendCommand({ type: 'SET_TEAM_CONFIG', team, config: { playerImagePath: path } })
                  }
                }} />
              </label>
              {gs[team].config.playerImagePath && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 10px', background: '#07090e', padding: 6, borderRadius: 6 }}>
                  <img src={getImageUrl(gs[team].config.playerImagePath)} alt="Cutout" style={{ width: 32, height: 32, objectFit: 'contain' }} />
                  <span style={{ fontSize: '0.75rem', color: '#34d399' }}>✓ Cutout preview</span>
                  <button className="btn btn--xs btn--red" style={{ marginLeft: 'auto' }} onClick={() => sendCommand({ type: 'SET_TEAM_CONFIG', team, config: { playerImagePath: null } })}>✕</button>
                </div>
              )}
            </div>
          ))}

          {/* Sponsor Logos Section */}
          <div className="brand-tab__sponsors">
            <h3>Sponsor / Partner Logos (up to 5)</h3>
            <p style={{ fontSize: '0.65rem', color: '#64748b', marginBottom: '8px' }}>Upload sponsor images — they appear on the TV Display.</p>
            {[0, 1, 2, 3, 4].map(i => {
              const currentLogo = (gs.sponsorLogos || [])[i]
              return (
                <div key={i} style={{ marginBottom: 8, background: '#0d121b', padding: 8, borderRadius: 6, border: '1px solid #1e293b' }}>
                  <label className="brand-tab__sponsor-row">
                    Sponsor {i + 1}:
                    <input type="file" accept="image/*" onChange={async (e) => {
                      const f = e.target.files?.[0]
                      if (!f) return
                      let path: string
                      try {
                        path = await readFileAsDataUrl(f)
                      } catch {
                        path = (f as any).path ?? f.name
                      }
                      const current = [...(gs.sponsorLogos || [])]
                      current[i] = path
                      sendCommand({ type: 'SET_SPONSOR_LOGOS', logos: current.filter(Boolean) })
                    }} />
                  </label>
                  {currentLogo && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
                      <img src={getImageUrl(currentLogo)} alt={`Sponsor ${i + 1}`} style={{ height: 28, maxWidth: 80, objectFit: 'contain', background: '#000', padding: 2, borderRadius: 4 }} />
                      <span style={{ fontSize: '0.7rem', color: '#34d399' }}>✓ Active</span>
                      <button
                        className="btn btn--xs btn--red"
                        style={{ marginLeft: 'auto', padding: '1px 6px', fontSize: '0.68rem' }}
                        onClick={() => {
                          const current = [...(gs.sponsorLogos || [])]
                          current.splice(i, 1)
                          sendCommand({ type: 'SET_SPONSOR_LOGOS', logos: current.filter(Boolean) })
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          </SafeWrap>
        </div>
      )}

      {/* ── HISTORY TAB (Game History — Req 18) ── */}
      {tab === 'HISTORY' && (
        <div className="history-tab" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          <SafeWrap name="History" resetKey={tab}>
            <GameHistoryView />
          </SafeWrap>
        </div>
      )}

      {/* ── SEASON TAB (Season Stats — Req 19) ── */}
      {tab === 'SEASON' && (
        <div className="season-tab" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          <SafeWrap name="Season" resetKey={tab}>
            <SeasonStatsView />
          </SafeWrap>
        </div>
      )}

      {/* ── LEADERS TAB (Leaderboards — Req 20) ── */}
      {tab === 'LEADERS' && (
        <div className="leaders-tab" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          <SafeWrap name="Leaders" resetKey={tab}>
            <LeaderboardsView />
          </SafeWrap>
        </div>
      )}

      {/* ── AUDIT TAB (Audit Log — Req 31). No swipe-to-change-tab here: scrolling the table on a touch screen used to jump to another tab ── */}
      {tab === 'AUDIT' && (
        <div className="audit-tab">
          <SafeWrap name="Audit" resetKey={tab}>
            <AuditLogView />
          </SafeWrap>
        </div>
      )}

      {/* ── TOURNAMENT TAB ── */}
      {tab === 'TOURNAMENT' && (
        <div className="tournament-tab" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          <SafeWrap name="Tournament" resetKey={tab}>
            {effectiveLigaId && !pickingTournamentLiga ? (
            <div className="tt-shell">
              <header className="tt-header">
                <div className="tt-header__info">
                  <span className="tt-header__icon" aria-hidden="true">🏆</span>
                  <div className="tt-header__text">
                    <span className="tt-header__eyebrow">Tournament Hub · Active Liga</span>
                    <span className="tt-header__title">{currentLigaName || gsLigaName || 'Selected Liga'}</span>
                  </div>
                </div>
                {/* Opens the liga picker. (Clearing selectedLigaId alone did nothing because
                    effectiveLigaId falls back to the game-state liga.) */}
                <button
                  type="button"
                  className="tt-btn tt-btn--switch"
                  onClick={() => setPickingTournamentLiga(true)}
                >
                  <span aria-hidden="true">⇄</span> Switch Liga
                </button>
              </header>
              <TournamentManager key={effectiveLigaId} ligaId={effectiveLigaId} />
            </div>
          ) : (
            <TournamentLigaPicker
              ligas={ligas}
              tabLigaName={tabLigaName}
              setTabLigaName={setTabLigaName}
              activeLigaId={effectiveLigaId}
              sport={gs.sport === 'volleyball' ? 'volleyball' : 'basketball'}
              onCancel={effectiveLigaId ? () => setPickingTournamentLiga(false) : undefined}
              onSelectLiga={(liga) => {
                onSelectLiga(liga)
                setSelectedLigaId(liga.id)
                setCurrentLigaName(liga.name)
                setPickingTournamentLiga(false)
              }}
              refreshLigas={refreshLigas}
            />
          )}
          </SafeWrap>
        </div>
      )}

      {/* ── SETTINGS TAB ── */}
      {tab === 'SETTINGS' && (
        <div className="settings-tab" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
         <SafeWrap name="Settings" resetKey={tab}>
          {/* User Management — Admin only (Req 28, Task 60) */}
          {session?.role === 'Admin' && (
            <>
              <h3>Admin</h3>
              <button className="btn btn--dark" onClick={() => setShowUserManagement(true)}>👥 User Management</button>
              <h3>Backup &amp; Restore</h3>
              <SafeWrap name="Backup" resetKey={tab}>
                <BackupPanel />
              </SafeWrap>
            </>
          )}
          <h3>Volume</h3>
          <input type="range" min="0" max="100" defaultValue={Math.round(gs.volume * 100)} onChange={e => sendCommand({ type: 'SET_VOLUME', level: parseInt(e.target.value) / 100 })} />
          <h3>Player Name Size</h3>
          <div style={{display:'flex',alignItems:'center',gap:10}}>
            <input type="range" min="6" max="20" defaultValue={parseInt(localStorage.getItem('player-name-size') || '10')} onChange={e => {
              const val = e.target.value
              localStorage.setItem('player-name-size', val)
              document.documentElement.style.setProperty('--player-name-cqh', `${val}cqh`)
            }} />
            <span style={{color:'#94a3b8',fontSize:'0.75rem'}}>{localStorage.getItem('player-name-size') || '10'} (drag to resize)</span>
          </div>


          <h3>Presets</h3>
          <button className="btn btn--dark" onClick={() => sendCommand({ type: 'LOAD_PRESET', preset: { periodDurationMinutes: 12, periodCount: 4, overtimeDurationMinutes: 5, shotClockDurationSeconds: 24, bonusThreshold: 5, foulOutLimit: 6, fullTimeoutsPerTeam: 7, twentySecTimeoutsPerTeam: 1, timeoutDurationSeconds: 60 } })}>NBA Rules</button>
          <button className="btn btn--dark" onClick={() => sendCommand({ type: 'LOAD_PRESET', preset: { periodDurationMinutes: 10, periodCount: 4, overtimeDurationMinutes: 5, shotClockDurationSeconds: 24, bonusThreshold: 4, foulOutLimit: 5, fullTimeoutsPerTeam: 5, twentySecTimeoutsPerTeam: 0, timeoutDurationSeconds: 60 } })}>FIBA Rules</button>
          <h3>Shot Clock</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn--dark" onClick={() => sendCommand({ type: 'LOAD_PRESET', preset: { ...gs.gameConfig, shotClockDurationSeconds: 24 } })}>24 sec</button>
            <button className="btn btn--dark" onClick={() => sendCommand({ type: 'LOAD_PRESET', preset: { ...gs.gameConfig, shotClockDurationSeconds: 14 } })}>14 sec</button>
            <button className="btn btn--dark" onClick={() => sendCommand({ type: 'LOAD_PRESET', preset: { ...gs.gameConfig, shotClockDurationSeconds: 12 } })}>12 sec</button>
            <button className="btn btn--dark" onClick={() => sendCommand({ type: 'LOAD_PRESET', preset: { ...gs.gameConfig, shotClockDurationSeconds: 8 } })}>8 sec</button>
          </div>
          {/* Options that change nothing else in the running game (SET_GAME_OPTIONS) */}
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, color: '#cbd5e1', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={gs.gameConfig.autoShotClockOff !== false}
              onChange={e => sendCommand({ type: 'SET_GAME_OPTIONS', options: { autoShotClockOff: e.target.checked } })}
              style={{ width: 20, height: 20 }}
            />
            Turn the shot clock off by itself when the game clock is lower than the shot clock
          </label>
          <h3>Halftime &amp; Breaks</h3>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', color: '#cbd5e1' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              Halftime (min)
              <input
                type="number" min={1} max={60}
                key={`ht-${gs.gameConfig.halftimeDurationSeconds ?? 600}`}
                defaultValue={Math.round((gs.gameConfig.halftimeDurationSeconds ?? 600) / 60)}
                onBlur={e => { const m = Number(e.target.value); if (m >= 1 && m <= 60) sendCommand({ type: 'SET_GAME_OPTIONS', options: { halftimeDurationSeconds: m * 60 } }) }}
                style={{ width: 70, padding: '6px 8px', background: '#07090e', color: '#f1f5f9', border: '1px solid #334155', borderRadius: 6 }}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              Quarter break (min)
              <input
                type="number" min={1} max={30}
                key={`qb-${gs.gameConfig.quarterBreakDurationSeconds ?? 120}`}
                defaultValue={Math.round((gs.gameConfig.quarterBreakDurationSeconds ?? 120) / 60)}
                onBlur={e => { const m = Number(e.target.value); if (m >= 1 && m <= 30) sendCommand({ type: 'SET_GAME_OPTIONS', options: { quarterBreakDurationSeconds: m * 60 } }) }}
                style={{ width: 70, padding: '6px 8px', background: '#07090e', color: '#f1f5f9', border: '1px solid #334155', borderRadius: 6 }}
              />
            </label>
          </div>
          <h3>Display</h3>
          <button className="btn btn--dark" onClick={() => window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'OPEN_SCOREBOARD' })}>Open TV Display</button>
          <SafeWrap name="Color Layout" resetKey={tab}>
            <ColorLayoutSettings />
          </SafeWrap>
          <SafeTimeoutSettings resetKey={tab} />
          <RelayBuzzerSettings />
          
          {/* Mobile Viewer — Admin only */}
          {session?.role === 'Admin' && (
            <>
              <h3>Mobile Viewer (Web Access)</h3>
              <SafeWrap name="Mobile Viewer" resetKey={tab}>
                <MobileViewerPanel />
              </SafeWrap>
              
              <h3>Remote Monitor 2 (Stats Control over LAN)</h3>
              <SafeWrap name="Remote Stats" resetKey={tab}>
                <RemoteStatsPanel />
              </SafeWrap>
            </>
          )}
          
          <h3>Game Event Log ({gs.events.length} events)</h3>
          <div className="settings-tab__log">
            {gs.events.slice(-20).reverse().map(ev => (
              <div key={ev.id} className="log-entry"><small>{ev.timestamp.slice(11, 19)}</small> {ev.description}</div>
            ))}
          </div>
         </SafeWrap>
        </div>
      )}

      {/* ── SUBSTITUTION MODAL ── */}
      {showSubModal && (
        <div className="sub-modal">
          <div className="sub-modal__content">
            <h3>Substitution — {gs[showSubModal].config.name}</h3>
            <div className="sub-modal__lists">
              <div>
                <h4>On Court</h4>
                {gs[showSubModal].players.filter(p => p.active).map(p => (
                  <button key={p.id} className="btn btn--sub-player btn--green" onClick={() => { sendCommand({ type: 'TOGGLE_PLAYER_ACTIVE', team: showSubModal, playerId: p.id }); }}>
                    #{p.number} {p.name} ➡ BENCH
                  </button>
                ))}
              </div>
              <div>
                <h4>Bench</h4>
                {gs[showSubModal].players.filter(p => !p.active && !p.fouledOut).map(p => (
                  <button key={p.id} className="btn btn--sub-player btn--dark" disabled={gs[showSubModal].players.filter(x => x.active).length >= (gs.sport === 'volleyball' ? 6 : 5)} onClick={() => { sendCommand({ type: 'TOGGLE_PLAYER_ACTIVE', team: showSubModal, playerId: p.id }); }}>
                    #{p.number} {p.name} ➡ COURT
                  </button>
                ))}
              </div>
            </div>
            <button className="btn btn--red btn--lg sub-modal__close" onClick={() => setShowSubModal(null)}>CLOSE</button>
          </div>
        </div>
      )}



      {/* ── USER MANAGEMENT — Admin only (Req 28, Task 60) ── */}
      {showUserManagement && (
        <div
          className="box-score-modal"
          role="dialog"
          aria-label="User Management"
          aria-modal="true"
        >
          <div className="box-score-modal__content">
            <UserManagementView onClose={() => setShowUserManagement(false)} />
          </div>
        </div>
      )}

      {showLegend && <LegendModal sport={gs.sport === 'volleyball' ? 'volleyball' : 'basketball'} onClose={() => setShowLegend(false)} />}

      {/* ── RETURN TO SPORT SELECTION MODAL ── */}
      {showSportModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sport-modal-title"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            backgroundColor: 'rgba(0, 0, 0, 0.78)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSportModal(false)
          }}
        >
          <div
            style={{
              backgroundColor: '#111723',
              border: '2px solid rgba(245, 158, 11, 0.6)',
              boxShadow: 'none',
              borderRadius: '16px',
              padding: '28px 32px',
              maxWidth: '480px',
              width: '100%',
              color: '#ffffff',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px'
            }}
          >
            <div style={{ fontSize: '2.5rem', lineHeight: 1 }}>🏆</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <h2 id="sport-modal-title" style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, color: '#f59e0b', letterSpacing: '0.5px' }}>
                Return to Sport Selection?
              </h2>
              <p style={{ margin: 0, fontSize: '1rem', color: '#94a3b8', lineHeight: 1.5 }}>
                Current game progress and scores will be preserved. You can switch sports or select another match anytime.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '14px', marginTop: '10px' }}>
              <button
                type="button"
                style={{
                  flex: 1,
                  minHeight: '52px',
                  backgroundColor: '#273449',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  borderRadius: '10px',
                  color: '#e2e8f0',
                  fontSize: '1.05rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  touchAction: 'manipulation'
                }}
                onClick={() => setShowSportModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                style={{
                  flex: 1,
                  minHeight: '52px',
                  background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                  border: 'none',
                  borderRadius: '10px',
                  color: '#000000',
                  fontSize: '1.05rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: 'none',
                  touchAction: 'manipulation'
                }}
                onClick={() => {
                  setShowSportModal(false)
                  if (onSelectSportScreen) onSelectSportScreen()
                }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── GLOBAL TOUCHSCREEN CONTROLS LOCK OVERLAY (password required) ── */}
      {controlsLocked && (
        <ControlLockOverlay
          username={session?.username ?? null}
          onUnlocked={() => setControlsLocked(false)}
        />
      )}

    </div>
  )
}

// ---------------------------------------------------------------------------
// TournamentLigaPicker — shown inside the TOURNAMENT tab when no liga is
// selected yet.  Extracted so it can call useEffect for auto-refresh.
// ---------------------------------------------------------------------------
function TournamentLigaPicker({
  ligas: initialLigas,
  tabLigaName,
  setTabLigaName,
  onSelectLiga,
  refreshLigas,
  activeLigaId = null,
  onCancel,
  sport = 'basketball',
}: {
  ligas: LigaSummary[]
  tabLigaName: string
  setTabLigaName: (v: string) => void
  onSelectLiga: (liga: Liga) => void
  refreshLigas: () => void
  /** Liga currently open in the Tournament tab (highlighted in the list) */
  activeLigaId?: string | null
  /** When set, shows a "Back" button that returns to the active liga */
  onCancel?: () => void
  /** Sport saved on ligas created here */
  sport?: 'basketball' | 'volleyball'
}): React.ReactElement {
  const [ligas, setLigas] = useState<LigaSummary[]>(initialLigas)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Refresh liga list every time this panel mounts so it's always up-to-date
  useEffect(() => {
    setLoading(true)
    window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'LIGA_LIST' })
      .then((result: unknown) => {
        setLigas(result as LigaSummary[])
        refreshLigas() // keep parent in sync too
      })
      .catch(() => setError('Could not load ligas.'))
      .finally(() => setLoading(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleSelectLiga(id: string): Promise<void> {
    const result = await window.electron.ipcRenderer.invoke('scoreboard:query', {
      type: 'LIGA_LOAD',
      id,
    }) as any
    if (result?.success && result.liga) {
      onSelectLiga(result.liga)
    } else {
      void uiAlert(result?.error ?? 'Failed to load liga')
    }
  }

  async function handleCreateLiga(): Promise<void> {
    if (!tabLigaName.trim()) return
    const result = await window.electron.ipcRenderer.invoke('scoreboard:query', {
      type: 'LIGA_CREATE',
      name: tabLigaName.trim(),
      year: new Date().getFullYear(),
      sport,
    }) as any
    if (result?.success && result.liga) {
      onSelectLiga(result.liga)
      setTabLigaName('')
      refreshLigas()
    }
  }

  function handleRefresh(): void {
    setLoading(true)
    setError('')
    window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'LIGA_LIST' })
      .then((result: unknown) => { setLigas(result as LigaSummary[]); refreshLigas() })
      .catch(() => setError('Refresh failed.'))
      .finally(() => setLoading(false))
  }

  return (
    <div className="tt-picker">
      <div className="tt-picker__hero">
        <span className="tt-picker__hero-icon" aria-hidden="true">🏆</span>
        <div className="tt-picker__hero-text">
          <h2 className="tt-picker__title">Tournament Manager</h2>
          <p className="tt-picker__sub">Choose a Liga to manage its tournament brackets.</p>
        </div>
        {onCancel && (
          <button type="button" className="tt-btn tt-btn--ghost" onClick={onCancel}>
            ← Back
          </button>
        )}
      </div>

      {/* Create new liga */}
      <div className="tt-picker__create">
        <input
          className="tt-input"
          placeholder="New Liga name (e.g. MCBL 2026)"
          aria-label="New Liga name"
          value={tabLigaName}
          onChange={e => setTabLigaName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleCreateLiga()}
        />
        <button type="button" className="tt-btn tt-btn--primary" disabled={!tabLigaName.trim()} onClick={handleCreateLiga}>
          + Create Liga
        </button>
      </div>

      <div className="tt-picker__list-head">
        <h3 className="tt-picker__list-title">
          Ligas <span className="tt-count">{ligas.length}</span>
        </h3>
        <button type="button" className="tt-btn tt-btn--ghost tt-btn--sm" onClick={handleRefresh} disabled={loading}>
          🔄 Refresh
        </button>
      </div>

      {loading && <p className="tt-picker__empty">Loading ligas…</p>}
      {error && <p className="tt-picker__error" role="alert">{error}</p>}

      {!loading && ligas.length === 0 && (
        <p className="tt-picker__empty">No Ligas found. Create one above to start your first tournament.</p>
      )}

      {ligas.length > 0 && (
        <div className="tt-picker__grid">
          {ligas.map(l => {
            const isActive = l.id === activeLigaId
            return (
              <button
                key={l.id}
                type="button"
                className={`tt-liga-card${isActive ? ' tt-liga-card--active' : ''}`}
                onClick={() => handleSelectLiga(l.id)}
                aria-current={isActive ? 'true' : undefined}
              >
                <span className="tt-liga-card__icon" aria-hidden="true">{sportIcon(ligaSport(l))}</span>
                <span className="tt-liga-card__body">
                  <span className="tt-liga-card__name">{l.name}</span>
                  <span className="tt-liga-card__meta">
                    {l.year} · {l.teamCount} {l.teamCount === 1 ? 'team' : 'teams'}
                    {isActive && <span className="tt-liga-card__badge">Active</span>}
                  </span>
                </span>
                <span className="tt-liga-card__go" aria-hidden="true">Open →</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Safe wrappers — catch errors from cross-bundle imports gracefully
// ---------------------------------------------------------------------------
class SafeWrap extends React.Component<
  { children: React.ReactNode; name: string; resetKey?: unknown },
  { err: boolean }
> {
  constructor(props: { children: React.ReactNode; name: string; resetKey?: unknown }) {
    super(props)
    this.state = { err: false }
  }
  static getDerivedStateFromError(): { err: boolean } { return { err: true } }
  componentDidUpdate(prev: { children: React.ReactNode; name: string; resetKey?: unknown }): void {
    if (prev.resetKey !== this.props.resetKey) {
      this.setState({ err: false })
    }
  }
  render(): React.ReactNode {
    if (this.state.err) return <p style={{ color: '#f87171', fontSize: '0.75rem' }}>⚠ {this.props.name} unavailable</p>
    return this.props.children
  }
}


function SafeTimeoutSettings({ resetKey }: { resetKey?: unknown }): React.ReactElement {
  return (
    <SafeWrap name="Timeout Settings" resetKey={resetKey}>
      <TimeoutSettings />
    </SafeWrap>
  )
}

export default App
