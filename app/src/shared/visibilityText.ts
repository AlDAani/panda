import { t } from './i18n'
import { say, sayOn } from './say'
import { shortcutLabel } from './dictation'
import type { Mode } from './visibility'

/**
 * What the modes are called and what they do: one wording for Settings, the first run and the menu of the menu bar icon,
 * which the main process draws. os: window.panda.os, or main's platform.
 */
export const modeNames = (): Record<Mode, string> => ({ off: say('Don’t hide', 'Не скрывать'), soft: say('Soft hide', 'Мягкое скрытие'), stealth: say('Full stealth', 'Полная невидимость') })
/** the item in the icon's menu that the modes lie under */
export const modeLabel = (mode: Mode): string => ({
  off: say('Visibility: Don’t hide', 'Видимость: не скрывать'), soft: say('Visibility: Soft hide', 'Видимость: мягкое скрытие'), stealth: say('Visibility: Full stealth', 'Видимость: полная невидимость'),
})[mode]
export const modeText = (mode: Mode, os: string): string => ({
  off: say('Panda works like any other app.', 'Panda ведёт себя как обычное приложение.'),
  soft: say('The window hides the first time you switch away. Meeting titles are hidden, the icons stay.', 'Окно скрывается один раз, когда вы из него уходите. Названия встреч не видны, значки остаются.'),
  stealth: sayOn(os, { mac: ['Never in the Dock. The window hides every time, and so does the menu bar icon. Sounds replace pop-ups.', 'Panda нет в Dock. Окно и значок каждый раз скрываются, вместо всплывающих окон — звуки.'],
    pc: ['Never in the taskbar. The window and the icon hide every time. Sounds replace pop-ups.', 'Panda нет в панели задач. Окно и значок каждый раз скрываются, вместо всплывающих окон — звуки.'] }),
})[mode]
export const modeInfo = (os: string): string => [
  say('A call starts when an app uses your microphone.', 'Звонок начинается, когда приложение включает микрофон.'),
  sayOn(os, { mac: ['macOS shows its own microphone indicator in every mode.', 'Свой индикатор микрофона macOS показывает в любом режиме.'],
    pc: ['Windows shows its own microphone icon in every mode, and its tooltip can name Panda.', 'Свой значок микрофона Windows показывает в любом режиме, и в подсказке может быть видно название Panda.'] }),
  say('Tell people you are recording them, and get their consent where the law asks for it.', 'Предупреждайте людей, что вы их записываете, и берите согласие там, где этого требует закон.'),
].join(' ')
/** In Full stealth, once the icon is gone, the keys are the only way to Panda. open and record: accelerators, left out where they don't work */
export function keysText(os: string, k: { open?: string; record?: string }): string {
  const mac = os === 'darwin'
  if (!k.open || !k.record) return sayOn(os, { mac: ['A shortcut doesn’t work, so the menu bar icon stays during calls.', 'Одно из сочетаний клавиш не работает, поэтому значок в строке меню остаётся.'],
    pc: ['A shortcut doesn’t work, so the icon stays during calls.', 'Одно из сочетаний клавиш не работает, поэтому значок у часов остаётся.'] })
  const open = shortcutLabel(k.open, mac), record = shortcutLabel(k.record, mac)
  return say(`${open} opens Panda, ${record} starts and stops a recording.`, `${open} открывает Panda, ${record} начинает и останавливает запись.`)
}
/** The first run's last page: what happens next. open: the accelerator that brings the window back, left out where it doesn't work. Linux hides nothing and has no shortcuts. */
export function nextText(os: string, open?: string): string {
  if (os === 'linux') return say('When your next call starts, Panda offers to record it.', 'Когда начнётся звонок, Panda предложит его записать.')
  const keys = open && shortcutLabel(open, os === 'darwin')
  return [
    say('When a call starts, Panda offers to record it.', 'Когда начнётся звонок, Panda предложит его записать.'),
    sayOn(os, { mac: ['Its window hides during calls', 'На время звонка окно скрывается'], pc: ['Its window goes out of the way during calls', 'На время звонка окно убирается'] })
      + (keys ? say(`, and ${keys} brings it back.`, `, вернуть его можно клавишами ${keys}.`) : '.'),
    say('You can change this in Settings, Visibility.', 'Изменить это можно в настройках, в разделе «Видимость».'),
    // last: where Windows puts the icon is nothing that can be changed there
    ...(os === 'darwin' ? [] : [say('The icon is by the clock, maybe under the arrow.', 'Значок у часов, возможно, под стрелкой.')]),
  ].join(' ')
}
/** Settings, Notifications: what "When a call starts" does in this mode */
export const callStartsText = (mode: Mode): string => ({
  off: t('Asks you to record when a call starts.'),
  soft: say('When a call starts and nothing is recording, a pop-up and a sound offer to record it.', 'Когда начинается звонок, а запись не идёт, появляется всплывающее окно и звучит сигнал.'),
  stealth: say('When a call starts and nothing is recording, you hear a sound.', 'Когда начинается звонок, а запись не идёт, звучит сигнал.'),
})[mode]
/** Settings, Recording: "Stop recording when the call ends". Hidden, nobody is asked, so it waits until the call is surely over. */
export const autoStopText = (mode: Mode): string => (mode === 'off'
  ? t('Automatically end the recording a few seconds after you hang up.')
  : say('Ends the recording about two minutes after the call.', 'Останавливает запись примерно через две минуты после звонка.'))
