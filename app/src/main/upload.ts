import type { ChildProcess } from 'node:child_process'
import { execFile, spawn } from './childProcess'
import type { FileHandle } from 'node:fs/promises'
import { extname } from 'node:path'
import { audioHelperPath } from './capture'
import type { createAudioUploads } from './audioUpload'
import { inspectAudioUpload } from '../preload/audioUpload/inspect'
import { isSpoken } from '../shared/spoken'
import type { Store } from './store'
import type { AudioUploadFile } from '../shared/audioUpload'
import { uploadSource } from '../shared/fileLanguage'

/** On a Mac their sound comes from panda-audio, which knows more formats; on Windows the window's own reader takes it out. */
const VIDEO = ['mp4', 'mov', 'm4v']
const kind = (path: string) => extname(path).slice(1).toLowerCase()
export const isVideo = (path: string): boolean => VIDEO.includes(kind(path))
export const uploadTypes = (platform: string = process.platform): string[] => ['mp3', 'm4a', 'wav', ...(platform === 'linux' ? [] : VIDEO)]

/** panda-audio's exit code for a file it can open that has no sound in it */
const SILENT = 3

const helperLength = (path: string) => new Promise<number>((resolve, reject) => {
  execFile(audioHelperPath(), ['upload-length', path], { timeout: 60_000, windowsHide: true }, (error, out) => {
    const ms = Number(out)
    if (!error && Number.isFinite(ms) && ms > 0) resolve(ms)
    else reject(new Error((error as { code?: unknown } | null)?.code === SILENT ? 'No sound in this file' : 'Unsupported audio file'))
  })
})

/** How long a file is that panda-audio has to read; undefined: the window reads it itself. */
export async function soundByHelper(path: string, input: FileHandle, size: number): Promise<number | undefined> {
  if (process.platform !== 'darwin') return undefined
  if (isVideo(path)) return helperLength(path)
  if (kind(path) !== 'm4a') return undefined
  // Apple Lossless and other kinds of m4a the window has no decoder for
  const read = async (offset: number, length: number) => {
    const b = Buffer.alloc(length), { bytesRead } = await input.read(b, 0, length, offset)
    if (bytesRead !== length) throw new Error('Audio file changed')
    return b
  }
  try { await inspectAudioUpload({ size, read }, new AbortController().signal, true); return undefined } catch { return helperLength(path) }
}

const reading = new Map<string, ChildProcess>()
/** Called off, or Panda quits: one that waits for a disk that does not answer would never notice by itself. */
export const stopReading = (token: string): void => { reading.get(token)?.kill() }
process.on('exit', () => { for (const child of reading.values()) child.kill() })

/** The file's sound as 16 kHz mono; every track of it, since a screen recording may keep the mic and the computer apart. */
export async function* helperSound(path: string, token = ''): AsyncGenerator<Float32Array> {
  const child = spawn(audioHelperPath(), ['upload-sound', path], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  reading.set(token, child)
  let err = '', finished = false, rest: Buffer = Buffer.alloc(0)
  child.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-500) })
  const closed = new Promise<number | null>((resolve, reject) => { child.on('close', resolve); child.on('error', reject) })
  closed.catch(() => {})
  try {
    for await (const d of child.stdout as AsyncIterable<Buffer>) {
      const b = rest.length ? Buffer.concat([rest, d]) : d, n = b.length - (b.length % 4)
      // copied into its own buffer: a Float32Array needs 4-byte alignment
      if (n) yield new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + n) as ArrayBuffer)
      rest = b.subarray(n)
    }
    const code = await closed
    finished = true
    if (code !== 0) throw new Error(`panda-audio could not read the file (${code}): ${err.trim()}`)
  } finally { if (reading.get(token) === child) reading.delete(token); if (!finished) child.kill() }
}

type Uploads = ReturnType<typeof createAudioUploads>
/** As much as one write takes (audioUpload.ts) */
const BATCH = 65_536

/** Reads the file into the upload, in place of the window. It ends as the window's own reading does: finished or failed. */
export async function feedUpload(uploads: Pick<Uploads, 'write' | 'finish' | 'failed'>, owner: number, token: string, durationMs: number, sound: AsyncIterable<Float32Array>): Promise<void> {
  let done = 0
  try {
    for await (const samples of sound) for (let at = 0; at < samples.length; at += BATCH) {
      const part = samples.subarray(at, at + BATCH)
      done += part.length
      await uploads.write(owner, token, part, Math.min(1, done / 16 / durationMs))
    }
    await uploads.finish(owner, token)
  } catch (e) {
    // called off: the upload is gone, and there is nobody to tell
    await uploads.failed(owner, token, 'read').then(() => console.warn('PANDA', 'the uploaded file could not be read', e), () => {})
  }
}

let picking = false
/** One file at a time also while its length is still being asked for, and none for a window that was reloaded meanwhile. */
export async function pickUpload(select: () => Promise<AudioUploadFile>, still: () => boolean, cancel: (token: string) => Promise<void>): Promise<AudioUploadFile | null> {
  if (picking) throw new Error('Audio upload is busy')
  picking = true
  try {
    const file = await select()
    if (still()) return file
    await cancel(file.token)
    return null
  } finally { picking = false }
}

/** The start of an upload, with the language picked in its window. */
export async function startUpload(uploads: Uploads, store: Pick<Store, 'updateMeeting'>, owner: number, token: unknown, title: unknown, at: unknown, spoken: unknown): Promise<{ size: number; decode: boolean }> {
  const r = await uploads.start(owner, token, title, at)
  if (!r.decode) return r
  const { file, path } = uploads.source(owner, token)
  // the meeting has the token as its id
  if (isSpoken(spoken)) store.updateMeeting(file.token, { sourceId: uploadSource(file.token, spoken) })
  if (file.durationMs == null) return r
  void feedUpload(uploads, owner, file.token, file.durationMs, helperSound(path, file.token))
  return { ...r, decode: false }
}
