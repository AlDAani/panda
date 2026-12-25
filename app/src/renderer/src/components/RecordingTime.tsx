import { useEffect, useState } from 'react'
import type { WidgetView } from '../../../shared/types'
import { formatElapsed } from '../../../shared/wave'

/** Main supplies recorded duration; the header only counts forward while that snapshot is running. */
export function useRecordingTime(view: WidgetView | null) {
  const elapsed = () => view ? formatElapsed(view.elapsedMs + (view.kind === 'recording' && !view.paused ? Math.max(0, Date.now() - view.at) : 0)) : '—'
  const [time, setTime] = useState(elapsed)
  useEffect(() => {
    if (!view) { setTime('—'); return }
    const tick = () => setTime(elapsed())
    tick()
    if (view.kind !== 'recording' || view.paused) return
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  }, [view])
  return time
}
