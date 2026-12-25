import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

/**
 * index.ts can't be run in a test, and the Windows rules in it are only handed over: each has tests of its own, with the
 * system given to it. That the app does hand them over, and under which name, is read from the source.
 */
const read = (file: string) => readFileSync(join(__dirname, '../src/main', file), 'utf8').replaceAll('\r\n', '\n')
const main = read('index.ts')
/** the whole call that begins with this text, which is there once */
function call(start: string, source = main): string {
  expect(source.split(start), start).toHaveLength(2)
  const from = source.indexOf(start)
  let depth = 0, end = source.indexOf('(', from)
  do { if (source[end] === '(') depth++; if (source[end] === ')') depth--; end++ } while (depth)
  return source.slice(from, end)
}

it('the computer the rules go by is this one, or the one a test names', () => {
  expect(main).toContain('const platform = platformOf(process.platform, process.env)')
})
it('the main window: no taskbar button where the mode has none, and closing goes by an icon that only steps aside', () => {
  expect(call('win = newWindow(')).toContain('...(skipsTaskbar(platform) ? { skipTaskbar: true } : {})')
  expect(main).toMatch(/\n  holdTaskbar\(win, platform\)\n/)
  expect(call('const present = keepMainWindow(')).toContain('closeTo: () => closeAction(process.platform, (menuBar?.shown() ?? true) || trayAway())')
  // the saved choice at the start, and one made in Settings
  expect(main).toMatch(/\n  setDockVisible\(visible\.showInDock, undefined, platform\)\n/)
  expect(call('hookPreferences(')).toMatch(/setDockVisible: \(on\) => \{ settle\(\); setDockVisible\(on, win, platform\) \}/)
  expect(call('hookPreferences(')).toContain('os: platform')
})
it('hiding, the first shortcuts and the music go by the computer', () => {
  expect(call('hookVisibility(')).toContain('os: platform')
  expect(call('  seedDiscreet(')).toBe("  seedDiscreet(join(userDataDir(), 'settings.json'), platform)")
  expect(call('migrateVisibility(join')).toMatch(/, settings, platform\)$/)
  expect(call('createMedia(')).toBe('createMedia({ helper: runHelper, os: platform })')
})
it('an update has the helper that puts it in, and waits for the first look at the mic when it opens Panda again', () => {
  const update = call('hookPandaUpdates('); expect(update).toContain('os: platform'); expect(update).toContain('helper: helperPath')
  const opens = main.slice(main.indexOf("else if (started === 'update'"), main.indexOf('startDetection(() => calendarLinks'))
  expect(opens.split('\n').map((l) => l.trim()).filter(Boolean)).toEqual(["else if (started === 'update' && discreet()) afterFirstLook(() => { if (!win && !hiddenWhenSharing()) createWindow() })",
    'else if (quietStart!.window()) createWindow()', "else if (started === 'login') stayInSight()"])
})
it('opened at login, also while an AI app’s Panda runs, something of it stays in sight', () => {
  const from = main.indexOf('\nfunction stayInSight() {')
  // a copy that is tested hidden puts nothing into the taskbar or the Dock
  expect(main.slice(from, main.indexOf('\n}\n', from)).split('\n').slice(2).map((l) => l.trim())).toEqual(["if (!waitsInTaskbar(platform, visibilityOf(loadSettings(join(userDataDir(), 'settings.json')), platform).showInMenuBar)) return",
    'if (!win) createWindow(true)', 'else if (!win.isVisible() && !BACKGROUND) win.minimize()'])
  expect(main).toContain("quietStart?.startedAgain(why); if (why === 'login') stayInSight()")
  expect(call('const present = keepMainWindow(')).toMatch(/, minimised \}\)$/); expect(main).toMatch(/\n  if \(!minimised\) presentMain\(\)\n\}/)
})
it('calls, the mics, the app’s id and settings that can’t be read go by the computer too', () => {
  // whose programs are looked for in a call; without the id Windows shows no notification, and the sign-in entry has another name
  expect(main).toContain("\nuseCallApps(isFake() ? 'darwin' : process.platform)\n")
  expect(main).toContain("\nif (process.platform === 'win32') app.setAppUserModelId('io.github.aldaani.panda')\n")
  // the hint that opens Windows' privacy page, until the mic is heard or something else keeps it away
  expect(main).toContain("onRecordingEvent((e) => { if (e.t === 'warn' && ['no-mic', 'mic-lost', 'mic-back'].includes(e.code)) micBlocked = e.code === 'no-mic' })")
  // on Windows the recorder lists them
  expect(call('  hookMics(')).toContain("helper: micListHelper(process.platform) === 'system' || isFake() ? runHelper : audioHelper.run,"); expect(main).toContain('\nconst audioHelper = createHelperRunner(audioHelperPath)\n')
  // before anything goes by them or is written over them
  const first = main.indexOf("\n  if (!settingsReadable(join(userDataDir(), 'settings.json'), started)) { app.quit(); return }\n")
  expect(first).toBeGreaterThan(-1); for (const later of ['  seedDiscreet(', '  hookVisibility(', '  hookSignals(', 'beginReminderOnboarding(join']) expect(main.indexOf(later), later).toBeGreaterThan(first)
})
it('a start that can’t go on ends in a question, never in a Panda without a window', () => {
  const start = main.indexOf('\napp.whenReady().then(() => {\n'), end = main.indexOf('\n}).catch((e) => startFailed(e, started, !!win)).finally(() => settingsPatient(false))\n')
  expect(start).toBeGreaterThan(-1); expect(end).toBeGreaterThan(start)
  // patient before the first look at the settings, and nothing in between is put off to where nobody would hear of it
  const body = main.slice(start, end); expect(body.split('\n')[3]).toBe('  settingsPatient(true)'); expect(main.split('settingsPatient(')).toHaveLength(3)
  expect(body).toContain("\n  const store = openLibrary(database, started, join(userDataDir(), 'settings.json'))\n  if (!store) { app.quit(); return }\n")
  expect(main).not.toMatch(/\bopenStore\(/)
})
it('the icons, the menus, the links and the notes engine go by the computer', () => {
  // by the clock Windows needs an icon with colours of its own, and its windows theirs
  expect(call('createTray(')).toMatch(/\n    os: platform,\n/); expect(call('  hookAppIcon(')).toBe('  hookAppIcon({ show: !BACKGROUND, os: process.platform })')
  expect(call('registersLinks(')).toContain('platform: process.platform,'); expect(call('installAppMenu(')).toMatch(/^installAppMenu\(\(\) => win, showMain, process\.platform, /)
  expect(call('backendOrder(')).toBe('backendOrder(process.platform, process.env, saved.notesGpuBackend)')
})
it('no rule is told of a computer that it may not be', () => {
  // compared with, a system may be named; handed over, only that of test mode's helper, which speaks as a Mac's
  const named = main.split('\n').filter((line) => /'(darwin|win32|linux)'/.test(line.replace(/[=!]== '(darwin|win32|linux)'/g, '')))
  expect(named).toEqual(["useCallApps(isFake() ? 'darwin' : process.platform)"])
})
it('AI apps get the copy of panda-mcp in the profile', () => {
  const mcp = read('mcp/index.ts')
  expect(mcp).toContain('const dest = helperCopyPath(process.platform, profile)'); expect(mcp).toContain('installHelper(mcpHelperPath(), dest)')
  expect(mcp).toContain('const copy = copyHelper(d.profile)'); expect(mcp).toContain('command: copy ?? mcpHelperPath()')
})

it('the menus lead to the modes and to the updates, and the windows hear of both', () => {
  const tray = call('createTray(')
  expect(tray).toContain("mode: currentMode, setMode, visibilitySettings: () => goTo('/settings/visibility'), openKeys, updates: openUpdates,")
  expect(call('installAppMenu(')).toMatch(/, openSettings, openUpdates\)$/)
  expect(call('hookPreferences(')).toContain('visibilityChanged: sendVisibility,')
  expect(call('  hookNotices(')).toBe("  hookNotices(userDataDir(), to => { if (to === 'updates') openUpdates(); else goTo(to) })")
  // whether a restart has to wait changes with a call and with a recording
  // and what goes by the mode hears of another one too: with windows kept out of shares by hand, the guard stays as it is
  expect(call('const shareGuard = createShareGuard(')).toContain('changed: () => { applyVisibility(); modeSeen() }')
  expect(main).toContain('\nconst modeSeen = () => { updateWidgetVisibility(); updateNews(); void phoneConnection?.look() }\n'); expect(call('hookVisibility(')).toContain('switched: modeSeen, stay: stayInSight, unsaved: tellUnsavedMode, saved: modeSaved,')
  expect(main).toContain('\n  onMeetingStart(updateNews); onMeetingStop(updateNews)\n')
})
it('updates asked for outside the window reach one that is still being made: it takes the question once it is ready', () => {
  const from = main.indexOf('\nfunction openUpdates() {'), body = main.slice(from, main.indexOf('\n}\n', from)).split('\n').slice(2).map((l) => l.trim())
  // noted before the window is made, or it could be ready before there is anything to take
  expect(body).toEqual(['pendingUpdates = true', 'showMain()', "win?.webContents.send('panda:update-ask')"])
  expect(main).toContain("ipcMain.handle('panda:update-take-ask', () => { const pending = pendingUpdates; pendingUpdates = false; return pending })")
})
