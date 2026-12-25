import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'panda-clipboard-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

// The helper's own Swift, with a Swift program that checks it. It works on a stand-in and on a clipboard with a name of
// its own, never on the one the person copies to; a check that fails ends the program with an error.
it.runIf(process.platform === 'darwin')('dictation pastes, puts the clipboard back, and leaves password fields alone', () => {
  const mac = join(__dirname, '../native/panda-mac'), program = join(dir, 'checks')
  execFileSync('xcrun', ['swiftc', '-target', 'arm64-apple-macos14.4', '-parse-as-library', join(mac, 'Clipboard.swift'), join(mac, 'tests/ClipboardTests.swift'), '-o', program], { stdio: 'pipe' })
  expect(execFileSync(program, { encoding: 'utf8', timeout: 20_000 })).toContain('ownership, cancellation and rollback checks passed')
}, 120_000)
