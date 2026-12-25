import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hookPreferences } from '../src/main/preferences'
import { loadSettings, updateSettings } from '../src/main/settings'

const handlers = vi.hoisted(() => new Map<string, Function>())
vi.mock('electron', () => ({ app: { getPreferredSystemLanguages: () => ['en-US'] },
  ipcMain: { handle: (channel: string, fn: Function) => handlers.set(channel, fn) }, BrowserWindow: { getAllWindows: () => [] }, nativeTheme: {} }))
let dir: string
afterEach(() => { rmSync(dir, { recursive: true, force: true }); handlers.clear() })

it('defaults to detection on, persists off across launches and only signals successful changes', () => {
  dir = mkdtempSync(join(tmpdir(), 'panda-prefs-'))
  const file = join(dir, 'settings.json')
  const deps = { file, permissions: {} as Parameters<typeof hookPreferences>[0]['permissions'], ask: false,
    setLogin: vi.fn(), setTrayVisible: vi.fn(), setShowNextMeeting: vi.fn(), setDockVisible: vi.fn(),
    loginOn: () => false, macName: () => '', relaunch: () => false }
  const changed = vi.fn()
  const { read } = hookPreferences({ ...deps, detectionChanged: changed })
  const set = (value: unknown) => handlers.get('settings:meeting-reminders')!({}, value)
  expect(read().detectMeetingsAutomatically).toBe(true)
  set('false')
  set('on-call')
  expect(changed).not.toHaveBeenCalled()
  set('off')
  expect(changed).toHaveBeenCalledWith(false)
  // both keys: an older build reads only the second
  expect(loadSettings(file)).toEqual({ meetingReminders: 'off', detectMeetingsAutomatically: false })
  const reopened = hookPreferences({ ...deps, detectionChanged: changed })
  expect(reopened.read().detectMeetingsAutomatically).toBe(false)
  set('on-call')
  expect(changed.mock.calls).toEqual([[false], [true]])
  expect(loadSettings(file)).toEqual({ meetingReminders: 'on-call' })
})

it('migrates the boolean, validates timing values and keeps the old key in step', () => {
  dir = mkdtempSync(join(tmpdir(), 'panda-prefs-'))
  const file = join(dir, 'settings.json')
  const deps = { file, permissions: {} as Parameters<typeof hookPreferences>[0]['permissions'], ask: false,
    setLogin: vi.fn(), setTrayVisible: vi.fn(), setShowNextMeeting: vi.fn(), setDockVisible: vi.fn(),
    loginOn: () => false, macName: () => '', relaunch: () => false }
  const prefs = hookPreferences(deps)
  expect(prefs.read()).toMatchObject({ liveTranscript: true, transcriptionTiming: 'live', summaryTiming: 'after-call' })
  updateSettings(file, { liveTranscript: false })
  expect(prefs.read()).toMatchObject({ liveTranscript: false, transcriptionTiming: 'after-call' })
  for (const value of [null, true, 'later', {}]) {
    expect(prefs.setTranscriptionTiming(value)).toBe(false)
    expect(prefs.setSummaryTiming(value)).toBe(false)
  }
  prefs.setTranscriptionTiming('manual');prefs.setSummaryTiming('manual')
  expect(hookPreferences(deps).read()).toMatchObject({ liveTranscript: false, transcriptionTiming: 'manual', summaryTiming: 'manual' })
  expect(loadSettings(file).liveTranscript).toBe(false)
  prefs.setTranscriptionTiming('live')
  expect(loadSettings(file).liveTranscript).toBeUndefined()
  expect(prefs.read()).toMatchObject({ liveTranscript: true, transcriptionTiming: 'live', summaryTiming: 'manual' })
  prefs.setTranscriptionTiming('after-call')
  expect(prefs.read()).toMatchObject({ liveTranscript: false, transcriptionTiming: 'after-call' })
  expect(loadSettings(file).liveTranscript).toBe(false)
})

it('migrates detection without opting anyone into advance reminders and validates the new mode', async () => {
  dir = mkdtempSync(join(tmpdir(), 'panda-prefs-'))
  const file = join(dir, 'settings.json'), changed = vi.fn()
  const { read } = hookPreferences({ file, permissions: { request: vi.fn(async () => 'granted') } as unknown as Parameters<typeof hookPreferences>[0]['permissions'], ask: false,
    setLogin: vi.fn(), setTrayVisible: vi.fn(), setShowNextMeeting: vi.fn(), setDockVisible: vi.fn(), detectionChanged: changed,
    loginOn: () => false, macName: () => '', relaunch: () => false })
  expect(read().meetingReminders).toBe('on-call')
  updateSettings(file, { detectMeetingsAutomatically: false })
  expect(read().meetingReminders).toBe('off')
  const set = (value: unknown) => handlers.get('settings:meeting-reminders')!({}, value)
  for (const value of [true, null, {}, 'before', '']) set(value)
  expect(read().meetingReminders).toBe('off')
  expect(changed).not.toHaveBeenCalled()
  await set('before-calendar')
  expect(read()).toMatchObject({ meetingReminders: 'before-calendar', detectMeetingsAutomatically: true })
  expect(loadSettings(file).meetingReminders).toBe('before-calendar')
  set('on-call')
  expect(changed.mock.calls).toEqual([[true], [true]])
  set('off')
  expect(read()).toMatchObject({ meetingReminders: 'off', detectMeetingsAutomatically: false })
  set('on-call')
  expect(read().meetingReminders).toBe('on-call')
})

it('asks for notification permission when switching to advance reminders and still saves a denied choice', async () => {
  dir = mkdtempSync(join(tmpdir(), 'panda-prefs-'))
  const file = join(dir, 'settings.json'), request = vi.fn(async () => 'denied'), changed = vi.fn()
  const { read } = hookPreferences({ file, permissions: { request } as unknown as Parameters<typeof hookPreferences>[0]['permissions'], ask: false,
    setLogin: vi.fn(), setTrayVisible: vi.fn(), setShowNextMeeting: vi.fn(), setDockVisible: vi.fn(), detectionChanged: changed,
    loginOn: () => false, macName: () => '', relaunch: () => false })
  const set = (value: unknown) => handlers.get('settings:meeting-reminders')!({}, value)
  await set('invalid'); await set('off'); await set('on-call')
  expect(request).not.toHaveBeenCalled()
  const saving = set('before-calendar')
  expect(request).toHaveBeenCalledExactlyOnceWith('notifications')
  expect(read().meetingReminders).toBe('on-call')
  await saving
  expect(read().meetingReminders).toBe('before-calendar')
  await set('before-calendar')
  expect(request).toHaveBeenCalledOnce()
})

it.each(['off', 'on-call'] as const)('does not overwrite a later %s choice when a permission prompt finishes', async choice => {
  dir = mkdtempSync(join(tmpdir(), 'panda-prefs-'))
  let resolve!: (access: string) => void
  const request = () => new Promise<string>(done => { resolve = done })
  const { read } = hookPreferences({ file: join(dir, 'settings.json'), permissions: { request } as unknown as Parameters<typeof hookPreferences>[0]['permissions'], ask: false,
    setLogin: vi.fn(), setTrayVisible: vi.fn(), setShowNextMeeting: vi.fn(), setDockVisible: vi.fn(),
    loginOn: () => false, macName: () => '', relaunch: () => false })
  const set = (value: unknown) => handlers.get('settings:meeting-reminders')!({}, value)
  const waiting = set('before-calendar')
  await set(choice)
  resolve('granted'); await waiting
  expect(read().meetingReminders).toBe(choice)
})

it.each(['darwin', 'win32', 'linux'])('reads capture protection from the settings, off by default, on %s', os => {
  dir = mkdtempSync(join(tmpdir(), 'panda-prefs-'))
  const file = join(dir, 'settings.json')
  const deps = { os, file, permissions: {} as Parameters<typeof hookPreferences>[0]['permissions'], ask: false,
    setLogin: vi.fn(), setTrayVisible: vi.fn(), setShowNextMeeting: vi.fn(), setDockVisible: vi.fn(),
    loginOn: () => false, macName: () => '', relaunch: () => false }
  const { read } = hookPreferences(deps)
  expect(read().hideWhenSharing).toBe(false)
  updateSettings(file, { hideWhenSharing: true })
  // nor hide in any other way; elsewhere hiding without a mode is Soft hide
  expect(read().mode).toBe(os === 'linux' ? 'off' : 'soft')
  // Linux can't keep a window out of a share, whatever is saved
  expect(read().hideWhenSharing).toBe(os !== 'linux')
  updateSettings(file, { hideWhenSharing: undefined })
  expect(read().hideWhenSharing).toBe(false)
})


it('saves dictionary words and aliases atomically and keeps the custom-word API compatible', () => {
  dir = mkdtempSync(join(tmpdir(), 'panda-prefs-'))
  const file = join(dir, 'settings.json')
  updateSettings(file, { jargon: ['Quillpad'], theme: 'dark' })
  const prefs = hookPreferences({ file, permissions: {} as Parameters<typeof hookPreferences>[0]['permissions'], ask: false,
    setLogin() {}, setTrayVisible() {}, setShowNextMeeting() {}, setDockVisible() {}, loginOn: () => false, macName: () => '', relaunch: () => false })
  const save = (value: unknown) => handlers.get('settings:dictionary')!({}, value)
  expect(prefs.read().dictionary).toEqual([{ word: 'Quillpad', heardAs: [] }])
  const entries = [{ word: 'Quillpad', heardAs: ['cool pad'] }]
  expect(save(entries)).toEqual({ entries })
  const saved = loadSettings(file)
  expect(saved).toEqual({ theme: 'dark', jargon: ['Quillpad'], heardAs: [{ from: 'cool pad', to: 'Quillpad' }] })
  expect(save([...entries, { word: 'Other', heardAs: ['COOL PAD'] }])).toEqual({ error: 'duplicate' })
  expect(save(null)).toEqual({ error: 'invalid' })
  expect(loadSettings(file)).toEqual(saved)
  prefs.setJargon(['Quillpad', 'Zimora'])
  expect(prefs.read().dictionary).toEqual([...entries, { word: 'Zimora', heardAs: [] }])
  prefs.setJargon(['Zimora'])
  expect(prefs.read().dictionary).toEqual([{ word: 'Zimora', heardAs: [] }])
  expect(save([])).toEqual({ entries: [] })
  expect(loadSettings(file)).toEqual({ theme: 'dark' })
})

it('what is chosen on the page of the hiding and can’t be saved is said to have failed, and Panda does not act on it', () => {
  dir = mkdtempSync(join(tmpdir(), 'panda-prefs-'))
  const file = join(dir, 'settings.json'), acts = { setLogin: vi.fn(), setTrayVisible: vi.fn(), setShowNextMeeting: vi.fn(), setDockVisible: vi.fn(), recordingIndicatorChanged: vi.fn() }
  for (const [os, channel, value] of [['darwin', 'settings:next-meeting', false], ['darwin', 'settings:login', true], ['darwin', 'settings:recording-indicator', 'off'], ['darwin', 'settings:visibility', 'menu-bar'], ['linux', 'settings:menu-bar', false]] as const) {
    hookPreferences({ file, os, permissions: {} as Parameters<typeof hookPreferences>[0]['permissions'], ask: false, loginOn: () => false, macName: () => '', relaunch: () => false, ...acts })
    const set = () => handlers.get(channel)!({}, value)
    // the file can't be read just now
    writeFileSync(file, '{'); expect(set, channel).toThrow(/not saved/)
    for (const [name, act] of Object.entries(acts)) expect(act, `${channel} ${name}`).not.toHaveBeenCalled()
    writeFileSync(file, '{}'); expect(set, channel).not.toThrow(); expect(Object.values(acts).some(act => act.mock.calls.length), channel).toBe(true)
    for (const act of Object.values(acts)) act.mockClear()
  }
})
