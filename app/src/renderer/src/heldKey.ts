/**
 * Focus that moves while Enter may still be down: the key goes on repeating, and each repeat would press the control the
 * focus came to. Held on Close, it would restart Panda for its update, or start a download. Nothing is pressed until the key was let go.
 */
export function ignoreHeldEnter(control: HTMLElement) {
  const held = (e: KeyboardEvent) => { if (e.repeat && e.key === 'Enter') e.preventDefault() }
  control.addEventListener('keydown', held)
  window.addEventListener('keyup', () => control.removeEventListener('keydown', held), { once: true })
}
export function focusFromHeldKey(control: HTMLElement | undefined, options: FocusOptions = { preventScroll: true }) {
  if (!control) return
  ignoreHeldEnter(control)
  control.focus(options)
}
