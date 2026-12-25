import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { isValidElement, useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { App } from '../src/renderer/src/App'
import { UpdateDialog } from '../src/renderer/src/components/UpdateDialog'
import { useMovedNotice } from '../src/renderer/src/useMovedNotice'
import { useVisibility } from '../src/renderer/src/useVisibility'
import { Onboarding } from '../src/renderer/src/screens/Onboarding'
import { Settings } from '../src/renderer/src/screens/Settings'
import { toasts } from '../src/renderer/src/components/TrashToast'
import { setLanguage } from '../src/shared/i18n'
import { isAppRoute, settingsDetail } from '../src/shared/routes'
import { sections, settingsGroups } from '../src/renderer/src/settingsSections'
import type { VisibilityState } from '../src/shared/visibility'

vi.mock('react', async original => ({ ...await original<typeof import('react')>(), useState: vi.fn(), useEffect: vi.fn(), useLayoutEffect: vi.fn(), useCallback: (f: unknown) => f, useMemo: (f: () => unknown) => f(), useRef: (v: unknown) => ({ current: v }), useId: () => 'id', useContext: () => undefined }))
/** a component or a hook drawn again and again: its state stays, and an effect runs when what it goes by changed */
function drawn<T>(render: () => T) {
  const cells: unknown[] = [], ran = new Map<number, { deps?: readonly unknown[]; off?: void | (() => void) }>()
  const draw = (): T => {
    let i = 0; type Effect = [at: number, run: () => void | (() => void), deps?: readonly unknown[]]; const effects: Effect[] = []
    vi.mocked(useState).mockImplementation(((first: unknown) => { const at = i++; if (!(at in cells)) cells[at] = typeof first === 'function' ? first() : first; return [cells[at], (v: unknown) => { cells[at] = typeof v === 'function' ? v(cells[at]) : v }] }) as unknown as typeof useState)
    vi.mocked(useEffect).mockImplementation(((f: () => void, deps?: readonly unknown[]) => { effects.push([effects.length, f, deps]) }) as unknown as typeof useEffect)
    const out = render()
    for (const [at, f, deps] of effects) {
      const before = ran.get(at)
      // functions are made anew at every draw here
      if (before && deps && before.deps && deps.every((d, n) => typeof d === 'function' || Object.is(d, before.deps![n]))) continue
      before?.off?.(); ran.set(at, { deps, off: f() })
    }
    return out
  }
  return { draw, end: () => { for (const { off } of ran.values()) off?.() } }
}
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }
const add = vi.spyOn(toasts, 'add'), close = vi.spyOn(toasts, 'close')
beforeEach(() => { vi.clearAllMocks(); add.mockReturnValue('panda-moved'); close.mockImplementation(() => {}) })
afterEach(() => { setLanguage('en'); vi.unstubAllGlobals() })

const state = (more: Partial<VisibilityState> = {}): VisibilityState => ({ mode: 'soft', capture: true, autoRecord: false, sounds: true, keys: true, moved: false, ...more })
function bridge(first: VisibilityState) {
  let push!: (s: VisibilityState) => void
  const shortcuts: Array<() => void> = [], off = vi.fn(), visibility = vi.fn(async (change?: object) => ({ ...first, ...change })), told = vi.fn(async () => {}), go = vi.fn()
  vi.stubGlobal('window', { panda: { os: 'darwin', visibility, visibilityTold: told, onVisibility: (f: typeof push) => { push = f; return off }, nav: { go },
    recordingShortcut: { onSettings: (f: () => void) => { shortcuts.push(f); return off } }, openShortcut: { onSettings: (f: () => void) => { shortcuts.push(f); return off } } } })
  return { visibility, told, go, off, shortcuts, push: (s: Partial<VisibilityState>) => push({ ...first, ...s }) }
}

it('the state follows what is saved: read once, then every change, wherever it was made', async () => {
  const b = bridge(state()), hook = drawn(useVisibility)
  expect(hook.draw().state).toBeUndefined(); await flush()
  expect(hook.draw().state).toMatchObject({ mode: 'soft' }); expect(b.visibility).toHaveBeenCalledOnce()
  b.push({ mode: 'stealth' }); expect(hook.draw().state!.mode).toBe('stealth')
  await hook.draw().change({ mode: 'off' }); expect(b.visibility).toHaveBeenLastCalledWith({ mode: 'off' }); expect(hook.draw().state!.mode).toBe('off')
  // whether a shortcut works is part of it, and they are set on another page
  b.shortcuts[0](); b.shortcuts[1](); expect(b.visibility).toHaveBeenCalledTimes(4)
  hook.end(); expect(b.off).toHaveBeenCalledTimes(3)
})
it('a read that failed is known, and over with the next that works', async () => {
  const b = bridge(state()); b.visibility.mockRejectedValueOnce(new Error('held')); const hook = drawn(useVisibility)
  hook.draw(); await flush(); expect(hook.draw()).toMatchObject({ failed: true, state: undefined })
  hook.draw().read(); await flush(); expect(hook.draw()).toMatchObject({ failed: false, state: { mode: 'soft' } })
})

it.each([['en', "Panda’s icons now stay during calls", 'Open Visibility'], ['ru', 'Значки Panda теперь остаются и во время звонка', 'Открыть «Видимость»']])('says once that the icons now stay (%s), and closing it is what counts as read', async (language, title, button) => {
  setLanguage(language)
  const b = bridge(state({ moved: true })); let shown = false; const hook = drawn(() => useMovedNotice(shown, false))
  hook.draw(); await flush(); hook.draw(); expect(add).not.toHaveBeenCalled()
  shown = true; hook.draw(); hook.draw()
  expect(add).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'panda-moved', type: 'info', timeout: 0, title, data: { testId: 'visibility-moved', actionTestId: 'visibility-moved-open' } }))
  const notice = add.mock.calls[0][0]
  expect(b.told).not.toHaveBeenCalled(); expect(notice.actionProps!.children).toBe(button)
  notice.actionProps!.onClick!({} as never); expect(close).toHaveBeenCalledExactlyOnceWith('panda-moved'); expect(b.go).toHaveBeenCalledExactlyOnceWith('/settings/visibility')
  notice.onClose!(); expect(b.told).toHaveBeenCalledOnce()
})
it('a call takes the notice away unread, and it is back after it', async () => {
  const b = bridge(state({ moved: true })), hook = drawn(() => useMovedNotice(true, false))
  hook.draw(); await flush(); hook.draw(); const first = add.mock.calls[0][0]
  b.push({ moved: false }); hook.draw(); expect(close).toHaveBeenCalledOnce(); first.onClose!(); expect(b.told).not.toHaveBeenCalled()
  b.push({ moved: true }); hook.draw(); expect(add).toHaveBeenCalledTimes(2); add.mock.calls[1][0].onClose!(); expect(b.told).toHaveBeenCalledOnce()
})

it('Visibility says the same itself: opened by any way it closes the notice for good, and keeps it from coming', async () => {
  const b = bridge(state({ moved: true })); let onPage = false; const hook = drawn(() => useMovedNotice(true, onPage))
  hook.draw(); await flush(); hook.draw(); expect(add).toHaveBeenCalledOnce(); expect(b.told).not.toHaveBeenCalled()
  onPage = true; hook.draw(); hook.draw(); expect(close).toHaveBeenCalledExactlyOnceWith('panda-moved')
  // closed by the page and not by hand, it is written down once all the same
  add.mock.calls[0][0].onClose!(); expect(b.told).toHaveBeenCalledOnce()
  b.push({ moved: false }); onPage = false; hook.draw(); expect(add).toHaveBeenCalledOnce()
  // there before it is known whether a call is on
  const c = bridge(state()), early = drawn(() => useMovedNotice(true, true)); early.draw(); await flush(); early.draw(); expect(c.told).not.toHaveBeenCalled()
  c.push({ moved: true }); early.draw(); expect(c.told).toHaveBeenCalledOnce(); expect(add).toHaveBeenCalledOnce()
})

it('a question about updates from outside is taken once, looked into and answered in the dialog, also one from before the window', async () => {
  let asked = true, ask!: () => void
  const check = vi.fn(async () => {}), on = () => () => {}, never = () => new Promise<never>(() => {})
  bridge(state())
  Object.assign(window, { innerWidth: 1100, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} })
  // whatever else the app asks for is never answered, and never tells anything
  const silent = (known: object) => new Proxy(known, { get: (o, k) => (Reflect.get(o, k) ?? (String(k).startsWith('on') ? on : never)) as unknown })
  const { panda } = window, api = (name: string, known = {}) => Object.assign(panda, { [name]: silent(known) })
  let navigate!: (route: string) => void; vi.stubGlobal('document', { querySelector: () => null })
  for (const name of ['conversations', 'sidebar', 'search', 'meetings', 'folders']) api(name)
  api('nav', { onGo: (f: typeof navigate) => { navigate = f; return () => {} } })
  api('setup', { state: async () => ({ phase: 'needs-setup' }) }); api('onboarding', { plan: async () => ({ intro: true, steps: [] }) })
  api('updates', { check, takeAsk: async () => { const was = asked; asked = false; return was }, onAsk: (f: () => void) => { ask = f; return () => {} } })
  vi.useFakeTimers()
  try {
    const app = drawn(App)
    const dialog = () => nodes(app.draw()).find(n => n.type === UpdateDialog)
    const has = () => JSON.stringify(app.draw(), (k, v) => (k === 'type' ? (v === UpdateDialog ? 'UPDATES' : undefined) : k.startsWith('_') ? undefined : v)).includes('UPDATES')
    app.draw(); await flush()
    expect(check).toHaveBeenCalledOnce()
    // the start-up screen first, then the first run, with the answer over it
    expect(has()).toBe(false); await flush(); has(); await vi.runAllTimersAsync(); expect(has()).toBe(true)
    ask(); await flush(); expect(check).toHaveBeenCalledOnce()
    // Each question has a dialog of its own: the one before may be on its way out, and what it still says is about itself
    const first = dialog()!; asked = true; ask(); await flush(); expect(check).toHaveBeenCalledTimes(2)
    const second = dialog()!; expect(second.key).not.toBe(first.key)
    first.props.onClose(); expect(dialog()?.key).toBe(second.key); second.props.onClose(); expect(dialog()).toBeUndefined()
    // Settings would cover it, so they close it, and the next question is on top of them
    asked = true; ask(); await flush(); expect(dialog()).toBeDefined(); navigate('/settings/visibility'); expect(dialog()).toBeUndefined()
    asked = true; ask(); await flush(); expect(dialog()).toBeDefined(); expect(check).toHaveBeenCalledTimes(4)
  } finally { vi.useRealTimers() }
})

const nodes = (node: ReactNode): ReactElement<Record<string, any>>[] => Array.isArray(node) ? node.flatMap(nodes) : isValidElement<Record<string, any>>(node) ? [node, ...nodes(node.props.children)] : []
it('the first run promises the shortcut only while it works', async () => {
  const b = bridge(state({ open: 'Control+Alt+P' }))
  Object.assign(window, { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) })
  const whole = nodes(drawn(() => Onboarding({ state: { phase: 'ready', fraction: 1 } as never, plan: { intro: false, steps: [], finish: true } as never, onDone() {} })).draw())
  const last = whole.find(n => typeof n.type === 'function' && n.type.name === 'Ready')!, page = drawn(() => (last.type as (p: object) => ReactElement<{ text: string }>)(last.props))
  // not known yet: the shortcut every new profile gets
  expect(page.draw().props.text).toContain('⌃⌥P brings it back'); await flush(); expect(page.draw().props.text).toContain('⌃⌥P brings it back')
  b.push({ open: undefined, keys: false }); expect(page.draw().props.text).toBe('When a call starts, Panda offers to record it. Its window hides during calls. You can change this in Settings, Visibility.')
})
it('Settings follow a mode picked elsewhere on every page, and leave a name that is half typed alone', async () => {
  const b = bridge(state()), on = () => () => {}, never = () => new Promise<never>(() => {})
  let saved = { mode: 'soft', myName: 'Dana', hideWhenSharing: true }
  Object.assign(window, { addEventListener() {}, removeEventListener() {} })
  Object.assign(window.panda, { capabilities: {}, settings: { get: async () => saved, onNotchAvailable: on }, permissions: { status: never }, calendar: { list: never, onChange: on } })
  const reminders = () => nodes(page.draw()).find(n => typeof n.type === 'function' && n.type.name === 'MeetingReminderSetting')!.props.mode, name = () => nodes(general.draw()).find(n => n.props['data-testid'] === 'settings-name')!.props
  const page = drawn(() => Settings({ checkUpdates() {}, focus: 'notifications' })), general = drawn(() => Settings({ checkUpdates() {}, focus: 'general' }))
  page.draw(); await flush(); expect(reminders()).toBe('soft')
  // the reminder comes in every mode, and so its switch is there in every mode
  const row = nodes(page.draw()).find(n => n.props.className === 'settings-row' && nodes(n).some(c => c.props['data-testid'] === 'recording-reminder-toggle'))!
  expect(row.props).not.toHaveProperty('data-settings-skip'); expect(row.props).not.toHaveProperty('style')
  saved = { ...saved, mode: 'stealth' }; b.push({ mode: 'stealth' }); await flush(); expect(reminders()).toBe('stealth')
  general.draw(); await flush(); expect(name().value).toBe('Dana'); name().onChange({ target: { value: 'Dan' } })
  b.push({ mode: 'off' }); await flush(); expect(name().value).toBe('Dan')
})

it('Visibility is the second place in Settings, and Updates is none', () => {
  expect(settingsGroups[0].label()).toBe('Panda'); expect(settingsGroups[0].sections.slice(0, 3)).toEqual(['general', 'visibility', 'notifications'])
  expect(isAppRoute('/settings/visibility')).toBe(true); expect(isAppRoute('/settings/general/updates')).toBe(false); expect(settingsDetail('general/updates')).toBeUndefined()
  expect(sections.visibility.label()).toBe('Visibility'); setLanguage('ru'); expect(sections.visibility.label()).toBe('Видимость')
})
