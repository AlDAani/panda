import { afterEach, describe, expect, it } from 'vitest'
import { settingsWords } from '../src/renderer/src/settingsWords'
import { likeWord, searchRows } from '../src/renderer/src/wordSearch'
import { sectionNames, sections } from '../src/renderer/src/settingsSections'
import { settingsSections } from '../src/shared/routes'
import { setLanguage } from '../src/shared/i18n'
import { modeNames } from '../src/shared/visibilityText'

afterEach(() => setLanguage('en'))
type Section = 'general' | 'visibility' | 'recording' | 'dictation' | 'connections'
const SECTIONS: Section[] = ['general', 'visibility', 'recording', 'dictation', 'connections']
/** the rows this is about, as the page has them, and some that are in the way */
const rows = (ru: boolean) => ([
  ['general', 'Open at login', 'Открывать при входе', settingsWords.login], ['general', 'Check for updates automatically', 'Проверять обновления автоматически', `${settingsWords.updates} ${settingsWords.updatesSwitch}`],
  ['general', 'Panda 1.1.0', 'Panda 1.1.0', settingsWords.about], ['general', 'What’s new', 'Что нового', ''],
  ['visibility', 'Hide Panda during calls and recordings', 'Скрывать Panda во время звонков и записи', settingsWords.mode], ['visibility', 'Show Panda in', 'Показывать Panda', settingsWords.place],
  ['visibility', 'Show the next meeting', 'Показывать следующую встречу', settingsWords.nextMeeting], ['visibility', 'Keep windows out of screenshots and screen sharing', 'Не показывать окна на снимках и при показе экрана', settingsWords.capture],
  ['visibility', 'Recording sounds', 'Звуки записи', settingsWords.sounds], ['recording', 'Stop recording when the call ends', 'Останавливать запись, когда звонок закончится', settingsWords.autoStop],
  ['dictation', 'Paste automatically', 'Вставлять автоматически', ''], ['dictation', 'Mute other audio while dictating', 'Выключать другой звук во время диктовки', ''], ['connections', 'Hide events without a call link', 'Скрывать события без ссылки на звонок', ''],
] as const).map(([section, en, russian, words]) => ({ section: section as Section, label: ru ? russian : en, words }))
const NAMES = { general: ['General', 'Основные'], visibility: ['Visibility', 'Видимость'], recording: ['Recording & notes', 'Запись и заметки'], dictation: ['Dictation', 'Диктовка'], connections: ['Permissions & connections', 'Разрешения и подключения'] }
const find = (query: string, ru = false) => searchRows(query, rows(ru), SECTIONS, id => NAMES[id][ru ? 1 : 0])

// typed by somebody who had never seen these pages, each in an English and in a Russian Panda
const HIDING = ['hide', 'hide panda', 'hide icon', 'hide window', 'hide from dock', 'invisible', 'invisble', 'invisable', 'visiblity', 'incognito', 'privacy', 'dock', 'dock icon', 'app icon', 'icon disappeared', 'icon gone', 'missing icon', 'icon vanished',
  'lost icon', 'show icon', 'menu bar', 'menubar', 'menubar icon', 'status bar', 'tray', 'taskbar', 'screen share', 'share screen', 'screenshot', 'скрыть', 'скрыть панду', 'скрыть приложение', 'скрыть иконку', 'скрыть из дока', 'скрывать', 'скрывается', 'скрыто',
  'спрятать панду', 'невидимость', 'невидемость', 'не видно', 'инкогнито', 'приватность', 'режим стелс', 'док', 'в доке', 'из дока', 'иконка', 'иконку', 'иконки', 'иконка пропала', 'иконка в доке', 'пропала', 'исчез значок', 'куда пропала панда', 'значок в доке', 'вернуть иконку', 'показать иконку',
  'строка меню', 'строке меню', 'меню бар', 'трей', 'демонстрация экрана', 'во время звонка', 'звуки записи']
const UPDATES = ['version', 'versoin', 'vesion', 'app version', 'version number', 'update', 'updates', 'udpate', 'upadte', 'check update', 'check updates', 'check for updates', 'auto update', 'autoupdate', 'automatic updates', 'turn off updates', 'disable updates', 'stop updates', 'install update',
  'changelog', 'whats new', 'what’s new', 'release notes', 'версия', 'весрия', 'какая версия', 'версия приложения', 'номер версии', 'о программе', 'о приложении', 'обновление', 'обновить панду', 'обновится', 'обновиться', 'обнавление', 'обнова', 'апдэйт', 'проверить обновления',
  'проверка обновлений', 'автообновление', 'автоматические обновления', 'отключить обновления', 'отключить автообновление', 'выключить обновления', 'не обновлять', 'установить обновление', 'скачать обновление', 'что нового']
describe.each([['an English', false], ['a Russian', true]] as const)('in %s Panda', (_name, ru) => {
  it.each(HIDING)('"%s" leads to Visibility', query => { setLanguage(ru ? 'ru' : 'en'); expect(find(query, ru)[0]?.id).toBe('visibility') })
  it.each(UPDATES)('"%s" leads to General', query => { setLanguage(ru ? 'ru' : 'en'); const [first] = find(query, ru); expect(first?.id).toBe('general'); expect(first.items.length).toBeGreaterThan(0) })
  it('and so do the modes, by the names Panda calls them', () => {
    for (const language of ['en', 'ru']) { setLanguage(language); for (const name of Object.values(modeNames())) expect(find(name, ru)[0]?.items[0].words, name).toBe(settingsWords.mode) }
  })
})
// none of these is in the word lists: one word of each says what is meant, and the rest is passed over
const UNKNOWN = { visibility: ['hide from zoom', 'icon vanished yesterday', 'my boss sees the icon', 'please stop the beeping', 'dock behaviour', 'where did the icon go', 'cant find icon', 'get icon back', 'restore dock icon',
  'скрыть в зуме', 'скрыть от начальника', 'начальник видит значок', 'не вижу иконку', 'нет иконки', 'верните иконку', 'добавить в док', 'спрячь панду', 'показывать в доке', 'keep in dock', 'hide in meetings', 'hide from others', 'скрыть от других'],
general: ['latest version', 'current version', 'update now', 'update failed yesterday', 'is there an update', 'annoying updates', 'version history', 'последняя версия', 'текущая версия', 'узнать версию', 'есть обновления', 'убрать обновления', 'достали обновления', 'проверить наличие обновлений', 'установить новую версию', 'история версий'] } as const
describe.each([['an English', false], ['a Russian', true]] as const)('in %s Panda, with words that no setting has,', (_name, ru) => {
  it.each(Object.entries(UNKNOWN).flatMap(([page, list]) => list.map(query => [query, page])))('"%s" leads to %s', (query, page) => { setLanguage(ru ? 'ru' : 'en'); const [first] = find(query, ru); expect(first?.id).toBe(page); expect(first.items.length).toBeGreaterThan(0) })
  /** what Enter takes */
  const top = (query: string) => { setLanguage(ru ? 'ru' : 'en'); return find(query, ru)[0]?.items[0]?.words }
  const [update, about] = [`${settingsWords.updates} ${settingsWords.updatesSwitch}`, settingsWords.about]
  it.each([
    ['turn off sounds', settingsWords.sounds], ['disable beep', settingsWords.sounds], ['отключить звуки', settingsWords.sounds], ['убрать звук', settingsWords.sounds], ['mute sounds', settingsWords.sounds], ['выключить звук', settingsWords.sounds],
    ['окно пропадает', settingsWords.mode], ['окно исчезает', settingsWords.mode], ['убрать панду', settingsWords.place],
    ['check now', update], ['проверить сейчас', update], ['update app', update], ['обновить приложение', update], ['is there an update', update], ['new version', update], ['новая версия', update],
    ['version', about], ['what version', about], ['app version', about], ['версия', about], ['какая версия', about], ['версия приложения', about], ['о приложении', about], ['о программе', about], ['что изменилось', about], ['про панду', about],
    ['скрой', settingsWords.mode], ['скрой панду', settingsWords.mode], ['screenshare', settingsWords.capture], ['апгрейд', update], ['uptade', update],
    ['без обновлений', update], ['без автообновления', update], ['without updates', update], ['без иконки', settingsWords.place], ['without icon', settingsWords.place], ['без звука', settingsWords.sounds], ['without sound', settingsWords.sounds],
    ['где панда', settingsWords.mode], ['панда пропала', settingsWords.mode],
  ])('"%s" and Enter lead to that very setting', (query, words) => expect(top(query)).toBe(words))
  it('the name of any row, typed in full, puts that row first', () => {
    setLanguage(ru ? 'ru' : 'en')
    // a name inside another one, and names of small words only
    const more = (ru ? ['Открыть Panda', 'О Panda', 'Выключить микрофон', 'Микрофон'] : ['Open Panda', 'About Panda', 'Mute microphone', 'Microphone']).map((label, i) => ({ section: SECTIONS[[0, 0, 0, 4][i]], label, words: '' }))
    const all = [...more, ...rows(ru)]
    for (const { label } of all) for (const typed of [label, label.toUpperCase(), label.replace('’', "'")]) expect(searchRows(typed, all, SECTIONS, id => NAMES[id][ru ? 1 : 0])[0]?.items[0]?.label, typed).toBe(label)
    for (const id of SECTIONS) expect(find(NAMES[id][ru ? 1 : 0], ru)[0].id).toBe(id)
  })
})
it('one word that is known is not enough when it says nothing by itself, or is only like one that was typed', () => {
  expect(find('zebra app')).toEqual([]); expect(find('zebra settings')).toEqual([]); expect(find('zebra versoin')).toEqual([]); expect(find('zebra scre')).toEqual([])
})
it('the forms of a Russian word find the same rows, with the vowel that some of them lose', () => {
  setLanguage('ru'); const set = (query: string) => find(query, true).flatMap(f => f.items.map(i => i.label)).sort()
  for (const forms of [['звонок', 'звонки', 'звонка', 'звонков', 'звонку', 'звонками'], ['значок', 'значки', 'значка'], ['снимок', 'снимки', 'снимка']]) {
    expect(set(forms[0]).length, forms[0]).toBeGreaterThan(0); for (const form of forms) expect(set(form), form).toEqual(set(forms[0]))
  }
  expect(set('звонок')).toEqual(expect.arrayContaining(['Останавливать запись, когда звонок закончится', 'Скрывать события без ссылки на звонок', 'Скрывать Panda во время звонков и записи']))
})
it('in a language written right to left the marks round the English names change nothing', () => {
  setLanguage('ar'); const [name] = Object.values(modeNames()); expect(name).toBe('\u200eDon’t hide\u200e')
  expect(searchRows("don't hide", [{ section: 'general', label: name, words: '' }, ...rows(false)], SECTIONS, () => '')[0].items[0].label).toBe(name)
})
it('goes by the beginning of words: "call" is not in "automatically"', () => {
  expect(find('call').map(f => f.id)).toEqual(['visibility', 'recording', 'connections'])
  expect(find('call').flatMap(f => f.items.map(i => i.label)).filter(l => /automatically/.test(l))).toEqual([])
})
it('the best comes first, a name before a word kept for it, and the page order settles the rest', () => {
  expect(find('hide')[0].items.map(i => i.label)).toEqual(['Hide Panda during calls and recordings', 'Show Panda in', 'Keep windows out of screenshots and screen sharing'])
  expect(find('mute').map(f => f.id)).toEqual(['dictation', 'visibility']); expect(find('menu bar')[0].items.map(i => i.label)).toEqual(['Show Panda in', 'Show the next meeting'])
})
it('what is to be done, said in the name of a row, goes before the same among the words kept for one', () => {
  // "stop" is kept for the sounds, which stand on an earlier page
  expect(find('stop recording')[0].items[0].label).toBe('Stop recording when the call ends'); expect(find('stop recording').map(f => f.id)).toContain('visibility')
})
it('words that stand in several rows of a section find it, when no row has them all', () => {
  expect(find('mute paste').map(f => [f.id, f.items.length])).toEqual([['dictation', 2]])
})
it('words that stand in several sections find the rows with the most of them', () => { expect(find('mute login beep').map(f => f.id)).toEqual(['visibility']) })
it('a slip of the finger counts only for what nothing else fits, and only in a word long enough', () => {
  expect(find('dok')).toEqual([]); expect(find('sound').flatMap(f => f.items.map(i => i.label))).toEqual(['Recording sounds'])
  expect(find('zzzzzz')).toEqual([]); expect(find('')).toEqual([]); expect(find('  ')).toEqual([])
})
it('the middle of a word still finds it when nothing begins so, and languages without spaces go by any part', () => {
  expect(find('pdat')[0].id).toBe('general'); expect(find('pd')).toEqual([])
  const chinese = [{ section: 'general' as Section, label: '自动检查更新', words: '' }]
  expect(searchRows('更新', chinese, SECTIONS, () => '')).toEqual([{ id: 'general', items: chinese }])
})
it('Panda’s own name and small words alone are taken as they are', () => { expect(find('panda').map(f => f.id)).toContain('visibility'); expect(find('the')).toEqual([{ id: 'visibility', items: [expect.objectContaining({ label: 'Show the next meeting' })] }, { id: 'recording', items: [expect.objectContaining({ label: 'Stop recording when the call ends' })] }]) })

describe('what is to be done, and with what', () => {
  type Page = 'general' | 'visibility' | 'notifications' | 'recording' | 'dictation' | 'models' | 'connections' | 'storage'
  const PAGES: Page[] = ['general', 'visibility', 'notifications', 'recording', 'dictation', 'models', 'connections', 'storage']
  /** the pages that these phrases used to miss */
  const all = (ru: boolean) => [...rows(ru), ...([
    ['general', 'App language', 'Язык приложения', settingsWords.appLanguage], ['general', 'Your name', 'Ваше имя', settingsWords.name], ['general', 'Keyboard shortcuts', 'Сочетания клавиш', settingsWords.shortcuts],
    ['general', 'Appearance', 'Оформление', settingsWords.appearance], ['general', 'Mute microphone', 'Выключить микрофон', ''], ['general', 'Start or stop recording', 'Начать или остановить запись', ''],
    ['notifications', 'System notifications', 'Системные уведомления', ''], ['notifications', 'Remind me to tell others I’m recording', 'Напоминать мне предупредить других о записи', ''],
    ['recording', 'Microphone', 'Микрофон', settingsWords.microphone], ['recording', 'Language', 'Язык', settingsWords.language], ['recording', 'Summary language', 'Язык итогов', ''], ['recording', 'Better notes model', 'Улучшенная модель для заметок', ''], ['recording', 'Record calls without asking', 'Записывать звонки без вопроса', settingsWords.autoRecord],
    ['models', 'AI model', 'Модель ИИ', ''], ['storage', 'Keep audio recordings after meetings', 'Хранить аудиозаписи после встреч', settingsWords.keepAudio],
  ] as const).map(([section, en, russian, words]) => ({ section: section as Page, label: ru ? russian : en, words }))] as { section: Page; label: string; words: string }[]
  const look = (query: string, ru: boolean) => { setLanguage(ru ? 'ru' : 'en'); return searchRows(query, all(ru), PAGES, id => sectionNames[id][ru ? 1 : 0], id => sectionNames[id]) }
  const label = (words: string, ru: boolean) => all(ru).find(row => row.words === words)!.label

  it.each([['an English', false], ['a Russian', true]] as const)('in %s Panda', (_name, ru) => {
    for (const query of ['notifications', 'turn off notifications', 'disable notifications', 'stop notifications', 'уведомления', 'отключить уведомления', 'выключить уведомления', 'убрать уведомления']) expect(look(query, ru)[0]?.id, query).toBe('notifications')
    for (const [queries, words] of [
      [['dark mode', 'night mode', 'dark theme', 'theme', 'change theme', 'тёмная тема', 'темная тема', 'светлая тема', 'сменить тему', 'ночной режим'], settingsWords.appearance],
      [['delete recordings', 'remove recordings', 'удалить записи', 'удалить запись'], settingsWords.keepAudio], [['record automatically', 'auto record', 'записывать автоматически', 'автозапись', 'turn off automatic recording', 'automatic recording', 'автоматическая запись', 'отключить автоматическую запись', 'без вопроса'], settingsWords.autoRecord],
      [['stop recording automatically', 'automatically stop recording', 'end recording automatically', 'auto stop', 'autostop', 'останавливать запись автоматически', 'остановить запись автоматически', 'автоматически останавливать', 'автостоп'], settingsWords.autoStop],
      [['hotkey', 'hotkeys', 'горячие клавиши', 'хоткей'], settingsWords.shortcuts], [['version', 'о приложении'], settingsWords.about],
      [['turn off hiding', 'disable hiding'], settingsWords.mode], [['turn off sounds', 'выключить звуки'], settingsWords.sounds], [['turn off updates', 'remove updates', 'убрать обновления'], `${settingsWords.updates} ${settingsWords.updatesSwitch}`],
    ] as const) for (const query of queries) expect(look(query, ru)[0]?.items[0]?.label, query).toBe(label(words, ru))
    for (const query of ['change microphone', 'сменить микрофон', 'microphone', 'микрофон']) expect(look(query, ru)[0]?.items[0]?.label, query).toBe(label(settingsWords.microphone, ru))
    // whoever has Panda in the wrong language types the word in the right one
    for (const [queries, words] of [[['app language', 'interface language', 'язык приложения', 'язык интерфейса', 'сменить язык приложения'], settingsWords.appLanguage], [['name', 'my name', 'имя', 'моё имя', 'мое имя'], settingsWords.name], [['login', 'open at login', 'автозапуск'], settingsWords.login]] as const) {
      for (const query of queries) expect(look(query, ru)[0]?.items[0]?.label, query).toBe(label(words, ru))
    }
    for (const query of ['language', 'change language', 'язык', 'сменить язык']) {
      const rows = look(query, ru).flatMap(page => page.items.map(row => row.label))
      for (const words of [settingsWords.appLanguage, settingsWords.language]) expect(rows, query).toContain(label(words, ru))
    }
  })
  it('a page whose whole name was typed is never left out', () => {
    for (const query of ['notifications beep', 'mute notifications', 'notifications dock', 'zebra notifications']) expect(look(query, false).map(f => f.id), query).toContain('notifications')
    // on Windows one line of Visibility has both words, for its icon is in the notification area
    const windows = [...all(false), { section: 'visibility' as Page, label: 'Show Panda in', words: `${settingsWords.place} ${settingsWords.tray}` }]
    expect(searchRows('notifications icon', windows, PAGES, id => sectionNames[id][0]).map(f => f.id)).toEqual(['visibility', 'notifications'])
  })
  it('among words that are not known, one counts only to its end: "mode" is not "model"', () => {
    expect(look('zebra mode', false).flatMap(f => f.items.map(i => i.label))).not.toContain('Better notes model')
    expect(look('zebra models', false)[0].id).toBe('models')
  })
  it('words that stand in many settings weigh little beside one that names something', () => {
    // "app" is in the words of three rows, "indicator" in one
    const wanted = 'Recording indicator', list = [{ section: 'general' as Page, label: 'App application', words: 'app settings option' }, { section: 'visibility' as Page, label: wanted, words: '' }]
    expect(searchRows('zebra app settings indicator', list, PAGES, () => '').map(f => f.items[0].label)).toEqual([wanted])
  })
  it('the sections have their names in both languages, as they stand on screen', () => {
    for (const [i, language] of ['en', 'ru'].entries()) { setLanguage(language); for (const id of settingsSections) expect(sectionNames[id][i], id).toBe(sections[id].label()) }
  })
})
it('⌘K takes a word for another only when hardly anything else can be meant', () => {
  for (const [typed, word] of [['hiden', 'hidden'], ['versions', 'version'], ['versoin', 'version'], ['updat', 'update'], ['screensh', 'screenshot'], ['невидимасть', 'невидимость'], ['значки', 'значок'], ['иконку', 'иконка']]) expect(likeWord(typed, word), typed).toBe(true)
  for (const [typed, word] of [['hiring', 'hiding'], ['screen', 'screenshot'], ['steal', 'stealth'], ['round', 'sound'], ['tracy', 'tray'], ['doc', 'dock'], ['vers', 'version'], ['aversion', 'version'], ['документ', 'док'], ['закрыть', 'скрыть']]) expect(likeWord(typed, word), typed).toBe(false)
})
