import { say } from '../../shared/say'
import { settingsDetail, settingsSections, type SettingsSection } from '../../shared/routes'
import { t } from '../../shared/i18n'
import { BETA_FEATURES } from '../../shared/beta'
import { AiChip, AudioLines, Bell, BookA, Download, Eye, FlaskConical, Link, Mic, SlidersHorizontal, Upload } from './components/Icons'
import { hidingNames, paletteWords, settingsWords } from './settingsWords'
import { osWords } from './keys'
import { searchRows } from './wordSearch'

/** What each section is called in English and in Russian: the search in Settings knows both, whatever Panda speaks */
export const sectionNames: Record<SettingsSection, readonly [string, string]> = {
  general: ['General', 'Основные'], visibility: ['Visibility', 'Видимость'], notifications: ['Notifications', 'Уведомления'], recording: ['Recording & notes', 'Запись и заметки'],
  dictionary: ['Dictionary', 'Словарь'], dictation: ['Dictation', 'Диктовка'], connections: ['Permissions & connections', 'Доступ и подключения'], import: ['Import', 'Импорт'],
  models: ['Models', 'Модели'], storage: ['Storage & backup', 'Хранилище и копии'], beta: ['Beta', 'Бета'],
}
/** The lines of Visibility, as they stand on its page. ⌘K finds the page by each of them. */
export const visibilityLabels = {
  hide: () => say('Hide Panda during calls and recordings', 'Скрывать Panda во время звонков и записи'),
  where: () => say('Where Panda shows', 'Где видна Panda'),
  place: () => t('Show Panda in'), nextMeeting: () => t('Show the next meeting'),
  capture: () => say('Keep windows out of screenshots and screen sharing', 'Не показывать окна на снимках и при показе экрана'),
  sounds: () => say('Recording sounds', 'Звуки записи'), indicator: () => t('Recording indicator'),
}
/** How ⌘K finds what is Panda's own by words (searchRanking.ts). In Settings the lines themselves are looked through. */
export const findable = {
  visibility: { finds: paletteWords.visibility, names: hidingNames, lines: () => Object.values(visibilityLabels).map(label => label()),
    around: [settingsWords.mode, settingsWords.place, settingsWords.tray, settingsWords.nextMeeting, settingsWords.capture, settingsWords.sounds, settingsWords.indicator, 'go went делся делась show always put stay see cannot thing'].join(' ') },
  /** the line that says which Panda this is */
  about: { finds: paletteWords.about, names: ['about panda', 'о программе', 'о приложении', 'о panda', 'про panda', 'про панду'], around: settingsWords.about },
  shortcuts: { finds: [...paletteWords.shortcuts, ...paletteWords.open], names: paletteWords.shortcuts, whole: paletteWords.open, around: `${settingsWords.shortcuts} open start stop record recording mute microphone window открыть начать остановить запись записать микрофон окно` },
  /** the dialog that answers for updates. waits: one is ready, and it is about the restart */
  updates: (waits: boolean) => ({ finds: [...paletteWords.updates, ...(waits ? paletteWords.restart : [])], names: ['check for updates', 'проверить обновления'], around: settingsWords.updates }),
  autoUpdates: { finds: paletteWords.updates, around: `${settingsWords.updates} ${settingsWords.updatesSwitch} remove dont no убрать убери не хватит перестань` },
}

// synonyms: headings and labels already on each page, so search finds a section by what's in it ('Granola' is never translated)
export const sections = {
  general: { label: () => t('General'), icon: SlidersHorizontal, synonyms: () => [t('App language'), t('Your name')] },
  visibility: { label: () => say('Visibility', 'Видимость'), icon: Eye, synonyms: (): string[] => [] },
  notifications: { label: () => t('Notifications'), icon: Bell, synonyms: () => [t('Meeting reminders')] },
  recording: { label: () => t('Recording & notes'), icon: AudioLines, synonyms: () => [t('Microphone'), t('Language'), t('Tell speakers apart')] },
  dictionary: { label: () => t('Dictionary'), icon: BookA, synonyms: () => [t('Words'), t('Replacements'), t('Custom words'), t('Heard as'), t('Write as')] },
  dictation: { label: () => t('Dictation'), icon: Mic, synonyms: () => [t('Shortcut'), t('Type with your voice'), t('Recent dictations')] },
  connections: { label: () => t('Permissions & connections'), icon: Link, synonyms: () => [t('Microphone'), t('Call audio'), t('Names from your calls'), t('Calendars'), t('AI apps'), 'iPhone'] },
  import: { label: () => t('Import'), icon: Upload, synonyms: () => ['Granola', t('Account'), 'CSV', t('API key')] },
  // the AIs by name too, so searching for one finds where to pick it ('Claude Code' and the rest are never translated)
  models: { label: () => t('Models'), icon: AiChip, synonyms: () => [t('AI model'), 'Claude Code', 'Codex', 'Ollama', 'LM Studio'] },
  storage: { label: () => t('Storage & backup'), icon: Download, synonyms: () => [t('Backup')] },
  // things still being worked on, each a switch (shared/beta.ts)
  beta: { label: () => t('Beta'), icon: FlaskConical, synonyms: () => BETA_FEATURES.map(f => t(f.title)) },
}

/**
 * Whether the search in Settings has an answer to this. That one reads the pages themselves, which are not there while
 * Settings are closed; here it is what those pages are looked for by, so that ⌘K sends nobody to "No settings match".
 */
export function settingsKnow(query: string): boolean {
  const { mode, place, nextMeeting, capture, sounds, indicator, tray, ...elsewhere } = settingsWords, os = osWords({ mac: 'mac', windows: 'windows', linux: 'linux' })
  // Linux hides nothing, and its page has only the icon's lines
  const seen = [place, nextMeeting, indicator, ...(os === 'linux' ? [] : [mode, capture, sounds]), ...(os === 'mac' ? [] : [tray])]
  const rows = [
    ...seen.map(words => ({ section: 'visibility' as SettingsSection, label: '', words })),
    ...(os === 'linux' ? [] : Object.values(visibilityLabels).map(label => ({ section: 'visibility' as SettingsSection, label: label(), words: '' }))),
    ...Object.values(elsewhere).map(words => ({ section: 'general' as SettingsSection, label: '', words })),
    ...settingsSections.flatMap(section => sections[section].synonyms().map(label => ({ section, label, words: '' }))),
  ]
  return searchRows(query, rows, settingsSections, id => sections[id].label(), id => sectionNames[id]).length > 0
}

export const settingsGroups: { label(): string; sections: SettingsSection[] }[] = [
  { label: () => 'Panda', sections: ['general', 'visibility', 'notifications', 'beta'] },
  { label: () => say(t('Recording'), 'Запись'), sections: ['recording', 'dictionary', 'dictation', 'models'] },
  { label: () => t('Workspace'), sections: ['connections', 'import', 'storage'] },
]

export function sectionFor(focus?: string): SettingsSection {
  if (focus === 'dictation/dictation-history') return 'dictation'
  if (settingsDetail(focus) === 'dictionary') return 'dictionary'
  if (settingsDetail(focus)) return focus!.split('/')[0] as SettingsSection
  if (focus === 'calendar') return 'connections'
  if (focus === 'recordings') return 'storage'
  // where Models used to be, so an old link still lands on it
  if (focus === 'storage/models') return 'models'
  if (focus === 'notes-model') return 'recording'
  return settingsSections.find(id => id === focus) ?? 'general'
}

export function detailFor(focus?: string) {
  if (focus === 'calendar') return 'calendars'
  if (focus === 'notes-model') return 'summary-options'
  const detail = settingsDetail(focus)
  return detail && !['dictionary', 'app-behavior', 'recording-options'].includes(detail) ? detail : undefined
}
