// Loaded into every test copy of Panda before its own code (electron.ts). What it could reach outside its profile is
// kept in memory or left out: the person's clipboard, the browser, Finder, questions and Electron's crash dialog.
const { app, clipboard, dialog, shell, webContents } = require('electron')

// Electron answers a crash with a dialog on the screen. Panda's own handler, once it is there, decides.
process.on('uncaughtException', (e) => {
  console.error('uncaught in a test copy:', e?.stack ?? e)
  if (process.listenerCount('uncaughtException') === 1) process.exit(70)
})
dialog.showErrorBox = (title, content) => { console.error('error box:', title, content) }

// A question nobody can see is called off. A spec that wants an answer sets its own.
const asked = (kind, args) => console.error(`${kind} in a test copy:`, JSON.stringify(args.at(-1)))
dialog.showMessageBox = async (...args) => { asked('question', args); const o = args.at(-1); return { response: o.cancelId ?? (o.buttons?.length ?? 1) - 1, checkboxChecked: false } }
dialog.showOpenDialog = async (...args) => { asked('open dialog', args); return { canceled: true, filePaths: [] } }
dialog.showSaveDialog = async (...args) => { asked('save dialog', args); return { canceled: true, filePath: '' } }

shell.openExternal = async (url) => { console.error('link in a test copy:', url) }
shell.openPath = async () => ''
shell.showItemInFolder = () => {}
shell.beep = () => {}

// One clipboard in memory, for the main process and the windows alike; whoever wrote last counts.
let held = { at: 0, data: {} }
const put = (data) => { held = { at: Date.now(), data } }
const item = (data) => ({ types: Object.keys(data), getType: async (type) => new Blob([data[type]], { type }) })
const text = async (value) => (typeof value === 'string' ? value : value.text())
async function latest() {
  for (const wc of webContents.getAllWebContents()) {
    const theirs = await wc.executeJavaScript('globalThis.__testClipboard').catch(() => undefined)
    if (theirs && theirs.at > held.at) held = theirs
  }
  return held.data
}
Object.assign(clipboard, {
  write: async (items) => { const data = {}; for (const i of items) for (const type of i.types) data[type] = await text(await i.getType(type)); put(data) },
  writeText: async (value) => { put({ 'text/plain': String(value) }) },
  read: async () => { const data = await latest(); return Object.keys(data).length ? [item(data)] : [] },
  readText: async () => (await latest())['text/plain'] ?? '',
  clear: () => { put({}) },
})
for (const name of ['writeHTML', 'writeRTF', 'writeImage', 'writeBookmark', 'writeBuffer', 'writeFindText']) if (typeof clipboard[name] === 'function') clipboard[name] = () => { throw new Error(`clipboard.${name} is not kept in memory: add it to e2e/guard.cjs`) }

/** In a window: the same for navigator.clipboard and for document.execCommand('copy'), which still asks the page what to copy. */
function inWindow() {
  if (globalThis.__testClipboard) return
  globalThis.__testClipboard = { at: 0, data: {} }
  const put = (data) => { globalThis.__testClipboard = { at: Date.now(), data } }
  const kept = {
    writeText: async (value) => put({ 'text/plain': String(value) }),
    write: async (items) => { const data = {}; for (const i of items) for (const type of i.types) data[type] = await (await i.getType(type)).text(); put(data) },
    readText: async () => globalThis.__testClipboard.data['text/plain'] ?? '',
    read: async () => [],
  }
  Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => kept })
  const native = Document.prototype.execCommand
  document.execCommand = function (name, ...rest) {
    if (!/^(copy|cut)$/i.test(name)) return native.call(document, name, ...rest)
    const selection = getSelection(), at = selection?.anchorNode
    const event = new ClipboardEvent(name.toLowerCase(), { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })
    ;(at instanceof Element ? at : at?.parentElement ?? document.body).dispatchEvent(event)
    const data = Object.fromEntries([...event.clipboardData.types].map((type) => [type, event.clipboardData.getData(type)]))
    put(event.defaultPrevented ? data : { 'text/plain': String(selection) })
    return true
  }
}
app.on('web-contents-created', (_event, wc) => {
  wc.copy = wc.cut = () => { throw new Error('a test copy leaves the clipboard alone') }
  for (const event of ['did-start-loading', 'dom-ready', 'did-finish-load']) wc.on(event, () => { wc.executeJavaScript(`(${inWindow})()`).catch(() => {}) })
})
