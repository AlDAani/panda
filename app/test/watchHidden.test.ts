import { beforeEach, expect, it, vi } from 'vitest'
import type { Reading } from '../src/main/detectSignals'
import type { Meeting } from '../src/main/store'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, nativeTheme: {}, screen: {}, BrowserWindow: class {} }))
let hiding = true
let since = -Infinity
vi.mock('../src/main/windows', () => ({ discreet: () => hiding, stealthy: () => hiding, hiddenWhenSharing: () => hiding, quietRules: () => hiding, quietFor: (ms: number, now: number) => Math.min(ms, now - since) }))
import { Watcher } from '../src/main/watch'
import { callLog } from '../src/main/calls'
import { tellMode } from '../src/shared/visibility'

const zoom = { bundleId: 'us.zoom.xos', name: 'zoom.us' }
let clock: number, reading: Reading, active: Meeting | null, log: string[], talkedAt: number, themAt: number, paused: boolean, w: Watcher
const m = (o: Partial<Meeting> = {}) => ({ id: 'm1', title: 'Review', startedAt: clock, endedAt: null, eventId: null, app: 'Zoom', attendees: [], state: 'recording', language: null, ...o }) as Meeting
const make = () => new Watcher({
  read: async () => reading, now: () => clock, active: () => active, bindApp: (_id, app) => (active = { ...active!, app }),
  offer: (p) => log.push('offer:' + p.key), askStop: () => log.push('ask'), hide: () => log.push('hide'),
  silentMs: () => (paused ? 0 : clock - talkedAt), themSilentMs: () => (paused ? 0 : clock - themAt), paused: () => paused,
  nextCall: (x) => { log.push('next:' + x.id); active = null },
  autoStop: (x) => { log.push('stop:' + x.id); active = null }, autoStopOn: () => true,
})
/** the time passes in 2-second looks; both sides talk while told to */
async function pass(seconds: number, o: { me?: boolean; them?: boolean } = {}) {
  for (let s = 0; s < seconds; s += 2) { clock += 2000; if (o.me || o.them) talkedAt = clock; if (o.them) themAt = clock; await w.tick() }
}
const teams = { bundleId: 'com.microsoft.teams2', name: 'Microsoft Teams' }
const onCall = (on: boolean) => { reading = { micApps: on ? [zoom] : [], events: [] } }
beforeEach(() => { hiding = true; since = -Infinity; clock = 1_000_000_000_000; talkedAt = themAt = clock; paused = false; log = []; onCall(true); active = m(); w = make() })

it('stops by itself two minutes after the call, and asks nobody', async () => {
  await pass(300, { them: true }); onCall(false)
  await pass(110); expect(log.filter((x) => x !== 'hide')).toEqual([])
  await pass(20); expect(log.filter((x) => x !== 'hide')).toEqual(['stop:m1'])
})
it('started by hand, it ends with its call too', async () => {
  active = m({ app: null }); await pass(120, { them: true }); onCall(false); await pass(130)
  expect(log).toContain('stop:m1')
})
it('talk in the room does not keep it going', async () => {
  await pass(120, { them: true }); onCall(false); await pass(290, { me: true }); expect(log).not.toContain('stop:m1')
  await pass(20, { me: true }); expect(log).toContain('stop:m1')
})
it('paused, it still ends', async () => {
  await pass(120, { them: true }); paused = true; onCall(false); await pass(310); expect(log).toContain('stop:m1')
})
it('a second call gets a note of its own', async () => {
  await pass(120, { them: true }); onCall(false); await pass(80); onCall(true); await pass(4)
  expect(log).toContain('next:m1'); expect(log).not.toContain('stop:m1')
})
it('a call joined again after a drop stays one note', async () => {
  await pass(120, { them: true }); onCall(false); await pass(20); onCall(true); await pass(60, { them: true })
  expect(log.filter((x) => x !== 'hide')).toEqual([])
})
it('a conversation that moved to another app goes on, and ends with that one', async () => {
  await pass(120, { them: true }); reading = { micApps: [teams], events: [] }
  await pass(200, { me: true }); await pass(400)
  expect(log.filter((x) => x !== 'hide')).toEqual([])
  onCall(false); await pass(130); expect(log).toContain('stop:m1')
})
it('an app that was on the mic before the call neither keeps it going nor gets a recording', async () => {
  const discord = { bundleId: 'com.hnc.Discord', name: 'Discord' }
  reading = { micApps: [zoom, discord], events: [] }; await pass(300, { them: true })
  reading = { micApps: [discord], events: [] }; await pass(130)
  expect(log.filter((x) => x !== 'hide')).toEqual(['stop:m1'])
})
const discord = { bundleId: 'com.hnc.Discord', name: 'Discord' }
const before = async (...apps: typeof discord[]) => { active = null; reading = { micApps: apps, events: [] }; await pass(600); log.length = 0 }
it.each([['first', [discord, zoom]], ['last', [zoom, discord]]])('the call that came last is the one recorded, with Discord listed %s', async (_n, apps) => {
  await before(discord); reading = { micApps: apps, events: [] }; await pass(60); log.length = 0
  active = m({ app: null }); await pass(200, { them: true })
  expect(active!.app).toBe('Zoom')
  reading = { micApps: [zoom], events: [] }; await pass(400); expect(log).not.toContain('stop:m1')
  reading = { micApps: [zoom, discord], events: [] }; await pass(20, { them: true }); reading = { micApps: [], events: [] }; await pass(130)
  expect(log).toContain('stop:m1')
})
it('Join and record does not take Discord for the meeting', async () => {
  await before(discord); active = m({ app: null }); w.joined('m1'); await pass(30)
  expect(active!.app).toBeNull()
  reading = { micApps: [discord, zoom], events: [] }; await pass(200, { them: true }); expect(active!.app).toBe('Zoom')
  reading = { micApps: [discord], events: [] }; await pass(130); expect(log).toContain('stop:m1')
})
it('one empty look at the mic does not make Discord the call', async () => {
  reading = { micApps: [zoom, discord], events: [] }; await pass(120, { them: true })
  onCall(false); await pass(2, { them: true }); reading = { micApps: [zoom, discord], events: [] }; await pass(60, { them: true })
  reading = { micApps: [discord], events: [] }; await pass(130); expect(log).toContain('stop:m1')
})
it('half an hour with nobody heard ends it, whatever holds the mic', async () => {
  await before(discord); talkedAt = themAt = clock; active = m({ app: null }); await pass(1700); expect(log).not.toContain('stop:m1')
  await pass(120); expect(log).toContain('stop:m1')
})
it('a call answered during the call is the next one', async () => {
  await pass(120, { them: true }); reading = { micApps: [zoom, teams], events: [] }; await pass(20)
  reading = { micApps: [teams], events: [] }; await pass(300)
  expect(log.filter((x) => x !== 'hide')).toEqual([])
})
it('a pre-join screen before a recording started by hand does not split it', async () => {
  active = m({ app: null }); await pass(6); onCall(false); await pass(80); onCall(true); await pass(20, { them: true })
  expect(log.filter((x) => x !== 'hide')).toEqual([])
})
it('a video played after the call does not keep it going for ever', async () => {
  await pass(120, { them: true }); onCall(false); await pass(5300, { them: true }); expect(log).not.toContain('stop:m1')
  await pass(120, { them: true }); expect(log).toContain('stop:m1')
})
it('a second call during a pause is noticed', async () => {
  await pass(120, { them: true }); paused = true; onCall(false); await pass(80); onCall(true); await pass(4)
  expect(log).toContain('next:m1')
})
it('without hiding, a recording is not split when the call app takes the mic again', async () => {
  hiding = false; await pass(120, { them: true }); onCall(false); await pass(80); onCall(true); await pass(4)
  expect(log).not.toContain('next:m1')
})

it('rules that began in the middle of a recording do not count the quiet before them', async () => {
  hiding = false; active = m({ app: null }); onCall(false); await pass(1200); hiding = true; since = clock
  await pass(600); expect(log).not.toContain('stop:m1')
  await pass(320); expect(log).toContain('stop:m1')
})
const idle = async (seconds = 4) => { active = null; await pass(seconds) }
const offers = () => log.filter((x) => x.startsWith('offer')).length
it('another mode chosen during a call offers it again, once', async () => {
  await idle(600); expect(offers()).toBe(1)
  tellMode(); await pass(20); expect(offers()).toBe(2)
})
it('a call whose card was closed is not offered again by another mode', async () => {
  await idle(); w.dismiss(log.find((x) => x.startsWith('offer'))!.slice(6)); tellMode(); await pass(20); expect(offers()).toBe(1)
})
it('a recording that broke leaves its call on offer; one that was stopped does not', async () => {
  await pass(60, { them: true }); await idle(20); expect(offers()).toBe(0)
  active = m({ id: 'm2' }); await pass(60, { them: true }); callLog.broke(); await idle(20); expect(offers()).toBe(1)
})
