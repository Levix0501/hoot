import { ChevronDownIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { worktreeIssue } from '../../shared/worktrees'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import type { ChangedFile } from '../lib/worktree-changes'
import { useAppStore } from '../store/app-store'
import { workItems } from '../store/work-items'
import { useWorkQueue } from '../store/work-queue-store'
import { listedSessions, type WorktreeRow } from '../store/worktree-rows'
import { MergeMenu } from './tasks/merge-menu'
import { COUNT_COLORS, ReviewCounts, useFilesToReview } from './tasks/work-changes'
import { Button } from './ui/button'

/**
 * What a worktree has for the user to take over: the files it changed, one at
 * least, once the agent of the issue it was made for (see `worktreeIssue`)
 * stopped (see `useFilesToReview`); `null` otherwise, as when it changed
 * nothing, or for a worktree of no issue.
 */
export function useReadyWork(worktree: WorktreeRow): readonly ChangedFile[] | null {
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
  return useFilesToReview(item)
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
 * page's (see `MergeMenu`), and Review, which shows the worktree's changes in
 * their tab (see `ChangesPage`), saying how many lines the `files` it changed
 * add and remove.
 */
export function WorktreeActions({
  projectRoot,
  worktreePath,
  files,
  className,
}: {
  projectRoot: string
  worktreePath: string
  files: readonly ChangedFile[]
  className?: string
}) {
  const t = useMessages()
  const showChanges = useAppStore((state) => state.showChanges)
  return (
    <span
      className={cn('absolute bottom-[5px] left-[44px] flex items-center gap-1.5', className)}
      data-testid="worktree-actions"
    >
      <MergeMenu
        projectRoot={projectRoot}
        worktreePath={worktreePath}
        align="start"
        testId="worktree-row-merge-agent"
        trigger={<Button className={SMALL} data-testid="worktree-row-merge" />}
        chevron={<ChevronDownIcon data-icon="inline-end" />}
      />
      <Button
        variant="outline"
        className={cn(SMALL, 'bg-sidebar', COUNT_COLORS)}
        onClick={() => showChanges(projectRoot, worktreePath)}
        data-testid="worktree-row-review"
      >
        {t.worktrees.review}
        <ReviewCounts files={files} />
      </Button>
    </span>
  )
}
