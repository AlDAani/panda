// node databaseStart.mjs <profile> [stop]: finds the library as Panda does when it starts, and says where. With a stop it
// is killed right after that many steps on the disk, the way a crash or a power cut would end it. It says so first: Windows
// has no signals, and there it ends like a program that failed.
import fs from 'node:fs'
import { registerHooks, syncBuiltinESMExports } from 'node:module'
import { DatabaseSync, StatementSync } from 'node:sqlite'

const [profile, stop] = process.argv.slice(2)
// the sources leave .ts out of their imports
registerHooks({ resolve: (name, context, next) => next(/^\.\.?\/.*\/[^./]+$/.test(name) ? `${name}.ts` : name, context) })
let steps = 0
for (const [host, names] of [[fs, ['renameSync', 'symlinkSync']], [DatabaseSync.prototype, ['prepare', 'close']], [StatementSync.prototype, ['get']]]) {
  for (const name of names) {
    const real = host[name]
    host[name] = function (...args) {
      const result = real.apply(this, args)
      if (++steps === Number(stop)) { fs.writeSync(1, '\nkilled'); process.kill(process.pid, 'SIGKILL'); for (;;); }
      return result
    }
  }
}
syncBuiltinESMExports()
const { databaseFile } = await import('../src/main/database.ts')
process.stdout.write(databaseFile(profile))
