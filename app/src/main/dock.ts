import { app, type BrowserWindow } from 'electron'

/** the last choice asked for here; unset until the saved one is applied at launch */
let wanted: boolean | undefined

/** Windows: the main window is left out of the taskbar, which is what its Dock icon is there */
export const skipsTaskbar = (os: string): boolean => os === 'win32' && wanted === false
/** Windows gives the taskbar button back whenever the window is shown, and is told again. */
export function holdTaskbar(window: BrowserWindow, os: string) {
  if (os !== 'win32') return
  const again = () => { if (skipsTaskbar(os) && !window.isDestroyed()) window.setSkipTaskbar(true) }
  window.on('show', again); window.on('restore', again); window.on('focus', again)
}

/** Keep the saved Dock choice even while a window is open. */
export function setDockVisible(on: boolean, window?: BrowserWindow, os: string = process.platform) {
  if (os === 'win32') {
    wanted = on
    if (window && !window.isDestroyed()) window.setSkipTaskbar(!on)
    return
  }
  if (os !== 'darwin' || !app.dock) return
  wanted = on
  if (app.dock.isVisible() === on) return
  const focused = window && !window.isDestroyed() && window.isFocused()
  // dock.hide() ignores rapid changes after dock.show(); policy changes have no such timer.
  const front = () => { if (focused && !window.isDestroyed()) { window.show(); app.focus({ steal: true }); window.focus() } }
  if (on) {
    void app.dock.show().then(() => { if (wanted === false) app.setActivationPolicy('accessory'); else front() }).catch((e) => console.warn('DOCK', 'could not be shown', e))
    return
  }
  app.setActivationPolicy('accessory')
  if (focused) { window.show(); app.focus({ steal: true }); window.focus() }
}

/**
 * Menu bar only is a standing choice. The system can bring the Dock icon back by itself while the app runs. When
 * that is noticed the log says after what, and the icon is hidden again, however often, but never while the app is in
 * front. It has come back with no window of the app opening or taking focus, so a slow timer looks too.
 */
export function keepDockHidden(os: string = process.platform, everyMs = 5000) {
  if (os !== 'darwin' || !app.dock) return
  const check = (after: string, window?: BrowserWindow) => {
    if (wanted !== false || !app.dock?.isVisible() || app.isActive()) return
    console.info('DOCK', `shown again after=${after} with Menu bar only chosen; hiding it`)
    setDockVisible(false, window, os)
  }
  app.on('browser-window-created', (_e, window) => check('window-created', window))
  app.on('browser-window-focus', (_e, window) => check('window-focus', window))
  app.on('browser-window-blur', (_e, window) => check('window-blur', window))
  app.on('did-resign-active', () => check('app-inactive'))
  setInterval(() => check('timer'), everyMs).unref?.()
}
