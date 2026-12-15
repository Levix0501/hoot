import { useShallow } from 'zustand/react/shallow'
import { chatName, type SavedSessionInfo } from '../../shared/chats'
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
  shownSessionName,
  useAppStore,
  type AppState,
  type UiSession,
} from '../store/app-store'
import { layoutTabs, tabTarget } from '../store/pane-layout'
import { inTabOrder, tabKey } from '../store/session-order'
import { AgentIcon } from './provider-icon'
import { StateLight } from './state-light'

/*
 * A place is where sessions run in a project: its own folder, whose row is
 * the project's, or one of its worktrees, with a row of its own below the
 * project's. Under its name, a place's row shows its sessions (see
 * `PlaceLine`), and a click on it opens one (see `Place.open`).
 */

/** How soon a click on a place opens an open session in each state: those that need the user first. */
const PRESSING: Partial<Record<SessionState, number>> = {
  waiting: 0,
  error: 1,
  'ended-unexpectedly': 1,
  done: 2,
  working: 3,
  starting: 3,
}

/** How many sessions the second line of a place's row shows, before the number of the others. */
const SHOWN_SESSIONS = 6

/** The open sessions of a place, but chats opened beside them, in the order of their tabs. */
function openSessionsOf(
  state: Pick<AppState, 'sessions' | 'layouts'>,
  projectRoot: string,
  path: string | null,
): UiSession[] {
  const here = state.sessions.filter(
    (session) =>
      session.chatId === null &&
      session.projectRoot === projectRoot &&
      session.worktreePath === path,
  )
  const layout = state.layouts[path ?? projectRoot]
  const keys =
    layout === undefined
      ? []
      : layoutTabs(layout).flatMap((tab) => {
          const target = tabTarget(tab)
          return target.kind === 'session' ? [target.key] : []
        })
  return inTabOrder(here, tabKey, keys)
}

/** How soon a click on a place opens an open session (see `PRESSING`); the others come last. */
function pressingRank(session: UiSession): number {
  return PRESSING[sessionState(session)] ?? 4
}

/** Whether a session is a Terminal session, `1`, which a click on a place opens after an agent's. */
function isShell(session: UiSession): number {
  return Number(session.toolId === 'shell')
}

/**
 * The open session a click on a place opens: the most pressing one, an
 * agent's before a Terminal session, the one made last first.
 */
function mostPressing(sessions: readonly UiSession[]): UiSession | undefined {
  return sessions.toSorted(
    (a, b) =>
      pressingRank(a) - pressingRank(b) || isShell(a) - isShell(b) || b.createdAt - a.createdAt,
  )[0]
}

/** What a place's row shows of its sessions, and what a click on it does. */
export interface Place {
  /** Its open sessions, in the order of their tabs. */
  sessions: UiSession[]
  /** Of its saved sessions that are not open, the one opened last. */
  latestClosed: SavedSessionInfo | undefined
  /** The light of its open sessions; `null` without them. */
  summary: SessionsSummary | null
  /** Whether the session shown is one of its own. */
  current: boolean
  /** Whether its row has a second line (see `PlaceLine`). */
  twoLines: boolean
  /**
   * Opens one of its sessions: the most pressing of those open, or else the
   * one opened last; `false` when it has none.
   */
  open(): boolean
}

/** A place's sessions as its row shows them (see `Place`). */
export function usePlace(projectRoot: string, path: string | null): Place {
  const sessions = useAppStore(useShallow((state) => openSessionsOf(state, projectRoot, path)))
  const latestClosed = useAppStore((state) => closedSessionsOf(state, projectRoot, path)[0])
  const shown = useAppStore(currentSessionId)
  const selectSession = useAppStore((state) => state.selectSession)
  const openSavedSession = useAppStore((state) => state.openSavedSession)
  return {
    sessions,
    latestClosed,
    summary: sessionsSummary(sessions.map((session) => sessionState(session))),
    current: sessions.some((session) => session.id === shown),
    twoLines: sessions.length > 0 || latestClosed !== undefined,
    open() {
      const target = mostPressing(sessions)
      if (target !== undefined) {
        selectSession(target.id)
        return true
      }
      if (latestClosed === undefined) return false
      openSavedSession(latestClosed.id)
      return true
    },
  }
}

/**
 * The room a place's row leaves under its name for its second line (see
 * `PlaceLine`), which lies over the row's button rather than in it, as it
 * holds buttons of its own.
 */
export function PlaceLineRoom() {
  return <span aria-hidden className="h-4" />
}

/**
 * One of a place's open sessions on the second line of its row: its agent
 * icon and light. A click opens it; the one shown is shaded.
 */
function SessionChip({ session, shown }: { session: UiSession; shown: boolean }) {
  const selectSession = useAppStore((state) => state.selectSession)
  const name = useAppStore((state) => shownSessionName(state, session))
  const state = sessionState(session)
  return (
    <button
      type="button"
      className={cn(
        'pointer-events-auto flex h-4 shrink-0 items-center gap-0.5 rounded-sm px-0.5 ring-sidebar-ring outline-hidden hover:bg-sidebar-foreground/10 focus-visible:ring-2',
        shown && 'bg-sidebar-foreground/10',
      )}
      aria-label={`${name}, ${stateDescription(state, session.exit)}`}
      aria-current={shown || undefined}
      onClick={() => selectSession(session.id)}
      data-testid="place-session"
      data-session-id={session.id}
      data-state={state}
    >
      <AgentIcon toolId={session.toolId} providerId={session.providerId} className="size-3" />
      <StateLight state={state} />
    </button>
  )
}

/**
 * The second line of a place's row, under its name: with several sessions
 * open there, each one's agent icon and light in the order of their tabs,
 * the first few of them, then how many more there are; otherwise the agent
 * and name of the session a click on the row opens, the one open or else
 * the one opened last, which a click opens too with `clickable`, for a row
 * whose own click does something else. Nothing without sessions.
 */
export function PlaceLine({ place, clickable = false }: { place: Place; clickable?: boolean }) {
  const shown = useAppStore(currentSessionId)
  const only = place.sessions.length === 1 ? place.sessions[0] : undefined
  const name = useAppStore((state) =>
    only !== undefined
      ? shownSessionName(state, only)
      : place.latestClosed !== undefined
        ? chatName(place.latestClosed)
        : null,
  )
  // Over the room the row leaves for it, where the name starts; clicks
  // between its buttons reach the row.
  const line =
    'pointer-events-none absolute top-[25px] right-2 left-[30px] flex h-4 min-w-0 items-center text-xs text-sidebar-foreground/70'
  if (place.sessions.length > 1) {
    return (
      <div className={cn(line, '-ml-0.5 gap-1.5')} data-testid="place-sessions">
        {place.sessions.slice(0, SHOWN_SESSIONS).map((session) => (
          <SessionChip key={session.id} session={session} shown={session.id === shown} />
        ))}
        {place.sessions.length > SHOWN_SESSIONS && (
          <span className="shrink-0 text-muted-foreground tabular-nums">
            +{place.sessions.length - SHOWN_SESSIONS}
          </span>
        )}
      </div>
    )
  }
  const lead = only ?? place.latestClosed
  if (lead === undefined || name === null) return null
  const label = (
    <>
      <AgentIcon toolId={lead.toolId} providerId={lead.providerId} className="size-3 shrink-0" />
      <span className="min-w-0 truncate" data-session-name="">
        {name}
      </span>
    </>
  )
  return (
    <div className={line} data-testid="place-sessions">
      {clickable ? (
        <button
          type="button"
          className="pointer-events-auto flex h-4 max-w-full min-w-0 items-center gap-1 rounded-sm ring-sidebar-ring outline-hidden hover:text-sidebar-foreground focus-visible:ring-2"
          onClick={() => place.open()}
          data-testid="place-lead"
        >
          {label}
        </button>
      ) : (
        <span className="flex min-w-0 items-center gap-1" data-testid="place-lead">
          {label}
        </span>
      )}
    </div>
  )
}
