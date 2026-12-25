import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** Windows, where a scanner or a backup has a file open for a moment: what was just written still gets its place, and what is there is not taken for broken. */
const held = vi.hoisted(() => ({ renames: 0, reads: 0, removes: 0, /** the test's own folder, removed after it */ whole: '-', asked: [] as object[], /** this many renames work first, and the three after them do not */ after: undefined as number | undefined,
  take(what: 'renames' | 'reads' | 'removes') { if (what === 'renames' && held.after !== undefined && held.after-- <= 0 && held.after > -4) held.renames = 1; if (held[what] > 0) { held[what]--; throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }) } } }))
vi.mock('node:fs', async (real) => {
  const fs = await real<typeof import('node:fs')>()
  return { ...fs, renameSync: (from: string, to: string) => { held.take('renames'); fs.renameSync(from, to) },
    rmSync: (path: string, o: object) => { if (!String(path).includes('panda-held-') || String(path).endsWith(held.whole)) return fs.rmSync(path, o); held.take('removes'); fs.rmSync(path, o) },
    readFileSync: (path: string, o: 'utf8') => { if (String(path).endsWith('settings.json')) held.take('reads'); return fs.readFileSync(path, o) } }
})
vi.mock('node:fs/promises', async (real) => {
  const fs = await real<typeof import('node:fs/promises')>()
  return { ...fs, rename: async (from: string, to: string) => { held.take('renames'); return fs.rename(from, to) },
    rm: async (path: string, o: object) => { held.asked.push(o); held.take('removes'); return fs.rm(path, o) } }
})
const dialogs = vi.hoisted(() => ({ open: (): unknown => undefined, ask: (_o: object): unknown => undefined }))
const ipc = vi.hoisted(() => new Map<string, (...a: unknown[]) => unknown>())
vi.mock('electron', () => ({ app: { exit() {}, relaunch() {}, getPath: () => tmpdir(), on() {}, getPreferredSystemLanguages: () => ['en-JP'] }, ipcMain: { handle: (n: string, f: (...a: unknown[]) => unknown) => ipc.set(n, f) }, clipboard: {}, dialog: { showSaveDialog: async () => ({ filePath: join(dir, 'notes.md') }), showOpenDialog: () => dialogs.open(), showMessageBoxSync: (o: object) => dialogs.ask(o) },
  Notification: class {}, BrowserWindow: { getAllWindows: () => [] }, nativeTheme: {}, screen: {} }))
import { CLEAN_MIC, createCleanMic } from '../src/main/asr/cleanMic'
import { speedStore } from '../src/main/asr/speedCheck'
import { createAudioUploads } from '../src/main/audioUpload'
import { hookAudioUploads } from '../src/main/audioUploadIpc'
import { exportBackup, importBackup } from '../src/main/backup'
import { deleteMeeting } from '../src/main/deleteMeeting'
import { createHistory } from '../src/main/dictation/history'
import { keepBroken, seedDiscreet } from '../src/main/discreet'
import { ensureFile, fetchResumable, type DownloadDeps } from '../src/main/downloader'
import { dropNow } from '../src/main/heldFile'
import { installHelper, publishPipe } from '../src/main/mcp/paths'
import { beginReminderOnboarding, loadSettings, settingsPatient, updateSettings } from '../src/main/settings'
import { settingsReadable } from '../src/main/settingsHeld'
import { startFailed } from '../src/main/startQuestion'
import { SetupController, type SetupDeps } from '../src/main/setup'
import { hookShare } from '../src/main/share'
import { openStore, type Store } from '../src/main/store'
import { passedMeetings } from '../src/main/voices/passed'
import { loadWindowState, saveWindowState } from '../src/main/windowState'

let dir: string, store: Store
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'panda-held-')); store = openStore(':memory:'); held.renames = held.reads = held.removes = 0; held.asked = []; held.whole = basename(dir)
  vi.stubGlobal('process', new Proxy(process, { get: (o, key) => (key === 'platform' ? 'win32' : Reflect.get(o, key)) }))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); store.close(); rmSync(dir, { recursive: true, force: true }) })

const writes: Record<string, () => Promise<string>> = {
  'a backup': async () => { const out = join(dir, 'out.zip'); await exportBackup({ db: store.db, meetingsDir: dir, out, appVersion: '1' }); return out },
  'an uploaded recording': async () => {
    const path = join(dir, 'Planning.wav'); writeFileSync(path, Buffer.alloc(100))
    const uploads = createAudioUploads({ root: dir, store, recording: () => false, prepared() {}, changed() {}, send() {} }), { token } = await uploads.select(1, path)
    await uploads.start(1, token, 'Planning', Date.now() - 1000); await uploads.write(1, token, new Float32Array(1600), 1); await uploads.finish(1, token)
    return join(dir, token, 'them.wav')
  },
  'saved notes': async () => {
    const m = store.createMeeting({ title: 'Sync', startedAt: 0, endedAt: 1, eventId: null, app: null, attendees: [], state: 'done' })
    hookShare({ store, includeRecordingCredit: () => false, window: () => undefined })
    expect(await ipc.get('share:save')!({}, m.id)).toBe('saved'); return join(dir, 'notes.md')
  },
  'a model': async () => { const file = join(dir, 'model.gguf'); await fetchResumable('https://example.com/m', file, () => {}, new AbortController().signal, () => {}, async () => new Response('data')); return file },
  // the server says that the part is all there is
  'a model that was whole already': async () => { const file = join(dir, 'whole.gguf'); writeFileSync(`${file}.part`, 'data'); await fetchResumable('https://example.com/m', file, () => {}, new AbortController().signal, () => {}, async () => new Response(null, { status: 416 })); return file },
  'the recordings of an import into a folder that is there': async () => {
    const busy = held.renames; held.renames = 0
    const m = store.createMeeting({ title: 'Sync', startedAt: 0, endedAt: 1, eventId: null, app: null, attendees: [], state: 'done' }), from = join(dir, 'from'), to = join(dir, 'to'), zip = join(dir, 'out.zip'), other = openStore(':memory:')
    for (const [folder, sides] of [[from, ['me', 'them']], [to, ['me']]] as const) { mkdirSync(join(folder, m.id), { recursive: true }); for (const side of sides) writeFileSync(join(folder, m.id, `${side}.ogg`), 'sound') }
    await exportBackup({ db: store.db, meetingsDir: from, out: zip, appVersion: '1' }); held.renames = busy
    expect(await importBackup({ db: other.db, meetingsDir: to, zip })).toEqual({ ok: true, added: 1, skipped: 0 }); other.close()
    return join(to, m.id, 'them.ogg')
  },
  'the mic without echo': async () => { const c = createCleanMic(dir), end = { endMs: 100, firstMs: 0, echo: true, failed: false }; c.push(0, new Float32Array(1600)); vi.spyOn(console, 'error').mockImplementation(() => {}); c.finish(end); return join(dir, CLEAN_MIC) },
  'a dictation': async () => { const file = join(dir, 'dictations.json'); createHistory(file).add('Hello', 1); expect(createHistory(file).list()).toMatchObject([{ text: 'Hello' }]); return file },
  'the name AI apps find Panda by': async () => { publishPipe('win32', dir, 'pipe', true); return join(dir, 'mcp.pipe') },
  'whose voices were told apart': async () => { const file = join(dir, 'voices.json'); passedMeetings(file).add('m', 2); expect(passedMeetings(file).version('m')).toBe(2); return file },
  'the place of the window': async () => { const file = join(dir, 'window.json'); saveWindowState(file, { x: 1, y: 2, width: 3, height: 4 }); expect(loadWindowState(file)).toMatchObject({ x: 1 }); return file },
  'settings': async () => { const file = join(dir, 'settings.json'); updateSettings(file, { theme: 'dark' }); return file },
}
it.each(Object.keys(writes))('%s that a scanner still looks at gets its place a moment later', async (what) => {
  held.renames = 2
  expect(existsSync(await writes[what]())).toBe(true); expect(held.renames).toBe(0)
})

it('the time of a speech model that can’t be kept, and a slow one that can’t be deleted, stop nothing', () => {
  const file = join(dir, 'speech-speed.json'), store = speedStore(file), found = { key: 'k', model: 'whisper-small', rtf: {}, at: 1 }
  held.renames = 2; store.save(found); expect(store.load()).toEqual(found)
  held.renames = Infinity; expect(() => store.save({ ...found, key: 'new' })).not.toThrow(); expect(store.load()).toEqual(found)
  const model = join(dir, 'slow.bin'); writeFileSync(model, 'x')
  held.removes = Infinity; expect(dropNow(model)).toBe(false); held.removes = 2; expect(dropNow(model)).toBe(true); expect(existsSync(model)).toBe(false)
})
it('a model that came damaged, or is not needed any more, goes a moment later', async () => {
  const file = join(dir, 'model.gguf'), deps: DownloadDeps = { download: async () => writeFileSync(file, 'damaged'), hashFile: async () => 'another', freeDiskGB: async () => 100 }
  // twice, and each time held for a moment
  const hold = vi.fn(async () => { held.removes = 2; writeFileSync(file, 'damaged') })
  await expect(ensureFile({ url: 'https://example.com/model.gguf', sha256: 'whole', sizeGB: 1, dir }, { ...deps, download: hold })).rejects.toThrow('corrupted twice')
  expect(hold).toHaveBeenCalledTimes(2); expect(held.removes).toBe(0); expect(existsSync(file)).toBe(false)
  for (const end of ['', '.ok', '.part']) writeFileSync(file + end, 'x')
  held.removes = 2; (new SetupController({ modelsDir: dir } as SetupDeps) as unknown as { removeFiles(path: string): void }).removeFiles(file)
  expect(readdirSync(dir)).toEqual([])
})
it('a leftover upload that is held is no reason to refuse the next file, and what is deleted is tried again for a while', async () => {
  const window = { webContents: { id: 1, on() {}, once() {} } }, patient = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }
  mkdirSync(join(dir, '.uploads', 'left'), { recursive: true }); held.removes = 1
  hookAudioUploads({ root: dir, store, recording: () => false, prepared() {}, changed() {}, window: () => window as never, exiting: () => false })
  dialogs.open = vi.fn(async () => ({ canceled: true, filePaths: [] }))
  for (let i = 0; i < 2; i++) expect(await ipc.get('audio-upload:pick')!({ sender: window.webContents })).toBeNull()
  expect(dialogs.open).toHaveBeenCalledTimes(2); expect(held.asked).toEqual([patient])
  const m = store.createMeeting({ title: 'Sync', startedAt: 0, endedAt: 1, eventId: null, app: null, attendees: [], state: 'done' })
  expect(await deleteMeeting(m.id, { store, dirOf: (id) => join(dir, id), cancel() {}, settle: async () => {}, removed() {} })).toBe('deleted'); expect(held.asked).toEqual([patient, patient])
})
it('the copy of panda-mcp gets its place too, and one that does not leaves the old copy and nothing half done', () => {
  const src = join(dir, 'new.exe'), bin = join(dir, 'bin'), dest = join(bin, 'panda-mcp.exe'); writeFileSync(src, 'v1')
  held.renames = 1; expect(installHelper(src, dest, 'win32')).toBe(true); expect(readdirSync(bin)).toEqual(['panda-mcp.exe'])
  writeFileSync(src, 'v2'); held.renames = 1; expect(installHelper(src, dest, 'win32')).toBe(true); expect(readFileSync(dest, 'utf8')).toBe('v2')
  writeFileSync(src, 'v3'); held.renames = Infinity; expect(() => installHelper(src, dest, 'win32')).toThrow('EBUSY')
  expect(readFileSync(dest, 'utf8')).toBe('v2'); expect(readdirSync(bin).filter((f) => f.endsWith('.part'))).toEqual([])
  // the old one stepped aside, and then the new one was held for good: the old one is back, or AI apps would have none
  held.renames = 0; held.after = 1; expect(() => installHelper(src, dest, 'win32')).toThrow('EBUSY'); held.after = undefined
  expect(readFileSync(dest, 'utf8')).toBe('v2')
  // and what a Panda that was ended in the middle left goes at the next start
  writeFileSync(`${dest}.123.part`, 'half'); expect(installHelper(src, dest, 'win32')).toBe(true); expect(readdirSync(bin).filter((f) => f.endsWith('.part'))).toEqual([])
})

const mine = JSON.stringify({ welcomed: true, pandaVisibility: 'stealth' })
it('settings that another program holds are not broken: they are waited for, and stay where they are', () => {
  const file = join(dir, 'settings.json'); writeFileSync(file, mine)
  held.reads = 5; expect(keepBroken(file)).toBe(true); expect(held.reads).toBe(0)
  expect(readdirSync(dir)).toEqual(['settings.json']); expect(readFileSync(file, 'utf8')).toBe(mine)
  // held for good: nothing is put in their place either, and what they said is still known
  held.reads = Infinity; expect(keepBroken(file, 'win32', 3)).toBe(false); expect(loadSettings(file)).toEqual(JSON.parse(mine))
  expect(updateSettings(file, { theme: 'dark' })).toEqual({ ...JSON.parse(mine), theme: 'dark' }); held.reads = 0
  expect(readdirSync(dir)).toEqual(['settings.json']); expect(readFileSync(file, 'utf8')).toBe(mine)
  // a moment's hold is nothing a change or a look goes by
  held.reads = 2; expect(loadSettings(file).welcomed).toBe(true); held.reads = 2; updateSettings(file, { theme: 'dark' }); expect(loadSettings(file)).toMatchObject({ welcomed: true, theme: 'dark' })
  // what was read and is none is set aside there too
  writeFileSync(file, '{"a": '); expect(keepBroken(file)).toBe(true); expect(readFileSync(`${file}.broken`, 'utf8')).toBe('{"a": '); expect(readFileSync(file, 'utf8')).toBe('{}')
})
it('own shortcuts and the mode survive settings that are let go of between two reads', () => {
  const file = join(dir, 'settings.json'), own = { pandaVisibility: 'stealth', hideWhenSharing: true, recordingShortcut: 'F9', openShortcut: 'F8' }; writeFileSync(file, JSON.stringify(own))
  keepBroken(file); held.reads = 3; seedDiscreet(file, 'win32'); expect(loadSettings(file)).toMatchObject(own)
})
it('the first start writes the settings twice, and has ten seconds for a scanner that looks at the first; later a moment has to do', () => {
  const file = join(dir, 'settings.json'), first = () => { beginReminderOnboarding(file, join(dir, 'panda.db')); held.renames = 15; seedDiscreet(file, 'win32') }
  settingsPatient(true); first()
  expect(held.renames).toBe(0); expect(loadSettings(file)).toMatchObject({ reminderOnboarding: 'pending', discreetSeeded: true, hideWhenSharing: true })
  // read in that time too
  held.reads = 15; expect(updateSettings(file, { theme: 'dark' })).toMatchObject({ discreetSeeded: true }); expect(held.reads).toBe(0); expect(loadSettings(file).theme).toBe('dark')
  settingsPatient(false); rmSync(file); expect(first).toThrow('EBUSY')
  // what is thrown at the start ends in a question that names the file (index.ts)
  for (const name of ['PANDA_FAKE', 'PANDA_BACKGROUND', 'PANDA_SYSTEM_LANGUAGES']) vi.stubEnv(name, undefined)
  vi.spyOn(console, 'error').mockImplementation(() => {}); dialogs.ask = vi.fn(() => 1)
  startFailed(Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM', path: `${file}.tmp`, dest: file }), 'user')
  expect(dialogs.ask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'Panda couldn’t start', detail: expect.stringContaining(`using the file ${file},`) })); vi.unstubAllEnvs()
})
it('Panda does not start on a guess: held for longer, the person is asked, and an AI app’s start just ends', () => {
  const file = join(dir, 'settings.json'); writeFileSync(file, mine); for (const name of ['PANDA_FAKE', 'PANDA_BACKGROUND', 'PANDA_SYSTEM_LANGUAGES']) vi.stubEnv(name, undefined)
  held.reads = Infinity; dialogs.ask = vi.fn(() => 1); expect(settingsReadable(file, 'login', 2)).toBe(false)
  expect(dialogs.ask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'Panda can’t read its settings', buttons: ['Try again', 'Quit Panda'], cancelId: 1, detail: expect.stringContaining(file) }))
  dialogs.ask = vi.fn(() => { held.reads = 0; return 0 }); expect(settingsReadable(file, 'user', 2)).toBe(true); expect(dialogs.ask).toHaveBeenCalledOnce()
  dialogs.ask = vi.fn(); expect(settingsReadable(file, 'user', 2)).toBe(true)
  held.reads = Infinity; expect(settingsReadable(file, 'ai-app', 2)).toBe(false)
  vi.stubEnv('PANDA_BACKGROUND', '1'); expect(settingsReadable(file, 'user', 2)).toBe(false); expect(dialogs.ask).not.toHaveBeenCalled()
  expect(readdirSync(dir)).toEqual(['settings.json']); vi.unstubAllEnvs()
})
