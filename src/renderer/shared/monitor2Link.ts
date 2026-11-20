/**
 * Control Panel → Monitor 2 (stats window) link.
 *
 * The Box Score lives on Monitor 2. The control panel's BOX SCORE button opens that
 * window and asks it to show the Box Score view. Both windows are the same origin, so a
 * BroadcastChannel reaches a window that is already open, and localStorage carries the
 * request to a window that is still loading.
 */

export type Monitor2View = 'record' | 'box'

const CHANNEL = 'liga-monitor2'
const PENDING_KEY = 'monitor2-pending-view'

export function openBoxScoreOnMonitor2(): void {
  try { localStorage.setItem(PENDING_KEY, 'box') } catch { /* storage unavailable */ }
  try {
    const ch = new BroadcastChannel(CHANNEL)
    ch.postMessage({ type: 'SHOW_VIEW', view: 'box' satisfies Monitor2View })
    ch.close()
  } catch { /* BroadcastChannel unavailable */ }
  void window.electron.ipcRenderer.invoke('scoreboard:query', { type: 'OPEN_STATS_CONTROL' })
}

/** Monitor 2 side: a view requested before this window finished loading (consumed once). */
export function takePendingMonitor2View(): Monitor2View | null {
  try {
    const v = localStorage.getItem(PENDING_KEY)
    localStorage.removeItem(PENDING_KEY)
    return v === 'box' || v === 'record' ? v : null
  } catch {
    return null
  }
}

/** Monitor 2 side: listen for view requests from the control panel. Returns an unsubscribe. */
export function onMonitor2ViewRequest(handler: (view: Monitor2View) => void): () => void {
  let ch: BroadcastChannel | null = null
  try {
    ch = new BroadcastChannel(CHANNEL)
    ch.onmessage = (e: MessageEvent) => {
      const msg = e.data as { type?: string; view?: string }
      if (msg?.type === 'SHOW_VIEW' && (msg.view === 'box' || msg.view === 'record')) {
        try { localStorage.removeItem(PENDING_KEY) } catch { /* ignore */ }
        handler(msg.view)
      }
    }
  } catch { /* BroadcastChannel unavailable */ }
  return () => ch?.close()
}
