// node brand/build.mjs            → dist/mac-arm64/Panda.app, with the one before it kept in dist/previous
// node brand/build.mjs --swap     → puts a finished build in place, once Panda is closed
// node brand/build.mjs --install  → the same, and into /Applications
// node brand/build.mjs --keep     → only builds, into dist/next (release.mjs)
process.env.PANDA_BRAND = '1'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, buildNumber, here, NAME, staleOverrides } from './brand.mjs'
import { check } from './check.mjs'

const dist = join(app, 'dist'), next = join(dist, 'next'), bundle = `${NAME}.app`
const fresh = join(next, 'mac-arm64', bundle), place = join(dist, 'mac-arm64', bundle), previous = join(dist, 'previous', bundle)
const installed = join('/Applications', bundle)
/** written once a build has passed its checks */
const checked = join(next, 'checked')
const wants = (flag) => process.argv.includes(flag)

const run = (name, cmd, args) => new Promise((resolve, reject) => {
  spawn(cmd, args, { cwd: app, stdio: 'inherit', env: process.env }).on('error', reject)
    .on('exit', (code) => { if (code === 0) resolve(); else reject(new Error(`${name} failed; the app you have is as it was`)) })
})
// through pnpm: electron-builder packs the libraries the way the package manager that calls it keeps them
const tool = (name, ...args) => run(name, 'pnpm', ['exec', name, ...args])
const ours = (file) => run(file, process.execPath, [join(here, file)])
/** Its files are read while it runs, and it may be in the middle of a recording. */
const running = (path) => execFileSync('ps', ['-axo', 'command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').some((c) => c.startsWith(`${path}/Contents/`))

async function build() {
  const stale = staleOverrides()
  if (stale.length) throw new Error(`brand: upstream changed ${stale.join(', ')}. Compare with brand/overrides, then run node brand/overrides/accept.mjs`)
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error(`Node 24 or later is needed, this is ${process.versions.node}`)
  if (spawnSync('pnpm', ['--version']).status !== 0) throw new Error('pnpm is needed: corepack enable pnpm')
  for (const dir of [join(app, 'out'), next]) rmSync(dir, { recursive: true, force: true })
  // before electron-vite puts its temporary config next to the sources, which would look like a change not committed
  process.env.PANDA_BUILD = buildNumber()
  // none of these needs what another one makes
  const parts = await Promise.allSettled([ours('typecheck.mjs'), tool('vitest', 'run', '--config', 'brand/vitest.config.ts'), ours('native.mjs'), tool('electron-vite', 'build')])
  const broken = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message)
  if (broken.length) throw new Error(broken.join('\n'))
  await tool('electron-builder', '--config', 'brand/electron-builder.cjs', '--mac', '--publish', 'never')
  check(fresh)
  writeFileSync(checked, buildNumber())
  console.log(`built ${NAME} ${buildNumber()}`)
}

/** Only a finished, checked build takes the place of the one in use. */
function swap() {
  if (!existsSync(fresh) || !existsSync(checked)) throw new Error('there is no finished build: node brand/build.mjs')
  for (const path of wants('--install') ? [place, installed] : [place]) if (running(path)) {
    console.log(`${NAME} is running, so it was left alone. The new build waits in ${fresh}\nQuit ${NAME}, then: node brand/build.mjs --swap${wants('--install') ? ' --install' : ''}`)
    return
  }
  for (const dir of ['mac-arm64', 'previous']) mkdirSync(join(dist, dir), { recursive: true })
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

if (!wants('--swap')) await build()
if (!wants('--keep')) swap()
