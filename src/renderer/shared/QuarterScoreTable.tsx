import React from 'react'
import type { GameState } from '@shared/types'

/**
 * Score per quarter (Q1..Q4, OT1..) plus Final, for home and away.
 *
 * Uses the cumulative `teamScore` saved in each period snapshot. The current
 * period (not yet snapshotted) uses the live score, so the table is always
 * up to date until the final buzzer.
 */
export interface QuarterRow { label: string; home: number; away: number }

export function computeQuarterScores(gs: GameState): QuarterRow[] {
  if (gs.sport === 'volleyball' && gs.volleyball) {
    const vb = gs.volleyball
    const rows: QuarterRow[] = (vb.setScores ?? [])
      .slice()
      .sort((a, b) => a.set - b.set)
      .map(s => ({ label: `SET ${s.set}`, home: s.homeScore, away: s.awayScore }))
    const done = (vb.setScores ?? []).some(s => s.set === vb.currentSet)
    if (!done && gs.gamePhase !== 'post-game') {
      rows.push({ label: `SET ${vb.currentSet}`, home: vb.pointsCurrentSet.home, away: vb.pointsCurrentSet.away })
    }
    return rows
  }
  const snaps = gs.periodSnapshots ?? []
  const current = gs.period?.current ?? 1
  const regCount = gs.gameConfig?.periodCount ?? 4
  const lastPeriod = Math.max(current, ...snaps.map(s => s.period), 1)

  const cumulative = (period: number, team: 'home' | 'away'): number | null => {
    if (period === current) return gs[team].score
    const s = snaps.find(x => x.period === period && x.teamId === team)
    return typeof s?.teamScore === 'number' ? s.teamScore : null
  }

  const rows: QuarterRow[] = []
  let prevH = 0, prevA = 0
  for (let p = 1; p <= lastPeriod; p++) {
    const h = cumulative(p, 'home') ?? prevH
    const a = cumulative(p, 'away') ?? prevA
    const label = p <= regCount
      ? (regCount === 2 ? `H${p}` : `Q${p}`)
      : `OT${p - regCount}`
    rows.push({ label, home: Math.max(0, h - prevH), away: Math.max(0, a - prevA) })
    prevH = h; prevA = a
  }
  return rows
}

/** Final column: total points (basketball) or sets won (volleyball). */
export function finalScore(gs: GameState, team: 'home' | 'away'): number {
  if (gs.sport === 'volleyball' && gs.volleyball) return gs.volleyball.setsWon[team]
  return gs[team].score
}

/** Plain data for PDF / Excel / CSV export. */
export function buildPeriodScoresExport(gs: GameState): import('@shared/reportTypes').ExportPeriodScores {
  const rows = computeQuarterScores(gs)
  return {
    labels: rows.map(r => r.label),
    home: rows.map(r => r.home),
    away: rows.map(r => r.away),
    finalLabel: gs.sport === 'volleyball' ? 'SETS WON' : 'FINAL',
    homeFinal: finalScore(gs, 'home'),
    awayFinal: finalScore(gs, 'away'),
  }
}

interface Props {
  gameState: GameState
  /** 'light' for the control panel, 'tv' for the big scoreboard screen */
  variant?: 'panel' | 'tv'
}

export function QuarterScoreTable({ gameState: gs, variant = 'panel' }: Props): React.ReactElement {
  const rows = computeQuarterScores(gs)
  const tv = variant === 'tv'
  const cell: React.CSSProperties = {
    padding: tv ? '0.25em 0.6em' : '4px 10px',
    textAlign: 'center',
    borderBottom: '1px solid rgba(255,255,255,0.15)',
    fontVariantNumeric: 'tabular-nums',
  }
  const head: React.CSSProperties = { ...cell, color: '#fbbf24', fontWeight: 800 }
  const name: React.CSSProperties = { ...cell, textAlign: 'left', fontWeight: 800, whiteSpace: 'nowrap' }
  const fin: React.CSSProperties = { ...cell, fontWeight: 900, color: '#fff', background: 'rgba(255,255,255,0.08)' }

  return (
    <table
      aria-label="Score per quarter"
      style={{
        borderCollapse: 'collapse',
        color: '#e2e8f0',
        fontSize: tv ? '1em' : '0.9rem',
        margin: tv ? '0.5em auto' : '0 0 12px 0',
        background: 'rgba(0,0,0,0.35)',
        borderRadius: 6,
      }}
    >
      <thead>
        <tr>
          <th style={{ ...head, textAlign: 'left' }}>TEAM</th>
          {rows.map(r => <th key={r.label} style={head}>{r.label}</th>)}
          <th style={head}>{gs.sport === 'volleyball' ? 'SETS' : 'FINAL'}</th>
        </tr>
      </thead>
      <tbody>
        {(['home', 'away'] as const).map(team => (
          <tr key={team}>
            <td style={{ ...name, color: gs[team].config.color || '#fff' }}>{gs[team].config.name}</td>
            {rows.map(r => <td key={r.label} style={cell}>{r[team]}</td>)}
            <td style={fin}>{finalScore(gs, team)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default QuarterScoreTable
