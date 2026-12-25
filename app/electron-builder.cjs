// electron-builder.yml, and the two things that differ from one build to the next.
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { createRequire } = require('node:module')
const { join } = require('node:path')

/** Made once by hand in Keychain Access; see the README */
function ownIdentity(name) {
  try { return execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' }).includes(`"${name}"`) ? name : undefined } catch { return undefined }
}

module.exports = () => {
  const builder = createRequire(require.resolve('electron-builder/package.json'))
  const yaml = createRequire(builder.resolve('app-builder-lib/package.json'))('js-yaml')
  const config = yaml.load(readFileSync(join(__dirname, 'electron-builder.yml'), 'utf8'))
  // A certificate of one's own keeps the Mac's permissions from one build to the next; without one each build is a
  // new app to the Mac, and it asks for the microphone and the calls' sound again.
  config.mac.identity = ownIdentity('Panda Local') ?? '-'
  // the updater of 1.0.0 reads this key
  config.mac.extendInfo.PandaVersion = require('./package.json').version
  return config
}
