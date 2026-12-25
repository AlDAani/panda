import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const spawned = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', async (real) => ({ ...await real<typeof import('node:child_process')>(), spawn: spawned }))
vi.mock('electron', () => ({ ipcMain: { handle() {} }, app: { getPath: () => '/tmp' }, BrowserWindow: class {}, screen: {}, nativeTheme: {} }))
vi.mock('../src/main/windows', () => ({ discreet: () => true, stealthy: () => true, hiddenWhenSharing: () => true }))
vi.mock('../src/main/paths', () => ({ isFake: () => false, isPreview: () => false, userDataDir: () => '/tmp' }))
vi.mock('../src/main/calendar', () => ({ helperPath: () => 'helper' }))

let dir: string, child: EventEmitter
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'panda-signals-')); writeFileSync(join(dir, 's.json'), '{}'); vi.resetModules(); spawned.mockReset(); spawned.mockImplementation(() => (child = new EventEmitter())); vi.spyOn(console, 'info').mockImplementation(() => {}) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks() })
const failed = async (os: string) => { const s = await import('../src/main/signals'); s.hookSignals(join(dir, 's.json'), os); s.signalFailed(); await new Promise((r) => setTimeout(r)) }

it.each(['darwin', 'win32'])('the helper plays the signals on %s, with no console window', async (os) => {
  await failed(os)
  expect(spawned).toHaveBeenCalledExactlyOnceWith('helper', ['dictation-sound', 'rec-trouble'], { stdio: 'ignore', timeout: 5000, windowsHide: true })
})
it('Linux has no helper that plays them', async () => { await failed('linux'); expect(spawned).not.toHaveBeenCalled() })
it('Windows: a signal that was not played is a line in the log', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  await failed('win32'); child.emit('close', 1); expect(warn).toHaveBeenCalledWith('PANDA', 'the signal trouble was not played (1)')
  warn.mockClear(); spawned.mockClear(); vi.resetModules(); await failed('win32'); child.emit('close', 0); expect(warn).not.toHaveBeenCalled()
})
