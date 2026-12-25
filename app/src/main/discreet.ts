import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { heldFile, heldNow, START_TRIES } from './heldFile'
import { app, Notification } from 'electron'
import type { CalEvent, Helper } from './calendar'
import type { Reading } from './detectSignals'
import type { Elsewhere } from './database'
import { isFake } from './paths'
import { loadSettings, settingsKnown, updateSettings, type Settings } from './settings'
import { discreet, hiddenWhenSharing, stealthy } from './windows'
import { autoGate } from './auto'
import { callLog, type Missed } from './calls'
import { createNotices, type Notice } from './notices'
import { eventNow } from './rules'
import { say } from '../shared/say'
import { settingsDetailRoute, settingsRoute } from '../shared/routes'
import { firstKeys, shortcutLabel } from '../shared/dictation'
import { signalAgain, signalFailed, signalOn } from './signals'

/**
 * What the app does while it is not to be seen (visibility.ts has the modes). Marking the windows as protected
 * is not enough: macOS 15.4 and later may show protected windows in a share all the same.
 */

/** An answer that may take long (a browser, a calendar on the network) must not hold up the next look at the mic. */
export function within<T>(answer: Promise<T>, ms = 3000): Promise<T | undefined> {
  if (!discreet()) return answer
  let timer: NodeJS.Timeout | undefined
  return Promise.race([answer, new Promise<undefined>((r) => { timer = setTimeout(r, ms, undefined) })]).finally(() => clearTimeout(timer))
}
/** For the Mac helper: speak only to an app that may be spoken to already, never raise the Mac's question now. */
export const quietly = (): string[] => (discreet() ? ['--quiet'] : [])

/**
 * Settings that cannot be read are set aside before anything is written over them. Those that another program holds
 * (Windows: a backup, a scanner) are as good as before: they are left alone. false: they are held still, after about
 * ten seconds. Nothing may go on without them then (settingsHeld.ts).
 */
export function keepBroken(file: string, os: string = process.platform, tries = START_TRIES): boolean {
  if (!existsSync(file)) return true
  let text = ''
  try { text = heldNow(() => readFileSync(file, 'utf8'), os, tries) } catch (e) {
    if (heldFile(e, os)) { console.warn('PANDA', 'another program holds the settings', e); return false }
  }
  try { const s: unknown = JSON.parse(text); if (s && typeof s === 'object' && !Array.isArray(s)) { settingsKnown(file, text); return true } } catch { /* not readable */ }
  let kept = `${file}.broken`
  try {
    // a file nobody may read can't be copied either, but it can be moved
    try { copyFileSync(file, kept) } catch { kept += `-${Date.now()}`; renameSync(file, kept) }
    writeFileSync(file, '{}')
    console.warn('PANDA', `the settings could not be read; they are kept in ${basename(kept)}`)
  } catch (e) { console.warn('PANDA', 'the settings can not be read or set aside, so none are saved', e) }
  return true
}
let welcomed = false
/** The first run is not over yet. */
export const onboardingLeft = (file: string): boolean => !(welcomed ||= loadSettings(file).welcomed === true)

/** First launch: hiding is on (soft, visibility.ts), and recording and the window have shortcuts, since nothing on screen starts them during a call. */
export function seedDiscreet(file: string, os: string = process.platform) {
  const s = loadSettings(file) as Settings & { discreetSeeded?: boolean }
  if (s.discreetSeeded) return
  const keys = firstKeys(os)
  const seed: Partial<Settings> & { discreetSeeded: boolean; pandaSoftTold: boolean } = {
    // it never was any other way here, so there is no change to tell of
    discreetSeeded: true, hideWhenSharing: true, pandaSoftTold: true,
    recordingShortcut: s.recordingShortcut ?? keys.record, openShortcut: s.openShortcut ?? keys.open,
  }
  updateSettings(file, seed)
}

let notices: ReturnType<typeof createNotices> | undefined
/** of those in the list by the clock (Windows): the oldest make way */
const KEPT = 20
/** go: where a click leads, a route or 'updates' */
export function hookNotices(profile: string, go: (to: string) => void, os: string = process.platform) {
  // one that nothing holds on to is collected, and a click on it does nothing
  const shown = new Set<Notification>()
  const show = (n: Notice) => {
    console.info('PANDA', `notice after ${Math.round((Date.now() - n.at) / 1000)} s`)
    if (isFake() || process.env.PANDA_BACKGROUND === '1' || !Notification.isSupported()) return
    // said long after it happened, it needs its time
    const late = Date.now() - n.at > 60_000 ? `${new Date(n.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ` : ''
    const note = new Notification({ title: n.title, body: late + n.body, silent: true })
    shown.add(note)
    // Windows says "close" when it only moves to the list by the clock, where it can be clicked for days
    if (os === 'win32') { if (shown.size > KEPT) shown.delete([...shown][0]) } else note.on('close', () => shown.delete(note))
    note.on('click', () => { shown.delete(note); const to = n.to ?? (n.meetingId && `/note/${n.meetingId}`); if (to) go(to) })
    note.show()
  }
  // just started, the app has not looked yet whether a call is on; on its way out, it has no time to say anything
  let looked = false, leaving = false
  notices = createNotices({ file: join(profile, 'panda-notices.json'), hidden: () => !looked || leaving || hiddenWhenSharing(), show })
  setTimeout(() => { looked = true; notices?.release() }, 15_000)
  callLog.hook({ on: discreet, repeats: stealthy, signal: signalAgain, missed: tellMissed })
  app.on('will-quit', () => { leaving = true; callLog.flush() })
}
/** Now, or once the call is over */
export const tellAfter = (n: Omit<Notice, 'at'>) => notices?.tell(n)
/** It is no longer so: a notice of this kind that waits is not said any more */
export const nothingToTell = (key: string) => notices?.drop(key)
export function tellShortcutTaken(accelerator: string, opens = false, os: string = process.platform) {
  const keys = shortcutLabel(accelerator, os === 'darwin')
  tellAfter({
    title: opens ? say('The shortcut that opens Panda doesn’t work', 'Сочетание клавиш, которое открывает Panda, не работает') : say('The recording shortcut doesn’t work', 'Сочетание клавиш записи не работает'),
    body: say(`${keys} is taken. Click to pick other keys.`, `${keys} уже занято. Нажмите, чтобы выбрать другое.`), to: settingsDetailRoute('general', 'keyboard-shortcuts'),
  })
}
const UNSAVED = 'mode-unsaved'
/** The mode picked in the icon's menu could not be written down (a full disk, a file another program holds) */
export const tellUnsavedMode = () => tellAfter({ key: UNSAVED, title: say('Visibility was not changed', 'Видимость не изменилась'),
  body: say('Panda couldn’t save its settings. Click to choose again.', 'Panda не смогла сохранить настройки. Нажмите, чтобы выбрать ещё раз.'), to: settingsRoute('visibility') })
/** and then it could */
export const modeSaved = () => nothingToTell(UNSAVED)
/**
 * An older Panda kept notes apart from this library (database.ts). Said when something was written there since the last
 * look, so what the person deletes or changes here never brings it up again.
 */
export function tellElsewhere(file: string, look: (seen?: string) => Elsewhere | undefined) {
  const seen = (loadSettings(file) as Settings & { elsewhereSeen?: Pick<Elsewhere, 'files' | 'state'> }).elsewhereSeen
  const found = look(seen?.files)
  if (!found) return
  updateSettings(file, { elsewhereSeen: { files: found.files, state: found.state } } as Partial<Settings>)
  if (seen?.state === found.state || !found.missing && !found.changed) return
  // both copies share the profile, and so only one of them can be open
  const bring = say('They are safe. To bring them here, quit this Panda, open the older copy, export a backup in Settings, quit it, then import the file here.',
    'Они целы. Чтобы перенести их сюда, завершите Panda, откройте старую копию, в настройках нажмите «Экспорт копии», завершите её и импортируйте файл здесь.')
  // an import adds what is not here and changes nothing that is
  const stays = say('Notes that are in both but differ stay here as they are.', 'Заметки, которые есть в обеих копиях, но различаются, здесь останутся как есть.')
  tellAfter(found.missing ? { title: say('Some of your notes are in an older copy of Panda', 'Часть заметок осталась в старой копии Panda'), body: found.changed ? `${bring} ${stays}` : bring }
    // the copy may just as well be behind: a profile copied while Panda ran has there what was here before
    : { title: say('Some notes differ in an older copy of Panda', 'Часть заметок в старой копии Panda отличается'),
      body: say('All of them are here too. The text in the older copy may be older or newer. An import changes nothing here. To compare, quit this Panda and open the older copy.',
        'Все они есть и здесь. Текст в старой копии может быть и старее, и новее. Импорт здесь ничего не изменит. Чтобы сравнить, завершите Panda и откройте старую копию.') })
}
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
function tellMissed(m: Missed) {
  const when = `${clock(m.from)}–${clock(m.to)}`
  console.info('PANDA', `not recorded: ${m.app} for ${Math.round((m.to - m.from) / 60_000)} min, known=${m.known}`)
  tellAfter(m.known
    ? { title: say('A call was not recorded', 'Звонок не записан'), body: `${m.app}, ${when}` }
    : { title: say('Was that a call? It was not recorded', 'Это был звонок? Он не записан'), body: say(`${m.app} used the microphone, ${when}`, `${m.app}: микрофон был занят, ${when}`) })
}

/** The call is over, and so is its recording: what was kept back meanwhile (the music) may go on. */
const backListeners: Array<() => void> = []
export const onCallsOver = (fn: () => void) => { backListeners.push(fn) }

let splitting = false
/** Between the two recordings nothing of the app comes back, and the music stays paused. */
export const isSplitting = () => splitting
let splitAt = -Infinity
/**
 * Another call began while the last one was still being recorded: it gets a note of its own. The new recording starts at
 * once, so nothing of the call is lost while the old one is put away.
 */
export async function splitRecording(d: { paused: boolean; stop(): void; start(): Promise<{ id: string } | { error: string }> | undefined; done(): void }) {
  // whatever goes wrong below, the call goes on: it is offered again
  callLog.broke()
  // paused by hand, it is not switched on again by itself: the new call is only offered
  if (d.paused) {
    splitting = true
    try { d.stop() } finally { splitting = false; d.done() }
    autoGate.block()
    return
  }
  splitting = true
  try {
    d.stop(); splitAt = Date.now()
    const r = await d.start()
    if (!r || 'error' in r) { splitAt = -Infinity; signalFailed() } else callLog.broke(false)
  } catch (e) { splitAt = -Infinity; console.error('PANDA', 'the next call is not recorded', e); signalFailed() } finally { splitting = false; d.done() }
}
/** The shortcut, pressed for a call that has just got its recording by itself: it stays, and says so. */
export function keepsSplit(now = Date.now()): boolean {
  if (!discreet() || now - splitAt > 20_000) return false
  signalOn()
  return true
}

/** A recording started by its shortcut gets the calendar's title and people, as one started from the card does. */
export async function linkCall(d: { id: string; read(): Promise<Pick<Reading, 'events'>>; now(): number; free(e: CalEvent): boolean; link(id: string, e: CalEvent): unknown }) {
  try {
    const event = eventNow((await d.read()).events, d.now())
    if (event && d.free(event)) d.link(d.id, event)
  } catch (e) { console.warn('PANDA', 'the calendar event was not found', e) }
}

/** The call and its recording are over: what was kept back is said, and the music goes on. */
export function callsOver() {
  notices?.release()
  for (const fn of backListeners) fn()
}

/**
 * The Mac asks once per browser and music player whether this app may talk to it, in a dialog with the app's name. Asked
 * when the person comes to the window, one app at a time, it does not come up in the middle of a call.
 */
export function askAutomationEarly(helper: Helper, ready: () => boolean) {
  if (process.platform !== 'darwin') return
  let asking = false, last = 0
  app.on('browser-window-focus', () => {
    if (asking || hiddenWhenSharing() || !ready() || Date.now() - last < 60_000) return
    asking = true; last = Date.now()
    void helper(['media-auth']).catch(() => {}).finally(() => { asking = false })
  })
}
