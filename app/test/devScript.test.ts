import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
// @ts-expect-error plain script, no types
import { electronArgs, needsHelpers, realRun, sandboxProblems } from '../scripts/dev.mjs'

const wayland = { WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0' }

it('pnpm dev on Wayland starts Electron on X11 itself: the app relaunching would end the dev server', () => {
  expect(electronArgs('linux', wayland, [])).toEqual(['--ozone-platform=x11'])
  expect(electronArgs('linux', wayland, ['--inspect'])).toEqual(['--ozone-platform=x11', '--inspect'])
})

it('never on X11, without XWayland, on a Mac or Windows, in fake mode, or over a switch given by hand', () => {
  expect(electronArgs('linux', { DISPLAY: ':0' }, [])).toEqual([])
  expect(electronArgs('linux', { WAYLAND_DISPLAY: 'wayland-0' }, [])).toEqual([])
  expect(electronArgs('darwin', wayland, [])).toEqual([])
  expect(electronArgs('win32', wayland, [])).toEqual([])
  expect(electronArgs('linux', { ...wayland, PANDA_FAKE: '1' }, [])).toEqual([])
  expect(electronArgs('linux', wayland, ['--ozone-platform=wayland'])).toEqual(['--ozone-platform=wayland'])
})

it('builds the recorder and the transcriber before every real run on a Mac and on Windows, not only dev:real, and never for stand-ins', () => {
  for (const args of [[], ['--real'], ['--inspect']]) expect(needsHelpers('darwin', {}, args)).toBe(true)
  // dev:real is real even from a terminal set up for test mode
  expect(needsHelpers('darwin', { PANDA_FAKE: '' }, ['--real'])).toBe(true)
  for (const args of [['--preview'], ['--first-run-preview']]) expect(needsHelpers('darwin', {}, args)).toBe(false)
  expect(needsHelpers('darwin', { PANDA_FAKE: '1' }, [])).toBe(false)
  expect(needsHelpers('win32', {}, [])).toBe(true)
  expect(needsHelpers('win32', { PANDA_FAKE: '1' }, [])).toBe(false); expect(needsHelpers('win32', {}, ['--preview'])).toBe(false)
  expect(needsHelpers('linux', {}, [])).toBe(false)
  const script = readFileSync(fileURLToPath(new URL('../scripts/dev.mjs', import.meta.url)), 'utf8')
  expect(script).toMatch(/^  if \(needsHelpers\(process\.platform, env, process\.argv\) && run\(process\.execPath, \[join\(scripts, 'native\.mjs'\)\]\) !== 0\) process\.exit\(1\)$/m)
})

const restricted = { platform: 'linux', env: {}, usernsRestricted: true, electronDir: '/home/sam/code/panda/node_modules/electron' }
const setuid = { uid: 0, mode: 0o104755 }

it("where the sandbox needs its setuid helper, pnpm dev says how to set it up instead of Electron's crash", () => {
  expect(sandboxProblems({ ...restricted, sandbox: { uid: 1000, mode: 0o100755 } })).toEqual([expect.stringContaining('sudo chmod 4755')])
  expect(sandboxProblems({ ...restricted, sandbox: setuid, electronDir: '/home/sam/Personal Docs/panda/node_modules/electron' })).toEqual([expect.stringContaining('space')])
  expect(sandboxProblems({ ...restricted, sandbox: setuid })).toEqual([])
})

it('nothing to say when user namespaces are allowed, off Linux, or with the sandbox turned off', () => {
  const broken = { ...restricted, sandbox: { uid: 1000, mode: 0o100755 }, electronDir: '/a b/electron' }
  expect(sandboxProblems({ ...broken, usernsRestricted: false })).toEqual([])
  expect(sandboxProblems({ ...broken, platform: 'darwin' })).toEqual([])
  expect(sandboxProblems({ ...broken, env: { ELECTRON_DISABLE_SANDBOX: '1' } })).toEqual([])
})

it('pnpm dev:real has a profile of its own, and opens Electron through the launcher so a Mac asks in its name', () => {
  const scripts = fileURLToPath(new URL('../scripts', import.meta.url))
  const from = { home: join('/Users', 'sam'), electronDir: join(scripts, '..', 'node_modules', 'electron'), scripts }
  const run = realRun({ ...from, env: {} })
  const installed = join('/Users', 'sam', 'Library', 'Application Support', 'Panda')
  expect(run.PANDA_USER_DATA).toBe(`${installed} Dev`)
  expect(run.PANDA_FAKE).toBe('')
  expect(existsSync(run.ELECTRON_EXEC_PATH)).toBe(true)
  expect(run.PANDA_DEV_ELECTRON).toBe(join(from.electronDir, 'dist', 'Electron.app'))
  // a profile named by hand is the one used
  expect(realRun({ ...from, env: { PANDA_USER_DATA: join('/tmp', 'mine') } }).PANDA_USER_DATA).toBe(join('/tmp', 'mine'))
  const { scripts: named } = JSON.parse(readFileSync(join(scripts, '..', 'package.json'), 'utf8')) as { scripts: Record<string, string> }
  expect(named['dev:real']).toBe(`${named.dev} --real`)
})
