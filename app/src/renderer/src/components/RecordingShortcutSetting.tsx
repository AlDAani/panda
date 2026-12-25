import { useCallback, useEffect, useState } from 'react'
import type { RecordingShortcutSettings } from '../../../shared/dictation'
import { ShortcutSetting } from './ShortcutSetting'

export function RecordingShortcutSetting() {
  const [settings, setSettings] = useState<RecordingShortcutSettings>()
  useEffect(() => {
    const refresh = () => { void window.panda.recordingShortcut.settings().then(setSettings) }
    refresh()
    const off = window.panda.recordingShortcut.onSettings(refresh)
    window.addEventListener('focus', refresh)
    return () => { off(); window.removeEventListener('focus', refresh) }
  }, [])
  const change = useCallback((shortcut: string) => window.panda.recordingShortcut.set(shortcut).then(next => { setSettings(next); return next }), [])
  return settings?.available ? <ShortcutSetting kind="recording" s={settings} onChange={change} /> : null
}
