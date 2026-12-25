import { execFile } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, open, readdir, rm, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { pipeline as joined, Readable, Transform, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { createInflateRaw, crc32 } from 'node:zlib'
import yauzl from 'yauzl'
import yazl from 'yazl'

/**
 * The backup zip. A Mac zips with ditto, as it always has. Windows and Linux write and read the same plain zip in
 * JavaScript, streamed, so a backup made on one computer restores on any other.
 */
const run = promisify(execFile)
const mac = process.platform === 'darwin'

/** dir's contents (not dir itself) into the zip at out */
export async function pack(dir: string, out: string): Promise<void> {
  if (mac) await run('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', dir, out])
  else await packPortable(dir, out)
}

/** Something in the archive is not as it was packed. An error of the disk or of permissions is never this one. */
export class Damaged extends Error {}
const damaged = (e: unknown) => ((e as NodeJS.ErrnoException).syscall ? e : new Damaged(e instanceof Error ? e.message : String(e), { cause: e }))

/** the zip's contents into dir, or Damaged when they are not what was packed */
export async function unpack(zip: string, dir: string): Promise<void> {
  if (!mac) return unpackPortable(zip, dir)
  // ditto brings changed bytes out without a word
  await check(zip)
  try {
    await run('/usr/bin/ditto', ['-x', '-k', zip, dir])
  } catch (e) {
    // an older macOS's ditto can't read ZIP64, which Windows and Linux backups use past 4 GB: those are read here instead
    if ((await ends(zip).catch(() => 'other')) !== 'zip64') throw e
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir)
    await unpackPortable(zip, dir)
  }
}

// recordings are already compressed: storing them as they are is as small and much faster
const stored = /\.(m4a|ogg|wav)$/i

export async function packPortable(dir: string, out: string): Promise<void> {
  const zip = new yazl.ZipFile()
  const failed = new Promise<never>((_, reject) => zip.on('error', reject))
  const written = pipeline(zip.outputStream, createWriteStream(out))
  const add = async (rel: string) => {
    for (const e of await readdir(join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) { zip.addEmptyDirectory(r); await add(r) }
      else if (e.isFile()) zip.addFile(join(dir, r), r, { compress: !stored.test(r) })
    }
  }
  try { await add('') } finally { zip.end() }
  await Promise.race([written, failed])
}

/**
 * a name inside the archive as a path inside dir, or an error for one that would land anywhere else (zip slip).
 * No backslash or colon either: Windows reads those as folders, drives and hidden streams.
 */
function inside(dir: string, name: string): string {
  const parts = name.split('/')
  if (/[\\:\0]/.test(name) || name.startsWith('/') || parts.includes('..')) throw new Error(`unsafe name in backup: ${name}`)
  const path = resolve(dir, ...parts)
  if (relative(resolve(dir), path).split(sep).includes('..')) throw new Error(`unsafe name in backup: ${name}`)
  return path
}
const S_IFMT = 0o170000, S_IFLNK = 0o120000

/** where one entry goes in dir, or undefined for one that stays out; folders are made here */
async function place(dir: string, raw: Buffer, attributes: number): Promise<string | undefined> {
  // ditto writes UTF-8 names without the flag that says so, which the spec would read as an old DOS code page
  const name = raw.toString('utf8')
  const path = inside(dir, name)
  // a Mac's extended attributes, which only ditto puts back
  if (name.startsWith('__MACOSX/')) return undefined
  // only plain files and folders come out of a backup: a link could point anywhere on the computer
  if (((attributes >>> 16) & S_IFMT) === S_IFLNK) return undefined
  if (name.endsWith('/')) { await mkdir(path, { recursive: true }); return undefined }
  await mkdir(resolve(path, '..'), { recursive: true })
  return path
}
/** one entry of an archive, as its central directory has it. length: only the low 32 bits of it are to be relied on */
type Packed = { raw: Buffer; attributes: number; crc: number; length: number; read(): Promise<Readable> }
const FOUR_GB = 2 ** 32

async function* entriesOf(file: string): AsyncGenerator<Packed> {
  if (await dittoOver4GB(file)) { yield* dittoEntries(file); return }
  // autoClose (the default) closes the file when the loop ends, by error too. Names are checked in place(), not by yauzl
  const zip = await yauzl.openPromise(file, { lazyEntries: true, decodeStrings: false })
  let listed = 0
  for await (const e of zip.eachEntry()) {
    listed += 46 + e.fileNameLength + e.extraFieldLength + e.fileCommentLength
    yield { raw: e.fileNameRaw, attributes: e.externalFileAttributes, crc: e.crc32, length: e.uncompressedSize, read: async () => {
      // the checksum is of the contents alone; the name is there twice
      if (!(await zip.readLocalFileHeaderPromise(e)).fileName.equals(e.fileNameRaw)) throw new Error('backup entry has two names')
      return zip.openReadStreamPromise(e)
    } }
  }
  // a count that is too low would leave out the rest. All ones: the size is in the ZIP64 record
  const size = (await readAt(file, (await stat(file)).size - 22 - zip.comment.length, 22)).readUInt32LE(12)
  if (size !== FOUR_GB - 1 && size !== listed) throw new Error('not a backup: broken central directory')
}
/** passes an entry's contents on, and fails at the end when they are not the ones that were packed */
function whole(e: Packed): Transform {
  let sum = 0, bytes = 0
  return new Transform({
    transform(chunk: Buffer, _e, done) { sum = crc32(chunk, sum); bytes += chunk.length; done(null, chunk) },
    // sizes past 4 GB may be cut to 32 bits, so compare those bits
    flush(done) { done(sum === e.crc && bytes % FOUR_GB === e.length % FOUR_GB ? null : new Error('backup entry is damaged')) },
  })
}

/** reads the whole archive and writes nothing */
async function check(file: string): Promise<void> {
  try {
    for await (const e of entriesOf(file)) {
      // left out here as in place(): nothing of a meeting is in them
      if (e.raw.toString('utf8').startsWith('__MACOSX/')) continue
      await pipeline(await e.read(), whole(e), new Writable({ write(_chunk, _e, done) { done() } }))
    }
  } catch (e) { throw damaged(e) }
}

export async function unpackPortable(file: string, dir: string): Promise<void> {
  try {
    for await (const e of entriesOf(file)) {
      const path = await place(dir, e.raw, e.attributes)
      // wx: a name that comes twice is refused, never written over
      if (path) await pipeline(await e.read(), whole(e), createWriteStream(path, { flags: 'wx' }))
    }
  } catch (e) { throw damaged(e) }
}

/**
 * An older macOS's ditto has no ZIP64: past 4 GB it keeps only the low 32 bits of each offset, which a reader that follows the spec
 * (yauzl) can't open. A big Mac backup is such a file: over 4 GB with no ZIP64 record before its end record.
 */
async function dittoOver4GB(file: string): Promise<boolean> {
  return (await stat(file)).size >= FOUR_GB && (await ends(file)) === 'plain'
}
/** how a zip with no comment ends: its end record alone, or with the ZIP64 locator right before it */
async function ends(file: string): Promise<'plain' | 'zip64' | 'other'> {
  const size = (await stat(file)).size
  if (size < 42) return 'other'
  const tail = await readAt(file, size - 42, 42)
  if (tail.readUInt32LE(20) !== 0x06054b50) return 'other'
  return tail.readUInt32LE(0) === 0x07064b50 ? 'zip64' : 'plain'
}
async function readAt(file: string, at: number, length: number): Promise<Buffer> {
  const fh = await open(file, 'r')
  try {
    const b = Buffer.alloc(length)
    const { bytesRead } = await fh.read(b, 0, length, at)
    return b.subarray(0, bytesRead)
  } finally { await fh.close() }
}

/** reads such a file from its central directory, finding each true offset by adding back whole 4 GBs */
async function* dittoEntries(file: string): AsyncGenerator<Packed> {
  const size = (await stat(file)).size
  const cdSize = (await readAt(file, size - 22, 22)).readUInt32LE(12)
  // ditto writes no archive comment, so the central directory sits right before the 22-byte end record
  const cdStart = size - 22 - cdSize
  const cd = await readAt(file, cdStart, cdSize)
  // to its end, not by the number of entries: that one has only 16 bits
  for (let p = 0; p < cd.length;) {
    if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('not a backup: broken central directory')
    const method = cd.readUInt16LE(p + 10), crc = cd.readUInt32LE(p + 16), packed = cd.readUInt32LE(p + 20), length = cd.readUInt32LE(p + 24)
    const n = cd.readUInt16LE(p + 28), m = cd.readUInt16LE(p + 30), k = cd.readUInt16LE(p + 32)
    const attributes = cd.readUInt32LE(p + 38), stored = cd.readUInt32LE(p + 42)
    const raw = cd.subarray(p + 46, p + 46 + n)
    p += 46 + n + m + k
    yield { raw, attributes, crc, length, read: async () => {
      if (method !== 0 && method !== 8) throw new Error('not a backup: unknown compression')
      let data: number | undefined
      for (let at = stored; at < cdStart && data === undefined; at += FOUR_GB) {
        const h = await readAt(file, at, 30 + n)
        if (h.length === 30 + n && h.readUInt32LE(0) === 0x04034b50 && h.subarray(30).equals(raw)) data = at + 30 + n + h.readUInt16LE(28)
      }
      if (data === undefined) throw new Error('not a backup: missing entry')
      const from = packed ? createReadStream(file, { start: data, end: data + packed - 1 }) : Readable.from([])
      if (method === 0) return from
      // whatever ends one of the two ends the other; the one who reads hears of an error from the last
      return joined(from, createInflateRaw(), () => {})
    } }
  }
}
