import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
// @ts-expect-error plain script, no types
import { WIN_HELPERS } from '../scripts/winHelpers.mjs'
import { ASSET, WINDOWS_ASSET } from '../src/shared/updateRules'

// Windows may check the file out with other line endings
const config = readFileSync(join(__dirname, '../electron-builder.yml'), 'utf8').replaceAll('\r\n', '\n')
/** what one system's part of the file says */
const block = (name: string) => config.match(new RegExp(`^${name}:\\n((?:  .*\\n|\\n)*)`, 'm'))?.[1] ?? ''

it("declares the iPhone companion's service, and says what the local network is for: the iPhone once that is on, and an AI server the person typed in", () => {
  expect(block('mac')).toMatch(/^    NSBonjourServices:\n      - _panda\._tcp\n/m)
  expect(config.match(/_\w+\._(tcp|udp)/g)).toEqual(['_panda._tcp'])
  expect(config).toMatch(/^    NSLocalNetworkUsageDescription: .*iPhone.*after you turn that on.*AI server.*only if you enter its address/m)
})

it('a Mac app and a Windows installer are built, each under the name its updater downloads', () => {
  expect(config).not.toMatch(/^(?:linux|appImage|deb|dmg|appx|portable|squirrelWindows):/m)
  expect(block('mac')).toContain('artifactName: Panda-mac-${arch}.${ext}')
  expect(ASSET).toBe('Panda-mac-arm64.zip')
  const windows = block('win').match(/^  artifactName: (.+)$/m)?.[1]
  expect(windows).toBe('Panda-windows-${arch}-setup.${ext}')
  expect(windows!.replace('${arch}', 'x64').replace('${ext}', 'exe')).toBe(WINDOWS_ASSET)
  expect(block('win')).toMatch(/^  target:\n    - target: nsis\n      arch: \[x64\]$/m)
  expect(config).toMatch(/^appId: io\.github\.aldaani\.panda$/m)
})

it('the Windows installer is for one person, asks no admin, and uninstalling never deletes the profile: it holds every meeting', () => {
  for (const line of ['oneClick: false', 'perMachine: false', 'allowElevation: false', 'packElevateHelper: false', 'deleteAppDataOnUninstall: false']) expect(block('nsis')).toMatch(new RegExp(`^  ${line}$`, 'm'))
  expect(config).not.toMatch(/deleteAppDataOnUninstall: true/)
  // an icon named Panda on a desktop that is being shared gives away what Full stealth hides
  expect(block('nsis')).toMatch(/^  createDesktopShortcut: false$/m)
})

it("the Windows package carries its own helpers, which the common list does not name, and what only it needs", () => {
  const win = block('win')
  const named = win.match(/from: resources\/bin, to: bin, filter: \[(.+)\]/)?.[1].split(', ')
  expect(named?.sort()).toEqual([...WIN_HELPERS, '"*.dll"'].sort())
  for (const line of ['from: resources/dict, to: dict', 'from: resources/app-icons, to: app-icons', 'from: resources/licenses-windows, to: licenses']) expect(win).toContain(line)
  expect(config.split(/^win:$/m)[0]).not.toMatch(/\.exe|\.dll|licenses-windows/)
})

it('a Windows build needs no certificate, and with one its libraries are signed too', () => {
  expect(block('win')).toContain('signExts: [".dll", ".node"]')
  expect(config).not.toMatch(/azure|certificateFile|publisherName|forceCodeSigning/i)
})

it('registers panda:// links', () => {
  expect(config).toMatch(/^protocols:\n  - name: Panda\n    schemes: \[panda\]$/m)
})

it('ships the compact and titled Mac tray templates at both display scales', () => {
  for (const scale of [1, 2]) {
    for (const [name, width] of [['tray', 22], ['tray-titled', 23]] as const) {
      const file = name + (scale === 2 ? '@2x' : '') + '.png'
      expect(config).toContain('"' + file + '"')
      const png = readFileSync(join(__dirname, '../resources', file))
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width * scale, 22 * scale])
    }
  }
})

it("only Windows carries the colour icons of its notification area, at the sizes it takes them in", () => {
  expect(block('win')).toContain('filter: ["tray-color*.png", "tray-recording*.png"]')
  expect(config.split(/^win:$/m)[0]).not.toContain('tray-color')
  for (const state of ['color', 'recording']) for (const theme of ['', '-dark']) for (const [scale, size] of [['', 16], ['@2x', 32]] as const) {
    const png = readFileSync(join(__dirname, '../resources', `tray-${state}${theme}${scale}.png`))
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size])
  }
})

it('has one icon, in the bundle, in the Windows program and in the pictures its windows take', () => {
  expect(block('mac')).toMatch(/^  icon: build\/icon\.icns$/m)
  expect(existsSync(join(__dirname, '../build/icon.icns'))).toBe(true)
  expect(block('win')).toMatch(/^  icon: build\/icon\.png$/m)
  const png = readFileSync(join(__dirname, '../build/icon.png'))
  // electron-builder makes the .ico from it and wants at least 256
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1024, 1024])
  expect(readdirSync(join(__dirname, '../resources/app-icons')).sort()).toEqual(['dynamic-dark.png', 'dynamic-light.png'])
})

it("carries the speed check's clip: Parakeet is tried on it before it is used", () => {
  expect(config).toContain('{ from: resources/speed, to: speed }')
})

it('the afterPack hook runs, before signing', () => {
  expect(config).toMatch(/^afterPack: scripts\/after-pack\.cjs$/m)
})

it('leaves out the packages that carry no licence text and are not needed, and the source llama.cpp was built from', () => {
  for (const os of ['mac', 'win']) {
    expect(block(os)).toContain('"!**/node_modules/@reflink/**"')
    expect(block(os)).toContain('"!**/node_modules/node-llama-cpp/llama/gitRelease.bundle"')
  }
})

it("sherpa-onnx's addon and libraries (telling speakers apart) are kept outside app.asar, on each system with only its own build", () => {
  const unpack = config.match(/^asarUnpack:\n((?:  .*\n)*)/m)?.[1] ?? ''
  expect(unpack).toContain('"**/node_modules/sherpa-onnx-node/**"')
  expect(unpack).toContain('"**/node_modules/sherpa-onnx-*/**"')
  for (const [os, own] of Object.entries({ mac: 'darwin-arm64', win: 'win-x64' })) {
    const dropped = block(os).match(/"!\*\*\/node_modules\/sherpa-onnx-\{([^}]+)\}\*\/\*\*"/)?.[1].split(',') ?? []
    expect(dropped.length).toBeGreaterThan(0)
    // nothing dropped is a prefix of the build this system needs, and the loader package itself (sherpa-onnx-node) stays
    for (const d of dropped) { expect(own.startsWith(d)).toBe(false); expect('node'.startsWith(d)).toBe(false) }
  }
})
