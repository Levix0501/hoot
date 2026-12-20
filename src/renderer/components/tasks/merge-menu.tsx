import type { ReactElement, ReactNode } from 'react'
import { useAppStore } from '../../store/app-store'
import type { WorkItem } from '../../store/work-items'
import { dropdownMenuParts, type MenuParts } from '../menu-parts'
import { ProjectAgentMenuEntries } from '../new-session-menu-entries'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'

/**
 * What merges an issue's worktree, at `worktreePath`, into the branch
 * checked out in the project folder and then deletes it, as Merge & Delete
 * in the worktree's own menu does, without its session's page showing, so
 * the page stays as it is: under a label that says so, the agents to merge
 * it with.
 */
export function MergeEntries({
  item,
  worktreePath,
  components,
  testId,
}: {
  item: WorkItem
  worktreePath: string
  components: MenuParts
  testId: string
}) {
  const into = useAppStore((state) => state.projectFolders[item.projectRoot]?.branch ?? null)
  const mergeAndDeleteWorktree = useAppStore((state) => state.mergeAndDeleteWorktree)
  const { Group, Label } = components
  return (
    <Group>
      <Label>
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
      </Label>
      <ProjectAgentMenuEntries
        components={components}
        projectRoot={item.projectRoot}
        onSelect={(agentId) =>
          void mergeAndDeleteWorktree(item.projectRoot, worktreePath, agentId, { show: false })
        }
        testId={testId}
        failure="Could not start a session."
      />
    </Group>
  )
}

/**
 * The menu that merges an issue's worktree (see `MergeEntries`), which
 * `trigger`, holding `children`, opens; nothing shows for an issue without
 * a worktree.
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
          item={item}
          worktreePath={worktree.path}
          components={dropdownMenuParts}
          testId={testId}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
