import { SettingsActions, SettingsStatus, SettingsChoices, SettingsSelect, SettingsLabel, SettingsInfo, SettingsDetailLink, titleOnOverflow } from '../components/SettingsKit'
import { DictationSettings } from '../components/DictationSettings'
import { MicShortcutSetting } from '../components/MicShortcutSetting'
import { RecordingShortcutSetting } from '../components/RecordingShortcutSetting'
import { OpenShortcutSetting } from '../components/OpenShortcutSetting'
import { Shortcuts } from '../components/Shortcuts'
import { MeetingReminderSetting } from '../components/MeetingReminderSetting'
import { ModelsSettings } from '../components/ModelsSettings'
import { settingsRoute, type SettingsDetail, type SettingsSection } from '../../../shared/routes'
import { TRASH_DAYS } from '../../../shared/trash'
import { detailFor, sectionFor, sections } from '../settingsSections'
import { BETA_FEATURES } from '../../../shared/beta'
import { ImportSettings } from '../components/GranolaImport'
import { AboutPanda } from '../components/AboutPanda'
import { retryToast, toasts } from '../components/TrashToast'
import { LoadingContent } from '../components/LoadingContent'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, Check, Copy, Download, Upload } from '../components/Icons'
import type { BackupExported, BackupImported, CalendarStatus, AutoExportState, McpStatus, PermissionKind, PermissionStatus, SetupState, Theme } from '../../../shared/types'
import { notesDownloadText, notesUpgradeSize } from '../notesSetup'
import { PermissionRow } from '../components/PermissionRow'
import { LOCALES, language, t } from '../../../shared/i18n'
import { keys, osWords } from '../keys'
import { applyLanguage } from '../i18n'
import { flushOpenNotes } from '../noteAutosave'
import { Dictionary } from '../components/Dictionary'
import { SpokenSetting } from '../components/SpokenSetting'
import { rememberedScroll, useScrollMemory } from '../useScrollMemory'
import { MicMenu } from '../components/MicMenu'
import { SettingsToggle } from '../components/SettingsToggle'
import { VoiceModelStatus } from '../components/VoiceModelStatus'
import { CalendarSettings } from '../components/CalendarSettings'
import { supportedKinds } from '../../../shared/platform'
import { Swap, SwapText } from '../components/Swap'
import { spokenLanguageName } from '../../../shared/spoken'
import { autoStopText } from '../../../shared/visibilityText'
import { say } from '../../../shared/say'
import { AutoRecordSetting } from '../components/AutoRecordSetting'
import { AutoUpdateSetting } from '../components/AutoUpdateSetting'
import { VisibilitySettings } from '../components/VisibilitySettings'
import { settingsWords } from '../settingsWords'
import { earlierStep, savingText, type Earlier } from '../autoExportProgress'

const THEMES = () => [['system', osWords({ mac: t('Match my Mac'), windows: t('Match Windows'), linux: t('Match my system') })], ['light', t('Light')], ['dark', t('Dark')]] as const
const loginLabel = () => t('Open at login')

const settingsRetried = new EventTarget()

/** A retry repeats the requested value, including after navigation. */
function useSettingSave(actionId: string, refresh: () => void) {
  const [busy, setBusy] = useState(new Set<string>())
  const pending = useRef(new Set<string>())
  const mounted = useRef(true)
  // A toast survives navigation. Refresh the mounted panel if a previous instance retries.
  useEffect(() => {
    mounted.current = true
    settingsRetried.addEventListener(actionId, refresh)
    return () => {
      mounted.current = false
      settingsRetried.removeEventListener(actionId, refresh)
    }
  }, [actionId, refresh])
  const save = async (write: () => Promise<void>, retryId = actionId, retry = false) => {
    const id = retryId + '-error'
    if (pending.current.has(id)) return
    pending.current.add(id)
    setBusy(new Set(pending.current))
    toasts.close(id)
    try {
      await write()
      if (retry && !mounted.current) settingsRetried.dispatchEvent(new Event(actionId))
    }
    catch { retryToast(id, t("Couldn't save your changes"), retryId, () => save(write, retryId, true)) }
    finally {
      pending.current.delete(id)
      setBusy(new Set(pending.current))
    }
  }
  return { save, busy: (id: string) => busy.has(id + '-error') }
}

export function Settings({ revision = 0, indexing = false, focus, asked = 0, checkUpdates }: { revision?: number; indexing?: boolean; focus?: string; /** grows with every request for a place in Settings */ asked?: number; checkUpdates(): void }) {
  const section = sectionFor(focus)
  const detail = detailFor(focus)
  const [perms, setPerms] = useState<PermissionStatus>()
  const [calendar, setCalendar] = useState<CalendarStatus>()
  const [prefs, setPrefs] = useState<Awaited<ReturnType<typeof window.panda.settings.get>>>()
  // The deep link takes focus after the loading mask lifts and scroll restoration finishes.
  const [storageReady, setStorageReady] = useState(false)
  const [name, setName] = useState('')
  const scrollKey = 'settings/' + (focus ?? 'general')
  const scroll = useScrollMemory<HTMLDivElement>(scrollKey, !!prefs && !!perms)
  useLayoutEffect(() => { if (scroll.current && rememberedScroll(scrollKey) === undefined) scroll.current.scrollTop = 0 }, [scrollKey])
  useEffect(() => { void window.panda.settings.get().then(setPrefs) }, [revision, focus])
  // the mode is changed in the icon's menu too, and pages other than Visibility go by it. Not the name: it may be half typed
  useEffect(() => window.panda.onVisibility(() => { void window.panda.settings.get().then(setPrefs) }), [])
  const reload = useCallback(() => {
    void window.panda.permissions.status().then(setPerms)
    void window.panda.calendar.list().then(result => setCalendar(result.status === 'granted' && !result.calendars.some(c => c.enabled) ? 'notDetermined' : result.status), () => setCalendar('error'))
  }, [])
  useEffect(() => window.panda.calendar.onChange(reload), [reload])
  useEffect(() => {
    reload()
    void window.panda.settings.get().then((p) => { setPrefs(p); setName(p.myName) })
    // back from System Settings: show what changed there
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])
  useEffect(() => window.panda.settings.onNotchAvailable(available => {
    setPrefs(p => p && { ...p, notchAvailable: available })
  }), [])
  const refreshGeneral = useCallback(() => {
    void window.panda.settings.get().then(p => { setPrefs(p); setName(p.myName) })
  }, [])
  const general = useSettingSave('settings-save-retry', refreshGeneral)
  const theme = (v: Theme) => general.save(async () => {
    await window.panda.settings.setTheme(v)
    setPrefs(p => p && { ...p, theme: v })
  }, 'settings-theme-retry')
  /** saved when they leave the field or press Return; blank goes back to the Mac's name */
  const saveName = () => {
    if (!prefs) return
    const clean = name.replace(/\s+/g, ' ').trim()
    const next = clean || prefs.macName
    if (next === prefs.myName) { setName(next); return }
    return general.save(async () => {
      await window.panda.settings.setName(clean)
      setName(next); setPrefs(p => p && { ...p, myName: next })
    }, 'settings-name-retry')
  }
  const login = () => {
    if (!prefs) return
    const on = !prefs.openAtLogin
    return general.save(async () => { await window.panda.settings.setOpenAtLogin(on); setPrefs(p => p && { ...p, openAtLogin: on }) }, 'settings-login-retry')
  }
  const autoStop = () => {
    if (!prefs) return
    const on = !prefs.stopWhenCallEnds
    return general.save(async () => { await window.panda.settings.setStopWhenCallEnds(on); setPrefs(p => p && { ...p, stopWhenCallEnds: on }) }, 'settings-auto-stop-retry')
  }
  const permissions = (kinds: PermissionKind[], heading = t('What Panda can use')) => {
    const supported = supportedKinds(window.panda.capabilities).filter(k => kinds.includes(k))
    return supported.length > 0 && <>
      {heading && <h2 className="settings-section-heading">{heading}</h2>}
      <LoadingContent pending={!perms}><ul className="settings-group">
        {supported.map(k => <PermissionRow key={k} kind={k} status={perms?.[k]} onAsk={() => void window.panda.permissions.request(k).then(reload)} />)}
      </ul></LoadingContent>
    </>
  }
  const detectionOff = prefs?.detectMeetingsAutomatically === false
  const transcriptionTiming = prefs?.transcriptionTiming ?? 'live'
  const summaryTiming = prefs?.summaryTiming ?? 'after-call'
  const transcriptionDescription = transcriptionTiming === 'live' ? t('Panda transcribes while you record.') : transcriptionTiming === 'after-call' ? t('Panda transcribes after you stop recording.') : t('You can transcribe each call when you are ready.')
  const summaryDescription = summaryTiming === 'after-call' ? t('Panda writes a summary when the transcript is ready.') : t('You can generate each summary when you are ready.')
  const detectionOffText = t('Automatic meeting detection is off.')
  const heading = useRef<HTMLHeadingElement>(null)
  const previousPage = useRef(focus)
  useEffect(() => {
    if (previousPage.current !== focus && focus !== 'recordings' && focus !== 'calendar' && focus !== 'auto-updates' && focus !== 'about') {
      const previous = detailFor(previousPage.current)
      const trigger = previous && !detail && sectionFor(previousPage.current) === section ? scroll.current?.querySelector<HTMLElement>(`.settings-content:not([hidden]) [data-settings-open="${previous}"]`) : null
      ;(trigger ?? heading.current)?.focus({ preventScroll: true })
    }
    previousPage.current = focus
  }, [focus])

  // While filtering, index the same localized rows and platform-specific controls the person can open.
  const page = (id: SettingsSection, content: () => ReactNode) => (id === section || indexing) && (
    <div key={id} hidden={id !== section || !!detail} className="settings-content" data-settings-section={id} data-testid={`settings-page-${id}`}>
      <h2 className="settings-heading" ref={id === section && !detail ? heading : undefined} tabIndex={-1}>{sections[id].label()}</h2>
      {content()}
    </div>
  )

  const detailPage = (owner: SettingsSection, id: SettingsDetail, title: string, content: () => ReactNode) => (owner === section || indexing) && (detail === id || indexing) && (
    <div key={owner + '/' + id} hidden={owner !== section || detail !== id} className="settings-content" data-settings-section={owner} data-settings-detail={id} data-testid={`settings-page-${owner}-${id}`}>
      <button className="ghost-btn settings-back" data-testid="settings-back" onClick={() => window.panda.nav.go(settingsRoute(owner))}><ChevronLeft size={14} className="rtl:-scale-x-100" aria-hidden="true" />{t('Back')}</button>
      <h2 className="settings-heading" ref={owner === section && detail === id ? heading : undefined} tabIndex={-1}>{title}</h2>
      {content()}
    </div>
  )

  return (
    <main data-testid="settings" className="settings-screen">
      <div className="settings-scroll" ref={scroll}>
        {detailPage('general', 'keyboard-shortcuts', t('Keyboard shortcuts'), () => <>
          <div className="settings-group">
            <OpenShortcutSetting />
            <RecordingShortcutSetting />
            <MicShortcutSetting />
          </div>
          <Shortcuts inline />
        </>)}
        {detailPage('recording', 'language', t('Language'), () => <>
          <div data-testid="settings-language" className="settings-group">
            <SpokenSetting />
            <SummaryLanguage />
          </div>
        </>)}
        {detailPage('recording', 'summary-options', t('Summary options'), () => <>
          <div className="settings-group">
            <div className="settings-row">
              <div className="settings-row-copy">
                <SettingsLabel htmlFor="recording-credit" className="settings-label">{t('Add “{credit}”', { credit: t('Recorded with {app}', { app: 'Panda' }) })}</SettingsLabel>
                <p id="recording-credit-description" className="settings-description">{t('On copied summaries and downloaded copies.')}</p>
              </div>
              <SettingsToggle id="recording-credit" role="switch" aria-checked={prefs?.includeRecordingCredit ?? false} aria-describedby="recording-credit-description"
                disabled={!prefs} className="settings-toggle" onClick={() => {
                  if (!prefs) return
                  const on = !prefs.includeRecordingCredit
                  return general.save(async () => {
                    await window.panda.settings.setIncludeRecordingCredit(on)
                    setPrefs(p => p && { ...p, includeRecordingCredit: on })
                  }, 'recording-credit-retry')
                }}><span className="settings-toggle-knob" /></SettingsToggle>
            </div>
            <NotesModel reveal={focus === 'notes-model'} />
          </div>
        </>)}
        {detailPage('dictation', 'dictation-options', t('Dictation options'), () => <DictationSettings page="options" />)}
        {detailPage('connections', 'calendars', t('Calendars'), () => window.panda.capabilities.calendar && <CalendarSettings heading={false} connect={focus === 'calendar'} access={perms?.calendar} onAccessChanged={reload} />)}
        {detailPage('connections', 'ai-apps', t('AI apps'), () => <AiApps heading={false} />)}
        {detailPage('storage', 'backup', t('Backup'), () => <Backup heading={false} onImported={() => { void window.panda.settings.get().then(setPrefs) }} />)}
        {page('general', () => <>
          <section aria-labelledby="settings-personalization-heading">
          <h2 id="settings-personalization-heading" className="settings-section-heading">{t('Personalization')}</h2>
          <div className="settings-group settings-profile"><LoadingContent pending={!prefs} testId="settings-loading">
            <div className="settings-personal">
              <div className="settings-row">
                <div className="settings-row-copy">
                  <SettingsLabel htmlFor="settings-name" className="settings-label" data-settings-keywords={settingsWords.name}>{t('Your name')}</SettingsLabel>
                  <SettingsInfo>{t('Helps Panda tell which speaker is you and spell your name right.')}</SettingsInfo>
                </div>
                <input aria-labelledby="settings-name-label" id="settings-name" data-testid="settings-name" disabled={general.busy('settings-name-retry')} value={name} maxLength={80} autoComplete="name" spellCheck={false}
                  onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                  className="settings-name-field" />
              </div>
              <AppLanguage language={prefs?.language ?? ''} systemLocale={prefs?.systemLocale} onChange={value => {
                void window.panda.settings.setLanguage(value).then(locale => {
                  setPrefs(p => p && { ...p, language: value, locale })
                  applyLanguage(locale)
                })
              }} />
            </div>
            <div className="settings-row settings-appearance">
              <SettingsLabel htmlFor="settings-theme" data-settings-keywords={`${t('Light theme')} ${t('Dark theme')} ${settingsWords.appearance}`} className="settings-label settings-row-copy">{t('Appearance')}</SettingsLabel>
              <SettingsChoices preview="appearance" id="settings-theme" data-testid="settings-theme" value={prefs?.theme ?? 'system'} disabled={!prefs || general.busy('settings-theme-retry')}
                  onValueChange={value => theme(value as Theme)} items={THEMES().map(([value, label]) => ({ value, label }))} />
            </div>
          </LoadingContent></div></section>
          <section aria-labelledby="settings-startup-heading">
          <h2 id="settings-startup-heading" className="settings-section-heading">{t('Startup')}</h2>
          <div className="settings-group"><LoadingContent pending={!prefs}>
            <div className="settings-row">
              <div className="settings-row-copy">
                <span className="settings-label" data-settings-keywords={settingsWords.login}>{loginLabel()}</span>
              </div>
              <SettingsToggle data-testid="login-toggle" disabled={!prefs} role="switch" aria-checked={!!prefs?.openAtLogin} aria-label={loginLabel()} onClick={login}
                className="settings-toggle">
                <span className="settings-toggle-knob" />
              </SettingsToggle>
            </div>
            <AutoUpdateSetting save={general.save} check={checkUpdates} reveal={focus === 'auto-updates' && prefs ? asked : undefined} />
          </LoadingContent></div></section>
          <div className="settings-group mt-7">
            <SettingsDetailLink section="general" detail="keyboard-shortcuts" label={t('Keyboard shortcuts')} description={t('Change recording shortcuts and see all shortcuts.')} words={settingsWords.shortcuts} value={keys('⌘/')} />
          </div>
          <AboutPanda reveal={focus === 'about' && prefs ? asked : undefined} />
        </>)}
        {page('visibility', () => <VisibilitySettings prefs={prefs} general={general} patch={v => setPrefs(p => p && { ...p, ...v })} reread={async () => setPrefs(await window.panda.settings.get())} />)}
        {page('recording', () => <>
          <div className="settings-group"><LoadingContent pending={!prefs} testId="settings-loading">
            <div className="settings-row">
              <span className="settings-label settings-row-copy" data-settings-keywords={settingsWords.microphone}>{t('Microphone')}</span>
              <MicMenu recording={false} placement="below" />
            </div>
            <div className="settings-row">
              <div className="settings-row-copy">
                <SettingsLabel htmlFor="settings-transcription-timing" className="settings-label" data-settings-keywords={t('Battery, live transcript')}>{t('Transcribe')}</SettingsLabel>
                <SettingsInfo id="transcription-timing-description">{transcriptionDescription}</SettingsInfo>
              </div>
              <SettingsSelect id="settings-transcription-timing" data-testid="settings-transcription-timing" aria-describedby="transcription-timing-description" value={transcriptionTiming} disabled={!prefs || general.busy('transcription-timing-retry')} onValueChange={next => {
                  const value = next as typeof transcriptionTiming
                  void general.save(async () => { await window.panda.settings.setTranscriptionTiming(value); setPrefs(p => p && { ...p, transcriptionTiming: value, liveTranscript: value === 'live' }) }, 'transcription-timing-retry')
                }} items={[{ value: 'live', label: t('During the call') }, { value: 'after-call', label: t('After the call') }, { value: 'manual', label: t('Manually') }]} />
            </div>
            <div className="settings-row">
              <div className="settings-row-copy">
                <SettingsLabel htmlFor="settings-summary-timing" className="settings-label">{t('Summary')}</SettingsLabel>
                <SettingsInfo id="summary-timing-description">{summaryDescription}</SettingsInfo>
              </div>
              <SettingsSelect id="settings-summary-timing" data-testid="settings-summary-timing" aria-describedby="summary-timing-description" value={summaryTiming} disabled={!prefs || general.busy('summary-timing-retry')} onValueChange={next => {
                  const value = next as typeof summaryTiming
                  void general.save(async () => { await window.panda.settings.setSummaryTiming(value); setPrefs(p => p && { ...p, summaryTiming: value }) }, 'summary-timing-retry')
                }} items={[{ value: 'after-call', label: t('After the call') }, { value: 'manual', label: t('Manually') }]} />
            </div>
          </LoadingContent></div>
          <div className="settings-group">
            <SettingsDetailLink section="recording" detail="language" label={t('Language')} description={t('Choose languages for transcripts and summaries.')} words={settingsWords.language} value={prefs && (prefs.spoken === 'en' ? t('English only') : prefs.spoken === 'multi' ? t('Auto') : spokenLanguageName(prefs.spoken, language()))} />
          </div>
          <div className="settings-group"><LoadingContent pending={!prefs}>
            <div className="settings-row">
              <div className="settings-row-copy">
                <span className="settings-label" data-settings-keywords={`${settingsWords.autoStop} ${detectionOffText}`}>{t('Stop recording when the call ends')}</span>
                <SettingsInfo id="auto-stop-description">{detectionOff && !prefs?.hideWhenSharing ? t('Turn on Meeting reminders in Notifications to use this.') : autoStopText(prefs?.mode ?? 'off')}</SettingsInfo>
              </div>
              <SettingsToggle data-testid="autostop-toggle" aria-describedby="auto-stop-description" disabled={!prefs || (detectionOff && !prefs.hideWhenSharing)} role="switch" aria-checked={!!prefs?.stopWhenCallEnds} aria-label={t('Stop recording when the call ends')} onClick={autoStop}
                className="settings-toggle">
                <span className="settings-toggle-knob" />
              </SettingsToggle>
            </div>
            <AutoRecordSetting off={!!detectionOff} save={general.save} />
            <div className="settings-row" data-testid="settings-speakers-apart">
              <div className="settings-row-copy">
                <SettingsLabel htmlFor="speakers-apart" className="settings-label">{t('Tell speakers apart')}</SettingsLabel>
                <SettingsInfo id="speakers-apart-description">{t('For in-person meetings recorded on one microphone. After the meeting, Panda tells people apart by their voices and labels them.')}</SettingsInfo>
                {prefs?.tellSpeakersApart && <VoiceModelStatus />}
              </div>
              <SettingsToggle id="speakers-apart" data-testid="settings-speakers-apart-toggle" role="switch" aria-checked={!!prefs?.tellSpeakersApart} aria-describedby="speakers-apart-description"
                disabled={!prefs} className="settings-toggle" onClick={() => {
                  if (!prefs) return
                  const on = !prefs.tellSpeakersApart
                  return general.save(async () => {
                    await window.panda.settings.setSpeakersApart(on)
                    setPrefs(p => p && { ...p, tellSpeakersApart: on })
                  }, 'speakers-apart-retry')
                }}><span className="settings-toggle-knob" /></SettingsToggle>
            </div>
          </LoadingContent></div>
          <div className="settings-group">
            <SettingsDetailLink section="recording" detail="summary-options" label={t('Summary options')} description={t('Choose the notes model and copied-summary credit.')} value={null} />
          </div>
        </>)}
        {page('notifications', () => <>
          <div className="settings-group"><LoadingContent pending={!prefs} testId="settings-loading">
            <MeetingReminderSetting mode={prefs?.mode} value={prefs?.meetingReminders ?? (detectionOff ? 'off' : 'on-call')} disabled={!prefs || general.busy('detect-meetings-retry')}
              calendar={calendar} onConnect={() => window.panda.nav.go('/settings/calendar')} onChange={value => { void general.save(async () => {
                await window.panda.settings.setMeetingReminders(value)
                reload()
                setPrefs(p => p && { ...p, meetingReminders: value, detectMeetingsAutomatically: value !== 'off' })
              }, 'detect-meetings-retry') }} />
            <div className="settings-row">
              <div className="settings-row-copy">
                <span className="settings-label">{t('Remind me to tell others I’m recording')}</span>
                <p className="settings-description">{t('Show a brief reminder when recording starts.')}</p>
              </div>
              <SettingsToggle data-testid="recording-reminder-toggle" disabled={!prefs} role="switch" aria-checked={!!prefs?.recordingReminder} aria-label={t('Remind me to tell others I’m recording')}
                onClick={() => { if (!prefs) return; const on = !prefs.recordingReminder; return general.save(async () => { await window.panda.settings.setRecordingReminder(on); setPrefs(p => p && { ...p, recordingReminder: on }) }, 'recording-reminder-retry') }}
                className="settings-toggle"><span className="settings-toggle-knob" /></SettingsToggle>
            </div>
          </LoadingContent></div>
          {permissions(['notifications'], t('System notifications'))}
        </>)}
        {page('dictionary', () => <Dictionary />)}
        {page('dictation', () => <DictationSettings />)}
        {page('connections', () => <>
          {permissions(['mic', 'systemAudio', 'accessibility'], '')}
          <div className="settings-group">
          {window.panda.capabilities.calendar && <SettingsDetailLink section="connections" detail="calendars" label={t('Calendars')} description={t('Panda reads these calendars and never changes them.')} value={calendar && (calendar === 'error' ? t('Unavailable') : calendar === 'granted' ? t('On') : t('Off'))} />}
          {(!detail || indexing) && <AiApps summary />}
          </div>
        </>)}
        {page('models', () => <ModelsSettings />)}
        {page('import', () => <ImportSettings />)}
        {page('storage', () => <>
          <div className="settings-group"><LoadingContent pending={!prefs} testId="settings-loading" onReady={() => setStorageReady(true)}>
            <RecordingSetting reveal={focus === 'recordings' && storageReady && !!perms} on={prefs?.keepRecordings ?? true} disabled={!prefs} onChange={async on => {
              await window.panda.settings.setKeepRecordings(on)
              setPrefs(p => p && { ...p, keepRecordings: on })
            }} />
          </LoadingContent></div>
          <div className="settings-group">
            {(!detail || indexing) && <AutoExport summary />}
          </div>
          <p className="settings-privacy">{t("Meetings you remove stay in the Trash for {count} days, then they're deleted for good.", { count: TRASH_DAYS })}</p>
          <p className="settings-privacy">{t('Panda stores your meetings, notes and audio on this computer.')}</p>
        </>)}
        {page('beta', () => <>
          <p data-testid="settings-beta-intro" className="settings-description settings-beta-intro">{t('Try things we’re still working on. They may change or have rough edges.')}</p>
          <div className="settings-group"><LoadingContent pending={!prefs} testId="settings-loading">
            {BETA_FEATURES.map(({ key, title, description }) => {
              const on = !!prefs?.beta?.[key]
              return (
                <div key={key} className="settings-row" data-testid={`settings-beta-${key}`}>
                  <div className="settings-row-copy">
                    <SettingsLabel htmlFor={`beta-${key}`} className="settings-label">{t(title)}</SettingsLabel>
                    <p id={`beta-${key}-description`} className="settings-description">{t(description)}</p>
                  </div>
                  <SettingsToggle id={`beta-${key}`} data-testid={`settings-beta-${key}-toggle`} role="switch" aria-checked={on} aria-describedby={`beta-${key}-description`}
                    disabled={!prefs} className="settings-toggle" onClick={() => {
                      if (!prefs) return
                      return general.save(async () => {
                        await window.panda.settings.setBeta(key, !on)
                        setPrefs(p => p && { ...p, beta: { ...p.beta, [key]: !on } })
                      }, `beta-${key}-retry`)
                    }}><span className="settings-toggle-knob" /></SettingsToggle>
                </div>
              )
            })}
          </LoadingContent></div>
        </>)}
      </div>
    </main>
  )
}

function NotesModel({ reveal = false }: { reveal?: boolean }) {
  const [setup, setSetup] = useState<SetupState>()
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => { if (reveal && setup?.notesUpgradeBytes) row.current?.scrollIntoView({ block: 'center', behavior: 'instant' }) }, [reveal, setup?.notesUpgradeBytes])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = false, active = true
    const off = window.panda.setup.onState(state => { current = true; setSetup(state) })
    void window.panda.setup.state().then(state => { if (active && !current) setSetup(state) })
    return () => { active = false; off() }
  }, [])
  if (!setup?.notesUpgradeBytes) return null
  const downloading = setup.notesUpgradePending || setup.notesUpgradeDownloading
  const act = async () => {
    setBusy(true); setFailed(false)
    try {
      if (setup.notesUpgradeInstalled) await window.panda.setup.removeUpgrade()
      else if (downloading) await window.panda.setup.skipUpgrade()
      else await window.panda.setup.downloadUpgrade()
    } catch { setFailed(true) }
    finally { setBusy(false) }
  }
  return <div ref={row} className="settings-row" data-testid="settings-notes-model">
    <div className="settings-row-copy">
      <span className="settings-label">{t('Better notes model')}</span>
      <SettingsInfo>{setup.notesRestoreFraction !== undefined
        ? t('The larger model keeps running summaries and Ask until then, and is removed after.')
        : setup.notesUpgradeInstalled ? t('Removing this model restores the smaller one.')
        : t("More detailed, accurate notes. Replaces the current model, so you don't keep both.")}</SettingsInfo>
      {(setup.notesRestoreFraction !== undefined || downloading) && <p className="settings-description">{setup.notesRestoreFraction !== undefined
        ? t('Getting the smaller model · {progress}', { progress: notesDownloadText(setup).detail }) : notesDownloadText(setup).detail}</p>}
      {setup.notesUpgradeError && <p className="settings-description">{setup.notesUpgradeError}</p>}
      {failed && <p role="alert" className="settings-description">{t("Panda couldn't change the notes model.")}</p>}
    </div>
    <button data-testid="settings-notes-model-action" className="workspace-button settings-action" aria-busy={busy || setup.notesUpgradeChanging} disabled={busy || setup.notesUpgradeChanging} onClick={() => void act()}>
      {setup.notesUpgradeInstalled ? (busy || setup.notesUpgradeChanging ? t('Removing…') : t('Remove')) : downloading ? t('Skip') : t('Download ({size} GB)', { size: notesUpgradeSize(setup.notesUpgradeBytes) })}
    </button>
  </div>
}

/** Settings → Language: the interface's language, the Mac's unless one is picked. It changes at once, in every window */
function AppLanguage({ language, systemLocale, onChange }: { language: string; systemLocale?: string; onChange(value: string): void }) {
  const system = LOCALES.find(l => l.id === systemLocale)?.name ?? 'English'
  return (
    <div className="settings-row">
      <div className="settings-row-copy">
        <SettingsLabel htmlFor="settings-app-language" className="settings-label" data-settings-keywords={settingsWords.appLanguage}>{t('App language')}</SettingsLabel>
      </div>
      <SettingsSelect id="settings-app-language" data-testid="settings-app-language" value={language} onValueChange={onChange} items={[{ value: '', label: t('System language ({name})', { name: system }) }, ...LOCALES.map(l => ({ value: l.id, label: l.name, lang: l.id }))]} />
    </div>
  )
}

function SummaryLanguage() {
  const [language, setLanguage] = useState<string>()
  useEffect(() => { void window.panda.settings.get().then((s) => setLanguage(s.summaryLanguage)) }, [])
  const pick = (value: string) => {
    setLanguage(value)
    void window.panda.settings.setSummaryLanguage(value)
  }
  return (
    <LoadingContent pending={language === undefined}><div className="settings-row">
      <div className="settings-row-copy">
        <SettingsLabel htmlFor="settings-summary-language" className="settings-label">{t('Summary language')}</SettingsLabel>
        <SettingsInfo id="settings-summary-language-description">{t('Used for new summaries and when you write them again.')}</SettingsInfo>
      </div>
      <SettingsSelect id="settings-summary-language" data-testid="settings-summary-language" aria-describedby="settings-summary-language-description" value={language ?? ''} disabled={language === undefined} onValueChange={pick} items={[{ value: '', label: t('Same as the meeting') }, ...LOCALES.map(l => ({ value: l.id, label: l.name, lang: l.id }))]} />
    </div></LoadingContent>
  )
}

type Said = { kind: 'exported'; count: number } | { kind: 'imported'; added: number; skipped: number } | { kind: 'error'; text: string; meetingId?: string }

/** every meeting to one file, and back: for a new Mac or after reinstalling */
function Backup({ onImported, heading = true }: { onImported(): void; heading?: boolean }) {
  const [recording, setRecording] = useState(false)
  const [busy, setBusy] = useState<'export' | 'import' | null>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const exported = (r: BackupExported) => {
    if (r.ok) setSaid({ kind: 'exported', count: r.meetings })
    else if (r.error === 'failed') setSaid({ kind: 'error', text: t("Couldn't save the backup. Pick another place.") })
    else if (r.error === 'unsaved') setSaid({ kind: 'error', text: t("Save your latest note changes before exporting a backup."), meetingId: r.meetingId })
  }
  const imported = (r: BackupImported) => {
    if (r.ok) { onImported(); setSaid({ kind: 'imported', added: r.added, skipped: r.skipped }); return }
    const text = {
      cancelled: '', recording: t('You can import once the recording stops.'),
      newer: t('This backup is from a newer Panda. Update Panda.'),
      invalid: t("That file isn't a Panda backup."),
      damaged: say('This backup is damaged, so nothing was imported. Try another copy of it.', 'Эта резервная копия повреждена, поэтому ничего не импортировано. Попробуйте другую её копию.'),
      failed: t("Couldn't import that backup."),
    }[r.error]
    if (text) setSaid({ kind: 'error', text })
  }
  useEffect(() => {
    let live = true
    const check = () => window.panda.backup.status().then((s) => { if (live) setRecording(s.recording); return s.busy })
    const resume = async () => {
      const busy = await check()
      if (!live || !busy) return
      setBusy(busy)
      const done = await window.panda.backup.running().catch(() => null)
      if (!live) return
      setBusy(null)
      if (done?.what === 'export') exported(done.result)
      else if (done) imported(done.result)
    }
    void resume()
    const off = window.panda.meetings.onChange(() => void check())
    return () => { live = false; off() }
  }, [])
  const exportAll = async () => {
    setBusy('export'); setSaid(null)
    // A failed navigation handoff may still be retained by the renderer rather than main.
    if (!await flushOpenNotes().catch(() => false)) {
      setBusy(null); setSaid({ kind: 'error', text: t("Couldn't save your latest changes. Return to your note.") }); return
    }
    exported(await window.panda.backup.export().catch(() => ({ ok: false, error: 'failed' } as const)).finally(() => setBusy(null)))
  }
  const importAll = async () => {
    setBusy('import'); setSaid(null)
    imported(await window.panda.backup.import().catch(() => ({ ok: false, error: 'failed' } as const)).finally(() => setBusy(null)))
  }
  const pill = 'workspace-button'
  return (
    <>
      {heading && <h2 className="settings-section-heading">{t('Backup')}</h2>}
      <div data-testid="backup" className="settings-group settings-backup">
        <p className="settings-description">{t('You can back up meetings, notes, transcripts and saved audio in one file.')}</p>
        <SettingsActions>
          <button data-testid="backup-export" disabled={!!busy || recording} onClick={() => void exportAll()} className={pill}>
            <Download size={14} aria-hidden="true" className="text-muted" />{busy === 'export' ? t('Exporting…') : t('Export backup')}
          </button>
          <button data-testid="backup-import" disabled={!!busy || recording} onClick={() => void importAll()} className={pill}>
            <Upload size={14} aria-hidden="true" className="text-muted" />{busy === 'import' ? t('Importing…') : t('Import notes')}
          </button>
          {recording && <span data-testid="backup-wait" className="settings-description">{say('You can export and import once the recording stops.', 'Экспорт и импорт будут доступны, когда запись закончится.')}</span>}
        </SettingsActions>
        <div aria-live="polite">
          {said && (
            <SettingsStatus data-testid="backup-said" data-kind={said.kind} className={` ${said.kind === 'error' ? 'text-danger' : 'text-ink'}`}>
              {said.kind === 'exported' && <>
                <span className="flex items-center gap-1.5"><Check size={14} aria-hidden="true" className="text-muted" />{t('Exported {count} meetings', { count: said.count })}</span>
                <button data-testid="backup-show" onClick={() => window.panda.backup.show()} className="ghost-btn">{osWords({ mac: t('Show in Finder'), windows: t('Show in File Explorer'), linux: t('Show in Files') })}</button>
              </>}
              {said.kind === 'imported' && <span className="flex items-center gap-1.5"><Check size={14} aria-hidden="true" className="text-muted" />
                {said.added ? t('Added {count} meetings.', { count: said.added }) : t('Nothing new in this backup.')}
                {said.skipped > 0 && ' ' + t('{count} were already here.', { count: said.skipped })}</span>}
              {said.kind === 'error' && <>{said.text}{said.meetingId && <button data-testid="backup-open-note" className="ghost-btn" onClick={() => window.panda.nav.go(`/note/${said.meetingId}`)}>{t('Open note')}</button>}</>}
            </SettingsStatus>
          )}
        </div>
      </div>
      <AutoExport />
    </>
  )
}

/** a copy of each meeting in a folder of the person's (Obsidian, Dropbox, Google Drive), kept up to date by main */
function AutoExport({ summary = false }: { summary?: boolean } = {}) {
  const [s, setS] = useState<AutoExportState | null>()
  const [busy, setBusy] = useState(false)
  const [earlier, setEarlier] = useState<Earlier>(null)
  useEffect(() => {
    let live = true, pushed = false
    const offState = window.panda.autoExport.onState(next => { pushed = true; setS(next) })
    void window.panda.autoExport.get().then(next => { if (live && !pushed) setS(next) }, () => { if (live && !pushed) setS(null) })
    const offProgress = window.panda.autoExport.onProgress((progress) => setEarlier((s) => earlierStep(s, { progress })))
    return () => { live = false; offState(); offProgress() }
  }, [])
  const act = async (f: () => Promise<AutoExportState>) => {
    setBusy(true)
    try { setS(await f()) } catch (e) { console.warn('auto export setting failed', e) } finally { setBusy(false) }
  }
  const answer = async (save: boolean) => {
    setS((p) => p && { ...p, offerEarlier: false })
    if (save) setEarlier((s) => earlierStep(s, { start: true }))
    const r = await window.panda.autoExport.earlier(save).catch(() => ({ saved: 0, failed: true }))
    setEarlier((s) => earlierStep(s, { finished: save && !r.failed }))
  }
  if (summary) return <SettingsDetailLink section="storage" detail="backup" label={t('Backup')} description={t('Back up your meetings or save copies to a folder.')}
    value={s === null || s?.failed ? t('Unavailable') : s && (s.on ? s.folder?.split(/[\\/]/).filter(Boolean).at(-1) || t('On') : t('Manually'))} />
  const label = t('Save a copy of each meeting to a folder')
  const audioLabel = t('Save audio recordings')
  return (
    <LoadingContent pending={!s} testId="auto-export-loading"><div data-testid="auto-export" className="settings-group">
      <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-label" data-settings-keywords={t('Each meeting is saved as a Markdown file and kept up to date. Works with Obsidian, Dropbox and Google Drive.')}>{label}</span>
          <SettingsInfo id="auto-export-description">{t('Each meeting is saved as a text file and kept up to date. Works with Obsidian, Dropbox and Google Drive.')}</SettingsInfo>
        </div>
        <SettingsToggle data-testid="auto-export-toggle" role="switch" aria-checked={!!s?.on} aria-label={label} aria-describedby="auto-export-description" disabled={!s || busy}
          onClick={() => { if (s) return act(() => window.panda.autoExport.set(!s.on)) }} className="settings-toggle"><span className="settings-toggle-knob" /></SettingsToggle>
      </div>
      {s?.on && s.folder && <div data-testid="auto-export-folder-row" className="settings-row settings-row-inline">
        <div className="settings-row-copy">
          {/* cut at the start, so the folder's own name always shows */}
          <p data-testid="auto-export-folder" onMouseEnter={titleOnOverflow} className="settings-label settings-path"><bdi dir="ltr">{s.folder}</bdi></p>
          {s.failed && <p data-testid="auto-export-failed" role="alert" className="settings-description text-danger">{t("Couldn't save to this folder. Choose another.")}</p>}
        </div>
        <div className="settings-row-actions">
          <button data-testid="auto-export-open" onClick={() => void window.panda.autoExport.open()} className="workspace-button settings-action">{t('Open folder')}</button>
          <button data-testid="auto-export-change" disabled={busy} onClick={() => void act(() => window.panda.autoExport.choose())} className="workspace-button settings-action">{t('Change')}</button>
        </div>
      </div>}
      {s?.on && s.folder && <div data-testid="auto-export-audio-row" className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-label">{audioLabel}</span>
        </div>
        <SettingsToggle data-testid="auto-export-audio-toggle" role="switch" aria-checked={s.audio} aria-label={audioLabel} disabled={busy}
          onClick={() => act(() => window.panda.autoExport.audio(!s.audio))} className="settings-toggle"><span className="settings-toggle-knob" /></SettingsToggle>
      </div>}
      {s?.on && s.folder && !s.failed && s.offerEarlier && <div data-testid="auto-export-earlier" className="settings-row settings-row-inline">
        <div className="settings-row-copy"><span className="settings-label">{t('Save earlier meetings')}</span></div>
        <div className="settings-row-actions">
          <button data-testid="auto-export-earlier-skip" onClick={() => void answer(false)} className="ghost-btn settings-action">{t('Not now')}</button>
          <button data-testid="auto-export-earlier-save" onClick={() => void answer(true)} className="workspace-button settings-action primary">{t('Save')}</button>
        </div>
      </div>}
      {s?.on && s.folder && !s.failed && !s.offerEarlier && earlier && <div className="settings-row settings-row-inline">
        <SettingsStatus data-testid="auto-export-earlier-status">
          {earlier === 'done' ? <><Check size={14} aria-hidden="true" />{t('Earlier meetings saved.')}</> : savingText(earlier)}
        </SettingsStatus>
      </div>}
    </div></LoadingContent>
  )
}

/** AI apps on this Mac using meetings through MCP: reading off until turned on, changes off until turned on too, with what that means */
function AiApps({ heading = true, summary = false }: { heading?: boolean; summary?: boolean } = {}) {
  const [status, setStatus] = useState<McpStatus | null>()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    void window.panda.mcp.status().then(setStatus, () => setStatus(null))
    return window.panda.mcp.onClients((clients) => setStatus((s) => s && { ...s, clients }))
  }, [])
  const change = useSettingSave('ai-apps-retry', useCallback(() => { void window.panda.mcp.status().then(setStatus, () => setStatus(null)) }, []))
  const toggle = () => { if (status) return change.save(async () => {
    const next = await window.panda.mcp.set(!status.enabled)
    setStatus(s => s && { ...s, enabled: next.enabled, command: next.command })
  }) }
  const toggleChanges = () => { if (status) return change.save(async () => {
    const next = await window.panda.mcp.setChanges(!status.changes)
    setStatus(s => s && { ...s, changes: next.changes })
  }, 'ai-apps-changes-retry') }
  const copy = () => { if (status) void navigator.clipboard.writeText(status.command).then(() => setCopied(true)) }
  const on = !!status?.enabled
  if (summary) return <SettingsDetailLink section="connections" detail="ai-apps" label={t('AI apps')} description={t('Choose how AI apps can use your meetings.')}
    value={status === null ? t('Unavailable') : status && (on ? t('On') : t('Off'))} />
  return (
    <>
      {heading && <h2 className="settings-section-heading">{t('AI apps')}</h2>}
      <LoadingContent pending={!status} testId="ai-apps-loading"><div data-testid="ai-apps" className="settings-group">
        <div className="settings-row">
          <div className="settings-row-copy">
            <span className="settings-label">{t('Let AI apps read your meetings')}</span>
            <SettingsInfo>{osWords({ mac: t('Apps on this Mac can read your meetings, notes, transcripts and recordings. If an app uses an online AI, what it reads goes to that AI.'), other: t('Apps on this computer can read your meetings, notes, transcripts and recordings. If an app uses an online AI, what it reads goes to that AI.') })}</SettingsInfo>
          </div>
          <SettingsToggle data-testid="ai-apps-toggle" role="switch" aria-checked={on} aria-label={t('Let AI apps read your meetings')} onClick={toggle} className="settings-toggle">
            <span className="settings-toggle-knob" />
          </SettingsToggle>
        </div>

        {on && status &&
          <div className="settings-row">
            <div className="settings-row-copy">
              <span className="settings-label">{t('Let AI apps make changes')}</span>
              <SettingsInfo>{t('They can file and rename meetings, edit notes, start and stop recording, and bring in meetings from other notes apps. Nothing is deleted for good: removed meetings go to the Trash.')}</SettingsInfo>
            </div>
            <SettingsToggle data-testid="ai-apps-changes-toggle" role="switch" aria-checked={status.changes} aria-label={t('Let AI apps make changes')} onClick={toggleChanges} className="settings-toggle">
              <span className="settings-toggle-knob" />
            </SettingsToggle>
          </div>
        }
        {on && status &&
          <div className="settings-row">
            <div className="settings-row-copy">
              <span className="settings-label">{t('MCP command')}</span>
              <SettingsInfo>{t('Copy this command and add it as a local MCP server in your AI app.')}</SettingsInfo>
              <div className="mt-3 flex min-w-0 items-center gap-2 rounded-md border border-line bg-bg p-1.5">
                <input data-testid="ai-apps-command" data-settings-item aria-label={t('MCP command')} dir="ltr" readOnly value={status.command} className="min-w-0 flex-1 bg-transparent px-2 font-mono text-[12px] text-muted" />
                <button data-testid="ai-apps-copy" onClick={copy} className="workspace-button shrink-0">
                  <Swap show={copied ? 'done' : 'copy'} options={{ copy: <Copy size={14} className="text-muted" />, done: <Check size={14} className="text-muted" /> }} /><SwapText text={copied ? t('Copied') : t('Copy')} widest={t('Copied')} />
                </button>
              </div>
            </div>
          </div>
        }
        {on && status && [...new Set(status.clients)].map(client => <div className="settings-row" data-testid="ai-apps-clients" aria-live="polite" key={client}>
            <span className="settings-label settings-row-copy" data-settings-item>{client}</span>
            <span className="settings-row-status settings-description">{t('Connected')}</span>
        </div>)}
      </div></LoadingContent>
    </>
  )
}

/** The recording preference uses the same switch row as the other meeting settings. */
export function RecordingSetting({ on, disabled, onChange, reveal = false }: { on: boolean; disabled?: boolean; onChange: (on: boolean) => Promise<void>; reveal?: boolean }) {
  const [failed, setFailed] = useState(false)
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!reveal || disabled) return
    row.current?.scrollIntoView({ block: 'center', behavior: 'instant' })
    row.current?.querySelector<HTMLButtonElement>('[role="switch"]')?.focus({ preventScroll: true })
  }, [reveal, disabled])
  return <div ref={row} data-testid="recording-setting" className="settings-row">
    <div className="settings-row-copy">
      <span className="settings-label" data-settings-keywords={settingsWords.keepAudio}>{t('Keep audio recordings after meetings')}</span>
      <SettingsInfo>{t("When off, new meetings' audio is deleted once the summary is saved.")}</SettingsInfo>
      {failed && <p role="alert" className="text-danger text-xs">{t("Couldn't save your changes")}</p>}
    </div>
    <SettingsToggle data-testid="keep-recordings-toggle" role="switch" aria-checked={on} aria-label={t('Keep audio recordings after meetings')}
      disabled={disabled} onClick={async () => {
        setFailed(false)
        try { await onChange(!on) } catch { setFailed(true) }
      }} className="settings-toggle"><span className="settings-toggle-knob" /></SettingsToggle>
  </div>
}
