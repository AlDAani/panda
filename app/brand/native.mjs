// The Mac helpers with this app's name: yogurt-mcp finds the app by its bundle id and data folder, so upstream's build of it
// would open the meetings of an installed Yogurt instead of ours.
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_ID, app, NATIVE_PATCHES, patch, rename } from './brand.mjs'

/** The set that goes into our app. Upstream's own commands keep theirs in resources/bin. */
export const BIN = join(app, 'out-panda', 'bin')

const HELPERS = ['yogurt-mac', 'yogurt-audio', 'yogurt-mcp']
const run = (cmd, args, cwd = app) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`)
}

export function buildNative() {
  if (process.platform !== 'darwin') throw new Error('brand/native.mjs builds the Mac helpers')
  // earlier versions of this file left our helpers there, where upstream's commands took them for their own
  const shared = join(app, 'resources', 'bin')
  if (existsSync(join(shared, 'yogurt-mcp')) && readFileSync(join(shared, 'yogurt-mcp')).includes(APP_ID)) for (const name of HELPERS) rmSync(join(shared, name), { force: true })
  // whisper-server, parakeet-server, the VAD model and the notification bridge, as upstream builds them
  run(process.execPath, [join(app, 'scripts', 'native.mjs')])
  const stage = mkdtempSync(join(tmpdir(), 'panda-native-'))
  try {
    mkdirSync(join(stage, 'scripts')); mkdirSync(join(stage, 'resources'))
    copyFileSync(join(app, 'scripts', 'native.sh'), join(stage, 'scripts', 'native.sh'))
    for (const dir of [...HELPERS, 'parakeet-server']) cpSync(join(app, 'native', dir), join(stage, 'native', dir), { recursive: true })
    copyFileSync(join(app, 'native', 'whisper-server.patch'), join(stage, 'native', 'whisper-server.patch'))
    for (const dir of HELPERS) for (const file of readdirSync(join(stage, 'native', dir))) {
      const path = join(stage, 'native', dir, file)
      if (statSync(path).isFile() && /\.(swift|plist)$/.test(file)) writeFileSync(path, rename(patch(`${dir}/${file}`, readFileSync(path, 'utf8'), NATIVE_PATCHES)))
    }
    // finished already, and newer than the staged sources, so native.sh leaves them alone
    cpSync(join(app, 'resources', 'vad'), join(stage, 'resources', 'vad'), { recursive: true })
    mkdirSync(join(stage, 'resources', 'bin'))
    for (const name of ['whisper-server', 'parakeet-server']) copyFileSync(join(app, 'resources', 'bin', name), join(stage, 'resources', 'bin', name))
    run('sh', [join(stage, 'scripts', 'native.sh')], stage)
    rmSync(BIN, { recursive: true, force: true })
    cpSync(shared, BIN, { recursive: true })
    for (const name of HELPERS) {
      const built = join(stage, 'resources', 'bin', name)
      if (name === 'yogurt-mcp' && !readFileSync(built).includes(APP_ID)) throw new Error('brand: yogurt-mcp does not look for this app')
      copyFileSync(built, join(BIN, name))
    }
  } finally { rmSync(stage, { recursive: true, force: true }) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildNative()
