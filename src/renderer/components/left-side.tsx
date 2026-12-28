import { SidebarRightIcon } from '@hugeicons/core-free-icons'
import type { PanelFolder } from '../../shared/files'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import {
  leftSession,
  pageTab,
  shownSessionName,
  useAppStore,
  worktreeNameOf,
  type UiSession,
} from '../store/app-store'
import { tabStrip } from '../store/session-order'
import { Icon } from './icon'
import { CARD_CLASS, CARD_HEADER_CLASS } from './main-card'
import { NavigationButton } from './navigation-button'
import { StartPage } from './new-tab-page'
import { AgentIcon } from './provider-icon'
import { ScrollingText } from './scrolling-text'
import { SessionBody } from './session-body'
import { menuSession, renameSession, SessionTitleMenu } from './session-menus'
import { Button } from './ui/button'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'

/**
 * The button that closes the main area's right side, with its file tree, and
 * shows it again as it was. Pressing it leaves the keyboard focus where it is.
 */
export function RightSideToggle({ shown }: { shown: boolean }) {
  const t = useMessages()
  const toggleRightSide = useAppStore((state) => state.toggleRightSide)
  return (
    <NavigationButton label={t.window.toggleRightPanel}>
      <Button
        variant={shown ? 'secondary' : 'ghost'}
        size="icon-sm"
        onClick={toggleRightSide}
        aria-label={t.window.toggleRightPanel}
        aria-expanded={shown}
        data-testid="toggle-right-side"
      >
        <Icon icon={SidebarRightIcon} />
      </Button>
    </NavigationButton>
  )
}

/**
 * The title of the session on the left: its agent's icon and its name, that
 * of its row in the sidebar, which scrolls, cut off, while the pointer is on
 * it (see `ScrollingText`). A double click renames the session, unless it goes
 * by its worktree's name (see `worktreeNameOf`).
 */
function SessionTitle({ session }: { session: UiSession }) {
  const name = useAppStore((state) => shownSessionName(state, session))
  const renames = useAppStore((state) => worktreeNameOf(state, session) === null)
  const focusLeft = useAppStore((state) => state.focusLeft)
  return (
    <ContextMenu>
      <ContextMenuTrigger
        className="flex min-w-0 items-center gap-2 [app-region:no-drag]"
        data-scroll-scope=""
        onMouseDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          focusLeft()
        }}
        onDoubleClick={() => {
          if (renames) renameSession(menuSession(session))
        }}
        data-testid="session-title"
      >
        <AgentIcon
          toolId={session.toolId}
          providerId={session.providerId}
          className="size-4 shrink-0"
        />
        <ScrollingText className="font-medium" data-user-text="" data-testid="session-title-name">
          {name}
        </ScrollingText>
      </ContextMenuTrigger>
      <SessionTitleMenu session={session} renames={renames} />
    </ContextMenu>
  )
}

/**
 * The left side of the main area for a folder: a card with the session of an
 * agent there, under its title, or while there is none, or the user asked for
 * another, the page that one is started from (see `StartPage`). Pressing
 * anywhere in it, or the keyboard focus going into it, has the user be there;
 * while they are on the right beside it, its title is paler.
 */
export function LeftSide({ folder, beside }: { folder: PanelFolder; beside: boolean }) {
  const t = useMessages()
  const session = useAppStore((state) => leftSession(state, tabStrip(folder)))
  const here = useAppStore((state) => pageTab(state, state.currentPage) === null)
  const focusLeft = useAppStore((state) => state.focusLeft)
  return (
    <section
      className={cn(CARD_CLASS, 'flex flex-1 flex-col')}
      data-card=""
      data-left-side=""
      data-testid="left-side"
      data-focused={here}
    >
      <header className={cn(CARD_HEADER_CLASS, 'gap-2 px-4 text-sm [app-region:drag]')}>
        <div className={cn('flex min-w-0 flex-1', beside && !here && 'opacity-70')}>
          {session === null ? (
            <span className="min-w-0 truncate font-medium" data-testid="start-title">
              {t.common.newSession}
            </span>
          ) : (
            <SessionTitle key={session.id} session={session} />
          )}
        </div>
        <div className="flex [app-region:no-drag]">
          <RightSideToggle shown={beside} />
        </div>
      </header>
      <div
        className="flex min-h-0 flex-1 flex-col"
        onPointerDownCapture={(event) => {
          if (!here && event.button === 0) focusLeft()
        }}
        onFocus={(event) => {
          // Not in a menu or dialog of what it shows, which is elsewhere in the page.
          if (!here && event.currentTarget.contains(event.target)) focusLeft(false)
        }}
      >
        {session === null ? (
          <StartPage key={tabStrip(folder)} folder={folder} focused={here} />
        ) : (
          <SessionBody session={session} focused={here} />
        )}
      </div>
    </section>
  )
}
