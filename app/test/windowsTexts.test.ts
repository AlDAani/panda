import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { autoStopText, callStartsText, keysText, modeInfo, modeLabel, modeNames, modeText, nextText } from '../src/shared/visibilityText'
import { inOne, updateView } from '../src/renderer/src/updateState'
import { errorText as uploadError, inspectError } from '../src/renderer/src/components/UploadLanguage'
import { setLanguage } from '../src/shared/i18n'
import type { Mode } from '../src/shared/visibility'

const on = (os: string) => vi.stubGlobal('window', { panda: { os, platform: os } })
beforeEach(() => on('win32'))
afterEach(() => { setLanguage('en'); vi.unstubAllGlobals() })
const MAC = /macOS|\bMac\b|\bDock\b|menu bar|System Settings|Applications|Finder|Spotlight|[⌘⌥⌃]|строк[аеу] меню/i
const modes: Mode[] = ['stealth', 'soft', 'off']
const updateError = (error: 'offline' | 'download' | 'damaged' | 'signer' | 'space', room?: number) => inOne(updateView({ version: '1.1.0', able: true, on: true, state: 'error', error, room }))
const both = { open: 'Control+Alt+F11', record: 'Control+Alt+F10' }
const all = () => [...modes.flatMap((m) => [modeNames()[m], modeLabel(m), modeText(m, 'win32'), callStartsText(m), autoStopText(m)]), modeInfo('win32'), keysText('win32', both), keysText('win32', {}), nextText('win32'), nextText('win32', both.open),
  ...(['offline', 'download', 'damaged', 'signer', 'space'] as const).map((e) => updateError(e)), ...(['busy', 'format', 'read', 'silent'] as const).map(uploadError)]

it.each(['en', 'ru'])('no text of the app’s own speaks of a Mac on Windows (%s)', (language) => {
  setLanguage(language)
  for (const text of all()) expect(text).not.toMatch(MAC)
  expect(modeText('stealth', 'win32')).toMatch(language === 'ru' ? /панели задач/ : /taskbar/)
})
it('a Mac keeps its words', () => {
  on('darwin')
  expect(modeText('stealth', 'darwin')).toBe('Never in the Dock. The window hides every time, and so does the menu bar icon. Sounds replace pop-ups.')
  expect(modeInfo('darwin')).toContain('macOS shows its own microphone indicator in every mode.')
  expect(keysText('darwin', { open: 'Control+Alt+P', record: 'Control+Alt+R' })).toBe('⌃⌥P opens Panda, ⌃⌥R starts and stops a recording.')
  expect(keysText('darwin', { open: 'Control+Alt+P' })).toBe("A shortcut doesn’t work, so the menu bar icon stays during calls.")
  expect(uploadError('format')).toBe('This audio format is not supported.'); expect(updateError('space')).toBe('Not enough room on the disk. 1.5 GB is needed.')
})
it('the first run says what happens next, with the keys that bring Panda back where they work, and none on Linux, where there are none', () => {
  expect(nextText('darwin', 'Control+Alt+P')).toBe('When a call starts, Panda offers to record it. Its window hides during calls, and ⌃⌥P brings it back. You can change this in Settings, Visibility.')
  expect(nextText('darwin')).toBe('When a call starts, Panda offers to record it. Its window hides during calls. You can change this in Settings, Visibility.')
  expect(nextText('win32', 'Control+Alt+F11')).toBe('When a call starts, Panda offers to record it. Its window goes out of the way during calls, and Ctrl+Alt+F11 brings it back. You can change this in Settings, Visibility. The icon is by the clock, maybe under the arrow.')
  setLanguage('ru'); expect(nextText('darwin', 'Control+Alt+P')).toBe('Когда начнётся звонок, Panda предложит его записать. На время звонка окно скрывается, вернуть его можно клавишами ⌃⌥P. Изменить это можно в настройках, в разделе «Видимость».')
  expect(nextText('win32')).toBe('Когда начнётся звонок, Panda предложит его записать. На время звонка окно убирается. Изменить это можно в настройках, в разделе «Видимость». Значок у часов, возможно, под стрелкой.'); setLanguage('en')
  expect(nextText('linux')).toBe('When your next call starts, Panda offers to record it.')
})
it('an update says how much room it needs', () => {
  expect(updateError('space', 1_940_000_001)).toBe('Not enough room on the disk. 2 GB is needed.')
  setLanguage('ru'); expect(updateError('space', 1_910_000_000)).toBe('Не хватает места на диске. Нужно 2 ГБ.'); expect(updateError('space', 1_810_000_000)).toContain('1,9 ГБ')
})
it('a file the window can’t read says why on Windows; on a Mac its own reader has said it before', () => {
  const errors = ['Error: Audio silent error', 'Error: Audio format error', 'Error: Audio read error'].map((e) => new Error(e))
  expect(errors.map(inspectError)).toEqual(['silent', 'format', 'read'])
  expect(uploadError('silent')).toBe('This file has no sound.'); expect(uploadError('format')).toContain('Save it as MP3 or WAV')
  on('darwin'); expect(errors.map(inspectError)).toEqual(['read', 'read', 'read'])
})
