import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { heldFile, renameNow, renameSoon } from '../src/main/heldFile'

const held = (code = 'EPERM') => Object.assign(new Error(code), { code })
it('only Windows holds a file that another program has open', () => {
  for (const code of ['EBUSY', 'EPERM', 'EACCES']) { expect(heldFile(held(code), 'win32')).toBe(true); expect(heldFile(held(code), 'darwin')).toBe(false) }
  expect(heldFile(held('ENOENT'), 'win32')).toBe(false); expect(heldFile(undefined, 'win32')).toBe(false)
})
it('a rename waits for a scanner to let go, for two seconds at most', async () => {
  vi.useFakeTimers()
  try {
    let left = 3
    const move = vi.fn(async () => { if (left-- > 0) throw held() }), done = renameSoon('a', 'b', 'win32', move)
    await vi.advanceTimersByTimeAsync(400); await done; expect(move).toHaveBeenCalledTimes(4); expect(move).toHaveBeenLastCalledWith('a', 'b')
    const never = vi.fn(async () => { throw held('EBUSY') }), failed = expect(renameSoon('a', 'b', 'win32', never)).rejects.toThrow('EBUSY')
    await vi.advanceTimersByTimeAsync(3000); await failed; expect(never).toHaveBeenCalledTimes(21)
    // anything else, and any other system, fails at once as before
    for (const [os, code] of [['win32', 'ENOENT'], ['darwin', 'EPERM']]) { const once = vi.fn(async () => { throw held(code) }); await expect(renameSoon('a', 'b', os, once)).rejects.toThrow(code); expect(once).toHaveBeenCalledOnce() }
  } finally { vi.useRealTimers() }
})
it('where nobody can wait there are three tries', () => {
  let left = 2
  const move = vi.fn(() => { if (left-- > 0) throw held() }); renameNow('a', 'b', 'win32', move); expect(move).toHaveBeenCalledTimes(3)
  const never = vi.fn(() => { throw held() }); expect(() => renameNow('a', 'b', 'win32', never)).toThrow('EPERM'); expect(never).toHaveBeenCalledTimes(3)
  never.mockClear(); expect(() => renameNow('a', 'b', 'darwin', never)).toThrow('EPERM'); expect(never).toHaveBeenCalledOnce()
})

it('nothing in the app moves a file without that patience, but for the few that need none', () => {
  const main = join(__dirname, '../src/main'), names = readdirSync(main, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.ts'))
  const direct = names.filter((f) => /import \{[^}]*\brename(Sync)?\b[^}]*\} from 'node:fs(\/promises)?'/.test(readFileSync(join(main, f), 'utf8')) || /\bfsp?\.rename(Sync)?\(/.test(readFileSync(join(main, f), 'utf8')))
  // the exporter's own list of what is held; tests; a Mac's library of 1.0.0; Linux; the log, which goes on in the old file; and settings that can't be read at all
  expect(direct.sort()).toEqual(['autoExport.ts', 'database.ts', 'discreet.ts', 'fakeCapture.ts', 'heldFile.ts', 'log.ts', 'loginItem.ts'])
})
