// The switch in Settings → iPhone. Off, which is how Panda comes, nothing of the companion runs: no port, nothing said on
// the network, the key left closed in its file. A phone paired earlier stays paired and is still shown.
import type { Store } from '../store'
import type { CompanionStatus } from '../../shared/companion'
import type { Companion } from './index'

export type PhoneConnection = ReturnType<typeof createPhoneConnection>

export function createPhoneConnection(d: {
  store: Pick<Store, 'db'>
  /** as it was saved */
  on: boolean
  /** throws when it can't be saved: then nothing changes */
  save: (on: boolean) => void
  start: () => Promise<Companion>
  /**
   * A call or recording is on and Panda hides during it. The first time it listens or announces itself the system may
   * ask about the network, and for the key the keychain may ask too, so nothing new is started until it is over. What
   * already runs goes on: it shows nothing.
   */
  hushed: () => boolean
  changed: (s: CompanionStatus) => void
  log: (...parts: unknown[]) => void
}) {
  let on = d.on, running: Companion | undefined, failed = false, stopped = false
  const phone = () => {
    const r = d.store.db.prepare('SELECT name, last_seen FROM companion_devices ORDER BY paired_at DESC LIMIT 1').get()
    return r ? { name: String(r.name), lastSeen: r.last_seen == null ? null : Number(r.last_seen) } : null
  }
  const status = (): CompanionStatus => {
    const s = running?.status() ?? { paired: phone(), pairing: null, pairingClosed: null, error: on && failed ? 'listen' : null, connected: false, syncing: false }
    return { ...s, on, waits: on && d.hushed() && (!running || (!s.paired && !s.pairing)) }
  }
  const tell = () => d.changed(status())

  /** One at a time, so the last word wins: switched off while it starts, it stops as soon as it has */
  let turning: Promise<void> = Promise.resolve()
  const look = () => {
    turning = turning.then(async () => {
      if (running && (!on || stopped)) {
        const c = running
        running = undefined
        await c.stop()
      } else if (on && !stopped && !running && !d.hushed()) {
        failed = false
        running = await d.start()
        running.onStatus(tell)
      }
    }).catch((err) => {
      failed = !running
      d.log('COMPANION', 'could not turn on or off', (err as NodeJS.ErrnoException)?.code ?? (err as Error)?.name)
    }).then(() => { if (!stopped) tell() })
    return turning
  }

  return {
    status,
    /** the switch, or a call that began or ended */
    look,
    async set(next: boolean) {
      d.save(next)
      on = next
      tell()
      await look()
    },
    async startPairing() {
      await look()
      if (!running || d.hushed()) throw new Error(on ? 'waits' : 'off')
      await running.startPairing()
    },
    async cancelPairing() { await running?.cancelPairing() },
    async unpair() {
      if (running) return running.unpair()
      d.store.db.exec('DELETE FROM companion_devices')
      tell()
    },
    /** Panda quits */
    stop() { stopped = true; return look() },
    /** it doesn't after all */
    resume() { if (!stopped) return; stopped = false; return look() },
  }
}
