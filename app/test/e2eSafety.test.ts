import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { modeOf } from '../src/shared/visibility'

// The person at this computer may be in a call, with their own Panda open. What keeps a test copy away from them is
// e2e/electron.ts and e2e/guard.cjs; nothing is started here.
const launch = vi.hoisted(() => vi.fn(async (_o: { args: string[]; env: Record<string, string>; colorScheme?: null }) => ({})))
vi.mock('@playwright/test', () => ({ _electron: { launch } }))

const e2e = join(import.meta.dirname, '../e2e')
const specs = readdirSync(e2e).filter((f) => f.endsWith('.ts') && !f.startsWith('zz-'))
beforeEach(() => { launch.mockClear() })
afterEach(() => { vi.unstubAllEnvs() })
const start = async (env: Record<string, string | undefined>, o = {}) => {
  const { electron } = await import('../e2e/electron')
  await electron.launch({ args: ['out/main/index.js'], env, ...o })
  return launch.mock.calls[0][0]
}

it('every spec starts Panda through e2e/electron.ts', () => {
  expect(specs.length).toBeGreaterThan(80)
  for (const f of specs.filter((f) => f !== 'electron.ts')) {
    const source = readFileSync(join(e2e, f), 'utf8')
    expect(source, f).not.toMatch(/_electron\b(?! *,)|chromium|connectOverCDP/)
    if (/electron\.launch/.test(source)) expect(source, f).toContain("import { electron } from './electron'")
  }
})

it('no spec presses the keys Chromium copies with itself, past the clipboard in memory', () => {
  for (const f of specs) expect(readFileSync(join(e2e, f), 'utf8'), f).not.toMatch(/(?:Meta|Control|ControlOrMeta)\+(?:Key)?[CX]['"`]|pbcopy|osascript/i)
})

it('a test copy is hidden, a preview with an empty library, silent and guarded, whatever the spec leaves out', async () => {
  const got = await start({ PANDA_USER_DATA: '/tmp/p' }, { colorScheme: null })
  expect(got.env).toMatchObject({ PANDA_FAKE: '1', PANDA_PREVIEW: '1', PANDA_PREVIEW_EMPTY: '1', PANDA_BACKGROUND: '1', PANDA_SYSTEM_LANGUAGES: 'en-US', PANDA_USER_DATA: '/tmp/p' })
  expect(got.args.slice(0, 2)).toEqual(['-r', join(e2e, 'guard.cjs')])
  expect(got.args).toContain('--mute-audio')
  expect(got.args.at(-1)).toBe('out/main/index.js')
  expect(got.colorScheme).toBeNull()
})

it('nothing a spec or the terminal sets makes it a real Panda, and the models and the update list stay out', async () => {
  const got = await start({ PANDA_FAKE: '0', PANDA_PREVIEW: '0', PANDA_BACKGROUND: '0', PANDA_USER_DATA: '/tmp/p', PANDA_MODELS_DIR: '/their/models', PANDA_UPDATE_FEED: 'https://example.test', PANDA_FAKE_LLM_MS: '5' })
  // PANDA_BACKGROUND=0 is the way to watch a run
  expect(got.env).toMatchObject({ PANDA_FAKE: '1', PANDA_PREVIEW: '1', PANDA_BACKGROUND: '0', PANDA_FAKE_LLM_MS: '5' })
  expect(got.env).not.toHaveProperty('PANDA_MODELS_DIR')
  expect(got.env).not.toHaveProperty('PANDA_UPDATE_FEED')
})

it('without a profile of its own nothing starts', async () => {
  await expect(start({})).rejects.toThrow('PANDA_USER_DATA')
  expect(launch).not.toHaveBeenCalled()
})

it("a spec can start with Don't hide picked, as a person would have it, and keeps the settings it wrote", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'panda-e2e-safety-'))
  try {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ stopWhenCallEnds: false }))
    const got = await start({ PANDA_USER_DATA: dir, PANDA_FAKE_PLATFORM: 'win32' }, { hides: false })
    const saved = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
    expect(saved).toEqual({ stopWhenCallEnds: false, discreetSeeded: true, hideWhenSharing: false, pandaVisibility: 'off', recordingShortcut: 'Control+Alt+F10', openShortcut: 'Control+Alt+F11' })
    expect(modeOf(saved)).toBe('off')
    expect(got).not.toHaveProperty('hides')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

it('the guard keeps the clipboard, dialogs and links in the test copy', async () => {
  const real = vi.fn(), page: { at: number; data: Record<string, string> } = { at: 0, data: {} }, wc = { copy: real, cut: real, on: vi.fn(), executeJavaScript: async () => page }
  const app = { on: vi.fn() }, native = () => real
  const clipboard: Record<string, (...a: never[]) => unknown> = Object.fromEntries(['write', 'writeText', 'writeHTML', 'read', 'readText', 'clear'].map((k) => [k, native()]))
  const dialog = Object.fromEntries(['showErrorBox', 'showMessageBox', 'showOpenDialog', 'showSaveDialog'].map((k) => [k, native()])) as Record<string, (...a: unknown[]) => Promise<unknown>>
  const shell = Object.fromEntries(['openExternal', 'openPath', 'showItemInFolder', 'beep'].map((k) => [k, native()])) as Record<string, (a?: string) => unknown>
  const quiet = { error: vi.fn() }, host = { on: vi.fn(), exit: vi.fn(), listenerCount: () => 1 }
  new Function('require', 'process', 'console', readFileSync(join(e2e, 'guard.cjs'), 'utf8'))(() => ({ app, clipboard, dialog, shell, webContents: { getAllWebContents: () => [wc] } }), host, quiet)

  const text = clipboard as unknown as { write(i: unknown[]): Promise<void>; writeText(t: string): Promise<void>; read(): Promise<{ types: string[]; getType(t: string): Promise<Blob> }[]>; readText(): Promise<string>; clear(): void }
  await text.write([{ types: ['text/plain', 'text/html'], getType: async (t: string) => new Blob([t === 'text/html' ? '<b>a</b>' : 'a']) }])
  expect(await text.readText()).toBe('a')
  expect(await (await (await text.read())[0].getType('text/html')).text()).toBe('<b>a</b>')
  // a window that copied later has the last word
  Object.assign(page, { at: Date.now() + 1000, data: { 'text/plain': 'from the page' } })
  expect(await text.readText()).toBe('from the page')
  Object.assign(page, { at: 0 })
  await text.writeText('b'); expect(await text.readText()).toBe('b')
  text.clear(); expect(await text.read()).toEqual([])
  expect(() => clipboard.writeHTML()).toThrow('not kept in memory')

  expect(await dialog.showMessageBox({}, { buttons: ['Quit', 'Keep'], cancelId: 1 })).toMatchObject({ response: 1 })
  expect(await dialog.showOpenDialog({})).toEqual({ canceled: true, filePaths: [] })
  expect(await dialog.showSaveDialog({})).toMatchObject({ canceled: true })
  dialog.showErrorBox('a', 'b')
  shell.openExternal('https://example.test'); shell.openPath('/x'); shell.showItemInFolder('/x'); shell.beep()

  const created = app.on.mock.calls.find(([name]) => name === 'web-contents-created')![1] as (e: unknown, w: typeof wc) => void
  created({}, wc)
  expect(() => (wc.copy as () => void)()).toThrow('leaves the clipboard alone')
  expect(real).not.toHaveBeenCalled()

  const crashed = host.on.mock.calls.find(([name]) => name === 'uncaughtException')![1] as (e: Error) => void
  crashed(new Error('boom')); expect(host.exit).toHaveBeenCalledWith(70)
})
