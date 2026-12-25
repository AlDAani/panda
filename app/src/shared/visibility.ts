/**
 * How much of the app is seen. Plain rules with nothing of Electron in them, so settings.ts and the tests can read them.
 * stealth: nobody sees that the app is there. soft: it is there, what it shows is not. off: like any other app.
 */
export type Mode = 'stealth' | 'soft' | 'off'
export type VisibilityKeys = { hideWhenSharing?: boolean; showInDock?: boolean; showInMenuBar?: boolean; welcomed?: boolean; pandaVisibility?: unknown; pandaCapture?: unknown; pandaAutoRecord?: unknown; recordingSounds?: unknown; pandaSoftTold?: unknown }
/** what Settings shows and changes */
export type VisibilityState = { mode: Mode; capture: boolean; autoRecord: boolean; sounds: boolean
  /** both shortcuts work, so the menu bar icon may go */
  keys: boolean
  /** the shortcuts that open Panda and record, as accelerators; left out: not set, or it does not work */
  open?: string; record?: string
  /** to be told once that the icons now stay during calls */
  moved: boolean }
export type VisibilityChange = Partial<Pick<VisibilityState, 'mode' | 'capture' | 'autoRecord' | 'sounds'>>

export const isMode = (v: unknown): v is Mode => v === 'stealth' || v === 'soft' || v === 'off'
/**
 * hideWhenSharing is the key from before there were modes, and says "not off". An older build may have changed it alone,
 * and then it is right. A mode that agrees with it was chosen; where none was, hiding is soft.
 */
export function modeOf(s: VisibilityKeys): Mode {
  const hides = s.hideWhenSharing === true
  return isMode(s.pandaVisibility) && (s.pandaVisibility !== 'off') === hides ? s.pandaVisibility : hides ? 'soft' : 'off'
}
/** Windows kept out of screenshots and shares during calls: goes with the mode until it is chosen */
export const captureOf = (s: VisibilityKeys): boolean => (typeof s.pandaCapture === 'boolean' ? s.pandaCapture : modeOf(s) !== 'off')
export const autoRecordOf = (s: VisibilityKeys): boolean => s.pandaAutoRecord === true
/** the sounds that stand in for the recording indicator */
export const soundsOf = (s: VisibilityKeys): boolean => s.recordingSounds !== false
/** Before there were modes, hiding took the icons away during calls. In soft they stay, and whoever shares a screen has to hear of it from Panda first. */
export const movedToSoft = (s: VisibilityKeys): boolean => s.welcomed === true && s.hideWhenSharing === true && !isMode(s.pandaVisibility) && s.pandaSoftTold !== true

/**
 * The icons as the mode has them; the person's own choice stays saved and counts again in "off". In soft the menu bar icon
 * stays whatever was chosen, for the dot that says "recording" and the way back are there; the Dock is the person's
 * choice. The first run keeps its Dock icon: a window lost behind System Settings could not be found again.
 */
export function effective<T extends object>(s: T): T {
  const keys = s as VisibilityKeys, mode = modeOf(keys)
  if (mode === 'off') return s
  return { ...s, showInMenuBar: undefined, showInDock: keys.welcomed !== true ? undefined : mode === 'stealth' ? false : keys.showInDock }
}

const listeners: Array<() => void> = []
/** The mode was changed: a call that nothing records is offered again, in the new way. */
export const onMode = (fn: () => void) => { listeners.push(fn) }
export const tellMode = () => { for (const fn of listeners) fn() }
