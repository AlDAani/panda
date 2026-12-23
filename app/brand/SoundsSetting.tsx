import { useEffect, useState } from 'react'
import { SettingsInfo, SettingsLabel } from '../src/renderer/src/components/SettingsKit'
import { SettingsToggle } from '../src/renderer/src/components/SettingsToggle'
import { say } from './say'

type Bridge = { sounds(): Promise<boolean>; setSounds(on: boolean): Promise<boolean> }
const panda = () => (window as unknown as { panda?: Bridge }).panda

/** Settings → General, under Hide Panda: the sounds that stand in for the recording indicator */
export function SoundsSetting({ visible }: { visible: boolean }) {
  const [on, setOn] = useState<boolean>()
  useEffect(() => { void panda()?.sounds().then(setOn, () => {}) }, [])
  if (!visible || !panda()) return null
  return <div className="settings-row">
    <div className="settings-row-copy">
      <SettingsLabel htmlFor="recording-sounds" className="settings-label">{say('Recording sounds', 'Звуки записи')}</SettingsLabel>
      <SettingsInfo id="recording-sounds-description">{say('Rising: it records. Falling: it stopped. Three low ones: something is wrong. One high: a call began and nothing records. Share your computer’s sound, and others hear them too. In Full stealth the last two sound even when this is off.', 'Вверх: запись идёт. Вниз: остановлена. Три низких: что-то не так. Один высокий: начался звонок, а запись не идёт. Если вы транслируете звук компьютера, их услышат и другие. При полной невидимости два последних звучат, даже если звуки выключены.')}</SettingsInfo>
    </div>
    <SettingsToggle id="recording-sounds" data-testid="recording-sounds-toggle" role="switch" aria-checked={!!on} aria-describedby="recording-sounds-description" disabled={on === undefined}
      className="settings-toggle" onClick={() => { void panda()!.setSounds(!on).then(setOn, () => {}) }}><span className="settings-toggle-knob" /></SettingsToggle>
  </div>
}
