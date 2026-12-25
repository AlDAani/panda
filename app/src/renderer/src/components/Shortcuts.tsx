import { ActionTooltip } from './ActionTooltip'
import { useEffect, useState } from 'react'
import { Search, X } from './Icons'
import { t } from '../../../shared/i18n'
import { say } from '../../../shared/say'
import { shortcutLabel } from '../../../shared/dictation'
import { settingsDetailRoute } from '../../../shared/routes'
import { Modal, ModalClose } from './Modal'
import { keys, onMac } from '../keys'

export const appShortcuts = () => [
  [t('New note'), '⌘N'],
  [t('Meetings'), '⌘1'], [t('Ask'), '⌘2'], [t('Trash'), '⌘3'],
  [t('Search and commands'), '⌘K'], [t('Show or hide Ask Panda'), '⌘J'], [t('Settings'), '⌘,'],
  [t('Back'), '⌘['], [t('Forward'), '⌘]'], [t('Copy notes'), '⇧⌘C'], [t('Copy transcript'), '⌥⌘C'], [t('Keyboard shortcuts'), '⌘/'],
].map(([label, mac]) => [label, keys(mac)] as const)

type Saved = { shortcut: string; taken: boolean; available: boolean }
/** The keys that work from any app, as they are saved. With Panda hidden they are the way back to it and to the recording. */
function useGlobalShortcuts(wanted: boolean) {
  const [saved, setSaved] = useState<{ open?: Saved; recording?: Saved; mic?: Saved }>({})
  useEffect(() => {
    if (!wanted) return
    const { openShortcut: open, recordingShortcut: recording, micShortcut: mic } = window.panda
    const offs = Object.entries({ open, recording, mic }).map(([name, api]) => {
      const read = () => { void api.settings().then(s => setSaved(all => ({ ...all, [name]: s })), () => {}) }
      read()
      return api.onSettings(read)
    })
    return () => { for (const off of offs) off() }
  }, [wanted])
  return saved
}
/** [name, keys, more words it is found by] */
type Row = readonly [string, string, string?]
function globalRows({ open, recording, mic }: ReturnType<typeof useGlobalShortcuts>): Row[] {
  const keysOf = (s: Saved) => (!s.shortcut ? say('Not set', 'Не задано') : `${shortcutLabel(s.shortcut, onMac())}${s.taken ? ` · ${say('taken by another app', 'занято другой программой')}` : ''}`)
  return [
    ...(open?.available ? [[t('Open Panda'), keysOf(open), 'show panda window показать панду открыть окно'] as const] : []),
    ...(recording?.available ? [[t('Start or stop recording'), keysOf(recording), 'record запись записать записывать'] as const] : []),
    ...(mic?.available && mic.shortcut ? [[t('Mute microphone'), keysOf(mic), 'mic микрофон'] as const] : []),
  ]
}

const pc = (rows: readonly (readonly [string, string])[]) => rows.map(([label, mac]) => [label, keys(mac)] as const)

export function Shortcuts(props: { inline: true } | { inline?: false; onClose(): void }) {
  const [query, setQuery] = useState('')
  // on their own page in Settings they stand above this list, where they are changed
  const anywhere = globalRows(useGlobalShortcuts(!props.inline)), anywhereTitle = say('From any app', 'Из любой программы')
  const groups: (readonly [string, readonly Row[]])[] = [
    ...(anywhere.length ? [[anywhereTitle, anywhere] as const] : []),
    [t('General'), appShortcuts()],
    [t('Search and commands'), [[t('Navigate'), '↑ ↓'], [t('Select'), '↵'], [t('Close'), 'esc']]],
    [t('Transcript'), [[t('Navigate'), '↑ ↓ ↖ ↘'], [t('Play'), '↵ / ␣']]],
    [t('Edit'), pc([[t('Undo'), '⌘Z'], [t('Redo'), '⇧⌘Z'], [t('Cut'), '⌘X'], [t('Copy'), '⌘C'], [t('Paste'), '⌘V'], [t('Paste and Match Style'), '⌥⇧⌘V'], [t('Select All'), '⌘A'], [t('Bold'), '⌘B'], [t('Italic'), '⌘I'], [t('Text formatting'), '⌥F10']])],
    // Hide is the Mac's own
    [t('Window'), pc([[t('Close Window'), '⌘W'], [t('Minimize'), '⌘M'], ...(onMac() ? [[t('Hide {app}', { app: 'Panda' }), '⌘H'], [t('Hide Others'), '⌥⌘H']] as const : []), [t('Quit {app}', { app: 'Panda' }), '⌘Q']])],
    [t('View'), pc([[t('Toggle Sidebar'), '⌃⌘S'], ...(window.panda.capabilities.calendar ? [[t('Agenda'), '⌃⌘A']] as const : []), [t('Actual Size'), '⌘0'], [t('Zoom In'), '⌘+'], [t('Zoom Out'), '⌘−'], [t('Toggle Full Screen'), '⌃⌘F']])],
  ]
  const words = query.trim().toLocaleLowerCase().split(/\s+/)
  const matching = groups.map(([group, rows]) => ({ group, rows: rows.filter(([label, , more = '']) => words.every(word => `${group} ${label} ${more}`.toLocaleLowerCase().includes(word))) }))
  const content = <>
    <label className="shortcuts-search"><Search size={16} aria-hidden="true" /><input data-dialog-focus={props.inline ? undefined : true} value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Search')} aria-label={t('Search')} /></label>
    <div className="shortcuts-list">
      {matching.map(({ group, rows }) => rows.length > 0 && <section key={group}>{group === anywhereTitle
        ? <div className="shortcuts-global"><h3>{group}</h3><button type="button" data-testid="shortcuts-change" className="text-action" onClick={() => window.panda.nav.go(settingsDetailRoute('general', 'keyboard-shortcuts'))}>{say('Change…', 'Изменить…')}</button></div>
        : <h3>{group}</h3>}<dl>{rows.map(([label, keys]) =>
        <div data-testid="shortcut-row" key={label}><dt>{label}</dt><dd><kbd>{keys}</kbd></dd></div>)}
      </dl></section>)}
      {!matching.some(g => g.rows.length) && <p className="shortcuts-empty">{t('Nothing found for “{query}”.', { query })}</p>}
    </div>
  </>
  return props.inline ? content : <Modal testId="shortcuts-dialog" title={t('Keyboard shortcuts')} onCancel={props.onClose}>
    <ActionTooltip><ModalClose className="ghost-btn workspace-icon shortcuts-close" aria-label={t('Close')}><X size={17} aria-hidden="true" /></ModalClose></ActionTooltip>
    {content}
  </Modal>
}
