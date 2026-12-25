import { useEffect, useState } from 'react'
import type { CompanionStatus } from '../../../shared/companion'
import { language, t } from '../../../shared/i18n'
import { say } from '../../../shared/say'
import { onMac, osWords } from '../keys'
import { settingsWords } from '../settingsWords'
import { Smartphone } from './Icons'
import { LoadingContent } from './LoadingContent'
import { SettingsActions, SettingsDetailLink, SettingsLabel, SettingsStatus } from './SettingsKit'
import { SettingsToggle } from './SettingsToggle'

/** m:ss left on the code */
const countdown = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** "Last seen 2h ago" in the interface language, from the language's own relative-time words */
function lastSeen(at: number, now: number) {
  const s = Math.max(0, (now - at) / 1000)
  if (s < 60) return t('Last seen just now')
  const rtf = new Intl.RelativeTimeFormat(language(), { style: 'narrow' })
  const when = s < 3600 ? rtf.format(-Math.floor(s / 60), 'minute') : s < 86400 ? rtf.format(-Math.floor(s / 3600), 'hour') : rtf.format(-Math.floor(s / 86400), 'day')
  return t('Last seen {when}', { when })
}

/** Settings → iPhone: the connection, off until it is switched on; pairing with a code; the paired phone, shown and unpaired whether it is on or not */
export function PhoneSettings({ summary = false, save }: { summary?: boolean; save?(write: () => Promise<void>, id: string): void | Promise<void> }) {
  const [status, setStatus] = useState<CompanionStatus>()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    // a push that lands before the first answer is newer than it
    let live = true, pushed = false
    void window.panda.companion.status().then((s) => { if (live && !pushed) setStatus(s) }, () => {})
    const off = window.panda.companion.onStatus((s) => { pushed = true; setStatus(s) })
    return () => { live = false; off() }
  }, [])
  // the countdown moves every second, "last seen" by the minute
  const tick = status?.pairing ? 1000 : status?.paired ? 30_000 : 0
  useEffect(() => {
    if (!tick) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), tick)
    return () => clearInterval(timer)
  }, [tick])
  if (summary) return <SettingsDetailLink section="connections" detail="phone" label="iPhone" words={settingsWords.phone}
    description={say('See your meetings on your iPhone and record with it.', 'Встречи с этого компьютера на iPhone и записи с iPhone здесь.')}
    value={status && (!status.on ? t('Off') : status.connected ? t('Connected') : t('On'))} />

  const act = async (run: () => Promise<CompanionStatus>) => {
    // the buttons stay enabled meanwhile, for a disabled one gives the keyboard's focus away
    if (busy) return
    setBusy(true)
    try { setStatus(await run()) } catch { /* the next status push says what is true */ } finally { setBusy(false) }
  }
  const start = () => act(async () => {
    setFailed(false); setConfirming(false)
    const r = await window.panda.companion.startPairing()
    if (!r.ok) setFailed(true)
    return r.status
  })
  const cancel = () => act(() => window.panda.companion.cancelPairing())
  const unpair = () => act(async () => { setConfirming(false); return window.panda.companion.unpair() })
  const toggle = () => {
    if (!status) return
    setFailed(false)
    const change = async () => setStatus(await window.panda.companion.set(!status.on))
    return save ? save(change, 'settings-phone-retry') : change()
  }

  const on = !!status?.on, pairing = status?.pairing, paired = status?.paired
  const firewall = osWords({ mac: '', windows: t("If your iPhone doesn't find this computer, make this Wi-Fi a private network in Windows settings, and allow Panda through Windows Firewall."), linux: '' })
  // the phone can't find this computer: say what to allow, in this computer's words
  const network = on && status?.error === 'network' && <div role="alert" data-testid="phone-network" className="settings-row">
    <div className="settings-row-copy">
      {onMac() ? <>
        <p className="settings-label">{t('Panda needs Local Network access')}</p>
        <p className="settings-description">{t('Allow Panda in Local Network settings. If it isn’t listed, restart Panda.')}</p>
      </> : <p className="settings-description">{t("Your iPhone can't see this computer. Allow Panda through your firewall on private networks.")}</p>}
    </div>
    {onMac() && <button type="button" data-settings-item data-testid="phone-network-settings" className="workspace-button" onClick={() => void window.panda.companion.openNetworkSettings().catch(() => {})}>{t('Open Privacy & Security settings')}</button>}
  </div>
  const notice = status?.error === 'keychain' ? t("Panda couldn't reach this computer's secure storage, so it can't pair right now.")
    : failed || status?.error === 'listen' ? t("Panda couldn't start pairing.")
    : status?.pairingClosed === 'tooMany' ? t('Too many wrong codes. Start pairing again.')
    : status?.pairingClosed === 'expired' ? t('The code ran out. Start pairing again.')
    : ''

  return <LoadingContent pending={!status} testId="phone-loading"><div data-testid="phone-settings" className="settings-group">
    <div className="settings-row">
      <div className="settings-row-copy">
        <SettingsLabel htmlFor="phone-on" className="settings-label" data-settings-keywords={settingsWords.phone}>{say('Connect with your iPhone', 'Связь с iPhone')}</SettingsLabel>
        <p id="phone-on-description" className="settings-description">{t('Your iPhone talks to this computer only on the same Wi-Fi. Nothing goes through the internet.')}</p>
        {status?.waits && <p role="status" data-testid="phone-waits" className="settings-description">{say('Starts once the call or recording is over.', 'Заработает, когда закончится звонок или запись.')}</p>}
      </div>
      <SettingsToggle id="phone-on" data-testid="phone-toggle" role="switch" aria-checked={on} aria-describedby="phone-on-description" disabled={!status} onClick={toggle} className="settings-toggle"><span className="settings-toggle-knob" /></SettingsToggle>
    </div>
    {/* a button that takes another's place is the same one with another name, so the focus stays on it */}
    {paired && !pairing && status?.error !== 'keychain' ? <div key="paired" data-testid="phone-paired" className="settings-row">
      <Smartphone className="settings-row-icon" size={20} aria-hidden="true" />
      <div className="settings-row-copy" aria-live="polite">
        <p className="settings-label truncate">{paired.name}</p>
        {confirming
          ? <p className="settings-description">{t('Unpair your iPhone? It keeps its copy until you pair again.')}</p>
          : !status.connected && <p className="settings-description">{paired.lastSeen == null ? t('Not connected yet') : lastSeen(paired.lastSeen, now)}</p>}
        {status.error === 'listen' && <p role="alert" data-testid="phone-notice" className="settings-description text-danger">{t("Your iPhone can't reach this computer right now. Try restarting Panda.")}</p>}
      </div>
      <SettingsActions className="settings-row-actions">
        {!confirming && status.connected && <SettingsStatus key="live" data-testid="phone-live-dot">{t('Connected')}</SettingsStatus>}
        <button key="next" type="button" data-settings-item data-testid={confirming ? 'phone-unpair-cancel' : 'phone-unpair'} aria-disabled={busy} onClick={() => setConfirming(!confirming)} className="workspace-button settings-action">{confirming ? t('Cancel') : t('Unpair')}</button>
        {confirming && <button key="unpair" type="button" data-testid="phone-unpair-confirm" aria-disabled={busy} onClick={() => void unpair()} className="workspace-button text-danger">{t('Unpair')}</button>}
      </SettingsActions>
    </div>
    : on && <div key="pair" data-testid={pairing ? 'phone-pairing' : 'phone-unpaired'} className="settings-row">
      <div className="settings-row-copy" aria-live="polite">
        {pairing ? <>
          <p className="settings-label">{t('Open Panda on your iPhone and type this code')}</p>
          <p data-testid="phone-code" dir="ltr" aria-label={pairing.code.split('').join(' ')} className="my-2 flex gap-3 font-mono text-[28px] leading-[36px] font-semibold tracking-[0.12em] tabular-nums">
            <span>{pairing.code.slice(0, 3)}</span><span>{pairing.code.slice(3)}</span>
          </p>
          <p data-testid="phone-countdown" aria-live="off" className="settings-description">{t('Code works for {time}', { time: countdown(pairing.expiresAt - now) })}</p>
          {/* Windows asks once whether Panda may take connections, and only on a private network; a no blocks the phone */}
          {firewall && <p data-testid="phone-firewall" className="settings-description">{firewall}</p>}
        </> : <>
          <p className="settings-label">{t('Already have Panda on your iPhone?')}</p>
          {notice && <p role="alert" data-testid="phone-notice" className="settings-description text-danger">{notice}</p>}
        </>}
      </div>
      {status?.error !== 'keychain' && <button type="button" data-settings-item data-testid={pairing ? 'phone-cancel' : 'phone-pair'} aria-disabled={busy} disabled={!pairing && status?.waits} onClick={() => void (pairing ? cancel() : start())} className="workspace-button settings-action">{pairing ? t('Cancel') : t('Pair a phone')}</button>}
    </div>}
    {network}
  </div></LoadingContent>
}
