import { describe, expect, it } from 'vitest'
import { linkInArgs, linkRoute, linkedMeeting, meetingLink, registersLinks } from '../src/main/meetingLink'

const ID = '3f2b8c1e-5a47-4d09-9c1b-7e2a6f0d4b11'

describe('a link to a meeting', () => {
  it('is panda://meeting/<id>, and reads back to the same id', () => {
    expect(meetingLink(ID)).toBe(`panda://meeting/${ID}`)
    expect(linkedMeeting(meetingLink(ID))).toBe(ID)
    // an uploaded file's meeting has a token for an id, not a UUID
    expect(linkedMeeting('panda://meeting/aB3_x-9')).toBe('aB3_x-9')
  })

  it('names no meeting when it is anything but exactly that', () => {
    for (const link of [
      '', 'panda:', 'panda://', 'panda://meeting', 'panda://meeting/', `panda:meeting/${ID}`, `panda:/meeting/${ID}`, `panda:///meeting/${ID}`,
      // other schemes, hosts and actions
      `https://meeting/${ID}`, `pandas://meeting/${ID}`, `file://meeting/${ID}`, `panda-audio://meeting/${ID}`, `PANDA://meeting/${ID}`, `panda://Meeting/${ID}`,
      `panda://note/${ID}`, `panda://settings`, `panda://record/${ID}`, `panda://meeting.evil.example/${ID}`, `panda://user:pw@meeting/${ID}`, `panda://meeting:80/${ID}`,
      // more than an id
      `panda://meeting/${ID}/`, `panda://meeting/${ID}/delete`, `panda://meeting//${ID}`, `panda://meeting/${ID}?record=1`, `panda://meeting/${ID}#stop`,
      `panda://meeting/${ID} --hidden`, ` panda://meeting/${ID}`, `panda://meeting/${ID}\n`, `panda://meeting/${ID}\0`,
      // paths and encodings
      'panda://meeting/..', 'panda://meeting/../settings', 'panda://meeting/..%2Fsettings', 'panda://meeting/%2e%2e', `panda://meeting/${ID}%00`, 'panda://meeting/a%20b',
      'panda://meeting/a\\b', 'panda://meeting/a.b', 'panda://meeting/mötet', 'panda://meeting/<script>',
      // too long for an id
      `panda://meeting/${'a'.repeat(65)}`, `panda://meeting/${'a'.repeat(1_000_000)}`,
    ]) expect(linkedMeeting(link), JSON.stringify(link.slice(0, 80))).toBeNull()
  })

  it('goes to the meeting when there is one, and to the meeting list otherwise', () => {
    const there = (id: string) => id === ID
    expect(linkRoute(meetingLink(ID), there)).toBe(`/note/${ID}`)
    expect(linkRoute(meetingLink('gone'), there)).toBe('')
    expect(linkRoute('panda://settings', there)).toBe('')
    expect(linkRoute(`panda://meeting/${ID}/../../settings`, there)).toBe('')
    // a bad link is never looked up
    expect(linkRoute('panda://meeting/../x', () => { throw new Error('looked up') })).toBe('')
  })

  it('is found among the arguments Windows and Linux start Panda with', () => {
    expect(linkInArgs(['C:\\Panda\\Panda.exe', meetingLink(ID)])).toBe(meetingLink(ID))
    expect(linkInArgs(['/opt/panda', '--no-sandbox', 'panda://anything else'])).toBe('panda://anything else')
    expect(linkInArgs(['/opt/panda', 'PANDA://meeting/x'])).toBe('PANDA://meeting/x')
    expect(linkInArgs(['/opt/panda', '--hidden', '--started-by=ai-app'])).toBeUndefined()
    expect(linkInArgs(['/opt/panda', '--url=panda://meeting/x', '/home/me/panda:notes'])).toBeUndefined()
  })
})

describe('registering panda:// with the system', () => {
  const installed = { packaged: true, fake: false, profile: false, appImage: false }
  it('is done by the installed app on Windows and by the Linux AppImage; a Mac reads it from the app itself', () => {
    expect(registersLinks({ ...installed, platform: 'win32' })).toBe(true)
    expect(registersLinks({ ...installed, platform: 'linux', appImage: true })).toBe(true)
    expect(registersLinks({ ...installed, platform: 'linux' })).toBe(false)
    expect(registersLinks({ ...installed, platform: 'darwin' })).toBe(false)
  })
  it('never while developing, testing or on a separate profile, so links keep opening the installed Panda', () => {
    for (const platform of ['win32', 'linux']) {
      expect(registersLinks({ ...installed, appImage: true, platform, packaged: false })).toBe(false)
      expect(registersLinks({ ...installed, appImage: true, platform, fake: true })).toBe(false)
      expect(registersLinks({ ...installed, appImage: true, platform, profile: true })).toBe(false)
    }
  })
})
