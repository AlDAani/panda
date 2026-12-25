import { beforeEach, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({ mode: 'off', hidden: false, auto: false, active: null as null | { id: string }, sounds: 0, wins: 0, sent: [] as any[], ipc: new Map<string, any>() }))
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' }, nativeTheme: { on() {}, removeListener() {} }, screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1000, height: 800 } }) },
  ipcMain: { handle: (n: string, f: any) => s.ipc.set(n, f) }, BrowserWindow: class {}, Notification: { isSupported: () => false },
}))
vi.mock('../src/main/windows', () => ({
  discreet: () => s.mode !== 'off', stealthy: () => s.mode === 'stealth', hiddenWhenSharing: () => s.mode !== 'off' && s.hidden,
  newWindow: () => { s.wins++; return { webContents: { send() {} }, on() {}, once() {}, isDestroyed: () => false, destroy() {}, setBackgroundColor() {}, setAlwaysOnTop() {}, setVisibleOnAllWorkspaces() {}, setHiddenInMissionControl() {}, loadFile: async () => {}, setBounds() {} } },
}))
vi.mock('../src/main/signals', () => ({ signalCall: () => { s.sounds++ }, signalOn: () => { s.sounds += 100 }, signalFailed() {} }))
vi.mock('../src/main/visibilityHost', () => ({ autoRecord: () => s.auto, recordByItself: (p: any, f: (p: any) => void) => { f(p); return true } }))
vi.mock('../src/main/meeting', () => ({ activeMeeting: () => s.active, onMeetingStop() {} }))
import { createPrompts } from '../src/main/prompts'
import { autoGate } from '../src/main/auto'

const took: any[] = []
const make = () => createPrompts({ windowVisible: () => false, takeNotes: (p) => took.push(p), stop() {}, dismissed() {}, keepGoing() {}, dismissStop() {}, open() {} })
const call = { key: 'app:zoom', app: 'Zoom', title: 'Budget review', event: null } as any
const view = () => s.ipc.get('prompt:state')()
beforeEach(() => { Object.assign(s, { mode: 'off', hidden: true, auto: false, active: null, sounds: 0, wins: 0 }); took.length = 0; autoGate.look(Date.now(), new Set()) })

it('stealth: a sound and no card', () => { s.mode = 'stealth'; make().offer(call); expect([s.sounds, s.wins, view()]).toEqual([1, 0, null]) })
it('soft: a sound and a card without the title', () => { s.mode = 'soft'; make().offer(call); expect([s.sounds, s.wins]).toEqual([1, 1]); expect(view()).toMatchObject({ kind: 'start', app: 'Zoom', title: '' }) })
it('off: a card with the title, and no sound', () => { make().offer(call); expect([s.sounds, s.wins]).toEqual([0, 1]); expect(view()).toMatchObject({ title: 'Budget review' }) })
it('the question whether to stop: heard in stealth, seen without the title in soft', () => {
  const m = { id: 'm', title: 'Budget review' } as any
  s.mode = 'stealth'; make().askStop(m); expect([s.sounds, s.wins]).toEqual([100, 0])
  s.mode = 'soft'; make().askStop(m); expect(view()).toMatchObject({ kind: 'stop', title: '' })
})
it.each(['stealth', 'soft', 'off'])('recorded without asking in %s: the meeting keeps its title, and nothing shows', (mode) => {
  s.mode = mode; s.auto = true; make().offer(call); expect(took).toEqual([call]); expect(s.wins).toBe(0)
})
it('a voice message is not recorded', () => { s.auto = true; make().offer({ ...call, app: 'Telegram' }); expect(took).toEqual([]) })
