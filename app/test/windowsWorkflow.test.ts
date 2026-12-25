import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { expect, it } from 'vitest'
// @ts-expect-error plain script, no types
import { ARTIFACT, JOB } from '../scripts/updateWin.mjs'
import { WINDOWS_ASSET } from '../src/shared/updateRules'

type Step = { name?: string; id?: string; uses?: string; run?: string; if?: string; env?: Record<string, string>; with?: Record<string, string> }
type Workflow = { on: Record<string, unknown>; permissions: Record<string, string>; jobs: Record<string, { env?: Record<string, string>; steps: Step[]; permissions?: unknown; 'continue-on-error'?: unknown }> }
const builder = createRequire(createRequire(import.meta.url).resolve('electron-builder/package.json'))
const yaml = createRequire(builder.resolve('app-builder-lib/package.json'))('js-yaml') as { load(text: string): Workflow }
const repo = join(__dirname, '../..'), folder = join(repo, '.github/workflows')
const text = readFileSync(join(folder, 'windows.yml'), 'utf8'), workflow = yaml.load(text)
const steps = workflow.jobs[JOB].steps, at = (part: string) => { const i = steps.findIndex(s => s.run?.includes(part)); expect(i, part).toBeGreaterThan(-1); return i }

it('is the only workflow, and starts by hand or from the branch windows-build', () => {
  expect(readdirSync(folder)).toEqual(['windows.yml'])
  expect(workflow.on).toEqual({ workflow_dispatch: null, push: { branches: ['windows-build'] } })
})

it('may only read, and publishes nothing', () => {
  expect(workflow.permissions).toEqual({ contents: 'read' })
  expect(Object.values(workflow.jobs).every(j => j.permissions === undefined)).toBe(true)
  expect(text).not.toMatch(/gh release|GITHUB_TOKEN|github\.token|id-token|--publish/)
})

it('runs without any secret: the two for a certificate are taken away again when they are empty', () => {
  expect([...text.matchAll(/secrets\.(\w+)/g)].map(m => m[1])).toEqual(['WINDOWS_CSC_LINK', 'WINDOWS_CSC_KEY_PASSWORD'])
  expect(steps[at('--pack')].run).toMatch(/^# .*\n\[ -n "\$CSC_LINK" \] \|\| unset CSC_LINK CSC_KEY_PASSWORD\n/)
})

it('takes every action at one exact commit', () => {
  const uses = Object.values(workflow.jobs).flatMap(j => j.steps).flatMap(s => s.uses ?? [])
  expect(uses.length).toBeGreaterThan(8)
  for (const u of uses) expect(u).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/)
})

it('builds and tests everything before the installer, and tries that one afterwards', () => {
  const order = ['node app/scripts/native.mjs', 'cargo test --release --locked', 'pnpm -r typecheck', 'pnpm -r test', 'electron-vite build', 'build.mjs --pack', 'engine-smoke.cjs', 'windows-install-check.mjs', 'windows-update-check.mjs', 'windows-installer-check.py', '--grep @everywhere'].map(at)
  expect(order).toEqual([...order].sort((a, b) => a - b))
  // a step may be left out only when the run was stopped, or when there is no installer to try
  for (const s of steps) if (s.if) expect(s.if).toMatch(/^\$\{\{ !cancelled\(\)( && steps\.installer\.outcome == 'success')? \}\}$/)
  expect(text).not.toContain('continue-on-error')
})

it('keeps the installer with its sha256 and what it was built from, under the name release.mjs asks for', () => {
  const kept = steps.findIndex(s => s.with?.name === ARTIFACT)
  expect(steps[kept].with).toMatchObject({ path: 'app/dist/windows', 'if-no-files-found': 'error' })
  expect(kept).toBe(at('build.mjs --pack') + 1)
  expect(steps[kept - 1].run).toContain(`sha256sum ${WINDOWS_ASSET} | tee ${WINDOWS_ASSET}.sha256`)
  expect(workflow.jobs[JOB].env?.INSTALLER).toBe(`app/dist/windows/${WINDOWS_ASSET}`)
})

it('gives the speech checks all they can be given', () => {
  for (const file of ['helpers-smoke.mjs', 'whisper-smoke.mjs', 'speed-check-smoke.mjs']) {
    const options = [...readFileSync(join(__dirname, '../scripts', file), 'utf8').matchAll(/'?([a-z-]+)'?: \{ type: '(?:string|boolean)'/g)].map(m => m[1])
    const calls = text.split('\n').join(' ').split('node ').filter(c => c.startsWith(`app/scripts/${file}`)).join(' ')
    expect(options.length, file).toBeGreaterThan(0)
    // how many threads is for trying by hand
    expect(options.filter(o => !new RegExp(`--${o}(?![a-z-])`).test(calls)), file).toEqual(file === 'whisper-smoke.mjs' ? ['threads'] : [])
  }
})

it('every file of ours it names is there', () => {
  const named = new Set([...text.matchAll(/\bapp\/(?:scripts|e2e|native)\/[\w./-]+\.(?:mjs|cjs|py|ps1|wav)\b/g)].map(m => m[0]).filter(f => !f.includes('.whisper-build')))
  expect(named.size).toBeGreaterThan(8)
  for (const f of named) expect(existsSync(join(repo, f)), f).toBe(true)
  for (const f of ['panda-mcp-relay/smoke/smoke.mjs', 'panda-audio-win/smoke/smoke.mjs', 'panda-system/smoke/windows.ps1']) { expect(text).toContain(f); expect(existsSync(join(repo, 'app/native', f))).toBe(true) }
})

it.each(['windows-install-check.mjs', 'windows-update-check.mjs', 'windows-installer-check.py'])('%s, which replaces and ends the Panda that is installed, starts on GitHub only', file => {
  const script = readFileSync(join(__dirname, '../scripts', file), 'utf8')
  const guard = script.search(/if .*GITHUB_ACTIONS.* !==? 'true'/)
  expect(guard).toBeGreaterThan(-1)
  expect(guard).toBeLessThan(script.search(/mkdirSync\(out|SHOTS\.mkdir/))
})
