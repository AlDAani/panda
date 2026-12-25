import { chmodSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createCompanion, type Companion } from '../src/main/companion'
import type { Advert } from '../src/main/companion/advertise'
import { createPhoneConnection } from '../src/main/companion/connection'
import { generateKeyPair } from '../src/main/companion/noise'
import { ready } from '../src/main/companion/sodium'
import { openStore, type Store } from '../src/main/store'
import type { CompanionStatus } from '../src/shared/companion'
import { pairAsPhone, session } from './helpers/companionClient'

beforeAll(() => ready())
let store: Store, dir: string, hushed: boolean, adverts: (Advert | null)[], sent: CompanionStatus[], companion: Companion | undefined, goodbye: () => Promise<void>
const save = vi.fn(), start = vi.fn(), open = vi.fn((s: string) => s.slice(7))
const stops: (() => unknown)[] = []
beforeEach(() => {
  store = openStore(':memory:'); dir = mkdtempSync(join(tmpdir(), 'panda-phone-switch-')); hushed = false; adverts = []; sent = []; companion = undefined; goodbye = async () => {}
  vi.resetAllMocks()
  open.mockImplementation((s) => s.slice(7))
  start.mockImplementation(async () => (companion = await createCompanion({
    store, userDataDir: dir, seal: (s) => 'sealed:' + s, open, deviceName: () => 'Test Mac', log: () => {},
    ask: async () => ({ answer: '', sources: [] }), importRecording: async () => {}, audioFiles: async () => [], ops: { notesRewrite: () => {} },
    host: '127.0.0.1', advertiser: { publish: (a) => adverts.push(a), stop: () => adverts.push(null), destroy: () => goodbye() },
  })))
})
afterEach(async () => { for (const stop of stops.splice(0)) await stop(); store.close(); rmSync(dir, { recursive: true, force: true }) })

const make = (on = false) => {
  const c = createPhoneConnection({ store, on, save, start, hushed: () => hushed, changed: (s) => sent.push(s), log: () => {} })
  stops.push(() => c.stop())
  return c
}
/** a phone paired and gone again, as a copy from before the switch has it */
async function pairedEarlier() {
  const c: Companion = await start(), { code } = await c.startPairing()
  expect((await pairAsPhone(c.port()!, code, generateKeyPair())).result.type).toBe('pairOk')
  await c.stop()
  store.db.exec('UPDATE companion_devices SET last_seen = 5')
  start.mockClear(); companion = undefined; adverts = []
}
const answers = (port: number) => new Promise<boolean>((resolve) => {
  const s = connect(port, '127.0.0.1', () => { s.destroy(); resolve(true) })
  s.on('error', () => resolve(false))
})

it('off, which is how it comes, nothing runs: no port, no announcement, no key, and pairing is refused', async () => {
  const c = make()
  await c.look()
  expect(c.status()).toEqual({ on: false, waits: false, paired: null, pairing: null, pairingClosed: null, error: null, connected: false, syncing: false })
  await expect(c.startPairing()).rejects.toThrow('off')
  expect(start).not.toHaveBeenCalled()
  expect(readdirSync(dir)).toEqual([])
})

it('a phone paired in an earlier build is shown and can be unpaired, and still nothing starts by itself', async () => {
  await pairedEarlier()
  const c = make()
  await c.look()
  expect(c.status()).toMatchObject({ on: false, paired: { name: 'Test iPhone', lastSeen: 5 } })
  expect(start).not.toHaveBeenCalled()
  await c.unpair()
  expect(sent.at(-1)).toMatchObject({ on: false, paired: null })
  expect(store.db.prepare('SELECT 1 FROM companion_devices').get()).toBeUndefined()
})

it('switched on it is still quiet until a phone is paired; switched off, port, session and announcement end at once and the phone stays paired', async () => {
  const c = make()
  await c.set(true)
  expect(save).toHaveBeenLastCalledWith(true)
  expect(companion!.port()).toBeNull()
  expect(adverts.filter(Boolean)).toEqual([])
  await c.startPairing()
  const port = companion!.port()!, phone = generateKeyPair(), { result, desktop } = await pairAsPhone(port, c.status().pairing!.code, phone)
  expect(result.type).toBe('pairOk')
  const s = await session(port, phone, desktop!.key)
  await s.request('hello', { schema: 1 })
  expect(sent.at(-1)).toMatchObject({ on: true, connected: true, paired: { name: 'Test iPhone' } })
  await c.set(false)
  await s.raw.closed
  expect(await answers(port)).toBe(false)
  expect(adverts.at(-1)).toBeNull()
  expect(c.status()).toMatchObject({ on: false, connected: false, paired: { name: 'Test iPhone' } })
  // on again, it listens for the same phone at the same place
  await c.set(true)
  expect(companion!.port()).toBe(port)
  const again = await session(port, phone, desktop!.key)
  expect((await again.request('hello', { schema: 1 })).type).toBe('ok')
  again.close()
})

it('a switch pressed again while it starts ends as it was pressed last', async () => {
  await pairedEarlier()
  const c = make()
  await Promise.all([c.set(true), c.set(false)])
  expect(c.status().on).toBe(false)
  expect(companion?.port() ?? null).toBeNull()
  await Promise.all([c.set(true), c.set(false), c.set(true)])
  expect(companion!.port()).not.toBeNull()
})

it('a choice that can not be saved is not acted on', async () => {
  save.mockImplementationOnce(() => { throw new Error('settings') })
  const c = make()
  await expect(c.set(true)).rejects.toThrow('settings')
  expect(c.status().on).toBe(false)
  expect(start).not.toHaveBeenCalled()
})

it('during a call that Panda hides from nothing new is started, so no system question comes up; what runs goes on', async () => {
  await pairedEarlier()
  hushed = true
  const c = make(true)
  await c.look()
  expect(c.status()).toMatchObject({ on: true, waits: true, paired: { name: 'Test iPhone' } })
  expect(start).not.toHaveBeenCalled()
  hushed = false
  await c.look()
  expect(sent.at(-1)).toMatchObject({ on: true, waits: false })
  const port = companion!.port()!
  hushed = true
  await c.look()
  expect(c.status().waits).toBe(false)
  expect(await answers(port)).toBe(true)
  // with no phone, the first pairing would open the port and bring the question: it waits too
  await c.unpair()
  expect(c.status().waits).toBe(true)
  await expect(c.startPairing()).rejects.toThrow('waits')
  expect(companion!.port()).toBeNull()
})

it('a start that fails says so, and pairing tries again', async () => {
  start.mockRejectedValueOnce(new Error('disk'))
  const c = make()
  await c.set(true)
  expect(c.status()).toMatchObject({ on: true, error: 'listen' })
  await c.startPairing()
  expect(c.status()).toMatchObject({ error: null, pairing: { code: expect.stringMatching(/^\d{6}$/) } })
})

it('stops when Panda quits, and is back when the quit is called off', async () => {
  await pairedEarlier()
  const c = make(true)
  await c.look()
  const port = companion!.port()!
  await c.stop()
  expect(await answers(port)).toBe(false)
  await c.look()
  expect(start).toHaveBeenCalledOnce()
  await c.resume()
  expect(await answers(port)).toBe(true)
})

it('the port closes without waiting for the goodbye on the network', async () => {
  await pairedEarlier()
  const c = make(true)
  await c.look()
  const port = companion!.port()!
  let said = () => {}
  goodbye = () => new Promise((resolve) => { said = resolve })
  const off = c.set(false)
  await expect.poll(() => answers(port)).toBe(false)
  said()
  await off
})

// Windows: a scanner has the file open. chmod stands in for it here, and changes nothing there
it.skipIf(process.platform === 'win32')('a key file that can not be read just now does not cost the pairing', async () => {
  await pairedEarlier()
  const c = make(), file = join(dir, 'companion.json')
  chmodSync(file, 0)
  try {
    await c.set(true)
    expect(c.status()).toMatchObject({ error: 'listen', paired: { name: 'Test iPhone' } })
  } finally { chmodSync(file, 0o600) }
  await c.look()
  expect(c.status()).toMatchObject({ error: null, paired: { name: 'Test iPhone' } })
  expect(companion!.port()).not.toBeNull()
})
