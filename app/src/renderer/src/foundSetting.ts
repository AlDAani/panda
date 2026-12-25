import { ignoreHeldEnter } from './heldKey'

/** How long the row that a search led to stands out: long enough to find it on a page that did not even scroll */
export const FOUND_MS = 2600
let fading: ReturnType<typeof setTimeout> | undefined
/** Marks what was found, and nothing else, for a moment. The focus alone shows nothing: typing and Enter do not count as moving by keyboard. */
function mark(...rows: HTMLElement[]) {
  clearTimeout(fading)
  for (const old of document.querySelectorAll('[data-found]')) old.removeAttribute('data-found')
  for (const row of rows) row.setAttribute('data-found', '')
  fading = setTimeout(() => { for (const row of rows) row.removeAttribute('data-found') }, FOUND_MS)
}

/** Brings a setting into view, marks it and puts the keyboard there. asked: its name; byKey: it was picked with Enter, which may still be held */
export function showSetting(asked: HTMLElement, byKey = false) {
  const rowOf = (name: HTMLElement) => name.closest<HTMLElement>('.settings-row, [data-found-row]') ?? name
  // a line with an answer and nothing to change leads to what decides it, and both are marked
  const target = (asked.dataset.settingsDecided && document.getElementById(asked.dataset.settingsDecided)) || asked, row = rowOf(target)
  const found = target.dataset.settingsControl ? document.getElementById(target.dataset.settingsControl) ?? target
    : target instanceof HTMLLabelElement && target.control instanceof HTMLElement ? target.control : target
  // A disabled one takes no focus: its name does, beside the reason. So does the name of what one more key would change:
  // Enter a switch, an arrow key a choice of several
  const control = ('disabled' in found && found.disabled) || found.matches('[role=switch], fieldset') ? target : found
  if (!control.matches('input, select, button, a[href], [tabindex]')) control.tabIndex = -1
  control.focus({ preventScroll: true })
  if (byKey) ignoreHeldEnter(control)
  row.scrollIntoView({ block: 'center', behavior: 'instant' })
  mark(...new Set([row, rowOf(asked)]))
}
