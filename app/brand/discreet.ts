import { join } from 'node:path'
import { app, BrowserWindow, Notification } from 'electron'
import type { CalEvent, Helper } from '../src/main/calendar'
import type { Reading } from '../src/main/detectSignals'
import { setDockVisible } from '../src/main/dock'
import { isFake } from '../src/main/paths'
import { loadSettings, updateSettings, visibilityOf, type Settings } from '../src/main/settings'
import { discreet, hiddenWhenSharing } from '../src/main/windows'
import { createNotices, type Notice } from './notices'
import { eventNow } from './rules'
import { say } from './say'
import { signalCall, signalFailed, signalOn } from './signals'

/**
 * "Hide from screen shares" in this app means that nothing of it is on screen during a call or a recording. Upstream only
 * marks its windows as protected, and macOS 15.4 and later may show protected windows in a share all the same.
 */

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

let notices: ReturnType<typeof createNotices> | undefined
export function hookNotices(profile: string, open: (meetingId: string) => void) {
  const shown = new Set<Notification>()
  const show = (n: Notice) => {
    console.info('PANDA', `notice after ${Math.round((Date.now() - n.at) / 1000)} s`)
    if (isFake() || process.env.YOGURT_BACKGROUND === '1' || !Notification.isSupported()) return
    // said long after it happened, it needs its time
    const late = Date.now() - n.at > 60_000 ? `${new Date(n.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ` : ''
    const note = new Notification({ title: n.title, body: late + n.body, silent: true })
    shown.add(note)
    note.on('close', () => shown.delete(note))
    note.on('click', () => { shown.delete(note); if (n.meetingId) open(n.meetingId) })
    note.show()
  }
  // just started, the app has not looked yet whether a call is on
  let looked = false
  notices = createNotices({ file: join(profile, 'panda-notices.json'), hidden: () => !looked || hiddenWhenSharing(), show })
  setTimeout(() => { looked = true; notices?.release() }, 15_000)
}
/** Now, or once the call is over */
export const tellAfter = (n: { title: string; body: string; meetingId?: string }) => notices?.tell(n)
export const tellShortcutTaken = (keys: string) => tellAfter({
  title: say('The recording shortcut does not work', 'Горячая клавиша записи не работает'),
  body: say(`Another app uses ${keys}. Pick other keys in Settings.`, `${keys} занята другой программой. Выберите другую в настройках.`),
})

/** The call is over, and so is its recording: what was kept back meanwhile (the music) may go on. */
const backListeners: Array<() => void> = []
export const onCallsOver = (fn: () => void) => { backListeners.push(fn) }

let splitting = false
/** Between the two recordings nothing of the app comes back, and the music stays paused. */
export const isSplitting = () => splitting
let splitAt = -Infinity
/**
 * Another call began while the last one was still being recorded: it gets a note of its own. The new recording starts at
 * once, so nothing of the call is lost while the old one is put away.
 */
export async function splitRecording(d: { paused: boolean; stop(): void; start(): Promise<{ id: string } | { error: string }> | undefined; done(): void }) {
  // paused by hand, it is not switched on again by itself: the new call is only told of
  if (d.paused) {
    splitting = true
    try { d.stop() } finally { splitting = false; d.done() }
    signalCall()
    return
  }
  splitting = true
  try {
    d.stop(); splitAt = Date.now()
    const r = await d.start()
    if (!r || 'error' in r) { splitAt = -Infinity; signalFailed() }
  } catch (e) { splitAt = -Infinity; console.error('PANDA', 'the next call is not recorded', e); signalFailed() } finally { splitting = false; d.done() }
}
/** The shortcut, pressed for a call that has just got its recording by itself: it stays, and says so. */
export function keepsSplit(now = Date.now()): boolean {
  if (!discreet() || now - splitAt > 20_000) return false
  signalOn()
  return true
}

/** A recording started by its shortcut gets the calendar's title and people, as one started from the card does. */
export async function linkCall(d: { id: string; read(): Promise<Pick<Reading, 'events'>>; now(): number; free(e: CalEvent): boolean; link(id: string, e: CalEvent): unknown }) {
  try {
    const event = eventNow((await d.read()).events, d.now())
    if (event && d.free(event)) d.link(d.id, event)
  } catch (e) { console.warn('PANDA', 'the calendar event was not found', e) }
}

/** A call or a recording began (on) or ended: the main window and the Dock icon go, and the Dock icon comes back after. */
export function stepOffScreen(on: boolean, win: BrowserWindow | undefined, file: string) {
  const window = win && !win.isDestroyed() ? win : undefined
  if (!on) {
    setDockVisible(visibilityOf(loadSettings(file)).showInDock, window)
    notices?.release()
    for (const fn of backListeners) fn()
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
