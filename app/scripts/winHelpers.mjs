// What a Windows Panda carries in resources\bin: what scripts/macHelpers.mjs is for a Mac. electron-builder.yml names the
// same files, and scripts/check-win.mjs looks for them in the finished app.

/** crate folder in native/, and the program it builds */
export const CRATES = [['panda-audio-win', 'panda-audio.exe'], ['panda-system', 'panda-system.exe'], ['panda-mcp-relay', 'panda-mcp.exe']]
export const SPEECH = ['whisper-server.exe', 'parakeet-server.exe']
export const WIN_HELPERS = [...CRATES.map(([, program]) => program), ...SPEECH]

/** whisper.cpp's libraries, one for each kind of processor and one for the graphics card. Their names are its own, and known only once they are built. */
export const isLibrary = (name) => /^[\w.-]+\.dll$/i.test(name)
export const isWinHelper = (name) => WIN_HELPERS.includes(name) || isLibrary(name)
