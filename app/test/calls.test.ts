import { beforeEach, expect, it } from 'vitest'
import { createCallLog, type Missed } from '../src/main/calls'

let clock: number, on: boolean, repeats: boolean, sounds: number[], missed: Missed[], log: ReturnType<typeof createCallLog>, begun: number
beforeEach(() => {
  begun = clock = 1_000_000_000_000; on = repeats = true; sounds = []; missed = []; log = createCallLog()
  log.hook({ on: () => on, repeats: () => repeats, signal: () => sounds.push((clock - begun) / 1000), missed: (m) => missed.push(m) })
})
function pass(seconds: number, apps: string[], o: { recording?: boolean; ready?: boolean } = {}) {
  for (let s = 0; s < seconds; s += 3) { clock += 3000; log.look(clock, new Set(apps), { recording: !!o.recording, ready: o.ready !== false }) }
}
const offered = (app: string) => { pass(3, [app]); return log.heard(app) }

it('a call that nobody records is said again, and told of afterwards', () => {
  expect(offered('Zoom')).toBe(true); pass(1800, ['Zoom'])
  expect(sounds).toEqual([63, 303])
  pass(117, []); expect(missed).toEqual([]); pass(6, [])
  expect(missed).toMatchObject([{ app: 'Zoom', known: true }]); expect(missed[0].to - missed[0].from).toBe(1800_000)
})
it('on screen there is a card, so the sound does not come again', () => { repeats = false; offered('Zoom'); pass(600, ['Zoom']); expect(sounds).toEqual([]) })
it('a call that was never recognised is heard after a minute', () => {
  pass(57, ['Chrome']); expect(sounds).toEqual([]); pass(9, ['Chrome']); expect(sounds).toHaveLength(1)
  pass(130, []); expect(missed).toMatchObject([{ app: 'Chrome', known: false }])
})
it('voice messages do not add up to a call', () => {
  for (let i = 0; i < 6; i++) { pass(9, ['Telegram']); pass(51, []) }
  pass(200, []); expect(missed).toEqual([]); expect(sounds).toEqual([])
})
it('a recorded call is not missed, and one recorded late neither', () => {
  offered('Zoom'); pass(120, ['Zoom']); pass(600, ['Zoom'], { recording: true }); pass(300, []); expect(missed).toEqual([])
})
it('a call that was over before the next recording began is still told of', () => {
  offered('Zoom'); pass(600, ['Zoom']); pass(30, []); pass(60, ['Slack'], { recording: true }); expect(missed).toMatchObject([{ app: 'Zoom' }])
})
it('a recording stopped by hand ends the matter; one that broke does not', () => {
  pass(60, ['Zoom'], { recording: true }); pass(600, ['Zoom']); pass(200, []); expect(sounds).toEqual([]); expect(missed).toEqual([])
  pass(60, ['Zoom'], { recording: true }); log.broke(); pass(600, ['Zoom']); expect(sounds.length).toBeGreaterThan(0); pass(200, []); expect(missed).toHaveLength(1)
})
it('a card closed by hand is an answer', () => { offered('Zoom'); log.decline('Zoom'); pass(600, ['Zoom']); pass(200, []); expect(missed).toEqual([]); expect(sounds).toEqual([]) })
it('the next call in the same app is heard, and both are told of', () => {
  offered('Zoom'); pass(600, ['Zoom']); pass(60, []); sounds.length = 0; pass(300, ['Zoom']); expect(sounds.length).toBeGreaterThan(0)
  pass(200, []); expect(missed).toHaveLength(2)
})
it('one that was not wanted stays so through a mute, and through a change of mode', () => {
  pass(60, ['Zoom'], { recording: true }); pass(9, ['Zoom']); pass(6, []); pass(3, ['Zoom']); expect(log.heard('Zoom')).toBe(false)
  pass(300, ['Zoom']); pass(200, []); expect(missed).toEqual([]); expect(sounds).toEqual([])
  on = false; offered('Slack'); log.decline('Slack'); on = true; pass(600, ['Slack']); pass(200, []); expect(missed).toEqual([]); expect(sounds).toEqual([])
})
it('back to back: the next call right after one that was stopped is heard and told of', () => {
  pass(60, ['Zoom'], { recording: true }); pass(6, ['Zoom']); pass(27, []); expect(offered('Zoom')).toBe(true); pass(600, ['Zoom']); pass(200, [])
  expect(sounds).toHaveLength(2); expect(missed).toHaveLength(1)
})
it('quitting tells of a call that goes on', () => { offered('Zoom'); pass(600, ['Zoom']); log.flush(); expect(missed).toHaveLength(1) })
it('says nothing while the app hides nothing, or while its first run is on', () => {
  on = false; pass(600, ['Zoom']); pass(200, []); on = true; pass(600, ['Slack'], { ready: false }); pass(200, [])
  expect(sounds).toEqual([]); expect(missed).toEqual([])
})
it('the same sound does not come twice', () => { pass(63, ['Telegram']); expect(sounds).toHaveLength(1); expect(log.heard('Telegram')).toBe(false) })
