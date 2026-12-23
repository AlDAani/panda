// Looks inside the built app for anything that would still make it Yogurt, or reach Frigade's services or an installed Yogurt's data.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_ID, app, ID, version } from './brand.mjs'

const FORBIDDEN = ['so.yogurt.', 'yogurt://', 'share-api.yogurt.so', 'Application Support/Yogurt', 'releases/latest/download/latest', "'appData'), 'Yogurt'", '"appData"), "Yogurt"']
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)])

export function check(bundle) {
  const problems = []
  const scan = (file) => { const bytes = readFileSync(file); for (const s of FORBIDDEN) if (bytes.includes(s)) problems.push(`${file.replace(bundle, '')} has ${s}`) }
  for (const f of files(join(app, 'out')).filter((f) => /\.(js|cjs|mjs|html|css)$/.test(f))) scan(f)
  const resources = join(bundle, 'Contents', 'Resources')
  for (const f of files(join(resources, 'bin'))) scan(f)
  // package.json as it is inside the app: Electron and the Mac read the name from it
  const meta = JSON.parse(createRequire(join(app, 'package.json'))('@electron/asar').extractFile(join(resources, 'app.asar'), 'package.json').toString('utf8'))
  for (const k of ['name', 'productName', 'desktopName']) if (!new RegExp(`^${ID}`, 'i').test(meta[k] ?? '')) problems.push(`package.json ${k} is ${meta[k]}`)
  for (const cue of ['start', 'stop', 'trouble', 'call']) if (!existsSync(join(resources, 'sounds', `rec-${cue}.wav`))) problems.push(`the ${cue} sound is missing`)
  for (const name of ['whisper-server', 'parakeet-server']) {
    // the speech programs start on this Mac
    const r = spawnSync(join(resources, 'bin', name), ['--help'], { timeout: 20_000 })
    if (r.error || r.signal) problems.push(`${name} does not start`)
  }
  const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8' }))
  if (plist.CFBundleIdentifier !== APP_ID) problems.push(`the bundle id is ${plist.CFBundleIdentifier}`)
  for (const [k, v] of Object.entries(plist)) if (/yogurt/i.test(JSON.stringify(v)) && !['NSHumanReadableCopyright', 'NSBonjourServices'].includes(k)) problems.push(`Info.plist ${k} names Yogurt`)
  if (existsSync(join(resources, 'app-update.yml'))) problems.push('upstream’s updater is on')
  if (plist.PandaVersion !== version()) problems.push(`Info.plist says version ${plist.PandaVersion}`)
  for (const f of ['licenses/yogurt-MIT.txt', 'licenses/THIRD_PARTY_NOTICES.md']) if (!existsSync(join(resources, f)) || !statSync(join(resources, f)).size) problems.push(`${f} is missing`)
  execFileSync('codesign', ['--verify', '--deep', '--strict', bundle])
  if (problems.length) throw new Error(`brand check:\n- ${problems.join('\n- ')}`)
  console.log('brand check: nothing of Yogurt left where it matters')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) check(process.argv[2])
