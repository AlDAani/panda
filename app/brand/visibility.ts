/**
 * How much of the app is seen. Plain rules with nothing of Electron in them, so settings.ts and the tests can read them.
 * stealth: nobody sees that the app is there. soft: it is there, what it shows is not. off: like any other app.
 */
export type Mode = 'stealth' | 'soft' | 'off'
export type VisibilityKeys = { hideWhenSharing?: boolean; showInDock?: boolean; showInMenuBar?: boolean; welcomed?: boolean; pandaVisibility?: unknown; pandaCapture?: unknown; pandaAutoRecord?: unknown }
/** what Settings shows and changes. keys: both shortcuts work, so the menu bar icon may go */
export type VisibilityState = { mode: Mode; capture: boolean; autoRecord: boolean; keys: boolean }

export const isMode = (v: unknown): v is Mode => v === 'stealth' || v === 'soft' || v === 'off'
/** hideWhenSharing is upstream's key and says "not off". An older build may have changed it alone, and then it is right. */
export function modeOf(s: VisibilityKeys): Mode {
  const hides = s.hideWhenSharing === true
  return isMode(s.pandaVisibility) && (s.pandaVisibility !== 'off') === hides ? s.pandaVisibility : hides ? 'stealth' : 'off'
}
/** Windows kept out of screenshots and shares during calls: goes with the mode until it is chosen */
export const captureOf = (s: VisibilityKeys): boolean => (typeof s.pandaCapture === 'boolean' ? s.pandaCapture : modeOf(s) !== 'off')
export const autoRecordOf = (s: VisibilityKeys): boolean => s.pandaAutoRecord === true

/**
 * The icons as the mode has them; the person's own choice stays saved and counts again in "off". The first run keeps its
 * Dock icon: a window lost behind System Settings could not be found again.
 */
export function effective<T extends object>(s: T): T {
  const mode = modeOf(s as VisibilityKeys)
  if (mode === 'off') return s
  return { ...s, showInMenuBar: undefined, showInDock: mode === 'stealth' && (s as VisibilityKeys).welcomed === true ? false : undefined }
}

const listeners: Array<() => void> = []
/** The mode was changed in Settings: a call that nothing records is offered again, in the new way. */
export const onMode = (fn: () => void) => { listeners.push(fn) }
export const tellMode = () => { for (const fn of listeners) fn() }
