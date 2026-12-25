import { ChevronRightIcon, HistoryIcon } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { chatName, type SavedSessionInfo } from '../../shared/chats'
import { useMessages } from '../lib/messages'
import { sessionState, stateDescription, type SessionState } from '../lib/session-state'
import { cn } from '../lib/utils'
import {
  closedSessionsOf,
  currentSessionId,
  foldedSessions,
  isSessionRunning,
  placeBranch,
  shownSessionName,
  useAppStore,
  type AppState,
  type UiSession,
} from '../store/app-store'
import { layoutTabs, tabTarget } from '../store/pane-layout'
import { inTabOrder, tabKey } from '../store/session-order'
import { listedSessions } from '../store/worktree-rows'
import { PLACE_ROW, PlaceTitle, TWO_LINES } from './project-item'
import { AgentIcon } from './provider-icon'
import { menuSession, renameSession, SavedSessionMenu, SessionMenu } from './session-menus'
import {
  ArchiveButtonRoom,
  LIGHT_UNDER_CLOSE,
  SessionArchiveButton,
  SessionCloseButton,
} from './session-row-actions'
import { StateLight } from './state-light'
import { TimeAgo } from './time-ago'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import { SidebarMenuButton, SidebarMenuItem } from './ui/sidebar'

/*
 * A place is where sessions run in a project: its own folder, whose row is
 * the project's, or one of its worktrees. Below the project's row, each open
 * session of a place has a row of its own, with the place's branch under its
 * name: one in the project's own folder a `SessionItem`, one in a worktree a
 * `WorktreeItem`, which leads to what can be done with the worktree too. The
 * closed ones are behind one row after them all (see `ClosedSessions`).
 */

/**
 * What slides open and closed below the row of a project's closed sessions
 * as the sidebar itself slides, or shows and hides at once when the system
 * reduces motion, its rows as far apart as those above.
 * What reaches more than 2px past it is cut off, so that the focus ring of a
 * row, 2px wide, shows whole, also at its top and bottom. (Chromium keeps
 * such a margin only when the sides are cut off too.)
 */
const SLIDING_ROWS =
  'flex h-(--collapsible-panel-height) min-w-0 flex-col gap-2 overflow-clip transition-[height] duration-200 ease-linear [overflow-clip-margin:2px] data-ending-style:h-0 data-starting-style:h-0 motion-reduce:duration-0 [&>:first-child]:mt-2'

/** How far in a row below a project's starts, whose icon lines up with the project's name. */
export const INSET = 'pl-[22px]'

/**
 * A chevron that points at what follows it while what it expands is
 * collapsed, and down while it is expanded, turning as the rows below slide.
 * Its box turns rather than the icon itself, which Chromium would turn
 * without the GPU.
 */
function Chevron({ expanded, className }: { expanded: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'flex shrink-0 transition-[rotate] duration-200 ease-linear motion-reduce:duration-0',
        expanded && 'rotate-90',
      )}
      aria-hidden
    >
      <ChevronRightIcon className={className} />
    </span>
  )
}

/** The open sessions of a place, in the order of their tabs. */
function openSessionsOf(
  sessions: readonly UiSession[],
  layouts: AppState['layouts'],
  projectRoot: string,
  path: string | null,
): UiSession[] {
  const here = sessions.filter(
    (session) => session.projectRoot === projectRoot && session.worktreePath === path,
  )
  const layout = layouts[path ?? projectRoot]
  const keys =
    layout === undefined
      ? []
      : layoutTabs(layout).flatMap((tab) => {
          const target = tabTarget(tab)
          return target.kind === 'session' ? [target.key] : []
        })
  return inTabOrder(here, tabKey, keys)
}

/** A place's sessions, as the rows of the sidebar show them. */
interface Place {
  /** Its open sessions, in the order of their tabs. */
  sessions: UiSession[]
  /** Its saved sessions that are not open, the one opened last first. */
  closed: SavedSessionInfo[]
}

/** A place's sessions (see `Place`), those of a worktree being deleted as they were (see `listedSessions`). */
export function usePlace(projectRoot: string, path: string | null): Place {
  const sessions = useAppStore(
    useShallow((state) =>
      openSessionsOf(listedSessions(state).sessions, state.layouts, projectRoot, path),
    ),
  )
  const closed = useAppStore(
    useShallow((state) => closedSessionsOf(listedSessions(state), projectRoot, path)),
  )
  return { sessions, closed }
}

/**
 * Where the light of a row goes: left of the box of the icon it is put in,
 * 3px from it, centered on it, as a mail's unread dot, a little smaller than
 * a light elsewhere; so that the mark of the provider an agent runs on keeps
 * the icon's bottom right corner.
 */
export const LIGHT_LEFT =
  'absolute top-1/2 right-[calc(100%+3px)] grid -translate-y-1/2 place-items-center'

/** A light left of an icon's box (see `LIGHT_LEFT`), which `relative` places. */
export function LeftLight({ state, testId }: { state: SessionState; testId: string }) {
  return (
    <span className={LIGHT_LEFT}>
      <StateLight state={state} className="scale-[0.8]" testId={testId} />
    </span>
  )
}

/**
 * The row of an open session in a project's own folder: the light of its
 * state, as its tab shows it, then the agent's icon (see `LIGHT_LEFT`), the
 * session's name, and under it the branch checked out in the folder; at the
 * row's right end, how long its agent has been where it is (see
 * `UiSession.stateSince`), which a Terminal session, whose light changes with
 * every command, does not show. While the pointer is on the row, that gives
 * way to its close button, which closes the session as its tab's does, and
 * for a saved session, the archive button shows left of it. Cut off, the name
 * scrolls while the pointer is on the row (see `ScrollingText`). A click
 * shows the session, and a double click renames it; its context menu is the
 * one of its tab.
 */
export function SessionItem({ session, branch }: { session: UiSession; branch: string | null }) {
  const current = useAppStore((state) => currentSessionId(state) === session.id)
  const selectSession = useAppStore((state) => state.selectSession)
  const name = useAppStore((state) => shownSessionName(state, session))
  const state = sessionState(session)
  const savedId = session.savedSessionId
  const twoLines = branch !== null

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<SidebarMenuItem />}
        data-scroll-scope=""
        data-testid="session-item"
        data-session-id={session.id}
        data-tool={session.toolId}
        data-state={state}
        data-running={isSessionRunning(session)}
        data-current={current}
      >
        <SidebarMenuButton
          render={<button type="button" />}
          isActive={current}
          className={cn(PLACE_ROW, INSET, twoLines && TWO_LINES)}
          onClick={() => selectSession(session.id)}
          onDoubleClick={() => renameSession(menuSession(session))}
          data-testid="session-item-button"
        >
          <span
            className={cn(
              'relative flex size-4 shrink-0 items-center justify-center',
              twoLines && 'mt-0.5',
            )}
          >
            <AgentIcon
              toolId={session.toolId}
              providerId={session.providerId}
              className="size-3.5"
            />
            <LeftLight state={state} testId="session-light" />
          </span>
          <PlaceTitle name={name} branch={branch} scrolling testId="session-item" />
          {savedId !== null && <ArchiveButtonRoom open />}
          {session.toolId !== 'shell' && session.stateSince !== null ? (
            <TimeAgo
              at={session.stateSince}
              className={cn('leading-5', LIGHT_UNDER_CLOSE)}
              testId="session-time"
            />
          ) : (
            // The close button's room.
            <span className="size-3 shrink-0" aria-hidden />
          )}
          <span className="sr-only">{stateDescription(state, session.exit)}</span>
        </SidebarMenuButton>
        {/* Their icons as small as the row's. */}
        {savedId !== null && (
          <SessionArchiveButton
            id={savedId}
            name={name}
            open
            className="[&>svg]:size-3.5"
            testId="session-item-archive"
          />
        )}
        <SessionCloseButton
          session={session}
          name={name}
          className="[&>svg]:size-3.5"
          testId="session-item-close"
        />
      </ContextMenuTrigger>
      {savedId === null ? (
        <SessionMenu session={session} testId="session-context" />
      ) : (
        <SavedSessionMenu savedId={savedId} testId="session-context" />
      )}
    </ContextMenu>
  )
}

/**
 * The class of what stays grey on a closed session's row, on the row that
 * lists them, and on that of a worktree being deleted, also while the
 * pointer is on it.
 */
export const GREY =
  'text-muted-foreground hover:text-muted-foreground active:text-muted-foreground data-active:text-muted-foreground'

/**
 * A closed session's row among those of its project, grey: the agent's icon,
 * faded, the session's name, under it the branch of the folder it ran in, and
 * at its right end how long ago it was last opened. A click opens it again,
 * where it continues its conversation, and its row joins those of the open
 * sessions. While the pointer is on the row, its archive button shows in the
 * place of the time. Its context menu is the one of its tab.
 */
function ClosedSessionItem({ saved }: { saved: SavedSessionInfo }) {
  const openSavedSession = useAppStore((state) => state.openSavedSession)
  const branch = useAppStore((state) => placeBranch(state, saved.projectRoot, saved.worktreePath))
  const name = chatName(saved)
  const twoLines = branch !== null
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<SidebarMenuItem />}
        data-scroll-scope=""
        data-testid="closed-session-item"
        data-saved-id={saved.id}
        data-tool={saved.toolId}
      >
        <SidebarMenuButton
          render={<button type="button" />}
          className={cn(PLACE_ROW, GREY, INSET, twoLines && TWO_LINES)}
          onClick={() => openSavedSession(saved.id)}
          data-testid="closed-session-item-button"
        >
          <span
            className={cn('flex size-4 shrink-0 items-center justify-center', twoLines && 'mt-0.5')}
          >
            <AgentIcon
              toolId={saved.toolId}
              providerId={saved.providerId}
              className="size-3.5 opacity-50"
            />
          </span>
          <PlaceTitle name={name} branch={branch} scrolling testId="closed-session-item" />
          <TimeAgo
            at={saved.lastOpenedAt}
            className={cn('leading-5', LIGHT_UNDER_CLOSE)}
            testId="closed-session-time"
          />
        </SidebarMenuButton>
        {/* Grey as the row, but while the pointer is on it. */}
        <SessionArchiveButton
          id={saved.id}
          name={name}
          open={false}
          className="text-muted-foreground peer-hover/menu-button:text-muted-foreground hover:text-sidebar-accent-foreground [&>svg]:size-3.5"
          testId="closed-session-item-archive"
        />
      </ContextMenuTrigger>
      <SavedSessionMenu savedId={saved.id} testId="closed-session-context" />
    </ContextMenu>
  )
}

/**
 * The last row of a project while it has closed sessions that no row above
 * shows (see `foldedSessions`), grey: how many there are, which a click lists
 * below it, the one opened last first, or hides again.
 */
export function ClosedSessions({ projectRoot }: { projectRoot: string }) {
  const t = useMessages()
  const closed = useAppStore(useShallow((state) => foldedSessions(state, projectRoot)))
  const shown = useAppStore((state) => state.shownClosedSessions.has(projectRoot))
  const setShown = useAppStore((state) => state.setClosedSessionsShown)
  if (closed.length === 0) return null
  return (
    <Collapsible
      render={<li />}
      open={shown}
      onOpenChange={(open) => setShown(projectRoot, open)}
      data-testid="closed-sessions"
    >
      <CollapsibleTrigger
        render={
          <SidebarMenuButton
            className={cn('cursor-default text-xs', GREY, INSET)}
            data-testid="closed-sessions-button"
          />
        }
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          <HistoryIcon className="size-3.5" />
        </span>
        <span className="tabular-nums" data-testid="closed-sessions-count">
          {t.sessions.closed(closed.length)}
        </span>
        <Chevron expanded={shown} className="size-3.5" />
      </CollapsibleTrigger>
      <CollapsibleContent render={<ul />} className={SLIDING_ROWS}>
        {closed.map((saved) => (
          <ClosedSessionItem key={saved.id} saved={saved} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}
