import { ListPlusIcon } from 'lucide-react'
import { memo } from 'react'
import { flushSync } from 'react-dom'
import { isCompleted, type Issue } from '../../../shared/issues'
import { useMessages } from '../../lib/messages'
import { projectHue } from '../../lib/project-badge'
import { cn } from '../../lib/utils'
import { focusAfterOverlay } from '../../store/app-store'
import { useWorkQueue, type QueuedAgent } from '../../store/work-queue-store'
import { PriorityIcon, StatusIcon } from '../issues/issue-icons'
import { contextMenuParts } from '../menu-parts'
import { ProjectBadge } from '../project-badge'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '../ui/context-menu'
import { COMPACT_ROW, flyToRow, rowOf, WORK_ROW } from './fly'
import { QueueMenu, QueueMenuEntries } from './queue-menu'
import type { OpenWork } from './work-list'

/**
 * Adds an issue to the queue for an agent, its row gliding to where the queue
 * has it, with the keyboard, which was in the row.
 */
function queue(issueId: number, agent: QueuedAgent): void {
  flyToRow(rowOf(issueId), issueId, () => {
    flushSync(() => useWorkQueue.getState().enqueue(issueId, agent))
    rowOf(issueId)?.querySelector('button')?.focus({ preventScroll: true })
  })
}

/**
 * The row of an issue no agent has, a size smaller than the others (see
 * `WorkRow`): its status where they have their project's badge; its title;
 * and at its end its priority, unless it has none or is completed, and its
 * project's badge, small. While an issue to do is pointed at, or its row has
 * the keyboard, what adds it to the queue takes the place of those, unless it
 * has no project, where its agent would work; it is in the row's context menu
 * too, which a completed issue's row does not have. A click anywhere else on
 * the row opens the issue's panel from the row (`onOpen`, see `WorkPanel`).
 */
export const CompactRow = memo(function CompactRow({
  issue,
  projectName,
  onOpen,
}: {
  issue: Issue
  /** Empty for an issue without a project. */
  projectName: string
  onOpen: OpenWork
}) {
  const t = useMessages()
  const completed = isCompleted(issue.status)
  const queueable = !completed && issue.projectId !== null
  const row = {
    className:
      'group/row relative flex h-8 items-center gap-3 rounded-lg px-2.5 hover:bg-muted/50 has-focus-visible:bg-muted data-popup-open:bg-muted has-data-popup-open:bg-muted',
    [WORK_ROW]: issue.id,
    [COMPACT_ROW]: '',
  }
  const content = (
    <>
      <span className="grid w-8 shrink-0 place-items-center">
        <StatusIcon status={issue.status} className={cn(completed && 'opacity-50')} />
      </span>
      <button
        type="button"
        // What it takes a click on is all of the row.
        className="min-w-0 flex-1 cursor-default text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-1 focus-visible:after:ring-ring/50"
        onClick={(event) => onOpen(issue.id, event.currentTarget)}
        data-testid="work-row"
        data-issue-id={issue.id}
        data-stage={completed ? issue.status : 'todo'}
      >
        <span
          className={cn('block truncate text-sm', completed && 'text-muted-foreground')}
          data-user-text=""
        >
          {issue.title}
        </span>
        <span className="sr-only" data-user-text="">
          {projectName}
        </span>
        <span className="sr-only">{t.issues.statusIs(t.issues.statuses[issue.status])}</span>
        {!completed && issue.priority !== 0 && (
          <span className="sr-only">
            {t.issues.priorityIs(t.issues.priorities[issue.priority])}
          </span>
        )}
      </button>
      <span
        className={cn(
          'flex shrink-0 items-center gap-1.5',
          queueable &&
            'group-hover/row:hidden group-has-focus-visible/row:hidden group-has-data-popup-open/row:hidden',
        )}
      >
        {!completed && issue.priority !== 0 && (
          <PriorityIcon priority={issue.priority} className="size-3.5" />
        )}
        {issue.projectId === null ? (
          // The badge's place, so that the priorities line up.
          <span className="size-5" />
        ) : (
          <ProjectBadge
            name={projectName}
            hue={projectHue(issue.projectId)}
            className={cn(
              'size-5 rounded-[6px] text-[9px] tracking-normal',
              completed && 'opacity-60',
            )}
          />
        )}
      </span>
      {queueable && (
        // Out of sight it is where it shows, for Tab to go to, and for its menu
        // to stay put as it closes.
        <span className="absolute right-2.5 flex opacity-0 group-hover/row:contents group-has-focus-visible/row:contents group-has-data-popup-open/row:contents">
          <QueueMenu
            size="xs"
            align="end"
            className="relative"
            onPick={(agent) => queue(issue.id, agent)}
            testId="work-queue"
          />
        </span>
      )}
    </>
  )
  if (!queueable) return <div {...row}>{content}</div>
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div />} {...row}>
        {content}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-auto min-w-52 [app-region:no-drag]"
        finalFocus={focusAfterOverlay}
      >
        <ContextMenuSub>
          <ContextMenuSubTrigger data-testid="work-menu-queue">
            <ListPlusIcon />
            {t.tasks.addToQueue}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-auto min-w-56">
            <QueueMenuEntries
              components={contextMenuParts}
              onPick={(agent) => queue(issue.id, agent)}
              testId="work-menu-queue-agent"
            />
          </ContextMenuSubContent>
        </ContextMenuSub>
      </ContextMenuContent>
    </ContextMenu>
  )
})
