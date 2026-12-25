// Meetings recorded with the iPhone app (companion/phoneImport.ts). An older profile or a backup may hold some too, so
// they keep their language and their notes whether or not a phone is paired.
import type { Meeting, Store } from './store'
import { languageCode } from './asr/appleSpeech'

/** sourceId of a phone meeting whose notes are still the phone's draft: the computer's notes replace them once */
const DRAFT = 'phone-draft:'

/** what marks a meeting as the phone's: with a draft summary, or without */
export const phoneSource = (id: string, draft: boolean) => (draft ? DRAFT : 'phone:') + id
export const isPhoneDraft = (m: Pick<Meeting, 'sourceId'> | undefined): boolean => !!m?.sourceId?.startsWith(DRAFT)
/** The language a phone recording was spoken in, as whisper's code: the phone said so, so it is not guessed */
export const phoneLanguage = (m: Pick<Meeting, 'sourceId' | 'language'> | undefined): string | undefined =>
  (m?.sourceId?.startsWith('phone') && languageCode(m.language)) || undefined
/** the computer is writing its own notes now: the draft mark goes, so later transcriptions keep them */
export const phoneDraftReplaced = (store: Pick<Store, 'updateMeeting'>, id: string) => store.updateMeeting(id, { sourceId: phoneSource(id, false) })
