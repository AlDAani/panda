// A finished Windows installer as part of a release. The build writes a slip beside it (BUILT): what it was made from, since
// nothing on a Mac can look inside. release.mjs goes by the slip, and writes the list an installed Panda on Windows reads.
// The Mac's two files are update.mjs's, and nothing here touches them.
import { ask } from './ask.mjs'
import { createHash } from 'node:crypto'
import { closeSync, copyFileSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { REPOSITORY, version, windowsNotes } from './version.mjs'
import { readRelease, WINDOWS_ASSET, WINDOWS_LATEST, WINDOWS_LIST } from '../src/shared/updateRules.ts'

export const BUILT = 'windows-build.json'
/** .github/workflows/windows.yml: the job that makes the installer, and what it keeps it under */
export const JOB = 'installer', ARTIFACT = 'panda-windows'

/** in pieces: the installer is large */
export function sha256(path) {
  const hash = createHash('sha256'), piece = Buffer.alloc(1 << 22), file = openSync(path, 'r')
  try { for (let n; (n = readSync(file, piece)) > 0;) hash.update(piece.subarray(0, n)) } finally { closeSync(file) }
  return hash.digest('hex')
}
/** How much room the unpacked app takes: an update needs it beside the installer */
export const sizeOf = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((sum, e) => sum + (e.isDirectory() ? sizeOf(join(dir, e.name)) : statSync(join(dir, e.name)).size), 0)

/** Written when the installer has passed its checks. commit: the whole name of what it was built from; none: from changes not committed, or no git */
export function writeSlip(dir, { build, commit, installed }) {
  const installer = join(dir, WINDOWS_ASSET), slip = { version, build, commit, size: statSync(installer).size, sha256: sha256(installer), installed }
  writeFileSync(join(dir, BUILT), `${JSON.stringify(slip, null, 2)}\n`)
  return slip
}
/** Why the installer in dir can't go out with this release; head: the commit the release is made from */
export function refusedWindows(dir, head) {
  const installer = join(dir, WINDOWS_ASSET)
  if (!existsSync(installer)) return [`there is no ${WINDOWS_ASSET} in ${dir}`]
  let slip
  try { slip = JSON.parse(readFileSync(join(dir, BUILT), 'utf8')) } catch { return [`there is no ${BUILT} beside ${WINDOWS_ASSET}: only an installer from pnpm build or the workflow has one, and only when the tests passed`] }
  const problems = [], { size } = statSync(installer)
  if (slip?.version !== version) problems.push(`it is ${slip?.version}, and this is ${version}`)
  if (slip?.commit !== head) problems.push(`it was built from ${slip?.commit ?? 'changes that were not committed'}, and the release is ${head}`)
  if (!Number.isSafeInteger(slip?.installed) || slip.installed <= 0) problems.push(`${BUILT} does not say how much room the app takes`)
  if (size >= 2 ** 31) return [...problems, `it is ${size} bytes, and GitHub and the updater take less than 2 GB`]
  if (size !== slip?.size || sha256(installer) !== slip.sha256) problems.push(`it is not the file ${BUILT} speaks of`)
  return problems
}
/** The folder of an installer that was built elsewhere and brought here: named itself, or by the installer in it */
export const folderOf = (path) => (basename(path) === WINDOWS_ASSET ? dirname(path) : path)
/**
 * Downloads what a run of the workflow on GitHub made. Only from the same commit, and only when every step of that job went
 * well: some of them come after the installer is kept. Returns the other jobs that did not go well, for a person to look at.
 */
export function takeRun(id, head, dir, gh) {
  const made = JSON.parse(gh('run', 'view', id, '-R', REPOSITORY, '--json', 'headSha,jobs')), job = made.jobs.find((j) => j.name === JOB)
  if (made.headSha !== head) throw new Error(`run ${id} was made from ${made.headSha}, and the release is ${head}`)
  if (job?.conclusion !== 'success') throw new Error(`run ${id}: the job ${JOB} ${job ? `ended with ${job.conclusion || job.status}` : 'is not in it'}`)
  gh('run', 'download', id, '-R', REPOSITORY, '-n', ARTIFACT, '-D', dir)
  return made.jobs.filter((j) => j !== job && !['success', 'skipped'].includes(j.conclusion)).map((j) => `${j.name}: ${j.conclusion || j.status}`)
}
/**
 * The two Windows files of a release, in out. The list has the Mac's format, and how much room the app takes. It is read back
 * with the updater's own rules, so none goes out that it would pass over.
 */
export function writeWindowsUpdate(dir, out) {
  const { size, sha256: sum, installed } = JSON.parse(readFileSync(join(dir, BUILT), 'utf8'))
  const release = { version, size, sha256: sum, installed, notes: windowsNotes }
  if (!readRelease(release)) throw new Error(`${WINDOWS_LIST} would be nothing the updater can read`)
  copyFileSync(join(dir, WINDOWS_ASSET), join(out, WINDOWS_ASSET))
  writeFileSync(join(out, WINDOWS_LIST), `${JSON.stringify(release, null, 2)}\n`)
  return release
}
/** The list that is out; undefined: there was none yet. Any other answer stops the release, for nothing is known then. */
async function windowsListOut(get) {
  const res = await get(WINDOWS_LATEST, { cache: 'no-store' })
  if (res.status === 404) return undefined
  if (!res.ok) throw new Error(`the Windows list can't be read (${res.status}): ${WINDOWS_LATEST}`)
  const text = await res.text()
  let release
  try { release = readRelease(JSON.parse(text)) } catch { /* no list */ }
  if (!release) throw new Error(`the last Windows list can't be read: ${WINDOWS_LATEST}`)
  return { text, release }
}
/**
 * A release without a new installer: the list that is out goes along as it is, into out. files: what to publish of it. Without
 * the list nobody on Windows would be told of the version there is.
 */
export async function keepWindowsList(out, get = ask) {
  const kept = await windowsListOut(get)
  if (!kept) return { files: [] }
  writeFileSync(join(out, WINDOWS_LIST), kept.text)
  return { version: kept.release.version, files: [join(out, WINDOWS_LIST)] }
}
/**
 * The `windows` text of whats-new.json wins for as long as it is there, and nobody sees it with the first version: people are
 * told only of a newer one than they have. Left as it was, it would be told of the next one. Why it can't go out, or undefined.
 */
export async function oldWindowsNews(news = windowsNotes, get = ask) {
  const out = (await windowsListOut(get))?.release
  const same = ['ru', 'en'].filter((l) => out?.notes?.[l] && out.notes[l] === news[l])
  return same.length ? `whats-new.json says of Windows what it said of ${out.version} (${same.join(', ')}): write what is new under "windows", or take the key out where the first text fits Windows too` : undefined
}
