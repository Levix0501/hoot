import { useShallow } from 'zustand/react/shallow'
import { chatName, type SavedSessionInfo } from '../../shared/chats'
import { sessionState, stateDescription, type SessionState } from '../lib/session-state'
import { cn } from '../lib/utils'
import {
  closedSessionRows,
  closedSessionsOf,
  currentSessionId,
  isSessionRunning,
  placeBranch,
  shownSessionName,
  useAppStore,
  type UiSession,
} from '../store/app-store'
import { asMade, listedSessions } from '../store/worktree-rows'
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
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import { SidebarMenuButton, SidebarMenuItem } from './ui/sidebar'

/*
 * A place is where sessions run in a project: its own folder, whose row is
 * the project's, or one of its worktrees. Below the project's row, each open
 * session of a place has a row of its own, with the place's branch under its
 * name: one in the project's own folder a `SessionItem`, one in a worktree a
 * `WorktreeItem`, which leads to what can be done with the worktree too. The
 * closed ones follow them as rows of their own, grey, the one opened last
 * first (see `ClosedSessions`).
 */

/** How far in a row below a project's starts, whose icon lines up with the project's name. */
export const INSET = 'pl-[22px]'

/** A place's sessions, as the rows of the sidebar show them. */
interface Place {
  /** Its open sessions, in the order they were made (see `asMade`). */
  sessions: UiSession[]
  /** Its saved sessions that are not open, the one opened last first. */
  closed: SavedSessionInfo[]
}

/** A place's sessions (see `Place`), those of a worktree being deleted as they were (see `listedSessions`). */
export function usePlace(projectRoot: string, path: string | null): Place {
  const sessions = useAppStore(
    useShallow((state) => {
      const listed = listedSessions(state)
      return asMade(
        listed.sessions.filter(
          (session) => session.projectRoot === projectRoot && session.worktreePath === path,
        ),
        listed.savedSessions,
      )
    }),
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
 * state, then the agent's icon (see `LIGHT_LEFT`), the session's name, and
 * under it the branch checked out in the folder; at the row's right end, how
 * long its agent has been where it is (see `UiSession.stateSince`), which a
 * Terminal session, whose light changes with every command, does not show.
 * While the pointer is on the row, that gives way to its close button, which
 * closes the session, its agent with it, and for a saved session, the archive
 * button shows left of it. Cut off, the name scrolls while the pointer is on
 * the row (see `ScrollingText`). A click shows the session, in a tab of its
 * own, and a double click renames it.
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
 * place of the time.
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
 * The rows of a project's closed sessions that no row above shows (see
 * `closedSessionRows`), grey, the one opened last first: a click opens one
 * again, where it continues its conversation, and its row joins those of
 * the open sessions.
 */
export function ClosedSessions({ projectRoot }: { projectRoot: string }) {
  const closed = useAppStore(useShallow((state) => closedSessionRows(state, projectRoot)))
  if (closed.length === 0) return null
  return (
    <>
      {closed.map((saved) => (
        <ClosedSessionItem key={saved.id} saved={saved} />
      ))}
    </>
  )
}
