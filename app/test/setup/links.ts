import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Whether a link to a file can be made here. Windows lets only an administrator, as on GitHub's computers, or a person who
 * switched on its developer mode; for anyone else pnpm build would stop at a test of what Panda does with a link. On GitHub
 * those tests have to run, so there it is an error.
 */
export const canLink = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'panda-link-'))
  try { symlinkSync('gone', join(dir, 'link')); return true } catch (e) { if (process.env.GITHUB_ACTIONS) throw e; return false } finally { rmSync(dir, { recursive: true, force: true }) }
})()
