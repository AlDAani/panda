// Meetings recorded with the iPhone app that Panda once paired with. None are made any more, but an older profile or
// backup may hold some, and they keep their language and their notes.
import type { Meeting, Store } from './store'
import { languageCode } from './asr/appleSpeech'

/** sourceId of a phone meeting whose notes are still the phone's draft: the computer's notes replace them once */
const DRAFT = 'phone-draft:'

export const isPhoneDraft = (m: Pick<Meeting, 'sourceId'> | undefined): boolean => !!m?.sourceId?.startsWith(DRAFT)
/** The language a phone recording was spoken in, as whisper's code: the phone said so, so it is not guessed */
export const phoneLanguage = (m: Pick<Meeting, 'sourceId' | 'language'> | undefined): string | undefined =>
  (m?.sourceId?.startsWith('phone') && languageCode(m.language)) || undefined
/** the computer is writing its own notes now: the draft mark goes, so later transcriptions keep them */
export const phoneDraftReplaced = (store: Pick<Store, 'updateMeeting'>, id: string) => store.updateMeeting(id, { sourceId: `phone:${id}` })
