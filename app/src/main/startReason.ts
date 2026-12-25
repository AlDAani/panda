/** Why this Panda is running, so a log says what opened it and an AI app's start can stay out of the way */
export type StartReason = 'login' | 'ai-app' | 'update' | 'user'

/** what panda-mcp passes, next to --hidden, when an AI app starts Panda */
export const AI_APP_ARG = '--started-by=ai-app'

/**
 * argv: Panda's own. env: PANDA_STARTED_BY=ai-app also counts.
 * --hidden alone is the login item (Windows, Linux); a Mac says so itself (openedAtLogin). --updated is the installer.
 */
export function startReason(o: { argv: string[]; env: Record<string, string | undefined>; openedAtLogin?: boolean }): StartReason {
  if (o.argv.includes(AI_APP_ARG) || o.env.PANDA_STARTED_BY === 'ai-app') return 'ai-app'
  if (o.openedAtLogin || o.argv.includes('--hidden')) return 'login'
  if (o.argv.includes('--updated')) return 'update'
  return 'user'
}

/** the switches Panda was started with, for the log: names only, so no folder or file name lands there */
export function startArgs(argv: string[]): string {
  const flags = argv.slice(1).filter((a) => a.startsWith('--')).map((a) => (/[\\/:]/.test(a) ? a.split('=')[0] : a))
  return flags.length ? flags.join(' ') : 'none'
}
