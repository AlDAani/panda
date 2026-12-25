import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import settings from '../electron.vite.config'

const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8')

// Meeting text is on these pages: whatever code gets into a window, it has nowhere to send it. What does go out goes
// through the main process, which knows whether the person agreed.
it('the windows may connect only to the app itself', () => {
  // the page as a build makes it: nothing puts the policy in while developing, and a build has to
  const { plugins } = (settings as { renderer: { plugins: unknown[] } }).renderer
  const plugin = (plugins.flat() as { name: string; apply: string; transformIndexHtml(html: string): string }[]).find(p => p.name.endsWith('-csp'))!
  expect(plugin.apply).toBe('build')
  const page = plugin.transformIndexHtml(read('src/renderer/index.html'))
  const policy = page.match(/<head>\s*<meta http-equiv="Content-Security-Policy" content="([^"]*)" \/>/)?.[1] ?? ''
  const rules = new Map(policy.split(';').map(rule => { const [name, ...from] = rule.trim().split(/\s+/); return [name, from] }))
  expect(rules.get('default-src')).toEqual(["'self'"])
  // the page runs the app's own code and nothing written into it: a line of a transcript is never a script
  expect(rules.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"])
  expect(rules.get('connect-src')).toEqual(["'self'"])
  // and nothing from outside in any other rule: only the app, data in the page and the app's own audio
  for (const from of rules.values()) for (const source of from) expect(["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", 'data:', 'blob:', 'panda-audio:']).toContain(source)
})

it('the bridge between a window and the app sends nothing by itself', () => {
  expect(read('src/preload/index.ts')).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/)
})
