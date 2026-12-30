import {
  ArrowDown01Icon,
  CollapseIcon,
  ExpandIcon,
  LayoutAlignRightIcon,
  SidebarRightIcon,
} from '@hugeicons/core-free-icons'
import { useState, type ReactNode } from 'react'
import type { PanelFolder } from '../../shared/files'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import {
  leftSession,
  pageTab,
  shownSessionName,
  useAppStore,
  type UiSession,
} from '../store/app-store'
import { Icon } from './icon'
import { FRAME_BUTTON_CLASS, NavigationButton } from './navigation-button'
import { ScrollingText } from './scrolling-text'
import { SessionTitleMenu } from './session-menus'
import { ToolIcon } from './tool-icon'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuTrigger } from './ui/dropdown-menu'
import { useMainRow, useShownRow } from './use-main-row'
import { LEFT_SIDE_CARD, ROW_END_ANCHOR, titlePlace } from './window-row'

/**
 * The title of the session on the main area's left side: its agent's icon and
 * its name, that of its row in the sidebar, which scrolls, cut off, while the
 * pointer is on it (see `ScrollingText`). A click opens the session's menu, a
 * right click too.
 */
function SessionTitle({ session }: { session: UiSession }) {
  const name = useAppStore((state) => shownSessionName(state, session))
  const focusLeft = useAppStore((state) => state.focusLeft)
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className={cn(
              FRAME_BUTTON_CLASS,
              'h-7 max-w-full min-w-0 shrink gap-1.5 px-2 text-[0.8125rem] text-accent-foreground aria-expanded:text-accent-foreground [app-region:no-drag]',
            )}
          />
        }
        data-scroll-scope=""
        // The keyboard focus goes back into the session as the menu closes.
        onMouseDown={() => focusLeft(false)}
        onContextMenu={(event) => {
          event.preventDefault()
          setOpen(true)
        }}
        data-testid="session-title"
      >
        <ToolIcon toolId={session.toolId} className="size-4" />
        <ScrollingText className="font-medium" data-user-text="" data-testid="session-title-name">
          {name}
        </ScrollingText>
        <Icon icon={ArrowDown01Icon} className="size-3.5! text-muted-foreground" />
      </DropdownMenuTrigger>
      <SessionTitleMenu session={session} />
    </DropdownMenu>
  )
}

/**
 * The button that hides the main area's right side, its tabs and its file
 * tree, and shows it again as it was, at the end of the window's top row.
 * Pressing it leaves the keyboard focus where it is.
 */
function TabsToggle({ shown }: { shown: boolean }) {
  const t = useMessages()
  const toggleRightSide = useAppStore((state) => state.toggleRightSide)
  const label = shown ? t.window.hideTabs : t.window.showTabs
  return (
    <NavigationButton label={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        className={cn(FRAME_BUTTON_CLASS, '[app-region:no-drag]')}
        onClick={toggleRightSide}
        aria-label={label}
        data-testid="toggle-tabs"
      >
        <Icon icon={shown ? SidebarRightIcon : LayoutAlignRightIcon} />
      </Button>
    </NavigationButton>
  )
}

/**
 * The button that puts the main area's right side in full view, where it has
 * the left one's room too, and ends that again: it has its name on it then,
 * as it is the way back. Pressing it leaves the keyboard focus where it is.
 */
function FullViewToggle({ full }: { full: boolean }) {
  const t = useMessages()
  const setFullView = useAppStore((state) => state.setFullView)
  const label = full ? t.window.exitFullView : t.window.enterFullView
  return (
    <NavigationButton label={label} named={full}>
      <Button
        variant="ghost"
        size="icon-sm"
        className={cn(
          FRAME_BUTTON_CLASS,
          '[app-region:no-drag]',
          full && 'w-auto gap-1.5 px-2 text-[0.8125rem]',
        )}
        onClick={() => setFullView(!full)}
        aria-label={label}
        data-testid="toggle-full-view"
      >
        <Icon icon={full ? CollapseIcon : ExpandIcon} />
        {full && label}
      </Button>
    </NavigationButton>
  )
}

/**
 * The end of the window's top row, with `children`, the buttons there, and
 * the room of the window's own on Windows. It ends where the main area's cards
 * do, and tabs that slide out of the window go under it.
 */
function RowEnd({ children }: { children?: ReactNode }) {
  return (
    <div
      className="relative z-10 ms-auto flex h-full shrink-0 items-center gap-1.5 bg-sidebar pe-[calc(--spacing(3)+var(--window-controls-width))]"
      style={ROW_END_ANCHOR}
      data-window-row-end=""
    >
      {children}
    </div>
  )
}

/** What the header shows for the row of a folder. */
function RowHeader({ strip, folder }: { strip: string; folder: PanelFolder }) {
  const t = useMessages()
  const { shown } = useShownRow({ strip, folder })
  const session = useAppStore((state) => leftSession(state, strip))
  const here = useAppStore((state) => pageTab(state, state.currentPage) === null)
  return (
    <>
      {shown.left && (
        <div
          className={cn(
            'fixed top-0 flex h-[40px] items-center ps-1.5',
            shown.right && !here && 'opacity-70',
          )}
          style={titlePlace(LEFT_SIDE_CARD)}
        >
          {session === null ? (
            <span
              className="truncate px-[9px] text-[0.8125rem] font-medium"
              data-testid="start-title"
            >
              {t.common.newSession}
            </span>
          ) : (
            <SessionTitle key={session.id} session={session} />
          )}
        </div>
      )}
      <RowEnd>
        {shown.right && (shown.left || shown.full) && <FullViewToggle full={shown.full} />}
        {!shown.full && <TabsToggle shown={shown.right} />}
      </RowEnd>
    </>
  )
}

/**
 * The main area's part of the window's top row: above its left side, the
 * title of the session there, in line with what the session shows, paler
 * while the user is on the right beside it; and at the row's end, the buttons
 * that put the right side in full view and that show and hide it, of which
 * full view leaves the first alone. The tabs of the right side's upper panes
 * are between the two (see `PaneTabs`). A main area without a folder, as on a
 * project's own page, has neither title nor buttons.
 */
export function MainHeader() {
  const row = useMainRow()
  if (row === null || row.folder === null) return <RowEnd />
  return <RowHeader key={row.strip} strip={row.strip} folder={row.folder} />
}
