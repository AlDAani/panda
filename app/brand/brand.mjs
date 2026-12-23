// Everything that makes this fork its own app. The code of the upstream project stays as it is; this is applied when building.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const here = dirname(fileURLToPath(import.meta.url))
export const app = join(here, '..')
export const repo = join(app, '..')
/** pnpm keeps the tools at the top of the workspace */
export const bin = (name) => join(repo, 'node_modules', '.bin', name)

export const NAME = 'Panda'
export const ID = 'panda'
export const APP_ID = 'io.github.aldaani.panda'
export const SCHEME = 'panda'
export const REPOSITORY = 'AlDAani/panda'

/** Only brand/build.mjs and our own tests ask for the brand: upstream's commands build and test plain Yogurt, never a mix of the two. */
export const branded = () => process.env.PANDA_BRAND === '1'

/** The version people see and updates go by; version.json also says what is new in it */
export const version = () => JSON.parse(readFileSync(join(here, 'version.json'), 'utf8')).version

/** Which Panda this is: how many commits its layer has, and the last one. A plus sign: built with changes not committed. */
export function buildNumber() {
  if (process.env.PANDA_BUILD) return process.env.PANDA_BUILD
  const git = (...args) => execFileSync('git', args, { cwd: app, encoding: 'utf8' }).trim()
  try { return `${git('rev-list', '--count', 'HEAD', '--', 'brand')}${git('status', '--porcelain', '--', '.') ? '+' : ''} (${git('rev-parse', '--short=8', 'HEAD')})` } catch { return 'local' }
}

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
  'src/renderer/src/components/PhoneSettings.tsx': 'PhoneSettings.tsx',
}

export const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)
/** Upstream's files that ours stand in for, as they were when ours were written: a change there would otherwise go unseen. */
export function staleOverrides(root = app) {
  const known = JSON.parse(readFileSync(join(here, 'overrides', 'upstream.json'), 'utf8'))
  return Object.keys(OVERRIDES).filter((path) => sha(readFileSync(join(root, path), 'utf8')) !== known[path])
}

/** Small cuts in upstream files. Each must match exactly once, or the build stops: upstream changed that place. */
export const PATCHES = {
  'src/main/index.ts': [
    ["app.setAsDefaultProtocolClient('yogurt')", `app.setAsDefaultProtocolClient('${SCHEME}')`],
    // Hide from screen shares: nothing on screen during a call (discreet.ts)
    ["import { createShareGuard, hiddenWhenSharing, newWindow } from './windows'", "import { createShareGuard, discreet, hiddenWhenSharing, newWindow } from './windows'\nimport { askAutomationEarly, callsOver, hookNotices, isSplitting, onCallsOver, keepsSplit, keepBroken, linkCall, onboardingLeft, seedDiscreet, splitRecording } from '../../brand/discreet'\nimport { CALL_OVER_MS } from '../../brand/rules'\nimport { hookPandaUpdates, updateCalledOff, updateWaits } from '../../brand/updates'\nimport { hookSignals, signalFailed, signalOn, signalsPending } from '../../brand/signals'\nimport { autoGate } from '../../brand/auto'\nimport { applyVisibility, hookVisibility, startsQuietly } from '../../brand/visibilityHost'\nimport { nothingHeardMs, themSilentMs } from './asr'\nimport { noteMic, voiceMessage, VOICE_MESSAGE_GRACE_MS } from '../../brand/mic'"],
    ['graceMs: CALL_GONE_MS, changed: on => { menuBar?.stepAside(on); updateWidgetVisibility() }', "get graceMs() { return isFake() ? CALL_GONE_MS : voiceMessage() ? VOICE_MESSAGE_GRACE_MS : CALL_OVER_MS }, changed: () => { applyVisibility(); updateWidgetVisibility() }"],
    ['    recordingIndicator: () => recordingIndicator,\n', "    recordingIndicator: () => discreet() ? 'off' : recordingIndicator,\n"],
    // after the check for a new profile, which a written settings file would answer wrongly
    ["  if (askOnboarding) beginReminderOnboarding(join(userDataDir(), 'settings.json'))\n", "  keepBroken(join(userDataDir(), 'settings.json'))\n  if (askOnboarding) beginReminderOnboarding(join(userDataDir(), 'settings.json'))\n  seedDiscreet(join(userDataDir(), 'settings.json'))\n  hookSignals(join(userDataDir(), 'settings.json'))\n  hookNotices(userDataDir(), id => goTo(`/note/${id}`))\n  hookPandaUpdates({ profile: userDataDir(), settings: join(userDataDir(), 'settings.json'), recording: () => !!activeMeeting() })\n  hookVisibility({ file: join(userDataDir(), 'settings.json'), win: () => win, tray: () => menuBar, guard: on => { shareGuard.setting(on); shareMicChanged() }, permissions,\n    onboarding: () => askOnboarding && onboardingLeft(join(userDataDir(), 'settings.json')), dockShown: () => updateAppIcon(true), over: callsOver,\n    finished: e => eventIds(e).some(id => { const m = storeRef?.meetingForEvent(id); return !!m && m.state !== 'prepared' }),\n    confirm: () => { const m = activeMeeting(); if (m && !recordingPaused(m.id)) signalOn() } })\n"],
    // Join and record, called off: the call is not recorded without asking either
    ['preCall.state()?.meetingId === id) preCall.cancel() })', 'preCall.state()?.meetingId === id) { autoGate.block(); preCall.cancel() } })'],
    // starting a recording opens its note, but not on a shared screen; what a person clicks still opens the window
    // Restart for an update: called off with the quit, and never at the cost of a recording that has just begun
    ['    quitCalledOff()\n', '    quitCalledOff()\n    updateCalledOff()\n'],
    ["      if (recording) stopMeeting(recording.id, 'quit')\n", "      if (recording && updateWaits(true)) return\n      if (recording) stopMeeting(recording.id, 'quit')\n"],
    // settling finishes the transcript of every recording, one that has just begun too
    ['settleRecording().then(() => settleTranscription())', 'settleRecording().then(() => (updateWaits(!!activeMeeting()) ? undefined : settleTranscription()))'],
    ['      allowQuit = true\n      finishQuit()\n', '      if (updateWaits(!!activeMeeting())) return\n      allowQuit = true\n      finishQuit()\n'],
    ['route, resumeRequested, present)\n', 'route, resumeRequested, present && !startsQuietly())\n'],
    // when a hidden recording is over, or another call has begun (rules.ts)
    ['    // no "Take notes?" while onboarding is still on screen\n    ready: ', `    themSilentMs: () => { if (isFake() && fakeSilence !== undefined) return fakeSilence; const m = activeMeeting(); return m ? themSilentMs(m.id) : undefined },
    nothingHeardMs: () => { if (isFake() && fakeSilence !== undefined) return fakeSilence; const m = activeMeeting(); return m ? nothingHeardMs(m.id) : 0 },
    paused: () => { const m = activeMeeting(); return !!m && recordingPaused(m.id) },
    nextCall: (m) => { console.info('CALL', \`another call began while \${m.id} was recorded: it gets a note of its own\`); void splitRecording({ paused: recordingPaused(m.id), stop: () => { widget.callEnded(m.id); stopMeeting(m.id, 'call-ended') }, start: () => recordingControls?.start({}, false), done: () => shareGuard.recording(!!activeMeeting()) }) },
    // no "Take notes?" while onboarding is still on screen
    ready: `],
    // one call straight after another: the second recording belongs to a call, as the first did, and nothing comes back
    // on screen or starts to play in between
    ['  onMeetingStop(() => { watcher.cleared() })\n', '  onMeetingStop(() => { watcher.cleared() })\n  onMeetingStart(m => { if (isSplitting()) watcher.joined(m.id) })\n'],
    ['  const recordingNow = () => shareGuard.recording(!!activeMeeting())\n', '  const recordingNow = () => shareGuard.recording(!!activeMeeting() || isSplitting())\n'],
    ['    onMeetingStart(() => void media.pause())\n    onMeetingStop(() => void media.resume())\n', '    onMeetingStart(() => { if (!media.holding()) void media.pause() })\n    onMeetingStop(() => { if (!isSplitting()) void media.resume() })\n    onCallsOver(() => { if (media.holding() && !activeMeeting()) void media.resume() })\n'],
    // the shortcut and New note know no event: the calendar is asked once the recording is on
    ['let recordingControls: { start(o: { eventId?: string; title?: string }, ', 'let recordingControls: { start(o: { eventId?: string; title?: string; folderId?: string }, '],
    ["    return startNotes({ eventId: typeof eventId === 'string' ? eventId : undefined, folderId })\n", "    return (recordingControls?.start ?? startNotes)({ eventId: typeof eventId === 'string' ? eventId : undefined, folderId })\n"],
    ['  recordingControls = { start: startNotes, pause: pauseRecording }\n', `  recordingControls = { pause: pauseRecording, start: async (o, present) => {
    const r = await startNotes(o, present)
    if ('id' in r && !r.alreadyRecording && !r.resumeRequested && o.eventId === undefined && !o.title) void linkCall({ id: r.id, read: () => signals.read(now()), now,
      free: e => activeMeeting()?.id === r.id && !activeMeeting()?.eventId && !eventIds(e).some(id => storeRef?.meetingForEvent(id)), link: linkEvent })
    return r
  } }\n`],
    ["    start: () => recordingControls?.start({}, false), stop: id => stopMeeting(id, 'shortcut') })\n", `    start: async () => { const r = await recordingControls?.start({}, false).catch(() => undefined); if (!r || 'error' in r) signalFailed() },
    stop: id => { if (!keepsSplit() && !signalsPending()) stopMeeting(id, 'shortcut') } })\n`],
    // the mic's answer hides the app at once, before the slower questions to the browser and the calendar
    ['      const reading = await current.read(at, o)\n', '      const reading = await current.read(at, { ...o, mic: r => { if (signals === current) shareGuard.call(noteMic(r)) } })\n'],
    ['readings++; lastReading = reading; shareGuard.call(callOnMic(reading))', 'readings++; lastReading = reading; shareGuard.call(noteMic(reading))'],
    ['shareGuard.call(callOnMic(await signals.read(now(), { micOnly: true })))', 'shareGuard.call(noteMic(await signals.read(now(), { micOnly: true })))'],
    // a transcript read again gets its new summary in savedTranscription.ts, once the speakers have names
    ['      if(replaced&&!store.meeting(id)?.summaryManual&&rereads?.reread(id)&&store.notes(id).enhanced?.trim()&&!store.notes(id).edited)void notes.writeAgain(id)\n', '      if(replaced)rereads?.reread(id)\n'],
    // and a summary the person put right while it waited for those names stays
    ['summarize: id => { void voices.forSummary(id).then(() => notes.writeAgain(id));', 'summarize: id => { const had = store.notes(id).edited; void voices.forSummary(id).then(() => { const n = store.notes(id); if (had || !n.edited || !n.enhanced?.trim()) return notes.writeAgain(id) });'],
    ["  watchLoop()\n  app.on('will-quit'", "  void watchRound().catch((e) => console.error('detect failed', e)).finally(watchLoop)\n  if (!isFake()) askAutomationEarly(runHelper, () => !onboardingShowing())\n  app.on('will-quit'"],
  ],
  'src/main/windows.ts': [
    ["let hidden = false\n", `import type { Mode } from '../../brand/visibility'

/** a call or a recording is on, and somebody wants to know (the guard below) */
let hidden = false
let level: Mode = 'off', capture = false, read = false
/** Settings' Visibility is not Off, whether or not a call is on */
export const discreet = (): boolean => level !== 'off'
export const stealthy = (): boolean => level === 'stealth'
export const setLevel = (mode: Mode, keepOut: boolean) => { level = supported() ? mode : 'off'; capture = keepOut }
export const onAir = (): boolean => hidden
/** the mic was looked at, so it is known whether a call is on */
export const micRead = (): boolean => read
let recorded = false, quiet = false, quietSince = -Infinity
/** The rules that end a recording without asking. One that has them keeps them, whatever is chosen in Settings meanwhile. */
export const quietRules = (): boolean => (recorded ? quiet : discreet())
/** What lay still before these rules began does not count for them. */
export const quietFor = (ms: number, now: number): number => Math.min(ms, Math.max(0, now - quietSince))
`],
    // what was heard under the other choice says nothing now
    ['  if (hidden) win.setContentProtection(true)\n', '  if (hidden && capture) win.setContentProtection(true)\n'],
    ['win.setContentProtection(hidden)', 'win.setContentProtection(hidden && capture)'],
    ['export const hiddenWhenSharing = (): boolean => hidden\n', 'export const hiddenWhenSharing = (): boolean => hidden && discreet()\n'],
    // what was heard while nobody listened says nothing now
    ['      setting = supported() && on\n', `      const next = supported() && (on || capture)
      if (next !== setting) { call = previousMic = false; absentSince = undefined }
      setting = next
      if (!on) level = 'off'
      else if (level === 'off' && supported()) level = 'stealth'
      if (recorded && !quiet && discreet()) { quiet = true; quietSince = d.now() }
      if (hidden) hideWhenSharing(true)
`],
    // one reading is enough
    ['      if (onMic) { call ||= previousMic; absentSince = undefined }\n', '      if (onMic) { call = true; absentSince = undefined }\n'],
    ['      previousMic = onMic\n      update()\n', '      previousMic = onMic\n      update()\n      if (!read) { read = true; d.changed?.(hidden) }\n'],
    // the rules of a recording are those it began with
    ['    recording(on: boolean) { recording = on; update() },\n', `    recording(on: boolean) {
      if (on && !recorded) { quiet = discreet(); quietSince = -Infinity }
      recorded = recording = on
      update()
    },\n`],
  ],
  'src/main/mainWindow.ts': [
    // it is only made when a person opens the app or something in it. macOS does not bring an app without a Dock icon forward by itself
    ['    if (requested) show()\n', '    if (requested) show(true)\n'],
  ],
  'src/main/dock.ts': [
    ['const RETRIES = 5\n', 'const RETRIES = Infinity\n'],
    // dock.show() comes with Electron's cure for a menu bar that stays empty
    ["  app.setActivationPolicy(on ? 'regular' : 'accessory')\n  if (focused) {", `  const front = () => { if (focused && !window.isDestroyed()) { window.show(); app.focus({ steal: true }); window.focus() } }
  if (on) {
    void app.dock.show().then(() => { if (wanted === false) app.setActivationPolicy('accessory'); else front() }).catch((e) => console.warn('DOCK', 'could not be shown', e))
    return
  }
  app.setActivationPolicy('accessory')
  if (focused) {`],
    // putting the icon away takes the front from the app, so it waits until another app has it
    ['    if (wanted !== false || !app.dock?.isVisible()) return\n', '    if (wanted !== false || !app.dock?.isVisible() || app.isActive()) return\n'],
    ["  app.on('did-become-active', () => check('app-active'))\n", "  app.on('did-resign-active', () => check('app-inactive'))\n"],
  ],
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
    ['const WEB_CALL = /\\b(meet|teams|zoom)\\b/i\n', 'const WEB_CALL = /\\b(meet|teams|zoom|webex|jitsi|telemost|ktalk|jazz|dion)\\b|телемост|контур[ .]?толк|мтс линк|vk звонки|видеовстреча/i\n'],
  ],
  'src/main/calendar.ts': [
    ['|around\\.co|gotomeeting\\.com)', '|around\\.co|gotomeeting\\.com|telemost\\.yandex\\.(?:ru|com)|telemost\\.360\\.yandex\\.ru|ktalk\\.ru|jazz\\.sber\\.ru|salutejazz\\.ru|dion\\.vc|mts-link\\.ru|meet\\.jit\\.si)'],
  ],
  'src/main/trayMenu.ts': [
    ["'gotomeeting.com': 'GoTo Meeting' }", "'gotomeeting.com': 'GoTo Meeting', 'telemost.yandex.ru': 'Telemost', 'telemost.yandex.com': 'Telemost', 'telemost.360.yandex.ru': 'Telemost', 'ktalk.ru': 'Kontur Talk', 'jazz.sber.ru': 'SaluteJazz', 'salutejazz.ru': 'SaluteJazz', 'dion.vc': 'DION', 'mts-link.ru': 'MTS Link', 'meet.jit.si': 'Jitsi' }"],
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
    ["import { matchesEvent } from '../shared/calendarIdentity'\n", "import { matchesEvent } from '../shared/calendarIdentity'\nimport { discreet, hiddenWhenSharing } from './windows'\nimport { CALL_OVER_MS } from '../../brand/rules'\n"],
    // a reminder held back during a call comes after it, even a few minutes into the next meeting
    ['now < e.start)\n', 'now < Math.min(e.end, e.start + (discreet() ? CALL_OVER_MS : 0)))\n'],
    ['      if (call || notice) return\n', '      if (call || notice || hiddenWhenSharing()) return\n'],
  ],
  'src/main/watch.ts': [
    ["import type { Reading } from './detectSignals'\n", "import type { Reading } from './detectSignals'\nimport { quietFor, quietRules as discreet } from './windows'\nimport { autoGate } from '../../brand/auto'\nimport { callLog } from '../../brand/calls'\nimport { onMode } from '../../brand/visibility'\nimport { asideApps, CALL_OVER_MS, createArrivals, hiddenCallOver, nextCall, REAL_CALL_MS, type Gap } from '../../brand/rules'\n"],
    ["import { callAppName, callGone, callRunners,", "import { callAppName, callGone, callRunners,"],
    ['  silentMs?(): number\n', '  silentMs?(): number\n  /** the same for the other side alone */\n  themSilentMs?(): number | undefined\n  /** quiet on whichever sides are recorded at all */\n  nothingHeardMs?(): number\n  paused?(): boolean\n  /** another call began while this one was still being recorded */\n  nextCall?(m: Meeting): void\n'],
    // nobody is asked on a shared screen: hiddenCallOver decides, even with call detection off
    ['    if (!this.enabled || this.busy) return\n', '    if (this.busy || (!this.enabled && !(discreet() && this.d.active()))) return\n'],
    ['  private rec: { id: string;', '  private rec: { held?: number; gap?: Gap; aside?: ReadonlyMap<string, number>; id: string;'],
    ['    if (onMic) r.seen = true\n', '    if (onMic) { r.seen = true; r.held = (r.held ?? 0) + Math.min(now - r.lastMic, 3000) }\n    const names = new Set(s.micApps.flatMap((a) => callAppName(a.bundleId, s.runningApps) ?? []))\n    const aside = r.aside = asideApps(r.aside, names, m.app, now)\n    // a call app on the mic that belongs to this conversation, or to the next one\n    const live = [...names].some((n) => !aside?.has(n))\n    if (discreet() && nextCall(r.gap ??= {}, { onCall: live, seen: r.seen && (!r.byHand || (r.held ?? 0) >= REAL_CALL_MS), now, silentMs: this.d.paused?.() ? Infinity : this.d.silentMs?.() ?? 0 }) && this.d.nextCall && this.d.autoStopOn?.()) { r.stopped = true; if (!this.d.paused?.()) autoGate.callEnded(); this.d.nextCall(m); return }\n'],
    // the call may have moved to another app: as long as one of them holds the mic, it goes on
    ['    const using = !m.app || onMic\n', '    const using = !m.app || onMic || (discreet() && live)\n'],
    ["      r.stopped = true\n      if (this.shown === 'stop') { this.shown = null; this.d.hide() }\n", "      r.stopped = true\n      // paused by hand, it was not to be recorded; ended by silence alone, its call goes on\n      if (!onMic) { if (!this.d.paused?.()) autoGate.callEnded() } else if (discreet() && !hungUp) callLog.broke()\n      // this call's window is gone, and another call app is on the mic already\n      if (discreet() && !onMic && live && this.d.nextCall) { this.d.nextCall(m); return }\n      if (this.shown === 'stop') { this.shown = null; this.d.hide() }\n"],
    // several call apps on the mic: the one that came last is the call
    ['      const s: Signals = { ...reading, recording: !!rec }\n', `      const nameOf = (a: Reading['micApps'][number]) => callAppName(a.bundleId, reading.runningApps)
      const onMic = new Set(reading.micApps.flatMap((a) => nameOf(a) ?? []))
      this.arrivals.look(onMic, now)
      autoGate.look(now, onMic)
      callLog.look(now, onMic, { recording: !!rec, ready: this.d.ready?.() !== false })
      const s: Signals = { ...reading, recording: !!rec, ...(discreet() ? { micApps: this.arrivals.newestFirst(reading.micApps, nameOf) } : {}) }\n`],
    ['  private wasRecording = false\n', '  private wasRecording = false\n  private arrivals = createArrivals()\n'],
    // a mode chosen during a call that nothing records: the call is offered again, as that mode does it
    ['  constructor(private d: WatchDeps) {}\n', `  constructor(private d: WatchDeps) { onMode(() => this.offerAgain()) }
  private offerAgain() {
    for (const [key, app] of this.unanswered) { this.dismissed.delete(key); this.calls.delete(app) }
    this.unanswered.clear()
    if (!this.shown) return
    if (this.shown !== 'stop' && this.shownApp) this.calls.delete(this.shownApp)
    this.shown = null
    this.d.hide()
  }\n`],
    ['  dismiss(key: string) { this.dismissed.add(key); this.shown = null }\n', `  dismiss(key: string) {
    if (callLog.takeUnanswered()) this.unanswered.set(key, this.shownApp ?? key)
    else { this.unanswered.delete(key); callLog.decline(this.shownApp) }
    this.dismissed.add(key); this.shown = null
  }
  /** cards that nobody answered, by key, with the app */
  private unanswered = new Map<string, string>()\n`],
    ['  cleared() { this.shown = null; this.rec = null; this.calls.clear() }\n', '  cleared() { this.shown = null; this.rec = null; this.calls.clear(); this.unanswered.clear() }\n'],
    ['    this.enabled = on\n    this.generation++\n', '    this.enabled = on\n    this.generation++\n    this.wasRecording = false; callLog.reset(); autoGate.block()\n'],
    ['      this.stopKeys.delete(app); this.calls.delete(app)\n', '      this.stopKeys.delete(app); this.calls.delete(app); callLog.wanted(app)\n'],
    // a recording that broke did not end its call
    ['    if (justStopped) {\n      this.stopKeys.clear()\n', '    if (justStopped && callLog.takeBroke()) this.dismissed.clear()\n    else if (justStopped) {\n      this.stopKeys.clear()\n'],
    // Join and record: what sat on the mic long before is not the meeting being joined
    ['    const observed = decide({ ...s, recording: false }, now, new Set())?.app ?? null\n    if (!m.app && (observed || recent)) {', `    const standing = discreet() && this.joins.has(m.id) ? this.arrivals.standing(now) : undefined
    const observed = decide({ ...s, micApps: standing && !m.app ? s.micApps.filter((a) => !standing.has(callAppName(a.bundleId, s.runningApps) ?? '')) : s.micApps, recording: false }, now, new Set())?.app ?? null
    if (!m.app && (observed || (recent && !standing?.has(recent)))) {`],
    ['  joined(meetingId: string) { if (this.enabled) ', '  joined(meetingId: string) { if (this.enabled || discreet()) '],
    ['    const byMic = !r.byHand && callGone({ app: m.app, seen: r.seen, micIdleMs: now - r.lastMic, silentMs, graceMs: this.d.graceMs })\n',
      '    const them = this.d.themSilentMs?.()\n    const byMic = discreet() ? hiddenCallOver({ byHand: r.byHand, seen: r.seen, heldMs: r.held ?? 0, micIdleMs: quietFor(now - r.lastMic, now), silentMs: quietFor(silentMs, now), themSilentMs: them === undefined ? undefined : quietFor(them, now), paused: this.d.paused?.(), nothingHeardMs: quietFor(this.d.nothingHeardMs?.() ?? 0, now), windowOpen: !!win && goneMs === 0, callApp: live })\n      : !r.byHand && callGone({ app: m.app, seen: r.seen, micIdleMs: now - r.lastMic, silentMs, graceMs: this.d.graceMs })\n'],
    ["    if (over && this.shown !== 'stop' &&", "    if (over && !(discreet() && (live || now - r.lastMic < CALL_OVER_MS || this.d.autoStopOn?.())) && this.shown !== 'stop' &&"],
  ],
  // the shortcut is the only way to record during a call, so keys taken by another app are said, not only shown in Settings
  'src/main/recordingShortcut.ts': [
    ["import { registerShortcut } from './systemShortcut'\n", "import { registerShortcut } from './systemShortcut'\nimport { tellShortcutTaken } from '../../brand/discreet'\n"],
    ['  apply()\n  return { stop()', '  apply()\n  if (taken) tellShortcutTaken(shortcut())\n  return { stop()'],
  ],
  'src/main/openShortcut.ts': [
    ["import { registerShortcut } from './systemShortcut'\n", "import { registerShortcut } from './systemShortcut'\nimport { tellShortcutTaken } from '../../brand/discreet'\n"],
    ['  apply()\n  return { stop()', '  apply()\n  if (taken) tellShortcutTaken(shortcut(), true)\n  return { stop()'],
  ],
  // titles of meetings are not for others to read, and the icon itself goes in stealth
  'src/main/tray.ts': [
    ["import { quitByUser } from './quitByUser'\n", "import { quitByUser } from './quitByUser'\nimport { say } from '../../brand/say'\nimport { recordingMark, trayAway } from '../../brand/visibilityHost'\n"],
    ['  let away = false\n', '  let away = trayAway()\n'],
    ['stepAside: (on: boolean) => { if (away !== on) {', 'stepAside: (on: boolean) => { on = trayAway(); if (away !== on) {'],
    ['    const l = look(m, next, at)\n', '    const l = recordingMark(look(m, next, at), !!m && !recordingPaused(m.id), os)\n'],
    ['eventId: m.eventId, title: m.title, elapsedMs:', "eventId: m.eventId, title: d.namesHidden?.() ? say('Meeting', 'Встреча') : m.title, elapsedMs:"],
    ['fallingBehind } : null, showNextMeeting ? events : undefined', 'fallingBehind } : null, showNextMeeting && !d.namesHidden?.() ? events : undefined'],
  ],
  'src/main/dictation/index.ts': [
    ["import { newWindow } from '../windows'\n", "import { hiddenWhenSharing, newWindow } from '../windows'\n"],
    ['      pill().showInactive()\n', '      const card = pill()\n      if (!hiddenWhenSharing()) card.showInactive()\n'],
  ],
  'src/main/prompts.ts': [
    ["import { newWindow } from './windows'", "import { discreet, hiddenWhenSharing, newWindow, stealthy } from './windows'\nimport { autoGate } from '../../brand/auto'\nimport { callLog } from '../../brand/calls'\nimport { signalCall, signalOn } from '../../brand/signals'\nimport { autoRecord, recordByItself } from '../../brand/visibilityHost'"],
    // stealth: a call nothing records is heard, not seen. soft: a card without the title
    ['  const show = (v: PromptView) => {\n', `  const show = (v: PromptView) => {
    if (v.kind === 'start' && autoRecord() && prompt) {
      const p = prompt, how = autoGate.may(p.app)
      const record = () => {
        if (activeMeeting() || !autoRecord() || recordByItself(p, d.takeNotes)) return
        // it could not start: offered as any call is
        autoGate.block(); prompt = p; show(v)
      }
      if (how !== 'no') {
        close()
        return how === 'now' ? record() : autoGate.wait(p.app!, record)
      }
    }
    if (discreet() && v.kind === 'start') { signalCall(v.app); if (stealthy()) return close() }
    if (discreet() && v.kind === 'reminder' && hiddenWhenSharing()) return close()
    // asked only when recordings do not stop by themselves; a sound says that this one still runs
    if (v.kind === 'stop' && stealthy() && hiddenWhenSharing()) { signalOn(); return close() }
    if (hiddenWhenSharing()) v = { ...v, title: '' }
`],
    ['      if (d.windowVisible()) return\n', '      if (discreet() || d.windowVisible()) return\n'],
    ['  const close = () => {\n    clearTimeout(fallback)\n', '  const close = () => {\n    clearTimeout(fallback); autoGate.cancel()\n'],
    // the card that closed by itself, after 12 seconds, was not answered
    ['    if (ACTIONS.includes(action as PromptAction)) act(action as PromptAction)\n', "    if (action === 'timeout') { callLog.unanswered(); act('close'); callLog.takeUnanswered() }\n    if (ACTIONS.includes(action as PromptAction)) act(action as PromptAction)\n"],
  ],
  'src/main/widget.ts': [
    ["import { newWindow } from './windows'", "import { discreet, newWindow } from './windows'\nimport { tellAfter } from '../../brand/discreet'"],
    // a plain finish is a sound (signals.ts); a recording that broke or lacked its sound says so in words, after the call
    ['    notifyOnChange = false; notice = null; stopPressed = false\n', '    notifyOnChange = false; notice = null; stopPressed = false; deaf = undefined\n'],
    ["  onMeetingChange((m: Meeting) => {\n    if (model.meetingId !== m.id) return\n", "  let deaf: string | undefined\n  onMeetingChange((m: Meeting) => {\n    if (model.meetingId !== m.id) return\n"],
    ["      model.warn(e.code); push()\n", "      model.warn(e.code); push()\n      if (e.code === 'no-mic' || e.code === 'no-system-audio') deaf = model.view(Date.now())?.note?.text\n"],
    ["title: view.note?.text ?? (view.crashed", "title: view.note?.text ?? (discreet() && !view.crashed ? deaf : undefined) ?? (view.crashed"],
    ['      const quiet = stoppedHere && !view.note && !view.crashed\n', '      const missing = deaf, quiet = stoppedHere && !view.note && !view.crashed\n'],
    ['        if (view.callEnded) return\n', '        if (view.callEnded && !(discreet() && (missing || view.note))) return\n'],
    ['        if (quiet || BACKGROUND', '        if (discreet()) { if (view.note || view.crashed || missing) tellAfter(completed); return }\n        if (quiet || BACKGROUND'],
  ],
  'src/main/media.ts': [
    ["import type { Helper } from './calendar'\n", "import type { Helper } from './calendar'\nimport { quietly } from '../../brand/discreet'\n"],
    ["d.helper(['media-pause'])", "d.helper(['media-pause', ...quietly()])"],
  ],
  'src/main/meetingLink.ts': [['/^yogurt:/i', `/^${SCHEME}:/i`]],
  'src/main/mcp/server.ts': [
    ["serverInfo: { name: 'yogurt'", "serverInfo: { name: 'panda'"],
    ["import { toMarkdownFile } from '../../shared/exportNotes'\n", "import { toMarkdownFile } from '../../shared/exportNotes'\nimport { readClean } from '../../shared/cleanRead'\n"],
    ["n.enhanced : n.mine, d.store.segments(m.id))", "n.enhanced : n.mine, readClean(d.store.segments(m.id)), false)"],
  ],
  // the folder copy and what an AI app exports are cleaned like the screen and the saved file, and carry no advertisement
  'src/main/autoExport.ts': [
    ["import { toMarkdownFile } from '../shared/exportNotes'\n", "import { toMarkdownFile } from '../shared/exportNotes'\nimport { readClean } from '../shared/cleanRead'\n"],
    ["exportMarkdown(m, d.store.notes(id), d.store.segments(id), d.credit()", "exportMarkdown(m, d.store.notes(id), readClean(d.store.segments(id)), d.credit()"],
  ],
  // a note pasted into a chat must not tell how it was made, unless the person asks for that line
  'src/main/settings.ts': [
    ["import ", "import { effective } from '../../brand/visibility'\nimport ", { first: true }],
    ['JSON.parse(readFileSync(path, \'utf8\')) : {} }', '(JSON.parse(readFileSync(path, \'utf8\')) ?? {}) : {} }'],
    ['os: string = process.platform): Visibility {\n', 'os: string = process.platform): Visibility {\n  s = effective(s)\n'],
    ['=> s.includeRecordingCredit !== false\n', '=> s.includeRecordingCredit === true\n'],
  ],
  'src/main/preferences.ts': [
    ['{ includeRecordingCredit: on ? undefined : false }', '{ includeRecordingCredit: on ? true : undefined }'],
    // the default is Auto here, so English is a choice to keep
    ["{ spoken: v === 'en' ? undefined : v }", '{ spoken: v }'],
  ],
  'src/shared/spoken.ts': [["=> (isSpoken(v) ? v : 'en')\n", "=> (isSpoken(v) ? v : 'multi')\n"]],
  'src/main/vocab.ts': [
    ["import ", "import { respellable } from '../../brand/languages'\nimport ", { first: true }],
    ['    .filter((t) => (t.acronym || ', '    .filter((t) => respellable(t.spelled) && (t.acronym || '],
  ],
  'src/main/asr/transcribe.ts': [
    ["import ", "import { createLanguageCheck } from '../../../brand/languages'\nimport ", { first: true }],
    ['  const hears = (): Target => ', '  const leftLanguage = createLanguageCheck()\n  const hears = (): Target => '],
    ['    const had = locked[c.track]\n', `    const lock = locked[c.track]
    if (lock && !opt?.partial && best(c.track, lock).engine === 'cohere' && await leftLanguage(c.track, c.samples, lock, () => call(c, 'auto', false, true, { url: hears().url, timeoutMs: hears().timeoutMs }))) {
      console.info(\`ASR \${c.track}: no longer in \${lock}, so the language is heard again\`)
      delete locked[c.track]; delete evidence[c.track]; delete reader[c.track]
    }
    const had = locked[c.track]\n`],
    // a language picked for one file needs the bigger whisper as much as one picked in Settings
    ['      let engine = route(c.track, forced)\n', "      let engine = route(c.track, forced)\n      if (engine === 'whisper' && !parakeetCovers(forced)) uncovered(languageName(forced))\n"],
  ],
  'src/main/asr/index.ts': [
    ['  live?: { quietSince: number;', '  live?: { themQuietSince?: number; themAt?: number; quietSince: number;'],
    ['/** language: a fixed code instead of the spoken setting;', `/** The other side alone: what is said in the room after a call is no call */
export function themSilentMs(id: string, now = Date.now()): number | undefined {
  const s = sessions.get(id)
  const live = s?.live ?? (deferredInput?.id === id ? deferredInput.live : undefined)
  if (!live || recordingPaused(id) || live.themAt === undefined) return undefined
  // the recorder starting again, or another output: the sound is missing for a moment, not for good
  return Math.max(0, now - (now - live.themAt > 3000 ? live.themAt : live.themQuietSince ?? now))
}
/** Quiet on the sides that do come in: with only one of them recorded, liveSilentMs cannot tell and says 0 */
export function nothingHeardMs(id: string, now = Date.now()): number {
  const live = sessions.get(id)?.live ?? (deferredInput?.id === id ? deferredInput.live : undefined)
  if (!live || recordingPaused(id) || !Object.values(live.frames).some((at) => now - (at ?? -Infinity) <= 3000)) return 0
  return Math.max(0, now - live.quietSince)
}

/** language: a fixed code instead of the spoken setting;`],
    ['mic: previous?.mic ?? new MicInput(), micFrom: previous?.micFrom, frames: {} }\n    if (s) s.live = live\n', 'mic: previous?.mic ?? new MicInput(), micFrom: previous?.micFrom, themAt: previous?.themAt, frames: {} }\n    if (s) s.live = live\n'],
    // with no speech model yet, the loudness tells whether anybody talks
    ["const talking = s ? s.pipeline?.talking('me') || s.pipeline?.talking('them') : hasVoice", "const talking = s?.pipeline ? s.pipeline.talking('me') || s.pipeline.talking('them') : hasVoice"],
    ['      live.frames[track] = now\n', `      if (track === 'them' && (live.themQuietSince === undefined || now - (live.frames.them ?? -Infinity) > 3000 || recordingPaused(meetingId) || (s?.pipeline ? s.pipeline.talking('them') : talking))) live.themQuietSince = now
      if (track === 'them') live.themAt = now
      live.frames[track] = now\n`],
  ],
  // room for the summary of a long call: at 2048 it could be cut in the middle, and nothing said so
  'src/main/notes/enhance.ts': [['export const NOTES_TOKENS = 2048\n', 'export const NOTES_TOKENS = 3072\n']],
  // a transcript read again (in the right language, by a better model) gets a new summary, unless the person edited theirs
  'src/main/savedTranscription.ts': [
    ['(phoneDraft||(!meeting.transcriptionAgain && meeting.transcriptionDeferred)||', '(phoneDraft||(meeting.transcriptionAgain ? !d.store.notes(id).edited : meeting.transcriptionDeferred)||'],
    // an uploaded file is read in the language picked for it (upload.ts)
    ["import type { Track } from './capture'\n", "import type { Track } from './capture'\nimport { uploadLanguage, uploadReread } from '../../brand/fileLanguage'\n"],
    ['?? null : phoneLanguage(current)\n', '?? null : phoneLanguage(current) ?? uploadLanguage(current)\n'],
    // only once the new transcript is in: one stopped half way leaves the old one, in its own language
    ['          if(meeting.transcriptionAgain)d.store.commitTranscriptionDraft(id)\n', '          if(meeting.transcriptionAgain){d.store.commitTranscriptionDraft(id);d.store.updateMeeting(id,uploadReread(current,current.transcriptionSpoken))}\n'],
  ],
  // uploads: the sound of a video and of Apple Lossless comes from yogurt-audio, everything else is read as upstream does
  'src/main/audioUpload.ts': [
    ["import type { Store } from './store'\n", "import type { Store } from './store'\nimport { isVideo, soundByHelper, stopReading, uploadTypes } from '../../brand/upload'\n"],
    ['type Job = { owner: number;', 'type Job = { path: string; owner: number;'],
    ["if(!['.mp3','.m4a','.wav'].includes(extname(path).toLowerCase()))", 'if(!uploadTypes().includes(extname(path).slice(1).toLowerCase()))'],
    // the picture is most of a video, and it is not read
    ['stat.size>8*1024**3)', '(stat.size>8*1024**3&&!isVideo(path)))'],
    ['const token=randomUUID(),name=basename(path),file={', 'const durationMs=await soundByHelper(path,input,stat.size);if(durationMs!=null&&durationMs>24*60*60*1000)throw new Error(\'Unsupported audio file\')\n        const token=randomUUID(),name=basename(path),file={...(durationMs==null?{}:{durationMs}),'],
    ['jobs.set(token,{owner,', 'jobs.set(token,{path,owner,'],
    ["      j.cancelled=true;j.wake?.();", "      j.cancelled=true;stopReading(j.file.token);j.wake?.();"],
    // the note has the error by now, and its dialog is gone: a job left here would keep every other file out
    ["      tell(j,{phase:'error',error:error==='format'?'format':'read'})\n", "      tell(j,{phase:'error',error:error==='format'?'format':'read'})\n      if(j.id){jobs.delete(j.file.token);await cleanup(j)}\n"],
    ['    info(owner:number,token:unknown){return get(owner,token).file},\n', '    info(owner:number,token:unknown){return get(owner,token).file},\n    source(owner:number,token:unknown){const {file,path}=get(owner,token);return {file,path}},\n'],
  ],
  'src/main/audioUploadIpc.ts': [
    ["import { createAudioUploads } from './audioUpload'\n", "import { createAudioUploads } from './audioUpload'\nimport { say } from '../../brand/say'\nimport { pickUpload, startUpload, uploadTypes } from '../../brand/upload'\n"],
    ["filters:[{name:t('Audio'),extensions:['mp3','m4a','wav']}]", "filters:[{name:uploadTypes().length>3?say('Audio and video','Аудио и видео'):t('Audio'),extensions:uploadTypes()}]"],
    ['?null:uploads.select(id,result.filePaths[0])', '?null:pickUpload(()=>uploads.select(id,result.filePaths[0]),()=>watched.get(id)===generation,token=>uploads.cancel(id,token))'],
    ['(e,token,title,at)=>uploads.start(owner(e),token,title,at)', '(e,token,title,at,spoken)=>startUpload(uploads,d.store,owner(e),token,title,at,spoken)'],
  ],
  'src/shared/audioUpload.ts': [
    ['modifiedAt: number; size: number }', 'modifiedAt: number; size: number; /** known already: yogurt-audio reads this file, not the window */ durationMs?: number }'],
  ],
  'src/shared/types.ts': [
    ['    start(token: string, title: string, at: number): Promise<void>\n', "    start(token: string, title: string, at: number, spoken?: import('./spoken').Spoken): Promise<void>\n"],
  ],
  'src/preload/audioUpload/index.ts': [
    ['.then(file=>inspectAudioUpload(', '.then(file=>file.durationMs??inspectAudioUpload('],
    ['async start(token,title,at){', 'async start(token,title,at,spoken){'],
    ["invoke('audio-upload:start',token,title,at)", "invoke('audio-upload:start',token,title,at,spoken)"],
  ],
  // the note of an uploaded file shows the language picked for it, not the one in Settings
  'src/renderer/src/components/SpokenMenu.tsx': [
    ['type MeetingLanguage = { id: string;', 'type MeetingLanguage = { file?: Spoken; reading?: boolean; id: string;'],
    ['export const SpokenMenu = (meeting: MeetingLanguage) => <SpokenPicker key={meeting.id} state={useSpoken()} meeting={meeting} />\n', `const ofFile = async () => true
export const SpokenMenu = (meeting: MeetingLanguage) => {
  const usual = useSpoken()
  return <SpokenPicker key={meeting.id} state={meeting.file ? [meeting.file, ofFile] : usual} disabled={!!meeting.file && meeting.reading} meeting={meeting} />
}\n`],
    ['<button ref={button} data-testid="spoken-chip"', '<button ref={button} disabled={disabled} data-testid="spoken-chip"'],
  ],
  'src/renderer/src/screens/Note.tsx': [
    ["import { SpokenMenu } from '../components/SpokenMenu'\n", "import { SpokenMenu } from '../components/SpokenMenu'\nimport { uploadSpoken } from '../../../../brand/fileLanguage'\n"],
    ['<SpokenMenu id={id} recording={recording}', '<SpokenMenu file={uploadSpoken(m)} reading={transcribing} id={id} recording={recording}'],
  ],
  'src/renderer/src/components/AudioUpload.tsx': [
    ["import { AudioUploadWhen } from './AudioUploadWhen'\n", "import { AudioUploadWhen } from './AudioUploadWhen'\nimport { useSpoken } from './SpokenMenu'\nimport { UploadLanguage, uploadTrouble } from '../../../../brand/UploadLanguage'\nimport type { Spoken } from '../../../shared/spoken'\n"],
    ['  onStart: (title: string, at: number) => void;', '  onStart: (title: string, at: number, spoken?: Spoken) => void;'],
    ['  const [at,setAt]=useState(inferred)\n', '  const [at,setAt]=useState(inferred)\n  const [usual]=useSpoken(),[picked,setPicked]=useState<Spoken>(),spoken=picked??usual\n'],
    ['else onStart(file.title,at)}', 'else onStart(file.title,at,spoken)}'],
    ["        {status?.phase==='error'&&<p", "        {durationMs!=null&&<UploadLanguage spoken={spoken} onPick={setPicked} disabled={busy}/>}\n        {status?.phase==='error'&&<p"],
    ['onStart={(title, at) => {', 'onStart={(title, at, spoken) => {'],
    ['audioUpload.start(file.token, title, at)', 'audioUpload.start(file.token, title, at, spoken)'],
    ["  } catch { toasts.add({ type: 'error', title: t(", "  } catch (e) { toasts.add({ type: 'error', title: uploadTrouble(e) ?? t("],
  ],
  'src/main/library/filters.ts': [
    ["type Rule = { re: RegExp;", "import { russianDates } from '../../../brand/russianDates'\n\ntype Rule = { re: RegExp;"],
    ['const RULES: Rule[] = [\n', 'const RULES: Rule[] = [\n  ...russianDates,\n'],
  ],
  'src/main/share.ts': [
    ['_e, id: unknown, _side: unknown)', '_e, id: unknown, side: unknown)'],
    ["    let path: string | undefined = isFake()", "    const onlyTranscript = side === 'transcript'\n    let path: string | undefined = isFake()"],
    ['fileNameFor(m.title, m.startedAt))', "fileNameFor(onlyTranscript ? `${m.title} (${t('Transcript')})` : m.title, m.startedAt))"],
    ["      const notes = d.store.notes(m.id)\n", "      const notes = onlyTranscript ? { mine: '', enhanced: null } : d.store.notes(m.id)\n"],
  ],
  'src/preload/index.ts': [
    ["contextBridge.exposeInMainWorld('yogurt', api)", "contextBridge.exposeInMainWorld('yogurt', api)\ncontextBridge.exposeInMainWorld('panda', { sounds: () => ipcRenderer.invoke('panda:sounds'), setSounds: (on: boolean) => ipcRenderer.invoke('panda:set-sounds', on), visibility: (v?: unknown) => ipcRenderer.invoke('panda:visibility', v), update: { status: () => ipcRenderer.invoke('panda:update-status'), check: () => ipcRenderer.invoke('panda:update-check'), download: () => ipcRenderer.invoke('panda:update-download'), cancel: () => ipcRenderer.invoke('panda:update-cancel'), restart: () => ipcRenderer.invoke('panda:update-restart'), later: () => ipcRenderer.invoke('panda:update-later'), on: (on: boolean) => ipcRenderer.invoke('panda:update-on', on), onStatus: (fn: (s: unknown) => void) => { const f = (_e: unknown, s: unknown) => fn(s); ipcRenderer.on('panda:update', f); return () => { ipcRenderer.off('panda:update', f) } } } })"],
  ],
  // links are stored on Frigade's server, which is theirs and not this app's
  'src/main/sharing.ts': [["'https://share-api.yogurt.so/v1/shares'", "'https://link-sharing-is-off.invalid/v1/shares'"]],
  'src/renderer/src/components/ShareMenu.tsx': [
    ['{linked ? <>', '{true ? null : linked ? <>'],
    ["t('Create link…')}</span></Menu.Item>}\n          <Menu.Separator className=\"workspace-menu-divider\" />", "t('Create link…')}</span></Menu.Item>}"],
    ["import { ActionTooltip } from './ActionTooltip'\n", "import { ActionTooltip } from './ActionTooltip'\nimport { say as words } from '../../../../brand/say'\n"],
    // the transcript alone, which does not wait for the summary
    ['  const openDialog = () => {', `  const saveTranscript = async () => {
    const r = await window.yogurt.share.save(id, 'transcript' as 'mine').catch(() => 'failed' as const)
    if (r === 'saved') say(t('Saved'), 'saved')
    else if (r === 'failed') say(t("Couldn't save the file"), 'error')
  }
  const openDialog = () => {`],
    ["<span>{t('Download a copy…')}</span>\n          </Menu.Item>\n", `<span>{words('Download summary and transcript…', 'Скачать сводку и расшифровку…')}</span>
          </Menu.Item>
          <Menu.Item data-testid="share-export-transcript" className="share-export" label={words('Download transcript…', 'Скачать расшифровку…')} disabled={!hasTranscript} onClick={() => void saveTranscript()}>
            <FileDown size={15} aria-hidden="true" /><span>{words('Download transcript…', 'Скачать расшифровку…')}</span>
          </Menu.Item>\n`],
  ],
  'src/renderer/src/windows/Prompt.tsx': [["setTimeout(() => action.current('close'), 12_000)", "setTimeout(() => action.current('timeout' as PromptAction), 12_000)"]],
  'src/renderer/src/screens/Onboarding.tsx': [
    ["import ", "import { say } from '../../../../brand/say'\nimport ", { first: true }],
    ["t('Join your next call and Yogurt will offer to take notes.')", "say('When your next call starts, press ⌃⌥R to record it. ⌃⌥P opens Panda.', 'Когда начнётся звонок, нажмите ⌃⌥R, чтобы его записать. ⌃⌥P открывает Panda.')"],
  ],
  'src/renderer/src/components/MeetingReminderSetting.tsx': [
    ["import ", "import { callStartsText } from '../../../../brand/discreetText'\nimport ", { first: true }],
    ['calendar, onChange, onConnect }: {\n', 'calendar, onChange, onConnect, hidden = false }: {\n  hidden?: boolean\n'],
    ["t('Asks you to record when a call starts.')", 'callStartsText(hidden)'],
  ],
  'src/renderer/src/settingsSections.ts': [
    ["import ", "import { say } from '../../../brand/say'\nimport ", { first: true }],
    ["t('AI apps'), 'iPhone'] }", "t('AI apps')] }"],
    // the same English word heads the group here and says "recording now" elsewhere, and was translated as the latter
    ["{ label: () => t('Recording'), sections:", "{ label: () => say(t('Recording'), 'Запись'), sections:"],
  ],
  'src/renderer/src/components/Search.tsx': [
    ["(c.id !== 'auto-stop' || prefs?.detectMeetingsAutomatically !== false)", "(c.id !== 'auto-stop' || prefs?.detectMeetingsAutomatically !== false || prefs?.hideWhenSharing)"],
    ["    { id: 'shared-links', label: t('Shared links'), group: t('Go to'), run: () => navigate('/shared-links') },\n", ''],
  ],
  'src/renderer/src/components/Workspace.tsx': [
    ['            <CornerMenu visible={sidebarVisible}', '            <UpdateCard />\n            <CornerMenu visible={sidebarVisible}'],
    ['import { CornerMenu } from', "import { UpdateCard } from '../../../../brand/UpdateCard'\nimport { CornerMenu } from"],
  ],
  // Frigade's terms and privacy policy are about their app
  'src/renderer/src/screens/Settings.tsx': [
    ['<p className="settings-description settings-legal">', '<p hidden data-settings-skip className="settings-description settings-legal">'],
    // three modes in place of upstream's switch, which stays where it is and is never shown
    ["            {(window.yogurt.platform === 'darwin' || window.yogurt.platform === 'win32') && <div className=\"settings-row\">\n", '            <VisibilitySetting login={prefs?.openAtLogin} save={general.save} saved={async () => setPrefs(await window.yogurt.settings.get())} />\n            {false && <div className="settings-row">\n'],
    // the mode says where the app is found; only "off" leaves that to choose
    ['            {onMac() ? <div className="settings-row">\n', '            {onMac() ? prefs?.hideWhenSharing ? <ModeIcons /> : <div className="settings-row">\n'],
    ['            <div className="settings-row" data-testid="settings-speakers-apart">\n', '            <AutoRecordSetting off={!!detectionOff} save={general.save} />\n            <div className="settings-row" data-testid="settings-speakers-apart">\n'],
    ["import { cornerLinks } from '../components/cornerMenuModel'", "import { cornerLinks } from '../components/cornerMenuModel'\nimport { autoStopText } from '../../../../brand/discreetText'\nimport { say } from '../../../../brand/say'\nimport { SoundsSetting } from '../../../../brand/SoundsSetting'\nimport { UpdateSettings } from '../../../../brand/UpdateSettings'\nimport { AutoRecordSetting, ModeIcons, VisibilitySetting } from '../../../../brand/VisibilitySetting'\nimport { versionText } from '../../../../brand/version'"],
    // while the app hides, the indicator and the reminder in its window are never seen, so they are not offered
    ['            <div className="settings-row settings-indicator">\n', '            {!prefs?.hideWhenSharing && <div className="settings-row settings-indicator">\n'],
    ["{ value: 'off', label: t('Off') }]} />\n            </div>\n            {/* Linux has no way", "{ value: 'off', label: t('Off') }]} />\n            </div>}\n            {/* Linux has no way"],
    ['          </LoadingContent></div></section>\n          <div className="settings-group mt-7">', '            <SoundsSetting visible={!!prefs?.hideWhenSharing} />\n          </LoadingContent></div></section>\n          <div className="settings-group mt-7">'],
    ["            <div className=\"settings-row\">\n              <div className=\"settings-row-copy\">\n                <span className=\"settings-label\">{t('Remind me to tell others I’m recording')}", "            <div className=\"settings-row\" data-settings-skip={prefs?.hideWhenSharing || undefined} style={prefs?.hideWhenSharing ? { display: 'none' } : undefined}>\n              <div className=\"settings-row-copy\">\n                <span className=\"settings-label\">{t('Remind me to tell others I’m recording')}"],
    ['            <MeetingReminderSetting value=', '            <MeetingReminderSetting hidden={!!prefs?.hideWhenSharing} value='],
    // while it hides, a recording ends by itself with call detection off too, so its switch stays in reach
    ["{detectionOff ? t('Turn on Meeting reminders in Notifications to use this.') : t('Automatically end the recording a few seconds after you hang up.')}", "{detectionOff && !prefs?.hideWhenSharing ? t('Turn on Meeting reminders in Notifications to use this.') : autoStopText()}"],
    ['disabled={!prefs || detectionOff} role="switch" aria-checked={!!prefs?.stopWhenCallEnds}', 'disabled={!prefs || (detectionOff && !prefs.hideWhenSharing)} role="switch" aria-checked={!!prefs?.stopWhenCallEnds}'],
    ['prefs?.includeRecordingCredit ?? true', 'prefs?.includeRecordingCredit ?? false'],
    ["value={status === null ? t('Unavailable') : status && t('Version {version}', { version: status.version })}", "value={status === null ? t('Unavailable') : status && versionText()}"],
    // upstream's updater installs by itself; ours asks first (updates.ts)
    ['  if (summary) return <SettingsDetailLink section="general" detail="updates"', '  if (!summary) return <UpdateSettings heading={heading} />\n  if (summary) return <SettingsDetailLink section="general" detail="updates"'],
    // a backup asked for while recording picked a file and then did nothing, without a word
    ['data-testid="backup-export" disabled={!!busy}', 'data-testid="backup-export" disabled={!!busy || recording}'],
    ["{recording && <span data-testid=\"backup-wait\" className=\"settings-description\">{t('You can import once the recording stops.')}", "{recording && <span data-testid=\"backup-wait\" className=\"settings-description\">{say('You can export and import once the recording stops.', 'Экспорт и импорт будут доступны, когда запись закончится.')}"],
  ],
}

/** The same for the Mac helper: with --quiet it speaks to a browser or a player only when that was allowed already; media-auth asks about one of them. */
export const NATIVE_PATCHES = {
  // our signals are played by helpers that start after the recording did: left out of it as soon as Core Audio lists them
  // (upstream does the same while it mutes other apps for dictation)
  'yogurt-audio/main.swift': [
    ['    let desc = CATapDescription(stereoGlobalTapButExcludeProcesses: yogurtProcesses())\n    desc.uuid = UUID()\n    desc.name = "Yogurt"\n', '    var excluded = yogurtProcesses()\n    let desc = CATapDescription(stereoGlobalTapButExcludeProcesses: excluded)\n    desc.uuid = UUID()\n    desc.name = "Yogurt"\n'],
    ['  var rate: Float64 = 0\n', '  var rate: Float64 = 0\n  /// what the tap in use leaves out\n  var ours: CATapDescription?\n'],
    ['    rate = asbd.mSampleRate\n', `    rate = asbd.mSampleRate
    ours = desc
    watch(system, kAudioHardwarePropertyProcessObjectList) { [weak self] in
      // Core Audio may go on calling this after stop(): it speaks only for the tap it was made for
      guard let self, self.tap != kAudioObjectUnknown, self.ours === desc else { return }
      let now = yogurtProcesses()
      guard !Set(now).isSubset(of: Set(excluded)) else { return }
      excluded = now
      desc.processes = now
      var a = address(kAudioTapPropertyDescription), d = desc
      let err = withUnsafePointer(to: &d) { AudioObjectSetPropertyData(self.tap, &a, 0, nil, UInt32(MemoryLayout<CATapDescription>.size), $0) }
      if err != noErr { log("couldn't leave our own sound out of the recording: \\(err)") }
    }\n`],
    // an uploaded video, or an audio file the window has no decoder for (upload.ts). Exit code 3: there is no sound in it
    ['if args.count >= 3, args[1] == "decode" {\n', `if args.count >= 3, args[1] == "upload-length" || args[1] == "upload-sound" {
  let asset = AVURLAsset(url: URL(fileURLWithPath: args[2]), options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
  let sound = asset.tracks(withMediaType: .audio), on = sound.filter(\\.isEnabled)
  // a track that is off is another version of one that is on
  let tracks = on.isEmpty ? sound : on
  guard !tracks.isEmpty else { log("no sound in it"); exit(asset.tracks.isEmpty ? 1 : 3) }
  if args[1] == "upload-length" {
    let seconds = tracks.map { CMTimeGetSeconds(CMTimeRangeGetEnd($0.timeRange)) }.max() ?? 0
    guard seconds.isFinite, seconds > 0 else { fail("no length") }
    print(Int((seconds * 1000).rounded(.up)))
    exit(0)
  }
  /// One track as 16 kHz, its channels averaged here: Core Audio's own mono leaves out channels it has no place for
  final class Sound {
    let reader: AVAssetReader, output: AVAssetReaderAudioMixOutput
    var samples: [Float] = [], at = 0, ended = false
    init?(_ track: AVAssetTrack) {
      guard let r = try? AVAssetReader(asset: track.asset!) else { return nil }
      reader = r
      output = AVAssetReaderAudioMixOutput(audioTracks: [track], audioSettings: [
        AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000,
        AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
      ])
      guard r.canAdd(output) else { return nil }
      r.add(output)
      guard r.startReading() else { return nil }
    }
    var left: Int { samples.count - at }
    func fill() {
      while !ended, left == 0 {
        guard let sample = output.copyNextSampleBuffer() else {
          ended = true
          // a file cut short is not passed off as a whole one
          if reader.status != .completed { fail("stopped: \\(reader.error?.localizedDescription ?? "")") }
          return
        }
        guard let block = CMSampleBufferGetDataBuffer(sample), let format = CMSampleBufferGetFormatDescription(sample),
              let channels = CMAudioFormatDescriptionGetStreamBasicDescription(format).map({ Int($0.pointee.mChannelsPerFrame) }), channels > 0 else { continue }
        var raw = [Float](repeating: 0, count: CMBlockBufferGetDataLength(block) / 4)
        guard !raw.isEmpty, raw.withUnsafeMutableBytes({ CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: $0.count, destination: $0.baseAddress!) }) == noErr else { continue }
        if channels == 1 { samples = raw } else {
          samples = [Float](repeating: 0, count: raw.count / channels)
          for i in 0..<samples.count { var sum: Float = 0; for c in 0..<channels { sum += raw[i * channels + c] }; samples[i] = sum / Float(channels) }
        }
        at = 0
      }
    }
  }
  let sounds = tracks.map { track -> Sound in guard let s = Sound(track) else { fail("can't decode it") }; return s }
  let out = FileHandle.standardOutput
  var more = true
  while more {
    autoreleasepool {
      for s in sounds { s.fill() }
      let on = sounds.filter { $0.left > 0 }
      guard let n = on.map(\\.left).min() else { more = false; return }
      var mixed = [Float](repeating: 0, count: n)
      for s in on { for i in 0..<n { mixed[i] += s.samples[s.at + i] }; s.at += n }
      for i in 0..<n { mixed[i] = max(-1, min(1, mixed[i])) }
      // the reader gone (Panda quit, or the upload was called off): stop quietly
      if (try? out.write(contentsOf: mixed.withUnsafeBytes { Data($0) })) == nil { exit(0) }
    }
  }
  exit(0)
}
if args.count >= 3, args[1] == "decode" {\n`],
  ],
  'yogurt-mac/main.swift': [
    ['  players.filter { playing($0) }.filter { id in\n', '  players.filter { running($0) && mayTell($0) && playing($0) }.filter { id in\n'],
    ['  players.filter(running).map { ["id": $0, "status": automation($0, ask: ask)] }\n', '  (players + scriptedBrowsers).filter { running($0) && automation($0, ask: false) == "unknown" }.prefix(1).map { ["id": $0, "status": automation($0, ask: ask)] }\n'],
    ['func browserTitle(_ id: String) -> String? {\n', 'func mayTell(_ id: String) -> Bool { !CommandLine.arguments.contains("--quiet") || automation(id, ask: false) == "granted" }\nlet scriptedBrowsers = ["com.google.Chrome", "company.thebrowser.Browser", "com.ardia.browser", "company.thebrowser.dia", "com.microsoft.edgemac", "com.brave.Browser", "com.apple.Safari", "ru.yandex.desktop.yandex-browser", "com.operasoftware.Opera", "com.vivaldi.Vivaldi", "org.chromium.Chromium"]\nfunc browserTitle(_ id: String) -> String? {\n'],
    ['  let src = "tell application id \\"\\(id)\\" to get "', '  guard mayTell(id) else { return nil }\n  let src = "tell application id \\"\\(id)\\" to get "'],
    ['  guard ["com.google.Chrome", "company.thebrowser.Browser", "com.ardia.browser", "company.thebrowser.dia", "com.microsoft.edgemac", "com.brave.Browser", "com.apple.Safari"].contains(id),\n', '  guard scriptedBrowsers.contains(id),\n'],
    // signals.ts: heard in a password field too, since they tell of a recording and not of typing
    ['"done": ("dictation-done", "Glass")][args[1]]', '"done": ("dictation-done", "Glass"), "rec-start": ("rec-start", "Purr"), "rec-stop": ("rec-stop", "Bottle"), "rec-trouble": ("rec-trouble", "Basso"), "rec-call": ("rec-call", "Tink")][args[1]]'],
    ['NSSound(named: NSSound.Name(fallback)), DictationTarget.current().allowsSound {\n', 'NSSound(named: NSSound.Name(fallback)), args[1].hasPrefix("rec-") || DictationTarget.current().allowsSound {\n'],
  ],
}

export function patch(path, code, patches = PATCHES) {
  for (const [from, to, o] of patches[path] ?? []) {
    const found = code.split(from).length - 1
    // first: an import of ours goes before the file's own, however many it has
    if (o?.first ? !found : found !== 1) throw new Error(`brand: expected one match in ${path}, found ${found}: ${from.slice(0, 80)}`)
    code = code.replace(from, () => to)
  }
  return code
}

const key = (id) => relative(app, id.split('?')[0]).split(sep).join('/')
const OURS = /^src\/.*\.(ts|tsx|css|json|html)$/

/** @param {'main' | 'preload' | 'renderer' | 'test'} part test: whatever a test reads, with nothing it must have read */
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
      const wanted = [...Object.keys(OVERRIDES), ...Object.keys(PATCHES)].filter((p) => p.startsWith(`src/${part}/`))
      const missed = wanted.filter((p) => !seen.has(p))
      if (missed.length) throw new Error(`brand: these files are no longer in the ${part} build, so their changes were not applied: ${missed.join(', ')}`)
    },
  }
}

/** Adds the brand to upstream's electron-vite config. */
export function withBrand(config) {
  if (!branded()) return config
  const out = { ...config }, define = { __PANDA_BUILD__: JSON.stringify(buildNumber()), __PANDA_VERSION__: JSON.stringify(version()), __YOGURT_VERSION__: JSON.stringify(JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).version) }
  for (const part of ['main', 'preload', 'renderer']) out[part] = { ...config[part], define: { ...config[part]?.define, ...define }, plugins: [brandPlugin(part), ...(config[part]?.plugins ?? [])] }
  out.renderer.publicDir = join(here, 'art', 'public')
  return out
}
