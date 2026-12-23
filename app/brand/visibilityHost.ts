import { app, BrowserWindow, globalShortcut, ipcMain } from 'electron'
import { setDockVisible } from '../src/main/dock'
import type { CalEvent } from '../src/main/calendar'
import { activeMeeting, onMeetingStart, onMeetingStop } from '../src/main/meeting'
import type { createPermissions } from '../src/main/permissions'
import { loadSettings, updateSettings, visibilityOf, type Settings } from '../src/main/settings'
import { discreet, hiddenWhenSharing, micRead, onAir, setLevel, stealthy } from '../src/main/windows'
import { autoGate } from './auto'
import { autoRecordOf, captureOf, isMode, modeOf, tellMode, type VisibilityState } from './visibility'

type Host = {
  file: string
  win(): BrowserWindow | undefined
  tray(): { stepAside(on: boolean): void; setVisible(on: boolean): void; refresh(): void } | undefined
  /** the share guard follows calls and recordings */
  guard(on: boolean): void
  onboarding(): boolean
  permissions: ReturnType<typeof createPermissions>
  /** the Dock icon came back: draw the picked one */
  dockShown(): void
  /** a finished note of this event exists, and would only be opened */
  finished(e: CalEvent): boolean
  /** a sound that says: it still records */
  confirm(): void
  /** the call and its recording are over */
  over(): void
}
let host: Host | undefined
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

/** With neither window nor icon, the shortcuts are the only way to the app and to the recording. */
function keysWork(): boolean {
  if (!host) return false
  const s = loadSettings(host.file)
  return [s.recordingShortcut, s.openShortcut].every((keys) => { try { return !!keys && globalShortcut.isRegistered(keys) } catch { return false } })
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
const inFront = () => (process.platform === 'darwin' ? app.isActive() : BrowserWindow.getFocusedWindow() !== null)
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
    if (process.platform === 'darwin' && app.isHidden() && w.isEnabled()) w.hide()
    return
  }
  if (swept && !stealthy()) return
  if (inFront()) return
  if (!w.isEnabled() || asking > 0 || Date.now() < settledAt) { later = setTimeout(leave, 1000); return }
  swept = true
  // a full-screen window has a desktop of its own, and hidden it would leave an empty black one behind
  if (!w.isFullScreen()) w.hide()
}
/** In stealth the window can be neither minimised (a picture of it would lie in the Dock) nor full screen. */
function shape() {
  const w = window()
  if (!w) return
  const free = !stealthy()
  w.setMinimizable(free)
  if (free || !w.isFullScreen()) { w.setFullScreenable(free); return }
  // first out of full screen: one that may not be full screen cannot leave it either
  w.once('leave-full-screen', () => { if (!w.isDestroyed()) { shape(); leave() } })
  w.setFullScreen(false)
}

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
}

const state = (): VisibilityState => { const s = loadSettings(host!.file); return { mode: modeOf(s), capture: captureOf(s), autoRecord: autoRecordOf(s), keys: keysWork() } }
/** The saved settings, taken over: the file is not asked again until they change. */
function take(s: Settings) { records = autoRecordOf(s); setLevel(modeOf(s), captureOf(s)) }
/** What the new mode shows comes first, and only then goes what it hides: whatever fails on the way, there is a way back to the app. */
function icons(s: Settings, dock: boolean) {
  if (visibilityOf(s).showInDock !== dock) return
  setDockVisible(dock, window())
  // the icon is there a moment later
  if (dock) setTimeout(() => host!.dockShown(), 200)
}
function change(v: { mode?: unknown; capture?: unknown; autoRecord?: unknown }) {
  const old = loadSettings(host!.file), before = modeOf(old), mode = isMode(v.mode) ? v.mode : before
  const s = updateSettings(host!.file, {
    pandaVisibility: mode, hideWhenSharing: mode !== 'off' || undefined,
    ...(typeof v.capture === 'boolean' ? { pandaCapture: v.capture } : {}), ...(typeof v.autoRecord === 'boolean' ? { pandaAutoRecord: v.autoRecord || undefined } : {}),
  } as Partial<Settings>)
  const switched = mode !== before
  if (switched) {
    console.info('PANDA', `visibility ${before} -> ${mode}`)
    // putting the Dock icon away takes the front from the app for a moment, and that is no leaving
    settledAt = Date.now() + 1500
    icons(s, true)
    host!.tray()?.setVisible(visibilityOf(s).showInMenuBar)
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
  tellMode()
  if (on) host!.confirm()
}

export function hookVisibility(h: Host) {
  host = h
  take(loadSettings(h.file))
  const { permissions } = h, request = permissions.request
  permissions.request = async (...a) => { asking++; try { return await request(...a) } finally { asking-- } }
  onMeetingStart(() => { starting = true; queueMicrotask(() => { starting = false }) })
  onMeetingStop(() => autoGate.stopped())
  app.on('browser-window-created', () => setImmediate(shape))
  // the shortcuts may have been changed in Settings meanwhile, and then the menu bar icon comes back
  const left = () => { if (on) { clearTimeout(later); later = setTimeout(applyVisibility, 250) } }
  if (process.platform === 'darwin') app.on('did-resign-active', left)
  else app.on('browser-window-blur', left)
  // the shortcuts are registered by now, and a mic that never answered hides the icon no longer
  setTimeout(() => { waited = true; applyVisibility() }, 5000)
  if (h.onboarding()) {
    const first = setInterval(() => {
      if (h.onboarding()) return
      clearInterval(first)
      settledAt = Date.now() + 1500
      icons(loadSettings(h.file), false)
      applyVisibility()
    }, 3000)
  }
  ipcMain.handle('panda:visibility', (_e, v: unknown) => { if (v && typeof v === 'object') change(v); return state() })
}
/** For the menu bar icon in "soft": on a Mac it looks the same while recording, and here nothing else says that it does. */
export const recordingMark = <T extends { icon: string; title: string | null }>(look: T, recording: boolean, os: string): T =>
  (recording && os === 'darwin' && discreet() && !stealthy() ? { ...look, icon: 'tray-titled', title: '●' } : look)
