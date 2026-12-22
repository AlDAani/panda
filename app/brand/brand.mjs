// Everything that makes this fork its own app. The code of the upstream project stays as it is; this is applied when building.
import { readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const here = dirname(fileURLToPath(import.meta.url))
export const app = join(here, '..')
export const repo = join(app, '..')

export const NAME = 'Sozvon'
export const APP_ID = 'app.sozvon.desktop'
export const SCHEME = 'sozvon'
export const REPOSITORY = 'AlDAani/sozvon'

/** Upstream's end-to-end tests check upstream's own words, so `pnpm e2e` builds without the brand. */
export const branded = () => process.env.SOZVON_BRAND !== '0' && process.env.npm_lifecycle_event !== 'e2e'

const COMMON = [
  ['so.yogurt.app', APP_ID],
  ['so.yogurt.', 'app.sozvon.'],
  ['yogurt://', `${SCHEME}://`],
  ['FrigadeHQ/yogurt', REPOSITORY],
  ['#6F00FF', '#0B7A75'],
  ['#B780FF', '#5CCBC4'],
]

/** Code: only the whole word, so names such as YogurtApi stay. Translations: also with a grammatical ending. */
export function rename(text, { translations = false } = {}) {
  for (const [from, to] of COMMON) text = text.replaceAll(from, to)
  return translations ? text.replace(/Yogurt/g, NAME) : text.replace(/\bYogurt\b/g, NAME)
}

/** Files replaced whole: upstream path (from app/) → ours in brand/overrides. */
export const OVERRIDES = {
  'src/shared/project.ts': 'project.ts',
  'src/shared/logo.ts': 'logo.ts',
  'src/renderer/src/appIcon.ts': 'appIcon.ts',
  'src/renderer/src/components/Logo.tsx': 'Logo.tsx',
  'src/renderer/src/components/AboutYogurt.tsx': 'About.tsx',
  'src/renderer/src/components/AppIconPicker.tsx': 'AppIconPicker.tsx',
  'src/renderer/src/components/cornerMenuModel.ts': 'cornerMenuModel.ts',
}

/** Small cuts in upstream files. Each must match exactly once, or the build stops: upstream changed that place. */
export const PATCHES = {
  'src/main/index.ts': [["app.setAsDefaultProtocolClient('yogurt')", `app.setAsDefaultProtocolClient('${SCHEME}')`]],
  'src/main/meetingLink.ts': [['/^yogurt:/i', `/^${SCHEME}:/i`]],
  'src/main/mcp/server.ts': [["serverInfo: { name: 'yogurt'", "serverInfo: { name: 'sozvon'"]],
  // links are stored on Frigade's server, which is theirs and not this app's
  'src/main/sharing.ts': [["'https://share-api.yogurt.so/v1/shares'", "'https://link-sharing-is-off.invalid/v1/shares'"]],
  'src/renderer/src/components/ShareMenu.tsx': [
    ['{linked ? <>', '{true ? null : linked ? <>'],
    ["t('Create link…')}</span></Menu.Item>}\n          <Menu.Separator className=\"workspace-menu-divider\" />", "t('Create link…')}</span></Menu.Item>}"],
  ],
  'src/renderer/src/components/Search.tsx': [
    ["    { id: 'shared-links', label: t('Shared links'), group: t('Go to'), run: () => navigate('/shared-links') },\n", ''],
  ],
  // Frigade's terms and privacy policy are about their app
  'src/renderer/src/screens/Settings.tsx': [
    ['<p className="settings-description settings-legal">', '<p hidden className="settings-description settings-legal">'],
  ],
}

export function patch(path, code) {
  for (const [from, to] of PATCHES[path] ?? []) {
    const found = code.split(from).length - 1
    if (found !== 1) throw new Error(`brand: expected one match in ${path}, found ${found}: ${from.slice(0, 80)}`)
    code = code.replace(from, () => to)
  }
  return code
}

const key = (id) => relative(app, id.split('?')[0]).split(sep).join('/')
const OURS = /^src\/.*\.(ts|tsx|css|json|html)$/

/** @param {'main' | 'preload' | 'renderer'} part */
export function brandPlugin(part) {
  const seen = new Set()
  return {
    name: 'sozvon-brand',
    enforce: 'pre',
    load(id) {
      const ours = OVERRIDES[key(id)]
      if (!ours || id.includes('?')) return null
      this.addWatchFile(join(here, 'overrides', ours))
      return readFileSync(join(here, 'overrides', ours), 'utf8')
    },
    transform(code, id) {
      const path = key(id)
      if (!OURS.test(path) || /\?(url|raw)/.test(id)) return null
      seen.add(path)
      if (OVERRIDES[path]) return null
      return { code: rename(patch(path, code), { translations: path.includes('/locales/') }), map: null }
    },
    transformIndexHtml: { order: 'pre', handler: (html) => rename(html) },
    buildEnd(error) {
      if (error || this.meta.watchMode) return
      const wanted = [...Object.keys(OVERRIDES), ...Object.keys(PATCHES)].filter((p) => p.startsWith(part === 'renderer' ? 'src/renderer/' : 'src/main/'))
      const missed = part === 'preload' ? [] : wanted.filter((p) => !seen.has(p))
      if (missed.length) throw new Error(`brand: these files are no longer in the ${part} build, so their changes were not applied: ${missed.join(', ')}`)
    },
  }
}

/** Adds the brand to upstream's electron-vite config. */
export function withBrand(config) {
  if (!branded()) return config
  const out = { ...config }
  for (const part of ['main', 'preload', 'renderer']) out[part] = { ...config[part], plugins: [brandPlugin(part), ...(config[part]?.plugins ?? [])] }
  out.renderer.publicDir = join(here, 'art', 'public')
  return out
}
