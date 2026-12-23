import { say } from './say'

declare const __PANDA_BUILD__: string
/** Yogurt's version says which upstream this is; the build says which Panda. */
export const versionText = (upstream: string) => (typeof __PANDA_BUILD__ === 'string' && upstream ? `${upstream} · ${say('build', 'сборка')} ${__PANDA_BUILD__}` : upstream)
