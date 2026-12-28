import { ArrowDown01Icon } from '@hugeicons/core-free-icons'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import type { ReadyWork } from '../store/changes-store'
import { Icon } from './icon'
import { DoneButton } from './tasks/done-button'
import { MergeMenu } from './tasks/merge-menu'
import { COUNT_COLORS, ReviewCounts } from './tasks/work-changes'
import { Button } from './ui/button'

/** The class of a button in a row of the sidebar: 20px high, a size under the Tasks page's. */
const SMALL = 'h-5 rounded-[5px] px-2 text-xs [&_svg:not([class*=size-])]:size-3'

/** The room a worktree's row leaves under its branch for its line of buttons (see `WorktreeActions`). */
export function WorktreeActionsRoom() {
  return <span aria-hidden className="mt-1 h-5 shrink-0" />
}

/**
 * What a worktree's row offers once it has something for the user to take
 * over (`ready`, see `useReadyWork`), on a line of their own under its
 * branch, where its text starts, over the room the row leaves for them (see
 * `WorktreeActionsRoom`), away from its own buttons: Merge, as the Tasks
 * page's (see `MergeMenu`), and Review, which shows the worktree's changes in
 * their tab (see `ChangesPage`), saying how many lines the files it changed
 * add and remove; and once that is merged, Done instead (see `DoneButton`).
 */
export function WorktreeActions({
  projectRoot,
  worktreePath,
  ready,
  className,
}: {
  projectRoot: string
  worktreePath: string
  ready: ReadyWork
  className?: string
}) {
  const t = useMessages()
  const showChanges = useAppStore((state) => state.showChanges)
  return (
    <span
      className={cn('absolute bottom-[5px] left-[44px] flex items-center gap-1.5', className)}
      data-testid="worktree-actions"
    >
      {ready === 'merged' ? (
        <DoneButton
          projectRoot={projectRoot}
          worktreePath={worktreePath}
          trigger={<Button className={SMALL} data-testid="worktree-row-done" />}
        />
      ) : (
        <>
          <MergeMenu
            projectRoot={projectRoot}
            worktreePath={worktreePath}
            align="start"
            testId="worktree-row-merge-agent"
            trigger={<Button className={SMALL} data-testid="worktree-row-merge" />}
            chevron={<Icon icon={ArrowDown01Icon} data-icon="inline-end" />}
          />
          <Button
            variant="outline"
            className={cn(SMALL, 'bg-sidebar', COUNT_COLORS)}
            onClick={() => showChanges(projectRoot, worktreePath)}
            data-testid="worktree-row-review"
          >
            {t.worktrees.review}
            <ReviewCounts files={ready} />
          </Button>
        </>
      )}
    </span>
  )
}
