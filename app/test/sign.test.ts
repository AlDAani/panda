import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const build = join(__dirname, '../build')
const keys = (file: string) => [...readFileSync(file, 'utf8').matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1]).sort()

it("the app and Electron's helpers never get more than they need", () => {
  expect(keys(join(build, 'entitlements.mac.inherit.plist'))).toEqual(['com.apple.security.cs.allow-jit'])
  // the smaller list is the one that everything but the app itself is signed with
  const config = readFileSync(join(build, '../electron-builder.yml'), 'utf8')
  expect(config).toMatch(/^  entitlements: build\/entitlements\.mac\.plist$/m)
  expect(config).toMatch(/^  entitlementsInherit: build\/entitlements\.mac\.inherit\.plist$/m)
  expect(keys(join(build, 'entitlements.mac.plist'))).not.toContain('com.apple.security.cs.disable-library-validation')
})
