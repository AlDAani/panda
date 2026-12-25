import { dirname, join } from 'node:path'
import { databaseFile, LibraryAway } from './database'
import { loadSettings } from './settings'
import { tryAgain } from './startQuestion'
import { openStore, type Store } from './store'
import { say } from '../shared/say'
import type { StartReason } from './startReason'

/**
 * databaseFile; while the disk the library is on is away, the person is asked to connect it. undefined: not now, so this
 * Panda quits, having made nothing. The app has not set its language yet.
 */
export function findLibrary(dir: string, started: StartReason): string | undefined {
  for (;;) {
    try { return databaseFile(dir) } catch (e) {
      if (!(e instanceof LibraryAway)) throw e
      console.warn('PANDA', e.message)
      if (!tryAgain(started, () => ({
        message: say('Panda can’t reach your notes', 'Panda не может открыть ваши заметки'),
        // the folder, for the file may still have the name of the app Panda came from; the log has the whole path
        detail: say(`The file with them belongs in the folder ${dirname(e.target)}. Connect that disk, or put the file back, and try again. Nothing was changed.`,
          `Файл с ними должен лежать в папке ${dirname(e.target)}. Подключите этот диск или верните файл на место и попробуйте снова. Ничего не изменилось.`),
      }), loadSettings(join(dir, 'settings.json')))) return undefined
    }
  }
}

/** SQLite's own numbers: busy and locked, as another program keeps a transaction open in it; can't open, as Windows says of a file held for itself alone */
const BUSY = 5, LOCKED = 6, CANT_OPEN = 14
const reason = (e: unknown) => ((e as { errcode?: number } | null)?.errcode ?? 0) & 0xff

/**
 * The library, opened. One that another program holds (a backup, a sync, a look into it by hand) is waited for, ten
 * seconds as for the settings, and then the person is asked. undefined: not now, so this Panda quits.
 */
export function openLibrary(file: string, started: StartReason, settings: string, patienceMs = 10_000, os: string = process.platform): Store | undefined {
  for (let until = Date.now() + patienceMs; ;) {
    try { return openStore(file, patienceMs) } catch (e) {
      const why = reason(e)
      if (![BUSY, LOCKED, CANT_OPEN].includes(why)) throw e
      // SQLite waits for a lock by itself (openStore), but not for a file Windows does not open
      if (why === CANT_OPEN && os === 'win32' && Date.now() < until) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); continue }
      console.warn('PANDA', 'the library can not be opened', e)
      if (!tryAgain(started, () => ({
        message: say('Panda can’t open your notes', 'Panda не может открыть ваши заметки'),
        detail: say(`Another program may be using the file ${file}, a backup for example. Wait a moment and try again. Your notes are safe.`,
          `Файл ${file}, возможно, занят другой программой, например резервным копированием. Подождите немного и попробуйте снова. Заметки целы.`),
      }), loadSettings(settings))) return undefined
      until = Date.now() + patienceMs
    }
  }
}
