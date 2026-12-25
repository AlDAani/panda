import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { LATEST, type PandaUpdate } from '../src/shared/updateRules'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
const electron = vi.hoisted(() => ({ fetch: (_url: string, _o?: unknown): Promise<Response> => Promise.reject(new Error('offline')), quit: () => {}, hidden: false, packaged: true, fake: false, leave: [] as (() => void)[] }))
const pushed = vi.hoisted(() => [] as unknown[])
const spawned = vi.hoisted(() => vi.fn(() => ({ unref: () => {} })))
vi.mock('node:child_process', async (real) => ({ ...await real<typeof import('node:child_process')>(), spawn: spawned }))
vi.mock('electron', () => ({
  app: { get isPackaged() { return electron.packaged }, quit: () => electron.quit(), once: (name: string, fn: () => void) => { if (name === 'will-quit') electron.leave.push(fn) }, on: () => {}, getVersion: () => '0' },
  BrowserWindow: { getAllWindows: () => [{ isDestroyed: () => false, webContents: { send: (_channel: string, s: unknown) => pushed.push(s) } }] },
  ipcMain: { handle: (name: string, fn: (...a: unknown[]) => unknown) => handlers.set(name, fn) },
  net: { fetch: (url: string, o?: unknown) => electron.fetch(url, o) },
}))
const told = vi.hoisted(() => [] as { title: string; body: string; to?: string }[])
/** the real queue: during a call a notice waits, and may be taken back until it is said */
const notices = vi.hoisted(() => ({ queue: undefined as ReturnType<typeof import('../src/main/notices').createNotices> | undefined }))
vi.mock('../src/main/discreet', async () => {
  const { createNotices } = await import('../src/main/notices'), queue = notices.queue = createNotices({ file: '/dev/null/none', hidden: () => electron.hidden, show: ({ title, body, to }) => { told.push({ title, body, to }) } })
  return { tellAfter: (n: Parameters<typeof queue.tell>[0]) => queue.tell(n), nothingToTell: (key: string) => queue.drop(key) }
})
vi.mock('../src/main/windows', () => ({ hiddenWhenSharing: () => electron.hidden }))
vi.mock('../src/main/paths', () => ({ isFake: () => electron.fake, userDataDir: () => '' }))
const realPath = process.execPath
afterAll(() => { process.execPath = realPath; vi.unstubAllEnvs(); vi.useRealTimers() })

const sha256 = 'a'.repeat(64)
const list = (version: string) => new Response(JSON.stringify({ version, size: 100, sha256 }))
const later = () => { let give!: (r: Response) => void, fail!: (e: Error) => void; const answer = new Promise<Response>((a, b) => { give = a; fail = b }); return { answer, give, fail } }
const ask = <T = void>(name: string, ...a: unknown[]) => handlers.get(`panda:update-${name}`)!({}, ...a) as Promise<T>
const status = () => handlers.get('panda:update-status')!() as PandaUpdate
let recording = false, root = '', updater: typeof import('../src/main/updater')
const saved = () => JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8'))
/** a small app of the same id, signed without a certificate */
const makeApp = (dir: string, extra = '') => {
  const program = join(dir, 'Panda.app', 'Contents', 'MacOS', 'Panda')
  mkdirSync(join(program, '..'), { recursive: true }); copyFileSync('/bin/sleep', program)
  writeFileSync(join(dir, 'Panda.app', 'Contents', 'Info.plist'), `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>test</string><key>CFBundleExecutable</key><string>Panda</string>${extra}</dict></plist>`)
  execFileSync('/usr/bin/codesign', ['-f', '-s', '-', join(dir, 'Panda.app')], { stdio: 'ignore' })
  return program
}
/** Panda starts: what it reads from its settings it reads now */
const start = () => updater.hookPandaUpdates({ profile: root, settings: join(root, 'settings.json'), recording: () => recording })
beforeEach(async () => {
  if (process.platform !== 'darwin') return
  vi.resetModules(); vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] })
  root = mkdtempSync(join(tmpdir(), 'panda-flow-'))
  process.execPath = makeApp(root)
  vi.stubEnv('PANDA_UPDATE_FEED', 'http://127.0.0.1:1'); vi.stubEnv('PANDA_USER_DATA', root)
  recording = false; Object.assign(electron, { hidden: false, packaged: true, fake: false, leave: [], quit: () => {} }); spawned.mockClear()
  updater = await import('../src/main/updater')
  start()
})

it.runIf(process.platform === 'darwin')('offers a version and downloads nothing by itself', async () => {
  const urls: string[] = []
  electron.fetch = async (url) => { urls.push(url); return list('1.0.0') }
  await ask('check')
  expect(status()).toMatchObject({ able: true, state: 'available', next: '1.0.0' })
  // the card then says what a Mac needs, not what an installer does
  expect(status()).not.toHaveProperty('room')
  await ask('later'); expect(status().later).toBe(true)
  await vi.advanceTimersByTimeAsync(9 * 60 * 60_000)
  expect(urls.length).toBeGreaterThan(1); expect(urls.every((u) => u.endsWith('.json'))).toBe(true)
})
it.runIf(process.platform === 'darwin')('the room that is asked for on a Mac is the one the texts name', async () => {
  const { macPlace } = await import('../src/main/updaterMac'), { updateView } = await import('../src/renderer/src/updateState')
  const { bytes } = macPlace(undefined).room({ version: '1.0.0', size: 1, sha256: '' })
  vi.stubGlobal('window', { panda: { os: 'darwin' } })
  try { expect(updateView({ ...status(), able: true, state: 'error', error: 'space' }).text).toBe(`${bytes / 1e9} GB is needed.`) } finally { vi.unstubAllGlobals() }
})
it.runIf(process.platform === 'darwin')('Not now puts away that version only: a later one is offered again', async () => {
  electron.fetch = async () => list('1.0.0'); await ask('check'); await ask('later')
  // the same one, found again by itself, stays away
  await ask('on', true); await vi.advanceTimersByTimeAsync(0); expect(status()).toMatchObject({ state: 'available', next: '1.0.0', later: true })
  electron.fetch = async () => list('1.1.0'); await ask('on', true); await vi.advanceTimersByTimeAsync(0)
  expect(status()).toMatchObject({ state: 'available', next: '1.1.0', later: false })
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
it.runIf(process.platform === 'darwin')('looks soon after the start and every four hours after that', async () => {
  let looks = 0
  electron.fetch = async () => { looks++; return list('0.0.0') }
  await vi.advanceTimersByTimeAsync(5000); expect(looks).toBe(1)
  await vi.advanceTimersByTimeAsync(3.5 * 60 * 60_000); expect(looks).toBe(1)
  for (const n of [2, 3, 4]) { await vi.advanceTimersByTimeAsync(4 * 60 * 60_000); expect(looks).toBe(n) }
})
it.runIf(process.platform === 'darwin')('switched off, it never looks by itself, and stays off after a restart; asked, it still does', async () => {
  let looks = 0
  electron.fetch = async () => { looks++; return list('0.0.0') }
  for (const wrong of ['false', 0, undefined]) expect(await ask<PandaUpdate>('on', wrong)).toMatchObject({ on: true })
  expect(await ask<PandaUpdate>('on', false)).toMatchObject({ on: false }); expect(saved()).toEqual({ autoUpdate: false })
  await vi.advanceTimersByTimeAsync(25 * 60 * 60_000); expect(looks).toBe(0)
  vi.clearAllTimers(); start(); expect(status().on).toBe(false)
  await vi.advanceTimersByTimeAsync(25 * 60 * 60_000); expect(looks).toBe(0)
  await ask('check'); expect(looks).toBe(1); expect(status().state).toBe('latest')
  // on again: on is the default, so nothing is written down, and it looks at once
  expect(await ask<PandaUpdate>('on', true)).toMatchObject({ on: true }); expect(saved().autoUpdate).toBeUndefined()
  await vi.advanceTimersByTimeAsync(0); expect(looks).toBe(2)
  await vi.advanceTimersByTimeAsync(4 * 60 * 60_000); expect(looks).toBeGreaterThan(2)
})
/** a new version, downloaded and checked for real */
async function ready() {
  const release = join(root, 'release'), zip = join(release, 'Panda.zip')
  makeApp(release, '<key>PandaVersion</key><string>1.0.0</string>')
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', join(release, 'Panda.app'), zip])
  const bytes = readFileSync(zip), about = { version: '1.0.0', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  electron.fetch = async (url) => new Response(url.endsWith('.json') ? JSON.stringify(about) : bytes)
  vi.useRealTimers()
  await ask('check'); await ask('download'); await vi.waitFor(() => expect(status()).toMatchObject({ state: 'ready', next: '1.0.0', blocked: undefined }), 10_000)
  const quits = vi.fn(); electron.quit = quits
  return quits
}
/** Panda really quits: whoever waits for that runs, once */
const quit = () => { for (const fn of electron.leave.splice(0)) fn() }
/** the same profile, opened again after a quit */
async function reopen() {
  vi.clearAllTimers(); vi.resetModules(); handlers.clear(); electron.leave = []
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] })
  updater = await import('../src/main/updater')
  start()
}
const program = () => process.execPath.slice(0, process.execPath.indexOf('/Contents/'))
/** the timers of the start run, and what they began is waited for in real time: codesign and plutil are programs */
async function settle() { await vi.advanceTimersByTimeAsync(5000); vi.useRealTimers() }
it.runIf(process.platform === 'darwin')('a recording or a call keeps Panda from restarting, and says so', async () => {
  const quits = await ready()
  recording = true; await ask('restart'); expect(status()).toMatchObject({ state: 'ready', blocked: 'recording' })
  recording = false; electron.hidden = true; await ask('restart'); expect(status()).toMatchObject({ state: 'ready', blocked: 'call' })
  expect(quits).not.toHaveBeenCalled(); expect(updater.updateWaits(true)).toBe(false)
  electron.hidden = false; await ask('restart'); expect(status().blocked).toBeUndefined(); expect(quits).toHaveBeenCalledOnce()
  // pressed twice, it quits once
  await ask('restart'); expect(quits).toHaveBeenCalledOnce()
}, 20_000)
it.runIf(process.platform === 'darwin').each(['recording', 'call'] as const)('a %s that begins while it quits for the update holds the quit', async (what) => {
  const quits = await ready()
  await ask('restart'); expect(updater.updateWaits(false)).toBe(false)
  electron.hidden = what === 'call'; recording = what === 'recording'
  // nobody pressed anything: the windows hear why Panda is still here
  pushed.length = 0; expect(updater.updateWaits(what === 'recording')).toBe(true); expect(pushed.at(-1)).toMatchObject({ state: 'ready', blocked: what }); expect(status()).toMatchObject({ state: 'ready', blocked: what })
  // held for the whole of this quit, whatever ends meanwhile
  electron.hidden = recording = false; expect(updater.updateWaits(false)).toBe(true); expect(status().blocked).toBeUndefined()
  // called off: the next quit is only a quit, and Restart works again
  updater.updateCalledOff(); expect(updater.updateWaits(true)).toBe(false)
  await ask('restart'); expect(quits).toHaveBeenCalledTimes(2)
}, 20_000)
it.runIf(process.platform === 'darwin').each([
  ['the installed app', {}, true], ['a run from the sources', { packaged: false }, false], ['test mode', { fake: true }, false], ['a profile of its own', { profile: true }, false],
] as const)('without a test feed, %s: looks for versions %s', async (_name, o: { packaged?: boolean; fake?: boolean; profile?: boolean }, able) => {
  vi.stubEnv('PANDA_UPDATE_FEED', undefined); vi.stubEnv('PANDA_USER_DATA', o.profile ? root : undefined)
  electron.packaged = o.packaged ?? true; electron.fake = o.fake ?? false
  const urls: string[] = []
  electron.fetch = async (url) => { urls.push(url); return list('0.0.0') }
  await reopen()
  expect(status().able).toBe(able)
  await vi.advanceTimersByTimeAsync(9 * 60 * 60_000); await ask('check'); await ask('download')
  if (able) { expect(urls.length).toBeGreaterThan(1); expect(new Set(urls)).toEqual(new Set([LATEST])) } else expect(urls).toEqual([])
})
it.runIf(process.platform === 'darwin')('a version downloaded before the last quit is offered again, without another download', async () => {
  await ready()
  const urls: string[] = [], answer = electron.fetch
  electron.fetch = async (url) => { urls.push(url); return answer(url) }
  await reopen(); expect(status().state).toBe('idle'); await settle()
  await vi.waitFor(() => expect(status()).toMatchObject({ state: 'ready', next: '1.0.0', blocked: undefined }), 10_000)
  expect(urls.filter((u) => u.endsWith('.zip'))).toEqual([])
  // it is the app that was downloaded, and Restart puts it in place
  await ask('restart'); quit(); expect(spawned).toHaveBeenCalledOnce()
}, 20_000)
it.runIf(process.platform === 'darwin')('asked for in the first seconds, it is ready and not offered for download again', async () => {
  await ready()
  const urls: string[] = [], answer = electron.fetch
  electron.fetch = async (url) => { urls.push(url); return answer(url) }
  await reopen(); vi.useRealTimers(); const asked = ask('check'); expect(status().state).toBe('checking')
  await asked; expect(status()).toMatchObject({ state: 'ready', next: '1.0.0' }); expect(urls.filter((u) => u.endsWith('.zip'))).toEqual([])
}, 20_000)
it.runIf(process.platform === 'darwin')('a press and the first look by itself look at the disk once between them', async () => {
  await ready(); await reopen(); pushed.length = 0
  const asked = ask('check'); await vi.advanceTimersByTimeAsync(600); vi.useRealTimers(); await asked
  await vi.waitFor(() => expect(status().state).toBe('ready'), 10_000); await new Promise((done) => setTimeout(done, 300))
  expect(pushed.filter((s) => (s as PandaUpdate).state === 'ready')).toHaveLength(1)
}, 20_000)
it.runIf(process.platform === 'darwin')('but not when what is on the disk is no longer that version', async () => {
  await ready()
  // the list of what was downloaded is there, and the app beside it is another one
  const kept = join(root, 'updates', '1.0.0'); rmSync(join(kept, 'Panda.app'), { recursive: true })
  makeApp(kept, '<key>PandaVersion</key><string>0.9.0</string>')
  await reopen(); await settle()
  await vi.waitFor(() => expect(status()).toMatchObject({ state: 'available', next: '1.0.0' }), 10_000)
}, 20_000)
it.runIf(process.platform === 'darwin')('a download that says it is another version is refused', async () => {
  const release = join(root, 'release'), zip = join(release, 'Panda.zip')
  makeApp(release, '<key>PandaVersion</key><string>0.9.0</string>')
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', join(release, 'Panda.app'), zip])
  const bytes = readFileSync(zip), about = { version: '1.0.0', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  electron.fetch = async (url) => new Response(url.endsWith('.json') ? JSON.stringify(about) : bytes)
  vi.useRealTimers()
  await ask('check'); await ask('download'); await vi.waitFor(() => expect(status()).toMatchObject({ state: 'error', error: 'damaged' }), 10_000)
}, 20_000)
it.runIf(process.platform === 'darwin')('only Restart puts the new version in place: an ordinary quit installs nothing', async () => {
  await ready()
  quit(); expect(spawned).not.toHaveBeenCalled()
  // pressed, then called off (unsaved notes): the next quit is an ordinary one
  await ask('restart'); updater.updateCalledOff()
  quit(); expect(spawned).not.toHaveBeenCalled()
  await ask('restart'); expect(spawned).not.toHaveBeenCalled()
  quit(); expect(spawned).toHaveBeenCalledOnce()
  const script = join(root, 'updates', 'swap.sh')
  expect(spawned.mock.calls[0].slice(0, 2)).toEqual(['/bin/sh', [script, String(process.pid), join(root, 'updates', '1.0.0', 'Panda.app'), program(), join(root, 'updates', 'previous', 'Panda.app'), root]])
  expect(readFileSync(script, 'utf8')).toContain('#!/bin/sh')
}, 20_000)

it.runIf(process.platform === 'darwin')('a press during a look by itself is answered by that look, also when it fails; unasked it stays silent', async () => {
  for (const asked of [true, false]) {
    await reopen(); const look = later(); let looks = 0; electron.fetch = () => { looks++; return look.answer }
    void ask('on', true); expect(status().state).toBe('idle')
    if (asked) { await ask('check'); expect(status().state).toBe('checking') }
    look.fail(new Error('offline')); await vi.advanceTimersByTimeAsync(0)
    expect(status()).toMatchObject(asked ? { state: 'error', error: 'offline' } : { state: 'idle', error: undefined }); expect(looks).toBe(1)
    // the press counted for that look only
    electron.fetch = async () => { throw new Error('offline') }; pushed.length = 0
    await ask('on', true); await vi.advanceTimersByTimeAsync(0); expect(pushed).toHaveLength(1)
  }
})
it.runIf(process.platform === 'darwin')('found during a press it is not told of as well; found by itself it is, once, and a click leads to it', async () => {
  const look = later(); told.length = 0; electron.fetch = () => look.answer
  void ask('on', true); await ask('check'); look.give(list('1.0.0')); await vi.advanceTimersByTimeAsync(0)
  expect(status()).toMatchObject({ state: 'available' }); expect(told).toEqual([])
  electron.fetch = async () => list('1.1.0')
  for (let i = 0; i < 2; i++) { await ask('on', true); await vi.advanceTimersByTimeAsync(0) }
  expect(told).toEqual([{ title: 'Panda 1.1.0 is available', body: "Click to see what’s new.", to: 'updates' }])
})
it.runIf(process.platform === 'darwin')('one that somebody found by hand and put away is not announced at the next look', async () => {
  electron.fetch = async () => list('1.0.0'); told.length = 0
  await ask('check'); await ask('later'); await vi.advanceTimersByTimeAsync(9 * 60 * 60_000)
  expect(status()).toMatchObject({ state: 'available', later: true }); expect(told).toEqual([])
  // a later one is news
  electron.fetch = async () => list('1.0.1'); await vi.advanceTimersByTimeAsync(4 * 60 * 60_000); expect(told.map((n) => n.title)).toEqual(['Panda 1.0.1 is available'])
})
it.runIf(process.platform === 'darwin')('another language for Panda brings the news of the version in it, without a new look', async () => {
  const { setLanguage } = await import('../src/shared/i18n')
  electron.fetch = async () => new Response(JSON.stringify({ version: '1.0.0', size: 100, sha256, notes: { en: 'Faster.', ru: 'Быстрее.' } }))
  await ask('check'); expect(status().notes).toBe('Faster.'); pushed.length = 0
  try { setLanguage('ru'); expect(pushed).toHaveLength(1); expect(pushed[0]).toMatchObject({ state: 'available', notes: 'Быстрее.' }) } finally { setLanguage('en') }
})
it.runIf(process.platform === 'darwin')('Restart says that it was pressed, until Panda is gone or the quit is called off', async () => {
  await ready(); expect(status().preparing).toBeUndefined(); pushed.length = 0
  await ask('restart'); expect(pushed.at(-1)).toMatchObject({ state: 'ready', preparing: true })
  updater.updateCalledOff(); expect(pushed.at(-1)).toMatchObject({ state: 'ready', preparing: undefined })
  // a quit that had nothing to do with an update is no news of one
  pushed.length = 0; updater.updateCalledOff(); expect(pushed).toEqual([])
}, 20_000)
it.runIf(process.platform === 'darwin')('a version found in a call is told of after it, the last one only, and not when it is no news any more', async () => {
  const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
  /** Panda finds these by itself while a call is on */
  const find = async (...versions: string[]) => { electron.hidden = true; for (const version of versions) { electron.fetch = async (url) => (url.endsWith('.json') ? list(version) : new Response('x')); await ask('on', true); await vi.advanceTimersByTimeAsync(0) } }
  const said = () => { told.length = 0; electron.hidden = false; notices.queue!.release(); return told.map((n) => n.title) }
  await find('1.0.0', '1.0.1'); expect(said()).toEqual(['Panda 1.0.1 is available'])
  await find('1.0.2'); await ask('later'); expect(said()).toEqual([])
  await find('1.0.3'); await ask('check'); expect(said()).toEqual([])
  await find('1.0.4'); await ask('download'); expect(said()).toEqual([])
  await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(0); expect(status().state).toBe('error') })
  // withdrawn
  await find('1.0.5'); electron.fetch = async () => new Response('', { status: 404 }); await ask('on', true); await vi.advanceTimersByTimeAsync(0); expect(status().state).toBe('latest'); expect(said()).toEqual([])
  quiet.mockRestore()
})
it.runIf(process.platform === 'darwin')('a version that is known stays in view while it is looked up again', async () => {
  electron.fetch = async () => list('1.0.0'); await ask('check'); pushed.length = 0
  await ask('check'); expect(pushed.map((s) => (s as PandaUpdate).state)).not.toContain('checking')
  electron.fetch = async () => { throw new Error('offline') }; await ask('check'); expect(status()).toMatchObject({ state: 'available', next: '1.0.0' })
  // withdrawn: there is no release any more, and none is named
  electron.fetch = async () => new Response('', { status: 404 }); await ask('check'); expect(status()).toMatchObject({ state: 'latest', next: undefined })
})
it.runIf(process.platform === 'darwin')('a press after a download that failed is not answered with that failure, not even while Panda looks', async () => {
  vi.useRealTimers(); electron.fetch = async (url) => (url.endsWith('.json') ? list('1.0.0') : new Response('x'.repeat(200)))
  await ask('check'); await ask('download'); await vi.waitFor(() => expect(status()).toMatchObject({ state: 'error', error: 'damaged' }), 5000)
  const look = later(); electron.fetch = () => look.answer; pushed.length = 0
  const asked = ask('check'); expect(status()).toMatchObject({ state: 'available', next: '1.0.0', error: undefined }); expect(pushed.at(-1)).toMatchObject({ state: 'available' })
  look.give(list('1.0.0')); await asked; expect(status()).toMatchObject({ state: 'available' })
}, 15_000)
it.runIf(process.platform === 'darwin')('the switch of the checks that can’t be saved fails, and stays as it is', async () => {
  let looks = 0; electron.fetch = async () => { looks++; return list('0.0.0') }
  writeFileSync(join(root, 'settings.json'), '{')
  for (const on of [false, true]) expect(() => ask('on', on)).toThrow(/not saved/)
  expect(looks).toBe(0); rmSync(join(root, 'settings.json')); expect(status().on).toBe(true)
})
it.runIf(process.platform === 'darwin')('a card that was put away comes back with a check by hand and with a download', async () => {
  electron.fetch = async () => list('1.0.0'); await ask('check')
  await ask('later'); expect(status().later).toBe(true); await ask('check'); expect(status().later).toBe(false)
  // offline too: the answer has a place to be shown
  await ask('later'); electron.fetch = async () => { throw new Error('offline') }; await ask('check'); expect(status().later).toBe(false)
  await ask('later'); electron.fetch = () => new Promise(() => {}); await ask('download'); expect(status()).toMatchObject({ state: 'downloading', later: false }); await ask('cancel')
})
it.runIf(process.platform === 'darwin')('one that is ready comes back in the window too: nothing else about it is news', async () => {
  await ready(); await ask('later'); pushed.length = 0
  await ask('check'); expect(pushed.length).toBeGreaterThan(0); expect(pushed.at(-1)).toMatchObject({ state: 'ready', next: '1.0.0', later: false })
}, 20_000)
it.runIf(process.platform === 'darwin')('a press during a download is answered by the download, and does not count for the next look', async () => {
  vi.useRealTimers(); electron.fetch = async () => list('1.0.0'); await ask('check')
  electron.fetch = (_url, o) => new Promise((_, fail) => { const { signal } = o as { signal: AbortSignal }, off = () => fail(signal.reason); if (signal.aborted) off(); else signal.addEventListener('abort', off) })
  void ask('download'); await ask('check'); expect(status().state).toBe('downloading')
  await ask('cancel'); await vi.waitFor(() => expect(status().state).toBe('available'), 5000)
  // the next one is found by Panda itself, and so it is told of
  told.length = 0; electron.fetch = async () => list('1.2.0'); void ask('on', true); await vi.waitFor(() => expect(status().next).toBe('1.2.0'))
  expect(told.map((n) => n.title)).toEqual(['Panda 1.2.0 is available'])
}, 15_000)
it.runIf(process.platform === 'darwin')('why Restart has to wait is there without a press, and goes when the recording or the call does', async () => {
  await ready(); pushed.length = 0
  const news = () => { updater.updateNews(); return (pushed.at(-1) as PandaUpdate).blocked }
  recording = true; expect(news()).toBe('recording'); electron.hidden = true; expect(news()).toBe('recording')
  recording = false; expect(news()).toBe('call'); electron.hidden = false; expect(news()).toBeUndefined()
}, 20_000)
it.runIf(process.platform === 'darwin')('a place where it can not be replaced is said after the press, waits behind a recording, and is tried again', async () => {
  const quits = await ready()
  chmodSync(root, 0o500)
  try {
    expect(status().blocked).toBeUndefined(); await ask('restart'); expect(status()).toMatchObject({ state: 'ready', blocked: 'place' })
    recording = true; expect(status().blocked).toBe('recording'); recording = false; expect(status().blocked).toBe('place')
    await ask('restart'); expect(status().blocked).toBe('place'); expect(quits).not.toHaveBeenCalled()
  } finally { chmodSync(root, 0o700) }
  await ask('restart'); expect(status().blocked).toBeUndefined(); expect(quits).toHaveBeenCalledOnce()
}, 20_000)
it.runIf(process.platform === 'darwin')('only a version that is ready has news of a recording', async () => {
  electron.fetch = async () => list('1.0.0'); await ask('check'); pushed.length = 0
  recording = true; updater.updateNews(); expect(pushed).toEqual([]); expect(status().blocked).toBeUndefined()
})
it.runIf(process.platform === 'darwin')('test mode can pretend an update: what is pressed is noted and nothing is done; outside it nothing can', async () => {
  const urls: string[] = []; electron.fetch = async (url) => { urls.push(url); return list('1.0.0') }
  updater.pretendUpdate({ state: 'ready', next: '9.0.0' }); expect(status().state).toBe('idle')
  electron.fake = true; vi.stubEnv('PANDA_UPDATE_FEED', undefined); await reopen(); expect(status().able).toBe(false); pushed.length = 0
  updater.pretendUpdate({ state: 'available', next: '9.0.0', size: 5 })
  expect(status()).toMatchObject({ able: true, state: 'available', next: '9.0.0', size: 5 }); expect(pushed).toEqual([status()])
  for (const press of ['check', 'download', 'cancel', 'restart', 'later']) await ask(press)
  expect(await ask<PandaUpdate>('on', false)).toMatchObject({ state: 'available', on: true })
  expect(updater.updateActions()).toEqual(['check', 'download', 'cancel', 'restart', 'later', 'on']); expect(urls).toEqual([]); expect(electron.leave).toEqual([])
  // each state starts with a clean sheet
  updater.pretendUpdate({ able: false }); expect(status().able).toBe(false); expect(updater.updateActions()).toEqual([])
  updater.pretendUpdate(); expect(status()).toMatchObject({ able: false, state: 'idle' })
})
