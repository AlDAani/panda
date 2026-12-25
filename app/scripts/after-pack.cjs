const { join } = require('node:path')

// before the fuses are set and the app is signed. Windows: the C++ runtime beside the notes engine. Mac: a UUID of its own,
// and the helper's old name for AI apps set up with 1.0.0
module.exports = async context => {
  if (context.electronPlatformName === 'win32') { require('./windows-runtime.cjs').addWindowsRuntime(context.appOutDir); return }
  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  require('./mac-uuid.cjs').rewriteApp(app)
  const { linkOldHelper } = await import('./macHelpers.mjs')
  linkOldHelper(join(app, 'Contents', 'Resources', 'bin'))
}
