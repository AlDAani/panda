import { Download, RotateCw, X } from '../src/renderer/src/components/Icons'
import { say } from './say'
import { errorText, megabytes, updates, useUpdate } from './updateState'
import './update.css'

/** At the foot of the sidebar: a new version, its download, and the restart. Nothing starts without a press. */
export function UpdateCard() {
  const { status: s, why } = useUpdate()
  // a failed look for versions is told in Settings only; a failed download here, where it was started
  if (!s?.able || !s.next || s.later || !['available', 'downloading', 'ready', 'error'].includes(s.state)) return null
  const percent = Math.floor((s.progress ?? 0) * 100)
  return <section data-testid="panda-update" data-state={s.state} className="panda-update" aria-label={say('Update', 'Обновление')}>
    <div className="panda-update-head">
      <p className="panda-update-title">{s.state === 'ready' ? say(`Panda ${s.next} is ready`, `Panda ${s.next} готова`) : say(`Panda ${s.next} is available`, `Вышла Panda ${s.next}`)}</p>
      {s.state !== 'downloading' && <button className="workspace-icon ghost-btn" data-testid="panda-update-later" aria-label={say('Not now', 'Не сейчас')} title={say('Not now', 'Не сейчас')} onClick={() => void updates()?.later()}><X size={13} aria-hidden="true" /></button>}
    </div>
    {s.state === 'available' && s.notes && <p className="panda-update-notes">{s.notes}</p>}
    {s.state === 'error' && <p className="panda-update-notes" role="alert">{errorText(s.error)}</p>}
    {why && <p className="panda-update-notes" role="alert">{why}</p>}
    {s.state === 'downloading' ? <>
      <div className="panda-update-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={say('Download', 'Загрузка')}><span style={{ inlineSize: `${percent}%` }} /></div>
      <div className="panda-update-head"><p className="panda-update-notes">{percent < 100 ? `${percent} % · ${megabytes(s.size)}` : say('Checking…', 'Проверяется…')}</p>
        <button className="ghost-btn panda-update-link" data-testid="panda-update-cancel" onClick={() => void updates()?.cancel()}>{say('Cancel', 'Отменить')}</button></div>
    </> : s.state === 'ready'
      ? <button className="workspace-button primary" data-testid="panda-update-restart" onClick={() => void updates()?.restart()}><RotateCw size={14} aria-hidden="true" />{say('Restart and update', 'Перезапустить')}</button>
      : <button className="workspace-button primary" data-testid="panda-update-download" onClick={() => void updates()?.download()}><Download size={14} aria-hidden="true" />{s.state === 'error' ? say('Try again', 'Повторить') : `${say('Download', 'Скачать')} · ${megabytes(s.size)}`}</button>}
  </section>
}
