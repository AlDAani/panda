import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const app = vi.hoisted(() => ({ isPackaged: true, getPath: (name: string) => `/fake/${name}` }))
vi.mock('electron', () => ({ app, default: { app } }))
const { appName, userDataDir, isFake } = await import('../src/main/paths')

afterEach(() => { app.isPackaged = true; delete process.env.PANDA_USER_DATA; delete process.env.PANDA_FAKE })

describe('userDataDir', () => {
  it('is the separate profile when one is set (tests)', () => {
    process.env.PANDA_USER_DATA = '/tmp/profile'
    expect(userDataDir()).toBe('/tmp/profile')
  })
  it("is the installed app's Panda folder in app data otherwise", () => {
    expect(appName()).toBe('Panda')
    expect(userDataDir()).toBe(join('/fake/appData', 'Panda'))
  })
  it("is never the installed app's folder or name when run from the sources", () => {
    app.isPackaged = false
    expect(appName()).toBe('Panda Dev')
    expect(userDataDir()).toBe(join('/fake/appData', 'Panda Dev'))
  })
})

describe('isFake', () => {
  it('is on only with PANDA_FAKE=1', () => {
    expect(isFake()).toBe(false)
    process.env.PANDA_FAKE = '1'
    expect(isFake()).toBe(true)
  })
})
