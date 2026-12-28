import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { useMessages } from '../lib/messages'
import { focusAfterOverlay, layoutIn, useAppStore } from '../store/app-store'
import { tabsInRange, type PaneTab, type TabRange } from '../store/pane-layout'
import { Icon } from './icon'
import { ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from './ui/context-menu'

/** The tab a menu is of. */
interface MenuTab {
  strip: string
  tab: PaneTab
  /** Whether it closes, as all but some new tabs do (see `newTabCloses`). */
  closes?: boolean
  /** The prefix of the items' test ids. */
  testId: string
}

/**
 * What the menu of every tab has to close tabs: Close Tab, which closes the
 * tab as its close button does, and the same for the other tabs of its pane,
 * for those right of it, and for all of them. What closes none is dimmed.
 */
function CloseTabItems({ strip, tab, closes = true, testId }: MenuTab) {
  const t = useMessages()
  const closeTab = useAppStore((state) => state.closeTab)
  const closeTabRange = useAppStore((state) => state.closeTabRange)
  // As the menu opened, so that none is dimmed for the tabs it closed while
  // the menu fades out.
  const [can] = useState(() => {
    const layout = layoutIn(useAppStore.getState(), strip)
    const has = (range: TabRange) => layout !== null && tabsInRange(layout, tab, range).length > 0
    return { closeTab: closes, closeOthers: has('others'), closeToTheRight: has('right') }
  })
  return (
    <>
      <ContextMenuItem
        disabled={!can.closeTab}
        onClick={() => closeTab(strip, tab)}
        data-testid={`${testId}-close`}
      >
        <Icon icon={Cancel01Icon} />
        {t.menu.closeTab}
      </ContextMenuItem>
      <ContextMenuItem
        inset
        disabled={!can.closeOthers}
        onClick={() => closeTabRange(strip, tab, 'others')}
        data-testid={`${testId}-close-others`}
      >
        {t.tabs.closeOthers}
      </ContextMenuItem>
      <ContextMenuItem
        inset
        disabled={!can.closeToTheRight}
        onClick={() => closeTabRange(strip, tab, 'right')}
        data-testid={`${testId}-close-right`}
      >
        {t.tabs.closeToTheRight}
      </ContextMenuItem>
      <ContextMenuItem
        inset
        disabled={!can.closeTab}
        onClick={() => closeTabRange(strip, tab, 'all')}
        data-testid={`${testId}-close-all`}
      >
        {t.tabs.closeAll}
      </ContextMenuItem>
    </>
  )
}

/**
 * The context menu of a tab of a pane: `children`, which are of its kind of
 * tab alone, if there are any, and what closes tabs (see `CloseTabItems`).
 */
export function TabMenu({
  finalFocus = focusAfterOverlay,
  children,
  ...tab
}: MenuTab &
  Pick<ComponentProps<typeof ContextMenuContent>, 'finalFocus'> & { children?: ReactNode }) {
  return (
    <ContextMenuContent
      // It lies partly over the window's top row, which drags the window, and
      // takes the pointer there too.
      className="w-auto min-w-36 [app-region:no-drag]"
      finalFocus={finalFocus}
      // Its pane, which hears of the presses in it, takes them for ones on the
      // tab: like the tab's close button, it does not focus the pane.
      data-pane-tab=""
    >
      {children && (
        <>
          {children}
          <ContextMenuSeparator />
        </>
      )}
      <CloseTabItems {...tab} />
    </ContextMenuContent>
  )
}
