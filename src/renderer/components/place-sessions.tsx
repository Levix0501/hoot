import { memo } from 'react'
import { chatName, type SavedSessionInfo } from '../../shared/chats'
import { isQuiet, sessionState, stateDescription } from '../lib/session-state'
import { cn } from '../lib/utils'
import {
  isBeingDeleted,
  isSessionRunning,
  markedSessionId,
  ownSessionName,
  useAppStore,
  type UiSession,
} from '../store/app-store'
import type { AnySession } from '../store/worktree-rows'
import { PLACE_ROW, PlaceRowName } from './place-row'
import { menuSession, renameSession, SavedSessionMenu, SessionMenu } from './session-menus'
import { SessionArchiveButton, SessionCloseButton } from './session-row-actions'
import { StateLight } from './state-light'
import { ToolIcon } from './tool-icon'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import { SidebarMenuButton, SidebarMenuItem } from './ui/sidebar'

/**
 * The row of an open session: its agent's icon, the session's name, and at
 * the row's end the light of its state, unless that has nothing to tell (see
 * `isQuiet`). Cut off, the name scrolls while the pointer is on the row
 * (see `ScrollingText`). Meanwhile its close button takes the light's place,
 * which closes the session, its agent with it, and for a saved session, its
 * archive button is left of that. A click shows the session, and a double
 * click renames it, unless it goes by its worktree's name.
 */
const SessionItem = memo(function SessionItem({
  session,
  worktreeName,
}: {
  session: UiSession
  /** The name of its worktree, where the session goes by it instead of its own. */
  worktreeName: string | null
}) {
  const current = useAppStore((state) => markedSessionId(state) === session.id)
  const deleting = useAppStore((state) => isBeingDeleted(state, session.worktreePath))
  const selectSession = useAppStore((state) => state.selectSession)
  const ownName = useAppStore((state) => ownSessionName(state, session))
  const name = worktreeName ?? ownName
  const renames = worktreeName === null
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
          className={PLACE_ROW}
          onClick={() => selectSession(session.id)}
          onDoubleClick={() => {
            if (renames) renameSession(menuSession(session))
          }}
          data-testid="session-item-button"
        >
          <ToolIcon toolId={session.toolId} className="size-4" />
          <PlaceRowName name={name} both={savedId !== null} testId="session-item-name" />
          {!isQuiet(state) && !deleting && (
            <StateLight
              state={state}
              className="group-hover/menu-item:hidden group-has-focus-visible/menu-item:hidden"
              testId="session-light"
            />
          )}
          <span className="sr-only">{stateDescription(state, session.exit)}</span>
        </SidebarMenuButton>
        {/* Their icons a little smaller than the row's. */}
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
        <SessionMenu session={session} renames={renames} testId="session-context" />
      ) : (
        <SavedSessionMenu savedId={savedId} renames={renames} testId="session-context" />
      )}
    </ContextMenu>
  )
})

/** The class of a closed session's row, which stays grey, also while the pointer is on it. */
const GREY =
  'text-muted-foreground hover:text-muted-foreground active:text-muted-foreground data-active:text-muted-foreground'

/**
 * The row of a closed session, grey: its agent's icon, faded, and the
 * session's name. A click opens it again, where it continues its
 * conversation, its row staying where it is. While the pointer is on the row,
 * its archive button shows at the row's end.
 */
const ClosedSessionItem = memo(function ClosedSessionItem({
  saved,
  worktreeName,
}: {
  saved: SavedSessionInfo
  /** The name of its worktree, where the session goes by it instead of its own. */
  worktreeName: string | null
}) {
  const openSavedSession = useAppStore((state) => state.openSavedSession)
  const name = worktreeName ?? chatName(saved)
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
          className={cn(PLACE_ROW, GREY)}
          onClick={() => openSavedSession(saved.id)}
          data-testid="closed-session-item-button"
        >
          <ToolIcon toolId={saved.toolId} className="size-4 opacity-50" />
          <PlaceRowName name={name} testId="closed-session-item-name" />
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
      <SavedSessionMenu
        savedId={saved.id}
        renames={worktreeName === null}
        testId="closed-session-context"
      />
    </ContextMenu>
  )
})

/** The rows of a place's sessions, open and closed, under its title (see `PlaceTitle`). */
export function PlaceSessions({
  sessions,
  firstName = null,
}: {
  sessions: readonly AnySession<UiSession, SavedSessionInfo>[]
  /** What the first of them goes by instead of its own name (see `worktreeNameOf`). */
  firstName?: string | null
}) {
  return (
    <ul className="mt-px flex min-w-0 flex-col gap-px empty:hidden">
      {sessions.map(({ key, open, closed }, index) => {
        const worktreeName = index === 0 ? firstName : null
        if (closed !== null) {
          return <ClosedSessionItem key={key} saved={closed} worktreeName={worktreeName} />
        }
        return open !== null && <SessionItem key={key} session={open} worktreeName={worktreeName} />
      })}
    </ul>
  )
}
