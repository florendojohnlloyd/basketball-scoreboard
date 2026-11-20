import React, { useEffect, useRef, useState } from 'react'
import './SportSelector.css'

interface Sport {
  id: string
  name: string
  icon: React.ReactNode
  available: boolean
}

/** There is no pickleball emoji: a paddle and the holed plastic ball, drawn at emoji size. */
const PICKLEBALL_ICON = (
  <svg className="sport-card__svg" viewBox="0 0 48 48" width="1em" height="1em" aria-hidden="true">
    <g transform="rotate(-35 20 22)">
      <rect x="9" y="5" width="22" height="25" rx="10" fill="#2f80ed" />
      <rect x="11.5" y="7.5" width="17" height="20" rx="8" fill="none" stroke="#9cc7ff" strokeWidth="1.4" />
      <rect x="17" y="29" width="6" height="14" rx="2.5" fill="#1f2a37" />
    </g>
    <circle cx="36" cy="36" r="9" fill="#d7e83a" />
    <g fill="#8a9a12">
      <circle cx="33" cy="32.5" r="1.4" /><circle cx="38.5" cy="32" r="1.4" /><circle cx="36" cy="36.5" r="1.4" />
      <circle cx="31.5" cy="38" r="1.4" /><circle cx="40.5" cy="37.5" r="1.4" /><circle cx="36" cy="41.5" r="1.3" />
    </g>
  </svg>
)

const SPORTS: Sport[] = [
  { id: 'basketball', name: 'Basketball', icon: '🏀', available: true },
  { id: 'badminton', name: 'Badminton', icon: '🏸', available: false },
  { id: 'volleyball', name: 'Volleyball', icon: '🏐', available: true },
  { id: 'pickleball', name: 'Pickleball', icon: PICKLEBALL_ICON, available: false },
  { id: 'sepak-takraw', name: 'Sepak Takraw', icon: '🦶', available: false },
  { id: 'table-tennis', name: 'Table Tennis', icon: '🏓', available: false },
]

/** How long the "ball shoots up" animation plays before the sport opens */
const LAUNCH_MS = 620

interface SportSelectorProps {
  onSelectSport: (sportId: string) => void
}

/**
 * Sport picker. Works with a mouse and a touch screen alike:
 * - "hot" state (fire, lift, fast dribble / spin) = mouse hover OR finger pressed on the card
 * - tap/click → ripple where touched, the ball shoots up in flames, then the sport opens
 */
export function SportSelector({ onSelectSport }: SportSelectorProps): React.ReactElement {
  const [launching, setLaunching] = useState<string | null>(null)
  const [hot, setHot] = useState<string | null>(null)
  const [ripple, setRipple] = useState<{ id: string; x: number; y: number; n: number } | null>(null)
  const timer = useRef<number | null>(null)

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])

  function pick(sport: Sport): void {
    if (!sport.available || launching) return
    setHot(sport.id)
    setLaunching(sport.id)
    timer.current = window.setTimeout(() => onSelectSport(sport.id), LAUNCH_MS)
  }

  function onPointerDown(sport: Sport, e: React.PointerEvent<HTMLButtonElement>): void {
    if (!sport.available || launching) return
    const r = e.currentTarget.getBoundingClientRect()
    setRipple(prev => ({ id: sport.id, x: e.clientX - r.left, y: e.clientY - r.top, n: (prev?.n ?? 0) + 1 }))
    setHot(sport.id)
  }

  function onPointerEnd(sport: Sport, e: React.PointerEvent<HTMLButtonElement>): void {
    // A mouse keeps the card hot while hovering; a finger lifting off cools it
    if (launching) return
    if (e.type === 'pointerleave' || e.pointerType !== 'mouse') setHot(h => (h === sport.id ? null : h))
  }

  return (
    <div className={`sport-selector${launching ? ' is-launching' : ''}`}>
      {/* Faint basketball court lines drifting in the background */}
      <svg className="sport-selector__court" viewBox="0 0 940 500" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
        <rect x="10" y="10" width="920" height="480" rx="6" />
        <line x1="470" y1="10" x2="470" y2="490" />
        <circle cx="470" cy="250" r="60" />
        <rect x="10" y="170" width="190" height="160" />
        <rect x="740" y="170" width="190" height="160" />
        <path d="M10 40 H90 A 237 237 0 0 1 90 460 H10" />
        <path d="M930 40 H850 A 237 237 0 0 0 850 460 H930" />
      </svg>

      <div className="sport-selector__content">
        <h1 className="sport-selector__title">SELECT SPORT</h1>
        <p className="sport-selector__subtitle">Choose a sport module for this session</p>

        <div className="sport-selector__grid">
          {SPORTS.map((sport) => (
            <button
              key={sport.id}
              className={[
                'sport-card',
                `sport-card--${sport.id}`,
                sport.available ? 'sport-card--available' : 'sport-card--disabled',
                hot === sport.id ? 'is-hot' : '',
                launching === sport.id ? 'is-picked' : '',
              ].join(' ')}
              onClick={() => pick(sport)}
              onPointerEnter={e => { if (e.pointerType === 'mouse' && sport.available && !launching) setHot(sport.id) }}
              onPointerDown={e => onPointerDown(sport, e)}
              onPointerUp={e => onPointerEnd(sport, e)}
              onPointerLeave={e => onPointerEnd(sport, e)}
              onPointerCancel={e => onPointerEnd(sport, e)}
              disabled={!sport.available}
            >
              {ripple?.id === sport.id && (
                <span key={ripple.n} className="sport-card__ripple" style={{ left: ripple.x, top: ripple.y }} aria-hidden="true" />
              )}
              <div className="sport-card__stage" aria-hidden="true">
                {sport.id === 'basketball' && (
                  <span className="sport-card__fire">
                    <span className="sport-card__flame sport-card__flame--1" />
                    <span className="sport-card__flame sport-card__flame--2" />
                    <span className="sport-card__flame sport-card__flame--3" />
                    <span className="sport-card__ember sport-card__ember--1" />
                    <span className="sport-card__ember sport-card__ember--2" />
                    <span className="sport-card__ember sport-card__ember--3" />
                    <span className="sport-card__ember sport-card__ember--4" />
                  </span>
                )}
                <span className="sport-card__icon">{sport.icon}</span>
                {sport.available && <span className="sport-card__shadow" />}
              </div>
              <div className="sport-card__name">{sport.name}</div>
              <div className="sport-card__badge">
                {sport.available ? 'AVAILABLE' : 'COMING SOON'}
              </div>
              {sport.available && <div className="sport-card__hint">Tap to start</div>}
            </button>
          ))}
        </div>

        <div className="sport-selector__footer">
          V17.10 — BASKETBALL & VOLLEYBALL FULLY IMPLEMENTED. OTHERS COMING IN FUTURE UPDATES.
        </div>
      </div>
    </div>
  )
}
