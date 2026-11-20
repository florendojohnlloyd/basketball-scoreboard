/**
 * RemoteStatsPanel — Admin settings for "Remote Monitor 2".
 *
 * Remote Monitor 2 serves the Stats Control (Monitor 2) screen to a browser on
 * another PC in the same LAN, so a second operator can record player stats
 * while the main operator runs the scoreboard here.
 *
 * Shows: enable/disable, port, the URL to open on the other PC, the PIN the
 * other operator must type, a QR code, and how many browsers are connected.
 */

import React, { useState, useEffect, useCallback } from 'react'
import { SCOREBOARD_QUERY, SCOREBOARD_EVENT } from '@shared/types'
import type { RemoteStatsStatus } from '@shared/types'
import { NetworkHelp } from './NetworkHelp'
import './MobileViewerPanel.css'

const DEFAULT_PORT = 8082
const MIN_PORT = 1024
const MAX_PORT = 65535

export function isValidRemoteStatsPort(port: number): boolean {
  return Number.isInteger(port) && port >= MIN_PORT && port <= MAX_PORT
}

export function isValidRemoteStatsPin(pin: string): boolean {
  return /^\d{4,8}$/.test(pin)
}

const EMPTY_STATUS: RemoteStatsStatus = {
  running: false,
  port: 0,
  localUrl: null,
  pin: '',
  qrCodeDataUri: null,
  clientCount: 0,
}

type ActionResult = { success: boolean; status?: RemoteStatsStatus; error?: string }

function RemoteStatsPanel(): React.ReactElement {
  const [portInput, setPortInput] = useState<string>(String(DEFAULT_PORT))
  const [pinInput, setPinInput] = useState<string>('')
  const [status, setStatus] = useState<RemoteStatsStatus>(EMPTY_STATUS)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [portConflictPort, setPortConflictPort] = useState<number | null>(null)

  const applyStatus = useCallback((s: RemoteStatsStatus) => {
    setStatus(s)
    if (s.running && s.port) setPortInput(String(s.port))
    if (s.pin) setPinInput(s.pin)
  }, [])

  const refresh = useCallback(() => {
    window.electron.ipcRenderer
      .invoke(SCOREBOARD_QUERY, { type: 'REMOTE_STATS_GET_STATUS' })
      .then((raw: unknown) => {
        if (raw && typeof (raw as RemoteStatsStatus).running === 'boolean') applyStatus(raw as RemoteStatsStatus)
      })
      .catch(() => { /* leave defaults */ })
  }, [applyStatus])

  // Initial load + light polling so the "connected" count stays current.
  useEffect(() => {
    refresh()
    const t = window.setInterval(refresh, 5000)
    return () => window.clearInterval(t)
  }, [refresh])

  const handleEvent = useCallback((raw: unknown): void => {
    const event = raw as { type: string; status?: RemoteStatsStatus; port?: number }
    if (event.type === 'REMOTE_STATS_STATUS_CHANGED' && event.status) {
      applyStatus(event.status)
      setPortConflictPort(null)
    }
    if (event.type === 'REMOTE_STATS_PORT_CONFLICT') {
      setPortConflictPort(event.port ?? null)
      setBusy(false)
    }
  }, [applyStatus])

  useEffect(() => {
    const cleanup = window.electron.ipcRenderer.on(SCOREBOARD_EVENT, handleEvent)
    return () => {
      if (typeof cleanup === 'function') cleanup()
      else if (window.electron.ipcRenderer.removeListener) window.electron.ipcRenderer.removeListener(SCOREBOARD_EVENT, handleEvent)
    }
  }, [handleEvent])

  async function run(query: Record<string, unknown>, fallbackError: string): Promise<boolean> {
    setError(null)
    setNotice(null)
    setPortConflictPort(null)
    setBusy(true)
    try {
      const result = (await window.electron.ipcRenderer.invoke(SCOREBOARD_QUERY, query)) as ActionResult
      if (result && result.success && result.status) {
        applyStatus(result.status)
        return true
      }
      setError(result?.error ?? fallbackError)
      return false
    } catch (err) {
      setError((err as Error).message ?? fallbackError)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function handleStart(): Promise<void> {
    const port = Number(portInput)
    if (!isValidRemoteStatsPort(port)) {
      setError(`Port must be a whole number between ${MIN_PORT} and ${MAX_PORT}.`)
      return
    }
    await run({ type: 'REMOTE_STATS_START', port }, 'Failed to start Remote Monitor 2.')
  }

  async function handleStop(): Promise<void> {
    await run({ type: 'REMOTE_STATS_STOP' }, 'Failed to stop Remote Monitor 2.')
  }

  async function handleSavePin(): Promise<void> {
    if (!isValidRemoteStatsPin(pinInput)) {
      setError('PIN must be 4 to 8 digits.')
      return
    }
    const ok = await run({ type: 'REMOTE_STATS_SET_PIN', pin: pinInput }, 'Failed to change the PIN.')
    if (ok) setNotice('PIN saved. New connections must use the new PIN.')
  }

  const running = status.running
  const pinDirty = pinInput !== status.pin

  return (
    <div className="mobile-viewer-panel">

      {portConflictPort !== null && (
        <div className="mobile-viewer-panel__banner" role="alert" aria-live="assertive">
          <span className="mobile-viewer-panel__banner-icon">⚠</span>
          <span className="mobile-viewer-panel__banner-text">
            Port {portConflictPort} is already in use. Choose a different port and try again.
          </span>
        </div>
      )}

      <fieldset className="mobile-viewer-panel__fieldset">
        <legend>Remote Monitor 2</legend>

        <div className="mobile-viewer-panel__row mobile-viewer-panel__row--wrap">
          <label className="mobile-viewer-panel__label" htmlFor="remote-stats-enabled">
            <input
              id="remote-stats-enabled"
              type="checkbox"
              checked={running}
              disabled={busy}
              onChange={(e) => { void (e.target.checked ? handleStart() : handleStop()) }}
            />
            {' '}Enable Remote Monitor 2 server
          </label>
        </div>

        <small className="mobile-viewer-panel__hint">
          Lets a second operator use the Monitor 2 stats screen from another PC on the same
          network. On that PC, open the URL below in Chrome or Edge and type the PIN. Both of
          you work on the same live game.
        </small>

        <div className="mobile-viewer-panel__row">
          <label className="mobile-viewer-panel__label" htmlFor="remote-stats-port">Port</label>
          <input
            id="remote-stats-port"
            className="mobile-viewer-panel__input mobile-viewer-panel__input--port"
            type="number"
            inputMode="numeric"
            min={MIN_PORT}
            max={MAX_PORT}
            step={1}
            placeholder={String(DEFAULT_PORT)}
            value={portInput}
            disabled={running || busy}
            onChange={(e) => setPortInput(e.target.value)}
          />
        </div>
        <small className="mobile-viewer-panel__hint">
          Allowed range: {MIN_PORT}–{MAX_PORT} (default {DEFAULT_PORT}). Stop the server to change the port.
        </small>

        <div className="mobile-viewer-panel__row">
          <label className="mobile-viewer-panel__label" htmlFor="remote-stats-pin">PIN</label>
          <input
            id="remote-stats-pin"
            className="mobile-viewer-panel__input mobile-viewer-panel__input--port"
            type="text"
            inputMode="numeric"
            maxLength={8}
            value={pinInput}
            disabled={busy}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            data-testid="remote-stats-pin"
          />
          <button
            className="mobile-viewer-panel__btn mobile-viewer-panel__btn--secondary"
            onClick={() => { void handleSavePin() }}
            disabled={busy || !pinDirty}
          >
            Save PIN
          </button>
        </div>
        <small className="mobile-viewer-panel__hint">
          4 to 8 digits. Give this PIN only to the second operator.
        </small>

        <div className="mobile-viewer-panel__row mobile-viewer-panel__row--actions">
          {running ? (
            <button
              className="mobile-viewer-panel__btn mobile-viewer-panel__btn--secondary"
              onClick={() => { void handleStop() }}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? '⏳ Stopping…' : '⏹ Stop Server'}
            </button>
          ) : (
            <button
              className="mobile-viewer-panel__btn mobile-viewer-panel__btn--primary"
              onClick={() => { void handleStart() }}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? '⏳ Starting…' : '▶ Start Server'}
            </button>
          )}
        </div>

        {error && (
          <div className="mobile-viewer-panel__notice mobile-viewer-panel__notice--error" aria-live="assertive">
            <span className="mobile-viewer-panel__notice-icon">⚠</span>
            <span>{error}</span>
          </div>
        )}
        {notice && !error && (
          <small className="mobile-viewer-panel__hint" aria-live="polite">{notice}</small>
        )}
      </fieldset>

      <fieldset className="mobile-viewer-panel__fieldset">
        <legend>Access</legend>

        <div className="mobile-viewer-panel__row mobile-viewer-panel__row--status" aria-live="polite">
          {running ? (
            <span className="mobile-viewer-panel__status mobile-viewer-panel__status--running" data-testid="remote-stats-status">
              ● Running on port {status.port} · {status.clientCount} connected
            </span>
          ) : (
            <span className="mobile-viewer-panel__status mobile-viewer-panel__status--stopped" data-testid="remote-stats-status">
              ● Stopped
            </span>
          )}
        </div>

        {running && status.localUrl ? (
          <div className="mobile-viewer-panel__access">
            <div className="mobile-viewer-panel__row">
              <span className="mobile-viewer-panel__label">Open on the other PC</span>
              <span className="mobile-viewer-panel__url" data-testid="remote-stats-url">{status.localUrl}</span>
            </div>
            <div className="mobile-viewer-panel__row">
              <span className="mobile-viewer-panel__label">PIN</span>
              <span className="mobile-viewer-panel__url">{status.pin}</span>
            </div>

            {status.qrCodeDataUri && (
              <div className="mobile-viewer-panel__qr-wrap">
                <img
                  className="mobile-viewer-panel__qr"
                  src={status.qrCodeDataUri}
                  alt={`QR code linking to Remote Monitor 2 at ${status.localUrl}`}
                  width={200}
                  height={200}
                />
                <small className="mobile-viewer-panel__hint">
                  A tablet can scan this code instead of typing the URL.
                </small>
              </div>
            )}
            <NetworkHelp otherUrls={status.otherUrls} />
          </div>
        ) : (
          <small className="mobile-viewer-panel__hint">
            Start the server to display the URL and PIN.
          </small>
        )}
      </fieldset>

    </div>
  )
}

export default RemoteStatsPanel
