/**
 * LegendModal — explains the abbreviations and button colours used on the Score tab,
 * Monitor 2 and the Box Score. Opened from the LEGEND button in the nav bar.
 */
import React, { useEffect } from 'react'
import { TutorialVideo } from './TutorialVideo'

type Sport = 'basketball' | 'volleyball'

const TERMS: Record<Sport, Array<[string, string]>> = {
  basketball: [
    ['PTS', 'Points'],
    ['FOU / PF', 'Personal fouls (5 = fouled out)'],
    ['F', 'Team fouls this quarter'],
    ['TO', 'Timeouts left / turnovers on Monitor 2'],
    ['FG%', 'Field goals made ÷ attempted'],
    ['FT%', 'Free throws made ÷ attempted'],
    ['REB', 'Rebounds'],
    ['AST', 'Assists'],
    ['STL', 'Steals'],
    ['BLK', 'Blocks'],
    ['MISS', 'Missed shot (adds an attempt)'],
    ['Q / OT', 'Quarter / overtime'],
    ['24S / 14S', 'Shot clock reset to 24 / 14 (offensive rebound)'],
    ['⏸ SHOT', 'Pause / resume the shot clock only'],
    ['UNDO TIMEOUT', 'Next to TIMEOUT: gives back a timeout called by mistake'],
    ['↶ UNDO', 'Center UNDO: takes back the last score, foul, possession or clock change'],
    ['BONUS', 'Team fouls reached the limit — the other team shoots free throws'],
    ['BREAK', 'Halftime / quarter break countdown on the TV (no team timeout is used)'],
    ['SHOT OFF', 'Shot clock turns off by itself when the game clock is lower than it'],
    ['POSS', 'Possession arrow — shown in the team colour'],
  ],
  volleyball: [
    ['PTS', 'Points'],
    ['FAULT / FLT', 'Faults'],
    ['SETS', 'Sets won (best of 5)'],
    ['TO', 'Timeouts left (2 per set)'],
    ['SERVE', 'Team that is serving'],
    ['BLK', 'Block points'],
    ['ACE', 'Service aces'],
    ['DIG', 'Digs'],
    ['SET', 'Sets / assists'],
    ['SPK', 'Spikes (kills); also counts an attack'],
    ['ATK', 'Attack attempts'],
    ['ERR', 'Attack / serve errors'],
    ['KILL%', 'Spikes ÷ attacks'],
  ],
}

const SHORTCUTS: Array<[string, string]> = [
  ['Space', 'Start / stop the game clock'],
  ['4', 'Shot clock 24s'],
  ['1', 'Shot clock 14s'],
  ['S', 'Pause / resume the shot clock'],
  ['← / →', 'Possession home / away'],
  ['Ctrl + Z', 'Undo last action'],
]

const COLORS: Array<[string, string, string]> = [
  ['#1f7a57', 'Green', 'Add points, start, next set'],
  ['#273449', 'Gray', 'Normal controls'],
  ['#c99a3a', 'Gold', 'Timeout, active serve, buzzer'],
  ['#3567b5', 'Blue / team colour', 'Possession (HOME / AWAY colour)'],
  ['#b33a3a', 'Red', 'Fouls, reset — check before tapping'],
]

export function LegendModal({ sport, onClose }: { sport: Sport; onClose: () => void }): React.ReactElement {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="legend-title"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
      }}
    >
      <div
        style={{
          width: '100%', maxWidth: '860px', maxHeight: '90vh', overflow: 'auto', background: '#111723',
          border: '1px solid #273449', borderTop: '3px solid #c99a3a', borderRadius: '16px', padding: '24px 28px', color: '#f1f5f9',
          display: 'flex', flexDirection: 'column', gap: '18px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <h2 id="legend-title" style={{ margin: 0, fontSize: '1.4rem', fontWeight: 900, letterSpacing: '0.06em' }}>
            {sport === 'volleyball' ? '🏐' : '🏀'} LEGEND
          </h2>
          <button
            type="button"
            onClick={onClose}
            style={{ minWidth: '48px', minHeight: '48px', background: '#273449', color: '#f1f5f9', border: '1px solid #334155', borderRadius: '10px', fontSize: '1.1rem', fontWeight: 900, cursor: 'pointer', touchAction: 'manipulation' }}
            aria-label="Close legend"
          >
            ✕
          </button>
        </div>

        <section>
          <h3 style={{ margin: '0 0 10px', fontSize: '0.9rem', color: '#94a3b8', letterSpacing: '0.12em' }}>ABBREVIATIONS</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '10px' }}>
            {TERMS[sport].map(([k, v]) => (
              <div key={k} style={{ display: 'flex', alignItems: 'center', gap: '12px', background: '#171f2d', border: '1px solid #273449', borderRadius: '10px', padding: '10px 12px' }}>
                <span style={{ minWidth: '76px', fontWeight: 900, color: '#fcd34d', fontSize: '1.05rem' }}>{k}</span>
                <span style={{ color: '#cbd5e1', fontSize: '1rem' }}>{v}</span>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3 style={{ margin: '0 0 10px', fontSize: '0.9rem', color: '#94a3b8', letterSpacing: '0.12em' }}>BUTTON COLORS</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '10px' }}>
            {COLORS.map(([c, name, what]) => (
              <div key={name} style={{ display: 'flex', alignItems: 'center', gap: '12px', background: '#171f2d', border: '1px solid #273449', borderRadius: '10px', padding: '10px 12px' }}>
                <span style={{ width: '34px', height: '24px', borderRadius: '6px', background: c, border: '1px solid rgba(255,255,255,0.12)', flexShrink: 0 }} />
                <span style={{ fontWeight: 800, minWidth: '46px' }}>{name}</span>
                <span style={{ color: '#cbd5e1', fontSize: '1rem' }}>{what}</span>
              </div>
            ))}
          </div>
        </section>

        {sport === 'basketball' && (
          <section>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.9rem', color: '#94a3b8', letterSpacing: '0.12em' }}>KEYBOARD SHORTCUTS (SCORE TAB)</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '10px' }}>
              {SHORTCUTS.map(([k, v]) => (
                <div key={k} style={{ display: 'flex', alignItems: 'center', gap: '12px', background: '#171f2d', border: '1px solid #273449', borderRadius: '10px', padding: '10px 12px' }}>
                  <kbd style={{ minWidth: '76px', fontWeight: 900, color: '#f1f5f9', fontSize: '0.95rem', fontFamily: 'inherit', background: '#273449', border: '1px solid #475569', borderBottomWidth: '3px', borderRadius: '6px', padding: '2px 8px', textAlign: 'center' }}>{k}</kbd>
                  <span style={{ color: '#cbd5e1', fontSize: '1rem' }}>{v}</span>
                </div>
              ))}
            </div>
            <p style={{ margin: '8px 0 0', color: '#64748b', fontSize: '0.9rem' }}>Shortcuts are off while typing in a box or when the panel is LOCKED.</p>
          </section>
        )}

        <section style={{ background: '#171f2d', border: '1px solid #273449', borderRadius: '10px', padding: '12px 14px', color: '#cbd5e1', fontSize: '1rem', lineHeight: 1.5 }}>
          <strong style={{ color: '#f1f5f9' }}>Monitor 1</strong> (this screen): game clock, shot clock, serve, timeouts.{' '}
          <strong style={{ color: '#f1f5f9' }}>Monitor 2</strong>: points (per player, added to the team score), fouls, stats and the Box Score — open it with <strong>MONITOR 2</strong> or <strong>BOX SCORE</strong>.
        </section>

        <TutorialVideo sport={sport} />
      </div>
    </div>
  )
}

export default LegendModal
