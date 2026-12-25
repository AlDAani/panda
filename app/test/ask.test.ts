import { expect, it, vi } from 'vitest'
// @ts-expect-error a script without types
import { ask, fetched } from '../scripts/ask.mjs'

it('asks again when the line breaks, and gives up in the end with the reason', async () => {
  const get = vi.fn().mockRejectedValueOnce(new Error('other side closed')).mockResolvedValue('answer')
  expect(await ask('https://example.test', { method: 'HEAD' }, { get, pause: 0 })).toBe('answer')
  expect(get.mock.calls).toEqual([['https://example.test', { method: 'HEAD' }], ['https://example.test', { method: 'HEAD' }]])
  const never = vi.fn().mockRejectedValue(new Error('other side closed'))
  await expect(ask('https://example.test', undefined, { get: never, tries: 3, pause: 0 })).rejects.toThrow('other side closed'); expect(never).toHaveBeenCalledTimes(3)
})

it('a file for the build: a busy server and a broken line are asked again, and what never comes is said', async () => {
  const get = vi.fn().mockResolvedValueOnce(new Response('', { status: 503 })).mockRejectedValueOnce(new Error('broken')).mockResolvedValue(new Response('words'))
  expect((await fetched('https://example.test', { get, pause: 0 })).toString()).toBe('words'); expect(get).toHaveBeenCalledTimes(3)
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await fetched('https://example.test', { get: async () => new Response('', { status: 429 }), tries: 2, pause: 0 })).toBeUndefined()
  expect(said).toHaveBeenCalledWith('https://example.test: HTTP 429, asked 2 times'); said.mockRestore()
})
