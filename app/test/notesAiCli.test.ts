import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearLeftovers, cliLlm } from '../src/main/notesAi/cli'
import { NotesAiError } from '../src/main/notesAi/error'

const folder = vi.hoisted(() => ({ rm: undefined as undefined | ((path: string) => Promise<void>), made: [] as string[] }))
vi.mock('node:fs', async (real) => { const fs = await real<typeof import('node:fs')>(); return { ...fs, mkdtempSync: (start: string) => { const dir = fs.mkdtempSync(start); if (start.endsWith('panda-ai-')) folder.made.push(dir); return dir } } })
vi.mock('node:fs/promises', async (real) => { const fs = await real<typeof import('node:fs/promises')>(); return { ...fs, rm: (path: string, o: object) => (folder.rm ?? ((p) => fs.rm(p, o)))(path) } })

// Stand-ins for the claude and codex commands: never the real ones, which would use the person's account.
// Each writes down how it was run, then answers the way the real one does.
const dirs: string[] = []
// The folder of a run goes only when its program has ended, a moment after the answer. A test is over when they are gone, or
// the next one would find them; stays: those a test keeps from being removed
const stays = new Set<string>()
afterEach(async () => {
  try { await vi.waitFor(() => expect(folder.made.filter((d) => existsSync(d) && !stays.has(d))).toEqual([]), 10_000) } finally {
    folder.rm = undefined; vi.unstubAllGlobals(); vi.unstubAllEnvs()
    for (const d of [...stays, ...folder.made.splice(0), ...dirs.splice(0)]) rmSync(d, { recursive: true, force: true })
    stays.clear()
  }
})
function fake(name: string, body: string) {
  const dir = mkdtempSync(join(tmpdir(), 'panda-cli-'))
  dirs.push(dir)
  const file = join(dir, name)
  writeFileSync(file, `#!/usr/bin/env node
const fs = require('node:fs')
let input = ''
process.stdin.on('data', (c) => { input += c })
process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(join(dir, 'ran.json'))}, JSON.stringify({ args: process.argv.slice(2), input, cwd: process.cwd(), path: process.env.PATH }))
  ${body}
})
`)
  chmodSync(file, 0o755)
  const ran = () => JSON.parse(readFileSync(join(dir, 'ran.json'), 'utf8')) as { args: string[]; input: string; cwd: string; path: string }
  return { file, dir, ran }
}
const line = (o: object) => `process.stdout.write(${JSON.stringify(JSON.stringify(o) + '\n')});`
const delta = (text: string) => line({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } })
const plain = async (p: Promise<unknown>) => { const e = await p.catch((x) => x); expect(e).toBeInstanceOf(NotesAiError); return (e as Error).message }

describe.skipIf(process.platform === 'win32')('a command-line AI', () => {
  it('Claude Code: the prompt on stdin, print mode with no tools, the answer streamed as it is written', async () => {
    const { file, dir, ran } = fake('claude', [
      line({ type: 'system', subtype: 'init' }),
      line({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } } }),
      delta('We ship '), delta('Tuesday.'),
      line({ type: 'result', subtype: 'success', is_error: false, result: 'We ship Tuesday.' }),
    ].join('\n'))
    const tokens: string[] = []
    expect(await cliLlm({ kind: 'claude', file }).chat('Notes?', (t) => tokens.push(t), { before: ['Earlier?', 'Yes.'] })).toBe('We ship Tuesday.')
    expect(tokens).toEqual(['We ship ', 'Tuesday.'])
    const r = ran()
    expect(r.args).toEqual(expect.arrayContaining(['-p', '--output-format', 'stream-json', '--include-partial-messages', '--tools', '', '--strict-mcp-config', '--no-session-persistence']))
    // the earlier turn goes first, then the question
    expect(r.input.indexOf('Earlier?')).toBeLessThan(r.input.indexOf('Yes.'))
    expect(r.input.endsWith('Notes?')).toBe(true)
    // run from an empty folder of its own, which is gone after
    expect(r.cwd).not.toBe(process.cwd())
    expect(existsSync(r.cwd)).toBe(false)
    // its own folder comes first on the path, so a node or bun it was installed with is found from a Mac app
    expect(r.path.split(':')[0]).toBe(dir)
  })

  it('Claude Code not signed in says so in plain words', async () => {
    const { file } = fake('claude', `${line({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' })} process.exit(1)`)
    expect(await plain(cliLlm({ kind: 'claude', file }).chat('hi', () => {}))).toBe('Claude Code isn’t signed in. Sign in to Claude Code, then try again.')
  })

  it('another failure shows what the command said', async () => {
    const { file } = fake('claude', `process.stderr.write('Error: rate limited, try later\\n'); process.exit(2)`)
    expect(await plain(cliLlm({ kind: 'claude', file }).chat('hi', () => {}))).toBe('Claude Code couldn’t answer: Error: rate limited, try later')
  })

  it('Codex: exec with the prompt on stdin, nothing written or run, the last message read back', async () => {
    const { file, ran } = fake('codex', `
      const args = process.argv.slice(2)
      fs.writeFileSync(args[args.indexOf('-o') + 1], 'We ship Tuesday.')
      process.stderr.write('codex is thinking\\n')`)
    const tokens: string[] = []
    expect(await cliLlm({ kind: 'codex', file }).chat('Notes?', (t) => tokens.push(t))).toBe('We ship Tuesday.')
    expect(tokens).toEqual(['We ship Tuesday.'])
    const r = ran()
    expect(r.args.slice(0, 1)).toEqual(['exec'])
    expect(r.args).toEqual(expect.arrayContaining(['--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '--disable', 'shell_tool', '-']))
    expect(r.input).toBe('Notes?')
  })

  it('Codex not signed in says so', async () => {
    const { file } = fake('codex', `process.stderr.write('Error: 401 Unauthorized: not logged in. Run codex login\\n'); process.exit(1)`)
    expect(await plain(cliLlm({ kind: 'codex', file }).chat('hi', () => {}))).toBe('Codex isn’t signed in. Sign in to Codex, then try again.')
  })

  it('one that takes too long is stopped, with a plain reason', async () => {
    const { file } = fake('claude', `setTimeout(() => {}, 60_000)`)
    expect(await plain(cliLlm({ kind: 'claude', file, timeoutMs: 300 }).chat('hi', () => {}))).toBe('Claude Code took too long to answer.')
  })

  it('a stop ends it quietly with what was written so far', async () => {
    const ac = new AbortController()
    const { file } = fake('claude', `${delta('Half ')} setTimeout(() => {}, 60_000)`)
    expect(await cliLlm({ kind: 'claude', file, signal: ac.signal }).chat('hi', () => ac.abort())).toBe('Half ')
  })

  it('a stop leaves no folder behind, also when Panda quits the next moment, before the program has ended', async () => {
    const ac = new AbortController(), { file, ran } = fake('codex', `const a = process.argv.slice(2); fs.writeFileSync(a[a.indexOf('-o') + 1], 'what was said'); setTimeout(() => {}, 60_000)`)
    const answer = cliLlm({ kind: 'codex', file, signal: ac.signal }).chat('hi', () => {})
    await vi.waitFor(() => expect(existsSync(join(ran().cwd, 'answer.txt'))).toBe(true), 10_000)
    ac.abort(); expect(existsSync(ran().cwd)).toBe(false); expect(await answer).toBe('')
  })

  // Windows keeps the folder a program stands in. An answer that waited for it kept every other summary and question waiting too
  it('a stop and a timeout end it even when its folder can’t be removed, which is not tried while the program runs', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const running: boolean[] = []
    const { file, dir } = fake('claude', `fs.writeFileSync(__dirname + '/pid', String(process.pid)); ${delta('Half ')} setTimeout(() => {}, 60_000)`)
    folder.rm = async (path) => {
      stays.add(path)
      try { process.kill(Number(readFileSync(join(dir, 'pid'), 'utf8')), 0); running.push(true) } catch { running.push(false) }
      throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
    }
    const ac = new AbortController()
    expect(await cliLlm({ kind: 'claude', file, signal: ac.signal }).chat('hi', () => ac.abort())).toBe('Half ')
    await vi.waitFor(() => expect(running).toEqual([false]))
    expect(await plain(cliLlm({ kind: 'claude', file, timeoutMs: 500 }).chat('hi', () => {}))).toBe('Claude Code took too long to answer.')
    await vi.waitFor(() => expect(running).toEqual([false, false]))
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })

  it('on Windows the whole tree is ended: an npm .cmd is cmd.exe, and the program its child', async () => {
    const { file, dir } = fake('claude', `${delta('Half ')} setTimeout(() => {}, 60_000)`), asked = join(dir, 'taskkill.json')
    writeFileSync(join(dir, 'taskkill'), `#!/bin/sh\necho "$@" > '${asked}'\nkill -9 "$2"\n`); chmodSync(join(dir, 'taskkill'), 0o755)
    vi.stubEnv('PATH', `${dir}:${process.env.PATH}`)
    vi.stubGlobal('process', new Proxy(process, { get: (o, key) => (key === 'platform' ? 'win32' : Reflect.get(o, key)) }))
    const ac = new AbortController(); let stays: boolean | undefined
    expect(await cliLlm({ kind: 'claude', file, signal: ac.signal }).chat('hi', () => { ac.abort(); stays = existsSync(folder.made.at(-1)!) })).toBe('Half ')
    // half of it gone would be no better than all of it there: the program still runs
    expect(stays).toBe(true)
    await vi.waitFor(() => expect(readFileSync(asked, 'utf8')).toMatch(/^\/PID \d+ \/T \/F\n$/))
  })
  it('and where taskkill can’t, the program is ended all the same', async () => {
    const { file, dir } = fake('claude', `fs.writeFileSync(__dirname + '/pid', String(process.pid)); ${delta('Half ')} setTimeout(() => {}, 60_000)`)
    writeFileSync(join(dir, 'taskkill'), '#!/bin/sh\nexit 1\n'); chmodSync(join(dir, 'taskkill'), 0o755)
    vi.stubEnv('PATH', `${dir}:${process.env.PATH}`)
    vi.stubGlobal('process', new Proxy(process, { get: (o, key) => (key === 'platform' ? 'win32' : Reflect.get(o, key)) }))
    const ac = new AbortController()
    expect(await cliLlm({ kind: 'claude', file, signal: ac.signal }).chat('hi', () => ac.abort())).toBe('Half ')
    const pid = Number(readFileSync(join(dir, 'pid'), 'utf8')); await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), 5000)
  })
  it('a folder that a quit left behind goes at a later start, and one that may be in use stays', async () => {
    const own = mkdtempSync(join(tmpdir(), 'panda-cli-')); dirs.push(own); vi.stubEnv('TMPDIR', own); vi.stubEnv('TEMP', own)
    const [old, young, other] = ['panda-ai-', 'panda-ai-', 'panda-cli-'].map((start) => mkdtempSync(join(tmpdir(), start))); stays.add(young); expect(old).toContain(own)
    mkdirSync(join(old, 'more')); writeFileSync(join(old, 'answer.txt'), 'what was said')
    const hour = Date.now() / 1000 - 3600; for (const d of [old, other]) utimesSync(d, hour, hour)
    await clearLeftovers(); expect([old, young, other].map(existsSync)).toEqual([false, true, true])
  })

  it('one that was uninstalled says so', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'panda-cli-')); dirs.push(dir)
    expect(await plain(cliLlm({ kind: 'codex', file: join(dir, 'codex') }).chat('hi', () => {}))).toBe('Codex isn’t on this computer anymore.')
  })

  it('leaves no folder behind, also where it could not be started', async () => {
    const { file, dir, ran } = fake('codex', `const a = process.argv.slice(2); fs.writeFileSync(a[a.indexOf('-o') + 1], 'ok')`)
    await cliLlm({ kind: 'codex', file }).chat('hi', () => {})
    expect(ran().cwd).toMatch(/panda-ai-/); expect(existsSync(ran().cwd)).toBe(false)
    const removed: string[] = [], none = join(dir, 'none'); writeFileSync(none, 'no program'); folder.rm = async (path) => { rmSync(path, { recursive: true }); removed.push(path) }
    await plain(cliLlm({ kind: 'codex', file: none }).chat('hi', () => {}))
    await vi.waitFor(() => expect(removed).toHaveLength(1))
  })
})
