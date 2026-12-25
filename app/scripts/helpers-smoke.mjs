#!/usr/bin/env node
// Runs the helpers of an installed Windows Panda from its own folder, the way the app does (no shell):
//   node scripts/helpers-smoke.mjs --resources <install>/resources
// The recorder answers each subcommand and records a few seconds (from whatever devices the runner has), and the system and
// AI apps helpers start. scripts/whisper-smoke.mjs has the speech programs transcribe.
// It writes to the clipboard, so it is not for a computer someone is working on.
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values: a } = parseArgs({ options: { resources: { type: 'string' } } })
if (!a.resources) { console.error('--resources is needed'); process.exit(2) }
const bin = (name) => join(a.resources, 'bin', `${name}.exe`)
let failures = 0
const check = (ok, what, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `: ${detail}` : ''}`); if (!ok) failures++ }
const json = (s) => { try { return JSON.parse(s) } catch { return undefined } }
const run = (exe, args, env = {}) => spawnSync(exe, args, { encoding: 'utf8', timeout: 60_000, windowsHide: true, env: { ...process.env, ...env } })

for (const name of ['panda-audio', 'panda-system', 'panda-mcp']) check(existsSync(bin(name)), `${name} is installed`, bin(name))
check(existsSync(join(a.resources, 'dict', 'words')), 'the word list is installed')
// without dictation's two panda-system plays the system's sounds instead; without a recording's four it plays nothing
check(['dictation-start', 'dictation-done', 'rec-start', 'rec-stop', 'rec-trouble', 'rec-call'].every((cue) => existsSync(join(a.resources, 'sounds', `${cue}.wav`))), 'the sounds are installed')
check(existsSync(bin('whisper-server')), 'whisper-server is installed', bin('whisper-server'))
check(existsSync(bin('parakeet-server')), 'parakeet-server is installed', bin('parakeet-server'))
check(run(bin('parakeet-server'), ['--help']).status === 0, 'parakeet-server starts')
check(existsSync(join(a.resources, 'vad', 'ggml-silero-v6.2.0.bin')), 'the VAD model is installed')
const libs = readdirSync(join(a.resources, 'bin')).filter((f) => /^ggml.*\.dll$/.test(f))
check(libs.some((f) => /cpu/i.test(f)), "whisper-server's CPU backends are installed", libs.join(' '))

const audio = bin('panda-audio')
const locales = run(audio, ['speech-locales'])
check(locales.status === 0 && json(locales.stdout)?.available === false, 'panda-audio speech-locales: no Apple speech here', locales.stdout.trim())
const mics = run(audio, ['mic-devices'])
check(mics.status === 0 && Array.isArray(json(mics.stdout)?.devices), 'panda-audio mic-devices', mics.stdout.trim() || mics.stderr.trim())
const usage = run(audio, [])
check(usage.status !== 0 && /usage/i.test(usage.stderr), 'panda-audio without a command says how to use it')

// a few seconds of recording, then stop on stdin like the app
const dir = mkdtempSync(join(tmpdir(), 'panda-rec-'))
const rec = await new Promise((done) => {
  const child = spawn(audio, ['record', '--dir', dir], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  let out = ''
  child.stdout.on('data', (d) => { out += d.toString('latin1') })
  child.stderr.on('data', (d) => process.stderr.write(`  panda-audio: ${d}`))
  setTimeout(() => child.stdin.write('stop\n'), 3000)
  const kill = setTimeout(() => child.kill(), 20_000)
  child.on('exit', (code) => { clearTimeout(kill); done({ code, levels: (out.match(/"t":"level"/g) ?? []).length, mic: /"t":"mic"/.test(out) }) })
})
check(rec.code === 0, 'panda-audio record stops cleanly on "stop"', `exit ${rec.code}`)
check(rec.levels >= 15, 'panda-audio record sends sound levels', `${rec.levels} in 3 s`)
check(rec.mic, 'panda-audio record says which mic it uses')

const sys = run(bin('panda-system'), ['running-apps', 'no-such-app.exe'])
check(sys.status === 0 && Array.isArray(json(sys.stdout)), 'panda-system running-apps', sys.stdout.trim() || sys.stderr.trim())
// a dictation's text reaches the clipboard (Windows counts closing the clipboard as more changes, so
// every dictation read its own write as someone else's and failed). No window has focus here, so it copies, not pastes.
const deliver = spawnSync(bin('panda-system'), ['dictation-deliver', 'copy-only'], { input: '"dictated in the smoke test"\ncommit\n', encoding: 'utf8', timeout: 30_000, windowsHide: true })
check(deliver.status === 2, 'panda-system dictation-deliver copies (exit 2)', `exit ${deliver.status} ${deliver.stdout.trim()}`)
const apps = run(bin('panda-system'), ['mic-apps'])
check(Array.isArray(json(apps.stdout)) || apps.status !== 0, 'panda-system mic-apps answers', apps.stdout.trim() || `exit ${apps.status}`)
// nothing to talk to: the relay must say so and end, not hang. A copy away from the install folder, so it can't find
// and start the installed Panda (it looks next to itself)
const relay = join(mkdtempSync(join(tmpdir(), 'panda-mcp-')), 'panda-mcp.exe')
copyFileSync(bin('panda-mcp'), relay)
const mcp = spawnSync(relay, [], { input: '', encoding: 'utf8', timeout: 90_000, windowsHide: true, env: { ...process.env, PANDA_USER_DATA: mkdtempSync(join(tmpdir(), 'panda-p-')) } })
check(mcp.status === 1 && mcp.stderr.trim().length > 0, 'panda-mcp ends with words when Panda is not open', mcp.stderr.trim().split('\n')[0])

console.log(failures ? `${failures} failed` : 'all passed')
process.exit(failures ? 1 : 0)
