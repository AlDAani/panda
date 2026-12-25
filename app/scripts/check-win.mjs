// The Windows app and its installer, looked at like the Mac's in check.mjs: everything is there and starts, nothing else came
// along, and it is Panda and only Panda.
// node scripts/check-win.mjs <win-unpacked> [installer]   (on Windows)
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkAsar } from './asar-check.mjs'
import { FORBIDDEN, foreign, missing, OTHER_APP, otherBuilt, packedFile, PLACES, silentHelpers, strays, unbuilt, unloadable } from './check.mjs'
import { app, ID, NAME, version } from './version.mjs'
import { isLibrary, SPEECH, WIN_HELPERS } from './winHelpers.mjs'
import { OLD_MCP_HELPER } from '../src/shared/oldNames.ts'

const require = createRequire(import.meta.url), asar = require('@electron/asar')
/** What check.mjs's NATIVE is on a Mac. The engine is there three times: on the processor, through Vulkan and through CUDA. */
export const WIN_NATIVE = ['@node-llama-cpp/win-x64', '@node-llama-cpp/win-x64-vulkan', '@node-llama-cpp/win-x64-cuda', '@node-llama-cpp/win-x64-cuda-ext',
  'sherpa-onnx-win-x64', '@transcribe-cpp/win32-x64-cpu-vulkan', '@koromix/koffi-win32-x64']
/** made while the helpers are built, and not in git: looked for by name, or nobody would miss it */
const CRATE_LICENCES = 'rust-crates.txt'

/**
 * What a Windows package is promised: electron-builder adds win's list to the common one, whose helpers are the Mac's and stay
 * behind. A name with a star stands for the files it finds; for none, it stays as it is and is missed.
 */
export function windowsResources(config, root = app) {
  const all = [...config.extraResources.filter((e) => e.from !== 'resources/bin'), ...config.win.extraResources]
  return [...all.map((e) => {
    const names = e.filter?.flatMap((f) => {
      if (!f.includes('*')) return [f]
      const like = new RegExp(`^${f.replaceAll('.', '\\.').replaceAll('*', '.*')}$`), dir = join(root, e.from)
      const found = (existsSync(dir) ? readdirSync(dir) : []).filter((n) => like.test(n))
      return found.length ? found : [f]
    })
    return names ? { ...e, filter: names } : e
  }), { from: 'resources/licenses-windows', to: 'licenses', filter: [CRATE_LICENCES] }]
}
/** Programs that are not for 64-bit Windows, and those that would ask for a C++ runtime a fresh Windows does not have */
export function unfit(bin) {
  const names = existsSync(bin) ? readdirSync(bin).filter((n) => WIN_HELPERS.includes(n) || isLibrary(n)) : []
  const x64 = (b) => b.length > 64 && b.readUInt16LE(0) === 0x5a4d && b.readUInt32LE(60) + 6 <= b.length && b.readUInt32LE(b.readUInt32LE(60)) === 0x4550 && b.readUInt16LE(b.readUInt32LE(60) + 4) === 0x8664
  return names.flatMap((n) => {
    const b = readFileSync(join(bin, n)), runtime = /(vcruntime|msvcp|vcomp|libomp)[\w.-]*\.dll/i.exec(b.toString('latin1'))?.[0]
    return [...(x64(b) ? [] : [`bin/${n} is no program for 64-bit Windows`]), ...(runtime ? [`bin/${n} needs ${runtime}, which a fresh Windows does not have`] : [])]
  })
}
/** The speech servers load one of whisper.cpp's libraries for the processor, and one for the graphics card */
export function lostLibraries(bin) {
  const names = existsSync(bin) ? readdirSync(bin) : []
  return [['whisper.dll', /^whisper\.dll$/i], ['the libraries for the processor', /^ggml-cpu.*\.dll$/i], ['the library for the graphics card', /^ggml-vulkan\.dll$/i]].filter(([, like]) => !names.some((n) => like.test(n))).map(([what]) => what)
}
/** The notes engine does not load without Microsoft's runtime beside it (scripts/windows-runtime.cjs) */
export function withoutRuntime(resources) {
  const engine = join(resources, 'app.asar.unpacked', 'node_modules', '@node-llama-cpp')
  return (existsSync(engine) ? readdirSync(engine) : []).map((build) => join(engine, build, 'bins', build)).filter((dir) => existsSync(join(dir, 'llama-addon.node')))
    .flatMap((dir) => require('./windows-runtime.cjs').RUNTIME_FILES.filter((f) => !existsSync(join(dir, f))).map((f) => `${basename(dir)}/${f}`))
}
/** Electron starts no app whose archive has another list of files than the one written into the program */
export function otherArchive(program, archive) {
  const hash = createHash('sha256').update(asar.getRawHeader(archive).headerString).digest('hex')
  return readFileSync(program).includes(hash) ? [] : [`app.asar is not the one ${basename(program)} has the hash of: Electron would not start it`]
}
/** What Explorer and the Task Manager show: read by Windows, checked here */
export function otherDetails(info) {
  return [
    ...(info.ProductName === NAME ? [] : [`${NAME}.exe calls itself ${info.ProductName}`]),
    ...['FileVersion', 'ProductVersion'].filter((k) => !(info[k] === version || String(info[k]).startsWith(`${version}.`))).map((k) => `${NAME}.exe ${k} is ${info[k]}, and this is ${version}`),
    ...(OTHER_APP.test(JSON.stringify(info)) ? [`${NAME}.exe names the app Panda came from: ${JSON.stringify(info)}`] : []),
  ]
}
function details(program) {
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', '(Get-Item -LiteralPath $env:PROGRAM).VersionInfo | Select-Object ProductName, FileDescription, CompanyName, LegalCopyright, OriginalFilename, InternalName, FileVersion, ProductVersion | ConvertTo-Json'],
    { encoding: 'utf8', timeout: 60_000, env: { ...process.env, PROGRAM: program } })
  try { return JSON.parse(r.stdout) } catch { return {} }
}
/** The installer runs as the person: Windows must not ask for an admin. GitHub takes files below 2 GB, and so does the updater. */
export function wrongInstaller(path) {
  if (!existsSync(path)) return [`${basename(path)} was not made`]
  if (statSync(path).size >= 2 ** 31) return [`${basename(path)} is ${statSync(path).size} bytes, and GitHub and the updater take less than 2 GB`]
  // looked for in the bytes: Node makes no text as long as the installer may be
  const bytes = readFileSync(path), at = bytes.indexOf('requestedExecutionLevel')
  const level = at < 0 ? undefined : /^requestedExecutionLevel\s+level="(\w+)"/.exec(bytes.toString('latin1', at, at + 200))?.[1]
  return level === 'asInvoker' ? [] : [`${basename(path)} asks Windows for ${level ?? 'nothing known'}, not to run as the person who starts it`]
}

/** A program that lacks a library ends with a number of Windows' own, far above any it would give itself; one that could not be started, with none */
export const started = (status) => status !== null && status < 256

export function checkWindows(dir, installer) {
  const problems = [], config = require('../electron-builder.cjs')()
  const resources = join(dir, 'resources'), bin = join(resources, 'bin'), archive = join(resources, 'app.asar'), program = join(dir, `${NAME}.exe`)
  const extraResources = windowsResources(config)
  problems.push(...missing(resources, extraResources, undefined, undefined, WIN_NATIVE).map((f) => `${f} is missing, or not whole`))
  problems.push(...strays(resources, { ...config, extraResources }).map((f) => `${f} should not be there`))
  // nobody has Windows settings with the old name in them
  if (existsSync(bin)) problems.push(...readdirSync(bin).filter((n) => n.startsWith(OLD_MCP_HELPER)).map((n) => `bin/${n} should not be there`))
  problems.push(...foreign(resources, FORBIDDEN), ...unfit(bin))
  problems.push(...lostLibraries(bin).map((what) => `the speech programs have lost ${what}`))
  problems.push(...withoutRuntime(resources).map((f) => `${f} is missing: the notes engine would not load on a fresh Windows`))
  problems.push(...silentHelpers(bin, ['panda-mcp.exe']).map((name) => `bin/${name} does not start`))
  for (const name of SPEECH) if (!started(spawnSync(join(bin, name), ['--help'], { timeout: 60_000, windowsHide: true }).status)) problems.push(`${name} does not start`)
  const source = checkAsar(archive)
  if (source.length) problems.push(`app.asar has source folders in it (${source.join(', ')}): the build settings were not applied`)
  problems.push(...unbuilt(archive).map((f) => `app.asar: ${f} is missing, or not as it was built`))
  problems.push(...unloadable(archive).map((f) => `the app cannot load ${f}`))
  if (!/<meta http-equiv="Content-Security-Policy" content="default-src 'self';/.test(packedFile(archive, 'out/renderer/index.html') ?? '')) problems.push('the windows have no Content-Security-Policy')
  const meta = JSON.parse(packedFile(archive, 'package.json') ?? '{}')
  for (const k of ['name', 'productName']) if (!new RegExp(`^${ID}`, 'i').test(meta[k] ?? '')) problems.push(`package.json ${k} is ${meta[k]}`)
  if (meta.version !== version) problems.push(`package.json version is ${meta.version}, and this is ${version}`)
  problems.push(...otherBuilt(archive), ...otherArchive(program, archive), ...otherDetails(details(program)))
  if (installer) problems.push(...wrongInstaller(installer))
  if (problems.length) throw new Error(`app check:\n- ${problems.join('\n- ')}`)
  // Microsoft's compiler and cargo write down where the sources were. On GitHub's computer that is nobody's folder; on one's
  // own it has the name of its owner, so it is said, for whoever wants to give this installer away.
  const places = new Set(foreign(resources, PLACES).map((s) => s.split(' has ')[0]))
  if (places.size && !process.env.CI) console.log(`note: these name a folder of this computer: ${[...places].join(', ')}`)
  console.log('app check: everything is in place')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) checkWindows(process.argv[2], process.argv[3])
