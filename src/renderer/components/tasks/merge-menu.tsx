import type { ReactElement, ReactNode } from 'react'
import { useAppStore } from '../../store/app-store'
import type { WorkItem } from '../../store/work-items'
import { dropdownMenuParts } from '../menu-parts'
import { ProjectAgentMenuEntries } from '../new-session-menu-entries'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

/**
 * The menu that merges an issue's worktree into the branch checked out in
 * the project folder and then deletes it, with the agent picked in it, as
 * Merge & Delete in the worktree's own menu does. `trigger`, holding
 * `children`, opens it; nothing shows for an issue without a worktree.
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
  const into = useAppStore((state) => state.projectFolders[item.projectRoot]?.branch ?? null)
  const mergeAndDeleteWorktree = useAppStore((state) => state.mergeAndDeleteWorktree)
  const worktree = item.worktree
  if (worktree === null) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger}>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-auto min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {into === null ? (
              'Merge & Delete'
            ) : (
              // A long branch name widens the menu only so far, and is cut
              // short before what follows it.
              <span className="flex max-w-80 min-w-0">
                <span className="truncate">
                  Merge into <span data-user-text="">{into}</span>
                </span>
                <span className="shrink-0 whitespace-pre"> & Delete</span>
              </span>
            )}
          </DropdownMenuLabel>
          <ProjectAgentMenuEntries
            components={dropdownMenuParts}
            projectRoot={item.projectRoot}
            onSelect={(agentId) =>
              void mergeAndDeleteWorktree(item.projectRoot, worktree.path, agentId)
            }
            testId={testId}
            failure="Could not start a session."
          />
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
