import { renameSync, rmSync } from 'node:fs'
import { rename, rm } from 'node:fs/promises'

const HELD = new Set(['EBUSY', 'EPERM', 'EACCES'])
/** Windows lets nobody rename or replace a file another program has open: an editor, or a virus scanner that still looks at what was just written. */
export const heldFile = (e: unknown, os: string = process.platform): boolean => os === 'win32' && HELD.has((e as NodeJS.ErrnoException | null)?.code ?? '')

/** A rename that waits up to two seconds for a scanner to let go. */
export async function renameSoon(from: string, to: string, os: string = process.platform, move: (from: string, to: string) => Promise<void> = rename): Promise<void> {
  for (let left = 20; ; left--) {
    try { return await move(from, to) } catch (e) { if (!left || !heldFile(e, os)) throw e }
    await new Promise((r) => setTimeout(r, 100))
  }
}
/** The same where nobody can wait: three tries within a moment, or as many as are given. */
export function heldNow<T>(work: () => T, os: string = process.platform, tries = 3): T {
  for (let left = tries - 1; ; left--) {
    try { return work() } catch (e) { if (left <= 0 || !heldFile(e, os)) throw e }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30)
  }
}
export const renameNow = (from: string, to: string, os: string = process.platform, move: (from: string, to: string) => void = renameSync, tries?: number): void => heldNow(() => move(from, to), os, tries)
/** heldNow, for what nothing can go on without: about ten seconds. Only while Panda starts, when there is nothing to stall yet. */
export const START_TRIES = 330

/** Deletes a folder or a file with everything in it, trying again for some seconds while a scanner has a part of it open. */
export const removeSoon = (path: string): Promise<void> => rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
/** Deletes a file nothing needs any more. One that stays held is only logged: no work stops for it. true: it is gone. */
export function dropNow(path: string, os: string = process.platform): boolean {
  try { heldNow(() => rmSync(path, { force: true }), os); return true } catch (e) { console.warn('PANDA', 'a file that is not needed any more could not be deleted', e); return false }
}
