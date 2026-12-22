// node brand/build.mjs → dist/mac-arm64/Sozvon.app
import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { app, branded, NAME } from './brand.mjs'
import { buildNative } from './native.mjs'
import { check } from './check.mjs'
import { typecheck } from './typecheck.mjs'

if (!branded()) throw new Error('SOZVON_BRAND=0 is for the tests only')
const run = (args) => { const r = spawnSync('pnpm', ['exec', ...args], { cwd: app, stdio: 'inherit' }); if (r.status !== 0) process.exit(r.status ?? 1) }
typecheck()
buildNative()
for (const dir of ['out', 'dist']) rmSync(join(app, dir), { recursive: true, force: true })
run(['electron-vite', 'build'])
run(['electron-builder', '--config', 'brand/electron-builder.cjs', '--mac', '--publish', 'never'])
const built = join(app, 'dist', 'mac-arm64', `${NAME}.app`)
check(built)
console.log(`built ${built}`)
