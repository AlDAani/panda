// A new version for everyone who has Panda: set the version and what is new in version.json, commit, push, then
// node brand/release.mjs            → builds, checks and publishes it on GitHub; Panda then offers it
// node brand/release.mjs --dry-run  → the same without publishing; the files stay in dist/release
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, here, NAME, repo, REPOSITORY } from './brand.mjs'
import { ASSET, downloadUrl, LATEST, newer, readRelease, tagOf } from './updateRules.ts'

const dry = process.argv.includes('--dry-run')
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 26 }).trim()
const { version, notes } = JSON.parse(readFileSync(join(here, 'version.json'), 'utf8'))
const tag = tagOf(version), out = join(app, 'dist', 'release'), zip = join(out, ASSET), list = join(out, 'panda-latest.json')

if (!notes?.ru || !notes?.en) throw new Error('version.json: say what is new, in ru and en')
const releases = JSON.parse(run('gh', 'release', 'list', '-R', REPOSITORY, '--exclude-drafts', '--json', 'tagName', '-L', '200')).map((r) => r.tagName)
const before = releases.filter((t) => t.startsWith(tagOf(''))).map((t) => t.slice(tagOf('').length)).filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort((a, b) => (newer(a, b) ? -1 : 1))[0]
if (before && !newer(version, before)) throw new Error(`version.json says ${version}, and ${before} is out already`)
const head = run('git', 'rev-parse', 'HEAD')
/** What is on GitHub, and nothing else, goes into a release. */
const asPushed = () => {
  if (run('git', 'status', '--porcelain')) throw new Error('there are changes not committed: a release is built from what is on GitHub')
  if (run('git', 'rev-parse', 'HEAD') !== head || run('git', 'rev-parse', 'origin/main') !== head) throw new Error('push to main first: a release is built from what is on GitHub')
}
if (!dry) {
  run('git', 'fetch', '-q', 'origin', 'main')
  asPushed()
  // a version that was withdrawn keeps its tag, and GitHub would leave it on the old commit
  if (run('git', 'ls-remote', '--tags', 'origin', `refs/tags/${tag}`)) throw new Error(`${tag} was used already: raise the version`)
}

const built = spawnSync(process.execPath, [join(here, 'build.mjs'), '--keep'], { cwd: app, stdio: 'inherit' })
if (built.status !== 0) process.exit(built.status ?? 1)
if (!dry) asPushed()
const bundle = join(app, 'dist', 'next', 'mac-arm64', `${NAME}.app`)
const inside = run('plutil', '-extract', 'PandaVersion', 'raw', join(bundle, 'Contents', 'Info.plist'))
if (inside !== version) throw new Error(`the app says it is ${inside}`)
const shown = spawnSync('codesign', ['-d', '-r-', bundle], { encoding: 'utf8' }), rule = /designated => (.+)/.exec(shown.stdout + shown.stderr)?.[1]?.trim()
const signer = rule && !rule.startsWith('cdhash') ? rule : undefined
if (before) {
  // an app signed with a certificate takes only versions signed with the same one
  const res = await fetch(LATEST, { cache: 'no-store' })
  const last = res.ok ? readRelease(await res.json()) : undefined
  if (!last) throw new Error(`the last release can't be read: ${LATEST}`)
  if (last.signer && last.signer !== signer) throw new Error(`${last.version} was signed with a certificate this Mac does not have now. Installed copies would refuse this one:\n${last.signer}`)
}
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true })
execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, zip])
const release = { version, size: statSync(zip).size, sha256: createHash('sha256').update(readFileSync(zip)).digest('hex'), notes, signer }
if (!readRelease(release)) throw new Error('the app would not understand this release')
writeFileSync(list, `${JSON.stringify(release, null, 2)}\n`)
if (!signer) console.log(`note: signed without the "${NAME} Local" certificate, so macOS asks for the microphone again after this update`)
console.log(`${NAME} ${version}: ${Math.round(release.size / 1e6)} MB in ${out}`)
if (dry) process.exit(0)

// gh publishes it only when both files are up, so nobody is offered half a release
run('gh', 'release', 'create', tag, zip, list, '-R', REPOSITORY, '--latest', '--target', head, '--title', `${NAME} ${version}`, '--notes', `${notes.ru}\n\n${notes.en}`)
let seen
for (let i = 0; i < 10 && seen?.version !== version; i++) {
  if (i) await new Promise((r) => setTimeout(r, 3000))
  const res = await fetch(LATEST, { cache: 'no-store' })
  seen = res.ok ? readRelease(await res.json()) : undefined
}
const file = await fetch(downloadUrl(version), { method: 'HEAD' })
if (seen?.sha256 !== release.sha256 || !file.ok || Number(file.headers.get('content-length')) !== release.size) throw new Error(`it is published, but GitHub does not serve it as built: ${LATEST}`)
console.log(`published: https://github.com/${REPOSITORY}/releases/tag/${tag}`)
