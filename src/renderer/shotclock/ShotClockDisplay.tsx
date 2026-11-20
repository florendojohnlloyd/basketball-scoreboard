/**
 * Shot Clock TV — full-screen red 7-segment LED readout "SS.hh".
 *
 * Sync: subscribes to the same SCOREBOARD_STATE broadcast the main scoreboard
 * uses (the old 'gameState:update' channel was never sent by the main process,
 * so this window used to freeze on its initial value). Hundredths are smoothed
 * between broadcasts by useSmoothCountdownMs, the same hook the main scoreboard
 * uses, so both TVs show identical values.
 */
import React, { useEffect, useState } from 'react'
import type { GameState, ShotClockState } from '../../shared/types'
import { SCOREBOARD_STATE, SCOREBOARD_QUERY } from '../../shared/types'
import { useSmoothCountdownMs } from '../shared/useSmoothCountdown'
import { splitShotClockMs } from '../shared/clockUtils'
import { SevenSegmentDigit, DIGIT_W, DIGIT_H } from './SevenSegment'

// ── Layout in SVG user units ────────────────────────────────────────────────
const BIG_GAP = 14
const SMALL_SCALE = 0.5
const SMALL_W = DIGIT_W * SMALL_SCALE
const SMALL_GAP = 7
const DP_SIZE = 10

const TENS_X = 0
const UNITS_X = DIGIT_W + BIG_GAP
const DP_X = UNITS_X + DIGIT_W + 8
const TENTHS_X = DP_X + DP_SIZE + 8
const HUNDREDTHS_X = TENTHS_X + SMALL_W + SMALL_GAP
const SMALL_Y = DIGIT_H - DIGIT_H * SMALL_SCALE // bottom-aligned with the big digits
const TOTAL_W = HUNDREDTHS_X + SMALL_W
const PAD = 6
const VIEW_BOX = `${-PAD} ${-PAD} ${TOTAL_W + PAD * 2} ${DIGIT_H + PAD * 2}`

/** Live shot clock state from the main process */
function useShotClockFeed(): ShotClockState | null {
  const [shot, setShot] = useState<ShotClockState | null>(null)

  useEffect(() => {
    const ipc = window.electron?.ipcRenderer
    if (!ipc) return
    let gotBroadcast = false

    const onState = (raw: unknown): void => {
      const state = raw as GameState | null | undefined
      if (state?.shotClock) {
        gotBroadcast = true
        setShot(state.shotClock)
      }
    }

    const off: unknown = ipc.on(SCOREBOARD_STATE, onState)

    // Initial snapshot (ignored if a live broadcast already arrived)
    ipc.invoke(SCOREBOARD_QUERY, { type: 'GET_STATE' })
      .then((raw: unknown) => {
        const state = raw as GameState | null | undefined
        if (!gotBroadcast && state?.shotClock) setShot(state.shotClock)
      })
      .catch(() => { /* main not ready yet — broadcasts will fill in */ })

    return () => {
      if (typeof off === 'function') (off as () => void)()
      else ipc.removeListener?.(SCOREBOARD_STATE, onState)
    }
  }, [])

  return shot
}

export function ShotClockDisplay(): React.ReactElement {
  const shot = useShotClockFeed()
  const enabled = shot !== null && shot.enabled !== false
  const running = enabled && shot !== null && shot.running
  const ms = useSmoothCountdownMs(shot?.displayMs ?? 0, running)
  const { seconds, hundredths } = splitShotClockMs(ms)

  // Leading zero is blanked like a real shot clock ( 9.45 not 09.45).
  // Dashes = connecting / shot clock turned off.
  const secText = enabled ? String(Math.min(seconds, 99)).padStart(2, ' ') : '--'
  const fracText = enabled ? String(hundredths).padStart(2, '0') : '  '

  return (
    <div className="shotclock-container">
      <svg
        className="sc-led"
        viewBox={VIEW_BOX}
        preserveAspectRatio="xMidYMid meet"
        role="timer"
        aria-label={enabled ? `Shot clock ${seconds} seconds` : 'Shot clock off'}
      >
        <SevenSegmentDigit char={secText[0]} x={TENS_X} y={0} />
        <SevenSegmentDigit char={secText[1]} x={UNITS_X} y={0} />
        <rect
          x={DP_X}
          y={DIGIT_H - DP_SIZE}
          width={DP_SIZE}
          height={DP_SIZE}
          rx={1.5}
          className={enabled ? 'sc-seg sc-seg--on' : 'sc-seg sc-seg--off'}
        />
        <SevenSegmentDigit char={fracText[0]} x={TENTHS_X} y={SMALL_Y} scale={SMALL_SCALE} />
        <SevenSegmentDigit char={fracText[1]} x={HUNDREDTHS_X} y={SMALL_Y} scale={SMALL_SCALE} />
      </svg>
    </div>
  )
}
