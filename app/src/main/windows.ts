import { BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'

import type { Mode } from '../shared/visibility'

/** a call or a recording is on, and somebody wants to know (the guard below) */
let hidden = false
let level: Mode = 'off', capture = false, read = false
/** Settings' Visibility is not Off, whether or not a call is on */
export const discreet = (): boolean => level !== 'off'
export const stealthy = (): boolean => level === 'stealth'
export const setLevel = (mode: Mode, keepOut: boolean) => { level = supported() ? mode : 'off'; capture = keepOut }
export const onAir = (): boolean => hidden
/** the mic was looked at, so it is known whether a call is on */
export const micRead = (): boolean => read
let recorded = false, quiet = false, quietSince = -Infinity
/** The rules that end a recording without asking. One that has them keeps them, whatever is chosen in Settings meanwhile. */
export const quietRules = (): boolean => (recorded ? quiet : discreet())
/** What lay still before these rules began does not count for them. */
export const quietFor = (ms: number, now: number): number => Math.min(ms, Math.max(0, now - quietSince))
const supported = () => process.platform === 'darwin' || process.platform === 'win32'

/** All window factories use this so later windows inherit the saved capture policy. */
export function newWindow(options: BrowserWindowConstructorOptions): BrowserWindow {
  const win = new BrowserWindow(options)
  if (hidden && capture) win.setContentProtection(true)
  return win
}

/** macOS ScreenCaptureKit can ignore this protection; native menus and notifications remain visible. */
export function hideWhenSharing(on: boolean): void {
  hidden = supported() && on
  if (!supported()) return
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.setContentProtection(hidden && capture)
}

export const hiddenWhenSharing = (): boolean => hidden && discreet()

/** The mic is looked at every three seconds; a look or two may be late */
const FRESH_MS = 10_000

/**
 * Hide when sharing, only during a call or a Panda recording: the Mac keeps a protected window out of screenshots and
 * screen recordings as well as shares, so outside calls they show Panda. A call is a call app on the mic, whatever call
 * detection or the calendar say. One reading is enough for a call; absent readings must span graceMs to end it
 * (a mute or a new headset lets go for a moment). A recording starting or stopping flips it at once.
 * changed: tells the rest of the app. In Full stealth the menu bar icon steps aside meanwhile, since no app can keep it out
 * of a share (macOS 26 draws it).
 */
export function createShareGuard(d: { now(): number; graceMs: number; changed?(on: boolean): void }) {
  let setting = false, recording = false, call = false
  let absentSince: number | undefined
  /** when the mic was last looked at: a call that is known from then is as good as seen now, for a mode picked in the middle of it */
  let readAt = -Infinity
  const update = () => {
    const on = setting && (recording || call)
    if (on === hidden) return
    hideWhenSharing(on)
    d.changed?.(on)
  }
  return {
    /** Settings' Hide when sharing */
    setting(on: boolean) {
      const next = supported() && (on || capture)
      // read while nobody wanted to know, or not at all for a while: what was heard then says nothing of now
      if (next !== setting && d.now() - readAt > FRESH_MS) { call = false; absentSince = undefined }
      setting = next
      if (!on) level = 'off'
      // not told which mode: the one that is the default (visibility.ts)
      else if (level === 'off' && supported()) level = 'soft'
      if (recorded && !quiet && discreet()) { quiet = true; quietSince = d.now() }
      if (hidden) hideWhenSharing(true)
      update()
    },
    recording(on: boolean) {
      if (on && !recorded) { quiet = discreet(); quietSince = -Infinity }
      recorded = recording = on
      update()
    },
    /** a reading of the mic: a call app on it now or not */
    call(onMic: boolean) {
      readAt = d.now()
      if (onMic) { call = true; absentSince = undefined }
      else {
        // Start grace at the first absence, so a delayed poll cannot end a call in one reading.
        absentSince ??= d.now()
        if (d.now() - absentSince >= d.graceMs) call = false
      }
      update()
      if (!read) { read = true; d.changed?.(hidden) }
    },
    /** the setting is on: keep reading the mic even with automatic call detection off */
    wanted: () => setting,
  }
}
