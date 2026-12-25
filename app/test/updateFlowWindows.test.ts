import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { readRelease, WINDOWS_LATEST, windowsDownloadUrl, type PandaUpdate } from '../src/shared/updateRules'

/** The Windows half of an update, tried on any computer: the installer is a few bytes, and what would run it is only looked at (updateFlow.test.ts has the Mac) */
const handlers = new Map<string, (...a: unknown[]) => unknown>()
const electron = vi.hoisted(() => ({ fetch: (_url: string, _o?: unknown): Promise<Response> => Promise.reject(new Error('offline')), quit: () => {}, hidden: false, packaged: true, leave: [] as (() => void)[], told: [] as { title: string; body: string }[], relaunch: (_o: object) => {} }))
const spawned = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', async (real) => ({ ...await real<typeof import('node:child_process')>(), spawn: spawned }))
const disk = vi.hoisted(() => ({ free: (_path: string): number => 1e12 }))
vi.mock('node:fs', async (real) => ({ ...await real<typeof import('node:fs')>(), statfsSync: (path: string) => ({ bavail: disk.free(String(path)), bsize: 1 }) }))
const pushed = vi.hoisted(() => [] as unknown[])
vi.mock('electron', () => ({
  app: { get isPackaged() { return electron.packaged }, quit: () => electron.quit(), relaunch: (o: object) => electron.relaunch(o), once: (name: string, fn: () => void) => { if (name === 'will-quit') electron.leave.push(fn) }, on: () => {} },
  BrowserWindow: { getAllWindows: () => [{ isDestroyed: () => false, webContents: { send: (_channel: string, s: unknown) => pushed.push(s) } }] }, ipcMain: { handle: (name: string, fn: (...a: unknown[]) => unknown) => handlers.set(name, fn) }, net: { fetch: (url: string, o?: unknown) => electron.fetch(url, o) },
}))
vi.mock('../src/main/discreet', () => ({ tellAfter: (n: { title: string; body: string }) => electron.told.push(n), nothingToTell: () => {} }))
vi.mock('../src/main/windows', () => ({ hiddenWhenSharing: () => electron.hidden }))
vi.mock('../src/main/paths', async (real) => ({ ...await real<typeof import('../src/main/paths')>(), isFake: () => false, userDataDir: () => '' }))
const realPath = process.execPath
afterAll(() => { process.execPath = realPath; vi.unstubAllEnvs(); vi.useRealTimers() })

const ask = <T = void>(name: string, ...a: unknown[]) => handlers.get(`panda:update-${name}`)!({}, ...a) as Promise<T>
const status = () => handlers.get('panda:update-status')!() as PandaUpdate
let root = '', place = '', profile = '', recording = false, urls: string[] = [], updater: typeof import('../src/main/updater')
const installer = Buffer.from('MZ the installer'), setup = () => join(profile, 'updates', '1.0.0', 'Panda-windows-x64-setup.exe'), failed = () => join(profile, 'updates', 'failed')
const about = (over: object = {}) => ({ version: '1.0.0', size: installer.length, sha256: createHash('sha256').update(installer).digest('hex'), installed: 1000, ...over })
const serve = (release: object = about(), bytes: Uint8Array<ArrayBuffer> = new Uint8Array(installer)) => { electron.fetch = async (url) => { urls.push(url); return new Response(url.endsWith('.json') ? JSON.stringify(release) : bytes) } }
/** what the installer writes down: the folder it installed into */
const installedIn = (folder: string, said = folder) => { mkdirSync(join(folder, 'resources'), { recursive: true }); writeFileSync(join(folder, 'resources', 'installed-in.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(said, 'utf16le')])) }
/** a program that starts and ends with this code, or one that does not start */
const program = (code: number | Error) => {
  const child = Object.assign(new EventEmitter(), { pid: typeof code === 'number' ? 7 : undefined, unref() {} })
  setImmediate(() => { if (typeof code === 'number') child.emit('close', code); else child.emit('error', code) })
  return child
}
/** the update itself, apart from the look whether its helper starts at all */
const updates = () => spawned.mock.calls.filter(([, args]) => args[0] === 'update-run')
async function start() {
  vi.clearAllTimers(); vi.resetModules(); handlers.clear(); electron.leave = []
  updater = await import('../src/main/updater')
  updater.hookPandaUpdates({ profile, settings: join(profile, 'settings.json'), recording: () => recording, os: 'win32', helper: () => join(place, 'resources', 'bin', 'panda-system.exe') })
}
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] })
  root = mkdtempSync(join(tmpdir(), 'panda-flow-win-')); place = join(root, 'Programs', 'Panda'); profile = join(root, 'Анна', 'Panda')
  mkdirSync(join(place, 'resources', 'bin'), { recursive: true }); mkdirSync(profile, { recursive: true })
  for (const f of ['Panda.exe', 'Uninstall Panda.exe', 'resources/bin/panda-system.exe']) writeFileSync(join(place, f), f)
  installedIn(place)
  process.execPath = join(place, 'Panda.exe')
  vi.stubEnv('PANDA_UPDATE_FEED', 'http://127.0.0.1:1'); vi.stubEnv('PANDA_USER_DATA', profile)
  recording = false; urls = []; disk.free = () => 1e12
  Object.assign(electron, { hidden: false, packaged: true, quit: vi.fn(), told: [], relaunch: vi.fn() }); spawned.mockReset(); spawned.mockImplementation(() => program(0))
  serve(); await start()
  return () => rmSync(root, { recursive: true, force: true })
})
const settle = async (state: Partial<PandaUpdate>) => { vi.useRealTimers(); await vi.waitFor(() => expect(status()).toMatchObject(state), 5000) }
const download = async () => { await ask('check'); await ask('download'); await settle({ state: 'ready', next: '1.0.0', blocked: undefined }) }
/** the same profile, opened again: what the start looks at has come in */
const reopen = async () => { vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] }); await start(); await vi.advanceTimersByTimeAsync(5000) }
const quit = () => { for (const fn of electron.leave.splice(0)) fn() }

it('has a list and an installer of its own on the same release', async () => {
  vi.stubEnv('PANDA_UPDATE_FEED', undefined); vi.stubEnv('PANDA_USER_DATA', undefined); await start()
  await ask('check'); await ask('download'); await settle({ state: 'ready' })
  expect(urls).toEqual([WINDOWS_LATEST, windowsDownloadUrl('1.0.0')])
  expect(urls).toEqual(['https://github.com/AlDAani/panda/releases/latest/download/panda-latest-windows.json', 'https://github.com/AlDAani/panda/releases/download/panda-v1.0.0/Panda-windows-x64-setup.exe'])
})
it('reads how much room the app takes, and passes over what is no number of bytes', () => {
  expect(readRelease(about())).toMatchObject({ installed: 1000 })
  for (const installed of [0, -1, 1.5, '1000', null, undefined]) expect(readRelease(about({ installed }))).not.toHaveProperty('installed')
})
it('only an installed copy can update itself, not an unpacked one or a run from the sources', async () => {
  expect(status().able).toBe(true)
  electron.packaged = false; await start(); expect(status().able).toBe(false); electron.packaged = true
  rmSync(join(place, 'Uninstall Panda.exe')); await start(); expect(status().able).toBe(false)
  await ask('check'); await ask('download'); expect(urls).toEqual([])
})
it('a copy in the folder of the profile, or around it, does not try: the installer would end itself and the helper with it', async () => {
  for (const own of [profile, join(root, 'Анна')]) {
    for (const f of ['Panda.exe', 'Uninstall Panda.exe']) writeFileSync(join(own, f), f)
    installedIn(own); process.execPath = join(own, 'Panda.exe'); await start(); expect(status().able).toBe(false)
  }
  // beside it, or in a folder of its own within it, nothing of the update is in the way
  for (const own of [join(root, 'Анна', 'Panda 2'), join(profile, 'app')]) {
    mkdirSync(own); for (const f of ['Panda.exe', 'Uninstall Panda.exe']) writeFileSync(join(own, f), f)
    installedIn(own)
    process.execPath = join(own, 'Panda.exe'); await start(); expect(status().able).toBe(true)
  }
})
it('a copy that was moved or copied by hand does not try: the installer would put the new version into the old place, and this one would stay', async () => {
  const moved = join(root, 'Disk', 'Panda'); mkdirSync(moved, { recursive: true })
  for (const f of ['Panda.exe', 'Uninstall Panda.exe']) writeFileSync(join(moved, f), f)
  process.execPath = join(moved, 'Panda.exe')
  installedIn(moved, place); await start(); expect(status().able).toBe(false)
  rmSync(place, { recursive: true }); await start(); expect(status().able).toBe(false)
  installedIn(moved, `${moved}/`); await start(); expect(status().able).toBe(true)
})
it('a helper that Windows does not let run is noticed while Panda is still open', async () => {
  await download()
  for (const how of [Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN' }), 1]) {
    spawned.mockImplementationOnce(() => program(how)); await ask('restart')
    expect(status()).toMatchObject({ state: 'ready', blocked: 'place' }); expect(electron.quit).not.toHaveBeenCalled()
  }
  spawned.mockImplementationOnce(() => { throw Object.assign(new Error('spawn EPERM'), { code: 'EPERM' }) }); await ask('restart'); expect(electron.quit).not.toHaveBeenCalled()
  await ask('restart'); expect(electron.quit).toHaveBeenCalledOnce()
})
it('what kept one version out is not said of the next one', async () => {
  await download(); spawned.mockImplementationOnce(() => program(1)); await ask('restart'); expect(status().blocked).toBe('place')
  serve(about({ version: '1.1.0' })); await ask('check'); expect(status()).toMatchObject({ state: 'available', next: '1.1.0', blocked: undefined })
  await ask('download'); await settle({ state: 'ready', next: '1.1.0' }); expect(status().blocked).toBeUndefined()
})
it('and one that fails only then opens Panda again, which says that the update did not go in', async () => {
  await download(); await ask('restart'); spawned.mockImplementation(() => { throw Object.assign(new Error('spawn EBUSY'), { code: 'EBUSY' }) })
  quit(); expect(updates()).toHaveLength(1)
  expect(electron.relaunch).toHaveBeenCalledExactlyOnceWith({ args: ['--updated'] }); expect(existsSync(join(profile, 'quit-by-user'))).toBe(false)
  await reopen(); await settle({ state: 'ready', blocked: 'place' }); expect(electron.told).toMatchObject([{ title: 'Panda 1.0.0 didn’t install' }])
})
it('Restart hands the installer to a copy of the helper outside the program’s folder, and keeps AI apps away meanwhile', async () => {
  await download(); expect(readFileSync(setup())).toEqual(installer)
  quit(); expect(spawned).not.toHaveBeenCalled(); expect(existsSync(join(profile, 'quit-by-user'))).toBe(false)
  await ask('restart'); expect(electron.quit).toHaveBeenCalledOnce(); expect(updates()).toEqual([])
  // pressed twice, it quits once
  await ask('restart'); expect(electron.quit).toHaveBeenCalledOnce()
  quit()
  const folder = join(profile, 'updates'), runner = join(folder, 'panda-update.exe')
  expect(updates()).toEqual([[runner, ['update-run', String(process.pid), setup(), join(place, 'Panda.exe'), failed()], { cwd: folder, detached: true, stdio: 'ignore', windowsHide: true }]])
  expect(spawned.mock.calls[0]).toEqual([runner, ['running-apps'], { stdio: 'ignore', windowsHide: true, timeout: 60_000 }]); expect(electron.relaunch).not.toHaveBeenCalled()
  expect(readFileSync(runner, 'utf8')).toBe('resources/bin/panda-system.exe'); expect(existsSync(join(profile, 'quit-by-user'))).toBe(true)
})
it('pressed again while the helper is still being tried, Restart does not begin twice', async () => {
  await download(); const tried: EventEmitter[] = []
  spawned.mockImplementation(() => { const child = Object.assign(new EventEmitter(), { pid: 7, unref() {} }); tried.push(child); return child })
  const presses = [ask('restart'), ask('restart')]; await vi.waitFor(() => expect(tried).toHaveLength(1)); presses.push(ask('restart'))
  await new Promise((r) => setTimeout(r, 50)); expect(tried).toHaveLength(1)
  // it may take a minute, and says so meanwhile
  expect(status()).toMatchObject({ state: 'ready', preparing: true }); expect(pushed.at(-1)).toMatchObject({ state: 'ready', preparing: true })
  tried[0].emit('close', 0); await Promise.all(presses); expect(electron.quit).toHaveBeenCalledOnce()
})
it('a quit that was called off installs nothing', async () => {
  await download(); await ask('restart'); updater.updateCalledOff(); quit()
  expect(updates()).toEqual([]); expect(existsSync(join(profile, 'quit-by-user'))).toBe(false)
})
it('an installer that changed while it lay there is not run', async () => {
  await download(); writeFileSync(setup(), 'MZ the Installer')
  await ask('restart'); expect(status()).toMatchObject({ state: 'error', error: 'damaged' }); expect(electron.quit).not.toHaveBeenCalled(); expect(existsSync(setup())).toBe(false)
  // and it can be downloaded again
  await ask('download'); await settle({ state: 'ready' }); await ask('restart'); expect(electron.quit).toHaveBeenCalledOnce()
})
it('waits for a recording and a call, also for one that begins during the last look', async () => {
  await download()
  recording = true; await ask('restart'); expect(status()).toMatchObject({ state: 'ready', blocked: 'recording' })
  recording = false; electron.hidden = true; await ask('restart'); expect(status()).toMatchObject({ blocked: 'call' })
  electron.hidden = false; const pressed = ask('restart'); recording = true; await pressed
  expect(status()).toMatchObject({ state: 'ready', blocked: 'recording', preparing: undefined }); expect(electron.quit).not.toHaveBeenCalled()
  recording = false; await ask('restart'); expect(electron.quit).toHaveBeenCalledOnce()
})
it('without its helper it says that it could not be put in, and stays', async () => {
  await download(); rmSync(join(place, 'resources'), { recursive: true })
  await ask('restart'); expect(status()).toMatchObject({ state: 'ready', blocked: 'place' }); expect(electron.quit).not.toHaveBeenCalled()
})
it('refuses what is not what the list says, and what there is no room for on any of the disks it needs', async () => {
  serve(about(), new Uint8Array(Buffer.from('MZ something els'))); await ask('check'); await ask('download'); await settle({ state: 'error', error: 'damaged' })
  serve(); const need = 3 * installer.length + 1000; expect(status().room).toBe(need)
  for (const full of [profile, tmpdir(), place]) {
    disk.free = (path) => (path === full || (full === profile && path.startsWith(profile)) ? need - 1 : need)
    await ask('download'); await settle({ state: 'error', error: 'space' })
  }
  disk.free = () => need; await ask('download'); await settle({ state: 'ready' })
})
it('one that did not go in is offered again at the next start, and said once', async () => {
  await download(); writeFileSync(failed(), 'the installer ended with Some(2)'); utimesSync(failed(), 1000, 1000)
  await reopen(); await settle({ state: 'ready', next: '1.0.0', blocked: 'place' })
  expect(electron.told).toEqual([{ title: 'Panda 1.0.0 didn’t install', body: 'This version still works. Click to see what to do.', to: 'updates' }])
  await reopen(); await settle({ state: 'ready', blocked: 'place' }); expect(electron.told).toHaveLength(1)
  // tried again and failed again: that is news
  utimesSync(failed(), 2000, 2000); await reopen(); await settle({ state: 'ready', blocked: 'place' }); expect(electron.told).toHaveLength(2)
  expect(urls.filter((u) => u.endsWith('.exe'))).toHaveLength(1)
  await ask('restart'); expect(status().blocked).toBeUndefined(); expect(electron.quit).toHaveBeenCalledOnce()
})
it('an installer that broke off is not offered at the next start', async () => {
  await download(); writeFileSync(setup(), 'MZ'); expect(statSync(setup()).size).toBe(2)
  await reopen(); await settle({ state: 'available', next: '1.0.0' })
})
it('what was downloaded goes a minute after the new version has started', async () => {
  await download(); writeFileSync(join(profile, 'updates', 'ready.json'), JSON.stringify(about({ version: '0.0.0' }))); serve(about({ version: '0.0.0' }))
  await reopen(); await vi.advanceTimersByTimeAsync(60_000); vi.useRealTimers()
  await vi.waitFor(() => expect(existsSync(join(profile, 'updates'))).toBe(false), 5000)
})
