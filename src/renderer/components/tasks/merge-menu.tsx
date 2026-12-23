import { cloneElement, type ReactElement, type ReactNode } from 'react'
import { useMessages } from '../../lib/messages'
import { useAppStore } from '../../store/app-store'
import type { WorkItem } from '../../store/work-items'
import { MergeEntries, useWorktreeHasAgent } from '../merge-menu-entries'
import { dropdownMenuParts } from '../menu-parts'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'

/**
 * Merge for an issue's worktree, `trigger` holding the word, leaving the page
 * as it is while the agent's session starts (see `mergeWorktree`): a button
 * that asks the agent that worked in the worktree to merge it, or, in one no
 * agent worked in, that opens the agents to merge it with (see
 * `MergeEntries`), with `chevron` after the word. Nothing shows for an issue
 * without a worktree.
 */
export function MergeMenu({
  item,
  trigger,
  chevron,
  align,
  testId,
}: {
  item: WorkItem
  trigger: ReactElement<Record<string, unknown>>
  chevron: ReactNode
  align: 'start' | 'end'
  /** The prefix of the agents' test ids. */
  testId: string
}) {
  const t = useMessages()
  const worktree = item.worktree
  const hasAgent = useWorktreeHasAgent(item.projectRoot, worktree?.path ?? null)
  const mergeWorktree = useAppStore((state) => state.mergeWorktree)
  if (worktree === null) return null
  if (hasAgent) {
    const merge = () => void mergeWorktree(item.projectRoot, worktree.path, null, { show: false })
    return cloneElement(trigger, { onClick: merge }, t.worktrees.merge)
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger}>
        {t.worktrees.merge}
        {chevron}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-auto min-w-56">
        <MergeEntries
          components={dropdownMenuParts}
          projectRoot={item.projectRoot}
          worktreePath={worktree.path}
          testId={testId}
          showSession={false}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
