import { app, BrowserWindow } from 'electron'
import type { Helper } from '../src/main/calendar'
import { setDockVisible } from '../src/main/dock'
import { loadSettings, updateSettings, visibilityOf, type Settings } from '../src/main/settings'
import { CALL_SILENCE_MS } from '../src/main/detect'
import { discreet, hiddenWhenSharing } from '../src/main/windows'

/**
 * "Hide from screen shares" in this app means that nothing of it is on screen during a call or a recording. Upstream only
 * marks its windows as protected, and macOS 15.4 and later may show protected windows in a share all the same.
 */

/** Off the mic this long, a call is over: call apps let go of it while muted, and icons coming back mid-call would give the app away. */
export const CALL_OVER_MS = 5 * 60_000
/** With no call app to go by, nothing heard for this long ends the conversation. */
const NOTHING_HEARD_MS = 15 * 60_000

/**
 * A hidden recording asks nobody whether to stop, so it ends by itself, and too late rather than too early.
 * heldMs: how long its call app has held the mic in this recording; a voice message in a messenger is no call.
 * callApp: some call app holds the mic now, this recording's or another.
 */
export function hiddenCallOver(o: { byHand: boolean; seen: boolean; heldMs: number; micIdleMs: number; silentMs: number; callApp: boolean }): boolean {
  const offMic = o.seen && o.micIdleMs >= CALL_OVER_MS && o.silentMs >= CALL_SILENCE_MS
  if (!o.byHand && offMic) return true
  return !o.callApp && ((offMic && o.heldMs >= 60_000) || o.silentMs >= NOTHING_HEARD_MS)
}

/** An answer that may take long (a browser, a calendar on the network) must not hold up the next look at the mic. */
export function within<T>(answer: Promise<T>, ms = 3000): Promise<T | undefined> {
  if (!discreet()) return answer
  let timer: NodeJS.Timeout | undefined
  return Promise.race([answer, new Promise<undefined>((r) => { timer = setTimeout(r, ms, undefined) })]).finally(() => clearTimeout(timer))
}
/** For the Mac helper: speak only to an app that may be spoken to already, never raise the Mac's question now. */
export const quietly = (): string[] => (discreet() ? ['--quiet'] : [])

/** First launch: hiding is on, and recording and the window have shortcuts, since nothing on screen starts them during a call. */
export function seedDiscreet(file: string) {
  const s = loadSettings(file) as Settings & { discreetSeeded?: boolean }
  if (s.discreetSeeded) return
  const seed: Partial<Settings> & { discreetSeeded: boolean } = {
    discreetSeeded: true, hideWhenSharing: true,
    recordingShortcut: s.recordingShortcut ?? 'Control+Alt+R', openShortcut: s.openShortcut ?? 'Control+Alt+P',
  }
  updateSettings(file, seed)
}

let waiting: (() => void)[] = []
/** Something the person must know (a recording broke): now, or once the call is over. */
export function afterShare(tell: () => void) {
  if (hiddenWhenSharing()) waiting.push(tell)
  else tell()
}

/** A call or a recording began (on) or ended: the main window and the Dock icon go, and the Dock icon comes back after. */
export function stepOffScreen(on: boolean, win: BrowserWindow | undefined, file: string) {
  const window = win && !win.isDestroyed() ? win : undefined
  if (!on) {
    setDockVisible(visibilityOf(loadSettings(file)).showInDock, window)
    const tell = waiting; waiting = []
    for (const one of tell) one()
    return
  }
  if (window?.isFullScreen()) {
    // hidden while full screen, a window leaves an empty black desktop behind
    window.setOpacity(0)
    window.once('leave-full-screen', () => { if (!window.isDestroyed()) { window.hide(); window.setOpacity(1) } })
    window.setFullScreen(false)
  } else window?.hide()
  setDockVisible(false)
}

/**
 * The Mac asks once per browser and music player whether this app may talk to it, in a dialog with the app's name. Asked
 * when the person comes to the window, one app at a time, it does not come up in the middle of a call.
 */
export function askAutomationEarly(helper: Helper, ready: () => boolean) {
  if (process.platform !== 'darwin') return
  let asking = false, last = 0
  app.on('browser-window-focus', () => {
    if (asking || hiddenWhenSharing() || !ready() || Date.now() - last < 60_000) return
    asking = true; last = Date.now()
    void helper(['media-auth']).catch(() => {}).finally(() => { asking = false })
  })
}
