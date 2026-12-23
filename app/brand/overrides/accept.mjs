// Run after comparing brand/overrides with upstream's files: remembers those files as they are now.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, here, OVERRIDES, sha } from '../brand.mjs'

const known = Object.fromEntries(Object.keys(OVERRIDES).map((path) => [path, sha(readFileSync(join(app, path), 'utf8'))]))
writeFileSync(join(here, 'overrides', 'upstream.json'), JSON.stringify(known, null, 2) + '\n')
