import { EventEmitter } from 'node:events'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { PandaApi } from '../src/shared/types'

const ipc = Object.assign(new EventEmitter(), { send: vi.fn(), invoke: vi.fn(async (..._args: unknown[]) => 'answer' as unknown) })
let panda: PandaApi
beforeAll(async () => {
  vi.doMock('electron', () => ({ ipcRenderer: ipc, contextBridge: { exposeInMainWorld: (_name: string, api: PandaApi) => { panda = api } } }))
  vi.stubGlobal('document', { documentElement: { toggleAttribute: vi.fn() } })
  await import('../src/preload/index')
})
afterAll(() => { vi.unstubAllGlobals(); vi.doUnmock('electron') })
beforeEach(() => { ipc.invoke.mockClear() })

it.each<[string, (p: PandaApi) => Promise<unknown>, unknown[]]>([
  ['visibility, asked', p => p.visibility(), ['panda:visibility', undefined]],
  ['visibility, changed', p => p.visibility({ mode: 'soft' }), ['panda:visibility', { mode: 'soft' }]],
  ['visibility, the sounds', p => p.visibility({ sounds: false }), ['panda:visibility', { sounds: false }]],
  ['visibilityTold', p => p.visibilityTold(), ['panda:visibility-told']],
  ['backup.status', p => p.backup.status(), ['backup:status']],
  ['backup.running', p => p.backup.running(), ['backup:running']],
  ['backup.export', p => p.backup.export(), ['backup:export']],
  ['backup.import', p => p.backup.import(), ['backup:import']],
  ['updates.status', p => p.updates.status(), ['panda:update-status']],
  ['updates.check', p => p.updates.check(), ['panda:update-check']],
  ['updates.download', p => p.updates.download(), ['panda:update-download']],
  ['updates.cancel', p => p.updates.cancel(), ['panda:update-cancel']],
  ['updates.restart', p => p.updates.restart(), ['panda:update-restart']],
  ['updates.later', p => p.updates.later(), ['panda:update-later']],
  ['updates.on, on', p => p.updates.on(true), ['panda:update-on', true]],
  ['updates.on, off', p => p.updates.on(false), ['panda:update-on', false]],
  ['updates.takeAsk', p => p.updates.takeAsk(), ['panda:update-take-ask']],
])('%s goes to its own handler with what it was given, and its answer comes back', async (_name, call, sent) => {
  expect(await call(panda)).toBe('answer')
  expect(ipc.invoke.mock.calls).toEqual([sent])
})

it('the state of an update reaches the window until it stops listening', () => {
  const seen = vi.fn(), other = vi.fn()
  const stop = panda.updates.onStatus(seen), stopOther = panda.updates.onStatus(other)
  ipc.emit('panda:update', {}, { state: 'checking' })
  expect(seen.mock.calls).toEqual([[{ state: 'checking' }]])
  stop()
  ipc.emit('panda:update', {}, { state: 'none' })
  expect(seen).toHaveBeenCalledTimes(1); expect(other).toHaveBeenCalledTimes(2)
  stopOther()
  expect(ipc.listenerCount('panda:update')).toBe(0)
})

it('a change of what is seen, and updates asked for in a menu, reach the window until it stops listening', () => {
  const seen = vi.fn(), asked = vi.fn(), stop = [panda.onVisibility(seen), panda.updates.onAsk(asked)]
  ipc.emit('panda:visibility-changed', {}, { mode: 'soft' }); ipc.emit('panda:update-ask', {})
  expect(seen.mock.calls).toEqual([[{ mode: 'soft' }]]); expect(asked.mock.calls).toEqual([[]])
  for (const off of stop) off()
  ipc.emit('panda:visibility-changed', {}, { mode: 'off' }); ipc.emit('panda:update-ask', {})
  expect(seen).toHaveBeenCalledOnce(); expect(asked).toHaveBeenCalledOnce()
  for (const channel of ['panda:visibility-changed', 'panda:update-ask']) expect(ipc.listenerCount(channel)).toBe(0)
})
