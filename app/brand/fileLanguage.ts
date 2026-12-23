import { isSpoken, whisperLanguage, type Spoken } from '../src/shared/spoken'

/** The language picked for an uploaded file. Kept with its meeting, so a transcription that goes on after a restart is still told it. */
type Source = { sourceId?: string } | undefined | null
export const uploadSource = (id: string, spoken: Spoken): string => `upload:${spoken}:${id}`
export const uploadSpoken = (m: Source): Spoken | undefined => {
  const [from, spoken] = m?.sourceId?.split(':') ?? []
  return from === 'upload' && isSpoken(spoken) ? spoken : undefined
}
/** What the transcriber is told: a language, null to listen for it, undefined for a file with none picked (Settings decide). */
export const uploadLanguage = (m: Source): string | null | undefined => {
  const spoken = uploadSpoken(m)
  return spoken === undefined ? undefined : whisperLanguage(spoken) ?? null
}
/** The transcript was read again in another language, and that one took its place: from now on it counts. */
export const uploadReread = (m: { id: string; sourceId?: string }, spoken: Spoken | null | undefined): { sourceId?: string } =>
  (spoken && uploadSpoken(m) !== undefined ? { sourceId: uploadSource(m.id, spoken) } : {})
