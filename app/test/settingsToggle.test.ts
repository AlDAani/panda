import { afterEach, expect, it, vi } from 'vitest'
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { Popover } from '@base-ui/react/popover'
import { Settings } from '../src/renderer/src/screens/Settings'
import { AudioUpload } from '../src/renderer/src/components/AudioUpload'
import { permissionCopy } from '../src/renderer/src/permissionCopy'
import { AutoRecordSetting } from '../src/renderer/src/components/AutoRecordSetting'
import { setLanguage } from '../src/shared/i18n'
import { SettingsToggle } from '../src/renderer/src/components/SettingsToggle'
import { SettingsSelect } from '../src/renderer/src/components/SettingsKit'
import { ShortcutSetting } from '../src/renderer/src/components/ShortcutSetting'
import { RecordingShortcutSetting } from '../src/renderer/src/components/RecordingShortcutSetting'
import { MicShortcutSetting } from '../src/renderer/src/components/MicShortcutSetting'
import { DictationSettings } from '../src/renderer/src/components/DictationSettings'
import { SettingsInfo } from '../src/renderer/src/components/SettingsKit'
import { TurnOn } from '../src/renderer/src/components/TurnOn'
import { DEFAULT_SHORTCUT, DICTATION_SHORTCUTS } from '../src/shared/dictation'

// Exercise the real component handlers with persistent hook state, without a browser.
const hooks = vi.hoisted(() => ({ cells: [] as unknown[], index: 0, effects: undefined as (() => void | (() => void))[] | undefined }))
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  useState: (initial: unknown) => {
    const cells = hooks.cells, i = hooks.index++
    if (!(i in cells)) cells[i] = typeof initial === 'function' ? initial() : initial
    return [cells[i], (value: unknown) => { cells[i] = typeof value === 'function' ? value(cells[i]) : value }]
  },
  useRef: (value: unknown) => {
    const i = hooks.index++
    if (!(i in hooks.cells)) hooks.cells[i] = { current: value }
    return hooks.cells[i]
  },
  useId: () => 'settings-info-test',
  useCallback: (fn: unknown) => fn,
  useEffect: (fn: () => void | (() => void)) => { hooks.effects?.push(fn) }, useLayoutEffect: () => {},
}))
vi.mock('../src/renderer/src/useScrollMemory', () => ({ useScrollMemory: () => ({ current: null }), rememberedScroll: () => 0 }))
vi.mock('../src/renderer/src/components/TrashToast', () => ({ toasts: { close: vi.fn(), add: vi.fn() }, retryToast: vi.fn() }))
import { retryToast, toasts } from '../src/renderer/src/components/TrashToast'

function host<T>(render: () => T, cells: unknown[] = []) {
  return () => {
    const previous = { ...hooks }
    hooks.cells = cells; hooks.index = 0
    try { return render() } finally { Object.assign(hooks, previous) }
  }
}
function elements(node: ReactNode): ReactElement<Record<string, any>>[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement<Record<string, any>>(node)) return []
  return [node, ...elements(node.props.children)]
}

function dictationSettingsHost(cells: unknown[] = [], page: 'main' | 'options' = 'main') {
  const render = host(() => DictationSettings({ page }), cells), pickerCells: unknown[] = []
  return () => {
    const tree = render()
    const picker = elements(tree).find(e => e.type === ShortcutSetting)
    return [tree, picker && host(() => ShortcutSetting(picker.props as Parameters<typeof ShortcutSetting>[0]), pickerCells)()]
  }
}

const deferred = () => {
  let resolve!: () => void, reject!: (error: Error) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
afterEach(() => { setLanguage('en'); hooks.effects = undefined; vi.unstubAllGlobals(); vi.clearAllMocks() })

it('clicking one setting leaves sibling toggles enabled and preserves their saved state', async () => {
  const saved = deferred(), write = vi.fn(() => saved.promise)
  vi.stubGlobal('window', { panda: { os: 'darwin', capabilities: {}, settings: { setOpenAtLogin: write } } })
  const settings = host(() => Settings({ checkUpdates() {}, focus: 'general/app-behavior' }), [{}, 'notDetermined', { openAtLogin: false, theme: 'dark' }])
  const find = (id: string) => elements(settings()).find(e => e.props['data-testid'] === id)!
  const login = host(() => SettingsToggle(find('login-toggle').props as any))
  const theme = () => find('settings-theme')
  const pending = login().props.onClick()
  expect(login().props['aria-checked']).toBe(true)
  expect(login().props.disabled).toBe(true)
  expect(login().props['aria-busy']).toBe(true)
  expect(theme().props.disabled).toBe(false)
  expect(theme().props.value).toBe('dark')
  await login().props.onClick()
  expect(write).toHaveBeenCalledTimes(1)
  saved.reject(new Error('save failed'))
  await pending
  expect(login().props['aria-checked']).toBe(false)
  expect(login().props.disabled).toBe(false)
  expect(theme().props.value).toBe('dark')
  expect(retryToast).toHaveBeenCalledTimes(1)
})

it.each([false, true])('AI app toggles save independently without overwriting siblings (failure: %s)', async fail => {
  const read = deferred(), changes = deferred()
  const initial = { enabled: true, changes: false, clients: [], command: 'sample-command' }
  vi.stubGlobal('window', { panda: { os: 'darwin', capabilities: {}, mcp: {
    set: vi.fn(async () => { await read.promise; return { ...initial, enabled: false } }),
    setChanges: vi.fn(async () => { await changes.promise; return { ...initial, changes: true } }),
  } } })
  const settings = host(() => Settings({ checkUpdates() {}, focus: 'connections/ai-apps' }), [{}, 'notDetermined', {}])
  const component = elements(settings()).find(e => typeof e.type === 'function' && e.type.name === 'AiApps')!
  const appState = [initial]
  const apps = host(() => (component.type as Function)(component.props), appState)
  const find = (id: string) => elements(apps()).find(e => e.props['data-testid'] === id)!
  const readToggle = host(() => SettingsToggle(find('ai-apps-toggle').props as any))
  const changesToggle = host(() => SettingsToggle(find('ai-apps-changes-toggle').props as any))
  const changing = changesToggle().props.onClick()
  expect(changesToggle().props['aria-checked']).toBe(true)
  expect(readToggle().props.disabled).toBe(false)
  expect(readToggle().props['aria-checked']).toBe(true)
  const reading = readToggle().props.onClick()
  changes.resolve(); await changing
  expect(changesToggle().props['aria-checked']).toBe(true)
  if (fail) read.reject(new Error('save failed')); else read.resolve()
  await reading
  expect(readToggle().props['aria-checked']).toBe(fail)
  expect(appState[0].changes).toBe(true)
  expect(retryToast).toHaveBeenCalledTimes(fail ? 1 : 0)
})

it('the Dictation sound switch uses its visible label and saves only the sound preference', async () => {
  const initial = { on: true, playSounds: true, available: true, shortcut: 'F8', canPaste: true }
  const set = vi.fn(async (patch: { playSounds: boolean }) => ({ ...initial, ...patch }))
  vi.stubGlobal('window', { panda: { os: 'darwin', platform: 'darwin', dictation: { set } } })
  const settings = dictationSettingsHost([initial, []], 'options')
  const find = () => elements(settings()).find(e => e.props['data-testid'] === 'dictation-sounds')!
  const toggle = host(() => SettingsToggle(find().props as any))
  expect(find().type).toBe(SettingsToggle)
  const label = elements(settings()).find(e => e.props.id === toggle().props['aria-labelledby'])
  expect(label?.props.children).toBe('Play sounds')
  expect(toggle().props.role).toBe('switch')
  expect(toggle().props['aria-checked']).toBe(true)
  await toggle().props.onClick()
  expect(set).toHaveBeenCalledExactlyOnceWith({ playSounds: false })
  expect(toggle().props['aria-checked']).toBe(false)
})

it('explains the missing permission in the automatic paste row', () => {
  vi.stubGlobal('window', { panda: { os: 'darwin', platform: 'darwin' } })
  const settings = dictationSettingsHost([{ on: true, available: true, canPaste: false, playSounds: true, shortcut: 'F8' }, []], 'options')
  const description = elements(settings()).find(e => e.props.id === 'dictation-paste-description')
  expect(description?.props.children).toBe('Allow Accessibility to paste into other apps.')
  expect(elements(settings()).find(e => e.props['data-testid'] === 'dictation-allow-paste')?.props.disabled).toBe(false)
})

function shortcutHost(kind: 'dictation' | 'mic' | 'recording' | 'open' = 'dictation', platform = 'darwin', shortcut = DEFAULT_SHORTCUT, onboarding = false) {
  const api = { dictation: { pick: vi.fn(), onFnPicked: vi.fn((_listener: (valid: boolean) => void) => vi.fn()), fnSystemAction: vi.fn(async (): Promise<boolean | null> => false), openKeyboardSettings: vi.fn(async () => {}) }, micShortcut: { pick: vi.fn() }, recordingShortcut: { pick: vi.fn() }, openShortcut: { pick: vi.fn() } }
  const openPermission = vi.fn(async (_kind: string) => {})
  vi.stubGlobal('window', { panda: { os: platform, platform, ...api, permissions: { open: openPermission } }, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  let saved = { on: true, canPaste: true, shortcut, taken: false }
  const onChange = vi.fn(async (shortcut: string): Promise<typeof saved> => (saved = { ...saved, shortcut, taken: false }))
  const render = host(() => ShortcutSetting({ kind, s: saved, onChange, onboarding }))
  const nodes = () => elements(render())
  const find = (id: string) => nodes().find(e => e.props['data-testid'] === `${kind}-${id}`)!
  const root = () => nodes().find(e => e.type === Popover.Root)!
  const isRecording = () => root().props.open
  const open = () => root().props.onOpenChange(true, { reason: 'trigger-press' })
  const close = (reason = 'outside-press') => root().props.onOpenChange(false, { reason })
  const event = (patch: object) => ({ key: 'm', code: 'KeyM', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, getModifierState: () => false, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...patch })
  const press = (patch: object = {}) => find('shortcut-recorder')?.props.onKeyDown(event(patch))
  const release = (patch: object = {}) => find('shortcut-recorder')?.props.onKeyUp(event(patch))
  const save = async () => { press({ key: 'Enter', code: 'Enter' }); await Promise.resolve() }
  const clear = async () => { press({ key: 'Backspace', code: 'Backspace' }); await Promise.resolve() }
  const choices = () => find('shortcut-presets').props.items.filter((item: { value: string }) => item.value !== 'custom')
  const select = async (value: string) => {
    if (isRecording()) close('focus-out')
    find('shortcut-presets').props.onOpenChange(true)
    find('shortcut-presets').props.onValueChange(value)
    find('shortcut-presets').props.onOpenChange(false)
    find('shortcut-presets').props.onClosed()
    await Promise.resolve()
  }
  const hint = () => find('shortcut-hint').props.children
  const cue = () => find('recorder-cue')?.props.children
  const keys = () => nodes().find(e => e.props.className === 'settings-shortcut-display')?.props.children.props.value
  return { nodes, find, isRecording, open, close, press, release, save, clear, onChange, choices, select, hint, cue, keys, api, openPermission,
    setSaved: (patch: Partial<typeof saved>) => { saved = { ...saved, ...patch } } }
}

it.each([true, false])('groups just the remaining Fn setup actions below the Mac shortcut (onboarding %s)', async onboarding => {
  const ui = shortcutHost('dictation', 'darwin', DEFAULT_SHORTCUT, onboarding)
  ui.setSaved({ canPaste: false })
  ui.api.dictation.fnSystemAction.mockResolvedValue(true)
  expect(ui.find('fn-info')).toBeUndefined()
  await ui.select('Fn')
  hooks.effects = []
  ui.nodes()
  const cleanups = hooks.effects.map(fn => fn())
  await Promise.resolve()
  const box = ui.find('fn-info')
  expect(elements(box).filter(el => el.props.role === 'link').map(el => el.props.children)).toEqual(['Accessibility', 'Keyboard settings'])
  for (const name of ['shortcut', 'shortcut-presets']) {
    expect(ui.find(name).props['aria-describedby']).toBe(`dictation-shortcut-hint ${box.props.id}`)
  }
  ui.find('accessibility-settings').props.onClick()
  expect(ui.openPermission).toHaveBeenCalledExactlyOnceWith('accessibility')
  ui.setSaved({ canPaste: true })
  expect(ui.find('accessibility-settings')).toBeUndefined()
  const link = ui.find('keyboard-settings')
  expect(link.props).toMatchObject({ role: 'link', children: 'Keyboard settings' })
  link.props.onClick()
  expect(ui.api.dictation.openKeyboardSettings).toHaveBeenCalledExactlyOnceWith()
  expect(ui.onChange).toHaveBeenCalledExactlyOnceWith('Fn')
  await ui.select('RightOption')
  expect(ui.find('fn-info')).toBeUndefined()
  expect(ui.find('shortcut').props['aria-describedby']).toBe('dictation-shortcut-hint')
  for (const cleanup of cleanups) cleanup?.()
})

it.each([true, false, null])('offers Keyboard settings when Fn may still have a system action (%s)', async action => {
  const ui = shortcutHost('dictation', 'darwin', 'Fn')
  ui.api.dictation.fnSystemAction.mockResolvedValue(action)
  hooks.effects = []
  ui.nodes()
  const cleanups = hooks.effects.map(fn => fn())
  await Promise.resolve()
  expect(!!ui.find('keyboard-settings')).toBe(action !== false)
  expect(!!ui.find('fn-info')).toBe(action !== false)
  ui.setSaved({ shortcut: DEFAULT_SHORTCUT })
  expect(ui.find('fn-info')).toBeUndefined()
  expect(ui.find('shortcut').props['aria-describedby']).toBe('dictation-shortcut-hint')
  for (const cleanup of cleanups) cleanup?.()
})

it.each(['dictation', 'mic', 'recording', 'open'] as const)('keeps %s conflict feedback separate from its normal description', kind => {
  const ui = shortcutHost(kind)
  const normal = ui.find('shortcut-hint').props.children
  expect(normal).toBeTypeOf('string')
  expect(normal).not.toContain('This shortcut is already in use.')
  expect(ui.find('shortcut').props['aria-describedby']).toBe(`${kind}-shortcut-hint`)
  expect(ui.find('shortcut').props['aria-errormessage']).toBeUndefined()
  ui.setSaved({ taken: true })
  expect(ui.find('shortcut-hint').props.children).toBe(normal)
  expect(ui.find('shortcut-error').props).toMatchObject({ id: `${kind}-shortcut-error`, role: 'status', 'aria-hidden': false, children: 'This shortcut is already in use. Pick a different one.' })
  expect(ui.find('shortcut-error').props.className).not.toContain('settings-description')
  expect(ui.find('shortcut').props['aria-describedby']).toBe(`${kind}-shortcut-hint`)
  expect(ui.find('shortcut').props['aria-errormessage']).toBe(`${kind}-shortcut-error`)
  ui.open()
  expect(ui.find('shortcut-error').props['aria-hidden']).toBe(true)
  expect(ui.find('shortcut').props['aria-errormessage']).toBeUndefined()
  expect(ui.find('shortcut-recorder').props['aria-describedby']).toBe(`${kind}-recorder-instructions`)
  expect(ui.find('shortcut-recorder').props['aria-errormessage']).toBe(`${kind}-recorder-cue`)
})

it('keeps the short mute description and puts the full guidance in Learn more', () => {
  const ui = shortcutHost('mic')
  expect(ui.find('shortcut-hint').props.children).toBe('Works while recording, from any app.')
  expect(ui.nodes().find(e => e.type === SettingsInfo)?.props.children).toBe('Works while recording, from any app. Choose keys your call app doesn’t use for mute; Panda receives them instead.')
})

it.each(['darwin', 'win32'])('keeps the recommended dictation choices on %s under the chevron', async platform => {
  const ui = shortcutHost('dictation', platform)
  expect(ui.find('shortcut-presets').type).toBe(SettingsSelect)
  expect(ui.choices().map((item: { value: string }) => item.value)).toEqual(DICTATION_SHORTCUTS[platform])
  expect(ui.find('shortcut-presets').props.value).toBe(DEFAULT_SHORTCUT)
  for (const choice of ui.choices()) {
    await ui.select(choice.value)
    expect(ui.onChange).toHaveBeenLastCalledWith(choice.value)
    expect(ui.isRecording()).toBe(false)
  }
})

it.each(['darwin', 'win32'].flatMap(platform => (['dictation', 'mic', 'recording', 'open'] as const).map(kind => [platform, kind] as const)))('records, confirms and clears %s %s in the popover', async (platform, kind) => {
  const ui = shortcutHost(kind, platform, '')
  ui.open()
  ui.press(); ui.release()
  expect(ui.onChange).not.toHaveBeenCalled()
  expect(ui.cue()).toBe(platform === 'darwin' ? 'Add one more modifier, like ⇧ or ⌥.' : 'Add one more modifier, like Shift or Alt.')
  ui.press({ metaKey: platform === 'darwin', ctrlKey: platform === 'win32', shiftKey: true })
  ui.release()
  expect(ui.onChange).not.toHaveBeenCalled()
  expect(ui.isRecording()).toBe(true)
  expect(ui.find('shortcut').props.children).toBe('Add shortcut')
  await ui.save()
  expect(ui.onChange).toHaveBeenCalledExactlyOnceWith('CommandOrControl+Shift+M')
  expect(ui.isRecording()).toBe(false)
  expect(ui.find('shortcut').props['aria-label']).toContain(platform === 'darwin' ? '⌘⇧M' : 'Ctrl+Shift+M')
  ui.open()
  await ui.clear()
  expect(ui.onChange).toHaveBeenLastCalledWith('')
  expect(ui.find('shortcut').props.children).toBe('Add shortcut')
  expect(ui.isRecording()).toBe(false)
})

it('keeps the trigger enabled, focuses the recorder and announces its keys and cues', () => {
  const ui = shortcutHost('recording', 'darwin', '')
  ui.open()
  const popup = ui.find('shortcut-recorder')
  expect(ui.find('shortcut').props).toMatchObject({ disabled: false, 'aria-pressed': true, children: 'Add shortcut' })
  expect(popup.props.initialFocus).toBe(popup.props.ref)
  expect(popup.props['aria-label']).toBe('Start or stop recording')
  expect(popup.props['aria-describedby']).toBe('recording-recorder-instructions recording-recorder-cue')
  expect(ui.find('recorder-cue').props['aria-live']).toBe('polite')
  expect(ui.nodes().find(e => e.props.id === 'recording-recorder-instructions')?.props.children).toBe('Press a shortcut. Esc cancels; Enter saves; Backspace clears.')
  ui.press({ key: 'Meta', code: 'MetaLeft', metaKey: true })
  expect(ui.keys()).toBe('⌘')
  expect(ui.find('shortcut').props.children).toBe('Add shortcut')
  ui.press({ key: 'Escape', code: 'Escape' })
  expect(ui.isRecording()).toBe(false)
  expect(ui.onChange).not.toHaveBeenCalled()
})

it.each(['Escape', 'outside-press', 'focus-out'])('discards the draft on %s and returns focus only when appropriate', action => {
  const ui = shortcutHost('recording'), trigger = { focus: vi.fn() }
  ui.find('shortcut').props.ref.current = trigger
  ui.open()
  const finalFocus = ui.find('shortcut-recorder').props.finalFocus
  ui.press({ metaKey: true, shiftKey: true }); ui.release()
  const stopPropagation = vi.fn()
  if (action === 'Escape') ui.press({ key: 'Escape', code: 'Escape', stopPropagation })
  else ui.close(action)
  expect(ui.isRecording()).toBe(false)
  expect(ui.find('shortcut').props.children.props.value).toBe('⌘⇧ Space')
  expect(ui.onChange).not.toHaveBeenCalled()
  expect(finalFocus()).toBe(action === 'Escape' ? trigger : false)
  if (action === 'Escape') expect(stopPropagation).toHaveBeenCalledOnce()
})

it('Enter confirms a released chord but never a lone modifier', async () => {
  const ui = shortcutHost('recording', 'darwin', '')
  ui.open()
  ui.press({ key: 'Meta', code: 'MetaLeft', metaKey: true })
  ui.release({ key: 'Meta', code: 'MetaLeft' })
  await ui.save()
  expect(ui.onChange).not.toHaveBeenCalled()
  expect(ui.cue()).toBe('Add one more modifier, like ⇧ or ⌥.')
  ui.press({ metaKey: true, shiftKey: true }); ui.release()
  await ui.save()
  expect(ui.onChange).toHaveBeenCalledExactlyOnceWith('CommandOrControl+Shift+M')
  expect(ui.isRecording()).toBe(false)
})

it('leaves Tab navigation and IME key events to their owners', () => {
  const ui = shortcutHost('recording'), preventDefault = vi.fn()
  ui.open()
  ui.press({ key: 'Tab', code: 'Tab', preventDefault })
  expect(preventDefault).not.toHaveBeenCalled()
  const event = { key: 'Escape', nativeEvent: { isComposing: true }, preventDefault }
  ui.press(event); ui.release(event)
  expect(ui.isRecording()).toBe(true)
  expect(preventDefault).not.toHaveBeenCalled()
  expect(ui.onChange).not.toHaveBeenCalled()
  ui.close('focus-out')
  expect(ui.isRecording()).toBe(false)
})

it.each(['Fn', 'RightOption', 'RightCommand'])('confirms the native solo dictation shortcut %s with Enter', async key => {
  const ui = shortcutHost('dictation', 'darwin', '')
  ui.open()
  ui.release({ key: key === 'Fn' ? 'Fn' : key === 'RightOption' ? 'Alt' : 'Meta', code: key === 'Fn' ? 'Fn' : key === 'RightOption' ? 'AltRight' : 'MetaRight' })
  expect(ui.onChange).not.toHaveBeenCalled()
  await ui.save()
  expect(ui.onChange).toHaveBeenCalledExactlyOnceWith(key)
  expect(ui.isRecording()).toBe(false)
})

it('keeps native Fn capture pending until Enter and ignores it after dismissal', async () => {
  const ui = shortcutHost('dictation', 'darwin', '')
  ui.open(); hooks.effects = []; ui.nodes()
  const cleanups = hooks.effects.map(fn => fn())
  const picked = ui.api.dictation.onFnPicked.mock.calls[0][0]
  picked(true)
  expect(ui.keys()).toBe('Fn')
  expect(ui.onChange).not.toHaveBeenCalled()
  await ui.save()
  expect(ui.onChange).toHaveBeenCalledExactlyOnceWith('Fn')
  picked(true)
  expect(ui.isRecording()).toBe(false)
  for (const cleanup of cleanups) cleanup?.()
})

it('keeps save failure feedback when choosing a recommended shortcut', async () => {
  const ui = shortcutHost('dictation')
  ui.onChange.mockRejectedValueOnce(new Error('disk unavailable'))
  await ui.select('Fn')
  expect(toasts.add).toHaveBeenCalledWith({ type: 'error', title: "Couldn’t save your changes" })
  expect(ui.find('shortcut').props.children.props.value).toBe('⌘⇧ Space')
})

it.each(['dictation', 'mic', 'recording', 'open'] as const)('suspends shortcuts during %s capture and resumes registration before saving', async kind => {
  const ui = shortcutHost(kind, 'win32', '')
  ui.open(); hooks.effects = []; ui.nodes()
  const cleanups = hooks.effects.map(fn => fn())
  for (const api of Object.values(ui.api)) expect(api.pick).toHaveBeenCalledExactlyOnceWith(true)
  ui.press({ ctrlKey: true, shiftKey: true }); ui.release()
  await ui.save()
  for (const api of Object.values(ui.api)) {
    expect(api.pick).toHaveBeenLastCalledWith(false)
    expect(api.pick.mock.invocationCallOrder.at(-1)!).toBeLessThan(ui.onChange.mock.invocationCallOrder[0])
  }
  for (const cleanup of cleanups) cleanup?.()
  expect(ui.isRecording()).toBe(false)
  ui.open(); hooks.effects = []; ui.nodes()
  const resumed = hooks.effects.map(fn => fn())
  const blur = vi.mocked(window.addEventListener).mock.calls.find(([type]) => type === 'blur')![1] as () => void
  blur()
  expect(ui.isRecording()).toBe(false)
  for (const cleanup of resumed) cleanup?.()
  for (const api of Object.values(ui.api)) expect(api.pick).toHaveBeenLastCalledWith(false)
})

it.each(['recording', 'open'] as const)('refuses common and reserved keys for %s and explains them in the cue', async kind => {
  const ui = shortcutHost(kind)
  ui.open()
  ui.press({ key: 'c', code: 'KeyC', metaKey: true })
  expect(ui.cue()).toBe('Add one more modifier, like ⇧ or ⌥.')
  ui.release({ code: 'KeyC' })
  ui.press({ key: '4', code: 'Digit4', metaKey: true, shiftKey: true })
  expect(ui.cue()).toBe('That key can’t be used. Try another shortcut.')
  expect(ui.find('shortcut-recorder').props['aria-invalid']).toBe(true)
  ui.release({ code: 'Digit4' }); ui.release({ key: 'Shift', code: 'ShiftLeft', metaKey: true }); ui.release({ key: 'Meta', code: 'MetaLeft' })
  await ui.save()
  expect(ui.cue()).toBe('That key can’t be used. Try another shortcut.')
  expect(ui.onChange).not.toHaveBeenCalled()
})

it.each(['darwin', 'win32', 'linux'])('explains how to add another modifier on %s without saving the invalid chord', async platform => {
  const ui = shortcutHost('recording', platform, '')
  ui.open()
  ui.press({ key: 'c', code: 'KeyC', metaKey: platform === 'darwin', ctrlKey: platform !== 'darwin' })
  ui.release({ key: 'c', code: 'KeyC' })
  await ui.save()
  expect(ui.cue()).toBe(platform === 'darwin' ? 'Add one more modifier, like ⇧ or ⌥.' : 'Add one more modifier, like Shift or Alt.')
  expect(ui.onChange).not.toHaveBeenCalled()
  expect(ui.isRecording()).toBe(true)
  ui.press({ metaKey: platform === 'darwin', ctrlKey: platform !== 'darwin', shiftKey: true })
  ui.release(); await ui.save()
  expect(ui.onChange).toHaveBeenCalledExactlyOnceWith('CommandOrControl+Shift+M')
})

it('keeps a rejected shortcut in the popover, announces the error and lets the person try another', async () => {
  const ui = shortcutHost('recording', 'darwin', '')
  ui.onChange.mockResolvedValueOnce({ on: true, canPaste: true, shortcut: '', taken: true })
  ui.open(); ui.press({ metaKey: true, shiftKey: true }); ui.release()
  await ui.save()
  expect(ui.isRecording()).toBe(true)
  expect(ui.keys()).toBe('⌘⇧M')
  expect(ui.cue()).toBe('This shortcut is already in use. Pick a different one.')
  expect(ui.find('recorder-cue').props['aria-live']).toBe('polite')
  for (const api of Object.values(ui.api)) expect(api.pick).toHaveBeenLastCalledWith(true)
  ui.setSaved({ taken: true })
  expect(ui.hint()).toBe('A keyboard shortcut that works in any app.')
  ui.close()
  expect(ui.hint()).toBe('A keyboard shortcut that works in any app.')
  expect(ui.find('shortcut-error').props).toMatchObject({ 'aria-hidden': false, children: 'This shortcut is already in use. Pick a different one.' })
  ui.open()
  ui.press({ key: 'k', code: 'KeyK', metaKey: true, shiftKey: true }); ui.release({ code: 'KeyK' })
  await ui.save()
  expect(ui.onChange).toHaveBeenLastCalledWith('CommandOrControl+Shift+K')
  expect(ui.isRecording()).toBe(false)
})

it('keeps a failed save editable and ignores duplicate Enter while it is pending', async () => {
  const ui = shortcutHost('recording', 'darwin', '')
  let reject!: (error: Error) => void
  ui.onChange.mockImplementationOnce(() => new Promise((_resolve, no) => { reject = no }))
  ui.open(); ui.press({ metaKey: true, shiftKey: true }); ui.release()
  await ui.save(); await ui.save()
  expect(ui.onChange).toHaveBeenCalledOnce()
  reject(new Error('disk unavailable')); await Promise.resolve()
  expect(ui.cue()).toBe("Couldn’t save your changes")
  expect(ui.isRecording()).toBe(true)
  await ui.save()
  expect(ui.onChange).toHaveBeenCalledTimes(2)
  expect(ui.isRecording()).toBe(false)
})

it.each(['dictation', 'mic', 'recording', 'open'] as const)('off a Mac Ctrl+Alt with a character is refused for %s: it is AltGr, and types', async kind => {
  for (const platform of ['win32', 'darwin']) for (const code of ['KeyE', 'Digit2', 'BracketLeft']) {
    const ui = shortcutHost(kind, platform, '')
    ui.open(); ui.press({ key: 'x', code, ctrlKey: true, altKey: true })
    expect(ui.cue() === 'That key can’t be used. Try another shortcut.').toBe(platform === 'win32')
    await ui.save(); expect(ui.onChange).toHaveBeenCalledTimes(platform === 'win32' ? 0 : 1)
  }
  const ui = shortcutHost(kind, 'win32', '')
  ui.open(); ui.press({ key: 'F9', code: 'F9', ctrlKey: true, altKey: true }); await ui.save(); expect(ui.onChange).toHaveBeenCalledOnce()
})

it('does not let an old save close a newly opened recorder', async () => {
  const ui = shortcutHost('recording', 'darwin', '')
  let resolve!: (result: { on: boolean; canPaste: boolean; shortcut: string; taken: boolean }) => void
  ui.onChange.mockImplementationOnce(() => new Promise(yes => { resolve = yes }))
  ui.open(); ui.press({ metaKey: true, shiftKey: true }); ui.release(); await ui.save()
  ui.close(); ui.open()
  resolve({ on: true, canPaste: true, shortcut: '', taken: false }); await Promise.resolve()
  expect(ui.isRecording()).toBe(true)
})

it('keeps Dictation history available when its shortcut is disabled', () => {
  vi.stubGlobal('window', { panda: { os: 'darwin', platform: 'darwin' } })
  const nodes = elements(dictationSettingsHost([{ on: false, available: true, shortcut: DEFAULT_SHORTCUT }, []])())
  expect(nodes.find(e => e.props['data-testid'] === 'dictation-shortcut')?.props.disabled).toBe(true)
  expect(nodes.some(e => e.props.detail === 'dictation-history')).toBe(false)
  expect(nodes.some(e => e.props['data-testid'] === 'dictation-history')).toBe(true)
  expect(elements(dictationSettingsHost([{ on: false, available: true, shortcut: DEFAULT_SHORTCUT }, []], 'main')()).some(e => e.props['data-testid'] === 'dictation-history')).toBe(true)
  expect(nodes.some(e => e.props.detail === 'dictionary')).toBe(false)
})

it('explains unavailable shortcuts on Linux without a recorder', () => {
  vi.stubGlobal('window', { panda: { os: 'linux', platform: 'linux' } })
  const nodes = elements(dictationSettingsHost([{ available: false }, []])())
  expect(nodes.some(e => e.props['data-testid'] === 'dictation-unavailable')).toBe(true)
  expect(nodes.some(e => e.props['data-testid'] === 'dictation-shortcut')).toBe(false)
  const mic = elements(host(MicShortcutSetting, [{ shortcut: '', taken: false, available: false }])())
  expect(mic.some(e => e.props.children === 'Global shortcuts are not available on Linux.')).toBe(true)
})

it('keeps the Fn instructions out of unrelated shortcut pickers, including while recording keys', () => {
  for (const [kind, platform, shortcut] of [['dictation', 'darwin', 'F8'], ['dictation', 'win32', 'Fn'], ['mic', 'darwin', 'Fn']] as const) {
    const ui = shortcutHost(kind, platform, shortcut)
    ui.setSaved({ canPaste: false })
    ui.open()
    expect(ui.find('fn-info')).toBeUndefined()
    ui.close()
    expect(ui.find('fn-info')).toBeUndefined()
  }
})

it('uses the approved dictation label and keeps the missing-shortcut suffix until a shortcut is set', () => {
  vi.stubGlobal('window', { panda: { os: 'darwin', platform: 'darwin' } })
  for (const shortcut of ['', 'F8']) {
    const settings = dictationSettingsHost([{ on: true, available: true, canPaste: true, shortcut }, []])
    const nodes = elements(settings())
    const toggle = nodes.find(e => e.props['data-testid'] === 'dictation-toggle')!
    expect(toggle.props['aria-label']).toBe('Type with your voice')
    expect(nodes.some(e => e.props.children === toggle.props['aria-label'])).toBe(true)
    expect(nodes.some(e => e.type === SettingsInfo && e.props.children === 'Works wherever you can type, with the shortcut below. Speech is processed on this computer.')).toBe(true)
    expect(nodes.some(e => e.props.children === 'No shortcut set.')).toBe(!shortcut)
  }
})

it('the Recent Copy button requests the complete saved dictation by ID even with capture off', async () => {
  const item = { id: 'long-fixture', text: 'A fictional paragraph.\n'.repeat(260), ms: 120000, at: 1 }
  const copy = vi.fn().mockResolvedValue(true)
  vi.stubGlobal('window', { panda: { os: 'darwin', platform: 'darwin', dictation: { copy } } })
  const settings = dictationSettingsHost([{ on: false, available: true, canPaste: false, shortcut: '' }, [item]], 'main')
  expect(item.text.length).toBeGreaterThan(5_000)
  const button = () => elements(settings()).find(e => e.props['aria-label'] === 'Copy')!
  const originalIcon = button().props.children.type
  vi.useFakeTimers()
  try {
    button().props.onClick()
    await Promise.resolve()
    expect(copy).toHaveBeenCalledExactlyOnceWith(item.id)
    expect(button().props.children.type).not.toBe(originalIcon)
    await vi.runAllTimersAsync()
    expect(button().props.children.type).toBe(originalIcon)
  } finally { vi.useRealTimers() }
})

it.each(['darwin', 'win32'])('saves the two paste toggles independently on %s', async platform => {
  let saved = { on: true, shortcut: DEFAULT_SHORTCUT, pasteAutomatically: true, restoreClipboard: false, available: true, canPaste: true }
  const set = vi.fn(async patch => (saved = { ...saved, ...patch }))
  vi.stubGlobal('window', { panda: { os: platform, platform, dictation: { set } } })
  const render = dictationSettingsHost([saved, []], 'options')
  const nodes = () => elements(render())
  const ui = { nodes, set, find: (id: string) => nodes().find(e => e.props['data-testid'] === id)! }
  for (const [id, label, patch, checked] of [
    ['dictation-restore-clipboard', 'Restore clipboard', { restoreClipboard: true }, false],
    ['dictation-auto-paste', 'Paste automatically', { pasteAutomatically: false }, true],
  ] as const) {
    const toggle = host(() => SettingsToggle(ui.find(id).props as any))
    expect(ui.find(id).type).toBe(SettingsToggle)
    expect(toggle().props).toMatchObject({ role: 'switch', 'aria-checked': checked, disabled: false })
    expect(ui.nodes().find(e => e.props.id === toggle().props['aria-labelledby'])?.props.children).toBe(label)
    expect(ui.nodes().find(e => e.props.id === toggle().props['aria-describedby'])?.props.children).toBeTypeOf('string')
    await toggle().props.onClick()
    expect(ui.set).toHaveBeenLastCalledWith(patch)
    expect(toggle().props['aria-checked']).toBe(!checked)
  }
  expect(ui.find('dictation-restore-clipboard').props).toMatchObject({ disabled: true, 'aria-checked': true })
  expect(ui.find('dictation-allow-paste')).toBeUndefined()
})

it.each([
  [false, true, true], [true, false, true], [true, true, false],
] as const)('disables restore with dictation=%s, auto paste=%s, permission=%s', (on, pasteAutomatically, canPaste) => {
  const initial = { on, pasteAutomatically, canPaste, restoreClipboard: true, available: true, shortcut: 'F8' }
  vi.stubGlobal('window', { panda: { os: 'darwin', platform: 'darwin' } })
  const render = dictationSettingsHost([initial, []], 'options')
  const nodes = elements(render())
  expect(nodes.find(e => e.props['data-testid'] === 'dictation-restore-clipboard')?.props).toMatchObject({ disabled: true, 'aria-checked': true })
  expect(nodes.find(e => e.props['data-testid'] === 'dictation-auto-paste')?.props.disabled).toBe(!on)
  expect(elements(dictationSettingsHost([initial, []], 'main')()).find(e => e.props['data-testid'] === 'dictation-history')).toBeDefined()
})

it('requests Accessibility only through the existing explicit Allow action, then refreshes the row', async () => {
  const initial = { on: true, pasteAutomatically: true, restoreClipboard: false, canPaste: false, available: true, shortcut: 'F8', pasteDeferred: true }
  const pasteExplanation = vi.fn(async () => initial), allowPaste = vi.fn(async () => true)
  const settings = vi.fn(async () => ({ ...initial, canPaste: true }))
  vi.stubGlobal('window', { panda: { os: 'darwin', platform: 'darwin', dictation: { pasteExplanation, allowPaste, settings } } })
  const render = dictationSettingsHost([initial, []], 'options')
  const find = (id: string) => elements(render()).find(e => e.props['data-testid'] === id)
  expect(allowPaste).not.toHaveBeenCalled()
  await find('dictation-allow-paste')!.props.onClick()
  expect(pasteExplanation).toHaveBeenCalledExactlyOnceWith(true)
  expect(allowPaste).toHaveBeenCalledOnce()
  expect(settings).toHaveBeenCalledOnce()
  expect(find('dictation-allow-paste')).toBeUndefined()
  expect(find('dictation-restore-clipboard')?.props.disabled).toBe(false)
})


it('omits the recording shortcut on Linux', () => {
  expect(host(RecordingShortcutSetting, [{ shortcut: '', taken: false, available: false }])()).toBeNull()
})

it.each(['dictation', 'mic', 'recording', 'open'] as const)('uses the same taken-key message for %s', kind => {
  vi.stubGlobal('window', { panda: { os: 'win32', platform: 'win32' } })
  const nodes = elements(host(() => ShortcutSetting({ kind, s: { on: true, shortcut: 'F9', taken: true }, onChange: vi.fn() }))())
  expect(nodes.find(e => e.props['data-testid'] === `${kind}-shortcut-error`)?.props).toMatchObject({ 'aria-hidden': false, children: 'This shortcut is already in use. Pick a different one.' })
})

it('records calls without asking only once switched on, can be switched off again, and not while no call is noticed', async () => {
  const visibility = vi.fn(async (change: object) => ({ mode: 'off', capture: false, autoRecord: false, keys: true, ...change }))
  vi.stubGlobal('window', { panda: { visibility, os: 'darwin', platform: 'darwin' } })
  const save = (write: () => Promise<void>) => write()
  const page = (off: boolean, autoRecord: boolean) => {
    const setting = host(() => AutoRecordSetting({ off, save }), [{ mode: 'off', capture: false, autoRecord, keys: true }])
    return { toggle: () => { const row = elements(setting()).find(e => e.props.id === 'panda-auto-record')!; return (row.type as (p: object) => ReactElement<any>)(row.props) },
      about: () => elements(setting()).find(e => e.props.id === 'panda-auto-record-description')!.props.children }
  }
  const { toggle, about } = page(false, false)
  for (const on of [true, false]) {
    expect(toggle().props).toMatchObject({ role: 'switch', 'aria-checked': !on, disabled: false, 'aria-describedby': 'panda-auto-record-description' })
    await toggle().props.onClick()
    expect(visibility).toHaveBeenLastCalledWith({ autoRecord: on })
    expect(toggle().props['aria-checked']).toBe(on)
  }
  expect(about()).toMatch(/^The recording starts with the call\./)
  const asleep = page(true, true)
  expect(asleep.toggle().props).toMatchObject({ 'aria-checked': true, disabled: true })
  expect(asleep.about()).toBe('Turn on Meeting reminders in Notifications to use this.')
})

it('offers muting other apps on a Mac only, on only with call audio, which only its own button asks for', async () => {
  const initial = { on: true, playSounds: true, available: true, shortcut: 'F8', canPaste: true, muteOthers: true }
  const set = vi.fn(async (patch: object) => ({ ...initial, ...patch }))
  vi.stubGlobal('window', { panda: { os: 'win32', platform: 'win32', dictation: { set } } })
  expect(elements(dictationSettingsHost([initial, []], 'options')()).some(e => e.props['data-testid'] === 'dictation-mute')).toBe(false)
  vi.stubGlobal('window', { panda: { os: 'darwin', platform: 'darwin', dictation: { set } } })
  const settings = dictationSettingsHost([initial, [], undefined, undefined, 'denied'], 'options')
  const find = (id: string) => elements(settings()).find(e => e.props['data-testid'] === id || e.props.id === id)
  // without call audio it stays off and says why; Panda's words come first, the Mac's prompt only from the button
  expect(find('dictation-mute')!.props).toMatchObject({ disabled: true, 'aria-checked': false })
  expect(find('dictation-mute-label')!.props.children).toBe('Mute other audio while dictating')
  expect(find('dictation-mute-description')!.props.children).toBe('Panda needs call audio access to mute other apps. Nothing is recorded.')
  const allow = elements(settings()).find(e => e.type === TurnOn)!
  expect(allow.props).toMatchObject({ kind: 'systemAudio', status: 'denied', label: 'Turn on call audio' })
  allow.props.onOn()
  await vi.waitFor(() => expect(find('dictation-mute')!.props).toMatchObject({ disabled: false, 'aria-checked': true }))
  expect(set).toHaveBeenCalledExactlyOnceWith({ muteOthers: true })
  expect(elements(settings()).some(e => e.type === TurnOn)).toBe(false)
  expect(find('dictation-mute-description')!.props.children).toBe("Other apps stay silent until you stop, so a call can’t distract you or get into your words.")
  const toggle = host(() => SettingsToggle(find('dictation-mute')!.props as any))
  await toggle().props.onClick()
  expect(set).toHaveBeenLastCalledWith({ muteOthers: false })
  expect(toggle().props['aria-checked']).toBe(false)
})

it('shows a custom shortcut after the recommendations and normalizes equivalent defaults', async () => {
  const ui = shortcutHost('dictation', 'darwin', 'Command+Shift+Space')
  expect(ui.find('shortcut-presets').props.value).toBe(DEFAULT_SHORTCUT)
  ui.setSaved({ shortcut: 'F8' })
  const items = ui.find('shortcut-presets').props.items
  expect(items.at(-2)).toMatchObject({ value: 'F8', divider: true })
  expect(items.at(-1)).toMatchObject({ value: 'custom', label: 'Custom shortcut…' })
  await ui.select('custom')
  expect(ui.isRecording()).toBe(true)
  expect(ui.onChange).not.toHaveBeenCalled()
})

it('does not replace a cleared custom shortcut with the dropdown fallback', async () => {
  const ui = shortcutHost('dictation', 'darwin', 'F8')
  ui.open()
  await ui.clear()
  ui.find('shortcut-presets').props.onValueChange('Fn')
  expect(ui.onChange).toHaveBeenCalledExactlyOnceWith('')
  await ui.select('RightOption')
  expect(ui.onChange).toHaveBeenLastCalledWith('RightOption')
})

it('can return from the popover to a recommended shortcut', async () => {
  const ui = shortcutHost('dictation', 'darwin', 'F8')
  ui.open()
  await ui.select('Fn')
  expect(ui.onChange).toHaveBeenCalledExactlyOnceWith('Fn')
  expect(ui.isRecording()).toBe(false)
})

it('names select and switch controls without making row labels activate them', async () => {
  const { SettingsLabel, SettingsDisclosure } = await import('../src/renderer/src/components/SettingsKit')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const change = vi.fn()
  const label = SettingsLabel({ htmlFor: 'appearance', children: 'Appearance', className: 'settings-label settings-row-copy' })
  expect(label.type).toBe('span')
  expect(label.props).toMatchObject({ id: 'appearance-label', 'data-settings-control': 'appearance' })
  expect(label.props).not.toHaveProperty('htmlFor')
  expect(label.props).not.toHaveProperty('onClick')
  expect(renderToStaticMarkup(label)).not.toContain('<label')
  const select = elements(SettingsSelect({ id: 'appearance', value: 'light', items: [{ value: 'light', label: 'Light' }], onValueChange: change }))
    .find(node => node.props.id === 'appearance')!
  expect(select.props['aria-labelledby']).toBe(label.props.id)
  const toggle = host(() => SettingsToggle({ id: 'appearance', role: 'switch', 'aria-checked': false, onClick: change }))
  expect(toggle().props['aria-labelledby']).toBe(label.props.id)
  expect(change).not.toHaveBeenCalled()
  await toggle().props.onClick()
  expect(change).toHaveBeenCalledOnce()
  const navigate = vi.fn(), disclosure = SettingsDisclosure({ onClick: navigate, children: 'Updates' })
  expect(disclosure.type).toBe('button')
  disclosure.props.onClick!({} as any)
  expect(navigate).toHaveBeenCalledOnce()
})


it('opens shared info on click without toggling closed, and dismisses on leave or Escape', () => {
  const draw = host(() => SettingsInfo({ children: 'Details', id: 'info-description' }))
  const root = () => elements(draw()).find(e => 'onOpenChange' in e.props)!
  const trigger = () => elements(draw()).find(e => e.props.className === 'settings-info')!
  expect(trigger().props['aria-describedby']).toBe('info-description')
  expect(trigger().props.closeOnClick).toBe(false)
  trigger().props.onClick(); expect(root().props.open).toBe(true)
  trigger().props.onClick(); expect(root().props.open).toBe(true)
  const cancel = vi.fn()
  root().props.onOpenChange(false, { reason: 'trigger-focus', cancel })
  expect(cancel).toHaveBeenCalledOnce()
  expect(root().props.open).toBe(true)
  trigger().props.onMouseLeave(); expect(root().props.open).toBe(false)
  root().props.onOpenChange(true, { reason: 'trigger-focus' }); expect(root().props.open).toBe(true)
  // Escape is passed on, so the same press closes Settings too.
  const allowPropagation = vi.fn()
  root().props.onOpenChange(false, { reason: 'escape-key', allowPropagation }); expect(root().props.open).toBe(false)
  expect(allowPropagation).toHaveBeenCalledOnce()
  expect(elements(draw()).find(e => e.props.id === 'info-description')?.props.children).toBe('Details')
})

it('General has its own things, the switch for updates and the version, and nothing about where Panda is seen', () => {
  vi.stubGlobal('window', { panda: { os: 'darwin', capabilities: {} } })
  const nodes = elements(host(() => Settings({ checkUpdates() {}, focus: 'general' }), [{}, 'notDetermined', { appVisibility: 'both', showInMenuBar: true, mode: 'off' }])()), named = (name: string) => nodes.filter(e => typeof e.type === 'function' && e.type.name === name).length
  expect(nodes.filter(e => e.type === 'section').map(e => e.props['aria-labelledby'])).toEqual(['settings-personalization-heading', 'settings-startup-heading'])
  expect([named('AutoUpdateSetting'), named('AboutPanda'), named('VisibilitySettings')]).toEqual([1, 1, 0])
  expect(nodes.filter(e => typeof e.type === 'function' && e.type.name === 'SettingsDetailLink').map(e => e.props.detail)).toEqual(['keyboard-shortcuts'])
})

it.each([
  ['import', { ok: true, added: 2, skipped: 1 }, 'Importing…', 'Added 2 meetings.'], ['import', { ok: false, error: 'failed' }, 'Importing…', "Couldn’t import that backup."],
  ['import', { ok: false, error: 'damaged' }, 'Importing…', 'This backup is damaged, so nothing was imported. Try another copy of it.'],
  ['export', { ok: true, meetings: 3 }, 'Exporting…', 'Exported 3 meetings'],
] as const)('the Backup page, opened again while an %s is running, waits for it and says how it ended: %j', async (what, result, wait, said) => {
  let end!: (v: unknown) => void
  const backup = { status: vi.fn(async () => ({ recording: false, busy: what as string | null })), running: vi.fn(() => new Promise(r => { end = r })), export: vi.fn(), import: vi.fn() }
  const get = vi.fn(async () => ({}))
  vi.stubGlobal('window', { panda: { capabilities: {}, backup, settings: { get }, meetings: { onChange: () => () => {} } } })
  const page = elements(host(() => Settings({ checkUpdates() {}, focus: 'general', indexing: true }))()).find(e => typeof e.type === 'function' && e.type.name === 'Backup')!
  const cells: unknown[] = [], render = host(() => (page.type as (p: unknown) => ReactNode)(page.props), cells)
  hooks.effects = []; render(); const effects = hooks.effects; hooks.effects = undefined
  const buttons = () => elements(render()).filter(e => /^backup-(import|export)$/.test(e.props['data-testid'])).map(e => e.props)
  const stop = effects.map(f => f())
  await vi.waitFor(() => expect(backup.running).toHaveBeenCalledOnce())
  expect(buttons().map(b => b.disabled)).toEqual([true, true])
  expect(JSON.stringify(buttons().map(b => b.children))).toContain(wait)
  end({ what, result })
  await vi.waitFor(() => expect(buttons().map(b => b.disabled)).toEqual([false, false]))
  expect(JSON.stringify(elements(render()).find(e => e.props['data-testid'] === 'backup-said')!.props.children)).toContain(said)
  expect(get).toHaveBeenCalledTimes(what === 'import' && result.ok ? 1 : 0)
  expect(backup.import).not.toHaveBeenCalled(); expect(backup.export).not.toHaveBeenCalled()
  stop.forEach(f => f?.())
})

// windowsTexts.test.ts has the texts that are plain functions, visibilitySettings.test.ts those of its page
it.each(['en', 'ru'])('the permissions that have words of their own for Windows speak of no Mac there (%s)', language => {
  vi.stubGlobal('window', { panda: { os: 'win32', platform: 'win32' } }); setLanguage(language)
  const said = () => (['notifications', 'accessibility'] as const).map(k => permissionCopy(k).reason).join(' ')
  expect(said().length).toBeGreaterThan(40)
  expect(said()).not.toMatch(/macOS|\bMac\b|\bDock\b|menu bar|System Settings|[⌘⌥⌃]|строк[аеу] меню/i)
  vi.stubGlobal('window', { panda: { os: 'darwin', platform: 'darwin' } }); if (language === 'en') expect(said()).toContain('macOS')
})

it('an upload that can’t be read says why on Windows, where the window reads the file', async () => {
  for (const [os, error] of [['win32', 'silent'], ['darwin', 'read']]) {
    vi.stubGlobal('window', { panda: { os, platform: os, audioUpload: { inspect: async () => { throw new Error("Error invoking remote method: Error: Audio silent error") }, onStatus: () => () => {} } } })
    vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {} })
    const draw = host(() => AudioUpload({ file: { token: 'a', name: 'a.mp4', title: 'a', modifiedAt: 0, size: 1 }, onClose() {} }))
    hooks.effects = []; draw(); const effects = hooks.effects; hooks.effects = undefined
    for (const effect of effects) effect()
    await vi.waitFor(() => expect(draw().props.status).toEqual({ phase: 'error', error }))
  }
})
