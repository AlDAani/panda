// GitHub's Windows computer: a whole update, the way a person does it. The installed Panda (test mode) finds a version on a
// server of this script, downloads it, and Restart is pressed: it closes, the installer runs without a window, Panda opens.
// Then the same with an "installer" that fails: the old Panda opens again and knows that the update did not go in.
//   node scripts/windows-update-check.mjs <installer> <folder for the logs>
// It installs over and ends the Panda of whoever runs it, so it starts on GitHub's computers only.
import { chromium } from '@playwright/test'
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { sha256, sizeOf } from './updateWin.mjs'
import { WINDOWS_LIST } from '../src/shared/updateRules.ts'

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true') { console.error("this installs and ends Panda: it is for GitHub's Windows computers only"); process.exit(1) }
const [installer, out] = process.argv.slice(2).map((p) => resolve(p))
const place = join(process.env.LOCALAPPDATA, 'Programs', 'Panda'), program = join(place, 'Panda.exe'), PORT = 9339
let failures = 0
const check = (ok, what, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `: ${detail}` : ''}`); if (!ok) failures++; return ok }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms) { for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) { const v = await fn(); if (v) return v } return undefined }
const endPanda = async () => { spawnSync('taskkill', ['/IM', 'Panda.exe', '/F', '/T']); await sleep(3000) }

mkdirSync(out, { recursive: true })
if (!check(spawnSync(installer, ['/S'], { timeout: 600_000 }).status === 0 && existsSync(program), 'Panda is installed')) process.exit(1)
// a copy: the one in the app's folder goes with the update
const failing = join(mkdtempSync(join(tmpdir(), 'panda-no-installer-')), 'fails.exe')
copyFileSync(join(place, 'resources', 'bin', 'panda-system.exe'), failing)
// the installer writes every file anew, so a file that was changed says whether it ran
const licence = join(place, 'resources', 'licenses', 'LICENSE.txt'), shipped = readFileSync(licence, 'utf8')

async function update(name, setup) {
  // later than any version there will be; Panda goes by what the list says of the file, not by what is in it
  const version = '9999.0.0', list = { version, size: statSync(setup).size, sha256: sha256(setup), installed: sizeOf(place), notes: { ru: name, en: name } }
  const server = createServer((req, res) => {
    if (req.url === `/${WINDOWS_LIST}`) res.end(JSON.stringify(list))
    else if (req.url === `/${version}.exe`) createReadStream(setup).pipe(res)
    else { res.statusCode = 404; res.end() }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  // a name in letters Windows' own code page may lack
  const profile = join(mkdtempSync(join(tmpdir(), 'panda-update-')), 'Анна'), log = join(profile, 'logs', 'main.log')
  const said = (text) => existsSync(log) && readFileSync(log, 'utf8').includes(text)
  mkdirSync(profile, { recursive: true }); writeFileSync(licence, 'changed')
  // the same Panda.exe afterwards would mean that nothing went in (update.rs), and here both are of one build
  utimesSync(program, new Date('2020-01-01'), new Date('2020-01-01'))
  const app = spawn(program, [`--remote-debugging-port=${PORT}`], { stdio: 'ignore',
    env: { ...process.env, PANDA_FAKE: '1', PANDA_SYSTEM_LANGUAGES: 'en-US', PANDA_USER_DATA: profile, PANDA_UPDATE_FEED: `http://127.0.0.1:${server.address().port}` } })
  let ended = false
  app.on('exit', () => { ended = true }).on('error', () => { ended = true })
  const browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => undefined), 90_000)
  try {
    const page = await until(async () => {
      for (const p of browser?.contexts().flatMap((c) => c.pages()) ?? []) if (await p.evaluate(() => !!window.panda?.updates).catch(() => false)) return p
    }, 60_000)
    if (!check(page, `${name}: Panda is open`)) return
    const status = () => page.evaluate(() => window.panda.updates.status())
    const reaches = (state, ms) => until(async () => (await status()).state === state, ms)
    check((await status()).able, `${name}: this copy can update itself`)
    await page.evaluate(() => window.panda.updates.check())
    if (!check(await reaches('available', 60_000), `${name}: the version is found`)) return
    await page.evaluate(() => window.panda.updates.download())
    if (!check(await reaches('ready', 300_000), `${name}: it is downloaded`, JSON.stringify(await status()))) return
    // the page may be gone before it has its answer
    await page.evaluate(() => { void window.panda.updates.restart() }).catch(() => {})
    check(await until(() => ended, 60_000), `${name}: Panda closes`)
    check(await until(() => said('started by=update'), 600_000), `${name}: and is open again, as one that was updated`)
    // it looks at what is in its folder half a second after its start, and says so
    await sleep(10_000)
    const failed = join(profile, 'updates', 'failed'), whole = readFileSync(licence, 'utf8') === shipped
    if (setup === installer) {
      check(whole, `${name}: the installer has written the files anew`)
      check(!existsSync(failed), `${name}: no failure is noted`, existsSync(failed) ? readFileSync(failed, 'utf8') : '')
    } else {
      check(!whole, `${name}: the files are as they were`)
      check(existsSync(failed), `${name}: the failure is noted`, existsSync(failed) ? readFileSync(failed, 'utf8') : '')
      check(said('the update did not go in'), `${name}: and Panda has read it`)
    }
    check(!existsSync(join(profile, 'quit-by-user')), `${name}: AI apps may open Panda again`)
  } finally {
    await browser?.close().catch(() => {})
    await endPanda(); server.close(); server.closeAllConnections()
    if (existsSync(log)) copyFileSync(log, join(out, `${name.replaceAll(' ', '-')}.log`))
  }
}
await update('an update', installer)
await update('a failed update', failing)

// what Panda registers when it is not in test mode: opening at sign-in, under its id, and panda:// links
const ID = 'io.github.aldaani.panda', reg = (...args) => spawnSync('reg', args, { encoding: 'utf8' }).status === 0
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', APPROVED = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run', LINKS = 'HKCU\\Software\\Classes\\panda'
const registered = () => [['query', RUN, '/v', ID], ['query', APPROVED, '/v', ID], ['query', LINKS]].map((q) => reg(...q))
reg('add', RUN, '/v', ID, '/t', 'REG_SZ', '/d', `"${program}" --hidden`, '/f')
reg('add', APPROVED, '/v', ID, '/t', 'REG_BINARY', '/d', '020000000000000000000000', '/f')
reg('add', `${LINKS}\\shell\\open\\command`, '/ve', '/d', `"${program}" "%1"`, '/f')
check(spawnSync(installer, ['/S', '--updated'], { timeout: 600_000 }).status === 0 && registered().every(Boolean), 'an update leaves what Panda registered', registered().join(', '))
// the next check starts from nothing
spawnSync(join(place, 'Uninstall Panda.exe'), ['/currentuser', '/S'], { timeout: 120_000 })
check(await until(() => !existsSync(program), 120_000), 'it uninstalls')
check(await until(() => !registered().some(Boolean), 30_000), 'and takes that along: sign-in, its switch, links', registered().join(', '))
console.log(failures ? `${failures} failed` : 'all passed')
process.exit(failures ? 1 : 0)
