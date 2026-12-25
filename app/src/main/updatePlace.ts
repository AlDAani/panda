import type { PandaUpdate, Release } from '../shared/updateRules'

/** why an update was refused, in the words of its page */
export class Refused extends Error { constructor(readonly why: NonNullable<PandaUpdate['error']>, message: string) { super(message) } }

/** What differs from one system to the other in an update: where this app is, what is downloaded for it and how it goes in. */
export type UpdatePlace = {
  /** this app, when it is in a place where it can be replaced */
  own: string | undefined
  /** the list of versions and the file of one version; feed: a test's own server */
  list(feed?: string): string
  asset(version: string, feed?: string): string
  /** the name of the download on the disk */
  file: string
  /** bytes that have to be free; places: the folders that are asked, besides the download's own */
  room(r: Release): { bytes: number; places: string[] }
  /** may this release be downloaded at all? Refuses, or says nothing */
  allowed(r: Release): Promise<void>
  /** the whole download, as it should be, is here: checked and made ready. What is put in place later */
  ready(download: string, r: Release, signal: AbortSignal): Promise<string>
  /** the same again after a restart, from the folder of that version; throws when it is not usable any more */
  usable(dir: string, r: Release): Promise<string>
  /** may the app's folder be changed? */
  replaceable(): boolean
  /** the last look before the app quits for its update; without one it quits at once */
  prepare?(fresh: string, r: Release, folder: string): Promise<void>
  /** the app has quit: whoever puts the new one in its place is started. failed: the file that says it did not go in */
  swap(d: { fresh: string; folder: string; failed: string; profile: string; test: boolean }): void
  /** said once at the next start when it did not go in; without it only the card and the dialog say so */
  tellFailure?(version: string): { title: string; body: string; to?: string }
  /** never throws */
  remove(path: string): Promise<void>
}
