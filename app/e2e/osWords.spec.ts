import { settingsSections } from '../src/shared/routes'
import { openFromCorner } from './cornerNavigation'
import { expect, test } from '@playwright/test'
import { electron } from './electron'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { asksDictation } from './firstRun'

// Each computer's own words (forOs): a Mac keeps its text; Windows and Linux never read "Mac".
const main = join(import.meta.dirname, '../out/main/index.js')
const launch = (env: Record<string, string> = {}) =>
  electron.launch({ args: [main], env: { ...process.env, PANDA_FAKE: '1', PANDA_USER_DATA: mkdtempSync(join(tmpdir(), 'panda-e2e-')), ...env } })

const WORDS = {
  win32: { theme: 'Match Windows', login: 'Open at login', tray: 'Show Panda in', next: 'When a call starts, Panda offers to record it. Its window goes out of the way during calls, and Ctrl+Alt+F11 brings it back. You can change this in Settings, Visibility. The icon is by the clock, maybe under the arrow.' },
  linux: { theme: 'Match my system', login: 'Open at login', tray: 'Show Panda in the tray', next: 'When your next call starts, Panda offers to record it.' },
  darwin: { theme: 'Match my Mac', login: 'Open at login', tray: 'Show Panda in', next: 'When a call starts, Panda offers to record it. Its window hides during calls, and ⌃⌥P brings it back. You can change this in Settings, Visibility.' },
}

for (const platform of ['win32', 'linux', 'darwin'] as const) {
  test(`@everywhere on ${platform}: the first run and Settings say this computer's own words`, async () => {
    const app = await launch({ PANDA_FAKE_PLATFORM: platform, PANDA_FAKE_PERMISSIONS: platform === 'darwin' ? 'granted' : 'unknown' })
    try {
      const page = await app.firstWindow()
      const mac = platform === 'darwin'
      await expect(page.getByText('Panda records calls without joining and writes notes on your computer.')).toBeVisible({ timeout: 15_000 })
      await page.getByTestId('intro-next').click()
      // Windows and Linux ask for a calendar link in the first run (the Mac asks for its own calendar, granted here)
      if (!mac) await page.getByTestId('step-later').click({ timeout: 15_000 })
      if (asksDictation(platform)) await page.getByTestId('dictation-later').click()
      // the last page says one thing about what happens next, with this computer's keys
      const w = WORDS[platform]
      await expect(page.getByTestId('setup-next')).toHaveText(w.next)
      await page.getByTestId('setup-open').click()
      await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
      await openFromCorner(page, 'settings-open')
      const settings = page.getByTestId('settings')
      await expect(page.getByTestId('settings-theme').getByRole('radio')).toHaveCount(3)
      await expect(page.getByTestId('settings-theme').getByRole('radio', { name: w.theme, exact: true })).toBeChecked()
      await expect(page.getByTestId('login-toggle')).toHaveAccessibleName(w.login)
      await page.getByTestId('settings-nav-visibility').click()
      await expect(page.getByTestId(platform === 'linux' ? 'menu-bar-toggle' : 'settings-visibility')).toHaveAccessibleName(w.tray)
      await expect(page.getByTestId(platform === 'linux' ? 'settings-visibility' : 'menu-bar-toggle')).toHaveCount(0)
      await page.getByTestId('settings-nav-storage').click()
      await expect(settings.getByText('Panda stores your meetings, notes and audio on this computer.')).toBeVisible()
      if (!mac) {
        for (const section of settingsSections) {
          await page.getByTestId('settings-nav-' + section).click()
          const panel = page.getByTestId('settings-page-' + section)
          await expect(panel).toBeVisible()
          await expect(panel).not.toContainText(/\bMac\b|macOS|menu bar|\bDock\b|Finder|System Settings|[⌘⌥⌃]/)
        }
      }
    } finally { await app.close() }
  })
}
