// Draws the app's icons from src/shared/logo.ts. Run by hand after changing the mark: node scripts/art.mjs
// Needs a Mac and pnpm install (Electron draws the pictures).
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app as appDir } from './version.mjs'

if (!process.versions.electron) {
  const electron = createRequire(join(appDir, 'package.json'))('electron')
  execFileSync(electron, [join(appDir, 'scripts', 'art.mjs')], { stdio: 'inherit' })
  process.exit(0)
}

const { app, BrowserWindow } = await import('electron')
const MARK = readFileSync(join(appDir, 'src', 'shared', 'logo.ts'), 'utf8').match(/MARK = '([^']+)'/)[1]
const pub = join(appDir, 'src', 'renderer', 'public'), resources = join(appDir, 'resources')

const mark = (fill, box = '0 0 100 100', extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><path fill="${fill}" fill-rule="evenodd" d="${MARK}"/>${extra}</svg>`
/** it records */
const dot = '<circle cx="80" cy="80" r="19" fill="#fff"/><circle cx="80" cy="80" r="14" fill="#E5484D"/>'
/** the face in colour, 100 units wide like the mark */
const face = `<g fill="#26262C"><circle cx="21" cy="26" r="14.5"/><circle cx="79" cy="26" r="14.5"/></g>
<g fill="#4A4A55"><circle cx="22.5" cy="28" r="7.5"/><circle cx="77.5" cy="28" r="7.5"/></g>
<ellipse cx="50" cy="55" rx="40" ry="35" fill="#fff"/>
<g fill="#26262C"><ellipse cx="33" cy="54" rx="9.5" ry="12.5" transform="rotate(32 33 54)"/><ellipse cx="67" cy="54" rx="9.5" ry="12.5" transform="rotate(-32 67 54)"/></g>
<g fill="#fff"><circle cx="35.5" cy="52" r="4.6"/><circle cx="64.5" cy="52" r="4.6"/></g>
<g fill="#26262C"><circle cx="36" cy="52.4" r="3.1"/><circle cx="64" cy="52.4" r="3.1"/></g>
<g fill="#fff"><circle cx="37.1" cy="51.1" r="1.15"/><circle cx="65.1" cy="51.1" r="1.15"/></g>
<g fill="#FF9FB2" opacity=".75"><ellipse cx="23" cy="68" rx="5.2" ry="3.4"/><ellipse cx="77" cy="68" rx="5.2" ry="3.4"/></g>
<path d="M45.6 64.4C45.6 62.4 54.4 62.4 54.4 64.4C54.4 66.8 51.6 68.6 50 68.6C48.4 68.6 45.6 66.8 45.6 64.4Z" fill="#26262C"/>
<path d="M50 68.4V70.6M50 70.6C49.4 74 44.4 74.4 43 71.4M50 70.6C50.6 74 55.6 74.4 57 71.4" fill="none" stroke="#26262C" stroke-width="1.9" stroke-linecap="round"/>`
const tile = (inset) => {
  const size = 1024 - inset * 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#B9EBC9"/><stop offset="1" stop-color="#5DBB84"/></linearGradient>
<filter id="s" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="2" stdDeviation="2.4" flood-color="#1D5C39" flood-opacity=".28"/></filter></defs>
<rect x="${inset}" y="${inset}" width="${size}" height="${size}" rx="${size * 0.225}" fill="url(#g)"/><g transform="translate(512 512) scale(${size * 0.0078}) translate(-50 -51)" filter="url(#s)">${face}</g></svg>`
}

// not a top-level await: Electron is only ready once this module has finished loading
app.dock?.hide()
void app.whenReady().then(drawAll).then(() => app.quit(), (e) => { console.error(e); app.exit(1) })

async function drawAll() {
const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
await win.loadURL('data:text/html,<canvas></canvas>')
const draw = async (svg, width, height, file) => {
  const url = await win.webContents.executeJavaScript(`(async () => { const i = new Image(); i.src = ${JSON.stringify('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'))}; await i.decode()
    const c = document.createElement('canvas'); c.width = ${width}; c.height = ${height}; const s = Math.min(${width}, ${height}); c.getContext('2d').drawImage(i, (${width} - s) / 2, (${height} - s) / 2, s, s); return c.toDataURL('image/png') })()`)
  writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'))
}

for (const d of [pub, join(resources, 'app-icons')]) mkdirSync(d, { recursive: true })
const set = mkdtempSync(join(tmpdir(), 'panda-icon-')), iconset = join(set, 'icon.iconset')
mkdirSync(iconset)
for (const s of [16, 32, 128, 256, 512]) { await draw(tile(100), s, s, join(iconset, `icon_${s}x${s}.png`)); await draw(tile(100), s * 2, s * 2, join(iconset, `icon_${s}x${s}@2x.png`)) }
execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(appDir, 'build', 'icon.icns')])
rmSync(set, { recursive: true })
// Windows' program: the whole square, as its windows have it. The Mac's margin would make it small in the taskbar
await draw(tile(0), 1024, 1024, join(appDir, 'build', 'icon.png'))
await draw(tile(0), 128, 128, join(pub, 'app-icon.png'))
await draw(mark('#2E7D4F'), 64, 64, join(pub, 'favicon.png'))
await draw(mark('#7BD6A0'), 128, 128, join(pub, 'favicon-dark.png'))
for (const n of ['dynamic-light', 'dynamic-dark']) await draw(tile(0), 256, 256, join(resources, 'app-icons', `${n}.png`))
for (const [name, w] of [['tray', 22], ['tray-titled', 23]])
  for (const k of [1, 2]) await draw(mark('#000', '4 7 92 92'), w * k, 22 * k, join(resources, `${name}${k === 2 ? '@2x' : ''}.png`))
// Windows' notification area: in colour, 16 pixels wide at 100 %
for (const [name, extra] of [['tray-color', ''], ['tray-recording', dot]]) for (const [theme, fill] of [['', '#2E7D4F'], ['-dark', '#7BD6A0']])
  for (const k of [1, 2]) await draw(mark(fill, '4 7 92 92', extra), 16 * k, 16 * k, join(resources, `${name}${theme}${k === 2 ? '@2x' : ''}.png`))
}
