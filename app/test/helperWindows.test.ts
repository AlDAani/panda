import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

/** Without windowsHide Windows opens a black console window for every program Panda starts, some of them for as long as a call lasts. */
const main = join(__dirname, '../src/main')
/** never started on Windows, by the program */
const ELSEWHERE = ["'/bin/sh'", "'/usr/bin/defaults'", "'dbus-send'", "'dbus-monitor'", "'id'", "'ps'"]
/** Apple's speech, asked on a Mac only; and the terminal the person signs in to Claude Code or Codex with, which is there to be seen */
const EXEMPT = ['asr/appleSpeech.ts', 'notesAi/signIn.ts']

function calls(source: string): string[] {
  return [...source.matchAll(/(?<![.\w])(?:spawn|spawnSync|execFile|execFileSync|exec|execSync|fork)\((?!\))/g)].map((m) => {
    let depth = 0, end = m.index + m[0].length - 1
    do { if (source[end] === '(') depth++; if (source[end] === ')') depth--; end++ } while (depth)
    return source.slice(m.index, end)
  })
}

it('every program the app starts on Windows starts without a console window', () => {
  const found = readdirSync(main, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => f.replaceAll('\\', '/'))
    .map((file) => ({ file, source: readFileSync(join(main, file), 'utf8') })).filter(({ source }) => /from '(node:child_process|(\.\.?\/)+childProcess)'/.test(source))
    .flatMap(({ file, source }) => calls(source).map((call) => ({ file, call })))
  const open = found.filter(({ file, call }) => !EXEMPT.includes(file) && !ELSEWHERE.some((p) => call.split('(')[1].startsWith(p)) && !call.includes('windowsHide: true'))
  expect(open).toEqual([])
  // and the search does find them, the exempt ones too
  for (const file of ['callNames/watch.ts', 'micWatch.ts', 'dictation/paste.ts', 'capture.ts', 'calendar.ts', 'asr/server.ts', 'notesAi/cli.ts', 'updaterWindows.ts', ...EXEMPT]) expect(found.map((f) => f.file)).toContain(file)
})

it('and one that Windows refuses to start is an event to its caller, not a throw (childProcess.ts)', () => {
  // these start theirs inside a promise or a try, which fails as well, or on a Mac or Linux only
  const PROMISED = ['calendar.ts', 'zip.ts', 'user.ts', 'asr/server.ts', 'asr/backfill.ts', 'asr/appleSpeech.ts', 'companion/deviceName.ts', 'updaterMac.ts', 'linuxIconTheme.ts', 'tray.ts', 'preview.ts']
  const direct = readdirSync(main, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.ts') && f !== 'childProcess.ts' && /import \{[^}]*\b(spawn|execFile|execFileSync)\b[^}]*\} from 'node:child_process'/.test(readFileSync(join(main, f), 'utf8')))
  expect(direct.sort()).toEqual(PROMISED.sort())
})
