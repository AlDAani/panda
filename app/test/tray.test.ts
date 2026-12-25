import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const state = vi.hoisted(() => ({ meeting: null as null | { id: string; title: string; eventId?: string | null }, paused: false, change: () => {}, recording: (_e: { t: string; code?: string }) => {}, language: () => {}, quit: () => {}, trays: [] as any[] }))
vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [] },
  globalShortcut: { isRegistered: vi.fn(() => true) }, ipcMain: { handle: vi.fn() },
  app: { quit: vi.fn(), on: vi.fn((event: string, fn: () => void) => { if (event === 'will-quit') state.quit = fn }), getSystemLocale: vi.fn(() => 'en-US') },
  systemPreferences: { getUserDefault: vi.fn(() => false) },
  powerMonitor: { on: vi.fn(), off: vi.fn() },
  Menu: { buildFromTemplate: (items: unknown) => items },
  nativeTheme: { get shouldUseDarkColors() { return false }, get shouldUseDarkColorsForSystemIntegratedUI() { return false }, on: vi.fn(), off: vi.fn() },
  nativeImage: { createFromPath: (path: string) => ({ path, setTemplateImage: vi.fn() }), createFromBitmap: vi.fn(() => ({ colorBar: true, setTemplateImage: vi.fn() })) },
  Tray: class {
    on = vi.fn()
    destroy = vi.fn()
    setContextMenu = vi.fn()
    setTitle = vi.fn()
    setToolTip = vi.fn()
    setImage = vi.fn()
    image: any
    id: string | undefined
    constructor(image: any, id?: string) { this.image = image; this.id = id; state.trays.push(this) }
  },
}))
vi.mock('../src/main/meeting', () => ({ onMeetingStart: vi.fn(), onMeetingStop: vi.fn(), activeMeeting: () => state.meeting, onMeetingChange: (fn: () => void) => { state.change = fn } }))
vi.mock('../src/main/capture', () => ({ recordingPaused: () => state.paused, onRecordingEvent: (fn: typeof state.recording) => { state.recording = fn } }))
const quitByUser = vi.hoisted(() => vi.fn())
vi.mock('../src/main/quitByUser', () => ({ quitByUser }))
vi.mock('../src/shared/i18n', async original => ({ ...await original<typeof import('../src/shared/i18n')>(), onLanguage: (fn: () => void) => { state.language = fn } }))
import { app, globalShortcut, ipcMain, nativeImage, nativeTheme, powerMonitor, systemPreferences } from 'electron'
const basename = (p: string) => p.split(/[\\/]/).at(-1)
import { createTray, trayId } from '../src/main/tray'
import { applyVisibility, currentMode, hookVisibility, openKeys, setMode } from '../src/main/visibilityHost'
import { createShareGuard, hiddenWhenSharing, hideWhenSharing, setLevel } from '../src/main/windows'
import type { Mode } from '../src/shared/visibility'

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })
beforeEach(() => { vi.useFakeTimers(); state.trays = []; state.meeting = null; state.paused = false })
const actions = () => ({ open: vi.fn(), newNote: vi.fn(), stop: vi.fn(), pause: vi.fn(), ask: vi.fn(), settings: vi.fn(), events: vi.fn(async () => [] as import('../src/main/calendar').CalEvent[]), event: vi.fn(async () => {}), joinOnly: vi.fn(), copyLink: vi.fn(), openCalendar: vi.fn(),
  calendars: vi.fn(async () => [] as import('../src/main/calendar').CalendarSource[]), elapsed: () => 723000,
})

/** The real mode, share guard and tray together, as index.ts puts them; both shortcuts work unless said otherwise */
function hiding(mode: Mode, d: ReturnType<typeof actions> & Partial<Parameters<typeof createTray>[0]>, shortcuts = ['R', 'O']) {
  vi.stubGlobal('process', new Proxy(process, { get: (obj, key) => key === 'platform' ? 'darwin' : Reflect.get(obj, key) }))
  const dir = mkdtempSync(join(tmpdir(), 'panda-tray-')), file = join(dir, 'settings.json')
  dirs.push(dir)
  writeFileSync(file, JSON.stringify({ welcomed: true, pandaVisibility: mode, hideWhenSharing: mode !== 'off' || undefined, recordingShortcut: 'R', openShortcut: 'O' }))
  vi.mocked(globalShortcut.isRegistered).mockImplementation(keys => shortcuts.includes(keys))
  // whether a call is on is known already; before that the icon waits (visibility.test.ts)
  createShareGuard({ now: () => 0, graceMs: 0 }).call(false)
  let tray: ReturnType<typeof createTray> | undefined
  const changed = vi.fn((_on: boolean) => applyVisibility())
  const guard = createShareGuard({ now: Date.now, graceMs: 4_000, changed })
  hookVisibility({ file, win: () => undefined, tray: () => tray, guard: on => guard.setting(on), onboarding: () => false, permissions: { request: vi.fn() } as never, finished: () => false, confirm() {}, over() {}, switched() {}, stay() {}, unsaved() {}, saved() {} })
  tray = createTray({ show: true, os: 'darwin', mode: currentMode, setMode, openKeys, ...d, namesHidden: hiddenWhenSharing })
  guard.setting(mode !== 'off')
  /** another mode picked in Settings */
  const pick = (mode: Mode) => vi.mocked(ipcMain.handle).mock.calls.filter(([name]) => name === 'panda:visibility').at(-1)![1]({} as never, { mode })
  return { tray, guard, changed, pick }
}
const dirs: string[] = []
afterEach(() => { hideWhenSharing(false); setLevel('off', false); vi.unstubAllGlobals(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

it('stealth: keeps the item and event name outside calls, steps aside once per call from its first reading, and restores both immediately when disabled', async () => {
  vi.setSystemTime(new Date(2026, 11, 12, 12))
  const d = actions(), start = Date.now()
  d.events.mockResolvedValue([{ id: 'review', title: 'Budget review', start: start + 60_000, end: start + 3_600_000, url: null, attendees: [{ name: 'Guest', email: null }] }])
  const { tray, guard, changed, pick } = hiding('stealth', d)
  await tray.refreshCalendar()
  const visible = () => {
    expect(tray.shown()).toBe(true)
    expect(state.trays.at(-1).setTitle.mock.lastCall[0]).toContain('Budget review')
  }
  const read = (after: number, onMic: boolean) => { vi.setSystemTime(start + after); guard.call(onMic) }
  visible()
  read(0, true)
  expect(tray.shown()).toBe(false)
  expect(state.trays[0].destroy).toHaveBeenCalledOnce()
  read(3_000, true); read(6_000, false); read(9_000, true)
  expect(changed.mock.calls).toEqual([[true]])
  read(12_000, false); read(15_000, false)
  expect(tray.shown()).toBe(false)
  read(16_000, false); visible()
  expect(state.trays).toHaveLength(2)
  read(19_000, true)
  expect(tray.shown()).toBe(false)
  pick('off'); visible()
  expect(changed.mock.calls).toEqual([[true], [false], [true], [false]])
  expect(state.trays).toHaveLength(3)
  state.quit()
})

it('soft: the item stays through a call, says with a dot that it records, and names no meeting in its title or menu', async () => {
  vi.setSystemTime(new Date(2026, 11, 12, 12))
  const d = actions(), start = Date.now()
  d.events.mockResolvedValue([{ id: 'review', title: 'Budget review', start: start + 60_000, end: start + 3_600_000, url: null, attendees: [{ name: 'Guest', email: null }] }])
  const { tray, guard } = hiding('soft', d)
  await tray.refreshCalendar()
  const icon = state.trays[0], title = () => icon.setTitle.mock.lastCall[0]
  expect(title()).toContain('Budget review')
  guard.call(true)
  expect(tray.shown()).toBe(true)
  expect(title()).toBe('in 1 m')
  state.meeting = { id: 'm1', title: 'Private planning' }; state.change(); guard.recording(true)
  expect(title()).toBe('●')
  expect(basename(icon.setImage.mock.lastCall[0].path)).toBe('tray-titled.png')
  expect(tray.items()[0]).toBe('Recording · Meeting · 12:03')
  expect(tray.items().join(' ')).not.toMatch(/Budget review|Private planning/)
  state.paused = true; state.recording({ t: 'paused' })
  expect(title()).toBe('Paused')
  expect(state.trays).toHaveLength(1)
  expect(icon.destroy).not.toHaveBeenCalled()
  state.quit()
})

it.each([['a shortcut that is taken', 'stealth', ['R']], ['the mode off', 'off', ['R', 'O']]] as const)('stays during a call with %s: it may be the only way to the app', (_why, mode, shortcuts) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { tray, guard } = hiding(mode, actions(), [...shortcuts])
  guard.call(true); guard.recording(true)
  // asked to go, it looks at the mode and the shortcuts itself
  tray.stepAside(true)
  expect(tray.shown()).toBe(true)
  expect(state.trays[0].destroy).not.toHaveBeenCalled()
  warn.mockRestore()
})

it('polls calendars every five minutes, refreshes on change and wake, and stops polling at quit', async () => {
  const d = actions(), tray = createTray({ show: true, ...d })
  expect(d.events).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(299_999)
  expect(d.events).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1)
  expect(d.events).toHaveBeenCalledTimes(2)
  await tray.refreshCalendar()
  expect(d.events).toHaveBeenCalledTimes(3)
  const [name, resume] = vi.mocked(powerMonitor.on).mock.lastCall!
  expect(name).toBe('resume')
  resume()
  expect(d.events).toHaveBeenCalledTimes(4)
  state.quit()
  await vi.advanceTimersByTimeAsync(300_000)
  expect(d.events).toHaveBeenCalledTimes(4)
})

it.each(['darwin', 'win32', 'linux'])('%s keeps app navigation and refreshes the menu without device or calendar controls', async os => {
  const d = actions(), tray = createTray({ show: true, os, ...d })
  await tray.refreshCalendar()
  const icon = state.trays[0]
  icon.setContextMenu.mockClear()
  icon.on.mock.calls.find(([event]: [string]) => event === (os === 'darwin' ? 'mouse-down' : 'right-click'))[1]()
  expect(icon.setContextMenu).toHaveBeenCalledOnce()
  expect(tray.items().slice(-7)).toEqual(['New recording', 'Ask Panda', '', 'Open Panda', 'Settings…', '', 'Quit Panda'])
  expect(tray.items().filter(label => ['Recent', 'Microphone', 'Calendars'].includes(label))).toEqual([])
  tray.click('open'); tray.click('settings')
  expect(d.open).toHaveBeenCalledOnce()
  expect(d.settings).toHaveBeenCalledOnce()
})

it('creates by default, destroys immediately, and recreates with the current recording state', () => {
  const tray = createTray({ show: true, ...actions() })
  expect(state.trays).toHaveLength(1)
  tray.setVisible(false)
  tray.setVisible(false)
  expect(state.trays[0].destroy).toHaveBeenCalledTimes(1)
  state.meeting = { id: 'm1', title: 'Standup' }
  state.change(); state.language(); state.recording({ t: 'paused' })
  expect(state.trays).toHaveLength(1)
  tray.setVisible(true)
  tray.setVisible(true)
  expect(state.trays).toHaveLength(2)
  expect(state.trays[1].setTitle).toHaveBeenLastCalledWith('', { fontType: 'monospacedDigit' })
  expect(state.trays[1].setContextMenu).toHaveBeenCalled()
})

it('steps aside during a call once, comes back with the current state, and never comes back when turned off in Settings', () => {
  const { tray, guard } = hiding('stealth', actions())
  expect(tray.shown()).toBe(true)
  guard.recording(true); tray.stepAside(true)
  expect(state.trays[0].destroy).toHaveBeenCalledTimes(1)
  // no icon to be seen; closing the window goes by trayAway() too (windowsWiring.test.ts)
  expect(tray.shown()).toBe(false)
  // turned on in Settings meanwhile: still out of the way until the call ends
  tray.setVisible(true)
  state.meeting = { id: 'm1', title: 'Standup' }; state.change()
  expect(state.trays).toHaveLength(1)
  expect(tray.items()).toContain('Stop recording')
  guard.recording(false); tray.stepAside(false)
  expect(state.trays).toHaveLength(2)
  expect(state.trays[1].setTitle).toHaveBeenLastCalledWith('', { fontType: 'monospacedDigit' })
  expect(state.trays[1].setContextMenu).toHaveBeenCalled()
  expect(tray.shown()).toBe(true)
  // off in Settings during the next call: not put back after it
  guard.recording(true); tray.setVisible(false); guard.recording(false)
  expect(state.trays).toHaveLength(2)
  expect(tray.shown()).toBe(false)
})

it('Quit Panda is the person quitting, so an AI app won\'t start Panda again', () => {
  const tray = createTray({ show: true, ...actions() })
  tray.click('quit')
  expect(quitByUser).toHaveBeenCalledOnce()
  expect(app.quit).not.toHaveBeenCalled()
})

it('starts hidden and keeps menu hooks working during recording and pause', () => {
  const d = actions()
  const tray = createTray({ show: true, visible: false, ...d })
  expect(state.trays).toHaveLength(0)
  tray.click('open'); tray.click('new')
  expect(d.open).toHaveBeenCalledOnce(); expect(d.newNote).toHaveBeenCalledOnce()
  state.meeting = { id: 'm1', title: 'Standup' }; state.change()
  expect(tray.items()).toContain('Stop recording')
  tray.click('stop'); expect(d.stop).toHaveBeenCalledWith('m1')
  state.paused = true; state.recording({ t: 'paused' })
  expect(state.trays).toHaveLength(0)
  tray.setVisible(true)
  expect(state.trays[0].setTitle).toHaveBeenLastCalledWith('Paused', { fontType: 'monospacedDigit' })
  expect(state.trays[0].setToolTip).toHaveBeenLastCalledWith('Recording paused · 12:03')
})

it('never creates a native icon in background tests, even when toggled on', () => {
  const d = actions()
  const tray = createTray({ show: false, ...d })
  tray.setVisible(false); tray.setVisible(true)
  expect(state.trays).toHaveLength(0)
  expect(tray.items()).toContain('Open Panda')
  tray.click('open'); expect(d.open).toHaveBeenCalledOnce()
})

it('updates elapsed time in the tooltip each second and dispatches existing actions, including while hidden', async () => {
  const d = actions(), started = Date.now(), tray = createTray({ show: true, ...d, elapsed: () => Date.now() - started })
  state.meeting = { id: 'm1', title: 'Standup' }; state.change()
  state.trays[0].setTitle.mockClear(); state.trays[0].setToolTip.mockClear()
  vi.advanceTimersByTime(3000)
  expect(state.trays[0].setTitle).not.toHaveBeenCalled()
  expect(state.trays[0].setToolTip).toHaveBeenCalledTimes(3)
  expect(state.trays[0].setToolTip).toHaveBeenLastCalledWith('Panda is recording · 0:03')
  expect(tray.items()[0]).toBe('Recording · Standup · 0:03')
  tray.click('pause'); expect(d.pause).toHaveBeenLastCalledWith('m1', true)
  state.paused = true
  tray.click('pause'); expect(d.pause).toHaveBeenLastCalledWith('m1', false)
  tray.setVisible(false)
  tray.click('ask'); tray.click('settings')
  expect(d.ask).toHaveBeenCalledOnce(); expect(d.settings).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(3000)
  expect(state.trays).toHaveLength(1)
})

it('shows a linked overlap ahead of a recorded block while retaining recording controls', async () => {
  const at = new Date(2026, 11, 11, 12, 52).getTime()
  vi.setSystemTime(at)
  const d = actions()
  const own = { id: 'copy', aliases: ['weekly'], title: 'Weekly sync', start: at - 52 * 60_000, end: at + 8 * 60_000,
    url: null, attendees: [{ name: 'Guest', email: null }] }
  const other = { ...own, id: 'other', aliases: [], title: 'Review', start: at - 60_000, url: 'https://example.com/call' }
  d.events.mockResolvedValue([other, own])
  const tray = createTray({ show: true, ...d })
  state.meeting = { id: 'note', title: 'Weekly sync', eventId: 'weekly' }; state.change()
  await tray.refreshCalendar()
  const icon = state.trays[0], title = () => icon.setTitle.mock.lastCall[0]
  expect(title()).toBe('Review · 8m left')
  expect(icon.setToolTip).toHaveBeenLastCalledWith('Panda is recording · 12:03')
  expect(tray.items()[0]).toBe('Recording · Weekly sync · 12:03')
  tray.setShowNextMeeting(false)
  expect(title()).toBe('')
  tray.setShowNextMeeting(true)
  expect(title()).toBe('Review · 8m left')
  for (const candidate of [{ ...own, start: at + 60_000 }, { ...own, end: at }, { ...own, declined: true }]) {
    d.events.mockResolvedValue([other, candidate]); await tray.refreshCalendar()
    expect(title()).toBe('Review · 8m left')
  }
  d.events.mockResolvedValue([other, own]); await tray.refreshCalendar()
  state.meeting.eventId = null; state.change()
  expect(title()).toBe('Review · 8m left')
  d.events.mockResolvedValue([]); await tray.refreshCalendar()
  expect(title()).toBe('')
  state.paused = true; state.recording({ t: 'paused' })
  expect(title()).toBe('Paused')
  expect(icon.setToolTip).toHaveBeenLastCalledWith('Recording paused · 12:03')
  expect(tray.items()[0]).toBe('Paused · Weekly sync · 12:03')
})

it('refreshes calendar targets without letting an older read overwrite a newer one', async () => {
  const d = actions()
  const now = Date.now(), event = { id: 'event', title: 'Next call', start: now, end: now + 3600000, url: 'https://example.com', attendees: [] }
  const tray = createTray({ show: false, ...d })
  let finish!: (events: typeof event[]) => void
  d.events.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const old = tray.refreshCalendar()
  d.events.mockResolvedValue([event]); await tray.refreshCalendar()
  finish([]); await old
  expect(tray.items().slice(0, 4)).toEqual(['Join and record Next call', 'Join Next call', '', 'Today'])
  tray.click('next')
  expect(d.event).not.toHaveBeenCalled()
  tray.click('join')
  await vi.waitFor(() => expect(d.event).toHaveBeenCalledWith(event, true))
  state.meeting = { id: 'm1', title: 'Standup' }; state.change()
  tray.click('join'); expect(d.event).toHaveBeenCalledOnce()
})

it('records the event named in the menu and ignores a stale click after it disappears', async () => {
  const d = actions(), at = Date.now()
  const event = { id: 'review', title: 'Review', start: at, end: at + 3_600_000, url: null, attendees: [{ name: 'Guest', email: null }] }
  d.events.mockResolvedValue([event])
  const tray = createTray({ show: true, ...d })
  await tray.refreshCalendar()
  const menu = state.trays[0].setContextMenu.mock.lastCall[0] as { label?: string; submenu?: { label?: string; click(): void }[]; click(): void }[]
  const record = menu.flatMap(item => item.submenu ?? []).find(item => item.label === 'Record')!
  record.click()
  await vi.waitFor(() => expect(d.event).toHaveBeenCalledWith(event, false))
  expect(d.newNote).not.toHaveBeenCalled()

  d.events.mockResolvedValue([{ ...event, id: 'planning', title: 'Planning' }])
  await tray.refreshCalendar()
  record.click()
  await Promise.resolve()
  expect(d.event).toHaveBeenCalledTimes(1)
})

// The menu showed the event before it moved; Record starts it where it is now
it('records an event that moved after the menu showed it', async () => {
  const d = actions(), at = Date.now(), iso = (ms: number) => new Date(ms).toISOString().replace('.000', '')
  const before = { id: `E7:${iso(at)}`, items: ['E7'], title: 'Weekly sync', start: at, end: at + 1_800_000, url: null, attendees: [{ name: 'Guest', email: null }] }
  d.events.mockResolvedValue([before])
  const tray = createTray({ show: true, ...d })
  await tray.refreshCalendar()
  const record = (state.trays[0].setContextMenu.mock.lastCall[0] as { label?: string; submenu?: { label?: string; click(): void }[]; click(): void }[]).flatMap(item => item.submenu ?? []).find(item => item.label === 'Record')!
  const moved = { ...before, id: `E7:${iso(at + 1_800_000)}`, start: at + 1_800_000, end: at + 3_600_000 }
  d.events.mockResolvedValue([moved])
  record.click()
  await vi.waitFor(() => expect(d.event).toHaveBeenCalledWith(moved, false))
})

it('dispatches each later meeting submenu to its own event, including solo blocks, and revalidates before recording', async () => {
  const at = new Date(2026, 11, 8, 12).getTime()
  vi.setSystemTime(at)
  const d = actions()
  const first = { id: 'first', title: 'First', start: at + 60_000, end: at + 120_000, url: 'https://example.com/first', attendees: [] }
  const later = { ...first, id: 'later', title: 'Later', start: at + 3_600_000, end: at + 3_600_000 + 60_000, url: 'https://example.com/later' }
  const unlinked = { ...later, id: 'unlinked', title: 'Workshop', start: later.start + 60_000, end: later.end + 60_000, url: null, attendees: [] }
  d.events.mockResolvedValue([unlinked, later, first])
  const tray = createTray({ show: true, ...d })
  await tray.refreshCalendar()
  const menu = state.trays[0].setContextMenu.mock.lastCall[0] as { label: string; submenu?: { label: string; click(): void }[] }[]
  const laterActions = menu.find(i => i.label?.endsWith(' · Later'))!.submenu!.filter(i => i.label === 'Join and record' || i.label === 'Record')
  expect(laterActions.map(i => i.label)).toEqual(['Join and record', 'Record'])
  laterActions[0].click()
  await vi.waitFor(() => expect(d.event).toHaveBeenLastCalledWith(later, true))
  laterActions[1].click()
  await vi.waitFor(() => expect(d.event).toHaveBeenLastCalledWith(later, false))
  const record = menu.find(i => i.label?.endsWith(' · Workshop'))!.submenu!.filter(i => i.label === 'Record')
  expect(record.map(i => i.label)).toEqual(['Record'])
  record[0].click()
  await vi.waitFor(() => expect(d.event).toHaveBeenLastCalledWith(unlinked, false))
  expect(d.event).toHaveBeenCalledTimes(3)
  expect(d.newNote).not.toHaveBeenCalled()

  d.events.mockResolvedValue([{ ...later, declined: true }])
  laterActions[0].click(); await Promise.resolve()
  expect(d.event).toHaveBeenCalledTimes(3)
  d.events.mockResolvedValue([later])
  laterActions[1].click()
  state.meeting = { id: 'active', title: 'Notes' }
  await Promise.resolve()
  expect(d.event).toHaveBeenCalledTimes(3)
  state.meeting = null
  tray.setShowNextMeeting(false)
  laterActions[1].click(); await Promise.resolve()
  expect(d.event).toHaveBeenCalledTimes(3)
})

it('Windows and Linux: a colour icon that turns to the recording one, the time in the tooltip, and a click opens Panda', () => {
  const d = actions()
  const tray = createTray({ show: true, os: 'win32', ...d })
  const icon = state.trays[0]
  expect(basename(icon.image.path)).toBe('tray-color.png')
  expect(icon.image.setTemplateImage).not.toHaveBeenCalled()
  ;(icon.on.mock.calls.find((c: any[]) => c[0] === 'click')![1] as () => void)()
  expect(d.open).toHaveBeenCalledOnce()
  state.meeting = { id: 'm1', title: 'Standup' }; state.change()
  expect(basename(icon.setImage.mock.lastCall[0].path)).toBe('tray-recording.png')
  expect(icon.setTitle).not.toHaveBeenCalled()
  expect(icon.setToolTip).toHaveBeenLastCalledWith('● 12:03')
  vi.advanceTimersByTime(1000)
  expect(icon.setToolTip).toHaveBeenLastCalledWith('● 12:03')
  state.paused = true; state.recording({ t: 'paused' })
  expect(basename(icon.setImage.mock.lastCall[0].path)).toBe('tray-color.png')
  expect(tray.accelerators()).toEqual({ 'Settings…': 'Ctrl+,' })
})

it('Windows gets the same icon back after every call, by an id that goes with the program’s place', () => {
  const tray = createTray({ show: true, os: 'win32', ...actions() })
  tray.setVisible(false); tray.setVisible(true)
  expect(state.trays.map((t) => t.id)).toEqual([trayId(process.execPath), trayId(process.execPath)])
  const home = 'C:\\Users\\Анна\\AppData\\Local\\Programs\\Panda\\Panda.exe'
  expect(trayId(home)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/)
  // Windows takes one path in any case for the same
  expect(trayId(home.toUpperCase())).toBe(trayId(home)); expect(trayId('D:\\Panda\\Panda.exe')).not.toBe(trayId(home))
  state.trays.length = 0
  createTray({ show: true, os: 'darwin', ...actions() }); createTray({ show: true, os: 'linux', ...actions() })
  expect(state.trays.map((t) => t.id)).toEqual([undefined, undefined])
})

it.each(['linux', 'win32'])('updates the visible %s icon on appearance and recording changes', os => {
  const theme = vi.mocked(nativeTheme)
  // on Windows the taskbar's own, whatever theme Panda was given: a pale icon can't be seen on a light taskbar
  const taskbar = vi.spyOn(theme, 'shouldUseDarkColorsForSystemIntegratedUI', 'get'), own = vi.spyOn(theme, 'shouldUseDarkColors', 'get')
  const [appearance, other] = os === 'win32' ? [taskbar, own] : [own, taskbar]
  appearance.mockReturnValue(true); other.mockImplementation(() => !appearance())
  try {
    const tray = createTray({ show: true, os, ...actions() })
    const icon = state.trays[0]
    const update = theme.on.mock.lastCall![1] as () => void
    expect(basename(icon.image.path)).toBe('tray-color-dark.png')
    state.meeting = { id: 'm1', title: 'Standup' }; state.change()
    expect(basename(icon.setImage.mock.lastCall[0].path)).toBe('tray-recording-dark.png')
    appearance.mockReturnValue(false); update()
    expect(basename(icon.setImage.mock.lastCall[0].path)).toBe('tray-recording.png')
    tray.setVisible(false)
    appearance.mockReturnValue(true); update()
    state.paused = true; tray.setVisible(true)
    expect(basename(state.trays[1].image.path)).toBe('tray-color-dark.png')
  } finally { appearance.mockRestore(); other.mockRestore() }
})

it('Linux without a tray host (GNOME without its extension) says no icon is shown, so closing minimises', async () => {
  const tray = createTray({ show: true, os: 'linux', host: async () => false, ...actions() })
  expect(tray.shown()).toBe(true)
  await vi.waitFor(() => expect(tray.shown()).toBe(false))
  tray.setVisible(false)
  const mac = createTray({ show: true, ...actions() })
  expect(mac.shown()).toBe(true)
  mac.setVisible(false)
  expect(mac.shown()).toBe(false)
})

it('ticks on the wall minute, keeps the same native title between changes, and catches up on wake', async () => {
  const midnight = new Date(2026, 10, 10).getTime()
  vi.setSystemTime(midnight - 30_000)
  const d = actions()
  const event = { id: 'review', title: 'Weekly sync', start: midnight + 60_000, end: midnight + 120_000, attendees: [], url: 'https://example.com' }
  d.events.mockResolvedValue([event])
  const tray = createTray({ show: true, ...d })
  await tray.refreshCalendar()
  const writes = state.trays[0].setTitle
  const title = () => writes.mock.lastCall[0]
  expect(title()).toBe('Weekly sync · in 2 m')
  tray.click('next')
  expect(d.event).not.toHaveBeenCalled()
  writes.mockClear()
  await vi.advanceTimersByTimeAsync(29_999)
  expect(writes).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(title()).toBe('Weekly sync · in 1 m')
  await tray.refreshCalendar()
  expect(writes).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(title()).toBe('Weekly sync · 1m left')
  vi.setSystemTime(midnight + 3_600_000)
  const [name, resume] = vi.mocked(powerMonitor.on).mock.lastCall!
  expect(name).toBe('resume')
  resume()
  expect(title()).toBe('')
})

it.each(['darwin', 'linux', 'win32'])('%s applies the switch immediately and retains it across hiding or recreating the tray', async os => {
  const at = new Date(2026, 10, 9, 10).getTime()
  vi.setSystemTime(at)
  const d = actions()
  d.events.mockResolvedValue([{ id: 'sync', title: 'Weekly sync', start: at + 1_800_000, end: at + 3_600_000, attendees: [], url: 'https://example.com' }])
  const tray = createTray({ show: true, visible: false, showNextMeeting: false, os, ...d })
  await tray.refreshCalendar()
  expect(state.trays).toHaveLength(0)
  const text = () => state.trays.at(-1)[os === 'darwin' ? 'setTitle' : 'setToolTip'].mock.lastCall[0]
  tray.setVisible(true)
  const idle = text()
  expect(idle).not.toContain('Weekly sync')
  tray.setShowNextMeeting(true)
  expect(text()).toBe('Weekly sync · in 30 m')
  tray.setShowNextMeeting(false)
  expect(text()).toBe(idle)
  expect(tray.items().join(' ')).not.toContain('Weekly sync')
  tray.click('next'); tray.click('join')
  expect(d.event).not.toHaveBeenCalled()
  tray.setVisible(false)
  tray.setVisible(true)
  expect(text()).toBe(idle)
  tray.setShowNextMeeting(true)
  state.meeting = { id: 'recording', title: 'Notes' }; state.change()
  expect(text()).toBe(os === 'darwin' ? '' : os === 'linux' ? 'Panda is recording' : '● 12:03')
  tray.setShowNextMeeting(false)
  state.paused = true; state.recording({ t: 'paused' })
  const writes = state.trays.at(-1)[os === 'darwin' ? 'setTitle' : 'setToolTip']
  expect(text()).toBe('Paused')
  writes.mockClear()
  await vi.advanceTimersByTimeAsync(3000)
  expect(writes).not.toHaveBeenCalled()
  state.paused = false; state.recording({ t: 'paused' })
  expect(text()).toBe(os === 'darwin' ? '' : os === 'linux' ? 'Panda is recording' : '● 12:03')
  // Linux: the running recording writes nothing more each second, so an open menu isn't sent again and redrawn
  if (os === 'linux') { writes.mockClear(); await vi.advanceTimersByTimeAsync(3000); expect(writes).not.toHaveBeenCalled() }
  state.meeting = null; state.change()
  expect(text()).toBe(idle)
  tray.setShowNextMeeting(true)
  expect(text()).toBe('Weekly sync · in 30 m')
  d.events.mockResolvedValue([]); await tray.refreshCalendar()
  expect(text()).toBe(idle)
})

it('refreshes an off-minute meeting with the menu on the wall minute, never each second', async () => {
  const at = new Date(2026, 10, 9, 9).getTime()
  vi.setSystemTime(at)
  const d = actions()
  const review = { id: 'event', title: 'Review', start: at + 20_000, end: at + 80_000, attendees: [], url: 'https://example.com' }
  const tomorrow = new Date(2026, 10, 10, 11).getTime()
  d.events.mockResolvedValue([review, { ...review, id: 'event2', title: 'Sync', start: tomorrow, end: tomorrow + 60_000 }])
  const tray = createTray({ show: true, ...d })
  await tray.refreshCalendar()
  const icon = state.trays[0], text = () => icon.setTitle.mock.lastCall[0]
  expect(text()).toBe('Review · in 1 m')
  icon.setTitle.mockClear(); icon.setContextMenu.mockClear(); d.events.mockClear()
  await vi.advanceTimersByTimeAsync(59_999)
  expect(icon.setTitle).not.toHaveBeenCalled()
  expect(icon.setContextMenu).not.toHaveBeenCalled()
  expect(d.events).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(text()).toBe('Review · 1m left')
  expect(tray.items().slice(0, 2)).toEqual(['Join and record Review', 'Join Review'])
  await vi.advanceTimersByTimeAsync(60_000)
  expect(text()).toBe('Sync · Nov 10 11:00 AM')
  expect(tray.items().slice(0, 2)).toEqual(['Tue, Nov 10', '11:00 AM · Sync'])
})

it('changes from a date to a countdown at 24 hours on the shared minute tick', async () => {
  const at = new Date(2026, 10, 9, 9).getTime(), start = at + 86_400_000 + 15_000
  vi.setSystemTime(at)
  const d = actions()
  d.events.mockResolvedValue([{ id: 'review', title: 'Review', start, end: start + 60_000, attendees: [], url: 'https://example.com' }])
  const tray = createTray({ show: true, ...d })
  await tray.refreshCalendar()
  const text = () => state.trays[0].setTitle.mock.lastCall[0]
  expect(text()).toBe('Review · Nov 10 9:00 AM')
  await vi.advanceTimersByTimeAsync(59_999)
  expect(text()).toBe('Review · Nov 10 9:00 AM')
  await vi.advanceTimersByTimeAsync(1)
  expect(text()).toBe('Review · in 24 h')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(text()).toBe('Review · in 23 h 59 m')
})

it('uses the system region for a dated event and honors the Mac clock override', async () => {
  const at = new Date(2026, 10, 19, 10).getTime(), start = new Date(2026, 10, 20, 14, 30).getTime()
  vi.setSystemTime(at)
  const d = actions()
  d.events.mockResolvedValue([{ id: 'call', title: 'Sync', start, end: start + 60_000, attendees: [], url: 'https://example.com' }])
  const region = vi.mocked(app.getSystemLocale)
  region.mockReturnValue('en-GB')
  try {
    const tray = createTray({ show: true, ...d })
    await tray.refreshCalendar()
    const text = () => state.trays[0].setTitle.mock.lastCall[0]
    expect(text()).toBe('Sync · 20 Nov 14:30')
    if (process.platform === 'darwin') {
      vi.mocked(systemPreferences.getUserDefault).mockImplementation(key => key === 'AppleICUForce24HourTime')
      region.mockReturnValue('en-US')
      await tray.refreshCalendar()
      expect(text()).toBe('Sync · Nov 20 14:30')
    }
  } finally {
    region.mockReturnValue('en-US')
    vi.mocked(systemPreferences.getUserDefault).mockReset()
  }
})

it('keeps the recording warning available when the pill is hidden, through pause and until stop', () => {
  let pill = true
  const tray = createTray({ show: true, showNextMeeting: false, recordingIndicatorVisible: () => pill, ...actions() })
  state.meeting = { id: 'first', title: 'Review' }; state.change()
  const warning = 'Panda is falling behind. Some lines may be missing.'
  state.recording({ t: 'warn', code: 'falling-behind' })
  expect(tray.items()).not.toContain(warning)
  pill = false; tray.refresh()
  const menu = () => state.trays[0].setContextMenu.mock.lastCall[0] as { label: string; enabled: boolean }[]
  expect(menu()[1]).toMatchObject({ label: warning, enabled: false })
  for (const showNext of [true, false]) {
    tray.setShowNextMeeting(showNext)
    expect(tray.items()).toContain(warning)
    expect(state.trays[0].setTitle.mock.lastCall[0]).toBe('')
  }
  state.paused = true; state.recording({ t: 'paused' })
  expect(tray.items()).toContain(warning)
  state.paused = false; state.recording({ t: 'paused' })
  expect(tray.items()).toContain(warning)
  state.meeting = null; state.change()
  expect(tray.items()).not.toContain(warning)
  state.meeting = { id: 'first', title: 'Review' }; state.change()
  expect(tray.items()).not.toContain(warning)
  state.recording({ t: 'warn', code: 'falling-behind' })
  expect(menu()[1]).toMatchObject({ label: warning, enabled: false })
})

it.each(['darwin', 'win32', 'linux'])('%s hides names in the title or tooltip and in the idle, recording and paused menus, and brings them back', async os => {
  vi.setSystemTime(new Date(2026, 11, 11, 12))
  const d = actions(), at = Date.now()
  d.events.mockResolvedValue([{ id: 'review', title: 'Budget review', start: at + 30 * 60_000, end: at + 3_600_000, url: null, attendees: [{ name: 'Guest', email: null }] }])
  let hidden = true
  const tray = createTray({ show: true, os, ...d, namesHidden: () => hidden })
  await tray.refreshCalendar()
  const icon = state.trays[0]
  const text = () => icon[os === 'darwin' ? 'setTitle' : 'setToolTip'].mock.lastCall[0]
  const secret = () => { expect(JSON.stringify(icon.setContextMenu.mock.lastCall[0])).not.toMatch(/Budget review|Private planning|Guest/) }
  expect(text()).toBe('in 30 m')
  expect(tray.items()).toEqual(['New recording', 'Ask Panda', '', 'Open Panda', 'Settings…', '', 'Quit Panda']); secret()
  state.meeting = { id: 'm1', title: 'Private planning' }; tray.refresh()
  // the menu of an open menu bar icon is in a share like anything else
  expect(tray.items().slice(0, 5)).toEqual(['Recording · Meeting · 12:03', 'Pause recording', 'Stop recording', '', 'Ask Panda']); secret()
  expect(text()).toBe(os === 'darwin' ? '' : os === 'win32' ? '● 12:03' : 'Panda is recording')
  state.paused = true; state.recording({ t: 'paused' })
  expect(tray.items().slice(0, 5)).toEqual(['Paused · Meeting · 12:03', 'Resume recording', 'Stop recording', '', 'Ask Panda']); secret()
  expect(text()).toBe('Paused')
  hidden = false; tray.refresh()
  expect(tray.items()).toContain('Paused · Private planning · 12:03')
  expect(tray.items()).toEqual(expect.arrayContaining(['Upcoming in 30 m', expect.stringContaining(' · Budget review')]))
  expect(text()).toBe('Paused')
  state.meeting = null
  tray.refresh()
  expect(text()).toBe('Budget review · in 30 m')
  expect(tray.items().some(label => label.includes('Budget review'))).toBe(true)
  hidden = true; tray.refresh()
  expect(text()).toBe('in 30 m'); secret()
})

it.each(['darwin', 'linux', 'win32'])('%s: while recording, today’s agenda keeps details open and refreshes remaining time without rebuilding each second', async os => {
  const at = (h: number, m: number, s = 0) => new Date(2026, 11, 8, h, m, s).getTime()
  vi.setSystemTime(at(10, 5, 10))
  const d = actions()
  const people = [{ name: 'Ana', email: null }]
  const standup = { id: 'standup', title: 'Standup', start: at(10, 0), end: at(10, 15), attendees: people, url: 'https://example.com/standup' }
  const offsite = { id: 'offsite', title: 'Offsite', start: at(9, 0), end: at(17, 0), attendees: people, url: null }
  const planning = { id: 'planning', title: 'Launch planning', start: at(10, 30), end: at(11, 0), attendees: people, url: 'https://example.com/planning' }
  d.events.mockResolvedValue([standup, offsite, planning])
  const tray = createTray({ show: true, os, ...d })
  state.meeting = { id: 'm1', title: 'Standup', eventId: 'standup' }; state.change()
  await tray.refreshCalendar()
  const icon = state.trays[0]
  const menu = () => (icon.setContextMenu.mock.lastCall[0] as { type?: string; label?: string; enabled?: boolean }[]).map(i => i.type === 'separator' ? '—' : i.label)
  const next = () => (icon.setContextMenu.mock.lastCall[0] as { label?: string; enabled?: boolean; click?: () => void }[]).find(i => i.label?.endsWith(' · Launch planning'))!
  expect(menu()).toEqual(['Recording · Standup · 12:03', 'Pause recording', 'Stop recording', '—', 'Now', '10:00 AM · Standup · 10m left', 'Join meeting', 'Today', '9:00 AM · Offsite · 6h 55m left', '10:30 AM · Launch planning', '—', 'Ask Panda', '—', 'Open Panda', 'Settings…', '—', 'Quit Panda'])
  expect(next().enabled).toBe(true)
  next().click?.()
  expect(d.event).not.toHaveBeenCalled(); expect(d.newNote).not.toHaveBeenCalled()
  // the running clock rewrites no menu; the minute's calendar check does, as for the rest of the menu
  icon.setContextMenu.mockClear()
  await vi.advanceTimersByTimeAsync(49_000)
  expect(icon.setContextMenu).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1_000)
  expect(menu().slice(4, 10)).toEqual(['Now', '10:00 AM · Standup · 9m left', 'Join meeting', 'Today', '9:00 AM · Offsite · 6h 54m left', '10:30 AM · Launch planning'])
  expect(next().label).toBe('10:30 AM · Launch planning')
  // paused: still there
  state.paused = true; state.recording({ t: 'paused' })
  expect(menu().slice(0, 5)).toEqual(['Paused · Standup · 12:03', 'Resume recording', 'Stop recording', '—', 'Now'])
  expect(next().enabled).toBe(true)
  // later today, tomorrow, nothing
  d.events.mockResolvedValue([standup, { ...planning, start: at(13, 30), end: at(14, 0) }]); await tray.refreshCalendar()
  expect(next().label).toBe('1:30 PM · Launch planning')
  d.events.mockResolvedValue([standup, { ...planning, start: at(33, 30), end: at(34, 0) }]); await tray.refreshCalendar()
  expect(next().label).toBe('9:30 AM · Launch planning')
  expect(menu()).toContain('10:00 AM · Standup · 9m left')
  d.events.mockResolvedValue([standup, offsite]); await tray.refreshCalendar()
  expect(menu().slice(2, 4)).toEqual(['Stop recording', '—'])
  // the setting off: no next meeting while recording either
  d.events.mockResolvedValue([standup, planning]); await tray.refreshCalendar()
  expect(tray.items()).toContain('10:30 AM · Launch planning')
  tray.setShowNextMeeting(false)
  expect(tray.items().join(' ')).not.toContain('Launch planning')
})

it('joins without recording, copies the fresh link and opens calendar details while recording or paused', async () => {
  const at = new Date(2026, 11, 11, 12).getTime()
  vi.setSystemTime(at)
  const d = actions(), event = { id: 'event', title: 'Review', start: at, end: at + 60000, attendees: [], url: 'https://meet.google.com/old', calendarItemId: 'native' }
  d.events.mockResolvedValue([event])
  const tray = createTray({ show: true, ...d })
  await tray.refreshCalendar()
  const updated = { ...event, url: 'https://meet.google.com/new' }
  d.events.mockResolvedValue([updated])
  for (const paused of [false, true]) {
    state.meeting = { id: 'active', title: 'Notes' }; state.paused = paused; state.change()
    tray.click('join-only'); tray.click('copy-link'); tray.click('open-calendar'); tray.click('record'); tray.click('join')
    await vi.waitFor(() => expect(d.joinOnly).toHaveBeenLastCalledWith(updated))
    expect(d.copyLink).toHaveBeenLastCalledWith(updated.url)
    expect(d.openCalendar).toHaveBeenLastCalledWith(updated)
    expect(d.event).not.toHaveBeenCalled()
    expect(d.newNote).not.toHaveBeenCalled()
    expect(d.stop).not.toHaveBeenCalled()
  }
  d.events.mockResolvedValue([])
  tray.click('join-only'); tray.click('copy-link'); tray.click('open-calendar')
  await Promise.resolve()
  expect(d.joinOnly).toHaveBeenCalledTimes(2)
  expect(d.copyLink).toHaveBeenCalledTimes(2)
  expect(d.openCalendar).toHaveBeenCalledTimes(2)
})

it('keeps calendar colors on event rows and the mark beside the title across recording and empty states', async () => {
  const at = Date.now(), d = actions()
  const event = { id: 'call', title: 'Review', start: at, end: at + 3_600_000, url: 'https://us02.zoom.us/j/demo', attendees: [],
    calendar: { id: 'work', name: 'Work', source: 'Account' } }
  d.events.mockResolvedValue([event])
  d.calendars.mockResolvedValue([{ ...event.calendar, color: '#3157ab' }])
  const tray = createTray({ show: true, ...d }), icon = state.trays[0]
  await tray.refreshCalendar()
  const menu = () => icon.setContextMenu.mock.lastCall[0] as { label?: string; icon?: any; submenu?: unknown; click(): void }[]
  expect(menu().find(i => i.submenu)?.icon).toMatchObject({ colorBar: true })
  expect(basename(icon.setImage.mock.lastCall[0].path)).toBe('tray-titled.png')
  expect(icon.setImage.mock.lastCall[0].setTemplateImage).toHaveBeenCalledWith(true)
  expect(nativeImage.createFromBitmap).toHaveBeenCalled()
  icon.setImage.mockClear()
  d.calendars.mockResolvedValue([{ ...event.calendar, color: '#c75428' }])
  await tray.refreshCalendar()
  expect(icon.setImage).not.toHaveBeenCalled()
  await tray.refreshCalendar()
  expect(icon.setImage).not.toHaveBeenCalled()
  expect(menu().slice(0, 2).map(i => i.label)).toEqual(['Join and record Review', 'Join Review'])
  menu()[1].click()
  await vi.waitFor(() => expect(d.joinOnly).toHaveBeenCalledWith(event))
  expect(d.event).not.toHaveBeenCalled()
  menu()[0].click()
  await vi.waitFor(() => expect(d.event).toHaveBeenCalledWith(event, true))
  expect(d.joinOnly).toHaveBeenCalledTimes(1)
  state.meeting = { id: 'recording', title: 'Notes' }; state.change()
  expect(icon.setImage).not.toHaveBeenCalled()
  state.paused = true; state.recording({ t: 'paused' })
  expect(icon.setTitle).toHaveBeenLastCalledWith('Paused', { fontType: 'monospacedDigit' })
  state.meeting = null; state.paused = false; state.change()
  expect(icon.setImage).not.toHaveBeenCalled()
  tray.setShowNextMeeting(false)
  expect(basename(icon.setImage.mock.lastCall[0].path)).toBe('tray.png')
  tray.setShowNextMeeting(true)
  d.events.mockResolvedValue([]); await tray.refreshCalendar()
  expect(basename(icon.setImage.mock.lastCall[0].path)).toBe('tray.png')
})

type NativeItem = { label?: string; type?: string; checked?: boolean; accelerator?: string; toolTip?: string; submenu?: NativeItem[]; click?(): void }
const nativeMenu = () => state.trays.at(-1).setContextMenu.mock.lastCall[0] as NativeItem[]
it('a mode picked in the menu is changed after the click, not in the middle of it: Full stealth takes the icon with the open menu away', async () => {
  const { tray, guard } = hiding('soft', actions())
  guard.call(true); expect(tray.shown()).toBe(true)
  const icon = state.trays[0], modes = () => nativeMenu().find(i => i.label?.startsWith('Visibility: '))!.submenu!
  expect(modes().map(i => [i.type, i.checked])).toEqual([['radio', false], ['radio', true], ['radio', false], ['separator', undefined], [undefined, undefined]])
  expect(modes()[2].toolTip).toContain('Never in the Dock')
  modes()[2].click!(); expect(icon.destroy).not.toHaveBeenCalled(); expect(currentMode()).toBe('soft')
  await vi.advanceTimersByTimeAsync(1)
  expect(icon.destroy).toHaveBeenCalledOnce(); expect(tray.shown()).toBe(false); expect(currentMode()).toBe('stealth')
  // the way back is at once in the menu that tests read, and in the next icon
  tray.click('mode-off'); await vi.advanceTimersByTimeAsync(1)
  expect(state.trays).toHaveLength(2); expect(tray.items()).toContain("Visibility: Don’t hide"); expect(modes().map(i => i.checked).slice(0, 3)).toEqual([true, false, false])
})
it('Open Panda carries its shortcut while that works', () => {
  const { tray } = hiding('soft', actions()); expect(tray.accelerators()).toMatchObject({ 'Open Panda': 'O' }); expect(nativeMenu().find(i => i.label === 'Open Panda')!.accelerator).toBe('O')
  vi.mocked(globalShortcut.isRegistered).mockReturnValue(false); expect(tray.accelerators()).toHaveProperty('Open Panda'); tray.refresh(); expect(tray.accelerators()).not.toHaveProperty('Open Panda')
})
it('the settings of the modes and the updates have an item of their own each, where there is somewhere to go', () => {
  const visibilitySettings = vi.fn(), updates = vi.fn(), mode = vi.fn(() => 'soft' as Mode)
  const tray = createTray({ show: true, os: 'win32', ...actions(), mode, setMode: vi.fn(), visibilitySettings, updates })
  tray.click('visibility-settings'); expect(visibilitySettings).toHaveBeenCalledOnce()
  nativeMenu().find(i => i.label === 'Check for updates…')!.click!(); expect(updates).toHaveBeenCalledOnce()
  // no way to change it, nothing to show
  expect(createTray({ show: true, ...actions(), mode }).items().join()).not.toContain('Visibility')
})
