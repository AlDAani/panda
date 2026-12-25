import { spawn } from './childProcess'
import { helperPath } from './calendar'
import { onCaptureStart, onRecordingEvent, type RecordingEvent } from './capture'
import { activeMeeting, onMeetingStart, onMeetingStop } from './meeting'
import { isFake } from './paths'
import { loadSettings } from './settings'
import { soundsOf } from '../shared/visibility'
import { discreet, stealthy } from './windows'
import { callLog } from './calls'
import { whenCall } from './mic'

/** start: it records. stop: it ended. trouble: no recording, or a side is missing. call: a call began and nothing records. */
export type Cue = 'start' | 'stop' | 'trouble' | 'call'

/** One of the two sides still not coming in this long after the start: something is wrong. */
const SILENT_START_MS = 10_000

/** With nothing on screen, sounds are what says whether a recording is on. */
export function createSignals(d: { play(cue: Cue): void; setTimer?(fn: () => void, ms: number): unknown; clearTimer?(t: unknown): void }) {
  const setTimer = d.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = d.clearTimer ?? ((t) => clearTimeout(t as NodeJS.Timeout))
  let waiting = false, broke = false, timer: unknown, meeting: string | undefined
  const sides = new Set<'me' | 'them'>()
  const told = new Set<string>()
  const trouble = (why: string) => { if (told.has(why)) return; told.add(why); d.play('trouble') }
  return {
    started(id: string) {
      meeting = id; waiting = true; broke = false; told.clear(); sides.clear()
      clearTimer(timer)
      timer = setTimer(() => { if (waiting && !told.size) trouble('nothing-recorded') }, SILENT_START_MS)
    },
    stopped() {
      clearTimer(timer); waiting = false
      // the trouble was said already, and a calm "stopped" after it would take it back
      if (!broke) d.play('stop')
    },
    /** Samples of this side came in. Both sides, not the press of a key, say that it records. */
    heard(id: string, side: 'me' | 'them') {
      if (!waiting || id !== meeting) return
      sides.add(side)
      if (sides.size === 2) { waiting = false; clearTimer(timer); d.play('start') }
    },
    event(e: Pick<RecordingEvent, 't'> & { code?: string; state?: string; meetingId?: string }) {
      // a recording that goes on with the mic off sends nothing of it, and that is no trouble
      if (e.t === 'mic-state' && e.meetingId && ['off', 'muting', 'restoring-off'].includes(e.state ?? '')) this.heard(e.meetingId, 'me')
      else if (e.t === 'gave-up') { broke = true; trouble('gave-up') }
      else if (e.t === 'warn' && (e.code === 'no-mic' || e.code === 'mic-lost')) trouble('mic')
      else if (e.t === 'warn' && e.code === 'no-system-audio') trouble(e.code)
      // lost once more, it is said once more
      else if (e.t === 'warn' && e.code === 'mic-back') told.delete('mic')
    },
    /** it could not even start */
    failed() { d.play('trouble') },
    /** a call began and nothing records it */
    called() { d.play('call') },
    /** started, and nothing was said of it yet */
    pending: () => waiting && !told.size,
    /** pressed again by someone who did not notice that it records already */
    confirm() { d.play('start') },
  }
}

let signals: ReturnType<typeof createSignals> | undefined

export function hookSignals(file: string, os: string = process.platform) {
  let last: Promise<unknown> = Promise.resolve()
  const play = (cue: Cue) => {
    if (!discreet()) return
    // with nothing on screen, these two are the only word of a call that is being lost
    const on = soundsOf(loadSettings(file)) || (stealthy() && (cue === 'trouble' || cue === 'call'))
    console.info('PANDA', `signal ${cue}${on ? '' : ' (sounds are off)'}`)
    // Linux has no helper that plays them
    if (!on || isFake() || os === 'linux') return
    // one after another, so a stop and a start stay two sounds
    last = last.then(() => new Promise<void>((done) => {
      const child = spawn(helperPath(), ['dictation-sound', `rec-${cue}`], { stdio: 'ignore', timeout: 5000, windowsHide: true })
      child.on('error', (e) => { console.warn('PANDA', 'a signal could not be played', e); done() })
      child.on('close', (code) => { if (code && os === 'win32') console.warn('PANDA', `the signal ${cue} was not played (${code})`); done() })
    }))
  }
  const s = signals = createSignals({ play })
  onMeetingStart((m) => s.started(m.id))
  onCaptureStart((c, id) => c.on('pcm', (track, _ms, samples) => { if (samples.length) s.heard(id, track) }))
  onMeetingStop(() => s.stopped())
  onRecordingEvent((e) => { if (e.t === 'gave-up') callLog.broke(); s.event(e) })
}
export const signalFailed = () => signals?.failed()
/** app: a messenger is given a minute first, since a voice message is no call */
export const signalCall = (app?: string | null) => whenCall(app, () => { if (!activeMeeting() && callLog.heard(app)) signals?.called() })
/** a call that nothing records still goes on, or was never recognised as one */
export const signalAgain = () => { if (!activeMeeting()) signals?.called() }
export const signalOn = () => signals?.confirm()
/** In stealth the shortcut does not stop a recording before a sound told of it: the second press comes from someone who heard nothing yet. */
export const signalsPending = (): boolean => stealthy() && !!signals?.pending()
