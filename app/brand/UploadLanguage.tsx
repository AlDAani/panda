import { SettingsSelect } from '../src/renderer/src/components/SettingsKit'
import { language, t } from '../src/shared/i18n'
import { pickableLanguages, spokenLanguageName, type Spoken } from '../src/shared/spoken'
import { say } from './say'

/** The language spoken in the file, under its start time. Settings → Language is only where it starts from, and stays as it is. */
export function UploadLanguage({ spoken, onPick, disabled }: { spoken: Spoken | undefined; onPick(v: Spoken): void; disabled: boolean }) {
  if (!spoken) return null
  const ui = language(), all = pickableLanguages(ui).map((l) => ({ value: l.code as string, label: l.name })), english = { value: 'en', label: t('English') }
  // the interface's own language, then English: the two most likely (the list has no English, and starts with the interface's)
  const [first, ...others] = ui.startsWith('en') ? [english, ...all] : [all[0], english, ...all.slice(1)]
  return <div className="audio-upload-when upload-language">
    <label id="upload-spoken-label" htmlFor="upload-spoken">{t('Spoken language')}</label>
    <SettingsSelect id="upload-spoken" data-testid="upload-spoken" style={{ width: '100%' }} value={spoken} disabled={disabled} display={spoken === 'multi' ? t('Auto') : spokenLanguageName(spoken, ui)}
      onValueChange={(v) => onPick(v as Spoken)} items={[
        { value: 'multi', label: t('Auto') },
        { ...first, divider: true }, ...others,
      ]} />
  </div>
}

/** Why a file was not taken: main's error comes through with its words inside Electron's own. */
export const uploadTrouble = (e: unknown): string | undefined =>
  String(e).includes('No sound in this file') ? say('This file has no sound.', 'В этом файле нет звука.')
    : String(e).includes('Audio upload is busy') ? say('Another file is still being read.', 'Ещё читается другой файл.') : undefined
