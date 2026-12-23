import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  FileDiffIcon,
  ListTodoIcon,
  MessageSquareIcon,
  PlayIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useMessages } from '../../lib/messages'
import { projectHue } from '../../lib/project-badge'
import { cn } from '../../lib/utils'
import type { ChangedFile } from '../../lib/worktree-changes'
import { focusAfterOverlay, isBeingDeleted, useAppStore } from '../../store/app-store'
import { workItems, workSections, type WorkItem, type WorkSections } from '../../store/work-items'
import { useWorkQueue } from '../../store/work-queue-store'
import { listedSessions } from '../../store/worktree-rows'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { PriorityIcon } from '../issues/issue-icons'
import { MergeSubmenu } from '../merge-menu-entries'
import { contextMenuParts } from '../menu-parts'
import { ProjectBadge } from '../project-badge'
import { AgentIcon } from '../provider-icon'
import { StateLight } from '../state-light'
import { TimeAgo } from '../time-ago'
import { Button } from '../ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '../ui/context-menu'
import { Spinner } from '../ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { AutoStartMenu } from './auto-start-menu'
import { queuedAgent } from './chat-parts'
import { WORK_ROW, WORK_SCROLL } from './fly'
import { MergeMenu } from './merge-menu'
import { COUNT_COLORS, ReviewCounts, useFilesToReview } from './work-changes'

/** The work the list shows, in its parts (see `workItems`), as the window has it now. */
export function useWorkSections(): WorkSections {
  const issues = useAppStore((state) => state.issues)
  const projects = useAppStore((state) => state.projects)
  const worktrees = useAppStore((state) => state.worktrees)
  const sessions = useAppStore(useShallow((state) => listedSessions(state).sessions))
  const savedSessions = useAppStore(useShallow((state) => listedSessions(state).savedSessions))
  const sending = useAppStore((state) => state.sendingIssues)
  const queued = useWorkQueue((state) => state.queued)
  return useMemo(
    () =>
      workSections(
        workItems({
          issues,
          projects,
          worktrees,
          sessions,
          savedSessions,
          queued,
          sending,
        }),
      ),
    [issues, projects, worktrees, sessions, savedSessions, queued, sending],
  )
}

/** Starts the agent a queued issue is queued for, in a new worktree, without leaving the page. */
function start(item: WorkItem): void {
  if (item.queued === null) return
  void useAppStore.getState().sendIssueToAgent(item.issue.id, item.queued.agent.id, { show: false })
}

/** What starts a queued issue's agent. */
function StartButton({ item }: { item: WorkItem }) {
  const t = useMessages()
  return (
    <Button
      variant="outline"
      size="xs"
      className="px-2.5"
      onClick={() => start(item)}
      data-testid="work-start"
    >
      <PlayIcon data-icon="inline-start" className="size-2.5 fill-current" />
      {t.tasks.start}
    </Button>
  )
}

/**
 * What merges an issue's worktree, and what opens its changes (`onReview`),
 * saying how many lines the `files` it changed add and remove (see
 * `ReviewCounts`).
 */
function MergeReview({
  item,
  files,
  onReview,
}: {
  item: WorkItem
  files: readonly ChangedFile[]
  onReview: ReviewWork
}) {
  const t = useMessages()
  return (
    <>
      <MergeMenu
        item={item}
        align="start"
        testId="work-merge-agent"
        trigger={<Button size="xs" className="px-2.5" data-testid="work-merge" />}
        chevron={<ChevronDownIcon data-icon="inline-end" />}
      />
      <Button
        variant="outline"
        size="xs"
        className={cn('px-2.5', COUNT_COLORS)}
        onClick={() => onReview(item)}
        data-testid="work-review"
      >
        {t.worktrees.review}
        <ReviewCounts files={files} />
      </Button>
    </>
  )
}

/**
 * The ring of the light at the corner of a row's badge, which sets it off
 * from the badge: the page's color, with the row's highlight laid over it
 * while the row has one, as it is see-through.
 */
const CORNER_RING =
  'bg-background group-hover/row:shadow-[inset_0_0_0_8px_color-mix(in_oklab,var(--muted)_50%,transparent)] in-focus-visible:bg-muted in-data-popup-open:bg-muted'

/**
 * How a row lays out what it starts with: its badge, and after it its title,
 * on a first line as high as the badge. The issue's panel, which opens over
 * the row, starts the same way (see `WorkPanel`), so that neither moves.
 */
export const ROW_LAYOUT = 'flex items-start gap-3 px-2.5 py-2'

/**
 * From a row's start to its title's, where what is under the title starts
 * too: the row's padding, its badge and the gap after it.
 */
export const TITLE_INDENT = 54

/** The weight of an issue's title on its row: heavier while the issue waits on the user. */
export const titleWeight = (item: WorkItem): string =>
  item.stage === 'needs-you' ? 'font-medium' : 'font-normal'

/**
 * What an issue's row starts with: its project's badge, and at the badge's
 * corner its agent's light, a spinner while its worktree is being created or
 * deleted, or once done a tick. `ring` is the corner's ring, of the color
 * behind the badge, which is the page's unless given.
 */
export function RowBadge({ item, ring = 'bg-background' }: { item: WorkItem; ring?: string }) {
  const sending = useAppStore((state) => state.sendingIssues.includes(item.issue.id))
  const deleting = useAppStore((state) => isBeingDeleted(state, item.worktree?.path ?? null))
  const done = item.stage === 'done'
  const corner =
    sending || deleting ? (
      <Spinner className="size-3 text-muted-foreground" />
    ) : item.state !== null ? (
      <StateLight state={item.state} />
    ) : done ? (
      <CheckIcon className="size-3 text-muted-foreground" />
    ) : null
  return (
    <span className="relative shrink-0">
      <ProjectBadge
        name={item.projectName}
        hue={projectHue(item.issue.projectId ?? item.projectRoot)}
        className={cn((done || deleting) && 'opacity-50')}
      />
      {corner !== null && (
        <span
          className={cn(
            'absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full',
            ring,
          )}
        >
          {corner}
        </span>
      )}
    </span>
  )
}

/** What a queued issue's context menu holds: Start, the agents to queue it for instead, and taking it out. */
function QueuedMenuEntries({ item }: { item: WorkItem }) {
  const t = useMessages()
  return (
    <>
      <ContextMenuItem onClick={() => start(item)} data-testid="work-menu-start">
        <PlayIcon />
        {t.tasks.start}
      </ContextMenuItem>
      <ContextMenuSub>
        <ContextMenuSubTrigger data-testid="work-menu-agent">
          <BotIcon />
          {t.common.agent}
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-auto min-w-56">
          <ChatAgentMenuEntries
            components={contextMenuParts}
            testId="work-menu-agent"
            failure={t.tasks.couldNotQueue}
            onSelect={(agentId) => {
              const agent = queuedAgent(agentId)
              if (agent !== null) useWorkQueue.getState().setAgent(item.issue.id, agent)
            }}
          />
        </ContextMenuSubContent>
      </ContextMenuSub>
      <ContextMenuSeparator />
      <ContextMenuItem
        onClick={() => useWorkQueue.getState().dequeue(item.issue.id)}
        data-testid="work-menu-dequeue"
      >
        <XIcon />
        {t.tasks.removeFromQueue}
      </ContextMenuItem>
    </>
  )
}

/**
 * What the context menu of an issue whose agent started holds: Review, which
 * opens its changes (`onReview`); Merge, as its worktree's Merge in the
 * sidebar (see `MergeSubmenu`), though without the agent's session showing;
 * and Discard, which deletes the
 * worktree and its branches without merging, asking first when that would
 * lose work (see `deleteWorktree`), after which the issue is no longer in
 * progress.
 */
function StartedMenuEntries({
  item,
  worktreePath,
  onReview,
}: {
  item: WorkItem
  worktreePath: string
  onReview: ReviewWork
}) {
  const t = useMessages()
  const deleteWorktree = useAppStore((state) => state.deleteWorktree)
  return (
    <>
      <ContextMenuItem onClick={() => onReview(item)} data-testid="work-menu-review">
        <FileDiffIcon />
        {t.worktrees.review}
      </ContextMenuItem>
      <MergeSubmenu
        components={contextMenuParts}
        projectRoot={item.projectRoot}
        worktreePath={worktreePath}
        testId="work-menu-merge"
        agentTestId="work-menu-merge-agent"
        showSession={false}
      />
      <ContextMenuSeparator />
      <ContextMenuItem
        variant="destructive"
        onClick={() => void deleteWorktree(item.projectRoot, worktreePath, 'discard')}
        data-testid="work-menu-discard"
      >
        <Trash2Icon />
        {t.worktrees.discard}
      </ContextMenuItem>
    </>
  )
}

/**
 * An issue's row: its project's badge, with at its corner its agent's light,
 * a spinner while its worktree is being created, or once done a tick; its
 * title; and at its end its priority, unless it has none or is done, the
 * agent it is queued for or that works on it, and how long it has been where
 * it is (see `WorkItem.since`). Under its title, a queued issue's row has
 * what starts it, and that of an issue whose agent stopped with changes to
 * take over (see `useFilesToReview`) what merges its worktree and what opens
 * its changes (`onReview`), beside the row's own button, which they cannot
 * be inside. A click on the row but its buttons opens the issue's panel from
 * the row (`onOpen`, see `WorkPanel`); its context menu has what can be done
 * with it: in the queue, start it, queue it for another agent or take it
 * out; once started, review, merge or discard its work (see
 * `StartedMenuEntries`). A done issue's row has no menu. While its worktree
 * is being deleted, the row stays as it was, grey, but for a spinner in the
 * place of the light and Deleting… at its end, and takes nothing from the
 * pointer or the keyboard.
 */
function WorkRow({
  item,
  onOpen,
  onReview,
}: {
  item: WorkItem
  onOpen: OpenWork
  onReview: ReviewWork
}) {
  const t = useMessages()
  const [menuOpen, setMenuOpen] = useState(false)
  const sending = useAppStore((state) => state.sendingIssues.includes(item.issue.id))
  const deleting = useAppStore((state) => isBeingDeleted(state, item.worktree?.path ?? null))
  const done = item.stage === 'done'
  const files = useFilesToReview(item)
  const buttons =
    files !== null ? (
      <MergeReview item={item} files={files} onReview={onReview} />
    ) : item.stage === 'queued' && !sending ? (
      <StartButton item={item} />
    ) : null
  const row = { className: 'group/row relative', inert: deleting, [WORK_ROW]: item.issue.id }
  const content = (
    <>
      <button
        type="button"
        className={cn(
          ROW_LAYOUT,
          'w-full cursor-default rounded-xl text-left outline-none group-hover/row:bg-muted/50 focus-visible:bg-muted focus-visible:ring-1 focus-visible:ring-ring/50 data-popup-open:bg-muted',
        )}
        onClick={(event) => onOpen(item, event.currentTarget)}
        data-popup-open={menuOpen || undefined}
        data-testid="work-row"
        data-issue-id={item.issue.id}
        data-stage={item.stage}
        data-state={item.state ?? undefined}
      >
        <RowBadge item={item} ring={CORNER_RING} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex h-8 items-center gap-3">
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-sm',
                titleWeight(item),
                (done || deleting) && 'text-muted-foreground',
              )}
              data-user-text=""
            >
              {item.issue.title}
            </span>
            <span className="sr-only" data-user-text="">
              {item.projectName}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              {!done && item.issue.priority !== 0 && (
                <>
                  <PriorityIcon
                    priority={item.issue.priority}
                    className={cn('size-3.5', deleting && 'opacity-50')}
                  />
                  <span className="sr-only">
                    {t.issues.priorityIs(t.issues.priorities[item.issue.priority])}
                  </span>
                </>
              )}
              {item.agent !== null && (
                <AgentIcon
                  toolId={item.agent.toolId}
                  providerId={item.agent.providerId}
                  className={cn('size-3.5', deleting && 'opacity-50')}
                />
              )}
              {deleting ? (
                <span className="text-xs text-muted-foreground" data-testid="work-row-deleting">
                  {t.worktrees.deleting}
                </span>
              ) : (
                item.since !== null && <TimeAgo at={item.since} testId="work-row-time" />
              )}
            </span>
          </span>
          {/* Room for the buttons over it. */}
          {buttons !== null && <span aria-hidden className="mt-0.5 h-6" />}
        </span>
      </button>
      {buttons !== null && (
        <span
          className={cn('absolute bottom-2 flex items-center gap-1.5', deleting && 'opacity-50')}
          style={{ left: TITLE_INDENT }}
        >
          {buttons}
        </span>
      )}
    </>
  )
  if (done) return <div {...row}>{content}</div>
  return (
    <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <ContextMenuTrigger render={<div />} {...row}>
        {content}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-auto min-w-52 [app-region:no-drag]"
        finalFocus={focusAfterOverlay}
      >
        {item.worktree === null ? (
          <QueuedMenuEntries item={item} />
        ) : (
          <StartedMenuEntries item={item} worktreePath={item.worktree.path} onReview={onReview} />
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * Where the page has room for one side only, what shows the other: from
 * the chat, the work, with how many issues wait on the user; from the work,
 * the chat. Gone where both show.
 */
export function SideToggle({ to, onClick }: { to: 'chat' | 'work'; onClick(): void }) {
  const t = useMessages()
  const waiting = useWorkSections().needsYou.length
  const label = to === 'work' ? t.tasks.work : t.tasks.chat
  const counted = to === 'work' && waiting > 0
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size={counted ? 'sm' : 'icon-sm'}
            className="shrink-0 [app-region:no-drag] @min-[860px]/tasks:hidden"
            onClick={onClick}
            aria-label={label}
            data-testid={`tasks-show-${to}`}
          />
        }
      >
        {to === 'chat' ? (
          <MessageSquareIcon />
        ) : (
          <ListTodoIcon data-icon={counted ? 'inline-start' : undefined} />
        )}
        {counted && <span className="tabular-nums">{waiting}</span>}
      </TooltipTrigger>
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  )
}

/** What a click on an issue's row of the work list calls, with the row's button. */
export type OpenWork = (item: WorkItem, row: HTMLElement) => void

/** What opens an issue's changes, from its row's Review or its menu's. */
export type ReviewWork = (item: WorkItem) => void

/**
 * The Tasks page's list of the work: this computer's issues once handed
 * to an agent (see `workItems`), by whose move it is. What waits on the
 * user leads, then what agents work on, then the queue, then the latest
 * done; the parts are apart by room alone. The window's top row over it
 * holds what sets how many issues the queue starts by itself (see
 * `AutoStartMenu`), and then `top`; a click on a row calls `onOpen`,
 * Review on a row or in its menu `onReview`.
 */
export function WorkList({
  className,
  top,
  onOpen,
  onReview,
}: {
  className?: string
  top?: ReactNode
  onOpen: OpenWork
  onReview: ReviewWork
}) {
  const t = useMessages()
  const sections = useWorkSections()
  const parts = [
    ['needs-you', sections.needsYou],
    ['working', sections.working],
    ['queued', sections.queued],
    ['done', sections.done],
  ] as const
  return (
    <section
      className={cn('flex min-h-0 min-w-0 flex-col', className)}
      aria-label={t.tasks.work}
      data-testid="work-list"
    >
      <header className="flex h-11.5 shrink-0 items-center justify-end gap-1 pr-[calc(--spacing(2.5)+var(--window-controls-width))] pl-2.5 [app-region:drag]">
        <AutoStartMenu />
        {top}
      </header>
      <div
        className="min-h-0 flex-1 overflow-y-auto"
        {...{ [WORK_SCROLL]: '' }}
        data-testid="work-scroll"
      >
        <div className="flex flex-col gap-4 px-2 pt-1 pb-8">
          {parts.map(
            ([stage, items]) =>
              items.length > 0 && (
                <div key={stage} className="flex flex-col gap-px" data-testid={`work-${stage}`}>
                  {items.map((item) => (
                    <WorkRow key={item.issue.id} item={item} onOpen={onOpen} onReview={onReview} />
                  ))}
                </div>
              ),
          )}
        </div>
      </div>
    </section>
  )
}
