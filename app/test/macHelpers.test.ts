import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
// @ts-expect-error plain script, no types
import { clearStrays, hasOldHelper, linkOldHelper, MAC_HELPERS } from '../scripts/macHelpers.mjs'
import { canLink } from './setup/links'

const roots: string[] = []
const temp = () => { const p = mkdtempSync(join(tmpdir(), 'panda-helpers-')); roots.push(p); return p }
afterEach(() => { roots.splice(0).forEach(p => rmSync(p, { recursive: true, force: true })) })

it('only the helpers on the list stay in the folder that ships', () => {
  const bin = temp()
  for (const name of [...MAC_HELPERS, 'old-helper', '.DS_Store']) writeFileSync(join(bin, name), name)
  mkdirSync(join(bin, 'old-folder')); writeFileSync(join(bin, 'old-folder', 'x'), 'x')
  expect(clearStrays(bin, MAC_HELPERS).sort()).toEqual(['.DS_Store', 'old-folder', 'old-helper'])
  expect(readdirSync(bin).sort()).toEqual([...MAC_HELPERS].sort())
  expect(clearStrays(bin, MAC_HELPERS)).toEqual([])
})

it('what stays can be a rule too: the names of some of the Windows ones are known only once they are built', () => {
  const bin = temp()
  for (const name of ['keep.dll', 'old.exe']) writeFileSync(join(bin, name), name)
  expect(clearStrays(bin, (name: string) => name.endsWith('.dll'))).toEqual(['old.exe'])
  expect(readdirSync(bin)).toEqual(['keep.dll'])
})

it.skipIf(process.platform === 'win32')('a stray link goes without what it points to', () => {
  const bin = temp(), outside = temp()
  writeFileSync(join(outside, 'keep'), 'kept')
  symlinkSync(outside, join(bin, 'folder'), 'dir'); symlinkSync(join(outside, 'gone'), join(bin, 'broken'))
  expect(clearStrays(bin, MAC_HELPERS).sort()).toEqual(['broken', 'folder'])
  expect(readdirSync(bin)).toEqual([])
  expect(readFileSync(join(outside, 'keep'), 'utf8')).toBe('kept')
})

it('the app carries each of them by name, so a stray file never ships', () => {
  const config = readFileSync(join(__dirname, '../electron-builder.yml'), 'utf8')
  const named = config.match(/from: resources\/bin\n    to: bin\n    filter: \[(.+)\]/)?.[1].split(', ')
  expect(named?.sort()).toEqual([...MAC_HELPERS].sort())
})

it('a first build has no folder yet', () => {
  const bin = join(temp(), 'bin')
  expect(clearStrays(bin, MAC_HELPERS)).toEqual([])
  expect(existsSync(bin)).toBe(false)
})

it.skipIf(!canLink)('AI apps set up with 1.0.0 find the helper under its old path, also in an app that is moved', () => {
  const root = temp(), bin = join(root, 'Panda.app', 'bin'), moved = join(root, 'Applications')
  mkdirSync(bin, { recursive: true }); writeFileSync(join(bin, 'panda-mcp'), 'the helper')
  expect(hasOldHelper(bin)).toBe(false)
  linkOldHelper(bin); linkOldHelper(bin)
  expect(hasOldHelper(bin)).toBe(true)
  expect(readlinkSync(join(bin, 'yogurt-mcp'))).toBe('panda-mcp')
  cpSync(join(root, 'Panda.app'), moved, { recursive: true, verbatimSymlinks: true })
  rmSync(join(root, 'Panda.app'), { recursive: true })
  expect(readFileSync(join(moved, 'bin', 'yogurt-mcp'), 'utf8')).toBe('the helper')
})

it.skipIf(!canLink)('whatever else has the old name in the app makes way for the link, and never passes for it', () => {
  // a helper of the app Panda came from reads that app's meetings
  const others: Array<(path: string) => void> = [p => writeFileSync(p, 'a program'), p => mkdirSync(p), p => symlinkSync('gone', p), p => symlinkSync('/Applications/Panda.app/Contents/Resources/bin/panda-mcp', p)]
  for (const put of others) {
    const bin = temp()
    writeFileSync(join(bin, 'panda-mcp'), 'the helper'); put(join(bin, 'yogurt-mcp'))
    expect(hasOldHelper(bin)).toBe(false)
    linkOldHelper(bin)
    expect(hasOldHelper(bin)).toBe(true)
    expect(readFileSync(join(bin, 'panda-mcp'), 'utf8')).toBe('the helper')
  }
})

it('the link is made when the app is packed, before it is signed', () => {
  const hook = readFileSync(join(__dirname, '../scripts/after-pack.cjs'), 'utf8')
  expect(hook).toContain("linkOldHelper(join(app, 'Contents', 'Resources', 'bin'))")
  expect(typeof createRequire(import.meta.url)('../scripts/after-pack.cjs')).toBe('function')
})
