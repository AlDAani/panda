// Settings → iPhone talks to the companion through these. Each answers the status as it is then, a failure too, so the
// window shows what is true rather than an error it can't place. Only a switch that could not be saved is an error.
import { ipcMain, shell } from 'electron'
import type { PhoneConnection } from './connection'

export function hookCompanion(c: Pick<PhoneConnection, 'status' | 'set' | 'startPairing' | 'cancelPairing' | 'unpair'>) {
  ipcMain.handle('companion:status', () => c.status())
  ipcMain.handle('companion:set', async (_e, on: unknown) => { if (typeof on === 'boolean') await c.set(on); return c.status() })
  // the code itself is in the status; a failure's reason too (keychain, listen)
  ipcMain.handle('companion:start-pairing', async () => {
    try { await c.startPairing(); return { ok: true, status: c.status() } } catch { return { ok: false, status: c.status() } }
  })
  ipcMain.handle('companion:cancel-pairing', async () => { await c.cancelPairing().catch(() => {}); return c.status() })
  ipcMain.handle('companion:unpair', async () => { await c.unpair().catch(() => {}); return c.status() })
  ipcMain.handle('companion:open-network-settings', async () => {
    // shortcut: the Local Network anchor is unverified; use the parent pane until macOS supports a confirmed anchor.
    if (process.platform === 'darwin') await shell.openExternal('x-apple.systempreferences:com.apple.preference.security')
  })
}
