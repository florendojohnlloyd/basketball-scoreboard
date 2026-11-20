/**
 * QuickStartScreen — EVENT MODE start screen (featureFlags.AUTH_DISABLED).
 *
 * Replaces the username/password LoginScreen while login is switched off: one big PLAY
 * button opens the app as an Admin operator. The real LoginScreen is untouched and comes
 * back as soon as AUTH_DISABLED is set to false.
 */
import React, { useState } from 'react'
import { SCOREBOARD_QUERY } from '@shared/types'
import { QUICK_START_USER } from '@shared/featureFlags'
import './QuickStartScreen.css'

interface QuickStartScreenProps {
  onLogin: (user: { id: string; username: string; role: string }) => void
}

export function QuickStartScreen({ onLogin }: QuickStartScreenProps): React.ReactElement {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function handlePlay(): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await window.electron.ipcRenderer.invoke(SCOREBOARD_QUERY, { type: 'AUTH_QUICK_START' }) as
        { success?: boolean; user?: { id: string; username: string; role: string }; error?: string } | undefined
      if (res?.success && res.user) {
        onLogin(res.user)
        return
      }
      setError(res?.error ?? 'Could not start. Please restart the app.')
    } catch {
      // Main process unreachable: still let the operator in (same Admin user the main process would create)
      onLogin({ ...QUICK_START_USER })
      return
    }
    setBusy(false)
  }

  return (
    <div className="qs">
      <div className="qs__card">
        <div className="qs__ball" aria-hidden="true">🏀</div>
        <h1 className="qs__title">Scoreboard</h1>
        <p className="qs__sub">Press PLAY to start</p>
        <button type="button" className="qs__play" onClick={() => { void handlePlay() }} disabled={busy} autoFocus>
          <span className="qs__play-icon" aria-hidden="true">▶</span>
          {busy ? 'Starting…' : 'PLAY'}
        </button>
        {error && <p className="qs__error" role="alert">{error}</p>}
      </div>
    </div>
  )
}

export default QuickStartScreen
