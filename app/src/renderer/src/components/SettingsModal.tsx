import { ActionTooltip } from './ActionTooltip'
import { useState } from 'react'
import { t } from '../../../shared/i18n'
import { Settings } from '../screens/Settings'
import { Modal, ModalClose } from './Modal'
import { SettingsSidebar } from './SettingsSidebar'
import { X } from './Icons'

export function SettingsModal({ focus, asked, find, revision, go, checkUpdates, onClosing, onClose }: {
  focus: string; asked: number; /** what to look for in it, handed over from another search */ find?: { text: string }; revision: number; go(route: string): void; checkUpdates(): void; onClosing?(): void; onClose(): void
}) {
  const [indexing, setIndexing] = useState(false)
  return <Modal title={t('Settings')} testId="settings-dialog" className="settings-modal" onClosing={onClosing} onCancel={onClose}>
    <SettingsSidebar focus={focus} go={go} find={find} onFilter={setIndexing} />
    <Settings focus={focus} asked={asked} revision={revision} indexing={indexing} checkUpdates={checkUpdates} />
    <ActionTooltip><ModalClose className="ghost-btn settings-close" data-testid="settings-close" aria-label={t('Close')}><X size={18} aria-hidden="true" /></ModalClose></ActionTooltip>
  </Modal>
}
