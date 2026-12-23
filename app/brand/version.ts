import { say } from './say'

declare const __PANDA_VERSION__: string
declare const __PANDA_BUILD__: string
declare const __YOGURT_VERSION__: string
/** This Panda, for Settings and About */
export const versionText = () => (typeof __PANDA_VERSION__ === 'string' ? `Panda ${__PANDA_VERSION__}` : 'Panda')
/** Which commit it is, and which Yogurt it stands on */
export const buildText = () => (typeof __PANDA_BUILD__ === 'string' ? `${say('Build', 'Сборка')} ${__PANDA_BUILD__} · Yogurt ${__YOGURT_VERSION__}` : '')
