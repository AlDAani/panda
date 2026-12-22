// Type-checks the code as it is built: upstream's sources with the overrides and patches on top. pnpm typecheck sees only upstream's.
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, here, OVERRIDES, patch, PATCHES } from './brand.mjs'

export function typecheck() {
  // next to app/, so the workspace's packages are found the same way
  const stage = mkdtempSync(join(app, '..', 'output-brand-'))
  try {
    for (const dir of ['src', 'build', 'brand']) cpSync(join(app, dir), join(stage, dir), { recursive: true })
    for (const file of ['package.json', 'tsconfig.json']) copyFileSync(join(app, file), join(stage, file))
    symlinkSync(join(app, 'node_modules'), join(stage, 'node_modules'))
    for (const [path, ours] of Object.entries(OVERRIDES)) copyFileSync(join(here, 'overrides', ours), join(stage, path))
    for (const path of Object.keys(PATCHES)) writeFileSync(join(stage, path), patch(path, readFileSync(join(app, path), 'utf8')))
    const tsconfig = JSON.parse(readFileSync(join(stage, 'tsconfig.json'), 'utf8'))
    writeFileSync(join(stage, 'tsconfig.json'), JSON.stringify({ ...tsconfig, include: ['src'] }))
    const r = spawnSync('pnpm', ['exec', 'tsc', '--noEmit', '-p', join(stage, 'tsconfig.json')], { cwd: app, stdio: 'inherit' })
    if (r.status !== 0) throw new Error('brand: the overrides no longer fit the code around them')
  } finally { rmSync(stage, { recursive: true, force: true }) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) typecheck()
