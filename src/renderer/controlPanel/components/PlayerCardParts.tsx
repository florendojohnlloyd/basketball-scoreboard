/**
 * Shared player-card building blocks for the Basketball and Volleyball score tabs:
 *  - JerseyWithNumber: team jersey PNG with the player's number on top
 *  - PlayerStatsTable: bordered PTS | FOUL (basketball) / PTS | FAULT (volleyball) table
 *  - IconLabel:        button content with the icon stacked ABOVE the label
 */
import React from 'react'
import basketballBlue from '@renderer/shared/images/jersey-blue.png'
import basketballRed from '@renderer/shared/images/jersey-red.png'
import volleyballBlue from '@renderer/shared/images/jersey-volleyball-blue.png'
import volleyballRed from '@renderer/shared/images/jersey-volleyball-red.png'
import './PlayerCard3D.css'

/** className for a player roster card (3D embossed button) */
export function playerCardClass(selected: boolean): string {
  return selected ? 'player-card-3d is-selected' : 'player-card-3d'
}

/** Jersey art per sport: HOME = blue, AWAY = red */
export const JERSEYS = {
  basketball: { home: basketballBlue, away: basketballRed },
  volleyball: { home: volleyballBlue, away: volleyballRed },
} as const

// ---------------------------------------------------------------------------
// Jersey
// ---------------------------------------------------------------------------

export function JerseyWithNumber({ src, number }: { src: string; number: string }): React.ReactElement {
  return (
    <div style={{
      position: 'relative',
      width: '42px',
      height: '52px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    }}>
      <img
        src={src}
        alt=""
        aria-hidden="true"
        style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
      />
      {/* Number overlay — shrinks for 2–3 digit numbers */}
      <div style={{
        position: 'absolute',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        fontSize: number.length === 1 ? '20px' : number.length === 2 ? '16px' : '12px',
        fontWeight: 900,
        color: '#fff',
        textShadow: '0 0 3px #000, 0 0 3px #000, 1px 1px 2px #000',
        fontFamily: 'Impact, Arial Black, sans-serif',
        lineHeight: 1,
        pointerEvents: 'none',
      }}>
        {number}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// PTS | FOUL / FAULT table
// ---------------------------------------------------------------------------

const STAT_GRID = '1px solid #334155'

interface PlayerStatsTableProps {
  points: number
  fouls: number
  /** Column label for fouls: 'FOUL' (basketball) or 'FAULT' (volleyball) or 'FOU' */
  foulLabel?: 'FOUL' | 'FAULT' | 'FOU'
  /** Count at which the value turns amber */
  warnAt?: number
  /** Count at which the value turns red */
  dangerAt?: number
}

export function PlayerStatsTable({
  points,
  fouls,
  foulLabel = 'FOUL',
  warnAt = 4,
  dangerAt = 5,
}: PlayerStatsTableProps): React.ReactElement {
  const foulColor = fouls >= dangerAt ? '#ef4444' : fouls >= warnAt ? '#f59e0b' : '#34d399'
  const headCell: React.CSSProperties = {
    padding: '2px 4px',
    textAlign: 'center',
    fontSize: '0.66rem',
    fontWeight: 800,
    letterSpacing: '0.08em',
    color: '#94a3b8',
    background: '#111723',
    borderBottom: STAT_GRID,
  }
  const valueCell: React.CSSProperties = {
    padding: '3px 4px',
    textAlign: 'center',
    fontSize: '0.95rem',
    fontWeight: 900,
    lineHeight: 1.1,
    background: 'rgba(17, 23, 35, 0.45)',
  }
  return (
    <div className="player-card-3d__stats" style={{ marginTop: '2px', border: STAT_GRID, borderRadius: '6px', overflow: 'hidden' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
        <thead>
          <tr>
            <th scope="col" style={{ ...headCell, borderRight: STAT_GRID }}>PTS</th>
            <th scope="col" style={headCell}>{foulLabel}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ ...valueCell, color: '#34d399', borderRight: STAT_GRID }}>{points}</td>
            <td style={{ ...valueCell, color: foulColor }}>{fouls}</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Icon-on-top button label
// ---------------------------------------------------------------------------

export function IconLabel({ icon, label, iconSize = '1.2em' }: { icon: string; label: string; iconSize?: string }): React.ReactElement {
  return (
    <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '3px', lineHeight: 1 }}>
      <span aria-hidden="true" style={{ fontSize: iconSize, lineHeight: 1 }}>{icon}</span>
      <span style={{ lineHeight: 1, whiteSpace: 'nowrap' }}>{label}</span>
    </span>
  )
}
