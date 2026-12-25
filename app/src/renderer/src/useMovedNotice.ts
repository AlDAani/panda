import { useEffect } from 'react'
import { say } from '../../shared/say'
import { toasts } from './components/TrashToast'
import { useVisibility } from './useVisibility'

/**
 * Said once to people who come from 1.0.0: hiding used to take the icons away during calls, and now they stay. Whoever shares a screen has to hear it from Panda first.
 * onPage: Visibility is open. It says the same itself, and the notice would lie over its last row.
 */
export function useMovedNotice(shown: boolean, onPage: boolean) {
  const moved = !!useVisibility().state?.moved && shown
  useEffect(() => {
    if (!moved) return
    if (onPage) { void window.panda.visibilityTold(); return }
    // a call that begins takes the notice away unread, and it comes back after it
    let unread = false
    toasts.add({ id: 'panda-moved', type: 'info', timeout: 0, title: say('Panda’s icons now stay during calls', 'Значки Panda теперь остаются и во время звонка'),
      description: say('The window and meeting titles still hide. To hide the icons too, choose Full stealth.', 'Окно и названия встреч по-прежнему скрываются. Чтобы скрыть и значки, выберите полную невидимость.'),
      data: { testId: 'visibility-moved', actionTestId: 'visibility-moved-open' },
      actionProps: { children: say('Open Visibility', 'Открыть «Видимость»'), onClick: () => { toasts.close('panda-moved'); window.panda.nav.go('/settings/visibility') } },
      // written when it is closed, so that a crash repeats the notice and does not lose it
      onClose: () => { if (!unread) void window.panda.visibilityTold() },
    })
    return () => { unread = true; toasts.close('panda-moved') }
  }, [moved, onPage])
}
