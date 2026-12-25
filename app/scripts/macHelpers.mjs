// The programs a Mac's Panda carries in resources/bin. Git ignores the folder, so a helper left by
// an older build stays there under a name people's AI apps may still call. electron-builder.yml names the same files,
// and scripts/check.mjs looks for exactly these in the finished app.
import { lstatSync, readdirSync, readlinkSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { OLD_MCP_HELPER } from '../src/shared/oldNames.ts'

export const MAC_HELPERS = ['panda-mac', 'panda-audio', 'panda-mcp', 'panda-notifications.node', 'whisper-server', 'parakeet-server']

/** Goes itself; what a link points to stays. rmSync passes over a link to nothing without a word. */
const remove = (path) => { if (lstatSync(path).isDirectory()) rmSync(path, { recursive: true }); else unlinkSync(path) }
/** Removes whatever isn't in the list, and says what that was. keep: the list, or a question put for each name */
export function clearStrays(bin, keep) {
  let names
  try { names = readdirSync(bin) } catch (e) { if (e.code === 'ENOENT') return []; throw e }
  const strays = names.filter((name) => !(typeof keep === 'function' ? keep(name) : keep.includes(name)))
  for (const name of strays) remove(join(bin, name))
  return strays
}

/**
 * AI apps set up with 1.0.0 have the helper's old path in their settings, where Panda can't correct it, so the finished
 * app answers there too. The link is relative: the app may be moved. Whatever else has the name in the app goes.
 */
export function linkOldHelper(bin) {
  const path = join(bin, OLD_MCP_HELPER)
  if (lstatSync(path, { throwIfNoEntry: false })) remove(path)
  symlinkSync('panda-mcp', path)
}
/** Is that link there, and nothing else under its name? */
export function hasOldHelper(bin) { try { return readlinkSync(join(bin, OLD_MCP_HELPER)) === 'panda-mcp' } catch { return false } }
