import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Where the Windows installer puts Panda, and when its uninstaller stops: both empty the install folder. No NSIS compiler
 * is needed for this: the few instructions these functions use are run here, as NSIS has them, over a made-up disk. That
 * the file compiles is for the first build on Windows to say.
 */
const nsh = readFileSync(join(__dirname, '../build/installer.nsh'), 'utf8').replaceAll('\r\n', '\n')
const body = (start: string, end: string) => { const from = nsh.indexOf(`\n${start}\n`); expect(from, start).toBeGreaterThan(-1); return nsh.slice(from + start.length + 2, nsh.indexOf(`\n${end}\n`, from)).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith(';')) }
const words = (line: string) => [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2])
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
class Stop extends Error {}
const HALF = /^!define HALF_INSTALLED "([^"]+)"$/m.exec(nsh)![1]

/** files: every file on the disk. Windows' short names are left as they are. */
function machine(files: string[], vars: Record<string, string>) {
  const v: Record<string, string> = { $APPDATA: 'C:\\Users\\Panda\\AppData\\Roaming', ...vars }
  const below = (dir: string) => files.filter((f) => f.toLowerCase().startsWith(`${dir.toLowerCase()}\\`))
  const there = (path: string) => below(path).length > 0 || files.some((f) => same(f, path))
  const text = (s: string) => s.replaceAll('${HALF_INSTALLED}', HALF).replace(/\$(APPDATA|INSTDIR|R?\d)/g, (name) => v[name] ?? '')
  const lists: string[][] = []
  function run(lines: string[]): void {
    /** the line after the matching end; stop: words that end it on the same level */
    const skip = (from: number, stop: string[]) => { let depth = 0, i = from; for (;; i++) { const w = words(lines[i])[0]; if (!depth && stop.includes(w)) return i; if (w === '${If}' || w === '${DoWhile}') depth++; if (w === '${EndIf}' || w === '${Loop}') depth-- } }
    const holds = (w: string[]) => (w[0] === '${FileExists}' ? there(text(w[1])) : w[1] === '==' ? same(text(w[0]), text(w[2])) : w[1] === '!=' ? !same(text(w[0]), text(w[2])) : (() => { throw new Error(`not known: ${w.join(' ')}`) })())
    const loops: number[] = []
    for (let i = 0; i < lines.length; i++) {
      const w = words(lines[i])
      switch (w[0]) {
        case '${If}': {
          let yes = holds(w.slice(1))
          for (; /^\$\{(And|Or)If\}$/.test(words(lines[i + 1])[0]); i++) { const next = words(lines[i + 1]); yes = next[0] === '${AndIf}' ? yes && holds(next.slice(1)) : yes || holds(next.slice(1)) }
          if (!yes) i = skip(i + 1, ['${Else}', '${EndIf}'])
          break
        }
        case '${Else}': i = skip(i + 1, ['${EndIf}']); break
        case '${EndIf}': case 'ClearErrors': case 'FindClose': break
        case '${DoWhile}': if (holds(w.slice(1))) { if (loops.at(-1) !== i) loops.push(i) } else { loops.pop(); i = skip(i + 1, ['${Loop}']) } break
        case '${Loop}': i = loops.at(-1)! - 1; break
        case '${ExitDo}': { loops.pop(); let depth = 0; for (;; i++) { const x = words(lines[i])[0]; if (x === '${DoWhile}') depth++; if (x === '${Loop}' && depth-- === 0) break } break }
        case 'StrLen': v[w[1]] = String(text(w[2]).length); break
        case 'StrCpy': {
          const s = text(w[2]), max = Number(text(w[3] ?? '')), start = Number(text(w[4] ?? '')), from = start < 0 ? s.length + start : start
          const rest = from < 0 ? '' : s.slice(from)
          v[w[1]] = max ? rest.slice(0, max < 0 ? Math.max(0, rest.length + max) : max) : rest; break
        }
        // NSIS gives the two dots first, as Windows does
        case 'FindFirst': { const dir = text(w[3]).replace(/\\\*\.\*$/, ''), names = [...new Set(below(dir).map((f) => f.slice(dir.length + 1).split('\\')[0]))]; lists.push(names.length ? ['.', '..', ...names] : []); v[w[1]] = '1'; v[w[2]] = lists.at(-1)!.shift() ?? ''; break }
        case 'FindNext': v[w[2]] = lists.at(-1)!.shift() ?? ''; break
        case 'GetFullPathName': v[w[2]] = there(text(w[3])) ? text(w[3]) : ''; break
        case 'Call': run(body(`Function ${w[1]}`, 'FunctionEnd')); break
        case 'Return': return
        case 'Abort': case 'Quit': throw new Stop()
        case '!insertmacro': {
          if (w[1] !== 'within') break
          run(body('!macro within RESULT PATH FOLDER', '!macroend').map((l) => l.replaceAll('${RESULT}', w[2]).replaceAll('${PATH}', w[3]).replaceAll('${FOLDER}', w[4]))); break
        }
        case 'MessageBox': case 'SetErrorLevel': break
        default: throw new Error(`not known: ${lines[i]}`)
      }
    }
  }
  return { v, run, stops(lines: string[]) { try { run(lines); return false } catch (e) { if (e instanceof Stop) return true; throw e } } }
}

const DEFAULT = 'C:\\Users\\Panda\\AppData\\Local\\Programs\\Panda'
const PROFILE = 'C:\\Users\\Panda\\AppData\\Roaming\\Panda', LIBRARY = [`${PROFILE}\\panda.db`, `${PROFILE}\\meetings\\1\\me.ogg`, `${PROFILE}\\models\\llm\\a.gguf`]
/** the folder Panda goes into; undefined: the page does not take what was chosen */
function chosen(dir: string, files: string[] = LIBRARY) {
  const m = machine(files, { $INSTDIR: dir })
  if (m.stops(body('Function .onVerifyInstDir', 'FunctionEnd'))) return undefined
  // what the page after it does first
  const page = body('Function modelsPageCreate', 'FunctionEnd'), from = page.indexOf('StrCpy $0 $INSTDIR')
  expect(page.slice(from, from + 3)).toEqual(['StrCpy $0 $INSTDIR', 'Call programFolder', 'StrCpy $INSTDIR $0'])
  m.run(page.slice(from, from + 3)); const first = m.v.$INSTDIR
  // the page can be gone back to, and electron-builder looks once more
  m.run(page.slice(from, from + 3)); expect(m.v.$INSTDIR).toBe(first); expect(first.toLowerCase()).toContain('panda')
  return first
}

describe('the install folder holds nothing but Panda', () => {
  it.each([
    ['its own, not there yet', 'C:\\Users\\Panda\\AppData\\Local\\Programs\\Panda', [], undefined],
    ['its own on another disk, with a slash', 'D:\\panda\\', [], 'D:\\panda'],
    ['one without its name', 'D:\\Programs', ['D:\\Programs\\x.exe'], 'D:\\Programs\\Panda'],
    ['the models’ folder', 'D:\\PandaModels', ['D:\\PandaModels\\a.gguf'], 'D:\\PandaModels\\Panda'],
    ['the models’ folder while it is empty still', 'D:\\PandaModels', [], 'D:\\PandaModels\\Panda'],
    ['the documents of a person called Panda', 'C:\\Users\\Panda\\Documents', ['C:\\Users\\Panda\\Documents\\a.docx'], 'C:\\Users\\Panda\\Documents\\Panda'],
    ['a folder around the profile', 'C:\\Users\\Panda\\AppData', [], 'C:\\Users\\Panda\\AppData\\Panda'],
    ['one called Panda with other things in it', 'D:\\Panda', ['D:\\Panda\\bamboo.jpg'], 'D:\\Panda\\Panda'],
    ['one Panda is in already, whatever its name', 'D:\\Panda stuff', ['D:\\Panda stuff\\Uninstall Panda.exe', 'D:\\Panda stuff\\Panda.exe'], undefined],
    // the uninstaller is the last file to come, so an installation that broke off has none: the next one goes over it
    ['one an installation broke off in', DEFAULT, [`${DEFAULT}\\${HALF}`, `${DEFAULT}\\Panda.exe`, `${DEFAULT}\\icudtl.dat`], undefined],
    ['the same before the first file was there', DEFAULT, [`${DEFAULT}\\${HALF}`], undefined],
    ['the same in the folder Panda got in the chosen one', 'D:\\Programs', ['D:\\Programs\\x.exe', `D:\\Programs\\Panda\\${HALF}`, 'D:\\Programs\\Panda\\a.pak'], 'D:\\Programs\\Panda'],
    ['one with what an uninstaller could not remove', DEFAULT, [`${DEFAULT}\\resources\\bin\\panda-system.exe`], undefined],
    ['one of another program called Panda', 'D:\\Panda', ['D:\\Panda\\Panda.exe', 'D:\\Panda\\resources\\app.asar'], 'D:\\Panda\\Panda'],
  ])('%s', (_what, dir, files, goes) => { expect(chosen(dir, [...LIBRARY, ...files])).toBe(goes ?? dir) })
  it('is marked as Panda’s before the first file is written, and no more after the last', () => {
    const macro = (name: string) => body(`!macro ${name}`, '!macroend'), mark = `"$INSTDIR\\\${HALF_INSTALLED}"`
    expect(macro('customUnInstallCheck').slice(-4)).toEqual(['CreateDirectory "$INSTDIR"', `FileOpen $R1 ${mark} w`, 'FileClose $R1', 'ClearErrors'])
    expect(macro('customInstall').at(-1)).toBe(`Delete ${mark}`)
    // electron-builder asks for the first on every installation, before its files, and for the second after its uninstaller
    const theirs = (file: string) => readFileSync(join(__dirname, '../../node_modules/app-builder-lib/templates/nsis', file), 'utf8').replaceAll('\r\n', '\n')
    const section = theirs('installSection.nsh'), at = ['!insertmacro uninstallOldVersion SHELL_CONTEXT', '!insertmacro handleUninstallResult SHELL_CONTEXT', '!insertmacro installApplicationFiles', '!insertmacro customInstall'].map((line) => section.indexOf(line))
    expect(at[0]).toBeGreaterThan(-1); expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(theirs('include/installUtil.nsh')).toMatch(/\$\{if\} "\$rootKey_uninstallResult" == "SHELL_CONTEXT"\n\s+!ifmacrodef customUnInstallCheck\n\s+!insertmacro customUnInstallCheck\n/)
  })
  it.each([
    ['the profile', PROFILE, []], ['the folder of the profiles, where Panda’s is the profile', 'C:\\Users\\Panda\\AppData\\Roaming', []],
    ['the meetings', `${PROFILE}\\meetings`, []], ['the models', `${PROFILE.toLowerCase()}\\models\\`, []], ['a new one in the profile', `${PROFILE}\\app\\Panda`, []],
    ['both Panda and Panda in it hold something', 'D:\\Panda', ['D:\\Panda\\a', 'D:\\Panda\\Panda\\b']],
  ])('refused: %s', (_what, dir, files) => { expect(chosen(dir, [...LIBRARY, ...files])).toBeUndefined() })
  it('a models folder in it is refused, since an update would empty that too', () => {
    const leave = body('Function modelsPageLeave', 'FunctionEnd'), from = leave.findIndex((l) => l.includes('within')), refuse = leave.slice(from, leave.indexOf('${EndIf}', from) + 1)
    const refused = (models: string) => machine([], { $INSTDIR: 'D:\\Panda', $ModelsDir: models }).stops(refuse.map((l) => l.replaceAll('$ModelsDir', models)))
    expect(['D:\\Panda', 'd:\\panda\\models', 'D:\\Panda\\'].map(refused)).toEqual([true, true, true])
    expect(['D:\\PandaModels', 'D:\\', 'E:\\Panda'].map(refused)).toEqual([false, false, false])
  })
})

it('uninstalling, and the update that uninstalls first, stop where the library is in the install folder, below it or around it', () => {
  const macro = body('!macro customUnInstall', '!macroend'), guard = macro.slice(0, macro.indexOf('Quit') + 2)
  expect(guard.at(-1)).toBe('${EndIf}')
  const stops = (dir: string, files = LIBRARY) => machine([...files, `${dir}\\Uninstall Panda.exe`], { $INSTDIR: dir }).stops(guard)
  for (const dir of [PROFILE, PROFILE.toLowerCase(), 'C:\\Users\\Panda\\AppData\\Roaming', 'C:\\Users\\Panda', `${PROFILE}\\meetings`, `${PROFILE}\\models`]) expect(stops(dir), dir).toBe(true)
  for (const dir of ['C:\\Users\\Panda\\AppData\\Local\\Programs\\Panda', 'D:\\Panda', `${PROFILE} 2`]) expect(stops(dir), dir).toBe(false)
  // a library that was put there by hand, and none at all
  expect(stops('D:\\Panda', ['D:\\Panda\\panda.db'])).toBe(true); expect(stops(PROFILE, [`${PROFILE}\\settings.json`])).toBe(false)
})
