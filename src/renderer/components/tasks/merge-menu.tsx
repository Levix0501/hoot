import { cloneElement, type ReactElement, type ReactNode } from 'react'
import { useMessages } from '../../lib/messages'
import { useAppStore } from '../../store/app-store'
import { MergeEntries, useWorktreeHasAgent } from '../merge-menu-entries'
import { dropdownMenuParts } from '../menu-parts'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'

/**
 * Merge for a worktree, `trigger` holding the word, leaving the page as it is
 * while the agent's session starts (see `mergeWorktree`): a button that asks
 * the agent that worked in the worktree to merge it, or, in one no agent
 * worked in, that opens the agents to merge it with (see `MergeEntries`),
 * with `chevron` after the word.
 */
export function MergeMenu({
  projectRoot,
  worktreePath,
  trigger,
  chevron,
  align,
  testId,
}: {
  projectRoot: string
  worktreePath: string
  trigger: ReactElement<Record<string, unknown>>
  chevron: ReactNode
  align: 'start' | 'end'
  /** The prefix of the agents' test ids. */
  testId: string
}) {
  const t = useMessages()
  const hasAgent = useWorktreeHasAgent(projectRoot, worktreePath)
  const mergeWorktree = useAppStore((state) => state.mergeWorktree)
  if (hasAgent) {
    const merge = () => void mergeWorktree(projectRoot, worktreePath, null, { show: false })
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
          projectRoot={projectRoot}
          worktreePath={worktreePath}
          testId={testId}
          showSession={false}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
