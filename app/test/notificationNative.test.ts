import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'

const source = readFileSync(new URL('../scripts/native.mjs', import.meta.url), 'utf8')
const steps = source.slice(source.indexOf('if (process.platform !=='))

function build(platform: string, status: number | null) {
  const exits: number[] = []
  const spawnSync = vi.fn().mockReturnValueOnce({ status }).mockReturnValue({ status: 0 })
  const clearStrays = vi.fn(() => { expect(spawnSync).not.toHaveBeenCalled(); return [] })
  const exit = (code: number) => { exits.push(code); throw Error('exit') }
  try {
    runInNewContext(steps, { console: { log: vi.fn() }, join, here: '/build/scripts', clearStrays, MAC_HELPERS: ['helper'], spawnSync, process: { platform, execPath: 'node', exit } })
  } catch (e) { if (!exits.length) throw e }
  return { exits, spawnSync, clearStrays }
}

it.each([0, 1, null])('clears the folder, builds the notification bridge before helpers and propagates status %s', status => {
  const { exits, spawnSync, clearStrays } = build('darwin', status)
  expect(clearStrays.mock.calls).toEqual([[join('/build/scripts', '..', 'resources', 'bin'), ['helper']]])
  expect(spawnSync.mock.calls[0].slice(0, 2)).toEqual(['node', [join('/build/scripts', 'notification-native.mjs')]])
  expect(spawnSync.mock.calls.slice(1).map(c => c.slice(0, 2))).toEqual(status === 0 ? [['sh', [join('/build/scripts', 'native.sh')]]] : [])
  expect(exits).toEqual(status === 0 ? [] : [status ?? 1])
})

it.each([0, 1, null])('on Windows leaves it all to native-win.mjs, and passes on how that ended: %s', status => {
  const spawnSync = vi.fn(() => ({ status })), exits: number[] = []
  const windows = source.slice(source.indexOf("if (process.platform === 'win32')"), source.indexOf('if (process.platform !=='))
  runInNewContext(windows, { join, here: '/build/scripts', spawnSync, process: { platform: 'win32', execPath: 'node', argv: ['node', 'native.mjs', '--cpu-only'], exit: (code: number) => exits.push(code) } })
  expect(spawnSync.mock.calls).toEqual([['node', [join('/build/scripts', 'native-win.mjs'), '--cpu-only'], { stdio: 'inherit' }]])
  expect(exits).toEqual([status ?? 1])
})

it('builds nothing where there are no helpers for', () => {
  const { exits, spawnSync, clearStrays } = build('linux', 0)
  expect(exits).toEqual([0])
  expect(spawnSync).not.toHaveBeenCalled()
  expect(clearStrays).not.toHaveBeenCalled()
})
