// node scripts/build.mjs            → dist/mac-arm64/Panda.app, with the one before it kept in dist/previous.noindex
// node scripts/build.mjs --swap     → puts a finished build in place, once Panda is closed
// node scripts/build.mjs --install  → the same, and into /Applications
// node scripts/build.mjs --keep     → only builds, into dist/next.noindex (release.mjs)
// Spotlight skips folders named .noindex, so it finds one Panda and not every build of it.
// On Windows:
// node scripts/build.mjs            → dist/windows/Panda-windows-x64-setup.exe, and beside it what it was built from (updateWin.mjs)
// node scripts/build.mjs --pack     → only the last step, of what is built already (.github/workflows/windows.yml)
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, buildNumber, cleanCommit, NAME } from './version.mjs'
import { check } from './check.mjs'
import { checkWindows } from './check-win.mjs'
import { sizeOf, writeSlip } from './updateWin.mjs'
import { WINDOWS_ASSET } from '../src/shared/updateRules.ts'

const dist = join(app, 'dist'), next = join(dist, 'next.noindex'), bundle = `${NAME}.app`
const fresh = join(next, 'mac-arm64', bundle), place = join(dist, 'mac-arm64', bundle), previous = join(dist, 'previous.noindex', bundle)
const installed = join('/Applications', bundle)
/** written once a build has passed its checks */
const checked = join(next, 'checked')
const wants = (flag) => process.argv.includes(flag)
const windows = process.platform === 'win32'

const run = (name, cmd, args, options = {}) => new Promise((resolve, reject) => {
  spawn(cmd, args, { cwd: app, stdio: 'inherit', env: process.env, ...options }).on('error', reject)
    .on('exit', (code) => { if (code === 0) resolve(); else reject(new Error(`${name} failed; the app you have is as it was`)) })
})
// through pnpm: electron-builder packs the libraries the way the package manager that calls it keeps them
// (on Windows pnpm is a script, which only a shell can start; none of the arguments below needs quotes)
const tool = (name, ...args) => windows ? run(name, ['pnpm', 'exec', name, ...args].join(' '), [], { shell: true }) : run(name, 'pnpm', ['exec', name, ...args])
const script = (file) => run(file, process.execPath, [join(app, 'scripts', file)])
/** Its files are read while it runs, and it may be in the middle of a recording. */
const running = (path) => execFileSync('ps', ['-axo', 'command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').some((c) => c.startsWith(`${path}/Contents/`))

async function build() {
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error(`Node 24 or later is needed, this is ${process.versions.node}`)
  if ((windows ? spawnSync('pnpm --version', { shell: true }) : spawnSync('pnpm', ['--version'])).status !== 0) throw new Error('pnpm is needed: corepack enable pnpm')
  for (const dir of [join(app, 'out'), next]) rmSync(dir, { recursive: true, force: true })
  // before electron-vite puts its temporary config next to the sources, which would look like a change not committed
  process.env.PANDA_BUILD = buildNumber()
  // none of these needs what another one makes
  const parts = await Promise.allSettled([tool('tsc', '-p', '.'), tool('vitest', 'run'), script('native.mjs'), tool('electron-vite', 'build')])
  const broken = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message)
  if (broken.length) throw new Error(broken.join('\n'))
  if (windows) return packWindows()
  await tool('electron-builder', '--config', 'electron-builder.cjs', '--mac', '--publish', 'never')
  check(fresh)
  writeFileSync(checked, buildNumber())
  console.log(`built ${NAME} ${buildNumber()}`)
}

/** The installer is what a person gets, so that is what is kept; the unpacked app it was made from stays in dist/next.noindex. */
async function packWindows() {
  await tool('electron-builder', '--config', 'electron-builder.cjs', '--win', '--publish', 'never')
  const unpacked = join(next, 'win-unpacked'), out = join(dist, 'windows')
  checkWindows(unpacked, join(next, WINDOWS_ASSET))
  rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true })
  copyFileSync(join(next, WINDOWS_ASSET), join(out, WINDOWS_ASSET))
  const slip = writeSlip(out, { build: buildNumber(), commit: cleanCommit(), installed: sizeOf(unpacked) })
  console.log(`built ${NAME} ${slip.build}: ${Math.round(slip.size / 1e6)} MB\n${join(out, WINDOWS_ASSET)}\nsha256 ${slip.sha256}`)
}

/** Only a finished, checked build takes the place of the one in use. */
function swap() {
  if (!existsSync(fresh) || !existsSync(checked)) throw new Error('there is no finished build: node scripts/build.mjs')
  for (const path of wants('--install') ? [place, installed] : [place]) if (running(path)) {
    console.log(`${NAME} is running, so it was left alone. The new build waits in ${fresh}\nQuit ${NAME}, then: node scripts/build.mjs --swap${wants('--install') ? ' --install' : ''}`)
    return
  }
  for (const dir of ['mac-arm64', 'previous.noindex']) mkdirSync(join(dist, dir), { recursive: true })
  if (existsSync(place)) { rmSync(previous, { recursive: true, force: true }); renameSync(place, previous) }
  renameSync(fresh, place)
  rmSync(next, { recursive: true, force: true })
  console.log(`ready: ${place}\nthe one before: ${previous}`)
  if (!wants('--install')) return
  const incoming = `${installed}.new`
  rmSync(incoming, { recursive: true, force: true })
  execFileSync('ditto', [place, incoming])
  execFileSync('codesign', ['--verify', '--deep', '--strict', incoming])
  if (running(installed)) { rmSync(incoming, { recursive: true, force: true }); throw new Error(`${NAME} was opened meanwhile. Quit it and copy ${place} to /Applications`) }
  rmSync(installed, { recursive: true, force: true })
  renameSync(incoming, installed)
  console.log(`installed: ${installed}`)
}

if (windows && (wants('--swap') || wants('--install'))) throw new Error('on Windows the installer puts Panda in place: node scripts/build.mjs, then run it')
if (!windows && wants('--pack')) throw new Error('--pack is for Windows')
if (wants('--pack')) await packWindows()
else if (!wants('--swap')) await build()
if (!wants('--keep') && !windows) swap()
