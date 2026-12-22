// Everything that makes this fork its own app. The code of the upstream project stays as it is; this is applied when building.
import { readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const here = dirname(fileURLToPath(import.meta.url))
export const app = join(here, '..')
export const repo = join(app, '..')

export const NAME = 'Panda'
export const ID = 'panda'
export const APP_ID = 'io.github.aldaani.panda'
export const SCHEME = 'panda'
export const REPOSITORY = 'AlDAani/panda'

/** Upstream's end-to-end tests check upstream's own words, so `pnpm e2e` builds without the brand. */
export const branded = () => process.env.PANDA_BRAND !== '0' && process.env.npm_lifecycle_event !== 'e2e'

const COMMON = [
  ['so.yogurt.app', APP_ID],
  ['so.yogurt.', `${APP_ID}.`],
  ['yogurt://', `${SCHEME}://`],
  ['FrigadeHQ/yogurt', REPOSITORY],
  ['#6F00FF', '#2E7D4F'],
  ['#B780FF', '#7BD6A0'],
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
  'src/main/index.ts': [
    ["app.setAsDefaultProtocolClient('yogurt')", `app.setAsDefaultProtocolClient('${SCHEME}')`],
    // Hide from screen shares: nothing on screen during a call (discreet.ts)
    ["import { createShareGuard, hiddenWhenSharing, newWindow } from './windows'", "import { createShareGuard, discreet, hiddenWhenSharing, newWindow } from './windows'\nimport { askAutomationEarly, CALL_OVER_MS, seedDiscreet, stepOffScreen } from '../../brand/discreet'"],
    ['graceMs: CALL_GONE_MS, changed: on => { menuBar?.stepAside(on); updateWidgetVisibility() }', "graceMs: isFake() ? CALL_GONE_MS : CALL_OVER_MS, changed: on => { menuBar?.stepAside(on); stepOffScreen(on, win, join(userDataDir(), 'settings.json')); updateWidgetVisibility() }"],
    ['    recordingIndicator: () => recordingIndicator,\n', "    recordingIndicator: () => discreet() ? 'off' : recordingIndicator,\n"],
    // after the check for a new profile, which a written settings file would answer wrongly
    ["  if (askOnboarding) beginReminderOnboarding(join(userDataDir(), 'settings.json'))\n", "  if (askOnboarding) beginReminderOnboarding(join(userDataDir(), 'settings.json'))\n  seedDiscreet(join(userDataDir(), 'settings.json'))\n"],
    // starting a recording opens its note, but not on a shared screen; the shortcut and the app's icon still open the window
    ['route, resumeRequested, present)\n', 'route, resumeRequested, present && !hiddenWhenSharing())\n'],
    ['    setDockVisible: (on) => { setDockVisible(on, win); if (on) updateAppIcon(true) },', '    setDockVisible: (on) => { const show = on && !hiddenWhenSharing(); setDockVisible(show, win); if (show) updateAppIcon(true) },'],
    // the mic's answer hides the app at once, before the slower questions to the browser and the calendar
    ['      const reading = await current.read(at, o)\n', '      const reading = await current.read(at, { ...o, mic: r => { if (signals === current) shareGuard.call(callOnMic(r)) } })\n'],
    ["  watchLoop()\n  app.on('will-quit'", "  void watchRound().catch((e) => console.error('detect failed', e)).finally(watchLoop)\n  if (!isFake()) askAutomationEarly(runHelper, () => !onboardingShowing())\n  app.on('will-quit'"],
  ],
  'src/main/windows.ts': [
    ['let hidden = false\n', 'let hidden = false\nlet chosen = false\n/** Settings\' Hide from screen shares, whether or not a call is on */\nexport const discreet = (): boolean => chosen\n'],
    // what was heard under the other choice says nothing now
    ['      setting = supported() && on\n', '      const next = supported() && on\n      if (next !== setting) { call = previousMic = false; absentSince = undefined }\n      chosen = setting = next\n'],
    // one reading is enough, and a call that begins during a recording takes an opened window off the screen again
    ['      if (onMic) { call ||= previousMic; absentSince = undefined }\n', '      if (onMic) { const again = !call && hidden; call = true; absentSince = undefined; if (again) d.changed?.(true) }\n'],
  ],
  'src/main/mainWindow.ts': [
    ["import type { BrowserWindow } from 'electron'\n", "import type { BrowserWindow } from 'electron'\nimport { hiddenWhenSharing } from './windows'\n"],
    ['    if (requested) show()\n', '    if (requested && !hiddenWhenSharing()) show()\n'],
  ],
  'src/main/dock.ts': [['const RETRIES = 5\n', 'const RETRIES = Infinity\n']],
  'src/main/detect.ts': [
    ["  { id: 'com.brave.Browser', name: 'Brave', browser: true },\n]", `  { id: 'com.brave.Browser', name: 'Brave', browser: true },
  { id: 'Band.Desktop', name: 'Band' },
  { id: 'Mattermost.Desktop', name: 'Mattermost' },
  { id: 'org.telegram.desktop', name: 'Telegram' },
  { id: 'com.tdesktop.Telegram', name: 'Telegram' },
  { id: 'ru.keepcoder.Telegram', name: 'Telegram' },
  { id: 'org.whispersystems.signal-desktop', name: 'Signal' },
  { id: 'com.viber.osx', name: 'Viber' },
  { id: 'com.vk.messages', name: 'VK' },
  { id: 'ru.yandex.desktop.yandex-browser', name: 'Yandex', browser: true },
  { id: 'com.operasoftware.Opera', name: 'Opera', browser: true },
  { id: 'com.vivaldi.Vivaldi', name: 'Vivaldi', browser: true },
  { id: 'org.chromium.Chromium', name: 'Chromium', browser: true },
]`],
  ],
  'src/main/detectSignals.ts': [
    ['o?: { micOnly?: boolean;', 'o?: { mic?: (r: Reading) => void; micOnly?: boolean;'],
    ['      if (o?.micOnly) return { micApps, events: [], runningApps }\n', '      o?.mic?.({ micApps, events: [], runningApps })\n      if (o?.micOnly) return { micApps, events: [], runningApps }\n'],
    ["import { callAppId, callAppIds, tabTitleApp, type MicApp } from './detect'\n", "import { callAppId, callAppIds, tabTitleApp, type MicApp } from './detect'\nimport { quietly, within } from '../../brand/discreet'\n"],
    ["await d.helper(['browser-title', app]) as { title?: unknown };", "await within(d.helper(['browser-title', app, ...quietly()])) as { title?: unknown } | undefined;"],
    ['  let revision = 0\n', '  let revision = 0, asking: Promise<void> | undefined\n'],
    ['      if (!cache || now - cache.at > (d.eventsTtlMs ?? MIN)) {\n', '      if (!asking && (!cache || now - cache.at > (d.eventsTtlMs ?? MIN))) {\n'],
    ['        const events = await d.events(now - 60 * MIN, now + 30 * MIN).catch(() => [])\n        if (started === revision) cache = { at: now, events }\n      }\n',
      '        asking = d.events(now - 60 * MIN, now + 30 * MIN).catch(() => []).then(events => { asking = undefined; if (started === revision) cache = { at: now, events } })\n      }\n      if (asking) await within(asking)\n'],
  ],
  'src/main/preCall.ts': [
    ["import { matchesEvent } from '../shared/calendarIdentity'\n", "import { matchesEvent } from '../shared/calendarIdentity'\nimport { discreet, hiddenWhenSharing } from './windows'\nimport { CALL_OVER_MS } from '../../brand/discreet'\n"],
    // a reminder held back during a call comes after it, even a few minutes into the next meeting
    ['now < e.start)\n', 'now < Math.min(e.end, e.start + (discreet() ? CALL_OVER_MS : 0)))\n'],
    ['      if (call || notice) return\n', '      if (call || notice || hiddenWhenSharing()) return\n'],
  ],
  'src/main/watch.ts': [
    ["import type { Reading } from './detectSignals'\n", "import type { Reading } from './detectSignals'\nimport { discreet } from './windows'\nimport { CALL_OVER_MS, hiddenCallOver } from '../../brand/discreet'\n"],
    ["import { callAppName, callGone, callRunners,", "import { callAppName, callGone, callOnMic, callRunners,"],
    // nobody is asked on a shared screen: hiddenCallOver decides, even with call detection off
    ['    if (!this.enabled || this.busy) return\n', '    if (this.busy || (!this.enabled && !(discreet() && this.d.active()))) return\n'],
    ['  private rec: { id: string;', '  private rec: { held?: number; id: string;'],
    ['    if (onMic) r.seen = true\n', '    if (onMic) { r.seen = true; r.held = (r.held ?? 0) + Math.min(now - r.lastMic, 3000) }\n'],
    ['    const byMic = !r.byHand && callGone({ app: m.app, seen: r.seen, micIdleMs: now - r.lastMic, silentMs, graceMs: this.d.graceMs })\n',
      '    const byMic = discreet() ? hiddenCallOver({ byHand: r.byHand, seen: r.seen, heldMs: r.held ?? 0, micIdleMs: now - r.lastMic, silentMs, callApp: callOnMic(s) })\n      : !r.byHand && callGone({ app: m.app, seen: r.seen, micIdleMs: now - r.lastMic, silentMs, graceMs: this.d.graceMs })\n'],
    ["    if (over && this.shown !== 'stop' &&", "    if (over && !(discreet() && (callOnMic(s) || now - r.lastMic < CALL_OVER_MS || this.d.autoStopOn?.())) && this.shown !== 'stop' &&"],
  ],
  'src/main/dictation/index.ts': [
    ["import { newWindow } from '../windows'\n", "import { hiddenWhenSharing, newWindow } from '../windows'\n"],
    ['      pill().showInactive()\n', '      const card = pill()\n      if (!hiddenWhenSharing()) card.showInactive()\n'],
  ],
  'src/main/prompts.ts': [
    ["import { newWindow } from './windows'", "import { discreet, hiddenWhenSharing, newWindow } from './windows'"],
    ['  const show = (v: PromptView) => {\n', "  const show = (v: PromptView) => {\n    if (discreet() && (v.kind === 'start' || (v.kind === 'reminder' && hiddenWhenSharing()))) return close()\n"],
    ['      if (d.windowVisible()) return\n', '      if (discreet() || d.windowVisible()) return\n'],
  ],
  'src/main/widget.ts': [
    ["import { newWindow } from './windows'", "import { discreet, newWindow } from './windows'\nimport { afterShare } from '../../brand/discreet'"],
    // a plain finish says nothing; a recording that broke or lacked its sound says so, after the call
    ['    notifyOnChange = false; notice = null; stopPressed = false\n', '    notifyOnChange = false; notice = null; stopPressed = false; deaf = undefined\n'],
    ["  onMeetingChange((m: Meeting) => {\n    if (model.meetingId !== m.id) return\n", "  let deaf: string | undefined\n  onMeetingChange((m: Meeting) => {\n    if (model.meetingId !== m.id) return\n"],
    ["      model.warn(e.code); push()\n", "      model.warn(e.code); push()\n      if (e.code === 'no-mic' || e.code === 'no-system-audio') deaf = model.view(Date.now())?.note?.text\n"],
    ["title: view.note?.text ?? (view.crashed", "title: view.note?.text ?? (discreet() && !view.crashed ? deaf : undefined) ?? (view.crashed"],
    ['        if (view.callEnded) return\n', '        if (view.callEnded && !(discreet() && missing)) return\n'],
    ['      const quiet = stoppedHere && !view.note && !view.crashed\n', '      const missing = deaf, quiet = stoppedHere && !view.note && !view.crashed && !(discreet() && missing)\n'],
    ['        notification?.close()\n        notification = new Notification({ title: completed.title', '        if (discreet() && !view.note && !view.crashed && !missing) return\n        notification?.close()\n        afterShare(() => {\n        notification = new Notification({ title: completed.title'],
    ['        notification.show()\n      }).catch(', '        notification.show()\n        })\n      }).catch('],
  ],
  'src/main/media.ts': [
    ["import type { Helper } from './calendar'\n", "import type { Helper } from './calendar'\nimport { quietly } from '../../brand/discreet'\n"],
    ["d.helper(['media-pause'])", "d.helper(['media-pause', ...quietly()])"],
  ],
  'src/main/meetingLink.ts': [['/^yogurt:/i', `/^${SCHEME}:/i`]],
  'src/main/mcp/server.ts': [["serverInfo: { name: 'yogurt'", "serverInfo: { name: 'panda'"]],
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
    ["mac: t('Works while a call app is using your mic or Yogurt is recording. The menu bar icon hides then too. Screenshots and screen recordings outside calls still show Yogurt.')", 'mac: discreetText()'],
    ["import { cornerLinks } from '../components/cornerMenuModel'", "import { cornerLinks } from '../components/cornerMenuModel'\nimport { discreetText } from '../../../../brand/discreetText'"],
  ],
}

/** The same for the Mac helper: with --quiet it speaks to a browser or a player only when that was allowed already; media-auth asks about one of them. */
export const NATIVE_PATCHES = {
  'yogurt-mac/main.swift': [
    ['  players.filter { playing($0) }.filter { id in\n', '  players.filter { running($0) && mayTell($0) && playing($0) }.filter { id in\n'],
    ['  players.filter(running).map { ["id": $0, "status": automation($0, ask: ask)] }\n', '  (players + scriptedBrowsers).filter { running($0) && automation($0, ask: false) == "unknown" }.prefix(1).map { ["id": $0, "status": automation($0, ask: ask)] }\n'],
    ['func browserTitle(_ id: String) -> String? {\n', 'func mayTell(_ id: String) -> Bool { !CommandLine.arguments.contains("--quiet") || automation(id, ask: false) == "granted" }\nlet scriptedBrowsers = ["com.google.Chrome", "company.thebrowser.Browser", "com.ardia.browser", "company.thebrowser.dia", "com.microsoft.edgemac", "com.brave.Browser", "com.apple.Safari"]\nfunc browserTitle(_ id: String) -> String? {\n'],
    ['  let src = "tell application id \\"\\(id)\\" to get "', '  guard mayTell(id) else { return nil }\n  let src = "tell application id \\"\\(id)\\" to get "'],
  ],
}

export function patch(path, code, patches = PATCHES) {
  for (const [from, to] of patches[path] ?? []) {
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
    name: 'panda-brand',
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
