import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'

const os = vi.hoisted(() => ({
  windows: [] as any[], on: new Map<string, Array<(...a: any[]) => void>>(), ipc: new Map<string, (...a: any[]) => any>(), keys: new Set<string>(), active: true, hidden: false, dock: true, calls: [] as string[],
}))
vi.mock('electron', () => ({
  app: {
    getPath: () => '/tmp', on: (n: string, f: any) => { os.on.set(n, [...os.on.get(n) ?? [], f]) }, isActive: () => os.active, isHidden: () => os.hidden, focus() {},
    dock: { isVisible: () => os.dock, show: async () => { os.dock = true; os.calls.push('dock') } }, setActivationPolicy: (p: string) => { os.dock = p === 'regular'; os.calls.push(p) },
  },
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => os.windows, getFocusedWindow: () => (os.active ? os.windows[0] : null) }),
  globalShortcut: { isRegistered: (k: string) => os.keys.has(k) }, ipcMain: { handle: (n: string, f: any) => os.ipc.set(n, f) }, nativeTheme: {}, screen: {},
}))

class Win {
  visible = true; min = false; full = false; sheet = false; secret = false; once = vi.fn(); isDestroyed = () => false; isFocused = () => os.active; focus() {}
  isVisible = () => this.visible && !this.min; isMinimized = () => this.min; isFullScreen = () => this.full; isEnabled = () => !this.sheet
  hidden = 0; hide = () => { this.visible = false; this.hidden++ }; show = () => { this.visible = true }; setContentProtection = (on: boolean) => { this.secret = on }
  setMinimizable = vi.fn(); setFullScreenable = vi.fn(); setFullScreen = vi.fn()
}
let file: string, win: Win, tray: { away: boolean; stepAside(on: boolean): void; setVisible(): void; refresh(): void }, over: number, confirmed: number, first: boolean
let guard: any, host: typeof import('../visibilityHost'), windows: typeof import('../../src/main/windows'), rules: typeof import('../visibility')
let clock = 0
const saved = () => JSON.parse(readFileSync(file, 'utf8'))
const set = (v: object) => os.ipc.get('panda:visibility')!(null, v)
const emit = (n: string) => { for (const f of os.on.get(n) ?? []) f() }
const wait = (ms: number) => { clock += ms; vi.advanceTimersByTime(ms) }
const leaveApp = () => { os.active = false; emit('did-resign-active'); wait(300) }

async function start(settings: object) {
  vi.resetModules()
  os.on.clear(); os.ipc.clear(); os.calls = []; os.active = true; os.dock = false; os.keys = new Set(['R', 'O']); win = new Win(); os.windows = [win]; over = confirmed = 0; first = false
  file = join(mkdtempSync(join(tmpdir(), 'panda-visibility-')), 'settings.json')
  writeFileSync(file, JSON.stringify({ welcomed: true, recordingShortcut: 'R', openShortcut: 'O', ...settings }))
  rules = await import('../visibility'); windows = await import('../../src/main/windows'); host = await import('../visibilityHost')
  tray = { away: false, stepAside(on) { this.away = on }, setVisible() {}, refresh() {} }
  guard = windows.createShareGuard({ now: () => clock, graceMs: 1000, changed: () => host.applyVisibility() })
  host.hookVisibility({ file, win: () => win as never, tray: () => tray, guard: (on) => guard.setting(on), onboarding: () => first, permissions: { request: async () => 'granted' } as never, dockShown() {}, finished: () => false, confirm: () => confirmed++, over: () => over++ })
  guard.setting((settings as any).hideWhenSharing === true)
}
beforeEach(() => { vi.useFakeTimers(); clock = 1_000_000 })
const stealth = { hideWhenSharing: true }, soft = { hideWhenSharing: true, pandaVisibility: 'soft' }

it('reads the mode, and believes the key an older build changed', async () => {
  await start({})
  const { modeOf, captureOf, effective } = rules
  expect(modeOf({})).toBe('off'); expect(modeOf(stealth)).toBe('stealth'); expect(modeOf(soft)).toBe('soft')
  expect(modeOf({ pandaVisibility: 'soft' })).toBe('off'); expect(modeOf({ hideWhenSharing: true, pandaVisibility: 'off' })).toBe('stealth'); expect(modeOf({ hideWhenSharing: true, pandaVisibility: 'x' })).toBe('stealth')
  expect(captureOf({})).toBe(false); expect(captureOf(soft)).toBe(true); expect(captureOf({ ...soft, pandaCapture: false })).toBe(false)
  const own = { showInDock: false, showInMenuBar: false, welcomed: true }
  expect(effective(own)).toEqual(own)
  expect(effective({ ...own, ...stealth })).toMatchObject({ showInDock: false, showInMenuBar: undefined })
  expect(effective({ ...own, ...soft })).toMatchObject({ showInDock: undefined, showInMenuBar: undefined })
  expect(effective({ ...stealth, welcomed: undefined })).toMatchObject({ showInDock: undefined })
})
it('stealth: a call takes a window in the background and the icon, and the Dock is left alone', async () => {
  await start(stealth); os.active = false; os.calls = []
  guard.call(true); expect(win.visible).toBe(false); expect(tray.away).toBe(true); expect(win.secret).toBe(true)
  guard.call(false); wait(1000); guard.call(false)
  expect(tray.away).toBe(false); expect(over).toBe(1); expect(os.calls).toEqual([])
})
it('the window in use stays, and goes when it is left, every time', async () => {
  await start(stealth); guard.recording(true); expect(win.visible).toBe(true)
  leaveApp(); expect(win.visible).toBe(false)
  os.active = true; win.show(); wait(5000); expect(win.visible).toBe(true); leaveApp(); expect(win.visible).toBe(false)
})
it('outside calls nothing is taken away', async () => { await start(stealth); guard.call(false); leaveApp(); wait(9000); expect(win.visible).toBe(true) })
it('soft: the window goes once in a call, and stays when it is opened again', async () => {
  await start(soft); guard.recording(true); guard.call(true); leaveApp(); expect(win.visible).toBe(false); expect(tray.away).toBe(false)
  os.active = true; win.show(); leaveApp(); wait(5000); expect(win.visible).toBe(true)
  guard.recording(false); guard.recording(true); wait(5000); expect(win.visible).toBe(true)
})
it('a dialog on the window is waited for', async () => {
  await start(stealth); guard.recording(true); win.sheet = true; leaveApp(); wait(5000); expect(win.visible).toBe(true)
  win.sheet = false; wait(1000); expect(win.visible).toBe(false)
})
it('the icon stays when a shortcut does not work, and through the first run', async () => {
  await start(stealth); os.keys.delete('O'); guard.call(true); expect(tray.away).toBe(false)
  await start({ ...stealth, welcomed: undefined }); first = true; os.active = false; guard.call(true); expect(tray.away).toBe(false); expect(win.visible).toBe(true)
})
it('until the mic was looked at, the icon does not show in stealth', async () => {
  await start(stealth); expect(host.trayAway()).toBe(true); guard.call(false); expect(host.trayAway()).toBe(false)
  await start(stealth); wait(5000); expect(host.trayAway()).toBe(false)
})
it('a mode changed during a recording: one write, the way back first, and a sound', async () => {
  await start(stealth); guard.recording(true); win.visible = false
  expect(set({ mode: 'soft' })).toMatchObject({ mode: 'soft', capture: true }); expect(saved()).toMatchObject({ pandaVisibility: 'soft', hideWhenSharing: true })
  expect(tray.away).toBe(false); expect(os.dock).toBe(true); expect(confirmed).toBe(1); expect(over).toBe(0)
  await vi.advanceTimersByTimeAsync(10)
  set({ mode: 'stealth' }); expect(tray.away).toBe(true); expect(os.dock).toBe(false); expect(over).toBe(0)
  set({ mode: 'off' }); expect(saved().hideWhenSharing).toBeUndefined(); expect(tray.away).toBe(false); expect(win.secret).toBe(false)
})
it('the own choice of icons survives the modes', async () => {
  await start({ showInDock: false }); set({ mode: 'soft' }); expect(os.dock).toBe(true); await vi.advanceTimersByTimeAsync(10)
  set({ mode: 'off' }); expect(saved().showInDock).toBe(false); expect(os.dock).toBe(false)
})
it('windows are kept out of shares by their own switch, in every mode', async () => {
  await start({}); guard.recording(true); expect(win.secret).toBe(false)
  set({ capture: true }); expect(win.secret).toBe(true); expect(windows.hiddenWhenSharing()).toBe(false); expect(tray.away).toBe(false)
  guard.recording(false); expect(win.secret).toBe(false)
  await start(soft); set({ capture: false }); guard.recording(true); expect(win.secret).toBe(false); expect(windows.hiddenWhenSharing()).toBe(true)
})
it('a recording keeps the rules that end it by itself, and gets them with a fresh clock', async () => {
  await start(stealth); guard.recording(true); set({ mode: 'off' }); expect(windows.quietRules()).toBe(true); guard.recording(false); expect(windows.quietRules()).toBe(false)
  guard.recording(true); expect(windows.quietRules()).toBe(false); wait(60_000); set({ mode: 'soft' }); expect(windows.quietRules()).toBe(true)
  wait(5000); expect(windows.quietFor(900_000, clock)).toBe(5000)
})
it('stealth: no picture of the window in the Dock, and out of full screen first', async () => {
  await start({}); win.full = true; set({ mode: 'stealth' })
  expect(win.setMinimizable).toHaveBeenLastCalledWith(false); expect(win.setFullScreen).toHaveBeenCalledWith(false); expect(win.setFullScreenable).not.toHaveBeenCalled()
  win.full = false; win.once.mock.calls[0][1](); expect(win.setFullScreenable).toHaveBeenLastCalledWith(false)
})
it('the Dock icon that macOS brings back goes only when the app is left', async () => {
  await start(stealth)
  const { keepDockHidden, setDockVisible } = await import('../../src/main/dock')
  setDockVisible(false); keepDockHidden(); os.calls = []; os.dock = true
  emit('did-become-active'); wait(20_000); expect(os.calls).toEqual([])
  os.active = false; emit('did-resign-active'); expect(os.calls).toEqual(['accessory'])
})
it('a shortcut that stops working during a call brings the icon back', async () => {
  await start(stealth); guard.call(true); expect(tray.away).toBe(true); os.keys.delete('O'); leaveApp(); expect(tray.away).toBe(false)
})
it('hidden with the whole app, the window does not come back with a card', async () => {
  await start(soft); win.visible = false; os.hidden = true; os.active = false; guard.call(true); expect(win.hidden).toBeGreaterThan(0)
  os.active = true; os.hidden = false; win.show(); win.visible = false; os.hidden = true; win.hidden = 0; leaveApp(); expect(win.hidden).toBeGreaterThan(0); os.hidden = false
})
it('settings that cannot be read are kept aside', async () => {
  await start({}); const { keepBroken } = await import('../discreet')
  for (const bad of ['{"a": ', 'null', '[]']) { writeFileSync(file, bad); keepBroken(file); expect(readFileSync(`${file}.broken`, 'utf8')).toBe(bad); expect(saved()).toEqual({}) }
  writeFileSync(file, '{"a":1}'); keepBroken(file); expect(saved()).toEqual({ a: 1 })
})
