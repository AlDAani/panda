import { MESSENGERS } from './messengers'
import { REAL_CALL_MS } from './rules'

/** Missed at more looks in a row than this, a messenger's next hold is another voice message, not the same call. */
const BLINKS = 1
/** Off the mic this long, the call is over (watch.ts NEW_CALL_MS), and what was said of it no longer holds. */
const OVER_MS = 2 * 60_000

/**
 * "Record calls without asking" asks nobody, so it is strict: once a recording was stopped or paused by a person, or
 * broke, the call it belonged to is only offered, as it is without this setting, until its app has let go of the mic for good.
 */
export function createAutoGate() {
  const apps = new Map<string, { last: number; run: number; away: number; blocked: boolean }>()
  // a call that is on already when the app opens may be the one that was stopped before it was closed
  let blockSeen = true, endedByCall = false
  let waiting: { app: string; fn: () => void } | undefined
  const block = () => { for (const a of apps.values()) a.blocked = true; blockSeen = true; waiting = undefined }
  return {
    /** one look at the mic, whether or not something records */
    look(now: number, onMic: ReadonlySet<string>) {
      endedByCall = false
      for (const [app, a] of [...apps]) if (now - a.last >= OVER_MS) apps.delete(app)
      for (const [app, a] of apps) if (!onMic.has(app)) a.away++
      for (const app of onMic) {
        const a = apps.get(app)
        if (!a) { apps.set(app, { last: now, run: 0, away: 0, blocked: blockSeen }); continue }
        if (a.away > BLINKS) a.run = 0
        else if (!a.away) a.run += Math.min(now - a.last, 10_000)
        a.last = now; a.away = 0; a.blocked ||= blockSeen
      }
      blockSeen = false
      const w = waiting, a = w && apps.get(w.app)
      if (w && a && a.last === now && a.run >= REAL_CALL_MS && !a.blocked) { waiting = undefined; w.fn() }
    },
    /** now: it may be recorded. later: once it has proved to be a call. no: it is only offered. */
    may(app: string | null): 'now' | 'later' | 'no' {
      // the call that was stopped may still go on beside this one, and it would be recorded too
      if (blockSeen || [...apps.values()].some((a) => a.blocked)) return 'no'
      return app && MESSENGERS.has(app) && (apps.get(app)?.run ?? 0) < REAL_CALL_MS ? 'later' : 'now'
    },
    wait(app: string, fn: () => void) { waiting = { app, fn } },
    cancel() { const was = !!waiting; waiting = undefined; return was },
    /** The calls that are on now are only offered. */
    block,
    /** The recording is about to be ended because its call is gone: when that call comes back, it is recorded again. */
    callEnded() { endedByCall = true },
    /** a recording ended */
    stopped() { if (!endedByCall) block(); endedByCall = false },
  }
}
export const autoGate = createAutoGate()
