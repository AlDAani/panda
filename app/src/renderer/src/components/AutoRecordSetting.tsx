import { SettingsInfo, SettingsLabel } from './SettingsKit'
import { SettingsToggle } from './SettingsToggle'
import { say } from '../../../shared/say'
import { settingsWords } from '../settingsWords'
import { useVisibility } from '../useVisibility'

/** Settings → Recording */
export function AutoRecordSetting({ off, save }: { /** Meeting reminders are off, so no call is noticed */ off: boolean; save(write: () => Promise<void>, id: string): void | Promise<void> }) {
  const { state: s, change } = useVisibility()
  return <div className="settings-row">
    <div className="settings-row-copy">
      <SettingsLabel htmlFor="panda-auto-record" className="settings-label" data-settings-keywords={settingsWords.autoRecord}>{say('Record calls without asking', 'Записывать звонки без вопроса')}</SettingsLabel>
      <SettingsInfo id="panda-auto-record-description">{off ? say('Turn on Meeting reminders in Notifications to use this.', 'Чтобы это работало, включите напоминания о встречах в уведомлениях.')
        : say('The recording starts with the call. After you stop or pause one, Panda only offers to record until that app lets go of the microphone. In messengers it starts after a minute, so that voice messages are not recorded. You are the one who has to tell people and get their consent.', 'Запись начинается вместе со звонком. Если вы её остановили или поставили на паузу, Panda будет только предлагать запись, пока эта программа не отпустит микрофон. В мессенджерах через минуту, чтобы не записывать голосовые сообщения. Предупредить людей и получить их согласие должны вы.')}</SettingsInfo>
    </div>
    <SettingsToggle id="panda-auto-record" data-testid="panda-auto-record-toggle" role="switch" aria-checked={!!s?.autoRecord} aria-describedby="panda-auto-record-description" disabled={!s || off} className="settings-toggle"
      onClick={() => (s ? save(() => change({ autoRecord: !s.autoRecord }), 'panda-auto-record-retry') : undefined)}><span className="settings-toggle-knob" /></SettingsToggle>
  </div>
}
