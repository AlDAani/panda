import { createHash, type Hash } from 'node:crypto'
import { existsSync, lstatSync, readlinkSync, realpathSync, renameSync, statSync, symlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { OLD_DATABASE } from '../shared/oldNames'

/** Every meeting, note and folder; the recordings are beside it, in meetings/ */
export const DATABASE = 'panda.db'

/** An empty file is no library: SQLite makes one before it writes the first table */
const filled = (path: string) => (statSync(path, { throwIfNoEntry: false })?.size ?? 0) > 0

const isLink = (path: string) => !!lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()
/**
 * The file itself, where the path is a link. On a Mac SQLite goes there by itself; on Windows it keeps the log beside the
 * name it was given, so the one that lies beside the file would be passed over, and the newest meetings with it.
 */
const real = (path: string) => (isLink(path) ? realpathSync(path) : path)

/** The library is a link to a file that can't be reached now, as on a disk that is not connected. */
export class LibraryAway extends Error {
  readonly target: string
  constructor(target: string) { super(`the library is a link to ${target}, which can not be reached`); this.target = target }
}
/** A new library in its place would look as if every meeting were gone, and would stay once the disk is back. */
function reachable(path: string) {
  if (!isLink(path)) return
  try { statSync(path); return } catch { /* it leads nowhere now */ }
  const target = resolve(dirname(path), readlinkSync(path))
  // our own link, left for 1.0.0, says nothing about where a library is
  if (target !== join(dirname(path), DATABASE)) throw new LibraryAway(target)
}

/** Out of the way under a name of its own: it may be the only copy of something, so it is never deleted or written over. */
function setAside(path: string) {
  if (!lstatSync(path, { throwIfNoEntry: false })) return
  let n = Date.now()
  while (existsSync(`${path}.aside-${n}`)) n++
  renameSync(path, `${path}.aside-${n}`)
  console.warn('PANDA', `${path} is no part of the library, so it was set aside`)
}

/**
 * Puts all of a library into its one file. The newest meetings may be only in the log beside it, and a file that is
 * renamed without its log loses them without a word. SQLite gives the log up only when nobody else has the library
 * open, so this also says whether it may be renamed now.
 */
function settle(path: string) {
  const file = real(path), db = new DatabaseSync(file, { timeout: 2000 })
  let mode: unknown
  try { mode = db.prepare('PRAGMA journal_mode = DELETE').get()?.journal_mode } finally { db.close() }
  if (mode !== 'delete' || ['-wal', '-journal'].some((end) => existsSync(file + end))) throw new Error(`it is still in use (${mode})`)
}

/** Whether any of these tables has a row; undefined: it can't be read. */
function holds(path: string, tables: string[]): boolean | undefined {
  try {
    const db = new DatabaseSync(real(path), { readOnly: true, timeout: 2000 })
    try {
      const there = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name)))
      return tables.some((t) => there.has(t) && !!db.prepare(`SELECT 1 FROM ${t} LIMIT 1`).get())
    } finally { db.close() }
  } catch (e) { console.warn('PANDA', `${path} can not be read`, e); return undefined }
}
/** Nothing was ever kept in it. One that was emptied by hand is in use: its log of changes remembers what was deleted. */
const unused = (path: string) => holds(path, ['meetings', 'folders', 'conversation_turns', 'companion_changes']) === false
/** A file of its own under the old name, not the link this version puts there */
const apart = (now: string, before: string) => filled(now) && filled(before) && realpathSync(now) !== realpathSync(before)

/**
 * Where the library is. One from 1.0.0 gets its new name first, in a single rename; when that can't be done now, it is
 * used under its old name and the next start tries again. Called once, before anything opens it. Throws LibraryAway,
 * having changed nothing.
 *
 * There was no 1.0.0 for Windows, so a library under the old name was brought along from a Mac. It gets its new name all the
 * same, and no link: through one, SQLite there would keep a second log of the same library, and the two would ruin it.
 */
export function databaseFile(dir: string, os: string = process.platform): string {
  const now = join(dir, DATABASE), before = join(dir, OLD_DATABASE)
  const found = (path: string) => (os === 'win32' ? real(path) : path)
  reachable(now)
  // the first start made an empty library, and the meetings of 1.0.0 were copied in after it: the empty one makes way
  const spare = apart(now, before) && unused(now) && holds(before, ['meetings']) === true
  if (filled(now) && !spare) return found(now)
  reachable(before)
  try {
    if (spare) settle(now)
    // a log left there by another library would be read as this one's; a link says where the person wants the library
    for (const end of ['', '-wal', '-shm', '-journal']) if (end || filled(before) || !isLink(now)) setAside(now + end)
    if (!filled(before)) return found(now)
    settle(before)
    renameSync(before, now)
  } catch (e) {
    console.warn('PANDA', 'the library keeps its old name for now', e)
    return found(filled(before) ? before : now)
  }
  console.info('PANDA', `the library is ${DATABASE} now`)
  if (os === 'win32') return found(now)
  // 1.0.0, opened again, would see no meetings and start a library of its own; this way it goes on with the same one
  try { symlinkSync(DATABASE, before) } catch (e) { console.warn('PANDA', 'an older Panda will not find the library', e) }
  return now
}

/**
 * What a person would miss of a library, by what it belongs to: the title, notes, lines and folders of each meeting, the
 * name of each folder, the turns of each conversation. What Panda works out by itself is left out, and so is the Trash.
 */
function contents(db: DatabaseSync): Map<string, string> {
  const all = new Map<string, Hash>()
  for (const sql of [
    "SELECT 'meeting ' || id AS item, title FROM meetings WHERE trashed_at IS NULL",
    "SELECT 'meeting ' || meeting_id AS item, 'notes', mine, enhanced FROM notes WHERE mine != '' OR enhanced IS NOT NULL",
    "SELECT 'meeting ' || meeting_id AS item, track, start_ms, text, speaker FROM segments WHERE hidden = 0 ORDER BY meeting_id, start_ms, track, text",
    "SELECT 'meeting ' || meeting_id AS item, 'folder', folder_id FROM folder_meetings ORDER BY meeting_id, folder_id",
    "SELECT 'folder ' || id AS item, name FROM folders",
    "SELECT 'conversation ' || conversation_id AS item, question, answer FROM conversation_turns ORDER BY conversation_id, id",
  ]) {
    for (const row of db.prepare(sql).iterate()) {
      const item = String(row.item)
      // of a meeting in the Trash only its other rows come up
      if (!all.has(item)) { if (item.startsWith('meeting ') && !('title' in row)) continue; all.set(item, createHash('sha256')) }
      all.get(item)!.update(JSON.stringify(Object.values(row)))
    }
  }
  return new Map([...all].map(([item, hash]) => [item, hash.digest('hex')]))
}

/** Changes whenever a library is written to. A log SQLite left empty says nothing. */
const stamp = (path: string) => ['', '-wal'].map((end) => { const s = statSync(path + end, { throwIfNoEntry: false }); return s?.size ? `${s.size}:${s.mtimeMs}` : '' }).join()

/**
 * missing: only there; changed: here too, in another version, and which of the two is the newer one can not be told;
 * state: changes only when something is written there; files: how its files looked then
 */
export type Elsewhere = { missing: number; changed: number; state: string; files: string }

/**
 * What a library of its own under the old name holds that ours does not: a 1.0.0 that found no link wrote it, or the
 * link came back from a copy as a file. Ours is the one in use, and the other stays as it is. Both are read whole, which
 * takes seconds for years of meetings, so not while its files look as they did last time (seen).
 */
export function elsewhere(dir: string, ours: DatabaseSync, seen?: string): Elsewhere | undefined {
  const now = join(dir, DATABASE), before = join(dir, OLD_DATABASE)
  try {
    if (!apart(now, before)) return undefined
    const files = stamp(before)
    if (files === seen) return undefined
    const db = new DatabaseSync(real(before), { readOnly: true, timeout: 2000 })
    let there: Map<string, string>
    try { there = contents(db) } finally { db.close() }
    const here = contents(ours), trashed = new Set(ours.prepare('SELECT id FROM meetings WHERE trashed_at IS NOT NULL').all().map((r) => `meeting ${r.id}`))
    const left = [...there].filter(([item]) => !trashed.has(item))
    const found = {
      missing: left.filter(([item]) => !here.has(item)).length,
      changed: left.filter(([item, hash]) => here.has(item) && here.get(item) !== hash).length,
      state: createHash('sha256').update(JSON.stringify([...there].sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex'),
      files,
    }
    console.warn('PANDA', `a second library, under the old name, is left as it is: ${found.missing} only there, ${found.changed} different there`)
    return found
  } catch (e) { console.warn('PANDA', 'the library under the old name can not be read', e); return undefined }
}
