import { useEffect, useId, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { folderName } from '../../shared/paths'
import { projectLabel } from '../lib/issue-projects'
import { useMessages } from '../lib/messages'
import { sessionsCalling, slidingRows, type SlidingRow } from '../lib/needs-you'
import { sessionState, stateDescription } from '../lib/session-state'
import { cn } from '../lib/utils'
import {
  openSessionIds,
  shownSessionName,
  useAppStore,
  worktreeNameOf,
  type UiSession,
} from '../store/app-store'
import { useIssueProjects } from './issues/use-issue-projects'
import { PLACE_ROW } from './place-row'
import { ScrollingText } from './scrolling-text'
import { SavedSessionMenu, SessionMenu } from './session-menus'
import { StateLight } from './state-light'
import { TimeAgo } from './time-ago'
import { ToolIcon } from './tool-icon'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from './ui/sidebar'

/** How long a row takes to slide open or shut, in milliseconds: as long as `sliding` has it. */
const SLIDE_MS = 180

/** The class of what slides open as it comes, and shut as it leaves (see `SlidingRow.motion`). */
function sliding(motion: SlidingRow<unknown>['motion']): string {
  return cn(
    // Without `min-h-0`, a flex item stays as high as what it holds all the way.
    'min-h-0 shrink-0 overflow-clip transition-[height,opacity] duration-180 ease-out [interpolate-size:allow-keywords] [overflow-clip-margin:2px] motion-reduce:transition-none',
    motion === 'coming' && 'starting:h-0 starting:opacity-0',
    motion === 'leaving' && 'pointer-events-none h-0 opacity-0',
  )
}

/** The rows of a list of `items`, each until it has slid shut (see `slidingRows`). */
function useSlidingRows<Item extends { id: string }>(items: readonly Item[]): SlidingRow<Item>[] {
  const [list, setList] = useState(() => ({
    items,
    rows: items.map((item): SlidingRow<Item> => ({ item, motion: null })),
  }))
  if (list.items !== items) setList({ items, rows: slidingRows(list.rows, items) })

  const leaving = list.rows
    .flatMap(({ item, motion }) => (motion === 'leaving' ? [item.id] : []))
    .join()
  useEffect(() => {
    if (leaving === '') return
    const timer = setTimeout(() => {
      setList((now) => ({
        ...now,
        rows: now.rows.filter(({ motion }) => motion !== 'leaving'),
      }))
    }, SLIDE_MS)
    return () => clearTimeout(timer)
  }, [leaving])
  return list.rows
}

/** A session that calls for the user, as its row shows it, also while that slides shut. */
interface Caller {
  id: string
  session: UiSession
  name: string
  /** Its project, with its computer's name before it for another computer's. */
  project: string
}

/** The sessions of every project that call for the user, in the order they are listed. */
function useCallers(): Caller[] {
  const sessions = useAppStore(
    useShallow((state) => sessionsCalling(state.sessions, openSessionIds(state))),
  )
  const names = useAppStore(
    useShallow((state) => sessions.map((session) => shownSessionName(state, session))),
  )
  const projects = useIssueProjects()
  return useMemo(
    () =>
      sessions.map((session, index) => {
        const project = projects.find(({ root }) => root === session.projectRoot)
        return {
          id: session.id,
          session,
          name: names[index]!,
          project: project ? projectLabel(project) : folderName(session.projectRoot),
        }
      }),
    [sessions, names, projects],
  )
}

/**
 * The light of the session that calls for the user soonest, for where Needs
 * you does not show; none while no session calls.
 */
export function NeedsYouLight() {
  const session = useAppStore((state) => sessionsCalling(state.sessions, openSessionIds(state))[0])
  if (session === undefined) return null
  const state = sessionState(session)
  return (
    <>
      <StateLight state={state} testId="needs-you-light" />
      <span className="sr-only">{stateDescription(state, session.exit)}</span>
    </>
  )
}

/**
 * The row of a session that calls for the user: its agent's icon, its name,
 * which scrolls, cut off, while the pointer is on the row (see
 * `ScrollingText`), and at the row's end its light, as in its other row; and
 * under them its project, and how long the session has called. A click shows
 * the session; its context menu is that of its other row.
 */
function CallerRow({ caller, motion }: { caller: Caller; motion: SlidingRow<Caller>['motion'] }) {
  const selectSession = useAppStore((state) => state.selectSession)
  const { session, name, project } = caller
  const renames = useAppStore((app) => worktreeNameOf(app, session) === null)
  const state = sessionState(session)
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<SidebarMenuItem />}
        // The room over it slides with it, as a gap between rows would not.
        className={cn('pt-px', sliding(motion))}
        data-scroll-scope=""
        data-testid="needs-you-row"
        data-session-id={session.id}
        data-state={state}
      >
        <SidebarMenuButton
          render={<button type="button" />}
          className={cn(PLACE_ROW, 'h-auto items-start py-[5px]')}
          onClick={(event) => {
            // Not the second click of a double one: the row has left for the
            // first, and another took its place under the pointer.
            if (event.detail < 2) selectSession(session.id)
          }}
          data-testid="needs-you-row-button"
        >
          <ToolIcon toolId={session.toolId} className="mt-0.5 size-4" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-center gap-1.5">
              <ScrollingText
                className="flex-1 leading-5"
                fade="1.25rem"
                data-user-text=""
                data-testid="needs-you-row-name"
              >
                {name}
              </ScrollingText>
              <StateLight state={state} />
            </span>
            <span className="flex min-w-0 items-center gap-2 text-xs leading-4 text-muted-foreground">
              <span
                className="min-w-0 flex-1 truncate"
                data-user-text=""
                data-testid="needs-you-row-project"
              >
                {project}
              </span>
              {session.stateSince !== null && (
                <TimeAgo
                  at={session.stateSince}
                  className="leading-4"
                  testId="needs-you-row-time"
                />
              )}
            </span>
          </span>
          <span className="sr-only">{stateDescription(state, session.exit)}</span>
        </SidebarMenuButton>
      </ContextMenuTrigger>
      {session.savedSessionId === null ? (
        <SessionMenu session={session} renames={renames} testId="needs-you-context" />
      ) : (
        <SavedSessionMenu
          savedId={session.savedSessionId}
          renames={renames}
          testId="needs-you-context"
        />
      )}
    </ContextMenu>
  )
}

/**
 * The sidebar's Needs you, at the foot of what it shows of a project, under
 * a line: the sessions that call for the user, of every project, but those the
 * user has open (see `openSessionIds`). It takes no more than two fifths
 * of the sidebar, in which its rows scroll, and is gone while no session calls.
 */
export function NeedsYou() {
  const t = useMessages()
  const titleId = useId()
  const rows = useSlidingRows(useCallers())
  const [first] = rows
  if (first === undefined) return null
  // The title comes and leaves with the rows, as they all do so together.
  const together = rows.every(({ motion }) => motion === first.motion)
  return (
    <SidebarGroup className="max-h-2/5 shrink-0 p-0" data-testid="needs-you">
      <div className={sliding(together ? first.motion : null)}>
        {/* From edge to edge of the rows. */}
        <SidebarSeparator className="data-horizontal:w-auto" />
        <SidebarGroupLabel id={titleId} className="mx-2 mt-2 h-6">
          {t.sidebar.needsYou}
        </SidebarGroupLabel>
      </div>
      <SidebarMenu
        aria-labelledby={titleId}
        className="overflow-y-auto pl-2 scrollbar-pr-2 fade-y-2 before:-mb-1.5 after:-mt-1"
      >
        {rows.map(({ item, motion }) => (
          <CallerRow key={item.id} caller={item} motion={motion} />
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}
