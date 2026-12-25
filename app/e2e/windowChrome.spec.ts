import { pressSettingsShortcut } from './cornerNavigation'
import { expect, test } from '@playwright/test'
import { electron } from './electron'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('native glass stays in the window chrome, with solid reading surfaces and a reduced-transparency fallback', async ({}, info) => {
  const app = await electron.launch({ args: [join(import.meta.dirname, '../out/main/index.js')], env: {
    ...process.env, PANDA_FAKE: '1', PANDA_USER_DATA: mkdtempSync(join(tmpdir(), 'panda-glass-')),
  } })
  try {
    const page = await app.firstWindow()
    await expect(page.getByTestId('home')).toBeVisible()
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBackgroundColor())).toBe('#000000')
    const cdp = await page.context().newCDPSession(page)
    let lightAlpha = 0
    for (const colorScheme of ['light', 'dark'] as const) {
      // This Mac may have Reduce Transparency on; exercise both modes explicitly.
      await cdp.send('Emulation.setEmulatedMedia', { features: [
        { name: 'prefers-color-scheme', value: colorScheme },
        { name: 'prefers-reduced-transparency', value: 'no-preference' },
        { name: 'prefers-contrast', value: 'no-preference' },
      ] })
      const chrome = await page.locator('.workspace').evaluate(el => ({ background: getComputedStyle(el).backgroundColor, opacity: getComputedStyle(el).opacity }))
      // Both modes let the native material through, with a denser tint in dark mode.
      const alpha = Number(chrome.background.match(/[,/]\s*(0?\.\d+)\)$/)?.[1])
      expect(alpha).toBeGreaterThan(lightAlpha)
      expect(alpha).toBeLessThan(1)
      if (colorScheme === 'light') lightAlpha = alpha
      expect(chrome.opacity).toBe('1')
      for (const selector of ['html', 'body', '#root', '[data-testid=app-shell]']) {
        expect(await page.locator(selector).evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
      }
      await page.screenshot({ path: info.outputPath(`glass-${colorScheme}.png`) })
      expect(await page.locator('.workspace-content').evaluate(el => getComputedStyle(el).backgroundImage)).toBe('none')
      expect(await page.locator('.workspace-drag-region').evaluate(el => getComputedStyle(el).borderBottomWidth)).toBe('0px')
      expect(await page.locator('.workspace-sidebar').evaluate(el => el.getBoundingClientRect().top)).toBe(0)
      await page.getByTestId('nav-chat').click()
      // The live composer, not its fading loading copy, which can leave the page mid-read.
      await expect(page.getByTestId('chat-page-box')).toHaveCSS('background-color', /^rgb\(/)
      await page.getByTestId('nav-home').click()
    }
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] })
    const solid = await page.locator('.workspace').evaluate(el => getComputedStyle(el).backgroundColor)
    expect(solid).toMatch(/^rgb\(/)
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: 'more' }] })
    expect(await page.locator('.workspace').evaluate(el => getComputedStyle(el).backgroundColor)).toMatch(/^rgb\(/)
    await cdp.detach()
    await page.getByTestId('sidebar-collapse').click()
    await expect(page.getByTestId('sidebar-expand')).toBeVisible()
    await pressSettingsShortcut(app, page)
    await expect(page.getByTestId('settings')).toBeVisible()
  } finally { await app.close() }
})
