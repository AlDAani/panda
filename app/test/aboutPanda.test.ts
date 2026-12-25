import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it } from 'vitest'
import { AboutPanda } from '../src/renderer/src/components/AboutPanda'
import { setLanguage } from '../src/shared/i18n'

afterEach(() => { setLanguage('en') })

it.each(['en', 'ru'])('says which Panda it is and leads to its source and releases, and nowhere else (%s)', locale => {
  setLanguage(locale)
  const html = renderToStaticMarkup(createElement(AboutPanda))
  expect(html).toMatch(/<h2 id="about-app"[^>]*>[^<]*Panda<\/h2>/)
  expect(html).toMatch(/<p data-testid="about-version"[^>]*>Panda[^<]*<\/p>/)
  // found by what people type, in either language
  for (const word of ['version', 'about', 'build', 'версия', 'о программе']) expect(html.match(/about-version"[^>]*data-settings-keywords="([^"]*)"/)![1]).toContain(word)
  expect([...html.matchAll(/<a [^>]*href="([^"]*)" target="_blank" rel="noopener noreferrer">/g)].map(m => m[1]))
    .toEqual(['https://github.com/AlDAani/panda/releases', 'https://github.com/AlDAani/panda'])
  expect(html).not.toMatch(/<button|aria-haspopup|yogurt|frigade/i)
})
