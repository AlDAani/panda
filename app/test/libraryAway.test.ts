import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { findLibrary, openLibrary } from '../src/main/libraryAway'
import { startFailed } from '../src/main/startQuestion'
import { openStore } from '../src/main/store'
import { setLanguage } from '../src/shared/i18n'
import { OLD_DATABASE } from '../src/shared/oldNames'
import { canLink } from './setup/links'

const ask = vi.hoisted(() => vi.fn())
const end = vi.hoisted(() => ({ relaunch: vi.fn(), exit: vi.fn() }))
vi.mock('electron', () => ({ default: { app: { getPath: () => tmpdir() } }, app: { getPreferredSystemLanguages: () => ['en-JP'], getPath: () => tmpdir(), isPackaged: false, ...end }, dialog: { showMessageBoxSync: ask } }))
let root: string, dir: string, disk: string
const connect = () => { mkdirSync(disk); openStore(join(disk, OLD_DATABASE)).close() }
beforeEach(() => {
  for (const name of ['PANDA_FAKE', 'PANDA_BACKGROUND', 'PANDA_SYSTEM_LANGUAGES']) vi.stubEnv(name, undefined)
  for (const name of ['info', 'warn', 'error'] as const) vi.spyOn(console, name).mockImplementation(() => {})
  root = mkdtempSync(join(tmpdir(), 'panda-away-')); dir = join(root, 'profile'); disk = join(root, 'disk')
  mkdirSync(dir); if (canLink) symlinkSync(join(disk, OLD_DATABASE), join(dir, 'panda.db'))
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); for (const f of [ask, end.relaunch, end.exit]) f.mockReset(); setLanguage('en'); rmSync(root, { recursive: true, force: true }) })

it.skipIf(!canLink)('the disk with the library is asked for until it is there', () => {
  ask.mockReturnValueOnce(0).mockImplementationOnce(() => { connect(); return 0 })
  // on Windows the file the link leads to (databaseFile)
  expect(findLibrary(dir, 'user')).toBe(process.platform === 'win32' ? realpathSync(join(dir, 'panda.db')) : join(dir, 'panda.db'))
  expect(ask).toHaveBeenCalledTimes(2)
  expect(ask.mock.calls[0][0]).toMatchObject({ buttons: ['Try again', 'Quit Panda'], cancelId: 1, message: 'Panda can’t reach your notes', detail: `The file with them belongs in the folder ${disk}. Connect that disk, or put the file back, and try again. Nothing was changed.` })
  expect(readdirSync(dir)).toEqual(['panda.db'])
})

it.skipIf(!canLink).each([['picked in Settings', '{"language":"ru"}', undefined], ['of the computer', undefined, 'ru-RU,en-US']])('in the language %s, which the app has not set yet, and quitting changes nothing', (_whose, settings, computer) => {
  ask.mockReturnValue(1)
  if (settings) writeFileSync(join(dir, 'settings.json'), settings)
  vi.stubEnv('PANDA_SYSTEM_LANGUAGES', computer)
  const before = readdirSync(dir)
  expect(findLibrary(dir, 'login')).toBeUndefined()
  expect(ask.mock.calls).toMatchObject([[{ buttons: ['Попробовать снова', 'Завершить Panda'], detail: expect.stringContaining(`в папке ${disk}.`) }]])
  expect(JSON.stringify(ask.mock.calls)).not.toMatch(/yogurt/i)
  expect(readdirSync(dir)).toEqual(before)
})

it.skipIf(!canLink).each([['an AI app', 'ai-app', undefined], ['a hidden run', 'user', 'PANDA_BACKGROUND'], ['a test', 'user', 'PANDA_FAKE']] as const)('%s asks nobody', (_who, started, env) => {
  if (env) vi.stubEnv(env, '1')
  expect(findLibrary(dir, started)).toBeUndefined()
  expect(ask).not.toHaveBeenCalled()
})

/** another program that has begun to write in the library, and has not finished */
const holdLibrary = (file: string) => { const other = new DatabaseSync(file); other.exec('BEGIN EXCLUSIVE'); return other }
it('a library that another program has locked is waited for, and then the person is asked', () => {
  const file = join(root, 'panda.db'), settings = join(root, 'settings.json'); openStore(file).close()
  let other = holdLibrary(file)
  // held for good: asked, and quitting is an answer
  ask.mockReturnValueOnce(1); const t0 = Date.now()
  expect(openLibrary(file, 'user', settings, 300)).toBeUndefined(); expect(Date.now() - t0).toBeGreaterThanOrEqual(280)
  expect(ask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ buttons: ['Try again', 'Quit Panda'], cancelId: 1, message: 'Panda can’t open your notes', detail: expect.stringContaining(file) }))
  // let go of while it is asked, in the language of the settings
  writeFileSync(settings, '{"language":"ru"}'); ask.mockReset(); ask.mockImplementationOnce(() => { other.close(); return 0 })
  const store = openLibrary(file, 'login', settings, 100)!
  expect(ask.mock.calls).toMatchObject([[{ message: 'Panda не может открыть ваши заметки' }]]); expect(store.meetings({ limit: 1 })).toEqual([])
  // later nothing makes the app stand still
  expect(store.db.prepare('PRAGMA busy_timeout').get()).toEqual({ timeout: 0 }); store.close()
  // nobody to ask: an AI app's start ends
  other = holdLibrary(file); ask.mockReset(); expect(openLibrary(file, 'ai-app', settings, 100)).toBeUndefined(); expect(ask).not.toHaveBeenCalled(); other.close()
})
it('one that Windows does not open yet is tried again, and what is no library is no question of patience', () => {
  const folder = join(root, 'later'), file = join(folder, 'panda.db'), settings = join(root, 'settings.json')
  ask.mockReturnValue(1); let t0 = Date.now()
  expect(openLibrary(file, 'user', settings, 300, 'win32')).toBeUndefined(); expect(Date.now() - t0).toBeGreaterThanOrEqual(280)
  t0 = Date.now(); expect(openLibrary(file, 'user', settings, 5000, 'darwin')).toBeUndefined(); expect(Date.now() - t0).toBeLessThan(2000); expect(ask).toHaveBeenCalledTimes(2)
  ask.mockImplementation(() => { mkdirSync(folder); return 0 }); openLibrary(file, 'user', settings, 100, 'win32')!.close(); expect(existsSync(file)).toBe(true)
  const broken = join(root, 'broken.db'); writeFileSync(broken, 'no library at all, '.repeat(50)); ask.mockReset()
  expect(() => openLibrary(broken, 'user', settings, 100)).toThrow('not a database'); expect(ask).not.toHaveBeenCalled(); expect(readFileSync(broken, 'utf8')).toContain('no library')
})
it('a start that breaks off says so, and leaves no Panda without a window behind', () => {
  ask.mockReturnValueOnce(1); startFailed(new Error('file is not a database'), 'user')
  expect(ask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ buttons: ['Try again', 'Quit Panda'], message: 'Panda couldn’t start', detail: expect.stringMatching(/file is not a database\. .*main\.log/) }))
  expect(end.exit).toHaveBeenLastCalledWith(1); expect(end.relaunch).not.toHaveBeenCalled()
  ask.mockReturnValueOnce(0); startFailed('?', 'login'); expect(end.relaunch).toHaveBeenCalledOnce(); expect(end.exit).toHaveBeenLastCalledWith(0)
  ask.mockReset(); startFailed(new Error('?'), 'ai-app'); expect(ask).not.toHaveBeenCalled(); expect(end.exit).toHaveBeenLastCalledWith(1); expect(end.exit).toHaveBeenCalledTimes(3)
  // with its window open it goes on: a fault at every start would keep the notes from the person for good
  startFailed(new Error('?'), 'user', true); expect(ask).not.toHaveBeenCalled(); expect(end.exit).toHaveBeenCalledTimes(3)
})
