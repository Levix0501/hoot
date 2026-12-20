import type { ReactElement, ReactNode } from 'react'
import type { WorkItem } from '../../store/work-items'
import { MergeEntries } from '../merge-menu-entries'
import { dropdownMenuParts } from '../menu-parts'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'

/**
 * The menu that merges an issue's worktree (see `MergeEntries`), which
 * `trigger`, holding `children`, opens, leaving the page as it is while the
 * merge's session starts; nothing shows for an issue without a worktree.
 */
export function MergeMenu({
  item,
  trigger,
  children,
  align,
  testId,
}: {
  item: WorkItem
  trigger: ReactElement
  children: ReactNode
  align: 'start' | 'end'
  testId: string
}) {
  const worktree = item.worktree
  if (worktree === null) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger}>{children}</DropdownMenuTrigger>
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
