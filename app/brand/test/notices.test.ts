import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { createNotices, type Notice } from '../notices'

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
