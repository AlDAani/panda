import { ActionTooltip } from './ActionTooltip'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { t } from '../../../shared/i18n'
import { settingsRoute, settingsDetailRoute, settingsSections, type SettingsSection, type SettingsDetail } from '../../../shared/routes'
import { command, keys, onMac, pressed } from '../keys'
import { sectionFor, sectionNames, sections, settingsGroups } from '../settingsSections'
import { Keyboard, Search, X } from './Icons'
import { titleOnOverflow } from './SettingsKit'
import { showSetting } from '../foundSetting'
import { plain, searchRows } from '../wordSearch'

type Hit = { detail?: SettingsDetail; section: SettingsSection; label: string; words: string; target: HTMLElement }
const overlay = 'dialog[open], [aria-modal="true"]:not(.settings-modal), [role="menu"], [role="dialog"]:not(.settings-modal)'

function indexSettings(screen: HTMLElement): Hit[] {
  const hits: Hit[] = []
  for (const page of screen.querySelectorAll<HTMLElement>('[data-settings-section]')) {
    const section = page.dataset.settingsSection as SettingsSection
    const labels = page.querySelectorAll<HTMLElement>('.settings-section-heading, .settings-label, .calendar-link-form label, .settings-actions :is(button,a), [data-settings-item]')
    for (const target of labels) {
      if (target.closest('.loading-mask, [data-settings-skip], .settings-calendar-summary')) continue
      const label = (target.getAttribute('aria-label') || target.textContent)?.trim()
      if (label) hits.push({ section, detail: page.dataset.settingsDetail as SettingsDetail | undefined, label, words: target.dataset.settingsKeywords ?? '', target })
    }
  }
  return hits
}

function reveal(target: HTMLElement, byKey: boolean) {
  // Calendar link fields may be nested inside two closed disclosures.
  const panels: HTMLElement[] = []
  for (let el = target.parentElement; el; el = el.parentElement) if (el.matches('[inert][id], [hidden][id]')) panels.unshift(el)
  for (const panel of panels) {
    const toggle = document.querySelector<HTMLButtonElement>(`button[aria-controls="${CSS.escape(panel.id)}"][aria-expanded="false"]`)
    if (toggle) {
      flushSync(() => toggle.click())
      for (const animation of panel.getAnimations({ subtree: true })) {
        if (animation instanceof CSSTransition) animation.finish()
      }
    }
  }
  if (target.matches('button.settings-disclosure[aria-expanded="false"]')) flushSync(() => target.click())
  showSetting(target, byKey)
}

export function SettingsSidebar({ focus, go, find, onFilter }: {
  focus?: string; go(route: string): void; find?: { text: string }; onFilter(active: boolean): void
}) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState<Hit[]>([])
  const input = useRef<HTMLInputElement>(null)
  const section = sectionFor(focus)
  const term = plain(query)
  const searching = !!term
  const clear = () => { setQuery(''); onFilter(false); input.current?.focus() }
  useEffect(() => () => onFilter(false), [onFilter])
  useEffect(() => { if (find) { setQuery(find.text); onFilter(true); input.current?.focus() } }, [find, onFilter])
  useLayoutEffect(() => {
    const screen = document.querySelector<HTMLElement>('.settings-screen')
    if (!searching || !screen) return
    const read = () => setIndex(indexSettings(screen))
    read()
    const observer = new MutationObserver(read)
    observer.observe(screen, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-settings-keywords', 'aria-label'] })
    return () => { observer.disconnect(); setIndex([]) }
  }, [searching])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || document.querySelector(overlay)) return
      if (command(e) && pressed(e) === 'KeyF' && !e.shiftKey && !e.altKey && !(onMac() && e.ctrlKey)) {
        e.preventDefault(); input.current?.focus(); input.current?.select()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [query, onFilter])
  const groups: { id: SettingsSection; items: Hit[] }[] = searching ? searchRows(query, index, settingsSections, id => sections[id].label(), id => sectionNames[id]) : settingsSections.map(id => ({ id, items: [] }))
  const pick = (hit: Hit, byKey: boolean) => {
    flushSync(() => go(hit.detail ? settingsDetailRoute(hit.section, hit.detail) : settingsRoute(hit.section)))
    if (hit.target.isConnected) reveal(hit.target, byKey)
  }
  const shortcut = focus === 'general/keyboard-shortcuts'
  return <nav className="settings-nav" aria-label={t('Settings')}>
    <h1 className="settings-nav-title" data-testid="settings-heading">{t('Settings')}</h1>
    <div className="workspace-search settings-filter">
      <Search size={15} aria-hidden="true" />
      <input ref={input} data-dialog-focus type="text" data-testid="settings-filter" aria-label={t('Search settings')} aria-controls="settings-nav-results" aria-keyshortcuts={onMac() ? 'Meta+F' : 'Control+F'} placeholder={t('Search settings')} title={keys('⌘F')}
        autoComplete="off" spellCheck={false} value={query} onChange={e => { setQuery(e.target.value); onFilter(!!e.target.value.trim()) }}
        onKeyDown={e => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || !groups.length || !searching) return
          e.preventDefault()
          const first = groups[0]
          if (first.items.length && plain(sections[first.id].label()) !== term) pick(first.items[0], true)
          else go(settingsRoute(first.id))
        }} />
      {query && <ActionTooltip><button className="ghost-btn settings-filter-clear" aria-label={t('Clear')} onClick={clear}><X size={13} aria-hidden="true" /></button></ActionTooltip>}
    </div>
    <div id="settings-nav-results" className="settings-nav-list">
      {/* what was found stands in the order of how well it fits, and Enter takes the first */}
      {(searching ? [{ label: undefined, shown: groups }] : settingsGroups.map(group => ({ label: group.label(), shown: groups.filter(({ id }) => group.sections.includes(id)) }))).map(({ label: heading, shown }) => {
        return shown.length > 0 && <section key={heading ?? 'found'}>
          {heading && <h2 className="settings-nav-group">{heading}</h2>}
          {shown.map(({ id, items }) => {
            const { icon: Icon, label } = sections[id]
            return <Fragment key={id}>
              <button className="workspace-nav" data-testid={`settings-nav-${id}`} aria-label={label()} aria-current={id === section && (!shortcut || searching) ? 'page' : undefined} onClick={() => go(settingsRoute(id))}>
                <Icon size={16} aria-hidden="true" />
                <span onMouseEnter={titleOnOverflow}>{label()}</span>
              </button>
              {items.map((item, i) => <button className="settings-nav-result" key={item.label + i} aria-label={item.label} onClick={e => pick(item, e.detail === 0)}>{item.label}</button>)}
            </Fragment>
          })}
        </section>
      })}
      {!searching && <div className="settings-quick-links">
        <button className="workspace-nav" aria-current={shortcut ? 'page' : undefined} onClick={() => go(settingsDetailRoute('general', 'keyboard-shortcuts'))}>
          <Keyboard size={16} /><span>{t('Keyboard shortcuts')}</span>
        </button>
      </div>}
      {groups.length === 0 && <p className="settings-nav-empty" role="status">{t('No settings match')}</p>}
    </div>
  </nav>
}
