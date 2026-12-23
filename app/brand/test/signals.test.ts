import { beforeEach, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ ipcMain: { handle() {} }, app: { getPath: () => '/tmp' }, BrowserWindow: class {}, screen: {}, nativeTheme: {} }))
import { createSignals } from '../signals'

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
it('every recording starts clean', () => {
  const s = make(); s.started('m'); s.event({ t: 'gave-up' }); s.stopped(); s.started('m'); both(s); s.stopped()
  expect(log).toEqual(['trouble', 'start', 'stop'])
})
it('one side missing is trouble, and the last sound of the recording before says nothing', () => {
  const s = make(); s.started('new'); both(s, 'old'); s.heard('new', 'them'); expect(log).toEqual([])
  due?.(); expect(log).toEqual(['trouble'])
  s.heard('new', 'me'); expect(log).toEqual(['trouble', 'start'])
})
it('a mic switched off is no trouble', () => {
  const s = make(); s.started('m'); s.event({ t: 'mic-state', meetingId: 'm', state: 'restoring-off' }); s.heard('m', 'them')
  expect(log).toEqual(['start'])
})
