import { ChevronRightIcon, HistoryIcon } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { chatName, type SavedSessionInfo } from '../../shared/chats'
import { useMessages } from '../lib/messages'
import {
  sessionsSummary,
  sessionState,
  stateDescription,
  type SessionsSummary,
  type SessionState,
} from '../lib/session-state'
import { cn } from '../lib/utils'
import {
  closedSessionsOf,
  currentSessionId,
  isSessionRunning,
  shownSessionName,
  useAppStore,
  type AppState,
  type UiSession,
} from '../store/app-store'
import { layoutTabs, tabTarget } from '../store/pane-layout'
import { inTabOrder, tabKey } from '../store/session-order'
import { listedSessions } from '../store/worktree-rows'
import { AgentIcon } from './provider-icon'
import { ScrollingText } from './scrolling-text'
import { SavedSessionMenu, SessionMenu } from './session-menus'
import {
  ArchiveButtonRoom,
  LIGHT_UNDER_CLOSE,
  ROW_WITH_CLOSE,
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
 * the project's, or one of its worktrees, with a row of its own below the
 * project's sessions. Below a place's row, each of its open sessions has a
 * row, then a row with the number of its closed ones lists them (see
 * `PlaceSessions`); but a worktree with one session, open or closed, has
 * no rows below its own, which is the session's too (see `WorktreeItem`).
 */

/**
 * What slides open and closed below a row or a group's title, as the sidebar
 * itself slides, or shows and hides at once when the system reduces motion.
 * What reaches more than 2px past it is cut off, so that the focus ring of a
 * row, 2px wide, shows whole, also at its top and bottom. (Chromium keeps
 * such a margin only when the sides are cut off too.)
 */
export const SLIDING =
  'h-(--collapsible-panel-height) min-w-0 overflow-clip transition-[height] duration-200 ease-linear [overflow-clip-margin:2px] data-ending-style:h-0 data-starting-style:h-0 motion-reduce:duration-0'

/**
 * The rows below a row, which slide open and closed. Like the projects'
 * rows, they are 1px apart, and 1px below that row.
 */
export const SLIDING_ROWS = `${SLIDING} flex flex-col gap-px [&>:first-child]:mt-px`

/**
 * How far in a row below a project's starts, by its depth: 1 for the rows of
 * the sessions in the project's own folder and those of its worktrees, where
 * a worktree's chevron is, and 2 for the rows of a worktree's sessions,
 * whose icons line up with the worktree's name.
 */
export const INSET = { 1: 'pl-[22px]', 2: 'pl-[44px]' } as const

/** The depth of a row below a project's (see `INSET`). */
export type Depth = keyof typeof INSET

/**
 * A chevron that points at what follows it while what it expands is
 * collapsed, and down while it is expanded, turning as the rows below slide.
 * Its box turns rather than the icon itself, which Chromium would turn
 * without the GPU.
 */
export function Chevron({ expanded, className }: { expanded: boolean; className?: string }) {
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

/** The open sessions of a place, but chats opened beside them, in the order of their tabs. */
function openSessionsOf(
  sessions: readonly UiSession[],
  layouts: AppState['layouts'],
  projectRoot: string,
  path: string | null,
): UiSession[] {
  const here = sessions.filter(
    (session) =>
      session.chatId === null &&
      session.projectRoot === projectRoot &&
      session.worktreePath === path,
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
export interface Place {
  /** Its open sessions, in the order of their tabs. */
  sessions: UiSession[]
  /** Its saved sessions that are not open, the one opened last first. */
  closed: SavedSessionInfo[]
  /** The light of its open sessions; `null` without them. */
  summary: SessionsSummary | null
  /** Whether the session shown is one of its own. */
  current: boolean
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
  const shown = useAppStore(currentSessionId)
  return {
    sessions,
    closed,
    summary: sessionsSummary(sessions.map((session) => sessionState(session))),
    current: sessions.some((session) => session.id === shown),
  }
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
 * An open session's row below its place's: the light of its state, as its
 * tab shows it, then the agent's icon (see `LIGHT_LEFT`) and the session's
 * name, both a little smaller than a place's; at the row's right end, how
 * long its agent has been where it is (see `UiSession.stateSince`), which a
 * Terminal session, whose light changes with every command, does not show.
 * While the pointer is on the row, that gives way to its close button,
 * which closes the session as its tab's does, and for a saved session, the
 * archive button shows left of it. Cut off, the name scrolls while the
 * pointer is on the row (see `ScrollingText`). A click shows the session,
 * and a double click renames it; its context menu is the one of its tab.
 */
function SessionItem({ session, depth }: { session: UiSession; depth: Depth }) {
  const current = useAppStore((state) => currentSessionId(state) === session.id)
  const selectSession = useAppStore((state) => state.selectSession)
  const startRenaming = useAppStore((state) => state.startRenaming)
  const startRenamingSaved = useAppStore((state) => state.startRenamingSavedSession)
  const name = useAppStore((state) => shownSessionName(state, session))
  const state = sessionState(session)
  const savedId = session.savedSessionId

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
          className={cn('cursor-default text-[13px]', INSET[depth], ROW_WITH_CLOSE)}
          onClick={() => selectSession(session.id)}
          onDoubleClick={() =>
            savedId === null ? startRenaming(session.id) : startRenamingSaved(savedId)
          }
          data-testid="session-item-button"
        >
          <span className="relative flex size-4 shrink-0 items-center justify-center">
            <AgentIcon
              toolId={session.toolId}
              providerId={session.providerId}
              className="size-3.5"
            />
            <LeftLight state={state} testId="session-light" />
          </span>
          <ScrollingText
            className="flex-auto"
            fade="1.25rem"
            data-session-name=""
            data-testid="session-item-name"
          >
            {name}
          </ScrollingText>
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
 * A saved session's row in the list of its place's closed sessions, grey:
 * the agent's icon, faded, and the session's name. A click opens it again,
 * where it continues its conversation, and its row joins those of the open
 * sessions. While the pointer is on the row, its archive button shows at
 * its end. Its context menu is the one of its tab.
 */
function ClosedSessionItem({ saved, depth }: { saved: SavedSessionInfo; depth: Depth }) {
  const openSavedSession = useAppStore((state) => state.openSavedSession)
  const name = chatName(saved)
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
          className={cn('cursor-default text-[13px]', GREY, INSET[depth], ROW_WITH_CLOSE)}
          onClick={() => openSavedSession(saved.id)}
          data-testid="closed-session-item-button"
        >
          <AgentIcon
            toolId={saved.toolId}
            providerId={saved.providerId}
            className="size-3.5 opacity-50"
          />
          <ScrollingText
            className="flex-auto"
            fade="1.25rem"
            data-session-name=""
            data-testid="closed-session-item-name"
          >
            {name}
          </ScrollingText>
          <ArchiveButtonRoom open={false} />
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
 * The row after a place's open sessions while it has closed ones, grey: how
 * many there are, which a click lists below it, the one opened last first,
 * or hides again. `place` is the place's key: a worktree's path, or for a
 * project's own folder, the project's root.
 */
function ClosedSessions({
  place,
  closed,
  depth,
}: {
  place: string
  closed: readonly SavedSessionInfo[]
  depth: Depth
}) {
  const t = useMessages()
  const shown = useAppStore((state) => state.shownClosedSessions.has(place))
  const setShown = useAppStore((state) => state.setClosedSessionsShown)
  if (closed.length === 0) return null
  return (
    <Collapsible
      render={<li />}
      open={shown}
      onOpenChange={(open) => setShown(place, open)}
      data-testid="closed-sessions"
    >
      <CollapsibleTrigger
        render={
          <SidebarMenuButton
            className={cn('cursor-default text-xs', GREY, INSET[depth])}
            data-testid="closed-sessions-button"
          />
        }
      >
        <HistoryIcon className="size-3.5" />
        <span className="tabular-nums" data-testid="closed-sessions-count">
          {t.sessions.closed(closed.length)}
        </span>
        <Chevron expanded={shown} className="size-3.5" />
      </CollapsibleTrigger>
      <CollapsibleContent render={<ul />} className={SLIDING_ROWS}>
        {closed.map((saved) => (
          <ClosedSessionItem key={saved.id} saved={saved} depth={depth} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * The rows below a place's row: one for each of its open sessions, in the
 * order of their tabs, then while it has closed ones, the row that lists
 * them (see `ClosedSessions`). `id` is the place's key there.
 */
export function PlaceSessions({ place, id, depth }: { place: Place; id: string; depth: Depth }) {
  return (
    <>
      {place.sessions.map((session) => (
        <SessionItem key={session.id} session={session} depth={depth} />
      ))}
      <ClosedSessions place={id} closed={place.closed} depth={depth} />
    </>
  )
}
