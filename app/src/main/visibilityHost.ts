import { app, BrowserWindow, globalShortcut, ipcMain } from 'electron'
import { setDockVisible } from './dock'
import type { CalEvent } from './calendar'
import { activeMeeting, onMeetingStart, onMeetingStop } from './meeting'
import type { createPermissions } from './permissions'
import { chooseSettings, loadSettings, savedSettings, updateSettings, visibilityOf, type Settings } from './settings'
import { discreet, hiddenWhenSharing, micRead, onAir, setLevel, stealthy } from './windows'
import { autoGate } from './auto'
import { isPreview } from './paths'
import { waitsInTaskbar } from './mainWindow'
import { autoRecordOf, captureOf, isMode, modeOf, movedToSoft, soundsOf, tellMode, type Mode, type VisibilityChange, type VisibilityState } from '../shared/visibility'

type Host = {
  file: string
  /** the computer; its own unless a test says otherwise */
  os?: string
  win(): BrowserWindow | undefined
  tray(): { stepAside(on: boolean): void; setVisible(on: boolean): void; refresh(): void } | undefined
  /** the share guard follows calls and recordings */
  guard(on: boolean): void
  onboarding(): boolean
  permissions: ReturnType<typeof createPermissions>
  /** a finished note of this event exists, and would only be opened */
  finished(e: CalEvent): boolean
  /** a sound that says: it still records */
  confirm(): void
  /** the call and its recording are over */
  over(): void
  /** another mode is on: whatever else on screen goes by it is told here, for the guard only speaks when a call begins or ends */
  switched(): void
  /** Windows: nothing of Panda is left but its window, which is hidden or not made yet. It waits minimised in the taskbar. */
  stay(): void
  /** a mode picked in the icon's menu was not saved, and no page is there to say so */
  unsaved(): void
  /** a mode that was picked is saved: nothing is left to say of an earlier one that was not */
  saved(): void
}
let host: Host | undefined
const os = (): string => host?.os ?? process.platform
const window = () => { const w = host?.win(); return w && !w.isDestroyed() ? w : undefined }

let records = false
/** Settings: a call is recorded as soon as it starts, and nobody is asked */
export const autoRecord = () => records
let starting = false, byItself = false
/** Starts a recording that nobody asked for just now, without bringing the window up. Whether it records. */
export function recordByItself<P extends { event: CalEvent | null }>(p: P, start: (p: P) => void): boolean {
  byItself = true
  // the call came back after its note was finished: it gets another one
  try { start(p.event && host?.finished(p.event) ? { ...p, event: null } : p) } catch (e) { console.error('PANDA', 'the call is not recorded', e) } finally { byItself = false }
  return !!activeMeeting()
}
/** The note of a recording that begins this very moment is not brought on a screen others may see. Whatever a person clicks (a notification, a link, Settings) is. */
export const startsQuietly = () => byItself || (starting && hiddenWhenSharing())

/** tests: the shortcuts that are to count as taken by another app */
const broken = new Set<string>()
export const breakShortcut = (which: 'open' | 'record', on: boolean) => { if (on) broken.add(which); else broken.delete(which); applyVisibility() }
/** The shortcuts that work; Linux has none. A preview registers none, so as not to take them from the Panda in use, and goes by what is set. */
function shortcuts(s: Settings = loadSettings(host!.file)): { open?: string; record?: string } {
  const works = (which: string, keys?: string) => {
    if (!keys || os() === 'linux') return undefined
    if (isPreview()) return broken.has(which) ? undefined : keys
    try { return globalShortcut.isRegistered(keys) ? keys : undefined } catch { return undefined }
  }
  return { open: works('open', s.openShortcut), record: works('record', s.recordingShortcut) }
}
/** the keys that open Panda, for the menu of the icon: they are learned there before the icon goes */
export const openKeys = (): string | undefined => (host ? shortcuts().open : undefined)
/** With neither window nor icon, the shortcuts are the only way to the app and to the recording. */
function keysWork(): boolean {
  if (!host) return false
  const { open, record } = shortcuts()
  return !!open && !!record
}
let waited = false, warned = false
/** The menu bar icon is out of the way: in stealth, while a call or a recording is on, and until it is known whether one is */
export function trayAway(): boolean {
  if (!host || !stealthy() || host.onboarding()) return false
  if (!micRead() && !waited) return true
  if (!onAir()) return false
  const away = keysWork()
  if (!away && !warned) { warned = true; console.warn('PANDA', 'a shortcut does not work, so the menu bar icon stays during calls') }
  return away
}

/** A call or recording is on, and the mode hides something of it */
let on = false
/** soft: the window went once in this call. One that is opened again stays. */
let swept = false
let asking = 0, settledAt = 0, later: NodeJS.Timeout | undefined
/** Putting the Dock icon away takes the front from the app for a moment, and that is no leaving. */
export const settle = () => { settledAt = Date.now() + 1500 }
/** Windows: the window has a button in the taskbar, which is there for as long as the window is */
const inTaskbar = () => visibilityOf(loadSettings(host!.file), os()).showInDock
const inFront = () => (os() === 'darwin' ? app.isActive() : BrowserWindow.getFocusedWindow() !== null)
/**
 * Takes the window off the screen, but never from under the person's hands: while the app is in front it stays, and goes
 * once another app comes forward. Hiding a window would also close the dialog on it, so that is waited for.
 */
function leave() {
  clearTimeout(later)
  const w = window()
  if (!on || !w || host!.onboarding()) return
  if (!w.isVisible() && !w.isMinimized()) {
    swept = true
    // hidden with the whole app (⌘H), it would come back with the next card
    if (os() === 'darwin' && app.isHidden() && w.isEnabled()) w.hide()
    return
  }
  if (swept && !stealthy()) return
  const minimise = os() !== 'darwin' && !stealthy() && inTaskbar()
  // out of sight already
  if (minimise && w.isMinimized()) { swept = true; return }
  if (inFront()) return
  if (!w.isEnabled() || asking > 0 || Date.now() < settledAt) { later = setTimeout(leave, 1000); return }
  swept = true
  // hidden, it would take its taskbar button along, and Panda would look as if it had quit
  if (minimise) { w.minimize(); return }
  if (os() !== 'darwin') { w.hide(); return }
  // a full-screen window has a desktop of its own, and hidden it would leave an empty black one behind
  if (!w.isFullScreen()) w.hide()
}
/** In stealth the window can be neither minimised (a picture of it would lie in the Dock) nor full screen. */
function shape() {
  const w = window()
  if (!w || os() !== 'darwin') return
  const free = !stealthy()
  w.setMinimizable(free)
  if (free || !w.isFullScreen()) { w.setFullScreenable(free); return }
  // first out of full screen: one that may not be full screen cannot leave it either
  w.once('leave-full-screen', () => { if (!w.isDestroyed()) { shape(); leave() } })
  w.setFullScreen(false)
}

const held = new WeakSet<BrowserWindow>()
/** Windows: minimised without a taskbar button, a window would be left as a stub on the desktop. It is hidden, and the icon or the shortcut brings it back. */
function hideMinimised() {
  const w = window()
  if (!w || os() !== 'win32' || held.has(w)) return
  held.add(w)
  w.on('minimize', () => { if (!w.isDestroyed() && !inTaskbar()) w.hide() })
}

/** The same for one that is minimised already when its place goes: Full stealth picked in the icon's menu. */
function hideStub() {
  const w = window()
  if (w?.isMinimized() && (os() === 'darwin' ? stealthy() : os() === 'win32' && !inTaskbar())) w.hide()
}

/** A mode without the icon: the window's button in the taskbar is all there is of Panda then, and a hidden window has none. A Mac has its Dock icon without one. */
function stayInSight(s: Settings) {
  const w = window()
  if (waitsInTaskbar(os(), visibilityOf(s, os()).showInMenuBar) && !w?.isVisible() && !w?.isMinimized()) host!.stay()
}

let confirming: NodeJS.Timeout | undefined, confirmed: Mode | undefined
/** How long after the last change of the mode the recording is confirmed: going through the choices with the arrow keys picks each of them */
const CONFIRM_MS = 500
/** One sound for all the modes that were tried in a row, and none when the last one is the one it was */
function confirmLater(before: Mode) {
  confirmed ??= before
  clearTimeout(confirming)
  confirming = setTimeout(() => {
    const was = confirmed
    confirmed = undefined
    if (on && chosen !== was) host!.confirm()
  }, CONFIRM_MS)
}

let looks: Array<() => void> = []
/** Runs once it is known whether a call is on, five seconds after the start at the latest. */
export const afterFirstLook = (fn: () => void) => { if (micRead() || waited) fn(); else looks.push(fn) }

/** Brings the screen in line with the mode and with what is on. It can be called at any time; it never touches the recording. */
export function applyVisibility() {
  if (!host) return
  const now = hiddenWhenSharing(), began = now && !on, ended = !now && on
  on = now
  if (began) swept = false
  host.tray()?.stepAside(trayAway())
  host.tray()?.refresh()
  leave()
  if (ended) host.over()
  if (micRead() || waited) for (const fn of looks.splice(0)) fn()
  sendVisibility()
}

/** What Panda goes by. A file that can't be read for a moment changes none of it, and Settings must not show anything else then. */
let last: Settings = {}
const current = (): Settings => (last = savedSettings(host!.file) ?? last)
function state(s: Settings = current()): VisibilityState {
  const { open, record } = shortcuts(s)
  return { mode: modeOf(s), capture: captureOf(s), autoRecord: autoRecordOf(s), sounds: soundsOf(s), keys: !!open && !!record, open, record,
    // never said during a call, nor before it is known whether one is on; the icons went on a Mac only
    moved: os() === 'darwin' && movedToSoft(s) && (micRead() || waited) && !onAir() }
}
let sent = ''
/** Every window hears of a change, whoever made it. Where Panda is shown counts as one: Settings reads that together with the mode. */
export function sendVisibility() {
  if (!host) return
  const s = current(), now = state(s), { showInDock, showInMenuBar } = visibilityOf(s, os()), all = JSON.stringify([now, showInDock, showInMenuBar])
  if (all === sent) return
  sent = all
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('panda:visibility-changed', now)
}
let chosen: Mode = 'off'
/** The mode as it is saved, without asking the file; none on Linux, where nothing can be hidden. */
export const currentMode = (): Mode | undefined => (host && os() !== 'linux' ? chosen : undefined)
/** The saved settings, taken over: the file is not asked again until they change. */
function take(s: Settings) { last = s; records = autoRecordOf(s); chosen = modeOf(s); setLevel(chosen, captureOf(s)) }
/** What the new mode shows comes first, and only then goes what it hides: whatever fails on the way, there is a way back to the app. */
function icons(s: Settings, dock: boolean) {
  if (visibilityOf(s, os()).showInDock !== dock) return
  setDockVisible(dock, window(), os())
}
function change(v: { [K in keyof VisibilityChange]: unknown }) {
  const old = loadSettings(host!.file), before = modeOf(old), mode = isMode(v.mode) ? v.mode : before
  const s = chooseSettings(host!.file, {
    // only a mode that was picked is one: written along with another switch, the default would look like a choice for ever
    ...(isMode(v.mode) ? { pandaVisibility: mode, hideWhenSharing: mode !== 'off' || undefined } : {}),
    ...(typeof v.capture === 'boolean' ? { pandaCapture: v.capture } : {}), ...(typeof v.autoRecord === 'boolean' ? { pandaAutoRecord: v.autoRecord || undefined } : {}),
    ...(typeof v.sounds === 'boolean' ? { recordingSounds: v.sounds ? undefined : false } : {}),
  } as Partial<Settings>)
  if (isMode(v.mode)) host!.saved()
  const switched = mode !== before
  if (switched) {
    console.info('PANDA', `visibility ${before} -> ${mode}`)
    settle()
    icons(s, true)
    host!.tray()?.setVisible(visibilityOf(s, os()).showInMenuBar)
  }
  take(s)
  host!.guard(mode !== 'off')
  applyVisibility()
  if (records !== autoRecordOf(old)) {
    // switched on, it begins with the next call; switched off, a call that was about to be recorded is offered
    if (records) autoGate.block()
    else if (autoGate.cancel()) tellMode()
  }
  if (!switched) return
  icons(s, false)
  shape()
  hideStub()
  stayInSight(s)
  host!.switched()
  tellMode()
  confirmLater(before)
}
/** Picked in the menu of the menu bar icon: the same change as in Settings. Nobody waits for the answer there, so one that fails is told of here, and the menu goes back to the mode that is on. */
export function setMode(mode: Mode) {
  if (!host) return
  try { change({ mode }) } catch (e) {
    console.error('PANDA', 'the mode was not changed', e)
    host.tray()?.refresh()
    host.unsaved()
  }
}

export function hookVisibility(h: Host) {
  host = h
  take(loadSettings(h.file))
  const { permissions } = h, request = permissions.request
  permissions.request = async (...a) => { asking++; try { return await request(...a) } finally { asking-- } }
  onMeetingStart(() => { starting = true; queueMicrotask(() => { starting = false }) })
  onMeetingStop(() => autoGate.stopped())
  app.on('browser-window-created', () => setImmediate(() => { shape(); hideMinimised() }))
  // the shortcuts may have been changed in Settings meanwhile, and then the menu bar icon comes back
  const left = () => { if (on) { clearTimeout(later); later = setTimeout(applyVisibility, 250) } }
  if (os() === 'darwin') app.on('did-resign-active', left)
  else app.on('browser-window-blur', left)
  // the shortcuts are registered by now, and a mic that never answered hides the icon no longer
  setTimeout(() => { waited = true; applyVisibility() }, 5000)
  if (h.onboarding()) {
    const first = setInterval(() => {
      if (h.onboarding()) return
      clearInterval(first)
      settle()
      icons(loadSettings(h.file), false)
      applyVisibility()
    }, 3000)
  }
  ipcMain.handle('panda:visibility', (_e, v: unknown) => { if (v && typeof v === 'object') change(v); return state() })
  ipcMain.handle('panda:visibility-told', () => { updateSettings(h.file, { pandaSoftTold: true } as Partial<Settings>); sendVisibility() })
}
/** For the menu bar icon in "soft": on a Mac it looks the same while recording, and here nothing else says that it does. */
export const recordingMark = <T extends { icon: string; title: string | null }>(look: T, recording: boolean, os: string): T =>
  (recording && os === 'darwin' && discreet() && !stealthy() ? { ...look, icon: 'tray-titled', title: '●' } : look)
