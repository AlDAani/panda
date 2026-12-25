import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  theme: { themeSource: 'system', shouldUseDarkColors: false, systemDark: false }, appearance: () => {}, created: () => {}, linuxTheme: (_dark: boolean) => {}, windows: [] as any[],
  app: { isPackaged: false, dock: { setIcon: vi.fn() }, on: (name: string, fn: () => void) => { if (name === 'browser-window-created') state.created = fn }, once: vi.fn() },
  createImage: vi.fn((path: string) => ({ path, isEmpty: (): boolean => false })),
}))
vi.mock('electron', () => ({ app: state.app, BrowserWindow: { getAllWindows: () => state.windows }, nativeImage: { createFromPath: state.createImage }, nativeTheme: { get themeSource() { return state.theme.themeSource }, get shouldUseDarkColors() { return state.theme.shouldUseDarkColors }, get shouldUseDarkColorsForSystemIntegratedUI() { return state.theme.systemDark }, on: (_name: string, fn: () => void) => { state.appearance = fn } } }))
vi.mock('../src/main/linuxIconTheme', () => ({ linuxIconTheme: (fn: (dark: boolean) => void) => { state.linuxTheme = fn; return vi.fn() } }))
import { hookAppIcon } from '../src/main/appIcon'

const window = () => ({ setIcon: vi.fn(), isDestroyed: vi.fn(() => false) })
const basename = (path: string) => path.split(/[\\/]/).at(-1)
beforeEach(() => {
  vi.clearAllMocks()
  state.app.isPackaged = false
  state.theme = { themeSource: 'system', shouldUseDarkColors: false, systemDark: false }; state.windows = []
  state.appearance = () => {}; state.created = () => {}; state.linuxTheme = () => {}
})
afterEach(() => { vi.restoreAllMocks() })

it('uses the packaged assets', () => {
  const previous = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
  Object.defineProperty(process, 'resourcesPath', { value: '/panda/Resources', configurable: true })
  try {
    state.app.isPackaged = true
    state.windows = [window()]
    hookAppIcon({ os: 'win32', show: true })
    expect(state.createImage).toHaveBeenLastCalledWith(expect.stringMatching(/Resources[\\/]app-icons[\\/]dynamic-light\.png$/))
  } finally {
    if (previous) Object.defineProperty(process, 'resourcesPath', previous)
    else Reflect.deleteProperty(process, 'resourcesPath')
  }
})

it.each(['darwin', 'win32', 'linux'])('does not touch native icons in background mode on %s', os => {
  const win = window()
  state.windows = [win]
  hookAppIcon({ os, show: false })()
  state.appearance(); state.created(); state.linuxTheme(true)
  expect(state.createImage).not.toHaveBeenCalled()
  expect(win.setIcon).not.toHaveBeenCalled()
  expect(state.app.dock.setIcon).not.toHaveBeenCalled()
})

it('reports an unreadable icon without throwing, then retries the update', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  state.createImage.mockReturnValueOnce({ path: 'missing', isEmpty: () => true })
  const win = window()
  state.windows = [win]
  let update!: () => void
  expect(() => { update = hookAppIcon({ os: 'win32', show: true }) }).not.toThrow()
  expect(console.error).toHaveBeenCalledWith('Window icon update failed', expect.any(Error))
  expect(win.setIcon).not.toHaveBeenCalled()
  update()
  expect(win.setIcon).toHaveBeenCalledOnce()
})

it("leaves a Mac's Dock and windows to the icon in the bundle", () => {
  const win = window()
  state.windows = [win]
  const update = hookAppIcon({ os: 'darwin', show: true })
  state.theme.shouldUseDarkColors = true; state.appearance(); update()
  expect(state.app.dock.setIcon).not.toHaveBeenCalled()
  expect(win.setIcon).not.toHaveBeenCalled()
  expect(state.createImage).not.toHaveBeenCalled()
})

it.each(['win32', 'linux'])('sets every %s window, including future ones, and follows system theme independently of the app', os => {
  const first = window(), second = window(), closed = window(); closed.isDestroyed.mockReturnValue(true)
  state.windows = [first, second, closed]
  const update = hookAppIcon({ os, show: true })
  for (const win of [first, second]) expect(basename(win.setIcon.mock.lastCall![0].path)).toBe('dynamic-light.png')
  expect(closed.setIcon).not.toHaveBeenCalled()
  state.theme.themeSource = 'light'; state.theme.shouldUseDarkColors = false; state.theme.systemDark = true
  if (os === 'linux') state.linuxTheme(true); else state.appearance()
  for (const win of [first, second]) expect(basename(win.setIcon.mock.lastCall![0].path)).toBe('dynamic-dark.png')
  const later = window(); state.windows.push(later); state.created()
  expect(basename(later.setIcon.mock.lastCall![0].path)).toBe('dynamic-dark.png')
  update()
  expect(first.setIcon).toHaveBeenCalledTimes(2); expect(later.setIcon).toHaveBeenCalledOnce()
  expect(state.app.dock.setIcon).not.toHaveBeenCalled()
})

it('keeps updating other windows when one window rejects its icon', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const first = window(), second = window()
  first.setIcon.mockImplementationOnce(() => { throw Error('window closed') })
  state.windows = [first, second]
  const update = hookAppIcon({ os: 'win32', show: true })
  expect(second.setIcon).toHaveBeenCalledOnce()
  update()
  expect(first.setIcon).toHaveBeenCalledTimes(2); expect(second.setIcon).toHaveBeenCalledOnce()
})
