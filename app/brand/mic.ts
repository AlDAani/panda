import { callAppName } from '../src/main/detect'
import type { MicApp } from '../src/main/detect'
import { NEW_CALL_MS } from '../src/main/watch'
import { CALL_OVER_MS, REAL_CALL_MS } from './rules'

/** Messengers where the mic is as often a voice message as a call */
const MESSENGERS = new Set(['Telegram', 'Signal', 'Viber', 'VK', 'WhatsApp'])
/** After a voice message the app stays off the screen this long; after a call, CALL_OVER_MS. */
export const VOICE_MESSAGE_GRACE_MS = 45_000

let held = 0, voice = false, last = -Infinity, lastCall = -Infinity
let waiting: { app: string; fn: () => void } | undefined
/** Every look at the mic goes through here. Returns whether a call app is on it. */
export function noteMic(r: { micApps: readonly MicApp[]; runningApps?: readonly string[] }, now = Date.now()): boolean {
  const names = r.micApps.flatMap((m) => callAppName(m.bundleId, r.runningApps) ?? [])
  if (!names.length) return false
  const messenger = names.every((n) => MESSENGERS.has(n))
  // off the mic long enough for the watcher to tell of the next call itself
  if (now - last >= NEW_CALL_MS) waiting = undefined
  if (now - last > VOICE_MESSAGE_GRACE_MS) { held = 0; voice = messenger }
  else { held += Math.min(now - last, 5000); voice &&= messenger }
  last = now
  if (!voice || held >= REAL_CALL_MS) {
    lastCall = now
    const w = waiting; waiting = undefined
    if (w && names.includes(w.app)) w.fn()
  }
  return true
}
/** What was on the mic last looks like a voice message, not a call, and no call was on shortly before it. */
export const voiceMessage = (now = Date.now()): boolean => voice && held < REAL_CALL_MS && now - lastCall >= CALL_OVER_MS
/** Calls back once a messenger's hold of the mic has turned out to be a call; other apps are calls at once. */
export function whenCall(app: string | null | undefined, fn: () => void) {
  if (!app || !MESSENGERS.has(app) || !voice || held >= REAL_CALL_MS) return fn()
  waiting = { app, fn }
}
