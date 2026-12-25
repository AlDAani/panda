import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
// @ts-expect-error plain script, no types
import { WIN_HELPERS } from '../scripts/winHelpers.mjs'
import { hookCallNames, type WatchLine } from '../src/main/callNames'
import { readCall } from '../src/main/callNames/parse'
import { captureArgs, encodeFrame, FrameParser, prepareAppend, type Frame } from '../src/main/capture'
import { createSignals } from '../src/main/detectSignals'
import { useCallApps } from '../src/main/detect'
import { createMedia } from '../src/main/media'
import { parseMicDevices } from '../src/main/micDevice'
import { QUIT_MARKER } from '../src/main/quitByUser'
import { AI_APP_ARG, startReason } from '../src/main/startReason'
import { heldKeys } from '../src/shared/dictation'
import { helperFile } from '../src/shared/platform'

const helper = vi.hoisted(() => ({ answer: '' }))
vi.mock('node:child_process', async (real) => ({ ...await real<typeof import('node:child_process')>(),
  spawn: () => { const child = { stderr: { on() {} }, on: (e: string, done: (code: number) => void) => { if (e === 'exit') queueMicrotask(() => done(0)); return child } }; return child },
  execFile: (_file: string, _args: string[], _o: object, done: (e: null, out: string) => void) => { queueMicrotask(() => done(null, helper.answer)) } }))

/** Both sides of what the app and its Windows programs say to each other. Nothing here starts one: the sources are compared. */
const root = join(__dirname, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n')
const rust = (path: string) => read(`native/${path}`)
const sources = readdirSync(join(root, 'src/main'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => read(join('src/main', f))).join('\n')
/** A json!(…) of a Rust source, found by how it begins, with values for the expressions in it. One it has no value for is no JSON, and fails */
function json(source: string, start: string, values: Record<string, unknown> = {}) {
  const from = source.indexOf(`json!(${start}`); expect(from, start).toBeGreaterThan(-1)
  let depth = 0, end = from + 5
  do { if (source[end] === '(') depth++; if (source[end] === ')') depth--; end++ } while (depth)
  let text = source.slice(from + 6, end - 1)
  for (const [expression, value] of Object.entries(values)) { expect(text).toContain(`: ${expression}`); text = text.replace(`: ${expression}`, () => `: ${JSON.stringify(value)}`) }
  return JSON.parse(text)
}
/** What a format!("…") writes, the same way: its braces in order */
function written(source: string, start: string, ...values: unknown[]) {
  const raw = [...source.matchAll(/"((?:\\.|[^"\\])*)"/g)].map((m) => m[1]).find((text) => text.startsWith(start)); expect(raw, start).toBeDefined()
  return raw!.replaceAll('\\"', '"').replace(/\{\{|\}\}|\{\}/g, (m) => (m === '{}' ? String(values.shift()) : m[0]))
}
const all = (text: string, find: RegExp) => [...new Set([...text.matchAll(find)].map((m) => m[1]))].sort()

/** Asked of a Mac only: its permissions, its calendar, its name, the notch, the Fn key, Apple's speech, its own reader of sound files, and what mutes other apps */
const MAC_SYSTEM = ['calendar-status', 'calendar-auth', 'calendars', 'events', 'permissions', 'ax-auth', 'media-auth', 'computer-name', 'display-notch', 'fn-watch', 'mic-watch', 'settings-watch', 'calendar-watch']
const MAC_AUDIO = ['mute-others', 'upload-length', 'upload-sound']

it('every command the app gives a helper is one the Windows helper has, or is known to be asked on a Mac alone', () => {
  const system = all(sources, /(?:[hH]elper\(|helperPath\(\), |watchKeys\(|macEvents\(|spawnHelperWatch\(helperPath, )\[?'([a-z-]+)'/g)
  const audio = all(sources, /(?:audioHelperPath\(\), |spawn\(binary, |execFile\(binary, )\['([a-z-]+)'/g).filter((c) => !system.includes(c) || c === 'mic-devices')
  const knows = { system: all(rust('panda-system/src/main.rs'), /^ {8}Some\("([a-z-]+)"\) =>/gm), audio: all(rust('panda-audio-win/src/main.rs').slice(0, rust('panda-audio-win/src/main.rs').indexOf('_ => fail(USAGE)')), /"([a-z]+(?:-[a-z]+)*)"(?= =>| \| "| if args)/g) }
  // the microphones come from the recorder there
  expect(system.filter((c) => !knows.system.includes(c) && !MAC_SYSTEM.includes(c))).toEqual(['mic-devices'])
  expect(audio.filter((c) => !knows.audio.includes(c) && !MAC_AUDIO.includes(c))).toEqual([])
  expect(knows.audio).toContain('mic-devices')
  // and the search above does find them
  for (const c of ['mic-apps', 'running-apps', 'browser-title', 'held', 'escape-watch', 'dictation-sound', 'dictation-deliver', 'media-pause', 'media-resume']) expect(system).toContain(c)
  for (const c of ['join', 'inspect', 'decode', 'speech-locales', 'speech-install']) expect(audio).toContain(c)
})

it('the recorder takes the words the app starts it with and says to it', () => {
  const main = rust('panda-audio-win/src/main.rs'), record = rust('panda-audio-win/src/record.rs'), capture = read('src/main/capture.ts')
  const given = captureArgs('C:\\m', { part: 2, startMs: 10, speech: 'en-US', mic: '{0.0.1}', micMuted: true }).filter((a) => a.startsWith('--'))
  expect(given).toHaveLength(6)
  for (const flag of given) expect(main).toContain(`"${flag}"`)
  for (const word of ['pause', 'resume', 'stop']) { expect(capture).toContain(`this.send('${word}')`); expect(record).toContain(`"${word}" =>`) }
  expect(capture).toContain("(muted ? 'mute ' : 'unmute ') + request")
  expect(record).toContain('c.starts_with("mute ") || c.starts_with("unmute ")')
  expect(capture).toContain("uid ? `mic ${uid}` : 'mic auto'"); expect(record).toContain('c.starts_with("mic ")'); expect(record).toContain('arg == "auto"')
})

it('each line of the recorder is one the app reads', () => {
  const texts = `${rust('panda-audio-win/src/out.rs')}\n${rust('panda-audio-win/src/record.rs')}`.split('#[cfg(test)]')[0] + rust('panda-audio-win/src/record.rs')
  // the text of a Rust string, with a value where one is filled in
  const line = (start: string, ...values: string[]) => {
    const raw = texts.split('\n').find((l) => l.includes(start)); expect(raw, start).toBeDefined()
    const plain = /r#"(.*?)"#/.exec(raw!)?.[1] ?? /"((?:\\.|[^"\\])*)"/.exec(raw!)![1].replaceAll('\\"', '"')
    return plain.replace(/\{id\}/, '7').replaceAll('{}', () => values.shift()!).replaceAll('{{', '{').replaceAll('}}', '}')
  }
  const hear = (text: string, body: Uint8Array = new Uint8Array()): Frame[] => new FrameParser().push(Buffer.concat([Buffer.from(`${text}\n`), body]))
  expect(hear(line('\\"t\\":\\"level\\"', '0.5', '0.25'))).toEqual([{ t: 'level', me: 0.5, them: 0.25 }])
  expect(hear(line('\\"t\\":\\"mic\\"', '"Mic"', 'null'))).toEqual([{ t: 'mic', uid: null, name: 'Mic' }])
  expect(hear(line('\\"t\\":\\"speech-off\\"'))).toEqual([{ t: 'speech-off' }])
  expect(hear(line('"t":"mic-muted"', 'true', '1200'))).toEqual([{ t: 'mic-muted', id: 7, muted: true, ms: 1200 }])
  const samples = encodeFrame({ t: 'pcm', track: 'them', ms: 40, samples: new Float32Array([0.5, -1]) })
  expect(hear(line('\\"t\\":\\"pcm\\"', '40', '2', '"them"'), samples.subarray(samples.indexOf(10) + 1))).toEqual([{ t: 'pcm', track: 'them', ms: 40, samples: new Float32Array([0.5, -1]) }])
  // those of a mic that does not start come from micretry.rs
  const codes = all(rust('panda-audio-win/src/record.rs') + rust('panda-audio-win/src/micretry.rs'), /(?:out::warn\(|pub const [A-Z]+: &str = )"([a-z-]+)"/g)
  expect(codes).toEqual(['device-changed', 'mic-back', 'mic-gone', 'mic-lost', 'no-mic', 'no-system-audio'])
  for (const code of codes) expect(hear(line('\\"t\\":\\"warn\\"', `"${code}"`))).toEqual([{ t: 'warn', code }])
})

it('the system helper ends a delivery with the numbers the app reads, waits for its word, and knows the names of its keys', () => {
  const clipboard = rust('panda-system/src/clipboard.rs'), ours = read('src/main/dictation/clipboard.ts')
  expect(clipboard).toContain('enum Transfer { Pasted = 0, Failed = 1, Copied = 2, Protected = 3 }')
  for (const said of ["code === 3) resolve('secure')", "code === 0 && approved === 'paste'", "code === 2 && approved ? 'copied'", "end('commit\\n')", "line === 'pasted'", "ready !== 'copy'"]) expect(ours).toContain(said)
  for (const heard of ['line.trim_end() != "commit"', '"pasted"', 'if will_paste { "paste" } else { "copy" }']) expect(clipboard).toContain(heard)
  expect(rust('panda-system/src/main.rs')).toContain('Some(mode @ ("paste" | "copy" | "copy-only"))')
  const win = rust('panda-system/src/win.rs')
  const keys = heldKeys('CommandOrControl+Control+Alt+Shift+Super+K', false).split(',')
  expect(new Set(keys)).toEqual(new Set(['ctrl', 'alt', 'shift', 'win']))
  for (const key of keys) expect(win).toContain(`"${key}" => Some(vec![`)
  expect(win).toContain('writeln!(stdout, "escape")')
  expect(rust('panda-system/src/main.rs')).toMatch(/"paused": media::pause\(\)[\s\S]*"resumed": media::resume/)
})

it('an update is handed over in one order, runs the installer without a window, and opens Panda as one that was updated', () => {
  expect(read('src/main/updaterWindows.ts')).toContain("['update-run', String(process.pid), fresh, own!, failed]")
  const update = rust('panda-system/src/update.rs')
  expect(update).toContain('let [pid, setup, app, failed] = args else')
  expect(update).toContain('.args(["/S", "--updated"])')
  expect(update.match(/\.arg\("--updated"\)/g)).toHaveLength(2)
  // from its own folder: the one the helper stands in is cleared away, and Windows keeps a folder that is in use
  expect(update).toContain('Command::new(app).arg("--updated").current_dir(Path::new(app).parent().unwrap_or(Path::new("."))).spawn()')
  // what the try before noted says nothing of this one
  const tidied = update.indexOf('let _ = std::fs::remove_file(failed);'); expect(tidied).toBeGreaterThan(-1); expect(tidied).toBeLessThan(update.indexOf('Command::new(setup)'))
  // the stand-ins of the check on Windows: only an installer that puts in another Panda has done something (update.rs, next)
  const smoke = rust('panda-system/smoke/windows.ps1')
  expect(smoke).toContain('$put = if ($writes) { "@echo rem>> `"$app`"`r`n" }'); expect(smoke).toContain("Set-Content $failed 'an old failure'")
  expect([...smoke.matchAll(/^Update '[^']+' "\$dir\\(\w+)\.\w+" (\S+) \$(\w+) \$(\w+)$/gm)].map((m) => m.slice(1))).toEqual([['good', '0', 'true', 'true'], ['idle', '0', 'false', 'false'], ['bad', '2', 'false', 'false'], ['gone', '$null', 'false', 'false']])
  expect(startReason({ argv: ['Panda.exe', '--updated'], env: {} })).toBe('update')
  // the installer's own word for an update (it makes ${isUpdated} of it); NSIS takes /S in capitals only
  expect(readFileSync(join(root, '../node_modules/app-builder-lib/out/targets/nsis/NsisTarget.js'), 'utf8')).toMatch(/flags\(\["updated",/)
})

it('the relay for AI apps goes by the marks and switches of the app', () => {
  const relay = rust('panda-mcp-relay/src/main.rs')
  expect(relay).toContain(`const QUIT_MARKER: &str = "${QUIT_MARKER}"`)
  expect(relay).toContain(`["--hidden", "${AI_APP_ARG}"]`)
  for (const kind of ['system', 'audio', 'mcp', 'whisper', 'parakeet'] as const) expect(WIN_HELPERS).toContain(helperFile(kind, 'win32'))
})

it('what the system helper says of the microphone, the tab and the players is what the app reads', async () => {
  const main = rust('panda-system/src/main.rs'), parse = rust('panda-system/src/parse.rs')
  const apps = [json(parse, '{ "bundleId"', { 'a.bundle_id': 'cpthost.exe', 'a.name': 'Zoom', 'a.pid': 42 }), json(parse, '{ "bundleId"', { 'a.bundle_id': 'chrome.exe', 'a.name': 'chrome', 'a.pid': 7 })]
  const said: Record<string, unknown> = { 'mic-apps': apps, 'browser-title': json(main, '{ "title"', { 'win::window_title(&args[1])': 'Meet - abc-defg-hij' }), 'running-apps': ['zoom.exe'],
    'media-pause': json(main, '{ "paused"', { 'media::pause()': ['Spotify.exe'] }) }
  expect(main).toContain('out(json!(win::running_apps(&args[1..])))'); expect(rust('panda-system/src/win.rs')).toMatch(/pub fn running_apps\(.*\) -> Vec<String>/)
  useCallApps('win32')
  const run = vi.fn(async (args: string[]) => said[args[0]])
  expect(await createSignals({ helper: run, events: async () => [] }).read(0)).toEqual({ micApps: [{ bundleId: 'cpthost.exe', name: 'Zoom', pid: 42 }, { bundleId: 'chrome.exe', name: 'chrome', pid: 7, title: 'Meet - abc-defg-hij' }], runningApps: ['zoom.exe'], events: [] })
  const media = createMedia({ helper: run, os: 'win32' }); await media.pause(); await media.resume()
  expect(run).toHaveBeenLastCalledWith(['media-resume', 'Spotify.exe'])
})

it('a reading of a call window is one the app finds the call and the names in', () => {
  const calls = rust('panda-system/src/wincalls.rs')
  // the keys of an element, by what the helper puts there
  const key = (value: string) => { const m = calls.split('\n').find((l) => l.includes(`.into(), json!(${value})`)); expect(m, value).toBeDefined(); return /insert\("(\w+)"/.exec(m!)![1] }
  const node = (role: string, name?: string, more: { help?: string; id?: string; classes?: string[]; kids?: object[] } = {}) => ({ [key('role')]: role, ...(name ? { [key('clip(&name)')]: name } : {}), ...(more.help ? { [key('clip(&help)')]: more.help } : {}),
    ...(more.id ? { [key('clip(&id)')]: more.id } : {}), ...(more.classes ? { [key('classes')]: more.classes } : {}), ...(more.kids ? { [key('out')]: more.kids } : {}) })
  // the one who talks is marked by a class, or else is the only one not muted, which counts beside the button that hangs up alone
  const call = (marked: boolean) => node('frame', undefined, { kids: [node('push button', 'Leave', { id: 'hangup-button' }),
    node('menu item', 'Anna Becker, Weekly, Unmuted, Context menu is available', { kids: [node('label', 'Anna Becker'), node('panel', undefined, marked ? { classes: ['vdi-frame-occlusion'] } : {})] }),
    // a name that is only in the help text
    node('menu item', undefined, { help: `Jonas Weber, Weekly, ${marked ? 'Unmuted' : 'Muted'}, Context menu is available`, kids: [node('label', 'Jonas Weber')] })] })
  for (const marked of [true, false]) expect(readCall('teams', [json(calls, '{ "title"', { title: 'Weekly | Microsoft Teams', tree: call(marked) })])).toMatchObject({ speaking: ['Anna Becker'], participants: ['Anna Becker', 'Jonas Weber'] })
  const tree = call(true)
  let clock = 1_000_000, emit!: (l: WatchLine) => void, begin!: (m: never) => void, heard!: (c: never, id: string) => void
  const names = hookCallNames({ store: { meeting: () => undefined, segments: () => [] } as never, myNames: () => [], transcribed: async () => {}, changed() {}, log() {}, now: () => clock, every: () => {},
    watch: (_ids, onLine) => { emit = onLine; return { stop() {} } }, onStart: (fn) => { begin = fn as never }, onStop() {}, onCapture: (fn) => { heard = fn as never } })
  begin({ id: 'm', app: 'Teams', startedAt: clock } as never)
  expect(heard).toBeDefined()
  const windows = [json(calls, '{ "title"', { title: 'Weekly | Microsoft Teams', tree })]
  for (const line of [json(calls, '{ "t": t, "app": id', { t: clock, id: 'ms-teams.exe', title: 'Weekly | Microsoft Teams', tree }), json(calls, '{ "t": t, "app": app', { t: clock + 400, app: 'ms-teams.exe', windows })]) emit(line)
  expect(names.callWindow('m')).toEqual({ goneMs: 0 }); expect(names.nameFor('m', 0, 600)).toBe('Anna Becker')
  // both ways of saying that there is none: out of sight it is still there, and gone it is gone
  const away = (line: object) => { for (const _ of [1, 2]) { clock += 1000; emit(line as WatchLine) } return names.callWindow('m') }
  expect(away(json(calls, '{ "t": t, "error": "no-call-window"', { t: clock }))).toEqual({ goneMs: 0 })
  expect(away(json(calls, '{ "t": t, "error": "slow-call-window"', { t: clock }))).toEqual({ goneMs: 0 })
  for (const why of all(calls, /if seen \{ "([a-z-]+)" \}/g).concat(all(calls, /else \{ "([a-z-]+)" \} \}\)/g))) { emit(json(calls, '{ "t": t, "app": app', { t: clock, app: 'ms-teams.exe', windows })); expect(away(json(calls, '{ "t": t, "error": if seen', { t: clock, 'if seen { "no-call-window" } else { "not-running" }': why }))).toEqual({ goneMs: 1000 }) }
})

it('the recorder’s list of microphones and the length of what is recorded are what the app reads', async () => {
  const device = (on: boolean, name: string, uid: string) => written(rust('panda-audio-win/src/main.rs'), '{{\\"default\\"', on, JSON.stringify(name), JSON.stringify(uid))
  const list = written(rust('panda-audio-win/src/main.rs'), '{{\\"devices\\":[{}]', [device(false, 'Line in', 'a'), device(true, 'Headset', 'b')].join(','))
  expect(parseMicDevices(JSON.parse(list))).toEqual([{ id: 'a', name: 'Line in', isDefault: false }, { id: 'b', name: 'Headset', isDefault: true }])
  helper.answer = written(rust('panda-audio-win/src/join.rs'), '{{\\"durationMs\\"', 4000, '"me":{}')
  const dir = mkdtempSync(join(tmpdir(), 'panda-contract-'))
  try { expect(await prepareAppend(dir)).toEqual({ part: 1, startMs: 4000 }) } finally { rmSync(dir, { recursive: true }) }
})
