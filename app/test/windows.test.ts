import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Mocks only: content protection is never switched on for a real window here
const made = vi.hoisted(() => [] as { hidden: boolean; destroyed: boolean; protectionCalls: number }[])
vi.mock('electron', () => ({
  BrowserWindow: class {
    static getAllWindows() { return made }
    hidden = false; destroyed = false; protectionCalls = 0
    constructor() { made.push(this) }
    setContentProtection(on: boolean) { this.protectionCalls++; this.hidden = on }
    isDestroyed() { return this.destroyed }
  },
}))
import { createShareGuard, hiddenWhenSharing, hideWhenSharing, newWindow, setLevel } from '../src/main/windows'
import type { Mode } from '../src/shared/visibility'

let platform = 'darwin'
vi.stubGlobal('process', new Proxy(process, { get: (obj, key) => key === 'platform' ? platform : Reflect.get(obj, key) }))
afterEach(() => { hideWhenSharing(false); setLevel('off', false); made.length = 0; platform = 'darwin' })

const src = join(__dirname, '../src')
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : []
})

it('makes every Panda window through newWindow, so a window added later is hidden from sharing too', () => {
  const makers = files(src).filter(f => /new\s+(?:\w+\.)?(?:BrowserWindow|BaseWindow)\b/.test(readFileSync(f, 'utf8')))
  expect(makers.map(f => relative(src, f).replaceAll('\\', '/'))).toEqual(['main/windows.ts'])
})

it.each(['darwin', 'win32'])('hides current and later windows without a restart on %s', os => {
  platform = os
  setLevel('stealth', true)
  const before = newWindow({}) as unknown as { hidden: boolean }
  expect(before.hidden).toBe(false)
  hideWhenSharing(true)
  expect(hiddenWhenSharing()).toBe(true)
  expect(before.hidden).toBe(true)
  const later = newWindow({}) as unknown as { hidden: boolean; destroyed: boolean }
  expect(later.hidden).toBe(true)
  // a closed window is left alone
  later.destroyed = true
  hideWhenSharing(false)
  expect(hiddenWhenSharing()).toBe(false)
  expect(made.map(w => w.hidden)).toEqual([false, true])
})

it.each<[Mode, boolean]>([['stealth', false], ['soft', false], ['off', true]])('mode %s with capture protection %s: the windows go by that switch, hiding the app goes by the mode', (mode, capture) => {
  setLevel(mode, capture)
  const before = newWindow({}) as unknown as { hidden: boolean }
  hideWhenSharing(true)
  expect(before.hidden).toBe(capture)
  expect((newWindow({}) as unknown as { hidden: boolean }).hidden).toBe(capture)
  expect(hiddenWhenSharing()).toBe(mode !== 'off')
})

it('stays off on Linux, which cannot hide a window from capture', () => {
  platform = 'linux'
  setLevel('stealth', true)
  hideWhenSharing(true)
  expect(hiddenWhenSharing()).toBe(false)
  expect((newWindow({}) as unknown as { hidden: boolean }).hidden).toBe(false)
  expect(made.every(w => w.protectionCalls === 0)).toBe(true)
})

describe('hide when sharing during calls and recordings only', () => {
  // the first reading of a launch is told on its own (below); here it is long past
  beforeEach(() => createShareGuard({ now: () => 0, graceMs: 0 }).call(false))
  const setup = () => {
    let now = 0
    const icon: boolean[] = []
    const guard = createShareGuard({ now: () => now, graceMs: 4_000, changed: on => icon.push(on) })
    const win = newWindow({}) as unknown as { hidden: boolean }
    /** Settings: a mode, whose windows are kept out of captures unless it is off */
    const choose = (mode: Mode) => { setLevel(mode, mode !== 'off'); guard.setting(mode !== 'off') }
    return { guard, win, icon, choose, at: (ms: number) => { now = ms } }
  }

  it('protects windows from the first reading of a call and lets go only after absent readings span the grace', () => {
    const { guard, win, icon, choose, at } = setup()
    choose('stealth')
    // the setting alone: screenshots outside calls show Panda
    expect(win.hidden).toBe(false)
    expect(hiddenWhenSharing()).toBe(false)
    expect(icon).toEqual([])
    // a second reading comes seconds later, and the share may have begun by then
    guard.call(true)
    expect(win.hidden).toBe(true)
    expect(hiddenWhenSharing()).toBe(true)
    at(3_000); guard.call(true)
    expect((newWindow({}) as unknown as { hidden: boolean }).hidden).toBe(true)
    expect(icon).toEqual([true])
    // the call goes on, then a mute or headset change lets go of the mic for a moment: no flicker
    at(5_000); guard.call(false)
    at(8_999); guard.call(false)
    expect(win.hidden).toBe(true)
    at(9_000); guard.call(false)
    expect(win.hidden).toBe(false)
    expect(made.every(w => !w.hidden)).toBe(true)
    // one move out and one back for the whole call
    expect(icon).toEqual([true, false])
  })

  it('a recording alone protects at once and its stop lets go at once, unless a call is still on the mic', () => {
    const { guard, win, icon, choose, at } = setup()
    choose('stealth')
    guard.recording(true)
    expect(win.hidden).toBe(true)
    guard.recording(false)
    expect(win.hidden).toBe(false)
    guard.recording(true); guard.call(true)
    at(1_500); guard.call(true)
    at(2_000); guard.recording(false)
    expect(win.hidden).toBe(true)
    at(5_000); guard.call(false)
    expect(win.hidden).toBe(true)
    at(9_000); guard.call(false)
    expect(win.hidden).toBe(false)
    expect(icon).toEqual([true, false, true, false])
  })

  it('never protects with the setting off, and turning it off mid-call lets go at once', () => {
    const { guard, win, icon, choose } = setup()
    guard.call(true); guard.recording(true)
    expect(win.hidden).toBe(false)
    expect(guard.wanted()).toBe(false)
    choose('stealth')
    expect(win.hidden).toBe(true)
    expect(guard.wanted()).toBe(true)
    choose('off')
    expect(win.hidden).toBe(false)
    expect(icon).toEqual([true, false])
  })

  it('a mode picked in the middle of a call hides at once: the call that was just read counts', () => {
    const { guard, win, icon, choose, at } = setup()
    guard.call(true)
    expect(hiddenWhenSharing()).toBe(false)
    at(3_000); choose('soft')
    expect(hiddenWhenSharing()).toBe(true); expect(win.hidden).toBe(true); expect(icon).toEqual([true])
    // off and on again, before the next look
    choose('off'); expect(hiddenWhenSharing()).toBe(false)
    at(5_000); choose('stealth'); expect(hiddenWhenSharing()).toBe(true)
    // the end of it is noticed as ever
    at(6_000); guard.call(false); at(10_000); guard.call(false)
    expect(win.hidden).toBe(false); expect(icon).toEqual([true, false, true, false])
  })

  it('a call that was read a while ago, when nobody asked, does not count: switched on, it waits for a reading of its own', () => {
    const { guard, win, icon, choose, at } = setup()
    guard.call(true)
    at(11_000); choose('stealth')
    expect(win.hidden).toBe(false)
    expect(icon).toEqual([])
    guard.call(true)
    expect(win.hidden).toBe(true)
    expect(icon).toEqual([true])
  })

  it('one absent reading between two others moves nothing, a delayed one does not end a call, and disabled for a while it is forgotten', () => {
    const { guard, win, icon, choose, at } = setup()
    choose('stealth')
    guard.call(true)
    at(3_000); guard.call(false)
    expect(win.hidden).toBe(true)
    at(6_000); guard.call(true)
    expect(win.hidden).toBe(true)
    // the readings stopped for a while: the first absence starts the grace and is not the end of it
    at(30_000); guard.call(false)
    expect(win.hidden).toBe(true)
    at(33_000); guard.call(true)
    expect(icon).toEqual([true])
    choose('off')
    at(50_000); choose('stealth')
    expect(win.hidden).toBe(false)
    guard.call(false)
    expect(win.hidden).toBe(false)
    expect(icon).toEqual([true, false])
  })

  it('never on Linux, icon included', () => {
    platform = 'linux'
    const { guard, icon, choose } = setup()
    choose('stealth'); guard.call(true); guard.recording(true)
    expect(guard.wanted()).toBe(false)
    expect(hiddenWhenSharing()).toBe(false)
    expect(icon).toEqual([])
  })

  it('tells of the first reading of a launch even when it finds no call, so an icon that waited for it comes back', async () => {
    vi.resetModules()
    const fresh = await import('../src/main/windows')
    const icon: boolean[] = [], guard = fresh.createShareGuard({ now: () => 0, graceMs: 4_000, changed: on => icon.push(on) })
    fresh.setLevel('stealth', true); guard.setting(true)
    expect(fresh.micRead()).toBe(false)
    guard.call(false)
    expect(fresh.micRead()).toBe(true)
    guard.call(false)
    expect(icon).toEqual([false])
  })
})
