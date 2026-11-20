/**
 * TvShotClockValue — shot clock number + hundredths for the main TV layout.
 *
 * Uses the same smoothing hook and SS.hh split as the dedicated Shot Clock TV
 * window, so both displays always show the same time. (Previously this showed
 * Math.ceil seconds next to the hundredths, e.g. "24 .45" at 23.45 s left.)
 * Kept as a tiny component so the 60 fps updates don't re-render the layout.
 */
import React from 'react'
import { useSmoothCountdownMs } from '../../shared/useSmoothCountdown'
import { splitShotClockMs } from '../../shared/clockUtils'

interface TvShotClockValueProps {
  displayMs: number
  running: boolean
  enabled: boolean
}

export function TvShotClockValue({ displayMs, running, enabled }: TvShotClockValueProps): React.ReactElement {
  const ms = useSmoothCountdownMs(displayMs, running && enabled)
  const { seconds, hundredths } = splitShotClockMs(ms)

  return (
    <>
      <span className="tv-mid__shot-num">{enabled ? seconds : ''}</span>
      {enabled && (
        <span style={{
          fontFamily: "'Cursed Timer ULiL', 'Courier New', monospace",
          fontSize: '0.45em',
          fontWeight: 900,
          color: '#ffffff',
          letterSpacing: '0.08em',
          lineHeight: 1
        }}>
          .{String(hundredths).padStart(2, '0')}
        </span>
      )}
    </>
  )
}

export default TvShotClockValue
