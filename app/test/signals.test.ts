import { beforeEach, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ ipcMain: { handle() {} }, app: { getPath: () => '/tmp' }, BrowserWindow: class {}, screen: {}, nativeTheme: {} }))
const spawned = vi.hoisted(() => [] as string[][])
const meeting = vi.hoisted(() => ({ start: [] as ((m: unknown) => void)[], stop: [] as (() => void)[] }))
const capture = vi.hoisted(() => [] as ((...a: any[]) => void)[])
// each plays for no time at all; no sound is ever made here
vi.mock('../src/main/childProcess', () => ({ spawn: (_program: string, args: string[]) => { spawned.push(args); const child = { on: (name: string, f: () => void) => { if (name === 'close') queueMicrotask(f); return child } }; return child } }))
vi.mock('../src/main/meeting', () => ({ activeMeeting: () => undefined, onMeetingStart: (f: () => void) => meeting.start.push(f), onMeetingStop: (f: () => void) => meeting.stop.push(f), onMeetingChange() {} }))
vi.mock('../src/main/capture', () => ({ onCaptureStart: (f: () => void) => capture.push(f), onRecordingEvent() {} }))
vi.mock('../src/main/paths', async real => ({ ...await real<object>(), isFake: () => false }))
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSignals, hookSignals, signalAgain, signalFailed } from '../src/main/signals'
import { setLevel } from '../src/main/windows'

let log: string[], due: (() => void) | undefined
const make = () => createSignals({ play: (c) => log.push(c), setTimer: (fn) => { due = fn; return fn }, clearTimer: (t) => { if (t === due) due = undefined } })
beforeEach(() => { log = []; due = undefined })

const both = (s: ReturnType<typeof make>, id = 'm') => { s.heard(id, 'me'); s.heard(id, 'them') }
it('says start only when both sides come in, and stop once', () => {
  const s = make(); s.started('m')
  s.event({ t: 'level' }); s.heard('m', 'them'); expect(log).toEqual([])
  s.heard('m', 'me'); both(s); s.stopped()
  expect(log).toEqual(['start', 'stop'])
  expect(due).toBeUndefined()
})
it('says trouble when nothing comes in', () => { const s = make(); s.started('m'); due?.(); expect(log).toEqual(['trouble']) })
it('a missing side is said once, and a broken recording gets no calm stop', () => {
  const s = make(); s.started('m'); both(s)
  s.event({ t: 'warn', code: 'no-mic' }); s.event({ t: 'warn', code: 'no-mic' }); s.event({ t: 'gave-up' }); s.stopped()
  expect(log).toEqual(['start', 'trouble', 'trouble'])
})
it('a mic that is lost is trouble, each time it is lost, and one that comes late still says start', () => {
  const s = make(); s.started('m'); s.heard('m', 'them')
  const warn = (code: string) => s.event({ t: 'warn', code })
  warn('mic-lost'); warn('no-mic'); expect(log).toEqual(['trouble']); expect(s.pending()).toBe(false)
  warn('mic-back'); s.heard('m', 'me'); expect(log).toEqual(['trouble', 'start'])
  warn('mic-back'); warn('mic-lost'); s.stopped(); expect(log).toEqual(['trouble', 'start', 'trouble', 'stop'])
})
it('every recording starts clean', () => {
  const s = make(); s.started('m'); s.event({ t: 'gave-up' }); s.stopped(); s.started('m'); both(s); s.stopped()
  expect(log).toEqual(['trouble', 'start', 'stop'])
})
it('one side missing is trouble, and the last sound of the recording before says nothing', () => {
  const s = make(); s.started('new'); both(s, 'old'); s.heard('new', 'them'); expect(log).toEqual([])
  due?.(); expect(log).toEqual(['trouble'])
  s.heard('new', 'me'); expect(log).toEqual(['trouble', 'start'])
})
it('the switch silences the sounds, but in Full stealth not the two that are the only word of a call that is being lost; without hiding there are none', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'panda-signals-')), file = join(dir, 'settings.json')
  const played = async (mode: 'off' | 'soft' | 'stealth', sounds?: boolean, os = 'darwin') => {
    writeFileSync(file, JSON.stringify({ recordingSounds: sounds })); setLevel(mode, false); spawned.length = 0; meeting.start.length = 0; meeting.stop.length = 0; capture.length = 0
    hookSignals(file, os)
    // a recording that is heard and ends, one that can not start, and a call that nobody records
    for (const f of meeting.start) f({ id: 'm' })
    for (const f of capture) f({ on: (_: string, pcm: (...a: unknown[]) => void) => { pcm('me', 0, [1]); pcm('them', 0, [1]) } }, 'm')
    for (const f of meeting.stop) f()
    signalFailed(); signalAgain()
    await new Promise(r => setTimeout(r, 20))
    return spawned.map(args => args[1])
  }
  try {
    const all = ['rec-start', 'rec-stop', 'rec-trouble', 'rec-call']
    for (const on of [undefined, true]) { expect(await played('soft', on)).toEqual(all); expect(await played('stealth', on)).toEqual(all) }
    expect(await played('soft', false)).toEqual([]); expect(await played('stealth', false)).toEqual(['rec-trouble', 'rec-call'])
    for (const on of [undefined, false]) expect(await played('off', on)).toEqual([])
    // no helper there that plays them
    expect(await played('soft', true, 'linux')).toEqual([])
  } finally { setLevel('off', false); rmSync(dir, { recursive: true, force: true }) }
})
it('a mic switched off is no trouble', () => {
  const s = make(); s.started('m'); s.event({ t: 'mic-state', meetingId: 'm', state: 'restoring-off' }); s.heard('m', 'them')
  expect(log).toEqual(['start'])
})
