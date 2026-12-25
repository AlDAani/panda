import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import asar from '@electron/asar'
import { afterEach, expect, it } from 'vitest'
// @ts-expect-error plain script, no types
import { FORBIDDEN, foreign, missing, promised, strays } from '../scripts/check.mjs'
// @ts-expect-error plain script, no types
import { lostLibraries, otherArchive, otherDetails, started, unfit, WIN_NATIVE, windowsResources, withoutRuntime, wrongInstaller } from '../scripts/check-win.mjs'
import { version } from '../scripts/version.mjs'
// @ts-expect-error plain script, no types
import { WIN_HELPERS } from '../scripts/winHelpers.mjs'

const require = createRequire(import.meta.url), config = require('../electron-builder.cjs')()
const { RUNTIME_FILES } = require('../scripts/windows-runtime.cjs') as { RUNTIME_FILES: string[] }
const roots: string[] = []
afterEach(() => { roots.splice(0).forEach(p => rmSync(p, { recursive: true, force: true })) })
const temp = () => { const p = mkdtempSync(join(tmpdir(), 'panda-win-check-')); roots.push(p); return p }
const writer = (dir: string) => (file: string, text: string | Buffer = 'x') => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text) }

/** a Windows program or library as far as its header goes; signature: how long the one at its end is */
function program(text = 'code', { machine = 0x8664, signature = 0, imports = '' } = {}) {
  const at = 128, options = at + 24, body = Buffer.from(text + imports)
  const b = Buffer.alloc(at + 24 + 240); b.write('MZ'); b.writeUInt32LE(at, 60); b.write('PE\0\0', at, 'latin1'); b.writeUInt16LE(machine, at + 4); b.writeUInt16LE(0x20b, options)
  if (!signature) return Buffer.concat([b, body])
  const pad = Buffer.alloc((8 - ((b.length + body.length) % 8)) % 8), end = b.length + body.length + pad.length
  b.writeUInt32LE(0xabcdef, options + 64); b.writeUInt32LE(end, options + 112 + 32); b.writeUInt32LE(signature, options + 112 + 36)
  return Buffer.concat([b, body, pad, Buffer.alloc(signature, 0xaa)])
}
const LIBRARIES = ['ggml-base.dll', 'ggml-cpu-haswell.dll', 'ggml-vulkan.dll', 'whisper.dll']

/** the sources as git has them, as far as electron-builder.yml names them */
function sourcesIn(base: string) {
  const source = writer(join(base, 'app'))
  for (const f of ['../LICENSE', '../THIRD_PARTY_NOTICES.md', ...['tray.png', 'tray@2x.png', 'tray-color.png', 'tray-color-dark@2x.png', 'tray-recording.png', 'app-icons/dynamic-dark.png', 'licenses/a.txt', 'licenses-windows/opus-BSD.txt', 'speed/clip.wav', 'sounds/rec-start.wav'].map(f => join('resources', f))]) source(f)
  return source
}
/** the resources of a finished Windows app, made from sources that have what the build leaves in them */
function packed() {
  const base = temp(), sources = join(base, 'app'), root = join(base, 'resources'), installed = join(base, 'node_modules')
  const source = sourcesIn(base), put = writer(root), install = writer(installed)
  for (const f of [...WIN_HELPERS, ...LIBRARIES, '../dict/words']) source(join('resources/bin', f))
  const list = windowsResources(config, sources)
  for (const f of promised(list, sources)) put(f)
  put('app.asar'); put('app.asar.unpacked/node_modules/koffi/index.js')
  for (const name of WIN_NATIVE as string[]) for (const f of ['lib/x.node', 'lib/y.dll']) { install(join(name, f), program()); put(join('app.asar.unpacked/node_modules', name, f), program()) }
  return { root, put, missing: () => missing(root, windowsResources(config, sources), sources, installed, WIN_NATIVE) as string[], strays: () => strays(root, { ...config, extraResources: windowsResources(config, sources) }, sources) as string[] }
}

it('a Windows app that has all electron-builder.yml promises, and nothing else, passes', () => {
  const app = packed()
  expect(app.missing()).toEqual([]); expect(app.strays()).toEqual([])
})

it.each(['bin/panda-audio.exe', 'bin/panda-system.exe', 'bin/panda-mcp.exe', 'bin/whisper-server.exe', 'bin/parakeet-server.exe', 'bin/ggml-vulkan.dll', 'dict/words', 'tray-color.png', 'tray-color-dark@2x.png',
  'app-icons/dynamic-dark.png', 'licenses/opus-BSD.txt', 'licenses/rust-crates.txt', 'licenses/LICENSE.txt', 'vad/ggml-silero-v6.2.0.bin', 'sounds/rec-start.wav', 'speed/clip.wav'])('one without %s, or with an empty one, does not', file => {
  const app = packed()
  rmSync(join(app.root, file)); expect(app.missing()).toEqual([file])
  app.put(file, ''); expect(app.missing()).toEqual([file])
})

it('helpers that were never built are missed, although electron-builder says nothing of them', () => {
  const base = temp(), sources = join(base, 'app'); sourcesIn(base)
  const list = promised(windowsResources(config, sources), sources) as string[]
  expect(list).toEqual(expect.arrayContaining(['bin/panda-audio.exe', 'bin/*.dll', 'dict/words', 'licenses/rust-crates.txt']))
  expect(list).not.toContain('bin/panda-mac')
})

it.each(WIN_NATIVE as string[])('nor does one that lost or damaged a library of %s, while a signature on it changes nothing', name => {
  const app = packed(), file = join('app.asar.unpacked/node_modules', name, 'lib/y.dll')
  for (const text of ['', 'y', program('c0de'), program('c0de', { signature: 64 })]) { app.put(file, text); expect(app.missing()).toEqual([`${name}/lib/y.dll`]) }
  app.put(file, program('code', { signature: 64 })); expect(app.missing()).toEqual([])
})

it.each(['bin/old.exe', 'bin/panda-mac', 'elevate.exe', 'app-update.yml', 'licenses/note.txt', 'app.asar.unpacked/node_modules/other/x.dll'])('%s, which nobody promised, is named', file => {
  const app = packed()
  app.put(file); expect(app.strays()).toEqual([file])
})

it('names what has something of the app Panda came from in it', () => {
  const app = packed()
  app.put('bin/panda-system.exe', `\0${(FORBIDDEN as string[])[0]}\0`)
  expect(foreign(app.root, FORBIDDEN)).toEqual([`bin/panda-system.exe has ${(FORBIDDEN as string[])[0]}`])
})

it("its own programs are for 64-bit Windows, and need no runtime a fresh one lacks", () => {
  const bin = temp(), put = writer(bin)
  for (const f of [...WIN_HELPERS, ...LIBRARIES]) put(f, program())
  put('notes.txt', 'VCRUNTIME140.dll')
  expect(unfit(bin)).toEqual([]); expect(lostLibraries(bin)).toEqual([])
  put('panda-audio.exe', program('code', { imports: '\0VCRUNTIME140.dll\0' })); put('whisper.dll', program('code', { imports: '\0MSVCP140.dll\0' })); put('panda-mcp.exe', program('code', { machine: 0xaa64 })); put('panda-system.exe', 'x')
  expect(unfit(bin).sort()).toEqual(['bin/panda-audio.exe needs VCRUNTIME140.dll, which a fresh Windows does not have', 'bin/panda-mcp.exe is no program for 64-bit Windows', 'bin/panda-system.exe is no program for 64-bit Windows', 'bin/whisper.dll needs MSVCP140.dll, which a fresh Windows does not have'])
  for (const f of LIBRARIES) rmSync(join(bin, f))
  expect(lostLibraries(bin)).toHaveLength(3)
})

it('the notes engine has its runtime beside every build of it', () => {
  const root = temp(), put = writer(root), dir = (build: string) => `app.asar.unpacked/node_modules/@node-llama-cpp/${build}/bins/${build}`
  for (const build of ['win-x64', 'win-x64-vulkan']) for (const f of ['llama-addon.node', ...RUNTIME_FILES]) put(`${dir(build)}/${f}`)
  // NVIDIA's part alone has no engine in it
  put(`${dir('win-x64-cuda-ext')}/ggml-cuda.dll`)
  expect(withoutRuntime(root)).toEqual([])
  rmSync(join(root, dir('win-x64-vulkan'), 'msvcp140.dll'))
  expect(withoutRuntime(root)).toEqual(['win-x64-vulkan/msvcp140.dll'])
})

it('an archive with another list of files than the program vouches for is refused, as Electron would', async () => {
  const base = temp(), put = writer(join(base, 'app')); put('index.js')
  const archive = join(base, 'app.asar'), exe = join(base, 'Panda.exe')
  await asar.createPackage(join(base, 'app'), archive)
  const value = createHash('sha256').update(asar.getRawHeader(archive).headerString).digest('hex')
  // the way electron-builder writes it into the program
  writeFileSync(exe, Buffer.concat([program(), Buffer.from(JSON.stringify([{ file: 'resources\\app.asar', alg: 'SHA256', value }]))]))
  expect(otherArchive(exe, archive)).toEqual([])
  writeFileSync(exe, program()); expect(otherArchive(exe, archive)).toHaveLength(1)
})

it('names a program that shows another name or version', () => {
  const good = { ProductName: 'Panda', FileDescription: 'Panda', CompanyName: 'AlDAani', FileVersion: version, ProductVersion: `${version}.0` }
  expect(otherDetails(good)).toEqual([])
  expect(otherDetails({ ...good, ProductName: 'Electron' })).toEqual(['Panda.exe calls itself Electron'])
  expect(otherDetails({ ...good, FileVersion: `${version}1` })).toEqual([`Panda.exe FileVersion is ${version}1, and this is ${version}`])
  expect(otherDetails({ ...good, CompanyName: 'Frigade Inc.' })).toHaveLength(1)
  // Windows could not be asked
  expect(otherDetails({})).toHaveLength(3)
})

it('a program that lacks a library, crashed or was not there did not start', () => {
  expect([0, 1].every(started)).toBe(true)
  // STATUS_DLL_NOT_FOUND, STATUS_ACCESS_VIOLATION, and no answer
  expect([0xc0000135, 0xc0000005, null].some(started)).toBe(false)
})

it('an installer that asks for an admin, is too large or is not there is refused', () => {
  const file = join(temp(), 'setup.exe'), manifest = (level: string) => writeFileSync(file, `MZ <requestedExecutionLevel level="${level}" uiAccess="false"/>`)
  expect(wrongInstaller(file)).toHaveLength(1)
  manifest('asInvoker'); expect(wrongInstaller(file)).toEqual([])
  manifest('requireAdministrator'); expect(wrongInstaller(file)[0]).toContain('requireAdministrator')
  // larger than the longest text Node can make, and below what GitHub takes
  manifest('asInvoker'); truncateSync(file, 600 * 2 ** 20); expect(wrongInstaller(file)).toEqual([])
  writeFileSync(file, 'MZ'); expect(wrongInstaller(file)[0]).toContain('nothing known')
  truncateSync(file, 2 ** 31); expect(wrongInstaller(file)[0]).toContain('less than 2 GB')
})

// checkWindows() itself needs a finished app and Windows: that it asks each of these is read from the script
it('the check of a finished Windows app goes by all of these, and stops the build', () => {
  const script = readFileSync(join(__dirname, '../scripts/check-win.mjs'), 'utf8'), check = script.slice(script.indexOf('export function checkWindows('))
  for (const call of ['...missing(resources, extraResources, undefined, undefined, WIN_NATIVE)', '...strays(resources, { ...config, extraResources })', '...foreign(resources, FORBIDDEN), ...unfit(bin)', '...lostLibraries(bin)', '...withoutRuntime(resources)', "...silentHelpers(bin, ['panda-mcp.exe'])",
    '...unbuilt(archive)', '...unloadable(archive)', '...otherBuilt(archive), ...otherArchive(program, archive), ...otherDetails(details(program))', '...wrongInstaller(installer)']) expect(check).toContain(`problems.push(${call}`)
  expect(check).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'self';`)
  expect(check).toContain('if (problems.length) throw')
  const build = readFileSync(join(__dirname, '../scripts/build.mjs'), 'utf8')
  const steps = ["'--win', '--publish', 'never'", 'checkWindows(unpacked, join(next, WINDOWS_ASSET))', 'copyFileSync(join(next, WINDOWS_ASSET)', 'writeSlip(out'].map(step => build.indexOf(step))
  expect(steps[0]).toBeGreaterThan(-1); expect(steps).toEqual([...steps].sort((a, b) => a - b))
})
