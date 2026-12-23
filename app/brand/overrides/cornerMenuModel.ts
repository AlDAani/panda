import { projectRepository } from '../../../shared/project'
import type { UpdateStatus } from '../../../shared/types'

/** Without upstream's changelog, Discord, iPhone app and link sharing: those are Frigade's. No feedback either: this repository takes no issues. */
type Row = 'news' | 'github' | 'discord' | 'ios' | 'shortcuts' | 'feedback' | 'divider' | 'shared-links' | 'trash' | 'settings'
export const cornerRows: readonly Row[] = ['github', 'shortcuts', 'divider', 'trash', 'settings']
export const cornerLinks = {
  news: projectRepository + '/commits/main',
  github: projectRepository,
  discord: projectRepository,
  ios: projectRepository,
  feedback: projectRepository,
}

export function restartState(status: UpdateStatus | undefined, recording: boolean) {
  if (status?.state !== 'ready') return 'hidden'
  return recording ? 'after-recording' : 'ready'
}
export function newerRelease(_candidate?: string, _opened?: string | null) { return false }
export function knownRelease(status?: UpdateStatus) { return status?.version }
