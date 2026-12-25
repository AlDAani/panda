import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import asar from '@electron/asar'
import { afterEach, expect, it, vi } from 'vitest'
// @ts-expect-error plain script, no types
import { FORBIDDEN, foreign, missing, NATIVE, otherBuilt, otherList, otherVersions, PLACES, promised, silentHelpers, strays, unbuilt, unloadable } from '../scripts/check.mjs'
// @ts-expect-error plain script, no types
import { linkOldHelper } from '../scripts/macHelpers.mjs'
import { version } from '../scripts/version.mjs'
import { canLink } from './setup/links'

const config = createRequire(import.meta.url)('../electron-builder.cjs')()
const roots: string[] = []
afterEach(() => { roots.splice(0).forEach(p => rmSync(p, { recursive: true, force: true })) })
/** each library package as it is installed: two libraries, one of which loads the other */
const LIBRARIES = ['lib/x.node', 'lib/y.so']
/** Resources of a finished app, as far as the check looks at them, and the installed packages its libraries came from */
function packed() {
  const base = mkdtempSync(join(tmpdir(), 'panda-packed-')), root = join(base, 'Resources'), installed = join(base, 'node_modules'); roots.push(base)
  const write = (dir: string) => (file: string, text: string | Buffer = 'x') => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text) }
  const put = write(root), install = write(installed)
  for (const f of promised(config.extraResources)) put(f)
  for (const f of ['app.asar', 'icon.icns', 'LICENSE.electron.txt', 'LICENSES.chromium.html', 'ru.lproj/locale.pak', 'app.asar.unpacked/node_modules/koffi/index.js']) put(f)
  if (canLink) linkOldHelper(join(root, 'bin'))
  for (const name of NATIVE as string[]) for (const f of [...LIBRARIES, 'package.json']) { install(join(name, f)); put(join('app.asar.unpacked', 'node_modules', name, f)) }
  return { root, put, install, missing: () => missing(root, config.extraResources, undefined, installed) as string[], strays: () => strays(root, config) as string[] }
}
/** a library with one instruction list and a signature, as long as the signer makes it */
function library(text: string, signature: number, note = 0) {
  const b = Buffer.alloc(32 + 16 + 8 + signature, 0xaa)
  b.fill(0, 0, 48)
  for (const [at, v] of [[0, 0xfeedfacf], [16, 1], [20, 16], [24, note], [32, 0x1d], [36, 16], [40, 56], [44, signature]]) b.writeUInt32LE(v, at)
  b.write(text.padEnd(8), 48)
  return b
}

it('an app that has all electron-builder.yml promises, and nothing else, passes', () => {
  const app = packed()
  expect(app.missing()).toEqual([]); expect(app.strays()).toEqual([]); expect(foreign(app.root)).toEqual([])
})

it.each(['bin/whisper-server', 'vad/ggml-silero-v6.2.0.bin', 'speed/clip.wav', 'tray.png', 'tray-titled@2x.png', 'sounds/dictation-start.wav', 'sounds/rec-trouble.wav',
  'licenses/LICENSE.txt', 'licenses/THIRD_PARTY_NOTICES.md', 'licenses/parakeet-tdt-0.6b-v3-CC-BY-4.0.txt', 'licenses/onnxruntime-MIT.txt'])('one without %s, or with an empty one, does not', file => {
  const app = packed()
  rmSync(join(app.root, file)); expect(app.missing()).toEqual([file])
  app.put(file, ''); expect(app.missing()).toEqual([file])
})

it.each(NATIVE as string[])('nor one that lost or damaged any one library in %s', name => {
  for (const lost of LIBRARIES) {
    const app = packed(), file = join('app.asar.unpacked', 'node_modules', name, lost)
    rmSync(join(app.root, file)); expect(app.missing()).toEqual([`${name}/${lost}`])
    for (const text of ['', 'y', 'xx']) { app.put(file, text); expect(app.missing()).toEqual([`${name}/${lost}`]) }
  }
  const app = packed()
  rmSync(join(app.root, 'app.asar.unpacked', 'node_modules', name), { recursive: true })
  expect(app.missing()).toEqual(LIBRARIES.map(f => `${name}/${f}`))
})

it('a library signed again with the app is the same library, and one with other code is not', () => {
  const app = packed(), name = NATIVE[0], file = join('app.asar.unpacked', 'node_modules', name, LIBRARIES[0])
  app.install(join(name, LIBRARIES[0]), library('code', 40))
  app.put(file, library('code', 24, 1)); expect(app.missing()).toEqual([])
  app.put(file, library('c0de', 40)); expect(app.missing()).toEqual([`${name}/${LIBRARIES[0]}`])
})

it('a library that is not even installed is missed too', () => {
  const app = packed()
  expect(missing(app.root, config.extraResources, undefined, join(app.root, 'nowhere'))).toEqual(NATIVE)
})

it.each(['extra/run.sh', 'bin/old-helper', 'vad/old.bin', 'app-update.yml', 'licenses/note.txt', 'app-icons/old.png', 'app.asar.unpacked/run.sh',
  'app.asar.unpacked/node_modules/@reflink/reflink/index.js', 'app.asar.unpacked/node_modules/other/koffi/index.js'])('%s, which nobody promised, is named', file => {
  const app = packed()
  app.put(file); expect(app.strays()).toEqual([file])
})

it('names every file that has something of the app Panda came from in it, app.asar too', () => {
  expect(FORBIDDEN).toEqual(expect.arrayContaining(['so.yogurt', 'yogurt://', 'yogurt.so', 'FrigadeHQ', 'Application Support/Yogurt']))
  for (const file of ['licenses/LICENSE.txt', 'bin/whisper-server', 'app.asar', 'app.asar.unpacked/node_modules/koffi/index.js']) for (const text of FORBIDDEN as string[]) {
    const app = packed()
    app.put(file, Buffer.concat([Buffer.from([0, 255]), Buffer.from(`see ${text} for more`), Buffer.from([0])]))
    expect(foreign(app.root)).toContain(`${file} has ${text}`)
  }
})

it('names a program that tells where on this computer it was built', () => {
  expect(PLACES).toEqual([join(__dirname, '../..'), homedir()])
  for (const place of PLACES as string[]) {
    const app = packed()
    app.put('bin/whisper-server', `\0${place}/native/whisper.cpp\0`)
    expect(foreign(app.root)).toContain(`bin/whisper-server has ${place}`)
  }
  // so the speech servers are built with other names for their sources
  const script = readFileSync(join(__dirname, '../scripts/native.sh'), 'utf8')
  expect(script).toContain('-ffile-prefix-map=$(pwd -P)/$dir=whisper.cpp'); expect(script).toContain('-DCMAKE_C_FLAGS="$places" -DCMAKE_CXX_FLAGS="$places"')
})

it('a folder that Finder has shown promises no more than before', () => {
  const root = mkdtempSync(join(tmpdir(), 'panda-promised-')), list = [{ from: 'licenses', to: 'licenses' }]; roots.push(root)
  mkdirSync(join(root, 'licenses', 'more'), { recursive: true })
  for (const f of ['LICENSE.txt', '.DS_Store', 'more/MIT.txt', 'more/.DS_Store']) writeFileSync(join(root, 'licenses', f), 'x')
  expect(promised(list, root).sort()).toEqual(['licenses/LICENSE.txt', 'licenses/more/MIT.txt'])
})

it('nor is what Finder left among the built files missed in the archive, with the \\ of a Windows path either', async () => {
  const app = await archived()
  // in a folder there, and a file of this name on a Mac
  for (const f of ['.DS_Store', 'renderer/.DS_Store', 'renderer\\.DS_Store']) writeFileSync(join(app.base, 'app', 'out', f), 'x')
  expect(app.unbuilt()).toEqual([])
})

it.skipIf(!canLink)('a link that leads nowhere is named, not stumbled over', () => {
  const app = packed()
  symlinkSync('gone', join(app.root, 'bin', 'broken'))
  expect(foreign(app.root)).toEqual(['bin/broken is a link to nothing']); expect(app.strays()).toEqual(['bin/broken'])
})

it('names each place that has another version', () => {
  const plist = { CFBundleShortVersionString: version, CFBundleVersion: version, PandaVersion: version }
  expect(otherVersions(plist, { version })).toEqual([])
  for (const key of Object.keys(plist)) expect(otherVersions({ ...plist, [key]: '0.3.124' }, { version })).toEqual([`Info.plist ${key} is 0.3.124, and this is ${version}`])
  expect(otherVersions(plist, {})).toEqual([`package.json version is undefined, and this is ${version}`])
})

/** a built app of two packages, one of which needs a third, and its archive; change: what goes wrong on the way there */
async function archived(change: (inApp: (file: string, text?: string) => void) => void = () => {}) {
  const base = mkdtempSync(join(tmpdir(), 'panda-asar-')), root = join(base, 'app'), packed = join(base, 'packed'), archive = join(base, 'Resources', 'app.asar'); roots.push(base)
  const put = (dir: string) => (file: string, text?: string) => { const path = join(dir, file); if (text === undefined) return rmSync(path, { recursive: true }); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }
  const built = { 'out/main/index.js': 'main', 'out/renderer/index.html': '<head>' }
  const meta = (version: string, dependencies = {}) => JSON.stringify({ version, dependencies })
  const packages = { 'node_modules/one/package.json': meta('1.0.0', { three: '3' }), 'node_modules/one/index.js': 'one', 'node_modules/two/package.json': meta('2.0.0'), 'node_modules/two/lib/two.cjs': 'two',
    // its own copy, beside it
    'node_modules/one/node_modules/three/package.json': meta('3.0.0', { one: '1' }), 'node_modules/one/node_modules/three/three.js': 'three' }
  for (const [file, text] of Object.entries({ ...built, 'package.json': JSON.stringify({ dependencies: { one: '1', two: '2' } }) })) { put(root)(file, text); put(packed)(file, text) }
  // installed in the folder above, as pnpm does; what electron-builder leaves out is no loss
  for (const [file, text] of Object.entries(packages)) { put(base)(file, text); put(packed)(file, text) }
  for (const file of ['one/README.md', 'one/index.d.ts', 'one/test/a.js']) put(base)(join('node_modules', file), 'x')
  change(put(packed))
  mkdirSync(dirname(archive)); await asar.createPackageWithOptions(packed, archive, { unpackDir: '**/node_modules/two' })
  // it says so before the last bytes are written, and on a busy computer they come later
  type Entry = { size?: number; unpacked?: boolean; files?: Record<string, Entry> }
  const inside = (e: Entry): number => (e.files ? Object.values(e.files).reduce((sum, f) => sum + inside(f), 0) : e.unpacked ? 0 : e.size ?? 0)
  await vi.waitFor(() => { const { header, headerSize } = asar.getRawHeader(archive); expect(statSync(archive).size).toBe(8 + headerSize + inside(header as Entry)) })
  return { archive, base, unbuilt: () => unbuilt(archive, join(root, 'out')) as string[], unloadable: () => unloadable(archive, root) as string[] }
}

it('an archive with the built code, the packages it loads and what those need passes', async () => {
  const app = await archived()
  expect(app.unbuilt()).toEqual([]); expect(app.unloadable()).toEqual([])
})

it('names built files that are not in the archive, or are other ones there', async () => {
  const app = await archived(inApp => { inApp('out/main/index.js', 'mian'); inApp('out/renderer') })
  expect(app.unbuilt().sort()).toEqual(['out/main/index.js', 'out/renderer/index.html'])
})

it('names packages the app could not load: gone, of another version, not whole, or needed by another', async () => {
  const lost = async (change: Parameters<typeof archived>[0]) => (await archived(change)).unloadable()
  expect(await lost(inApp => inApp('node_modules/two'))).toEqual(['two 2.0.0'])
  expect(await lost(inApp => inApp('node_modules/two/package.json', '{"version":"2.0.1"}'))).toEqual(['two 2.0.0'])
  expect(await lost(inApp => inApp('node_modules/one/index.js'))).toEqual(['one/index.js'])
  expect(await lost(inApp => inApp('node_modules/one/index.js', 'eno'))).toEqual(['one/index.js'])
  expect(await lost(inApp => inApp('node_modules/one/node_modules'))).toEqual(['three 3.0.0'])
  // listed in the archive, and not on the disk beside it
  const app = await archived()
  rmSync(join(`${app.archive}.unpacked`, 'node_modules/two/lib/two.cjs')); expect(app.unloadable()).toEqual(['two/lib/two.cjs'])
  rmSync(join(`${app.archive}.unpacked`, 'node_modules/two'), { recursive: true }); expect(app.unloadable()).toEqual(['two 2.0.0'])
  // and one that package.json asks for and nobody installed
  rmSync(join(app.base, 'node_modules/two'), { recursive: true }); expect(app.unloadable()).toEqual(['two, which is not installed'])
})

it('names a build whose code goes by another version than package.json', async () => {
  const good = { 'out/main/index.js': `var VERSION = "${version}";`, 'out/renderer/assets/index-x.js': `name="Panda ${version}"` }
  const built = async (files: Record<string, string>) => otherBuilt((await archived(inApp => { for (const [f, text] of Object.entries(files)) inApp(f, text) })).archive)
  expect(await built(good)).toEqual([])
  expect(await built({ ...good, 'out/main/index.js': 'var VERSION = "0.0.0";' })).toEqual([`the updater does not go by ${version}`])
  expect(await built({ ...good, 'out/renderer/assets/index-x.js': 'name="Panda"' })).toEqual([`the windows do not say Panda ${version}`])
})

// the stand-in for the helper is a shell script
it.skipIf(process.platform === 'win32')('starts the helper for AI apps under both names, in a profile of its own and without opening Panda', () => {
  const bin = mkdtempSync(join(tmpdir(), 'panda-bin-')), log = join(bin, 'log'); roots.push(bin)
  const helper = (last: string) => { writeFileSync(join(bin, 'panda-mcp'), `#!/bin/sh\necho "$PANDA_MCP_NO_LAUNCH $PANDA_USER_DATA $(ls "$PANDA_USER_DATA")" >> "${log}"\n${last}\n`); chmodSync(join(bin, 'panda-mcp'), 0o755) }
  const says = 'echo "Panda isn\'t running, and it couldn\'t be opened." >&2; exit 1'
  helper(says)
  // something else under the old name could be the helper of another app, which would open that one
  writeFileSync(join(bin, 'yogurt-mcp'), `#!/bin/sh\necho started >> "${log}"\n`); chmodSync(join(bin, 'yogurt-mcp'), 0o755)
  expect(silentHelpers(bin)).toEqual([])
  expect(readFileSync(log, 'utf8')).not.toContain('started')
  linkOldHelper(bin); rmSync(log)
  expect(silentHelpers(bin)).toEqual([])
  const runs = readFileSync(log, 'utf8').trim().split('\n').map(l => l.split(' '))
  expect(runs).toHaveLength(2)
  for (const [guard, profile, files] of runs) { expect([guard, files]).toEqual(['1', 'quit-by-user']); expect(profile).not.toContain('Application Support') }
  helper('exit 0')
  expect(silentHelpers(bin)).toEqual(['panda-mcp', 'yogurt-mcp'])
}, 30_000)

it('an archive with another list of files than Info.plist vouches for is refused, as Electron would', async () => {
  const { archive } = await archived(), hash = createHash('sha256').update(asar.getRawHeader(archive).headerString).digest('hex')
  const plist = (hash: string) => ({ ElectronAsarIntegrity: { 'Resources/app.asar': { algorithm: 'SHA256', hash } } })
  expect(otherList(archive, plist(hash))).toEqual([])
  for (const wrong of [plist('0c2f5e90'), {}]) expect(otherList(archive, wrong)).toHaveLength(1)
})

// check() itself needs a finished app, which only a build has: that it asks each of these is read from the script
it('the check of a finished app goes by all of these, and stops the build', () => {
  const script = readFileSync(join(__dirname, '../scripts/check.mjs'), 'utf8'), check = script.slice(script.indexOf('export function check(bundle)'))
  for (const call of ['...missing(resources, extraResources)', '...strays(resources, config)', '...foreign(resources)', '...unbuilt(archive)', '...unloadable(archive)', '...otherVersions(plist, meta), ...otherBuilt(archive), ...otherList(archive, plist)',
    "...silentHelpers(join(resources, 'bin'))", '...refusedAsUpdate(bundle)']) expect(check).toContain(`problems.push(${call}`)
  expect(check).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'self';`)
  expect(check).toMatch(/for \(const name of MAC_HELPERS\) \{\n\s+const kind = spawnSync\('lipo', \['-archs', join\(resources, 'bin', name\)\]/)
  expect(check).toContain("if (!hasOldHelper(join(resources, 'bin'))) problems.push(")
  expect(check).toContain('if (problems.length) throw')
})

it('has one version, from package.json', () => {
  expect(version).toMatch(/^\d+\.\d+\.\d+$/)
  expect(version).toBe(createRequire(import.meta.url)('../package.json').version)
  expect(config.mac.extendInfo.PandaVersion).toBe(version)
})
