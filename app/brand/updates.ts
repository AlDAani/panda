import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, createWriteStream, existsSync, mkdirSync, readFileSync, statfsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { promisify } from 'node:util'
import { app, BrowserWindow, ipcMain, net } from 'electron'
import { language } from '../src/shared/i18n'
import { isFake } from '../src/main/paths'
import { autoUpdateOn, loadSettings, updateSettings, type Settings } from '../src/main/settings'
import { hiddenWhenSharing } from '../src/main/windows'
import { tellAfter } from './discreet'
import { say } from './say'
import SWAP from './swap.sh?raw'
import { appBundle, downloadUrl, LATEST, newer, readRelease, type PandaUpdate, type Release } from './updateRules'

declare const __PANDA_VERSION__: string
const VERSION = typeof __PANDA_VERSION__ === 'string' ? __PANDA_VERSION__ : '0.0.0'
const FIRST_LOOK_MS = 20_000
const EVERY_MS = 4 * 60 * 60_000
/** the download, the unpacked app and the old one, side by side */
const ROOM = 1.5 * 1024 ** 3

const run = promisify(execFile)
/** Not fs.rm: Electron's takes an app.asar for a folder, and stumbles over it. */
const remove = async (path: string) => { await run('/bin/rm', ['-rf', path]).catch((e) => console.warn('PANDA', 'an old download could not be removed', e.message)) }
const said = (e: unknown) => (e instanceof Error ? e.message : e)
type Saved = Settings & { updateTold?: string }
class Refused extends Error { constructor(readonly why: NonNullable<PandaUpdate['error']>, message: string) { super(message) } }

/** Who must have signed a new version: whoever signed this one, when that was a certificate. A copy signed without one can't ask for more than a sound signature. */
async function signerOf(bundle: string): Promise<string | undefined> {
  const { stdout, stderr } = await run('/usr/bin/codesign', ['-d', '-r-', bundle])
  const rule = /designated => (.+)/.exec(stdout + stderr)?.[1]?.trim()
  return rule && !rule.startsWith('cdhash') ? rule : undefined
}
const infoOf = async (bundle: string) => JSON.parse((await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', join(bundle, 'Contents', 'Info.plist')])).stdout)
async function checkApp(fresh: string, own: string, version: string) {
  const signer = await signerOf(own)
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', fresh], { maxBuffer: 1 << 24 })
  if (signer) await run('/usr/bin/codesign', ['--verify', `-R=${signer}`, fresh]).catch(() => { throw new Refused('signer', 'the new version is signed by someone else') })
  const [theirs, mine] = [await infoOf(fresh), await infoOf(own)]
  if (theirs.CFBundleIdentifier !== mine.CFBundleIdentifier) throw new Error(`the download is ${theirs.CFBundleIdentifier}`)
  if (theirs.PandaVersion !== version) throw new Error(`the download is version ${theirs.PandaVersion}`)
}

/** Restart was pressed, and the app is on its way out; held: it turned out that it has to stay */
let leaving = false, held = false
let blockedBy: ((why: NonNullable<PandaUpdate['blocked']>) => void) | undefined
/** The quit was called off (unsaved notes, a new recording): a later quit is only a quit. */
export const updateCalledOff = () => { leaving = held = false }
/** A recording or a call began while the app was quitting for its update: the app stays, the update waits. */
export function updateWaits(recording: boolean): boolean {
  if (!leaving || held) return held
  if (!recording && !hiddenWhenSharing()) return false
  console.info('PANDA', `a ${recording ? 'recording' : 'call'} began, so the update waits`)
  held = true
  blockedBy?.(recording ? 'recording' : 'call')
  return true
}

/**
 * New versions: the app asks GitHub for a small file and says when there is one. Nothing is downloaded until the person
 * presses Download, and nothing is replaced until they press Restart.
 */
export function hookPandaUpdates(d: { profile: string; settings: string; recording(): boolean }) {
  // a test serves its own releases from this computer
  const testFeed = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.PANDA_UPDATE_FEED ?? '') ? process.env.PANDA_UPDATE_FEED : undefined
  const own = app.isPackaged ? appBundle(process.execPath) : undefined
  const able = !!own && process.platform === 'darwin' && (!!testFeed || (!isFake() && !process.env.YOGURT_USER_DATA))
  const folder = join(d.profile, 'updates'), kept = join(folder, 'ready.json'), failedMark = join(folder, 'failed')
  const latest = testFeed ? `${testFeed}/panda-latest.json` : LATEST
  const zipUrl = (v: string) => (testFeed ? `${testFeed}/${v}.zip` : downloadUrl(v))

  let state: PandaUpdate['state'] = 'idle', error: PandaUpdate['error'], blocked: PandaUpdate['blocked'], release: Release | undefined
  let progress = 0, later: string | undefined, fresh: string | undefined, stop: AbortController | undefined
  let looking = false, clearing: Promise<void> = Promise.resolve(), armed = false
  const status = (): PandaUpdate => ({
    version: VERSION, able, on: autoUpdateOn(loadSettings(d.settings)), state, error, blocked, next: release?.version, size: release?.size,
    notes: language() === 'ru' ? release?.notes?.ru ?? release?.notes?.en : release?.notes?.en,
    progress: state === 'downloading' ? progress : undefined, later: !!release && later === release.version,
  })
  const send = () => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('panda:update', status()) }
  const set = (s: PandaUpdate['state'], e?: PandaUpdate['error']) => { if (s !== 'ready') blocked = undefined; state = s; error = e; send() }
  const block = (why: NonNullable<PandaUpdate['blocked']>) => { blocked = why; send() }
  blockedBy = block
  const clear = () => (clearing = clearing.then(() => (existsSync(folder) ? remove(folder) : undefined)))

  const check = async (byHand: boolean) => {
    if (!able || looking || stop || leaving) return
    looking = true
    if (byHand && state !== 'ready') set('checking')
    // a download that began meanwhile goes by what it was told, and this answer is only for the next look
    const stale = () => !!stop || leaving
    try {
      const res = await net.fetch(latest, { cache: 'no-store', signal: AbortSignal.timeout(20_000) })
      const found = res.ok ? readRelease(await res.json()) : undefined
      if (stale()) return
      // no release yet
      if (res.status === 404) { if (state !== 'ready') set('latest'); return }
      if (!found) throw new Error(`the list of versions answered ${res.status}`)
      const ready = state === 'ready'
      if (ready && found.version === release?.version && found.sha256 === release.sha256) return
      // the version that was downloaded has been withdrawn, or a later one is out
      if (ready) { fresh = undefined; void clear() }
      if (!newer(found.version, VERSION)) { release = undefined; set('latest'); return }
      const same = release?.version === found.version && release.sha256 === found.sha256
      release = found
      // a failed download keeps its message until it is tried again, or another version is out
      if (same && state === 'error' && error !== 'offline' && !byHand) { send(); return }
      set('available')
      const s = loadSettings(d.settings) as Saved
      if (byHand || s.updateTold === found.version) return
      updateSettings(d.settings, { updateTold: found.version } as Partial<Settings>)
      tellAfter({ title: say(`Panda ${found.version} is available`, `Вышла Panda ${found.version}`), body: say('Open Panda to download it.', 'Откройте Panda, чтобы скачать.') })
    } catch (e) {
      console.warn('PANDA', 'looking for a new version failed', said(e))
      if (stale() || state === 'ready') return
      // a version that is known already stays on offer; unasked, it stays quiet and tries again later
      if (byHand) { if (release) set('available'); else set('error', 'offline') }
    } finally { looking = false }
  }

  const download = async () => {
    const r = release
    if (!able || !own || !r || stop || (state !== 'available' && state !== 'error')) return
    const abort = stop = new AbortController()
    const dir = join(folder, r.version), zip = join(dir, 'Panda.zip')
    progress = 0; set('downloading')
    let result: [PandaUpdate['state'], PandaUpdate['error']?] = ['ready']
    // what a failure means: until the whole file is here it is the line, after that the file
    let failure: PandaUpdate['error'] = 'download'
    try {
      const signer = await signerOf(own)
      if (signer && r.signer !== signer) throw new Refused('signer', 'the new version is signed by someone else')
      await clear(); mkdirSync(dir, { recursive: true })
      const disk = statfsSync(dir)
      if (disk.bavail * disk.bsize < ROOM) throw new Refused('space', 'not enough room on the disk')
      const hash = createHash('sha256')
      let got = 0, told = 0, quiet: NodeJS.Timeout | undefined
      // a line that went dead says nothing for ever
      const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => abort.abort(new Error('nothing came for a minute')), 60_000) }
      try {
        alive()
        const res = await net.fetch(zipUrl(r.version), { cache: 'no-store', signal: abort.signal })
        if (!res.ok || !res.body) throw new Refused('download', `the download answered ${res.status}`)
        const count = new Transform({ transform(bytes: Buffer, _enc, next) {
          alive()
          got += bytes.length
          if (got > r.size) { next(new Refused('damaged', 'the download is longer than it should be')); return }
          hash.update(bytes)
          if (Date.now() - told > 250) { told = Date.now(); progress = got / r.size; send() }
          next(null, bytes)
        } })
        await pipeline(Readable.fromWeb(res.body as unknown as ReadableStream), count, createWriteStream(zip), { signal: abort.signal })
      } catch (e) { throw e instanceof Refused ? e : new Refused((e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'space' : 'download', String(said(e))) } finally { clearTimeout(quiet) }
      if (got < r.size) throw new Refused('download', 'the download broke off')
      failure = 'damaged'
      if (hash.digest('hex') !== r.sha256) throw new Refused('damaged', 'the download is not what was released')
      progress = 1; send()
      await run('/usr/bin/ditto', ['-x', '-k', zip, dir], { signal: abort.signal })
      await remove(zip)
      const unpacked = join(dir, 'Panda.app')
      await checkApp(unpacked, own, r.version)
      abort.signal.throwIfAborted()
      writeFileSync(kept, JSON.stringify(r))
      fresh = unpacked
    } catch (e) {
      await clear()
      const cancelled = abort.signal.aborted && abort.signal.reason === 'cancelled'
      if (!cancelled) console.warn('PANDA', 'the update was not downloaded', said(e))
      result = cancelled ? ['available'] : ['error', e instanceof Refused ? e.why : failure]
    }
    stop = undefined
    set(...result)
  }

  const restart = () => {
    if (state !== 'ready' || !fresh || !own || leaving) return
    if (d.recording()) return block('recording')
    // the new one would open its window on a screen that may be shared
    if (hiddenWhenSharing()) return block('call')
    try { accessSync(dirname(own), constants.W_OK); accessSync(own, constants.W_OK) } catch { return block('place') }
    blocked = undefined; leaving = true
    if (!armed) app.once('will-quit', swap)
    armed = true
    // quits as from the menu: notes are saved first, and it may still be called off
    app.quit()
  }
  const swap = () => {
    armed = false
    if (!leaving || !fresh || !own || !existsSync(fresh)) return
    const script = join(folder, 'swap.sh')
    writeFileSync(script, SWAP, { mode: 0o700 })
    spawn('/bin/sh', [script, String(process.pid), fresh, own, join(folder, 'previous', 'Panda.app'), testFeed ? d.profile : ''], { detached: true, stdio: 'ignore' }).unref()
  }

  ipcMain.handle('panda:update-status', status)
  ipcMain.handle('panda:update-check', () => check(true))
  ipcMain.handle('panda:update-download', () => { void download() })
  ipcMain.handle('panda:update-cancel', () => { stop?.abort('cancelled') })
  ipcMain.handle('panda:update-restart', restart)
  ipcMain.handle('panda:update-later', () => { later = release?.version; send() })
  ipcMain.handle('panda:update-on', (_e, on: unknown) => {
    if (typeof on === 'boolean') { updateSettings(d.settings, { autoUpdate: on ? undefined : false }); send(); if (on) void check(false) }
    return status()
  })
  if (!able || !own) return
  // downloaded before the last quit: still there, so it is offered again without another download
  const resume = async () => {
    const r = existsSync(kept) ? readRelease(JSON.parse(readFileSync(kept, 'utf8'))) : undefined
    if (!r || !newer(r.version, VERSION)) return
    const unpacked = join(folder, r.version, 'Panda.app')
    await checkApp(unpacked, own, r.version)
    // meanwhile a later version was found, or is being downloaded
    if (stop || (release && release.version !== r.version)) return
    release = r; fresh = unpacked
    if (existsSync(failedMark)) blocked = 'place'
    set('ready')
  }
  const look = () => { if (autoUpdateOn(loadSettings(d.settings))) void check(false) }
  let resumed: Promise<void> = Promise.resolve()
  setTimeout(() => {
    resumed = resume().catch((e) => console.warn('PANDA', 'the downloaded update is not usable', said(e))).then(look)
  }, testFeed ? 500 : FIRST_LOOK_MS)
  setInterval(look, EVERY_MS)
  // the new version has been running for a while, so the old one and what came with it can go
  setTimeout(() => { void resumed.then(() => { if (!stop && !leaving && state !== 'ready') void clear() }) }, 60_000)
}
