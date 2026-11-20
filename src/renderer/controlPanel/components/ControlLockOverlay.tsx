/**
 * ControlLockOverlay — full-screen touchscreen lock that requires the signed-in
 * user's password to unlock.
 *
 * - Rendered through a portal on <body> so the control panel underneath can be
 *   made `inert` (no taps, no keyboard focus) while locked.
 * - The password is checked in the main process (AUTH_VERIFY_PASSWORD), which
 *   rate-limits wrong attempts without locking the user's login account.
 */
import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SCOREBOARD_QUERY } from '@shared/types'
import { AUTH_DISABLED } from '@shared/featureFlags'
import './ControlLockOverlay.css'

interface ControlLockOverlayProps {
  /** Username of the signed-in operator (shown as a hint) */
  username: string | null
  /** Called once the password has been verified */
  onUnlocked: () => void
}

interface VerifyResult {
  success?: boolean
  error?: string
}

export function ControlLockOverlay({ username, onUnlocked }: ControlLockOverlayProps): React.ReactElement {
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if ((!password && !AUTH_DISABLED) || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await window.electron.ipcRenderer.invoke(SCOREBOARD_QUERY, {
        type: 'AUTH_VERIFY_PASSWORD',
        password,
      }) as VerifyResult | undefined
      if (result?.success) {
        setPassword('')
        onUnlocked()
        return // overlay unmounts — no further state updates
      }
      // No reply at all = main process predates AUTH_VERIFY_PASSWORD (app not restarted after update)
      setError(result == null
        ? 'Unlock check unavailable. Please restart the app.'
        : (result.error ?? 'Incorrect password.'))
    } catch {
      setError('Could not verify the password. Please try again.')
    }
    setPassword('')
    setBusy(false)
    inputRef.current?.focus()
  }

  // Swallow every pointer/touch event so nothing leaks to the control panel.
  // Only block the browser default on the backdrop itself, otherwise the
  // password field could not receive focus.
  function block(e: React.SyntheticEvent): void {
    e.stopPropagation()
    if (e.target === e.currentTarget) e.preventDefault()
  }

  return createPortal(
    <div
      className="cp-lock"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cp-lock-title"
      aria-describedby="cp-lock-desc"
      onClick={block}
      onMouseDown={block}
      onTouchStart={block}
      onTouchEnd={block}
    >
      <div className="cp-lock__card">
        <div className="cp-lock__icon" aria-hidden="true">🔒</div>
        <div>
          <h2 id="cp-lock-title" className="cp-lock__title">Control Panel Locked</h2>
          <p id="cp-lock-desc" className="cp-lock__desc">
            All touchscreen buttons are disabled. Clocks and game status keep running normally.
            {AUTH_DISABLED ? 'Tap Unlock Controls to continue.' : 'Enter your password to unlock.'}
          </p>
        </div>
        {username && (
          <div className="cp-lock__user">
            Signed in as <strong>{username}</strong>
          </div>
        )}

        <form className="cp-lock__form" onSubmit={handleSubmit} noValidate>
          {!AUTH_DISABLED && <label htmlFor="cp-lock-password" className="cp-lock__sr-only">Password</label>}
          {!AUTH_DISABLED && <div className="cp-lock__field">
            <input
              id="cp-lock-password"
              ref={inputRef}
              className={`cp-lock__input${error ? ' cp-lock__input--error' : ''}`}
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={e => { setPassword(e.target.value); if (error) setError('') }}
              readOnly={busy}
              placeholder="Password"
              autoComplete="current-password"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'cp-lock-error' : undefined}
            />
            <button
              type="button"
              className="cp-lock__toggle"
              onClick={() => { setShowPassword(v => !v); inputRef.current?.focus() }}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? 'HIDE' : 'SHOW'}
            </button>
          </div>}

          <div id="cp-lock-error" className="cp-lock__error" role="alert">
            {error}
          </div>

          <button type="submit" className="cp-lock__submit" disabled={busy || (!AUTH_DISABLED && password.length === 0)}>
            {busy ? 'Checking…' : '🔓 Unlock Controls'}
          </button>
        </form>
      </div>
    </div>,
    document.body
  )
}

export default ControlLockOverlay
