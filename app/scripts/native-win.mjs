// Builds the Windows helpers into resources\bin: the recorder, the system helper and the relay for AI apps with cargo, then
// whisper-server, parakeet-server and the VAD model (scripts/whisper-build.mjs). Also what else only a Windows Panda carries:
// the list of everyday words, and the licences of the crates.
// PANDA_NO_WHISPER=1 leaves the speech programs out: test mode does without them, and they take the longest.
// Needs Rust (each crate's rust-toolchain.toml says which) and Visual Studio's C++ build tools with CMake; the speech programs
// need the Vulkan SDK too.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clearStrays } from './macHelpers.mjs'
import { cratesOf, licenceText } from './rust-licenses.mjs'
import { CRATES, isWinHelper } from './winHelpers.mjs'

const here = dirname(fileURLToPath(import.meta.url)), app = join(here, '..'), bin = join(app, 'resources', 'bin')
if (process.platform !== 'win32') { console.error('the Windows helpers are built on Windows'); process.exit(1) }

/** newest change to anything a crate builds from */
const newest = (dir) => Math.max(0, ...readdirSync(dir, { withFileTypes: true }).filter((e) => !['target', 'smoke', '.gitignore'].includes(e.name))
  .map((e) => (e.isDirectory() ? newest(join(dir, e.name)) : statSync(join(dir, e.name)).mtimeMs)))
const run = (cmd, args, opts) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts })
  if (r.status !== 0) { console.error(`${cmd} ${args.join(' ')} failed${r.error ? `: ${r.error.message}` : ''}`); process.exit(1) }
}

for (const name of clearStrays(bin, isWinHelper)) console.log(`removed resources/bin/${name}, which is none of the helpers`)
mkdirSync(bin, { recursive: true })
for (const [crate, program] of CRATES) {
  const dir = join(app, 'native', crate), out = join(bin, program)
  if (existsSync(out) && statSync(out).mtimeMs > newest(dir)) { console.log(`${program} is up to date`); continue }
  // the crate's own pinned toolchain (rust-toolchain.toml), installed when rustup doesn't have it yet
  spawnSync('rustup', ['toolchain', 'install'], { cwd: dir, stdio: 'inherit' })
  // libopus 1.3.1 (the recorder's encoder, built from source) asks for an old CMake policy that CMake 4 refuses
  run('cargo', ['build', '--release', '--locked'], { cwd: dir, env: { ...process.env, CMAKE_POLICY_VERSION_MINIMUM: '3.5' } })
  copyFileSync(join(process.env.CARGO_TARGET_DIR ?? join(dir, 'target'), 'release', program), out)
  console.log(`built ${out}`)
}
writeFileSync(join(app, 'resources', 'licenses-windows', 'rust-crates.txt'), licenceText(CRATES.flatMap(([crate]) => cratesOf(join(app, 'native', crate)))))

// The word list a Mac has in /usr/share/dict/words (Webster's Second International, 1934, public domain), from FreeBSD at a
// pinned commit: lowercase respelling (main/vocab.ts) needs to know everyday words, and Windows has no list of its own
const WORDS_URL = 'https://raw.githubusercontent.com/freebsd/freebsd-src/72f0bc868bf00586cba1e50057d8f1998b4abe80/share/dict/web2'
const WORDS_SHA256 = 'bf16d6eb0f1bc85915004bcb727aeb2f651b9dfa910ec7aa3dbf43fe9aefb87d'
const words = join(app, 'resources', 'dict', 'words')
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
if (!existsSync(words) || sha(words) !== WORDS_SHA256) {
  mkdirSync(dirname(words), { recursive: true })
  let res
  for (let i = 0; i < 3 && !res?.ok; i++) res = await fetch(WORDS_URL).catch(() => undefined)
  if (!res?.ok) { console.error('the word list could not be fetched'); process.exit(1) }
  writeFileSync(`${words}.part`, Buffer.from(await res.arrayBuffer()))
  if (sha(`${words}.part`) !== WORDS_SHA256) { rmSync(`${words}.part`); console.error("the word list's checksum is wrong"); process.exit(1) }
  renameSync(`${words}.part`, words)
  console.log(`fetched ${words}`)
}

if (process.env.PANDA_NO_WHISPER === '1') console.log('whisper-server and parakeet-server left out (PANDA_NO_WHISPER=1)')
else run(process.execPath, [join(here, 'whisper-build.mjs'), ...process.argv.slice(2)])
