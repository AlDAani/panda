import { tokens } from '../src/main/asr/echo'

/** A chunk shorter than this says too little about its language. */
const MIN_SAMPLES = 16_000 * 2.5
const SURE = 0.8

type Heard = { language: string; prob: number; text: string }
/**
 * Auto: a track once heard in English goes to Cohere, which writes English whatever it hears. whisper, which hears the
 * language, is asked again on every longer chunk, so a call that switches to Russian is not written down as English.
 * It takes one chunk when it is long and clear, or two in a row: a wrong guess would spoil an English transcript.
 */
export function createLanguageCheck() {
  const before: Record<string, string | undefined> = {}
  let failed = false
  return async (track: string, samples: Float32Array, had: string, hear: () => Promise<Heard>): Promise<boolean> => {
    if (failed || samples.length < MIN_SAMPLES) return false
    try {
      const r = await hear(), words = tokens(r.text).length
      const other = r.language !== 'auto' && r.language !== had && r.prob >= SURE && words >= 3 ? r.language : undefined
      const left = !!other && (before[track] === other || (samples.length >= 2 * MIN_SAMPLES && r.prob >= 0.97 && words >= 6))
      before[track] = left ? undefined : other
      return left
    } catch (e) {
      // only a second opinion: without it the track goes on as it was, and it is not asked for again in this meeting
      failed = true
      console.warn('PANDA', 'the language is no longer checked in this meeting', e)
      return false
    }
  }
}

/**
 * Names and dictionary words are put right in the transcript by how English sounds and by an English word list. For any
 * other script that turns a correct word into another one ("Иваном" into "Иванова"), so only Latin terms take part.
 */
export const respellable = (term: string): boolean => !/\p{L}/u.test(term.replace(/\p{Script=Latin}/gu, ''))
