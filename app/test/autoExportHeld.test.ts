import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** A note that is open in a program that locks its files, as Windows lets one do: nothing takes its place. */
const lock = vi.hoisted(() => ({ files: /$^/, /** as many moves of a file that is there already as fail */ moves: 0, tried: 0 }))
vi.mock('node:fs/promises', async (real) => {
  const fs = await real<typeof import('node:fs/promises')>()
  return { ...fs, rename: async (from: string, to: string) => { lock.tried++; if (lock.files.test(to) || !from.endsWith('-tmp') && (lock.files.test(from) || lock.moves-- > 0)) throw Object.assign(new Error('locked'), { code: 'EPERM' }); return fs.rename(from, to) } }
})
import { createAutoExporter } from '../src/main/autoExport'
import { openStore, type Store } from '../src/main/store'

let store: Store, root: string, now: number, statuses: boolean[]
const sound = () => (['me', 'them'] as const).map((track) => ({ track, path: join(root, `${track}.ogg`) }))
const make = (os: string, audio = false) => createAutoExporter({ os, store, indexFile: join(root, 'index.json'), folder: () => join(root, 'Notes'), credit: () => false, audio: async () => (audio ? sound() : []), busy: () => false, now: () => now, quietMs: 1000, maxWaitMs: 5000, status: (s) => statuses.push(s.failed) })
const add = (title: string) => store.createMeeting({ title, startedAt: +new Date(2026, 2, 7, 9, 5), endedAt: null, eventId: null, app: null, attendees: [], state: 'done' })
const files = () => readdirSync(join(root, 'Notes')).map((f) => f.slice(16, -3)).sort()
const settle = async (x: ReturnType<typeof make>) => { await x.tick(); now += 2000; await x.tick() }
const owed = () => JSON.parse(readFileSync(join(root, 'index.json'), 'utf8')).pending.length
beforeEach(() => { store = openStore(':memory:'); root = mkdtempSync(join(tmpdir(), 'panda-held-')); mkdirSync(join(root, 'Notes')); now = 0; statuses = []; lock.moves = 0; vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { lock.files = /$^/; store.close(); rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks() })

it('Windows: a locked note holds up only itself, and is written with the next change', async () => {
  const x = make('win32'); x.start(); lock.files = /Open\.md$/
  add('Open'); add('After'); add('Last'); await settle(x)
  expect(files()).toEqual(['After', 'Last']); expect(x.status()).toEqual({ failed: true }); expect(owed()).toBe(1)
  lock.files = /$^/; add('Later'); await settle(x)
  expect(files()).toEqual(['After', 'Last', 'Later', 'Open']); expect(x.status()).toEqual({ failed: false }); expect(owed()).toBe(0)
  expect(statuses).toEqual([true, false])
})
it('Windows: when nothing at all goes in, it is the folder, and the rest is not tried', async () => {
  const x = make('win32'); x.start(); lock.files = /Notes/
  for (const title of ['A', 'B', 'C', 'D', 'E', 'F']) add(title)
  // three held notes may be three open notes; the fourth stops it
  lock.tried = 0; await settle(x); expect(lock.tried).toBe(4); expect(files()).toEqual([]); expect(x.status()).toEqual({ failed: true }); expect(owed()).toBe(6)
  lock.files = /$^/; add('G'); await settle(x); expect(files()).toHaveLength(7)
})
it('Windows: a note or a recording that is held while its meeting gets a new title is moved later, and no second one is left behind', async () => {
  for (const { path, track } of sound()) writeFileSync(path, track)
  const names = () => readdirSync(join(root, 'Notes')).map((f) => f.slice(16)).filter((f) => !f.startsWith('Next')).sort(), of = (title: string) => [`${title} - me.ogg`, `${title} - them.ogg`, `${title}.md`]
  const x = make('win32', true); x.start(); const { id } = add('Untitled'); await settle(x); expect(names()).toEqual(of('Untitled'))
  // for a moment, as by a scanner: nobody hears of it
  lock.moves = 2; store.updateMeeting(id, { title: 'Budget' }); await settle(x); expect(names()).toEqual(of('Budget')); expect(statuses).toEqual([])
  // for as long as it is open: the other side has moved already
  for (const [held, title, meanwhile] of [['Budget - them', 'Plan', ['Budget - them.ogg', 'Budget.md', 'Plan - me.ogg']], ['Plan', 'Review', ['Plan.md', 'Review - me.ogg', 'Review - them.ogg']]] as const) {
    lock.files = new RegExp(`${held}\\.(md|ogg)$`); store.updateMeeting(id, { title }); await settle(x)
    expect(names()).toEqual(meanwhile); expect(x.status()).toEqual({ failed: true }); expect(owed()).toBe(1)
    // recorded further before the next try: what was moved is still known as ours
    for (const { path } of sound()) writeFileSync(path, `and on for ${title}`)
    lock.files = /$^/; add(`Next ${title}`); await settle(x)
    expect(names()).toEqual(of(title)); expect(x.status()).toEqual({ failed: false })
    expect(readFileSync(join(root, 'Notes', readdirSync(join(root, 'Notes')).find((f) => f.endsWith(` ${title} - me.ogg`) && !f.includes('Next'))!), 'utf8')).toBe(`and on for ${title}`)
  }
}, 20_000)
it('elsewhere the folder waits as a whole, as before', async () => {
  const x = make('darwin'); x.start(); lock.files = /Open\.md$/
  add('Open'); add('After'); await settle(x)
  expect(files()).toEqual([]); expect(x.status()).toEqual({ failed: true }); expect(owed()).toBe(2)
})
