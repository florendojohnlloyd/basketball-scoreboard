/**
 * AuditLogView — Requirement 31
 *
 * Read-only list of every recorded action, newest first, with the real date and time
 * it was pressed, who pressed it and the game time (period + clock) at that moment.
 * Player fouls show the player, the foul count before → after and the team fouls.
 *
 * Filters (date range, username, action type) re-query within 500 ms. "Player fouls"
 * is a one-tap shortcut for the foul history. Export CSV opens a native save dialog.
 * Only Admin and Scorekeeper can view. The list refreshes itself every few seconds.
 */

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useControlPanelStore } from '../store'
import type { AuditEntry, AuditFilter, AuditCounts } from '@shared/types'
import './AuditLogView.css'

const DEBOUNCE_MS = 400
const REFRESH_MS = 5000
/** Rows per page. The log can hold 10k–100k+ rows; only the newest `limit` are loaded and rendered. */
const PAGE_SIZE = 500
const MAX_ROWS = 5000

/** Friendly names for the most common actions (the raw type is still shown) */
const ACTION_LABELS: Record<string, string> = {
  ADD_PLAYER_FOUL: 'Player foul',
  SUBTRACT_PLAYER_FOUL: 'Foul corrected',
  ADD_FOUL: 'Team foul',
  SUBTRACT_FOUL: 'Team foul corrected',
  ADD_SCORE: 'Score added',
  SUBTRACT_SCORE: 'Score corrected',
  ADD_PLAYER_POINTS: 'Player points',
  CREDIT_PLAYER_POINTS: 'Points credited',
  ADD_PLAYER_STAT: 'Player stat',
  SUBTRACT_PLAYER_STAT: 'Player stat corrected',
  UPDATE_PLAYER_STAT: 'Player stat',
  START_GAME_CLOCK: 'Clock started',
  STOP_GAME_CLOCK: 'Clock stopped',
  SET_GAME_CLOCK: 'Clock set',
  RESET_SHOT_CLOCK: 'Shot clock reset',
  START_TIMEOUT: 'Timeout',
  USE_TIMEOUT: 'Timeout used',
  UNDO_TIMEOUT: 'Timeout undone',
  ADVANCE_PERIOD: 'Next period',
  ADD_VB_POINT: 'Point',
  SUBTRACT_VB_POINT: 'Point corrected',
  ADVANCE_SET: 'Next set',
  UNDO: 'Undo',
  NEW_GAME: 'New game',
}

/**
 * Quick-filter groups. They filter the loaded list instantly (no round trip), so the
 * table always matches the button you tapped. Points now come from Monitor 2
 * (ADD_PLAYER_POINTS), so "Scoring" covers every scoring command, not only ADD_SCORE.
 */
const GROUPS: Array<{ key: string; label: string; types: string[] | null }> = [
  { key: 'all', label: 'All activity', types: null },
  { key: 'fouls', label: '🚫 Player fouls', types: ['ADD_PLAYER_FOUL'] },
  { key: 'foulfix', label: '↩ Foul corrections', types: ['SUBTRACT_PLAYER_FOUL', 'SUBTRACT_FOUL'] },
  { key: 'scoring', label: '🏀 Scoring', types: ['ADD_PLAYER_POINTS', 'CREDIT_PLAYER_POINTS', 'ADD_SCORE', 'SUBTRACT_SCORE', 'ADD_VB_POINT', 'SUBTRACT_VB_POINT'] },
  { key: 'stats', label: '📊 Player stats', types: ['ADD_PLAYER_STAT', 'UPDATE_PLAYER_STAT', 'SUBTRACT_PLAYER_STAT', 'ADD_PLAYER_REBOUND', 'ADD_PLAYER_ASSIST'] },
  { key: 'clock', label: '⏱ Clock & timeouts', types: ['START_GAME_CLOCK', 'STOP_GAME_CLOCK', 'SET_GAME_CLOCK', 'RESET_GAME_CLOCK', 'START_SHOT_CLOCK', 'STOP_SHOT_CLOCK', 'RESET_SHOT_CLOCK', 'START_TIMEOUT', 'USE_TIMEOUT', 'UNDO_TIMEOUT', 'USE_VB_TIMEOUT', 'ADVANCE_PERIOD', 'ADVANCE_SET'] },
]

const COMMON_ACTIONS = ['ADD_PLAYER_FOUL', 'SUBTRACT_PLAYER_FOUL', 'ADD_SCORE', 'SUBTRACT_SCORE', 'START_GAME_CLOCK', 'STOP_GAME_CLOCK', 'UNDO']

const STAT_LABELS: Record<string, string> = {
  fouls: 'Fouls', points: 'Points', rebounds: 'Rebounds', assists: 'Assists', steals: 'Steals',
  blocks: 'Blocks', turnovers: 'Turnovers', fga: 'FG att.', fgm: 'FG made', fta: 'FT att.', ftm: 'FT made',
}

interface PlayerInfo { team?: string; teamName?: string; number?: string; name?: string }
interface Summary { gameTime?: string; score?: string; player?: PlayerInfo; stat?: string | null; value?: number | null; teamFouls?: number }

const asSummary = (v: unknown): Summary | null => (v && typeof v === 'object' ? (v as Summary) : null)

function shortValue(v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v)
  try {
    const j = JSON.stringify(v)
    return j.length > 80 ? `${j.slice(0, 77)}…` : j
  } catch {
    return '—'
  }
}

function changeText(e: AuditEntry): string {
  const prev = asSummary(e.previousValue)
  const next = asSummary(e.newValue)
  if (next?.stat && next.value !== undefined && next.value !== null) {
    const label = STAT_LABELS[next.stat] ?? next.stat
    const team = typeof next.teamFouls === 'number' && next.stat === 'fouls' ? ` · team fouls ${next.teamFouls}` : ''
    return `${label}: ${prev?.value ?? '—'} → ${next.value}${team}`
  }
  if (prev?.score !== undefined || next?.score !== undefined) {
    if (prev?.score && next?.score && prev.score !== next.score) return `Score ${prev.score} → ${next.score}`
    return next?.score ? `Score ${next.score}` : '—'
  }
  return `${shortValue(e.previousValue)} → ${shortValue(e.newValue)}`
}

function formatDate(iso: string): { date: string; time: string } {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { date: iso, time: '' }
  return {
    date: d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
    time: d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

function AuditLogView(): React.ReactElement {
  const session = useControlPanelStore(s => s.session)

  // Role guard — only Admin and Scorekeeper may view
  if (!session || (session.role !== 'Admin' && session.role !== 'Scorekeeper')) {
    return (
      <div className="audit-log" role="region" aria-label="Audit Log">
        <p className="audit-log__denied">Access denied. Admin or Scorekeeper role required.</p>
      </div>
    )
  }

  return <AuditLogContent />
}

function AuditLogContent(): React.ReactElement {
  const [entries, setEntries] = useState<AuditEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [exportMsg, setExportMsg] = useState<string | null>(null)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [username, setUsername] = useState('')
  const [actionType, setActionType] = useState('')
  const [group, setGroup] = useState('all')
  const [seenUsers, setSeenUsers] = useState<string[]>([])
  const [seenActions, setSeenActions] = useState<string[]>([])
  const [counts, setCounts] = useState<AuditCounts | null>(null)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const alive = useRef(true)
  const lastSig = useRef('')

  useEffect(() => () => { alive.current = false }, [])

  const groupTypes = !actionType ? GROUPS.find(g => g.key === group)?.types ?? null : null

  // Base filter (date / user / action) — also what Export CSV uses, so the export is the whole
  // filtered log, not just the loaded page.
  const filter = useMemo<AuditFilter>(() => {
    const f: AuditFilter = {}
    if (fromDate) f.fromDate = `${fromDate}T00:00:00.000Z`
    if (toDate) f.toDate = `${toDate}T23:59:59.999Z`
    if (username) f.username = username
    if (actionType) f.actionType = actionType
    else if (groupTypes) f.actionTypes = groupTypes
    return f
  }, [fromDate, toDate, username, actionType, groupTypes])

  // A new filter starts again from the first page
  useEffect(() => { setLimit(PAGE_SIZE) }, [filter])

  const load = useCallback(async (silent = false): Promise<void> => {
    if (!silent) setLoading(true)
    try {
      const res = await window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'AUDIT_QUERY', filter: { ...filter, limit } }) as
        { success: boolean; entries?: AuditEntry[]; counts?: AuditCounts; error?: string }
      if (!alive.current) return
      if (res?.success) {
        const list = [...(res.entries ?? [])].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, limit)
        // The 5 s refresh usually returns the same rows: keep the old arrays so React skips
        // re-rendering a table of hundreds of rows when nothing changed.
        const sig = `${list.length}|${list[0]?.id ?? ''}|${list[list.length - 1]?.id ?? ''}|${res.counts?.total ?? ''}`
        if (silent && sig === lastSig.current) { setError(null); return }
        lastSig.current = sig
        setEntries(list)
        setCounts(res.counts ?? null)
        setError(null)
        setSeenUsers(prev => Array.from(new Set([...prev, ...list.map(e => e.username)])).sort())
        setSeenActions(prev => Array.from(new Set([...prev, ...list.map(e => e.actionType)])).sort())
      } else {
        setError(res?.error ?? 'Failed to load audit log.')
      }
    } catch (e) {
      if (alive.current) setError(`Failed to load audit log: ${(e as Error)?.message ?? 'unknown error'}`)
    } finally {
      if (alive.current) setLoading(false)
    }
  }, [filter, limit])

  // Re-query shortly after a filter changes
  useEffect(() => {
    const t = window.setTimeout(() => { void load() }, DEBOUNCE_MS)
    return () => window.clearTimeout(t)
  }, [load])

  // Keep the list current while the tab is open (skipped while the window is hidden/minimised)
  useEffect(() => {
    const t = window.setInterval(() => { if (!document.hidden) void load(true) }, REFRESH_MS)
    return () => window.clearInterval(t)
  }, [load])

  async function handleExport(): Promise<void> {
    setExportMsg(null)
    try {
      const res = await window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'AUDIT_EXPORT_CSV', filter }) as
        { success: boolean; filePath?: string; error?: string; cancelled?: boolean }
      if (res?.success) setExportMsg(`Exported to ${res.filePath}`)
      else if (!res?.cancelled) setExportMsg(`Export failed: ${res?.error ?? 'unknown error'}`)
    } catch (e) {
      setExportMsg(`Export failed: ${(e as Error)?.message ?? 'unknown error'}`)
    }
  }

  // The server already filters by group; this also covers an older main process that ignores actionTypes.
  const visible = groupTypes ? entries.filter(e => groupTypes.includes(e.actionType)) : entries
  const actionOptions = Array.from(new Set([...COMMON_ACTIONS, ...seenActions]))

  /** Chip count: whole-log count from the server, or the loaded rows as a fallback. */
  const countFor = (types: string[] | null): number => {
    if (counts) return types ? types.reduce((n, t) => n + (counts.byAction[t] ?? 0), 0) : counts.total
    return types ? entries.filter(e => types.includes(e.actionType)).length : entries.length
  }
  const matching = actionType ? countFor([actionType]) : countFor(groupTypes)
  const hasMore = entries.length >= limit && (counts ? matching > entries.length : true) && limit < MAX_ROWS

  return (
    <div className="audit-log" role="region" aria-label="Audit Log">
      <div className="audit-log__header">
        <div>
          <h2 className="audit-log__title">Audit Log</h2>
          <p className="audit-log__subtitle">Every action with the date, time and game clock when it was pressed.</p>
        </div>
        <div className="audit-log__header-actions">
          <button type="button" className="audit-log__btn" onClick={() => { void load() }}>↻ Refresh</button>
          <button type="button" className="audit-log__btn audit-log__btn--accent" onClick={() => { void handleExport() }}>⬇ Export CSV</button>
        </div>
      </div>

      <div className="audit-log__quick" role="group" aria-label="Quick filters">
        {GROUPS.map(g => {
          const n = countFor(g.types)
          const active = group === g.key && !actionType
          return (
            <button
              key={g.key}
              type="button"
              aria-pressed={active}
              className={`audit-log__chip${g.key === 'fouls' ? ' audit-log__chip--foul' : ''}${active ? ' is-active' : ''}`}
              onClick={() => { setActionType(''); setGroup(g.key) }}
            >
              {g.label}<b>{n}</b>
            </button>
          )
        })}
      </div>

      <div className="audit-log__filters">
        <label className="audit-log__filter">
          <span className="audit-log__filter-label">From</span>
          <input type="date" className="audit-log__filter-input" aria-label="Filter from date" value={fromDate} onChange={e => setFromDate(e.target.value)} />
        </label>
        <label className="audit-log__filter">
          <span className="audit-log__filter-label">To</span>
          <input type="date" className="audit-log__filter-input" aria-label="Filter to date" value={toDate} onChange={e => setToDate(e.target.value)} />
        </label>
        <label className="audit-log__filter">
          <span className="audit-log__filter-label">User</span>
          <select className="audit-log__filter-input" aria-label="Filter by username" value={username} onChange={e => setUsername(e.target.value)}>
            <option value="">All users</option>
            {seenUsers.map(u => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
        <label className="audit-log__filter">
          <span className="audit-log__filter-label">Action</span>
          <select className="audit-log__filter-input" aria-label="Filter by action type" value={actionType} onChange={e => { setActionType(e.target.value); setGroup('all') }}>
            <option value="">All actions</option>
            {actionOptions.map(a => <option key={a} value={a}>{ACTION_LABELS[a] ? `${ACTION_LABELS[a]} (${a})` : a}</option>)}
          </select>
        </label>
      </div>

      {exportMsg && <div className="audit-log__export-msg" role="status">{exportMsg}</div>}
      {error && <div className="audit-log__error" role="alert">{error}</div>}
      {loading && entries.length === 0 && !error && <p className="audit-log__loading">Loading…</p>}

      {!loading && visible.length === 0 && !error && (
        <p className="audit-log__empty">No audit log entries found.</p>
      )}

      {visible.length > 0 && (
        <div className="audit-log__table-wrap">
          <table className="audit-log__table" aria-label="Audit log entries">
            <thead>
              <tr>
                <th scope="col">Timestamp</th>
                <th scope="col">Game time</th>
                <th scope="col">User</th>
                <th scope="col">Role</th>
                <th scope="col">Action</th>
                <th scope="col">Entity</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(e => {
                const when = formatDate(e.timestamp)
                const next = asSummary(e.newValue)
                const p = next?.player
                const isFoul = e.actionType === 'ADD_PLAYER_FOUL'
                return (
                  <tr key={e.id} className={isFoul ? 'is-foul' : undefined}>
                    <td className="audit-log__cell--ts">
                      <span className="audit-log__date">{when.date}</span>
                      <span className="audit-log__time">{when.time}</span>
                    </td>
                    <td className="audit-log__cell--game">{next?.gameTime ?? '—'}</td>
                    <td>{e.username}</td>
                    <td>{e.role}</td>
                    <td className="audit-log__cell--action">
                      {ACTION_LABELS[e.actionType] && <span className="audit-log__action-label">{ACTION_LABELS[e.actionType]}</span>}
                      <code className="audit-log__action-code">{e.actionType}</code>
                    </td>
                    <td className="audit-log__cell--entity">
                      {p?.name || p?.number ? (
                        <>
                          <span className="audit-log__player">#{p.number} {p.name}</span>
                          <span className="audit-log__team">{p.teamName ?? p.team}</span>
                        </>
                      ) : (
                        <span>{e.entityId}</span>
                      )}
                    </td>
                    <td className="audit-log__cell--change">{changeText(e)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {visible.length > 0 && (
        <div className="audit-log__more">
          <span className="audit-log__more-info">
            Showing {visible.length.toLocaleString()} of {Math.max(matching, visible.length).toLocaleString()} entries
            {!hasMore && matching > visible.length ? ' · use the date filters or Export CSV for older entries' : ''}
          </span>
          {hasMore && (
            <button type="button" className="audit-log__btn" onClick={() => setLimit(l => Math.min(l + PAGE_SIZE, MAX_ROWS))} disabled={loading}>
              Load {PAGE_SIZE} more
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default AuditLogView
