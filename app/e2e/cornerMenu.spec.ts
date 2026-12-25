import { expect, test } from '@playwright/test'
import { electron } from './electron'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function launch() {
  const app = await electron.launch({ args: [join(import.meta.dirname, '../out/main/index.js')], env: {
    ...process.env, PANDA_FAKE: '1', PANDA_USER_DATA: mkdtempSync(join(tmpdir(), 'panda-corner-')),
  } })
  const page = await app.firstWindow()
  await expect(page.getByTestId('home')).toBeVisible()
  return { app, page }
}

test('the corner button opens its menu by keyboard, and each place in it gives the focus back', async () => {
  const { app, page } = await launch()
  try {
    const button = page.getByRole('button', { name: 'Updates, visibility and more' })
    const menu = page.getByRole('menu', { name: 'Panda menu' })
    expect(await button.getAttribute('title')).toBeNull()
    const tip = page.getByRole('tooltip')
    await button.hover()
    await expect(tip).toHaveText('Updates, visibility and more')
    await page.mouse.move(600, 80)
    await expect(tip).toBeHidden()
    await page.keyboard.press('Tab')
    await button.focus()
    await expect(tip).toHaveText('Updates, visibility and more')
    for (const key of ['Enter', 'Space']) {
      await button.focus()
      await page.keyboard.press(key)
      await expect(menu).toBeVisible()
      await expect(tip).toBeHidden()
      await expect(menu.getByRole('separator')).toHaveCount(1)
      await expect(menu.getByRole('menuitem').first()).toHaveAccessibleName('Check for updates…')
      await expect(menu.getByTestId('corner-visibility')).toHaveAccessibleName('Visibility: Soft hide')
      for (const [id, name, shortcut] of [['corner-shortcuts', 'Keyboard shortcuts', '⌘/'], ['corner-trash', 'Trash', '⌘3'], ['settings-open', 'Settings', '⌘,']]) {
        await expect(menu.getByTestId(id)).toHaveAccessibleName(name)
        await expect(menu.getByTestId(id).locator('kbd')).toHaveText(process.platform === 'darwin' ? shortcut : shortcut.replace('⌘', 'Ctrl+'))
      }
      await page.keyboard.press('Home')
      await expect(menu.getByRole('menuitem').first()).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(menu.getByRole('menuitem').nth(1)).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(button).toBeFocused()
    }
    await button.click()
    await page.getByTestId('corner-shortcuts').click()
    await expect(page.getByTestId('shortcuts-dialog').getByRole('textbox')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(button).toBeFocused()
  } finally { await app.close() }
})

test('a row appearing beneath the pointer stays neutral and the keyboard can highlight immediately', async () => {
  const { app, page } = await launch()
  try {
    // Stretch the real entrance so the menu is still arriving for the whole test.
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.addStyleTag({ content: '.menu-entry.corner-menu { transition-duration: 40s; transition-timing-function: linear; clip-path: none; }' })
    const button = page.getByTestId('corner-menu-button'), menu = page.getByTestId('corner-menu')
    const last = menu.getByTestId('settings-open')
    // The menu now opens in place above its button, so rest the pointer where its last row, Settings, will appear, then open it without moving.
    await button.click()
    const point = await last.evaluate(el => {
      const box = el.getBoundingClientRect()
      return { x: Math.floor(box.x + box.width / 2), y: Math.floor(box.y + box.height / 2) }
    })
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await page.mouse.move(point.x, point.y)
    await button.evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect()
      const at = { bubbles: true, cancelable: true, composed: true, button: 0, detail: 1, clientX: x + width / 2, clientY: y + height / 2 }
      el.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerType: 'mouse', isPrimary: true }))
      el.dispatchEvent(new MouseEvent('mousedown', at))
      el.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerType: 'mouse', isPrimary: true }))
      el.dispatchEvent(new MouseEvent('mouseup', at))
      el.dispatchEvent(new MouseEvent('click', at))
    })
    await expect.poll(() => last.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point)).toBe(true)
    await expect(last).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(last).not.toHaveAttribute('data-highlighted', '')
    // A click leaves focus on the button until the next frame, when the menu takes it. A key sent before that
    // frame goes to the button, which ignores Home. The entrance is still running, so this is still "immediately".
    await expect(menu).toBeFocused()
    await page.keyboard.press('Home')
    const first = menu.getByRole('menuitem').first()
    await expect(first).toBeFocused()
    await expect(first).toHaveAttribute('data-highlighted', '')
    await expect(first).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(menu).toHaveAttribute('data-suppress-hover', 'true')
    await page.mouse.move(point.x + 2, point.y)
    await expect(menu).not.toHaveAttribute('data-suppress-hover', 'true')
    await expect(last).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  } finally { await app.close() }
})

test('the corner button and the AI download never cover each other or the other controls, in any width, language or sidebar', async () => {
  const { app, page } = await launch()
  try {
    await app.evaluate(({ ipcMain, BrowserWindow }) => {
      const state = { phase: 'ready', fraction: 1, notesUpgradeDownloading: true, notesUpgradeFraction: .27 }
      ipcMain.removeHandler('setup:state'); ipcMain.handle('setup:state', () => state)
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send('setup:state', state)
    })
    await expect(page.getByTestId('notes-setup-open')).toBeVisible()
    for (const width of [1200, 800, 720]) {
      await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 800), width)
      await expect.poll(() => page.evaluate(() => {
        const corner = document.querySelector('[data-testid="corner-menu-button"]')!.getBoundingClientRect()
        const ai = document.querySelector('[data-testid="notes-setup-open"]')!.getBoundingClientRect()
        const action = document.querySelector('#workspace-actions button')!.getBoundingClientRect()
        const hidden = !!document.querySelector('.sidebar-collapsed')
        return corner.width >= 28 && (hidden ? corner.right <= 0 : corner.top > ai.bottom) && ai.width >= 44 && ai.right <= action.left && action.right <= innerWidth
      })).toBe(true)
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(page.getByTestId('corner-menu-button')).not.toBeInViewport()
    await page.getByTestId('sidebar-expand').press('ArrowDown')
    await expect(page.getByTestId('corner-menu-button')).toBeInViewport()
    await page.getByTestId('corner-menu-button').click()
    await expect(page.getByTestId('corner-menu')).toHaveCSS('transform', 'none')
    await page.keyboard.press('Escape')
    await app.evaluate(() => (globalThis as any).__fake__.manyMeetings({ n: 1, clean: true }))
    await page.evaluate(async () => {
      const [card] = await window.panda.meetings.cards({ limit: 1 })
      await window.panda.meetings.trash(card.id)
      await window.panda.meetings.start(null)
      await window.panda.nav.go('/trash')
    })
    await expect(page.getByTestId('trash-empty')).toBeVisible()
    await expect(page.getByTestId('recording-return')).toBeVisible()
    for (const locale of ['en', 'de', 'ar']) {
      await page.evaluate(locale => window.panda.settings.setLanguage(locale), locale)
      await expect(page.locator('html')).toHaveAttribute('lang', locale)
      for (const collapsed of [false, true]) {
        const toggle = page.locator('.workspace-sidebar-toggle')
        if (await toggle.getAttribute('aria-expanded') !== String(!collapsed)) await toggle.click()
        const corner = page.getByTestId('corner-menu-button')
        if (collapsed) await expect(corner).not.toBeInViewport()
        else await expect(corner).toBeInViewport()
        await expect.poll(() => page.evaluate(() => {
          const controls = [...document.querySelectorAll<HTMLElement>('#workspace-sidebar:not([inert]) [data-testid="corner-menu-button"], [data-testid="notes-setup-open"], [data-testid="rec-bar"] button, [data-testid="trash-empty"], .workspace-sidebar-toggle')]
          const errors = controls.flatMap((control, index) => {
            const box = control.getBoundingClientRect()
            const fits = box.width >= (control.closest('[data-testid="rec-bar"]') || control.matches('.workspace-sidebar-toggle, .corner-trigger') ? 28 : 44)
              && box.height >= 28
              && box.x >= 0 && box.right <= innerWidth
              && control.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
              && controls.slice(index + 1).every(other => {
                const rect = other.getBoundingClientRect()
                return box.right <= rect.x || box.x >= rect.right || box.bottom <= rect.y || box.y >= rect.bottom
              })
            return fits ? [] : [{ control: control.dataset.testid, box: box.toJSON() }]
          })
          return { count: controls.length, errors }
        })).toEqual({ count: collapsed ? 8 : 9, errors: [] })
      }
    }
  } finally { await app.close() }
})
