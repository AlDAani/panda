// GitHub's Windows computer: installs Panda the way an update does it, without a window, starts it in test mode, takes a
// picture of the screen, uninstalls it the way Windows' settings do, and sees that every file of the profile is still there.
//   node scripts/windows-install-check.mjs <installer> <folder for the picture and the log>
// It installs over, starts and ends the Panda of whoever runs it, so it starts on GitHub's computers only.
// scripts/windows-installer-check.py clicks through the pages.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { sha256 } from './updateWin.mjs'
import { version } from './version.mjs'

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true') { console.error("this installs and ends Panda and writes into its profile: it is for GitHub's Windows computers only"); process.exit(1) }
const [installer, out] = process.argv.slice(2).map((p) => resolve(p))
const place = join(process.env.LOCALAPPDATA, 'Programs', 'Panda'), program = join(place, 'Panda.exe'), profile = join(process.env.APPDATA, 'Panda')
let failures = 0
const check = (ok, what, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `: ${detail}` : ''}`); if (!ok) failures++; return ok }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms) { for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) if (fn()) return true; return false }
const files = (dir, at = '') => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, join(at, e.name)) : [join(at, e.name)]))
/** what Windows' list of installed programs says of Panda, for this person or (HKLM) for everyone */
const entry = (root = 'HKCU') => { const { stdout } = spawnSync('reg', ['query', `${root}\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall`, '/s', '/f', 'Panda', '/d'], { encoding: 'utf8' }); return /DisplayName\s+REG_SZ\s+Panda \d/.test(stdout) ? stdout : '' }
const powershell = (command, env = {}) => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, ...env } }).trim()
const shoot = (file) => powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$p = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($p).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$p.Save($env:SHOT, [System.Drawing.Imaging.ImageFormat]::Png)`, { SHOT: file })

mkdirSync(out, { recursive: true })
const setup = spawnSync(installer, ['/S'], { timeout: 600_000 })
check(setup.status === 0, 'the installer ends well, without a window', `exit ${setup.status}`)
if (!check(existsSync(program), 'Panda is in the folder for programs of one person', program)) process.exit(1)
check(/Uninstall Panda\.exe/.test(entry()) && entry().includes(version), "Windows' list of programs has it, with its version")
check(!entry('HKLM'), 'only for this person')
check(!existsSync(join(process.env.USERPROFILE, 'Desktop', 'Panda.lnk')), 'no icon on the desktop')
check(existsSync(join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Panda.lnk')), 'one in the Start menu')
check(!readdirSync(process.env.LOCALAPPDATA).some((n) => /^panda.*-updater$/i.test(n) && existsSync(join(process.env.LOCALAPPDATA, n, 'installer.exe'))), 'no second copy of the installer is left')

// test mode: no model, microphone or calendar; the profile is the one a person has
const log = join(profile, 'logs', 'main.log')
const app = spawn(program, [], { env: { ...process.env, PANDA_FAKE: '1', PANDA_SYSTEM_LANGUAGES: 'en-US' }, stdio: 'ignore' })
let ended
app.on('exit', (code) => { ended = code ?? 'by a signal' }).on('error', (e) => { ended = e.message })
// asked again when PowerShell itself fails or takes too long: thrown from here, that would leave Panda running for the checks after this one
const titled = () => { try { return powershell("(Get-Process Panda -ErrorAction SilentlyContinue | Where-Object MainWindowTitle | Select-Object -First 1).MainWindowTitle") !== '' } catch { return false } }
const window = await until(() => ended !== undefined || titled(), 90_000)
check(window && ended === undefined, 'Panda starts and opens a window', ended === undefined ? '' : `it ended: ${ended}`)
await sleep(8000)
try { shoot(join(out, 'panda.png')) } catch (e) { check(false, 'a picture of the screen', e.message) }
check(ended === undefined, 'it is still running', ended === undefined ? '' : `it ended: ${ended}`)
if (check(existsSync(log), 'it keeps its log in the profile', log)) copyFileSync(log, join(out, 'main.log'))
check(existsSync(join(profile, 'panda.db')), 'and the library')
spawnSync('taskkill', ['/IM', 'Panda.exe', '/F', '/T'])
await until(() => ended !== undefined, 20_000)
await sleep(2000)

// what a person has by then: the library Panda made, and a meeting with its sound
const meeting = join(profile, 'meetings', 'kept')
mkdirSync(meeting, { recursive: true }); writeFileSync(join(meeting, 'them.ogg'), 'the sound of a call')
const before = new Map(files(profile).map((f) => [f, sha256(join(profile, f))]))
const uninstaller = join(place, 'Uninstall Panda.exe')
// it copies itself elsewhere and ends at once; the copy does the work
spawnSync(uninstaller, ['/currentuser', '/S'], { timeout: 120_000 })
check(await until(() => !existsSync(program) && !entry(), 120_000), 'it uninstalls')
const lost = [...before].filter(([f, sum]) => !existsSync(join(profile, f)) || sha256(join(profile, f)) !== sum).map(([f]) => f)
check(before.size > 2 && !lost.length, `uninstalling leaves all ${before.size} files of the profile`, lost.join(', '))
if (existsSync(join(profile, 'panda.db'))) check(readFileSync(join(profile, 'panda.db')).toString('latin1', 0, 15) === 'SQLite format 3', 'the library is one')

// the very folder of the profile, which the pages refuse and /D= does not: an uninstaller that empties its folder would take
// the meetings. Such a copy does not update itself (src/main/updaterWindows.ts), so no update of it is tried
// And the folder around it: there the library is not in the install folder itself, but below it
const around = spawnSync(installer, ['/S', `/D=${process.env.APPDATA}`], { timeout: 600_000 }), outside = join(process.env.APPDATA, 'Uninstall Panda.exe')
if (check(around.status === 0 && existsSync(outside), 'it can be installed around the folder of the profile', `exit ${around.status}`)) {
  spawnSync(outside, ['/currentuser', '/S'], { timeout: 120_000 })
  await sleep(15_000)
  const gone = [...before.keys()].filter((f) => !existsSync(join(profile, f)))
  check(!gone.length && existsSync(join(process.env.APPDATA, 'Panda.exe')), 'uninstalling that one removes nothing', gone.join(', '))
}
const again = spawnSync(installer, ['/S', `/D=${profile}`], { timeout: 600_000 })
if (check(again.status === 0 && existsSync(join(profile, 'Panda.exe')), 'it can be installed into the folder of the profile', `exit ${again.status}`)) {
  spawnSync(join(profile, 'Uninstall Panda.exe'), ['/currentuser', '/S'], { timeout: 120_000 })
  await sleep(15_000)
  const gone = [...before.keys()].filter((f) => !existsSync(join(profile, f)))
  check(!gone.length && existsSync(join(profile, 'Panda.exe')), 'uninstalling that one removes nothing', gone.join(', '))
  // without a library in it the folder is one like any other: gone, so the next check starts from nothing
  rmSync(join(profile, 'panda.db'))
  spawnSync(join(profile, 'Uninstall Panda.exe'), ['/currentuser', '/S'], { timeout: 120_000 })
  check(await until(() => !entry(), 120_000), 'and it goes once the library is elsewhere')
}
console.log(failures ? `${failures} failed` : 'all passed')
process.exit(failures ? 1 : 0)
