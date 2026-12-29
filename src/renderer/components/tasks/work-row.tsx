import {
  ArrowDown01Icon,
  BotIcon,
  Cancel01Icon,
  Delete02Icon,
  FileDiffIcon,
  FolderXIcon,
  ListPlusIcon,
  PlayIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { memo, type ReactNode } from 'react'
import type { Project } from '../../../shared/ipc'
import { isCompleted, type Issue } from '../../../shared/issues'
import { queuedAgent } from '../../lib/agent-choices'
import { useMessages } from '../../lib/messages'
import { stateDescription } from '../../lib/session-state'
import { cn } from '../../lib/utils'
import { focusAfterOverlay, isBeingDeleted, useAppStore } from '../../store/app-store'
import type { WorkItem } from '../../store/work-items'
import { useWorkQueue, type QueuedAgent } from '../../store/work-queue-store'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { Icon } from '../icon'
import { StatusIcon } from '../issues/issue-icons'
import { MergeSubmenu } from '../merge-menu-entries'
import { contextMenuParts } from '../menu-parts'
import { ProjectGlyph } from '../project-glyph'
import { ScrollingText } from '../scrolling-text'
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
import { rowOf, WORK_ROW } from './fly'
import { DoneButton } from './done-button'
import { MergeMenu } from './merge-menu'
import { queueIssue, QueueMenu, QueueMenuEntries } from './queue-menu'
import { TaskAgentName } from './task-agent-name'
import { COUNT_COLORS, ReviewCounts, useReadyWork } from './work-changes'

/** What a click on an issue's row calls, with the issue's id. */
export type PickIssue = (issueId: number) => void

/** Starts the agent a queued issue is queued for, in a new worktree, without leaving the page. */
function start(item: WorkItem): void {
  if (item.queued === null) return
  void useAppStore.getState().sendIssueToAgent(item.issue.id, item.queued.agent.id, { show: false })
}

/** What a queued issue's context menu holds: Start, the agents to queue it for instead, and taking it out. */
function QueuedMenuEntries({ item }: { item: WorkItem }) {
  const t = useMessages()
  return (
    <>
      <ContextMenuItem onClick={() => start(item)} data-testid="work-menu-start">
        <Icon icon={PlayIcon} />
        {t.tasks.start}
      </ContextMenuItem>
      <ContextMenuSub>
        <ContextMenuSubTrigger data-testid="work-menu-agent">
          <Icon icon={BotIcon} />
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
        <Icon icon={Cancel01Icon} />
        {t.tasks.removeFromQueue}
      </ContextMenuItem>
    </>
  )
}

/**
 * What the context menu of an issue whose agent started holds: Review, which
 * shows its changes in their tab; Merge, as its worktree's Merge in the
 * sidebar (see `MergeSubmenu`), though without the agent's session showing;
 * and Discard, which deletes the worktree and its branches without merging,
 * asking first when that would lose work (see `deleteWorktree`), after which
 * the issue is no longer in progress. Once its work is `merged`, Done alone,
 * as its row's button (see `DoneButton`).
 */
function StartedMenuEntries({
  projectRoot,
  worktreePath,
  merged,
}: {
  projectRoot: string
  worktreePath: string
  merged: boolean
}) {
  const t = useMessages()
  const showChanges = useAppStore((state) => state.showChanges)
  const deleteWorktree = useAppStore((state) => state.deleteWorktree)
  if (merged) {
    return (
      <ContextMenuItem
        onClick={() => void deleteWorktree(projectRoot, worktreePath, 'done')}
        data-testid="work-menu-done"
      >
        <Icon icon={Tick02Icon} />
        {t.worktrees.done}
      </ContextMenuItem>
    )
  }
  return (
    <>
      <ContextMenuItem
        onClick={() => showChanges(projectRoot, worktreePath)}
        data-testid="work-menu-review"
      >
        <Icon icon={FileDiffIcon} />
        {t.worktrees.review}
      </ContextMenuItem>
      <MergeSubmenu
        components={contextMenuParts}
        projectRoot={projectRoot}
        worktreePath={worktreePath}
        testId="work-menu-merge"
        agentTestId="work-menu-merge-agent"
        showSession={false}
      />
      <ContextMenuSeparator />
      <ContextMenuItem
        variant="destructive"
        onClick={() => void deleteWorktree(projectRoot, worktreePath, 'discard')}
        data-testid="work-menu-discard"
      >
        <Icon icon={Delete02Icon} />
        {t.worktrees.discard}
      </ContextMenuItem>
    </>
  )
}

/** The project of an issue, by its icon and its name, or that it has none. */
function ProjectTag({ project, className }: { project: Project | null; className?: string }) {
  const t = useMessages()
  return (
    <span
      className={cn('flex min-w-0 items-center gap-1.5', className)}
      data-testid="work-row-project"
    >
      {project === null ? (
        <Icon icon={FolderXIcon} aria-hidden className="size-3.5 shrink-0" />
      ) : (
        <ProjectGlyph icon={project.icon} className="size-3.5" />
      )}
      <span className="truncate" data-user-text={project === null ? undefined : ''}>
        {project?.name ?? t.common.noProject}
      </span>
    </span>
  )
}

/**
 * An issue's row: where it is (`lead`), its title, which scrolls, cut off,
 * while the pointer is on the row (see `ScrollingText`), and at its end what
 * there is to tell of it (`end`), in whose place what can be done with it at
 * once (`action`) shows while the row is pointed at, or has the keyboard; and
 * on a second line, where it has one, what is `under` its title. `said` is
 * what of all that only shows, for screen readers. A click on the row but
 * that shows the issue beside the list (`onPick`); `menu` is its context
 * menu. While its worktree is being deleted (`deleting`), it is grey, and
 * takes nothing from the pointer or the keyboard.
 */
function Row({
  issue,
  shown,
  quiet = false,
  deleting = false,
  lead,
  said,
  end,
  action,
  under,
  menu,
  onPick,
  ...data
}: {
  issue: Issue
  /** Whether the issue is the one beside the list. */
  shown: boolean
  /** Whether its title is muted, as that of a completed issue. */
  quiet?: boolean
  deleting?: boolean
  lead: ReactNode
  said: string
  end: ReactNode
  action: ReactNode
  under?: ReactNode
  menu: ReactNode
  onPick: PickIssue
  'data-stage': string
  'data-state'?: string
}) {
  const t = useMessages()
  const row = {
    className: cn(
      // Laid out once it comes near the list's view, as a list can have hundreds
      // of them, and as high before that as after.
      'group/row relative flex shrink-0 gap-2 rounded-lg px-2 text-[0.8125rem] [content-visibility:auto]',
      under === undefined ? 'h-7.5 items-center' : 'h-12.5 py-1.5',
      shown
        ? 'bg-accent'
        : 'hover:bg-muted/60 has-focus-visible:bg-muted data-popup-open:bg-muted has-data-popup-open:bg-muted',
      deleting && 'opacity-50',
    ),
    inert: deleting,
    'data-scroll-scope': '',
    [WORK_ROW]: issue.id,
  }
  const line = (
    <>
      <button
        type="button"
        // What it takes a click on is all of the row.
        className="min-w-0 flex-1 cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-1 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
        onClick={() => onPick(issue.id)}
        aria-current={shown || undefined}
        data-testid="work-row"
        data-issue-id={issue.id}
        {...data}
      >
        <ScrollingText
          className={cn('block', quiet && 'text-muted-foreground')}
          fade="1.25rem"
          data-user-text=""
        >
          {issue.title}
        </ScrollingText>
        <span className="sr-only">{said}</span>
        {!isCompleted(issue.status) && issue.priority !== 0 && (
          <span className="sr-only">
            {t.issues.priorityIs(t.issues.priorities[issue.priority])}
          </span>
        )}
      </button>
      {end !== null && (
        <span
          className={cn(
            'flex shrink-0 items-center text-xs text-muted-foreground',
            action !== null &&
              'group-hover/row:hidden group-has-focus-visible/row:hidden group-has-data-popup-open/row:hidden',
          )}
        >
          {end}
        </span>
      )}
      {action !== null && (
        // Out of sight it is where it shows, for Tab to go to, and for its menu
        // to stay put as it closes.
        <span className="absolute right-2 flex opacity-0 group-hover/row:contents group-has-focus-visible/row:contents group-has-data-popup-open/row:contents">
          {action}
        </span>
      )}
    </>
  )
  const content = (
    <>
      <span className="flex h-5 w-4 shrink-0 items-center justify-center" aria-hidden>
        {lead}
      </span>
      {under === undefined ? (
        line
      ) : (
        <div className="min-w-0 flex-1">
          <div className="flex h-5 items-center gap-2">{line}</div>
          {/* Where its two do not fit, the longer one gives way first, until each has half. */}
          <div className="mt-0.5 grid h-4 grid-cols-[minmax(0,max-content)_minmax(0,max-content)] items-center justify-between gap-3 text-xs text-muted-foreground">
            {under}
          </div>
        </div>
      )}
    </>
  )
  if (menu === null) return <div {...row}>{content}</div>
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div />} {...row}>
        {content}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-auto min-w-52 [app-region:no-drag]"
        finalFocus={focusAfterOverlay}
      >
        {menu}
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * The row of an issue handed to an agent: its agent's light, or its `place`
 * in the queue, or a spinner while its worktree is being created or deleted;
 * its title; at its end how many lines its worktree adds and removes, once
 * its agent stopped with changes to take over (see `useReadyWork`), else how
 * long it has been where it is (see `WorkItem.since`); and under that, its
 * agent (see `TaskAgentName`), and at the end its project. What can be done
 * with it at once is to merge its worktree, once that is merged, to be done
 * with it, or in the queue, to start it; its context menu has all there is:
 * in the queue, start it, queue it for another agent or take it out; once
 * started, review, merge or discard its work, or be done with it (see
 * `StartedMenuEntries`).
 */
export function HandedRow({
  item,
  place,
  shown,
  onPick,
}: {
  item: WorkItem
  place: number
  shown: boolean
  onPick: PickIssue
}) {
  const t = useMessages()
  const { issue, project, projectRoot, stage, state, worktree, agent, since } = item
  const sending = useAppStore((app) => app.sendingIssues.includes(issue.id))
  const deleting = useAppStore((app) => isBeingDeleted(app, worktree?.path ?? null))
  const ready = useReadyWork(projectRoot, worktree?.path ?? null, state)
  const merged = ready === 'merged'
  const files = merged ? null : ready
  const counted = files?.some((file) => file.added > 0 || file.removed > 0) === true
  return (
    <Row
      issue={issue}
      shown={shown}
      deleting={deleting}
      onPick={onPick}
      data-stage={stage}
      data-state={state ?? undefined}
      lead={
        sending || deleting ? (
          <Spinner className="size-3 text-muted-foreground" />
        ) : state !== null ? (
          <StateLight state={state} />
        ) : (
          <span className="text-xs text-muted-foreground tabular-nums">{place}</span>
        )
      }
      said={state === null ? t.tasks.queued : stateDescription(state, null)}
      end={
        deleting ? (
          <span data-testid="work-row-deleting">{t.worktrees.deleting}</span>
        ) : files !== null && counted ? (
          <span className={COUNT_COLORS} data-testid="work-row-counts">
            <ReviewCounts files={files} />
          </span>
        ) : since === null ? null : (
          <TimeAgo at={since} testId="work-row-time" />
        )
      }
      action={
        worktree !== null && merged ? (
          <DoneButton
            projectRoot={projectRoot}
            worktreePath={worktree.path}
            trigger={<Button size="xs" className="relative px-2.5" data-testid="work-done" />}
          />
        ) : worktree !== null && files !== null ? (
          <MergeMenu
            projectRoot={projectRoot}
            worktreePath={worktree.path}
            align="end"
            testId="work-merge-agent"
            trigger={<Button size="xs" className="relative px-2.5" data-testid="work-merge" />}
            chevron={<Icon icon={ArrowDown01Icon} data-icon="inline-end" />}
          />
        ) : stage === 'queued' && !sending ? (
          <Button
            variant="outline"
            size="xs"
            className="relative px-2.5"
            onClick={() => start(item)}
            data-testid="work-start"
          >
            <Icon icon={PlayIcon} data-icon="inline-start" className="size-2.5 fill-current" />
            {t.tasks.start}
          </Button>
        ) : null
      }
      under={
        <>
          {agent !== null && (
            <span className="flex min-w-0 items-center gap-1.5" data-testid="work-row-agent">
              <TaskAgentName item={item} brief />
            </span>
          )}
          <ProjectTag project={project} className="col-start-2" />
        </>
      }
      menu={
        worktree === null ? (
          <QueuedMenuEntries item={item} />
        ) : (
          <StartedMenuEntries
            projectRoot={projectRoot}
            worktreePath={worktree.path}
            merged={merged}
          />
        )
      }
    />
  )
}

/**
 * The row of an issue no agent has: its status, its title, and its project.
 * An issue to do can be added to the queue from its row, unless it has no
 * project, where its agent would work.
 */
export const IssueRow = memo(function IssueRow({
  issue,
  project,
  shown,
  onPick,
}: {
  issue: Issue
  project: Project | null
  shown: boolean
  onPick: PickIssue
}) {
  const t = useMessages()
  const completed = isCompleted(issue.status)
  const queueable = !completed && project !== null
  const queue = (agent: QueuedAgent) =>
    queueIssue(issue.id, agent, () => rowOf(issue.id)?.querySelector('button'))
  return (
    <Row
      issue={issue}
      shown={shown}
      quiet={completed}
      onPick={onPick}
      data-stage={completed ? issue.status : 'todo'}
      lead={
        issue.status === 'done' ? (
          <Icon icon={Tick02Icon} className="size-3.5 text-muted-foreground/70" />
        ) : issue.status === 'canceled' ? (
          <Icon icon={Cancel01Icon} className="size-3.5 text-muted-foreground/70" />
        ) : (
          <StatusIcon status={issue.status} className="size-3.5 opacity-70" />
        )
      }
      said={t.issues.statusIs(t.issues.statuses[issue.status])}
      end={<ProjectTag project={project} className="max-w-28" />}
      action={
        queueable ? (
          <QueueMenu
            size="xs"
            align="end"
            className="relative"
            onPick={queue}
            testId="work-queue"
          />
        ) : null
      }
      menu={
        queueable ? (
          <ContextMenuSub>
            <ContextMenuSubTrigger data-testid="work-menu-queue">
              <Icon icon={ListPlusIcon} />
              {t.tasks.addToQueue}
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-auto min-w-56">
              <QueueMenuEntries
                components={contextMenuParts}
                onPick={queue}
                testId="work-menu-queue-agent"
              />
            </ContextMenuSubContent>
          </ContextMenuSub>
        ) : null
      }
    />
  )
})
