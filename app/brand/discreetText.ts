import { say } from './say'
import type { Mode } from './visibility'

export const modeNames = (): Record<Mode, string> => ({ stealth: say('Full stealth', 'Полная невидимость'), soft: say('Soft hide', 'Мягкое скрытие'), off: say('Off', 'Не скрывать') })
/** Settings → General → Recording visibility, under the mode that is chosen */
export const modeText = (mode: Mode) => ({
  stealth: say('No Dock icon. During calls and recordings the menu bar icon goes too, and the window hides when you leave it. Sounds take the place of cards.', 'Значка в Dock нет. Во время звонка и записи пропадает и значок в строке меню, а окно скрывается, когда вы из него уходите. Вместо карточек звуки.'),
  soft: say('Panda stays in the Dock and the menu bar. During calls and recordings its window goes once, and meeting titles are not shown. A dot in the menu bar says that it records.', 'Panda остаётся в Dock и строке меню. Во время звонка и записи окно один раз скрывается, названия встреч не показываются. Точка в строке меню говорит, что запись идёт.'),
  off: say('Panda works like any other app, during calls too.', 'Panda ведёт себя как обычное приложение, в том числе во время звонка.'),
})[mode]
export const modeInfo = () => say('macOS draws the microphone and audio recording indicators itself, and they stay in every mode. Tell people you record them, and get their consent where the law asks for it.', 'Индикатор микрофона и записи звука рисует сама macOS, он остаётся в любом режиме. Предупреждайте людей, что вы их записываете, и берите согласие там, где этого требует закон.')
/** Settings → Notifications → Meeting reminders, "When a call starts" */
export const callStartsText = (hidden: boolean) => hidden
  ? say('Plays a sound when a call starts and nothing is recording. In Soft hide a card comes too. With reminders off, Panda says nothing of calls.', 'Когда начинается звонок, а запись не идёт, звучит сигнал. При мягком скрытии появляется и карточка. Если напоминания выключены, о звонках Panda не сообщает.')
  : say('Asks you to record when a call starts.', 'Предлагает запись в начале звонка.')
export const autoStopText = () => say(
  'Ends the recording about two minutes after the call ends. With Hide Panda off, a few seconds after you hang up.',
  'Останавливает запись примерно через две минуты после конца звонка. Если Panda не скрывается, то через несколько секунд.')
