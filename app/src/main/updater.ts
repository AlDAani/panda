import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { app, BrowserWindow, ipcMain, net } from 'electron'
import { language, onLanguage } from '../shared/i18n'
import { isFake } from './paths'
import { autoUpdateOn, chooseSettings, loadSettings, updateSettings, type Settings } from './settings'
import { hiddenWhenSharing } from './windows'
import { nothingToTell, tellAfter } from './discreet'
import { say } from '../shared/say'
import { Refused } from './updatePlace'
import { macPlace } from './updaterMac'
import { windowsPlace } from './updaterWindows'
import { newer, readRelease, type PandaUpdate, type Release } from '../shared/updateRules'

declare const __PANDA_VERSION__: string
const VERSION = typeof __PANDA_VERSION__ === 'string' ? __PANDA_VERSION__ : '0.0.0'
const FIRST_LOOK_MS = 20_000
const EVERY_MS = 4 * 60 * 60_000
/** The notice of a new version may wait for the end of a call. One waits at most, and only while it is news. */
const FOUND = 'update-found'

const said = (e: unknown) => (e instanceof Error ? e.message : e)
type Saved = Settings & { updateTold?: string; /** the failed update that was told of: when it failed */ updateFailTold?: number }

/** Restart was pressed, and the app is on its way out; held: it turned out that it has to stay */
let leaving = false, held = false
let news = () => {}
/** A recording or a call began or ended: whether Panda can restart for its update is another matter now, and the windows hear of it. */
export const updateNews = () => news()
/** The quit was called off (unsaved notes, a new recording): a later quit is only a quit. */
export const updateCalledOff = () => { if (!leaving) return; leaving = held = false; news() }
/** A recording or a call began while the app was quitting for its update: the app stays, the update waits. */
export function updateWaits(recording: boolean): boolean {
  if (!leaving || held) return held
  if (!recording && !hiddenWhenSharing()) return false
  console.info('PANDA', `a ${recording ? 'recording' : 'call'} began, so the update waits`)
  held = true
  news()
  return true
}

let pretended: Partial<PandaUpdate> | undefined, pressed: string[] = [], told = () => {}
/** Test mode: an update in this state, which a copy that can't update itself never gets to. Nothing is done meanwhile, only noted. */
export function pretendUpdate(v?: Partial<PandaUpdate>) {
  if (!isFake()) return
  pretended = v; pressed = []
  told()
}
/** what was pressed since then */
export const updateActions = (): string[] => [...pressed]

/**
 * New versions: the app asks GitHub for a small file and says when there is one. Nothing is downloaded until the person
 * presses Download, and nothing is replaced until they press Restart.
 */
export function hookPandaUpdates(d: { profile: string; settings: string; recording(): boolean; os?: string; /** panda-system.exe (Windows) */ helper?(): string }) {
  // a test serves its own releases from this computer
  const testFeed = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.PANDA_UPDATE_FEED ?? '') ? process.env.PANDA_UPDATE_FEED : undefined
  const os = d.os ?? process.platform
  const place = os === 'win32' ? windowsPlace(app.isPackaged ? process.execPath : undefined, d.helper ?? (() => ''), d.profile) : macPlace(os === 'darwin' && app.isPackaged ? process.execPath : undefined)
  const { own, remove } = place
  const able = !!own && (!!testFeed || (!isFake() && !process.env.PANDA_USER_DATA))
  const folder = join(d.profile, 'updates'), kept = join(folder, 'ready.json'), failedMark = join(folder, 'failed')

  let state: PandaUpdate['state'] = 'idle', error: PandaUpdate['error'], release: Release | undefined
  /** the last try did not put the new version in place */
  let stuck = false
  let progress = 0, later: string | undefined, fresh: string | undefined, stop: AbortController | undefined
  let looking = false, asked = false, clearing: Promise<void> = Promise.resolve(), armed = false, preparing = false
  /** Why Restart has to wait, asked anew each time: it goes when the recording or the call does. */
  const blocked = (): PandaUpdate['blocked'] => (state !== 'ready' ? undefined
    // a restart would cut the recording off, and in a call open a window on a screen that may be shared
    : d.recording() ? 'recording' : hiddenWhenSharing() ? 'call' : stuck ? 'place' : undefined)
  const real = (): PandaUpdate => ({
    version: VERSION, able, on: autoUpdateOn(loadSettings(d.settings)), state, error, blocked: blocked(), next: release?.version, size: release?.size,
    notes: language() === 'ru' ? release?.notes?.ru ?? release?.notes?.en : release?.notes?.en,
    preparing: state === 'ready' && (preparing || (leaving && !held)) || undefined,
    progress: state === 'downloading' ? progress : undefined, later: !!release && later === release.version,
    ...(os === 'win32' && release ? { room: place.room(release).bytes } : {}),
  })
  const status = (): PandaUpdate => (pretended ? { ...real(), able: true, ...pretended } : real())
  const send = () => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('panda:update', status()) }
  const set = (s: PandaUpdate['state'], e?: PandaUpdate['error']) => {
    if (s !== 'ready') stuck = false
    // it is being downloaded, is here already, or was withdrawn
    if (s === 'downloading' || s === 'ready' || s === 'latest') nothingToTell(FOUND)
    state = s; error = e; send()
  }
  told = send
  // what a release says of itself is there in both languages
  onLanguage(send)
  news = () => { if (state === 'ready') send() }
  const clear = () => (clearing = clearing.then(() => (existsSync(folder) ? remove(folder) : undefined)))

  const check = async (byHand: boolean) => {
    // a card that was put away comes back with the answer
    if (byHand) { asked = true; nothingToTell(FOUND); if (later) { later = undefined; send() } }
    if (!able || stop || leaving) { asked = false; return }
    // a version that is known stays in view while it is looked up again; why its download failed is no answer to this question
    if (asked && state !== 'ready') { if (!release) set('checking'); else if (state === 'error') set('available') }
    // a look that is under way already answers for this press too
    if (looking) return
    looking = true
    // a download that began meanwhile goes by what it was told, and this answer is only for the next look
    const stale = () => !!stop || leaving
    try {
      // asked for in the first seconds: what is downloaded already must not be offered for download again
      if (!resumed) await resumeOnce()
      const res = await net.fetch(place.list(testFeed), { cache: 'no-store', signal: AbortSignal.timeout(20_000) })
      const found = res.ok ? readRelease(await res.json()) : undefined
      if (stale()) return
      // no release yet
      if (res.status === 404) { if (state !== 'ready') { release = undefined; set('latest') } return }
      if (!found) throw new Error(`the list of versions answered ${res.status}`)
      const ready = state === 'ready'
      if (ready && found.version === release?.version && found.sha256 === release.sha256) return
      // the version that was downloaded has been withdrawn, or a later one is out
      if (ready) { fresh = undefined; void clear() }
      if (!newer(found.version, VERSION)) { release = undefined; set('latest'); return }
      const same = release?.version === found.version && release.sha256 === found.sha256
      release = found
      // a failed download keeps its message until it is tried again, or another version is out
      if (same && state === 'error' && error !== 'offline' && !asked) { send(); return }
      set('available')
      const s = loadSettings(d.settings) as Saved
      if (s.updateTold === found.version) return
      // seen in the dialog, it is no news either: put away there, it is not announced at the next look
      updateSettings(d.settings, { updateTold: found.version } as Partial<Settings>)
      if (asked) return
      tellAfter({ key: FOUND, title: say(`Panda ${found.version} is available`, `Вышла Panda ${found.version}`), body: say('Click to see what’s new.', 'Нажмите, чтобы посмотреть, что нового.'), to: 'updates' })
    } catch (e) {
      console.warn('PANDA', 'looking for a new version failed', said(e))
      if (stale() || state === 'ready') return
      // a version that is known already stays on offer; unasked, it stays quiet and tries again later
      if (asked) { if (release) set('available'); else set('error', 'offline') }
    } finally { looking = asked = false }
  }

  const download = async () => {
    const r = release
    if (!able || !own || !r || stop || (state !== 'available' && state !== 'error')) return
    const abort = stop = new AbortController()
    // its progress and its end are told on the card
    later = undefined
    const dir = join(folder, r.version), file = join(dir, place.file)
    progress = 0; set('downloading')
    let result: [PandaUpdate['state'], PandaUpdate['error']?] = ['ready']
    // what a failure means: until the whole file is here it is the line, after that the file
    let failure: PandaUpdate['error'] = 'download'
    try {
      await place.allowed(r)
      await clear(); mkdirSync(dir, { recursive: true })
      const room = place.room(r), free = (path: string) => { const disk = statfsSync(path); return disk.bavail * disk.bsize }
      if ([dir, ...room.places].some((path) => free(path) < room.bytes)) throw new Refused('space', 'not enough room on the disk')
      const hash = createHash('sha256')
      let got = 0, told = 0, quiet: NodeJS.Timeout | undefined
      // a line that went dead says nothing for ever
      const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => abort.abort(new Error('nothing came for a minute')), 60_000) }
      try {
        alive()
        const res = await net.fetch(place.asset(r.version, testFeed), { cache: 'no-store', signal: abort.signal })
        if (!res.ok || !res.body) throw new Refused('download', `the download answered ${res.status}`)
        const count = new Transform({ transform(bytes: Buffer, _enc, next) {
          alive()
          got += bytes.length
          if (got > r.size) { next(new Refused('damaged', 'the download is longer than it should be')); return }
          hash.update(bytes)
          if (Date.now() - told > 250) { told = Date.now(); progress = got / r.size; send() }
          next(null, bytes)
        } })
        await pipeline(Readable.fromWeb(res.body as unknown as ReadableStream), count, createWriteStream(file), { signal: abort.signal })
      } catch (e) { throw e instanceof Refused ? e : new Refused((e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'space' : 'download', String(said(e))) } finally { clearTimeout(quiet) }
      if (got < r.size) throw new Refused('download', 'the download broke off')
      failure = 'damaged'
      if (hash.digest('hex') !== r.sha256) throw new Refused('damaged', 'the download is not what was released')
      progress = 1; send()
      const checked = await place.ready(file, r, abort.signal)
      abort.signal.throwIfAborted()
      writeFileSync(kept, JSON.stringify(r))
      fresh = checked
    } catch (e) {
      await clear()
      const cancelled = abort.signal.aborted && abort.signal.reason === 'cancelled'
      if (!cancelled) console.warn('PANDA', 'the update was not downloaded', said(e))
      result = cancelled ? ['available'] : ['error', e instanceof Refused ? e.why : failure]
    }
    stop = undefined
    set(...result)
  }

  /** a recording or a call is on just now; the windows hear of it when it begins (updateNews) */
  const busy = () => d.recording() || hiddenWhenSharing()
  const fail = () => { stuck = true; send() }
  const quit = () => {
    leaving = true
    send()
    if (!armed) app.once('will-quit', swap)
    armed = true
    // quits as from the menu: notes are saved first, and it may still be called off
    app.quit()
  }
  const restart = () => {
    const r = release
    if (state !== 'ready' || !fresh || !own || leaving || preparing || busy()) return
    if (stuck) { stuck = false; send() }
    if (!place.replaceable()) return fail()
    if (!place.prepare || !r) return quit()
    // the whole installer is read again and its helper started once: with a scanner looking on, that takes a while
    preparing = true
    send()
    return place.prepare(fresh, r, folder).then(() => {
      preparing = false
      // meanwhile a recording or a call may have begun, or another version may have taken its place
      if (state === 'ready' && fresh && release === r && !busy()) quit()
      else send()
    }, async (e) => {
      preparing = false
      if (state !== 'ready' || release !== r) { send(); return }
      console.warn('PANDA', 'the update can not be put in place', said(e))
      if (!(e instanceof Refused)) return fail()
      fresh = undefined
      await clear()
      set('error', e.why)
    })
  }
  const swap = () => {
    armed = false
    if (!leaving || !fresh || !own || !existsSync(fresh)) return
    place.swap({ fresh, folder, failed: failedMark, profile: d.profile, test: !!testFeed })
  }

  ipcMain.handle('panda:update-status', status)
  const press = (name: string, does: () => unknown) => ipcMain.handle(`panda:update-${name}`, () => { if (pretended) { pressed.push(name); return } return does() })
  press('check', () => check(true))
  press('download', () => { void download() })
  press('cancel', () => { stop?.abort('cancelled') })
  press('restart', restart)
  press('later', () => { later = release?.version; nothingToTell(FOUND); send() })
  ipcMain.handle('panda:update-on', (_e, on: unknown) => {
    if (pretended) { pressed.push('on'); return status() }
    if (typeof on === 'boolean') { chooseSettings(d.settings, { autoUpdate: on ? undefined : false }); send(); if (on) void check(false) }
    return status()
  })
  const tellFailed = (version: string) => {
    if (!place.tellFailure) return
    const at = statSync(failedMark).mtimeMs
    if ((loadSettings(d.settings) as Saved).updateFailTold === at) return
    console.warn('PANDA', 'the update did not go in:', readFileSync(failedMark, 'utf8').slice(0, 300))
    updateSettings(d.settings, { updateFailTold: at } as Partial<Settings>)
    tellAfter(place.tellFailure(version))
  }
  // downloaded before the last quit: still there, so it is offered again without another download
  const resume = async () => {
    const r = existsSync(kept) ? readRelease(JSON.parse(readFileSync(kept, 'utf8'))) : undefined
    if (!r || !newer(r.version, VERSION)) return
    const found = await place.usable(join(folder, r.version), r)
    // meanwhile a later version was found, or is being downloaded
    if (stop || (release && release.version !== r.version)) return
    release = r; fresh = found
    if (existsSync(failedMark)) { stuck = true; tellFailed(r.version) }
    set('ready')
  }
  let resuming: Promise<void> | undefined, resumed = false
  const resumeOnce = () => (resuming ??= resume().catch((e) => console.warn('PANDA', 'the downloaded update is not usable', said(e))).then(() => { resumed = true }))
  if (!able) return
  const look = () => { if (autoUpdateOn(loadSettings(d.settings))) void check(false) }
  setTimeout(() => { void resumeOnce().then(look) }, testFeed ? 500 : FIRST_LOOK_MS)
  setInterval(look, EVERY_MS)
  // the new version has been running for a while, so the old one and what came with it can go
  setTimeout(() => { void resumeOnce().then(() => { if (!stop && !leaving && state !== 'ready') void clear() }) }, 60_000)
}
