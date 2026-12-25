import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { createNotices, type Notice } from '../src/main/notices'

let file: string, hidden: boolean, shown: Notice[]
const make = () => createNotices({ file, hidden: () => hidden, show: (n) => shown.push(n) })
beforeEach(() => { file = join(mkdtempSync(join(tmpdir(), 'panda-notices-')), 'n.json'); hidden = true; shown = [] })

it('waits for the end of the call, then says it once', () => {
  const n = make()
  n.tell({ title: 'a', body: 'b' })
  expect(shown).toEqual([])
  hidden = false; n.release(); n.release()
  expect(shown.map((x) => x.title)).toEqual(['a'])
  expect(existsSync(file)).toBe(false)
})
it('survives quitting during the call', () => {
  make().tell({ title: 'a', body: 'b', meetingId: 'm' })
  hidden = false; make().release()
  expect(shown).toMatchObject([{ title: 'a', meetingId: 'm' }])
})
it('a broken file is no reason to fail', () => {
  writeFileSync(file, '{"x"'); hidden = false; make().release()
  expect(shown).toEqual([])
})
it('one of a kind takes the place of the one that waits, and goes unsaid when it is no longer so', () => {
  const n = make(), kept = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).map((x: Notice) => x.body) : [])
  n.tell({ title: 'other', body: 'o' }); for (const body of ['1', '2', '3']) n.tell({ title: 'not saved', body, key: 'k' })
  expect(kept()).toEqual(['o', '3'])
  // the file goes by it too, for the next start
  n.drop('k'); expect(kept()).toEqual(['o']); n.drop('k'); n.drop('x')
  hidden = false; n.release(); expect(shown.map((x) => x.body)).toEqual(['o'])
  // two without a kind are two notices
  hidden = true; n.tell({ title: 'a', body: 'a' }); n.tell({ title: 'a', body: 'a' }); expect(kept()).toEqual(['a', 'a'])
})
