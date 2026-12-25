import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore, type Store } from '../src/main/store'

// store.ts logs every change by trigger, and the folder export reads which files to write again from it. The tables
// keep the names people's databases have them under.
let dir: string, store: Store
const file = () => join(dir, 'log.db')
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'panda-change-log-')); store = openStore(file()) })
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
const reopen = () => { store.close(); store = openStore(file()) }
const base = { endedAt: 2000, eventId: null, app: 'Zoom', attendees: [], state: 'done' as const }
const head = () => Number(store.db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM companion_changes').get()!.seq)
const since = (seq: number) => store.db.prepare('SELECT entity, entity_id FROM companion_changes WHERE seq > ? ORDER BY seq').all(seq).map(r => `${r.entity}:${r.entity_id}`)
const meta = (key: string) => store.db.prepare('SELECT value FROM companion_meta WHERE key = ?').get(key)?.value

it('a new meeting, a notes edit, transcript lines and a folder change each appear once after the cursor', () => {
  const start = head()
  const m = store.createMeeting({ ...base, title: 'Banana sync', startedAt: 1000, attendees: [{ name: 'Ada Example', email: 'ada@example.com' }] })
  store.setNotes(m.id, { mine: 'first' })
  store.setNotes(m.id, { mine: 'second', enhanced: '## Summary' })
  store.addSegments([
    { meetingId: m.id, track: 'me', startMs: 0, endMs: 900, text: 'hello there', speaker: 'me' },
    { meetingId: m.id, track: 'them', startMs: 1000, endMs: 1900, text: 'hi back', speaker: null },
  ])
  const f = store.createFolder('Fruit')
  store.addToFolder(f.id, m.id)
  expect(since(start).sort()).toEqual([`folder:${f.id}`, `folderMembers:${f.id}`, `meeting:${m.id}`, `notes:${m.id}`, 'people:ada@example.com', `segments:${m.id}`].sort())
  const next = head()
  store.removeFromFolder(f.id, m.id)
  expect(since(next)).toEqual([`folderMembers:${f.id}`])
})

it('a meeting put in the Trash or deleted for good, and a deleted folder, are logged', () => {
  const kept = store.createMeeting({ ...base, title: 'Cherry', startedAt: 1000 }), gone = store.createMeeting({ ...base, title: 'Lime', startedAt: 1000 })
  const f = store.createFolder('Stone fruit')
  store.addToFolder(f.id, kept.id)
  const start = head()
  store.deleteFolder(f.id); store.trashMeeting(kept.id, 4000); store.deleteMeeting(gone.id)
  for (const key of [`folder:${f.id}`, `folderMembers:${f.id}`, `meeting:${kept.id}`, `meeting:${gone.id}`]) expect(since(start)).toContain(key)
  expect(new Set(since(0)).size).toBe(since(0).length)
})

it("a folder's new look is logged for it alone; one made, renamed, deleted or moved is logged with the others, whose places change", () => {
  const b = store.createFolder('Berries'), c = store.createFolder('Cherries')
  let start = head()
  store.setFolderAppearance(b.id, { icon: 'rocket', color: 'teal' })
  expect(since(start)).toEqual([`folder:${b.id}`])
  start = head()
  store.setFolderAppearance(b.id, { icon: 'rocket', color: 'teal' })
  expect(since(start)).toEqual([])
  const a = store.createFolder('Apples'), all = [a, b, c].map(f => `folder:${f.id}`).sort()
  expect(since(start).sort()).toEqual(all)
  for (const change of [() => store.renameFolder(a.id, 'Zucchini'), () => store.reorderFolders([c.id, a.id, b.id]), () => store.deleteFolder(c.id)]) {
    start = head(); change()
    expect(since(start).sort()).toEqual(all)
  }
})

it('the log and its epoch survive a restart', () => {
  const m = store.createMeeting({ ...base, title: 'Kiwi', startedAt: 1000 }), log = since(0), epoch = meta('epoch')
  expect(log).toEqual([`meeting:${m.id}`])
  expect(epoch).toMatch(/^[0-9a-f-]{36}$/)
  reopen()
  expect(since(0)).toEqual(log)
  expect(meta('epoch')).toBe(epoch)
})

it('triggers are made again under a new version, so their columns can change', () => {
  store.db.exec('DROP TRIGGER companion_meetings_au')
  store.db.prepare("UPDATE companion_meta SET value = '0' WHERE key = 'triggers'").run()
  reopen()
  const m = store.createMeeting({ ...base, title: 'Kiwi', startedAt: 1000 }), start = head()
  store.updateMeeting(m.id, { title: 'Kiwi two' })
  expect(since(start)).toEqual([`meeting:${m.id}`])
})

it('what was there before the log existed is in it from the start', () => {
  const m = store.createMeeting({ ...base, title: 'Old one', startedAt: 1000 })
  for (const r of store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'companion_%'").all()) store.db.exec(`DROP TRIGGER ${String(r.name)}`)
  store.db.exec('DROP TABLE companion_changes')
  reopen()
  expect(since(0)).toContain(`meeting:${m.id}`)
})

it('folders from before their look and place were logged are logged once more', () => {
  const f = store.createFolder('Fruit', { icon: 'flask', color: 'rose' }), start = head()
  // as an earlier version left it: triggers for the name only, no edit times
  store.db.prepare("UPDATE companion_meta SET value = '1' WHERE key = 'triggers'").run()
  store.db.exec('ALTER TABLE folders DROP COLUMN name_changed_at; ALTER TABLE folders DROP COLUMN appearance_changed_at')
  reopen()
  expect(since(start)).toEqual([`folder:${f.id}`])
  const after = head()
  reopen()
  expect(since(after)).toEqual([])
})
