import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const builder = readFileSync(join(__dirname, '../electron-builder.yml'), 'utf8')
const nsh = readFileSync(join(__dirname, '../build/installer.nsh'), 'utf8')

// a small C: drive: the installer asks where Panda goes and where its AI models go; nothing about it in the app
describe('Windows installer', () => {
  it('lets the person pick the install folder, still per user with no admin prompt', () => {
    expect(builder).toMatch(/oneClick: false/)
    expect(builder).toMatch(/allowToChangeInstallationDirectory: true/)
    expect(builder).toMatch(/perMachine: false/)
    expect(builder).toMatch(/include: build\/installer\.nsh/)
  })
  it('never offers "Anyone who uses this computer" (that one needs an admin): always just this person', () => {
    const body = nsh.match(/!macro customInstallMode\b([\s\S]*?)!macroend/)?.[1] ?? ''
    expect(body).toMatch(/StrCpy \$isForceCurrentInstall "1"/)
  })
  it('asks where the models go after the install folder, never on an update or when models already exist, and saves it where the app reads it', () => {
    expect(nsh).toContain('!macro customPageAfterChangeDir')
    expect(nsh).toContain('${If} ${Silent}')
    expect(nsh).toContain('$APPDATA\\Panda\\models\\*.*')
    // read by paths.ts, modelsFolder
    expect(nsh.match(/Function modelsPageLeave([\s\S]*?)FunctionEnd/)?.[1]).toMatch(/\n  FileOpen \$0 "\$APPDATA\\Panda\\models-dir\.txt" w\s+FileWriteWord \$0 0xFEFF\s+FileWriteUTF16LE \$0 "\$ModelsDir"\s+FileClose \$0\s+$/)
    expect(readFileSync(join(__dirname, '../src/main/paths.ts'), 'utf8')).toContain("installerWrote(join(userDataDir(), 'models-dir.txt'))")
  })
  it('the models page has its own heading, not the install folder page\'s', () => {
    const create = nsh.match(/Function modelsPageCreate([\s\S]*?)FunctionEnd/)?.[1] ?? ''
    expect(create).toMatch(/GetDlgItem \$\d \$HWNDPARENT 1037[\s\S]*WM_SETTEXT[\s\S]*AI models/)
    expect(create).toMatch(/GetDlgItem \$\d \$HWNDPARENT 1038[\s\S]*WM_SETTEXT/)
  })
  it('takes a models folder only when it can write a file there, not just when it exists (one under Program Files)', () => {
    const leave = nsh.match(/Function modelsPageLeave([\s\S]*?)FunctionEnd/)?.[1] ?? ''
    expect(leave).toMatch(/Call canWrite/)
    expect(leave).not.toMatch(/IfNot\} \$\{FileExists\} "\$ModelsDir\\\*\.\*"/)
    const check = nsh.match(/Function canWrite([\s\S]*?)FunctionEnd/)?.[1] ?? ''
    expect(check).toMatch(/FileOpen \$\d "\$\d\\[^"]+" w/)
    expect(check).toMatch(/Delete "/)
  })
  it('asks again on a reinstall when the saved models folder can not be written', () => {
    const create = nsh.match(/Function modelsPageCreate([\s\S]*?)FunctionEnd/)?.[1] ?? ''
    expect(create).toMatch(/FileReadUTF16LE/)
    expect(create).toMatch(/Call canWrite[\s\S]*Abort/)
    // the default picked then: the old choice goes, or the app would keep reading it
    const leave = nsh.match(/Function modelsPageLeave([\s\S]*?)FunctionEnd/)?.[1] ?? ''
    expect(leave).toMatch(/\$APPDATA\\Panda\\models"\s+Delete "\$APPDATA\\Panda\\models-dir\.txt"\s+Return/)
  })
  it('uninstalling, and the update that uninstalls first, stop before they empty a folder with a library in it', () => {
    const before = nsh.match(/!macro customUnInstall\r?\n([\s\S]*?)!macroend/)?.[1] ?? ''
    // which folders those are: installerFolders.test.ts. Nothing is removed before it is known
    expect(before).toMatch(/\$\{If\} \$\{FileExists\} "\$INSTDIR\\panda\.db"[\s\S]*\/SD IDOK\s+SetErrorLevel 3\s+Quit\s+\$\{EndIf\}\s/)
    expect(before.slice(0, before.indexOf('Quit'))).not.toMatch(/Delete|RMDir|Rename/)
    // the same name the app gives its library, and electron-builder asks for this macro before it removes anything
    expect(readFileSync(join(__dirname, '../src/main/database.ts'), 'utf8')).toContain("'panda.db'")
    const theirs = readFileSync(join(__dirname, '../../node_modules/app-builder-lib/templates/nsis/uninstaller.nsh'), 'utf8')
    expect(theirs.indexOf('!insertmacro customUnInstall\n')).toBeGreaterThan(-1)
    expect(theirs.indexOf('!insertmacro customUnInstall\n')).toBeLessThan(theirs.indexOf('RMDir /r $INSTDIR'))
    expect(theirs.indexOf('!insertmacro customUnInstall\n')).toBeLessThan(theirs.lastIndexOf('Call un.atomicRMDir'))
  })
  it('uninstalling takes along what Panda registered while it ran, and an update leaves it', () => {
    const body = nsh.match(/!macro customUnInstall\r?\n([\s\S]*?)!macroend/)?.[1] ?? '', gone = body.match(/\$\{IfNot\} \$\{isUpdated\}([\s\S]*?)\$\{EndIf\}/)?.[1] ?? ''
    expect(gone.trim().split(/\r?\n\s*/)).toEqual(['DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "${APP_ID}"',
      'DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run" "${APP_ID}"', 'DeleteRegKey HKCU "Software\\Classes\\panda"', 'ClearErrors'])
    // Electron keeps the sign-in entry under the id the app gives itself, and links under their scheme
    const main = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8'), id = /setAppUserModelId\('([^']+)'\)/.exec(main)?.[1]
    expect(builder).toMatch(new RegExp(`^appId: ${id}$`, 'm')); expect(main).toContain("app.setAsDefaultProtocolClient('panda')")
    expect(readFileSync(join(__dirname, '../src/main/loginItem.ts'), 'utf8')).toMatch(/WINDOWS_LOGIN = \{ args: \['--hidden'\] \}/)
  })
  it('writes down where it installed, in the way the app reads it', () => {
    expect(nsh.match(/!macro customInstall\r?\n([\s\S]*?)!macroend/)?.[1]).toMatch(/FileOpen \$0 "\$INSTDIR\\resources\\installed-in\.txt" w\s+FileWriteWord \$0 0xFEFF\s+FileWriteUTF16LE \$0 "\$INSTDIR"\s+FileClose \$0/)
    expect(readFileSync(join(__dirname, '../src/main/updaterWindows.ts'), 'utf8')).toContain("installerWrote(join(folder, 'resources', 'installed-in.txt'))")
  })
  it('says everything of its own in Russian too', () => {
    const said = [...nsh.matchAll(/!insertmacro inLanguage \$1 "([^"]+)" "([^"]+)"/g)]
    expect(said).toHaveLength(8)
    for (const [, en, ru] of said) { expect(en).not.toMatch(/[а-яё]/i); expect(ru).toMatch(/[а-яё]/i) }
    // and nothing a person sees goes past it
    for (const line of nsh.split(/\r?\n/)) if (/MessageBox|WM_SETTEXT|NSD_Create(Label|BrowseButton)|SelectFolderDialog/.test(line)) expect(line).toMatch(/"(STR:)?\$1"/)
    // the numbers are the same in both, and the README's
    const [, en, ru] = said.find(([, text]) => text.includes('GB'))!
    expect(/up to (\d+) GB/.exec(en)?.[1]).toBe(/до (\d+) ГБ/.exec(ru)?.[1]); expect(readFileSync(join(__dirname, '../../README.md'), 'utf8')).toContain(`до ${/до (\d+) ГБ/.exec(ru)?.[1]} ГБ`)
  })
  it('leaves no second copy of the installer on the disk', () => {
    expect(nsh).toMatch(/!macro customInstall\r?\n\s+Delete "\$LOCALAPPDATA\\\$\{APP_INSTALLER_STORE_FILE\}"\r?\n/)
  })
  it('every macro it adds is one the installed electron-builder still asks for', () => {
    const templates = join(__dirname, '../../node_modules/app-builder-lib/templates/nsis')
    const theirs = readdirSync(templates, { recursive: true, encoding: 'utf8' }).filter(f => /\.ns[hi]$/.test(f)).map(f => readFileSync(join(templates, f), 'utf8')).join('\n')
    const ours = [...nsh.matchAll(/^!macro (\w+)/gm)].map(m => m[1]).filter(name => !['inLanguage', 'within'].includes(name))
    expect(ours).toHaveLength(6)
    for (const name of ours) expect(theirs).toMatch(new RegExp(`!insertmacro ${name}\\s`))
  })
})
