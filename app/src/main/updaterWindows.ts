import { spawn } from './childProcess'
import { createHash } from 'node:crypto'
import { createReadStream, copyFileSync, existsSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { app } from 'electron'
import { say } from '../shared/say'
import { WINDOWS_ASSET, WINDOWS_LATEST, WINDOWS_LIST, windowsDownloadUrl, type Release } from '../shared/updateRules'
import { removeSoon } from './heldFile'
import { installerWrote } from './paths'
import { QUIT_MARKER } from './quitByUser'
import { Refused, type UpdatePlace } from './updatePlace'

/** what the installer leaves beside an installed Panda.exe; an unpacked copy has none and can't be replaced by it */
const UNINSTALLER = 'Uninstall Panda.exe'
/** a release that does not say how big the app is once it is unpacked */
const INSTALLED = 1.5 * 1024 ** 3

async function sameFile(file: string, r: Release): Promise<boolean> {
  if (!existsSync(file) || statSync(file).size !== r.size) return false
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file)) hash.update(bytes as Buffer)
  return hash.digest('hex') === r.sha256
}

/** one path in the one way Windows itself writes it: a short name (RUNNER~1) is the long one */
const real = (path: string) => { try { return realpathSync.native(path) } catch { return path } }
/** The installer goes to the folder it has on record. A Panda that was moved or copied by hand is not the one there. */
const installedHere = (folder: string) => { try { return real(installerWrote(join(folder, 'resources', 'installed-in.txt'))) === real(folder) } catch { return false } }
const inside = (folder: string, path: string) => { const way = relative(real(folder), real(path)); return !isAbsolute(way) && way.split(/[\\/]/)[0] !== '..' }

/**
 * Can this program be started at all? A company's rules or a virus scanner may refuse one that is not signed, and lies in
 * the profile. running-apps without a name looks for nothing and answers at once; a scanner may take its time first.
 */
const starts = (program: string) => new Promise<void>((resolve, reject) => {
  spawn(program, ['running-apps'], { stdio: 'ignore', windowsHide: true, timeout: 60_000 })
    .on('error', reject).on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${program} ended with ${code}`))))
})

/**
 * The whole installer, run without its window by a copy of panda-system once Panda has quit (native/panda-system,
 * update-run). It is not signed, so what it has to be is what the list on GitHub says of it.
 * program: undefined where this copy can't be replaced, as one the installer did not put where it is; helper: panda-system.exe of this Panda.
 * The installer ends every program under the folder it installs into. With the profile in there, that would be itself and
 * the copy of panda-system that waits to open Panda again, so such a Panda (build/installer.nsh) does not update itself.
 */
export function windowsPlace(program: string | undefined, helper: () => string, profile: string): UpdatePlace {
  const own = program && existsSync(join(dirname(program), UNINSTALLER)) && installedHere(dirname(program)) && !inside(dirname(program), profile) ? program : undefined
  const runner = (folder: string) => join(folder, 'panda-update.exe')
  return {
    own, file: WINDOWS_ASSET,
    list: (feed) => (feed ? `${feed}/${WINDOWS_LIST}` : WINDOWS_LATEST),
    asset: (v, feed) => (feed ? `${feed}/${v}.exe` : windowsDownloadUrl(v)),
    // the download, what the installer unpacks and keeps of it, and the app, on whichever disk each of them lies
    room: (r) => ({ bytes: 3 * r.size + (r.installed ?? INSTALLED), places: [tmpdir(), dirname(own!)] }),
    async allowed() {},
    async ready(setup) { return setup },
    async usable(dir, r) {
      const setup = join(dir, WINDOWS_ASSET)
      // read whole and compared again when Restart is pressed
      if (statSync(setup).size !== r.size) throw new Error('the installer is not whole')
      return setup
    },
    replaceable: () => true,
    async prepare(setup, r, folder) {
      // it may have lain here for days
      if (!await sameFile(setup, r)) throw new Refused('damaged', 'the installer is not what was released')
      // the installer replaces the program's folder, so what waits for it runs from another one
      copyFileSync(helper(), runner(folder))
      // asked while Panda is still open: once it has quit, nothing would be left to say so, or to open it again
      await starts(runner(folder))
    },
    swap({ fresh, folder, failed, profile }) {
      const child = spawn(runner(folder), ['update-run', String(process.pid), fresh, own!, failed], { cwd: folder, detached: true, stdio: 'ignore', windowsHide: true })
        .on('error', (e) => console.error('PANDA', 'the update was not started', e))
      child.unref()
      if (!child.pid) {
        // Panda is on its way out, and nobody else would open it again. It says there that the update did not go in
        try { writeFileSync(failed, 'the program that puts the update in place did not start') } catch (e) { console.warn('PANDA', 'the failed update could not be noted', e) }
        app.relaunch({ args: ['--updated'] })
        return
      }
      // no AI app opens Panda while its files are exchanged; the start after the update takes the mark away
      try { writeFileSync(join(profile, QUIT_MARKER), '') } catch (e) { console.warn('PANDA', 'the mark that keeps AI apps away was not written', e) }
    },
    tellFailure: (v) => ({ title: say(`Panda ${v} didn’t install`, `Panda ${v} не установилась`), body: say('This version still works. Click to see what to do.', 'Эта версия работает как раньше. Нажмите, чтобы посмотреть, что делать.'), to: 'updates' }),
    async remove(path) { await removeSoon(path).catch((e) => console.warn('PANDA', 'an old download could not be removed', e.message)) },
  }
}
