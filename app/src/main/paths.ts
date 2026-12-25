// a default import, so plain Node (local recording checks) can load this file too
import electron from 'electron'
import { readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

/**
 * Run from the sources Panda has another name, and so its own profile and its own key in the keychain. Under the
 * installed app's name it would open the real meetings, or be handed to the running Panda and bring its window up.
 */
export const appName = (): string => electron.app.isPackaged ? 'Panda' : 'Panda Dev'

/** The profile: ~/Library/Application Support/Panda, or Panda Dev from the sources. PANDA_USER_DATA uses a separate one (tests) */
export const userDataDir = (): string => process.env.PANDA_USER_DATA ?? join(electron.app.getPath('appData'), appName())

/** A path the Windows installer wrote down (build/installer.nsh): UTF-16 with a byte-order mark */
export function installerWrote(file: string): string {
  const raw = readFileSync(file)
  return (raw[0] === 0xff && raw[1] === 0xfe ? raw.subarray(2).toString('utf16le') : raw.toString('utf8')).trim()
}

/**
 * Where the downloaded models live (3 to 21 GB, about 70 for the largest): PANDA_MODELS_DIR, else the folder named in the
 * profile's models-dir.txt (a Windows installer wrote it), else <profile>/models.
 * Settings, meetings and logs stay in the profile either way.
 */
export const modelsFolder = (): string => {
  const env = process.env.PANDA_MODELS_DIR
  if (env && isAbsolute(env)) return env
  try {
    const chosen = installerWrote(join(userDataDir(), 'models-dir.txt'))
    if (chosen && isAbsolute(chosen)) return chosen
  } catch { /* no folder chosen */ }
  return join(userDataDir(), 'models')
}

/** Test mode: stand-ins for everything that needs a model, the microphone or a calendar */
export const isFake = (): boolean => process.env.PANDA_FAKE === '1'

/**
 * A preview (preview.ts): test mode beside the Panda that is really in use. What the two would share is left
 * alone: no shortcut is taken from it, the keychain is not asked, and nothing is uploaded.
 */
export const isPreview = (): boolean => process.env.PANDA_PREVIEW === '1'
