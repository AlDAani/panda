import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'

/** Hiding on a Mac, tried on any computer (visibilityWindows.test.ts has Windows) */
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
  told: any[] = []; webContents = { send: (channel: string, s: any) => { if (channel === 'panda:visibility-changed') this.told.push(s) } }
}
let file: string, win: Win, tray: { away: boolean; stepAside(on: boolean): void; setVisible(): void; refresh(): void }, over: number, confirmed: number, first: boolean, switched: string[], unsaved: number, kept: number
let guard: any, host: typeof import('../src/main/visibilityHost'), windows: typeof import('../src/main/windows'), rules: typeof import('../src/shared/visibility')
let clock = 0, menu: unknown[] = []
const saved = () => JSON.parse(readFileSync(file, 'utf8'))
const set = (v: object) => os.ipc.get('panda:visibility')!(null, v)
const emit = (n: string) => { for (const f of os.on.get(n) ?? []) f() }
const wait = (ms: number) => { clock += ms; vi.advanceTimersByTime(ms) }
const leaveApp = () => { os.active = false; emit('did-resign-active'); wait(300) }

async function start(settings: object) {
  vi.resetModules()
  os.on.clear(); os.ipc.clear(); os.calls = []; os.active = true; os.dock = false; os.keys = new Set(['R', 'O']); win = new Win(); os.windows = [win]; over = confirmed = unsaved = kept = 0; switched = []; first = false
  file = join(mkdtempSync(join(tmpdir(), 'panda-visibility-')), 'settings.json')
  writeFileSync(file, JSON.stringify({ welcomed: true, recordingShortcut: 'R', openShortcut: 'O', ...settings }))
  rules = await import('../src/shared/visibility'); windows = await import('../src/main/windows'); host = await import('../src/main/visibilityHost')
  tray = { away: false, stepAside(on) { this.away = on }, setVisible() {}, refresh() { menu.push(host.currentMode()) } }
  guard = windows.createShareGuard({ now: () => clock, graceMs: 1000, changed: () => host.applyVisibility() })
  host.hookVisibility({ os: 'darwin', stay() {}, file, win: () => win as never, tray: () => tray, guard: (on) => guard.setting(on), onboarding: () => first, permissions: { request: async () => 'granted' } as never, finished: () => false, confirm: () => confirmed++, over: () => over++, switched: () => switched.push(host.currentMode()!), unsaved: () => unsaved++, saved: () => kept++ })
  guard.setting((settings as any).hideWhenSharing === true)
}
beforeEach(() => { vi.useFakeTimers(); clock = 1_000_000 })
const stealth = { hideWhenSharing: true, pandaVisibility: 'stealth' }, soft = { hideWhenSharing: true, pandaVisibility: 'soft' }

it('reads the mode, and believes the key an older build changed', async () => {
  await start({})
  const { modeOf, captureOf, effective } = rules
  expect(modeOf({})).toBe('off'); expect(modeOf(stealth)).toBe('stealth'); expect(modeOf(soft)).toBe('soft')
  expect(modeOf({ pandaVisibility: 'soft' })).toBe('off'); expect(modeOf({ hideWhenSharing: true, pandaVisibility: 'off' })).toBe('soft'); expect(modeOf({ hideWhenSharing: true, pandaVisibility: 'x' })).toBe('soft')
  expect(captureOf({})).toBe(false); expect(captureOf(soft)).toBe(true); expect(captureOf({ ...soft, pandaCapture: false })).toBe(false)
  const own = { showInDock: false, showInMenuBar: false, welcomed: true }
  expect(effective(own)).toEqual(own)
  expect(effective({ ...own, ...stealth })).toMatchObject({ showInDock: false, showInMenuBar: undefined })
  // the Dock is the person's own choice there; the menu bar icon says that it records, and stays
  expect(effective({ ...own, ...soft })).toMatchObject({ showInDock: false, showInMenuBar: undefined }); expect(effective({ welcomed: true, ...soft })).toMatchObject({ showInDock: undefined })
  for (const mode of [stealth, soft]) expect(effective({ ...mode, showInDock: false, welcomed: undefined })).toMatchObject({ showInDock: undefined })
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
  expect(tray.away).toBe(false); expect(os.dock).toBe(true); expect(confirmed).toBe(0); expect(over).toBe(0)
  await vi.advanceTimersByTimeAsync(600); expect(confirmed).toBe(1)
  set({ mode: 'stealth' }); expect(tray.away).toBe(true); expect(os.dock).toBe(false); expect(over).toBe(0)
  set({ mode: 'off' }); expect(saved().hideWhenSharing).toBeUndefined(); expect(tray.away).toBe(false); expect(win.secret).toBe(false)
})
it('modes tried one after another in a recording make one sound, after the last of them, and none when it is the first one again', async () => {
  await start(stealth); guard.recording(true); win.visible = false
  for (const mode of ['soft', 'stealth', 'soft', 'stealth', 'soft']) { set({ mode }); await vi.advanceTimersByTimeAsync(200) }
  expect(confirmed).toBe(0); await vi.advanceTimersByTimeAsync(5000); expect(confirmed).toBe(1)
  for (const mode of ['stealth', 'soft']) { set({ mode }); await vi.advanceTimersByTimeAsync(200) }
  await vi.advanceTimersByTimeAsync(5000); expect(confirmed).toBe(1)
  // hiding nothing, the screen says it
  set({ mode: 'off' }); await vi.advanceTimersByTimeAsync(5000); expect(confirmed).toBe(1)
})
it('what is not a mode or a switch changes nothing', async () => {
  for (const settings of [{}, { ...soft, pandaCapture: false, pandaAutoRecord: true }]) {
    await start(settings); const before = set({})
    const kept = () => { const s = saved(); return [rules.modeOf(s), rules.captureOf(s), rules.autoRecordOf(s)] }
    const was = kept()
    for (const wrong of [{ mode: 'bogus' }, { mode: true }, { mode: null }, { capture: 'true' }, { capture: 1 }, { autoRecord: 1 }, { autoRecord: 'false' }, 'soft', null]) {
      expect(set(wrong as object)).toEqual(before); expect(kept()).toEqual(was)
    }
    expect(host.autoRecord()).toBe(before.autoRecord)
  }
})
it('the own choice of icons survives the modes', async () => {
  await start({ showInDock: false, showInMenuBar: false }); os.calls = []
  for (const mode of ['soft', 'stealth', 'off']) { set({ mode }); expect(saved()).toMatchObject({ showInDock: false, showInMenuBar: false }) }
  // chosen away in every one of them, the Dock icon never came up on the way
  expect(os.dock).toBe(false); expect(os.calls).toEqual([])
  await start({}); os.dock = true; set({ mode: 'stealth' }); expect(os.dock).toBe(false); set({ mode: 'soft' }); expect(os.dock).toBe(true); expect(saved().showInDock).toBeUndefined()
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
it('Full stealth picked in the icon’s menu while the window is minimised: no picture of it stays in the Dock', async () => {
  await start(soft); win.min = true; host.setMode('off'); expect(win.hidden).toBe(0); host.setMode('stealth'); expect(win.hidden).toBe(1)
  // one that is on the screen stays there: no call is on
  await start(soft); host.setMode('stealth'); expect(win.hidden).toBe(0)
})
it('the Dock icon that macOS brings back goes only when the app is left', async () => {
  await start(stealth)
  const { keepDockHidden, setDockVisible } = await import('../src/main/dock')
  setDockVisible(false, undefined, 'darwin'); keepDockHidden('darwin'); os.calls = []; os.dock = true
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
  await start({}); const { keepBroken } = await import('../src/main/discreet')
  for (const bad of ['{"a": ', 'null', '[]']) { writeFileSync(file, bad); keepBroken(file); expect(readFileSync(`${file}.broken`, 'utf8')).toBe(bad); expect(saved()).toEqual({}) }
  writeFileSync(file, '{"a":1}'); keepBroken(file); expect(saved()).toEqual({ a: 1 })
})
// restored under another account, say: the folder is the person's and the file is not. Windows has no such mode
it.skipIf(process.platform === 'win32')('settings that nobody may read are moved aside whole, and until they are nothing is written over them', async () => {
  await start({}); const { keepBroken, seedDiscreet } = await import('../src/main/discreet'), { loadSettings, updateSettings } = await import('../src/main/settings')
  const mine = JSON.stringify({ discreetSeeded: true, myName: 'Ann', jargon: ['Panda'], notesAi: { key: 'sealed' } }), dir = dirname(file), warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  writeFileSync(file, mine); chmodSync(file, 0)
  // changed before the start has set them aside, or where it could not
  expect(updateSettings(file, { theme: 'dark' })).toEqual({ theme: 'dark' }); expect(loadSettings(file)).toEqual({})
  chmodSync(dir, 0o500); keepBroken(file); seedDiscreet(file); chmodSync(dir, 0o700)
  expect(readdirSync(dir)).toEqual(['settings.json']); chmodSync(file, 0o600); expect(readFileSync(file, 'utf8')).toBe(mine)
  chmodSync(file, 0); keepBroken(file); seedDiscreet(file)
  const [kept] = readdirSync(dir).filter(f => f !== 'settings.json')
  expect(kept).toMatch(/^settings\.json\.broken-\d+$/); chmodSync(join(dir, kept), 0o600); expect(readFileSync(join(dir, kept), 'utf8')).toBe(mine)
  expect(saved()).toMatchObject({ discreetSeeded: true }); expect(updateSettings(file, { theme: 'dark' })).toEqual({ ...saved() }); expect(saved().theme).toBe('dark')
  warn.mockRestore()
})

// how a profile of 1.0.0, of a build in between and a new one start with the modes
it.each([
  ['seeded, a new profile', { hideWhenSharing: true, discreetSeeded: true, pandaSoftTold: true }, 'soft', false],
  ['1.0.0: hiding on', { hideWhenSharing: true, discreetSeeded: true }, 'soft', true],
  ['1.0.0: hiding switched off', { discreetSeeded: true }, 'off', false],
  ['chosen: soft', { hideWhenSharing: true, pandaVisibility: 'soft' }, 'soft', false],
  ['chosen: stealth', { hideWhenSharing: true, pandaVisibility: 'stealth' }, 'stealth', false],
  ['chosen: off', { pandaVisibility: 'off' }, 'off', false],
  ['off, and hiding switched on by an older build', { hideWhenSharing: true, pandaVisibility: 'off' }, 'soft', false],
  ['rubbish', { hideWhenSharing: true, pandaVisibility: 'x' }, 'soft', true],
  ['soft, and hiding switched off by an older build', { pandaVisibility: 'soft' }, 'off', false],
] as const)('%s: the mode, and whether the person is told that the icons stay', async (_name, settings, mode, told) => {
  await start(settings); guard.call(false)
  expect(set({})).toMatchObject({ mode, moved: told }); expect(host.currentMode()).toBe(mode); expect(saved()).toEqual({ welcomed: true, recordingShortcut: 'R', openShortcut: 'O', ...settings })
  await start({ ...settings, welcomed: undefined }); guard.call(false); expect(set({}).moved).toBe(false)
})
it('a new profile is seeded with soft hiding, and has nothing to be told', async () => {
  await start({}); const { seedDiscreet } = await import('../src/main/discreet'); writeFileSync(file, '{}'); seedDiscreet(file, 'darwin')
  expect(saved()).toEqual({ discreetSeeded: true, hideWhenSharing: true, pandaSoftTold: true, recordingShortcut: 'Control+Alt+R', openShortcut: 'Control+Alt+P' })
  expect(rules.modeOf(saved())).toBe('soft'); expect(rules.movedToSoft({ ...saved(), welcomed: true })).toBe(false)
})
it('that the icons stay is told outside calls only, once it is known that none is on, and never again after that', async () => {
  const old = { hideWhenSharing: true, discreetSeeded: true }
  await start(old); expect(set({}).moved).toBe(false); guard.call(true); expect(set({}).moved).toBe(false)
  guard.call(false); wait(1000); guard.call(false); expect(win.told.at(-1)).toMatchObject({ mode: 'soft', moved: true })
  guard.recording(true); expect(win.told.at(-1).moved).toBe(false); guard.recording(false); expect(win.told.at(-1).moved).toBe(true)
  os.ipc.get('panda:visibility-told')!(); expect(win.told.at(-1).moved).toBe(false); expect(saved()).toEqual({ welcomed: true, recordingShortcut: 'R', openShortcut: 'O', ...old, pandaSoftTold: true })
  // a mic that never answers does not keep it back
  await start(old); wait(5000); expect(win.told.at(-1).moved).toBe(true)
  // whoever has picked a mode knows
  set({ mode: 'soft' }); expect(win.told.at(-1).moved).toBe(false)
})
it('another switch leaves the mode as it was saved, so that the default never looks like a choice', async () => {
  for (const settings of [{ hideWhenSharing: true }, {}, stealth, soft]) {
    await start(settings); const mode = set({}).mode
    for (const v of [{ capture: false }, { capture: true }, { sounds: false }, { sounds: true }, { autoRecord: true }, { autoRecord: false }]) expect(set(v)).toMatchObject({ mode, ...v })
    const { pandaVisibility, hideWhenSharing } = saved(); expect({ pandaVisibility, hideWhenSharing }).toEqual({ pandaVisibility: undefined, hideWhenSharing: undefined, ...settings })
    expect(saved().recordingSounds).toBeUndefined(); set({ sounds: false }); expect(saved().recordingSounds).toBe(false)
    for (const wrong of ['true', 1, null]) expect(set({ sounds: wrong }).sounds).toBe(false)
  }
})
it('every window hears of a change once, whoever made it, also of where Panda is shown', async () => {
  await start(soft); guard.call(false); win.told = []
  const other = new Win(), gone = Object.assign(new Win(), { isDestroyed: () => true }); os.windows = [win, other, gone]
  host.setMode('stealth'); expect(saved()).toMatchObject({ pandaVisibility: 'stealth', hideWhenSharing: true }); expect(host.currentMode()).toBe('stealth')
  expect(win.told).toEqual([expect.objectContaining({ mode: 'stealth' })]); expect(other.told).toEqual(win.told); expect(gone.told).toEqual([])
  host.setMode('stealth'); host.applyVisibility(); host.sendVisibility(); expect(win.told).toHaveLength(1)
  set({ sounds: false }); expect(win.told.at(-1)).toMatchObject({ mode: 'stealth', sounds: false }); expect(win.told).toHaveLength(2)
  set({ mode: 'soft' }); win.told = []
  writeFileSync(file, JSON.stringify({ ...saved(), showInDock: false })); host.sendVisibility(); expect(win.told).toHaveLength(1)
})
it('names the shortcuts that work, and only those', async () => {
  await start(stealth); expect(set({})).toMatchObject({ keys: true, open: 'O', record: 'R' }); expect(host.openKeys()).toBe('O')
  os.keys.delete('O'); expect(set({})).toMatchObject({ keys: false, open: undefined, record: 'R' }); expect(host.openKeys()).toBeUndefined()
  await start({ ...stealth, recordingShortcut: undefined }); expect(set({})).toMatchObject({ keys: false, open: 'O', record: undefined })
})
it('a preview registers no shortcut and goes by those that are set, unless a test breaks one', async () => {
  vi.stubEnv('PANDA_PREVIEW', '1')
  try {
    await start(stealth); os.keys.clear(); expect(set({})).toMatchObject({ keys: true, open: 'O', record: 'R' }); guard.call(true); expect(tray.away).toBe(true)
    host.breakShortcut('open', true); expect(tray.away).toBe(false); expect(win.told.at(-1)).toMatchObject({ keys: false, open: undefined, record: 'R' })
    host.breakShortcut('open', false); expect(tray.away).toBe(true)
    await start({ ...stealth, openShortcut: undefined }); expect(set({}).keys).toBe(false)
  } finally { vi.unstubAllEnvs() }
})
it('putting the Dock icon away in a call is no leaving of the window', async () => {
  await start(soft); guard.recording(true); host.settle(); os.active = false; emit('did-resign-active'); wait(300); expect(win.visible).toBe(true)
  // the app has the front again; what is left after that is left
  os.active = true; wait(3000); expect(win.visible).toBe(true); leaveApp(); expect(win.visible).toBe(false)
})
it('Full stealth picked in a call puts the Dock icon away, and so does the end of the first run: neither counts as leaving the window', async () => {
  await start(soft); os.dock = true; guard.recording(true)
  set({ mode: 'stealth' }); expect(os.dock).toBe(false)
  os.active = false; emit('did-resign-active'); wait(300); expect(win.visible).toBe(true); os.active = true; wait(3000)
  leaveApp(); expect(win.visible).toBe(false)
  // the first run keeps its Dock icon until it is over
  vi.clearAllTimers(); await start({ ...stealth, welcomed: undefined }); vi.clearAllTimers(); os.dock = true; first = true
  host.hookVisibility({ os: 'darwin', file, win: () => win as never, tray: () => tray, guard: (on) => guard.setting(on), onboarding: () => first, permissions: { request: async () => 'granted' } as never, finished: () => false, confirm() {}, over() {}, switched() {}, stay() {}, unsaved() {}, saved() {} })
  guard.recording(true); writeFileSync(file, JSON.stringify({ ...saved(), welcomed: true })); first = false; wait(3000); expect(os.dock).toBe(false)
  os.active = false; emit('did-resign-active'); wait(300); expect(win.visible).toBe(true); os.active = true; wait(3000)
  leaveApp(); expect(win.visible).toBe(false)
})
const MODES = ['off', 'soft', 'stealth'] as const
it.each(MODES.flatMap(from => MODES.filter(to => to !== from).flatMap(to => [true, false, undefined].map(capture => [from, to, capture] as const))))('from %s to %s in a recording, windows kept out of shares: %s. The recorder and the update hear of it, once, when the new mode counts', async (from, to, capture) => {
  await start({ hideWhenSharing: from !== 'off' || undefined, pandaVisibility: from, pandaCapture: capture }); guard.recording(true)
  expect(switched).toEqual([]); host.setMode(to); expect(switched).toEqual([to])
  // nothing was switched
  host.setMode(to); set({ sounds: false }); expect(switched).toEqual([to])
})
it('a mode picked in the icon’s menu that can’t be saved leaves Panda in the old one, with the menu back on it, and says so', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  await start(soft); guard.recording(true); menu = []
  // the file it writes first is a folder: as good as a full disk
  mkdirSync(`${file}.tmp`)
  expect(() => host.setMode('stealth')).not.toThrow()
  expect(host.currentMode()).toBe('soft'); expect(windows.stealthy()).toBe(false); expect(tray.away).toBe(false); expect(saved().pandaVisibility).toBe('soft')
  expect(menu).toEqual(['soft']); expect(unsaved).toBe(1); expect(switched).toEqual([]); expect(error).toHaveBeenCalled()
  // Settings hears of it by the answer, and says so itself
  expect(() => set({ mode: 'stealth' })).toThrow(); expect(unsaved).toBe(1); expect(host.currentMode()).toBe('soft')
  rmSync(`${file}.tmp`, { recursive: true }); host.setMode('stealth'); expect(host.currentMode()).toBe('stealth'); expect(unsaved).toBe(1)
  // only then, and only for a mode, is there nothing left to say of the failed one
  expect(kept).toBe(1); set({ sounds: false }); expect(kept).toBe(1); set({ mode: 'stealth' }); expect(kept).toBe(2)
  error.mockRestore()
})
it.skipIf(process.platform === 'win32')('with settings that can’t be read just now a choice is not saved, and Panda does not act on it either', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  await start(soft); chmodSync(file, 0)
  for (const v of [{ mode: 'stealth' }, { sounds: false }, { capture: false }, { autoRecord: true }]) expect(() => set(v), JSON.stringify(v)).toThrow(/not saved/)
  host.setMode('stealth'); expect(unsaved).toBe(1); expect(host.currentMode()).toBe('soft'); expect(host.autoRecord()).toBe(false)
  // and the page goes on showing what Panda goes by
  expect(set(undefined as never)).toMatchObject({ mode: 'soft', capture: true, sounds: true, keys: true }); win.told = []; host.sendVisibility(); expect(win.told.filter(s => s.mode !== 'soft')).toEqual([])
  chmodSync(file, 0o600); expect(saved()).toMatchObject(soft); expect(set({})).toMatchObject({ mode: 'soft', sounds: true })
  error.mockRestore()
})
it('hiding switched on with no word of the mode is soft: the icon stays', async () => {
  await start({}); expect(windows.stealthy()).toBe(false); guard.setting(true); expect(windows.discreet()).toBe(true); expect(windows.stealthy()).toBe(false)
  guard.recording(true); expect(tray.away).toBe(false)
})
it('Linux has neither modes nor shortcuts to show in the menu, whatever is saved', async () => {
  await start(stealth); host.hookVisibility({ os: 'linux', file, win: () => win as never, tray: () => tray, guard: () => {}, onboarding: () => false, permissions: { request: async () => 'granted' } as never, finished: () => false, confirm() {}, over() {}, switched() {}, stay() {}, unsaved() {}, saved() {} })
  expect(host.currentMode()).toBeUndefined(); expect(host.openKeys()).toBeUndefined()
})
