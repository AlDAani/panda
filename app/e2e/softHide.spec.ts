import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { electron } from './electron'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Soft hide, the mode every new Panda is in: how a profile comes to it, and what a call is like in it
async function launch(settings: object = { welcomed: true }, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'panda-soft-'))
  writeFileSync(join(dir, 'settings.json'), JSON.stringify(settings))
  const app = await electron.launch({ args: [join(import.meta.dirname, '../out/main/index.js')], env: { ...process.env, PANDA_FAKE: '1', PANDA_FAKE_PLATFORM: 'darwin', PANDA_USER_DATA: dir, ...env } })
  const page = await app.firstWindow()
  await expect(page.getByTestId('home')).toBeVisible()
  return { app, page, saved: () => JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')) }
}
const fake = <T = unknown>(app: ElectronApplication, name: string, ...args: unknown[]) =>
  app.evaluate((_e, [n, a]) => (globalThis as any).__fake__[n as string](...(a as unknown[])), [name, args] as const) as Promise<T>
const modeOf = (page: Page) => page.evaluate(async () => (await window.panda.visibility()).mode)
const cards = (app: ElectronApplication) => app.windows().filter((w) => !w.isClosed() && w.url().includes('#prompt'))

test('a new Panda is on Soft hide, says nothing about it, and shows the mode where it can be changed', async () => {
  const { app, page, saved } = await launch()
  try {
    expect(await modeOf(page)).toBe('soft')
    expect(await fake<string[]>(app, 'tray')).toContain('Visibility: Soft hide')
    expect(saved().pandaSoftTold).toBe(true)
    await page.getByTestId('corner-menu-button').click()
    await expect(page.getByTestId('corner-visibility')).toContainText('Soft hide')
    await page.getByTestId('corner-visibility').click()
    await expect(page.getByTestId('panda-visibility-soft')).toBeChecked()
    await expect(page.getByTestId('visibility-moved')).toHaveCount(0)
  } finally { await app.close() }
})

test('a profile of 1.0.0 that never picked a mode moves to Soft hide, and hears once that the icons now stay', async () => {
  const { app, page, saved } = await launch({ welcomed: true, discreetSeeded: true, hideWhenSharing: true })
  try {
    expect(await modeOf(page)).toBe('soft')
    const notice = page.getByTestId('visibility-moved')
    await expect(notice).toContainText("Panda’s icons now stay during calls", { timeout: 15_000 })
    expect(saved().pandaSoftTold).toBeUndefined()
    await expect(page.locator('.app-toast-viewport')).toHaveAccessibleName('Notifications')
    await page.getByTestId('visibility-moved-open').click()
    await expect(page.getByTestId('settings-page-visibility')).toBeVisible()
    await expect(notice).toHaveCount(0)
    await expect.poll(() => saved().pandaSoftTold).toBe(true)
    await page.reload()
    await expect(page.getByTestId('corner-menu-button')).toBeVisible()
    await expect.poll(() => page.evaluate(async () => (await window.panda.visibility()).moved)).toBe(false)
    await expect(notice).toHaveCount(0)
  } finally { await app.close() }
})

test('whoever walks to Visibility by themselves has the notice out of the way of the last row, and does not hear it again', async () => {
  const { app, page, saved } = await launch({ welcomed: true, discreetSeeded: true, hideWhenSharing: true })
  try {
    const notice = page.getByTestId('visibility-moved')
    await expect(notice).toBeVisible({ timeout: 15_000 })
    await page.getByTestId('corner-settings').click()
    // General says nothing of it: there the notice stays
    await expect(page.getByTestId('settings-page-general')).toBeVisible(); await expect(notice).toBeVisible(); expect(saved().pandaSoftTold).toBeUndefined()
    await page.getByTestId('settings-nav-visibility').click()
    await expect(page.getByTestId('panda-visibility-soft')).toBeChecked()
    await expect(notice).toHaveCount(0); await expect.poll(() => saved().pandaSoftTold).toBe(true)
    await page.keyboard.press('Escape'); await expect(page.getByTestId('settings-page-visibility')).toHaveCount(0)
    await page.waitForTimeout(500); await expect(notice).toHaveCount(0)
  } finally { await app.close() }
})

test('the notices have a name in the language of the page', async () => {
  const { app, page } = await launch(undefined, { PANDA_SYSTEM_LANGUAGES: 'ru-RU' })
  // in English the library's own name for them is the same word
  try { await expect(page.locator('.app-toast-viewport')).toHaveAccessibleName('Уведомления') } finally { await app.close() }
})

for (const [what, settings, mode] of [
  ['Full stealth picked before stays', { hideWhenSharing: true, pandaVisibility: 'stealth' }, 'stealth'],
  ['hiding switched off in 1.0.0 stays off', {}, 'off'],
  ["Don’t hide picked before stays", { hideWhenSharing: false, pandaVisibility: 'off' }, 'off'],
] as const) test(`${what}, without a word`, async () => {
  const { app, page } = await launch({ welcomed: true, discreetSeeded: true, ...settings })
  try {
    expect(await modeOf(page)).toBe(mode)
    // the notice waits until it is known whether a call is on: five seconds at the latest
    await page.waitForTimeout(6000)
    await expect(page.getByTestId('visibility-moved')).toHaveCount(0)
  } finally { await app.close() }
})

test('a call in Soft hide: the card names no meeting, the icon stays, and two minutes after the call the recording ends without a question', async () => {
  const { app, page } = await launch()
  try {
    const zoom = { bundleId: 'us.zoom.xos', name: 'zoom.us' }, start = Date.now() - 60_000
    const events = [{ id: 'ev1', title: 'Design review', start, end: start + 30 * 60_000, attendees: [], url: 'https://zoom.us/j/1' }]
    await fake(app, 'signals', { micApps: [zoom], events })
    await expect.poll(() => cards(app).length).toBe(1)
    const card = cards(app)[0]
    await expect(card.getByTestId('prompt-title')).toHaveText('Zoom call')
    await expect(card.locator('body')).not.toContainText('Design review')
    await card.getByTestId('prompt-take-notes').click()
    await expect(page.getByTestId('note-state')).toHaveAttribute('data-state', 'recording')
    // the note itself has the name, and the icon's menu keeps it to itself
    await expect(page.getByTestId('note-title')).toHaveText('Design review')
    const menu = await fake<string[]>(app, 'tray')
    expect(menu).toContain('Visibility: Soft hide'); expect(menu.join('\n')).not.toContain('Design review')
    expect(menu.some((label) => label.startsWith('Stop recording'))).toBe(true)

    await fake(app, 'silence', 60_000)
    await fake(app, 'signals', { micApps: [], events })
    await fake(app, 'advance', 100_000)
    await expect(page.getByTestId('note-state')).toHaveAttribute('data-state', 'recording')
    await fake(app, 'advance', 25_000)
    await expect(page.getByTestId('note-state')).toHaveAttribute('data-state', /^(stopped|done)$/)
    expect(cards(app)).toHaveLength(0)
  } finally { await app.close() }
})
