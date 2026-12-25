/** The rules that decide when a hidden recording ends or splits. Plain functions, so the tests can go through them. */

/** Off the mic this long, a call is over for the screen: icons coming back in the middle of a call would give the app away. */
export const CALL_OVER_MS = 5 * 60_000
/** Off the mic this long and quiet, the recording ends. Its icons still wait for CALL_OVER_MS. */
export const STOP_AFTER_MS = 2 * 60_000
/** A quiet minute, the same as CALL_SILENCE_MS in detect.ts */
const QUIET_MS = 60_000
/** With no call app to go by, nothing heard for this long ends the conversation. */
const NOTHING_HEARD_MS = 15 * 60_000
/** A call app that held the mic this long was in a call; a voice message in a messenger is not one. */
export const REAL_CALL_MS = 60_000
/** A call app off the mic this long is in no call, whatever still plays on the computer. Long, since some apps let go of the mic while muted. */
const LONG_GONE_MS = 90 * 60_000
/** Nobody heard for this long: over, even with an app still on the mic (Discord stays there all day). */
const DEAD_QUIET_MS = 30 * 60_000

/**
 * A hidden recording asks nobody whether to stop, so it ends by itself.
 * heldMs: how long its call app has held the mic in this recording. callApp: some call app holds the mic now, so somebody
 * is in a call, whichever app it moved to.
 * themSilentMs: how long the other side alone has been quiet; what is said in the room after a call does not keep it
 * going. undefined: the other side is not recorded at all, so only the mic can tell.
 * windowOpen: the call's window was seen just now. nothingHeardMs: quiet on whichever sides do come in.
 */
export function hiddenCallOver(o: { byHand: boolean; seen: boolean; heldMs: number; micIdleMs: number; silentMs: number; themSilentMs?: number; nothingHeardMs?: number; windowOpen?: boolean; paused?: boolean; callApp: boolean }): boolean {
  // started by hand, one short hold of the mic (a pre-join screen, a voice message) says nothing about a call
  const wasCall = o.seen && (!o.byHand || o.heldMs >= REAL_CALL_MS)
  if (wasCall && !o.callApp) {
    if (o.micIdleMs >= STOP_AFTER_MS && o.silentMs >= QUIET_MS) return true
    // paused, nothing is listened to: the mic alone says that the call is over
    if (o.paused && o.micIdleMs >= CALL_OVER_MS) return true
    if (o.micIdleMs >= CALL_OVER_MS && (o.themSilentMs ?? CALL_OVER_MS) >= CALL_OVER_MS) return true
    if (!o.windowOpen && o.micIdleMs >= LONG_GONE_MS) return true
  }
  const quietMs = Math.max(o.silentMs, o.nothingHeardMs ?? 0)
  return quietMs >= DEAD_QUIET_MS || (!o.callApp && quietMs >= NOTHING_HEARD_MS)
}

/**
 * Apps that were on the mic before the recorded call was (Discord sits in its voice channel all day): they are neither
 * this call going on nor the next one, until they have let go of it once.
 */
export function asideApps(before: ReadonlyMap<string, number> | undefined, onMic: ReadonlySet<string>, call: string | null, now: number): ReadonlyMap<string, number> | undefined {
  // one look with nobody on the mic (a new headset, a failed reading) is no letting go
  if (before) return new Map([...before].flatMap(([a, last]) => onMic.has(a) ? [[a, now] as const] : now - last < NEXT_CALL_MS ? [[a, last] as const] : []))
  return call && onMic.has(call) ? new Map([...onMic].filter((a) => a !== call).map((a) => [a, now])) : undefined
}

/** On the mic this long before a meeting is joined, an app is not what that meeting runs in. */
const STANDING_MS = 2 * 60_000
/** Since when each call app has been on the mic. The one that came last is the call; the others were there before it. */
export function createArrivals() {
  const seen = new Map<string, { since: number; last: number }>()
  const since = (a: string) => seen.get(a)?.since ?? -Infinity
  return {
    look(onMic: ReadonlySet<string>, now: number) {
      for (const [a, s] of seen) if (now - s.last > NEXT_CALL_MS) seen.delete(a)
      for (const a of onMic) { const s = seen.get(a); if (s) s.last = now; else seen.set(a, { since: now, last: now }) }
    },
    newestFirst: <T>(list: readonly T[], name: (x: T) => string | null): T[] => [...list].sort((x, y) => { const a = since(name(x) ?? ''), b = since(name(y) ?? ''); return a === b ? 0 : b - a }),
    standing: (now: number): ReadonlySet<string> => new Set([...seen].filter(([, s]) => now - s.since >= STANDING_MS).map(([a]) => a)),
  }
}

/** Every call app off the mic this long, and nobody heard for as long: the next one on the mic is another call. */
export const NEXT_CALL_MS = 45_000
/** The quiet may have ended just before: the new call rings, or people greet each other as it opens. */
const QUIET_LATELY_MS = 20_000

/** quietAt: when it was last quiet for NEXT_CALL_MS */
export type Gap = { lastCall?: number; quietAt?: number }
/** Follows the calls inside one recording. true: a new call has just begun, so it gets a note of its own. */
export function nextCall(g: Gap, o: { onCall: boolean; seen: boolean; now: number; silentMs: number }): boolean {
  if (!o.onCall) { if (o.silentMs >= NEXT_CALL_MS) g.quietAt = o.now; return false }
  const next = o.seen && g.lastCall !== undefined && o.now - g.lastCall >= NEXT_CALL_MS && g.quietAt !== undefined && o.now - g.quietAt <= QUIET_LATELY_MS
  g.lastCall = o.now; g.quietAt = undefined
  return next
}

type Event = { start: number; end: number; url: string | null; attendees: unknown[] }
/**
 * The calendar event a recording started by its shortcut belongs to: one that starts within 10 minutes either way, or
 * one with a call link that is going on. An entry with neither a link nor other people is no meeting.
 */
export function eventNow<E extends Event>(events: readonly E[], now: number): E | undefined {
  const near = (e: E) => Math.abs(e.start - now) <= 10 * 60_000
  return events.filter((e) => e.end > now && (e.url || e.attendees.length > 1) && (near(e) || (!!e.url && e.start <= now)))
    .sort((a, b) => Number(near(b)) - Number(near(a)) || Number(!!b.url) - Number(!!a.url) || Math.abs(a.start - now) - Math.abs(b.start - now))[0]
}
