import { useCallback, useEffect, useState } from 'react'
import type { MicShortcutSettings } from '../../../shared/types'
import { t } from '../../../shared/i18n'
import { ShortcutSetting } from './ShortcutSetting'

export function MicShortcutSetting() {
  const [settings, setSettings] = useState<MicShortcutSettings>()
  useEffect(() => {
    const refresh = () => { void window.panda.micShortcut.settings().then(setSettings) }
    refresh()
    const off = window.panda.micShortcut.onSettings(refresh)
    window.addEventListener('focus', refresh)
    return () => { off(); window.removeEventListener('focus', refresh) }
  }, [])
  const change = useCallback((shortcut: string) => window.panda.micShortcut.set({ shortcut }).then(next => { setSettings(next); return next }), [])
  if (!settings) return null
  if (!settings.available) return <div className="settings-row"><div className="settings-row-copy">
    <p className="settings-label">{t('Mute microphone')}</p>
    <p className="settings-description">{t('Global shortcuts are not available on Linux.')}</p>
  </div></div>
  return <ShortcutSetting kind="mic" s={settings} onChange={change} />
}
