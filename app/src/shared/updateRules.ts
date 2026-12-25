/** What a release says of itself: panda-latest.json (Windows: panda-latest-windows.json), a file of a kilobyte next to the app on GitHub. */
export type Release = { version: string; size: number; sha256: string; notes?: { ru?: string; en?: string }; /** the certificate it is signed with, as codesign states it; none: signed without one */ signer?: string
  /** Windows: bytes of the app once it is installed */ installed?: number }

export type PandaUpdate = {
  /** this Panda */
  version: string
  /** can this copy replace itself? A development build and a copy opened from a disk image can't */
  able: boolean
  /** it looks for new versions by itself */
  on: boolean
  state: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'error'
  /** what went wrong: no answer, a download that broke off, a file that is not what it should be, no room on the disk, another signature than this app's */
  error?: 'offline' | 'download' | 'damaged' | 'space' | 'signer'
  /** why Restart has to wait: a recording or a call, for as long as it lasts, or a last try that could not put the new version in place */
  blocked?: 'recording' | 'call' | 'place'
  /** Restart was pressed: the new version is made ready, or Panda is on its way out for it */
  preparing?: boolean
  next?: string
  size?: number
  notes?: string
  /** bytes that have to be free, where the texts name no fixed size (Windows) */
  room?: number
  /** 0 to 1 while it downloads */
  progress?: number
  /** put away with its cross until the next version or the next start */
  later?: boolean
}

/** Bytes that have to be free on a Mac for the download, the unpacked app and the old one, side by side. The texts name it, so it is a round number the way Finder counts. */
export const MAC_ROOM = 1.5e9
export const REPOSITORY = 'https://github.com/AlDAani/panda'
export const ASSET = 'Panda-mac-arm64.zip'
export const LATEST = `${REPOSITORY}/releases/latest/download/panda-latest.json`
export const tagOf = (version: string) => `panda-v${version}`
/** From the version, never from the file: what is downloaded always comes from this app's own releases. */
export const downloadUrl = (version: string) => `${REPOSITORY}/releases/download/${tagOf(version)}/${ASSET}`

/**
 * Windows has a list and an installer of its own on the same release. Every release carries both lists: `latest` is one
 * release for both systems, and one without a system's list hides that system's newest version from it.
 */
export const WINDOWS_ASSET = 'Panda-windows-x64-setup.exe'
export const WINDOWS_LIST = 'panda-latest-windows.json'
export const WINDOWS_LATEST = `${REPOSITORY}/releases/latest/download/${WINDOWS_LIST}`
export const windowsDownloadUrl = (version: string) => `${REPOSITORY}/releases/download/${tagOf(version)}/${WINDOWS_ASSET}`

const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/
export function newer(a: string, b: string): boolean {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}
export function readRelease(v: unknown): Release | undefined {
  const r = v as Partial<Release> | null
  if (!r || typeof r !== 'object' || typeof r.version !== 'string' || !VERSION.test(r.version)) return undefined
  if (!Number.isSafeInteger(r.size) || r.size! <= 0 || r.size! > 2 ** 31 || typeof r.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(r.sha256)) return undefined
  const text = (s: unknown) => (typeof s === 'string' ? s.slice(0, 2000) : undefined)
  return { version: r.version, size: r.size!, sha256: r.sha256, notes: { ru: text(r.notes?.ru), en: text(r.notes?.en) }, signer: text(r.signer),
    ...(Number.isSafeInteger(r.installed) && r.installed! > 0 ? { installed: r.installed } : {}) }
}

/** The app folder this program runs from, if it is a place where it can be replaced. */
export function appBundle(execPath: string): string | undefined {
  const at = execPath.indexOf('.app/Contents/MacOS/')
  if (at < 0) return undefined
  const bundle = execPath.slice(0, at + 4)
  // opened straight from a disk image, or from Downloads before it was moved: macOS runs a read-only copy
  return /^\/Volumes\/|\/AppTranslocation\//.test(bundle) ? undefined : bundle
}
