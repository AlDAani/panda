import { useEffect } from 'react'
import { SettingsLabel } from './SettingsKit'
import { SettingsToggle } from './SettingsToggle'
import { say } from '../../../shared/say'
import { osSay } from '../keys'
import { settingsWords } from '../settingsWords'
import { showSetting } from '../foundSetting'
import { useUpdate } from '../updateState'

export const autoUpdateLabel = () => say('Check for updates automatically', 'Проверять обновления автоматически')
/**
 * Settings → General: whether Panda looks for new versions by itself; a copy that can't be replaced says that here too.
 * Looking now is in the menu at the panda, which lies behind Settings, so the line has a way there of its own: the same dialog.
 */
export function AutoUpdateSetting({ save, check, reveal }: { save(write: () => Promise<void>, retryId?: string): Promise<void>; check(): void; /** ⌘K led to this line; another number, and it did so again */ reveal?: number }) {
  const s = useUpdate(), known = !!s
  useEffect(() => { const name = document.getElementById('updates-auto-label'); if (reveal !== undefined && known && name) showSetting(name, true) }, [reveal, known])
  return <div className="settings-row settings-row-inline">
    <div className="settings-row-copy">
      <SettingsLabel htmlFor="updates-auto" className="settings-label" data-settings-keywords={`${settingsWords.updates} ${settingsWords.updatesSwitch}`}>{autoUpdateLabel()}</SettingsLabel>
      <p id="updates-auto-description" className="settings-description">{s?.able === false
        ? osSay(['This copy can’t update itself. Move Panda to Applications and open it from there.', 'Эта копия не может обновиться сама. Перенесите Panda в «Программы» и откройте оттуда.'],
          ['This copy can’t update itself. Install Panda with the installer from the download page.', 'Эта копия не может обновиться сама. Установите Panda установщиком со страницы загрузки.'])
        : <>{say('Nothing is installed without your OK.', 'Без вашего согласия ничего не установится.')} <button type="button" data-testid="updates-check" className="text-action" onClick={check}>{say('Check now', 'Проверить сейчас')}</button></>}</p>
    </div>
    <SettingsToggle id="updates-auto" data-testid="updates-toggle" role="switch" aria-checked={!!s?.on} aria-describedby="updates-auto-description" disabled={!s?.able} className="settings-toggle"
      onClick={() => (s ? save(async () => { await window.panda.updates.on(!s.on) }, 'updates-auto-retry') : undefined)}><span className="settings-toggle-knob" /></SettingsToggle>
  </div>
}
