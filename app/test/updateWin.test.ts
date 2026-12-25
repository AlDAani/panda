import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
// @ts-expect-error plain script, no types
import { ARTIFACT, BUILT, folderOf, JOB, keepWindowsList, oldWindowsNews, refusedWindows, sha256, sizeOf, takeRun, writeSlip, writeWindowsUpdate } from '../scripts/updateWin.mjs'
import { notes, version, windowsNotes } from '../scripts/version.mjs'
import { readRelease, WINDOWS_ASSET, WINDOWS_LATEST, WINDOWS_LIST } from '../src/shared/updateRules'

const HEAD = 'a'.repeat(40)
const roots: string[] = []
afterEach(() => { roots.splice(0).forEach(p => rmSync(p, { recursive: true, force: true })) })
const temp = () => { const p = mkdtempSync(join(tmpdir(), 'panda-update-win-')); roots.push(p); return p }
/** what pnpm build leaves in dist/windows */
function built(commit: string | undefined = HEAD) {
  const dir = temp()
  writeFileSync(join(dir, WINDOWS_ASSET), 'the installer')
  writeSlip(dir, { build: 'aaaaaaaa', commit, installed: 1234 })
  return dir
}
const change = (dir: string, values: Record<string, unknown>) => writeFileSync(join(dir, BUILT), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, BUILT), 'utf8')), ...values }))

it('the news for Windows are its own where there are any', () => {
  const { windows, onGitHub: _, ...both } = JSON.parse(readFileSync(join(__dirname, '../whats-new.json'), 'utf8'))
  expect(notes).toEqual(both); expect(windowsNotes).toEqual(windows ?? both)
})
it('an installer from this version and this commit goes out, with a list the updater reads', () => {
  const dir = built(), out = temp()
  expect(refusedWindows(dir, HEAD)).toEqual([])
  writeWindowsUpdate(dir, out)
  // the Mac's two files are none of its business
  expect(readdirSync(out).sort()).toEqual([WINDOWS_ASSET, WINDOWS_LIST].sort())
  expect(readFileSync(join(out, WINDOWS_ASSET), 'utf8')).toBe('the installer')
  const list = JSON.parse(readFileSync(join(out, WINDOWS_LIST), 'utf8'))
  expect(Object.keys(list)).toEqual(['version', 'size', 'sha256', 'installed', 'notes'])
  expect(readRelease(list)).toMatchObject({ version, size: 13, sha256: sha256(join(dir, WINDOWS_ASSET)), installed: 1234, notes: windowsNotes })
})

it.each<[string, (dir: string) => void, RegExp]>([
  ['no installer', dir => rmSync(join(dir, WINDOWS_ASSET)), /there is no Panda-windows/],
  ['nothing said about where it came from', dir => rmSync(join(dir, BUILT)), /only an installer from pnpm build or the workflow/],
  ['another version', dir => change(dir, { version: '0.0.1' }), /it is 0\.0\.1/],
  ['another commit', dir => change(dir, { commit: 'b'.repeat(40) }), /built from b{40}/],
  ['changes that were not committed', dir => change(dir, { commit: undefined }), /changes that were not committed/],
  ['no word on the room it takes', dir => change(dir, { installed: 0 }), /how much room/],
  ['another file than the one that was checked', dir => writeFileSync(join(dir, WINDOWS_ASSET), 'the 1nstaller'), /not the file/],
  ['2 GB', dir => truncateSync(join(dir, WINDOWS_ASSET), 2 ** 31), /less than 2 GB/],
])('one with %s does not', (_what, spoil, why) => {
  const dir = built(); spoil(dir)
  expect(refusedWindows(dir, HEAD).join('\n')).toMatch(why)
})

it('is given by its folder or by itself', () => {
  expect(folderOf(join('dist', 'windows'))).toBe(join('dist', 'windows'))
  expect(folderOf(join('dist', 'windows', WINDOWS_ASSET))).toBe(join('dist', 'windows'))
})

it('takes from GitHub only what a finished job made of the same commit, and tells of the others that failed', () => {
  const answer = (over: Record<string, unknown> = {}, conclusion = 'success') => vi.fn((...args: string[]) => args[1] === 'view' ? JSON.stringify({ headSha: HEAD, jobs: [{ name: JOB, conclusion }, { name: 'sound', conclusion: 'failure' }, { name: 'left out', conclusion: 'skipped' }], ...over }) : '')
  const gh = answer()
  expect(takeRun('42', HEAD, '/to', gh)).toEqual(['sound: failure'])
  expect(gh.mock.calls.map(c => c.slice(0, 3))).toEqual([['run', 'view', '42'], ['run', 'download', '42']])
  expect(gh.mock.calls[1]).toEqual(expect.arrayContaining(['-n', ARTIFACT, '-D', '/to']))
  for (const [bad, why] of [[answer({ headSha: 'b'.repeat(40) }), /made from b{40}/], [answer({}, 'failure'), /ended with failure/], [answer({}, ''), /ended with/], [answer({ jobs: [] }), /is not in it/]] as const) {
    expect(() => takeRun('42', HEAD, '/to', bad)).toThrow(why)
    expect(bad).toHaveBeenCalledOnce()
  }
})

it('counts the room of an app with everything in its folders', () => {
  const dir = temp(); mkdirSync(join(dir, 'a', 'b'), { recursive: true })
  writeFileSync(join(dir, 'x'), '123'); writeFileSync(join(dir, 'a', 'b', 'y'), '4567')
  expect(sizeOf(dir)).toBe(7)
})

it('without a new installer the list that is out goes along byte for byte, and a release stops at any answer that could hide it', async () => {
  const from = built(), given = temp(), out = temp(); writeWindowsUpdate(from, given)
  const text = `${readFileSync(join(given, WINDOWS_LIST), 'utf8')}\n`, get = vi.fn(async () => new Response(text))
  expect(await keepWindowsList(out, get)).toEqual({ version, files: [join(out, WINDOWS_LIST)] })
  expect(get).toHaveBeenCalledExactlyOnceWith(WINDOWS_LATEST, { cache: 'no-store' }); expect(readFileSync(join(out, WINDOWS_LIST), 'utf8')).toBe(text)
  const none = temp()
  // there was no release for Windows yet
  expect(await keepWindowsList(none, async () => new Response('', { status: 404 }))).toEqual({ files: [] })
  for (const [answer, why] of [[new Response('', { status: 500 }), /\(500\)/], [new Response('', { status: 403 }), /\(403\)/], [new Response('<html>'), /can't be read/], [new Response('{"version":"1.0.0"}'), /can't be read/]] as const) await expect(keepWindowsList(none, async () => answer)).rejects.toThrow(why)
  await expect(keepWindowsList(none, async () => { throw new Error('offline') })).rejects.toThrow('offline')
  expect(readdirSync(none)).toEqual([])
})

it('the news of a version that is out does not go out again with the next one', async () => {
  const list = (notes: object) => async () => new Response(JSON.stringify({ version: '1.1.0', size: 1, sha256: 'a'.repeat(64), installed: 1, notes }))
  const first = { ru: 'Первая версия для Windows.', en: 'First version for Windows.' }
  expect(await oldWindowsNews(first, list(first))).toMatch(/what it said of 1\.1\.0 \(ru, en\)/); expect(await oldWindowsNews({ ru: 'Новое.', en: first.en }, list(first))).toMatch(/\(en\)/)
  expect(await oldWindowsNews({ ru: 'Новое.', en: 'New.' }, list(first))).toBeUndefined()
  // the first of all, whose text nobody is shown
  expect(await oldWindowsNews(first, async () => new Response('', { status: 404 }))).toBeUndefined()
  await expect(oldWindowsNews(first, async () => new Response('', { status: 500 }))).rejects.toThrow(/\(500\)/)
})

it('a release looks at the Windows installer before the long build here, publishes it with its list, and without one keeps the list there is', () => {
  const script = readFileSync(join(__dirname, '../scripts/release.mjs'), 'utf8')
  const at = (text: string) => { expect(script.split(text)).toHaveLength(2); return script.indexOf(text) }
  expect(at('refusedWindows(windows, head)')).toBeLessThan(at("'build.mjs'), '--keep'"))
  expect(at('if (unfit.length) throw')).toBeLessThan(at("'build.mjs'), '--keep'"))
  expect(at('await oldWindowsNews()')).toBeLessThan(at('if (old) throw')); expect(at('if (old) throw')).toBeLessThan(at("'build.mjs'), '--keep'"))
  expect(at('writeWindowsUpdate(windows, out)')).toBeLessThan(at("run('gh', 'release', 'create', tag, zip, list, ...pc,"))
  expect(at('await keepWindowsList(out)')).toBeLessThan(at('pc.push(...kept.files)')); expect(at('pc.push(...kept.files)')).toBeLessThan(at('if (dry) process.exit(0)'))
  // nothing goes to GitHub on a dry run
  expect(script.slice(0, at('if (dry) process.exit(0)'))).not.toContain("'create'")
})
