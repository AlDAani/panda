import { language, t } from '../../../shared/i18n'
import { projectRepository } from '../../../shared/project'
import { SettingsActions } from './SettingsKit'

const UPSTREAM = 'https://github.com/FrigadeHQ/yogurt'

export function AboutYogurt() {
  const ru = language() === 'ru'
  return <section aria-labelledby="about-app">
    <h2 id="about-app" className="settings-section-heading">{t('About Sozvon')}</h2>
    <div className="settings-group settings-backup">
      <p className="settings-label" data-settings-skip>{ru
        ? 'Некоммерческий форк Yogurt (© 2026 Frigade, лицензия MIT). Frigade его не выпускает и не поддерживает.'
        : 'A non-commercial fork of Yogurt (© 2026 Frigade, MIT licence). Not made or endorsed by Frigade.'}</p>
      <SettingsActions className="settings-about-actions">
        <a className="workspace-button" href={projectRepository} target="_blank" rel="noopener noreferrer">{t('View on GitHub')}</a>
        <a className="workspace-button" href={UPSTREAM} target="_blank" rel="noopener noreferrer">Yogurt</a>
      </SettingsActions>
    </div>
  </section>
}
