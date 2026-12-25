// Builds this computer's helpers into resources/bin. Windows' are scripts/native-win.mjs's.
// Mac: whatever isn't one of them is removed first (scripts/macHelpers.mjs), then the in-process notification bridge is
// built, then scripts/native.sh builds the rest and fetches the VAD model.
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clearStrays, MAC_HELPERS } from './macHelpers.mjs'

const here = dirname(fileURLToPath(import.meta.url))
if (process.platform === 'win32') process.exit(spawnSync(process.execPath, [join(here, 'native-win.mjs'), ...process.argv.slice(2)], { stdio: 'inherit' }).status ?? 1)
if (process.platform !== 'darwin') {
  console.log(`no helpers for ${process.platform}`)
  process.exit(0)
}
for (const name of clearStrays(join(here, '..', 'resources', 'bin'), MAC_HELPERS)) console.log(`removed resources/bin/${name}, which is none of the helpers`)
for (const [command, args] of [[process.execPath, [join(here, 'notification-native.mjs')]], ['sh', [join(here, 'native.sh')]]]) {
  const r = spawnSync(command, args, { stdio: 'inherit' })
  if (r.status !== 0) process.exit(r.status ?? 1)
}
