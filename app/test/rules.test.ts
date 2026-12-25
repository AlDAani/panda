import { describe, expect, it } from 'vitest'
import { CALL_OVER_MS, eventNow, hiddenCallOver, nextCall, STOP_AFTER_MS, type Gap } from '../src/main/rules'

const MIN = 60_000
const call = { byHand: false, seen: true, heldMs: 30 * MIN, micIdleMs: 0, silentMs: 0, callApp: true }

describe('hiddenCallOver', () => {
  it('ends two minutes after the call app let go of the mic, once it is quiet', () => {
    expect(hiddenCallOver({ ...call, micIdleMs: STOP_AFTER_MS, silentMs: MIN, callApp: false })).toBe(true)
    expect(hiddenCallOver({ ...call, micIdleMs: STOP_AFTER_MS - 1, silentMs: MIN, callApp: false })).toBe(false)
    expect(hiddenCallOver({ ...call, micIdleMs: STOP_AFTER_MS, silentMs: MIN - 1, callApp: false })).toBe(false)
  })
  it('goes on while the call app holds the mic, for up to half an hour of silence', () => {
    expect(hiddenCallOver({ ...call, silentMs: 29 * MIN })).toBe(false)
    expect(hiddenCallOver({ ...call, silentMs: 30 * MIN })).toBe(true)
  })
  it('goes on when the conversation moved to another call app', () => {
    expect(hiddenCallOver({ ...call, micIdleMs: 10 * MIN, silentMs: 2 * MIN, themSilentMs: 6 * MIN })).toBe(false)
  })
  it('with the other side not recorded at all, the mic alone ends it', () => {
    const o = { ...call, silentMs: 0, themSilentMs: undefined, callApp: false }
    expect(hiddenCallOver({ ...o, micIdleMs: CALL_OVER_MS })).toBe(true)
    expect(hiddenCallOver({ ...o, micIdleMs: STOP_AFTER_MS })).toBe(false)
  })
  it('started by hand, a short hold of the mic is no call', () => {
    const o = { ...call, byHand: true, micIdleMs: 3 * MIN, silentMs: 3 * MIN, callApp: false }
    expect(hiddenCallOver({ ...o, heldMs: 5_000 })).toBe(false)
    expect(hiddenCallOver({ ...o, heldMs: MIN })).toBe(true)
  })
  it('talk in the room after the call does not keep it going for ever', () => {
    const o = { ...call, micIdleMs: CALL_OVER_MS, silentMs: 0, callApp: false }
    expect(hiddenCallOver({ ...o, themSilentMs: CALL_OVER_MS })).toBe(true)
    expect(hiddenCallOver({ ...o, themSilentMs: MIN })).toBe(false)
  })
  it('a paused recording ends too', () => {
    expect(hiddenCallOver({ ...call, paused: true, micIdleMs: CALL_OVER_MS, callApp: false })).toBe(true)
    expect(hiddenCallOver({ ...call, paused: true, micIdleMs: STOP_AFTER_MS, callApp: false })).toBe(false)
  })
  it('without a call app only fifteen quiet minutes end it', () => {
    const o = { ...call, byHand: true, seen: false, heldMs: 0, callApp: false }
    expect(hiddenCallOver({ ...o, micIdleMs: 20 * MIN, silentMs: 14 * MIN })).toBe(false)
    expect(hiddenCallOver({ ...o, micIdleMs: 20 * MIN, silentMs: 15 * MIN })).toBe(true)
  })
})

describe('nextCall', () => {
  const run = (steps: [number, boolean, number][]) => { const g: Gap = {}; return steps.map(([s, onCall, quiet]) => nextCall(g, { onCall, seen: true, now: s * 1000, silentMs: quiet * 1000 })) }
  it('a call after a quiet gap is another one', () => {
    expect(run([[0, true, 0], [2, true, 0], [30, false, 20], [60, false, 50], [62, true, 0], [64, true, 0]])).toEqual([false, false, false, false, true, false])
  })
  it('a dropped call that is joined again is the same one', () => {
    expect(run([[0, true, 0], [10, false, 8], [30, true, 28]])).toEqual([false, false, false])
  })
  it('a quiet stretch long ago does not split a conversation', () => {
    expect(run([[0, true, 0], [50, false, 46], [80, false, 3], [110, false, 5], [112, true, 0]]).at(-1)).toBe(false)
  })
  it('people still talking means the conversation goes on', () => {
    expect(run([[0, true, 0], [60, false, 3], [120, false, 5], [121, true, 0]])).toEqual([false, false, false, false])
  })
})

describe('eventNow', () => {
  const now = 1_000_000_000_000
  const e = (id: string, start: number, end: number, url: string | null = 'https://meet.google.com/a', attendees: unknown[] = []) => ({ id, start: now + start * MIN, end: now + end * MIN, url, attendees })
  it('takes the one that is starting over the one that is ending', () => {
    expect(eventNow([e('old', -58, 2), e('new', 2, 32)], now)?.id).toBe('new')
  })
  it('leaves focus time and all-day entries alone', () => {
    expect(eventNow([e('focus', 0, 60, null), e('day', -600, 800, null, [1, 2])], now)).toBeUndefined()
  })
  it('finds a call joined late', () => { expect(eventNow([e('late', -25, 5)], now)?.id).toBe('late') })
  it('forgets one that ended', () => { expect(eventNow([e('done', -9, 0)], now)).toBeUndefined() })
})
