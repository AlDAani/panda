import { execFile, spawn } from 'node:child_process'
import { accessSync, constants, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { appBundle, downloadUrl, LATEST, MAC_ROOM } from '../shared/updateRules'
import { Refused, type UpdatePlace } from './updatePlace'
import SWAP from './swap.sh?raw'

const run = promisify(execFile)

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

/** The app in a zip, checked by its signature and exchanged by swap.sh. program: undefined where this copy can't be replaced. */
export function macPlace(program: string | undefined): UpdatePlace {
  const own = program && appBundle(program)
  /** Not fs.rm: Electron's takes an app.asar for a folder, and stumbles over it. */
  const remove = async (path: string) => { await run('/bin/rm', ['-rf', path]).catch((e) => console.warn('PANDA', 'an old download could not be removed', e.message)) }
  const usable = async (dir: string, version: string) => {
    const unpacked = join(dir, 'Panda.app')
    await checkApp(unpacked, own!, version)
    return unpacked
  }
  return {
    own, remove, file: 'Panda.zip',
    list: (feed) => (feed ? `${feed}/panda-latest.json` : LATEST),
    asset: (v, feed) => (feed ? `${feed}/${v}.zip` : downloadUrl(v)),
    room: () => ({ bytes: MAC_ROOM, places: [] }),
    async allowed(r) {
      const signer = await signerOf(own!)
      if (signer && r.signer !== signer) throw new Refused('signer', 'the new version is signed by someone else')
    },
    async ready(zip, r, signal) {
      const dir = dirname(zip)
      await run('/usr/bin/ditto', ['-x', '-k', zip, dir], { signal })
      await remove(zip)
      return usable(dir, r.version)
    },
    usable: (dir, r) => usable(dir, r.version),
    replaceable() { try { accessSync(dirname(own!), constants.W_OK); accessSync(own!, constants.W_OK); return true } catch { return false } },
    swap({ fresh, folder, profile, test }) {
      const script = join(folder, 'swap.sh')
      writeFileSync(script, SWAP, { mode: 0o700 })
      spawn('/bin/sh', [script, String(process.pid), fresh, own!, join(folder, 'previous', 'Panda.app'), test ? profile : ''], { detached: true, stdio: 'ignore' }).unref()
    },
  }
}
