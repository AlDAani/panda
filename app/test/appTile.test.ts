import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AppIcon } from '../src/renderer/src/components/Logo'
import { AccessibilityPanel } from '../src/renderer/src/windows/AccessibilityPanel'
import { PromptCard } from '../src/renderer/src/windows/Prompt'
import type { PromptView } from '../src/shared/types'

// Panda has one icon, on every card and in light and dark alike
const TILE = '<img src="./app-icon.png" alt="" class="size-full"/>'
const renderer = join(__dirname, '../src/renderer')
const cards: PromptView[] = [
  { kind: 'reminder', key: 'event', title: 'Weekly sync', start: 180_000, end: 3_180_000 },
  { kind: 'start', key: 'call', app: null, title: 'Weekly sync' },
  { kind: 'stop', meetingId: 'meeting', title: 'Weekly sync' },
]

it('the tile is a square PNG beside the page, large enough for a sharp card', () => {
  const png = readFileSync(join(renderer, 'public/app-icon.png'))
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect(png.readUInt32BE(16)).toBe(png.readUInt32BE(20))
  expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(128)
})

it('the icon is that tile and nothing else: no second picture for dark', () => {
  expect(renderToStaticMarkup(createElement(AppIcon, { className: 'call-prompt-icon' }))).toBe(`<picture class="call-prompt-icon">${TILE}</picture>`)
})

it.each(cards)('the $kind card draws the tile once and keeps its accents', view => {
  const card = renderToStaticMarkup(createElement(PromptCard, { view, onAction() {} }))
  expect(card).toContain(`<picture class="call-prompt-icon">${TILE}</picture>`)
  expect(card.match(/<img /g)).toHaveLength(1)
  expect(card).not.toContain('<source')
  // neutral accents were for icons in another colour
  expect(card).not.toContain('data-plain')
})

it('the accessibility panel draws the same tile', () => {
  expect(renderToStaticMarkup(createElement(AccessibilityPanel))).toContain(TILE)
})

it('no window asks for the icons there used to be', () => {
  const files = readdirSync(join(renderer, 'src'), { recursive: true, encoding: 'utf8' }).filter(name => /\.(tsx?|css)$/.test(name))
  expect(files.length).toBeGreaterThan(100)
  expect(files.filter(name => /prompt-icon-dark|app-icons\/|assets\/app-icons/.test(readFileSync(join(renderer, 'src', name), 'utf8')))).toEqual([])
})
