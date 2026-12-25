import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createElement, isValidElement, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { VisibilitySettings } from '../src/renderer/src/components/VisibilitySettings'
import { ReadError } from '../src/renderer/src/components/InlineError'
import { SettingsRadios } from '../src/renderer/src/components/SettingsKit'
import { setLanguage } from '../src/shared/i18n'
import type { Mode, VisibilityState } from '../src/shared/visibility'

const real = await vi.importActual<typeof import('react')>('react')
vi.mock('react', async original => ({ ...await original<typeof import('react')>(), useState: vi.fn(), useRef: vi.fn(), useLayoutEffect: vi.fn() }))
vi.mock('../src/renderer/src/components/TrashToast', () => ({ retryToast: vi.fn(), toasts: { close: vi.fn() } }))
const seen = vi.hoisted(() => ({ state: undefined as unknown, failed: false, read: vi.fn(), change: vi.fn() }))
vi.mock('../src/renderer/src/useVisibility', () => ({ useVisibility: () => seen }))
import { retryToast, toasts } from '../src/renderer/src/components/TrashToast'

type Prefs = NonNullable<Parameters<typeof VisibilitySettings>[0]['prefs']>
const KEYS = { darwin: { open: 'Control+Alt+P', record: 'Control+Alt+R' }, win32: { open: 'Control+Alt+F11', record: 'Control+Alt+F10' } }
const go = vi.fn(), patch = vi.fn(), reread = vi.fn(async () => {})
const settings = { setAppVisibility: vi.fn(async () => {}), setShowNextMeeting: vi.fn(async () => {}), setOpenAtLogin: vi.fn(async () => {}), setRecordingIndicator: vi.fn(async () => {}), setShowInMenuBar: vi.fn(async () => {}) }
/** what the main process tells of a mode changed elsewhere, and who still listens */
const listening = new Set<(s: { mode: Mode }) => void>(), onVisibility = (fn: (s: { mode: Mode }) => void) => { listening.add(fn); return () => { listening.delete(fn) } }
const general = { save: vi.fn(async (write: () => Promise<void>) => { await write() }), busy: () => false }
let os = 'darwin', prefs: Partial<Prefs> | undefined
const set = (mode: Mode, state: Partial<VisibilityState> = {}, more: Partial<Prefs> = {}) => {
  seen.state = { mode, capture: mode !== 'off', autoRecord: false, sounds: true, keys: true, moved: false, ...KEYS[os === 'win32' ? 'win32' : 'darwin'], ...state }
  prefs = { appVisibility: 'both', showInMenuBar: true, showNextMeeting: true, openAtLogin: true, recordingIndicator: 'pill', notchAvailable: false, ...more }
}
const on = (system: string) => { os = system; vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), panda: { os, platform: os, capabilities: {}, nav: { go }, settings, onVisibility } }) }
beforeEach(() => { vi.clearAllMocks(); Object.assign(seen, { failed: false }); on('darwin'); set('soft') })
afterEach(() => { setLanguage('en'); vi.unstubAllGlobals() })

const props = () => ({ prefs: prefs as Prefs | undefined, general, patch, reread })
/** the page as text: its headings, then each line's name with the answer or the kind of control beside it */
function lines() {
  vi.mocked(useState).mockImplementation(real.useState as typeof useState); vi.mocked(useRef).mockImplementation(real.useRef as typeof useRef)
  const html = renderToStaticMarkup(createElement(VisibilitySettings, props()))
  const rows = html.slice(html.lastIndexOf('settings-section-heading')).split(/<div class="settings-row(?: [\w-]+)?">/).slice(1)
  return rows.map(row => [row.match(/class="settings-label[^>]*>([^<]*)</)![1],
    row.match(/class="settings-row-status">([^<]*)</)?.[1] ?? (row.includes('role="switch"') ? 'switch' : row.includes('class="settings-choices"') ? 'pictures' : row.includes('class="settings-select"') ? 'select' : 'nothing')])
}
/** the page with working handlers */
const cells: unknown[] = []
function page() {
  let i = 0
  const cell = (first: unknown) => { const at = i++; if (!(at in cells)) cells[at] = first; return at }
  vi.mocked(useState).mockImplementation(((first: unknown) => { const at = cell(first); return [cells[at], (v: unknown) => { cells[at] = v }] }) as typeof useState)
  vi.mocked(useRef).mockImplementation(((first: unknown) => cells[cell({ current: first })]) as typeof useRef)
  const all = (node: ReactNode): ReactElement<Record<string, any>>[] => Array.isArray(node) ? node.flatMap(all) : !isValidElement<Record<string, any>>(node) ? []
    : typeof node.type === 'function' && ['Row', 'Switch'].includes(node.type.name) ? all((node.type as (p: unknown) => ReactNode)(node.props)) : [node, ...all(node.props.children)]
  const nodes = all(VisibilitySettings(props()))
  return { nodes, find: (id: string) => nodes.find(n => n.props['data-testid'] === id), radios: () => nodes.find(n => n.type === SettingsRadios)! }
}
beforeEach(() => { cells.length = 0 })

const FOUR = ['Show Panda in', 'Show the next meeting', 'Keep windows out of screenshots and screen sharing', 'Recording sounds', 'Recording indicator']
it.each([
  ['darwin', 'off', ['select', 'switch', 'switch', 'Only when Panda hides', 'pictures']],
  ['darwin', 'soft', ['select', 'switch', 'switch', 'switch', 'Dot in the menu bar']],
  ['darwin', 'stealth', ['Menu bar, until a call or recording', 'switch', 'switch', 'switch', 'Sounds only']],
  ['win32', 'off', ['select', 'switch', 'switch', 'Only when Panda hides', 'pictures']],
  ['win32', 'soft', ['select', 'switch', 'switch', 'switch', 'Red dot on the icon']],
  ['win32', 'stealth', ['Notification area, until a call or recording', 'switch', 'switch', 'switch', 'Sounds only']],
] as [string, Mode, string[]][])('every line is there on %s in %s, with its control or its answer', (system, mode, right) => {
  on(system); set(mode)
  expect(lines()).toEqual(FOUR.map((name, i) => [name, right[i]]))
})
it('without the icon the next meeting says what it needs, and with the sounds off nothing indicates a recording in Full stealth', () => {
  for (const [system, needs] of [['darwin', 'Needs the menu bar icon'], ['win32', 'Needs the notification area icon']]) for (const appVisibility of ['both', 'menu-bar', 'dock', 'none'] as const) {
    if (system === 'win32' && appVisibility === 'none') continue
    on(system); set('off', {}, { appVisibility }); expect(lines()[1][1], `${system} ${appVisibility}`).toBe(['both', 'menu-bar'].includes(appVisibility) ? 'switch' : needs)
  }
  // hiding, the icon stays whatever was chosen
  on('darwin'); set('soft', {}, { appVisibility: 'dock' }); expect(lines()[1][1]).toBe('switch')
  set('stealth', { sounds: false }); expect(lines()[4][1]).toBe('None')
})
it('in Full stealth the place of the icon is the true one: it goes during calls, unless a shortcut does not work', () => {
  for (const [system, away, stays] of [['darwin', 'Menu bar, until a call or recording', 'Menu bar only'], ['win32', 'Notification area, until a call or recording', 'Notification area only']]) {
    on(system); set('stealth'); expect(lines()[0][1]).toBe(away); set('stealth', { keys: false, open: undefined }); expect(lines()[0][1]).toBe(stays)
  }
})
it('Linux hides nothing: no modes, and the lines it had before', () => {
  on('linux'); set('soft')
  expect(page().nodes.some(n => n.type === SettingsRadios)).toBe(false)
  expect(lines()).toEqual([['Show Panda in the tray', 'switch'], ['Show the next meeting', 'switch'], ['Recording indicator', 'pictures']])
  set('soft', {}, { showInMenuBar: false }); expect(lines().map(l => l[0])).toEqual(['Show Panda in the tray', 'Recording indicator'])
})

it('three modes, least to most hidden, under a heading that search and a screen reader know them by', () => {
  const { nodes, radios } = page()
  expect(radios().props).toMatchObject({ id: 'panda-visibility', value: 'soft' })
  expect(radios().props.items.map((i: { value: string; label: string }) => [i.value, i.label])).toEqual([['off', "Don’t hide"], ['soft', 'Soft hide'], ['stealth', 'Full stealth']])
  const heading = nodes.find(n => n.props.id === 'panda-visibility-label')!
  expect(heading.props).toMatchObject({ 'aria-label': 'Hide Panda during calls and recordings', 'data-settings-control': 'panda-visibility' })
  const html = renderToStaticMarkup(createElement(SettingsRadios as unknown as (p: object) => ReactElement, radios().props))
  expect(html).toContain('<fieldset id="panda-visibility" data-testid="panda-visibility" aria-labelledby="panda-visibility-label" class="settings-modes" data-settings-skip="true">')
  const inputs = html.match(/<input [^>]*>/g)!, value = (tag: string, name: string) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1]
  expect(inputs.map(i => [value(i, 'type'), value(i, 'id'), value(i, 'checked') === '', value(i, 'aria-labelledby'), value(i, 'aria-describedby')]))
    .toEqual(['off', 'soft', 'stealth'].map(m => ['radio', `panda-visibility-${m}`, m === 'soft', `panda-visibility-${m}-name`, `panda-visibility-${m}-text`]))
  // one group, so that the arrow keys go from one to the next
  expect(new Set(inputs.map(i => value(i, 'name'))).size).toBe(1)
})
it('nothing looks chosen before the mode is known, and a failed read is offered again', () => {
  seen.state = undefined; expect(page().radios().props.value).toBeUndefined()
  seen.failed = true; const failed = VisibilitySettings(props()) as ReactElement<{ retry(): void }>
  expect(failed.type).toBe(ReadError); failed.props.retry(); expect(seen.read).toHaveBeenCalledOnce()
  // what is known stays on the page
  set('soft'); expect(page().radios().props.value).toBe('soft')
})

it('a mode shows at once, also a second one picked while the first is being saved, and the last answer settles it', async () => {
  const answers: Array<() => void> = []
  seen.change.mockImplementation(({ mode }: { mode: Mode }) => new Promise<void>(done => answers.push(() => { set(mode); done() })))
  page().radios().props.onValueChange('soft'); page().radios().props.onValueChange('stealth')
  expect(seen.change.mock.calls).toEqual([[{ mode: 'soft' }], [{ mode: 'stealth' }]])
  expect(page().radios().props.value).toBe('stealth')
  answers[0](); await Promise.resolve(); await Promise.resolve(); expect(page().radios().props.value).toBe('stealth')
  answers[1](); await Promise.resolve(); await Promise.resolve(); expect(cells[0]).toBeUndefined(); expect(page().radios().props.value).toBe('stealth')
  // and from then on it follows a change made elsewhere
  set('off'); expect(page().radios().props.value).toBe('off')
  expect(general.save).not.toHaveBeenCalled()
})
it('a mode that was not saved goes back to what is, and can be tried again', async () => {
  seen.change.mockRejectedValueOnce(new Error('disk')).mockResolvedValue(undefined)
  page().radios().props.onValueChange('stealth')
  await vi.waitFor(() => expect(retryToast).toHaveBeenCalledOnce())
  expect(vi.mocked(retryToast).mock.calls[0].slice(0, 3)).toEqual(['panda-visibility-error', "Couldn’t save your changes", 'panda-visibility-retry'])
  expect(seen.read).toHaveBeenCalledOnce(); expect(page().radios().props.value).toBe('soft')
  // tried again or another one picked: what was said about the first is over
  vi.mocked(toasts.close).mockClear(); await vi.mocked(retryToast).mock.calls[0][3](); expect(seen.change).toHaveBeenLastCalledWith({ mode: 'stealth' }); expect(toasts.close).toHaveBeenCalledExactlyOnceWith('panda-visibility-error')
  page().radios().props.onValueChange('off'); expect(toasts.close).toHaveBeenCalledTimes(2); expect(retryToast).toHaveBeenCalledOnce()
})
it('and it is over as well once another mode is picked in the icon’s menu, whether or not the page is still there', async () => {
  seen.change.mockRejectedValue(new Error('disk')); set('soft')
  for (let i = 0; i < 2; i++) { vi.mocked(retryToast).mockClear(); page().radios().props.onValueChange('stealth'); await vi.waitFor(() => expect(retryToast).toHaveBeenCalledOnce()) }
  // one listener for the one notice; news of something else, or of the mode that is still on, leaves it
  expect(listening.size).toBe(1); vi.mocked(toasts.close).mockClear()
  const tell = (mode: Mode) => { for (const fn of [...listening]) fn({ mode }) }
  tell('soft'); expect(toasts.close).not.toHaveBeenCalled()
  tell('off'); expect(toasts.close).toHaveBeenCalledExactlyOnceWith('panda-visibility-error'); expect(listening.size).toBe(0)
})
it('another mode picked in the icon’s menu takes a control away, and the keyboard goes to the mode when it was there', () => {
  vi.useFakeTimers(); const radio = { focus: vi.fn() }, body = {}, at = { activeElement: body as unknown }
  vi.stubGlobal('document', { get activeElement() { return at.activeElement }, body, querySelector: (selector: string) => selector === '#panda-visibility input:checked' ? radio : null })
  const turn = (mode: Mode) => { vi.mocked(useLayoutEffect).mockClear(); set(mode); page(); return vi.mocked(useLayoutEffect).mock.calls[0][0]() }
  turn('stealth'); expect(radio.focus).not.toHaveBeenCalled(); at.activeElement = {}; turn('soft'); vi.advanceTimersByTime(100); at.activeElement = body; turn('stealth'); expect(radio.focus).toHaveBeenCalledOnce()
  // an open list hands the focus to its button a moment later, which is gone; where the focus is still somewhere, it stays there
  vi.advanceTimersByTime(100); expect(radio.focus).toHaveBeenCalledTimes(2)
  at.activeElement = {}; turn('soft'); turn('stealth'); vi.advanceTimersByTime(100); expect(radio.focus).toHaveBeenCalledTimes(2); vi.useRealTimers()
})
it('a failure that comes in after another mode was picked says nothing: its button would bring the first one back', async () => {
  const answers: Array<{ done(): void; fail(): void }> = []
  seen.change.mockImplementation(() => new Promise<void>((done, fail) => answers.push({ done, fail: () => fail(new Error('disk')) })))
  page().radios().props.onValueChange('stealth'); page().radios().props.onValueChange('off')
  answers[0].fail(); answers[1].done(); await vi.waitFor(() => expect(seen.read).toHaveBeenCalledOnce()); await Promise.resolve(); expect(retryToast).not.toHaveBeenCalled()
})

it('Full stealth names the keys that are the only way back, or says that one does not work and where to set it', () => {
  for (const [system, text] of [['darwin', '⌃⌥P opens Panda, ⌃⌥R starts and stops a recording.'], ['win32', 'Ctrl+Alt+F11 opens Panda, Ctrl+Alt+F10 starts and stops a recording.']]) {
    on(system); set('stealth'); expect(page().find('visibility-keys')!.props).toMatchObject({ role: 'status', children: text }); expect(page().find('visibility-set-shortcuts')).toBeUndefined()
  }
  on('darwin'); set('stealth', { keys: false, open: undefined })
  expect(page().find('visibility-keys')!.props.children).toBe("A shortcut doesn’t work, so the menu bar icon stays during calls.")
  page().find('visibility-set-shortcuts')!.props.onClick(); expect(go).toHaveBeenCalledExactlyOnceWith('/settings/general/keyboard-shortcuts')
  // the icon stays in the other modes anyway
  for (const mode of ['soft', 'off'] as const) { set(mode, { keys: false }, { openAtLogin: false }); expect(page().find('visibility-keys')).toBeUndefined(); expect(page().find('visibility-login')).toBeUndefined() }
})
it('Full stealth without a start at login says what that misses; its button turns it on and hands the focus to the mode', async () => {
  set('stealth'); expect(page().find('visibility-login')).toBeUndefined()
  const focus = vi.fn(); vi.stubGlobal('document', { querySelector: (s: string) => (s === '#panda-visibility input:checked' ? { focus } : null) })
  set('stealth', {}, { openAtLogin: false }); expect(page().find('visibility-login')!.props.children).toBe("Panda doesn’t open at login, so after a restart it misses calls.")
  page().find('visibility-open-at-login')!.props.onClick()
  await vi.waitFor(() => expect(patch).toHaveBeenCalledExactlyOnceWith({ openAtLogin: true }))
  expect(settings.setOpenAtLogin).toHaveBeenCalledExactlyOnceWith(true)
  // the line, and its button with it, goes only after that
  expect(focus).toHaveBeenCalledBefore(patch)
})

it('where Panda is shown: four places on a Mac, three on Windows, and the first two where the icon has to stay', async () => {
  const items = () => page().find('settings-visibility')!.props.items.map((i: { value: string; label: string }) => [i.value, i.label])
  set('off'); expect(items()).toEqual([['both', 'Menu bar and Dock'], ['menu-bar', 'Menu bar only'], ['dock', 'Dock only'], ['none', 'Neither']])
  set('soft'); expect(items().map((i: string[]) => i[0])).toEqual(['both', 'menu-bar'])
  on('win32'); set('off'); expect(items()).toEqual([['both', 'Taskbar and notification area'], ['menu-bar', 'Notification area only'], ['dock', 'Taskbar only']])
  set('soft'); expect(items().map((i: string[]) => i[0])).toEqual(['both', 'menu-bar'])
  page().find('settings-visibility')!.props.onValueChange('menu-bar'); await vi.waitFor(() => expect(reread).toHaveBeenCalledOnce())
  expect(settings.setAppVisibility).toHaveBeenCalledExactlyOnceWith('menu-bar')
  // saved like every other choice on the page, so that a failure is told
  expect(general.save).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 'settings-visibility-retry')
})
it('a place that was not saved is no longer offered again once another mode is on, from the icon’s menu too', async () => {
  const pick = (value: string) => page().find('settings-visibility')!.props.onValueChange(value), tell = (mode: Mode) => { for (const hear of [...listening]) hear({ mode }) }
  // as useSettingSave does it: told of in a toast, and not thrown
  general.save.mockImplementationOnce(async write => { await write().catch(() => {}) })
  set('off'); settings.setAppVisibility.mockRejectedValueOnce(new Error('disk')); pick('dock'); await vi.waitFor(() => expect(settings.setAppVisibility).toHaveBeenCalledOnce()); expect(listening.size).toBe(1)
  // the same mode told of again says nothing about it
  vi.mocked(toasts.close).mockClear(); tell('off'); expect(toasts.close).not.toHaveBeenCalled()
  tell('soft'); expect(toasts.close).toHaveBeenCalledExactlyOnceWith('settings-visibility-retry-error'); expect(listening.size).toBe(0)
  // saved, nothing is left to listen for
  pick('both'); await vi.waitFor(() => expect(reread).toHaveBeenCalledOnce()); await vi.waitFor(() => expect(listening.size).toBe(0))
})
it('in Russian the label and its choices make one sentence', () => {
  setLanguage('ru')
  const said = () => [page().nodes.find(n => n.props.htmlFor === 'settings-visibility')!.props.children, ...page().find('settings-visibility')!.props.items.map((i: { label: string }) => i.label)]
  set('off'); expect(said()).toEqual(['Показывать Panda', 'В строке меню и в Dock', 'Только в строке меню', 'Только в Dock', 'Нигде'])
  on('win32'); set('off'); expect(said()).toEqual(['Показывать Panda', 'В панели задач и у часов', 'Только у часов', 'Только в панели задач'])
  set('stealth'); expect(lines()[0]).toEqual(['Показывать Panda', 'У часов, пока нет звонка и записи']); on('darwin'); set('stealth'); expect(lines()[0]).toEqual(['Показывать Panda', 'В строке меню, пока нет звонка и записи'])
})
it('says how to get back to Panda and quit only when it is shown nowhere', () => {
  const info = () => page().nodes.find(n => n.props.id === 'settings-visibility-description')?.props.children
  set('off'); expect(info()).toBeUndefined(); expect(page().find('settings-visibility')!.props['aria-describedby']).toBeUndefined()
  set('off', {}, { appVisibility: 'none' }); expect(info()).toBe('To bring Panda back, open it from Spotlight or Applications, or use the Open Panda shortcut in Keyboard shortcuts. To quit, press ⌘Q in its window.')
  expect(page().find('settings-visibility')!.props['aria-describedby']).toBe('settings-visibility-description')
  set('stealth'); expect(info()).toBe('Full stealth decides this. Your own choice comes back in the other modes.')
  // Windows may put the icon out of sight by itself, in every mode
  on('win32'); for (const mode of ['off', 'soft', 'stealth'] as const) { set(mode); expect(info()).toContain('under the arrow by the clock'); expect(info().includes('The taskbar button is there')).toBe(mode !== 'stealth') }
})

it.each(['darwin', 'win32', 'linux'])('the next meeting names its place on %s, and that its title hides where Panda does', async system => {
  const place = { darwin: 'Beside the Panda icon in the menu bar.', win32: 'In the tooltip of the Panda icon in the notification area.', linux: 'In the tooltip of the Panda icon in the tray.' }[system]
  on(system)
  for (const mode of ['off', 'soft', 'stealth'] as const) {
    set(mode); expect(page().nodes.find(n => n.props.id === 'settings-next-meeting-description')!.props.children).toBe(place + (mode === 'off' || system === 'linux' ? '' : ' During calls its title is hidden.'))
  }
  for (const showNextMeeting of [true, false]) {
    set('off', {}, { showNextMeeting })
    const toggle = page().find('settings-next-meeting')!
    expect(toggle.props).toMatchObject({ id: 'settings-next-meeting', role: 'switch', 'aria-checked': showNextMeeting, 'aria-describedby': 'settings-next-meeting-description' })
    await toggle.props.onClick(); expect(settings.setShowNextMeeting).toHaveBeenLastCalledWith(!showNextMeeting); expect(patch).toHaveBeenLastCalledWith({ showNextMeeting: !showNextMeeting })
  }
})
it.each([['panda-capture-toggle', 'capture'], ['recording-sounds-toggle', 'sounds']] as const)('%s says what is saved and turns only that round', async (id, key) => {
  for (const was of [true, false]) {
    seen.change.mockResolvedValue(undefined); set('soft', { [key]: was }); expect(page().find(id)!.props).toMatchObject({ role: 'switch', 'aria-checked': was })
    await page().find(id)!.props.onClick(); expect(seen.change).toHaveBeenLastCalledWith({ [key]: !was })
  }
  // one of them turns by itself with the mode, and says so
  if (key === 'capture') expect(page().nodes.find(n => n.props.id === 'panda-capture-description')!.props.children).toContain('Until you change it yourself, it goes with the mode')
})
it('explains the sounds by name: the warning and the call play in Full stealth anyway, on Windows they are in the recording, and whoever shares sound comes last', () => {
  const info = () => page().nodes.find(n => n.props.id === 'recording-sounds-description')!.props.children as string
  for (const [system, inIt] of [['darwin', false], ['win32', true]] as const) for (const mode of ['off', 'soft', 'stealth'] as const) {
    on(system); set(mode)
    expect(info()).toMatch(/^A rising sound: recording started\..* If you share your computer’s sound, others hear them\.$/); expect(info().includes('nothing is recording. The warning and the call sound play even when this is off.')).toBe(mode === 'stealth'); expect(info().includes('The sounds are in the recording too.')).toBe(inIt)
  }
})

it.each([
  ['darwin', true, 'pill', 'both'], ['darwin', true, 'notch', 'dock'], ['darwin', false, 'notch', 'both'], ['darwin', false, 'pill', 'both'], ['darwin', false, 'pill', 'dock'],
  ['darwin', false, 'off', 'dock'], ['darwin', false, 'off', 'both'], ['darwin', false, 'off', 'menu-bar'], ['darwin', false, 'off', 'none'], ['darwin', true, 'notch', 'none'],
  ['win32', false, 'pill', 'both'], ['win32', false, 'off', 'dock'], ['linux', false, 'off', 'both'], ['linux', false, 'pill', 'dock'],
] as const)('offers the supported recording indicators on %s (notch %s, setting %s, shown in %s)', async (system, notchAvailable, recordingIndicator, appVisibility) => {
  on(system); set('off', {}, { notchAvailable, recordingIndicator, appVisibility })
  const pictures = page().find('recording-indicator')!, options = pictures.props.items
  expect(options.map((o: { value: string }) => o.value)).toEqual(notchAvailable ? ['pill', 'notch', 'off'] : ['pill', 'off'])
  expect(pictures.props.value).toBe(recordingIndicator === 'notch' && !notchAvailable ? 'pill' : recordingIndicator)
  expect(options.at(-1).disabled).not.toBe(true); expect(pictures.props.disabled).toBe(false)
  const info = page().nodes.find(n => n.props.id === pictures.props['aria-describedby'])!.props.children
  expect(info.startsWith('Appears only when you’re recording and Panda is in the background.')).toBe(true)
  expect(info.includes('The Notch option uses your MacBook’s built-in screen.')).toBe(system === 'darwin' && (notchAvailable || recordingIndicator === 'notch'))
  pictures.props.onValueChange('off'); await vi.waitFor(() => expect(reread).toHaveBeenCalledOnce()); expect(settings.setRecordingIndicator).toHaveBeenCalledExactlyOnceWith('off')
})

it.each(['en', 'ru'])('speaks of no Mac on Windows (%s)', language => {
  setLanguage(language); on('win32')
  for (const mode of ['off', 'soft', 'stealth'] as const) for (const keys of [true, false]) for (const appVisibility of ['both', 'dock'] as const) {
    set(mode, { keys, ...(keys ? {} : { open: undefined }) }, { appVisibility, openAtLogin: false }); lines()
    const html = renderToStaticMarkup(createElement(VisibilitySettings, props())).replace(/ (?:data-settings-keywords|value)="[^"]*"/g, '')
    expect(html).not.toMatch(/macOS|\bMac\b|\bDock\b|menu bar|System Settings|Spotlight|[⌘⌥⌃]|строк[аеу] меню|Программы/i)
  }
  on('darwin'); set('stealth'); lines(); expect(renderToStaticMarkup(createElement(VisibilitySettings, props()))).toContain('macOS')
})
