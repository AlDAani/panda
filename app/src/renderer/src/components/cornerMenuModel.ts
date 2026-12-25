import { t } from '../../../shared/i18n'
import { say } from '../../../shared/say'
import type { PandaUpdate } from '../../../shared/updateRules'

/** Top to bottom. The corner button sits below the last item. */
export const cornerRows = ['updates', 'visibility', 'shortcuts', 'divider', 'trash', 'settings'] as const

/** The first row: what is up with updates. It leads to the dialog in every state and does nothing by itself. notice: what the dot on the panda says. */
export function updateRow(s?: PandaUpdate): { label: string; notice?: string } {
  if (s?.able && s.next) {
    if (s.state === 'available') return { label: say(`Update to Panda ${s.next}…`, `Обновить до Panda ${s.next}…`), notice: say('Update available', 'Есть обновление') }
    if (s.state === 'downloading') return { label: say(`Downloading Panda ${s.next}…`, `Загрузка Panda ${s.next}…`) }
    // the restart was tried and did nothing: the dialog says why, and what else there is
    if (s.state === 'ready' && s.blocked === 'place') return { label: say('Update didn’t install…', 'Обновление не установилось…'), notice: say('The update didn’t install', 'Обновление не установилось') }
    if (s.state === 'ready') return { label: say('Restart to update…', 'Перезапустить и обновить…'), notice: t('Update ready') }
  }
  return { label: say('Check for updates…', 'Проверить обновления…') }
}
