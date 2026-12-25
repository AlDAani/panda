import { closeSettings, openDetail, openFromCorner } from './cornerNavigation'
import { electron } from './electron'
import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { wavBytes } from '../src/main/asr/transcribe'
import { generateKeyPair } from '../src/main/companion/noise'
import { ready } from '../src/main/companion/sodium'
import { pairAsPhone, session } from '../test/helpers/companionClient'

// The iPhone companion on every computer. The real server starts (in fake mode on this computer only, not advertised);
// PANDA_FAKE_PLATFORM lets a Mac try the other screens.
const main = join(import.meta.dirname, '../out/main/index.js')
const profile = () => mkdtempSync(join(tmpdir(), 'panda-e2e-'))

for (const platform of ['win32', 'linux', 'darwin'] as const) {
  test(`on ${platform}: Settings switches the iPhone connection on and pairs, and Windows says how to let it through the firewall`, async () => {
    const dir = profile()
    const app = await electron.launch({ args: [main], env: { ...process.env, PANDA_FAKE_PLATFORM: platform, PANDA_USER_DATA: dir } })
    try {
      const page = await app.firstWindow()
      await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
      await openFromCorner(page, 'settings-open', 'connections', 'phone')
      await expect(page.getByTestId('settings-page-connections-phone').getByRole('heading', { name: 'iPhone' })).toBeVisible()
      const phone = page.getByTestId('phone-settings'), toggle = phone.getByRole('switch', { name: 'Connect with your iPhone' })
      await expect(toggle).toHaveAttribute('aria-checked', 'false')
      await expect(phone.getByTestId('phone-pair')).toHaveCount(0)
      await toggle.click()
      // by keyboard from here: focus goes on into the row that takes the button's place
      await phone.getByTestId('phone-pair').press('Enter')
      await expect(phone.getByTestId('phone-code')).toHaveText(/^\d{3}\d{3}$/)
      await expect(phone.getByTestId('phone-firewall')).toHaveCount(platform === 'win32' ? 1 : 0)
      if (platform === 'win32') await expect(phone.getByTestId('phone-firewall')).toContainText('Windows Firewall')
      await expect(phone.getByTestId('phone-cancel')).toBeFocused()
      await phone.getByTestId('phone-cancel').press('Enter')
      await expect(phone.getByTestId('phone-pair')).toBeFocused()
      // switched off while a code is shown: it goes with the connection
      await phone.getByTestId('phone-pair').click()
      await expect(phone.getByTestId('phone-code')).toBeVisible()
      expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).iphone).toBe(true)
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-checked', 'false')
      await expect(phone.getByTestId('phone-code')).toHaveCount(0)
      expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))).not.toHaveProperty('iphone')
    } finally { await app.close() }
  })
}

test('a phone paired before the switch is kept and shown, off, and can be unpaired; search finds the page in both languages', async () => {
  const dir = profile(), db = new DatabaseSync(join(dir, 'panda.db'))
  db.exec("CREATE TABLE companion_devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, public_key TEXT NOT NULL, paired_at INTEGER NOT NULL, last_seen INTEGER); INSERT INTO companion_devices VALUES ('p', 'iPhone 17 Pro', 'AAAA', 1, 1)")
  db.close()
  const app = await electron.launch({ args: [main], env: { ...process.env, PANDA_SYSTEM_LANGUAGES: 'ru-RU', PANDA_USER_DATA: dir } })
  try {
    const page = await app.firstWindow()
    await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
    await openFromCorner(page, 'settings-open', 'connections')
    await expect(page.getByTestId('settings-open-phone')).toContainText('Выкл')
    for (const words of ['айфон', 'phone']) {
      await page.getByTestId('settings-filter').fill(words)
      await expect(page.locator('.settings-nav-result').first()).toHaveText('Связь с iPhone')
    }
    await page.getByTestId('settings-filter').fill('')
    await openDetail(page, 'connections', 'phone')
    const phone = page.getByTestId('phone-settings')
    await expect(phone.getByRole('switch', { name: 'Связь с iPhone' })).toHaveAttribute('aria-checked', 'false')
    await expect(phone.getByTestId('phone-paired')).toContainText('iPhone 17 Pro')
    await phone.getByTestId('phone-unpair').press('Enter')
    // not on the button that does it: a key held a little longer would unpair
    await expect(phone.getByTestId('phone-unpair-cancel')).toBeFocused()
    await phone.getByTestId('phone-unpair-confirm').click()
    await expect(phone.getByTestId('phone-paired')).toHaveCount(0)
  } finally { await app.close() }
})

test('a paired phone: Settings shows it, its folder, note and recording arrive, and with the switch off it is gone from the network', async () => {
  const dir = profile(), startedAt = Date.now() - 3600_000
  await ready()
  const app = await electron.launch({ args: [main], env: { ...process.env, PANDA_USER_DATA: dir } })
  try {
    const page = await app.firstWindow()
    await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
    await openFromCorner(page, 'settings-open', 'connections', 'phone')
    const settings = page.getByTestId('phone-settings')
    await settings.getByTestId('phone-toggle').click()
    await settings.getByTestId('phone-pair').click()
    const code = await settings.getByTestId('phone-code').innerText(), key = generateKeyPair()
    const { port } = JSON.parse(readFileSync(join(dir, 'companion.json'), 'utf8')) as { port: number }
    const { result, desktop } = await pairAsPhone(port, code.replace(/\D/g, ''), key)
    expect(result.type).toBe('pairOk')
    await expect(settings.getByTestId('phone-paired')).toContainText('Test iPhone')
    const phone = await session(port, key, desktop!.key)
    expect(await phone.request('hello', { schema: 1, phoneModel: 'iPhone18,1' })).toMatchObject({ type: 'ok', body: { desktopVersion: expect.any(String) } })
    await expect(settings.getByTestId('phone-paired')).toContainText('iPhone 17 Pro')
    await expect(settings.getByTestId('phone-live-dot')).toHaveText('Connected')

    const folderId = '0f0e0d0c-0b0a-4908-8706-050403020100', meetingId = 'phone-walk-1'
    expect((await phone.request('op', { kind: 'createFolder', folderId, at: Date.now(), name: 'From the phone', icon: 'star', color: 'blue' })).type).toBe('ok')
    // a second of 16 kHz mono sound, as the phone sends it
    const wav = wavBytes(new Float32Array(16_000).map((_, i) => Math.sin(i / 8) * 0.2))
    wav.writeUInt32LE(wav.length - 8, 4); wav.writeUInt32LE(wav.length - 44, 40)
    expect((await phone.request('uploadMeeting', { meeting: { id: meetingId, title: 'Walk in the park', titleSource: 'typed', startedAt, endedAt: startedAt + 1000, attendees: [] }, myNotes: 'ask about the budget', transcript: [] })).type).toBe('ok')
    expect((await phone.request('uploadAudio', { meetingId, index: 0, of: 1, mime: 'audio/wav', chunk: wav.toString('base64') })).body).toMatchObject({ imported: true })
    expect((await phone.request('op', { kind: 'addToFolder', meetingId, folderId })).type).toBe('ok')
    await closeSettings(page)
    await expect(page.locator('#workspace-sidebar').getByText('From the phone')).toBeVisible()
    await page.evaluate((id) => window.panda.nav.go(`/note/${id}`), meetingId)
    await expect(page.getByText('Walk in the park').first()).toBeVisible()
    const mine = (id: string) => page.evaluate(async (m) => (await window.panda.notes.get(m))?.mine, id)
    expect(await mine(meetingId)).toBe('ask about the budget')
    expect((await phone.request('op', { kind: 'setMine', meetingId, text: 'ask about the roadmap', baseHash: createHash('sha256').update('ask about the budget').digest('hex') })).body).toEqual({ applied: true })
    expect(await mine(meetingId)).toBe('ask about the roadmap')

    await openFromCorner(page, 'settings-open', 'connections', 'phone')
    await settings.getByTestId('phone-toggle').click()
    await phone.raw.closed
    await expect(settings.getByTestId('phone-toggle')).toHaveAttribute('aria-checked', 'false')
    await expect(session(port, key, desktop!.key)).rejects.toThrow()
    await expect(settings.getByTestId('phone-paired')).toContainText('Last seen just now')
  } finally { await app.close() }
})

test('in a mode that hides Panda nothing of the phone starts during a recording: Settings says when it will, and it does', async () => {
  const dir = profile()
  const app = await electron.launch({ args: [main], env: { ...process.env, PANDA_USER_DATA: dir } })
  try {
    const page = await app.firstWindow()
    await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
    const meeting = await page.evaluate(() => window.panda.meetings.start(null))
    const id = (meeting as { id: string }).id
    await openFromCorner(page, 'settings-open', 'connections', 'phone')
    const phone = page.getByTestId('phone-settings')
    await phone.getByTestId('phone-toggle').click()
    await expect(phone.getByTestId('phone-waits')).toHaveText('Starts once the call or recording is over.')
    await expect(phone.getByTestId('phone-pair')).toBeDisabled()
    expect(existsSync(join(dir, 'companion.json'))).toBe(false)
    await page.evaluate((m) => window.panda.meetings.stop(m), id)
    await expect(phone.getByTestId('phone-waits')).toHaveCount(0, { timeout: 20_000 })
    await phone.getByTestId('phone-pair').click()
    await expect(phone.getByTestId('phone-code')).toBeVisible()
  } finally { await app.close() }
})
