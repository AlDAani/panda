// Upstream's packaging settings with this app's name, icons and free ad-hoc signing. Mac only for now.
const { readFileSync } = require('node:fs')
const { createRequire } = require('node:module')
const { execFileSync } = require('node:child_process')
const { join } = require('node:path')

/** Made once by hand in Keychain Access; see the README */
function ownIdentity(name) {
  try { return execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' }).includes(`"${name}"`) ? name : undefined } catch { return undefined }
}

module.exports = async () => {
  const { app, APP_ID, ID, NAME, rename, SCHEME, version } = await import('./brand.mjs')
  const builder = createRequire(require.resolve('electron-builder/package.json', { paths: [app] }))
  const yaml = createRequire(builder.resolve('app-builder-lib/package.json'))('js-yaml')
  const text = readFileSync(join(app, 'electron-builder.yml'), 'utf8')
  const config = yaml.load(rename(text).replace('schemes: [yogurt]', `schemes: [${SCHEME}]`).replaceAll('artifactName: Yogurt-', `artifactName: ${NAME}-`))
  if (config.protocols[0].schemes[0] !== SCHEME || config.appId !== APP_ID) throw new Error('brand: electron-builder.yml changed, check the names')

  // upstream's updater stays off (it looks for app-update.yml): ours, in brand/updates.ts, asks before it downloads
  config.publish = null
  config.extraMetadata = { name: ID, productName: NAME, desktopName: `${ID}.desktop` }
  // next to the app in use, which stays until this one is finished and checked (build.mjs)
  config.directories.output = 'dist/next'
  config.copyright = 'Based on Yogurt, Copyright © 2026 Frigade, MIT licence'
  const icons = ['tray.png', 'tray@2x.png', 'tray-titled.png', 'tray-titled@2x.png']
  const kept = config.extraResources.filter(({ from }) => !['resources', 'resources/app-icons', 'resources/about/Credits.html'].includes(from))
  if (kept.length !== config.extraResources.length - 3) throw new Error('brand: extraResources changed, check the icons')
  const helpers = kept.find(({ from }) => from === 'resources/bin')
  if (!helpers) throw new Error('brand: extraResources changed, check the helpers')
  helpers.from = 'out-panda/bin'
  config.extraResources = [...kept,
    { from: 'brand/art/resources', to: '.', filter: icons },
    { from: 'brand/art/resources/app-icons', to: 'app-icons' },
    { from: 'brand/art/sounds', to: 'sounds' },
    { from: 'brand/Credits.html', to: 'Credits.html' },
    { from: '../LICENSE', to: 'licenses/yogurt-MIT.txt' },
    { from: '../THIRD_PARTY_NOTICES.md', to: 'licenses/THIRD_PARTY_NOTICES.md' },
  ]
  Object.assign(config.mac, {
    icon: 'brand/art/icon.icns',
    target: [{ target: 'dir', arch: ['arm64'] }],
    // A certificate of one's own keeps the Mac's permissions from one build to the next; without one each build is a
    // new app to the Mac, and it asks for the microphone and the calls' sound again.
    identity: ownIdentity(`${NAME} Local`) ?? '-',
    // the hardened runtime refuses Electron's libraries when there is no Apple team to match
    hardenedRuntime: false,
    notarize: false,
  })
  delete config.mac.sign
  // Born without a Dock icon: a click on the running app in Launchpad would otherwise bring the icon back during a call.
  // The app puts it in the Dock itself when it starts (setDockVisible in main/index.ts).
  config.mac.extendInfo.LSUIElement = true
  config.mac.extendInfo.PandaVersion = version()
  for (const other of ['win', 'nsis', 'linux', 'dmg']) delete config[other]
  return config
}
