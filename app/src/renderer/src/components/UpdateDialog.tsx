import { useEffect, useRef } from 'react'
import { Modal, ModalClose } from './Modal'
import { t } from '../../../shared/i18n'
import { say } from '../../../shared/say'
import { REPOSITORY } from '../../../shared/updateRules'
import { inOne, percentOf, progressText, updateDoes, updateCorner, updateView, useUpdate, versionLine, type UpdateButton } from '../updateState'
import { focusFromHeldKey } from '../heldKey'
import '../update.css'

/** The bar of a download, on the card and in the dialog */
export function UpdateBar({ percent }: { percent: number }) {
  return <div className="panda-update-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={say('Download', 'Загрузка')}><span style={{ inlineSize: `${percent}%` }} /></div>
}
export const DownloadPage = ({ label, className, testId }: { label: string; className: string; testId: string }) =>
  <a className={className} data-testid={testId} href={`${REPOSITORY}/releases/latest`} target="_blank" rel="noopener noreferrer">{label}</a>

/** The answer to "Check for updates": there from the press until it is closed, in every state. Closing it changes nothing. */
export function UpdateDialog({ onClose }: { onClose(): void }) {
  const s = useUpdate()
  const actions = useRef<HTMLDivElement>(null)
  const seen = s && updateView(s)
  const view = s && seen && { ...seen, text: seen.text.includes(s.version) ? seen.text : `${seen.text} ${versionLine(s)}` }
  const step = s && [s.able, s.state, s.error, s.blocked, s.preparing].join()
  // The button that was pressed goes with its state, and the keyboard's place with it. It goes to the dialog and never
  // to another button: under a key that is still held, Download would turn into Cancel.
  useEffect(() => {
    const dialog = actions.current?.closest<HTMLElement>('[role=dialog]'), at = document.activeElement
    if (dialog && (!dialog.contains(at) || at?.matches(':disabled'))) dialog.focus({ preventScroll: true })
  }, [step])
  // Closed, it gives the keyboard back to what opened it. A button of the card may have gone with its state meanwhile.
  useEffect(() => () => {
    queueMicrotask(() => queueMicrotask(() => {
      if (document.activeElement === document.body && !document.querySelector('[aria-modal=true], dialog:modal')) focusFromHeldKey(updateCorner())
    }))
  }, [])
  if (!s || !view) return null
  const button = (b: UpdateButton, primary: boolean) => {
    const className = primary ? 'modal-button primary' : 'workspace-button', testId = primary ? 'update-dialog-main' : 'update-dialog-more', { does } = b
    return does === 'page' ? <DownloadPage key={`${s.state} page`} label={b.label} className={className} testId={testId} />
      : <button key={`${s.state} ${does}`} type="button" data-testid={testId} className={className} disabled={primary && view.waits} onClick={() => updateDoes(does)}>{b.label}</button>
  }
  const percent = percentOf(s)
  return <Modal title={view.title} description={view.text.replace(/Panda (?=\d)/g, 'Panda\u00a0')} testId="update-dialog" onCancel={onClose}>
    <p className="sr-only" role="status">{inOne(view)}</p>
    {s.able && s.state === 'available' && s.notes && <div className="update-dialog-body"><p className="panda-update-notes" data-testid="update-dialog-notes">{s.notes}</p></div>}
    {s.able && s.state === 'downloading' && <div className="update-dialog-body"><UpdateBar percent={percent} /><p className="panda-update-notes" data-testid="update-dialog-progress">{progressText(s)}</p></div>}
    <div ref={actions} className="modal-actions" data-testid="update-dialog-actions" data-state={s.able ? s.state : 'unable'}>
      {view.main && button(view.main, true)}
      {view.more && button(view.more, false)}
      <ModalClose data-testid="update-dialog-close" className="workspace-button">{t('Close')}</ModalClose>
    </div>
  </Modal>
}
