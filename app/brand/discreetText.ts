import { say } from './say'

export const discreetText = () => say(
  'During calls and recordings Panda takes its window, its Dock and menu bar icons, the recording indicator, cards and notifications off the screen. Sounds say that a recording started, stopped or went wrong. Start and stop recording, and open the window, with their shortcuts. macOS draws the microphone and audio recording indicators itself, and they stay. Tell people you record them, and get their consent where the law asks for it.',
  'Во время звонка и записи Panda убирает с экрана своё окно, значки в Dock и строке меню, плашку записи, карточки и уведомления. О начале, остановке и сбое записи говорят звуки. Запись включается и выключается горячей клавишей, окно открывается своей. Индикатор микрофона и записи звука рисует сама macOS, он остаётся. Предупреждайте людей, что вы их записываете, и берите согласие там, где этого требует закон.')
/** Settings → Notifications → Meeting reminders, "When a call starts" */
export const callStartsText = (hidden: boolean) => hidden
  ? say('Plays a sound when a call starts and nothing is recording.', 'Когда начинается звонок, а запись не идёт, звучит сигнал.')
  : say('Asks you to record when a call starts.', 'Предлагает запись в начале звонка.')
export const autoStopText = () => say(
  'Ends the recording about two minutes after the call ends. While Panda is not hidden, a few seconds after you hang up.',
  'Останавливает запись примерно через две минуты после конца звонка. Если Panda не скрывается, то через несколько секунд.')
