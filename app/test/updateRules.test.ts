import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { appBundle, downloadUrl, newer, readRelease } from '../src/shared/updateRules'

const sha256 = 'a'.repeat(64)
it('knows a later version', () => {
  expect(newer('1.0.1', '1.0.0')).toBe(true); expect(newer('1.10.0', '1.9.9')).toBe(true)
  expect(newer('1.0.0', '1.0.0')).toBe(false); expect(newer('0.9.9', '1.0.0')).toBe(false)
})
it('takes only a well-formed release, and only the app’s own address', () => {
  expect(readRelease({ version: '1.2.3', size: 10, sha256, notes: { ru: 'да' } })).toMatchObject({ version: '1.2.3', notes: { ru: 'да' } })
  for (const bad of [null, {}, { version: '1.2.3/../../x', size: 10, sha256 }, { version: '1.2.3', size: -1, sha256 }, { version: '1.2.3', size: 10, sha256: 'x' }]) expect(readRelease(bad)).toBeUndefined()
  expect(downloadUrl('1.2.3')).toBe('https://github.com/AlDAani/panda/releases/download/panda-v1.2.3/Panda-mac-arm64.zip')
})
it('replaces itself only where it can', () => {
  expect(appBundle('/Applications/Panda.app/Contents/MacOS/Panda')).toBe('/Applications/Panda.app')
  expect(appBundle('/Volumes/Panda/Panda.app/Contents/MacOS/Panda')).toBeUndefined()
  expect(appBundle('/private/var/folders/x/AppTranslocation/1/d/Panda.app/Contents/MacOS/Panda')).toBeUndefined()
  expect(appBundle('/usr/local/bin/node')).toBeUndefined()
})
// swap.sh is a shell script that puts a Mac's app in the place of another; on Windows the installer does that (updateWin.test.ts)
const swaps = it.skipIf(process.platform === 'win32')
const fakeApp = (path: string, says: string, log: string) => {
  mkdirSync(join(path, 'Contents', 'MacOS'), { recursive: true })
  writeFileSync(join(path, 'Contents', 'MacOS', 'Panda'), `#!/bin/sh\necho ${says} >> "${log}"\n`, { mode: 0o755 })
}
const scriptIn = (root: string) => { const path = join(root, 'swap.sh'); copyFileSync(join(import.meta.dirname, '..', 'src', 'main', 'swap.sh'), path); return path }
const places = () => { const root = mkdtempSync(join(tmpdir(), 'panda swap ')); return { root, place: join(root, 'Panda.app'), fresh: join(root, 'new', 'Panda.app'), old: join(root, 'previous', 'Panda.app'), log: join(root, 'log') } }
swaps('swaps the app once the old one has quit, and opens the new one', async () => {
  const { root, place, fresh, old, log } = places()
  fakeApp(place, 'old', log); fakeApp(fresh, 'new', log)
  // an older copy still there is replaced, not nested into
  fakeApp(old, 'older', log)
  const running = spawn('sleep', ['1'])
  const swap = spawn('/bin/sh', [scriptIn(root), String(running.pid), fresh, place, old, 'test'])
  await new Promise((r) => setTimeout(r, 400)); expect(existsSync(fresh)).toBe(true)
  await new Promise((r) => swap.on('exit', r))
  expect(readFileSync(log, 'utf8').trim()).toBe('new'); expect(readFileSync(join(old, 'Contents', 'MacOS', 'Panda'), 'utf8')).toContain('echo old')
  expect(existsSync(fresh)).toBe(false); expect(existsSync(join(root, 'failed'))).toBe(false)
  expect(readdirSync(root).filter((f) => f.startsWith('Panda.app'))).toEqual(['Panda.app'])
}, 30_000)
const swapNow = (p: ReturnType<typeof places>) => { try { execFileSync('/bin/sh', [scriptIn(p.root), '999999', p.fresh, p.place, p.old, 'test'], { stdio: 'ignore' }) } catch { /* the fake app's own exit */ } }
swaps('keeps the old app when the new one is gone, and says so', () => {
  const p = places(); fakeApp(p.place, 'old', p.log); swapNow(p)
  expect(readFileSync(p.log, 'utf8').trim()).toBe('old'); expect(existsSync(join(p.root, 'failed'))).toBe(true)
})
swaps('keeps both when the old one may not be moved', () => {
  const p = places(); const dir = join(p.root, 'apps'); p.place = join(dir, 'Panda.app')
  fakeApp(p.place, 'old', p.log); fakeApp(p.fresh, 'new', p.log); chmodSync(dir, 0o555)
  try { swapNow(p) } finally { chmodSync(dir, 0o755) }
  expect(readFileSync(p.log, 'utf8').trim()).toBe('old'); expect(existsSync(join(p.fresh, 'Contents'))).toBe(true); expect(existsSync(join(p.root, 'failed'))).toBe(true)
})
swaps('leaves an app alone that was opened again meanwhile', async () => {
  const p = places(), bin = join(p.place, 'Contents', 'MacOS', 'Panda')
  fakeApp(p.place, 'old', p.log); fakeApp(p.fresh, 'new', p.log); copyFileSync('/bin/sleep', bin)
  execFileSync('/usr/bin/codesign', ['-f', '-s', '-', bin], { stdio: 'ignore' })
  const open = spawn(bin, ['5'], { stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 200))
  try { expect(open.exitCode ?? open.signalCode).toBeNull(); swapNow(p); expect(open.exitCode ?? open.signalCode).toBeNull() } finally { open.kill() }
  expect(existsSync(p.log)).toBe(false); expect(existsSync(join(p.fresh, 'Contents'))).toBe(true); expect(existsSync(join(p.root, 'failed'))).toBe(false)
}, 30_000)
