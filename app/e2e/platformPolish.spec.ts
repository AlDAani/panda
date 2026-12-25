import { expect, test, type ElectronApplication } from '@playwright/test'
import { electron } from './electron'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// @everywhere: Windows and Linux polish (shortcuts with Ctrl, the tray menu). A Mac tries them through PANDA_FAKE_PLATFORM.
const main = join(import.meta.dirname, '../out/main/index.js')
const launch = (env: Record<string, string> = {}) =>
  electron.launch({ args: [main], env: { ...process.env, PANDA_FAKE: '1', PANDA_USER_DATA: mkdtempSync(join(tmpdir(), 'panda-e2e-')), ...env } })
const fake = (app: ElectronApplication, name: string, ...args: unknown[]) =>
  app.evaluate((_e, [n, a]) => (globalThis as unknown as { __fake__: Record<string, (...x: unknown[]) => unknown> }).__fake__[n as string](...(a as unknown[])), [name, args] as const)

for (const platform of ['win32', 'linux']) {
  test(`@everywhere on ${platform}: shortcuts use Ctrl, in the labels and on the keyboard`, async () => {
    const app = await launch({ PANDA_FAKE_PLATFORM: platform })
    try {
      const page = await app.firstWindow()
      await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
      await expect(page.getByTestId('search-open')).toHaveAttribute('title', 'Search (Ctrl+K)')
      await expect(page.getByTestId('sidebar-collapse')).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+S')
      await page.keyboard.press('Control+Slash')
      const help = page.getByTestId('shortcuts-dialog')
      await expect(help).toBeVisible()
      await expect(help).toContainText('Ctrl+K')
      await expect(help).toContainText('Ctrl+Shift+C')
      await expect(help).not.toContainText('⌘')
      await expect(help).not.toContainText('Hide Others')
      await page.keyboard.press('Escape')
      await expect(help).toHaveCount(0)
      await page.keyboard.press('Control+k')
      await expect(page.getByTestId('search')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('search')).toHaveCount(0)
      await page.keyboard.press('Control+Shift+S')
      await expect(page.getByTestId('sidebar-expand')).toBeVisible()
      await page.keyboard.press('Control+2')
      await expect(page.getByTestId('nav-chat')).toHaveAttribute('aria-current', 'page')
    } finally { await app.close() }
  })

  test(`@everywhere on ${platform}: the tray menu opens Panda, records and quits, with Ctrl for Settings, and pauses music on Windows alone`, async () => {
    const app = await launch({ PANDA_FAKE_PLATFORM: platform })
    try {
      const page = await app.firstWindow()
      await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
      expect(await fake(app, 'tray')).toEqual(expect.arrayContaining(['New recording', 'Open Panda', ...(platform === 'win32' ? ['Visibility: Soft hide'] : []), 'Settings…', 'Check for updates…', 'Quit Panda']))
      expect(await fake(app, 'trayAccelerators')).toEqual({ ...(platform === 'win32' ? { 'Open Panda': 'Control+Alt+F11' } : {}), 'Settings…': 'Ctrl+,' })
      const before = (await fake(app, 'main')) as { presented: number }
      await fake(app, 'trayClick', 'new')
      await expect.poll(() => fake(app, 'tray')).toContain('Stop recording')
      // the window is sent to the new note but not brought forward
      const after = (await fake(app, 'main')) as { presented: number; route: string }
      expect(after.presented).toBe(before.presented)
      expect(after.route).toMatch(/^\/note\//)
      // no music player is paused on Linux (capabilities.mediaPause)
      expect(((await fake(app, 'main')) as { mediaCalls: string[][] }).mediaCalls.map((c) => c[0])).toEqual(platform === 'win32' ? ['media-pause'] : [])
      await fake(app, 'trayClick', 'stop')
      await expect.poll(() => fake(app, 'tray')).toContain('New recording')
    } finally { await app.close() }
  })
}

test('@everywhere Record ends its column and the list fills it, with the system’s window buttons over the top right', async () => {
  const app = await launch()
  try {
    const page = await app.firstWindow()
    await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
    // a Mac has its buttons at the other end: there the place Windows takes for them is only pretended
    if (process.platform === 'darwin') {
      await page.evaluate(() => { document.documentElement.dataset.chrome = 'overlay' })
      await page.addStyleTag({ content: ':root[data-chrome=overlay] { --controls-end:138px!important; }' })
    }
    const at = () => page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect(), column = box('.workspace-page')
      return { open: document.querySelector('.workspace-agenda')!.getAttribute('data-agenda-open'), end: Math.round(column.right - box('#workspace-actions').right), start: Math.round(box('.library-page-heading').left - column.left) }
    })
    for (const width of [1024, 1100]) {
      await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setContentSize(width, 740), width)
      await expect.poll(async () => { const { open, end, start } = await at(); return open === 'true' && end <= 24 && start <= 40 }, { message: `beside Agenda, ${width} wide` }).toBe(true)
    }
    await page.locator('#workspace-agenda-actions button').click()
    // alone, the column has the buttons over it: Record stays clear of them, and the list does not shrink for them
    await expect.poll(async () => { const { open, end, start } = await at(); return open === 'false' && end >= 138 && start <= 100 }).toBe(true)
  } finally { await app.close() }
})
