// Upstream's packaging settings with this app's name, icons and free ad-hoc signing. Mac only for now.
const { readFileSync } = require('node:fs')
const { createRequire } = require('node:module')
const { join } = require('node:path')

module.exports = async () => {
  const { app, APP_ID, ID, NAME, rename, SCHEME } = await import('./brand.mjs')
  const builder = createRequire(require.resolve('electron-builder/package.json', { paths: [app] }))
  const yaml = createRequire(builder.resolve('app-builder-lib/package.json'))('js-yaml')
  const text = readFileSync(join(app, 'electron-builder.yml'), 'utf8')
  const config = yaml.load(rename(text).replace('schemes: [yogurt]', `schemes: [${SCHEME}]`).replaceAll('artifactName: Yogurt-', `artifactName: ${NAME}-`))
  if (config.protocols[0].schemes[0] !== SCHEME || config.appId !== APP_ID) throw new Error('brand: electron-builder.yml changed, check the names')

  // nothing to update from, so the app never asks upstream's releases (updates.ts looks for app-update.yml)
  config.publish = null
  config.extraMetadata = { name: ID }
  config.copyright = 'Based on Yogurt, Copyright © 2026 Frigade, MIT licence'
  const icons = ['tray.png', 'tray@2x.png', 'tray-titled.png', 'tray-titled@2x.png']
  const kept = config.extraResources.filter(({ from }) => !['resources', 'resources/app-icons', 'resources/about/Credits.html'].includes(from))
  if (kept.length !== config.extraResources.length - 3) throw new Error('brand: extraResources changed, check the icons')
  config.extraResources = [...kept,
    { from: 'brand/art/resources', to: '.', filter: icons },
    { from: 'brand/art/resources/app-icons', to: 'app-icons' },
    { from: 'brand/Credits.html', to: 'Credits.html' },
    { from: '../LICENSE', to: 'licenses/yogurt-MIT.txt' },
    { from: '../THIRD_PARTY_NOTICES.md', to: 'licenses/THIRD_PARTY_NOTICES.md' },
  ]
  Object.assign(config.mac, {
    icon: 'brand/art/icon.icns',
    target: [{ target: 'dir', arch: ['arm64'] }],
    identity: '-',
    // the hardened runtime refuses Electron's libraries when there is no Apple team to match
    hardenedRuntime: false,
    notarize: false,
  })
  delete config.mac.sign
  for (const other of ['win', 'nsis', 'linux', 'dmg']) delete config[other]
  return config
}
