/**
 * LoginScreen — handles authentication and initial Admin setup (Requirement 28).
 *
 * Renders:
 * - Admin setup screen when no accounts exist (first launch)
 * - Login form with username/password fields
 * - Error messages on invalid credentials
 * - Lockout message with remaining time when account is locked
 * - Show/hide password toggles and a Caps Lock warning
 *
 * Sports interactions: an arena backdrop (sweeping spotlights + court floor) and a
 * playable hoop (LoginCourt): tap or flick the ball to shoot — by mouse or touch —
 * and the rim catches fire on a make. Submitting shoots too: swish on success,
 * rim-out + card shake on a wrong password.
 */

import React, { useState, useEffect, useRef } from 'react'
import { SCOREBOARD_QUERY } from '@shared/types'
import fitnessLogo from '@renderer/shared/images/fitness-logo-dark.png'
import { LoginVolley, loadVolleyWins } from './LoginVolley'
import { LoginCourt, type ShotState } from './LoginCourt'
import { LoginArena3D, hasWebGL } from './LoginArena3D'
import { LoginBallMorph } from './LoginBallMorph'
import { AUTH_DISABLED, QUICK_START_USER } from '@shared/featureFlags'
import './LoginScreen.css'
import './LoginPlayButton.css'

// Password validation rules (mirrors roleStore.validatePassword)
function validatePassword(p: string): { valid: boolean; error?: string } {
  if (p.length < 8) return { valid: false, error: 'Password must be at least 8 characters.' }
  if (!/[A-Z]/.test(p)) return { valid: false, error: 'Must contain at least one uppercase letter.' }
  if (!/[0-9]/.test(p)) return { valid: false, error: 'Must contain at least one digit.' }
  if (!/[^A-Za-z0-9]/.test(p)) return { valid: false, error: 'Must contain at least one special character.' }
  return { valid: true }
}

/** Length of the "swish" animation before the app opens */
const SCORE_MS = 850

interface LoginScreenProps {
  onLogin: (user: { id: string; username: string; role: string }) => void
}

// ---------------------------------------------------------------------------
// Presentational pieces
// ---------------------------------------------------------------------------

interface ShotStats { made: number; streak: number; best: number; level: number }

const BEST_KEY = 'loginCourt.bestStreak'
export function loadBestStreak(): number {
  try { const n = Number(window.localStorage.getItem(BEST_KEY)); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 } catch { return 0 }
}
export function saveBestStreak(n: number): void {
  try { window.localStorage.setItem(BEST_KEY, String(n)) } catch { /* storage blocked */ }
}

/**
 * Full-screen sports layout: the court side on the left and the login form on the right.
 * Sized to the window — no scrolling.
 *
 * The court starts with a looping ball animation (LoginBallMorph: a volleyball that turns into a
 * basketball and back). If that cannot start, the older LoginArena3D (a 3D match in three.js; without WebGL
 * the drawn LoginShowcase — players rallying a
 * volleyball, then a basketball player shooting; nothing to play). Tapping 🏀 Basketball or
 * 🏐 Volleyball in the tag line switches the background to that court and starts its game;
 * tapping the same sport again goes back to the plain background.
 *
 * 🏀 Basketball opens straight on the playable hoop (LoginCourt).
 */
type ArenaSport = 'none' | 'basketball' | 'volleyball'

function Arena({ children, shot, typing, stats, onShot }: {
  children: React.ReactNode
  shot: ShotState
  typing: boolean
  stats: ShotStats
  onShot: (made: boolean, level: number) => void
}): React.ReactElement {
  const pad = (n: number): string => String(Math.min(n, 99)).padStart(2, '0')
  const [sport, setSport] = useState<ArenaSport>('none')
  const [volley, setVolley] = useState(() => ({ you: 0, cpu: 0, wins: loadVolleyWins(), two: false, names: { you: 'YOU', cpu: 'CPU' } }))
  // default background: the volleyball that turns into a basketball (the 3D match without it)
  const [ballOk, setBallOk] = useState(() => hasWebGL())
  const pick = (s: Exclude<ArenaSport, 'none'>): void => setSport(cur => (cur === s ? 'none' : s))
  return (
    <div className="login-screen" data-testid="login-screen">
      <section className={`login-hero sport-${sport}`}>
        <div className="login-arena" aria-hidden="true">
          <span className="login-arena__beam login-arena__beam--left" />
          <span className="login-arena__beam login-arena__beam--right" />
          <div className="login-arena__floor">
            {sport === 'basketball' && (
              <svg viewBox="0 0 940 500" preserveAspectRatio="none">
                <rect x="10" y="10" width="920" height="480" />
                <line x1="470" y1="10" x2="470" y2="490" />
                <circle cx="470" cy="250" r="62" />
                <rect x="10" y="170" width="190" height="160" />
                <rect x="740" y="170" width="190" height="160" />
                <path d="M10 40 H90 A 237 237 0 0 1 90 460 H10" />
                <path d="M930 40 H850 A 237 237 0 0 0 850 460 H930" />
              </svg>
            )}
            {sport === 'volleyball' && (
              <svg viewBox="0 0 940 500" preserveAspectRatio="none">
                <rect x="10" y="10" width="920" height="480" />
                <line x1="470" y1="10" x2="470" y2="490" />
                <line x1="320" y1="10" x2="320" y2="490" />
                <line x1="620" y1="10" x2="620" y2="490" />
              </svg>
            )}
          </div>
        </div>

        <div className="login-hero__brand">
          <img src={fitnessLogo} alt="Fitness Exclusive" className="login-hero__logo" />
          <span className="login-hero__badge">OFFICIAL CONTROL SYSTEM</span>
        </div>

        {sport === 'basketball' && (
          <div className="login-hero__board" aria-label="Your shots">
            <div><span>SHOTS</span><b>{pad(stats.made)}</b></div>
            <div><span>STREAK</span><b>{pad(stats.streak)}</b></div>
            <div title="Best streak on this PC"><span>BEST</span><b>{pad(stats.best)}</b></div>
            <div className="is-level"><span>LEVEL</span><b>{stats.level}</b></div>
          </div>
        )}
        {sport === 'volleyball' && (
          <div className="login-hero__board" aria-label="Volleyball score">
            <div><span>{volley.names.you}</span><b>{pad(volley.you)}</b></div>
            <div><span>{volley.names.cpu}</span><b>{pad(volley.cpu)}</b></div>
            {!volley.two && <div className="is-level" title="Games won against the CPU on this PC"><span>WINS</span><b>{pad(volley.wins)}</b></div>}
          </div>
        )}

        <div className="login-hero__copy">
          <h2 className="login-hero__headline">Game day<br />ready.</h2>
          <p className="login-hero__tag">
            Multi-sport scoreboard ·{' '}
            <button type="button" className={`login-hero__sport${sport === 'basketball' ? ' is-on' : ''}`} aria-pressed={sport === 'basketball'} onClick={() => pick('basketball')} title="Play basketball">
              🏀 Basketball
            </button>{' '}·{' '}
            <button type="button" className={`login-hero__sport${sport === 'volleyball' ? ' is-on' : ''}`} aria-pressed={sport === 'volleyball'} onClick={() => pick('volleyball')} title="Play volleyball">
              🏐 Volleyball
            </button>
          </p>
          {sport === 'none' && <p className="login-hero__pick">Tap 🏀 or 🏐 to play while you wait</p>}
        </div>

        {sport === 'none' && (ballOk ? <LoginBallMorph onUnavailable={() => setBallOk(false)} /> : <LoginArena3D />)}
        {sport === 'basketball' && <LoginCourt shot={shot} typing={typing} onShot={onShot} />}
        {sport === 'volleyball' && <LoginVolley onScore={(you, cpu, wins, mode, names) => setVolley({ you, cpu, wins, two: mode === 'online', names })} />}
      </section>

      <section className="login-side">{children}</section>
    </div>
  )
}

function EyeIcon({ open }: { open: boolean }): React.ReactElement {
  return open ? (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  ) : (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function SubmitButton({ busy, disabled, label, busyLabel }: { busy: boolean; disabled: boolean; label: string; busyLabel: string }): React.ReactElement {
  return (
    <button type="submit" className={`login-screen__submit${busy ? ' is-busy' : ''}`} disabled={disabled}>
      {busy ? (
        <>
          <span className="login-dribble" aria-hidden="true"><i /><i /><i /></span>
          <span className="login-screen__submit-text">{busyLabel}</span>
        </>
      ) : (
        <>
          <span className="login-screen__submit-text">{label}</span>
          <span className="login-screen__submit-ball" aria-hidden="true">🏀</span>
        </>
      )}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export function LoginScreen({ onLogin }: LoginScreenProps): React.ReactElement {
  // Event mode (featureFlags.AUTH_DISABLED): the court stays, the form becomes a PLAY button
  const [mode, setMode] = useState<'loading' | 'setup' | 'login' | 'play' | 'signup'>(AUTH_DISABLED ? 'play' : 'loading')
  /** where "Create account" goes back to (PLAY in event mode, the login form otherwise) */
  const [signupFrom, setSignupFrom] = useState<'play' | 'login'>('play')
  /** green note shown after an account was created */
  const [notice, setNotice] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [error, setError] = useState('')
  const [lockoutMessage, setLockoutMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [shot, setShot] = useState<ShotState>('idle')
  const [shake, setShake] = useState(0)
  const [typing, setTyping] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  // BEST streak is kept on this PC between sessions
  const [shotStats, setShotStats] = useState<ShotStats>(() => ({ made: 0, streak: 0, best: loadBestStreak(), level: 1 }))
  const onShot = (made: boolean, level: number): void => setShotStats(st => {
    const streak = made ? st.streak + 1 : 0
    const best = Math.max(st.best, streak)
    if (best > st.best) saveBestStreak(best)
    return { made: st.made + (made ? 1 : 0), streak, best, level }
  })
  const arena = { shot, typing, stats: shotStats, onShot }
  const lockoutIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const timers = useRef<number[]>([])

  // Check if accounts exist on mount
  useEffect(() => {
    if (AUTH_DISABLED) return () => { timers.current.forEach(t => window.clearTimeout(t)) }
    window.electron.ipcRenderer
      .invoke(SCOREBOARD_QUERY, { type: 'AUTH_HAS_ACCOUNTS' })
      .then((result: unknown) => {
        const res = result as { hasAccounts: boolean }
        setMode(res.hasAccounts ? 'login' : 'setup')
      })
      .catch(() => {
        // If query fails, default to login mode
        setMode('login')
      })
    return () => {
      if (lockoutIntervalRef.current) clearInterval(lockoutIntervalRef.current)
      timers.current.forEach(t => window.clearTimeout(t))
    }
  }, [])

  const later = (fn: () => void, ms: number): void => { timers.current.push(window.setTimeout(fn, ms)) }

  /** Ball dribbles faster for a moment after each keystroke */
  function noteTyping(e: React.KeyboardEvent): void {
    setCapsLock(e.getModifierState?.('CapsLock') ?? false)
    setTyping(true)
    timers.current.forEach(t => window.clearTimeout(t))
    timers.current = []
    later(() => setTyping(false), 700)
  }

  /** Wrong credentials: ball rims out and the card shakes */
  function miss(message: string): void {
    setError(message)
    setShot('miss')
    setShake(n => n + 1)
    later(() => setShot('idle'), 700)
  }

  /** Correct credentials: swish, then open the app */
  function score(user: { id: string; username: string; role: string }): void {
    setShot('scored')
    later(() => onLogin(user), SCORE_MS)
  }

  function startLockoutCountdown(lockedUntil: string): void {
    if (lockoutIntervalRef.current) clearInterval(lockoutIntervalRef.current)

    const updateMessage = (): void => {
      const remainingMs = new Date(lockedUntil).getTime() - Date.now()
      if (remainingMs <= 0) {
        setLockoutMessage('')
        if (lockoutIntervalRef.current) clearInterval(lockoutIntervalRef.current)
        return
      }
      const minutes = Math.floor(remainingMs / 60000)
      const seconds = Math.ceil((remainingMs % 60000) / 1000)
      setLockoutMessage(`Account locked. Try again in ${minutes}m ${seconds}s.`)
    }

    updateMessage()
    lockoutIntervalRef.current = setInterval(updateMessage, 1000)
  }

  async function handleLogin(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (submitting || shot === 'scored') return

    setError('')
    setLockoutMessage('')

    if (!username.trim() || !password) {
      miss('Please enter username and password.')
      return
    }

    setSubmitting(true)
    setShot('shooting')
    try {
      const result = await window.electron.ipcRenderer.invoke(SCOREBOARD_QUERY, {
        type: 'AUTH_LOGIN',
        username: username.trim(),
        password,
      }) as { success: boolean; user?: { id: string; username: string; role: string }; error?: string }

      if (result.success && result.user) {
        score(result.user)
      } else {
        const errMsg = result.error ?? 'Invalid username or password.'
        // Check for lockout error
        if (errMsg.includes('Account locked')) {
          setShot('miss')
          setShake(n => n + 1)
          later(() => setShot('idle'), 700)
          // Extract the lockedUntil date from the error message
          const match = errMsg.match(/until (.+)\.$/)
          if (match) {
            startLockoutCountdown(match[1])
          } else {
            setLockoutMessage('Account locked. Try again in 5 minutes.')
          }
        } else {
          miss(errMsg)
        }
      }
    } catch {
      miss('Login failed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  /** Event mode: PLAY → swish → open the app as the Admin operator (no password). */
  async function handlePlay(): Promise<void> {
    if (submitting || shot === 'scored') return
    setError('')
    setSubmitting(true)
    setShot('shooting')
    try {
      const result = await window.electron.ipcRenderer.invoke(SCOREBOARD_QUERY, { type: 'AUTH_QUICK_START' }) as
        { success?: boolean; user?: { id: string; username: string; role: string }; error?: string } | undefined
      if (result?.success && result.user) score(result.user)
      else miss(result?.error ?? 'Could not start. Please restart the app.')
    } catch {
      // Main process unreachable: still let the operator in as the same Admin user
      score({ ...QUICK_START_USER })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSetup(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (submitting || shot === 'scored') return

    setError('')

    if (!username.trim()) {
      miss('Please enter a username.')
      return
    }

    const passwordValidation = validatePassword(password)
    if (!passwordValidation.valid) {
      miss(passwordValidation.error!)
      return
    }

    if (password !== confirmPassword) {
      miss('Passwords do not match.')
      return
    }

    setSubmitting(true)
    setShot('shooting')
    try {
      const result = await window.electron.ipcRenderer.invoke(SCOREBOARD_QUERY, {
        type: 'AUTH_SETUP',
        username: username.trim(),
        password,
      }) as { success: boolean; user?: { id: string; username: string; role: string }; error?: string }

      if (result.success && result.user) {
        score(result.user)
      } else {
        miss(result.error ?? 'Setup failed. Please try again.')
      }
    } catch {
      miss('Setup failed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  /** "Don't have an account?" → open the create-account form */
  function openSignup(): void {
    setSignupFrom(mode === 'login' ? 'login' : 'play')
    setUsername(''); setPassword(''); setConfirmPassword('')
    setError(''); setNotice('')
    setMode('signup')
  }
  function closeSignup(): void {
    setError(''); setPassword(''); setConfirmPassword('')
    setMode(signupFrom)
  }

  async function handleSignup(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (submitting) return
    setError('')
    if (!username.trim()) { miss('Please enter a username.'); return }
    const passwordValidation = validatePassword(password)
    if (!passwordValidation.valid) { miss(passwordValidation.error!); return }
    if (password !== confirmPassword) { miss('Passwords do not match.'); return }

    setSubmitting(true)
    try {
      const result = await window.electron.ipcRenderer.invoke(SCOREBOARD_QUERY, {
        type: 'AUTH_SIGNUP',
        username: username.trim(),
        password,
      }) as { success: boolean; user?: { id: string; username: string; role: string }; error?: string }
      if (result.success && result.user) {
        const name = result.user.username
        setPassword(''); setConfirmPassword('')
        setNotice(signupFrom === 'play'
          ? `Account "${name}" created. Press PLAY to start.`
          : `Account "${name}" created. You can log in now.`)
        if (signupFrom === 'login') setUsername(name)
        setMode(signupFrom)
      } else {
        miss(result.error ?? 'Could not create the account. Please try again.')
      }
    } catch {
      miss('Could not create the account. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const signupLink = (
    <p className="login-signup">
      Don&apos;t have an account?{' '}
      <button type="button" className="login-signup__link" onClick={openSignup} disabled={submitting || shot === 'scored'}>
        Create account
      </button>
    </p>
  )

  // Password requirement checks for visual feedback during setup
  const hasMinLength = password.length >= 8
  const hasUpper = /[A-Z]/.test(password)
  const hasDigit = /[0-9]/.test(password)
  const hasSpecial = /[^A-Za-z0-9]/.test(password)
  const busy = submitting || shot === 'scored'
  const cardClass = `login-screen__card${shot === 'scored' ? ' is-scored' : ''}`

  if (mode === 'loading') {
    return (
      <Arena {...arena}>
        <div className="login-screen__loading-box">
          <span className="login-dribble login-dribble--lg" aria-hidden="true"><i /><i /><i /></span>
          <p className="login-screen__loading">Warming up the court…</p>
        </div>
      </Arena>
    )
  }

  if (mode === 'play') {
    return (
      <Arena {...arena}>
        <div className={`${cardClass} login-play`} key={`play-card-${shake}`} data-shake={shake > 0 ? 'true' : undefined}>
          <div className="login-screen__brand">
            <div className="login-screen__badge">GAME DAY</div>
          </div>

          <h1 className="login-screen__title">Ready?</h1>
          <p className="login-screen__subtitle">Multi-Sport Scoreboard System</p>

          <button
            type="button"
            className="login-play__btn"
            onClick={() => { void handlePlay() }}
            disabled={busy}
            autoFocus
          >
            <span className="login-play__icon" aria-hidden="true">▶</span>
            <span>{busy ? 'Starting…' : 'PLAY'}</span>
          </button>

          {error && <div className="login-screen__error" role="alert">{error}</div>}
          {notice && <div className="login-screen__notice" role="status">{notice}</div>}

          {signupLink}

          <p className="login-play__hint">Shoot some hoops on the court while you wait 🏀</p>
        </div>
      </Arena>
    )
  }

  if (mode === 'setup' || mode === 'signup') {
    const signup = mode === 'signup'
    return (
      <Arena {...arena}>
        <div className={cardClass} key={`setup-card-${shake}`} data-shake={shake > 0 ? 'true' : undefined}>
          <div className="login-screen__brand">
            <div className="login-screen__badge">{signup ? 'NEW ACCOUNT' : 'FIRST LAUNCH SETUP'}</div>
          </div>

          <h1 className="login-screen__title">{signup ? 'Create account' : 'Admin Setup'}</h1>
          <p className="login-screen__subtitle">{signup ? 'Choose a username and a password.' : 'Create the initial Admin account to get started.'}</p>

          <form className="login-screen__form" onSubmit={signup ? handleSignup : handleSetup}>
            <div className="login-screen__field">
              <label htmlFor="setup-username">Username</label>
              <div className="login-screen__input-wrapper">
                <input
                  id="setup-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  onKeyDown={noteTyping}
                  placeholder={signup ? 'Username' : 'Admin username'}
                  disabled={busy}
                  autoFocus
                />
              </div>
            </div>

            <div className="login-screen__field">
              <label htmlFor="setup-password">Password</label>
              <div className="login-screen__input-wrapper">
                <input
                  id="setup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  onKeyDown={noteTyping}
                  placeholder="Min 8 chars, 1 upper, 1 digit, 1 special"
                  disabled={busy}
                />
                <button
                  type="button"
                  className="login-screen__toggle-pwd"
                  onClick={() => setShowPassword(!showPassword)}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  tabIndex={-1}
                >
                  <EyeIcon open={showPassword} />
                </button>
              </div>
            </div>

            <div className="login-screen__field">
              <label htmlFor="setup-confirm">Confirm Password</label>
              <div className="login-screen__input-wrapper">
                <input
                  id="setup-confirm"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  onKeyDown={noteTyping}
                  placeholder="Re-enter password"
                  disabled={busy}
                />
                <button
                  type="button"
                  className="login-screen__toggle-pwd"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  title={showConfirmPassword ? 'Hide password' : 'Show password'}
                  tabIndex={-1}
                >
                  <EyeIcon open={showConfirmPassword} />
                </button>
              </div>
            </div>

            {/* Visual Password Requirements Tracker */}
            <div className="login-screen__reqs">
              <span className={`login-screen__req-item ${hasMinLength ? 'login-screen__req-item--valid' : ''}`}>
                {hasMinLength ? '✓' : '•'} 8+ characters
              </span>
              <span className={`login-screen__req-item ${hasUpper ? 'login-screen__req-item--valid' : ''}`}>
                {hasUpper ? '✓' : '•'} Uppercase letter
              </span>
              <span className={`login-screen__req-item ${hasDigit ? 'login-screen__req-item--valid' : ''}`}>
                {hasDigit ? '✓' : '•'} At least 1 digit
              </span>
              <span className={`login-screen__req-item ${hasSpecial ? 'login-screen__req-item--valid' : ''}`}>
                {hasSpecial ? '✓' : '•'} Special character
              </span>
            </div>

            {capsLock && <div className="login-screen__caps">Caps Lock is on</div>}
            {error && <div className="login-screen__error" role="alert">{error}</div>}

            <SubmitButton busy={busy} disabled={busy} label={signup ? 'Create Account' : 'Create Admin Account'} busyLabel="Creating..." />
          </form>

          {signup ? (
            <p className="login-signup">
              Already have an account?{' '}
              <button type="button" className="login-signup__link" onClick={closeSignup} disabled={busy}>
                {signupFrom === 'play' ? 'Back' : 'Log in'}
              </button>
            </p>
          ) : (
            <p className="login-screen__hint">
              Password requirements: 8+ characters, uppercase, digit, special character.
            </p>
          )}
        </div>
      </Arena>
    )
  }

  // Login mode
  return (
    <Arena {...arena}>
      <div className={cardClass} key={`login-card-${shake}`} data-shake={shake > 0 ? 'true' : undefined}>
        <div className="login-screen__brand">
          <div className="login-screen__badge">WELCOME BACK</div>
        </div>

        <h1 className="login-screen__title">Login</h1>
        <p className="login-screen__subtitle">Multi-Sport Scoreboard System</p>

        <form className="login-screen__form" onSubmit={handleLogin}>
          <div className="login-screen__field login-screen__field--username">
            <label htmlFor="login-username">Username</label>
            <div className="login-screen__input-wrapper">
              <input
                id="login-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={e => setUsername(e.target.value)}
                onKeyDown={noteTyping}
                placeholder="Enter username"
                disabled={busy}
                autoFocus
              />
            </div>
          </div>

          <div className="login-screen__field login-screen__field--password">
            <label htmlFor="login-password">Password</label>
            <div className="login-screen__input-wrapper">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                onKeyDown={noteTyping}
                placeholder="Enter password"
                disabled={busy}
              />
              <button
                type="button"
                className="login-screen__toggle-pwd"
                onClick={() => setShowPassword(!showPassword)}
                title={showPassword ? 'Hide password' : 'Show password'}
                tabIndex={-1}
              >
                <EyeIcon open={showPassword} />
              </button>
            </div>
          </div>

          {capsLock && <div className="login-screen__caps">Caps Lock is on</div>}
          {error && <div className="login-screen__error" role="alert">{error}</div>}
          {lockoutMessage && <div className="login-screen__lockout" role="alert">{lockoutMessage}</div>}

          {notice && <div className="login-screen__notice" role="status">{notice}</div>}

          <SubmitButton busy={busy} disabled={busy || !!lockoutMessage} label="Log In" busyLabel="Logging in..." />
        </form>

        {signupLink}

        <div className="login-screen__footer">
          <span className="login-screen__footer-dot" />
          <span>RBAC Protected Session • Local Auth</span>
        </div>
      </div>
    </Arena>
  )
}

export default LoginScreen
