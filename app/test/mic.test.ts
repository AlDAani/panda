import { expect, it, vi } from 'vitest'
import { noteMic, voiceMessage, whenCall } from '../src/main/mic'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, nativeTheme: {}, screen: {}, BrowserWindow: class {} }))
const telegram = { micApps: [{ bundleId: 'ru.keepcoder.Telegram', name: 'Telegram' }] }, zoom = { micApps: [{ bundleId: 'us.zoom.xos', name: 'zoom.us' }] }
const look = (r: typeof zoom, from: number, seconds: number) => { for (let s = 0; s <= seconds; s += 2) noteMic(r, from + s * 1000) }

it('tells a voice message from a call', () => {
  look(telegram, 0, 20); expect(voiceMessage()).toBe(true)
  look(telegram, 1_000_000, 70); expect(voiceMessage()).toBe(false)
  look(telegram, 2_000_000, 10); expect(voiceMessage()).toBe(true)
  look(zoom, 3_000_000, 2); expect(voiceMessage()).toBe(false)
  expect(noteMic({ micApps: [] })).toBe(false)
})
it('a voice message right after a call does not bring the app back', () => {
  look(zoom, 4_000_000, 600); look(telegram, 4_660_000, 10)
  expect(voiceMessage(4_670_000)).toBe(false); expect(voiceMessage(4_670_000 + 5 * 60_000)).toBe(true)
})
it('a messenger is told of once its hold has become a call, a later one included', () => {
  const said: string[] = []
  look(zoom, 6_000_000, 2); whenCall('Zoom', () => said.push('zoom')); expect(said).toEqual(['zoom'])
  look(telegram, 7_000_000, 10); whenCall('Telegram', () => said.push('call')); look(telegram, 7_012_000, 10); expect(said).toEqual(['zoom'])
  // they call back 80 s later
  look(telegram, 7_100_000, 50); expect(said).toEqual(['zoom']); look(telegram, 7_152_000, 20); expect(said).toEqual(['zoom', 'call'])
  look(telegram, 8_000_000, 10); whenCall('Telegram', () => said.push('voice')); look(telegram, 9_000_000, 80); expect(said).toEqual(['zoom', 'call'])
})
