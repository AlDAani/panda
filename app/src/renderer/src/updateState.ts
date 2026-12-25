import { useEffect, useState } from 'react'
import { t } from '../../shared/i18n'
import { say } from '../../shared/say'
import { onMac, osSay } from './keys'
import { MAC_ROOM, type PandaUpdate } from '../../shared/updateRules'

export function useUpdate() {
  const [status, setStatus] = useState<PandaUpdate>()
  useEffect(() => {
    let live = true, pushed = false
    const off = window.panda.updates.onStatus((s) => { pushed = true; setStatus(s) })
    void window.panda.updates.status().then((s) => { if (live && !pushed) setStatus(s) }, () => {})
    return () => { live = false; off() }
  }, [])
  return status
}

export const megabytes = (bytes = 0) => say(`${Math.round(bytes / 1e6)} MB`, `${Math.round(bytes / 1e6)} МБ`)
export const percentOf = (s: PandaUpdate) => Math.floor((s.progress ?? 0) * 100)
/** what the bar says: the whole file is here at 100 %, and then it is checked */
export const progressText = (s: PandaUpdate) => {
  const percent = percentOf(s)
  return percent < 100 ? say(`${percent}% of ${megabytes(s.size)}`, `${percent} % из ${megabytes(s.size)}`) : say('Checking the file…', 'Проверяем файл…')
}
const gigabytes = (bytes: number, locale: string) => (Math.ceil(bytes / 1e8) / 10).toLocaleString(locale)

export type UpdateDoes = 'check' | 'download' | 'cancel' | 'restart' | 'page'
export type UpdateButton = { does: UpdateDoes; label: string }
/** One state of an update in words. main: the button that goes on from here; more: a second, plain one */
export type UpdateView = { title: string; text: string; main?: UpdateButton; more?: UpdateButton; /** main has to wait, and text says for what */ waits?: boolean }

const page = (): UpdateButton => ({ does: 'page', label: say('Open download page', 'Открыть страницу загрузки') })
const again = (does: UpdateDoes): UpdateButton => ({ does, label: t('Try again') })

/** What went wrong and what it means. room: bytes that have to be free, when the update says so */
const failure = (s: Pick<PandaUpdate, 'error' | 'room'>): UpdateView => ({
  offline: { title: say('Couldn’t check for updates', 'Не удалось проверить обновления'), text: say('Check your internet connection.', 'Проверьте подключение к интернету.'), main: again('check') },
  download: { title: say('The download broke off', 'Загрузка прервалась'), text: say('Nothing was changed.', 'Ничего не изменилось.'), main: again('download') },
  damaged: { title: say('The file arrived damaged', 'Файл пришёл повреждённым'), text: say('It was not installed.', 'Он не установлен.'), main: again('download') },
  space: { title: say('Not enough room on the disk', 'Не хватает места на диске'), text: say(`${gigabytes(s.room ?? MAC_ROOM, 'en')} GB is needed.`, `Нужно ${gigabytes(s.room ?? MAC_ROOM, 'ru')} ГБ.`), main: again('download') },
  // trying again can't help: the same file would come
  signer: { title: say('This version can’t be installed', 'Эту версию нельзя установить'), text: say('It is signed with another key. Download it yourself.', 'Она подписана другим ключом. Скачайте её сами.'), main: page() },
}[s.error ?? 'offline'])

/** Which Panda this is. The dialog says it in every state: whoever asks for the version is not left with the number of the next one. */
export const versionLine = (s: PandaUpdate) => say(`You have Panda ${s.version}.`, `У вас Panda ${s.version}.`)
/** Every state has a title, a text and what can be done: a person who asked for updates is never left without an answer. */
export function updateView(s: PandaUpdate): UpdateView {
  const have = versionLine(s)
  if (!s.able) return { title: say('This copy can’t update itself', 'Эта копия не может обновиться сама'), text: `${have} ${osSay(
    ['Move Panda to Applications and open it from there.', 'Перенесите её в «Программы» и откройте оттуда.'], ['Download the installer and run it.', 'Скачайте установщик и запустите его.'])}`, main: onMac() ? undefined : page() }
  if (s.state === 'latest') return { title: say('You have the latest version', 'У вас последняя версия'), text: `Panda ${s.version}` }
  if (s.state === 'available') return { title: say(`Panda ${s.next} is available`, `Вышла Panda ${s.next}`), text: have, main: { does: 'download', label: `${say('Download', 'Скачать')} · ${megabytes(s.size)}` } }
  if (s.state === 'downloading') return { title: say(`Downloading Panda ${s.next}`, `Загрузка Panda ${s.next}`), text: say('You can close this window, the download goes on.', 'Окно можно закрыть, загрузка продолжится.'), more: { does: 'cancel', label: say('Cancel download', 'Отменить загрузку') } }
  if (s.state === 'ready') {
    if (s.blocked === 'place') return {
      title: osSay(['macOS didn’t let Panda replace itself', 'macOS не дала Panda заменить себя'], ['The update didn’t install', 'Обновление не установилось']),
      text: osSay(['Download the new version and move it to Applications yourself.', 'Скачайте новую версию и перенесите её в «Программы» сами.'],
        ['Your notes and this version are as they were. Try again, or download the installer and run it.', 'Заметки и эта версия остались как были. Попробуйте ещё раз или скачайте установщик и запустите его.']),
      // on Windows a file was held for a moment, more often than not
      ...(onMac() ? { main: page(), more: again('restart') } : { main: again('restart'), more: page() }),
    }
    const main: UpdateButton = { does: 'restart', label: say('Restart and update', 'Перезапустить и обновить') }
    return { title: say(`Panda ${s.next} is ready`, `Panda ${s.next} готова`), main, waits: !!s.blocked || !!s.preparing,
      text: s.preparing ? say('Preparing the update…', 'Готовим обновление…')
        : s.blocked === 'recording' ? say('A recording is on. You can restart once it stops.', 'Идёт запись. Перезапустить можно, когда она закончится.')
        : s.blocked === 'call' ? say('A call is on. You can restart a few minutes after it ends.', 'Идёт звонок. Перезапустить можно через несколько минут после него.')
        : say('Panda will close, update and open again.', 'Panda закроется, обновится и откроется снова.') + (onMac() ? '' : ` ${say('Calls aren’t noticed until then.', 'До этого звонки не замечаются.')}`) }
  }
  if (s.state === 'error') return failure(s)
  return { title: t('Checking for updates…'), text: have }
}
/** A title and its text as one piece of running text */
export const inOne = ({ title, text }: Pick<UpdateView, 'title' | 'text'>) => `${title}${/[.…!?]\u200e?$/.test(title) ? '' : '.'} ${text}`
/** Where updates are at home in the window, for a keyboard that lost its place to one: the card, the panda, or the button that brings both back */
export const updateCorner = () => [...document.querySelectorAll<HTMLElement>('.panda-update, .corner-trigger, [data-testid=sidebar-expand]')]
  .find(e => !e.closest('[inert]') && e.checkVisibility({ visibilityProperty: true }))
/** The download page is a link and not done here */
export const updateDoes = (does: UpdateDoes) => { if (does !== 'page') void window.panda.updates[does]() }
