import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error plain script, no types
import { LIST, refused, refusedAsUpdate, writeUpdate } from '../scripts/update.mjs'
import { CARD_TEXT, notes, releaseText, version, windowsNotes } from '../scripts/version.mjs'
import { ASSET, LATEST } from '../src/shared/updateRules'

const roots: string[] = []
afterEach(() => { roots.splice(0).forEach(p => rmSync(p, { recursive: true, force: true })) })
const temp = () => { const p = mkdtempSync(join(tmpdir(), 'panda-update-files-')); roots.push(p); return p }
/** never the app's own id: macOS could take the stand-in for a Panda it may open */
const ID = 'test.panda.stand-in'
const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' })
const xml = (values: Record<string, string>) => `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>${Object.entries(values).map(([k, v]) => `<key>${k}</key><string>${v}</string>`).join('')}</dict></plist>\n`
/** a signed app of one program and one link, as small as codesign lets it be */
function bundle(info: Record<string, string> = {}, change: (app: string) => void = () => {}) {
  const app = join(temp(), 'Panda.app'), put = (f: string, text: string) => { mkdirSync(dirname(join(app, f)), { recursive: true }); writeFileSync(join(app, f), text) }
  put('Contents/Info.plist', xml({ CFBundleIdentifier: ID, CFBundleExecutable: 'Panda', CFBundlePackageType: 'APPL', PandaVersion: version, ...info }))
  put('Contents/Resources/bin/panda-mcp', 'the helper'); symlinkSync('panda-mcp', join(app, 'Contents/Resources/bin/yogurt-mcp'))
  mkdirSync(join(app, 'Contents/MacOS')); copyFileSync('/usr/bin/true', join(app, 'Contents/MacOS', info.CFBundleExecutable ?? 'Panda'))
  change(app)
  run('codesign', '--force', '--sign', '-', app)
  return app
}
const files = (app = bundle()) => { const dir = temp(); writeUpdate(app, dir); return dir }
const relist = (dir: string, change: Record<string, unknown>) => writeFileSync(join(dir, LIST), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, LIST), 'utf8')), ...change }))

describe.skipIf(process.platform !== 'darwin')('a release, as Panda 1.0.0 looks at it', { timeout: 30_000 }, () => {
  it('has two files, under the names and with the fields 1.0.0 knows', () => {
    const dir = files(), list = JSON.parse(readFileSync(join(dir, LIST), 'utf8'))
    expect([ASSET, LATEST]).toEqual(['Panda-mac-arm64.zip', `https://github.com/AlDAani/panda/releases/latest/download/${LIST}`])
    expect(Object.keys(list)).toEqual(['version', 'size', 'sha256', 'notes'])
    expect(list).toMatchObject({ version, notes: { ru: notes.ru, en: notes.en } })
    expect(list.size).toBe(readFileSync(join(dir, ASSET)).length)
    expect(refused(dir, ID)).toEqual([])
  })

  it('is taken with the link for AI apps in it, and the link comes out of the zip as one', () => {
    const app = bundle(), out = temp(), dir = files(app)
    run('ditto', '-x', '-k', join(dir, ASSET), out)
    expect(run('readlink', join(out, 'Panda.app/Contents/Resources/bin/yogurt-mcp')).trim()).toBe('panda-mcp')
    expect(refusedAsUpdate(app, ID)).toEqual([])
  })

  it.each<[string, () => string, RegExp]>([
    ['a list that is no release', () => { const d = files(); relist(d, { sha256: 'x' }); return d }, /nothing 1\.0\.0 can read/],
    ['a version that is not newer', () => { const d = files(); relist(d, { version: '1.0.0' }); return d }, /no newer than 1\.0\.0/],
    ['no word on what is new', () => { const d = files(); relist(d, { notes: { ru: 'да' } }); return d }, /what is new/],
    ['another zip than the list speaks of', () => { const d = files(); relist(d, { sha256: 'a'.repeat(64) }); return d }, /not the one the list speaks of/],
    ['a zip of 2 GB', () => { const d = files(); truncateSync(join(d, ASSET), 2 ** 31); relist(d, { size: 2 ** 31 }); return d }, /takes less than 2 GB/],
    ['another certificate than the list speaks of', () => { const d = files(); relist(d, { signer: 'identifier "test.panda.stand-in" and certificate leaf = H"00"' }); return d }, /signed by someone else/],
    ['a zip that broke off', () => { const d = files(); truncateSync(join(d, ASSET), 100); return d }, /./],
    ['another bundle id', () => files(bundle({ CFBundleIdentifier: 'test.other' })), /bundle id is test\.other/],
    ['no PandaVersion', () => files(bundle({ PandaVersion: '0.3.124' })), /PandaVersion is 0\.3\.124/],
    ['a program with another name', () => files(bundle({ CFBundleExecutable: 'Bear' })), /Contents\/MacOS\/Panda is not/],
    ['an app under another name', () => { const app = bundle(), other = join(dirname(app), 'Bear.app'); renameSync(app, other); return files(other) }, /has Bear\.app at its top/],
    ['a file changed after signing', () => { const app = bundle(); writeFileSync(join(app, 'Contents/Resources/bin/panda-mcp'), 'another'); return files(app) }, /signature does not survive/],
    ['a link turned after signing', () => { const app = bundle(), link = join(app, 'Contents/Resources/bin/yogurt-mcp'); rmSync(link); symlinkSync('elsewhere', link); return files(app) }, /signature does not survive/],
    ['a program that may not be started', () => files(bundle({}, app => chmodSync(join(app, 'Contents/MacOS/Panda'), 0o644))), /Contents\/MacOS\/Panda is not/],
  ])('would not be taken with %s', (_what, make, why) => {
    let said: string[]
    try { said = refused(make(), ID) } catch (e) { said = [String(e)] }
    expect(said.join('\n')).toMatch(why)
  })
})

it('says what a person has to know before the download in what the card has room for', () => {
  expect(Object.keys(notes)).toEqual(['ru', 'en'])
  for (const text of [...Object.values(notes), ...Object.values(windowsNotes)] as string[]) { expect(text.length, text).toBeLessThanOrEqual(CARD_TEXT); expect(text.split(/(?<=\.) /)[0].length).toBeLessThanOrEqual(80) }
  expect(notes.ru).toMatch(/^В Panda 1\.1 значки .*Настройки → Видимость/); expect(notes.en).toMatch(/^In Panda 1\.1 the icons .*Settings → Visibility/)
  // 1.0.0 shows it, and has no such place: the version that has it is named, for as long as it is this one
  expect(version).toMatch(/^1\.1\./)
})

it('the release on GitHub has room for the rest: macOS asks again, and what a way back to 1.0.0 does in the folder of copies', () => {
  for (const said of [notes.ru, notes.en, 'macOS может ещё раз спросить', 'macOS may ask for the microphone', '«(2)»', '“(2)”']) expect(releaseText).toContain(said)
  expect(readFileSync(join(__dirname, '../scripts/release.mjs'), 'utf8')).toContain("'--notes', releaseText)")
})

it('a release is checked in the very files that are published, before they are', () => {
  const script = readFileSync(join(__dirname, '../scripts/release.mjs'), 'utf8')
  const at = (text: string) => { expect(script.split(text)).toHaveLength(2); return script.indexOf(text) }
  expect(at('writeUpdate(bundle, out, signer)')).toBeLessThan(at('refused(out)'))
  expect(at('if (wrong.length) throw')).toBeLessThan(at("run('gh', 'release', 'create', tag, zip, list,"))
})
