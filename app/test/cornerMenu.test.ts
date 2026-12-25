import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { isValidElement, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Menu } from '@base-ui/react/menu'
import { CornerMenu } from '../src/renderer/src/components/CornerMenu'
import { cornerRows, updateRow } from '../src/renderer/src/components/cornerMenuModel'
import { setLanguage } from '../src/shared/i18n'
import type { PandaUpdate } from '../src/shared/updateRules'

vi.mock('react', async original => ({ ...await original<typeof import('react')>(), useState: vi.fn(), useRef: vi.fn(), useEffect: vi.fn() }))
const known = vi.hoisted(() => ({ update: undefined as PandaUpdate | undefined, mode: 'soft' as string | undefined }))
vi.mock('../src/renderer/src/updateState', () => ({ useUpdate: () => known.update }))
vi.mock('../src/renderer/src/useVisibility', () => ({ useVisibility: () => ({ state: known.mode && { mode: known.mode } }) }))
const go = vi.fn(), shortcuts = vi.fn(), checkUpdates = vi.fn()
let values: unknown[], cursor: number, tree: ReactNode
function nodes(node: ReactNode): ReactElement<Record<string, any>>[] {
  if (Array.isArray(node)) return node.flatMap(nodes)
  if (!isValidElement<Record<string, any>>(node)) return []
  return [node, ...nodes(node.props.children)]
}
function render(visible = true, section = '/settings') {
  cursor = 0
  tree = CornerMenu({ visible, section, go, shortcuts, checkUpdates })
}
const props = (id: string) => nodes(tree).find(n => n.props['data-testid'] === id)?.props
const root = () => nodes(tree).find(n => n.type === Menu.Root)!.props
beforeEach(() => {
  vi.clearAllMocks(); values = []; cursor = 0; known.update = undefined; known.mode = 'soft'
  vi.mocked(useState).mockImplementation(((initial: unknown) => {
    const i = cursor++
    if (!(i in values)) values[i] = typeof initial === 'function' ? initial() : initial
    return [values[i], (v: unknown) => { values[i] = v }]
  }) as typeof useState)
  vi.mocked(useRef).mockImplementation(((initial: unknown) => {
    const i = cursor++
    return values[i] ??= { current: initial }
  }) as typeof useRef)
  vi.stubGlobal('window', { panda: {} })
})
afterEach(() => { setLanguage('en'); vi.unstubAllGlobals() })

it('groups workspace destinations below updates, visibility and help, each with its own shortcut', () => {
  render()
  expect(cornerRows).toEqual(['updates','visibility','shortcuts','divider','trash','settings'])
  const rows = nodes(tree).filter(n => n.type === Menu.Item || n.type === Menu.Separator)
  expect(rows.map(n => n.type === Menu.Separator ? 'divider' : n.props.label)).toEqual(['Check for updates…', 'Visibility', 'Keyboard shortcuts', 'divider', 'Trash', 'Settings'])
  expect(rows.filter(n => n.type === Menu.Item).map(n => n.props['aria-label'])).toEqual(['Check for updates…', 'Visibility: Soft hide', 'Keyboard shortcuts', 'Trash', 'Settings'])
  expect(nodes(tree).filter(n => n.type === 'kbd').map(n => n.props.children)).toEqual(['Soft hide', '⌘/', '⌘3', '⌘,'])
  expect(props('settings-open')!['aria-current']).toBe('page')
  const focus = vi.fn()
  props('corner-menu-button')!.ref.current = { focus }
  for (const [i, item] of ['settings-open', 'corner-shortcuts'].entries()) {
    root().onOpenChange(true); render()
    props(item)!.onClick(); render()
    expect(root().open).toBe(false)
    expect(props('corner-menu')!.finalFocus).toBe(false)
    root().onOpenChangeComplete(true)
    expect(focus).toHaveBeenCalledTimes(i)
    root().onOpenChangeComplete(false)
    root().onOpenChangeComplete(false)
    expect(focus).toHaveBeenCalledTimes(i + 1)
  }
  expect(go).not.toHaveBeenCalled(); expect(shortcuts).toHaveBeenCalledOnce()
  render(true, '/trash')
  props('settings-open')!.onClick()
  root().onOpenChangeComplete(false)
  expect(go.mock.calls).toEqual([['/settings']])
})

it('opens the Trash once after menu focus returns and marks the current page', () => {
  const route = '/trash'
  const item = () => props('corner-trash')!
  const focus = vi.fn()
  render()
  props('corner-menu-button')!.ref.current = { focus }
  root().onOpenChange(true); render()
  expect(item()['aria-current']).toBeUndefined()
  item().onClick(); render()
  expect(root().open).toBe(false)
  expect(props('corner-menu')!.finalFocus).toBe(false)
  expect(go).not.toHaveBeenCalled()
  root().onOpenChangeComplete(false)
  root().onOpenChangeComplete(false)
  expect(focus).toHaveBeenCalledBefore(go)
  expect(go).toHaveBeenCalledExactlyOnceWith(route)
  root().onOpenChange(true); render(true, route)
  expect(item()['aria-current']).toBe('page')
  item().onClick(); render(true, route)
  root().onOpenChangeComplete(false)
  expect(go).toHaveBeenCalledOnce()
})

it.each([['corner-updates', checkUpdates, []], ['corner-visibility', go, ['/settings/visibility']]] as const)('%s goes on once the focus is back on the panda', (id, does, args) => {
  const focus = vi.fn()
  render(true, '')
  props('corner-menu-button')!.ref.current = { focus }
  root().onOpenChange(true); render(true, '')
  expect(props(id)!['aria-haspopup']).toBe('dialog')
  props(id)!.onClick(); render(true, '')
  expect(root().open).toBe(false); expect(does).not.toHaveBeenCalled()
  root().onOpenChangeComplete(false); root().onOpenChangeComplete(false)
  expect(focus).toHaveBeenCalledBefore(does); expect(does).toHaveBeenCalledExactlyOnceWith(...args)
})
it('the first row and the dot say what is up with updates, also after the card was put away', () => {
  const update = (state: PandaUpdate['state'], more: Partial<PandaUpdate> = {}): PandaUpdate => ({ version: '1.1.0', able: true, on: true, state, next: '1.2.0', ...more })
  for (const [s, en, ru, notice] of [
    [undefined, 'Check for updates…', 'Проверить обновления…'], [update('idle', { next: undefined }), 'Check for updates…', 'Проверить обновления…'], [update('latest', { next: undefined }), 'Check for updates…', 'Проверить обновления…'],
    [update('available'), 'Update to Panda 1.2.0…', 'Обновить до Panda 1.2.0…', ['Update available', 'Есть обновление']], [update('available', { later: true }), 'Update to Panda 1.2.0…', 'Обновить до Panda 1.2.0…', ['Update available', 'Есть обновление']],
    [update('downloading'), 'Downloading Panda 1.2.0…', 'Загрузка Panda 1.2.0…'], [update('ready'), 'Restart to update…', 'Перезапустить и обновить…', ['Update ready', 'Обновление готово']],
    [update('ready', { later: true, blocked: 'recording' }), 'Restart to update…', 'Перезапустить и обновить…', ['Update ready', 'Обновление готово']], [update('error', { error: 'download' }), 'Check for updates…', 'Проверить обновления…'],
    // tried, and it did not go in: the dialog is about that now, and so is this
    [update('ready', { blocked: 'place' }), 'Update didn’t install…', 'Обновление не установилось…', ['The update didn’t install', 'Обновление не установилось']],
    [update('available', { able: false }), 'Check for updates…', 'Проверить обновления…'],
  ] as [PandaUpdate | undefined, string, string, string[]?][]) {
    known.update = s; render()
    expect(props('corner-updates')!.label).toBe(en); expect(!!props('corner-notice-dot')).toBe(!!notice); expect(props('corner-menu-button')!['aria-description']).toBe(notice?.[0])
    setLanguage('ru'); expect(updateRow(s)).toEqual({ label: ru, ...(notice ? { notice: notice[1] } : {}) }); setLanguage('en')
  }
})
it('Enter still held from the menu does not open it again', () => {
  render()
  const press = (repeat: boolean, key = 'Enter') => { const e = { key, repeat, preventDefault: vi.fn(), preventBaseUIHandler: vi.fn() }; props('corner-menu-button')!.onKeyDown(e); return [e.preventDefault, e.preventBaseUIHandler].map(f => f.mock.calls.length) }
  expect(press(true)).toEqual([1, 1]); expect(press(true, ' ')).toEqual([1, 1]); expect(press(false)).toEqual([0, 0]); expect(press(true, 'Tab')).toEqual([0, 0])
})
it('names no mode before it is known, nor on Linux, where nothing hides', () => {
  known.mode = undefined; render(); expect(props('corner-visibility')!['aria-label']).toBe('Visibility')
  known.mode = 'soft'; vi.stubGlobal('window', { panda: { os: 'linux' } }); render(); expect(props('corner-visibility')!['aria-label']).toBe('Visibility')
  expect(nodes(tree).filter(n => n.type === 'kbd').map(n => n.props.children)).toEqual(['Ctrl+/', 'Ctrl+3', 'Ctrl+,'])
})

it('closes the menu with its sidebar', () => {
  render(); root().onOpenChange(true); render()
  expect(root().open).toBe(true)
  render(false)
  expect(root().open).toBe(false)
  vi.mocked(useEffect).mock.calls.find(([, deps]) => deps?.[0] === false)![0]()
  render()
  expect(root().open).toBe(false)
})

it('enables pointer highlighting on movement or entry completion', () => {
  render()
  for (const moved of [true, false]) {
    root().onOpenChange(true); render()
    props('corner-menu')!.onPointerMove({ movementX: 0, movementY: 0 }); render()
    expect(root().highlightItemOnHover).toBe(false)
    expect(props('corner-menu')!['data-suppress-hover']).toBe(true)
    if (moved) props('corner-menu')!.onPointerMove({ movementX: 1, movementY: 0 })
    else root().onOpenChangeComplete(true)
    render()
    expect(root().highlightItemOnHover).toBe(true)
    expect(props('corner-menu')!['data-suppress-hover']).toBeUndefined()
    root().onOpenChange(false); render()
  }
})

it('the word Settings opens Settings, and the panda beside it is a menu by its look and its name', () => {
  render(); const word = props('corner-settings')!, panda = props('corner-menu-button')!
  expect(word.children).toBe('Settings'); word.onClick(); expect(go).toHaveBeenCalledExactlyOnceWith('/settings'); expect(root().open).toBe(false)
  expect(panda['aria-label']).toBe('Updates, visibility and more'); expect(nodes(panda.children).map(n => n.props.className)).toContain('corner-more')
})
