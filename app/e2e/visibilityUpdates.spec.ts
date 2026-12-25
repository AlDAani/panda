import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { electron } from './electron'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openFromCorner } from './cornerNavigation'

const { version } = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8')) as { version: string }
const KEYS = { darwin: { openShortcut: 'Control+Alt+P', recordingShortcut: 'Control+Alt+R' }, win32: { openShortcut: 'Control+Alt+F11', recordingShortcut: 'Control+Alt+F10' } }
async function launch(platform: 'darwin' | 'win32', language: string, settings: object = {}, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'panda-visibility-'))
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ welcomed: true, hideWhenSharing: true, pandaVisibility: 'soft', openAtLogin: true, ...KEYS[platform], ...settings }))
  // a preview counts the shortcuts that are set as working, and takes none from the person's own Panda
  const app = await electron.launch({ args: [join(import.meta.dirname, '../out/main/index.js')], env: { ...process.env, PANDA_FAKE: '1', PANDA_PREVIEW: '1', PANDA_USER_DATA: dir, PANDA_FAKE_PLATFORM: platform, PANDA_SYSTEM_LANGUAGES: language, ...env } })
  const page = await app.firstWindow()
  await expect(page.getByTestId('home')).toBeVisible()
  return { app, page, dir, saved: () => JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')) }
}
const fake = (app: ElectronApplication, name: string, ...args: unknown[]) => app.evaluate((_e, [n, a]) => (globalThis as any).__fake__[n as string](...(a as unknown[])), [name, args] as const)
const mode = (page: Page, name: string) => page.getByTestId(`panda-visibility-${name}`)

for (const [platform, language, size] of [['darwin', 'en-US', [1100, 760]], ['darwin', 'ru-RU', [1100, 760]], ['win32', 'en-US', [1084, 752]], ['win32', 'ru-RU', [1084, 752]]] as const) {
  test(`all of Visibility is in view in a window of the usual size, in every mode (${platform}, ${language})`, async () => {
    const { app, page } = await launch(platform, language, { openAtLogin: false })
    try {
      await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows().find(w => w.getBounds().width >= 700)!.setContentSize(width, height), size)
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([...size])
      await page.evaluate(() => window.panda.nav.go('/settings/visibility'))
      const room = () => page.evaluate(() => { const s = document.querySelector('.settings-scroll')!; return s.clientHeight - s.scrollHeight })
      for (const name of ['off', 'soft', 'stealth']) {
        await mode(page, name).click()
        await expect(page.getByTestId('settings-page-visibility').locator('.settings-group').last().locator('.settings-row')).toHaveCount(5)
        expect(await room()).toBe(0)
      }
      // the fullest it gets: both notes under Full stealth
      await fake(app, 'breakShortcut', ['open', true])
      await expect(page.getByTestId('visibility-set-shortcuts')).toBeVisible(); await expect(page.getByTestId('visibility-open-at-login')).toBeVisible()
      expect(await room()).toBe(0)
      await page.getByTestId('visibility-open-at-login').click()
      await expect(page.getByTestId('visibility-login')).toHaveCount(0); await expect(mode(page, 'stealth')).toBeFocused()
    } finally { await app.close() }
  })
}

test('the mode is one, in the menu bar icon’s menu and in Settings', async () => {
  const { app, page, saved } = await launch('darwin', 'en-US')
  try {
    await page.evaluate(() => window.panda.nav.go('/settings/visibility'))
    await expect(mode(page, 'soft')).toBeChecked()
    await page.getByTestId('recording-sounds-toggle').focus()
    await fake(app, 'trayClick', 'mode-stealth')
    await expect(mode(page, 'stealth')).toBeChecked(); await expect(page.getByTestId('recording-sounds-toggle')).toBeFocused()
    expect(saved().pandaVisibility).toBe('stealth')
    await mode(page, 'stealth').focus()
    await page.keyboard.press('ArrowUp'); await expect(mode(page, 'soft')).toBeChecked(); await expect(mode(page, 'soft')).toBeFocused()
    await expect.poll(() => fake(app, 'tray')).toContain('Visibility: Soft hide')
  } finally { await app.close() }
})

test('a question about updates is always answered in the dialog, and closing it does nothing', async () => {
  const { app, page } = await launch('win32', 'en-US')
  try {
    const dialog = page.getByTestId('update-dialog'), corner = page.getByTestId('corner-menu-button'), pressed = async () => ((await fake(app, 'main')) as { updateActions: string[] }).updateActions
    await fake(app, 'trayClick', 'check-updates')
    await expect(dialog).toContainText("This copy can’t update itself"); await expect(dialog).toBeFocused()
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0)
    // over Settings, which stay
    await page.evaluate(() => window.panda.nav.go('/settings/visibility')); await expect(mode(page, 'soft')).toBeVisible()
    await fake(app, 'trayClick', 'check-updates'); await expect(dialog).toBeFocused()
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(page.getByTestId('settings-dialog')).toBeVisible()
    await page.keyboard.press('Escape'); await expect(page.getByTestId('settings-dialog')).toHaveCount(0)
    // Enter held from the menu on opens the dialog, and presses nothing in it
    await fake(app, 'update', { state: 'available', next: '9.0.0', size: 187e6 })
    await corner.press('Enter'); await expect(page.getByTestId('corner-updates')).toBeFocused()
    for (let i = 0; i < 20; i++) { await page.keyboard.down('Enter'); await page.waitForTimeout(30) }
    await page.keyboard.up('Enter')
    await expect(dialog).toContainText('Panda 9.0.0 is available'); await expect(page.getByTestId('corner-menu')).toHaveCount(0)
    expect((await pressed()).filter(name => name !== 'check')).toEqual([])
    // the button that was pressed goes with its state, and the focus stays inside
    await fake(app, 'update', { state: 'available', next: '9.0.0', size: 187e6 })
    await page.getByTestId('update-dialog-main').press('Enter'); expect(await pressed()).toEqual(['download'])
    await fake(app, 'update', { state: 'downloading', next: '9.0.0', size: 187e6, progress: .43 })
    await expect(dialog).toContainText('43% of 187 MB'); await expect(dialog).toBeFocused()
    await page.getByTestId('update-dialog-close').click(); await expect(dialog).toHaveCount(0); await expect(corner).toBeFocused()
    expect(await pressed()).toEqual([]); await expect(page.getByTestId('panda-update')).toBeVisible()
  } finally { await app.close() }
})

for (const [language, words] of [['en-US', 'hide'], ['ru-RU', 'скрыть']] as const) {
  test(`hiding has its own place in Settings, one click away, and is found by what people type (${language})`, async () => {
    const { app, page } = await launch('darwin', language)
    try {
      await openFromCorner(page, 'settings-open')
      const nav = page.locator('[data-testid^="settings-nav-"]')
      await expect(nav.nth(1)).toHaveAttribute('data-testid', 'settings-nav-visibility')
      // General keeps none of it, and has the switch for updates
      await expect(page.getByTestId('settings-page-general')).toBeVisible()
      for (const id of ['settings-visibility', 'settings-next-meeting', 'panda-capture-toggle', 'recording-sounds-toggle', 'recording-indicator']) await expect(page.getByTestId(id)).toHaveCount(0)
      await expect(page.getByTestId('updates-toggle')).toBeVisible()
      await expect(page.getByTestId('about-version')).toHaveText(`Panda ${version}`)
      await nav.nth(1).click()
      for (const id of ['settings-visibility', 'settings-next-meeting', 'panda-capture-toggle', 'recording-sounds-toggle']) await expect(page.getByTestId(id)).toBeVisible()

      // both languages work in either, in Settings and in the palette
      const filter = page.getByTestId('settings-filter'), first = page.locator('#settings-nav-results [data-testid^="settings-nav-"]').first()
      for (const [word, section] of [['hide', 'visibility'], ['скрыть', 'visibility'], ['menu bar', 'visibility'], ['невидимость', 'visibility'], ['update', 'general'], ['версия', 'general']]) {
        await filter.fill(word)
        await expect(first).toHaveAttribute('data-testid', `settings-nav-${section}`)
      }
      await filter.fill(words); await filter.press('Enter')
      // the name and not the choice: an arrow key would change the mode
      await expect(page.locator('#panda-visibility-label')).toBeFocused()
      await page.keyboard.press('Escape'); await expect(page.getByTestId('settings-dialog')).toHaveCount(0)
      await page.keyboard.press('ControlOrMeta+k')
      await page.getByTestId('search-input').fill(words)
      await page.getByTestId('command-settings-visibility').click()
      await expect(page.getByTestId('settings-page-visibility')).toBeVisible()
    } finally { await app.close() }
  })
}

/** Check for Updates… under About, in the Mac's app menu */
const askFromAppMenu = (app: ElectronApplication) => app.evaluate(({ Menu }) => {
  const [about, check] = Menu.getApplicationMenu()!.items[0].submenu!.items
  check.click()
  return [about.id || about.role, check.id, check.label]
})

test('Check for Updates… in the Mac’s app menu brings the answer, also without a window and in the first run', async () => {
  const { app, page } = await launch('darwin', 'en-US')
  try {
    expect(await askFromAppMenu(app)).toEqual(['about', 'check-updates', 'Check for Updates…'])
    const dialog = page.getByTestId('update-dialog')
    await expect(dialog).toContainText("This copy can’t update itself")
    await dialog.getByTestId('update-dialog-close').click(); await expect(dialog).toHaveCount(0)
    // the window is gone: the one made for the answer opens with it
    const next = app.waitForEvent('window')
    await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) if (w.getBounds().width >= 700) w.destroy() })
    await askFromAppMenu(app)
    await expect((await next).getByTestId('update-dialog')).toContainText("This copy can’t update itself")
  } finally { await app.close() }

  const first = await electron.launch({ args: [join(import.meta.dirname, '../out/main/index.js')], env: { ...process.env, PANDA_FAKE: '1', PANDA_FAKE_PLATFORM: 'darwin', PANDA_FAKE_PERMISSIONS: 'granted', PANDA_USER_DATA: mkdtempSync(join(tmpdir(), 'panda-visibility-')) } })
  try {
    const welcome = await first.firstWindow()
    await expect(welcome.getByTestId('intro-next')).toBeVisible()
    await askFromAppMenu(first)
    await expect(welcome.getByTestId('update-dialog')).toContainText("This copy can’t update itself")
    await welcome.keyboard.press('Escape')
    await expect(welcome.getByTestId('update-dialog')).toHaveCount(0); await expect(welcome.getByTestId('intro-next')).toBeVisible()
  } finally { await first.close() }
})

test('a version that Panda found itself: the card and the dot tell, and Restart waits for the recording', async () => {
  const { app, page } = await launch('darwin', 'en-US')
  try {
    const card = page.getByTestId('panda-update'), dot = page.getByTestId('corner-notice-dot'), pressed = async () => ((await fake(app, 'main')) as { updateActions: string[] }).updateActions
    await expect(card).toHaveCount(0); await expect(dot).toHaveCount(0)
    const found = { next: '9.0.0', size: 187e6 }
    await fake(app, 'update', { ...found, state: 'available' })
    await expect(card).toHaveAttribute('data-state', 'available'); await expect(dot).toBeVisible()
    await page.getByTestId('corner-menu-button').click()
    await expect(page.getByTestId('corner-updates')).toContainText('Update to Panda 9.0.0…')
    await page.keyboard.press('Escape')
    await card.getByTestId('panda-update-download').click(); expect(await pressed()).toEqual(['download'])
    await fake(app, 'update', { ...found, state: 'ready', blocked: 'recording' })
    await expect(card.getByTestId('panda-update-restart')).toBeDisabled()
    await expect(card).toContainText('A recording is on. You can restart once it stops.')
    await fake(app, 'update', { ...found, state: 'ready' })
    await card.getByTestId('panda-update-restart').click(); expect(await pressed()).toEqual(['restart'])
    // the switch for looking by itself is a row in General, and there is no page for updates
    await page.evaluate(() => window.panda.nav.go('/settings'))
    await fake(app, 'update', { state: 'latest', on: true })
    await expect(page.getByTestId('updates-toggle')).toHaveAttribute('aria-checked', 'true')
    await page.getByTestId('updates-toggle').click(); expect(await pressed()).toEqual(['on'])
    await expect(page.getByTestId('settings-nav-updates')).toHaveCount(0)
  } finally { await app.close() }
})

const resize = async (app: ElectronApplication, page: Page, width: number, height: number) => {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows().find(b => b.getBounds().width >= 700)!.setContentSize(w, h), [width, height])
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
}
const news = JSON.parse(readFileSync(join(import.meta.dirname, '../whats-new.json'), 'utf8')) as Record<'en' | 'ru', string>
for (const [platform, language] of [['darwin', 'en-US'], ['darwin', 'ru-RU'], ['win32', 'en-US'], ['win32', 'ru-RU']] as const) {
  test(`in the lowest window the card has all of this version’s news and leaves the way around the app in sight (${platform}, ${language})`, async () => {
    const { app, page } = await launch(platform, language)
    try {
      await resize(app, page, 720, 520)
      await page.getByTestId('sidebar-expand').click()
      // the sidebar slides in, and the first pixel of it is in view long before it is there
      await expect.poll(() => page.evaluate(() => [document.getAnimations().some(a => a.id === 'workspace-slide'), document.querySelector('[data-testid=nav-home]')!.getBoundingClientRect().x >= 0])).toEqual([false, true])
      const card = page.getByTestId('panda-update'), found = { next: '9.0.0', size: 187e6 }
      /** what lies over it; nothing, and it can be pressed where it is */
      const over = (id: string) => page.getByTestId(id).evaluate(e => { const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return at && e.contains(at) ? 'nothing' : `${at?.outerHTML.slice(0, 160)} at ${Math.round(r.x)}, ${Math.round(r.y)}, ${Math.round(r.width)} x ${Math.round(r.height)}` })
      for (const width of ['usual', 'narrowest']) {
        if (width === 'narrowest') { await page.getByTestId('sidebar-resize').focus(); await page.keyboard.press('Home') }
        await fake(app, 'update', { ...found, state: 'available', notes: news[language === 'ru-RU' ? 'ru' : 'en'] })
        await expect(card.locator('.panda-update-notes')).toBeVisible()
        expect(await card.locator('.panda-update-notes').evaluate(e => e.scrollHeight - e.clientHeight), `${width}: cut off`).toBeLessThanOrEqual(0)
        for (const state of [{ state: 'available', notes: news.ru }, { state: 'ready' }, { state: 'ready', blocked: 'recording' }, { state: 'ready', blocked: 'place' }, { state: 'error', error: 'signer' }]) {
          await fake(app, 'update', { ...found, ...state }); await expect(card).toHaveAttribute('data-state', state.state); await page.waitForTimeout(50)
          // both ways on are there without scrolling, for nothing says that the card scrolls
          if ('blocked' in state && state.blocked === 'place') expect(await card.evaluate(e => e.scrollHeight - e.clientHeight), width).toBeLessThanOrEqual(0)
          for (const id of ['search-open', 'nav-home', 'nav-chat', 'corner-menu-button']) expect(await over(id), `${id}, ${JSON.stringify(state)}, ${width}`).toBe('nothing')
        }
      }
    } finally { await app.close() }
  })
}

test('each question about updates is answered on top of what is open, also one asked while the last answer is going', async () => {
  const { app, page } = await launch('darwin', 'en-US')
  try {
    const dialog = page.getByTestId('update-dialog'), onTop = () => page.getByTestId('update-dialog-close').evaluate(e => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })
    const answered = async () => { await expect(dialog).toHaveCount(1); await expect(dialog).toBeFocused(); expect(await onTop()).toBe(true) }
    await askFromAppMenu(app); await answered()
    for (const ms of [0, 60, 150]) { await page.keyboard.press('Escape'); await page.waitForTimeout(ms); await askFromAppMenu(app); await page.waitForTimeout(500); await answered() }
    // Settings asked for meanwhile take its place, and the next question is above them
    await fake(app, 'trayClick', 'visibility-settings'); await expect(mode(page, 'soft')).toBeVisible(); await expect(dialog).toHaveCount(0)
    await askFromAppMenu(app); await answered(); await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0)
    // looked for in Settings, it is there too
    await page.evaluate(() => window.panda.nav.go('/settings')); await fake(app, 'update', { state: 'latest' })
    await page.getByTestId('updates-check').click(); await answered(); await fake(app, 'update')
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await page.keyboard.press('Escape'); await expect(page.getByTestId('settings-dialog')).toHaveCount(0)
    for (const [keys, id] of [['ControlOrMeta+k', 'search'], ['ControlOrMeta+/', 'shortcuts-dialog']]) {
      await page.keyboard.press(keys); await expect(page.getByTestId(id)).toBeVisible()
      await askFromAppMenu(app); await answered(); await expect(page.getByTestId(id)).toHaveCount(0)
      await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0)
    }
    // in a narrow window Ask is above everything else
    const id = await fake(app, 'messyMeeting') as string
    await resize(app, page, 760, 640); await page.evaluate(id => window.panda.nav.go(`/note/${id}`), id)
    await page.getByTestId('chat-open').click(); await expect(page.getByTestId('chat-panel')).toBeVisible(); expect(await page.evaluate(() => !!document.querySelector('#meeting-chat:modal'))).toBe(true)
    await askFromAppMenu(app); await answered(); await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(page.getByTestId('chat-panel')).toHaveCount(0)
    // it gives way for good: made wider, or with a recording that begins, the window has nothing under the answer that takes the keyboard or goes with it
    const ask = async () => { await page.getByTestId('chat-open').click(); await expect(page.getByTestId('chat-panel')).toBeVisible(); await page.waitForTimeout(400) }
    await ask(); await askFromAppMenu(app); await answered(); await resize(app, page, 1200, 760); await page.waitForTimeout(300); await answered(); await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0)
    // wide, Ask is no modal and stays; made narrow under an answer, it does not cover it
    await ask(); await askFromAppMenu(app); await answered(); await expect(page.getByTestId('chat-panel')).toBeVisible(); await resize(app, page, 760, 640); await page.waitForTimeout(300); expect(await onTop()).toBe(true); await expect(dialog).toBeFocused(); await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0)
    // asked for while Ask is on its way out
    const settings = page.getByTestId('settings-dialog')
    for (const ms of [0, 50, 100]) {
      await ask(); await page.keyboard.press('Escape'); await page.waitForTimeout(ms); await askFromAppMenu(app); await page.waitForTimeout(600); await answered(); await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0)
      await ask(); await page.keyboard.press('Escape'); await page.waitForTimeout(ms); await fake(app, 'trayClick', 'visibility-settings'); await page.waitForTimeout(600); await expect(settings, `${ms} ms`).toHaveCount(1); await page.keyboard.press('Escape'); await expect(settings).toHaveCount(0)
    }
    await ask(); await fake(app, 'trayClick', 'visibility-settings'); await expect(page.getByTestId('chat-panel')).toHaveCount(0)
    await page.getByTestId('settings-visibility').click(); await page.getByRole('option', { name: 'Menu bar only' }).click(); await expect(page.getByTestId('settings-visibility')).toContainText('Menu bar only')
  } finally { await app.close() }
})

test('a recording that begins while Restart has the keyboard leaves it in the dialog, not on the page behind', async () => {
  const { app, page } = await launch('darwin', 'en-US')
  try {
    const found = { next: '9.0.0', size: 187e6 }, dialog = page.getByTestId('update-dialog')
    await fake(app, 'update', { ...found, state: 'ready' }); await askFromAppMenu(app); await expect(dialog).toBeFocused()
    for (const blocked of ['recording', 'call']) {
      await page.getByTestId('update-dialog-main').focus(); await fake(app, 'update', { ...found, state: 'ready', blocked })
      await expect(page.getByTestId('update-dialog-main')).toBeDisabled(); await expect(dialog).toBeFocused()
      await fake(app, 'update', { ...found, state: 'ready' }); await expect(page.getByTestId('update-dialog-main')).toBeEnabled()
    }
  } finally { await app.close() }
})

test('the word Settings at the foot of the sidebar opens Settings, and gives the focus back', async () => {
  const { app, page } = await launch('darwin', 'en-US')
  try {
    const word = page.getByTestId('corner-settings'); await word.click(); await expect(page.getByTestId('settings-dialog')).toBeVisible(); await expect(page.getByTestId('corner-menu')).toHaveCount(0)
    await page.keyboard.press('Escape'); await expect(page.getByTestId('settings-dialog')).toHaveCount(0); await expect(word).toBeFocused()
  } finally { await app.close() }
})

for (const language of ['en-US', 'ru-RU']) test(`permissions that are missing are named beside a new version too, and only the tip waits (${language})`, async () => {
  const { app, page } = await launch('darwin', language, { introSeen: true }, { PANDA_FAKE_PERMISSIONS: 'denied' })
  try {
    const setup = page.getByTestId('finish-setup-open'), inView = (id: string) => page.getByTestId(id).evaluate(e => { const r = e.getBoundingClientRect(); return r.height > 20 && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })
    await expect(setup).toBeVisible()
    for (const size of [[1100, 760], [1100, 520], [720, 520]] as const) {
      await resize(app, page, size[0], size[1]); if (size[0] < 900 && await page.getByTestId('sidebar-expand').isVisible()) await page.getByTestId('sidebar-expand').click()
      for (const state of [{ state: 'available', notes: news[language === 'ru-RU' ? 'ru' : 'en'] }, { state: 'ready', blocked: 'recording' }, { state: 'ready', blocked: 'place' }]) {
        await fake(app, 'update', { next: '9.0.0', size: 187e6, ...state }); await expect(page.getByTestId('panda-update')).toHaveAttribute('data-state', state.state); await page.waitForTimeout(250)
        for (const id of ['finish-setup-open', 'search-open', 'nav-home', 'nav-chat', 'corner-menu-button']) expect(await inView(id), `${id}, ${JSON.stringify(state)}, ${size}`).toBe(true)
        await expect(page.locator('.announcement-slot[data-tip]')).toBeHidden()
      }
    }
    // a version found while the list is open does not take away the button the focus goes back to
    await fake(app, 'update'); await setup.click(); await expect(page.getByTestId('finish-setup')).toBeVisible(); await fake(app, 'update', { state: 'available', next: '9.0.0', size: 187e6 }); await page.keyboard.press('Escape'); await expect(setup).toBeFocused()
  } finally { await app.close() }
})

test('a mode picked in the icon’s menu while the keyboard is on a control that goes with it leaves the keyboard on the page', async () => {
  const { app, page } = await launch('darwin', 'en-US')
  try {
    await page.evaluate(() => window.panda.nav.go('/settings/visibility')); await expect(mode(page, 'soft')).toBeChecked(); const list = page.getByTestId('settings-visibility')
    for (const how of ['open with the mouse', 'open with Enter', 'closed']) {
      if (how === 'open with the mouse') await list.click(); else { await list.focus(); if (how === 'open with Enter') await page.keyboard.press('Enter') }
      if (how !== 'closed') await expect(page.getByRole('option')).toHaveCount(2)
      await fake(app, 'trayClick', 'mode-stealth'); await expect(mode(page, 'stealth'), how).toBeFocused(); await page.waitForTimeout(300); await expect(mode(page, 'stealth'), how).toBeFocused()
      await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid=settings-dialog]')), how).toBe(true)
      await fake(app, 'trayClick', 'mode-soft'); await expect(mode(page, 'soft')).toBeChecked()
    }
    await fake(app, 'trayClick', 'mode-off'); await page.locator('#recording-indicator input:checked').focus(); await fake(app, 'trayClick', 'mode-soft'); await expect(mode(page, 'soft')).toBeFocused()
  } finally { await app.close() }
})

test('a mode that was not saved: the notice goes when another one is picked in the icon’s menu', async () => {
  const { app, page, dir, saved } = await launch('darwin', 'en-US')
  try {
    await page.evaluate(() => window.panda.nav.go('/settings/visibility')); await expect(mode(page, 'soft')).toBeChecked()
    mkdirSync(join(dir, 'settings.json.tmp')); await mode(page, 'stealth').click(); const notice = page.getByTestId('panda-visibility-error')
    await expect(notice).toContainText('Couldn’t save your changes'); await expect(mode(page, 'soft')).toBeChecked()
    rmSync(join(dir, 'settings.json.tmp'), { recursive: true }); await fake(app, 'trayClick', 'mode-off'); await expect(notice).toHaveCount(0); expect(saved().pandaVisibility).toBe('off')
  } finally { await app.close() }
})

for (const language of ['en-US', 'ru-RU']) test(`any name on any page of Settings, typed in full, comes first (${language})`, async () => {
  const { app, page } = await launch('darwin', language)
  try {
    await page.evaluate(() => window.panda.nav.go('/settings')); const filter = page.getByTestId('settings-filter'); await expect(filter).toBeVisible(); await filter.fill('zzzz'); await page.waitForTimeout(800)
    const names = await page.evaluate(() => [...document.querySelectorAll('.settings-screen [data-settings-section] :is(.settings-section-heading, .settings-label, .settings-actions :is(button, a), [data-settings-item])')].filter(e => !e.closest('.loading-mask, [data-settings-skip], .settings-calendar-summary')).map(e => (e.getAttribute('aria-label') || e.textContent)!.trim()).filter(Boolean))
    expect(names.length).toBeGreaterThan(60)
    for (const name of new Set(names)) { await filter.fill(name); expect(await page.evaluate(() => document.querySelector('#settings-nav-results .settings-nav-result')?.textContent), name).toBe(name) }
  } finally { await app.close() }
})

test('what the search in Settings led to stands out, and one more key changes nothing', async () => {
  const { app, page, saved } = await launch('darwin', 'en-US', { theme: 'light' })
  try {
    await page.evaluate(() => window.panda.nav.go('/settings')); const filter = page.getByTestId('settings-filter'), found = page.locator('[data-found]')
    // a choice of several takes an arrow key: its name has the focus
    await filter.fill('theme'); await filter.press('Enter'); await expect(found).toContainText('Appearance'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200); expect(saved().theme).toBe('light')
    await filter.fill('screenshot'); await filter.press('Enter'); await expect(found).toHaveCount(1); await expect(found).toContainText('Keep windows out')
    // by Tab and Enter the name has the ring of every other control
    await filter.fill('screenshot'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await expect(page.locator('.settings-nav-result').first()).toBeFocused(); await page.keyboard.press('Enter')
    const name = page.locator('#panda-capture-label'); await expect(name).toBeFocused()
    expect(await name.evaluate(e => { const s = getComputedStyle(e), focus = document.createElement('i'); focus.style.color = 'var(--focus)'; e.append(focus); const color = getComputedStyle(focus).color; focus.remove(); return [s.outlineStyle, s.outlineWidth, s.outlineColor === color] })).toEqual(['solid', '2px', true])
    await expect(found).toHaveCount(0, { timeout: 4000 })
    // a click on what was found holds back no key
    await filter.fill('your name'); await page.locator('.settings-nav-result').first().click(); const input = page.locator('#settings-name'); await expect(input).toBeFocused(); const before = await input.inputValue(); await page.keyboard.press('End')
    for (let i = 0; i < 4; i++) await page.keyboard.down('Backspace'); await page.keyboard.up('Backspace'); expect(await input.inputValue()).toBe(before.slice(0, -4))
  } finally { await app.close() }
})

for (const [language, words] of [['en-US', 'turn off updates'], ['ru-RU', 'отключить обновления']]) test(`"${words}" in ⌘K leads to the switch (${language})`, async () => {
  const { app, page } = await launch('darwin', language)
  try {
    await page.keyboard.press('ControlOrMeta+k'); await page.getByTestId('search-input').fill(words); await expect(page.getByTestId('command-auto-updates')).toHaveAttribute('aria-selected', 'true'); await page.keyboard.press('Enter')
    await expect(page.getByTestId('updates-toggle')).toBeInViewport(); await expect(page.locator('#updates-auto-label')).toBeFocused(); await expect(page.locator('[data-found]')).toHaveCount(1)
    // asked for again while Settings are there, it is shown again
    await resize(app, page, 720, 520)
    await page.locator('#settings-name').click(); await page.evaluate(() => { document.querySelector('[data-found]')?.removeAttribute('data-found'); document.querySelector('.settings-scroll')!.scrollTop = 0 })
    await page.keyboard.press('ControlOrMeta+k'); await page.getByTestId('search-input').fill(words); await expect(page.getByTestId('command-auto-updates')).toHaveAttribute('aria-selected', 'true'); await page.keyboard.press('Enter')
    await expect(page.locator('[data-found]')).toHaveCount(1); await expect(page.locator('#updates-auto-label')).toBeFocused(); expect(await page.evaluate(() => document.querySelector('.settings-scroll')!.scrollTop)).toBeGreaterThan(0)
    // from another page, with a search in the sidebar that keeps all pages at hand: the heading of General does not take the keyboard
    await page.getByTestId('settings-filter').fill('dock'); await page.getByTestId('settings-filter').press('Enter'); await expect(page.locator('[data-found]')).toContainText(language === 'en-US' ? 'Show Panda in' : 'Показывать Panda')
    await page.keyboard.press('ControlOrMeta+k'); await page.getByTestId('search-input').fill(words); await expect(page.getByTestId('command-auto-updates')).toHaveAttribute('aria-selected', 'true'); await page.keyboard.press('Enter')
    await expect(page.locator('[data-found]')).toContainText(language === 'en-US' ? 'Check for updates automatically' : 'Проверять обновления автоматически'); await page.waitForTimeout(200); await expect(page.locator('#updates-auto-label')).toBeFocused()
  } finally { await app.close() }
})

test('the card keeps the keyboard when its button goes, and a folded sidebar leaves a dot on its button', async () => {
  const { app, page } = await launch('darwin', 'en-US')
  try {
    const card = page.getByTestId('panda-update'), found = { next: '9.0.0', size: 187e6 }
    await fake(app, 'update', { ...found, state: 'available' }); await page.getByTestId('panda-update-download').press('Enter')
    await fake(app, 'update', { ...found, state: 'downloading', progress: .1 }); await expect(card).toBeFocused()
    await page.keyboard.press('Tab'); await expect(page.getByTestId('panda-update-cancel')).toBeFocused(); await page.keyboard.press('Enter')
    await fake(app, 'update', { ...found, state: 'available' }); await expect(card).toBeFocused()
    await page.getByTestId('panda-update-later').press('Enter'); await fake(app, 'update', { ...found, state: 'available', later: true })
    await expect(card).toHaveCount(0); await expect(page.getByTestId('corner-menu-button')).toBeFocused()
    await expect(page.getByTestId('corner-settings')).toHaveText('Settings'); await expect(page.getByTestId('sidebar-notice-dot')).toHaveCount(0)
    await page.keyboard.press('Control+Meta+s'); const toggle = page.getByTestId('sidebar-expand')
    await expect(page.getByTestId('sidebar-notice-dot')).toBeVisible(); await expect(toggle).toHaveAttribute('aria-description', 'Update available')
    await fake(app, 'update', { state: 'latest' }); await expect(page.getByTestId('sidebar-notice-dot')).toHaveCount(0); expect(await toggle.getAttribute('aria-description')).toBeNull()
  } finally { await app.close() }
})

for (const [language, hide, inOtherWords] of [['en-US', 'hide', ['hide icon', 'hide from dock', 'Don’t hide', 'Full stealth', 'скрыть иконку']], ['ru-RU', 'скрыть', ['вернуть иконку', 'иконка пропала', 'Не скрывать', 'Полная невидимость', 'dock icon']]] as const) {
  test(`"${hide}" and Enter in ⌘K opens Visibility and does not fold the sidebar, from Settings as well (${language})`, async () => {
    const { app, page } = await launch('darwin', language)
    try {
      const go = async (words: string) => { await page.keyboard.press('ControlOrMeta+k'); await page.getByTestId('search-input').fill(words); await expect(page.getByTestId('command-settings-visibility')).toHaveAttribute('aria-selected', 'true') }
      await go(hide); await page.keyboard.press('Enter'); await expect(mode(page, 'soft')).toBeVisible()
      for (const words of [hide, 'dock', ...inOtherWords]) { await go(words); await page.keyboard.press('Escape'); await expect(page.getByTestId('search')).toHaveCount(0) }
      // the search in Settings: nobody types one of twelve words, and a second Enter changes nothing
      const filter = page.getByTestId('settings-filter'), first = page.locator('#settings-nav-results [data-testid^="settings-nav-"]').first()
      for (const [words, section] of [...inOtherWords.map(w => [w, 'visibility']), ['call', 'visibility'], ['turn off updates', 'general'], ['проверить обновления', 'general'], ['какая версия', 'general'], ['versoin', 'general']]) {
        await filter.fill(words); await expect(first, words).toHaveAttribute('data-testid', `settings-nav-${section}`)
      }
      await fake(app, 'update', { state: 'latest', on: true }); await filter.fill('update'); await filter.press('Enter'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter')
      await expect(page.getByTestId('settings-page-general')).toBeVisible(); expect(((await fake(app, 'main')) as { updateActions: string[] }).updateActions).toEqual([])
      // what was found is there to be read whole
      await filter.fill(hide); expect(await page.locator('.settings-nav-result').evaluateAll(all => all.filter(e => e.scrollWidth > e.clientWidth).length)).toBe(0)
      await page.keyboard.press('Escape')
    } finally { await app.close() }
  })
}

test('another mode in a recording: the recorder follows, whoever keeps windows out of shares, and one that can’t be saved ends nothing', async () => {
  const { app, page, dir, saved } = await launch('darwin', 'en-US', { discreetSeeded: true, hideWhenSharing: false, pandaVisibility: 'off', pandaCapture: true })
  try {
    const recorder = async () => ((await fake(app, 'widget')) as { visible: boolean }).visible, pick = (name: string) => fake(app, 'trayClick', `mode-${name}`)
    await fake(app, 'trayClick', 'new'); await expect(page.getByTestId('note-state')).toHaveAttribute('data-state', 'recording')
    await expect.poll(recorder).toBe(true)
    for (const [name, seen] of [['stealth', false], ['off', true], ['soft', false], ['off', true]] as const) { await pick(name); await expect.poll(recorder, name).toBe(seen) }
    // as good as a full disk: the file it writes first is a folder
    mkdirSync(join(dir, 'settings.json.tmp')); await pick('stealth'); await page.waitForTimeout(1000)
    expect(saved().pandaVisibility).toBe('off'); expect(await fake(app, 'tray')).toContain('Visibility: Don’t hide'); expect(await recorder()).toBe(true)
    await expect(page.getByTestId('note-state')).toHaveAttribute('data-state', 'recording')
  } finally { await app.close() }
})

for (const [platform, language] of [['darwin', 'en-US'], ['darwin', 'ru-RU'], ['win32', 'en-US'], ['win32', 'ru-RU']] as const) {
  test(`Visibility in the smallest window: every line is one line where it can be, and its parts stand level (${platform}, ${language})`, async () => {
    const { app, page } = await launch(platform, language, { openAtLogin: false })
    try {
      await resize(app, page, 720, 520); await page.evaluate(() => window.panda.nav.go('/settings/visibility'))
      for (const name of ['off', 'soft', 'stealth']) {
        await mode(page, name).click(); await expect(mode(page, name)).toBeChecked(); await page.waitForTimeout(150)
        const seen = await page.evaluate(() => {
          const page = document.querySelector('[data-settings-section=visibility]')!, middle = (r: DOMRect) => (r.top + r.bottom) / 2
          const rows = [...page.querySelectorAll('.settings-group')].at(-1)!.querySelectorAll('.settings-row')
          return {
            // the notes stand under the texts of the modes
            starts: new Set([...page.querySelectorAll('.settings-mode .settings-description, .settings-mode-note p')].map(e => Math.round(e.getBoundingClientRect().x * 10))).size,
            crooked: [...rows].filter(row => { const words = row.querySelector('.settings-label')!.getClientRects(), answer = row.querySelector('.settings-row-status, .settings-select-wrap'); return answer && Math.abs(middle(words[0]) - middle(answer.getBoundingClientRect())) > 1 }).map(row => [row.querySelector('.settings-label')!.textContent, row.querySelector('.settings-row-status, .settings-select-wrap')!.getBoundingClientRect().top >= row.querySelector('.settings-label')!.getBoundingClientRect().bottom]),
            alone: [...rows].filter(row => { const words = [...row.querySelector('.settings-label')!.getClientRects()].at(-1)!, icon = row.querySelector('.settings-info')?.getBoundingClientRect(); return icon && Math.abs(middle(words) - middle(icon)) > 4 }).length,
          }
        })
        // one answer is too long for this window, in Russian on a Mac, and stands whole below its line: a shorter one was read as a span of time
        expect(seen, name).toEqual({ starts: 1, crooked: name === 'stealth' && platform === 'darwin' && language === 'ru-RU' ? [['Показывать Panda', true]] : [], alone: 0 })
      }
    } finally { await app.close() }
  })
}

test('Settings asked for while the last ones are fading open, at the place that was asked for', async () => {
  const { app, page } = await launch('darwin', 'en-US')
  try {
    const settings = page.getByTestId('settings-dialog')
    for (const ms of [0, 50, 100, 150]) {
      await page.evaluate(() => window.panda.nav.go('/settings')); await expect(settings).toBeVisible(); await page.waitForTimeout(300)
      await page.keyboard.press('Escape'); await page.waitForTimeout(ms); await fake(app, 'trayClick', 'visibility-settings'); await page.waitForTimeout(700)
      await expect(settings, `${ms} ms`).toHaveCount(1); await expect(mode(page, 'soft')).toBeVisible(); await expect(page.getByTestId('settings-filter')).toBeFocused()
      // and this one closes as ever
      await page.keyboard.press('Escape'); await expect(settings).toHaveCount(0)
    }
  } finally { await app.close() }
})

test('Enter held on Close of the dialog presses nothing where the keyboard goes back to', async () => {
  const { app, page } = await launch('darwin', 'en-US')
  try {
    const dialog = page.getByTestId('update-dialog'), found = { next: '9.0.0', size: 187e6 }
    const pressed = async () => ((await fake(app, 'main')) as { updateActions: string[] }).updateActions.filter(name => name !== 'check')
    const holdOnClose = async () => { await expect(dialog).toBeFocused(); await page.getByTestId('update-dialog-close').focus(); for (let i = 0; i < 20; i++) { await page.keyboard.down('Enter'); await page.waitForTimeout(40) } }
    for (const [state, button] of [[{ state: 'ready' }, 'restart'], [{ state: 'available' }, 'download'], [{ state: 'downloading', progress: .4 }, 'cancel']] as const) {
      await fake(app, 'update', { ...found, ...state }); const opener = page.getByTestId(`panda-update-${button}`); await opener.focus(); await askFromAppMenu(app)
      await holdOnClose(); await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused(); expect(await pressed(), button).toEqual([])
      // let go, the key works again
      await page.keyboard.up('Enter'); await page.keyboard.press('Enter'); expect(await pressed(), button).toEqual([button])
    }
    await fake(app, 'update', { state: 'latest' }); await page.evaluate(() => window.panda.nav.go('/settings')); await page.getByTestId('updates-check').press('Enter')
    await holdOnClose(); await expect(dialog).toHaveCount(0); await expect(page.getByTestId('updates-check')).toBeFocused(); await page.keyboard.up('Enter')
  } finally { await app.close() }
})

for (const [language, version, restart, lost] of [['en-US', 'version', 'Restart to update…', 'window disappears'], ['ru-RU', 'версия', 'Перезапустить и обновить…', 'окно исчезает']]) test(`with an update waiting ⌘K still knows which Panda this is, and hands to Settings what it does not find (${language})`, async () => {
  const { app, page } = await launch('darwin', language)
  try {
    const { version: own } = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8')) as { version: string }, picked = page.locator('[data-testid=search] [role=option][aria-selected=true]')
    const type = async (words: string) => { await page.keyboard.press('ControlOrMeta+k'); await page.getByTestId('search-input').fill(words); await expect(page.locator('#search-results')).toHaveAttribute('aria-busy', 'false') }
    await fake(app, 'update', { state: 'ready', next: '9.0.0', size: 187e6 })
    await type(version); await expect(picked).toContainText(`Panda ${own}`); await page.keyboard.press('Enter')
    // the version and its build are one block
    await expect(page.locator('.about-version')).toHaveAttribute('data-found', ''); await expect(page.locator('[data-found]')).toHaveCount(1); await expect(page.getByTestId('about-version')).toBeFocused()
    await page.keyboard.press('Escape'); await expect(page.getByTestId('settings-dialog')).toHaveCount(0)
    await type('restart'); await expect(picked).toContainText(restart); await page.keyboard.press('Enter'); await expect(page.getByTestId('update-dialog')).toContainText(`Panda ${own}`); await page.keyboard.press('Escape'); await expect(page.getByTestId('update-dialog')).toHaveCount(0)
    // all meetings first, then the search in Settings, which begins with the same words
    await type(lost); await expect(page.locator('[data-testid=search] [role=option]')).toHaveCount(2); await expect(picked).toHaveAttribute('data-testid', 'command-all-meetings'); await page.keyboard.press('Enter')
    await page.getByTestId('search-settings').click(); const filter = page.getByTestId('settings-filter'); await expect(filter).toHaveValue(lost); await expect(filter).toBeFocused()
    await expect(page.locator('#settings-nav-results [data-testid^="settings-nav-"]').first()).toHaveAttribute('data-testid', 'settings-nav-visibility')
    // from ⌘K over Settings too, where they are open already
    await type(lost); await page.getByTestId('command-settings-search').click(); await expect(page.getByTestId('search')).toHaveCount(0); await expect(filter).toHaveValue(lost)
  } finally { await app.close() }
})

for (const [platform, open, record] of [['darwin', '⌃⌥P', '⌃⌥R'], ['win32', 'Ctrl+Alt+F11', 'Ctrl+Alt+F10']] as const) test(`the list of shortcuts names the way back to a hidden Panda and to the recording (${platform})`, async () => {
  const { app, page } = await launch(platform, 'en-US', { pandaVisibility: 'stealth' })
  try {
    await page.keyboard.press(platform === 'darwin' ? 'Meta+/' : 'Control+/'); const rows = page.getByTestId('shortcut-row')
    await expect(rows.nth(0)).toContainText('Open Panda'); await expect(rows.nth(0)).toContainText(open); await expect(rows.nth(1)).toContainText('Start or stop recording'); await expect(rows.nth(1)).toContainText(record)
    await page.getByTestId('shortcuts-change').click(); await expect(page.getByTestId('open-shortcut')).toBeVisible(); await expect(page.getByTestId('shortcuts-dialog')).toHaveCount(0)
    // there they stand in rows of their own, and the list below does not repeat them
    await expect(page.getByTestId('settings').getByTestId('shortcuts-change')).toHaveCount(0)
    // the place of the icon is decided by the mode here: the hit leads to the modes, and both stand out
    const filter = page.getByTestId('settings-filter'); await filter.fill('icon back'); await filter.press('Enter')
    await expect(page.locator('#panda-visibility-label')).toBeFocused(); await expect(page.locator('[data-found]')).toHaveCount(2); await expect(page.locator('[data-found]').last()).toContainText('Show Panda in')
  } finally { await app.close() }
})

for (const [language, value] of [['en-US', 'Remind, join and record'], ['ru-RU', 'Напомнить и записать']]) test(`what a reminder does is there to be read whole, on one line where it fits (${language})`, async () => {
  const { app, page } = await launch('darwin', language, { meetingReminders: 'before-calendar' })
  try {
    await page.evaluate(() => window.panda.settings.setMeetingReminders('before-calendar'))
    for (const [width, height] of [[1100, 760], [720, 520]]) {
      await resize(app, page, width, height); await page.evaluate(() => window.panda.nav.go('/settings/notifications')); const list = page.getByTestId('detect-meetings'); await expect(list).toHaveText(value)
      const seen = await list.evaluate(e => { const words = e.querySelector('span')!, label = e.closest('.settings-row')!.querySelector('.settings-label')!.getBoundingClientRect(), box = e.getBoundingClientRect(); return [words.scrollWidth - words.clientWidth, box.top < label.bottom] })
      expect(seen, `${width}`).toEqual([0, width > 720 || language === 'en-US'])
    }
  } finally { await app.close() }
})

test('beside the dialog over Settings nothing can be pressed: a click there closes the dialog and changes nothing', async () => {
  const { app, page, saved } = await launch('darwin', 'en-US', { theme: 'light' })
  try {
    const dialog = page.getByTestId('update-dialog'), settings = page.getByTestId('settings-dialog')
    /** a click where that control is, whatever lies over it */
    const clickAt = async (id: string) => { const r = (await page.getByTestId(id).boundingBox())!; await page.mouse.click(r.x + 5, r.y + r.height / 2) }
    await fake(app, 'update', { state: 'latest', on: true }); await page.evaluate(() => window.panda.nav.go('/settings'))
    await page.getByTestId('updates-check').click(); await expect(dialog).toBeFocused(); await page.waitForTimeout(300)
    await clickAt('login-toggle'); await expect(dialog).toHaveCount(0); await expect(settings).toBeVisible(); expect(saved().openAtLogin).toBe(true); await expect(page.getByTestId('updates-check')).toBeFocused()
    await page.evaluate(() => window.panda.nav.go('/settings/visibility')); await expect(mode(page, 'soft')).toBeVisible()
    for (const [id, open] of [['panda-visibility-off', false], ['recording-sounds-toggle', false], ['settings-close', false], ['panda-visibility-off', true]] as const) {
      // an open list lies under the dialog too, and none of it answers
      if (open) { await page.getByTestId('settings-visibility').click(); await expect(page.getByRole('option')).toHaveCount(2) }
      const option = open ? (await page.getByRole('option').last().boundingBox())! : undefined
      await askFromAppMenu(app); await expect(dialog).toBeFocused(); await page.waitForTimeout(300)
      if (option) await page.mouse.click(option.x + 5, option.y + 5); else await clickAt(id)
      await expect(dialog, id).toHaveCount(0); await expect(settings).toBeVisible()
    }
    // the list of microphones is made elsewhere, and lies under it just as well
    await page.evaluate(() => window.panda.nav.go('/settings/recording')); await page.getByTestId('rec-mic-chip').click(); const mics = page.getByTestId('mic-menu'); await expect(mics).toBeVisible(); await page.waitForTimeout(300)
    await askFromAppMenu(app); await expect(dialog).toBeFocused(); await page.waitForTimeout(300); expect(await mics.evaluate(e => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })).toBe(false)
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(settings).toBeVisible(); await page.keyboard.press('Escape'); await expect(mics).toHaveCount(0)
    expect(saved()).toMatchObject({ pandaVisibility: 'soft' }); expect(saved().recordingSounds).toBeUndefined(); expect(saved().showInDock).toBeUndefined()
    // ⌘K over Settings is no different
    await page.keyboard.press('Escape'); await expect(settings).toHaveCount(0); await page.evaluate(() => window.panda.nav.go('/settings')); await expect(page.getByTestId('login-toggle')).toBeVisible(); await page.keyboard.press('ControlOrMeta+k'); await expect(page.getByTestId('search')).toBeVisible(); await page.waitForTimeout(200)
    await clickAt('login-toggle'); await expect(page.getByTestId('search')).toHaveCount(0); expect(saved().openAtLogin).toBe(true)
  } finally { await app.close() }
})

test('closed after its opener went with the state, the dialog leaves the keyboard on the card', async () => {
  const { app, page } = await launch('darwin', 'en-US')
  try {
    const found = { next: '9.0.0', size: 187e6 }, dialog = page.getByTestId('update-dialog')
    await fake(app, 'update', { ...found, state: 'available' }); await page.getByTestId('panda-update-download').focus()
    await askFromAppMenu(app); await expect(dialog).toBeFocused()
    await fake(app, 'update', { ...found, state: 'downloading', progress: .4 }); await expect(page.getByTestId('panda-update-download')).toHaveCount(0)
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(page.getByTestId('panda-update')).toBeFocused()
    // with the card gone as well, on the panda
    await page.getByTestId('panda-update-cancel').focus(); await askFromAppMenu(app); await expect(dialog).toBeFocused(); await fake(app, 'update', { state: 'latest' }); await expect(page.getByTestId('panda-update')).toHaveCount(0)
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(page.getByTestId('corner-menu-button')).toBeFocused()
  } finally { await app.close() }
})

test('in a contrast theme a switch that is on looks different from one that is off, and so do the page that is open, what is downloaded and what was found', async () => {
  const { app, page } = await launch('win32', 'en-US', { showNextMeeting: false })
  try {
    await page.emulateMedia({ forcedColors: 'active' }); await fake(app, 'update', { state: 'downloading', next: '9.0.0', size: 187e6, progress: .4 })
    const colour = (selector: string) => page.locator(selector).evaluate(e => getComputedStyle(e).backgroundColor)
    expect(await colour('.panda-update-bar')).not.toBe(await colour('.panda-update-bar>span'))
    await page.evaluate(() => window.panda.nav.go('/settings/visibility')); await expect(page.getByTestId('settings-next-meeting')).toHaveAttribute('aria-checked', 'false'); await page.waitForTimeout(300)
    const off = '[data-testid=settings-next-meeting]', on = '[data-testid=panda-capture-toggle]', knob = '>.settings-toggle-knob'
    expect(await colour(off)).not.toBe(await colour(on)); for (const id of [off, on]) expect(await colour(id), id).not.toBe(await colour(id + knob))
    expect(await colour('[data-testid=settings-nav-visibility]')).not.toBe(await colour('[data-testid=settings-nav-general]'))
    // picked with the mouse there is no ring: the row has an edge
    await page.getByTestId('settings-filter').fill('screenshot'); await page.locator('.settings-nav-result').first().click()
    expect(await page.locator('[data-found]').evaluate(e => { const s = getComputedStyle(e, '::after'); return [s.borderTopWidth, s.borderTopStyle, Number(s.opacity) > .5, s.borderTopColor !== getComputedStyle(document.body).backgroundColor] })).toEqual(['2px', 'solid', true, true])
  } finally { await app.close() }
})

for (const [language, own, meetings] of [['en-US', { hide: 'settings-visibility', dock: 'settings-visibility', sounds: 'settings-visibility', version: 'about', 'budget update': 'all-meetings', 'check for updates now': 'check-updates', 'where is the icon': 'settings-visibility' }, ['screen', 'others', 'release', 'new', 'share', 'check']],
  ['ru-RU', { 'скрыть': 'settings-visibility', 'значок': 'settings-visibility', 'звук': 'settings-visibility', 'на снимках': 'settings-visibility', 'версия': 'about', 'обновление договора': 'all-meetings', 'обновить сейчас': 'check-updates' }, ['звонок', 'созвон', 'люди', 'другие', 'релиз']]] as const) {
  test(`⌘K looks for meetings first, and knows Panda’s own places by their names (${language})`, async () => {
    // with the preview's library, whose meetings have some of these words
    const { app, page } = await launch('darwin', language, {}, { PANDA_PREVIEW_EMPTY: '' })
    try {
      const first = async (typed: string) => {
        await page.keyboard.press('ControlOrMeta+k'); await page.getByTestId('search-input').fill(typed); await expect(page.locator('#search-results')).toHaveAttribute('aria-busy', 'false'); await page.waitForTimeout(250)
        const id = await page.locator('[data-testid=search] [role=option][aria-selected=true]').getAttribute('data-testid')
        await page.keyboard.press('Escape'); await expect(page.getByTestId('search')).toHaveCount(0); return id ?? ''
      }
      for (const [typed, id] of Object.entries(own)) expect(await first(typed), typed).toBe(`command-${id}`)
      for (const typed of meetings) expect(await first(typed), typed).not.toMatch(/^command-(settings-|check-updates|auto-updates|about|shortcuts)/)
    } finally { await app.close() }
  })
}
