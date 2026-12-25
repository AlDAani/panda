import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { databaseFile, elsewhere, LibraryAway } from '../src/main/database'
import { beginReminderOnboarding, loadSettings } from '../src/main/settings'
import { openStore } from '../src/main/store'
import { canLink } from './setup/links'

vi.mock('node:fs', async original => { const fs = await original<typeof import('node:fs')>(); return { ...fs, symlinkSync: vi.fn(fs.symlinkSync) } })

const dirs: string[] = []
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'panda-database-')); dirs.push(d); return d }
const base = { endedAt: 2000, eventId: null, app: null, attendees: [{ name: 'Ann Lee', email: 'ann@example.com' }], state: 'done' as const }
const LOGS = ['', '-wal', '-shm']
/** There the library gets its new name and no link: no 1.0.0 is there to be led to it (databaseFile) */
const WINDOWS = process.platform === 'win32'

/** A library as an app that was killed leaves it: the meetings are only in the log beside the file. */
function killed(name: string, titles: string[]) {
  const live = temp(), dir = temp(), store = openStore(join(live, name))
  store.db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA wal_autocheckpoint = 0')
  const folder = titles.length ? store.createFolder('Team') : undefined
  for (const [i, title] of titles.entries()) {
    const m = store.createMeeting({ ...base, title, startedAt: i })
    store.setNotes(m.id, { mine: `my ${title}`, enhanced: `## ${title}` })
    store.addSegments([{ meetingId: m.id, track: 'them', startMs: 0, endMs: 900, text: `about ${title}`, speaker: 'Bo Park' }])
    store.addToFolder(folder!.id, m.id)
  }
  for (const end of LOGS) copyFileSync(join(live, name + end), join(dir, name + end))
  store.close()
  return dir
}
/** every row of every table; reading goes through a copy, so that the library itself is only looked at */
function rows(file: string) {
  const at = realpathSync(file), copy = join(temp(), 'copy.db')
  for (const end of [...LOGS, '-journal']) if (existsSync(at + end)) copyFileSync(at + end, copy + end)
  const db = new DatabaseSync(copy)
  try {
    expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(r => String(r.name))
    return Object.fromEntries(tables.map(t => [t, db.prepare(`SELECT * FROM "${t}"`).all()]))
  } finally { db.close() }
}
const titles = (file: string) => (rows(file).meetings ?? []).map(m => m.title)
const listing = (dir: string) => readdirSync(dir).sort()
/** what the library under the old name holds that the one in use does not */
function apart(dir: string, seen?: string) {
  const ours = openStore(join(dir, 'panda.db'))
  try { return elsewhere(dir, ours.db, seen) } finally { ours.close() }
}
const start = (dir: string, stop?: number) => spawnSync(process.execPath, ['--no-warnings', join(__dirname, 'databaseStart.mjs'), dir, ...stop ? [String(stop)] : []], { encoding: 'utf8' })

const OLD = ['Budget', 'Roadmap', 'Hiring']
let source: string, all: ReturnType<typeof rows>, kept: string[]
const remove = (list: string[]) => list.splice(0).forEach(d => { chmodSync(d, 0o755); rmSync(d, { recursive: true, force: true }) })
/** a fresh profile of 1.0.0 */
const profile = () => { const dir = temp(); for (const end of LOGS) copyFileSync(join(source, `yogurt.db${end}`), join(dir, `yogurt.db${end}`)); return dir }
beforeAll(() => { source = killed('yogurt.db', OLD); all = rows(join(source, 'yogurt.db')); kept = dirs.splice(0) })
afterAll(() => remove(kept))
beforeEach(() => { for (const name of ['info', 'warn'] as const) vi.spyOn(console, name).mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks(); remove(dirs) })

/** the library is whole under the new name, alone, and an older Panda is led to it */
function moved(dir: string) {
  const now = join(dir, 'panda.db')
  expect(rows(now)).toEqual(all)
  expect(lstatSync(now).isFile()).toBe(true)
  expect(existsSync(`${now}-wal`)).toBe(false)
  expect(['-wal', '-shm', '-journal'].filter(end => existsSync(join(dir, `yogurt.db${end}`)))).toEqual([])
}
const linked = (dir: string) => (WINDOWS ? expect(listing(dir)).not.toContain('yogurt.db') : expect(readlinkSync(join(dir, 'yogurt.db'))).toBe('panda.db'))
/** what is said of a library that is a link of the person's own: on Windows the file itself */
const led = (dir: string) => (WINDOWS ? realpathSync(join(dir, 'panda.db')) : join(dir, 'panda.db'))

describe('the library of 1.0.0', () => {
  it('has its newest meetings only in the log, or this file would test nothing', () => {
    const alone = temp()
    copyFileSync(join(source, 'yogurt.db'), join(alone, 'yogurt.db'))
    expect(titles(join(alone, 'yogurt.db'))).toEqual([])
    expect(titles(join(source, 'yogurt.db'))).toEqual(OLD)
  })

  it('gets its new name with every row, and a link under the old one; the next start changes nothing', () => {
    const dir = profile(), files = WINDOWS ? ['panda.db'] : ['panda.db', 'yogurt.db']
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    moved(dir); linked(dir)
    expect(listing(dir)).toEqual(files)
    const { ino, mtimeMs } = statSync(join(dir, 'panda.db'))
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    expect(statSync(join(dir, 'panda.db'))).toMatchObject({ ino, mtimeMs })
    expect(listing(dir)).toEqual(files)
  })

  // on Windows SQLite gives each name a log of its own: that is why no link is made there
  it.skipIf(WINDOWS)('is the same one for a 1.0.0 that is opened again, and what that one writes is here afterwards', () => {
    const dir = profile()
    databaseFile(dir)
    const older = openStore(join(dir, 'yogurt.db')), ours = openStore(join(dir, 'panda.db'))
    try {
      older.createMeeting({ ...base, title: 'Written by the older one', startedAt: 9 })
      expect(ours.meetings({ limit: 10 }).map(m => m.title)).toContain('Written by the older one')
      // as if the older one was killed there and then
      expect(listing(dir)).toEqual(['panda.db', 'panda.db-shm', 'panda.db-wal', 'yogurt.db'])
      const after = temp()
      for (const end of LOGS) copyFileSync(join(dir, `panda.db${end}`), join(after, `panda.db${end}`))
      symlinkSync('panda.db', join(after, 'yogurt.db'))
      expect(databaseFile(after)).toBe(join(after, 'panda.db'))
      expect(titles(join(after, 'panda.db'))).toEqual([...OLD, 'Written by the older one'])
      expect(apart(after)).toBeUndefined()
    } finally { older.close(); ours.close() }
  })

  it('is whole without the way back too, where a link can not be made: on a disk that has none', () => {
    const dir = profile()
    vi.mocked(symlinkSync).mockImplementationOnce(() => { throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' }) })
    expect(databaseFile(dir, 'darwin')).toBe(join(dir, 'panda.db'))
    moved(dir)
    expect(listing(dir)).toEqual(['panda.db'])
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
  })

  it('brought along from a Mac to Windows it gets its new name, and no link is tried', () => {
    const dir = profile()
    vi.mocked(symlinkSync).mockClear()
    for (let i = 0; i < 2; i++) expect(databaseFile(dir, 'win32')).toBe(join(dir, 'panda.db'))
    moved(dir)
    expect(listing(dir)).toEqual(['panda.db'])
    expect(symlinkSync).not.toHaveBeenCalled()
  })

  // every step there is, in the plain case and in the one with something in the way
  it.each([
    // opened, log written in, closed, renamed, linked (not on Windows)
    ['alone', 5, []],
    // and three files set aside before that
    ['with an empty panda.db and the log of another library in its way', 8, ['panda.db-shm.aside-', 'panda.db-wal.aside-', 'panda.db.aside-']],
    // both looked into (the tables, four of them there, and one), the unused one put in one file and set aside
    ['with a panda.db nothing was ever kept in', 23, ['panda.db.aside-']],
  ] as const)('survives being killed after any step: %s', (way, steps, aside) => {
    const other = way === 'alone' ? undefined : way.includes('nothing') ? killed('panda.db', []) : killed('panda.db', ['Foreign'])
    const make = () => {
      const dir = profile()
      if (other) { writeFileSync(join(dir, 'panda.db'), ''); for (const end of way.includes('nothing') ? LOGS : ['-wal', '-shm']) copyFileSync(join(other, `panda.db${end}`), join(dir, `panda.db${end}`)) }
      return dir
    }
    let stop = 0
    for (;;) {
      const dir = make(), run = start(dir, ++stop)
      if (!run.stdout.endsWith('\nkilled')) { expect([run.status, run.stdout.split('\n').at(-1)]).toEqual([0, join(dir, 'panda.db')]); moved(dir); linked(dir); break }
      expect([run.status, run.signal]).toEqual(WINDOWS ? [1, null] : [null, 'SIGKILL'])
      // whichever name it has just then, it is all there: 1.0.0 opens the old one, and this version either
      const has = [join(dir, 'yogurt.db'), join(dir, 'panda.db')].find(f => existsSync(f) && statSync(f).size > 0)!
      expect(rows(has)).toEqual(all)
      expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
      moved(dir)
      expect(listing(dir).filter(f => f.includes('.aside-')).map(f => f.replace(/\d+$/, ''))).toEqual(aside)
    }
    expect(stop - 1).toBe(WINDOWS ? steps - 1 : steps)
    // two dozen starts of a program, each on a fresh profile
  }, WINDOWS ? 240_000 : 60_000)

  it.each(['writes to', 'only reads'])('keeps its old name while something else %s it, and gets the new one at the next start', how => {
    const dir = profile(), old = join(dir, 'yogurt.db')
    const other = new DatabaseSync(old, { readOnly: how === 'only reads' })
    try {
      expect(other.prepare('SELECT count(*) AS n FROM meetings').get()).toEqual({ n: OLD.length })
      expect(databaseFile(dir)).toBe(old)
      expect(existsSync(join(dir, 'panda.db'))).toBe(false)
      expect(rows(old)).toEqual(all)
      // the app opens it under that name, beside the other one
      const store = openStore(old)
      expect(store.meetings({ limit: 10 })).toHaveLength(OLD.length)
      store.close()
    } finally { other.close() }
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    moved(dir); linked(dir)
  }, 60_000)

  it('finishes what a write that was cut off left behind before it is renamed', () => {
    const dir = temp(), live = temp()
    const store = openStore(join(live, 'yogurt.db'))
    store.createMeeting({ ...base, title: 'Whole', startedAt: 1 })
    // without a log beside it, SQLite keeps the pages it is about to change in a journal
    store.db.exec("PRAGMA journal_mode = DELETE; PRAGMA cache_size = 1; BEGIN; UPDATE meetings SET title = 'Half'")
    for (let i = 0; i < 400; i++) store.createMeeting({ ...base, title: `Half ${i}`, startedAt: i })
    for (const end of ['', '-journal']) copyFileSync(join(live, `yogurt.db${end}`), join(dir, `yogurt.db${end}`))
    store.db.exec('ROLLBACK'); store.close()
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    expect(titles(join(dir, 'panda.db'))).toEqual(['Whole'])
  })

  it.skipIf(!canLink)('may be a link the person made to another place: the link gets the new name, the file stays there', () => {
    const dir = temp(), elsewhere = profile()
    symlinkSync(join(elsewhere, 'yogurt.db'), join(dir, 'yogurt.db'))
    expect(databaseFile(dir)).toBe(led(dir))
    expect(readlinkSync(join(dir, 'panda.db'))).toBe(join(elsewhere, 'yogurt.db'))
    expect(rows(join(dir, 'panda.db'))).toEqual(all)
    linked(dir)
  })

  it.skipIf(!canLink).each(WINDOWS ? ['win32'] : ['darwin', 'win32'])('a link to a library whose log lies beside it, there: the app sees the newest meetings too (%s)', os => {
    const dir = temp(), there = killed('notes.db', OLD)
    symlinkSync(join(there, 'notes.db'), join(dir, 'panda.db'))
    const file = databaseFile(dir, os), store = openStore(file)
    expect(file).toBe(os === 'win32' ? realpathSync(join(there, 'notes.db')) : join(dir, 'panda.db'))
    try { expect(store.meetings({ limit: 10 }).map(m => m.title)).toEqual([...OLD].reverse()) } finally { store.close() }
    expect(listing(dir)).toEqual(['panda.db'])
  })

  it.skipIf(!canLink).each(['yogurt.db', 'panda.db'])('on a disk that is away it is waited for, and nothing is made in its place: %s', name => {
    const dir = temp(), disk = profile(), away = join(temp(), 'away')
    symlinkSync(join(disk, 'yogurt.db'), join(dir, 'yogurt.db'))
    if (name === 'panda.db') databaseFile(dir)
    renameSync(disk, away)
    const before = listing(dir)
    for (let i = 0; i < 2; i++) {
      let said: unknown
      try { databaseFile(dir) } catch (e) { said = e }
      expect(said).toBeInstanceOf(LibraryAway)
      expect((said as LibraryAway).target).toBe(join(disk, 'yogurt.db'))
      expect(listing(dir)).toEqual(before)
    }
    renameSync(away, disk)
    expect(databaseFile(dir)).toBe(led(dir))
    expect(rows(join(dir, 'panda.db'))).toEqual(all)
    linked(dir)
  })

  it.skipIf(!canLink)('a link to an empty file says where a new library belongs, and stays', () => {
    const dir = temp(), disk = temp()
    writeFileSync(join(disk, 'notes.db'), ''); symlinkSync(join(disk, 'notes.db'), join(dir, 'panda.db'))
    openStore(databaseFile(dir)).close()
    expect(readlinkSync(join(dir, 'panda.db'))).toBe(join(disk, 'notes.db'))
    expect(statSync(join(disk, 'notes.db')).size).toBeGreaterThan(0)
  })

  it('keeps its name when it is damaged, and nothing of it is thrown away', () => {
    const dir = profile(), old = join(dir, 'yogurt.db')
    writeFileSync(old, Buffer.alloc(statSync(old).size, 'no database '))
    expect(databaseFile(dir)).toBe(old)
    expect(listing(dir).filter(f => f.startsWith('panda.db'))).toEqual([])
    expect(lstatSync(old).isFile()).toBe(true)
    // what the log held is still in one of its files: SQLite may write it into the main one as it closes
    const left = Buffer.concat(listing(dir).map(f => readFileSync(join(dir, f))))
    for (const title of OLD) expect(left.includes(`my ${title}`)).toBe(true)
    // without a log not a byte changes
    const alone = temp()
    writeFileSync(join(alone, 'yogurt.db'), 'no database at all')
    expect(databaseFile(alone)).toBe(join(alone, 'yogurt.db'))
    expect(listing(alone)).toEqual(['yogurt.db'])
    expect(readFileSync(join(alone, 'yogurt.db'), 'utf8')).toBe('no database at all')
  })

  // Windows has no such mode for a folder
  it.skipIf(WINDOWS).each(['with a log', 'closed properly'])('stays where it is in a folder that can not be written to: %s', how => {
    const dir = profile(), old = join(dir, 'yogurt.db')
    if (how === 'closed properly') { const db = new DatabaseSync(old); db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); db.close() }
    chmodSync(dir, 0o555)
    const before = listing(dir)
    expect(databaseFile(dir)).toBe(old)
    expect(listing(dir)).toEqual(before)
    expect(rows(old)).toEqual(all)
    chmodSync(dir, 0o755)
  })
})

describe('what lies under the new name already', () => {
  it('an empty file and the log of another library are set aside, not read and not deleted', () => {
    const dir = profile(), other = killed('panda.db', ['Foreign'])
    writeFileSync(join(dir, 'panda.db'), '')
    for (const end of ['-wal', '-shm']) copyFileSync(join(other, `panda.db${end}`), join(dir, `panda.db${end}`))
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    moved(dir); linked(dir)
    const aside = (end: string) => listing(dir).filter(f => f.startsWith(`panda.db${end}.aside-`))
    for (const end of LOGS) expect(aside(end)).toHaveLength(1)
    expect(readFileSync(join(dir, aside('-wal')[0]))).toEqual(readFileSync(join(other, 'panda.db-wal')))
  })

  it('a journal of another library is set aside: SQLite would write its pages into this one', () => {
    const dir = profile(), live = temp(), other = new DatabaseSync(join(live, 'other.db'))
    other.exec(`PRAGMA cache_size = 1; CREATE TABLE t (x TEXT);
      WITH n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 400) INSERT INTO t SELECT 'other' || i || hex(randomblob(200)) FROM n;
      BEGIN; UPDATE t SET x = 'changed' || x`)
    copyFileSync(join(live, 'other.db-journal'), join(dir, 'panda.db-journal'))
    other.exec('ROLLBACK'); other.close()
    const journal = readFileSync(join(dir, 'panda.db-journal'))
    // hot: it says how many pages it would put back
    expect(journal.subarray(0, 8).toString('hex')).toBe('d9d505f920a163d7')
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    moved(dir); linked(dir)
    const kept = listing(dir).filter(f => f.startsWith('panda.db-journal'))
    expect(kept).toEqual([expect.stringMatching(/^panda\.db-journal\.aside-\d+$/)])
    expect(readFileSync(join(dir, kept[0]))).toEqual(journal)
  })

  it('a library nothing was ever kept in makes way for one with meetings, copied in after the first start', () => {
    const dir = profile()
    openStore(join(dir, 'panda.db')).close()
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    moved(dir); linked(dir)
    const aside = listing(dir).filter(f => f.includes('.aside-'))
    expect(aside).toEqual([expect.stringMatching(/^panda\.db\.aside-\d+$/)])
    expect(titles(join(dir, aside[0]))).toEqual([])
  })

  it.each<[string, (s: ReturnType<typeof openStore>) => void]>([
    ['a folder', s => { s.createFolder('Team') }],
    ['a meeting deleted for good', s => { const m = s.createMeeting({ ...base, title: 'Gone', startedAt: 1 }); s.db.prepare('DELETE FROM meetings WHERE id = ?').run(m.id) }],
    ['a chat', s => { s.db.exec("INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('c', '', 1, 1); INSERT INTO conversation_turns (conversation_id, question, answer, asked_at) VALUES ('c', 'What?', '', 1)") }],
  ])('one that was used stays, without a single meeting too: %s', (_what, use) => {
    const dir = profile(), ours = openStore(join(dir, 'panda.db'))
    use(ours); ours.close()
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    expect(listing(dir).filter(f => f.includes('.aside-'))).toEqual([])
    expect(rows(join(dir, 'yogurt.db'))).toEqual(all)
    expect(apart(dir)).toMatchObject({ missing: 4, changed: 0 })
  })

  it('an unused one is not set aside for another without meetings, or for one that can not be read', () => {
    const dir = temp()
    for (const name of ['panda.db', 'yogurt.db']) openStore(join(dir, name)).close()
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    writeFileSync(join(dir, 'yogurt.db'), 'no database at all')
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    expect(listing(dir).filter(f => f.includes('.aside-'))).toEqual([])
  })

  it('a log without its library is kept too when the profile is new', () => {
    const dir = temp()
    writeFileSync(join(dir, 'panda.db-wal'), 'rows')
    const store = openStore(databaseFile(dir))
    store.createMeeting({ ...base, title: 'New', startedAt: 1 }); store.close()
    expect(titles(join(dir, 'panda.db'))).toEqual(['New'])
    expect(readFileSync(join(dir, listing(dir).find(f => f.startsWith('panda.db-wal.aside-'))!), 'utf8')).toBe('rows')
  })

  it('two libraries: the new one is used, neither is changed, and what only the other has is counted', () => {
    const dir = profile(), other = killed('panda.db', ['Ours'])
    for (const end of LOGS) copyFileSync(join(other, `panda.db${end}`), join(dir, `panda.db${end}`))
    const bytes = () => [...LOGS.map(end => readFileSync(join(dir, `yogurt.db${end}`)))].map(b => b.toString('base64'))
    const was = bytes(), files = listing(dir)
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    expect(bytes()).toEqual(was)
    expect(listing(dir)).toEqual(files)
    expect(titles(join(dir, 'panda.db'))).toEqual(['Ours'])
    // three meetings and their folder
    expect(apart(dir)).toMatchObject({ missing: 4, changed: 0 })
    // counting leaves the other library whole, its log too
    expect(rows(join(dir, 'yogurt.db'))).toEqual(all)
    const older = openStore(join(dir, 'yogurt.db'))
    older.trashMeeting(older.meetings({ limit: 1 })[0].id); older.close()
    expect(apart(dir)).toMatchObject({ missing: 3, changed: 0 })
  })

  it.each<[string, (s: ReturnType<typeof openStore>, id: string) => void, number, number?]>([
    ['notes', (s, id) => s.setNotes(id, { mine: 'an hour of work' }), 1],
    ['a title', (s, id) => { s.updateMeeting(id, { title: 'Renamed' }) }, 1],
    ['a line', (s, id) => { s.addSegments([{ meetingId: id, track: 'me', startMs: 1000, endMs: 1100, text: 'one more', speaker: null }]) }, 1],
    ['a folder it is put into', (s, id) => { const f = s.createFolder('Clients'); s.addToFolder(f.id, id) }, 1, 1],
    ['the text of its summary', (s, id) => { s.setNotes(id, { enhanced: 'an edited summary' }) }, 1],
    ['who said a line', (s, id) => { s.db.prepare("UPDATE segments SET speaker = 'Kim' WHERE meeting_id = ?").run(id) }, 1],
    ['the name of its folder', s => { s.db.exec("UPDATE folders SET name = 'Crew'") }, 1],
    ['a chat', s => { s.db.exec("INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('c', '', 1, 1); INSERT INTO conversation_turns (conversation_id, question, answer, asked_at) VALUES ('c', 'What?', '', 1)") }, 0, 1],
    ['a line hidden as an echo, which nobody sees', (s, id) => { s.addSegments([{ meetingId: id, track: 'me', startMs: 0, endMs: 900, text: 'an echo', speaker: null, hidden: true }]) }, 0],
    ['nothing but a look at it', s => { s.meetings({ limit: 10 }) }, 0],
  ])('two libraries that were one: what was changed in the other is noticed, %s', (_what, change, changed, missing = 0) => {
    // the link came back from a copy as the file it led to
    const dir = profile()
    databaseFile(dir); rmSync(join(dir, 'yogurt.db'), { force: true }); copyFileSync(join(dir, 'panda.db'), join(dir, 'yogurt.db'))
    const same = apart(dir)!
    expect(same).toMatchObject({ missing: 0, changed: 0 })
    const older = openStore(join(dir, 'yogurt.db'))
    change(older, older.meetings({ limit: 10 })[0].id); older.close()
    const now = apart(dir)!
    expect(now).toMatchObject({ missing, changed })
    expect(now.state === same.state).toBe(!changed && !missing)
    // what is done here says nothing new about the other
    const ours = openStore(join(dir, 'panda.db'))
    ours.setNotes(ours.meetings({ limit: 10 })[1].id, { mine: 'ours' }); ours.trashMeeting(ours.meetings({ limit: 10 })[2].id); ours.close()
    expect(apart(dir)!.state).toBe(now.state)
  })

  it('two libraries that were one: a meeting deleted here is not missed, while it is in the Trash', () => {
    const dir = profile()
    databaseFile(dir); rmSync(join(dir, 'yogurt.db'), { force: true }); copyFileSync(join(dir, 'panda.db'), join(dir, 'yogurt.db'))
    const ours = openStore(join(dir, 'panda.db'))
    ours.trashMeeting(ours.meetings({ limit: 10 })[0].id); ours.close()
    expect(apart(dir)).toMatchObject({ missing: 0, changed: 0 })
  })

  it('a profile copied while Panda ran: the file under the old name is only behind, and all that can be said is that it differs', () => {
    const dir = profile(), copy = temp()
    databaseFile(dir)
    const ours = openStore(join(dir, 'panda.db'))
    try {
      ours.db.exec('PRAGMA wal_autocheckpoint = 0')
      ours.setNotes(ours.meetings({ limit: 10 })[0].id, { mine: 'new, written here' }); ours.createMeeting({ ...base, title: 'New here', startedAt: 9 })
      // every link followed: the log goes along under one name only
      for (const end of LOGS) copyFileSync(join(dir, `panda.db${end}`), join(copy, `panda.db${end}`))
      copyFileSync(join(dir, 'panda.db'), join(copy, 'yogurt.db'))
    } finally { ours.close() }
    expect(databaseFile(copy)).toBe(join(copy, 'panda.db'))
    expect(titles(join(copy, 'panda.db'))).toContain('New here')
    expect(apart(copy)).toMatchObject({ missing: 0, changed: 1 })
  })

  it('a second library is not read again until one of its files is another', () => {
    const dir = profile(), other = killed('panda.db', ['Ours'])
    for (const end of LOGS) copyFileSync(join(other, `panda.db${end}`), join(dir, `panda.db${end}`))
    const first = apart(dir)!, look = vi.spyOn(DatabaseSync.prototype, 'prepare')
    const ours = openStore(join(dir, 'panda.db'))
    look.mockClear()
    // what is written here does not matter to it
    ours.createMeeting({ ...base, title: 'One more', startedAt: 9 }); look.mockClear()
    expect(elsewhere(dir, ours.db, first.files)).toBeUndefined()
    expect(look).not.toHaveBeenCalled()
    ours.close()
    // a killed 1.0.0 leaves it in the log, one that quit in the file
    const older = openStore(join(dir, 'yogurt.db'))
    try {
      older.createMeeting({ ...base, title: 'Written there', startedAt: 9 })
      const second = apart(dir, first.files)!
      expect(second.missing).toBe(first.missing + 1)
      older.close()
      expect(apart(dir, second.files)).toMatchObject({ missing: second.missing, state: second.state })
    } finally { try { older.close() } catch { /* closed */ } }
  })

  it('one that can not be read counts for nothing', () => {
    const dir = profile()
    databaseFile(dir)
    rmSync(join(dir, 'yogurt.db'), { force: true }); writeFileSync(join(dir, 'yogurt.db'), 'not a database')
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    expect(apart(dir)).toBeUndefined()
  })

  it.skipIf(!canLink)('only a link to nothing, as when the person moved the library away: a new one begins, and the link finds it', () => {
    const dir = temp()
    symlinkSync('panda.db', join(dir, 'yogurt.db'))
    expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
    openStore(join(dir, 'panda.db')).close()
    expect(existsSync(join(dir, 'yogurt.db'))).toBe(true)
    expect(readlinkSync(join(dir, 'yogurt.db'))).toBe('panda.db')
  })
})

it('a new profile has no trace of the old name', () => {
  const dir = temp()
  expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
  openStore(databaseFile(dir)).close()
  expect(databaseFile(dir)).toBe(join(dir, 'panda.db'))
  expect(listing(dir)).toEqual(['panda.db'])
})

it('a person with a library and no settings is not taken for a new one, whichever name it has', () => {
  const settings = (dir: string) => { beginReminderOnboarding(join(dir, 'settings.json'), databaseFile(dir)); return loadSettings(join(dir, 'settings.json')) }
  expect(settings(profile())).toEqual({})
  const held = profile(), other = new DatabaseSync(join(held, 'yogurt.db'))
  other.prepare('SELECT count(*) FROM meetings').get()
  try { expect(settings(held)).toEqual({}) } finally { other.close() }
  expect(settings(temp()).reminderOnboarding).toBe('pending')
}, 60_000)

it('the app asks once where the library is, before it opens it or asks whether the person is new', () => {
  const index = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8')
  const at = (text: string) => { expect(index.split(text)).toHaveLength(2); return index.indexOf(text) }
  const asked = at('const database = findLibrary(userDataDir(), started)')
  // a second start hands over to the running one, which has it open
  expect(at('if (!primary) return')).toBeLessThan(asked)
  expect(at('if (startedAfterQuit(')).toBeLessThan(asked)
  expect(index).not.toContain('databaseFile')
  // away on another disk, it is not begun again
  expect(at('if (!database) { app.quit(); return }')).toBeGreaterThan(asked)
  // a second library is said, and looked for once ours is open
  expect(at('tellElsewhere(settingsFile, (seen) => elsewhere(userDataDir(), store.db, seen))')).toBeGreaterThan(at('const store = openLibrary(database, started, '))
  for (const use of ["beginReminderOnboarding(join(userDataDir(), 'settings.json'), database)", 'openLibrary(database, ', 'askThread(database)', 'searchThread(database)']) expect(at(use)).toBeGreaterThan(asked)
  expect(index.match(/\b(?:openStore|openLibrary|askThread|searchThread)\(.*?\)/g)).toEqual(['openLibrary(database, started, join(userDataDir()', 'askThread(database)', 'searchThread(database)'])
})
