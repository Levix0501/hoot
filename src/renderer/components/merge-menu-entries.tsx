import { GitMergeIcon } from 'lucide-react'
import { useAppStore } from '../store/app-store'
import type { MenuParts } from './menu-parts'
import { ProjectAgentMenuEntries } from './new-session-menu-entries'

/**
 * What merges a worktree, at `worktreePath`, into the branch checked out in
 * its project's own folder and then deletes it and its branches (see
 * `mergeAndDeleteWorktree`): under a label that says so, naming that branch
 * (only "Merge & Delete" while the folder is on no branch), the agents to do
 * it with. Every Merge of a worktree lists them, in the sidebar's menus as on
 * the Tasks page. With `showSession` false, as on the Tasks page, the merge's
 * session starts without its page showing, so the page stays as it is.
 */
export function MergeEntries({
  components,
  projectRoot,
  worktreePath,
  testId,
  showSession = true,
}: {
  components: MenuParts
  projectRoot: string
  worktreePath: string
  /** The prefix of the agents' test ids. */
  testId: string
  /** Whether the merge's session shows once it starts; it does unless false. */
  showSession?: boolean
}) {
  const into = useAppStore((state) => state.projectFolders[projectRoot]?.branch ?? null)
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
        projectRoot={projectRoot}
        onSelect={(agentId) =>
          void mergeAndDeleteWorktree(projectRoot, worktreePath, agentId, { show: showSession })
        }
        testId={testId}
        failure="Could not start a session."
      />
    </Group>
  )
}

/**
 * Merge in a menu of a worktree, the sidebar's or a task's on the Tasks page:
 * a submenu of what merges it (see `MergeEntries`).
 */
export function MergeSubmenu({
  components,
  projectRoot,
  worktreePath,
  testId,
  agentTestId,
  showSession = true,
}: {
  components: MenuParts
  projectRoot: string
  worktreePath: string
  /** The test id of the item that opens it. */
  testId: string
  /** The prefix of the agents' test ids. */
  agentTestId: string
  /** Whether the merge's session shows once it starts (see `MergeEntries`). */
  showSession?: boolean
}) {
  const { Sub, SubTrigger, SubContent } = components
  return (
    <Sub>
      <SubTrigger data-testid={testId}>
        <GitMergeIcon />
        Merge
      </SubTrigger>
      <SubContent className="w-auto min-w-56">
        <MergeEntries
          components={components}
          projectRoot={projectRoot}
          worktreePath={worktreePath}
          testId={agentTestId}
          showSession={showSession}
        />
      </SubContent>
    </Sub>
  )
}
