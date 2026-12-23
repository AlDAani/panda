import { language } from '../src/shared/i18n'

/** Words of this app's own: Russian for a Russian interface, English for any other. */
export const say = (en: string, ru: string): string => (language() === 'ru' ? ru : en)
