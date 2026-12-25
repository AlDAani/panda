import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { heldFile, renameNow, renameSoon } from './heldFile'
import { copyFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { toMarkdownFile } from '../shared/exportNotes'
import { readClean } from '../shared/cleanRead'
import { keepFrontMatter, meetingProperties, noteWithProperties, pandaIdOf } from '../shared/frontMatter'
import { t } from '../shared/i18n'
import { OLD_NOTE_ID } from '../shared/oldNames'
import type { Meeting, Notes, Segment, Store } from './store'
export { keepFrontMatter } from '../shared/frontMatter'

/**
 * A copy of each meeting in a folder the person picked (Obsidian, Dropbox, Google Drive): one Markdown file per meeting,
 * written again when it changes. One way only, so the database never sits in a synced folder. Changes are read from the
 * change log (store.ts), so every write path counts. Files are never deleted: they are the person's copy.
 * When asked for, each side of the meeting's recording goes next to its file, as it was recorded, and is linked from it.
 */

const pad = (n: number) => String(n).padStart(2, '0')
/** under ext4's 255 bytes with " (99).md" and a temp prefix to spare */
const STEM_BYTES = 200
const TITLE_CHARS = 100

/** "YYYY-MM-DD HHmm Title": the date first, so no title can make a reserved Windows name (CON, NUL…) */
export function exportStem(title: string, startedAt: number): string {
  const d = new Date(startedAt)
  const when = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}`
  const clean = title.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  let short = Array.from(clean).slice(0, TITLE_CHARS)
  while (short.length && Buffer.byteLength(`${when} ${short.join('')}`) > STEM_BYTES) short.pop()
  // Windows drops trailing dots and spaces, which would make two names one
  const name = short.join('').replace(/[. ]+$/, '').replace(/^\.+/, '').trim()
  return `${when} ${name || t('Meeting')}`
}

/**
 * The first free name for this meeting: past names other meetings have (any case, as Mac and Windows ignore it) and
 * files someone else put there. onDisk: undefined when no file, else the meeting id in its front matter (null: not ours).
 */
export function pickName(stem: string, id: string, taken: Set<string>, onDisk: (name: string) => string | null | undefined): string {
  for (let i = 1; ; i++) {
    const name = i === 1 ? `${stem}.md` : `${stem} (${i}).md`
    if (taken.has(name.toLowerCase())) continue
    const owner = onDisk(name)
    if (owner === undefined || owner === id) return name
  }
}

/** the meeting id a file of ours carries in its front matter, wherever in it the person put it */
export function idInFile(head: string): string | null {
  return pandaIdOf(head) ?? null
}

const TRACKS = ['me', 'them'] as const
type Track = (typeof TRACKS)[number]
/** the names of a meeting's recordings in the folder, by side */
export type AudioCopies = Partial<Record<Track, string>>

/** "<the note's name> - me.m4a": next to its note in any file list, in the kind of file it was recorded as */
export function audioName(noteName: string, track: Track, source: string): string {
  return `${noteName.slice(0, -'.md'.length)} - ${track}${extname(source)}`
}

const href = (name: string) => encodeURIComponent(name).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))
/**
 * "Recording: You · Them", each a standard Markdown link to the file beside the note: Obsidian plays those like its
 * own [[links]], and every other Markdown app follows them too. Encoded whole, so no title can end the link early.
 */
export function recordingLine(audio: AudioCopies): string {
  const links = TRACKS.flatMap((track) => (audio[track] ? [`[${track === 'me' ? t('You') : t('Them')}](${href(audio[track])})`] : []))
  return links.length ? `${t('Recording')}: ${links.join(' · ')}` : ''
}

/**
 * Export Markdown's file, with the properties of shared/frontMatter.ts. The person's own notes follow the summary.
 */
export function exportMarkdown(m: Meeting, notes: Notes, segments: Segment[], credit: boolean, audio: AudioCopies = {}, folders: string[] = []): string {
  const summary = notes.enhanced != null
  const body = toMarkdownFile(m, summary ? notes.enhanced! : notes.mine, segments, credit, summary ? notes.mine : '', recordingLine(audio))
  const own = meetingProperties({ ...m, eventTitle: m.eventId ? m.eventTitle : null }, folders)
  return noteWithProperties(undefined, own, body)
}

/** Write once a meeting has been quiet for quietMs, but at least every maxMs while it keeps changing */
export class Debounce {
  private first = new Map<string, number>()
  private last = new Map<string, number>()
  constructor(private quietMs: number, private maxMs: number) {}
  touch(id: string, now: number) {
    if (!this.first.has(id)) this.first.set(id, now)
    this.last.set(id, now)
  }
  due(now: number): string[] {
    const out = [...this.last].filter(([id, last]) => now - last >= this.quietMs || now - this.first.get(id)! >= this.maxMs).map(([id]) => id)
    for (const id of out) { this.first.delete(id); this.last.delete(id) }
    return out
  }
  clear() { this.first.clear(); this.last.clear() }
}

type Entry = { name: string; stem: string; hash: string; audio?: AudioCopies; folders?: string[] }
/**
 * names: each folder's name as the files last had it, by folder id. pending: meetings whose change is behind the cursor and
 * not in their file yet, so a quit in between does not lose it; none: 1.0.0 wrote this index, and kept no list of them
 */
type Index = { folder?: string; cursor: number; files: Record<string, Entry>; names: Record<string, string>; pending?: string[] }
export type AutoExportStatus = { failed: boolean }

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const ENTITIES = new Set(['meeting', 'notes', 'segments'])

export function createAutoExporter(d: {
  store: Pick<Store, 'meeting' | 'notes' | 'segments' | 'foldersOf' | 'folderMeetingIds'> & { db: DatabaseSync }
  /** in app data, never in the folder */
  indexFile: string
  /** the chosen folder while turned on */
  folder: () => string | undefined
  credit: () => boolean
  /** its notes are being written: wait for them */
  busy: (id: string) => boolean
  /** the meeting's finished recordings; none while recordings are not asked for */
  audio: (id: string) => Promise<Array<{ track: Track; path: string }>>
  now?: () => number
  quietMs?: number
  maxWaitMs?: number
  status?: (s: AutoExportStatus) => void
  os?: string
}) {
  const now = d.now ?? Date.now
  const debounce = new Debounce(d.quietMs ?? 4000, d.maxWaitMs ?? 60_000)
  /** recording, or notes being written: looked at again each tick */
  const waiting = new Set<string>()
  /** the folder failed: tried again on the next change */
  const retry = new Set<string>()
  let failed = false
  let running: Promise<unknown> = Promise.resolve()

  /** every folder's name as it is now: where turning this on starts from */
  const folderNames = (): Record<string, string> => Object.fromEntries(d.store.db.prepare('SELECT id, name FROM folders').all().map((r) => [String(r.id), String(r.name)]))
  const load = (): Index => {
    try {
      const j = JSON.parse(readFileSync(d.indexFile, 'utf8'))
      return { folder: typeof j.folder === 'string' ? j.folder : undefined, cursor: Number(j.cursor) || 0, files: j.files && typeof j.files === 'object' ? j.files : {},
        names: j.names && typeof j.names === 'object' ? j.names : {}, pending: Array.isArray(j.pending) ? j.pending.map(String) : undefined }
    } catch { return { cursor: 0, files: {}, names: {} } }
  }
  let index = load()
  const pending = new Set<string>()
  const save = () => {
    const tmp = `${d.indexFile}.${randomUUID()}.tmp`
    writeFileSync(tmp, JSON.stringify({ ...index, pending: [...pending] }))
    renameNow(tmp, d.indexFile, d.os)
  }
  const head = () => Number(d.store.db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM companion_changes').get()?.seq ?? 0)
  const setFailed = (on: boolean, err?: unknown) => {
    if (on && !failed) console.error('auto export: could not save to the folder', err)
    if (on !== failed) { failed = on; d.status?.({ failed }) }
  }
  /** a new folder starts with no files of ours */
  const forFolder = (folder: string) => {
    if (index.folder !== folder) { index = { folder, cursor: index.cursor, files: {}, names: index.names }; save() }
  }
  const touch = (id: string) => { pending.add(id); debounce.touch(id, now()) }
  /** the meetings in a folder now, and those whose file still names it */
  const ofFolder = (id: string) => [...d.store.folderMeetingIds(id), ...Object.keys(index.files).filter((k) => index.files[k].folders?.includes(id))]
  /**
   * The meetings a logged folder reaches. It is logged for more than its name: its icon, colour and place in the list,
   * and every folder again when one is made, renamed or deleted. The files carry only the names, so a folder whose
   * name is the one last seen reaches none; a new name, or a folder that is gone, reaches them all.
   */
  const ofLoggedFolder = (id: string): string[] => {
    const name = d.store.db.prepare('SELECT name FROM folders WHERE id = ?').get(id)?.name
    const was = index.names[id]
    if (name === undefined) delete index.names[id]
    else index.names[id] = String(name)
    if (name !== undefined && was === name) return []
    // no name kept for it (an index from before they were kept, or a folder just made): its name may be new, and only
    // a file already written can hold an old one, so those are looked at once and no other meeting is written for it
    return name !== undefined && was === undefined ? ofFolder(id).filter((m) => index.files[m]) : ofFolder(id)
  }

  /** what 1.0.0 had read and may not have written when it quit: it waited up to a minute, and saved the index as it read */
  const unsaved = (): string[] => {
    const at = statSync(d.indexFile, { throwIfNoEntry: false })?.mtimeMs
    if (!index.folder || at === undefined) return []
    return d.store.db.prepare('SELECT entity, entity_id FROM companion_changes WHERE seq <= ? AND at >= ?').all(index.cursor, at - 60_000)
      .flatMap((r) => ENTITIES.has(String(r.entity)) ? [String(r.entity_id)] : String(r.entity).startsWith('folder') ? ofFolder(String(r.entity_id)).filter((m) => index.files[m]) : [])
  }
  const unsure = new Set(index.pending ? [] : unsaved())
  for (const id of index.pending ?? unsure) touch(id)

  /** whose file this is: undefined when there is none, null when it isn't one of ours (or can't be read) */
  const owner = (folder: string, name: string): string | null | undefined => {
    let fd: number
    try { fd = openSync(join(folder, name), 'r') } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : null }
    try {
      const buf = Buffer.alloc(2048), decoder = new TextDecoder('utf-8', { ignoreBOM: true })
      let head = ''
      // Attendee lists and the person's own properties can extend past a single read.
      for (;;) {
        const size = readSync(fd, buf)
        head += decoder.decode(buf.subarray(0, size), { stream: size > 0 })
        if (size === 0 || /\r?\n---[ \t]*\r?\n/.test(head)) return idInFile(head)
        if (!/^---\r?\n/.test(head)) return null
      }
    } catch { return null } finally { closeSync(fd) }
  }

  /**
   * 1.0.0 knows its files by another property (oldNames.ts), so for a meeting changed there it begins "Title (2).md"
   * beside ours, and the list then names that one. The first file has what the person added to it, so it goes on; the
   * other stays as 1.0.0 left it, and is the one 1.0.0 takes up again. undefined: the file named is the first.
   */
  const firstFile = (folder: string, id: string, was: Entry): Entry | undefined => {
    const n = was.name.startsWith(`${was.stem} (`) ? Number(/^\((\d+)\)\.md$/.exec(was.name.slice(was.stem.length + 1))?.[1]) : 1
    for (let i = 1; i < n; i++) {
      const name = i === 1 ? `${was.stem}.md` : `${was.stem} (${i}).md`
      if (owner(folder, name) !== id) continue
      const text = readFileSync(join(folder, name), 'utf8')
      const audio = Object.fromEntries(TRACKS.flatMap((track) => {
        const file = ['.m4a', '.ogg', '.wav'].map((ext) => audioName(name, track, `${track}${ext}`)).find((f) => text.includes(`](${href(f)})`))
        return file ? [[track, file]] : []
      }))
      return { ...was, name, hash: '', audio }
    }
  }

  /** a whole file or none: a syncing app never sees half of one */
  async function whole(file: string, put: (tmp: string) => Promise<void>) {
    const tmp = join(dirname(file), `.${randomUUID()}.panda-tmp`)
    try {
      await put(tmp)
      await rename(tmp, file)
    } catch (e) { await rm(tmp, { force: true }).catch(() => {}); throw e }
  }

  /**
   * A new title: the file goes with it, so links and sync history follow. One that is open in a program that locks it
   * (Windows) stays on the list with its note, and is moved with the next try: a new file now would leave this one behind
   * under the old title for good. false: it can't be moved at all, and a new one is written.
   */
  const move = (from: string, to: string) => renameSoon(from, to, d.os).then(() => true, (e) => { if (heldFile(e, d.os)) throw e; return false })

  /**
   * Each side's recording beside the note, copied again only when its size changed (a resumed meeting). A copy stays,
   * with its link, after its recording is deleted in Panda. A file of that name that isn't ours is left alone,
   * unless it is the same size: then it is ours from before the index was lost. was: brought up to date as each is moved,
   * for what comes after may be held, and the next try has to know them.
   */
  async function copyAudio(dir: string, id: string, noteName: string, was: AudioCopies = {}): Promise<AudioCopies> {
    const sources = await d.audio(id)
    const out: AudioCopies = {}
    const size = (file: string) => stat(file).then((s) => s.size, () => undefined)
    for (const track of TRACKS) {
      const source = sources.find((s) => s.track === track)?.path
      const had = was[track]
      const bytes = source && await size(source)
      if (!source || bytes === undefined) {
        if (had && (await size(join(dir, had))) !== undefined) out[track] = had
        continue
      }
      const name = audioName(noteName, track, source), file = join(dir, name)
      let there = await size(file)
      let ours = had === name
      // a new title: the copy moves with its note
      if (had && !ours && there === undefined) {
        ours = await move(join(dir, had), file)
        if (ours) was[track] = name
        there = await size(file)
      }
      if (there !== bytes) {
        if (there !== undefined && !ours) continue
        await whole(file, (tmp) => copyFile(source, tmp, constants.COPYFILE_FICLONE))
      }
      out[track] = name
    }
    return out
  }

  /** false: not ready yet (or gone); throws when the folder can't be written */
  async function write(folder: string, id: string): Promise<boolean> {
    waiting.delete(id)
    const m = d.store.meeting(id)
    if (!m || m.trashedAt != null || m.state === 'prepared') return false
    if (m.state === 'recording' || d.busy(id)) { waiting.add(id); return false }
    if (!(await stat(folder)).isDirectory()) throw new Error('not a folder')
    const stem = exportStem(m.title, m.startedAt)
    const listed = index.files[id], was = listed && (firstFile(folder, id, listed) ?? listed)
    // the same title keeps its name (and its " (2)"), unless someone else's file has taken that name since
    const held = was && owner(folder, was.name)
    let name = was?.stem === stem && (held === undefined || held === id) ? was.name : undefined
    if (!name) {
      const taken = new Set(Object.entries(index.files).filter(([k]) => k !== id).map(([, e]) => e.name.toLowerCase()))
      name = pickName(stem, id, taken, (n) => owner(folder, n))
    }
    if (basename(name) !== name) throw new Error('bad name')
    const file = join(folder, name)
    const audio = await copyAudio(folder, id, name, was?.audio)
    // the file of ours that is about to be replaced, so the properties the person added to it survive
    const before = was && owner(folder, was.name) === id ? readFileSync(join(folder, was.name), 'utf8') : ''
    const folders = d.store.foldersOf(id)
    const text = exportMarkdown(m, d.store.notes(id), readClean(d.store.segments(id)), d.credit(), audio, folders.map((f) => f.name))
    const hash = digest(text)
    // 1.0.0 did write this one in time, only with the old name of the id: no reason to touch it
    const written = unsure.delete(id) && was?.hash === digest(text.replace(/^panda-id:/m, `${OLD_NOTE_ID}:`))
    // the person's own properties are left out of the hash, so editing them never writes the file again
    if (was?.name === name && (was.hash === hash || written) && owner(folder, name) === id) return true
    if (was && was.name !== name && owner(folder, was.name) === id) await move(join(folder, was.name), file)
    const kept = before ? keepFrontMatter(before, text) : text
    await whole(file, (tmp) => writeFile(tmp, kept, 'utf8'))
    index.files[id] = { name, stem, hash, audio, folders: folders.map((f) => f.id) }
    pending.delete(id)
    save()
    return true
  }

  /** ids: all of them on the list of what is owed */
  async function run(folder: string, ids: string[], progress?: (done: number, total: number) => void) {
    let saved = 0, looked = false, held = 0
    for (const [i, id] of ids.entries()) {
      try {
        const wrote = await write(folder, id)
        retry.delete(id)
        if (!waiting.has(id) && pending.delete(id)) looked = true
        if (wrote) { saved++; if (!held) setFailed(false) }
      } catch (e) {
        // Windows: a note that is open in a program that locks it holds up only itself. When nothing at all goes in, it is the folder
        if (heldFile(e, d.os) && (saved > 0 || held < 3)) { retry.add(id); held++; setFailed(true, e); progress?.(i + 1, ids.length); continue }
        // on the list of what is owed they are already
        for (const rest of ids.slice(i)) retry.add(rest)
        setFailed(true, e)
        return { saved, failed: true }
      }
      progress?.(i + 1, ids.length)
    }
    // one that needed no writing leaves the list on disk only now, or with the next file: at worst it is looked at again
    if (looked) save()
    return { saved, failed: held > 0 }
  }

  const serial = <T>(f: () => Promise<T>): Promise<T> => {
    const p = running.then(f, f)
    running = p.catch(() => {})
    return p
  }

  return {
    /** turned on, or a new folder: only changes from now on (earlier meetings come with saveEarlier) */
    start() {
      const folder = d.folder()
      if (!folder) return
      forFolder(folder)
      index.cursor = head()
      index.names = folderNames()
      waiting.clear(); retry.clear(); pending.clear(); debounce.clear()
      save()
      setFailed(false)
    },
    /** read new changes and write what is due; called every couple of seconds */
    tick: () => serial(async () => {
      const folder = d.folder()
      if (!folder) return
      forFolder(folder)
      const top = head()
      // a log made again from scratch numbers from 1: take it from here
      if (top < index.cursor) { index.cursor = top; save() }
      let moved = false
      if (top > index.cursor) {
        const rows = d.store.db.prepare('SELECT entity, entity_id FROM companion_changes WHERE seq > ? AND seq <= ?').all(index.cursor, top)
        for (const r of rows) {
          const entity = String(r.entity), id = String(r.entity_id)
          // a meeting put into a folder or taken out reaches the folder's meetings; the folder itself only with a new name
          const ids = ENTITIES.has(entity) ? [id] : entity === 'folderMembers' ? ofFolder(id) : entity === 'folder' ? ofLoggedFolder(id) : []
          for (const m of ids) { touch(m); moved = true }
        }
        index.cursor = top
        save()
      }
      const due = new Set([...debounce.due(now()), ...waiting, ...(moved ? retry : [])])
      if (due.size) await run(folder, [...due])
    }),
    /** every meeting outside the Trash, oldest first */
    saveEarlier: async (progress?: (done: number, total: number) => void) => {
      if (!d.folder()) return { saved: 0, failed: false }
      const ids = d.store.db.prepare("SELECT id FROM meetings WHERE trashed_at IS NULL AND state != 'prepared' ORDER BY started_at, rowid").all().map((r) => String(r.id))
      // it is offered once, so they are owed from here on: a quit halfway, or a folder that fails, leaves none behind
      for (const id of ids) pending.add(id)
      save()
      return serial(async () => {
        const folder = d.folder()
        if (!folder) return { saved: 0, failed: false }
        forFolder(folder)
        return run(folder, ids, progress)
      })
    },
    status: (): AutoExportStatus => ({ failed }),
  }
}
