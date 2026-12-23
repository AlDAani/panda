import { useEffect, useState } from 'react'
import { SettingsInfo, SettingsLabel, SettingsSelect } from '../src/renderer/src/components/SettingsKit'
import { SettingsToggle } from '../src/renderer/src/components/SettingsToggle'
import { modeInfo, modeNames, modeText } from './discreetText'
import { say } from './say'
import type { Mode, VisibilityState } from './visibility'

type Change = Partial<Pick<VisibilityState, 'mode' | 'capture' | 'autoRecord'>>
type Save = (write: () => Promise<void>, id: string) => void | Promise<void>
const panda = () => (window as unknown as { panda?: { visibility(v?: Change): Promise<VisibilityState> } }).panda

function useVisibility() {
  const [state, set] = useState<VisibilityState>()
  useEffect(() => {
    const read = () => { void panda()?.visibility().then(set, () => {}) }
    read()
    // the shortcuts are set on a page of their own, while this one stays as it is
    const off = [window.yogurt.recordingShortcut.onSettings(read), window.yogurt.openShortcut.onSettings(read)]
    window.addEventListener('focus', read)
    return () => { for (const stop of off) stop(); window.removeEventListener('focus', read) }
  }, [])
  return { state, change: async (v: Change) => { set(await panda()!.visibility(v)) } }
}
const Toggle = ({ id, on, disabled, onClick }: { id: string; on: boolean; disabled: boolean; onClick(): void | Promise<void> }) =>
  <SettingsToggle id={id} data-testid={`${id}-toggle`} role="switch" aria-checked={on} aria-describedby={`${id}-description`} disabled={disabled} className="settings-toggle" onClick={onClick}><span className="settings-toggle-knob" /></SettingsToggle>

/** Settings → General → Recording visibility, in place of upstream's Hide from screen shares */
export function VisibilitySetting({ login, save, saved }: { login: boolean | undefined; save: Save; saved(): Promise<void> }) {
  const { state: s, change } = useVisibility()
  if (!panda() || window.yogurt.platform === 'linux') return null
  const names = modeNames(), modes: Mode[] = ['stealth', 'soft', 'off']
  return <>
    <div className="settings-row">
      <div className="settings-row-copy">
        <SettingsLabel htmlFor="panda-visibility" className="settings-label" data-settings-keywords={`${say('Hide from screen shares', 'Скрывать при показе экрана')} ${modes.map((m) => names[m]).join(' ')}`}>{say('Hide Panda', 'Скрывать Panda')}</SettingsLabel>
        <SettingsInfo id="panda-visibility-info">{modeInfo()}</SettingsInfo>
        {s && <p id="panda-visibility-description" className="settings-description">{modeText(s.mode)}</p>}
        {s?.mode === 'stealth' && !s.keys && <p className="settings-description" role="alert">{say('The shortcuts that record and open Panda do not both work, so the menu bar icon stays during calls. Set them in Keyboard shortcuts.', 'Горячие клавиши записи и открытия Panda работают не обе, поэтому значок в строке меню остаётся и во время звонка. Задайте их в разделе «Сочетания клавиш».')}</p>}
        {s?.mode === 'stealth' && login === false && <p className="settings-description">{say('Panda does not open at login, so after a restart no call is noticed until you open it.', 'Panda не открывается при входе в систему, и после перезагрузки звонки не замечаются, пока вы её не откроете.')}</p>}
      </div>
      <SettingsSelect id="panda-visibility" data-testid="panda-visibility" value={s?.mode ?? ''} disabled={!s} aria-describedby="panda-visibility-description"
        onValueChange={(mode) => void save(async () => { await change({ mode: mode as Mode }); await saved() }, 'panda-visibility-retry')} items={modes.map((value) => ({ value, label: names[value] }))} />
    </div>
    <div className="settings-row">
      <div className="settings-row-copy">
        <SettingsLabel htmlFor="panda-capture" className="settings-label">{say('Keep windows out of screenshots and shares', 'Не показывать окна на снимках и при показе экрана')}</SettingsLabel>
        <SettingsInfo id="panda-capture-description">{say('During calls and recordings only. Newer versions of macOS may show the windows all the same, so do not rely on it alone.', 'Только во время звонка и записи. Новые версии macOS могут всё равно показать окна, поэтому не полагайтесь только на это.')}</SettingsInfo>
      </div>
      <Toggle id="panda-capture" on={!!s?.capture} disabled={!s} onClick={() => (s ? save(() => change({ capture: !s.capture }), 'panda-capture-retry') : undefined)} />
    </div>
  </>
}
/** In place of "Show in": the mode has decided it */
export const ModeIcons = () => <div className="settings-row"><p className="settings-description">{say('Hide Panda, below, decides where Panda is shown.', 'Где видна Panda, решает настройка «Скрывать Panda» ниже.')}</p></div>

/** Settings → Recording */
export function AutoRecordSetting({ off, save }: { /** Meeting reminders are off, so no call is noticed */ off: boolean; save: Save }) {
  const { state: s, change } = useVisibility()
  if (!panda()) return null
  return <div className="settings-row">
    <div className="settings-row-copy">
      <SettingsLabel htmlFor="panda-auto-record" className="settings-label">{say('Record calls without asking', 'Записывать звонки без вопроса')}</SettingsLabel>
      <SettingsInfo id="panda-auto-record-description">{off ? say('Turn on Meeting reminders in Notifications to use this.', 'Чтобы это работало, включите напоминания о встречах в уведомлениях.')
        : say('The recording starts with the call. After you stop or pause one, Panda only offers to record until that app lets go of the microphone. In messengers it starts after a minute, so that voice messages are not recorded. You are the one who has to tell people and get their consent.', 'Запись начинается вместе со звонком. Если вы её остановили или поставили на паузу, Panda будет только предлагать запись, пока эта программа не отпустит микрофон. В мессенджерах через минуту, чтобы не записывать голосовые сообщения. Предупредить людей и получить их согласие должны вы.')}</SettingsInfo>
    </div>
    <Toggle id="panda-auto-record" on={!!s?.autoRecord} disabled={!s || off} onClick={() => (s ? save(() => change({ autoRecord: !s.autoRecord }), 'panda-auto-record-retry') : undefined)} />
  </div>
}
