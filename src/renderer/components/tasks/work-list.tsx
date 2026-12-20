import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  FileDiffIcon,
  GitMergeIcon,
  ListTodoIcon,
  MessageSquareIcon,
  PlayIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { focusAfterOverlay, useAppStore } from '../../store/app-store'
import {
  readyToReview,
  workItems,
  workSections,
  type WorkItem,
  type WorkSections,
} from '../../store/work-items'
import { useWorkQueue } from '../../store/work-queue-store'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { PriorityIcon } from '../issues/issue-icons'
import { contextMenuParts, DESTRUCTIVE_SUB_TRIGGER } from '../menu-parts'
import { ProjectAgentMenuEntries } from '../new-session-menu-entries'
import { AgentIcon } from '../provider-icon'
import { StateLight } from '../state-light'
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
import { MergeEntries, MergeMenu } from './merge-menu'

/** The work the list shows, in its parts (see `workItems`), as the window has it now. */
export function useWorkSections(): WorkSections {
  const issues = useAppStore((state) => state.issues)
  const projects = useAppStore((state) => state.projects)
  const worktrees = useAppStore((state) => state.worktrees)
  const sessions = useAppStore((state) => state.sessions)
  const savedSessions = useAppStore((state) => state.savedSessions)
  const jobSessions = useAppStore((state) => state.worktreeJobSessions)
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
          jobSessions,
          queued,
          sending,
        }),
      ),
    [issues, projects, worktrees, sessions, savedSessions, jobSessions, queued, sending],
  )
}

/** Starts the agent a queued issue is queued for, in a new worktree, without leaving the page. */
function start(item: WorkItem): void {
  if (item.queued === null) return
  void useAppStore.getState().sendIssueToAgent(item.issue.id, item.queued.agent.id, { show: false })
}

/** What starts a queued issue's agent, over the place its light will have. */
function StartButton({ item }: { item: WorkItem }) {
  return (
    <button
      type="button"
      onClick={() => start(item)}
      className="absolute top-1/2 left-2 flex size-6 -translate-y-1/2 cursor-default items-center justify-center rounded-full text-foreground/70 outline-none hover:bg-foreground hover:text-background focus-visible:ring-2 focus-visible:ring-ring/50"
      aria-label="Start"
      data-testid="work-start"
    >
      <span className="flex size-4.5 items-center justify-center rounded-full border-[1.5px] border-current">
        <PlayIcon className="size-2 translate-x-[0.5px] fill-current" />
      </span>
    </button>
  )
}

/**
 * What a row starts with, in a place as wide whatever it holds, so that the
 * titles line up: its light, or once done a tick; in the queue, nothing, as
 * the button that starts it goes there, until a spinner while its worktree
 * is being created.
 */
function Lead({ item, sending }: { item: WorkItem; sending: boolean }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
      {item.stage === 'queued' ? (
        sending && <Spinner className="size-3 text-muted-foreground" />
      ) : item.state !== null ? (
        <StateLight state={item.state} />
      ) : (
        <CheckIcon className="size-3.5 text-muted-foreground/70" />
      )}
    </span>
  )
}

/** What a queued issue's context menu holds: Start, the agents to queue it for instead, and taking it out. */
function QueuedMenuEntries({ item }: { item: WorkItem }) {
  return (
    <>
      <ContextMenuItem onClick={() => start(item)} data-testid="work-menu-start">
        <PlayIcon />
        Start
      </ContextMenuItem>
      <ContextMenuSub>
        <ContextMenuSubTrigger data-testid="work-menu-agent">
          <BotIcon />
          Agent
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-auto min-w-56">
          <ChatAgentMenuEntries
            components={contextMenuParts}
            testId="work-menu-agent"
            failure="Could not queue the issue."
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
        Remove from queue
      </ContextMenuItem>
    </>
  )
}

/**
 * What the context menu of an issue whose agent started holds: Review, which
 * opens its changes (`onReview`); Merge, the agents to merge its worktree
 * with (see `MergeEntries`); and Discard, the agents to delete the worktree
 * with, and its branches, without merging, after which the issue is no
 * longer in progress.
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
  const deleteWorktree = useAppStore((state) => state.deleteWorktree)
  return (
    <>
      <ContextMenuItem onClick={() => onReview(item)} data-testid="work-menu-review">
        <FileDiffIcon />
        Review
      </ContextMenuItem>
      <ContextMenuSub>
        <ContextMenuSubTrigger data-testid="work-menu-merge">
          <GitMergeIcon />
          Merge
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-auto min-w-56">
          <MergeEntries
            item={item}
            worktreePath={worktreePath}
            components={contextMenuParts}
            testId="work-menu-merge-agent"
          />
        </ContextMenuSubContent>
      </ContextMenuSub>
      <ContextMenuSeparator />
      <ContextMenuSub>
        <ContextMenuSubTrigger
          className={DESTRUCTIVE_SUB_TRIGGER}
          data-variant="destructive"
          data-testid="work-menu-discard"
        >
          <Trash2Icon />
          Discard
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-auto min-w-56">
          <ProjectAgentMenuEntries
            components={contextMenuParts}
            projectRoot={item.projectRoot}
            onSelect={(agentId) => void deleteWorktree(item.projectRoot, worktreePath, agentId)}
            testId="work-menu-discard-agent"
            failure="Could not start a session."
          />
        </ContextMenuSubContent>
      </ContextMenuSub>
    </>
  )
}

/**
 * An issue's row: its light, its title, and at its end its project and the
 * agent it is queued for or that works on it, in the queue after how much
 * it matters; a queued issue's has the button that starts it where the
 * light will be, beside the row's own button, which it cannot be inside. An
 * issue whose agent stopped with work for the user to take over (see
 * `readyToReview`) is a card: its row, and under its title what merges its
 * worktree and what opens its changes (`onReview`). A click on the row, or
 * on the card but its buttons, opens the issue's panel from the row
 * (`onOpen`, see `WorkPanel`); its context menu has what can be done with
 * it: in the queue, start it, queue it for another agent or take it out;
 * once started, review, merge or discard its work (see
 * `StartedMenuEntries`). A done issue's row has no menu.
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
  const [menuOpen, setMenuOpen] = useState(false)
  const sending = useAppStore((state) => state.sendingIssues.includes(item.issue.id))
  const done = item.stage === 'done'
  const card = readyToReview(item)
  const rowButton = useRef<HTMLButtonElement>(null)
  const row = {
    className: card
      ? 'group/row relative -mx-px my-1 rounded-xl border bg-card hover:border-foreground/15 data-popup-open:border-foreground/25'
      : 'group/row relative',
    [WORK_ROW]: item.issue.id,
    'data-testid': card ? 'work-card' : undefined,
  }
  const content = (
    <>
      <button
        ref={rowButton}
        type="button"
        className={cn(
          'flex h-8 w-full cursor-default items-center gap-3 px-3 text-left outline-none focus-visible:ring-1 focus-visible:ring-ring/50',
          card
            ? 'rounded-t-[11px]'
            : 'rounded-lg group-hover/row:bg-muted/50 focus-visible:bg-muted data-popup-open:bg-muted',
        )}
        onClick={(event) => onOpen(item, event.currentTarget)}
        data-popup-open={(menuOpen && !card) || undefined}
        data-testid="work-row"
        data-issue-id={item.issue.id}
        data-stage={item.stage}
        data-state={item.state ?? undefined}
      >
        <Lead item={item} sending={sending} />
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-sm',
            done && 'text-muted-foreground',
            card && 'font-medium',
          )}
          data-user-text=""
        >
          {item.issue.title}
        </span>
        <span className="flex max-w-[45%] shrink-0 items-center gap-2.5 text-[13px] text-muted-foreground">
          {item.stage === 'queued' && item.issue.priority !== 0 && (
            <PriorityIcon priority={item.issue.priority} />
          )}
          <span className="min-w-0 truncate" data-user-text="">
            {item.projectName}
          </span>
          {item.agent !== null && (
            <AgentIcon
              toolId={item.agent.toolId}
              providerId={item.agent.providerId}
              className="size-4 shrink-0"
            />
          )}
        </span>
      </button>
      {item.stage === 'queued' && !sending && <StartButton item={item} />}
      {card && (
        // A click between the buttons is the card's, as on its row.
        <div
          className="flex items-center gap-2 ps-10 pe-3 pt-0.5 pb-3"
          onClick={(event) => {
            if (event.target === event.currentTarget && rowButton.current !== null)
              onOpen(item, rowButton.current)
          }}
        >
          <MergeMenu
            item={item}
            align="start"
            testId="work-card-merge-agent"
            trigger={<Button size="sm" data-testid="work-card-merge" />}
          >
            Merge
            <ChevronDownIcon data-icon="inline-end" />
          </MergeMenu>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onReview(item)}
            data-testid="work-card-review"
          >
            Review
          </Button>
        </div>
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
  const waiting = useWorkSections().needsYou.length
  const label = to === 'work' ? 'Work' : 'Chat'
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

/** What opens an issue's changes, from its card's Review or its menu's. */
export type ReviewWork = (item: WorkItem) => void

/**
 * The Tasks page's list of the work: this computer's issues once handed
 * to an agent (see `workItems`), by whose move it is. What waits on the
 * user leads, then what agents work on, then the queue, then the latest
 * done; the parts are apart by room alone. The window's top row over it
 * holds what sets how many issues the queue starts by itself (see
 * `AutoStartMenu`), and then `top`; a click on a row calls `onOpen`,
 * Review on a card or in a row's menu `onReview`.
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
      aria-label="Work"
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
        <div className="flex flex-col gap-4 px-3 pt-1 pb-8">
          {parts.map(
            ([stage, items]) =>
              items.length > 0 && (
                <div key={stage} className="flex flex-col" data-testid={`work-${stage}`}>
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
