import { isValidElement, useState, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AutoUpdateSetting } from '../src/renderer/src/components/AutoUpdateSetting'
import { UpdateDialog } from '../src/renderer/src/components/UpdateDialog'
import { updateView } from '../src/renderer/src/updateState'
import { setLanguage } from '../src/shared/i18n'
import type { PandaUpdate } from '../src/shared/updateRules'

vi.mock('react', async original => ({ ...await original<typeof import('react')>(), useState: vi.fn(), useEffect: vi.fn(), useRef: () => ({ current: null }) }))
const bridge = { check: vi.fn(), download: vi.fn(), cancel: vi.fn(), restart: vi.fn(), on: vi.fn(async () => {}) }
let status: PandaUpdate | undefined
const on = (os?: string) => vi.stubGlobal('window', { panda: { updates: bridge, os } })
beforeEach(() => {
  vi.clearAllMocks(); on()
  vi.mocked(useState).mockImplementation((() => [status, () => {}]) as unknown as typeof useState)
})
afterEach(() => { setLanguage('en'); vi.unstubAllGlobals() })

const nodes = (node: ReactNode): ReactElement<Record<string, any>>[] => Array.isArray(node) ? node.flatMap(nodes)
  : isValidElement<Record<string, any>>(node) ? [node, ...nodes(node.props.children)] : []
const known = (s: Partial<PandaUpdate>): PandaUpdate => ({ version: '1.1.0', able: true, on: true, state: 'idle', ...(s.state && !['idle', 'latest', 'checking'].includes(s.state) && s.error !== 'offline' ? { next: '1.2.0', size: 187_000_000 } : {}), ...s })
const onClose = vi.fn()
/** the dialog as a person has it: title, text, and the buttons with what they do */
function dialog(s: Partial<PandaUpdate>) {
  status = known(s)
  const tree = UpdateDialog({ onClose }) as ReactElement<Record<string, any>>, all = nodes(tree)
  const find = (id: string) => all.find(n => (n.props['data-testid'] ?? n.props.testId) === `update-dialog-${id}`)
  const button = (id: string) => { const b = find(id); return b && [b.props.label ?? b.props.children, id === 'main' ? 'main' : 'plain', ...(b.props.disabled ? ['waits'] : [])] }
  return { title: tree.props.title, text: tree.props.description.replaceAll('\u00a0', ' '), buttons: [button('main'), button('more')].filter(Boolean), find, all, tree }
}
const PAGE = 'https://github.com/AlDAani/panda/releases/latest'

const STATES: [string, Partial<PandaUpdate>, [string, string, unknown[]], [string, string, unknown[]]][] = [
  ['idle', { state: 'idle' }, ['Checking for updates…', 'You have Panda 1.1.0.', []], ['Поиск обновлений…', 'У вас Panda 1.1.0.', []]],
  ['checking', { state: 'checking' }, ['Checking for updates…', 'You have Panda 1.1.0.', []], ['Поиск обновлений…', 'У вас Panda 1.1.0.', []]],
  ['latest', { state: 'latest' }, ['You have the latest version', 'Panda 1.1.0', []], ['У вас последняя версия', 'Panda 1.1.0', []]],
  ['available', { state: 'available' }, ['Panda 1.2.0 is available', 'You have Panda 1.1.0.', [['Download · 187 MB', 'main']]], ['Вышла Panda 1.2.0', 'У вас Panda 1.1.0.', [['Скачать · 187 МБ', 'main']]]],
  ['downloading', { state: 'downloading', progress: .437 }, ['Downloading Panda 1.2.0', 'You can close this window, the download goes on.', [['Cancel download', 'plain']]], ['Загрузка Panda 1.2.0', 'Окно можно закрыть, загрузка продолжится.', [['Отменить загрузку', 'plain']]]],
  ['ready', { state: 'ready' }, ['Panda 1.2.0 is ready', 'Panda will close, update and open again.', [['Restart and update', 'main']]], ['Panda 1.2.0 готова', 'Panda закроется, обновится и откроется снова.', [['Перезапустить и обновить', 'main']]]],
  ['preparing', { state: 'ready', preparing: true }, ['Panda 1.2.0 is ready', 'Preparing the update…', [['Restart and update', 'main', 'waits']]], ['Panda 1.2.0 готова', 'Готовим обновление…', [['Перезапустить и обновить', 'main', 'waits']]]],
  ['recording', { state: 'ready', blocked: 'recording' }, ['Panda 1.2.0 is ready', 'A recording is on. You can restart once it stops.', [['Restart and update', 'main', 'waits']]], ['Panda 1.2.0 готова', 'Идёт запись. Перезапустить можно, когда она закончится.', [['Перезапустить и обновить', 'main', 'waits']]]],
  ['call', { state: 'ready', blocked: 'call' }, ['Panda 1.2.0 is ready', 'A call is on. You can restart a few minutes after it ends.', [['Restart and update', 'main', 'waits']]], ['Panda 1.2.0 готова', 'Идёт звонок. Перезапустить можно через несколько минут после него.', [['Перезапустить и обновить', 'main', 'waits']]]],
  ['place', { state: 'ready', blocked: 'place' }, ["macOS didn’t let Panda replace itself", 'Download the new version and move it to Applications yourself.', [['Open download page', 'main'], ['Try again', 'plain']]], ['macOS не дала Panda заменить себя', 'Скачайте новую версию и перенесите её в «Программы» сами.', [['Открыть страницу загрузки', 'main'], ['Попробовать снова', 'plain']]]],
  ['offline', { state: 'error', error: 'offline' }, ["Couldn’t check for updates", 'Check your internet connection.', [['Try again', 'main']]], ['Не удалось проверить обновления', 'Проверьте подключение к интернету.', [['Попробовать снова', 'main']]]],
  ['download', { state: 'error', error: 'download' }, ['The download broke off', 'Nothing was changed.', [['Try again', 'main']]], ['Загрузка прервалась', 'Ничего не изменилось.', [['Попробовать снова', 'main']]]],
  ['damaged', { state: 'error', error: 'damaged' }, ['The file arrived damaged', 'It was not installed.', [['Try again', 'main']]], ['Файл пришёл повреждённым', 'Он не установлен.', [['Попробовать снова', 'main']]]],
  ['space', { state: 'error', error: 'space' }, ['Not enough room on the disk', '1.5 GB is needed.', [['Try again', 'main']]], ['Не хватает места на диске', 'Нужно 1,5 ГБ.', [['Попробовать снова', 'main']]]],
  ['signer', { state: 'error', error: 'signer' }, ["This version can’t be installed", 'It is signed with another key. Download it yourself.', [['Open download page', 'main']]], ['Эту версию нельзя установить', 'Она подписана другим ключом. Скачайте её сами.', [['Открыть страницу загрузки', 'main']]]],
  ['unable', { able: false }, ["This copy can’t update itself", 'You have Panda 1.1.0. Move Panda to Applications and open it from there.', []], ['Эта копия не может обновиться сама', 'У вас Panda 1.1.0. Перенесите её в «Программы» и откройте оттуда.', []]],
]
it.each(STATES)('%s: a title, a text and what can be done, in both languages, and Close last', (_name, s, en, ru) => {
  for (const [locale, [title, said, buttons]] of [['en', en], ['ru', ru]] as const) {
    setLanguage(locale)
    // which Panda this is stands there in every state: somebody may have asked for just that
    const text = said.includes('1.1.0') ? said : `${said} ${locale === 'ru' ? 'У вас Panda 1.1.0.' : 'You have Panda 1.1.0.'}`
    const shown = dialog(s); expect([shown.title, shown.text, shown.buttons]).toEqual([title, text, buttons])
    // the name and its number stay on one line
    expect(shown.tree.props.description).not.toMatch(/Panda \d/)
    const order = shown.find('actions')!.props.children.filter(Boolean); expect(order.at(-1).props).toMatchObject({ 'data-testid': 'update-dialog-close', children: locale === 'ru' ? 'Закрыть' : 'Close' })
    expect(order).toHaveLength(buttons.length + 1)
    // a screen reader hears each new state, without the percentage
    expect(shown.all.find(n => n.props.role === 'status')!.props.children).toBe(`${title}${title.endsWith('…') ? '' : '.'} ${text}`)
  }
})
it('on Windows it has words and an order of its own', () => {
  on('win32')
  expect(dialog({ state: 'ready' }).text).toBe("Panda will close, update and open again. Calls aren’t noticed until then. You have Panda 1.1.0.")
  const stuck = dialog({ state: 'ready', blocked: 'place' })
  expect([stuck.title, stuck.text, stuck.buttons]).toEqual(["The update didn’t install", 'Your notes and this version are as they were. Try again, or download the installer and run it. You have Panda 1.1.0.', [['Try again', 'main'], ['Open download page', 'plain']]])
  expect(dialog({ state: 'error', error: 'space', room: 2_340_000_000 }).text).toBe('2.4 GB is needed. You have Panda 1.1.0.')
  const unable = dialog({ able: false }); expect([unable.text, unable.buttons]).toEqual(['You have Panda 1.1.0. Download the installer and run it.', [['Open download page', 'main']]])
  setLanguage('ru')
  expect(dialog({ state: 'ready' }).text).toBe('Panda закроется, обновится и откроется снова. До этого звонки не замечаются. У вас Panda 1.1.0.')
  expect(dialog({ state: 'ready', blocked: 'place' }).title).toBe('Обновление не установилось'); expect(dialog({ able: false }).text).toBe('У вас Panda 1.1.0. Скачайте установщик и запустите его.')
  for (const [, s] of STATES) { const view = updateView(known(s)); expect(`${view.title} ${view.text}`).not.toMatch(/macOS|Mac|Программы|Applications/) }
})

it.each([
  [{ state: 'error', error: 'offline' }, 'main', 'check'], [{ state: 'available' }, 'main', 'download'], [{ state: 'error', error: 'download' }, 'main', 'download'], [{ state: 'error', error: 'damaged' }, 'main', 'download'], [{ state: 'error', error: 'space' }, 'main', 'download'],
  [{ state: 'downloading', progress: 0.4 }, 'more', 'cancel'], [{ state: 'ready' }, 'main', 'restart'], [{ state: 'ready', blocked: 'place' }, 'more', 'restart'],
] as [Partial<PandaUpdate>, string, keyof typeof bridge][])('%j: the %s button does %s, and nothing else happens', (s, id, does) => {
  // also for a version whose card was put away
  for (const later of [false, true]) {
    vi.clearAllMocks()
    dialog({ ...s, later }).find(id)!.props.onClick()
    for (const [name, f] of Object.entries(bridge)) expect(f, name).toHaveBeenCalledTimes(name === does ? 1 : 0)
    expect(onClose).not.toHaveBeenCalled()
  }
})
it('the download page is a link to the newest release', () => {
  on('win32')
  for (const [s, id] of [[{ able: false }, 'main'], [{ state: 'ready', blocked: 'place' }, 'more'], [{ state: 'error', error: 'signer' }, 'main']] as const) {
    expect(renderToStaticMarkup(dialog(s).find(id)!)).toMatch(new RegExp(`^<a class="[^"]+" data-testid="update-dialog-${id}" href="${PAGE}" target="_blank" rel="noopener noreferrer">`))
  }
})
it('a button never turns into another one under a key that is still held', () => {
  const keyOf = (s: Partial<PandaUpdate>, id: string) => dialog(s).find(id)!.key
  expect(keyOf({ state: 'available' }, 'main')).not.toBe(keyOf({ state: 'downloading' }, 'more')); expect(keyOf({ state: 'available' }, 'main')).not.toBe(keyOf({ state: 'ready' }, 'main'))
  expect(keyOf({ state: 'error', error: 'download' }, 'main')).not.toBe(keyOf({ state: 'available' }, 'main'))
  // it opens with the focus on itself: Enter from the menu may still be down
  for (const n of dialog({ state: 'available' }).all) { expect(n.props).not.toHaveProperty('data-dialog-focus'); expect(n.props).not.toHaveProperty('data-dialog-cancel') }
})
it('shows the notes of a version, how far the download is, and then that the file is checked', () => {
  expect(dialog({ state: 'available', notes: 'Three ways to hide.' }).find('notes')!.props.children).toBe('Three ways to hide.'); expect(dialog({ state: 'available' }).find('notes')).toBeUndefined()
  expect(dialog({ state: 'downloading', progress: .437 }).find('progress')!.props.children).toBe('43% of 187 MB'); expect(dialog({ state: 'downloading', progress: 1 }).find('progress')!.props.children).toBe('Checking the file…')
  setLanguage('ru'); expect(dialog({ state: 'downloading', progress: .437 }).find('progress')!.props.children).toBe('43 % из 187 МБ')
  expect(dialog({ state: 'downloading', progress: .437 }).all.find(n => n.props.percent !== undefined)!.props.percent).toBe(43)
})
it('is not there before anything is known', () => { status = undefined; expect(UpdateDialog({ onClose })).toBeNull() })

const save = vi.fn(async (write: () => Promise<void>, _retry?: string) => { await write() }), check = vi.fn()
const setting = (s: Partial<PandaUpdate>) => {
  status = known(s); const all = nodes(AutoUpdateSetting({ save, check }))
  return { toggle: all.find(n => n.props['data-testid'] === 'updates-toggle')!, now: all.find(n => n.props['data-testid'] === 'updates-check'), text: renderToStaticMarkup(all.find(n => n.props.id === 'updates-auto-description')!).replace(/<[^>]*>/g, ''), label: all.find(n => n.props.htmlFor === 'updates-auto')!.props.children }
}
it('the switch in General shows whether Panda looks by itself, and turns it off and on', async () => {
  for (const on of [true, false]) {
    const { toggle, text, label } = setting({ on })
    expect(toggle.props).toMatchObject({ role: 'switch', 'aria-checked': on, disabled: false, 'aria-describedby': 'updates-auto-description' }); expect(label).toBe('Check for updates automatically')
    expect(text).toBe('Nothing is installed without your OK. Check now')
    // a write that fails is told and can be tried again, as with every other switch there
    await toggle.props.onClick(); expect(bridge.on).toHaveBeenLastCalledWith(!on); expect(save).toHaveBeenLastCalledWith(expect.any(Function), 'updates-auto-retry')
  }
})
it('looking now is right there, for the panda in the corner lies behind Settings', () => {
  const { now } = setting({}); now!.props.onClick(); expect(check).toHaveBeenCalledOnce(); expect(bridge.on).not.toHaveBeenCalled()
  setLanguage('ru'); expect(setting({}).text).toBe('Без вашего согласия ничего не установится. Проверить сейчас')
})
it('a copy that cannot replace itself says so beside the switch, with what to do', () => {
  expect(setting({ able: false }).now).toBeUndefined(); expect(setting({ able: false })).toMatchObject({ text: "This copy can’t update itself. Move Panda to Applications and open it from there.", toggle: { props: { disabled: true } } })
  on('win32'); expect(setting({ able: false }).text).toBe("This copy can’t update itself. Install Panda with the installer from the download page.")
  setLanguage('ru'); expect(setting({ able: false }).text).toBe('Эта копия не может обновиться сама. Установите Panda установщиком со страницы загрузки.')
})
