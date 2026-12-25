import { afterEach, describe, expect, it } from 'vitest'
import { findable, sections, settingsKnow, visibilityLabels } from '../src/renderer/src/settingsSections'
import { updateRow } from '../src/renderer/src/components/cornerMenuModel'
import { asksTheApp, besideToday, byMeetings, scoreCommand, searchPalette, withWaysOn } from '../src/renderer/src/searchRanking'
import { openStore, type Person } from '../src/main/store'
import { searchPeopleIndex } from '../src/main/people'
import { matchSearchPeople } from '../src/shared/searchPeople'
import { setLanguage } from '../src/shared/i18n'
import { say } from '../src/shared/say'
import { parseSearchQuery } from '../src/shared/searchQuery'

const commands = [
  { label: 'Settings', group: 'Go to', synonyms: ['preferences', 'prefs'] },
  { label: 'Trash', group: 'Go to' },
  { label: 'Keyboard shortcuts', group: 'Go to' },
  { label: 'Dark theme', group: 'Appearance', synonyms: ['theme', 'appearance', 'mode', 'dark'] },
  { label: 'Light theme', group: 'Appearance', synonyms: ['theme', 'appearance', 'mode', 'light'] },
  { label: 'Match my system', group: 'Appearance', synonyms: ['theme', 'appearance', 'mode', 'system'] },
  { label: 'Open at login', group: 'Settings' },
  { id: 'folder-planning', label: 'Dark planning', group: 'Folders' },
]
const labels = (query: string, source = commands) => searchPalette(source, [{ meetingId: 'meeting' }], query).rows
  .map(row => row.kind === 'command' ? row.command.label : row.kind === 'meeting' && row.meeting.meetingId)

describe('command scoring', () => {
  it('ranks exact labels, prefixes, word starts, aliases, then substrings', () => {
    const scores = ['dark theme', 'dark', 'theme', 'mode', 'ark'].map((q) => scoreCommand(commands[3], q))
    expect(scores).toEqual([5, 4, 3, 2, 1])
    expect(scoreCommand(commands[3], 'appearance')).toBe(2)
    expect(scoreCommand(commands[0], 'prefs')).toBe(2)
    expect(scoreCommand(commands[0], 'preferences')).toBe(2)
    expect(scoreCommand(commands[0], 'budget review')).toBe(0)
  })

  it('another name of the place goes before a label that only begins like it, and after one that is typed whole', () => {
    const place = { label: 'Visibility', group: 'Settings', ...findable.visibility, yields: true }, sidebar = { id: 'sidebar', label: 'Hide sidebar', group: 'Go to', synonyms: ['View'] }, russian = { id: 'sidebar', label: 'Скрыть боковую панель', group: 'Go to', synonyms: ['Вид'] }
    const first = (query: string, other: typeof sidebar) => { const row = searchPalette([other, place], [], query).rows[0]; return row?.kind === 'command' ? row.command.label : undefined }
    for (const query of ['hid', 'hide', 'Hide', "don't hide", 'don’t hide', 'dont hide', 'full st']) expect(first(query, sidebar), query).toBe('Visibility')
    for (const query of ['скр', 'скрыть']) expect(first(query, russian), query).toBe('Visibility')
    for (const [query, other] of [['hide s', sidebar], ['hide sidebar', sidebar], ['скрыть боковую', russian]] as const) expect(first(query, other), query).toBe(other.label)
    // a letter or two are not a name yet
    expect(scoreCommand(place, 'hi')).toBeLessThan(3.9)
    // and it never stands before what is the person's own
    const ranks = (query: string, folder: string, meetings: { title: string }[] = [], people: never[] = []) => searchPalette([place, sidebar, { id: 'folder-1', label: folder, group: 'Folders' }], meetings, query, query, people).rows.map(row => row.kind === 'command' ? row.command.label : row.kind)
    for (const [query, folder] of [['пол', 'Полина'], ['soft', 'Software'], ['inv', 'Invoices'], ['ste', 'Stephen'], ['don', 'Donors'], ['full', 'Full team'], ['hide', 'Hideout']]) expect(ranks(query, folder).slice(0, 2), query).toEqual([folder, 'Visibility'])
    expect(ranks('soft', 'Other', [{ title: 'Software review' }]).slice(0, 2)).toEqual(['meeting', 'Visibility'])
    expect(ranks('hide', 'Hideout')).toEqual(['Hideout', 'Visibility', 'Hide sidebar'])
    const person = { person: { name: 'Полина', email: null }, count: 1 } as never
    expect(ranks('пол', 'Other', [], [person])[0]).toBe('person')
  })

  it('normalizes case and whitespace and requires every query word to match', () => {
    expect(scoreCommand(commands[3], '  DARK   THEME  ')).toBe(5)
    expect(scoreCommand(commands[3], 'theme dark')).toBe(3)
    expect(scoreCommand(commands[3], 'dark mode')).toBe(2)
    expect(scoreCommand(commands[3], 'dark budget')).toBe(0)
    expect(scoreCommand(commands[3], '(.*)')).toBe(0)
  })

  it('matches localized labels and groups, with English synonyms as a bonus', () => {
    const command = { label: 'Thème sombre', group: 'Apparence', synonyms: ['dark', 'mode'] }
    expect(scoreCommand(command, 'thème')).toBe(4)
    expect(scoreCommand(command, 'sombre')).toBe(3)
    expect(scoreCommand(command, 'apparence')).toBe(2)
    expect(scoreCommand(command, 'dark')).toBe(2)
    expect(scoreCommand({ label: '深色主题', group: '外观' }, '深色')).toBe(4)
  })
})

describe('search ordering', () => {
  it.each([
    ['dark', ['Dark theme', 'Dark planning', 'meeting']],
    ['light', ['Light theme', 'meeting']],
    ['set', ['Settings', 'meeting']],
    ['trash', ['Trash', 'meeting']],
    ['short', ['Keyboard shortcuts', 'meeting']],
    ['budget review', ['meeting']],
    ['theme', ['Dark theme', 'Light theme', 'meeting']],
    ['mode', ['Dark theme', 'Light theme', 'Match my system', 'meeting']],
    ['appearance', ['Dark theme', 'Light theme', 'Match my system', 'meeting']],
    ['prefs', ['Settings', 'meeting']],
    ['ark', ['meeting']],
  ])('orders commands and meetings for %s', (query, expected) => {
    expect(labels(query)).toEqual(expected)
  })

  it('keeps only the two most recent meetings before typing, including whitespace-only queries', () => {
    const meetings = Array.from({ length: 24 }, (_, i) => ({ meetingId: String(i + 1) }))
    for (const query of ['', '   ']) expect(searchPalette(commands, meetings, query).rows.map(r => r.kind === 'meeting' && r.meeting.meetingId)).toEqual(['1', '2'])
    expect(searchPalette(commands, meetings, 'launch').rows.map(r => r.kind === 'meeting' && r.meeting.meetingId)).toEqual(['1', '2', '3', '4', '5'])
  })

  it('caps matching folders in stable order without reordering the source', () => {
    const folders = Array.from({ length: 6 }, (_, i) => ({ id: `folder-${i}`, label: `Plan ${i}`, group: 'Folders' }))
    expect(labels('plan', folders)).toEqual(['Plan 0', 'Plan 1', 'Plan 2', 'meeting'])
    expect(folders.map((f) => f.label)).toEqual(['Plan 0', 'Plan 1', 'Plan 2', 'Plan 3', 'Plan 4', 'Plan 5'])
  })

  it('preserves meeting order and shows commands when there are no meetings', () => {
    const meetings = [{ meetingId: 'recent' }, { meetingId: 'older' }]
    expect(searchPalette(commands, meetings, 'ark').rows.slice(-2)).toEqual(meetings.map(meeting => ({ kind: 'meeting', meeting })))
    expect(searchPalette(commands, [], 'prefs').rows).toEqual([{ kind: 'command', command: commands[0] }])
    expect(searchPalette(commands, [], 'unknown').rows).toEqual([])
  })
})

describe('short queries and visible relevance', () => {
  const source = [
    { id: 'chat', label: 'Ask', group: 'Go to', synonyms: ['chat'] },
    { id: 'settings', label: 'Settings', group: 'Go to', synonyms: ['preferences', 'prefs'] },
    { id: 'sidebar', label: 'Hide sidebar', group: 'Go to', synonyms: ['View'] },
    { id: 'login', label: 'Turn off open at login', group: 'Settings' },
    { id: 'settings-dictation', label: 'Dictation', group: 'Settings', synonyms: ['Shortcut', 'Type with your voice', 'Custom words'] },
    { id: 'settings-import', label: 'Import', group: 'Settings', synonyms: ['Granola', 'Account', 'CSV', 'API key'] },
    { id: 'theme-light', label: 'Light theme', group: 'Appearance', synonyms: ['theme', 'appearance', 'mode', 'light'] },
    { id: 'theme-dark', label: 'Dark theme', group: 'Appearance', synonyms: ['theme', 'appearance', 'mode', 'dark'] },
    { id: 'theme-system', label: 'Match my Mac', group: 'Appearance', synonyms: ['theme', 'appearance', 'mode', 'system'] },
    { id: 'folder-archive', label: 'Archive', group: 'Folders' },
  ]
  const meeting = { meetingId: 'sample', title: 'Vector planning', confident: true }
  it.each([
    ['a', [4, 0, 0, 0, 0, 0, 0, 0, 0, 4], ['Ask', 'Archive']],
    ['v', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['Vector planning']],
    ['as', [4, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['Ask']],
    ['ask', [5, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['Ask']],
    ['dict', [0, 0, 0, 0, 4, 0, 0, 0, 0, 0], ['Dictation']],
    ['set', [0, 4, 0, 2, 2, 2, 0, 0, 0, 0], ['Settings']],
    ['granola', [0, 0, 0, 0, 0, 2, 0, 0, 0, 0], ['Import']],
    ['account', [0, 0, 0, 0, 0, 2, 0, 0, 0, 0], ['Import']],
    ['csv', [0, 0, 0, 0, 0, 2, 0, 0, 0, 0], ['Import']],
    ['hide', [0, 0, 4, 0, 0, 0, 0, 0, 0, 0], ['Hide sidebar']],
    ['theme', [0, 0, 0, 0, 0, 0, 3, 3, 2, 0], ['Light theme', 'Dark theme']],
    ['planning', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['Vector planning']],
    ['what did we decide?', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], ['Ask Panda']],
  ] as const)('scores, shows and selects obvious matches for %s', (query, scores, expected) => {
    expect(source.map(command => scoreCommand(command, query))).toEqual(scores)
    const palette = searchPalette(source, ['v', 'planning'].includes(query) ? [meeting] : [], query)
    const labels = palette.rows.map(row => row.kind === 'command' ? row.command.label : row.kind === 'meeting' ? row.meeting.title : 'Ask Panda')
    expect(labels).toEqual(expected)
    expect(palette.active).toBe(0)
    expect(labels[palette.active]).toBe(expected[0])
  })

  it('allows alias word starts from two characters and substrings from three, without a weak-result fallback', () => {
    expect(scoreCommand(source[2], 'vi')).toBe(2)
    expect(scoreCommand(source[4], 'vo')).toBe(2)
    expect(scoreCommand(source[5], 'sv')).toBe(0)
    expect(scoreCommand(source[5], 'ran')).toBe(1)
    expect(searchPalette(source, [], 'ran').rows).toEqual([])
    expect(searchPalette(source, [], 'vi').rows).toEqual([{ kind: 'command', command: source[2] }])
    expect(scoreCommand(source[5], 'granola v')).toBe(0)
  })

  it('requires the first label word for one character and meaningful later words from two', () => {
    expect(scoreCommand({ label: 'Review archive', group: '' }, 'a')).toBe(0)
    expect(scoreCommand({ label: 'Review archive', group: '' }, 'ar')).toBe(3)
    expect(scoreCommand({ label: 'At archive', group: '' }, 'a')).toBe(0)
    expect(scoreCommand(source[0], 'as')).toBe(4)
    expect(scoreCommand(source[3], 'open at login')).toBe(3)
    expect(scoreCommand(source[3], 'at the')).toBe(0)
  })

  it.each('at a an and as by for in of off on or the to with'.split(' '))('does not score the joining word %s as a word start', word => {
    for (const query of [word, word.slice(0, 2)]) {
      for (const command of [
        { label: `Review ${word} planning`, group: '' },
        { label: `${word} planning`, group: '' },
        { label: 'Review', group: '', synonyms: [`Planning ${word} review`] },
      ]) expect(scoreCommand(command, query)).toBeLessThan(2)
    }
  })

  it.each([
    ['fr', 'Ouvrir au démarrage', 'au', 'dé'],
    ['de', 'Öffnen beim Start mit Hinweis', 'mit', 'sta'],
    ['es', 'Abrir con aviso', 'con', 'av'],
    ['pt-BR', 'Abrir com aviso', 'com', 'av'],
    ['hi', 'नोट के साथ समीक्षा', 'के', 'समी'],
  ])('ignores joining words in the %s UI', (locale, label, joining, meaningful) => {
    setLanguage(locale)
    try {
      expect(scoreCommand({ label, group: '' }, joining)).toBeLessThan(2)
      expect(scoreCommand({ label, group: '' }, meaningful)).toBe(3)
    } finally { setLanguage('en') }
  })

  it('does not treat English joining words as stop words in another language', () => {
    setLanguage('fr')
    try { expect(scoreCommand({ label: 'Couleur or', group: '' }, 'or')).toBe(3) }
    finally { setLanguage('en') }
  })

  it.each(['a', 'as'])('keeps only title-word prefixes for short meeting query %s, before capping', query => {
    const unrelated = Array.from({ length: 6 }, (_, i) => ({ meetingId: `body-${i}`, title: 'Launch review', confident: true }))
    const title = { meetingId: 'title', title: 'Quarterly assessment' }
    const joining = { meetingId: 'joining', title: 'Planning as agreed' }
    const rows = searchPalette([], [...unrelated, title, joining], query).rows
    expect(rows).toEqual([{ kind: 'meeting', meeting: title }, ...query === 'a' ? [{ kind: 'meeting', meeting: joining }] : []])
    expect(searchPalette([], unrelated, 'ass').rows).toHaveLength(5)
    expect(searchPalette([], [{ meetingId: 'article', title: 'A review' }], 'a').rows).toEqual([])
  })

  it('lets an exact folder, meeting or person beat an action prefix across groups', () => {
    const actions = [{ id: 'action', label: 'Planning tools', group: 'Go to' }]
    const folder = { id: 'folder', label: 'Planning', group: 'Folders' }
    const exact = { meetingId: 'exact', title: 'Planning' }
    const person = { person: { name: 'Planning', email: null }, start: 0, end: 8 }
    expect(searchPalette([...actions, { ...folder, id: 'folder-plan' }], [], 'planning').rows[0]).toMatchObject({ command: { id: 'folder-plan' } })
    expect(searchPalette(actions, [meeting, exact], 'planning').rows[0]).toEqual({ kind: 'meeting', meeting: exact })
    expect(searchPalette(actions, [], 'planning', 'planning', [person]).rows[0]).toEqual({ kind: 'person', ...person })
    const email = { ...person, person: { name: 'Sample person', email: 'planning@example.test' } }
    expect(searchPalette([{ label: 'Schedule', group: 'Go to', synonyms: ['planning'] }], [], 'planning', 'planning', [email]).rows[0])
      .toEqual({ kind: 'person', ...email })
  })
})


describe('Ask in the command palette', () => {
  const meeting = { title: 'Budget review', confident: true }
  it('groups meeting and command matches and selects the strongest intent', () => {
    const command = searchPalette(commands, [meeting], 'dark')
    expect(command.rows.map(r => r.kind)).toEqual(['command', 'command', 'meeting'])
    expect(command.rows[command.active]).toEqual({ kind: 'command', command: commands[3] })
    expect(searchPalette(commands, [meeting], 'dark', ' dark ').active).toBe(command.active)
    const found = searchPalette(commands, [meeting], 'budget')
    expect(found.rows[0].kind).toBe('meeting')
    expect(found.rows[found.active]).toEqual({ kind: 'meeting', meeting })
  })
  it.each(['Budget review?', 'who', 'what', 'when', 'where', 'why', 'how', 'did', 'does', 'is', 'are', 'can', 'should'])('selects Ask for a question starting with %s', query => {
    const palette = searchPalette(commands, [meeting], query)
    expect(palette.active).toBe(0)
    expect(palette.rows[0]).toEqual({ kind: 'ask', query })
  })
  it('uses word boundaries for question words', () => {
    const palette = searchPalette(commands, [meeting], 'island')
    expect(palette.rows[palette.active].kind).toBe('meeting')
  })
  it('leaves unmatched searches empty and keeps weak matches selectable', () => {
    expect(searchPalette(commands, [], 'unfindable')).toEqual({ rows: [], active: 0, unsure: false })
    expect(searchPalette(commands, [{ confident: false }], 'budget').active).toBe(0)
    expect(searchPalette(commands, [], 'prefs').active).toBe(0)
  })
  it('keeps empty-query behavior and shows the latest question while results settle', () => {
    expect(searchPalette(commands, [meeting], '   ').rows[0]).toEqual({ kind: 'meeting', meeting })
    const pending = searchPalette(commands, [meeting], '', 'new question?')
    expect(pending.rows[0]).toEqual({ kind: 'ask', query: 'new question?' })
    expect(pending.active).toBe(0)
  })
})


it('keeps a strong selection through pending keystrokes, while questions stay on Ask', () => {
  const meeting = { confident: true }
  for (const [settled, typed] of [['t', 'th'], ['th', 'the'], ['the', 'them'], ['them', 'theme'], ['theme', 'them']]) {
    const before = searchPalette(commands, [meeting], settled)
    const pending = searchPalette(commands, [meeting], settled, typed)
    expect(pending.rows[pending.active]).toEqual(before.rows[before.active])
  }
  expect(searchPalette(commands, [meeting], 'theme', 'what is theme').active).toBe(0)
  expect(searchPalette(commands, [meeting], 'what is', 'what is next').active).toBe(0)
})

it('lists a matching person above the meetings, however many meetings match', () => {
  const choice = { person: { name: 'Riley Example', email: 'riley@example.test' }, start: 0, end: 3 }
  const many = Array.from({ length: 30 }, (_, i) => ({ meetingId: `m${i}` }))
  const result = searchPalette(commands, many, 'Ril', 'Ril', [choice])
  expect(result.rows[0]).toEqual({ kind: 'person', ...choice })
  expect(result.rows.slice(1)).toEqual(many.slice(0, 5).map(meeting => ({ kind: 'meeting', meeting })))
})

it('offers people as choices without turning partial names into filters', () => {
  const choice = { person: { name: 'Riley Example', email: 'riley@example.test' }, start: 0, end: 3 }
  const result = searchPalette(commands, [], 'Ril', 'Ril', [choice])
  expect(result.rows.map(r => r.kind)).toEqual(['person'])
  expect(result.rows[0]).toEqual({ kind: 'person', ...choice })
  expect(result.active).toBe(0)
})

describe('default selection settling', () => {
  const meeting = { meetingId: 'planning', confident: true }
  const choose = (query: string, typed = query) => {
    const palette = searchPalette(commands, [meeting], query, typed)
    const row = palette.rows[palette.active]
    return row.kind === 'command' ? row.command.label : row.kind
  }

  it('keeps the displayed choice until the next search settles, then defaults to its first row', () => {
    let completed = ''
    for (const [query, expected] of [
      ['dark', 'Dark theme'], ['light', 'Light theme'], ['set', 'Settings'], ['trash', 'Trash'],
      ['budget review', 'meeting'], ['theme', 'Dark theme'], ['mode', 'Dark theme'], ['', 'meeting'],
    ]) {
      expect(choose(completed, query)).toBe(choose(completed))
      expect(choose(query)).toBe(expected)
      completed = query
    }
  })

  it('gives the named command Return even when the previous query selected a strong meeting', () => {
    expect(choose('budget')).toBe('meeting')
    expect(choose('dark')).toBe('Dark theme')
    expect(choose('dark theme')).toBe('Dark theme')
    expect(choose('what is dark theme?')).toBe('ask')
    expect(choose('   ')).toBe('meeting')
  })

  it('caps the four groups independently, with the default section commands capped too', () => {
    const actions = Array.from({ length: 7 }, (_, i) => ({ id: 'action-' + i, label: 'Plan action ' + i, group: 'Go to' }))
    const folders = actions.map((_, i) => ({ id: 'folder-' + i, label: 'Plan folder ' + i, group: 'Folders' }))
    const people = actions.map((_, i) => ({ person: { name: 'Plan ' + i, email: null }, start: 0, end: 4 }))
    const meetings = actions.map(a => ({ meetingId: a.id }))
    const { rows } = searchPalette([...folders, ...actions], meetings, 'plan', 'plan', people)
    expect(rows.map(r => r.kind === 'command' ? r.command.id : r.kind)).toEqual([
      'action-0', 'action-1', 'action-2', 'person', 'person', 'person', 'folder-0', 'folder-1', 'folder-2',
      'meeting', 'meeting', 'meeting', 'meeting', 'meeting',
    ])
    expect(searchPalette(actions, meetings, '', '', [], false, actions).rows.map(r => r.kind))
      .toEqual(['command', 'command', 'command', 'meeting', 'meeting'])
  })
})

it('offers typed people and folders with the most meetings first, the latest met first among equals', () => {
  const store = openStore(':memory:')
  try {
    const at = (startedAt: number, attendees: Person[]) => store.createMeeting({ title: 'Planning', startedAt, endedAt: startedAt + 1, eventId: null, app: null, attendees, state: 'done' })
    const often = { name: 'Lane Often', email: 'often@example.test' }, lately = { name: 'Lane Lately', email: 'lately@example.test' }, once = { name: 'Lane Once', email: 'once@example.test' }
    const a = at(1, [often]), b = at(2, [often, once]), c = at(3, [lately])
    expect(matchSearchPeople('lane', [...searchPeopleIndex(store.db).meetingCounts.keys()]).suggestions.map(m => m.person)).toEqual([often, lately, once])
    const busy = store.createFolder('Lane busy'), latest = store.createFolder('Lane latest'), quiet = store.createFolder('Lane quiet')
    store.addToFolder(busy.id, a.id); store.addToFolder(busy.id, b.id); store.addToFolder(latest.id, c.id); store.addToFolder(quiet.id, a.id)
    expect(store.folders().sort(byMeetings).map(f => f.name)).toEqual(['Lane busy', 'Lane latest', 'Lane quiet'])
  } finally { store.close() }
})

describe('Panda’s own places among the meetings', () => {
  afterEach(() => setLanguage('en'))
  type Own = { id: string; label: string; group: string; synonyms?: string[]; query?: string; yields?: boolean }
  /** as Search.tsx has them */
  const own = (waits = false): Own[] => [
    { id: 'shortcuts', label: say('Keyboard shortcuts', 'Сочетания клавиш'), group: 'Go to', ...findable.shortcuts, yields: true },
    { id: 'about', label: 'Panda 1.1.0', group: 'Settings', ...findable.about, yields: true },
    { id: 'check-updates', label: updateRow(waits ? { able: true, next: '9.0.0', state: 'ready' } as never : undefined).label, group: 'Settings', ...findable.updates(waits), yields: true },
    { id: 'auto-updates', label: say('Check for updates automatically', 'Проверять обновления автоматически'), group: 'Settings', ...findable.autoUpdates, yields: true },
    { id: 'login', label: say('Open Panda at login', 'Открывать Panda при входе'), group: 'Settings' },
    { id: 'sidebar', label: say('Hide sidebar', 'Скрыть боковую панель'), group: 'Go to' },
    { id: 'general', label: say('General', 'Основные'), group: 'Settings', synonyms: sections.general.synonyms() },
    { id: 'visibility', label: say('Visibility', 'Видимость'), group: 'Settings', ...findable.visibility, yields: true },
    { id: 'connections', label: sections.connections.label(), group: 'Settings', synonyms: sections.connections.synonyms() },
  ]
  /** what the whole list begins with, the two ways on included: Enter takes it */
  const enter = (query: string, meetings: { title?: string }[] = []) => {
    const palette = searchPalette(own(), meetings, query)
    const [first] = withWaysOn<{ kind: string; command?: Own }>(palette as never, query, { kind: 'all' }, () => (settingsKnow(query) ? { kind: 'settings' } : undefined))
    return first.command?.id ?? first.kind
  }
  const found = (query: string, meetings: { title?: string }[] = [], waits = false) => searchPalette(own(waits), meetings, query).rows.map(row => (row.kind === 'command' ? row.command.id : row.kind === 'meeting' ? row.meeting.title ?? 'meeting' : row.kind))
  const both = (body: () => void) => { for (const language of ['en', 'ru']) { setLanguage(language); body() } }

  it('leaves the words of people’s work to the meetings', () => both(() => {
    for (const query of ('screen others other release new current number people share sharing private status find add stop download install close window show keep remove restore patch latest secret bar notes info menu area change hiring middle found round tracy '
      + 'звонок созвон люди коллеги другие найти добавить релиз изменения встреча новое номер проверка закрывается экран показ режим другой документ открыть закрыть значит').split(' ')) expect(found(query), query).toEqual([])
    for (const query of ['screen share', 'release notes', 'new people', 'показ экрана', 'список изменений']) expect(found(query), query).toEqual([])
  }))
  it('is found by its own names', () => both(() => {
    for (const query of ['hide', 'dock', 'dock icon', 'menu bar', 'taskbar', 'tray', 'invisible', 'icon', 'screenshot', 'скрыть', 'док', 'из дока', 'строка меню', 'невидимость', 'значок', 'значки', 'иконку', 'вернуть иконку', 'скрыть иконку', 'hide from the dock',
      'disable stealth', 'stop hiding', 'turn off hiding', 'show icon always', 'отключить невидимость', 'выключить невидимость', 'убери иконку', 'куда делся значок', 'recording sounds', 'sounds', 'beep', 'turn off sounds', 'indicator', 'next meeting', 'звуки', 'выключить звуки', 'индикатор записи', 'следующая встреча']) expect(found(query)[0], query).toBe('visibility')
    for (const query of ['update', 'updates', 'new version', 'latest version', 'old version', 'апгрейд', 'новая версия', 'check for updates', 'update app', 'check now', 'обновление', 'обновить приложение', 'старая версия', 'проверить сейчас', 'проверить обновления']) expect(found(query)[0], query).toBe('check-updates')
    for (const query of ['turn off updates', 'disable updates', 'stop updates', 'automatic updates', 'отключить обновления', 'убери обновления', 'отключить автоматические обновления']) expect(found(query)[0], query).toBe('auto-updates')
    for (const query of ['version', 'app version', 'версия', 'версия приложения', 'номер версии', 'build number', 'about', 'о программе', 'про панду']) expect(found(query)[0], query).toBe('about')
    for (const query of ['hotkey', 'open panda', 'shortcut to open', 'keyboard shortcut', 'горячие клавиши', 'хоткей', 'открыть панду', 'открыть panda']) expect(found(query)[0], query).toBe('shortcuts')
  }))
  it('with a slip of the finger too', () => both(() => {
    for (const query of ['hiden', 'invisable', 'невидимасть', 'значек']) expect(found(query)[0], query).toBe('visibility')
    expect(found('udpate')[0]).toBe('check-updates')
    for (const query of ['vesion', 'versoin', 'вирсия']) expect(found(query)[0], query).toBe('about')
  }))
  it('the same word finds the same place in every form of it, and in both languages', () => both(() => {
    // "Call audio" of another page is «Звук звонка»
    for (const query of ['sound', 'sounds', 'звук', 'звуки', 'звука', 'screenshot', 'screenshots', 'снимок', 'снимки', 'на снимках', 'не показывать окна на снимках', 'keep windows out of screenshots']) expect(enter(query), query).toBe('visibility')
  }))
  it('each line of Visibility finds the page, as it stands there', () => both(() => { for (const label of Object.values(visibilityLabels)) expect(found(label())[0], label()).toBe('visibility') }))
  it('stands below what is the person’s own', () => {
    // found by a word it is about: below every meeting that has the word, in its text only too
    for (const query of ['dock', 'version', 'sounds', 'next meeting', 'icon design']) expect(found(query, [{ title: undefined }])[0], query).toBe('meeting')
    expect(found('dock', [{ title: undefined }])).toEqual(['meeting', 'visibility'])
    // found by its name: below a title that has it, and above a text
    expect(found('check', [{ title: 'Launch check-in' }])).toEqual(['Launch check-in', 'check-updates', 'auto-updates'])
    expect(found('update', [{ title: 'Weekly update' }])[0]).toBe('Weekly update')
    expect(found('hide', [{ title: undefined }])).toEqual(['visibility', 'sidebar', 'meeting'])
    expect(found('Visibility', [{ title: 'Visibility study' }])[0]).toBe('visibility')
    // the beginning of a mode's name that is a word like any other
    for (const query of ['soft', 'full', 'steal']) expect(found(query, [{ title: undefined }]), query).toEqual(['meeting', 'visibility'])
  })
  it('says nothing when most of the words are about something else', () => { expect(found('icon design for acme')).toEqual([]); expect(found('update the acme contract draft')).toEqual([]) })
  it('names the restart while an update waits for it', () => {
    for (const query of ['restart', 'restart to update', 'restart and update', 'перезапустить', 'обновить и перезапустить', 'check for updates']) expect(found(query, [], true)[0], query).toBe('check-updates')
    expect(found('restart')).toEqual([])
    setLanguage('ru'); for (const query of ['перезапустить', 'restart']) expect(found(query, [], true)[0], query).toBe('check-updates')
  })
  it('a question about the app itself goes to its place, and one about a meeting to Ask', () => both(() => {
    for (const [query, id] of [['where is the icon', 'visibility'], ['why did the icon disappear?', 'visibility'], ['what version', 'about'], ['what version do i have', 'about'], ['what’s my version?', 'about'], ['какая у меня версия?', 'about'], ['how to open panda', 'shortcuts'], ['как открыть панду?', 'shortcuts'], ['can I hide the icon?', 'visibility'], ['куда делся значок?', 'visibility'], ['how to update', 'check-updates'], ['где иконка?', 'visibility'], ['почему пропал значок?', 'visibility']]) expect(found(query).slice(0, 1), query).toEqual([id])
    expect(found('where is the icon', [{ title: 'Icon review' }])).toEqual(['visibility', 'ask', 'Icon review'])
    for (const query of ['what did we decide about the icon?', 'what was the update?', 'any updates?', 'when is the next meeting?', 'how did the update go?', 'which version did Acme ask for?', 'что решили про версию для Acme?', 'когда следующая встреча?', 'who said that?',
      // all of their words are Panda's too, and yet they are about work
      'When is the new version?', 'Should we upgrade now?', 'Did we change the icon?', 'Когда новая версия?', 'Когда мы обновимся?', 'which version did we install?', 'when do we upgrade?', 'did we upgrade?', 'Did we remove the dock?', 'Did we hide it?', 'Is it hidden?',
      'did the build number change?', 'мы обновили версию?', 'Что с иконкой?', 'where do we show the icon?', 'where is the next meeting?', 'где следующая встреча?', 'why did they hide the icon?']) { expect(found(query)[0], query).toBe('ask'); expect(enter(query, [{ title: undefined }]), query).toBe('ask') }
  }))
  it('a phrase that has one of its words among others leads to the meetings, and Panda’s place stands below', () => both(() => {
    for (const query of ['project update', 'status update', 'budget update', 'hiring update', 'contract version', 'latest version of the deck', 'обновление договора', 'новая версия договора', 'обновления по проекту', 'hidden costs', 'hidden fees', 'icon design', 'screenshot of the dashboard',
      'stealth startup', 'key indicator', 'скрытые расходы', 'индикатор продаж', 'скриншот отчета', 'док с требованиями', 'следующая встреча с анной', 'звук в зале', 'снимок команды']) {
      expect(enter(query), query).toBe('all'); expect(found(query).length, query).toBeGreaterThan(0)
    }
    for (const query of ['turn off updates', 'new version', 'where did the icon go', 'show icon always', 'hide panda', 'старая версия', 'куда делся значок', 'вернуть иконку', 'выключить звуки']) expect(['all', 'settings', 'ask'], query).not.toContain(enter(query))
  }))
  it('with nothing found, the search in Settings is offered for what it knows, first when Panda is named', () => {
    const list = (query: string, meetings: { title?: string }[] = []) => withWaysOn<{ kind: string }>(searchPalette(own(), meetings, query), query, { kind: 'all' }, () => (settingsKnow(query) ? { kind: 'settings' } : undefined)).map(row => row.kind)
    both(() => {
      for (const query of ['панда пропала', 'исчезла панда', 'где панда', 'i cant see panda']) expect(list(query), query).toEqual(['settings', 'all'])
      expect(list('where is panda')).toEqual(['settings', 'ask', 'all'])
      for (const query of ['window disappears', 'окно исчезает', 'окно само закрывается', 'privacy', 'incognito', 'не показывать', 'dark mode']) expect(list(query), query).toEqual(['all', 'settings'])
      // said to the model about Panda, and no question of where or how
      expect(list('did panda disappear?')).toEqual(['ask', 'all', 'settings'])
      for (const query of ['quarterly zebra', 'acme']) expect(list(query), query).toEqual(['all'])
    })
    expect(list('панда пропала', [{ title: undefined }])).toEqual(['meeting', 'all'])
  })
  it('asksTheApp goes by the question and not by its words', () => both(() => {
    for (const query of ['how to hide', 'Why has the icon vanished?', 'почему окно исчезает?', 'Какая это версия?', 'what is the current version']) expect(asksTheApp(query), query).toBe(true)
    for (const query of ['why do we hide it?', 'what is the new version?', 'why is the budget late?', 'как мы это скроем?', 'who hides?']) expect(asksTheApp(query), query).toBe(false)
  }))

  describe('beside a day', () => {
    const now = new Date(2026, 10, 12, 14)
    /** as Search.tsx asks for it */
    const dated = (query: string, meetings: { title?: string }[] = []) => {
      const parsed = parseSearchQuery(query, { now, locale: 'en-US', language: say('en', 'ru') })
      const today = besideToday({ ...parsed, people: [] }, now)
      const day = parsed.jumpAt === undefined ? [] : [{ id: 'day', label: 'Go to a day', group: 'Go to', query }]
      return searchPalette([...day, ...own()], meetings, query, query, [], !!parsed.date, [], today).rows.map(row => (row.kind === 'command' ? row.command.id : row.kind))
    }
    it('only today, and with nobody named beside it', () => {
      const day = { text: 'updates', date: { start: new Date(2026, 10, 12).getTime() }, jumpAt: 1 }
      expect(besideToday({ ...day, people: [] }, now)).toBe('updates'); expect(besideToday({ ...day, people: ['Anna'] }, now)).toBeUndefined()
      expect(besideToday({ ...day, people: [] }, new Date(2026, 10, 13))).toBeUndefined(); expect(besideToday({ ...day, jumpAt: undefined, people: [] }, now)).toBeUndefined()
    })
    it('"now" is no day', () => {
      for (const [language, query, id] of [['en', 'check now'], ['en', 'check for updates now'], ['en', 'update now'], ['en', 'version now', 'about'], ['ru', 'проверить сейчас'], ['ru', 'проверить обновления сейчас'], ['ru', 'обновить сейчас'], ['ru', 'обнови сейчас'], ['ru', 'какая сейчас версия', 'about']]) {
        setLanguage(language); expect(dated(query)[0], query).toBe(id ?? 'check-updates'); expect(dated(query), query).not.toContain('day')
      }
    })
    it('today the app can be asked for something, and other days are about meetings', () => {
      expect(dated('check updates today').slice(0, 1)).toEqual(['check-updates']); expect(dated('check updates today')).toContain('day')
      expect(dated('today')).toEqual(['day']); expect(dated('yesterday')).toEqual(['day']); expect(dated('updates yesterday')).toEqual(['day']); expect(dated('budget today')).toEqual(['day'])
      // a meeting of today that has the words
      expect(dated('version today', [{}])).toEqual(['day', 'meeting', 'about', 'check-updates', 'auto-updates'])
      setLanguage('ru'); expect(dated('проверь обновления сегодня')[0]).toBe('check-updates'); expect(dated('сегодня')).toEqual(['day'])
    })
  })
})
