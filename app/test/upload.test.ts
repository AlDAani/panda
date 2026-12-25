import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { existsSync } from 'node:fs'
import { chmod, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, nativeTheme: {}, screen: {}, BrowserWindow: class {} }))
const helper = vi.hoisted(() => ({ path: '' }))
vi.mock('../src/main/capture', () => ({ audioHelperPath: () => helper.path }))
import { feedUpload, helperSound, pickUpload, soundByHelper, startUpload, uploadTypes } from '../src/main/upload'
import { uploadLanguage, uploadReread, uploadSource, uploadSpoken } from '../src/shared/fileLanguage'
import { createAudioUploads } from '../src/main/audioUpload'
import { createSavedTranscriptions } from '../src/main/savedTranscription'
import { createTranscriber, wavBytes } from '../src/main/asr/transcribe'
import { openStore, type Store } from '../src/main/store'
import type { AudioUploadStatus } from '../src/shared/audioUpload'

const mac = process.platform === 'darwin', at = +new Date(2026, 10, 16, 10, 30)
let root: string, store: Store, statuses: AudioUploadStatus[], prepared: string[], uploads: ReturnType<typeof createAudioUploads>
/** panda-audio's two modes: a length, then as much sound */
const pretend = (length: string, sound: string) => writeFile(helper.path, `#!/bin/sh\nif [ "$1" = upload-length ]; then ${length}; else ${sound}; fi\n`)
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'panda-upload-')); helper.path = join(root, 'panda-audio')
  await pretend('echo 2000', 'head -c 128000 /dev/zero'); await chmod(helper.path, 0o755)
  store = openStore(':memory:'); statuses = []; prepared = []
  uploads = createAudioUploads({ root: join(root, 'meetings'), store, recording: () => false, prepared: (id) => prepared.push(id), changed: () => {}, send: (_o, _t, s) => statuses.push(s) })
})
afterEach(async () => { for (const t of uploads.tokens(1)) await uploads.cancel(1, t); store.close(); await rm(root, { recursive: true, force: true }) })
const file = async (name: string, bytes: Uint8Array = Buffer.alloc(64)) => { const p = join(root, name); await writeFile(p, bytes); return p }
const over = () => vi.waitFor(() => expect(['done', 'error']).toContain(statuses.at(-1)?.phase))

it('offers videos on a Mac and on Windows', () => {
  expect(uploadTypes('darwin')).toEqual(['mp3', 'm4a', 'wav', 'mp4', 'mov', 'm4v']); expect(uploadTypes('win32')).toEqual(uploadTypes('darwin')); expect(uploadTypes('linux')).toEqual(['mp3', 'm4a', 'wav'])
})
it.runIf(mac)('a video becomes a note with its sound, in the language picked', async () => {
  const f = await uploads.select(1, await file('Планёрка.MP4'))
  expect(f).toMatchObject({ title: 'Планёрка', durationMs: 2000 })
  // the window is not asked to read it
  expect(await startUpload(uploads, store, 1, f.token, f.title, at, 'ru')).toMatchObject({ decode: false })
  await over()
  expect(statuses.at(-1)?.phase).toBe('done'); expect(prepared).toEqual([f.token])
  expect(store.meeting(f.token)).toMatchObject({ durationMs: 2000, startedAt: at, endedAt: at + 2000, source: 'audio-file' })
  expect((await readFile(join(root, 'meetings', f.token, 'them.wav'))).length).toBe(44 + 64_000)
  expect(uploadLanguage(store.meeting(f.token))).toBe('ru')
})
it.runIf(mac)('says when a video has no sound, and takes no broken one', async () => {
  await pretend('exit 3', 'exit 3'); await expect(uploads.select(1, await file('a.mov'))).rejects.toThrow('No sound in this file')
  await pretend('exit 1', 'exit 1'); await expect(uploads.select(1, await file('a.mov'))).rejects.toThrow('Unsupported audio file')
  await pretend('echo 90000000', 'exit 1'); await expect(uploads.select(1, await file('a.mov'))).rejects.toThrow('Unsupported audio file')
  await expect(uploads.select(1, await file('a.mkv'))).rejects.toThrow('Unsupported audio format')
  // nothing of them is left in the way
  await pretend('echo 2000', 'head -c 128000 /dev/zero'); expect((await uploads.select(1, await file('b.mov'))).durationMs).toBe(2000)
})
it.runIf(mac)('a file that breaks off is an error, not a shorter note', async () => {
  await pretend('echo 2000', 'head -c 6400 /dev/zero; exit 1')
  const f = await uploads.select(1, await file('a.mp4')); await startUpload(uploads, store, 1, f.token, 'a', at, undefined); await over()
  expect(statuses.at(-1)).toMatchObject({ phase: 'error', error: 'read' }); expect(prepared).toEqual([])
  // it is out of the way: another file is taken, and nothing of the broken one stays on the disk
  await vi.waitFor(() => expect(uploads.tokens(1)).toEqual([])); await vi.waitFor(() => expect(existsSync(join(root, 'meetings', '.uploads', f.token))).toBe(false))
  expect(store.meeting(f.token)?.transcriptionState).toBe('error')
  await pretend('echo 2000', 'head -c 128000 /dev/zero'); expect((await uploads.select(1, await file('b.mp4'))).name).toBe('b.mp4')
})
it.runIf(mac)('the window reads what it can, and panda-audio the m4a it cannot', async () => {
  const by = async (p: string) => { const h = await open(p); try { return await soundByHelper(p, h, (await h.stat()).size) } finally { await h.close() } }
  expect(await by(await file('a.wav', wavBytes(new Float32Array(320))))).toBeUndefined(); expect(await by(await file('a.mp3'))).toBeUndefined()
  expect(await by(await file('lossless.m4a'))).toBe(2000)
  expect(await by(await file('plain.m4a', wavBytes(new Float32Array(320))))).toBeUndefined()
  const f = await uploads.select(1, await file('b.wav', wavBytes(new Float32Array(320))))
  expect(await startUpload(uploads, store, 1, f.token, 'b', at, 'multi')).toMatchObject({ decode: true })
})
it.runIf(mac)('calling it off stops panda-audio and leaves no trace of the sound', async () => {
  await pretend('echo 2000', 'exec yes')
  const f = await uploads.select(1, await file('a.mp4')); await startUpload(uploads, store, 1, f.token, 'a', at, 'ru')
  await vi.waitFor(() => expect(statuses.some((s) => s.fraction)).toBe(true))
  await uploads.cancel(1, f.token); expect(prepared).toEqual([]); expect(uploads.tokens(1)).toEqual([])
})
it.runIf(mac)('calling it off stops panda-audio also while it waits for a disk', async () => {
  const pid = join(root, 'pid'); await pretend('echo 2000', `echo $$ > '${pid}'; exec sleep 30`)
  const f = await uploads.select(1, await file('a.mp4')); await startUpload(uploads, store, 1, f.token, 'a', at, 'ru')
  const running = async () => { try { process.kill(Number(await readFile(pid, 'utf8')), 0); return true } catch { return false } }
  await vi.waitFor(async () => expect(await running()).toBe(true)); await uploads.cancel(1, f.token); await vi.waitFor(async () => expect(await running()).toBe(false))
})
it('takes one file at a time while its length is asked for, and none for a window reloaded meanwhile', async () => {
  const f = { token: 't' } as never, cancel = vi.fn(async () => {}); let go!: () => void
  const first = pickUpload(() => new Promise((r) => { go = () => r(f) }), () => true, cancel)
  await expect(pickUpload(async () => f, () => true, cancel)).rejects.toThrow('busy'); go(); expect(await first).toBe(f); expect(cancel).not.toHaveBeenCalled()
  expect(await pickUpload(async () => f, () => false, cancel)).toBeNull(); expect(cancel).toHaveBeenCalledWith('t')
  await expect(pickUpload(async () => { throw new Error('No sound') }, () => true, cancel)).rejects.toThrow('No sound'); expect(await pickUpload(async () => f, () => true, cancel)).toBe(f)
})
it('writes long pieces in batches the upload takes', async () => {
  const sizes: number[] = [], finish = vi.fn(async () => {}), failed = vi.fn(async () => {})
  await feedUpload({ write: async (_o, _t, x, fraction) => { sizes.push((x as Float32Array).length); expect(fraction).toBeLessThanOrEqual(1) }, finish, failed }, 1, 't', 1, (async function* () { yield new Float32Array(150_000) })())
  expect(sizes).toEqual([65_536, 65_536, 18_928]); expect(finish).toHaveBeenCalledOnce(); expect(failed).not.toHaveBeenCalled()
})
it('a helper that is not there is an error', async () => {
  helper.path = join(root, 'nothing'); await expect((async () => { for await (const _ of helperSound('x')) void _ })()).rejects.toThrow()
})
it('keeps the language with the note, and a later choice replaces it', () => {
  expect(uploadLanguage({ sourceId: uploadSource('x', 'ru') })).toBe('ru'); expect(uploadLanguage({ sourceId: uploadSource('x', 'multi') })).toBeNull()
  for (const sourceId of [undefined, 'phone:x', 'granola:ru:x', 'upload:xx:y']) expect(uploadLanguage({ sourceId })).toBeUndefined()
  expect(uploadReread({ id: 'x', sourceId: uploadSource('x', 'ru') }, 'en')).toEqual({ sourceId: 'upload:en:x' })
  expect(uploadReread({ id: 'x' }, 'en')).toEqual({}); expect(uploadReread({ id: 'x', sourceId: uploadSource('x', 'ru') }, null)).toEqual({})
})
it('the transcriber is told the language, also when the file is read again', async () => {
  let silent = false
  const told: unknown[] = [], id = store.createMeeting({ title: 'a', source: 'audio-file', startedAt: at, endedAt: at + 1, eventId: null, app: null, attendees: [], state: 'stopped', transcriptionPending: true }).id
  store.updateMeeting(id, { sourceId: uploadSource(id, 'ru') })
  const saved = createSavedTranscriptions({ store, ready: () => true, recording: () => false, tracks: async () => ({ them: (async function* () {})() }), changed: () => {}, summarize: () => {},
    transcribe: async (m, _t, o) => { told.push(o.language); const line = { meetingId: m, track: 'them' as const, startMs: 0, endMs: 1, text: 'да', speaker: null }; if (silent) return true; if (o.save) o.save([line]); else store.addSegments([line]); return true } })
  const read = async (n: number) => { await vi.waitFor(() => expect(told).toHaveLength(n)); await vi.waitFor(() => expect(store.meeting(id)?.transcriptionState).toBe('done')) }
  await saved.start(id); await read(1); await saved.start(id, true, 'en'); await read(2); await saved.start(id, true); await read(3)
  expect(told).toEqual(['ru', 'en', 'en'])
  // one that finds nothing leaves the transcript, and its language with it
  silent = true; await saved.start(id, true, 'de'); await read(4); expect(uploadSpoken(store.meeting(id))).toBe('en'); expect(store.segments(id)).toHaveLength(1)
})
it('a language only whisper reads asks for the bigger one, when it is picked for a file too', async () => {
  const asked: string[] = [], target = { url: async () => 'http://x', timeoutMs: () => 1000 }
  const reads = async (language: string) => createTranscriber({ ...target, language: () => language, parakeet: { ...target, onUncovered: (l: string) => asked.push(l) }, fetchFn: async () => new Response(JSON.stringify({ text: 'merhaba arkadaşlar', language, segments: [] })) } as never)({ track: 'them', startMs: 0, endMs: 2000, samples: new Float32Array(32_000).fill(0.1) } as never).catch(() => {})
  await reads('tr'); expect(asked).toEqual(['turkish']); await reads('ru'); expect(asked).toEqual(['turkish'])
})

it('Windows leaves every file to the window, which says itself when a video has no sound', async () => {
  const actual = process
  vi.stubGlobal('process', new Proxy(actual, { get: (o, key) => (key === 'platform' ? 'win32' : Reflect.get(o, key)) }))
  try {
    const f = await uploads.select(1, await file('Планёрка.mp4')); expect(f.durationMs).toBeUndefined()
    expect(await startUpload(uploads, store, 1, f.token, f.title, at, 'ru')).toMatchObject({ decode: true })
    await uploads.failed(1, f.token, 'silent'); expect(statuses.at(-1)).toMatchObject({ phase: 'error', error: 'silent' })
  } finally { vi.unstubAllGlobals() }
})
