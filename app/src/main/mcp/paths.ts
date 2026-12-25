import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, posix, win32 } from 'node:path'
import { dropNow, renameNow } from '../heldFile'

/** Windows: the pipe's name is in this file in the profile folder, where the helper reads it */
export const PIPE_FILE = 'mcp.pipe'
/** Windows and Linux: the program the helper starts when Panda is closed */
export const LAUNCH_FILE = 'mcp-launch'

/**
 * Where AI apps reach Panda. Mac and Linux: a Unix socket in the profile folder, only for this person.
 * Windows: a named pipe. Its name is new each launch (id) and only written to the profile folder, so another
 * person on the same PC can't find it or take the name before Panda does.
 */
export function mcpAddress(platform: string, profile: string, id: string): string {
  return platform === 'win32' ? `\\\\.\\pipe\\panda-mcp-${id}` : posix.join(profile, 'mcp.sock')
}

/** small files the helper reads, written whole so it never reads half of one */
export function writeWhole(path: string, text: string) {
  writeFileSync(`${path}.part`, text)
  renameNow(`${path}.part`, path)
}

/**
 * Windows: tells the helper the pipe's name. Only the Panda that holds the single-instance lock writes it: a second
 * launch hands off to that one and quits, and its own pipe, gone a moment later, must never replace the running one's
 * (an AI app's --hidden start left the helper pointed at a pipe that no longer existed). true: written.
 */
export function publishPipe(platform: string, profile: string, address: string, primary: boolean): boolean {
  if (platform !== 'win32' || !primary) return false
  writeWhole(join(profile, PIPE_FILE), address)
  return true
}

/**
 * What the helper starts when Panda is closed. Windows: the installed Panda.exe. Linux: the AppImage, wherever
 * it was started from this time. A Mac opens Panda by its bundle id, and a dev or test run would start a bare Electron.
 */
export function launchCommand(platform: string, packaged: boolean, execPath: string, env: Record<string, string | undefined>): string | undefined {
  if (!packaged) return undefined
  if (platform === 'win32') return execPath
  if (platform === 'linux') return env.APPIMAGE || undefined
  return undefined
}

/**
 * AI apps are given a copy in the profile folder. Linux: the AppImage is mounted somewhere new each launch. Windows: an
 * update ends every program that runs from the install folder, and would take the AI app's connection with it.
 */
export function helperCopyPath(platform: string, profile: string): string | undefined {
  if (platform === 'win32') return win32.join(profile, 'bin', 'panda-mcp.exe')
  return platform === 'linux' ? posix.join(profile, 'bin', 'panda-mcp') : undefined
}

/**
 * Puts the helper at dest when it isn't there already, in one step: an AI app may be running the old copy, and
 * writing over a running program fails. true: copied.
 * Windows won't put another file in a running program's place either, but lets it be renamed: the old one steps aside,
 * and goes at a later start, when nobody runs it.
 */
export function installHelper(src: string, dest: string, platform: string = process.platform): boolean {
  if (!existsSync(src)) return false
  const aside = `${basename(dest)}.old-`
  if (platform === 'win32' && existsSync(dirname(dest))) for (const name of readdirSync(dirname(dest)).filter((n) => n.startsWith(aside) || (n.startsWith(`${basename(dest)}.`) && n.endsWith('.part')))) {
    try { rmSync(join(dirname(dest), name)) } catch { /* it still runs */ }
  }
  const bytes = readFileSync(src)
  if (existsSync(dest) && readFileSync(dest).equals(bytes)) return false
  mkdirSync(dirname(dest), { recursive: true })
  const part = `${dest}.${process.pid}.part`
  const old = platform === 'win32' && existsSync(dest) ? join(dirname(dest), aside + Date.now()) : undefined
  try {
    copyFileSync(src, part)
    chmodSync(part, 0o755)
    if (old) renameNow(dest, old, platform)
    // a scanner looks at a program that was just written
    try { renameNow(part, dest, platform) } catch (e) { if (old) renameNow(old, dest, platform); throw e }
  } catch (e) { dropNow(part, platform); throw e }
  return true
}
