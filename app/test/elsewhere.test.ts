import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hookNotices, tellElsewhere, tellShortcutTaken } from '../src/main/discreet'
import { loadSettings, updateSettings } from '../src/main/settings'
import { setLanguage } from '../src/shared/i18n'

vi.mock('electron', () => ({ app: { on() {} }, Notification: class {}, BrowserWindow: { getAllWindows: () => [] }, ipcMain: {}, nativeTheme: {}, screen: {} }))
let profile: string, settings: string
const waiting = () => (existsSync(join(profile, 'panda-notices.json')) ? JSON.parse(readFileSync(join(profile, 'panda-notices.json'), 'utf8')) as Array<{ title: string; body: string; to?: string }> : [])
beforeEach(() => {
  vi.useFakeTimers(); vi.spyOn(console, 'warn').mockImplementation(() => {})
  profile = mkdtempSync(join(tmpdir(), 'panda-elsewhere-')); settings = join(profile, 'settings.json')
  // just started, the app keeps what it has to say until it knows that no call is on
  hookNotices(profile, () => {})
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setLanguage('en'); rmSync(profile, { recursive: true, force: true }) })

/** its files are others each time, as after a 1.0.0 that was only opened */
let looks = 0
const tell = (found: { missing: number; changed: number; state: string }) => tellElsewhere(settings, () => ({ ...found, files: String(++looks) }))

const titled = 'Some of your notes are in an older copy of Panda'
const bring = 'They are safe. To bring them here, quit this Panda, open the older copy, export a backup in Settings, quit it, then import the file here.'

it('notes that an older Panda kept apart: the person is told how to bring them over, once for each time something was written there', () => {
  updateSettings(settings, { theme: 'dark' })
  tellElsewhere(settings, () => undefined)
  expect(waiting()).toEqual([]); expect(loadSettings(settings)).toEqual({ theme: 'dark' })
  tell({ missing: 3, changed: 0, state: 'a' }); tell({ missing: 3, changed: 0, state: 'a' })
  expect(waiting()).toMatchObject([{ title: titled, body: bring }])
  expect(loadSettings(settings).theme).toBe('dark')
  // brought over, and one of them deleted here for good
  tell({ missing: 0, changed: 0, state: 'a' }); tell({ missing: 1, changed: 0, state: 'a' })
  expect(waiting()).toHaveLength(1)
  tell({ missing: 1, changed: 0, state: 'b' })
  expect(waiting()).toHaveLength(2)
})

it('a copy that holds nothing else is no news, and neither is what is changed here after it', () => {
  tell({ missing: 0, changed: 0, state: 'a' }); tell({ missing: 0, changed: 2, state: 'a' })
  expect(waiting()).toEqual([])
})

it('the look is told how the files were at the last one, so that it need not read them again', () => {
  const look = vi.fn((_seen?: string) => ({ missing: 0, changed: 0, state: 'a', files: 'one' }))
  tellElsewhere(settings, look); tellElsewhere(settings, look)
  tellElsewhere(settings, () => ({ missing: 0, changed: 0, state: 'a', files: 'two' })); tellElsewhere(settings, look)
  expect(look.mock.calls).toEqual([[undefined], ['one'], ['two']])
})

// which of the two texts is the newer one is not known: a profile copied while Panda ran has an earlier one there
it('never promises that an import brings changes over, nor says where they were made', () => {
  tell({ missing: 0, changed: 1, state: 'a' }); tell({ missing: 2, changed: 1, state: 'b' })
  expect(waiting().map(n => n.body)).toEqual([
    'All of them are here too. The text in the older copy may be older or newer. An import changes nothing here. To compare, quit this Panda and open the older copy.',
    `${bring} Notes that are in both but differ stay here as they are.`,
  ])
  expect(waiting().map(n => n.title)).toEqual(['Some notes differ in an older copy of Panda', titled])
})

it('says it in Russian where the app is in Russian, and never by the old name', () => {
  setLanguage('ru'); tell({ missing: 1, changed: 1, state: 'a' }); tell({ missing: 0, changed: 1, state: 'b' }); setLanguage('en')
  expect(waiting()[0]).toMatchObject({ title: 'Часть заметок осталась в старой копии Panda', body: expect.stringMatching(/завершите Panda.*«Экспорт копии».*здесь останутся как есть\.$/) })
  expect(waiting()[1]).toMatchObject({ title: 'Часть заметок в старой копии Panda отличается', body: expect.stringContaining('может быть и старее, и новее. Импорт здесь ничего не изменит') })
  expect(JSON.stringify(waiting())).not.toMatch(/yogurt/i)
})

it('a shortcut that is taken is named by the keys the person knows', () => {
  tellShortcutTaken('CommandOrControl+Alt+F10', false, 'win32'); tellShortcutTaken('Control+Alt+F11', true, 'win32'); tellShortcutTaken('Control+Alt+R', false, 'darwin')
  expect(waiting().map((n) => n.body)).toEqual(['Ctrl+Alt+F10 is taken. Click to pick other keys.', 'Ctrl+Alt+F11 is taken. Click to pick other keys.', '⌃⌥R is taken. Click to pick other keys.'])
  expect(waiting().map((n) => n.title)).toEqual(["The recording shortcut doesn’t work", "The shortcut that opens Panda doesn’t work", "The recording shortcut doesn’t work"])
  expect(waiting().map((n) => n.to)).toEqual(Array(3).fill('/settings/general/keyboard-shortcuts'))
})
