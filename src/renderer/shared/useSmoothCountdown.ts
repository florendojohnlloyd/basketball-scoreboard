/**
 * useSmoothCountdownMs — smooth sub-second countdown between main-process ticks.
 *
 * The main process ticks the clocks every ~100 ms and broadcasts each result to
 * every window. Showing hundredths straight from those broadcasts makes the last
 * digit jump in ~0.1 s steps, so between two broadcasts we extrapolate locally
 * with requestAnimationFrame. Every broadcast re-anchors the value, which keeps
 * all windows (Shot Clock TV + main scoreboard) locked to the authoritative clock.
 */
import { useEffect, useRef, useState } from 'react'

/** Never run ahead of the last broadcast by more than this (ticks arrive every ~100 ms). */
const MAX_EXTRAPOLATION_MS = 150
/** Small upward corrections (IPC delivery jitter) are absorbed to avoid digit flicker. */
const JITTER_TOLERANCE_MS = 40

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

export function useSmoothCountdownMs(displayMs: number, running: boolean): number {
  const anchorRef = useRef({ ms: displayMs, running, at: nowMs() })
  const lastShownRef = useRef(displayMs)
  const [, setFrame] = useState(0)

  // Re-anchor only when the authoritative value actually changes. Broadcasts for
  // unrelated changes (score, fouls…) carry the same clock value and must not
  // reset the anchor time.
  if (anchorRef.current.ms !== displayMs || anchorRef.current.running !== running) {
    anchorRef.current = { ms: displayMs, running, at: nowMs() }
  }

  // Re-render every animation frame while the clock runs
  useEffect(() => {
    if (!running) return
    let raf = requestAnimationFrame(function tick() {
      setFrame(f => (f + 1) % 1_000_000)
      raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [running])

  let ms = displayMs
  if (running) {
    const elapsed = Math.min(Math.max(nowMs() - anchorRef.current.at, 0), MAX_EXTRAPOLATION_MS)
    ms = Math.max(0, anchorRef.current.ms - elapsed)
    const prev = lastShownRef.current
    if (ms > prev && ms - prev < JITTER_TOLERANCE_MS) ms = prev
  }
  lastShownRef.current = ms
  return ms
}
