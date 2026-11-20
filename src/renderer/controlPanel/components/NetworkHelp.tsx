/**
 * NetworkHelp — shown under the Remote Monitor 2 / Mobile Viewer URL.
 *
 * Helps when a phone can't open the page after the PC joined a different Wi-Fi:
 *  - other LAN addresses to try (PC with several adapters),
 *  - the Windows network type + whether the firewall lets phones in,
 *  - a "Fix Firewall" button (one Windows admin prompt),
 *  - the two causes the app can't fix (different Wi-Fi, guest Wi-Fi isolation).
 * The check re-runs every 15 s, so switching Wi-Fi is picked up on its own.
 */
import React, { useCallback, useEffect, useState } from 'react'
import { SCOREBOARD_QUERY } from '@shared/types'
import type { NetworkCheck } from '@shared/types'

const RECHECK_MS = 15000

export function NetworkHelp({ otherUrls = [] }: { otherUrls?: string[] }): React.ReactElement {
  const [check, setCheck] = useState<NetworkCheck | null>(null)
  const [fixing, setFixing] = useState(false)
  const [note, setNote] = useState('')

  const runCheck = useCallback(() => {
    window.electron.ipcRenderer
      .invoke(SCOREBOARD_QUERY, { type: 'NETWORK_CHECK' })
      .then((raw: unknown) => { if (raw && typeof raw === 'object' && 'message' in raw) setCheck(raw as NetworkCheck) })
      .catch(() => { /* older main process — keep the tips only */ })
  }, [])

  useEffect(() => {
    runCheck()
    const t = window.setInterval(runCheck, RECHECK_MS)
    return () => window.clearInterval(t)
  }, [runCheck])

  async function handleFix(): Promise<void> {
    setFixing(true)
    setNote('Windows will ask for permission — press Yes.')
    try {
      const res = await window.electron.ipcRenderer.invoke(SCOREBOARD_QUERY, { type: 'NETWORK_FIX_FIREWALL' }) as
        { success?: boolean; error?: string; check?: NetworkCheck } | undefined
      if (res?.check) setCheck(res.check)
      setNote(res?.success ? 'Firewall fixed. Reload the page on the phone.' : (res?.error ?? 'Could not change the firewall.'))
    } catch (e) {
      setNote(`Could not change the firewall: ${(e as Error).message}`)
    } finally {
      setFixing(false)
    }
  }

  const tone = check?.firewallOk === false ? '#f87171' : check?.firewallOk ? '#34d399' : '#94a3b8'

  return (
    <div className="mobile-viewer-panel__access" style={{ marginTop: 10 }} data-testid="network-help">
      {otherUrls.length > 0 && (
        <div className="mobile-viewer-panel__row">
          <span className="mobile-viewer-panel__label">Not opening? Also try</span>
          <span className="mobile-viewer-panel__url">{otherUrls.join('   ·   ')}</span>
        </div>
      )}

      <div className="mobile-viewer-panel__row">
        <span className="mobile-viewer-panel__label">Network</span>
        <span style={{ color: tone, fontWeight: 700 }}>
          {check ? `${check.profiles.join(', ') || '—'} · ${check.message}` : 'Checking…'}
        </span>
      </div>

      {check?.firewallOk === false && (
        <div className="mobile-viewer-panel__row">
          <button type="button" className="mobile-viewer-panel__btn mobile-viewer-panel__btn--primary" onClick={() => { void handleFix() }} disabled={fixing}>
            {fixing ? 'Fixing…' : '🛡 Fix Firewall'}
          </button>
        </div>
      )}
      {note && <small className="mobile-viewer-panel__hint" role="status">{note}</small>}

      <small className="mobile-viewer-panel__hint">
        The phone must be on the <b>same Wi-Fi</b> as this PC. The address changes when this PC joins a different
        Wi-Fi, so open the address shown above (not an old bookmark). Guest / public Wi-Fi often blocks devices from
        talking to each other; then use your own router or the phone&apos;s hotspot for both devices.
      </small>
    </div>
  )
}

export default NetworkHelp
