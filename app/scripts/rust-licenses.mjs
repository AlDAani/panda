// The licences of the crates that are compiled into the Windows helpers, collected from the very sources cargo built, so the
// text always belongs to the version that ships. scripts/native-win.mjs writes them to resources/licenses-windows/rust-crates.txt.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const TEXTS = /^(licen[cs]e|copying|unlicense|notice)([-._].*)?$/i

/** What cargo says about a crate and all it needs on Windows, its own source left out */
export function cratesOf(dir) {
  const r = spawnSync('cargo', ['metadata', '--locked', '--format-version', '1', '--filter-platform', 'x86_64-pc-windows-msvc'], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.status !== 0) throw new Error(`cargo metadata in ${dir}: ${r.stderr || r.error}`)
  return linked(JSON.parse(r.stdout))
}
/** Only what ends up in the program: what a crate needs to be built or tested with stays behind */
export function linked({ packages, resolve }) {
  const nodes = new Map(resolve.nodes.map((n) => [n.id, n])), seen = new Set()
  const go = (id) => {
    if (seen.has(id)) return
    seen.add(id)
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) go(d.pkg)
  }
  go(resolve.root)
  return packages.filter((p) => seen.has(p.id) && p.source)
}
/** One text for all of them, each version once; a crate without a licence file is listed with the name of its licence */
export function licenceText(crates) {
  const unique = [...new Map(crates.map((c) => [`${c.name} ${c.version}`, c])).values()].sort((a, b) => `${a.name} ${a.version}`.localeCompare(`${b.name} ${b.version}`, 'en'))
  const texts = new Map()
  for (const c of unique) {
    const dir = dirname(c.manifest_path), files = existsSync(dir) ? readdirSync(dir).filter((f) => TEXTS.test(f)).sort() : []
    const text = files.map((f) => readFileSync(join(dir, f), 'utf8').replaceAll('\r\n', '\n').trim()).join('\n\n----\n\n') || 'The crate has no licence file.'
    texts.set(text, [...(texts.get(text) ?? []), `${c.name} ${c.version} (${c.license ?? 'no licence named'})${c.repository ? `, ${c.repository}` : ''}`])
  }
  return `Rust crates compiled into panda-audio.exe, panda-system.exe and panda-mcp.exe, and their licences.
Rust's own standard library, also in them, is by the Rust Project Developers: MIT or Apache-2.0, https://github.com/rust-lang/rust

${[...texts].map(([text, names]) => `${'='.repeat(100)}\n${names.join('\n')}\n${'='.repeat(100)}\n\n${text}\n`).join('\n')}`
}
