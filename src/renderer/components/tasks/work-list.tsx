import { ArrowDown01Icon, SquarePenIcon } from '@hugeicons/core-free-icons'
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { dayName, dayOf } from '../../lib/days'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { useNewTask } from '../../store/new-task-store'
import {
  foldWorkGroup,
  useTasksView,
  type ShownTask,
  type WorkGroup,
} from '../../store/tasks-view-store'
import { workItems, workSections, type WorkItem, type WorkSections } from '../../store/work-items'
import { useWorkQueue } from '../../store/work-queue-store'
import { listedSessions } from '../../store/worktree-rows'
import { Icon } from '../icon'
import { useToday } from '../time-ago'
import { Button } from '../ui/button'
import { AutoStartMenu } from './auto-start-menu'
import { revealRow, rowOf, WORK_SCROLL } from './fly'
import { HandedRow, IssueRow, type PickIssue } from './work-row'

/**
 * The work the list shows, in its parts (see `workItems`), as the window has
 * it now. `listed` tells whether the window, as it opens, knows all it goes
 * by. Until then what comes after the queue waits: with the worktrees and the
 * queue not known, their issues look to do as well, and their rows would push
 * the others down as they come. While a task is on its way from its form, the
 * issues are those there were before it.
 */
export function useWork(): { sections: WorkSections; listed: boolean } {
  const issuesNow = useAppStore((state) => state.issues)
  const issuesMeanwhile = useNewTask((state) => state.issuesMeanwhile)
  const issues = issuesMeanwhile ?? issuesNow
  const projects = useAppStore((state) => state.projects)
  const worktrees = useAppStore((state) => state.worktrees)
  const sessions = useAppStore(useShallow((state) => listedSessions(state).sessions))
  const savedSessions = useAppStore(useShallow((state) => listedSessions(state).savedSessions))
  const sending = useAppStore((state) => state.sendingIssues)
  const queued = useWorkQueue((state) => state.queued)
  const queueListed = useWorkQueue((state) => state.listed)
  const listed = useAppStore((state) => state.issuesListed && state.worktreesListed) && queueListed
  const sections = useMemo(() => {
    const all = workSections(
      workItems({
        issues,
        projects,
        worktrees,
        sessions,
        savedSessions,
        queued,
        sending,
      }),
    )
    return listed ? all : { ...all, todo: [], completed: [] }
  }, [issues, projects, worktrees, sessions, savedSessions, sending, queued, listed])
  return { sections, listed }
}

/** A group of the list, which its heading, with the number of its issues, folds and unfolds. */
function Group({
  group,
  name,
  count,
  children,
}: {
  group: WorkGroup
  name: string
  count: number
  children: ReactNode
}) {
  const folded = useTasksView((state) => state.folded.has(group))
  return (
    <section className="flex flex-col gap-px" data-testid="work-group" data-group={group}>
      <button
        type="button"
        className="group/heading flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring/50"
        onClick={() => foldWorkGroup(group, !folded)}
        aria-expanded={!folded}
        data-testid="work-group-heading"
      >
        {name}
        <span className="tabular-nums opacity-60">{count}</span>
        <Icon
          icon={ArrowDown01Icon}
          className={cn(
            'ml-auto size-3.5 opacity-50',
            folded
              ? '-rotate-90'
              : 'not-group-hover/heading:not-group-focus-visible/heading:opacity-0',
          )}
        />
      </button>
      {!folded && children}
    </section>
  )
}

/** The rows of the completed issues, under the days they were completed on (see `dayName`). */
function CompletedRows({
  items,
  shown,
  onPick,
}: {
  items: readonly WorkItem[]
  shown: ShownTask | null
  onPick: PickIssue
}) {
  // Drawn again in a language picked meanwhile.
  useMessages()
  const today = useToday()
  // One to come, as from before the clock was set back, is today too.
  const days = Map.groupBy(items, ({ issue }) => Math.min(dayOf(issue.completedAt ?? 0), today))
  return [...days].map(([day, completed]) => (
    <div key={day} className="flex flex-col gap-px not-first-of-type:mt-1.5">
      {/* In line with the titles. */}
      <h3 className="flex h-6 items-center pl-8 text-xs text-muted-foreground/70">
        {dayName(day, today)}
      </h3>
      {completed.map(({ issue, project }) => (
        <IssueRow
          key={issue.id}
          issue={issue}
          project={project}
          shown={issue.id === shown}
          onPick={onPick}
        />
      ))}
    </div>
  ))
}

/** How far the list was scrolled when it last left the window. */
let scrollTop = 0

/**
 * The list of the work, at the Tasks page's left, or where the page is
 * narrow, at its top: over it, what opens the form a new task is written in
 * (`onWrite`), and how many issues the queue starts by itself (see
 * `AutoStartMenu`); then the issues in `sections`, a row each (see `HandedRow`
 * and `IssueRow`), in groups that fold. Those handed to an agent lead, by
 * whose move it is: what waits on the user, then what agents work on, then
 * the queue. The others follow: what is to do, then what was completed. What
 * shows beside the list, `shown`, is highlighted, and its row is in sight as
 * it starts to show; a click on a row calls `onPick`.
 */
export function WorkList({
  sections,
  shown,
  onPick,
  onWrite,
}: {
  sections: WorkSections
  shown: ShownTask | null
  onPick: PickIssue
  onWrite(): void
}) {
  const t = useMessages()
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const list = scroller.current
    if (list === null) return
    list.scrollTop = scrollTop
    // Read before React takes the list out of the window.
    return () => {
      scrollTop = list.scrollTop
    }
  }, [])
  useLayoutEffect(() => {
    const row = typeof shown === 'number' ? rowOf(shown) : null
    if (row !== null) revealRow(row)
  }, [shown])

  const { needsYou, working, queued, todo, completed } = sections
  const handed = (items: readonly WorkItem[]) =>
    items.map((item, index) => (
      <HandedRow
        key={item.issue.id}
        item={item}
        place={index + 1}
        shown={item.issue.id === shown}
        onPick={onPick}
      />
    ))
  const groups: readonly [WorkGroup, string, readonly WorkItem[], ReactNode][] = [
    ['needsYou', t.sidebar.needsYou, needsYou, handed(needsYou)],
    ['working', t.sessions.states.working, working, handed(working)],
    ['queued', t.tasks.queued, queued, handed(queued)],
    [
      'todo',
      t.issues.statuses.todo,
      todo,
      todo.map(({ issue, project }) => (
        <IssueRow
          key={issue.id}
          issue={issue}
          project={project}
          shown={issue.id === shown}
          onPick={onPick}
        />
      )),
    ],
    [
      'completed',
      t.issues.statuses.done,
      completed,
      <CompletedRows key="completed" items={completed} shown={shown} onPick={onPick} />,
    ],
  ]
  return (
    <section
      className="flex w-80 shrink-0 flex-col border-r short-line @max-[48rem]/tasks:max-h-1/3 @max-[48rem]/tasks:w-full @max-[48rem]/tasks:border-r-0 @max-[48rem]/tasks:border-b @max-[48rem]/tasks:[border-image-source:none]"
      aria-label={t.tasks.work}
      data-testid="work-list"
    >
      <div className="flex shrink-0 items-center gap-1.5 p-2.5">
        <Button
          variant="outline"
          className={cn(
            'min-w-0 flex-1 rounded-[10px] text-[0.8125rem]',
            shown === 'new' && 'bg-accent dark:bg-accent',
          )}
          onClick={onWrite}
          aria-current={shown === 'new' || undefined}
          data-testid="tasks-new-task"
        >
          <Icon icon={SquarePenIcon} className="size-3.5" />
          {t.tasks.newTask}
        </Button>
        <AutoStartMenu />
      </div>
      <div
        ref={scroller}
        className="-mt-1.5 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pl-2 scrollbar-pr-2 fade-y-4 before:-mb-5"
        {...{ [WORK_SCROLL]: '' }}
        data-testid="work-scroll"
      >
        {groups.map(
          ([group, name, items, rows]) =>
            items.length > 0 && (
              <Group key={group} group={group} name={name} count={items.length}>
                {rows}
              </Group>
            ),
        )}
      </div>
    </section>
  )
}
