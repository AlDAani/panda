import { useEffect, useRef, useState } from 'react'
import { DirectionProvider } from '@base-ui/react/direction-provider'
import { Menu } from '@base-ui/react/menu'
import { Tooltip } from '@base-ui/react/tooltip'
import { Logo as CornerMark } from './Logo'
import { ActionTooltipPopup } from './ActionTooltipPopup'
import { ChevronUp, Eye, Keyboard, Restart, SidebarSettings as Settings, Trash2 } from './Icons'
import { dirOf, language, t } from '../../../shared/i18n'
import { keys } from '../keys'
import { modeLabel, modeNames } from '../../../shared/visibilityText'
import { say } from '../../../shared/say'
import { useUpdate } from '../updateState'
import { useVisibility } from '../useVisibility'
import { cornerRows, updateRow } from './cornerMenuModel'

export function CornerMenu({ visible, section, go, shortcuts, checkUpdates }: { visible: boolean; section: string; go(route: string): void; shortcuts(): void; checkUpdates(): void }) {
  const [open, setOpen] = useState(false)
  const [entering, setEntering] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const destination = useRef<Exclude<typeof cornerRows[number], 'divider'> | null>(null)
  const update = updateRow(useUpdate()), { state: seen } = useVisibility()
  // A native shortcut or a narrow resize can hide the trigger while its portalled menu is open.
  useEffect(() => { if (!visible) setOpen(false) }, [visible])
  const finishTransition = (isOpen: boolean) => {
    if (isOpen) { setEntering(false); return }
    const next = destination.current
    if (!next) return
    destination.current = null
    // Finish the menu's focus lifecycle before the destination can accept input.
    button.current?.focus({ preventScroll: true })
    if (next === 'shortcuts') shortcuts()
    else if (next === 'updates') checkUpdates()
    else if (next === 'visibility') go('/settings/visibility')
    else if (section !== '/' + next) go('/' + next)
  }
  // what is in the menu and nowhere else in the sidebar: the panda alone would look like a mark
  const name = say('Updates, visibility and more', 'Обновления, видимость и другое')
  const labels = {
    updates: update.label, visibility: say('Visibility', 'Видимость'), shortcuts: t('Keyboard shortcuts'), trash: t('Trash'), settings: t('Settings'),
  }
  const glyphs = { updates: Restart, visibility: Eye, shortcuts: Keyboard, trash: Trash2, settings: Settings }
  // Linux hides nothing, so there is no mode to name
  const mode = window.panda.os === 'linux' ? undefined : seen?.mode
  const details = { updates: undefined, visibility: mode && modeNames()[mode], shortcuts: keys('⌘/'), trash: keys('⌘3'), settings: keys('⌘,') }
  return <DirectionProvider direction={dirOf(language())}>
    <div className="workspace-corner">
      <Menu.Root modal={false} open={visible && open} highlightItemOnHover={!entering} onOpenChangeComplete={finishTransition} onOpenChange={next => {
        setOpen(next)
        setEntering(next)
        if (next) destination.current = null
      }}>
        <Tooltip.Root disabled={open}>
          <Menu.Trigger ref={button} data-testid="corner-menu-button" className="workspace-icon ghost-btn corner-trigger no-drag"
            aria-label={name} aria-description={update.notice}
            // Enter still held from the menu, which gave the focus back a moment ago, must not open it again under the dialog
            onKeyDown={event => { if (event.repeat && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.preventBaseUIHandler() } }}
            render={<Tooltip.Trigger />}>
            <span className="corner-face" aria-hidden="true"><CornerMark size={18} className="corner-brand" />
              {update.notice && <span className="corner-badge" data-testid="corner-notice-dot" />}</span>
            <ChevronUp size={12} className="corner-more" aria-hidden="true" />
          </Menu.Trigger>
          <ActionTooltipPopup label={name} align="start" />
        </Tooltip.Root>
        <Menu.Portal>
          <Menu.Positioner side="top" align="start" sideOffset={8} collisionPadding={8} positionMethod="fixed" className="corner-position">
            <Menu.Popup aria-label={t('Panda menu')} data-testid="corner-menu" className="menu-entry workspace-menu corner-menu"
              data-suppress-hover={entering || undefined} onPointerMove={event => {
                if (entering && (event.movementX || event.movementY)) setEntering(false)
              }}
              finalFocus={destination.current ? false : undefined}>
              {cornerRows.map(id => {
                if (id === 'divider') return <Menu.Separator key={id} className="workspace-menu-divider" />
                const Icon = glyphs[id], detail = details[id]
                return <Menu.Item key={id} label={labels[id]} aria-label={id === 'visibility' && mode ? modeLabel(mode) : labels[id]} data-testid={id === 'settings' ? 'settings-open' : 'corner-' + id}
                  aria-haspopup={id === 'trash' ? undefined : 'dialog'}
                  aria-current={section === '/' + id ? 'page' : undefined} onClick={() => { destination.current = id; setOpen(false) }}>
                  <Icon size={15} aria-hidden="true" /><span>{labels[id]}</span>{detail && <kbd>{detail}</kbd>}
                </Menu.Item>
              })}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {/* what people look for most stands here by its name, one click away */}
      <button type="button" data-testid="corner-settings" className="workspace-icon ghost-btn corner-settings no-drag" aria-haspopup="dialog" onClick={() => go('/settings')}>{t('Settings')}</button>
    </div>
  </DirectionProvider>
}
