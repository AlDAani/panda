import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
// @ts-expect-error plain script, no types
import { licenceText, linked } from '../scripts/rust-licenses.mjs'

const roots: string[] = []
afterEach(() => { roots.splice(0).forEach(p => rmSync(p, { recursive: true, force: true })) })

/** what `cargo metadata` says of the helper `own` and the crates it needs, each with its files on the disk */
function crates() {
  const root = mkdtempSync(join(tmpdir(), 'panda-crates-')); roots.push(root)
  const crate = (name: string, version: string, files: Record<string, string>, source: string | null = 'registry') => {
    const dir = join(root, `${name}-${version}`); mkdirSync(dir)
    for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text)
    return { id: `${name}@${version}`, name, version, source, license: 'MIT', repository: `https://example.test/${name}`, manifest_path: join(dir, 'Cargo.toml') }
  }
  const packages = [crate('own', '0.1.0', {}, null), crate('used', '1.0.0', { 'LICENSE-MIT': 'MIT\r\nby A', 'license-apache-2.0': 'Apache', 'main.rs': 'code' }), crate('below', '2.0.0', { 'LICENSE-MIT': 'MIT\nby A', 'license-apache-2.0': 'Apache' }),
    crate('bare', '3.0.0', {}), crate('builder', '4.0.0', { LICENSE: 'B' }), crate('tester', '5.0.0', { LICENSE: 'T' })]
  const dep = (pkg: string, kind: string | null) => ({ pkg, dep_kinds: [{ kind }] })
  const nodes = [{ id: 'own@0.1.0', deps: [dep('used@1.0.0', null), dep('bare@3.0.0', null), dep('builder@4.0.0', 'build'), dep('tester@5.0.0', 'dev')] }, { id: 'used@1.0.0', deps: [dep('below@2.0.0', null), dep('used@1.0.0', null)] },
    ...['below@2.0.0', 'bare@3.0.0', 'builder@4.0.0', 'tester@5.0.0'].map(id => ({ id, deps: [] }))]
  return { packages, resolve: { root: 'own@0.1.0', nodes } }
}

it('takes the crates that are in the program, not its own code and not what only built or tested it', () => {
  expect(linked(crates()).map((c: { name: string }) => c.name)).toEqual(['used', 'below', 'bare'])
})

it('gives each licence once, under the names of all the crates that have it', () => {
  const text = licenceText([...linked(crates()), ...linked(crates())]) as string
  expect(text).toContain('below 2.0.0 (MIT), https://example.test/below\nused 1.0.0 (MIT), https://example.test/used\n')
  expect(text.split('MIT\nby A')).toHaveLength(2)
  expect(text).not.toMatch(/builder|tester|\r/)
  // one without a file is still named
  expect(text).toMatch(/bare 3\.0\.0 \(MIT\), .+\n=+\n\nThe crate has no licence file\./)
})

it('is written when the Windows helpers are built, where electron-builder takes the licences from, and is not in git', () => {
  expect(readFileSync(join(__dirname, '../scripts/native-win.mjs'), 'utf8')).toContain("writeFileSync(join(app, 'resources', 'licenses-windows', 'rust-crates.txt'), licenceText(")
  expect(readFileSync(join(__dirname, '../../.gitignore'), 'utf8')).toMatch(/^app\/resources\/licenses-windows\/rust-crates\.txt\r?$/m)
})
