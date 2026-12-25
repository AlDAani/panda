// A finished app as an update. Panda 1.0.0 is what decides whether to take it, with its own code, which can't be changed any
// more; whatever a release has to be for that is said here once. check.mjs tries it on every build, release.mjs on the
// very files it is about to publish.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { APP_ID, NAME, notes, version } from './version.mjs'
import { ASSET, newer, readRelease } from '../src/shared/updateRules.ts'

/** the name 1.0.0 downloads the list under */
export const LIST = 'panda-latest.json'

/** The certificate an app is signed with, as codesign states it; none: signed without one */
export function signerOf(bundle) {
  const shown = spawnSync('codesign', ['-d', '-r-', bundle], { encoding: 'utf8' }), rule = /designated => (.+)/.exec(shown.stdout + shown.stderr)?.[1]?.trim()
  return rule && !rule.startsWith('cdhash') ? rule : undefined
}

/** The two files of a release, in dir: the app, and what 1.0.0 reads about it. */
export function writeUpdate(bundle, dir, signer = signerOf(bundle)) {
  const zip = join(dir, ASSET)
  execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, zip])
  const release = { version, size: statSync(zip).size, sha256: createHash('sha256').update(readFileSync(zip)).digest('hex'), notes, signer }
  writeFileSync(join(dir, LIST), `${JSON.stringify(release, null, 2)}\n`)
  return release
}

/** Why 1.0.0 would not take the two files in dir, or could not open what it took: the steps of its updater, in its order. */
export function refused(dir, id = APP_ID) {
  const zip = join(dir, ASSET), release = readRelease(JSON.parse(readFileSync(join(dir, LIST), 'utf8')))
  if (!release) return [`${LIST} is nothing 1.0.0 can read`]
  const problems = [], size = statSync(zip).size
  if (!newer(release.version, '1.0.0')) problems.push(`${release.version} is no newer than 1.0.0`)
  if (!release.notes?.ru || !release.notes.en) problems.push('it does not say what is new, in ru and en')
  // more than can be read here in one piece, too
  if (size >= 2 ** 31) return [...problems, `the zip is ${size} bytes, and 1.0.0 takes less than 2 GB`]
  if (size !== release.size || createHash('sha256').update(readFileSync(zip)).digest('hex') !== release.sha256) problems.push('the zip is not the one the list speaks of')
  // Spotlight passes over a folder with this ending, so the copy is not found as one more Panda
  const out = mkdtempSync(join(tmpdir(), 'panda-update-')), unpacked = join(out, 'out.noindex'), bundle = join(unpacked, `${NAME}.app`)
  try {
    execFileSync('ditto', ['-x', '-k', zip, unpacked])
    const top = readdirSync(unpacked)
    if (top.join() !== `${NAME}.app`) return [...problems, `the zip has ${top.join(', ') || 'nothing'} at its top, and 1.0.0 looks for ${NAME}.app`]
    const signature = spawnSync('codesign', ['--verify', '--deep', '--strict', bundle], { encoding: 'utf8' })
    if (signature.status !== 0) problems.push(`the signature does not survive the zip: ${signature.stderr?.trim() || signature.error}`)
    if (release.signer && signerOf(bundle) !== release.signer) problems.push('it is signed by someone else than the list says')
    const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8' }))
    if (plist.CFBundleIdentifier !== id) problems.push(`the bundle id is ${plist.CFBundleIdentifier}`)
    if (plist.PandaVersion !== release.version) problems.push(`Info.plist PandaVersion is ${plist.PandaVersion}, and the list says ${release.version}`)
    // the script that swaps the apps looks for the running one by this path
    const program = join(bundle, 'Contents', 'MacOS', NAME)
    try { if (plist.CFBundleExecutable !== NAME || !statSync(program).isFile()) throw new Error(); accessSync(program, constants.X_OK) } catch { problems.push(`Contents/MacOS/${NAME} is not the app's program`) }
    return problems
  } finally { rmSync(out, { recursive: true, force: true }) }
}

/** The same for an app that is not packed yet; the files are thrown away again */
export function refusedAsUpdate(bundle, id) {
  const dir = mkdtempSync(join(tmpdir(), 'panda-release-'))
  try { writeUpdate(bundle, dir); return refused(dir, id) } finally { rmSync(dir, { recursive: true, force: true }) }
}
