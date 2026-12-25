import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
// @ts-expect-error plain JS script
import { i18nKeys } from '../scripts/i18n-keys.mjs'
import { LOCALES, setLanguage, t } from '../src/shared/i18n'
import { say } from '../src/shared/say'
import { inOne } from '../src/renderer/src/updateState'

const src = join(__dirname, '../src')
const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f))
/** what stands between the brackets of every say(…), sayOn(…) and osSay(…): the texts Panda has in English and Russian only */
function* said(text: string) {
  for (const m of text.matchAll(/\b(?:say|sayOn|osSay)\(/g)) {
    let depth = 1, end = m.index + m[0].length, quote = ''
    for (; depth && end < text.length; end++) {
      const c = text[end]
      if (quote) { if (c === '\\') end++; else if (c === quote) quote = '' } else if ('\'"`'.includes(c)) quote = c
      else if (c === '(') depth++; else if (c === ')') depth--
    }
    yield text.slice(m.index, end)
  }
}
it('has one kind of apostrophe in its own texts, the typographic one of all the others', () => {
  const calls = files.flatMap(f => [...said(readFileSync(join(src, f), 'utf8'))].map(call => ({ f, call })))
  expect(calls.length).toBeGreaterThan(150)
  // t() has keys of its own, which are not what is shown
  const straight = calls.filter(({ call }) => /\p{L}\\?'\p{L}/u.test(call.replace(/\bt\((?:"[^"]*"|'[^']*')/g, '')))
  expect(straight.map(({ f, call }) => `${f}: ${call.slice(0, 90)}`)).toEqual([])
})
it('and so has everything else in English: the keys keep the straight one, and what is shown does not', () => {
  const shown = (i18nKeys() as string[]).flatMap(key => ['one', 'other'].map((_, count) => t(key, { count: count + 1 })))
  expect(shown.length).toBeGreaterThan(1000); expect(shown.filter(text => /\p{L}'\p{L}|\p{L}'\s/u.test(text))).toEqual([])
  expect(t("Couldn't save your changes")).toBe('Couldn’t save your changes'); expect(t("When off, new meetings' audio is deleted once the summary is saved.")).toContain('meetings’ audio')
  // a name is spelled as its owner spells it, and marks around one are no apostrophes
  expect(t("Search all meetings for '{query}'", { query: "O'Brien" })).toBe("Search all meetings for 'O'Brien'")
  setLanguage('fr'); expect(t("Couldn't save your changes")).toBe(JSON.parse(readFileSync(join(src, 'shared/locales/fr.json'), 'utf8'))["Couldn't save your changes"]); setLanguage('en')
})
it('keeps an English sentence whole in a language written right to left, also several in a row', () => {
  const text = () => say('⌃⌥P opens Panda.', '⌃⌥P открывает Panda.')
  expect(text()).toBe('⌃⌥P opens Panda.'); setLanguage('ru'); expect(text()).toBe('⌃⌥P открывает Panda.'); setLanguage('de'); expect(text()).toBe('⌃⌥P opens Panda.')
  for (const { id, rtl } of LOCALES.filter(l => l.rtl)) { setLanguage(id); expect(rtl).toBe(true); expect(text(), id).toBe('\u200e⌃⌥P opens Panda.\u200e'); expect(inOne({ title: say('Checking…', ''), text: text() })).toBe(`\u200eChecking…\u200e ${text()}`) }
  setLanguage('en')
})
