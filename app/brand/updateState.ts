import { useEffect, useState } from 'react'
import { say } from './say'
import type { PandaUpdate } from './updateRules'

type Bridge = {
  status(): Promise<PandaUpdate>; check(): Promise<void>; download(): Promise<void>; cancel(): Promise<void>
  restart(): Promise<void>; later(): Promise<void>; on(on: boolean): Promise<PandaUpdate>
  onStatus(fn: (s: PandaUpdate) => void): () => void
}
export const updates = () => (window as unknown as { panda?: { update?: Bridge } }).panda?.update

export function useUpdate() {
  const [status, setStatus] = useState<PandaUpdate>()
  useEffect(() => {
    const api = updates()
    if (!api) return
    let live = true, pushed = false
    const off = api.onStatus((s) => { pushed = true; setStatus(s) })
    void api.status().then((s) => { if (live && !pushed) setStatus(s) }, () => {})
    return () => { live = false; off() }
  }, [])
  const why = status?.state !== 'ready' || !status.blocked ? undefined : {
    recording: say('It can restart once the recording stops.', 'Перезапустить можно, когда запись закончится.'),
    call: say('It can restart a few minutes after the call.', 'Перезапустить можно через несколько минут после звонка.'),
    place: say('macOS did not let Panda replace itself. Download it from GitHub yourself.', 'macOS не дала Panda заменить себя. Скачайте новую версию с GitHub сами.'),
  }[status.blocked]
  return { status, why }
}

export const megabytes = (bytes = 0) => say(`${Math.round(bytes / 1e6)} MB`, `${Math.round(bytes / 1e6)} МБ`)
export const errorText = (e: PandaUpdate['error']) => ({
  offline: say('Couldn’t check for a new version.', 'Не удалось проверить новую версию.'),
  download: say('The download broke off.', 'Загрузка прервалась.'),
  damaged: say('The file arrived damaged, so it was not installed.', 'Файл пришёл повреждённым, он не установлен.'),
  signer: say('It is signed with another key. Download it from GitHub yourself.', 'Она подписана другим ключом. Скачайте её с GitHub сами.'),
  space: say('Not enough room on the disk: 1.5 GB is needed.', 'Не хватает места на диске: нужно 1,5 ГБ.'),
}[e ?? 'offline'])
