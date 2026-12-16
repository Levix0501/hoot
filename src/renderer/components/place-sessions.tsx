import { ArchiveIcon, XIcon } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from 'react'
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
import { ScrollingText } from './scrolling-text'
import { SavedSessionMenu, SessionMenu } from './session-menus'
import { StateLight } from './state-light'
import { Button } from './ui/button'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import { HoverCard, HoverCardContent, HoverCardTrigger } from './ui/hover-card'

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
  /** Its saved sessions that are not open, the one opened last first. */
  closed: SavedSessionInfo[]
  /** The light of its open sessions; `null` without them. */
  summary: SessionsSummary | null
  /** Whether the session shown is one of its own. */
  current: boolean
  /** Whether its row has a second line (see `PlaceLine`). */
  twoLines: boolean
  /** Whether it has more than one session, open or closed, which its card lists (see `PlaceCard`). */
  many: boolean
  /**
   * Opens one of its sessions: the most pressing of those open, or else the
   * one opened last; `false` when it has none.
   */
  open(): boolean
}

/** A place's sessions as its row shows them (see `Place`). */
export function usePlace(projectRoot: string, path: string | null): Place {
  const sessions = useAppStore(useShallow((state) => openSessionsOf(state, projectRoot, path)))
  const closed = useAppStore(useShallow((state) => closedSessionsOf(state, projectRoot, path)))
  const shown = useAppStore(currentSessionId)
  const selectSession = useAppStore((state) => state.selectSession)
  const openSavedSession = useAppStore((state) => state.openSavedSession)
  const latestClosed = closed[0]
  return {
    sessions,
    closed,
    summary: sessionsSummary(sessions.map((session) => sessionState(session))),
    current: sessions.some((session) => session.id === shown),
    twoLines: sessions.length > 0 || latestClosed !== undefined,
    many: sessions.length + closed.length > 1,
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
 * whose own click does something else. Cut off, the name scrolls while the
 * pointer is on the row, which is marked `data-scroll-scope` (see
 * `ScrollingText`). Nothing without sessions.
 */
export function PlaceLine({ place, clickable = false }: { place: Place; clickable?: boolean }) {
  const shown = useAppStore(currentSessionId)
  const only = place.sessions.length === 1 ? place.sessions[0] : undefined
  const latestClosed = place.closed[0]
  const name = useAppStore((state) =>
    only !== undefined
      ? shownSessionName(state, only)
      : latestClosed !== undefined
        ? chatName(latestClosed)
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
  const lead = only ?? latestClosed
  if (lead === undefined || name === null) return null
  const label = (
    <>
      <AgentIcon toolId={lead.toolId} providerId={lead.providerId} className="size-3 shrink-0" />
      <ScrollingText fade="1.25rem" data-session-name="">
        {name}
      </ScrollingText>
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

/** How long the pointer rests on a place's row before its card opens, in milliseconds. */
const CARD_OPEN_DELAY = 240

/**
 * How long a place's card stays open after the pointer leaves it and its
 * row, in milliseconds: a little longer than a card takes to open, so that
 * moving on to another row, the pointer finds the card still there until
 * the one of that row takes its place.
 */
const CARD_CLOSE_DELAY = 250

/**
 * Closes the place card that is open, if one is. Only one is at a time: as
 * one opens, the one open until then closes in the same frame, so that the
 * card seems to move from row to row (see `PlaceCard`).
 */
let closeOpenCard: (() => void) | null = null

/**
 * An item of a place's card, which holds its button and, over the button's
 * end while the item is pointed at or the keyboard focus is in it, the
 * buttons that act on its session.
 */
const CARD_ITEM = 'group/card-item relative'

/**
 * The button of an item of a place's card, laid out as a menu item's; shaded
 * also while the pointer is on one of the buttons over it.
 */
const CARD_ITEM_BUTTON =
  'flex w-full min-w-0 items-center gap-1.5 rounded-md py-1 pr-2 pl-1.5 text-left text-sm outline-hidden select-none group-hover/card-item:bg-accent focus-visible:bg-accent data-current:bg-accent'

/**
 * Pressed, an item of a place's card leaves the keyboard focus where it is,
 * for the session it opens to take.
 */
function keepFocus(event: MouseEvent<HTMLElement>): void {
  if (event.button === 0) event.preventDefault()
}

/**
 * A button over the end of an item of a place's card, which shows while the
 * item is pointed at or the keyboard focus is in it, at once, as the light
 * it may cover hides. Pressing it leaves the keyboard focus where it is.
 */
function CardItemButton({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="icon"
      // Pointed at, it stands out on the shaded item, out to its edges.
      className={cn(
        'absolute top-1 size-5 rounded-md bg-clip-border opacity-0 transition-none group-hover/card-item:opacity-100 group-has-focus-visible/card-item:opacity-100 hover:bg-popover-foreground/10 dark:hover:bg-popover-foreground/10',
        className,
      )}
      onMouseDown={(event) => event.preventDefault()}
      {...props}
    />
  )
}

/**
 * One of a place's open sessions in its card: its agent's icon, its name and
 * its light; shaded while it is shown. A click shows it. While the item is
 * pointed at, its light gives way to a button that closes the session, as
 * its tab's close button does, and for a saved session, left of it, to one
 * that archives the session.
 */
function OpenSessionItem({
  session,
  shown,
  onPick,
}: {
  session: UiSession
  shown: boolean
  onPick(): void
}) {
  const selectSession = useAppStore((state) => state.selectSession)
  const requestCloseSession = useAppStore((state) => state.requestCloseSession)
  const archiveSession = useAppStore((state) => state.archiveSession)
  const name = useAppStore((state) => shownSessionName(state, session))
  const state = sessionState(session)
  const savedId = session.savedSessionId
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div />} className={CARD_ITEM} data-scroll-scope="">
        <button
          type="button"
          className={CARD_ITEM_BUTTON}
          onMouseDown={keepFocus}
          onClick={() => {
            onPick()
            selectSession(session.id)
          }}
          aria-current={shown || undefined}
          data-current={shown || undefined}
          data-testid="place-card-session"
          data-session-id={session.id}
          data-state={state}
        >
          <AgentIcon
            toolId={session.toolId}
            providerId={session.providerId}
            className="size-4 shrink-0"
          />
          {/*
            While the buttons show, the name ends 4px before them. A share of
            the item's width, which does not count toward the card's, holds
            it back, so that the card keeps its width.
          */}
          <ScrollingText
            className={cn(
              'flex-auto',
              savedId === null
                ? 'group-hover/card-item:max-w-[calc(100%-42px)] group-has-focus-visible/card-item:max-w-[calc(100%-42px)]'
                : 'group-hover/card-item:max-w-[calc(100%-66px)] group-has-focus-visible/card-item:max-w-[calc(100%-66px)]',
            )}
            fade="1.25rem"
            data-session-name=""
          >
            {name}
          </ScrollingText>
          <StateLight
            state={state}
            className="group-hover/card-item:invisible group-has-focus-visible/card-item:invisible"
          />
          <span className="sr-only">{stateDescription(state, session.exit)}</span>
        </button>
        {savedId !== null && (
          <CardItemButton
            className="right-7"
            onClick={() => void archiveSession(savedId)}
            aria-label={`Archive ${name}`}
            // Its label names the session.
            data-user-text=""
            data-testid="place-card-archive"
          >
            <ArchiveIcon />
          </CardItemButton>
        )}
        <CardItemButton
          className="right-1"
          onClick={() => requestCloseSession(session.id)}
          aria-label={`Close ${name}`}
          data-user-text=""
          data-testid="place-card-close"
        >
          <XIcon />
        </CardItemButton>
      </ContextMenuTrigger>
      {savedId !== null ? (
        <SavedSessionMenu savedId={savedId} testId="place-card-context" />
      ) : (
        <SessionMenu session={session} testId="place-card-context" />
      )}
    </ContextMenu>
  )
}

/**
 * One of a place's saved sessions that are not open in its card, grey: its
 * agent's icon and its name. A click opens it again. While the item is
 * pointed at, a button at its end archives the session.
 */
function ClosedSessionItem({ saved, onPick }: { saved: SavedSessionInfo; onPick(): void }) {
  const openSavedSession = useAppStore((state) => state.openSavedSession)
  const archiveSession = useAppStore((state) => state.archiveSession)
  const name = chatName(saved)
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div />}
        // Grey, as is its archive button but while the pointer is on it.
        className={cn(CARD_ITEM, 'text-muted-foreground')}
        data-scroll-scope=""
      >
        <button
          type="button"
          className={CARD_ITEM_BUTTON}
          onMouseDown={keepFocus}
          onClick={() => {
            onPick()
            openSavedSession(saved.id)
          }}
          data-testid="place-card-closed"
          data-saved-id={saved.id}
        >
          <AgentIcon
            toolId={saved.toolId}
            providerId={saved.providerId}
            className="size-4 shrink-0 opacity-50"
          />
          {/* As an open session's name, it ends 4px before the button. */}
          <ScrollingText
            className="flex-auto group-hover/card-item:max-w-[calc(100%-42px)] group-has-focus-visible/card-item:max-w-[calc(100%-42px)]"
            fade="1.25rem"
            data-session-name=""
          >
            {name}
          </ScrollingText>
        </button>
        <CardItemButton
          className="right-1"
          onClick={() => void archiveSession(saved.id)}
          aria-label={`Archive ${name}`}
          // Its label names the session.
          data-user-text=""
          data-testid="place-card-archive"
        >
          <ArchiveIcon />
        </CardItemButton>
      </ContextMenuTrigger>
      <SavedSessionMenu savedId={saved.id} testId="place-card-context" />
    </ContextMenu>
  )
}

/**
 * The element a place's row is drawn as, which opens the place's card while
 * the pointer rests on it (see `PlaceCard`), rendered as `render`.
 */
export function PlaceCardTrigger(props: ComponentProps<typeof HoverCardTrigger>) {
  return <HoverCardTrigger delay={CARD_OPEN_DELAY} closeDelay={CARD_CLOSE_DELAY} {...props} />
}

/**
 * The card a place's row (`children`, drawn as a `PlaceCardTrigger`) opens at
 * its right while the pointer rests on it, when the place has more than one
 * session: its open sessions, in the order of their tabs, then, set apart by
 * a line, the others, the one opened last first, grey. A click on one shows
 * it, or opens it again, and closes the card; its context menu is the one of
 * its tab. A name that is cut off scrolls while the pointer is on it. While
 * one of the row's menus is open (`blocked`), the card is not. The card shows
 * and goes at once, without fading. Moving on to another row, the pointer
 * keeps the card of the row it left until the card of the row it rests on
 * takes its place, in the same frame (see `CARD_CLOSE_DELAY`).
 */
export function PlaceCard({
  place,
  blocked,
  children,
}: {
  place: Place
  blocked: boolean
  children: ReactNode
}) {
  const shown = useAppStore(currentSessionId)
  const [open, setOpen] = useState(false)
  // The same from render to render, which tells this card from the others.
  const close = useCallback(() => setOpen(false), [])
  if (open && blocked) setOpen(false)
  useEffect(
    () => () => {
      if (closeOpenCard === close) closeOpenCard = null
    },
    [close],
  )
  const changeOpen = (next: boolean) => {
    // Opening, it closes the card open until now, in the same render.
    if (next && !blocked && place.many && closeOpenCard !== close) {
      closeOpenCard?.()
      closeOpenCard = close
    }
    setOpen(next && !blocked)
  }
  return (
    <HoverCard open={open && place.many} onOpenChange={changeOpen}>
      {children}
      {/*
        Its first name lines up with the row's. It may lie over the window's
        top row, which drags the window, and takes the pointer there too.
        Its items are 1px apart, so that two shaded ones stay apart. As it
        closes, it is hidden at once, for the card that may take its place:
        without transitions, which its duration would give every property,
        visibility too.
      */}
      <HoverCardContent
        side="right"
        align="start"
        sideOffset={15}
        alignOffset={-3}
        className="flex max-h-(--available-height) w-auto max-w-72 min-w-48 flex-col gap-px overflow-y-auto p-1 transition-none [app-region:no-drag] data-closed:invisible data-closed:animate-none! data-open:animate-none!"
        data-testid="place-card"
      >
        {place.sessions.map((session) => (
          <OpenSessionItem
            key={session.id}
            session={session}
            shown={session.id === shown}
            onPick={close}
          />
        ))}
        {place.sessions.length > 0 && place.closed.length > 0 && (
          // With the gaps beside it, as far from the items as in a menu.
          <div role="separator" className="-mx-1 my-0.75 h-px bg-border" />
        )}
        {place.closed.map((saved) => (
          <ClosedSessionItem key={saved.id} saved={saved} onPick={close} />
        ))}
      </HoverCardContent>
    </HoverCard>
  )
}
