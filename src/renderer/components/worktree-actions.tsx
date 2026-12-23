import { ChevronDownIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { worktreeIssue } from '../../shared/worktrees'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import type { ChangedFile } from '../lib/worktree-changes'
import { useAppStore } from '../store/app-store'
import { showChanges } from '../store/review-store'
import { workItems, type WorkItem } from '../store/work-items'
import { useWorkQueue } from '../store/work-queue-store'
import { listedSessions, type WorktreeRow } from '../store/worktree-rows'
import { MergeMenu } from './tasks/merge-menu'
import { COUNT_COLORS, ReviewCounts, useFilesToReview } from './tasks/work-changes'
import { Button } from './ui/button'

/** What a worktree has for the user to take over (see `useReadyWork`). */
export interface ReadyWork {
  /** The issue the worktree was made for, as the Tasks page lists it. */
  item: WorkItem
  /** The files it changed, one at least. */
  files: readonly ChangedFile[]
}

/**
 * The issue a worktree was made for (see `worktreeIssue`), once its agent
 * stopped with changes there for the user to take over (see
 * `useFilesToReview`); `null` otherwise, as when it changed nothing, or for a
 * worktree of no issue.
 */
export function useReadyWork(worktree: WorktreeRow): ReadyWork | null {
  const issueId = worktreeIssue(worktree)
  const issue = useAppStore((state) =>
    issueId === null ? undefined : state.issues.find((candidate) => candidate.id === issueId),
  )
  const projects = useAppStore((state) => state.projects)
  const worktrees = useAppStore((state) => state.worktrees)
  const sessions = useAppStore(useShallow((state) => listedSessions(state).sessions))
  const savedSessions = useAppStore(useShallow((state) => listedSessions(state).savedSessions))
  const sending = useAppStore((state) => state.sendingIssues)
  const queued = useWorkQueue((state) => state.queued)
  const item = useMemo(() => {
    if (issue === undefined) return null
    const [listed] = workItems({
      issues: [issue],
      projects,
      worktrees,
      sessions,
      savedSessions,
      queued,
      sending,
    })
    return listed !== undefined && listed.worktree?.path === worktree.path ? listed : null
  }, [issue, projects, worktrees, sessions, savedSessions, queued, sending, worktree.path])
  const files = useFilesToReview(item)
  return item === null || files === null ? null : { item, files }
}

/** The class of a button in a row of the sidebar: 20px high, a size under the Tasks page's. */
const SMALL = 'h-5 rounded-[5px] px-2 text-xs [&_svg:not([class*=size-])]:size-3'

/** The room a worktree's row leaves under its branch for its line of buttons (see `WorktreeActions`). */
export function WorktreeActionsRoom() {
  return <span aria-hidden className="mt-1 h-5 shrink-0" />
}

/**
 * What a worktree's row offers once its issue's agent stopped with changes
 * to take over (see `useReadyWork`), on a line of their own under
 * its branch, where its text starts, over the room the row leaves for them
 * (see `WorktreeActionsRoom`), away from its own buttons: Merge, as the Tasks
 * page's (see `MergeMenu`), and Review, which opens the worktree's changes
 * over the page (see `ChangesPanel`), saying how many lines it adds and
 * removes.
 */
export function WorktreeActions({
  work: { item, files },
  className,
}: {
  work: ReadyWork
  className?: string
}) {
  const t = useMessages()
  return (
    <span
      className={cn('absolute bottom-[5px] left-[44px] flex items-center gap-1.5', className)}
      data-testid="worktree-actions"
    >
      <MergeMenu
        item={item}
        align="start"
        testId="worktree-row-merge-agent"
        trigger={<Button className={SMALL} data-testid="worktree-row-merge" />}
        chevron={<ChevronDownIcon data-icon="inline-end" />}
      />
      <Button
        variant="outline"
        className={cn(SMALL, 'bg-sidebar', COUNT_COLORS)}
        onClick={() => showChanges(item.issue.id)}
        data-testid="worktree-row-review"
      >
        {t.worktrees.review}
        <ReviewCounts files={files} />
      </Button>
    </span>
  )
}
