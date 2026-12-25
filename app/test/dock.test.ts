import { beforeEach, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'

const native = vi.hoisted(() => {
  const n = {
    visible: false, active: false,
    on: new Map<string, (...args: unknown[]) => void>(),
    app: {
      dock: { isVisible: vi.fn((): boolean => n.visible), show: vi.fn(async () => { n.visible = true }) },
      setActivationPolicy: vi.fn((policy: string) => { n.visible = policy === 'regular' }), focus: vi.fn(), isActive: vi.fn((): boolean => n.active),
      on: vi.fn((name: string, fn: (...args: unknown[]) => void) => { n.on.set(name, fn) }),
    },
  }
  return n
})
vi.mock('electron', () => ({ app: native.app }))
import { holdTaskbar, keepDockHidden, setDockVisible, skipsTaskbar } from '../src/main/dock'

const window = () => ({ isDestroyed: vi.fn(() => false), isFocused: vi.fn(() => true), show: vi.fn(), focus: vi.fn() })
const apply = (on: boolean, win?: ReturnType<typeof window>, os: NodeJS.Platform = 'darwin') => setDockVisible(on, win as unknown as BrowserWindow, os)
/** dock.show() has answered */
const settled = () => new Promise<void>(done => setImmediate(done))
beforeEach(() => { vi.clearAllMocks(); native.visible = native.active = false })

it('leaves default startup alone and applies the saved Dock-off choice without taking focus', () => {
  native.visible = true
  apply(true)
  expect(native.app.dock.show).not.toHaveBeenCalled()
  expect(native.app.setActivationPolicy).not.toHaveBeenCalled()
  apply(false)
  expect(native.app.setActivationPolicy).toHaveBeenCalledExactlyOnceWith('accessory')
  expect(native.app.focus).not.toHaveBeenCalled()
})

it('applies rapid changes using the native state, without a cached state or a hide timer', async () => {
  for (const on of [true, false, true, true, false]) apply(on)
  // Electron's own show() also cures a menu bar that stays empty; the policy alone does not
  expect(native.app.dock.show).toHaveBeenCalledTimes(2)
  expect(native.app.setActivationPolicy.mock.calls).toEqual([['accessory'], ['accessory']])
  expect(native.visible).toBe(false)
  await settled()
  expect(native.visible).toBe(false)
  native.app.setActivationPolicy.mockClear()
  native.visible = true
  apply(false)
  expect(native.app.setActivationPolicy).toHaveBeenCalledExactlyOnceWith('accessory')
})

it('a Dock icon that comes only after it was turned off again is put away, and its window is left where it is', async () => {
  let came!: () => void
  native.app.dock.show.mockImplementationOnce(() => new Promise<void>(done => { came = () => { native.visible = true; done() } }))
  const win = window()
  apply(true, win)
  apply(false, win)
  expect(native.app.setActivationPolicy).not.toHaveBeenCalled()
  came(); await settled()
  expect(native.app.setActivationPolicy).toHaveBeenCalledExactlyOnceWith('accessory')
  expect(native.visible).toBe(false)
  expect(win.show).not.toHaveBeenCalled()
  expect(native.app.focus).not.toHaveBeenCalled()
})

it('a Dock icon that cannot be shown is a line in the log and nothing more', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  native.app.dock.show.mockRejectedValueOnce(new Error('no'))
  const win = window()
  apply(true, win); await settled()
  expect(warn).toHaveBeenCalledExactlyOnceWith('DOCK', 'could not be shown', expect.any(Error))
  expect(win.focus).not.toHaveBeenCalled()
  warn.mockRestore()
})

it.each([true, false])('keeps the focused Settings window usable when the Dock choice becomes %s', async on => {
  native.visible = !on
  const win = window()
  apply(on, win); await settled()
  const change = on ? native.app.dock.show : native.app.setActivationPolicy
  expect(change).toHaveBeenCalledOnce()
  expect(native.app.focus).toHaveBeenCalledExactlyOnceWith({ steal: true })
  expect(win.focus).toHaveBeenCalledOnce()
  expect(win.show).toHaveBeenCalledOnce()
  expect(change.mock.invocationCallOrder[0]).toBeLessThan(win.show.mock.invocationCallOrder[0])
  expect(win.show.mock.invocationCallOrder[0]).toBeLessThan(native.app.focus.mock.invocationCallOrder[0])
  expect(native.app.focus.mock.invocationCallOrder[0]).toBeLessThan(win.focus.mock.invocationCallOrder[0])
})

it('never focuses a background or destroyed window, or touches other platforms', async () => {
  const win = window()
  win.isFocused.mockReturnValue(false)
  apply(true, win); await settled()
  win.isDestroyed.mockReturnValue(true)
  apply(false, win)
  // in front when the choice was made, and closed before the icon came
  const closed = window()
  closed.isDestroyed.mockReturnValueOnce(false).mockReturnValue(true)
  apply(true, closed); await settled()
  expect(native.app.focus).not.toHaveBeenCalled()
  for (const w of [win, closed]) { expect(w.focus).not.toHaveBeenCalled(); expect(w.show).not.toHaveBeenCalled() }
  native.visible = false
  for (const os of ['win32', 'linux'] as const) apply(true, win, os)
  expect(native.app.dock.show).toHaveBeenCalledTimes(2)
  expect(native.app.setActivationPolicy).toHaveBeenCalledTimes(1)
})

it('hides the Dock again when the system brings it back with Menu bar only chosen, once the app is left, and says after what', () => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  native.visible = true
  apply(false)
  keepDockHidden('darwin')
  native.app.setActivationPolicy.mockClear()
  const win = window()
  native.on.get('browser-window-focus')!({}, win)
  expect(native.app.setActivationPolicy).not.toHaveBeenCalled()
  // putting it away takes the front from the app: not while the person is in it
  native.visible = native.active = true
  native.on.get('browser-window-focus')!({}, win)
  expect(native.app.setActivationPolicy).not.toHaveBeenCalled()
  native.active = false
  native.on.get('did-resign-active')!()
  expect(native.app.setActivationPolicy).toHaveBeenCalledExactlyOnceWith('accessory')
  expect(native.visible).toBe(false)
  expect(win.focus).not.toHaveBeenCalled()
  expect(native.app.focus).not.toHaveBeenCalled()
  expect(info).toHaveBeenCalledExactlyOnceWith('DOCK', expect.stringContaining('after=app-inactive'))
  info.mockRestore()
})

it.each(['window-created', 'window-focus', 'window-blur'])('looks at the Dock on %s too, and gives a focused window its focus back', name => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  native.visible = true
  apply(false)
  keepDockHidden('darwin')
  native.visible = true
  const win = window()
  native.on.get(`browser-${name}`)!({}, win)
  expect(native.visible).toBe(false)
  expect(win.focus).toHaveBeenCalledOnce()
  expect(info).toHaveBeenCalledExactlyOnceWith('DOCK', expect.stringContaining(`after=${name}`))
  info.mockRestore()
})

it('leaves a Dock that was chosen alone, and never gives up on one that keeps coming back', async () => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => {}), warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  native.visible = true
  apply(true)
  keepDockHidden('darwin')
  native.on.get('did-resign-active')!()
  expect(native.app.setActivationPolicy).not.toHaveBeenCalled()
  apply(false)
  native.app.setActivationPolicy.mockClear()
  // stealth must not end because macOS insists
  for (let i = 1; i <= 50; i++) {
    native.visible = true; native.on.get('did-resign-active')!()
    expect(native.visible).toBe(false)
    expect(native.app.setActivationPolicy).toHaveBeenCalledTimes(i)
  }
  expect(info).toHaveBeenCalledTimes(50)
  expect(warn).not.toHaveBeenCalled()
  info.mockRestore(); warn.mockRestore()
})

it('does nothing off the Mac', () => {
  keepDockHidden('win32')
  expect(native.app.on).not.toHaveBeenCalled()
})

it('notices a Dock icon that came back with no window event, once the app is not in front', () => {
  vi.useFakeTimers()
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  native.visible = true
  apply(false)
  keepDockHidden('darwin', 1000)
  native.app.setActivationPolicy.mockClear()
  vi.advanceTimersByTime(3000)
  expect(native.app.setActivationPolicy).not.toHaveBeenCalled()
  native.visible = native.active = true
  vi.advanceTimersByTime(3000)
  expect(native.app.setActivationPolicy).not.toHaveBeenCalled()
  native.active = false
  vi.advanceTimersByTime(1000)
  expect(native.app.setActivationPolicy).toHaveBeenCalledExactlyOnceWith('accessory')
  expect(info).toHaveBeenCalledExactlyOnceWith('DOCK', expect.stringContaining('after=timer'))
  info.mockRestore(); vi.useRealTimers()
})

it('Windows: the taskbar button goes and comes with the choice, and stays away when Windows shows the window again', () => {
  const on = new Map<string, () => void>(), win = { isDestroyed: () => false, setSkipTaskbar: vi.fn(), on: (name: string, fn: () => void) => { on.set(name, fn) } }
  const button = (show: boolean) => setDockVisible(show, win as unknown as BrowserWindow, 'win32')
  holdTaskbar(win as unknown as BrowserWindow, 'win32')
  button(false); expect(win.setSkipTaskbar).toHaveBeenLastCalledWith(true); expect(skipsTaskbar('win32')).toBe(true)
  for (const event of ['show', 'restore', 'focus']) { win.setSkipTaskbar.mockClear(); on.get(event)!(); expect(win.setSkipTaskbar).toHaveBeenCalledExactlyOnceWith(true) }
  button(true); expect(win.setSkipTaskbar).toHaveBeenLastCalledWith(false); expect(skipsTaskbar('win32')).toBe(false)
  win.setSkipTaskbar.mockClear(); on.get('show')!(); expect(win.setSkipTaskbar).not.toHaveBeenCalled()
  // chosen before there is a window: the window is made without the button
  setDockVisible(false, undefined, 'win32'); expect(skipsTaskbar('win32')).toBe(true); expect(skipsTaskbar('darwin')).toBe(false); expect(skipsTaskbar('linux')).toBe(false)
  // nothing of it on a Mac
  on.clear(); holdTaskbar(win as unknown as BrowserWindow, 'darwin'); expect(on.size).toBe(0); expect(native.app.setActivationPolicy).not.toHaveBeenCalled()
})
