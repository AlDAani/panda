import { expect, it, vi } from 'vitest'
import { createLanguageCheck, respellable } from '../src/main/languages'
import { russianDates } from '../src/main/library/russianDates'
import { spokenOf } from '../src/shared/spoken'
import { respell } from '../src/main/vocab'
import { includesRecordingCredit } from '../src/main/settings'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, nativeTheme: {}, screen: {}, BrowserWindow: class {} }))

it('Auto is the default, and English stays a choice', () => {
  expect(spokenOf(undefined)).toBe('multi'); expect(spokenOf('en')).toBe('en'); expect(spokenOf('ru')).toBe('ru')
})
it('the credit is only there when asked for', () => {
  expect(includesRecordingCredit({} as never)).toBe(false); expect(includesRecordingCredit({ includeRecordingCredit: true } as never)).toBe(true)
})
it('Russian terms do not respell a transcript', () => {
  expect(respellable('Иванова')).toBe(false); expect(respellable('Sprintful')).toBe(true); expect(respellable('Café 2')).toBe(true)
  const words = { title: 'Созвон с Мария Иванова', names: ['Мария Иванова', 'Пётр Петров'], companies: [], jargon: ['Иванова', 'Zentrik'] }
  expect(respell('мы говорили с Иваном Петровым', words)).toBe('мы говорили с Иваном Петровым')
  expect(respell('we moved it to zentric', words)).toBe('we moved it to Zentrik')
})
it('hears that a track left its language', async () => {
  const long = new Float32Array(16_000 * 6), short = new Float32Array(16_000 * 3)
  const hear = (language: string, prob: number, text = 'давайте начнём сегодня встречу с новостей') => async () => ({ language, prob, text })
  let left = createLanguageCheck()
  expect(await left('me', long, 'en', hear('ru', 0.99))).toBe(true)
  // less sure: only the second in a row
  expect(await left('me', short, 'en', hear('ru', 0.9))).toBe(false)
  expect(await left('them', short, 'en', hear('ru', 0.9))).toBe(false)
  expect(await left('me', short, 'en', hear('en', 0.99))).toBe(false)
  expect(await left('me', short, 'en', hear('ru', 0.9))).toBe(false)
  expect(await left('me', short, 'en', hear('ru', 0.9))).toBe(true)
  expect(await left('me', long, 'en', hear('ru', 0.5))).toBe(false)
  expect(await left('me', new Float32Array(16_000), 'en', hear('ru', 0.99))).toBe(false)
  expect(await left('me', long, 'en', hear('ja', 0.99, '今日は会議を始めましょう'))).toBe(true)
  left = createLanguageCheck()
  expect(await left('me', long, 'en', async () => { throw new Error('x') })).toBe(false)
  expect(await left('me', long, 'en', hear('ru', 0.99))).toBe(false)
})
it('knows Russian dates', () => {
  const now = new Date(2026, 11, 23, 14).getTime() // a Wednesday
  const day = (y: number, m: number, d: number) => new Date(y, m, d).getTime()
  const find = (q: string) => { for (const r of russianDates) { const m = q.match(r.re); if (m) return r.range(m, now) } }
  expect(find('что решили вчера?')).toEqual([day(2026, 11, 22), day(2026, 11, 23)])
  expect(find('Что было на прошлой неделе')).toEqual([day(2026, 11, 14), day(2026, 11, 21)])
  expect(find('на этой неделе')).toEqual([day(2026, 11, 21), day(2026, 11, 28)])
  expect(find('встреча 5 декабря')).toEqual([day(2026, 11, 5), day(2026, 11, 6)])
  expect(find('что обсуждали в мае')).toEqual([day(2026, 4, 1), day(2026, 5, 1)])
  expect(find('в прошлом месяце')).toEqual([day(2026, 10, 1), day(2026, 11, 1)])
  expect(find('в понедельник')).toEqual([day(2026, 11, 21), day(2026, 11, 22)])
  expect(find('в прошлую среду')).toEqual([day(2026, 11, 16), day(2026, 11, 17)])
  expect(find('за последние 7 дней')?.[1]).toBe(now)
  expect(find('с Мариной из маркетинга')).toBeUndefined()
  expect(find('за март и мартовский отчёт')).toEqual([day(2026, 2, 1), day(2026, 3, 1)])
})
