import { ActionTooltip } from './ActionTooltip'
import { say as words } from '../../../shared/say'
import { DirectionProvider } from '@base-ui/react/direction-provider'
import { Menu } from '@base-ui/react/menu'
import { retryToast, toasts } from './TrashToast'
import { Copy, Check, CircleAlert, FileDown, ShareTray } from './Icons'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dirOf, language, t } from '../../../shared/i18n'
import { command, keys, onMac, pressed } from '../keys'
import { flushOpenNotes } from '../noteAutosave'
import { shareTarget } from '../../../shared/exportNotes'
import type { NoteStatus } from '../../../shared/types'
import { PopupLayer } from './PopupLayer'
import { summaryActivityLabel } from '../summaryPresentation'

type Feedback = { text: string; kind: 'copied' | 'saved' | 'notice' | 'error' }


/** Copy and export share one entry. Saving before use protects the latest edits. */
export function ShareMenu({ id, shown, status, summaryLabel, hasEnhanced, hasNotes, hasTranscript, beforeUse }: { id: string; shown: 'mine' | 'enhanced'; status: NoteStatus; summaryLabel?: string; hasEnhanced: boolean; hasNotes: boolean; hasTranscript: boolean; beforeUse: () => Promise<boolean> }) {
  const [open, setOpen] = useState(false)
  const [said, setSaid] = useState<Feedback>()
  const button = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const target = shareTarget(shown, status, hasEnhanced)
  const [entering, setEntering] = useState(false)
  const say = useCallback((text: string, kind: Feedback['kind'] = 'notice') => {
    setSaid({ text, kind })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setSaid(undefined), 2000)
  }, [])
  // a message belongs to the note it was said in
  useEffect(() => {
    setSaid(undefined); setOpen(false)
    return () => clearTimeout(timer.current)
  }, [id])

  const { side, fellBack } = target
  const summaryWriting = shareTarget('enhanced', status, hasEnhanced).writing
  const summaryReason = summaryWriting ? summaryLabel ?? summaryActivityLabel('summarizing') : undefined
  const copy = useCallback(async (what: 'notes' | 'transcript', selected = shown) => {
    const { side, writing, fellBack } = shareTarget(selected, status, hasEnhanced)
    // the notes are still coming in: what is on screen is not whole, so nothing is copied
    if (what === 'notes' && writing) { say(summaryReason ?? summaryActivityLabel('summarizing')!); return }
    if (what === 'notes' && !await beforeUse().catch(() => false)) { say(t("Couldn't save your latest changes. Try again before copying."), 'error'); return }
    const r = await window.panda.share.copy(id, what, side).catch(() => 'failed')
    say(r === 'failed' ? t("Couldn't copy. Try again.") : r === 'nothing' ? t('Nothing to copy yet') : what === 'notes' && fellBack ? t('Copied your notes') : t('Copied'),
      r === 'failed' ? 'error' : r === 'nothing' ? 'notice' : 'copied')
  }, [id, shown, status, hasEnhanced, beforeUse, say, summaryReason])
  const exporting = useRef(false)
  const save = async (retry = false) => {
    if (exporting.current) return
    const toastId = 'share-export-error-' + id
    toasts.close(toastId)
    const failed = (message: string) => retryToast(toastId, message, 'share-export-retry', () => save(true), 'share-export-error')
    setSaid(undefined)
    if (summaryWriting) { say(summaryReason ?? summaryActivityLabel('summarizing')!); return }
    exporting.current = true
    try {
      const saved = await beforeUse()
      // The mounted note reports its own save failure in the persistent retry bar.
      if (!saved && button.current?.isConnected) return
      if (!saved || (retry && !await flushOpenNotes())) { failed(t("Couldn't save your latest changes.")); return }
      if (retry) {
        const current = await window.panda.notes.get(id)
        if (shareTarget('enhanced', current.status, current.enhanced != null).writing) {
          say(summaryReason ?? summaryActivityLabel('summarizing')!)
          return
        }
      }
      const r = await window.panda.share.save(id, side)
      if (r === 'saved') say(fellBack ? t('Saved your notes') : t('Saved'), 'saved')
      else if (r === 'failed') failed(t("Couldn't save the file"))
    } catch { failed(t("Couldn't save the file")) }
    finally { exporting.current = false }
  }
  const saveTranscript = async () => {
    const r = await window.panda.share.save(id, 'transcript').catch(() => 'failed' as const)
    if (r === 'saved') say(t('Saved'), 'saved')
    else if (r === 'failed') say(t("Couldn't save the file"), 'error')
  }
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      // Shift copies the notes, Option (Alt) the transcript. AltGr also reports Ctrl and Alt on Windows, and there it types a letter.
      if (e.repeat || !command(e) || (onMac() && e.ctrlKey) || e.shiftKey === e.altKey || e.getModifierState?.('AltGraph')) return
      // With Option held a Mac's C key types another letter, so that press is matched by its key. Elsewhere a press that
      // types another letter (Ctrl+Alt is AltGr on Windows) is that letter, not the shortcut.
      if (e.altKey && onMac() ? pressed(e) !== 'KeyC' : e.key.toLowerCase() !== 'c') return
      e.preventDefault()
      void copy(e.altKey ? 'transcript' : 'notes')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [copy])

  const copied = said?.kind === 'copied'
  return (
    <DirectionProvider direction={dirOf(language())}><div data-testid="share-group" className="share-group relative flex items-center gap-0.5">
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">{said?.text}</span>
      {/* Feedback does not resize the titlebar controls or compete with the centered wordmark. */}
      <PopupLayer anchor={button}>
      <span data-testid="share-said" data-tone={said?.kind} aria-hidden="true"
        className={`pointer-events-none flex w-max max-w-[min(280px,calc(100vw-48px))] items-start gap-1.5 rounded-md text-xs text-muted ${said ? 'border border-line bg-float px-2.5 py-1.5 shadow-[var(--shadow-soft)]' : ''}`}>
        {said && <>
          {(said.kind === 'copied' || said.kind === 'saved') && <Check data-testid="share-success" size={12} aria-hidden="true" className="mt-px shrink-0" />}
          {said.kind === 'error' && <CircleAlert size={12} aria-hidden="true" className="mt-px shrink-0 text-danger" />}
          {said.text}
        </>}
      </span>
      </PopupLayer>
      <Menu.Root modal={false} open={open} highlightItemOnHover={!entering} onOpenChangeComplete={next => { if (next) setEntering(false) }} onOpenChange={next => {
        setOpen(next); setEntering(next)
      }}>
      <ActionTooltip visibleText=":scope > span"><Menu.Trigger aria-label={t('Share')} ref={button} data-testid="share-button" data-state={copied ? 'copied' : 'idle'} aria-haspopup="menu" aria-expanded={open} className="ghost-btn">
        <ShareTray size={14} aria-hidden="true" /><span>{t('Share')}</span>
      </Menu.Trigger></ActionTooltip>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={12} positionMethod="fixed" className="z-[80] no-drag">
        <Menu.Popup data-testid="share-menu" aria-label={t('Share')} className="menu-entry workspace-menu share-menu"
          data-suppress-hover={entering || undefined} onPointerMove={event => {
            if (entering && (event.movementX || event.movementY)) setEntering(false)
          }}>
          <Menu.Item data-testid="share-copy-summary" label={t('Copy summary')} disabled={summaryWriting || !hasEnhanced} aria-description={summaryReason} title={summaryReason}
            onClick={() => void copy('notes', 'enhanced')}>
            <Copy size={15} aria-hidden="true" /><span>{t('Copy summary')}</span>{side === 'enhanced' && <kbd>{keys('⌘⇧C')}</kbd>}
          </Menu.Item>
          <Menu.Item data-testid="share-copy-notes" label={t('Copy my notes')} disabled={!hasNotes} onClick={() => void copy('notes', 'mine')}>
            <Copy size={15} aria-hidden="true" /><span>{t('Copy my notes')}</span>{side === 'mine' && <kbd>{keys('⌘⇧C')}</kbd>}
          </Menu.Item>
          <Menu.Item data-testid="share-copy-transcript" label={t('Copy transcript')} disabled={!hasTranscript} onClick={() => void copy('transcript')}>
            <Copy size={15} aria-hidden="true" /><span>{t('Copy transcript')}</span><kbd>{keys('⌘⌥C')}</kbd>
          </Menu.Item>
          <Menu.Separator className="workspace-menu-divider" />
          <Menu.Item data-testid="share-export" className="share-export" label={t('Download a copy…')} disabled={summaryWriting} aria-description={summaryReason} title={summaryReason} onClick={() => void save()}>
            <FileDown size={15} aria-hidden="true" /><span>{words('Download summary and transcript…', 'Скачать сводку и расшифровку…')}</span>
          </Menu.Item>
          <Menu.Item data-testid="share-export-transcript" className="share-export" label={words('Download transcript…', 'Скачать расшифровку…')} disabled={!hasTranscript} onClick={() => void saveTranscript()}>
            <FileDown size={15} aria-hidden="true" /><span>{words('Download transcript…', 'Скачать расшифровку…')}</span>
          </Menu.Item>
        </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
      </Menu.Root>
    </div></DirectionProvider>
  )
}
