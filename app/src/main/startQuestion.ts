import { app, dialog } from 'electron'
import { join } from 'node:path'
import { heldFile } from './heldFile'
import { systemLocale } from './locale'
import { isFake, userDataDir } from './paths'
import { relaunchOptions } from './relaunch'
import { localeOf, type Settings } from './settings'
import { setLanguage } from '../shared/i18n'
import { say } from '../shared/say'
import type { StartReason } from './startReason'

/**
 * Panda can't go on starting: "Try again" (true) or "Quit Panda". Nothing is on screen yet, so this is all there is to
 * see of it. An AI app's start and a hidden run have nobody to ask, and quit. words: asked for once the language is set.
 */
export function tryAgain(started: StartReason, words: () => { message: string; detail: string }, settings: Settings = {}): boolean {
  if (started === 'ai-app' || isFake() || process.env.PANDA_BACKGROUND === '1') return false
  setLanguage(localeOf(settings, systemLocale()))
  return dialog.showMessageBoxSync({
    type: 'warning', buttons: [say('Try again', 'Попробовать снова'), say('Quit Panda', 'Завершить Panda')], defaultId: 0, cancelId: 1, ...words(),
  }) === 0
}

/**
 * The start broke off halfway. A Panda left like that has no window and no icon, keeps the next one from starting, and
 * never recovers: it says so, and this one ends whatever is answered. Not app.quit(): what would hold a quit back or
 * tidy up after it may not be there yet. open: its window is there already, so the notes can be read, and it goes on
 * with what it has: a fault that comes back at every start would keep the person from them for good.
 */
export function startFailed(e: unknown, started: StartReason, open = false) {
  console.error('APP', 'the start broke off', e)
  if (open) return
  const { path, dest } = (e ?? {}) as { path?: string; dest?: string }, file = dest ?? path
  const again = tryAgain(started, () => ({
    message: say('Panda couldn’t start', 'Не удалось запустить Panda'),
    detail: heldFile(e) && file
      ? say(`Another program is using the file ${file}, a backup or an antivirus for example. Wait a moment and try again.`,
        `Файл ${file} занят другой программой, например резервным копированием или антивирусом. Подождите немного и попробуйте снова.`)
      : say(`What went wrong: ${e instanceof Error ? e.message : String(e)}. More about it is in the file ${join(userDataDir(), 'logs', 'main.log')}.`,
        `Причина: ${e instanceof Error ? e.message : String(e)}. Подробности в файле ${join(userDataDir(), 'logs', 'main.log')}.`),
  }))
  if (again) app.relaunch(relaunchOptions(process.platform, app.isPackaged, process.execPath, process.env.APPIMAGE))
  app.exit(again ? 0 : 1)
}
