import { dirOf, language } from './i18n'

/**
 * Words of this app's own: Russian for a Russian interface, English for any other. In one that is written right to left
 * the English stands between two marks that nobody sees: without them the full stop goes to the wrong end, and the signs
 * of a shortcut are torn apart. Marks and not an isolate, so that sentences put one after another stay in order.
 */
export const say = (en: string, ru: string): string => (language() === 'ru' ? ru : dirOf(language()) === 'rtl' ? `\u200e${en}\u200e` : en)
/** The same where a Mac and a PC need words of their own: [English, Russian]. os: window.panda.os, or main's platform. */
export const sayOn = (os: string, w: { mac: readonly [string, string]; pc: readonly [string, string] }): string => say(...(os === 'darwin' ? w.mac : w.pc))
