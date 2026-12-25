// Looks inside the built app: that everything it needs is there and starts, that nothing else came along, and that it is
// Panda and only Panda. FORBIDDEN is the app Panda came from: its ids, its services and its data, which may be on this Mac too.
// check() is for the Mac's app; check-win.mjs is for Windows' and uses the parts that are the same.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkAsar } from './asar-check.mjs'
import { hasOldHelper, MAC_HELPERS } from './macHelpers.mjs'
import { refusedAsUpdate } from './update.mjs'
import { OLD_MCP_HELPER } from '../src/shared/oldNames.ts'
import { APP_ID, app, ID, repo, version } from './version.mjs'

const require = createRequire(import.meta.url), asar = require('@electron/asar')
export const FORBIDDEN = ['so.yogurt', 'yogurt://', 'yogurt.so', 'FrigadeHQ', 'Application Support/Yogurt', 'releases/latest/download/latest', "'appData'), 'Yogurt'", '"appData"), "Yogurt"']
export const OTHER_APP = /yogurt|frigade/i
/** A compiler writes down where the sources were: nobody who gets the app needs to know that of this computer */
export const PLACES = [repo, homedir()]
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)])

/** What the check says of a file has / in it, on Windows too, and so do the rules below */
export const slash = (path) => path.replaceAll(sep, '/')

/** Loaded from disk, outside app.asar: the notes model's engine, telling voices apart, Cohere Transcribe and what loads it */
export const NATIVE = ['@node-llama-cpp/mac-arm64-metal', 'sherpa-onnx-darwin-arm64', '@transcribe-cpp/darwin-arm64-metal', '@koromix/koffi-darwin-arm64']

/** Finder leaves one in a folder it has shown; electron-builder never packs it, and git does not tell of it. The path is as this system writes it. */
const isFinders = (f) => /(^|[\\/])\.DS_Store$/.test(f)
/** Every file electron-builder.yml puts into Resources: a file it names and does not find, it leaves out without a word */
export function promised(extraResources, root = app) {
  return extraResources.flatMap(({ from, to, filter }) => {
    const source = join(root, from)
    if (!filter && existsSync(source) && !statSync(source).isDirectory()) return [slash(to)]
    return (filter ?? files(source).filter((f) => !isFinders(f)).map((f) => f.slice(source.length + 1))).map((name) => slash(join(to, name)))
  })
}
const filled = (path) => existsSync(path) && statSync(path).size > 0
/** A program or library without what signing changes in it: the list at its start and the signature at its end */
function code(path) {
  const b = readFileSync(path)
  if (b.length > 64 && b.readUInt16LE(0) === 0x5a4d) return windowsCode(b)
  if (b.length < 32 || b.readUInt32LE(0) !== 0xfeedfacf) return b
  const start = 32 + b.readUInt32LE(20)
  let end = b.length
  for (let i = b.readUInt32LE(16), p = 32; i > 0 && p + 16 <= start && start <= b.length; i--, p += b.readUInt32LE(p + 4)) if (b.readUInt32LE(p) === 0x1d) end = b.readUInt32LE(p + 8)
  return b.subarray(start, end)
}
/** The same for Windows: signing writes a checksum and the signature's place into the header, and fills up to a multiple of 8 before it */
function windowsCode(b) {
  const at = b.readUInt32LE(60), options = at + 24
  if (at + 24 + 152 > b.length || b.readUInt32LE(at) !== 0x4550) return b
  const signature = options + (b.readUInt16LE(options) === 0x20b ? 112 : 96) + 32, start = b.readUInt32LE(signature)
  const bare = Buffer.from(start ? b.subarray(0, start) : b)
  bare.fill(0, options + 64, options + 68); bare.fill(0, signature, signature + 8)
  let end = bare.length
  while (end && !bare[end - 1]) end--
  return bare.subarray(0, end)
}
/** What of that is not in the app, or is there empty; and each library that is not there as it was installed: one of them missing, and the rest don't load */
export function missing(resources, extraResources, root = app, installed = join(repo, 'node_modules'), native = NATIVE) {
  const natives = native.flatMap((name) => {
    const source = join(installed, name), own = existsSync(source) ? files(source).filter((f) => /\.(node|dylib|so|dll|metallib)$/.test(f)) : []
    if (!own.length) return [name]
    return own.map((f) => slash(join(name, f.slice(source.length + 1)))).filter((f) => {
      const packed = join(resources, 'app.asar.unpacked', 'node_modules', f)
      return !filled(packed) || !code(packed).equals(code(join(installed, f)))
    })
  })
  return [...promised(extraResources, root).filter((f) => !filled(join(resources, f))), ...natives]
}
/** What electron-builder and Electron put into Resources themselves */
const THEIRS = /^(app\.asar|icon\.icns|LICENSE\.electron\.txt|LICENSES\.chromium\.html|[\w-]+\.lproj\/.+)$/
/** What is in Resources and nobody promised; outside app.asar only the packages asarUnpack names. The link for AI apps has a check of its own. */
export function strays(resources, { extraResources, asarUnpack }, root = app) {
  const known = new Set([...promised(extraResources, root), `bin/${OLD_MCP_HELPER}`])
  const loose = asarUnpack.map((p) => new RegExp(`^app\\.asar\\.unpacked/${p.replace(/^\*\*\//, '').replace(/\/\*\*$/, '/').replaceAll('*', '[^/]*')}`))
  return files(resources).map((f) => slash(f.slice(resources.length + 1))).filter((f) => !known.has(f) && !THEIRS.test(f) && !loose.some((p) => p.test(f)))
}
const listed = (archive) => new Set(asar.listPackage(archive, {}).map((p) => p.slice(1)))
/** A file of the app, whether it is in the archive or beside it; none: not there */
export const packedFile = (archive, f) => { try { return asar.extractFile(archive, normalize(f)) } catch { return undefined } }
/** Electron starts no app whose archive has another list of files than the one Info.plist vouches for */
export function otherList(archive, plist) {
  const told = plist.ElectronAsarIntegrity?.['Resources/app.asar']?.hash
  return told === createHash('sha256').update(asar.getRawHeader(archive).headerString).digest('hex') ? [] : ['app.asar is not the one Info.plist has the hash of: Electron would not start it']
}
/** Which of the built files are not in the archive as they were built */
export function unbuilt(archive, built = join(app, 'out')) {
  return files(built).map((f) => f.slice(built.length + 1)).filter((f) => !isFinders(f) && !packedFile(archive, join('out', f))?.equals(readFileSync(join(built, f)))).map((f) => slash(join('out', f)))
}
/** electron-builder leaves these out of every package */
const UNPACKED = /(^|\/)(tests?|__tests__|examples?|powered-test)\//
/**
 * The packages the app loads as they are, and all that those need: which are not in the app, or not with the code that is
 * installed. The build bundles everything but package.json's dependencies, so these are the ones to look for.
 */
export function unloadable(archive, root = app) {
  const packed = listed(archive), seen = new Set(), problems = []
  // the way Node looks for a package: beside the one that asks, then in each folder above
  const find = (has, from, name) => {
    for (let at = from; ; at = dirname(at)) {
      const place = join(at, 'node_modules', name)
      if (has(join(place, 'package.json'))) return place
      if (at === dirname(at)) return undefined
    }
  }
  const look = (name, inApp, onDisk) => {
    const source = find(existsSync, onDisk, name), place = find((f) => packed.has(f), inApp, name)
    if (!source) { problems.push(`${name}, which is not installed`); return }
    if (seen.has(place)) return
    seen.add(place)
    const own = place && packedFile(archive, join(place, 'package.json')), meta = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
    // electron-builder tidies package.json, so only its version is compared
    if (!own || JSON.parse(own).version !== meta.version) { problems.push(`${name} ${meta.version}`); return }
    for (const f of files(source).map((f) => slash(f.slice(source.length + 1)))) {
      if (!/\.(js|cjs|mjs|json|wasm)$/.test(f) || f === 'package.json' || f.startsWith('node_modules/') || UNPACKED.test(f)) continue
      if (!packedFile(archive, join(place, f))?.equals(readFileSync(join(source, f)))) problems.push(`${name}/${f}`)
    }
    for (const need of Object.keys(meta.dependencies ?? {})) look(need, place, source)
  }
  for (const name of Object.keys(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies)) look(name, '.', root)
  return problems
}
/** Which file has what of FORBIDDEN or PLACES in it, or of the words given; app.asar keeps its files as they are, so they are read with it */
export function foreign(dir, words = [...FORBIDDEN, ...PLACES]) {
  return files(dir).flatMap((file) => {
    const name = slash(file.slice(dir.length + 1))
    if (!existsSync(file)) return [`${name} is a link to nothing`]
    const bytes = readFileSync(file)
    return words.filter((s) => bytes.includes(s)).map((s) => `${name} has ${s}`)
  })
}
/** The code goes by a version put in when it was built: the updater by the one in the main program, the person by the one in the windows */
export function otherBuilt(archive) {
  const windows = [...listed(archive)].map(slash).filter((f) => /^out\/renderer\/assets\/[^/]+\.js$/.test(f)).map((f) => packedFile(archive, f))
  return [
    ...(packedFile(archive, 'out/main/index.js')?.includes(`VERSION = "${version}"`) ? [] : [`the updater does not go by ${version}`]),
    ...(windows.some((js) => js?.includes(`Panda ${version}`)) ? [] : [`the windows do not say Panda ${version}`]),
  ]
}
/**
 * Which of the helper's names for AI apps, its own and the one 1.0.0 gave out, does not start it. In an empty profile it
 * finds no Panda and says so; both ways of keeping it from opening the one that is installed are used. Whatever else has
 * the old name is not started: a helper of the app Panda came from would open that one.
 */
export function silentHelpers(bin, names = ['panda-mcp', ...(hasOldHelper(bin) ? [OLD_MCP_HELPER] : [])]) {
  const profile = mkdtempSync(join(tmpdir(), 'panda-mcp-'))
  try {
    writeFileSync(join(profile, 'quit-by-user'), '')
    return names.filter((name) => {
      const r = spawnSync(join(bin, name), [], { input: '', encoding: 'utf8', timeout: 20_000, env: { ...process.env, PANDA_USER_DATA: profile, PANDA_MCP_NO_LAUNCH: '1' } })
      return r.status !== 1 || !r.stderr.includes("Panda isn't running")
    })
  } finally { rmSync(profile, { recursive: true, force: true }) }
}
/** Finder shows the first two, the updater of 1.0.0 goes by PandaVersion, and the app itself by package.json */
export function otherVersions(plist, meta) {
  return Object.entries({ 'Info.plist CFBundleShortVersionString': plist.CFBundleShortVersionString, 'Info.plist CFBundleVersion': plist.CFBundleVersion, 'Info.plist PandaVersion': plist.PandaVersion, 'package.json version': meta.version })
    .filter(([, v]) => v !== version).map(([k, v]) => `${k} is ${v}, and this is ${version}`)
}

export function check(bundle) {
  const problems = []
  const resources = join(bundle, 'Contents', 'Resources'), config = require('../electron-builder.cjs')(), { extraResources } = config
  problems.push(...missing(resources, extraResources).map((f) => `${f} is missing, or not whole`))
  problems.push(...strays(resources, config).map((f) => `${f} should not be there`))
  problems.push(...foreign(resources))
  // each of our own programs is one this Mac can run; only the two speech servers can be started without doing anything
  for (const name of MAC_HELPERS) {
    const kind = spawnSync('lipo', ['-archs', join(resources, 'bin', name)], { encoding: 'utf8' })
    if (kind.stdout?.trim() !== 'arm64') problems.push(`${name} is no program for Apple silicon`)
  }
  if (!hasOldHelper(join(resources, 'bin'))) problems.push(`bin/${OLD_MCP_HELPER} is not the link to panda-mcp: AI apps set up with 1.0.0 would lose Panda`)
  problems.push(...silentHelpers(join(resources, 'bin')).map((name) => `bin/${name} does not start`))
  const archive = join(resources, 'app.asar'), source = checkAsar(archive)
  problems.push(...unbuilt(archive).map((f) => `app.asar: ${f} is missing, or not as it was built`))
  problems.push(...unloadable(archive).map((f) => `the app cannot load ${f}`))
  // what a window may connect to: a build that loses it looks the same
  if (!/<meta http-equiv="Content-Security-Policy" content="default-src 'self';/.test(packedFile(archive, 'out/renderer/index.html') ?? '')) problems.push('the windows have no Content-Security-Policy')
  if (source.length) problems.push(`app.asar has source folders in it (${source.join(', ')}): the build settings were not applied`)
  // package.json as it is inside the app: Electron and the Mac read the name from it
  const meta = JSON.parse(packedFile(archive, 'package.json') ?? '{}')
  for (const k of ['name', 'productName']) if (!new RegExp(`^${ID}`, 'i').test(meta[k] ?? '')) problems.push(`package.json ${k} is ${meta[k]}`)
  for (const name of ['whisper-server', 'parakeet-server']) {
    // the speech programs start on this Mac
    const r = spawnSync(join(resources, 'bin', name), ['--help'], { timeout: 20_000 })
    if (r.error || r.signal) problems.push(`${name} does not start`)
  }
  const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8' }))
  if (plist.CFBundleIdentifier !== APP_ID) problems.push(`the bundle id is ${plist.CFBundleIdentifier}`)
  for (const [k, v] of Object.entries(plist)) if (OTHER_APP.test(JSON.stringify(v))) problems.push(`Info.plist ${k} is ${JSON.stringify(v)}`)
  problems.push(...otherVersions(plist, meta), ...otherBuilt(archive), ...otherList(archive, plist))
  // macOS goes by the executable's UUID for the local network permission, and Electron's own is in every Electron app
  try { require('./mac-uuid.cjs').checkApp(bundle) } catch (e) { problems.push(e.message) }
  const signature = spawnSync('codesign', ['--verify', '--deep', '--strict', bundle], { encoding: 'utf8' })
  if (signature.status !== 0) problems.push(`the signature is broken: ${signature.stderr?.trim() || signature.error}`)
  // packing takes a while, and says nothing new about an app that is broken already
  if (!problems.length) problems.push(...refusedAsUpdate(bundle).map((p) => `Panda 1.0.0 would not take it: ${p}`))
  if (problems.length) throw new Error(`app check:\n- ${problems.join('\n- ')}`)
  console.log('app check: everything is in place')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) check(process.argv[2])
