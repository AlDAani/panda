import { app, BrowserWindow, nativeImage, nativeTheme, type NativeImage } from 'electron'
import { join } from 'node:path'
import { linuxIconTheme } from './linuxIconTheme'

/** Every window's own icon on Windows and Linux, light or dark with the system. A Mac's Dock shows the bundle's. */
export function hookAppIcon(d: { show: boolean; os?: string }) {
  const os = d.os ?? process.platform
  if (!d.show || !['win32', 'linux'].includes(os)) return () => {}
  let linuxDark: boolean | undefined
  const windowImages = new WeakMap<BrowserWindow, string>()
  const images = new Map<string, NativeImage>()
  const image = (name: string) => {
    const cached = images.get(name)
    if (cached) return cached
    const file = app.isPackaged ? join(process.resourcesPath, `${name}.png`) : join(__dirname, '../../resources', `${name}.png`)
    const icon = nativeImage.createFromPath(file)
    if (icon.isEmpty()) throw new Error(`App icon could not be loaded: ${file}`)
    images.set(name, icon)
    return icon
  }
  const update = () => {
    const dark = os === 'win32' ? nativeTheme.shouldUseDarkColorsForSystemIntegratedUI : linuxDark ?? nativeTheme.shouldUseDarkColors
    const name = `app-icons/${dark ? 'dynamic-dark' : 'dynamic-light'}`
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed() || windowImages.get(window) === name) continue
      try { window.setIcon(image(name)); windowImages.set(window, name) }
      catch (error) { console.error('Window icon update failed', error) }
    }
  }
  nativeTheme.on('updated', () => update())
  app.on('browser-window-created', () => update())
  if (os === 'linux') {
    const stop = linuxIconTheme(dark => { linuxDark = dark; update() })
    app.once('will-quit', stop)
  }
  update()
  return update
}
