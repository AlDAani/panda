import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import type { PandaUpdate } from '../updateRules'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
const electron = vi.hoisted(() => ({ fetch: (_url: string, _o?: unknown): Promise<Response> => Promise.reject(new Error('offline')), quit: () => {}, hidden: false }))
vi.mock('electron', () => ({
  app: { isPackaged: true, quit: () => electron.quit(), once: () => {}, on: () => {}, getVersion: () => '0' },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (name: string, fn: (...a: unknown[]) => unknown) => handlers.set(name, fn) },
  net: { fetch: (url: string, o?: unknown) => electron.fetch(url, o) },
}))
vi.mock('../discreet', () => ({ tellAfter: () => {} }))
vi.mock('../../src/main/windows', () => ({ hiddenWhenSharing: () => electron.hidden }))
vi.mock('../../src/main/paths', () => ({ isFake: () => false, userDataDir: () => '' }))
const realPath = process.execPath
afterAll(() => { process.execPath = realPath; vi.unstubAllEnvs(); vi.useRealTimers() })

const sha256 = 'a'.repeat(64)
const list = (version: string) => new Response(JSON.stringify({ version, size: 100, sha256 }))
const later = () => { let give!: (r: Response) => void, fail!: (e: Error) => void; const answer = new Promise<Response>((a, b) => { give = a; fail = b }); return { answer, give, fail } }
const ask = <T = void>(name: string, ...a: unknown[]) => handlers.get(`panda:update-${name}`)!({}, ...a) as Promise<T>
const status = () => handlers.get('panda:update-status')!() as PandaUpdate
let recording = false
beforeEach(async () => {
  if (process.platform !== 'darwin') return
  vi.resetModules(); vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] })
  const root = mkdtempSync(join(tmpdir(), 'panda-flow-'))
  mkdirSync(join(root, 'Panda.app', 'Contents', 'MacOS'), { recursive: true })
  process.execPath = join(root, 'Panda.app', 'Contents', 'MacOS', 'Panda'); copyFileSync('/bin/sleep', process.execPath)
  writeFileSync(join(root, 'Panda.app', 'Contents', 'Info.plist'), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>test</string><key>CFBundleExecutable</key><string>Panda</string></dict></plist>')
  execFileSync('/usr/bin/codesign', ['-f', '-s', '-', join(root, 'Panda.app')], { stdio: 'ignore' })
  vi.stubEnv('PANDA_UPDATE_FEED', 'http://127.0.0.1:1'); vi.stubEnv('YOGURT_USER_DATA', root)
  recording = false; electron.hidden = false
  const { hookPandaUpdates } = await import('../updates')
  hookPandaUpdates({ profile: root, settings: join(root, 'settings.json'), recording: () => recording })
})

it.runIf(process.platform === 'darwin')('offers a version and downloads nothing by itself', async () => {
  const urls: string[] = []
  electron.fetch = async (url) => { urls.push(url); return list('1.0.0') }
  await ask('check')
  expect(status()).toMatchObject({ able: true, state: 'available', next: '1.0.0' })
  await ask('later'); expect(status().later).toBe(true)
  await vi.advanceTimersByTimeAsync(9 * 60 * 60_000)
  expect(urls.length).toBeGreaterThan(1); expect(urls.every((u) => u.endsWith('.json'))).toBe(true)
})
it.runIf(process.platform === 'darwin')('a late answer does not touch a download that began meanwhile', async () => {
  electron.fetch = async () => list('1.0.0'); await ask('check')
  for (const how of ['answers', 'fails'] as const) {
    const look = later(), zip = later(), urls: string[] = []
    electron.fetch = (url) => { urls.push(url); return url.endsWith('.json') ? look.answer : zip.answer }
    // switching the checks on looks at once, without a word
    void ask('on', true); await ask('download'); await ask('download')
    expect(status().state).toBe('downloading')
    if (how === 'answers') look.give(list('1.0.0')); else look.fail(new Error('offline'))
    vi.useRealTimers(); await new Promise((r) => setTimeout(r, 200))
    expect(status().state).toBe('downloading')
    await ask('download'); expect(urls.filter((u) => u.endsWith('.zip')).length).toBeLessThanOrEqual(1)
    zip.fail(new Error('gone')); await vi.waitFor(() => expect(status()).toMatchObject({ state: 'error', error: 'download' }), 5000)
  }
}, 15_000)
it.runIf(process.platform === 'darwin')('tells of a check that failed only when it was asked for', async () => {
  electron.fetch = async () => { throw new Error('offline') }
  await ask('on', true); await vi.advanceTimersByTimeAsync(2000); expect(status()).toMatchObject({ state: 'idle', error: undefined })
  await ask('check'); expect(status()).toMatchObject({ state: 'error', error: 'offline' })
  electron.fetch = async () => new Response('', { status: 404 }); await ask('check'); expect(status().state).toBe('latest')
})
it.runIf(process.platform === 'darwin')('the next version is not blamed for the last one’s download', async () => {
  vi.useRealTimers()
  electron.fetch = async (url) => (url.endsWith('.json') ? list('1.0.0') : new Response('x'.repeat(200)))
  await ask('check'); await ask('download'); await vi.waitFor(() => expect(status()).toMatchObject({ state: 'error', error: 'damaged' }), 5000)
  await ask('on', true); await new Promise((r) => setTimeout(r, 100)); expect(status()).toMatchObject({ state: 'error', error: 'damaged' })
  electron.fetch = async () => { throw new Error('offline') }
  await ask('on', true); await new Promise((r) => setTimeout(r, 100)); expect(status()).toMatchObject({ state: 'error', error: 'damaged' })
  electron.fetch = async () => list('1.1.0')
  await ask('on', true); await vi.waitFor(() => expect(status()).toMatchObject({ state: 'available', next: '1.1.0', error: undefined }), 5000)
}, 15_000)
