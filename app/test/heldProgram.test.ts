import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** A program Windows will not start: Node throws that at whoever starts it, and only for a missing one it is an event. */
const start = vi.hoisted(() => ({ spawn: vi.fn(), execFile: vi.fn() }))
vi.mock('node:child_process', async (real) => ({ ...await real<typeof import('node:child_process')>(), ...start }))
vi.mock('electron', () => ({ ipcMain: { handle() {} }, app: { getPath: () => '/tmp', on() {} }, BrowserWindow: class {}, screen: {}, nativeTheme: {} }))
vi.mock('../src/main/windows', () => ({ discreet: () => true, stealthy: () => true, hiddenWhenSharing: () => true }))
vi.mock('../src/main/paths', () => ({ isFake: () => false, isPreview: () => false, userDataDir: () => '/tmp' }))
vi.mock('../src/main/calendar', () => ({ helperPath: () => 'helper' }))
import { execFile, spawn } from '../src/main/childProcess'
import { hookCapture, onRecordingEvent, recordingFinished } from '../src/main/capture'
import { hookSignals, signalFailed } from '../src/main/signals'

const held = () => { throw Object.assign(new Error('spawn EBUSY'), { code: 'EBUSY' }) }
const running = () => Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), pid: 1, exitCode: null, kill: () => true })
let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'panda-held-program-')); for (const name of ['info', 'warn', 'error'] as const) vi.spyOn(console, name).mockImplementation(() => {}); start.spawn.mockReset(); start.execFile.mockReset() })
afterEach(() => { vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }) })

it('is a failure like that of a program that is not there: no pid, empty pipes, an error, the end', async () => {
  start.spawn.mockImplementation(held)
  const child = spawn('x', [], { stdio: ['pipe', 'pipe', 'ignore'] }), said: string[] = []
  child.on('error', (e) => said.push((e as NodeJS.ErrnoException).code!)); child.on('close', () => said.push('close'))
  expect(child.pid).toBeUndefined(); expect(child.kill()).toBe(false); expect(child.stderr).toBeNull(); expect(said).toEqual([])
  child.stdin!.end('words'); let heard = 0; for await (const d of child.stdout!) heard += d.length
  await vi.waitFor(() => expect(said).toEqual(['EBUSY', 'close'])); expect(heard).toBe(0)
  start.execFile.mockImplementation(held)
  expect(await new Promise((r) => execFile('x', [], {}, (e) => r(e?.code)))).toBe('EBUSY')
})

it.each([[1, 2, ['hiccup']], [Infinity, 3, ['hiccup', 'hiccup', 'gave-up']]])('the recorder, held %d times: it is started again, or the person is told', async (times, starts, says) => {
  let left = times, child = running(); start.spawn.mockImplementation(() => (left-- > 0 ? held() : (child = running())))
  const told: string[] = [], off = onRecordingEvent((e) => told.push(e.t))
  let begin!: (m: { id: string }) => void, end!: (m: { id: string }) => void; const stopped: string[] = []
  hookCapture({ dirOf: (id) => join(dir, id), onStart: (fn) => { begin = fn }, onStop: (fn) => { end = fn }, stopMeeting: (id) => { stopped.push(id) }, join: async () => {} })
  begin({ id: 'm' })
  await vi.waitFor(() => expect(told).toEqual(says)); expect(start.spawn).toHaveBeenCalledTimes(starts); expect(stopped).toEqual(times === 1 ? [] : ['m'])
  end({ id: 'm' }); child.emit('exit', 0, null); await recordingFinished('m'); off()
})

it('a signal that can’t be played does not silence the ones after it', async () => {
  start.spawn.mockImplementationOnce(held).mockImplementation(() => { const c = running(); setImmediate(() => c.emit('close', 0)); return c })
  writeFileSync(join(dir, 's.json'), '{}'); hookSignals(join(dir, 's.json'), 'win32')
  for (let i = 0; i < 4; i++) signalFailed()
  await vi.waitFor(() => expect(start.spawn).toHaveBeenCalledTimes(4))
})
