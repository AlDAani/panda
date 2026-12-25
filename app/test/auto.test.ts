import { beforeEach, expect, it, vi } from 'vitest'
import type { Meeting } from '../src/main/store'

const s = vi.hoisted(() => ({ auto: true, active: null as any, fails: false, starts: [] as Array<{ at: number; app: string | null }>, clock: 0, stops: [] as Array<(m: any) => void>, ipc: new Map<string, any>() }))
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' }, nativeTheme: { on() {}, removeListener() {} }, screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1000, height: 800 } }) },
  ipcMain: { handle: (n: string, f: any) => s.ipc.set(n, f) }, BrowserWindow: class {}, Notification: { isSupported: () => false },
}))
vi.mock('../src/main/windows', () => ({
  discreet: () => false, stealthy: () => false, hiddenWhenSharing: () => false, quietRules: () => false, quietFor: (ms: number) => ms,
  newWindow: () => ({ webContents: { send() {} }, on() {}, once() {}, isDestroyed: () => false, destroy() {}, setBackgroundColor() {}, setAlwaysOnTop() {}, setVisibleOnAllWorkspaces() {}, setHiddenInMissionControl() {}, loadFile: async () => {}, setBounds() {} }),
}))
vi.mock('../src/main/signals', () => ({ signalCall() {}, signalOn() {} }))
vi.mock('../src/main/meeting', () => ({ activeMeeting: () => s.active, onMeetingStop: (f: any) => s.stops.push(f) }))
vi.mock('../src/main/visibilityHost', () => ({ autoRecord: () => s.auto, recordByItself: (p: any, f: (p: any) => void) => { if (!s.fails) f(p); return !!s.active } }))
import { Watcher } from '../src/main/watch'
import { createPrompts } from '../src/main/prompts'
import { autoGate } from '../src/main/auto'
import { tellMode } from '../src/shared/visibility'

const apps = { zoom: { bundleId: 'us.zoom.xos', name: 'zoom.us' }, telegram: { bundleId: 'ru.keepcoder.Telegram', name: 'Telegram' }, discord: { bundleId: 'com.hnc.Discord', name: 'Discord' } }
type App = keyof typeof apps
let w: Watcher, prompts: ReturnType<typeof createPrompts>, n = 0, events: any[]
const begin = (app: string | null) => { s.active = { id: `m${++n}`, title: '', app, state: 'recording' } as Meeting; s.starts.push({ at: s.clock, app }); prompts.hide(); w.cleared() }
/** the same order as in the app: the recording is off, then everybody hears of it */
const stop = () => { const m = s.active; s.active = null; autoGate.stopped(); for (const f of s.stops) f(m); w.cleared() }
const view = () => s.ipc.get('prompt:state')()
async function pass(seconds: number, ...on: App[]) { for (let i = 0; i < seconds; i += 3) { s.clock += 3000; reading = { micApps: on.map((a) => apps[a]), events }; await w.tick() } }
let reading: any, gone = false, paused = false
beforeEach(async () => {
  Object.assign(s, { auto: true, active: null, fails: false, starts: [], clock: s.clock + 100_000_000, stops: [] }); events = []; gone = paused = false
  w = new Watcher({
    read: async () => reading, now: () => s.clock, active: () => s.active, bindApp: (_i, app) => (s.active = { ...s.active, app }), offer: (p) => prompts.offer(p), askStop() {}, hide: () => prompts.hide(),
    silentMs: () => (gone ? 600_000 : 0), paused: () => paused, autoStop: () => stop(), autoStopOn: () => true,
  })
  prompts = createPrompts({ windowVisible: () => false, takeNotes: (p) => begin(p.app), stop() {}, dismissed: (k) => w.dismiss(k), keepGoing() {}, dismissStop() {}, open() {} })
  await pass(300)
})

it('a call is recorded as it starts, and the next one too', async () => {
  await pass(6, 'zoom'); expect(s.starts).toHaveLength(1); await pass(60, 'zoom'); stop(); await pass(150); await pass(6, 'zoom'); expect(s.starts).toHaveLength(2)
})
it.each([['a mute', 3], ['a longer silence', 90]])('stopped by hand, the call is not recorded again after %s; it is offered', async (_n, off) => {
  await pass(60, 'zoom'); stop(); await pass(60, 'zoom'); await pass(off); await pass(600, 'zoom'); expect(s.starts).toHaveLength(1); expect(view()?.kind).toBe('start')
})
it('stopped at once, before anybody looked, it stays off', async () => { await pass(3, 'zoom'); stop(); await pass(300, 'zoom'); expect(s.starts).toHaveLength(1) })
it('stopped by hand, it does not start again when the calendar event changes', async () => {
  const event = { id: 'e', title: 'T', start: s.clock, end: s.clock + 3_600_000, attendees: [], url: 'https://zoom.us/j/1' }; events = [event]
  await pass(60, 'zoom'); stop(); await pass(1200, 'zoom'); expect(s.starts).toHaveLength(1)
})
it('nor does a voice message elsewhere start it again', async () => { await pass(60, 'zoom'); stop(); await pass(90, 'zoom', 'telegram'); expect(s.starts).toHaveLength(1) })
it('when the call itself ended the recording, a call after it is recorded', async () => { await pass(60, 'zoom'); autoGate.callEnded(); stop(); await pass(30); await pass(6, 'zoom'); expect(s.starts).toHaveLength(2) })
it('paused by hand, the call that comes back is only offered', async () => { await pass(60, 'zoom'); autoGate.callEnded(); stop(); autoGate.block(); await pass(30, 'zoom'); expect(s.starts).toHaveLength(1) })
it('a messenger is recorded after an unbroken minute', async () => { await pass(57, 'telegram'); expect(s.starts).toEqual([]); await pass(12, 'telegram'); expect(s.starts).toHaveLength(1) })
it('voice messages are not recorded, not even many of them, or right after a call', async () => {
  for (let i = 0; i < 12; i++) { await pass(12, 'telegram'); await pass(18) } expect(s.starts).toEqual([])
  await pass(300); await pass(60, 'zoom'); autoGate.callEnded(); stop(); await pass(18); await pass(30, 'telegram'); expect(s.starts).toHaveLength(1)
})
it('what was waiting for its minute is called off with the setting, with reminders, and by a recording', async () => {
  await pass(30, 'telegram'); s.auto = false; autoGate.cancel(); tellMode(); await pass(90, 'telegram'); expect(s.starts).toEqual([]); expect(view()?.kind).toBe('start')
  prompts.hide(); s.auto = true; await pass(300); await pass(30, 'telegram'); w.setDetectionEnabled(false); await pass(90, 'telegram'); expect(s.starts).toEqual([]); w.setDetectionEnabled(true)
  await pass(300); await pass(30, 'telegram'); begin(null); stop(); await pass(120, 'telegram'); expect(s.starts).toHaveLength(1)
})
it('a recording that cannot start is offered once, not tried again and again', async () => {
  s.fails = true; await pass(60, 'zoom'); expect(s.starts).toEqual([]); expect(view()?.kind).toBe('start')
})
it('a recorder that keeps breaking does not make a note every few seconds', async () => { await pass(3, 'zoom'); for (let i = 0; i < 20; i++) { if (s.active) stop(); await pass(6, 'zoom') } expect(s.starts).toHaveLength(1) })
it('the card that nobody answered is offered again by another mode; one closed by hand is not', async () => {
  s.auto = false; const act = s.ipc.get('prompt:act')
  await pass(6, 'zoom'); act(null, 'timeout'); expect(view()).toBeNull(); await pass(30, 'zoom'); expect(view()).toBeNull()
  tellMode(); await pass(3, 'zoom'); expect(view()?.kind).toBe('start'); act(null, 'close'); tellMode(); await pass(30, 'zoom'); expect(view()).toBeNull()
})
it('paused by hand and hung up, the call joined again is only offered', async () => {
  await pass(60, 'zoom'); paused = gone = true; await pass(60); expect(s.active).toBeNull(); paused = gone = false
  await pass(60, 'zoom'); expect(s.starts).toHaveLength(1); expect(view()?.kind).toBe('start')
})
it('hung up without a pause, the call joined again is recorded', async () => { await pass(60, 'zoom'); gone = true; await pass(60); expect(s.active).toBeNull(); gone = false; await pass(9, 'zoom'); expect(s.starts).toHaveLength(2) })
it('reminders switched off and on do not start what was stopped by hand', async () => {
  await pass(60, 'zoom'); stop(); w.setDetectionEnabled(false); await pass(300, 'zoom'); w.setDetectionEnabled(true); await pass(60, 'zoom'); expect(s.starts).toHaveLength(1); expect(view()?.kind).toBe('start')
})
it('quick voice messages do not add up to a call', async () => { for (let i = 0; i < 20; i++) { await pass(9, 'telegram'); await pass(6) } expect(s.starts).toEqual([]) })
it('a call that is on when the app opens is only offered', async () => {
  const { createAutoGate } = await import('../src/main/auto'), gate = createAutoGate()
  expect(gate.may('Zoom')).toBe('no'); gate.look(1000, new Set(['Zoom'])); expect(gate.may('Zoom')).toBe('no'); gate.look(200_000, new Set()); gate.look(203_000, new Set(['Zoom'])); expect(gate.may('Zoom')).toBe('now')
})
it('an old card that nobody answered does not bring back a call declined since', async () => {
  s.auto = false; const act = s.ipc.get('prompt:act')
  await pass(6, 'zoom'); act(null, 'timeout'); tellMode(); await pass(6, 'zoom'); begin('Zoom'); await pass(6, 'zoom'); stop(); await pass(3, 'zoom'); tellMode(); await pass(30, 'zoom'); expect(view()).toBeNull()
})
