import { useEffect, useRef } from 'react'
import { Download, Restart, X } from './Icons'
import { t } from '../../../shared/i18n'
import { say } from '../../../shared/say'
import { megabytes, percentOf, updateDoes, updateCorner, updateView, useUpdate, type UpdateButton } from '../updateState'
import { DownloadPage, UpdateBar } from './UpdateDialog'
import '../update.css'

/** At the foot of the sidebar: a new version, its download, and the restart. Nothing starts without a press. */
export function UpdateCard() {
  const s = useUpdate()
  const card = useRef<HTMLElement>(null), used = useRef<HTMLElement>(null)
  // The button that was pressed goes with its state, or has to wait, and the keyboard's place with it. It goes to the card
  // and never to another button, as in the dialog; put away, the card leaves it to the panda below.
  useEffect(() => {
    const was = used.current, at = document.activeElement
    if (!was || (at !== document.body && at !== was) || (was.isConnected && !was.matches(':disabled'))) return
    used.current = null
    ;(card.current ?? updateCorner())?.focus({ preventScroll: true })
  }, [s?.state, s?.error, s?.blocked, s?.preparing, s?.later, s?.next])
  // a failed look for versions is told to whoever asked, in the dialog; a failed download here too, where it was started
  if (!s?.able || !s.next || s.later || !['available', 'downloading', 'ready', 'error'].includes(s.state)) return null
  const view = updateView(s), { main } = view, percent = percentOf(s), stuck = s.blocked === 'place'
  // the title is the one of the dialog, so that both say the same; its text only where something went wrong or has to wait
  const wrong = stuck || s.state === 'error', problem = wrong || view.waits ? view.text : undefined
  const button = (b: UpdateButton, primary: boolean) => {
    const className = primary ? 'workspace-button primary' : 'workspace-button', { does } = b, key = `${s.state} ${does}`
    if (does === 'page') return <DownloadPage key={key} label={b.label} className={className} testId="panda-update-page" />
    if (does !== 'restart') return <button key={key} className={className} data-testid="panda-update-download" onClick={() => updateDoes(does)}><Download size={14} aria-hidden="true" />{b.label}</button>
    return <button key={key} className={className} data-testid="panda-update-restart" disabled={view.waits} onClick={() => updateDoes(does)}>{!view.waits && <Restart size={14} aria-hidden="true" />}{stuck ? b.label : say('Restart and update', 'Перезапустить')}</button>
  }
  return <section ref={card} tabIndex={-1} data-testid="panda-update" data-state={s.state} data-stuck={stuck || undefined} className="panda-update" aria-label={say('Update', 'Обновление')}
    // a button that went away or waits loses the focus without having been left
    onFocus={e => { used.current = e.target }} onBlur={e => { if (e.target.isConnected && !e.target.matches(':disabled')) used.current = null }}>
    <div className="panda-update-head">
      <p className="panda-update-title" role={wrong ? 'alert' : undefined}>{view.title}</p>
      {s.state !== 'downloading' && <button className="workspace-icon ghost-btn" data-testid="panda-update-later" aria-label={say('Not now', 'Не сейчас')} title={say('Not now', 'Не сейчас')} onClick={() => void window.panda.updates.later()}><X size={13} aria-hidden="true" /></button>}
    </div>
    {s.state === 'available' && s.notes && <p className="panda-update-notes">{s.notes}</p>}
    {problem && <p className="panda-update-notes" data-whole role={view.waits ? 'status' : 'alert'}>{problem}</p>}
    {s.state === 'downloading' ? <>
      <UpdateBar percent={percent} />
      <div className="panda-update-foot"><p className="panda-update-notes">{percent < 100 ? `${say(`${percent}%`, `${percent} %`)} · ${megabytes(s.size)}` : say('Checking…', 'Проверяется…')}</p>
        <button className="ghost-btn panda-update-link" data-testid="panda-update-cancel" onClick={() => updateDoes('cancel')}>{t('Cancel')}</button></div>
    </> : <>{main && button(main, true)}{view.more && button(view.more, false)}</>}
  </section>
}
