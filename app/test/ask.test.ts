import { expect, it, vi } from 'vitest'
// @ts-expect-error a script without types
import { ask } from '../scripts/ask.mjs'

it('asks again when the line breaks, and gives up in the end with the reason', async () => {
  const get = vi.fn().mockRejectedValueOnce(new Error('other side closed')).mockResolvedValue('answer')
  expect(await ask('https://example.test', { method: 'HEAD' }, { get, pause: 0 })).toBe('answer')
  expect(get.mock.calls).toEqual([['https://example.test', { method: 'HEAD' }], ['https://example.test', { method: 'HEAD' }]])
  const never = vi.fn().mockRejectedValue(new Error('other side closed'))
  await expect(ask('https://example.test', undefined, { get: never, tries: 3, pause: 0 })).rejects.toThrow('other side closed'); expect(never).toHaveBeenCalledTimes(3)
})
