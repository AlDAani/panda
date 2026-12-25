import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { Menu } from '@base-ui/react/menu'
import { ShareMenu } from '../src/renderer/src/components/ShareMenu'
import { Check, CircleAlert } from '../src/renderer/src/components/Icons'
import { retryToast, toasts } from '../src/renderer/src/components/TrashToast'
import { flushOpenNotes } from '../src/renderer/src/noteAutosave'
import { setLanguage } from '../src/shared/i18n'

const hooks = vi.hoisted(() => ({ values: [] as unknown[], refs: [] as { current: unknown }[], state: 0, ref: 0, effect: 0,
  effects: [] as { deps?: unknown[]; run: () => void | (() => void); cleanup?: () => void; pending: boolean }[] }))
vi.mock('react', async original => ({ ...await original<typeof import('react')>(),
  useState: (initial: unknown) => {
    const i = hooks.state++
    if (!(i in hooks.values)) hooks.values[i] = typeof initial === 'function' ? initial() : initial
    return [hooks.values[i], (next: unknown) => { hooks.values[i] = typeof next === 'function' ? next(hooks.values[i]) : next }]
  },
  useRef: (initial: unknown) => hooks.refs[hooks.ref++] ?? (hooks.refs[hooks.ref - 1] = { current: initial }),
  useCallback: (fn: unknown) => fn,
  useEffect: (run: () => void | (() => void), deps?: unknown[]) => {
    const i = hooks.effect++, prev = hooks.effects[i]
    hooks.effects[i] = { run, deps, cleanup: prev?.cleanup, pending: !prev || !deps || deps.some((dep, n) => dep !== prev.deps?.[n]) }
  },
}))
vi.mock('../src/renderer/src/components/TrashToast', () => ({ toasts: { add: vi.fn(), close: vi.fn() }, retryToast: vi.fn() }))
vi.mock('../src/renderer/src/noteAutosave', () => ({ flushOpenNotes: vi.fn() }))

const copy = vi.fn(), save = vi.fn(), beforeUse = vi.fn()
let props: Parameters<typeof ShareMenu>[0]
let tree: ReactNode
function draw() {
  hooks.state = 0; hooks.ref = 0; hooks.effect = 0
  tree = ShareMenu(props)
  for (const effect of hooks.effects) if (effect.pending) {
    effect.cleanup?.(); effect.cleanup = effect.run() || undefined; effect.pending = false
  }
  return tree
}
const settle = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); draw() }
type Element = ReactElement<Record<string, any>>
const elements = (node: ReactNode): Element[] => Array.isArray(node) ? node.flatMap(elements) : isValidElement<Record<string, any>>(node) ? [node, ...elements(node.props.children)] : []
const find = (id: string) => elements(tree).find(el => el.props['data-testid'] === id)!
const root = () => elements(tree).find(el => el.type === Menu.Root)!.props
const rows = () => elements(find('share-menu')).filter(el => el.type === Menu.Item)
const open = async () => { draw(); await settle(); if (!root().open) root().onOpenChange(true); draw(); await settle() }
const choose = async (id: string) => { find(id).props.onClick(); root().onOpenChange(false); draw(); root().onOpenChangeComplete(false); await settle() }
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(1000); vi.clearAllMocks()
  hooks.values = []; hooks.refs = []; hooks.effects = []
  props = { id: 'note', shown: 'enhanced', status: 'done', hasEnhanced: true, hasNotes: true, hasTranscript: true, beforeUse }
  beforeUse.mockResolvedValue(true); copy.mockResolvedValue('copied'); save.mockResolvedValue('saved')
  vi.mocked(flushOpenNotes).mockResolvedValue(true)
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), panda: { platform: 'darwin', notes: { get: vi.fn(async () => ({ status: 'done', enhanced: 'Saved summary' })) }, share: { copy, save } } })
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), activeElement: null })
})
afterEach(() => { hooks.effects.forEach(effect => effect.cleanup?.()); setLanguage('en'); vi.useRealTimers(); vi.unstubAllGlobals() })

it('puts copy and export in one Share menu', async () => {
  await open()
  expect(find('share-export-menu')).toBeUndefined()
  expect(find('share-button').props).toMatchObject({ 'aria-haspopup': 'menu', 'aria-expanded': true })
  expect(rows().map(row => row.props['data-testid'])).toEqual(['share-copy-summary', 'share-copy-notes', 'share-copy-transcript', 'share-export', 'share-export-transcript'])
  expect(beforeUse).not.toHaveBeenCalled()
})

it.each(['waiting', 'writing'] as const)('keeps My notes and the transcript available while copying or exporting the summary waits during %s', async status => {
  props = { ...props, status }; await open()
  for (const id of ['share-copy-summary', 'share-export']) {
    expect(find(id).props).toMatchObject({ disabled: true, 'aria-description': 'Summarizing…' })
  }
  expect(find('share-copy-notes').props.disabled).toBe(false)
  expect(find('share-copy-transcript').props.disabled).toBe(false)
  expect(find('share-export-transcript').props.disabled).toBe(false)
  expect(copy).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled()
  props = { ...props, shown: 'mine' }; draw()
  expect(find('share-export').props.disabled).toBe(true)
})

it('disables the choices that have nothing to copy', async () => {
  props = { ...props, hasEnhanced: false, hasNotes: false, hasTranscript: false }; await open()
  for (const id of ['share-copy-summary', 'share-copy-notes', 'share-copy-transcript', 'share-export-transcript']) {
    expect(find(id).props.disabled).toBe(true)
    expect(find(id).props['aria-description']).toBeUndefined()
    expect(elements(find(id)).some(el => el.type === 'small')).toBe(false)
  }
})

it('preserves copy targets, the save guard, transcript copying and the copy shortcut', async () => {
  await open(); await choose('share-copy-summary')
  expect(copy).toHaveBeenLastCalledWith('note', 'notes', 'enhanced')
  await open(); await choose('share-copy-notes')
  expect(copy).toHaveBeenLastCalledWith('note', 'notes', 'mine')
  beforeUse.mockClear()
  await open(); await choose('share-copy-transcript')
  expect(copy).toHaveBeenLastCalledWith('note', 'transcript', 'enhanced')
  expect(beforeUse).not.toHaveBeenCalled()
  const key = vi.mocked(window.addEventListener).mock.calls.filter(([name]) => name === 'keydown').at(-1)![1] as (e: unknown) => void
  key({ key: 'C', shiftKey: true, metaKey: true, ctrlKey: false, altKey: false, repeat: false, preventDefault() {} }); await settle()
  expect(copy).toHaveBeenLastCalledWith('note', 'notes', 'enhanced')
  expect(beforeUse).toHaveBeenCalledOnce()
})

it('downloads the transcript alone, says so, and says when it could not', async () => {
  await open(); await choose('share-export-transcript')
  expect(save).toHaveBeenCalledExactlyOnceWith('note', 'transcript')
  // the notes are not in it, so nothing of theirs has to be saved first
  expect(beforeUse).not.toHaveBeenCalled()
  const said = () => elements(tree).filter(el => el.props.role === 'status').map(el => el.props.children)
  expect(said()).toEqual(['Saved'])
  save.mockResolvedValue('failed')
  await open(); await choose('share-export-transcript')
  expect(said()).toEqual(["Couldn’t save the file"])
})

it.each([
  ['a Mac', 'darwin', { metaKey: true, ctrlKey: false }, 'ç'],
  ['Windows', 'win32', { metaKey: false, ctrlKey: true }, 'c'],
] as const)('copies the transcript from the keyboard on %s, whichever tab is showing, and says so', async (_, os, mods, typed) => {
  Object.assign(window.panda, { os })
  props = { ...props, shown: 'mine' }
  draw(); await settle()
  beforeUse.mockClear()
  const key = vi.mocked(window.addEventListener).mock.calls.filter(([name]) => name === 'keydown').at(-1)![1] as (e: unknown) => void
  const prevented = vi.fn()
  const press = (e: object) => key({ key: typed, code: 'KeyC', shiftKey: false, altKey: true, ...mods, repeat: false, preventDefault: prevented, getModifierState: () => false, ...e })
  press({}); await settle()
  expect(copy).toHaveBeenCalledExactlyOnceWith('note', 'transcript', 'mine')
  expect(prevented).toHaveBeenCalledOnce()
  expect(beforeUse).not.toHaveBeenCalled()
  expect(elements(tree).filter(el => el.props.role === 'status').map(el => el.props.children)).toEqual(['Copied'])
  // a letter typed with AltGr, both modifiers at once, another key, or a held key is not the shortcut
  press({ getModifierState: (name: string) => name === 'AltGraph' }); press({ shiftKey: true }); press({ key: 'v', code: 'KeyV' }); press({ repeat: true })
  // off a Mac, Ctrl+Alt+C that types a letter of its own is that letter
  if (os !== 'darwin') press({ key: 'ć' })
  await settle()
  expect(copy).toHaveBeenCalledOnce()
  expect(prevented).toHaveBeenCalledOnce()
})

it('says there is nothing to copy when the shortcut finds no transcript', async () => {
  copy.mockResolvedValue('nothing')
  draw(); await settle()
  const key = vi.mocked(window.addEventListener).mock.calls.filter(([name]) => name === 'keydown').at(-1)![1] as (e: unknown) => void
  key({ key: 'ç', code: 'KeyC', shiftKey: false, altKey: true, metaKey: true, ctrlKey: false, repeat: false, preventDefault() {}, getModifierState: () => false }); await settle()
  expect(elements(tree).filter(el => el.props.role === 'status').map(el => el.props.children)).toEqual(['Nothing to copy yet'])
  expect(find('share-success')).toBeUndefined()
})

it.each(['enhanced', 'mine'] as const)('confirms a %s copy at Share, announces it once, then clears feedback', async shown => {
  props = { ...props, shown }
  await open()
  expect(find('note-copy')).toBeUndefined()
  await choose(shown === 'enhanced' ? 'share-copy-summary' : 'share-copy-notes')
  expect(copy).toHaveBeenCalledExactlyOnceWith('note', 'notes', shown)
  expect(find('share-success').type).toBe(Check)
  expect(find('share-said').props['data-tone']).toBe('copied')
  expect(find('share-button').props['data-state']).toBe('copied')
  expect(elements(tree).filter(el => el.props.role === 'status').map(el => el.props.children)).toEqual(['Copied'])
  vi.runOnlyPendingTimers(); draw()
  expect(find('share-success')).toBeUndefined()
  expect(find('share-said').props.children).toBeFalsy()
  expect(find('share-button').props['data-state']).toBe('idle')
})

it.each([
  ['failed', "Couldn’t copy. Try again."], ['nothing', 'Nothing to copy yet'], ['rejected', "Couldn’t copy. Try again."],
  ['unsaved', "Couldn’t save your latest changes. Try again before copying."], ['save rejected', "Couldn’t save your latest changes. Try again before copying."],
])('reports the %s copy outcome at Share without a success indicator', async (result, text) => {
  if (result === 'unsaved') beforeUse.mockResolvedValue(false)
  else if (result === 'save rejected') beforeUse.mockRejectedValue(new Error('save'))
  else if (result === 'rejected') copy.mockRejectedValue(new Error('clipboard'))
  else copy.mockResolvedValue(result)
  await open(); await choose('share-copy-summary')
  expect(find('share-said').props['data-tone']).toBe(result === 'nothing' ? 'notice' : 'error')
  expect(elements(find('share-said')).some(el => el.type === CircleAlert)).toBe(result !== 'nothing')
  expect(find('share-success')).toBeUndefined()
  expect(elements(tree).filter(el => el.props.role === 'status').map(el => el.props.children)).toEqual([text])
  if (result === 'unsaved' || result === 'save rejected') expect(copy).not.toHaveBeenCalled()
})

it.each([
  ['enhanced', 'done', 'enhanced', 'Copied'],
  ['mine', 'done', 'mine', 'Copied'],
  ['enhanced', 'empty', 'mine', 'Copied your notes'],
] as const)('shows shortcut feedback at Share for %s when the summary is %s', async (shown, status, target, message) => {
  props = { ...props, shown, status }
  draw(); await settle()
  const key = vi.mocked(window.addEventListener).mock.calls.filter(([name]) => name === 'keydown').at(-1)![1] as (e: unknown) => void
  key({ key: 'C', shiftKey: true, metaKey: true, ctrlKey: false, altKey: false, repeat: false, preventDefault() {} }); await settle()
  expect(copy).toHaveBeenCalledExactlyOnceWith('note', 'notes', target)
  expect(find('share-success')).toBeDefined()
  expect(find('share-said').props['data-tone']).toBe('copied')
  expect(elements(tree).filter(el => el.props.role === 'status').map(el => el.props.children)).toEqual([message])
})

it.each(['share-copy-summary', 'share-copy-notes'])('keeps %s feedback under Share with a single announcement', async action => {
  await open(); await choose(action)
  expect(find('share-said').props['data-tone']).toBe('copied')
  expect(find('share-success')).toBeDefined()
  expect(find('share-said').props['aria-hidden']).toBe('true')
  expect(elements(tree).filter(el => el.props.role === 'status').map(el => el.props.children)).toEqual(['Copied'])
})

it('leaves focus to Base UI when it closes', async () => {
  await open()
  const focus = vi.fn()
  find('share-button').props.ref.current = { focus }
  expect(find('share-button').type).toBe(Menu.Trigger)
  expect(find('share-menu').type).toBe(Menu.Popup)
  expect(root().modal).toBe(false)
  root().onOpenChange(false); draw()
  expect(root().open).toBe(false)
  expect(find('share-menu').props.finalFocus).toBeUndefined()
  root().onOpenChangeComplete(false); await settle()
  expect(focus).not.toHaveBeenCalled()
  expect(beforeUse).not.toHaveBeenCalled()
})

it.each([false, true])('suppresses hover until the shared entry motion settles or the pointer moves (%s)', async moved => {
  await open()
  expect(root().highlightItemOnHover).toBe(false)
  expect(find('share-menu').props['data-suppress-hover']).toBe(true)
  find('share-menu').props.onPointerMove({ movementX: 0, movementY: 0 }); draw()
  expect(root().highlightItemOnHover).toBe(false)
  if (moved) find('share-menu').props.onPointerMove({ movementX: 1, movementY: 0 })
  else root().onOpenChangeComplete(true)
  draw()
  expect(root().highlightItemOnHover).toBe(true)
  expect(find('share-menu').props['data-suppress-hover']).toBeUndefined()
})

it.each(['darwin', 'win32', 'linux'])('shows each copy shortcut on its actual target on %s', async os => {
  Object.assign(window.panda, { os }); await open()
  const hinted = () => rows().filter(row => elements(row).some(el => el.type === 'kbd')).map(row => row.props['data-testid'])
  expect(hinted()).toEqual(['share-copy-summary', 'share-copy-transcript'])
  const hint = (id = 'share-copy-summary') => elements(find(id)).find(el => el.type === 'kbd')!.props.children
  expect(hint()).toBe(os === 'darwin' ? '⌘⇧C' : 'Ctrl+Shift+C')
  expect(hint('share-copy-transcript')).toBe(os === 'darwin' ? '⌘⌥C' : 'Ctrl+Alt+C')
  props = { ...props, shown: 'mine' }; draw()
  expect(hinted()).toEqual(['share-copy-notes', 'share-copy-transcript'])
  props = { ...props, shown: 'enhanced', status: 'failed', hasEnhanced: false }; draw()
  expect(hinted()).toEqual(['share-copy-notes', 'share-copy-transcript'])
})


it('keeps Download a copy on one line and exposes the writing reason separately', async () => {
  await open()
  expect(find('share-export').props).toMatchObject({ label: 'Download a copy…', 'aria-description': undefined, disabled: false })
  expect(JSON.stringify(find('share-export').props.children)).not.toContain('Summary, notes and transcript')
  props = { ...props, status: 'writing' }; draw()
  expect(find('share-export').props).toMatchObject({ label: 'Download a copy…', 'aria-description': 'Summarizing…', disabled: true })
  expect(JSON.stringify(find('share-export').props.children)).not.toContain('Summary, notes and transcript')
})

it('leaves one failed note save to its inline message instead of adding an export toast', async () => {
  beforeUse.mockResolvedValue(false)
  await open()
  find('share-button').props.ref.current = { isConnected: true }
  await choose('share-export')
  expect(beforeUse).toHaveBeenCalledOnce()
  expect(save).not.toHaveBeenCalled()
  expect(retryToast).not.toHaveBeenCalled()
  expect(toasts.add).not.toHaveBeenCalled()
  expect(toasts.close).toHaveBeenCalledWith('share-export-error-note')
  expect(find('share-said').props.children).toBeUndefined()
})

it('keeps the fallback toast when the person leaves the note before its save fails', async () => {
  let finish!: (saved: boolean) => void
  beforeUse.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await open()
  const button = find('share-button').props.ref
  button.current = { isConnected: true }
  await choose('share-export')
  button.current = null
  finish(false); await settle()
  expect(save).not.toHaveBeenCalled()
  expect(retryToast).toHaveBeenCalledExactlyOnceWith('share-export-error-note', "Couldn’t save your latest changes.", 'share-export-retry', expect.any(Function), 'share-export-error')
})

it.each(['failed', 'rejected'] as const)('keeps a %s file export retryable', async result => {
  if (result === 'failed') save.mockResolvedValueOnce('failed')
  else save.mockRejectedValueOnce(new Error('write failed'))
  await open()
  find('share-button').props.ref.current = { isConnected: true }
  await choose('share-export')
  expect(retryToast).toHaveBeenCalledExactlyOnceWith('share-export-error-note', "Couldn’t save the file", 'share-export-retry', expect.any(Function), 'share-export-error')
  await vi.mocked(retryToast).mock.calls[0][3](); await settle()
  expect(flushOpenNotes).toHaveBeenCalledOnce()
  expect(save).toHaveBeenCalledTimes(2)
  expect(find('share-said').props['data-tone']).toBe('saved')
})

it('keeps the retry fallback for another editor whose save error is not on this note', async () => {
  save.mockResolvedValueOnce('failed')
  await open()
  find('share-button').props.ref.current = { isConnected: true }
  await choose('share-export')
  vi.mocked(flushOpenNotes).mockResolvedValueOnce(false)
  await vi.mocked(retryToast).mock.calls[0][3](); await settle()
  expect(beforeUse).toHaveBeenCalledTimes(2)
  expect(save).toHaveBeenCalledOnce()
  expect(retryToast).toHaveBeenLastCalledWith('share-export-error-note', "Couldn’t save your latest changes.", 'share-export-retry', expect.any(Function), 'share-export-error')
})

it('retains the export fallback if the save guard unexpectedly rejects', async () => {
  beforeUse.mockRejectedValueOnce(new Error('save guard failed'))
  await open()
  find('share-button').props.ref.current = { isConnected: true }
  await choose('share-export')
  expect(save).not.toHaveBeenCalled()
  expect(retryToast).toHaveBeenCalledExactlyOnceWith('share-export-error-note', "Couldn’t save the file", 'share-export-retry', expect.any(Function), 'share-export-error')
})
