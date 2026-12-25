import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ReactElement, ReactNode } from 'react'
import { moveMeetingsToTrash, moveToTrash, toasts, TrashToast } from '../src/renderer/src/components/TrashToast'
import { DeleteNote } from '../src/renderer/src/components/DeleteNote'

// One hook store per mounted component; effects run after each draw when their deps change.
type Hooks = { state(initial: unknown): [unknown, (next: unknown) => void]; ref(initial: unknown): { current: unknown }; effect(run: () => void | (() => void), deps?: unknown[]): void }
const hooks = vi.hoisted(() => ({ current: undefined as unknown as Hooks }))
vi.mock('react', async original => ({ ...await original<typeof import('react')>(),
  useState: (initial: unknown) => hooks.current.state(initial),
  useRef: (initial: unknown) => hooks.current.ref(initial),
  useEffect: (run: () => void | (() => void), deps?: unknown[]) => hooks.current.effect(run, deps),
  useLayoutEffect: () => {},
}))
function mount(component: () => ReactNode) {
  const values: unknown[] = [], refs: { current: unknown }[] = [], effects: { deps?: unknown[]; cleanup?: () => void }[] = []
  let s = 0, r = 0, e = 0, pending: (() => void)[] = []
  const api: Hooks = {
    state(initial) {
      const i = s++
      if (!(i in values)) values[i] = typeof initial === 'function' ? initial() : initial
      return [values[i], next => { values[i] = typeof next === 'function' ? next(values[i]) : next }]
    },
    ref: initial => refs[r++] ??= { current: initial },
    effect(run, deps) {
      const i = e++, prev = effects[i]
      if (prev && deps && deps.every((dep, n) => dep === prev.deps?.[n])) return
      pending.push(() => { prev?.cleanup?.(); effects[i] = { deps, cleanup: run() || undefined } })
    },
  }
  const draw = () => { s = r = e = 0; pending = []; hooks.current = api; const tree = component(); pending.forEach(run => run()); return tree }
  mounted.push(() => effects.forEach(effect => effect?.cleanup?.()))
  return draw
}
let mounted: (() => void)[] = []
const settle = () => new Promise(resolve => setTimeout(resolve))

let trash: ReturnType<typeof vi.fn>, restore: ReturnType<typeof vi.fn>
beforeEach(() => {
  trash = vi.fn(async () => 'trashed')
  restore = vi.fn(async () => {})
  vi.stubGlobal('document', { createElement: () => ({}), addEventListener: vi.fn(), removeEventListener: vi.fn(), visibilityState: 'visible' })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }), panda: {
    meetings: { trash, restore, takeRecordingReminder: async () => null, onChange: () => vi.fn() },
    preCall: { state: async () => null, onChange: () => vi.fn() },
    setup: { state: async () => ({ phase: 'ready', fraction: 1 }), onState: () => vi.fn() },
    nav: { go: vi.fn() },
  } })
  vi.spyOn(toasts, 'add').mockReturnValue('trash-toast')
  vi.spyOn(toasts, 'update').mockImplementation(() => {})
  vi.spyOn(toasts, 'close').mockImplementation(() => {})
  mount(() => TrashToast({ go() {}, route: '' }))()
})
afterEach(() => { mounted.forEach(unmount => unmount()); mounted = []; vi.restoreAllMocks(); vi.unstubAllGlobals() })

const shownToast = () => vi.mocked(toasts.add).mock.calls.at(-1)![0]
const press = (toast: { actionProps?: unknown }) => (toast.actionProps as { onClick: () => void }).onClick()

it('moves a meeting at once, with no question, and offers Undo', async () => {
  expect(await moveToTrash('note', '/note/note')).toBe(true)
  expect(trash).toHaveBeenCalledExactlyOnceWith('note')
  expect(shownToast()).toMatchObject({ type: 'success', title: 'Moved to Trash', description: undefined, timeout: 8000, actionProps: { children: 'Undo' } })
})

it('says after the count why the rest of a selection stayed', async () => {
  trash.mockResolvedValueOnce('trashed').mockResolvedValueOnce('recording')
  expect(await moveMeetingsToTrash(['a', 'b'])).toEqual(['a'])
  expect(shownToast()).toMatchObject({
    type: 'error', title: '1\u00a0meeting moved to Trash.',
    description: 'Stop the recording first, then try again.',
    timeout: 0, actionProps: { children: 'Undo' },
  })
})

it('says so in the same toast when Undo fails', async () => {
  await moveToTrash('note')
  restore.mockRejectedValueOnce(new Error('offline'))
  press(shownToast()); await settle()
  expect(toasts.update).toHaveBeenLastCalledWith('trash-toast', expect.objectContaining({ type: 'error', title: "Panda couldn’t make that change.", description: undefined, timeout: 0 }))
  expect(toasts.close).not.toHaveBeenCalled()
})

it('Undo brings the meeting back', async () => {
  await moveToTrash('note')
  press(shownToast()); await settle()
  expect(restore).toHaveBeenCalledExactlyOnceWith('note')
})

it('a meeting that stayed says why and is not counted as moved', async () => {
  trash.mockResolvedValueOnce('recording')
  expect(await moveToTrash('note')).toBe(false)
  expect(shownToast()).toMatchObject({ type: 'error', title: 'Stop the recording first, then try again.', actionProps: undefined })
})

it('Delete forever says what goes for good', () => {
  const tree = mount(() => DeleteNote({ id: 'note', title: 'Planning', onDone() {} }))() as ReactElement<{ description: string }>
  expect(tree.props.description).toMatch(/^Its notes, transcript and recording are removed from this (Mac|computer) for good\.$/)
})
