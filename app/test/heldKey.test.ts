import { afterEach, expect, it, vi } from 'vitest'
import { focusFromHeldKey } from '../src/renderer/src/heldKey'

afterEach(() => { vi.unstubAllGlobals() })
/** a key pressed on the control: whether it still does what it does there */
const press = (control: EventTarget, key: string, repeat: boolean) => control.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, repeat }))

it('Enter that is still held presses nothing where the focus came to, until it was let go', () => {
  const page = new EventTarget(); vi.stubGlobal('window', page)
  const control = Object.assign(new EventTarget(), { focus: vi.fn() })
  focusFromHeldKey(control as never); expect(control.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
  expect(press(control, 'Enter', true)).toBe(false); expect(press(control, 'Enter', true)).toBe(false)
  // another key held there, and a press of its own, are meant
  expect(press(control, 'ArrowDown', true)).toBe(true); expect(press(control, 'Enter', false)).toBe(true)
  page.dispatchEvent(new Event('keyup')); expect(press(control, 'Enter', true)).toBe(true)
  focusFromHeldKey(undefined)
})
