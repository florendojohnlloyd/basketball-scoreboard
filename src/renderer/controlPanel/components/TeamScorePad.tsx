/**
 * TeamScorePad — the team side of the main Score tab, shared by basketball and volleyball.
 *
 * The main operator (Monitor 1) runs the clock, shot clock, possession / serve and
 * timeouts. Points, fouls and player stats are entered on Monitor 2, so the score is not
 * shown here — this side is a team card (name + monogram in the team colour), a status
 * chip, the possession / serve button and TIMEOUT.
 */
import React from 'react'
import './TeamScorePad.css'

/** "SAN MIGUEL" → "SM", "FITNESS" → "FI" */
function monogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase()
  return (words[0] ?? '?').slice(0, 2).toUpperCase()
}

export function TeamScorePad({
  name, color, side, sport, indicator, action, timeout,
}: {
  name: string
  color: string
  side: 'home' | 'away'
  sport: 'basketball' | 'volleyball'
  /** small status chip, e.g. "◀ POSSESSION" or "🏐 SERVING" */
  indicator?: React.ReactNode
  /** possession (basketball) / serve (volleyball) */
  action?: { label: React.ReactNode; active?: boolean; onClick: () => void; title?: string }
  /** onUndo: optional UNDO button next to TIMEOUT (takes back a timeout called by mistake) */
  /** running + onStop: while this team's timeout is counting down, TIMEOUT becomes STOP TIMEOUT
   *  (ends the countdown right away; the timeout stays used — UNDO gives it back) */
  timeout: {
    remaining: number; onClick: () => void; label?: string; onUndo?: () => void; canUndo?: boolean
    running?: boolean; onStop?: () => void
  }
}): React.ReactElement {
  const stopMode = !!(timeout.running && timeout.onStop)
  return (
    <div className={`tsp tsp--${side}${indicator ? ' is-live' : ''}`} style={{ '--team': color } as React.CSSProperties}>
      <div className="tsp__card">
        <span className="tsp__side">{side === 'home' ? 'HOME' : 'AWAY'}</span>
        <div className="tsp__badge" aria-hidden="true">
          <span className="tsp__ring" />
          <span className="tsp__mono">{monogram(name)}</span>
          <span className="tsp__ball">{sport === 'volleyball' ? '🏐' : '🏀'}</span>
        </div>
        <span className="tsp__name">{name}</span>
        <div className="tsp__foot">
          {indicator
            ? <span className="tsp__indicator" key={String(indicator)}>{indicator}</span>
            : <span className="tsp__hint">SCORE &amp; STATS ON MONITOR 2</span>}
        </div>
      </div>

      {action && (
        <button
          type="button"
          className={`btn tsp__action${action.active ? ' is-active' : ''}`}
          onClick={action.onClick}
          title={action.title}
        >
          {action.label}
        </button>
      )}

      <div className="tsp__torow">
      <button
        type="button"
        className={`btn tsp__timeout${stopMode ? ' is-stop' : ''}`}
        onClick={stopMode ? timeout.onStop : timeout.onClick}
        disabled={!stopMode && timeout.remaining <= 0}
        title={stopMode ? 'Stop timeout now (ends the countdown)' : 'Call timeout'}
      >
        <span>{stopMode ? '⏹ STOP TIMEOUT' : `⏸ ${timeout.label ?? 'TIMEOUT'}`}</span>
        <span className="tsp__rem">{timeout.remaining} REM</span>
      </button>
      {timeout.onUndo && (
        <button
          type="button"
          className="btn tsp__undo"
          onClick={timeout.onUndo}
          disabled={timeout.canUndo === false}
          title="Undo timeout (gives the timeout back and ends its countdown)"
        >
          <span>↶ UNDO</span>
          <span className="tsp__undo-sub">TIMEOUT</span>
        </button>
      )}
      </div>
    </div>
  )
}

export default TeamScorePad
