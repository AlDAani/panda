import { language } from '../src/shared/i18n'

export const discreetText = () => language() === 'ru'
  ? 'Во время звонка и записи Panda убирает с экрана своё окно, значки в Dock и строке меню, плашку записи, карточки и уведомления. Запись включается и выключается горячей клавишей, окно открывается своей. Индикатор микрофона и записи звука рисует сама macOS, он остаётся.'
  : 'During calls and recordings Panda takes its window, its Dock and menu bar icons, the recording indicator, cards and notifications off the screen. Start and stop recording, and open the window, with their shortcuts. macOS draws the microphone and audio recording indicators itself, and they stay.'
