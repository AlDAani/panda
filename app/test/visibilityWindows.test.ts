import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** Hiding on Windows, tried on any computer: the taskbar button is its Dock icon (visibility.test.ts has the Mac) */
const os = vi.hoisted(() => ({ on: new Map<string, Array<(...a: any[]) => void>>(), ipc: new Map<string, (...a: any[]) => any>(), keys: new Set<string>(), front: true, windows: [] as any[] }))
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp', on: (n: string, f: any) => { os.on.set(n, [...os.on.get(n) ?? [], f]) }, focus() {}, setActivationPolicy: () => { throw new Error('a Mac only') } },
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => os.windows, getFocusedWindow: () => (os.front ? os.windows[0] : null) }),
  globalShortcut: { isRegistered: (k: string) => os.keys.has(k) }, ipcMain: { handle: (n: string, f: any) => os.ipc.set(n, f) }, nativeTheme: {}, screen: {},
}))

class Win {
  visible = true; min = false; full = false; log: string[] = []; own = new Map<string, () => void>()
  on = (n: string, f: () => void) => { this.own.set(n, f) }; isDestroyed = () => false; isEnabled = () => true; isFocused = () => os.front
  isVisible = () => this.visible; isMinimized = () => this.min; isFullScreen = () => this.full
  hide = () => { this.visible = false; this.log.push('hide') }
  minimize = () => { this.min = true; this.log.push('minimize'); this.own.get('minimize')?.() }
  show = () => { this.visible = true; this.min = false }
  setSkipTaskbar = (skip: boolean) => { this.log.push(skip ? 'no button' : 'button') }
  webContents = { send() {} }; setContentProtection = vi.fn(); setMinimizable = vi.fn(); setFullScreenable = vi.fn(); setFullScreen = vi.fn()
}
const dirs: string[] = []
let file: string, win: Win, made = true, stayed = 0, guard: any, away: boolean, icon: boolean, clock = 0
let host: typeof import('../src/main/visibilityHost')
const emit = (n: string) => { for (const f of os.on.get(n) ?? []) f() }
const wait = (ms: number) => { clock += ms; vi.advanceTimersByTime(ms) }
const leaveApp = () => { os.front = false; emit('browser-window-blur'); wait(300) }
const set = (v: object) => os.ipc.get('panda:visibility')!(null, v)

async function start(settings: object) {
  vi.resetModules(); os.on.clear(); os.ipc.clear(); os.front = true; os.keys = new Set(['R', 'O']); win = new Win(); os.windows = [win]; made = true; stayed = 0; away = false; icon = true
  const dir = mkdtempSync(join(tmpdir(), 'panda-visibility-win-')); dirs.push(dir)
  file = join(dir, 'settings.json')
  writeFileSync(file, JSON.stringify({ welcomed: true, recordingShortcut: 'R', openShortcut: 'O', ...settings }))
  const windows = await import('../src/main/windows'); host = await import('../src/main/visibilityHost')
  guard = windows.createShareGuard({ now: () => clock, graceMs: 1000, changed: () => host.applyVisibility() })
  host.hookVisibility({ os: 'win32', file, win: () => (made ? win : undefined) as never, tray: () => ({ stepAside: (on) => { away = on }, setVisible: (on) => { icon = on }, refresh() {} }), guard: (on) => guard.setting(on), onboarding: () => false,
    permissions: { request: async () => 'granted' } as never, finished: () => false, confirm() {}, over() {}, switched() {}, stay() { stayed++; if (made) { win.minimize() } }, unsaved() {}, saved() {} })
  guard.setting((settings as any).hideWhenSharing === true)
  emit('browser-window-created'); wait(0)
}
beforeEach(() => {
  vi.useFakeTimers(); clock = 1_000_000
  // the guard is there on a Mac and on Windows alike; here it is asked as on Windows
  const actual = process
  vi.stubGlobal('process', new Proxy(actual, { get: (o, key) => (key === 'platform' ? 'win32' : Reflect.get(o, key)) }))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
const stealth = { hideWhenSharing: true, pandaVisibility: 'stealth' }, soft = { hideWhenSharing: true, pandaVisibility: 'soft' }

it('soft: the window is minimised once in a call, so Panda keeps its taskbar button and does not look as if it had quit', async () => {
  await start(soft); guard.recording(true); expect(win.log).toEqual([])
  leaveApp(); expect(win.log).toEqual(['minimize']); expect(win.visible).toBe(true); expect(away).toBe(false)
  // opened again, it stays
  os.front = true; win.show(); leaveApp(); wait(5000); expect(win.log).toEqual(['minimize'])
})
it('soft: a window that is minimised already counts as gone', async () => {
  await start(soft); win.min = true; os.front = false; guard.recording(true); wait(5000); expect(win.log).toEqual([])
  win.show(); emit('browser-window-blur'); wait(300); expect(win.log).toEqual([])
})
it('stealth: the window is hidden every time, a minimised and a full-screen one too, and the icon steps aside', async () => {
  await start(stealth); guard.recording(true); expect(away).toBe(true)
  leaveApp(); expect(win.log).toEqual(['hide'])
  // full screen leaves no empty desktop behind there
  os.front = true; win.show(); win.full = true; leaveApp(); expect(win.log).toEqual(['hide', 'hide'])
  await start(stealth); win.min = true; os.front = false; guard.recording(true); expect(win.log).toEqual(['hide'])
})
it('without a taskbar button a minimised window is hidden, or it would be left as a stub on the desktop', async () => {
  for (const settings of [stealth, { showInDock: false }]) { await start(settings); win.minimize(); expect(win.log).toEqual(['minimize', 'hide']) }
  for (const settings of [soft, {}, { showInMenuBar: false }, { ...stealth, welcomed: undefined }]) { await start(settings); win.minimize(); expect(win.log).toEqual(['minimize']) }
})
it('Full stealth picked in the icon’s menu takes the button from a minimised window, which is hidden with it', async () => {
  await start(soft); win.min = true; host.setMode('off'); expect(win.log).not.toContain('hide'); host.setMode('stealth'); expect(win.log.slice(-2)).toEqual(['no button', 'hide'])
  await start(soft); host.setMode('stealth'); expect(win.log).not.toContain('hide')
})
it('a mode without the icon, picked while the window is hidden or not made yet: something of Panda stays in sight', async () => {
  for (const mode of [soft, stealth]) {
    // closed: with the icon there it is hidden, and off takes the icon away
    await start({ ...mode, showInMenuBar: false }); win.visible = false; host.setMode('off'); wait(1000)
    expect(icon).toBe(false); expect(win.min).toBe(true); expect(win.log.at(-1)).toBe('minimize')
    // opened at login, there is none so far
    await start({ ...mode, showInMenuBar: false }); made = false; host.setMode('off'); expect(stayed).toBe(1)
    // the icon stays, or the window is there anyway
    await start(mode); win.visible = false; host.setMode('off'); expect(icon).toBe(true); expect(stayed).toBe(0)
    await start({ ...mode, showInMenuBar: false }); host.setMode('off'); expect(stayed).toBe(0)
  }
  await start({ showInMenuBar: false }); win.visible = false; host.setMode('soft'); expect(icon).toBe(true); expect(stayed).toBe(0)
})
it('the window can always be minimised and made full screen: only a Mac has to forbid it', async () => {
  await start({}); win.full = true; set({ mode: 'stealth' })
  expect(win.setMinimizable).not.toHaveBeenCalled(); expect(win.setFullScreenable).not.toHaveBeenCalled(); expect(win.setFullScreen).not.toHaveBeenCalled()
})
it('a mode takes the taskbar button away and gives it back, and the own choice counts again without one', async () => {
  await start({ showInMenuBar: false }); set({ mode: 'stealth' }); expect(win.log).toEqual(['no button']); expect(icon).toBe(true)
  win.log = []; set({ mode: 'soft' }); expect(win.log).toEqual(['button']); expect(icon).toBe(true)
  win.log = []; set({ mode: 'off' }); expect(icon).toBe(false); expect(JSON.parse(readFileSync(file, 'utf8')).showInMenuBar).toBe(false)
})
// that index.ts asks the same: windowsWiring.test.ts
it('closing the window in stealth hides it while the icon only steps aside; with no icon at all it is minimised', async () => {
  const { closeAction } = await import('../src/main/mainWindow')
  await start(stealth); guard.recording(true)
  expect(closeAction('win32', !away || host.trayAway())).toBe('hide')
  await start({ showInMenuBar: false }); expect(closeAction('win32', false || host.trayAway())).toBe('minimize')
})
it('what waits for the first look at the mic runs once it is known whether a call is on, or after five seconds', async () => {
  await start(stealth); const ran: boolean[] = [], look = await import('../src/main/windows')
  host.afterFirstLook(() => ran.push(look.hiddenWhenSharing())); wait(1000); expect(ran).toEqual([])
  guard.call(true); expect(ran).toEqual([true]); host.afterFirstLook(() => ran.push(false)); expect(ran).toEqual([true, false])
  await start(stealth); let late = 0; host.afterFirstLook(() => late++); wait(4900); expect(late).toBe(0); wait(200); expect(late).toBe(1); wait(20_000); expect(late).toBe(1)
})
it('a new profile gets the shortcuts of its computer', async () => {
  const { seedDiscreet } = await import('../src/main/discreet'), dir = mkdtempSync(join(tmpdir(), 'panda-seed-')); dirs.push(dir)
  for (const [system, record, open] of [['win32', 'Control+Alt+F10', 'Control+Alt+F11'], ['darwin', 'Control+Alt+R', 'Control+Alt+P']]) {
    const at = join(dir, system); seedDiscreet(at, system)
    expect(JSON.parse(readFileSync(at, 'utf8'))).toMatchObject({ hideWhenSharing: true, recordingShortcut: record, openShortcut: open })
  }
})
it('says nothing of icons that now stay: no older Panda on Windows ever took them away', async () => {
  await start({ hideWhenSharing: true, discreetSeeded: true }); guard.call(false); wait(6000); expect(set({})).toMatchObject({ mode: 'soft', moved: false })
})
