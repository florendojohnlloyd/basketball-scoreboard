/**
 * CloudBackupSection - automatic encrypted cloud backup status, recovery code and restore-by-code.
 * Lives inside BackupPanel (admin only). Offline venues see a calm "waiting" message, never an error.
 */
import React, { useCallback, useEffect, useState } from 'react'
import { SCOREBOARD_QUERY } from '@shared/types'
import type { CloudBackupStatus } from '@shared/types'

function invoke<T>(query: Record<string, unknown>): Promise<T> {
  return window.electron.ipcRenderer.invoke(SCOREBOARD_QUERY, query) as Promise<T>
}

function describe(st: CloudBackupStatus): string {
  if (!st.enabled) return 'Off (not set up in this version)'
  if (st.pending > 0 && st.offline) return `Waiting for internet - ${st.pending} backup${st.pending === 1 ? '' : 's'} will upload automatically`
  if (st.pending > 0) return `Uploading ${st.pending} backup${st.pending === 1 ? '' : 's'}...`
  if (st.lastUploadAt) return `On - last upload ${new Date(st.lastUploadAt).toLocaleString()}`
  return 'On - the first backup will upload after the next game or on close'
}

function CloudBackupSection(): React.ReactElement {
  const [st, setSt] = useState<CloudBackupStatus | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [reveal, setReveal] = useState(false)
  const [copied, setCopied] = useState(false)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const r = await invoke<{ success?: boolean; status?: CloudBackupStatus }>({ type: 'CLOUD_BACKUP_STATUS_GET' })
      if (r?.success && r.status) setSt(r.status)
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    void refresh()
    const t = setInterval(() => { void refresh() }, 15_000)
    return () => clearInterval(t)
  }, [refresh])

  useEffect(() => {
    if (!st?.enabled) return
    void invoke<{ success?: boolean; recoveryCode?: string }>({ type: 'CLOUD_BACKUP_RECOVERY_CODE_GET' })
      .then(r => { if (r?.success && r.recoveryCode) setCode(r.recoveryCode) })
      .catch(() => { /* ignore */ })
  }, [st?.enabled])

  if (!st) return <></>

  const masked = code ? code.replace(/[A-Z0-9]/g, (c, i) => (i < 5 ? c : '*')) : ''

  async function restore(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const r = await invoke<{ success?: boolean; cancelled?: boolean; error?: string }>({ type: 'CLOUD_BACKUP_RESTORE_WITH_CODE', code: input })
      if (!r?.success && !r?.cancelled) setError(r?.error ?? 'Restore failed')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <fieldset className="backup-panel__fieldset" data-testid="cloud-backup-section">
      <legend>Cloud Backup (encrypted)</legend>
      <div className="backup-panel__row backup-panel__row--wrap" role="status">
        <span aria-hidden="true">&#9729;</span>
        <span data-testid="cloud-backup-status">{describe(st)}</span>
        {st.lastResult === 'failed' && st.lastError && (
          <small className="backup-panel__hint">Last upload problem: {st.lastError}</small>
        )}
        {st.secretsPlaintext && (
          <small className="backup-panel__hint" data-testid="cloud-backup-plaintext-warning">Warning: this PC cannot encrypt saved credentials (OS secure storage unavailable), so cloud backup keys are stored unencrypted on disk.</small>
        )}
      </div>
      {st.enabled && code && (
        <>
          <div className="backup-panel__row backup-panel__row--wrap">
            <strong>Recovery Code:</strong>
            <code className="cloud-backup__code" data-testid="cloud-backup-code">{reveal ? code : masked}</code>
            <button className="backup-panel__btn backup-panel__btn--secondary" onClick={() => setReveal(v => !v)}>
              {reveal ? 'Hide' : 'Reveal'}
            </button>
            <button
              className="backup-panel__btn backup-panel__btn--secondary"
              onClick={() => { void navigator.clipboard.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }) }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button className="backup-panel__btn backup-panel__btn--secondary" onClick={() => window.print()}>Print</button>
          </div>
          <small className="backup-panel__hint">
            Keep this code somewhere safe (print it). If this PC is lost, enter it on a new PC to get your data back.
          </small>
          <div className="cloud-backup__print" aria-hidden="true">
            <h2>LigaControl Recovery Code</h2>
            <p className="cloud-backup__print-code">{code}</p>
            <p>Keep this page safe. Install LigaControl on a new PC, open Settings &gt; Backup &amp; Restore and enter this code under Cloud Backup to restore your leagues and games.</p>
          </div>
          <div className="backup-panel__row backup-panel__row--wrap">
            <input
              className="backup-panel__input"
              placeholder="LIGA-XXXX-XXXX-XXXX"
              aria-label="Recovery code"
              value={input}
              onChange={e => setInput(e.target.value)}
              disabled={busy}
            />
            <button className="backup-panel__btn backup-panel__btn--secondary" disabled={busy || input.trim().length < 12} onClick={() => { void restore() }}>
              {busy ? 'Restoring...' : 'Restore from cloud with recovery code'}
            </button>
          </div>
          {error && <div className="backup-panel__notice backup-panel__notice--error" role="alert">{error}</div>}
        </>
      )}
    </fieldset>
  )
}

export default CloudBackupSection
