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

/**
 * What a worktree offers in the sidebar once it has something for the user to
 * take over (`ready`, see `useReadyWork`), on a line under its sessions:
 * Merge, as the Tasks page's (see `MergeMenu`), and Review, which shows the
 * worktree's changes in their tab (see `ChangesPage`), saying how many lines
 * the files it changed add and remove; and once that is merged, Done instead
 * (see `DoneButton`).
 */
export function WorktreeActions({
  projectRoot,
  worktreePath,
  ready,
}: {
  projectRoot: string
  worktreePath: string
  ready: ReadyWork
}) {
  const t = useMessages()
  const showChanges = useAppStore((state) => state.showChanges)
  return (
    <div className="flex items-center gap-1.5 pt-1 pb-0.5 pl-2" data-testid="worktree-actions">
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
    </div>
  )
}
