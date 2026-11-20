/**
 * TutorialVideo — narrated walkthroughs shown at the bottom of the Legend.
 *
 * Two "videos": MONITOR 1 (the Score tab, main operator) and MONITOR 2 (player stats,
 * statistician). Each plays like a short video: an animated mock of the screen, a spotlight
 * that moves to each control, captions, a progress bar and an English AI voice.
 *
 * The voice is the browser / Windows speech engine (works offline). It prefers a friendly
 * female voice with a slightly brighter pitch; the viewer can pick another installed voice,
 * which is remembered on this PC. Without any voice the steps still play with captions.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './TutorialVideo.css'

type Sport = 'basketball' | 'volleyball'
type Screen = 'm1' | 'm2'

/** Parts of a mock screen a step can point at */
type Spot =
  // Monitor 1
  | 'all' | 'timeout' | 'undo' | 'sc24' | 'sc14' | 'scPause' | 'scOn'
  | 'poss' | 'start' | 'stop' | 'reset' | 'clock' | 'period' | 'break' | 'monitor2' | 'legend' | 'centerUndo'
  // Monitor 2
  | 'm2bar' | 'm2tabs' | 'm2roster' | 'm2target' | 'm2points' | 'm2miss' | 'm2other' | 'm2foul' | 'm2minus' | 'm2box'

export interface TutorialStep { spot: Spot; title: string; text: string }

const M1_BASKETBALL: TutorialStep[] = [
  { spot: 'all', title: 'Welcome', text: 'Hi, and welcome to the scoreboard! In this short video I will show you how to run a basketball game from the main screen, Monitor 1.' },
  { spot: 'clock', title: 'Game clock', text: 'The game clock is in the center. To correct the time, type it in the Set Clock box and press Set Time.' },
  { spot: 'start', title: 'Start', text: 'Press START to run the game clock. When the shot clock is on, it starts together with it.' },
  { spot: 'stop', title: 'Stop', text: 'Press STOP on every whistle. It stops both the game clock and the shot clock.' },
  { spot: 'reset', title: 'Reset', text: 'RESET puts the game clock back to the full quarter. Please use it only between periods.' },
  { spot: 'sc24', title: '24 second reset', text: 'Press 24 to reset the shot clock to twenty four seconds, for example after a change of possession.' },
  { spot: 'sc14', title: '14 second reset', text: 'Press 14 after an offensive rebound to set the shot clock to fourteen seconds.' },
  { spot: 'scPause', title: 'Pause shot clock', text: 'The pause button right next to 14 pauses only the shot clock. Press it again to resume.' },
  { spot: 'scOn', title: 'Shot clock on or off', text: 'When the game clock is lower than the shot clock, the shot clock turns off by itself. You can always turn it back on with the ON button.' },
  { spot: 'poss', title: 'Possession', text: 'Use the POSS buttons, or the possession button under each team, to show who has the ball. It lights up in that team\'s color.' },
  { spot: 'timeout', title: 'Timeout', text: 'Press TIMEOUT on the team side to call a timeout. It sounds the buzzer, stops the clocks and shows the countdown on the big screen.' },
  { spot: 'undo', title: 'Undo timeout', text: 'Pressed timeout by mistake? Press UNDO right next to it, and the timeout is given back.' },
  { spot: 'centerUndo', title: 'Undo', text: 'The UNDO button in the center takes back the last score, foul, possession or clock change.' },
  { spot: 'period', title: 'Next quarter', text: 'Press NEXT Q to move to the next quarter or to overtime. The clock is reset for you.' },
  { spot: 'break', title: 'Halftime and breaks', text: 'BREAK shows a countdown on the big screen between quarters, and HALFTIME after the second quarter. It does not use a team timeout. Press END BREAK to stop it early.' },
  { spot: 'all', title: 'Keyboard shortcuts', text: 'You can also use the keyboard. Space starts and stops the clock, 4 and 1 reset the shot clock to 24 and 14, S pauses the shot clock, and control Z undoes.' },
  { spot: 'monitor2', title: 'Monitor 2', text: 'Points, fouls and player stats are entered on Monitor 2. Open it with the Monitor 2 button, and watch the Monitor 2 video to learn more.' },
  { spot: 'legend', title: 'Legend', text: 'Open the Legend any time to see what every label and button color means. That\'s it. Have a great game!' },
]

const M1_VOLLEYBALL: TutorialStep[] = [
  { spot: 'all', title: 'Welcome', text: 'Hi, and welcome to the scoreboard! This short video shows you how to run a volleyball match from the main screen, Monitor 1.' },
  { spot: 'poss', title: 'Serve', text: 'The serve buttons show which team is serving. The serve moves to the team that wins the rally.' },
  { spot: 'timeout', title: 'Timeout', text: 'Press TIMEOUT on the team side to call a timeout. Each team has two timeouts per set.' },
  { spot: 'period', title: 'Sets', text: 'When a set is over, move to the next set. Sets won are counted for each team.' },
  { spot: 'monitor2', title: 'Monitor 2', text: 'Points, faults and player stats are entered on Monitor 2. Watch the Monitor 2 video to learn more.' },
  { spot: 'legend', title: 'Legend', text: 'Open the Legend any time to see what every label and button color means. Have a great match!' },
]

const M2_BASKETBALL: TutorialStep[] = [
  { spot: 'all', title: 'Welcome to Monitor 2', text: 'Hi again! Monitor 2 is for the statistician. Here you record every point, foul and stat for each player.' },
  { spot: 'm2bar', title: 'Score bar', text: 'The bar on top shows both scores, team fouls, timeouts, the quarter and both clocks, live from Monitor 1.' },
  { spot: 'm2roster', title: 'Pick a player', text: 'Each team has its own side. First, tap a player in the list.' },
  { spot: 'm2target', title: 'Recording for', text: 'The selected player is shown here, so you always know who you are recording for. Tap the X to clear it.' },
  { spot: 'm2points', title: 'Points', text: 'Tap plus three, plus two or plus one for a made shot. The points go to the player and to the team score at the same time.' },
  { spot: 'm2miss', title: 'Missed shots', text: 'Tap MISS for a missed field goal or free throw. This keeps the shooting percentages correct.' },
  { spot: 'm2other', title: 'Other stats', text: 'Rebounds, assists, steals, blocks and turnovers are one tap each.' },
  { spot: 'm2foul', title: 'Fouls', text: 'Tap plus FOUL for a personal foul. It also counts as a team foul, and BONUS shows on the big screen when the limit is reached.' },
  { spot: 'm2minus', title: 'Corrections', text: 'Made a mistake? Use minus one or minus FOUL to correct the player and the team right away.' },
  { spot: 'm2tabs', title: 'Box score', text: 'Switch to Box Score to see the full stats of every player. It updates live.' },
  { spot: 'all', title: 'On a phone or tablet', text: 'Monitor 2 also works on a phone or tablet on the same Wi-Fi. Everything fits on one screen, so there is no need to scroll. Enjoy the game!' },
]

const M2_VOLLEYBALL: TutorialStep[] = [
  { spot: 'all', title: 'Welcome to Monitor 2', text: 'Hi again! Monitor 2 is for the statistician. Here you record every point, fault and stat for each player.' },
  { spot: 'm2bar', title: 'Score bar', text: 'The bar on top shows both scores, sets won, timeouts and who is serving, live from Monitor 1.' },
  { spot: 'm2roster', title: 'Pick a player', text: 'Tap a player in the team list first.' },
  { spot: 'm2points', title: 'Points', text: 'Tap plus one for a point. It goes to the player and to the team score at the same time.' },
  { spot: 'm2other', title: 'Stats', text: 'Spikes, aces, blocks, digs and sets are one tap each. ATTACK records an attack that was not a kill.' },
  { spot: 'm2foul', title: 'Faults', text: 'Tap plus FAULT for a fault, and minus FAULT to correct it.' },
  { spot: 'm2tabs', title: 'Box score', text: 'Switch to Box Score to see the full stats of every player. Enjoy the match!' },
]

export const TUTORIAL_STEPS: Record<Screen, Record<Sport, TutorialStep[]>> = {
  m1: { basketball: M1_BASKETBALL, volleyball: M1_VOLLEYBALL },
  m2: { basketball: M2_BASKETBALL, volleyball: M2_VOLLEYBALL },
}

/** Rough reading time when there is no voice to time the step */
const readMs = (text: string): number => Math.max(3500, text.split(/\s+/).length * 380)

const VOICE_KEY = 'tutorial.voice'
/** Narrator style: warm and friendly, still clear and professional */
const NARRATOR = { pitch: 1.18, rate: 0.98 }

const hasSpeech = (): boolean => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'

function englishVoices(): SpeechSynthesisVoice[] {
  try { return (window.speechSynthesis?.getVoices() ?? []).filter(v => v.lang?.toLowerCase().startsWith('en')) } catch { return [] }
}

/** Saved choice first, then a friendly female voice (natural ones first), then any English voice. */
export function pickVoice(voices: SpeechSynthesisVoice[], saved: string | null): SpeechSynthesisVoice | null {
  if (saved) { const v = voices.find(x => x.name === saved); if (v) return v }
  const female = /ava|jenny|aria|emma|michelle|ana\b|libby|sonia|natasha|clara|zira|hazel|susan|samantha|google us english|female/i
  return voices.find(v => /natural|neural|online/i.test(v.name) && female.test(v.name))
    ?? voices.find(v => female.test(v.name))
    ?? voices.find(v => /natural|neural|online/i.test(v.name))
    ?? voices.find(v => v.lang === 'en-US')
    ?? voices[0] ?? null
}

function readSaved(): string | null { try { return window.localStorage.getItem(VOICE_KEY) } catch { return null } }
function saveVoice(name: string): void { try { window.localStorage.setItem(VOICE_KEY, name) } catch { /* storage blocked */ } }

export function TutorialVideo({ sport }: { sport: Sport }): React.ReactElement {
  const [screen, setScreen] = useState<Screen>('m1')
  const steps = TUTORIAL_STEPS[screen][sport]
  const [idx, setIdx] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [started, setStarted] = useState(false)
  /** 0–1 progress within the current step, for the progress bar */
  const [stepT, setStepT] = useState(0)
  /** bumped on every jump so the same step can be replayed */
  const [nonce, setNonce] = useState(0)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [voiceName, setVoiceName] = useState<string | null>(() => readSaved())
  const timer = useRef<number | null>(null)
  const tick = useRef<number | null>(null)
  const runId = useRef(0)

  // voices load async in Chromium
  useEffect(() => {
    if (!hasSpeech()) return
    const load = (): void => setVoices(englishVoices())
    load()
    window.speechSynthesis.addEventListener?.('voiceschanged', load)
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', load)
  }, [])
  const voice = useMemo(() => pickVoice(voices, voiceName), [voices, voiceName])

  const stopAll = useCallback((): void => {
    runId.current++
    if (timer.current) window.clearTimeout(timer.current)
    if (tick.current) window.clearInterval(tick.current)
    timer.current = null
    tick.current = null
    if (hasSpeech()) window.speechSynthesis.cancel()
  }, [])

  useEffect(() => () => stopAll(), [stopAll])

  // Play one step: speak it (or wait), then move on
  useEffect(() => {
    if (!playing) return
    stopAll()
    const id = runId.current
    const step = steps[idx]
    const dur = readMs(step.text)
    const t0 = performance.now()
    setStepT(0)
    tick.current = window.setInterval(() => setStepT(Math.min(1, (performance.now() - t0) / dur)), 100)

    const next = (): void => {
      if (id !== runId.current) return
      if (idx < steps.length - 1) setIdx(i => i + 1)
      else { setPlaying(false); setStepT(1); if (tick.current) window.clearInterval(tick.current) }
    }

    if (!muted && hasSpeech()) {
      const u = new SpeechSynthesisUtterance(step.text)
      u.lang = voice?.lang ?? 'en-US'
      u.pitch = NARRATOR.pitch
      u.rate = NARRATOR.rate
      if (voice) u.voice = voice
      u.onend = () => { if (id === runId.current) timer.current = window.setTimeout(next, 650) }
      u.onerror = () => { if (id === runId.current) timer.current = window.setTimeout(next, dur) }
      window.speechSynthesis.speak(u)
      // safety net if the speech engine never fires onend
      timer.current = window.setTimeout(next, dur + 6000)
    } else {
      timer.current = window.setTimeout(next, dur)
    }
  }, [playing, idx, muted, steps, stopAll, nonce, voice])

  const play = (): void => {
    if (!started) { setStarted(true); setIdx(0) }
    else if (!playing && idx === steps.length - 1 && stepT >= 1) setIdx(0)
    setPlaying(true)
  }
  const pause = (): void => { stopAll(); setPlaying(false) }
  const go = (i: number): void => { stopAll(); setStarted(true); setIdx(Math.max(0, Math.min(steps.length - 1, i))); setStepT(0); setNonce(n => n + 1) }
  const switchScreen = (s: Screen): void => {
    if (s === screen) return
    stopAll(); setPlaying(false); setStarted(false); setIdx(0); setStepT(0); setScreen(s)
  }

  const step = steps[Math.min(idx, steps.length - 1)]
  const total = useMemo(() => ((idx + (started ? stepT : 0)) / steps.length) * 100, [idx, stepT, started, steps.length])
  const on = (s: Spot): string => (started && (step.spot === s || step.spot === 'all') ? ' is-spot' : '')
  const vb = sport === 'volleyball'

  return (
    <section className="tut" aria-label="Tutorial video">
      <div className="tut__top">
        <h3 className="tut__heading">🎬 TUTORIAL VIDEO <span>· English narration</span></h3>
        <div className="tut__screens" role="tablist" aria-label="Which screen">
          <button type="button" role="tab" aria-selected={screen === 'm1'} className={screen === 'm1' ? 'is-on' : ''} onClick={() => switchScreen('m1')}>🖥️ MONITOR 1</button>
          <button type="button" role="tab" aria-selected={screen === 'm2'} className={screen === 'm2' ? 'is-on' : ''} onClick={() => switchScreen('m2')}>📊 MONITOR 2</button>
        </div>
      </div>

      <div className={`tut__screen${started ? ' is-started' : ''}${started && step.spot !== 'all' ? ' has-spot' : ''}`}>
        {screen === 'm1' ? (
          /* mock of the Monitor 1 Score tab */
          <div className="tut__mock" aria-hidden="true">
            <div className="tut__bar">
              <span className={`tut__chip${on('monitor2')}`}>📊 MONITOR 2</span>
              <span className={`tut__chip${on('legend')}`}>📖 LEGEND</span>
            </div>
            <div className="tut__grid">
              <div className="tut__pad">
                <b>HOME</b>
                <span className="tut__mono">HM</span>
                <span className={`tut__btn tut__btn--home${on('poss')}`}>{vb ? '🏐 SERVE' : '◀ HAS POSSESSION'}</span>
                <div className="tut__row">
                  <span className={`tut__btn tut__btn--gold${on('timeout')}`}>⏸ TIMEOUT</span>
                  {!vb && <span className={`tut__btn tut__btn--undo${on('undo')}`}>↶ UNDO</span>}
                </div>
              </div>

              <div className="tut__center">
                {!vb && (
                  <div className="tut__row">
                    <span className={`tut__btn${on('sc24')}`}>24s</span>
                    <span className={`tut__btn${on('sc14')}`}>14s</span>
                    <span className={`tut__btn tut__btn--green${on('scPause')}`}>⏸ SHOT</span>
                    <span className={`tut__btn${on('poss')}`}>◀ POSS</span>
                    <span className={`tut__btn${on('poss')}`}>POSS ▶</span>
                    <span className={`tut__btn tut__btn--green${on('scOn')}`}>⚡ ON</span>
                  </div>
                )}
                <div className={`tut__clock${on('clock')}`}>10:00</div>
                {!vb && (
                  <div className="tut__row">
                    <span className={`tut__btn tut__btn--green${on('start')}`}>▶ START</span>
                    <span className={`tut__btn tut__btn--red${on('stop')}`}>⏸ STOP</span>
                    <span className={`tut__btn${on('reset')}`}>↺ RESET</span>
                  </div>
                )}
                <div className="tut__row">
                  {!vb && <span className={`tut__btn${on('break')}`}>☕ BREAK</span>}
                  <span className={`tut__btn${on('period')}`}>{vb ? '▸ NEXT SET' : '⏭ NEXT Q'}</span>
                  <span className={`tut__btn tut__btn--undo${on('centerUndo')}`}>↶ UNDO</span>
                </div>
              </div>

              <div className="tut__pad">
                <b>AWAY</b>
                <span className="tut__mono tut__mono--away">AW</span>
                <span className="tut__btn">{vb ? '🏐 SERVE' : 'GIVE POSSESSION ▶'}</span>
                <div className="tut__row">
                  <span className={`tut__btn tut__btn--gold${on('timeout')}`}>⏸ TIMEOUT</span>
                  {!vb && <span className={`tut__btn tut__btn--undo${on('undo')}`}>↶ UNDO</span>}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* mock of Monitor 2 (player stats) */
          <div className="tut__mock tut__mock--m2" aria-hidden="true">
            <div className={`tut__m2bar${on('m2bar')}`}>
              <span className="tut__m2team tut__m2team--home">HOME <b>58</b></span>
              <span className="tut__m2mid">{vb ? 'SET 2 · 1–0' : 'Q3 · 04:12 · 18'}</span>
              <span className="tut__m2team tut__m2team--away"><b>54</b> AWAY</span>
            </div>
            <div className="tut__m2tools">
              <span className="tut__m2live">● LIVE</span>
              <span className={`tut__chip${on('m2tabs')}`}>Record stats</span>
              <span className={`tut__chip${on('m2tabs')}${on('m2box')}`}>Box score</span>
            </div>
            <div className="tut__m2grid">
              {(['home', 'away'] as const).map(team => (
                <div key={team} className="tut__m2side">
                  <div className={`tut__m2roster${team === 'home' ? on('m2roster') : ''}`}>
                    {['#4 Cruz', '#7 Reyes', '#11 Santos'].map((n, i) => (
                      <span key={n} className={`tut__m2player${team === 'home' && i === 1 ? ' is-sel' : ''}`}>{n}</span>
                    ))}
                  </div>
                  <div className="tut__m2pad">
                    <span className={`tut__m2target${team === 'home' ? on('m2target') : ''}`}>{team === 'home' ? 'Recording for #7 Reyes ✕' : 'Tap a player'}</span>
                    <div className="tut__m2keys">
                      {vb ? (
                        <>
                          <span className={`tut__btn tut__btn--green${team === 'home' ? on('m2points') : ''}`}>+1</span>
                          <span className={`tut__btn${team === 'home' ? on('m2other') : ''}`}>SPIKE</span>
                          <span className={`tut__btn${team === 'home' ? on('m2other') : ''}`}>ACE</span>
                          <span className={`tut__btn${team === 'home' ? on('m2other') : ''}`}>BLOCK</span>
                          <span className={`tut__btn${team === 'home' ? on('m2other') : ''}`}>DIG</span>
                          <span className={`tut__btn tut__btn--red${team === 'home' ? on('m2foul') : ''}`}>+FAULT</span>
                        </>
                      ) : (
                        <>
                          <span className={`tut__btn tut__btn--green${team === 'home' ? on('m2points') : ''}`}>+3</span>
                          <span className={`tut__btn tut__btn--green${team === 'home' ? on('m2points') : ''}`}>+2</span>
                          <span className={`tut__btn tut__btn--green${team === 'home' ? on('m2points') : ''}`}>+1</span>
                          <span className={`tut__btn${team === 'home' ? on('m2minus') : ''}`}>−1</span>
                          <span className={`tut__btn${team === 'home' ? on('m2miss') : ''}`}>MISS FG</span>
                          <span className={`tut__btn${team === 'home' ? on('m2miss') : ''}`}>MISS FT</span>
                          <span className={`tut__btn${team === 'home' ? on('m2other') : ''}`}>REB</span>
                          <span className={`tut__btn${team === 'home' ? on('m2other') : ''}`}>AST</span>
                          <span className={`tut__btn${team === 'home' ? on('m2other') : ''}`}>STL</span>
                          <span className={`tut__btn${team === 'home' ? on('m2other') : ''}`}>BLK</span>
                          <span className={`tut__btn tut__btn--red${team === 'home' ? on('m2foul') : ''}`}>+FOUL</span>
                          <span className={`tut__btn${team === 'home' ? on('m2minus') : ''}`}>−FOUL</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {!started && (
          <button type="button" className="tut__bigplay" onClick={play} aria-label="Play tutorial">
            <span>▶</span>
            <small>{screen === 'm1' ? 'Monitor 1' : 'Monitor 2'} tutorial · {steps.length} steps</small>
          </button>
        )}

        {started && (
          <div className="tut__caption" key={`${screen}-${idx}`} aria-live="polite">
            <strong>{idx + 1}. {step.title}</strong>
            <span>{step.text}</span>
          </div>
        )}
      </div>

      <div className="tut__progress" aria-hidden="true"><i style={{ width: `${total}%` }} /></div>

      <div className="tut__controls">
        <button type="button" onClick={() => go(idx - 1)} disabled={!started || idx === 0} aria-label="Previous step">⏮</button>
        {playing
          ? <button type="button" className="tut__main" onClick={pause} aria-label="Pause">⏸ PAUSE</button>
          : <button type="button" className="tut__main" onClick={play} aria-label="Play">▶ {started ? 'PLAY' : 'START'}</button>}
        <button type="button" onClick={() => go(idx + 1)} disabled={!started || idx === steps.length - 1} aria-label="Next step">⏭</button>
        <button type="button" onClick={() => { go(0); setPlaying(true) }} aria-label="Restart">↺</button>
        <button type="button" onClick={() => { if (!muted && hasSpeech()) window.speechSynthesis.cancel(); setMuted(m => !m) }} aria-label={muted ? 'Unmute narration' : 'Mute narration'}>
          {muted ? '🔇' : '🔊'}
        </button>
        {voices.length > 1 && (
          <select
            className="tut__voice"
            value={voice?.name ?? ''}
            onChange={e => { setVoiceName(e.target.value); saveVoice(e.target.value) }}
            aria-label="Narrator voice"
            title="Narrator voice"
          >
            {voices.map(v => <option key={v.name} value={v.name}>{v.name.replace(/^Microsoft\s+/i, '').replace(/\s+-\s+English.*$/i, '')}</option>)}
          </select>
        )}
        <span className="tut__count">{idx + 1} / {steps.length}</span>
      </div>

      <div className="tut__dots">
        {steps.map((s, i) => (
          <button key={`${s.title}-${i}`} type="button" className={i === idx && started ? 'is-on' : ''} onClick={() => go(i)} title={s.title} aria-label={`Step ${i + 1}: ${s.title}`} />
        ))}
      </div>
      {!hasSpeech() && <p className="tut__note">Voice is not available on this PC — captions only.</p>}
    </section>
  )
}

export default TutorialVideo
