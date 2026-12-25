import { keepBroken } from './discreet'
import { tryAgain } from './startQuestion'
import { say } from '../shared/say'
import type { StartReason } from './startReason'

/**
 * keepBroken; while another program holds the settings (Windows), the person is asked to wait for it. Without them nobody
 * knows whether Panda is to hide, whose AI writes the notes or which keys were chosen, so it does not start on a guess.
 * false: not now, so this Panda quits, having changed nothing.
 */
export function settingsReadable(file: string, started: StartReason, tries?: number): boolean {
  while (!keepBroken(file, process.platform, tries)) {
    if (!tryAgain(started, () => ({
      message: say('Panda can’t read its settings', 'Panda не может прочитать свои настройки'),
      detail: say(`Another program is using the file ${file}, a backup or an antivirus for example. Wait a moment and try again. Nothing was changed.`,
        `Файл ${file} занят другой программой, например резервным копированием или антивирусом. Подождите немного и попробуйте снова. Ничего не изменилось.`),
    }))) return false
  }
  return true
}
