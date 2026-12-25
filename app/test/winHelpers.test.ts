import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
// @ts-expect-error plain script, no types
import { clearStrays } from '../scripts/macHelpers.mjs'
// @ts-expect-error plain script, no types
import { CRATES, isLibrary, isWinHelper, WIN_HELPERS } from '../scripts/winHelpers.mjs'
import { LAUNCH_FILE, mcpAddress, PIPE_FILE } from '../src/main/mcp/paths'
import { helperFile, type HelperKind } from '../src/shared/platform'

const native = join(__dirname, '../native')
const read = (path: string) => readFileSync(join(native, path), 'utf8').replaceAll('\r\n', '\n')

it('every program the app starts on Windows is built and shipped', () => {
  const kinds: HelperKind[] = ['system', 'audio', 'mcp', 'whisper', 'parakeet']
  expect(kinds.map(k => helperFile(k, 'win32')).sort()).toEqual([...WIN_HELPERS].sort())
})

it('each crate builds the program the list says, with the compiler and the versions it names', () => {
  expect(CRATES).toHaveLength(3)
  for (const [crate, program] of CRATES as [string, string][]) {
    const name = program.replace(/\.exe$/, ''), toml = read(`${crate}/Cargo.toml`)
    expect(toml).toMatch(new RegExp(`^name = "${name}"$`, 'm'))
    expect(read(`${crate}/Cargo.lock`)).toContain(`name = "${name}"\n`)
    expect(read(`${crate}/rust-toolchain.toml`)).toMatch(/^channel = "\d+\.\d+\.\d+"$/m)
    // one file that runs on a fresh Windows: Microsoft's runtime is inside
    expect(read(`${crate}/.cargo/config.toml`)).toContain('target-feature=+crt-static')
    // exact versions only: nothing newer comes in by itself
    const needs = toml.split(/^(?=\[)/m).filter(part => /^\[(.+\.)?dependencies\]/.test(part)).flatMap(part => [...part.matchAll(/^[\w-]+ = (?:\{ version = )?"(.+?)"/gm)].map(m => m[1]))
    for (const version of needs) expect(version).toMatch(/^=\d+\.\d+\.\d+$/)
  }
})

it('keeps the libraries of whisper.cpp, whatever they are called, and clears away the rest', () => {
  const bin = mkdtempSync(join(tmpdir(), 'panda-win-helpers-'))
  try {
    const keep = [...WIN_HELPERS, 'ggml-base.dll', 'ggml-cpu-haswell.dll', 'ggml-vulkan.dll', 'whisper.dll'], go = ['old-audio.exe', 'panda-mac', 'whisper-server', 'x.dll.part', 'panda-mcp']
    for (const f of [...keep, ...go]) writeFileSync(join(bin, f), f)
    expect(clearStrays(bin, isWinHelper).sort()).toEqual([...go].sort())
    expect(readdirSync(bin).sort()).toEqual([...keep].sort())
    expect([...WIN_HELPERS].some(isLibrary)).toBe(false)
  } finally { rmSync(bin, { recursive: true, force: true }) }
})

it('panda-system knows every command the app gives it on Windows', () => {
  const main = read('panda-system/src/main.rs')
  for (const command of ['mic-apps', 'running-apps', 'browser-title', 'call-watch', 'held', 'escape-watch', 'dictation-sound', 'dictation-deliver', 'media-pause', 'media-resume', 'update-run']) expect(main).toContain(`Some("${command}")`)
  // src/main/signals.ts asks for rec-<cue>
  for (const cue of ['start', 'stop', 'trouble', 'call']) expect(read('panda-system/src/sound.rs')).toContain(`"rec-${cue}" => ("rec-${cue}.wav", false)`)
})

it('the relay for AI apps looks where the app puts its connection, and under its name', () => {
  const relay = read('panda-mcp-relay/src/main.rs')
  const pipe = mcpAddress('win32', 'C:\\profile', '0a1b')
  expect(relay).toContain(`r"${pipe.slice(0, -4)}"`)
  for (const file of [PIPE_FILE, LAUNCH_FILE]) expect(relay).toContain(`"${file}"`)
})
