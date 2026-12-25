import { SettingsSelect } from './SettingsKit'
import { language, t } from '../../../shared/i18n'
import { pickableLanguages, spokenLanguageName, type Spoken } from '../../../shared/spoken'
import { say } from '../../../shared/say'
import { onMac } from '../keys'
import type { AudioUploadStatus } from '../../../shared/audioUpload'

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

const noSound = () => say('This file has no sound.', 'В этом файле нет звука.')
/** Why reading the length of a file failed in the window. A Mac's own reader said what it had to say when the file was picked. */
export const inspectError = (e: unknown): NonNullable<AudioUploadStatus['error']> =>
  onMac() ? 'read' : String(e).includes('Audio silent error') ? 'silent' : String(e).includes('Audio format error') ? 'format' : 'read'
export const errorText = (error: AudioUploadStatus['error']): string => error === 'busy' ? t('Stop the recording first') : error === 'silent' ? noSound()
  : error !== 'format' ? t("Panda couldn't read this audio file.") : onMac() ? t('This audio format is not supported.')
  : say('Panda can’t read the sound in this file. Save it as MP3 or WAV and try again.', 'Panda не может прочитать звук в этом файле. Сохраните его как MP3 или WAV и попробуйте снова.')

/** Why a file was not taken: main's error comes through with its words inside Electron's own. */
export const uploadTrouble = (e: unknown): string | undefined =>
  String(e).includes('No sound in this file') ? noSound()
    : String(e).includes('Audio upload is busy') ? say('Another file is still being read.', 'Ещё читается другой файл.') : undefined
