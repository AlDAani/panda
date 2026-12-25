import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import * as names from '../src/shared/oldNames'

const repo = join(__dirname, '../..')
/** not written here: installed, built or left by a tool (.gitignore has them). These tests give the old names on purpose. */
const OTHERS = ['.git', 'node_modules', 'out', 'dist', '.vite', '.vitest', 'test-results', 'playwright-report', '.DS_Store', '.whisper-build', '.notification-headers', 'app/resources/bin', 'app/resources/vad', 'app/resources/dict', 'target', 'app/test']
const files = (dir = ''): string[] => readdirSync(join(repo, dir), { withFileTypes: true }).flatMap(e => {
  const path = [dir, e.name].filter(Boolean).join('/')
  return OTHERS.includes(e.name) || OTHERS.includes(path) || /\.log$/.test(e.name) ? [] : e.isDirectory() ? files(path) : [path]
})
const OTHER = /yogurt|frigade/i

it('the names 1.0.0 left with people are read as they were written then', () => {
  expect({ ...names }).toEqual({ OLD_DATABASE: 'yogurt.db', OLD_NOTE_ID: 'yogurt-id', OLD_MCP_HELPER: 'yogurt-mcp' })
})

it('they are written down once, and the app Panda came from is named nowhere else but in the license and the check that looks for it', () => {
  const all = files()
  expect(all.length).toBeGreaterThan(300)
  for (const f of ['README.md', 'THIRD_PARTY_NOTICES.md', 'package.json', 'catalog/catalog.json', 'packages/picker/src/index.ts', 'app/electron-builder.yml', 'app/whats-new.json', 'app/resources/licenses/animate-ui.txt', '.github/workflows/windows.yml', 'app/build/installer.nsh', 'app/native/panda-system/Cargo.lock', 'app/scripts/check-win.mjs']) expect(all).toContain(f)
  expect(all.filter(f => OTHER.test(f))).toEqual([])
  // the license says whose work this began as, and has to
  expect(all.filter(f => OTHER.test(readFileSync(join(repo, f), 'latin1'))).sort()).toEqual(['LICENSE', 'app/scripts/check.mjs', 'app/src/shared/oldNames.ts'])
})
