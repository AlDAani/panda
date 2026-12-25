import { readFileSync, rmSync, writeFileSync } from 'node:fs'

export type Notice = { title: string; body: string; meetingId?: string; /** where a click leads instead: a route, or 'updates' */ to?: string; /** one of a kind: a new one takes the place of the one that waits */ key?: string; at: number }

/**
 * What the person must know (a recording broke, a side was not heard) but not on a shared screen: said once the call is
 * over. Kept in a file until it is said, so quitting or a crash does not lose it.
 */
export function createNotices(d: { file: string; hidden(): boolean; show(n: Notice): void }) {
  let waiting: Notice[] = []
  try {
    const saved: unknown = JSON.parse(readFileSync(d.file, 'utf8'))
    if (Array.isArray(saved)) waiting = saved.filter((n): n is Notice => !!n && typeof n.title === 'string' && typeof n.body === 'string' && typeof n.at === 'number')
  } catch { /* none were left */ }
  const save = () => {
    try { if (waiting.length) writeFileSync(d.file, JSON.stringify(waiting), { mode: 0o600 }); else rmSync(d.file, { force: true }) }
    catch (e) { console.warn('PANDA', 'could not keep a notice', e) }
  }
  const others = (key?: string) => (key === undefined ? waiting : waiting.filter((n) => n.key !== key))
  const release = () => {
    if (d.hidden() || !waiting.length) return
    const all = waiting; waiting = []
    for (const n of all) { try { d.show(n) } catch (e) { console.warn('PANDA', 'could not show a notice', e) } }
    save()
  }
  return {
    tell(n: Omit<Notice, 'at'>, at = Date.now()) { waiting = [...others(n.key), { ...n, at }]; save(); release() },
    /** it is no longer so: what still waits to be said of it is not said */
    drop(key: string) { const left = others(key); if (left.length !== waiting.length) { waiting = left; save() } },
    /** the screen is the person's own again */
    release,
  }
}
