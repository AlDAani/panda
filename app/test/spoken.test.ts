import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (...args: any[]) => any>())
vi.mock('electron', () => ({ app: { getPreferredSystemLanguages: () => ['en-US'] }, ipcMain: { handle: (name: string, fn: (...args: any[]) => any) => handlers.set(name, fn) }, BrowserWindow: {}, nativeTheme: {} }))
import { hookPreferences } from '../src/main/preferences'
import { WHISPER_LANGUAGES, pickableLanguages, spokenLanguageName, spokenOf, whisperLanguage, type Spoken } from '../src/shared/spoken'
import { loadSettings, spokenSetting, updateSettings } from '../src/main/settings'

describe('the spoken language setting', () => {
  it('is Multi-language unless one language was picked', () => {
    expect(spokenOf(undefined)).toBe('multi')
    expect(spokenOf('en')).toBe('en')
    expect(spokenOf('multi')).toBe('multi')
    expect(spokenOf('klingon')).toBe('multi')
    expect(spokenSetting({})).toBe('multi')
    expect(spokenSetting({ spoken: 'en' })).toBe('en')
    expect(spokenSetting({ spoken: 'multi' })).toBe('multi')
  })
  it('can be one other language whisper knows', () => {
    expect(spokenOf('es')).toBe('es')
    expect(spokenOf('haw')).toBe('haw')
    expect(spokenOf('es-ES')).toBe('multi')
    expect(spokenSetting({ spoken: 'es' })).toBe('es')
    expect(WHISPER_LANGUAGES).toBe(99)
  })
  it('names the languages in the interface\'s language, its own first and the rest sorted, English left to English only', () => {
    expect(spokenLanguageName('es', 'es')).toBe('Español')
    expect(spokenLanguageName('de', 'es')).toBe('Alemán')
    expect(spokenLanguageName('es', 'en')).toBe('Spanish')
    const list = pickableLanguages('es')
    expect(list).toHaveLength(98)
    expect(list.map((l) => l.code)).not.toContain('en')
    expect(list[0]).toEqual({ code: 'es', name: 'Español' })
    const rest = list.slice(1).map((l) => l.name)
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, 'es')))
    // an English interface has no language of its own to put first; Norwegian and Filipino go by whisper's codes
    expect(pickableLanguages('en')[0].name).toBe('Afrikaans')
    expect(pickableLanguages('nb')[0].code).toBe('no')
    expect(pickableLanguages('fil')[0].code).toBe('tl')
    expect(pickableLanguages('pt-BR')[0].code).toBe('pt')
  })
  it('a value kept is one whisper knows, so nothing else reaches the transcriber', () => {
    const known: Spoken[] = ['en', 'multi', 'es', 'haw']
    // @ts-expect-error not a language whisper knows
    const unknown: Spoken = 'klingon'
    expect(known.map(spokenOf)).toEqual(known)
    expect(spokenOf(unknown)).toBe('multi')
  })
  it('Multi-language is the default, so a language picked in Settings is written down, English too, and stays', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'panda-spoken-')), 'settings.json'), onSpoken = vi.fn()
    hookPreferences({ file, permissions: {} as Parameters<typeof hookPreferences>[0]['permissions'], ask: false, setLogin() {}, loginOn: () => false, macName: () => '', relaunch: () => false, setTrayVisible() {}, setDockVisible() {}, setShowNextMeeting() {}, onSpoken })
    const pick = (v: unknown) => handlers.get('settings:spoken')!(null, v), shown = () => handlers.get('settings:get')!().spoken
    updateSettings(file, { theme: 'dark' })
    expect(shown()).toBe('multi')
    for (const language of ['en', 'es', 'multi'] as const) {
      pick(language)
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ theme: 'dark', spoken: language })
      expect(shown()).toBe(language)
    }
    pick('en')
    for (const unknown of ['klingon', 'es-ES', '', null, undefined, 1]) pick(unknown)
    expect(loadSettings(file).spoken).toBe('en')
    expect(onSpoken.mock.calls).toEqual([['en'], ['es'], ['multi'], ['en']])
  })
  it('whisper is told English for English only, and left to detect for Multi-language', () => {
    expect(whisperLanguage('en')).toBe('en')
    expect(whisperLanguage('multi')).toBeUndefined()
    expect(whisperLanguage('es')).toBe('es')
  })
})
