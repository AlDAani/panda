import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PhoneSettings } from '../src/renderer/src/components/PhoneSettings'
import { sections } from '../src/renderer/src/settingsSections'
import { LOCALES, setLanguage, t } from '../src/shared/i18n'
import { settingsDetails } from '../src/shared/routes'
import type { CompanionStatus } from '../src/shared/companion'

vi.mock('react', async original => ({ ...await original<typeof import('react')>(), useState: vi.fn() }))
const NOW = Date.UTC(2026, 10, 20, 12)
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); vi.stubGlobal('window', { panda: {} }) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); setLanguage('en') })

const idle: CompanionStatus = { paired: null, pairing: null, pairingClosed: null, error: null, connected: false, syncing: false, on: true, waits: false }
const WIFI = 'Your iPhone talks to this computer only on the same Wi-Fi. Nothing goes through the internet.'

/** renders with this status; `extra` are the next useState values after it (failed, busy, confirming) */
async function render(status: CompanionStatus, ...extra: unknown[]) {
  const react = await vi.importActual<typeof import('react')>('react')
  const mock = vi.mocked(useState).mockImplementation(react.useState).mockImplementationOnce(() => [status, vi.fn()])
  for (const v of extra) mock.mockImplementationOnce(() => [v, vi.fn()])
  Object.assign(globalThis.window, { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
  return renderToStaticMarkup(createElement(PhoneSettings)).replace(/<!-- -->/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&')
}

it('off: the switch, what it is and nothing to pair; a phone paired earlier is shown and can be unpaired', async () => {
  const html = await render({ ...idle, on: false })
  expect(html).toMatch(/id="phone-on"[^>]*data-testid="phone-toggle"[^>]*aria-checked="false"/)
  expect(html).toContain('Connect with your iPhone')
  expect(html).toContain(WIFI)
  for (const id of ['phone-pair', 'phone-unpaired', 'phone-network', 'phone-waits']) expect(html).not.toContain(`data-testid="${id}"`)
  const paired = await render({ ...idle, on: false, paired: { name: 'Test iPhone', lastSeen: NOW - 2 * 3600_000 } })
  expect(paired).toContain('Test iPhone')
  expect(paired).toMatch(/Last seen 2\s?h(r\.?)? ago/)
  expect(paired).toContain('data-testid="phone-unpair"')
})

it('switched on during a call that Panda hides from: says when it starts, and pairing waits', async () => {
  const html = await render({ ...idle, waits: true })
  expect(html).toContain('Starts once the call or recording is over.')
  expect(html).toMatch(/<button[^>]*data-testid="phone-pair"[^>]*disabled=""/)
  setLanguage('ru')
  expect(await render({ ...idle, waits: true })).toContain('Заработает, когда закончится звонок или запись.')
})

it('the page is found by its name, by the switch on it and by words of both languages', async () => {
  const { searchRows } = await import('../src/renderer/src/wordSearch')
  const { settingsWords } = await import('../src/renderer/src/settingsWords')
  const { settingsKnow } = await import('../src/renderer/src/settingsSections')
  const find = (q: string) => searchRows(q, [{ section: 'connections' as const, label: 'iPhone', words: settingsWords.phone }], ['connections'], () => 'Permissions & connections', () => ['Permissions & connections', 'Доступ и подключения'])
  for (const q of ['iphone', 'phone', 'pair', 'sync', 'wifi', 'айфон', 'телефон', 'синхронизация', 'сопряжение', 'подключить телефон', 'pair a phone']) {
    expect(find(q)[0]?.items.map((i) => i.label), q).toEqual(['iPhone'])
    expect(settingsKnow(q), q).toBe(true)
  }
})

it('not paired: explains it and offers Pair a phone, with the Wi-Fi note', async () => {
  const html = await render(idle)
  expect(html).toContain('Already have Panda on your iPhone?')
  expect(html).not.toContain('href=')
  expect(html).toContain('data-testid="phone-pair"')
  expect(html).toContain('Pair a phone')
  expect(html).toContain(WIFI)
  expect(html).not.toContain('Unpair')
  expect(html).not.toContain('data-testid="phone-network"')
})

it('pairing: the six digits large in two groups, what to do with them, a countdown and Cancel', async () => {
  const html = await render({ ...idle, pairing: { code: '482913', expiresAt: NOW + 102_000, attemptsLeft: 5 } })
  expect(html).toMatch(/data-testid="phone-code"[^>]*>.*482.*913/)
  expect(html).toContain('Open Panda on your iPhone and type this code')
  expect(html).toContain('Code works for 1:42')
  expect(html).toContain('data-testid="phone-cancel"')
  expect(html).toContain(WIFI)
  expect(html).not.toContain('data-testid="phone-pair"')
  expect(html).not.toContain('data-testid="phone-network"')
})

it('closed pairing and failures say why, and offer to start again', async () => {
  for (const [s, text] of [
    [{ ...idle, pairingClosed: 'tooMany' }, 'Too many wrong codes. Start pairing again.'],
    [{ ...idle, pairingClosed: 'expired' }, 'The code ran out. Start pairing again.'],
    [{ ...idle, error: 'listen' }, 'Panda couldn’t start pairing.'],
  ] as const) {
    const html = await render(s as CompanionStatus)
    expect(html).toContain(text)
    expect(html).toContain('data-testid="phone-pair"')
  }
  // a start that failed without a reason from the companion
  expect(await render(idle, true)).toContain('Panda couldn’t start pairing.')
})

it('a keychain that will not open says so and offers no pairing', async () => {
  const html = await render({ ...idle, error: 'keychain' })
  expect(html).toContain('Panda couldn’t reach this computer’s secure storage, so it can’t pair right now.')
  expect(html).not.toContain('data-testid="phone-pair"')
})

it('paired: the phone, Connected or when it was last seen, and Unpair with an inline confirm', async () => {
  const connected = await render({ ...idle, paired: { name: 'Test iPhone', lastSeen: NOW - 14 * 3600_000 }, connected: true })
  expect(connected).toContain('Test iPhone')
  expect(connected).toContain('Connected')
  expect(connected).toContain('phone-live-dot')
  expect(connected).not.toContain('Last seen')
  expect(connected).toContain('data-testid="phone-unpair"')
  const firstConnection = await render({ ...idle, paired: { name: 'Test iPhone', lastSeen: null }, connected: true })
  expect(firstConnection).toContain('Connected')
  expect(firstConnection).not.toContain('Not connected yet')
  const away = await render({ ...idle, paired: { name: 'Test iPhone', lastSeen: NOW - 2 * 3600_000 } })
  expect(away).toMatch(/Last seen 2\s?h(r\.?)? ago/)
  expect(away).not.toContain('phone-live-dot')
  const confirming = await render({ ...idle, paired: { name: 'Test iPhone', lastSeen: NOW } }, false, false, true)
  expect(confirming).toContain('Unpair your iPhone? It keeps its copy until you pair again.')
  expect(confirming).toContain('data-testid="phone-unpair-confirm"')
  // a paired phone this computer can't listen for says so
  expect(await render({ ...idle, paired: { name: 'Test iPhone', lastSeen: NOW }, error: 'listen' })).toContain('data-testid="phone-notice"')
})

const MAC_NETWORK = 'Panda needs Local Network access'
const NETWORK_HELP = 'Allow Panda in Local Network settings. If it isn’t listed, restart Panda.'
const NETWORK_BUTTON = 'Open Privacy & Security settings'
const PC_NETWORK = "Your iPhone can't see this computer. Allow Panda through your firewall on private networks."

it('an advert the network refused says how to let the iPhone see this computer, while pairing and once paired', async () => {
  vi.stubGlobal('window', { panda: { os: 'darwin' } })
  try {
    const pairing = await render({ ...idle, error: 'network', pairing: { code: '482913', expiresAt: NOW + 102_000, attemptsLeft: 5 } })
    expect(pairing).toContain(MAC_NETWORK)
    expect(pairing).toContain(NETWORK_HELP)
    expect(pairing).toContain(NETWORK_BUTTON)
    expect(pairing).toContain('role="alert"')
    expect(pairing).toContain('data-testid="phone-code"')
    expect(pairing).toContain('data-testid="phone-network-settings"')
    expect(pairing).not.toContain('Your iPhone can’t reach')
    const paired = await render({ ...idle, error: 'network', paired: { name: 'Test iPhone', lastSeen: NOW } })
    expect(paired).toContain(MAC_NETWORK)
    for (const platform of ['win32', 'linux']) {
      vi.stubGlobal('window', { panda: { os: platform } })
      const other = await render({ ...idle, error: 'network', paired: { name: 'Test iPhone', lastSeen: NOW } })
      expect(other).toContain(t(PC_NETWORK))
      expect(other).not.toContain(MAC_NETWORK)
      expect(other).not.toContain(NETWORK_BUTTON)
    }
  } finally { vi.stubGlobal('window', { panda: {} }) }
})

it('keeps the callout while the network error persists, and removes it when the error clears', async () => {
  vi.stubGlobal('window', { panda: { os: 'darwin' } })
  for (const pairingClosed of [null, 'expired', 'tooMany'] as const) {
    const status = { ...idle, pairingClosed, error: 'network' as const }
    const html = await render(status)
    expect(html).toContain(MAC_NETWORK)
    expect(html).toContain('data-testid="phone-network-settings"')
    expect(html).toContain('data-testid="phone-pair"')
    expect(await render({ ...status, error: null })).not.toContain('data-testid="phone-network"')
  }
  expect(await render({ ...idle, paired: { name: 'Test iPhone', lastSeen: NOW }, connected: true })).not.toContain(MAC_NETWORK)
})

const FIREWALL = "If your iPhone doesn't find this computer, make this Wi-Fi a private network in Windows settings, and allow Panda through Windows Firewall."

it('on Windows, pairing says how to let the iPhone through the firewall; a Mac and Linux need no such line', async () => {
  const pairing = { ...idle, pairing: { code: '482913', expiresAt: NOW + 102_000, attemptsLeft: 5 } }
  vi.stubGlobal('window', { panda: { os: 'win32' } })
  expect(await render(pairing)).toContain(t(FIREWALL))
  // paired over the network already: the firewall let it through
  expect(await render({ ...idle, paired: { name: 'Test iPhone', lastSeen: NOW } })).not.toContain(t(FIREWALL))
  for (const os of ['darwin', 'linux']) {
    vi.stubGlobal('window', { panda: { os } })
    expect(await render(pairing)).not.toContain(t(FIREWALL))
  }
})

it('is there on every computer', async () => {
  for (const os of ['darwin', 'win32', 'linux']) {
    vi.stubGlobal('window', { panda: { os } })
    expect(await render({ ...idle, paired: { name: 'Test iPhone', lastSeen: 1 } })).toContain('data-testid="phone-settings"')
  }
})

it('names the desktop settings page and button in every translation of the iPhone pairing step', () => {
  const catalog = JSON.parse(readFileSync(join(__dirname, '../../ios/Panda/Localizable.xcstrings'), 'utf8'))
  const step = catalog.strings['Go to Settings, then Permissions & connections › iPhone, and click Pair a phone.']
  const page = sections[settingsDetails.phone[0]]
  for (const { id } of LOCALES) {
    setLanguage(id)
    const language = id === 'zh-CN' ? 'zh-Hans' : id === 'zh-TW' ? 'zh-Hant' : id
    const text = step.localizations[language].stringUnit.value
    for (const label of [t('Settings'), page.label(), t('Pair a phone')]) expect(text, id).toContain(label)
    expect(text, id).toMatch(/› ?[「“]?iPhone/)
  }
})

it('translates the Phone section in every interface language', () => {
  for (const { id } of LOCALES) {
    setLanguage(id)
    for (const key of ['Already have Panda on your iPhone?', 'Pair a phone', 'Open Panda on your iPhone and type this code', WIFI, 'Unpair your iPhone? It keeps its copy until you pair again.', MAC_NETWORK, NETWORK_HELP, NETWORK_BUTTON, PC_NETWORK, FIREWALL]) {
      expect(t(key).trim()).not.toBe('')
      if (id !== 'en') expect(t(key)).not.toBe(key)
    }
  }
})
