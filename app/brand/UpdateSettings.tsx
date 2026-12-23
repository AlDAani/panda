import { t } from '../src/shared/i18n'
import { SettingsActions, SettingsInfo, SettingsStatus } from '../src/renderer/src/components/SettingsKit'
import { SettingsToggle } from '../src/renderer/src/components/SettingsToggle'
import { say } from './say'
import { errorText, megabytes, updates, useUpdate } from './updateState'
import { REPOSITORY } from './updateRules'
import { buildText } from './version'

/** Settings → Updates */
export function UpdateSettings({ heading }: { heading: boolean }) {
  const { status: s, why } = useUpdate()
  const state = !s?.able ? undefined : s.state === 'checking' ? t('Checking for updates…') : s.state === 'latest' ? t('Up to date')
    : s.state === 'available' ? say(`Panda ${s.next} is available, ${megabytes(s.size)}`, `Вышла Panda ${s.next}, ${megabytes(s.size)}`)
    : s.state === 'downloading' ? say(`Downloading ${s.next}: ${Math.floor((s.progress ?? 0) * 100)} %`, `Скачивается ${s.next}: ${Math.floor((s.progress ?? 0) * 100)} %`)
    : s.state === 'ready' ? say(`Panda ${s.next} is ready`, `Panda ${s.next} готова`) : s.state === 'error' ? errorText(s.error) : undefined
  const action = !s?.able ? undefined
    : s.state === 'ready' ? { label: say('Restart and update', 'Перезапустить'), primary: true, run: () => void updates()?.restart() }
    : s.state === 'downloading' ? { label: say('Cancel', 'Отменить'), run: () => void updates()?.cancel() }
    : s.state === 'available' || (s.state === 'error' && s.error !== 'offline') ? { label: s.state === 'error' ? say('Try again', 'Повторить') : say('Download', 'Скачать'), primary: true, run: () => void updates()?.download() }
    : s.state === 'checking' ? undefined : { label: t('Check now'), run: () => void updates()?.check() }
  return <>
    {heading && <h2 className="settings-section-heading">{t('Updates')}</h2>}
    <div data-testid="updates" className="settings-group">
      {s?.able && <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-label">{say('Check for new versions', 'Проверять новые версии')}</span>
          <SettingsInfo>{say('Panda only says that there is one. It downloads and installs when you press the button.', 'Panda только сообщает о новой версии. Скачивается и ставится она по вашей кнопке.')}</SettingsInfo>
        </div>
        <SettingsToggle data-testid="updates-toggle" role="switch" aria-checked={s.on} aria-label={say('Check for new versions', 'Проверять новые версии')} className="settings-toggle"
          onClick={async () => { await updates()?.on(!s.on) }}><span className="settings-toggle-knob" /></SettingsToggle>
      </div>}
      <div className="settings-row">
        <div className="settings-row-copy" aria-live="polite">
          <p data-testid="updates-version" className="settings-label">{`Panda ${s?.version ?? ''}`}</p>
          <p className="settings-description">{buildText()}</p>
          {state && <SettingsStatus data-testid="updates-state" data-state={s?.state}>{state}</SettingsStatus>}
          {why && <p className="settings-description" role="alert">{why}</p>}
        </div>
        {action && <button data-settings-item data-testid="updates-action" onClick={action.run} className={`workspace-button settings-action${action.primary ? ' primary' : ''}`}>{action.label}</button>}
      </div>
    </div>
    <SettingsActions><a data-settings-item className="workspace-button" href={`${REPOSITORY}/releases`} target="_blank" rel="noopener noreferrer">{t("What's new")}</a></SettingsActions>
  </>
}
