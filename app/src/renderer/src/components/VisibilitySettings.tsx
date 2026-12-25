import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ReadError } from './InlineError'
import { LoadingContent } from './LoadingContent'
import { SettingsChoices, SettingsInfo, SettingsLabel, SettingsRadios, SettingsSelect } from './SettingsKit'
import { SettingsToggle } from './SettingsToggle'
import { retryToast, toasts } from './TrashToast'
import { t } from '../../../shared/i18n'
import { say } from '../../../shared/say'
import type { AppVisibility, RecordingIndicator } from '../../../shared/types'
import type { Mode } from '../../../shared/visibility'
import { keysText, modeInfo, modeNames, modeText } from '../../../shared/visibilityText'
import { onMac, osSay, osWords } from '../keys'
import { visibilityLabels } from '../settingsSections'
import { settingsWords } from '../settingsWords'
import { useVisibility } from '../useVisibility'

type Prefs = Awaited<ReturnType<typeof window.panda.settings.get>>
type General = { save(write: () => Promise<void>, retryId?: string): Promise<void>; busy(id: string): boolean }

/**
 * One line of "Where Panda shows". Every line is there in every mode, so that nothing seems to have gone: where the mode
 * leaves nothing to choose, the answer stands in the control's place, and a search hit lands on the name of the line.
 */
function Row({ id, label, words, info, answer, decidedBy, className, children }: {
  id: string; label: string; words: string; info?: string; answer?: string; /** the id of the name of what has to be changed for another answer: a search hit leads there */ decidedBy?: string; className?: string; children?: ReactNode
}) {
  return <div className={className ? `settings-row ${className}` : 'settings-row'}>
    <div className="settings-row-copy">
      <SettingsLabel htmlFor={answer === undefined ? id : undefined} className="settings-label" data-settings-keywords={words} data-settings-decided={answer === undefined ? undefined : decidedBy}>{label}</SettingsLabel>
      {info && <SettingsInfo id={`${id}-description`}>{info}</SettingsInfo>}
    </div>
    {answer === undefined ? children : <p data-testid={`${id}-answer`} className="settings-row-status">{answer}</p>}
  </div>
}
const Switch = ({ id, testId = id, on, onClick }: { id: string; testId?: string; on: boolean; onClick(): void | Promise<void> }) =>
  <SettingsToggle id={id} data-testid={testId} role="switch" aria-checked={on} aria-describedby={`${id}-description`} className="settings-toggle" onClick={onClick}><span className="settings-toggle-knob" /></SettingsToggle>

/** Listens while "Couldn't save" is on screen, which outlives this page */
let stopListening: (() => void) | undefined
/** The same of where Panda shows: another mode offers other places, and "Try again" would ask for one that is no longer there */
const PLACE = 'settings-visibility-retry'
let placeMode: Mode | undefined, stopPlace: (() => void) | undefined
const forgetPlace = () => { stopPlace?.(); stopPlace = undefined; toasts.close(`${PLACE}-error`) }
/** Nothing is left to say of a choice that was not saved: another one was made, here or in the icon's menu. The button of the notice would bring the old one back. */
function forget() { stopListening?.(); stopListening = undefined; toasts.close('panda-visibility-error') }

/** Settings → Visibility: everything about where Panda is seen, and what of it is hidden during calls */
export function VisibilitySettings({ prefs, general, patch, reread }: {
  prefs: Prefs | undefined; general: General; patch(v: Partial<Prefs>): void; reread(): Promise<void>
}) {
  const { state, failed, read, change } = useVisibility()
  // the choice shows at once; the answers come in order, so the last one settles it
  const [picked, setPicked] = useState<Mode>()
  const turn = useRef(0)
  const os = window.panda.os, linux = os === 'linux'
  // Linux hides nothing
  const mode: Mode | undefined = linux ? 'off' : picked ?? state?.mode
  const hides = mode !== 'off', stealth = mode === 'stealth', names = modeNames()
  // Another mode, picked in the icon's menu, puts answers in place of a list, a switch or the pictures, and the keyboard's place on the page goes with them
  const was = useRef(mode)
  useLayoutEffect(() => {
    const before = was.current
    was.current = mode
    if (!before || before === mode) return
    const back = () => { if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>('#panda-visibility input:checked')?.focus({ preventScroll: true }) }
    back()
    // an open list gives the focus back a moment later, to a button that is no longer there
    const again = setTimeout(back, 50)
    return () => clearTimeout(again)
  }, [mode])
  if (failed && !state) return <ReadError testId="visibility-read-error" retry={read} />

  const pick = async (next: Mode) => {
    const mine = ++turn.current
    setPicked(next)
    forget()
    try { await change({ mode: next }) }
    catch {
      read()
      if (mine !== turn.current) return
      stopListening = window.panda.onVisibility(now => { if (now.mode !== state?.mode) forget() })
      retryToast('panda-visibility-error', t("Couldn't save your changes"), 'panda-visibility-retry', () => pick(next))
    }
    if (mine === turn.current) setPicked(undefined)
  }
  const openAtLogin = () => general.save(async () => {
    await window.panda.settings.setOpenAtLogin(true)
    // the button goes with its line, and would take the keyboard's place on the page along
    document.querySelector<HTMLElement>('#panda-visibility input:checked')?.focus()
    patch({ openAtLogin: true })
  }, 'settings-login-retry')
  const place = (choice: AppVisibility) => {
    placeMode = mode
    stopPlace ??= window.panda.onVisibility(now => { if (now.mode !== placeMode) forgetPlace() })
    return general.save(async () => { await window.panda.settings.setAppVisibility(choice); await reread(); stopPlace?.(); stopPlace = undefined }, PLACE)
  }
  const pending = !prefs || !state
  const heading = visibilityLabels.hide()

  const showIn = prefs?.appVisibility ?? 'both'
  const places: { value: AppVisibility; label: string }[] = onMac()
    ? [{ value: 'both', label: t('Menu bar and Dock') }, { value: 'menu-bar', label: t('Menu bar only') }, { value: 'dock', label: t('Dock only') }, { value: 'none', label: t('Neither') }]
    : [{ value: 'both', label: say('Taskbar and notification area', 'В панели задач и у часов') }, { value: 'menu-bar', label: say('Notification area only', 'Только у часов') }, { value: 'dock', label: say('Taskbar only', 'Только в панели задач') }]
  // where Panda hides, the icon stays on offer: the dot that says "recording" and the modes are there
  const offered = hides ? places.slice(0, 2) : places
  const placeInfo = [
    stealth && say('Full stealth decides this. Your own choice comes back in the other modes.', 'Так работает режим «Полная невидимость». В других режимах вернётся ваш выбор.'),
    onMac() && !hides && showIn === 'none' && t('To bring Panda back, open it from Spotlight or Applications, or use the Open Panda shortcut in Keyboard shortcuts. To quit, press ⌘Q in its window.'),
    !onMac() && !stealth && say('The taskbar button is there while the window is open.', 'Кнопка в панели задач есть, пока окно открыто.'),
    !onMac() && say('Windows may keep the icon under the arrow by the clock (the notification area): drag it out to see it. A pinned Panda stays pinned.', 'Значок у часов (в области уведомлений) Windows может убрать под стрелку: перетащите его оттуда, чтобы видеть. Закреплённая Panda остаётся на панели.'),
  ].filter(Boolean).join(' ')
  const icon = linux ? !!prefs?.showInMenuBar : hides || showIn === 'both' || showIn === 'menu-bar'
  const indicatorInfo = [t('Appears only when you’re recording and Panda is in the background.'),
    onMac() && (prefs?.notchAvailable || prefs?.recordingIndicator === 'notch') && t('The Notch option uses your MacBook’s built-in screen.')].filter(Boolean).join(' ')

  return <>
    {!linux && <>
      <h2 id="panda-visibility-label" className="settings-section-heading" aria-label={heading} data-settings-control="panda-visibility" data-settings-keywords={settingsWords.mode}>
        {heading}<SettingsInfo id="panda-visibility-info">{modeInfo(os)}</SettingsInfo>
      </h2>
      <div className="settings-group"><LoadingContent pending={pending} testId="settings-loading">
        <SettingsRadios id="panda-visibility" value={mode} onValueChange={next => void pick(next as Mode)}
          items={(['off', 'soft', 'stealth'] as const).map(value => ({ value, label: names[value], description: modeText(value, os) }))} />
        {stealth && state && <div className="settings-row settings-mode-note">
          <p role="status" data-testid="visibility-keys" className="settings-row-copy settings-description">{keysText(os, state)}</p>
          {!state.keys && <button data-testid="visibility-set-shortcuts" className="workspace-button settings-action" onClick={() => window.panda.nav.go('/settings/general/keyboard-shortcuts')}>{say('Set shortcuts', 'Задать сочетания')}</button>}
        </div>}
        {stealth && prefs?.openAtLogin === false && <div className="settings-row settings-mode-note">
          <p role="status" data-testid="visibility-login" className="settings-row-copy settings-description">{say('Panda doesn’t open at login, so after a restart it misses calls.', 'Panda не открывается при входе и после перезагрузки не заметит звонок.')}</p>
          <button data-testid="visibility-open-at-login" className="workspace-button settings-action" disabled={general.busy('settings-login-retry')} onClick={() => void openAtLogin()}>{say('Open at login', 'Открывать при входе')}</button>
        </div>}
      </LoadingContent></div>
    </>}
    <h2 className="settings-section-heading">{visibilityLabels.where()}</h2>
    <div className="settings-group"><LoadingContent pending={pending} testId={linux ? 'settings-loading' : undefined}>
      {linux ? <div className="settings-row">
        <p className="settings-label settings-row-copy truncate">{t('Show Panda in the tray')}</p>
        <SettingsToggle data-testid="menu-bar-toggle" role="switch" aria-checked={!!prefs?.showInMenuBar} aria-label={t('Show Panda in the tray')} className="settings-toggle" onClick={() => {
          if (!prefs) return
          const on = !prefs.showInMenuBar
          return general.save(async () => { await window.panda.settings.setShowInMenuBar(on); patch({ showInMenuBar: on }) }, 'settings-menu-bar-retry')
        }}><span className="settings-toggle-knob" /></SettingsToggle>
      </div> : <Row id="settings-visibility" decidedBy="panda-visibility-label" label={visibilityLabels.place()} words={onMac() ? settingsWords.place : `${settingsWords.place} ${settingsWords.tray} ${t('Show Panda in the notification area')}`} info={placeInfo || undefined} answer={!stealth ? undefined : !state?.keys ? places[1].label : osSay(['Menu bar, until a call or recording', 'В строке меню, пока нет звонка и записи'], ['Notification area, until a call or recording', 'У часов, пока нет звонка и записи'])}>
        <SettingsSelect id="settings-visibility" data-testid="settings-visibility" value={showIn} aria-describedby={placeInfo ? 'settings-visibility-description' : undefined}
          onValueChange={value => void place(value as AppVisibility)} items={offered} />
      </Row>}
      {/* Linux has no words of its own for "no icon", and leaves the line out */}
      {(icon || !linux) && <Row id="settings-next-meeting" label={visibilityLabels.nextMeeting()} words={onMac() ? settingsWords.nextMeeting : `${settingsWords.nextMeeting} ${settingsWords.tray}`}
        info={osWords({ mac: t('Beside the Panda icon in the menu bar.'), windows: t('In the tooltip of the Panda icon in the notification area.'), linux: t('In the tooltip of the Panda icon in the tray.') })
          + (hides ? ` ${say('During calls its title is hidden.', 'Во время звонка название скрыто.')}` : '')}
        answer={icon ? undefined : osSay(['Needs the menu bar icon', 'Нужен значок в строке меню'], ['Needs the notification area icon', 'Нужен значок у часов'])}>
        <Switch id="settings-next-meeting" on={prefs?.showNextMeeting ?? true} onClick={() => {
          if (!prefs) return
          const on = !prefs.showNextMeeting
          return general.save(async () => { await window.panda.settings.setShowNextMeeting(on); patch({ showNextMeeting: on }) }, 'settings-next-meeting-retry')
        }} />
      </Row>}
      {!linux && <Row id="panda-capture" label={visibilityLabels.capture()} words={settingsWords.capture}
        info={`${osSay(['Only during calls and recordings. Newer versions of macOS may show the windows anyway, so don’t rely on this alone.', 'Только во время звонка и записи. Новые версии macOS могут всё равно показать окна, поэтому не полагайтесь только на это.'],
          ['Only during calls and recordings. Windows 10 before version 2004 shows a black box instead. Notifications, menus and the taskbar stay visible, so don’t rely on this alone.', 'Только во время звонка и записи. В Windows 10 до версии 2004 вместо окна виден чёрный прямоугольник. Уведомления, меню и панель задач видны, поэтому не полагайтесь только на это.'])} ${say('Until you change it yourself, it goes with the mode: on when Panda hides, off when it doesn’t.', 'Пока вы сами его не переключите, он следует за режимом: включён, когда Panda скрывается, и выключен, когда нет.')}`}>
        <Switch id="panda-capture" testId="panda-capture-toggle" on={!!state?.capture} onClick={() => (state ? general.save(() => change({ capture: !state.capture }), 'panda-capture-retry') : undefined)} />
      </Row>}
      {!linux && <Row id="recording-sounds" label={visibilityLabels.sounds()} words={settingsWords.sounds} info={soundsInfo(stealth)}
        answer={hides ? undefined : say('Only when Panda hides', 'Только когда Panda скрывается')}>
        <Switch id="recording-sounds" testId="recording-sounds-toggle" on={!!state?.sounds} onClick={() => (state ? general.save(() => change({ sounds: !state.sounds }), 'recording-sounds-retry') : undefined)} />
      </Row>}
      <Row id="recording-indicator" label={visibilityLabels.indicator()} words={settingsWords.indicator} info={hides ? undefined : indicatorInfo} className={hides ? undefined : 'settings-indicator'}
        answer={!hides ? undefined : !stealth ? osSay(['Dot in the menu bar', 'Точка в строке меню'], ['Red dot on the icon', 'Красная точка на значке']) : state?.sounds ? say('Sounds only', 'Только звуки') : say('None', 'Нет')}>
        <SettingsChoices preview="indicator" id="recording-indicator" data-testid="recording-indicator" aria-describedby="recording-indicator-description"
          value={prefs?.recordingIndicator === 'notch' && !prefs.notchAvailable ? 'pill' : prefs?.recordingIndicator ?? 'pill'}
          disabled={!prefs || general.busy('recording-indicator-retry')} onValueChange={next => void general.save(async () => {
            await window.panda.settings.setRecordingIndicator(next as RecordingIndicator)
            await reread()
          }, 'recording-indicator-retry')}
          items={[{ value: 'pill', label: t('Pill') }, ...(onMac() && prefs?.notchAvailable ? [{ value: 'notch', label: t('Notch') }] : []), { value: 'off', label: t('Off') }]} />
      </Row>
    </LoadingContent></div>
  </>
}

/** What each sound says: nothing on screen explains them when they are heard */
const soundsInfo = (stealth: boolean): string => [
  say('A rising sound: recording started. A falling one: it stopped. Three low notes: something is wrong. One high note: a call began and nothing is recording.',
    'Тон повышается — запись началась, понижается — остановлена. Три низких сигнала — что-то не так. Один высокий — начался звонок, а запись не идёт.'),
  stealth && say('The warning and the call sound play even when this is off.', 'Сигналы о неполадке и о звонке звучат, даже если звуки выключены.'),
  !onMac() && say('The sounds are in the recording too.', 'Эти звуки попадают и в запись.'),
  say('If you share your computer’s sound, others hear them.', 'Если вы транслируете звук компьютера, их услышат и другие.'),
].filter(Boolean).join(' ')
