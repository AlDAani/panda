import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shell } from 'electron'
import { hookCompanion } from '../src/main/companion/ipc'
import type { CompanionStatus } from '../src/shared/companion'

const handlers = new Map<string, (...args: unknown[]) => unknown>()
vi.mock('electron', () => ({
  shell: { openExternal: vi.fn(async () => {}) },
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler) },
}))

const idle: CompanionStatus = { paired: null, pairing: null, pairingClosed: null, error: null, connected: false, syncing: false, on: true, waits: false }

function fake() {
  let status = idle
  return {
    set: (s: CompanionStatus) => { status = s },
    c: {
      status: () => status,
      set: vi.fn(async (on: boolean) => { status = { ...status, on } }),
      startPairing: vi.fn(async () => {}),
      cancelPairing: vi.fn(async () => {}),
      unpair: vi.fn(async () => {}),
    },
  }
}

const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args)

beforeEach(() => { handlers.clear(); vi.clearAllMocks() })
afterEach(() => vi.unstubAllGlobals())

describe('companion IPC', () => {
  it('opens only the fixed privacy pane on macOS, ignoring renderer-supplied URLs', async () => {
    vi.stubGlobal('process', { ...process, platform: 'darwin' })
    hookCompanion(fake().c)
    await handlers.get('companion:open-network-settings')!({}, 'https://example.invalid', 'file:///tmp/example')
    expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith('x-apple.systempreferences:com.apple.preference.security')
    vi.stubGlobal('process', { ...process, platform: 'win32' })
    await call('companion:open-network-settings')
    expect(shell.openExternal).toHaveBeenCalledOnce()
  })

  it('switches the connection and answers the status; anything but on or off changes nothing', async () => {
    const f = fake()
    hookCompanion(f.c)
    expect(await call('companion:status')).toEqual(idle)
    expect(await call('companion:set', false)).toEqual({ ...idle, on: false })
    expect(await call('companion:set', 'yes')).toEqual({ ...idle, on: false })
    expect(f.c.set).toHaveBeenCalledExactlyOnceWith(false)
    // not saved: the window has to hear of it, and offers to try again
    f.c.set.mockRejectedValueOnce(new Error('settings'))
    await expect(call('companion:set', true)).rejects.toThrow('settings')
  })

  it('starts pairing and says when it could not, with the status explaining why', async () => {
    const f = fake()
    hookCompanion(f.c)
    expect(await call('companion:start-pairing')).toEqual({ ok: true, status: idle })
    f.c.startPairing.mockImplementationOnce(async () => { f.set({ ...idle, error: 'listen' }); throw new Error('listen') })
    expect(await call('companion:start-pairing')).toEqual({ ok: false, status: { ...idle, error: 'listen' } })
  })

  it('cancels and unpairs, answering the new status', async () => {
    const f = fake()
    hookCompanion(f.c)
    expect(await call('companion:cancel-pairing')).toEqual(idle)
    expect(f.c.cancelPairing).toHaveBeenCalledOnce()
    expect(await call('companion:unpair')).toEqual(idle)
    expect(f.c.unpair).toHaveBeenCalledOnce()
    // a failure answers the status as it is, rather than an error the window can't place
    f.c.unpair.mockRejectedValueOnce(new Error('disk'))
    expect(await call('companion:unpair')).toEqual(idle)
    f.c.cancelPairing.mockRejectedValueOnce(new Error('disk'))
    expect(await call('companion:cancel-pairing')).toEqual(idle)
  })
})
