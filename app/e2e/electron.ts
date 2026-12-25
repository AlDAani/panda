import { _electron, type ElectronApplication } from '@playwright/test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { firstKeys } from '../src/shared/dictation'

type Options = Omit<NonNullable<Parameters<typeof _electron.launch>[0]>, 'env'> & {
  env: Record<string, string | undefined>
  /** false: the person picked Don't hide. A new profile is on Soft hide, which has its own rules for calls (softHide.spec.ts) */
  hides?: false
}

function dontHide(profile: string, platform: string) {
  const file = join(profile, 'settings.json'), { record, open } = firstKeys(platform)
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  writeFileSync(file, JSON.stringify({ recordingShortcut: record, openShortcut: open, ...saved, discreetSeeded: true, hideWhenSharing: false, pandaVisibility: 'off' }))
}

/**
 * The one way a spec starts Panda (test/e2eSafety.test.ts sees to it). Someone sits at the computer the tests run on,
 * maybe in a call and with their own Panda open, so a test copy leaves them alone whatever the spec forgets:
 * - its windows stay hidden, unless PANDA_BACKGROUND=0 asks to watch
 * - it speaks English, whatever this computer's language, for a spec that does not say otherwise
 * - it is a preview (isPreview in paths.ts): no shortcut of theirs is taken and the keychain is not asked. Its library
 *   starts empty, unlike that of pnpm preview
 * - it has a profile of its own, and never their models or update list
 * - it is silent, and guard.cjs keeps it off the clipboard, the browser and the screen
 */
export const electron = {
  launch({ hides, ...o }: Options): Promise<ElectronApplication> {
    if (!o.env.PANDA_USER_DATA) throw new Error('A test copy needs a profile of its own: set PANDA_USER_DATA')
    const env = { PANDA_BACKGROUND: '1', PANDA_SYSTEM_LANGUAGES: 'en-US', PANDA_PREVIEW_EMPTY: '1', ...o.env, PANDA_FAKE: '1', PANDA_PREVIEW: '1' } as Record<string, string | undefined>
    delete env.PANDA_MODELS_DIR; delete env.PANDA_UPDATE_FEED
    if (hides === false) dontHide(o.env.PANDA_USER_DATA, env.PANDA_FAKE_PLATFORM ?? process.platform)
    return _electron.launch({ ...o, env: env as Record<string, string>, args: ['-r', join(import.meta.dirname, 'guard.cjs'), '--mute-audio', ...(o.args ?? [])] })
  },
}
