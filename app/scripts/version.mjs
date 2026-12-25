// The version and the build people see. PANDA_BUILD pins the build's name, so two builds can be compared.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// not import.meta.dirname: electron-vite bundles this into its config, and there that is the folder of the config
export const app = join(dirname(fileURLToPath(import.meta.url)), '..')
export const repo = join(app, '..')
export const NAME = 'Panda', ID = 'panda', APP_ID = 'io.github.aldaani.panda'
/** for gh; src/shared/updateRules.ts has the address */
export const REPOSITORY = 'AlDAani/panda'
const read = (file) => JSON.parse(readFileSync(join(app, file), 'utf8'))
export const { version } = read('package.json')
const { onGitHub, windows, ...card } = read('whats-new.json')
/**
 * What is new in it, in ru and en. The update card shows four lines of it, in 1.0.0 as well, and in later versions the
 * dialog has the whole text. What a person has to know before the download is its first sentence. It is read in the version
 * before: a place in Settings that is new has to be named together with the version that has it. More goes into onGitHub.
 */
export const notes = card
/**
 * More characters than this never fit the four lines. Fewer may not either: in the narrowest sidebar a Russian text of 70
 * with long words takes five. Whether this version's text fits is measured by e2e/visibilityUpdates.spec.ts and by nothing else.
 */
export const CARD_TEXT = 80
/** The same for Windows, where the first text does not fit it: it may speak of the menu bar */
export const windowsNotes = windows ?? notes
/** The text of the release on GitHub, where there is room for the rest (onGitHub). */
export const releaseText = ['ru', 'en'].flatMap((l) => [notes[l], onGitHub?.[l]]).filter(Boolean).join('\n\n')
/** The whole name of the commit the sources are at; none when anything here differs from it, or without git */
export function cleanCommit() {
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  try { return git('status', '--porcelain') ? undefined : git('rev-parse', 'HEAD') } catch { return undefined }
}
/** The commit; a plus sign: built with changes not committed. */
export function buildNumber() {
  if (process.env.PANDA_BUILD) return process.env.PANDA_BUILD
  const git = (...args) => execFileSync('git', args, { cwd: app, encoding: 'utf8' }).trim()
  try { return `${git('rev-parse', '--short=8', 'HEAD')}${git('status', '--porcelain', '--', '.') ? '+' : ''}` } catch { return 'local' }
}
