// Draws the app's icons from brand/overrides/logo.ts into brand/art. Run by hand after changing the mark: node brand/art.mjs
// Needs a Mac and pnpm install (Electron draws the pictures).
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app as appDir, here } from './brand.mjs'

if (!process.versions.electron) {
  const electron = createRequire(join(appDir, 'package.json'))('electron')
  execFileSync(electron, [join(here, 'art.mjs')], { stdio: 'inherit' })
  process.exit(0)
}

const { app, BrowserWindow } = await import('electron')
const MARK = readFileSync(join(here, 'overrides', 'logo.ts'), 'utf8').match(/MARK = '([^']+)'/)[1]
const art = join(here, 'art')

const mark = (fill, box = '0 0 100 100', extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><path fill="${fill}" d="${MARK}"/>${extra}</svg>`
const tile = (inset) => {
  const size = 1024 - inset * 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#16A79F"/><stop offset="1" stop-color="#075E5A"/></linearGradient></defs>
<rect x="${inset}" y="${inset}" width="${size}" height="${size}" rx="${size * 0.225}" fill="url(#g)"/><g transform="translate(512 512) scale(${size * 0.0064}) translate(-50.25 -52.5)"><path fill="#fff" d="${MARK}"/></g></svg>`
}
const dot = '<circle cx="80" cy="80" r="19" fill="#fff"/><circle cx="80" cy="80" r="14" fill="#E5484D"/>'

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

for (const d of ['public', 'resources/app-icons']) mkdirSync(join(art, d), { recursive: true })
const set = mkdtempSync(join(tmpdir(), 'sozvon-icon-')), iconset = join(set, 'icon.iconset')
mkdirSync(iconset)
for (const s of [16, 32, 128, 256, 512]) { await draw(tile(100), s, s, join(iconset, `icon_${s}x${s}.png`)); await draw(tile(100), s * 2, s * 2, join(iconset, `icon_${s}x${s}@2x.png`)) }
execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(art, 'icon.icns')])
rmSync(set, { recursive: true })
await draw(tile(0), 128, 128, join(art, 'public', 'app-icon.png'))
await draw(mark('#0B7A75'), 64, 64, join(art, 'public', 'favicon.png'))
await draw(mark('#5CCBC4'), 128, 128, join(art, 'public', 'favicon-dark.png'))
cpSync(join(art, 'public', 'app-icon.png'), join(art, 'public', 'prompt-icon-dark.png'))
for (const n of ['dynamic-light', 'dynamic-dark']) await draw(tile(0), 256, 256, join(art, 'resources', 'app-icons', `${n}.png`))
for (const [name, fill, w, extra] of [['tray', '#000', 22, ''], ['tray-titled', '#000', 23, ''], ['tray-color', '#0B7A75', 22, ''], ['tray-color-dark', '#5CCBC4', 22, ''], ['tray-recording', '#0B7A75', 22, dot], ['tray-recording-dark', '#5CCBC4', 22, dot]])
  for (const k of [1, 2]) await draw(mark(fill, '4 6 92.5 92.5', extra), w * k, 22 * k, join(art, 'resources', `${name}${k === 2 ? '@2x' : ''}.png`))
}
