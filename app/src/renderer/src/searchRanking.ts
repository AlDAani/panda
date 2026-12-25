import { labelWords, PALETTE_MEETINGS, shortTitleQuery } from '../../shared/searchQuery'
import { language } from '../../shared/i18n'
import type { SearchPersonMatch } from '../../shared/searchPeople'
import { fit, isDoing, likeWord, meaning, wordsOf } from './wordSearch'
export type Command = {
  id?: string; label: string; group: string; synonyms?: string[]; query?: string
  /** other names of the place it leads to: one that begins like this goes before another command whose label only begins so ("hide" is Visibility before Hide sidebar) */
  names?: string[]
  /** names that count only when they are typed whole, for they begin with a word like any other ("open") */
  whole?: string[]
  /** a place of the app's own that is looked for by what it is about. These words lead there, wherever they stand in what was typed */
  finds?: string[]
  /** more words of the same matter, which lead nowhere by themselves */
  around?: string
  /** the lines on its page, each of which finds it when it is typed whole */
  lines?(): string[]
  /** what is the person's own goes first when its name has the word as well: "check" is the meeting "Launch check-in" before Check for updates */
  yields?: boolean
}
type Meeting = { meetingId?: string; title?: string; confident?: boolean }
/** Equal matches: the one with the most meetings first, then the one with the latest meeting. */
export const byMeetings = (a: { count: number; latestAt?: number }, b: { count: number; latestAt?: number }) => b.count - a.count || (b.latestAt ?? 0) - (a.latestAt ?? 0)

// an apostrophe says nothing: "don't", "don’t" and "dont" are one word
const normalize = (text: string) => text.trim().toLocaleLowerCase().replace(/['’‘`]/g, '').replace(/\s+/g, ' ')
/** Another name of a place began like what was typed */
const NAMED = 3.9

/** Exact label > label prefix > another name's prefix > word start > group/synonym > substring. */
export function scoreCommand(command: Command, query: string): number {
  const q = normalize(query), label = normalize(command.label)
  // A parsed date matches its original query, even when its formatted label uses different words.
  if (command.query !== undefined) return q && normalize(command.query) === q ? 5 : 0
  if (!q) return 0
  if (label === q) return 5
  const words = (text: string) => labelWords(text, language())
  if (label.startsWith(q) && (q.includes(' ') || words(label).some(word => label.startsWith(word)))) return 4
  if (([...q].length >= 3 && command.names?.some(name => normalize(name).startsWith(q))) || command.whole?.some(name => normalize(name) === q)) return NAMED
  if ([...q].length === 1) return 0
  const aliases = [command.group, ...(command.synonyms ?? [])].map(normalize)
  const terms = q.includes(' ') ? words(q) : [q]
  return terms.length ? Math.min(...terms.map((word) => {
    if (word.length >= 2 && [label, ...(command.names ?? [])].some((name) => words(name).some((part) => part.startsWith(word)))) return 3
    if (word.length >= 2 && aliases.some((alias) => words(alias).some((part) => part.startsWith(word)))) return 2
    return word.length >= 3 && [label, ...aliases].some((text) => text.includes(word)) ? 1 : 0
  })) : 0
}

/** All of what was typed is about this place of the app, some of it, or none */
const ALL = 2, SOME = 1
type Found = { found: 0 | typeof SOME | typeof ALL; /** how many of the words that were typed are its own, small ones and what is to be done included: it decides between equals */ share?: number }
/**
 * Whether what was typed is about a place of the app itself, in whatever words. Meetings are about calls, people and
 * releases too, so one of the place's own words has to be there.
 */
export function foundByWords(command: Command, query: string): Found {
  if (!command.finds) return { found: 0 }
  const typed = wordsOf(query), said = [...new Set(meaning(query))]
  if (command.lines?.().some(line => wordsOf(line).join(' ') === typed.join(' '))) return { found: ALL }
  const left = new Set(said), hit = command.finds.filter(phrase => {
    const words = wordsOf(phrase)
    return typed.some((_, at) => {
      const here = typed.slice(at, at + words.length)
      const fits = here.length === words.length && here.every((word, i) => likeWord(word, words[i]))
      if (fits) for (const word of here) left.delete(word)
      return fits
    })
  })
  if (!hit.length) return { found: 0 }
  const around = wordsOf(command.around ?? ''), unknown = [...left].filter(word => !isDoing(word) && !fit(word, around))
  return { found: !unknown.length ? ALL : unknown.length * 2 <= said.length ? SOME : 0,
    share: typed.filter(word => (said.includes(word) && !left.has(word)) || fit(word, around, 'word', true)).length / typed.length }
}
/** How something is done, or where it is */
const HOW = /^\s*(how (to|do i|can i)|can i|do i have|am i|wheres?|как|где|можно)(?!\p{L})/iu
/** Why it is gone */
const GONE = /^\s*(why|почему|куда)(?!\p{L}).*(disappear|vanish|gone|missing|lost|hid|пропа|исчез|скры|прячет|дел(ся|ась|ось|ись)|нет)/iu
/** Which version this is */
const WHICH = /^\s*(what|which|какая|какой)( is|s)?( my| the| this| current| app| panda\S*| у меня| сейчас| стоит| установлена| это| номер)* (version|build|верси|сборк)/iu
/** Said of people and their plans */
const TEAM = /(?<!\p{L})(we|us|our|they|them|their|he|she|his|her|who|when|should|мы|нас|нам|нами|наш\p{L}*|они|их|им|он|она|его|ее|кто|когда)(?!\p{L})|^\s*(where|где).*(next meeting|следующ\p{L}* встреч)/iu
/**
 * A question put to the app and not to the meetings. Only the few ways in which people ask that: "Did we change the
 * icon?" and "When is the new version?" have no other words than "icon" and "version", and are about work.
 */
export function asksTheApp(query: string): boolean {
  const text = query.toLocaleLowerCase().replace(/['’‘`]/g, '').replaceAll('ё', 'е')
  return !TEAM.test(text) && [HOW, GONE, WHICH].some(way => way.test(text))
}

export function isSearchQuestion(query: string): boolean {
  const text = query.trim()
  return /[?？؟]$/.test(text) || /^(who|what|when|where|why|how|did|do|does|is|are|can|could|would|should|was|were|will|have|has)\b/i.test(text)
}

/** What was asked beside "today", for searchPalette: nothing when it is another day, or when a person was named too */
export const besideToday = (search: { text: string; date?: { start: number }; jumpAt?: number; people: unknown[] }, now = new Date()): string | undefined =>
  (search.date && search.jumpAt !== undefined && !search.people.length && search.date.start === new Date(now).setHours(0, 0, 0, 0) ? search.text : undefined)

/** today: the query without the day that was read in it, when that day is today. What is asked of the app itself ("check for updates today") is no question about a day. */
export function searchPalette<C extends Command, M extends Meeting, P extends SearchPersonMatch = SearchPersonMatch>(
  commands: C[], meetings: M[], query: string, askQuery = query, people: P[] = [], filtered = false, defaults: C[] = [], today?: string,
) {
  const question = isSearchQuestion(askQuery), typed = query.trim(), rest = today?.trim()
  const own = (command: Command) => !command.id?.startsWith('folder-')
  const scored = !typed ? [] : commands.filter(c => !filtered || c.query !== undefined || (!!rest && !!c.finds)).map(command => {
    const text = filtered && command.query === undefined ? rest! : query, score = scoreCommand(command, text), words = foundByWords(command, text)
    // the beginning of a name that is a word like any other ("soft", "full") says nothing beside a meeting that has it
    return { command, score, words, vague: score === NAMED && meetings.length > 0 && !words.found }
  })
  const second = scored.some(c => own(c.command) && c.score === NAMED && !c.vague)
  /** where its line stands. A meeting scores 0 when only its text has the words, from 3 on when its title does */
  const place = ({ command, score, vague, words }: typeof scored[number]): number => {
    const all = words.found === ALL, share = words.share ?? 0
    // asked of the app and not of the meetings
    if (question && all && asksTheApp(askQuery)) return 6.5 + share / 10
    if (filtered && command.query === undefined && (score >= 2 || all) && !meetings.length) return 5.5 + share / 10
    if (vague) return -1
    if (score >= 3 && score < 5) return command.yields ? 2.95 : second && own(command) && score === 4 ? 2.9 : score
    // found by a word it is about, it stands below every meeting that has the word, and before a page that has it among others
    return score >= 2 ? score : all && !meetings.length ? 2.1 + share / 10 : words.found - 4 + share
  }
  const ranked = scored.filter(c => c.score >= 2 || c.words.found).map(c => ({ ...c, at: place(c) })).sort((a, b) => b.at - a.at)
  const days = ranked.filter(c => c.command.query !== undefined), actions = ranked.filter(c => own(c.command) && c.command.query === undefined)
  // the names first, then what is wholly about it, and what is so only in part when there is nothing better
  const best = [actions.filter(c => c.score >= 3), actions.filter(c => c.score >= 2 || c.words.found === ALL), actions].find(list => list.length) ?? []
  const first = typed ? [...best.slice(0, 3), ...days].map(c => c.command) : defaults.slice(0, 3)
  const folders = ranked.filter(c => !own(c.command)).slice(0, 3)
  const rows = [
    ...(question ? [{ kind: 'ask' as const, query: askQuery.trim() }] : []),
    ...first.map(command => ({ kind: 'command' as const, command })),
    ...people.slice(0, 3).map(person => ({ kind: 'person' as const, ...person })),
    ...folders.map(({ command }) => ({ kind: 'command' as const, command })),
    ...meetings.filter(meeting => !shortTitleQuery(query) || labelWords(meeting.title ?? '', language()).some(word => word.startsWith(normalize(query)) || word.startsWith(query.trim().toLocaleLowerCase())))
      .slice(0, typed ? PALETTE_MEETINGS : 2).map(meeting => ({ kind: 'meeting' as const, meeting })),
  ]
  if (typed) {
    const score = (row: typeof rows[number]) => row.kind === 'ask' ? 6
      : row.kind === 'command' ? ranked.find(c => c.command === row.command)!.at
      : row.kind === 'meeting' ? scoreCommand({ label: row.meeting.title ?? '', group: '' }, query)
      : Math.max(...[row.person.name, row.person.email ?? ''].map(label => scoreCommand({ label, group: '' }, query)))
    // A group's best match leads it; groups follow that same relevance order, with stable ties.
    const groups = new Map<string, typeof rows>()
    for (const row of rows.sort((a, b) => score(b) - score(a))) {
      const key = row.kind === 'command' ? `command:${row.command.group}` : row.kind
      const group = groups.get(key) ?? []
      group.push(row); groups.set(key, group)
    }
    rows.splice(0, rows.length, ...[...groups.values()].flat())
  }
  const lead = rows[0], led = lead?.kind === 'command' ? ranked.find(c => c.command === lead.command) : undefined
  return { rows, active: 0, /** the first one is a place of the app's own that some of the words have nothing to do with */ unsure: !!led && led.score < 2 && led.words.found === SOME }
}
/**
 * The two ways on that end the list: all meetings, and the search in Settings where that knows the words and nothing else
 * was found. all goes first, and so is what Enter takes, before a place of the app that only fits in part: "budget update"
 * is no question about updates. settings goes first when Panda itself was named.
 */
export function withWaysOn<R extends { kind: string }>({ rows, unsure }: { rows: R[]; unsure: boolean }, query: string, all: R, settings: () => R | undefined): R[] {
  if (unsure) return [all, ...rows]
  const other = rows.every(row => row.kind === 'ask') ? settings() : undefined
  if (!other) return [...rows, all]
  return /panda|панд/iu.test(query) && (!rows.length || asksTheApp(query)) ? [other, ...rows, all] : [...rows, all, other]
}
