import { createElement, isValidElement, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { UpdateCard } from '../src/renderer/src/components/UpdateCard'
import { updateView } from '../src/renderer/src/updateState'
import { setLanguage } from '../src/shared/i18n'
import type { PandaUpdate } from '../src/shared/updateRules'

vi.mock('react', async original => ({ ...await original<typeof import('react')>(), useState: vi.fn(), useEffect: vi.fn(), useRef: vi.fn(() => ({ current: null })) }))
const bridge = { download: vi.fn(), cancel: vi.fn(), restart: vi.fn(), later: vi.fn() }
let status: PandaUpdate | undefined
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('window', { panda: { updates: bridge } })
  vi.mocked(useState).mockImplementation((() => [status, () => {}]) as unknown as typeof useState)
})
afterEach(() => { setLanguage('en'); vi.unstubAllGlobals() })

const show = (s: Partial<PandaUpdate>) => {
  status = { version: '1.0.0', able: true, on: true, state: 'available', next: '1.1.0', size: 187_000_000, ...s }
  return renderToStaticMarkup(createElement(UpdateCard))
}
const nodes = (node: ReactNode): ReactElement<Record<string, any>>[] => Array.isArray(node) ? node.flatMap(nodes)
  : isValidElement<Record<string, any>>(node) ? [node, ...nodes(node.props.children)] : []
const press = (id: string) => nodes(UpdateCard()).find(n => n.props['data-testid'] === `panda-update-${id}`)!.props.onClick()
const buttons = (html: string) => [...html.matchAll(/<button[^>]*data-testid="panda-update-([a-z]+)"/g)].map(m => m[1])

it('offers a new version: what is new, how big it is, and nothing before a press', () => {
  const html = show({ notes: 'Three ways to hide.' })
  expect(html).toContain('data-state="available"'); expect(html).toContain('Panda 1.1.0 is available')
  expect(html).toContain('Three ways to hide.'); expect(html).toContain('Download · 187 MB')
  expect(buttons(html)).toEqual(['later', 'download'])
  for (const f of Object.values(bridge)) expect(f).not.toHaveBeenCalled()
  press('download'); expect(bridge.download).toHaveBeenCalledOnce()
  press('later'); expect(bridge.later).toHaveBeenCalledOnce()
})
it('shows how far the download is, and lets it be cancelled but not put away', () => {
  const html = show({ state: 'downloading', progress: 0.437 })
  expect(html).toMatch(/role="progressbar" aria-valuenow="43"/); expect(html).toContain('43% · 187 MB'); expect(buttons(html)).toEqual(['cancel'])
  press('cancel'); expect(bridge.cancel).toHaveBeenCalledOnce()
  expect(show({ state: 'downloading', progress: 1 })).toContain('Checking…')
})
it('downloaded, it offers the restart, and says why it has to wait', () => {
  const html = show({ state: 'ready' })
  expect(html).toContain('Panda 1.1.0 is ready'); expect(html).not.toContain('role="alert"'); expect(buttons(html)).toEqual(['later', 'restart'])
  press('restart'); expect(bridge.restart).toHaveBeenCalledOnce()
  expect(html).not.toMatch(/panda-update-restart"[^>]*disabled/)
  // the reason is there before a press, and the button waits with it
  for (const [blocked, why] of [['recording', 'A recording is on. You can restart once it stops.'], ['call', 'A call is on. You can restart a few minutes after it ends.']] as const) {
    const waiting = show({ state: 'ready', blocked })
    expect(waiting).toContain(`role="status">${why}</p>`); expect(waiting).toMatch(/<button[^>]*panda-update-restart"[^>]*disabled=""/); expect(waiting).toContain('Restart and update')
    // a round arrow on a button that waits would say that something is going on
    expect(waiting.slice(waiting.indexOf('panda-update-restart'))).not.toContain('<svg'); expect(html.slice(html.indexOf('panda-update-restart'))).toContain('<svg')
  }
})
it('a version that could not be put in place says so, and can be tried again', () => {
  const html = show({ state: 'ready', blocked: 'place' })
  // what went wrong is the title: "is ready" above it would say the opposite
  expect(html).toContain('role="alert">macOS didn’t let Panda replace itself</p>'); expect(html).toContain('role="alert">Download the new version and move it to Applications yourself.</p>'); expect(html).not.toContain('is ready')
  expect(html).not.toContain('disabled'); expect(html).toContain('Try again'); press('restart'); expect(bridge.restart).toHaveBeenCalledOnce()
  // both ways on are there, as in the dialog and in its order: on Windows a file was held for a moment, more often than not
  const order = (html: string) => [...html.matchAll(/data-testid="panda-update-(page|restart)"/g)].map(m => m[1])
  expect(order(html)).toEqual(['page', 'restart']); expect(html).toMatch(/<a class="workspace-button primary"/)
  vi.stubGlobal('window', { panda: { updates: bridge, os: 'win32' } }); const windows = show({ state: 'ready', blocked: 'place' })
  expect(order(windows)).toEqual(['restart', 'page']); expect(windows).toContain('role="alert">The update didn’t install</p>'); expect(windows).toMatch(/<button class="workspace-button primary" data-testid="panda-update-restart"/)
})
it('a download that failed says so and can be tried again', () => {
  const html = show({ state: 'error', error: 'damaged' })
  // not "is available" above "can’t be installed"
  expect(html).toContain('role="alert">The file arrived damaged</p>'); expect(html).toContain('role="alert">It was not installed.</p>'); expect(html).not.toContain('is available'); expect(html).toContain('Try again'); press('download'); expect(bridge.download).toHaveBeenCalledOnce()
})
it('one signed with another key leads to the download page: trying again would bring the same file', () => {
  const html = show({ state: 'error', error: 'signer' })
  expect(html).toContain('It is signed with another key. Download it yourself.'); expect(buttons(html)).toEqual(['later'])
  expect(html).toMatch(/<a [^>]*panda-update-page" href="https:\/\/github\.com\/AlDAani\/panda\/releases\/latest" target="_blank"[^>]*>Open download page<\/a>/)
})
it('has the title of the dialog in every state, so that the two never say different things', () => {
  for (const s of [{ state: 'available' }, { state: 'downloading', progress: .1 }, { state: 'ready' }, { state: 'ready', blocked: 'recording' }, { state: 'ready', blocked: 'place' }, { state: 'error', error: 'download' }, { state: 'error', error: 'signer' }] as Partial<PandaUpdate>[]) {
    const html = show(s); expect(html.match(/panda-update-title"[^>]*>([^<]*)</)![1], JSON.stringify(s)).toBe(updateView(status!).title)
  }
})
it('names the room this version needs, where the update says so', () => {
  expect(show({ state: 'error', error: 'space', room: 2_340_000_000 })).toMatch(/role="alert">Not enough room on the disk<\/p>.*role="alert">2\.4 GB is needed\.</)
  expect(show({ state: 'error', error: 'space' })).toContain('1.5 GB is needed')
})
it('is not there when it was put away, when there is nothing new, or when this copy cannot update itself', () => {
  for (const s of [{ later: true }, { state: 'latest', next: undefined }, { state: 'checking' }, { state: 'idle' }, { state: 'error', error: 'offline', next: undefined }, { able: false }] as Partial<PandaUpdate>[]) expect(show(s)).toBe('')
  status = undefined; expect(renderToStaticMarkup(createElement(UpdateCard))).toBe('')
})
it('a pressed button that goes away, or has to wait, leaves the keyboard on the card, and never on another button; put away, on the panda', () => {
  const card = { focus: vi.fn() }, panda = { focus: vi.fn(), closest: () => null, checkVisibility: () => true }, folded = { ...panda, closest: () => ({}) }, body = {}, other = {}
  const button = (o: object = {}) => ({ isConnected: true, waits: false, matches(this: { waits: boolean }) { return this.waits }, ...o })
  const document = { body, activeElement: body as unknown, querySelectorAll: () => [folded, panda] }; vi.stubGlobal('document', document)
  const refs: { current: unknown }[] = []; let n = 0
  vi.mocked(useRef).mockImplementation((() => (refs[n % 2] ??= { current: null }) && refs[n++ % 2]) as unknown as typeof useRef)
  const settle = () => { show({}); vi.mocked(useEffect).mock.calls.at(-1)![0]() }
  const section = () => nodes(UpdateCard()).find(x => x.props['data-testid'] === 'panda-update')!.props
  try {
    show({}); refs[0].current = card
    // pressed, and gone with its state
    const download = button(); section().onFocus({ target: download }); settle(); expect(card.focus).not.toHaveBeenCalled()
    download.isConnected = false; settle(); expect(card.focus).toHaveBeenCalledOnce(); settle(); expect(card.focus).toHaveBeenCalledOnce()
    // there, but waiting for a recording
    const restart = button(); section().onFocus({ target: restart }); document.activeElement = restart; restart.waits = true; settle(); expect(card.focus).toHaveBeenCalledTimes(2)
    // left before that, or the focus is somewhere else: it stays there
    document.activeElement = body; const left = button(); section().onFocus({ target: left }); section().onBlur({ target: left }); left.isConnected = false; settle()
    const gone = button({ isConnected: false }); section().onFocus({ target: gone }); document.activeElement = other; settle(); expect(card.focus).toHaveBeenCalledTimes(2)
    document.activeElement = body; refs[0].current = null; settle(); expect(panda.focus).toHaveBeenCalledOnce()
  } finally { vi.mocked(useRef).mockImplementation((() => ({ current: null })) as unknown as typeof useRef) }
})
it('speaks Russian', () => {
  setLanguage('ru')
  expect(show({})).toMatch(/Вышла Panda 1\.1\.0.*Скачать · 187 МБ/s)
  expect(show({ state: 'ready', blocked: 'recording' })).toMatch(/Panda 1\.1\.0 готова.*Идёт запись\. Перезапустить можно, когда она закончится\./s)
  expect(show({ state: 'downloading', progress: .437 })).toContain('43 % · 187 МБ')
})
