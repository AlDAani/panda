import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'

/** what the system has of a notification: Electron's object goes when nothing in the app holds on to it, and its click with it */
const toasts = vi.hoisted(() => [] as WeakRef<{ say(event: string): void }>[])
vi.mock('electron', () => {
  class Notification {
    static isSupported = () => true
    private on_ = new Map<string, () => void>()
    on(event: string, fn: () => void) { this.on_.set(event, fn) }
    say(event: string) { this.on_.get(event)?.() }
    show() { toasts.push(new WeakRef(this)) }
  }
  return { app: { getPath: () => tmpdir(), on() {} }, Notification, BrowserWindow: { getAllWindows: () => [] }, ipcMain: { handle() {} }, nativeTheme: {}, screen: {} }
})
vi.mock('../src/main/windows', () => ({ discreet: () => true, hiddenWhenSharing: () => false, stealthy: () => false }))
import { hookNotices, modeSaved, tellAfter, tellUnsavedMode } from '../src/main/discreet'

setFlagsFromString('--expose-gc')
const collect = async () => { for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r)); (runInNewContext('gc') as () => void)() } }

it('a notice opens its meeting from Windows’ list too, where it goes with a "close"; on a Mac a closed one is let go of', async () => {
  for (const name of ['PANDA_FAKE', 'PANDA_BACKGROUND']) vi.stubEnv(name, undefined)
  vi.spyOn(console, 'info').mockImplementation(() => {})
  const dir = mkdtempSync(join(tmpdir(), 'panda-notice-')), opened: string[] = []
  for (const os of ['win32', 'darwin']) {
    vi.useFakeTimers({ toFake: ['setTimeout'] }); hookNotices(dir, (to) => opened.push(`${os} ${to}`), os); vi.advanceTimersByTime(15_000); vi.useRealTimers()
    toasts.length = 0; for (let i = 0; i < 25; i++) tellAfter({ title: 'A side is missing', body: '', meetingId: String(i) })
    expect(toasts).toHaveLength(25); await collect()
    for (const toast of toasts) toast.deref()?.say('close')
    await collect()
    // the last twenty are enough
    expect(toasts.filter((toast) => toast.deref())).toHaveLength(os === 'win32' ? 20 : 0)
    toasts[24].deref()?.say('click')
  }
  // one of the update or of a shortcut leads to where something can be done about it, and one of neither nowhere
  toasts.length = 0; tellAfter({ title: 'Panda 9.0.0 is available', body: '', to: 'updates' }); tellAfter({ title: 'A call was not recorded', body: '' }); for (const toast of toasts) toast.deref()?.say('click')
  expect(opened).toEqual(['win32 /note/24', 'darwin updates']); rmSync(dir, { recursive: true }); vi.unstubAllEnvs()
})
it('a mode that was not saved is told of once, and not at all when it was saved in the end', () => {
  for (const name of ['PANDA_FAKE', 'PANDA_BACKGROUND']) vi.stubEnv(name, undefined)
  vi.spyOn(console, 'info').mockImplementation(() => {})
  const dir = mkdtempSync(join(tmpdir(), 'panda-notice-'))
  for (const saved of [false, true]) {
    // the first fifteen seconds count as a call
    vi.useFakeTimers({ toFake: ['setTimeout'] }); toasts.length = 0; hookNotices(dir, () => {}, 'darwin')
    for (let i = 0; i < 3; i++) tellUnsavedMode()
    if (saved) modeSaved()
    vi.advanceTimersByTime(15_000); vi.useRealTimers(); expect(toasts).toHaveLength(saved ? 0 : 1)
  }
  rmSync(dir, { recursive: true }); vi.unstubAllEnvs()
})
