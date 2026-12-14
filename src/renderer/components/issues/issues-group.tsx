import { PlusIcon, SendIcon, SquarePenIcon } from 'lucide-react'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  ISSUES_GROUP_HEIGHT,
  SIDEBAR_ROWS_MIN_HEIGHT,
  draggedIssuesGroupHeight,
} from '../../../shared/issues-group-height'
import {
  isCompleted,
  isIssueOpen,
  issueGroups,
  issueIdentifier,
  STATUS_GROUP_ORDER,
  type Issue,
  type IssueGroup,
  type IssueStatus,
} from '../../../shared/issues'
import { parseRemotePath, remoteId } from '../../../shared/remote'
import { endIssueDrag, ISSUE_DRAG_TYPE, startIssueDrag, useIssueDrag } from '../../lib/issue-drag'
import { STATUS_OPTIONS, statusLabel } from '../../lib/issue-properties'
import { shortTimeAgo } from '../../lib/time'
import { cn } from '../../lib/utils'
import { currentSessionId, focusAfterOverlay, useAppStore } from '../../store/app-store'
import { dropdownMenuParts } from '../menu-parts'
import { ProjectAgentMenuEntries } from '../new-session-menu-entries'
import { OpenIssueCount } from '../open-issue-count'
import { GROUP_ACTION, GroupLabel, HIDDEN_UNDER_GROUP_ACTION } from '../sidebar-group-label'
import { Collapsible, CollapsibleContent } from '../ui/collapsible'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '../ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'
import {
  SidebarGroupAction,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../ui/sidebar'
import { Spinner } from '../ui/spinner'
import { StatusIcon } from './issue-icons'
import { pickByDigit, PropertyMenuItems, type PropertyMenu } from './property-menu'
import { StatusOptionIcon } from './property-picker'
import { useNow } from './relative-time'
import { useComputers, useIssueProjects } from './use-issue-projects'

/** The statuses of open issues, which the group lists them under, in the order of the issue list. */
const OPEN_STATUSES = STATUS_GROUP_ORDER.filter((status) => !isCompleted(status))

/**
 * The project of what the main area shows, of this computer or another: an
 * issue's, or a session's but a chat's; `null` for none.
 */
function useShownProjectId(): number | null {
  const computers = useComputers()
  return useAppStore((state) => {
    const page = state.currentPage
    if (page?.kind === 'issue' || page?.kind === 'issue-tab') {
      return state.issues.find((issue) => issue.id === page.issueId)?.projectId ?? null
    }
    const id = currentSessionId(state)
    const session = state.sessions.find((entry) => entry.id === id)
    if (!session || session.chatId !== null) return null
    const remote = parseRemotePath(session.projectRoot)
    if (remote === null) {
      return state.projects.find((project) => project.root === session.projectRoot)?.id ?? null
    }
    const computer = computers.find((candidate) => candidate.id === remote.computerId)
    const project = computer?.projects.find((candidate) => candidate.root === remote.path)
    return computer && project ? remoteId(computer.slot, project.id) : null
  })
}

/**
 * The button over the right end of an issue's row that sends the issue to an
 * agent: it opens the usable agents menu, and choosing one creates a new
 * worktree for the issue in its project and starts a saved session of that
 * agent in it with the issue as its first message. A spinner while the
 * worktree is being created.
 */
function SendButton({
  issue,
  projectRoot,
  open,
  onOpenChange,
}: {
  issue: Issue
  /** The folder of the issue's project, as the window knows it. */
  projectRoot: string
  open: boolean
  onOpenChange(open: boolean): void
}) {
  const sending = useAppStore((state) => state.sendingIssues.includes(issue.id))
  const sendIssueToAgent = useAppStore((state) => state.sendIssueToAgent)
  return (
    <DropdownMenu open={open && !sending} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        disabled={sending}
        render={
          <SidebarMenuAction
            showOnHover
            // The button pointed at stands out on the highlighted row. Centered in the
            // 30px row, as a session's buttons are.
            className={cn(
              'top-1.25 hover:bg-sidebar-foreground/10 peer-data-[size=default]/menu-button:top-1.25',
              sending && 'opacity-100',
            )}
            aria-label={sending ? 'Creating worktree' : 'Send to agent'}
            aria-busy={sending || undefined}
            data-testid="sidebar-issue-send"
          />
        }
      >
        {sending ? <Spinner /> : <SendIcon />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
        <ProjectAgentMenuEntries
          components={dropdownMenuParts}
          projectRoot={projectRoot}
          onSelect={(agentId) => void sendIssueToAgent(issue.id, agentId)}
          testId="sidebar-issue-send-agent"
          failure="Could not start a session."
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * An open issue's row: its identifier, status, title and age. A click shows
 * the issue's page, which selects the row, and a right-click changes its
 * status. Dragged under another status, it takes that status; onto the
 * terminal of a running agent, it pastes the issue into the agent's input,
 * unsent. While the pointer is on the row or the keyboard focus in it, the
 * button that sends the issue to an agent shows in place of its age, for an
 * issue of a project.
 */
function IssueItem({
  issue,
  identifierWidth,
  now,
}: {
  issue: Issue
  /** How wide the identifiers of the group are, in characters, so that they line up. */
  identifierWidth: number
  now: number
}) {
  const showIssue = useAppStore((state) => state.showIssue)
  const updateIssue = useAppStore((state) => state.updateIssue)
  const selected = useAppStore((state) => {
    const page = state.currentPage
    return (page?.kind === 'issue' || page?.kind === 'issue-tab') && page.issueId === issue.id
  })
  const project = useIssueProjects().find(({ id }) => id === issue.projectId)
  const sendable = project !== undefined
  const sending = useAppStore((state) => state.sendingIssues.includes(issue.id))
  const [menuOpen, setMenuOpen] = useState(false)
  const [sendOpen, setSendOpen] = useState(false)
  // The send button shows over the row's right end, where the age was.
  const sendShown = sendable && (sendOpen || sending)
  const status: PropertyMenu<IssueStatus> = {
    Icon: StatusOptionIcon,
    options: STATUS_OPTIONS,
    value: issue.status,
    onChange: (next) => updateIssue(issue.id, { status: next }),
  }
  return (
    <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <ContextMenuTrigger
        render={<SidebarMenuItem />}
        className="group/menu-item relative"
        data-testid="sidebar-issue"
        data-issue-id={issue.id}
        data-status={issue.status}
      >
        <SidebarMenuButton
          isActive={selected}
          draggable
          onDragStart={(event) => startIssueDrag(event, issue)}
          onDragEnd={endIssueDrag}
          onClick={() => showIssue(issue.id)}
          className={cn(
            // Highlighted also while the pointer is on its send button.
            'cursor-default group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground group-has-data-[sidebar=menu-action]/menu-item:pr-2',
            menuOpen && 'bg-sidebar-accent text-sidebar-accent-foreground',
          )}
          data-testid="sidebar-issue-row"
        >
          <span
            className="shrink-0 text-xs text-muted-foreground tabular-nums"
            style={{ width: `${identifierWidth}ch` }}
          >
            {issueIdentifier(issue.id)}
          </span>
          <StatusIcon status={issue.status} className="size-3.5" />
          <span className="min-w-0 flex-1 truncate" data-user-text="">
            {issue.title}
          </span>
          <time
            className={cn(
              'shrink-0 text-xs text-muted-foreground tabular-nums',
              sendable && 'group-hover/menu-item:hidden group-has-focus-visible/menu-item:hidden',
              sendShown && 'hidden',
            )}
            dateTime={new Date(issue.createdAt).toISOString()}
          >
            {shortTimeAgo(issue.createdAt, now)}
          </time>
          {/* Room for the send button while it shows, taking back the gap before it. */}
          {sendable && (
            <span
              className={cn(
                '-ml-1.5 w-0 shrink-0 group-hover/menu-item:w-6 group-has-focus-visible/menu-item:w-6',
                sendShown && 'w-6',
              )}
              aria-hidden
            />
          )}
        </SidebarMenuButton>
        {/* Beside the row's button, which it cannot be inside: clicking it does not show the issue. */}
        {project && (
          <SendButton
            issue={issue}
            projectRoot={project.root}
            open={sendOpen}
            onOpenChange={setSendOpen}
          />
        )}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="min-w-44"
        finalFocus={focusAfterOverlay}
        onKeyDown={pickByDigit(status, () => setMenuOpen(false))}
      >
        <PropertyMenuItems {...status} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * The status of the part of the group an issue is dragged over, if the issue
 * can take it: any but its own.
 */
function dropTargetOf(event: DragEvent): IssueStatus | null {
  if (!event.dataTransfer.types.includes(ISSUE_DRAG_TYPE)) return null
  const part =
    event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drop-status]') : null
  const status = part?.dataset.dropStatus as IssueStatus | undefined
  const { issueId } = useIssueDrag.getState()
  const issue = useAppStore.getState().issues.find((entry) => entry.id === issueId)
  return status !== undefined && issue !== undefined && issue.status !== status ? status : null
}

/**
 * How the group takes an issue dragged from one of its rows. Once the drag
 * has started, every open status is listed, with issues or not, so that an
 * issue can be given any of them; the status the issue is over, if not its
 * own, is the target, and the issue dropped there takes it.
 */
function useStatusDrop() {
  const updateIssue = useAppStore((state) => state.updateIssue)
  /** Whether an issue is being dragged, and every open status is listed. */
  const [dragging, setDragging] = useState(false)
  /** The status the issue would be dropped on. */
  const [target, setTarget] = useState<IssueStatus | null>(null)
  /** How many parts of the list the drag is over. */
  const depth = useRef(0)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = useIssueDrag.subscribe(({ issueId }) => {
      clearTimeout(timer)
      if (issueId === null) {
        depth.current = 0
        setTarget(null)
        setDragging(false)
        return
      }
      // Once the drag has started, so that the rows do not move under the pointer as it starts.
      timer = setTimeout(() => setDragging(true))
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [])

  const allowDrop = (event: DragEvent) => {
    const status = dropTargetOf(event)
    setTarget(status)
    if (status === null) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }

  return {
    dragging,
    target,
    handlers: {
      onDragEnter: (event: DragEvent) => {
        if (event.dataTransfer.types.includes(ISSUE_DRAG_TYPE)) depth.current += 1
        allowDrop(event)
      },
      onDragOver: allowDrop,
      onDragLeave: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes(ISSUE_DRAG_TYPE)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setTarget(null)
      },
      onDrop: (event: DragEvent) => {
        const status = dropTargetOf(event)
        if (status === null) return
        event.preventDefault()
        const issueId = Number(event.dataTransfer.getData(ISSUE_DRAG_TYPE))
        // Here: its row moves under the other status, a new element the drag's end does not reach.
        endIssueDrag()
        updateIssue(issueId, { status })
      },
    },
  }
}

/**
 * The open issues of one status, under a header that stays at the top of the
 * group while they scroll by: the status, how many issues have it, and while
 * the pointer is on the header, a button that adds an issue with it. While an
 * issue of another status is dragged over them, they show that dropping it
 * there gives it their status.
 */
function StatusSection({
  group,
  target,
  identifierWidth,
  now,
  onAdd,
}: {
  group: IssueGroup
  target: boolean
  identifierWidth: number
  now: number
  /** Opens the new issue dialog for an issue with the status. */
  onAdd(status: IssueStatus): void
}) {
  const label = statusLabel(group.status)
  return (
    <div
      className="relative pb-1"
      data-drop-status={group.status}
      data-testid="sidebar-issue-status"
      data-status={group.status}
    >
      {/* Opaque, as the rows scroll under it. */}
      <div className="sticky top-0 z-10 bg-sidebar">
        <div className="group/header flex h-7 items-center gap-1.5 px-2 text-xs font-medium text-sidebar-foreground/70">
          <StatusIcon status={group.status} className="size-3.5" />
          <span>{label}</span>
          <span className="font-normal text-muted-foreground tabular-nums">
            {group.issues.length}
          </span>
          <button
            type="button"
            className="-mr-1 ml-auto flex aspect-square w-5 items-center justify-center rounded-md text-sidebar-foreground opacity-0 ring-sidebar-ring outline-hidden group-hover/header:opacity-100 hover:bg-sidebar-accent focus-visible:opacity-100 focus-visible:ring-2 [&>svg]:size-3.5"
            aria-label={`Add issue to ${label}`}
            // Pressing it leaves the keyboard focus where it is, which the dialog gives back.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onAdd(group.status)}
            data-testid="sidebar-issue-status-add"
          >
            <PlusIcon />
          </button>
        </div>
      </div>
      {group.issues.length > 0 && (
        <SidebarMenu className="gap-px pt-0.5" aria-label={label}>
          {group.issues.map((issue) => (
            <IssueItem key={issue.id} issue={issue} identifierWidth={identifierWidth} now={now} />
          ))}
        </SidebarMenu>
      )}
      {target && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 bottom-1 z-20 rounded-lg border-2 border-dashed border-primary/40 bg-primary/5"
          data-testid="sidebar-issue-drop"
        />
      )}
    </div>
  )
}

/**
 * Follows the pointer that pressed the group's top edge until it is let go
 * of: the edge moves as far as the pointer, the group no lower than its
 * lowest and no higher than leaves the rows above it their lowest height.
 * The height is set on the group directly as the pointer moves, and saved
 * when it is let go of.
 */
function dragGroupEdge(down: ReactPointerEvent<HTMLElement>, group: HTMLElement): void {
  const handle = down.currentTarget
  const rowsAbove = group.parentElement?.querySelector<HTMLElement>('[data-sidebar="content"]')
  const { pointerId, clientY: startY } = down
  // The pointer's events keep coming to the edge wherever the pointer goes.
  handle.setPointerCapture(pointerId)
  const startHeight = group.getBoundingClientRect().height
  const room = rowsAbove ? rowsAbove.getBoundingClientRect().height - SIDEBAR_ROWS_MIN_HEIGHT : 0
  const highest = startHeight + Math.max(0, room)
  let height: number | null = null

  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    height = draggedIssuesGroupHeight(startHeight, startY, event.clientY, highest)
    group.style.height = `${height}px`
  }
  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    handle.removeEventListener('pointermove', onMove)
    handle.removeEventListener('pointerup', onUp)
    handle.removeEventListener('pointercancel', onUp)
    delete handle.dataset.dragging
    if (height !== null) useAppStore.getState().setIssuesGroupHeight(height)
  }

  handle.dataset.dragging = ''
  handle.addEventListener('pointermove', onMove)
  handle.addEventListener('pointerup', onUp)
  handle.addEventListener('pointercancel', onUp)
}

/**
 * The group's top edge, on its border: dragging it resizes the group (see
 * {@link dragGroupEdge}), and a double click gives the group its default
 * height back. It reaches 6 pixels either side of the border, which a line
 * covers while the pointer is on the edge or drags it. Pressing it keeps the
 * keyboard focus where it is, in a terminal, say.
 */
function GroupEdge({ group }: { group: RefObject<HTMLElement | null> }) {
  const setHeight = useAppStore((state) => state.setIssuesGroupHeight)
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize Issues"
      className="group/edge absolute inset-x-0 -top-1.5 z-30 h-3 cursor-row-resize touch-none select-none"
      onPointerDown={(event) => {
        if (event.button === 0 && group.current) dragGroupEdge(event, group.current)
      }}
      onMouseDown={(event) => event.preventDefault()}
      onDoubleClick={() => setHeight(ISSUES_GROUP_HEIGHT.default)}
      data-testid="sidebar-issues-edge"
    >
      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-linear-to-r from-transparent via-foreground/25 to-transparent opacity-0 group-hover/edge:opacity-100 group-data-dragging/edge:opacity-100" />
    </div>
  )
}

/**
 * The sidebar's Issues group, at the sidebar's bottom, below the rows that
 * scroll: its title, which expands and collapses it, shows while collapsed
 * how many issues are open, and whose button opens the new issue dialog for
 * the project of what the main area shows; then the open issues, grouped by
 * status, in progress first, which scroll by themselves. Expanded, it is as
 * high as its top edge was dragged to, less in a sidebar too low to leave the
 * rows above it their lowest height.
 */
export function IssuesGroup() {
  const openIssues = useAppStore(useShallow((state) => state.issues.filter(isIssueOpen)))
  const expanded = useAppStore((state) => !state.collapsedGroups.has('issues'))
  const setGroupExpanded = useAppStore((state) => state.setGroupExpanded)
  const height = useAppStore((state) => state.issuesGroupHeight)
  const openNewIssue = useAppStore((state) => state.openNewIssue)
  const projectId = useShownProjectId()
  const drop = useStatusDrop()
  const now = useNow()
  const groups = useMemo(() => {
    const listed = issueGroups(openIssues, 'all')
    if (!drop.dragging) return listed
    return OPEN_STATUSES.map(
      (status) => listed.find((group) => group.status === status) ?? { status, issues: [] },
    )
  }, [openIssues, drop.dragging])
  const identifierWidth = useMemo(() => {
    const longest = Math.max(0, ...openIssues.map((issue) => issueIdentifier(issue.id).length))
    // `#` is slightly wider than a digit, which `ch` measures.
    return longest === 0 ? 0 : longest + 0.5
  }, [openIssues])
  const group = useRef<HTMLDivElement>(null)

  return (
    <Collapsible
      ref={group}
      render={<section />}
      open={expanded}
      onOpenChange={(open) => setGroupExpanded('issues', open)}
      // Expanded, it gives up height before the rows above it go below their lowest (see
      // `SIDEBAR_ROWS_MIN_HEIGHT`), down to its own lowest.
      className={cn(
        'relative flex flex-col border-t border-sidebar-border',
        !expanded && 'shrink-0',
      )}
      style={expanded ? { height, minHeight: ISSUES_GROUP_HEIGHT.min } : undefined}
      aria-label="Issues"
      data-testid="issues-group"
    >
      {expanded && <GroupEdge group={group} />}
      {/* Collapsed, the title sits as far from the line below it as from its own top border. */}
      <div className={cn('group/title relative shrink-0 px-2 pt-2', !expanded && 'pb-2')}>
        <GroupLabel
          name="Issues"
          expanded={expanded}
          end={
            !expanded && (
              <OpenIssueCount
                count={openIssues.length}
                className={cn('text-sidebar-foreground', HIDDEN_UNDER_GROUP_ACTION)}
                testId="issues-count"
              />
            )
          }
          testId="issues"
        />
        <SidebarGroupAction
          className={GROUP_ACTION}
          aria-label="New issue"
          // Pressing it leaves the keyboard focus where it is, which the dialog gives back.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => openNewIssue(projectId)}
          data-testid="new-issue-group-action"
        >
          <SquarePenIcon />
        </SidebarGroupAction>
      </div>
      <CollapsibleContent className="flex min-h-0 flex-1 flex-col">
        {/* A row the keyboard focus scrolls into view shows below the header over the rows. */}
        <div
          className="no-scrollbar min-h-0 flex-1 scroll-pt-7 overflow-y-auto px-2 pb-2"
          {...drop.handlers}
          data-testid="sidebar-issue-list"
        >
          {groups.length === 0 ? (
            <p className="px-2 py-1 text-sm text-muted-foreground" data-testid="no-issues">
              No issues
            </p>
          ) : (
            groups.map((entry) => (
              <StatusSection
                key={entry.status}
                group={entry}
                target={drop.target === entry.status}
                identifierWidth={identifierWidth}
                now={now}
                onAdd={(status) => openNewIssue(projectId, { status })}
              />
            ))
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
