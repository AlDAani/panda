import { language } from '../../shared/i18n'

/**
 * Finding a setting by the words people use: in any order, in any case of the word, with a slip of the finger, and with
 * words around them that no setting has. Whole words count first; what is only near or only inside a word counts for a
 * word that is nowhere as it was typed.
 */
/** Words that say nothing about what is looked for, Panda's own name among them. English and Russian always, as in settingsWords.ts. */
const EMPTY = new Set(('a an the to of in on at for from by with and or as is it my this that how do does i can what whats which where wheres why when dont not during '
  + 'there are was am i’m we you your me please want need can cant could should would will did has have had get got see make work works working doesnt any some no if so just now '
  + 'without и или в во на с со к ко от до из изо у о об без для по при за не ни как какой какая какое какие где куда почему когда что чтобы это сейчас время мой моя мое мои мне меня я '
  + 'мы вы ли бы же если то так уже еще есть нет нету вижу могу можно нельзя хочу надо нужно работает пожалуйста сам само сделать '
  + 'panda панда панду панды панде пандой').replaceAll('’', '').split(' '))
/** Words that many settings have and that name none: they help where there is more to go by, and find nothing among words that are not known */
const WEAK = new Set('app apps application setting settings option options приложение приложения настройка настройки'.split(' '))
/** What is to be done with it. No setting is told by these: they decide between those that have the rest ("turn off notifications", "delete recordings"), and count by themselves only when nothing else was typed. */
const DOING = new Set(('turn off on switch enable disable stop remove delete change set '
  + 'включить включи отключить отключи выключить выключи убрать убери удалить удали изменить измени поменять поменяй сменить смени настроить').split(' '))
export const isDoing = (word: string) => DOING.has(word)
/** Scripts that write words without spaces, or join them: there a word is looked for anywhere in the text */
const JOINED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u

export const plain = (text: string) => text.toLocaleLowerCase(language()).normalize('NFC').replace(/['’‘`\u200e\u200f]/g, '').replaceAll('ё', 'е').trim()
export const wordsOf = (text: string): string[] => plain(text).split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean)
/** The words of a query that mean something */
export const meaning = (query: string): string[] => wordsOf(query).filter(word => !EMPTY.has(word))

/** The word without its ending: иконку, иконки and иконка are one, and so are update and updates */
function stem(word: string): string {
  if (/^[\p{Script=Cyrillic}]+$/u.test(word)) {
    // звонок, звонка, звонки: the vowel of the first form is not in the others
    if (word.length >= 5 && /[^аеиоуыэюя][ое]к$/.test(word)) return `${word.slice(0, -2)}к`
    if (word.length >= 7 && /[ая]ми$/.test(word)) return word.slice(0, -3)
    const bare = word.length >= 7 ? word.replace(/(ся|сь)$/, '') : word
    return bare.length >= 7 ? bare.slice(0, -2) : bare.length >= 5 ? bare.slice(0, -1) : bare
  }
  const bare = word.replace(/(ing|ed|es|s|e)$/, '')
  return bare.length >= 4 ? bare : word
}
/** One letter too many, missing, wrong, or two changed about */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const rest = (x: number, y: number) => a.slice(i + x) === b.slice(i + y)
  return rest(1, 1) || rest(1, 0) || rest(0, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2))
}
export type How = 'word' | 'slip' | 'inside'
/** The same word, whatever its ending */
export const sameWord = (a: string, b: string) => a === b || stem(a) === stem(b)
const VOWEL = /[aeiouyаеиоуыэюя]/
/**
 * The word as somebody types it who looks for it by name: whatever its ending, one or two letters before its end, or
 * with a slip of the finger in a longer one. Stricter than in Settings, for "hiring" is not "hiding" and "screen" no
 * "screenshot": a wrong letter counts only when it is one vowel for another, and the first one has to be right.
 */
export function likeWord(term: string, word: string): boolean {
  if (sameWord(term, word)) return true
  if (term.length >= 4 && word.startsWith(term)) return word.length - term.length <= (term.length < 6 ? 1 : 2)
  if (term.length < 5 || word.length < 5 || term[0] !== word[0] || !nearly(term, word)) return false
  const at = [...term].findIndex((letter, i) => letter !== word[i])
  return term.length !== word.length || term[at] === word[at + 1] || (VOWEL.test(term[at]) && VOWEL.test(word[at]))
}
/** How well a typed word fits the beginning of one of these: 0 not at all, 1 near enough, 2 as typed. whole: a beginning is not enough, for "mode" is not "model". */
export function fit(term: string, words: string[], how: How = 'word', whole = false): 0 | 1 | 2 {
  if (whole && !JOINED.test(term)) {
    if (how === 'slip') return term.length >= 5 && words.some(word => nearly(term, word)) ? 1 : 0
    return words.includes(term) ? 2 : words.some(word => sameWord(term, word)) ? 1 : 0
  }
  if (words.some(word => word.startsWith(term))) return 2
  if (JOINED.test(term) || how === 'inside') return (how !== 'inside' || term.length >= 3 || JOINED.test(term)) && words.some(word => word.includes(term)) ? 1 : 0
  if (how === 'word') { const start = stem(term); return words.some(word => word.startsWith(start) || stem(word) === start) ? 1 : 0 }
  // somebody still typing has only the beginning of the word so far
  return term.length >= 5 && words.some(word => [term.length - 1, term.length, term.length + 1].some(n => nearly(term, word.slice(0, n)))) ? 1 : 0
}

type Row<S> = { section: S; label: string; words: string }
/**
 * The sections with something that was asked for, the best first, and in each the rows that have it. label: a section's
 * own name, which finds it too; also: that name in English and in Russian, whatever Panda speaks. A name typed in full comes before everything, and
 * such a section is never left out. Then rows with every word come before sections that have them only in several rows
 * ("hide" in one, "icon" in another). Failing that, a word that is nowhere is passed over ("hide from Zoom"), as long
 * as another one says what is meant.
 * words of a row: what stands before a colon are other names of it, with commas between them. They count like the one on
 * screen; one of several words only when it is typed whole, for each of its words by itself may mean something else.
 */
export function searchRows<S extends string, R extends Row<S>>(query: string, rows: R[], sections: readonly S[], label: (id: S) => string, also: (id: S) => readonly string[] = () => []): { id: S; items: R[] }[] {
  const typed = wordsOf(query), said = meaning(query), all = [...new Set(said.length ? said : typed)]
  if (!all.length) return []
  // what is looked for, and what is to be done with it
  const things = all.filter(word => !isDoing(word)), asked = things.length ? things : all, doing = things.length ? all.filter(isDoing) : []
  const pages = sections.map(id => ({ id, name: wordsOf(label(id)), also: also(id).map(wordsOf), rows: rows.filter(row => row.section === id).map(row => {
    const [others, kept] = row.words.includes(':') ? row.words.split(':') : ['', row.words]
    const names = others.split(',').map(wordsOf)
    return { row, label: wordsOf(row.label), names, second: names.filter(name => name.length === 1).flat(), words: wordsOf(kept) }
  }) }))
  type Page = typeof pages[number]
  type Read = Page['rows'][number]
  type Term = { word: string; how: How; whole: boolean; weight: number }
  const named = (page: Page, { word, how, whole }: Term) => fit(word, page.name, how, whole) || fit(word, page.also.flat(), how, whole)
  // the name of a row says more than the words kept for it
  const scoreOf = (r: Read, { word, how, whole }: Term) => {
    const name = Math.max(fit(word, r.label, how, whole), fit(word, r.second, how, whole)), kept = fit(word, r.words, how, whole)
    return Math.max(name && name * 2, kept && kept * 2 - 1)
  }
  // every word goes by its best kind of fit anywhere: one that is there as it was typed is no slip of another
  const termsBy = (kinds: How[], whole = false): Term[] => asked.flatMap(word => {
    const how = kinds.find(kind => pages.some(page => { const term = { word, how: kind, whole, weight: 1 }; return named(page, term) || page.rows.some(r => scoreOf(r, term)) }))
    return how ? [{ word, how, whole, weight: (WEAK.has(word) ? .2 : 1) * (how === 'word' ? 1 : .5) }] : []
  })
  const terms = termsBy(['word', 'slip', 'inside'])
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
  const best = <T extends { score: number }>(list: T[]) => list.filter(x => x.score > 0).sort((a, b) => b.score - a.score)
  const same = (words: string[], other = typed) => words.length > 0 && words.join(' ') === other.join(' ')
  // said in its own name it is what the row does; among the words kept for it, what may be done with it
  const does = (r: Read) => (doing.length ? sum(doing.map(word => (fit(word, [...r.label, ...r.second], 'word', true) ? 1 : fit(word, r.words, 'word', true) ? .95 : 0))) / doing.length : 0)
  /** its whole name was typed, whatever else was */
  const called = (page: Page) => [page.name, ...page.also].some(name => name.length > 0 && name.every(word => asked.some(other => sameWord(other, word))))
  const answer = (list: { id: S; items: R[] }[]) => [...list.map(({ id, items }) => ({ id, items })), ...pages.filter(page => called(page) && !list.some(x => x.id === page.id)).map(({ id }) => ({ id, items: [] as R[] }))]
  // every word: the one that fits worst says how good it is, and the others decide between equals
  const whole = pages.map(page => {
    const every = (scores: number[]) => (scores.length === asked.length && scores.every(Boolean) ? Math.min(...scores) + sum(scores) / (5 * scores.length) : 0)
    const items = best(page.rows.map(r => { const score = every(terms.map(term => scoreOf(r, term))); return { row: r.row, score: same(r.label) ? 9 : r.names.some(name => same(name)) ? 8.9 : same(r.label, asked) ? 8 : score && score + does(r) * 2 } }))
    const name = same(page.name) ? 10 : [page.name, ...page.also].some(name => same(name, asked)) ? 8.5 : every(terms.map(term => { const n = named(page, term); return n && n * 2 + .5 }))
    return { id: page.id, items: items.map(x => x.row), score: Math.max(items[0]?.score ?? 0, name) }
  })
  const found = best(whole)
  if (found.length) return answer(found)
  /** how much of what was typed a row has: the words first, then how well they fit */
  const share = (r: Read, by: Term[]) => { const had = sum(by.map(term => { const score = scoreOf(r, term); return score && term.weight * (1 + score / 20) })); return had && had + does(r) * .4 }
  const spread = pages.map(page => {
    const every = terms.length === asked.length && terms.every(term => named(page, term) || page.rows.some(r => scoreOf(r, term)))
    const items = every ? best(page.rows.map(r => ({ row: r.row, score: share(r, terms) }))) : []
    return { id: page.id, items: items.map(x => x.row), score: items[0]?.score ?? 0 }
  })
  if (spread.some(page => page.score)) return answer(best(spread))
  // some of the words only, and these to their end. One of them has to be a real one
  const known = termsBy(['word', 'slip'], true)
  if (!known.some(term => term.how === 'word' && term.word.length >= 3 && !WEAK.has(term.word))) return []
  const some = pages.map(page => ({ id: page.id, name: sum(known.map(term => (named(page, term) ? term.weight * 1.25 : 0))), items: page.rows.map(r => ({ row: r.row, score: share(r, known) })) }))
  const most = Math.max(...some.flatMap(page => [page.name, ...page.items.map(x => x.score)]))
  // what has clearly less of it than the best one is no answer
  const near = (score: number) => score > most - .5
  return answer(best(some.map(page => {
    const items = best(page.items.filter(x => near(x.score)))
    return { id: page.id, items: items.map(x => x.row), score: Math.max(items[0]?.score ?? 0, near(page.name) ? page.name : 0) }
  })))
}
