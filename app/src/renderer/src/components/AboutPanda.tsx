import { useEffect } from 'react'
import { t } from '../../../shared/i18n'
import { projectRepository } from '../../../shared/project'
import { settingsWords } from '../settingsWords'
import { showSetting } from '../foundSetting'
import { buildText, versionText } from '../version'
import { SettingsActions } from './SettingsKit'

/** Which Panda this is, and where it comes from. The licences are in Contents/Resources/licenses. */
export function AboutPanda({ reveal }: { /** ⌘K led to the version; another number, and it did so again */ reveal?: number }) {
  useEffect(() => { const version = document.querySelector<HTMLElement>('.about-version>.settings-label'); if (reveal !== undefined && version) showSetting(version, true) }, [reveal])
  return <section aria-labelledby="about-app">
    <h2 id="about-app" className="settings-section-heading">{t('About Panda')}</h2>
    <div className="settings-group settings-backup">
      <div className="about-version" data-found-row>
        <p data-testid="about-version" className="settings-label" data-settings-keywords={settingsWords.about}>{versionText()}</p>
        <p className="settings-description">{buildText()}</p>
      </div>
      <SettingsActions>
        <a className="workspace-button" href={`${projectRepository}/releases`} target="_blank" rel="noopener noreferrer">{t("What's new")}</a>
        <a className="workspace-button" href={projectRepository} target="_blank" rel="noopener noreferrer">{t('View on GitHub')}</a>
      </SettingsActions>
    </div>
  </section>
}
