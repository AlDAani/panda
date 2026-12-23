/** The dates Ask understands in a Russian question, next to upstream's English ones (src/main/library/filters.ts). */
type Rule = { re: RegExp; range: (m: RegExpMatchArray, now: number) => [number, number] | undefined }

const DAY = 86_400_000
const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const addDays = (t: number, n: number) => { const d = new Date(t); d.setDate(d.getDate() + n); d.setHours(0, 0, 0, 0); return d.getTime() }
const monday = (t: number) => addDays(midnight(t), -((new Date(t).getDay() + 6) % 7))
const month = (y: number, m: number) => new Date(y, m, 1).getTime()
/** \b knows Latin letters only */
const word = (s: string) => new RegExp(`(?<!\\p{L})(?:${s})(?!\\p{L})`, 'iu')

const MONTHS = ['январ', 'феврал', 'март', 'апрел', 'ма', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр']
const WEEKDAYS: [string, number][] = [['понедельник', 1], ['вторник', 2], ['среду', 3], ['четверг', 4], ['пятницу', 5], ['субботу', 6], ['воскресенье', 0]]

export const russianDates: Rule[] = [
  { re: word('за последни[ех] (\\d{1,3}) (?:день|дня|дней)'), range: (m, now) => [now - Number(m[1]) * DAY, now] },
  { re: word('сегодня|сегодняшн\\p{L}+'), range: (_m, now) => [midnight(now), addDays(now, 1)] },
  { re: word('позавчера|позавчерашн\\p{L}+'), range: (_m, now) => [addDays(now, -2), addDays(now, -1)] },
  { re: word('вчера|вчерашн\\p{L}+'), range: (_m, now) => [addDays(now, -1), midnight(now)] },
  { re: word('(?:(?:на|за|с) )?(эт|прошл)(?:ой|у|ую) недел[еюи]'), range: (m, now) => {
    const start = monday(now)
    return m[1].toLowerCase() === 'эт' ? [start, addDays(start, 7)] : [addDays(start, -7), start]
  } },
  { re: word('(?:(?:в|за|с) )?(эт|прошл)(?:ом|от|ого|ый) месяц[еа]?'), range: (m, now) => {
    const d = new Date(now), y = d.getFullYear(), mo = d.getMonth()
    return m[1].toLowerCase() === 'эт' ? [month(y, mo), month(y, mo + 1)] : [month(y, mo - 1), month(y, mo)]
  } },
  { re: word(`(?:(\\d{1,2}) |(?:в|за|с|из) )(${MONTHS.join('|')})(?:[ьйяеа])?`), range: (m, now) => {
    const mo = MONTHS.indexOf(m[2].toLowerCase()), d = new Date(now)
    // a month still to come this year means last year's
    const y = mo > d.getMonth() ? d.getFullYear() - 1 : d.getFullYear()
    if (!m[1]) return [month(y, mo), month(y, mo + 1)]
    const day = new Date(y, mo, Number(m[1])).getTime()
    return [day, addDays(day, 1)]
  } },
  { re: word(`во? (прошл(?:ый|ую|ое) )?(${WEEKDAYS.map(([w]) => w).join('|')})`), range: (m, now) => {
    const want = WEEKDAYS.find(([w]) => w === m[2].toLowerCase())![1]
    let back = (new Date(now).getDay() - want + 7) % 7
    if (back === 0 && m[1]) back = 7
    const day = addDays(now, -back)
    return [day, addDays(day, 1)]
  } },
]
