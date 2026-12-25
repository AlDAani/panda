import { REAL_CALL_MS } from './rules'

/** Off the mic for less than this, it is the same call: a new headset, a mute. */
const BLIP_MS = 45_000
/** Off the mic for less than this, a call that was not wanted is still the same one. */
const MUTE_MS = 9_000
/** Off the mic this long, the call is over (watch.ts NEW_CALL_MS) */
const OVER_MS = 2 * 60_000
/** A recording that starts this soon after the app let go of the mic is still a recording of that call. */
const JUST_NOW_MS = 10_000
/** How long after the first sound it is said again that nothing records */
const AGAIN_MS = [60_000, 5 * 60_000]

export type Missed = { app: string; from: number; to: number; /** false: a browser on the mic, and nothing told that it was a call */ known: boolean }
type Call = { start: number; last: number; held: number; best: { ms: number; from: number; to: number }; heardAt?: number; again: number; known: boolean; declined: boolean }
type Deps = { on(): boolean; /** nothing on screen says it, so the sound comes again */ repeats(): boolean; signal(): void; missed(m: Missed): void }

/**
 * Every call that nobody records, from the mic alone. The offer of a call is made once and may go unheard, and some calls
 * are never recognised: this says so again while the call lasts, and leaves a notice after it.
 */
export function createCallLog() {
  const calls = new Map<string, Call>()
  let d: Deps | undefined, clock = 0, wasRecording = false, broke = false, unanswered = false
  const finish = (app: string, c: Call) => {
    calls.delete(app)
    if (d?.on() && !c.declined && c.best.ms >= REAL_CALL_MS) d.missed({ app, from: c.best.from, to: c.best.to, known: c.known })
  }
  return {
    hook(deps: Deps) { d = deps },
    /** one look at the mic. ready: the first run is over */
    look(now: number, onMic: ReadonlySet<string>, o: { recording: boolean; ready: boolean }) {
      clock = now
      // the calls of the first run are nobody's to record yet
      if (!o.ready) calls.clear()
      if (o.recording) {
        for (const [app, c] of [...calls]) if (onMic.has(app) || now - c.last < JUST_NOW_MS) calls.delete(app); else finish(app, c)
        wasRecording = true; broke = false
        return
      }
      // the person ended the recording with the call still on: they want no more of it
      const enough = wasRecording && !broke
      wasRecording = false
      for (const app of onMic) {
        let c = calls.get(app)
        // the next call in the same app: the one before it is told of, and this one starts from nothing
        if (c && now - c.last > BLIP_MS) { finish(app, c); c = undefined }
        if (!c) calls.set(app, c = { start: now, last: now, held: 0, best: { ms: 0, from: now, to: now }, again: 0, known: false, declined: false })
        // a look that came late (the Mac slept) counts for little
        else c.held += Math.min(now - c.last, 5000)
        // a mute lasts a look or two; an app that was away for longer may be back with another call
        if (now - c.last > MUTE_MS) c.declined = false
        c.last = now
        if (c.held >= c.best.ms) c.best = { ms: c.held, from: c.start, to: now }
        if (enough) c.declined = true
        if (!d?.on() || c.declined || !o.ready) continue
        if (c.heardAt === undefined) {
          if (c.held >= REAL_CALL_MS) { c.heardAt = now; d.signal() }
        } else if (d.repeats() && c.again < AGAIN_MS.length && now - c.heardAt >= AGAIN_MS[c.again]) { c.again++; d.signal() }
      }
      for (const [app, c] of [...calls]) if (now - c.last >= OVER_MS) finish(app, c)
    },
    /** This call was offered and is about to be heard. false: it was heard a moment ago, or it is not wanted. */
    heard(app: string | null | undefined): boolean {
      const c = app ? calls.get(app) : undefined
      if (!c) return true
      if (c.declined) return false
      c.known = true
      if (c.heardAt !== undefined && clock - c.heardAt < 30_000) return false
      if (c.heardAt === undefined) c.heardAt = clock
      return true
    },
    /** Its recording ended too early by itself, so the call is offered again. */
    wanted(app: string) { const c = calls.get(app); if (c) c.declined = false },
    /** The card is closing because nobody touched it, and that is no answer. */
    unanswered() { unanswered = true },
    takeUnanswered() { const u = unanswered; unanswered = false; return u },
    /** calls are noticed again after a time when they were not */
    reset() { calls.clear(); wasRecording = broke = false },
    /** The card was closed by hand: this call is not wanted. */
    decline(app: string | null) { const c = app ? calls.get(app) : undefined; if (c) c.declined = true },
    /** The recording ended, or is about to, though nobody wanted it to: its call is offered again. */
    broke(is = true) { broke = is },
    takeBroke() { const b = broke; broke = false; return b },
    /** quitting: what was missed is told at the next start */
    flush() { for (const [app, c] of [...calls]) finish(app, c) },
  }
}
export const callLog = createCallLog()
