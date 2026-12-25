import { useCallback, useEffect, useState } from 'react'
import type { VisibilityChange, VisibilityState } from '../../shared/visibility'

/** How much of Panda is seen, as it is saved. It follows a change made anywhere: here, in another window, in the menu of the menu bar icon. */
export function useVisibility() {
  const [state, set] = useState<VisibilityState>()
  const [failed, setFailed] = useState(false)
  const read = useCallback(() => { void window.panda.visibility().then(s => { setFailed(false); set(s) }, () => setFailed(true)) }, [])
  useEffect(() => {
    read()
    // the shortcuts are set on a page of their own, and whether they work belongs to the state
    const off = [window.panda.onVisibility(set), window.panda.recordingShortcut.onSettings(read), window.panda.openShortcut.onSettings(read)]
    return () => { for (const stop of off) stop() }
  }, [read])
  const change = async (v: VisibilityChange) => { set(await window.panda.visibility(v)) }
  return { state, failed, read, change }
}
