// A new version for everyone who has Panda: set the version in package.json and what is new in whats-new.json, commit, push, then
// node scripts/release.mjs            → builds, checks and publishes it on GitHub; Panda then offers it
// node scripts/release.mjs --dry-run  → the same without publishing; the files stay in dist/release
// Windows is not built here. Its installer comes along when it is given, built from the same commit:
//   --windows <folder or installer>   what pnpm build left in dist/windows on a Windows computer
//   --windows-run <number>            what the workflow windows.yml made on GitHub (gh run list -w windows.yml)
// Without one, Windows keeps the version it has.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { app, NAME, notes, releaseText, repo, REPOSITORY, version } from './version.mjs'
import { ask } from './ask.mjs'
import { LIST, refused, signerOf, writeUpdate } from './update.mjs'
import { folderOf, keepWindowsList, oldWindowsNews, refusedWindows, takeRun, writeWindowsUpdate } from './updateWin.mjs'
import { ASSET, downloadUrl, LATEST, newer, readRelease, tagOf, WINDOWS_ASSET, WINDOWS_LATEST, WINDOWS_LIST, windowsDownloadUrl } from '../src/shared/updateRules.ts'

const { values: given } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, windows: { type: 'string' }, 'windows-run': { type: 'string' } } })
const dry = !!given['dry-run']
if (given.windows && given['windows-run']) throw new Error('--windows or --windows-run, not both')
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 26 }).trim()
const tag = tagOf(version), out = join(app, 'dist', 'release'), zip = join(out, ASSET), list = join(out, LIST)

if (!notes?.ru || !notes?.en) throw new Error('whats-new.json: say what is new, in ru and en')
const releases = JSON.parse(run('gh', 'release', 'list', '-R', REPOSITORY, '--exclude-drafts', '--json', 'tagName', '-L', '200')).map((r) => r.tagName)
const before = releases.filter((t) => t.startsWith(tagOf(''))).map((t) => t.slice(tagOf('').length)).filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort((a, b) => (newer(a, b) ? -1 : 1))[0]
if (before && !newer(version, before)) throw new Error(`package.json says ${version}, and ${before} is out already`)
const head = run('git', 'rev-parse', 'HEAD')
/** What is on GitHub, and nothing else, goes into a release. */
const asPushed = () => {
  const changed = run('git', 'status', '--porcelain')
  if (changed) throw new Error(`there are changes not committed, and a release is built from what is on GitHub:\n${changed}`)
  if (run('git', 'rev-parse', 'HEAD') !== head || run('git', 'rev-parse', 'origin/main') !== head) throw new Error('push to main first: a release is built from what is on GitHub')
}
if (!dry) {
  run('git', 'fetch', '-q', 'origin', 'main')
  asPushed()
  // a version that was withdrawn keeps its tag, and GitHub would leave it on the old commit
  if (run('git', 'ls-remote', '--tags', 'origin', `refs/tags/${tag}`)) throw new Error(`${tag} was used already: raise the version`)
}

// before the long build here: an installer that does not fit stops the release at once
let windows = given.windows && folderOf(resolve(given.windows))
if (given['windows-run']) {
  windows = join(app, 'dist', 'windows-run')
  rmSync(windows, { recursive: true, force: true }); mkdirSync(windows, { recursive: true })
  for (const job of takeRun(given['windows-run'], head, windows, (...args) => run('gh', ...args))) console.log(`note: in run ${given['windows-run']}, ${job}`)
}
const unfit = windows ? refusedWindows(windows, head) : []
if (unfit.length) throw new Error(`the Windows installer can't go out with this release:\n- ${unfit.join('\n- ')}`)
const old = windows && await oldWindowsNews()
if (old) throw new Error(old)

const built = spawnSync(process.execPath, [join(app, 'scripts', 'build.mjs'), '--keep'], { cwd: app, stdio: 'inherit' })
if (built.status !== 0) process.exit(built.status ?? 1)
if (!dry) asPushed()
const bundle = join(app, 'dist', 'next.noindex', 'mac-arm64', `${NAME}.app`)
const signer = signerOf(bundle)
if (before) {
  // an app signed with a certificate takes only versions signed with the same one
  const res = await ask(LATEST, { cache: 'no-store' })
  const last = res.ok ? readRelease(await res.json()) : undefined
  if (!last) throw new Error(`the last release can't be read: ${LATEST}`)
  if (last.signer && last.signer !== signer) throw new Error(`${last.version} was signed with a certificate this Mac does not have now. Installed copies would refuse this one:\n${last.signer}`)
}
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true })
const release = writeUpdate(bundle, out, signer), wrong = refused(out)
if (wrong.length) throw new Error(`Panda 1.0.0 would not take this release:\n- ${wrong.join('\n- ')}`)
if (!signer) console.log(`note: signed without the "${NAME} Local" certificate, so macOS asks for the microphone again after this update`)
console.log(`${NAME} ${version}: ${Math.round(release.size / 1e6)} MB in ${out}`)
/** The Windows files of this release: new ones, or the list as it is, since `latest` is one release for both and has to go on telling Windows of the version it has. */
const pc = []
if (windows) {
  const { size } = writeWindowsUpdate(windows, out)
  pc.push(join(out, WINDOWS_ASSET), join(out, WINDOWS_LIST))
  console.log(`${NAME} ${version} for Windows: ${Math.round(size / 1e6)} MB`)
} else {
  const kept = await keepWindowsList(out)
  pc.push(...kept.files)
  if (kept.version) console.log(`Windows stays at ${kept.version}`)
}
if (dry) process.exit(0)

// gh publishes it only when all files are up, so nobody is offered half a release
run('gh', 'release', 'create', tag, zip, list, ...pc, '-R', REPOSITORY, '--latest', '--target', head, '--title', `${NAME} ${version}`, '--notes', releaseText)
let seen
// `latest` goes on pointing at the release before for a minute or more
for (let i = 0; i < 40 && seen?.version !== version; i++) {
  if (i) await new Promise((r) => setTimeout(r, 5000))
  const res = await ask(LATEST, { cache: 'no-store' })
  seen = res.ok ? readRelease(await res.json()) : undefined
}
const file = await ask(downloadUrl(version), { method: 'HEAD' })
if (seen?.sha256 !== release.sha256 || !file.ok || Number(file.headers.get('content-length')) !== release.size) throw new Error(`it is published, but GitHub does not serve it as built: ${LATEST}`)
if (windows) {
  const setup = await ask(windowsDownloadUrl(version), { method: 'HEAD' }), told = await ask(WINDOWS_LATEST, { cache: 'no-store' })
  if (!setup.ok || !told.ok || readRelease(await told.json())?.version !== version) throw new Error(`it is published, but GitHub does not serve the Windows files as built: ${WINDOWS_LATEST}`)
}
console.log(`published: https://github.com/${REPOSITORY}/releases/tag/${tag}`)
