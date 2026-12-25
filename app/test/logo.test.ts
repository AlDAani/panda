import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { INK, MARK, TILE } from '../src/shared/logo'
import { DownloadBlob } from '../src/renderer/src/components/DownloadBlob'
import { Logo, Wordmark } from '../src/renderer/src/components/Logo'

afterEach(() => vi.unstubAllGlobals())
const paths = (text: string) => [...text.matchAll(/ d="([^"]+)"/g)].map(m => m[1])

// art.mjs draws the menu bar icons and the app's icon from the same path: a change here is a new logo
it('the mark is the approved panda', () => {
  expect(createHash('sha256').update(MARK).digest('hex')).toBe('6f0a0514d73f6855f9d36a8de727e05b4483af5e6a5385617388731193fc7813')
})

it('draws the panda wherever the app shows its mark, with its name beside it', () => {
  const lockup = renderToStaticMarkup(createElement(Wordmark, { height: 22 }))
  expect(paths(lockup)).toEqual([MARK])
  expect(lockup).toContain('role="img" aria-label="Panda"')
  expect(lockup).toMatch(/<span aria-hidden="true"[^>]*>Panda<\/span>/)
})

it('keeps the small mark in its square, in the colour around it', () => {
  const corner = renderToStaticMarkup(createElement(Logo, { size: 18, className: 'corner-brand' }))
  expect(paths(corner)).toEqual([MARK])
  expect(corner).toContain('width="18" height="18" viewBox="0 0 100 100"')
  expect(corner).toContain('fill="currentColor"')
})

it('the mark stays inside its 100 by 100 canvas', () => {
  // each part starts with a move to its own absolute point
  const starts = [...MARK.matchAll(/M([\d.]+) ([\d.]+)/g)].flatMap(m => [Number(m[1]), Number(m[2])])
  expect(starts.length).toBeGreaterThan(4)
  for (const n of starts) { expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(100) }
})

it("the download takes shape in the app icon's colours, the ones art.mjs draws it with", () => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
  const blob = renderToStaticMarkup(createElement(DownloadBlob, { fraction: .5 }))
  for (const colour of TILE) expect(blob).toContain(`stop-color="${colour}"`)
  expect(blob).toMatch(new RegExp(`fill="${INK}"[^>]*><path d="${MARK.slice(0, 20)}`))
  const art = readFileSync(join(import.meta.dirname, '../scripts/art.mjs'), 'utf8')
  for (const colour of [...TILE, INK]) expect(art).toContain(colour)
})
