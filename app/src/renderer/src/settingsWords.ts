/**
 * What people type to find a setting, beside the words on its row. Both languages always, whatever Panda speaks: somebody
 * reads English and types Russian. They are never shown, so they are not translated. Endings and slips of the finger are
 * allowed for in wordSearch.ts, so one form of a word is enough. What stands before a colon are other names of the row, with commas between them.
 */
/** Hiding by name, for ⌘K: these lead to Visibility before a command that only begins with the same word, as Hide sidebar does. The modes are here as they are called on screen. */
export const hidingNames = ['hide', 'hiding', 'hidden', 'invisible', 'stealth', 'don’t hide', 'soft hide', 'full stealth',
  'скрыть', 'скрывать', 'скрой', 'скройся', 'спрятать', 'невидимость', 'невидимка', 'не скрывать', 'мягкое скрытие', 'полная невидимость']
export const settingsWords = {
  mode: `where is panda, i cant see panda, где панда, не вижу панду: ${hidingNames.join(' ')} show visible visibility invisibility unhide mode screen share sharing private privacy secret discreet incognito app application window disappear vanish close call meeting others people colleagues `
    + 'where is panda где панда скрытый прятать спрячь прячется показать показывать видимость невидимый видно незаметно режим показ экрана демонстрация приватность секретный инкогнито стелс приложение окно пропадает исчезает закрывается звонок созвон встреча другие люди коллеги',
  place: 'dock menu bar menubar status bar icon app icon tray taskbar system tray hidden icons hide remove show bring back restore return find keep pin add gone missing lost disappeared vanished '
    + 'док доке дока строка меню строке меню менюбар верхняя панель значок иконка трей панель задач панели задач у часов скрытые значки ярлык скрыть убрать показать показывать отображать вернуть верните найти добавить закрепить пропал исчез потерялся',
  nextMeeting: 'menu bar calendar tooltip строка меню строке меню календарь подсказка',
  /** where the icon is on Windows; on a Mac these words mean only the notifications */
  tray: 'notification area область уведомлений',
  capture: 'screenshot screenshare screen share sharing capture hide keep out window окно окна скриншот снимок показ экрана демонстрация шаринг скрыть',
  sounds: 'sound beep signal noise off turn disable stop silence mute recording звук запись сигнал писк пищит выключить отключить убрать тишина',
  indicator: 'pill notch dot indicator red dot плашка вырез точка индикатор красная точка',
  /** the language of the app and that of the meetings: whoever has the wrong one reads neither its name nor the list */
  appLanguage: 'language, app language, interface language, язык, язык приложения, язык интерфейса: interface интерфейс',
  language: 'language, meeting language, язык, язык встречи, язык встреч:',
  name: 'name, my name, имя, моё имя:',
  microphone: 'microphone, mic, микрофон:',
  login: 'login logon вход startup autostart start with windows автозагрузка автозапуск',
  updates: 'update updates uptade upgrade patch old new newer latest newest version check app install installer download autoupdate restart relaunch up to date outdated обновление обновления обновить обновлять проверить проверка наличие новая последняя свежая версия приложение апдейт апгрейд установить поставить установщик скачать автообновление перезапустить перезагрузить устарела старая',
  /** of the switch for looking by itself */
  updatesSwitch: 'automatic auto automatically by itself turn off disable stop never автоматически сама отключить выключить запретить отменить перестать',
  about: 'version, версия, about panda, about the app, о panda, о панде, про panda, про панду, о программе, о приложении: number build current about info app application release notes changelog номер сборка билд текущая узнать посмотреть тут о программе приложение информация релиз новое нового изменения изменилось',
  appearance: 'dark light theme mode night day black white colour color тёмная тёмный светлая светлый тема тему темы режим ночной ночная ночь чёрная цвет',
  keepAudio: 'delete remove recordings recording files disk space удалить стереть записи запись файлы место',
  autoRecord: 'automatic, automatically, auto, autorecord, recording, автоматически, автоматическая, автоматическую, автозапись, запись, записывать, записать: itself asking вопрос вопроса turn off disable отключить выключить сама',
  autoStop: 'auto stop, авто стоп: stop autostop автостоп auto record recording запись automatic automatically end ends finish hang up over by itself остановить останавливать остановка завершить закончить автоматически сама',
  /** the phone by its names in both languages, and what people call joining it to the computer */
  phone: 'iphone, phone, my phone, айфон, телефон, мой телефон, айфон и компьютер: ios watch mobile companion pair pairing unpair connect connection disconnect link sync synchronize synchronise code wifi wi fi network same nearby мобильный мобильник часы сопряжение связать связь привязать отвязать подключить подключение отключить соединить синхронизация синхронизировать код вайфай сеть',
  shortcuts: 'hotkey hotkeys shortcut shortcuts key keys combination горячие клавиши хоткей хоткеи сочетание сочетания клавиш',
}

/**
 * ⌘K looks for meetings first of all, and what a setting is about is what meetings are about too: calls, people, a
 * screen, a release. So there only these lead to the app's own places, whole names and no word that people say of
 * their work; the lists above only tell whether the rest of what was typed fits. Both languages always.
 */
export const paletteWords = {
  visibility: [...hidingNames, 'visibility', 'invisibility', 'unhide', 'прятать', 'прятаться', 'спрячь', 'спрячься', 'стелс', 'show panda', 'dock', 'menu bar', 'menubar', 'icon', 'taskbar', 'tray', 'notification area', 'screenshot', 'recording sounds', 'sound', 'sounds', 'beep', 'recording indicator', 'indicator', 'next meeting',
    'видимость', 'показывать panda', 'док', 'доке', 'дока', 'докпанель', 'строка меню', 'строке меню', 'меню бар', 'менюбар', 'значок', 'иконка', 'панель задач', 'панели задач', 'трей', 'трее', 'область уведомлений', 'скриншот', 'снимок', 'звуки записи', 'звук', 'звуки', 'индикатор', 'индикатор записи', 'следующая встреча', 'следующую встречу'],
  updates: ['update', 'updates', 'updating', 'upgrade', 'uptade', 'autoupdate', 'check now', 'up to date', 'version', 'обновление', 'обновления', 'обновить', 'обнови', 'обновиться', 'обновлять', 'обновляй', 'апдейт', 'апгрейд', 'автообновление', 'проверить сейчас', 'версия'],
  /** only while an update waits for it */
  restart: ['restart', 'relaunch', 'перезапустить', 'перезагрузить', 'перезапуск'],
  about: ['version', 'build number', 'about panda', 'версия', 'номер версии', 'номер сборки', 'о программе', 'о приложении', 'о panda', 'о панде', 'про panda', 'про панду'],
  /** the way back to a Panda that hides, and to the recording: both are keys */
  shortcuts: ['hotkey', 'hotkeys', 'shortcut', 'shortcuts', 'горячие клавиши', 'горячая клавиша', 'хоткей', 'хоткеи', 'сочетание клавиш', 'сочетания клавиш'],
  open: ['open panda', 'открыть panda', 'открыть панду'],
}
