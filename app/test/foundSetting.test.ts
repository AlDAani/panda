import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FOUND_MS, showSetting } from '../src/renderer/src/foundSetting'

/** as much of a page as this needs: each element knows what it matches, and which row it is in */
const marked = new Set<object>()
type Made = { tabIndex: number; focus: ReturnType<typeof vi.fn>; scrollIntoView: ReturnType<typeof vi.fn> }
const make = (is: string[] = [], more: object = {}): Made & HTMLElement => {
  const e = { dataset: {}, tabIndex: 0, focus: vi.fn(), scrollIntoView: vi.fn(), addEventListener() {}, removeEventListener() {},
    matches: (selector: string) => selector.split(',').some(part => is.includes(part.trim())), closest: () => null,
    setAttribute: () => { marked.add(e) }, removeAttribute: () => { marked.delete(e) }, ...more }
  return e as never
}
beforeEach(() => {
  marked.clear(); vi.useFakeTimers(); vi.stubGlobal('HTMLLabelElement', class {}); vi.stubGlobal('window', { addEventListener() {} })
  vi.stubGlobal('document', { getElementById: () => null, querySelectorAll: () => [...marked] })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
const named = (control: object, row = make()) => {
  vi.stubGlobal('document', { getElementById: () => control, querySelectorAll: () => [...marked] })
  return { row, name: make([], { dataset: { settingsControl: 'it' }, closest: () => row }) }
}

it('a list that is off for now takes no focus: its name does', () => {
  const off = make(['select'], { disabled: true }), { name } = named(off)
  showSetting(name); expect(off.focus).not.toHaveBeenCalled(); expect(name.focus).toHaveBeenCalledOnce(); expect(name.tabIndex).toBe(-1)
  const on = make(['select'], { disabled: false }), other = named(on).name
  showSetting(other); expect(on.focus).toHaveBeenCalledOnce(); expect(other.focus).not.toHaveBeenCalled()
})
it('a line with nothing to change leads to what decides it, and both stand out', () => {
  const heading = make(), row = make(), name = make([], { dataset: { settingsDecided: 'mode' }, closest: () => row })
  vi.stubGlobal('document', { getElementById: (id: string) => (id === 'mode' ? heading : null), querySelectorAll: () => [...marked] })
  showSetting(name); expect(heading.focus).toHaveBeenCalledOnce(); expect(name.focus).not.toHaveBeenCalled(); expect(heading.scrollIntoView).toHaveBeenCalledOnce()
  expect([...marked]).toEqual([heading, row]); vi.advanceTimersByTime(FOUND_MS); expect([...marked]).toEqual([])
})
it('what was found second keeps its mark for the whole time, and is the only one with it', () => {
  const first = named(make(['select'])); showSetting(first.name); expect([...marked]).toEqual([first.row])
  vi.advanceTimersByTime(1000)
  const second = named(make(['select'])); showSetting(second.name); expect([...marked]).toEqual([second.row])
  vi.advanceTimersByTime(FOUND_MS - 100); expect([...marked]).toEqual([second.row])
  vi.advanceTimersByTime(200); expect([...marked]).toEqual([])
  // the same one again, too
  showSetting(second.name); vi.advanceTimersByTime(1000); showSetting(second.name); vi.advanceTimersByTime(FOUND_MS - 100); expect([...marked]).toEqual([second.row])
})
