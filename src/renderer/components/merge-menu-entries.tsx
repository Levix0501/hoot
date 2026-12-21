import { GitMergeIcon } from 'lucide-react'
import { useAppStore } from '../store/app-store'
import type { MenuParts } from './menu-parts'
import { ProjectAgentMenuEntries } from './new-session-menu-entries'

/**
 * Whether an agent has worked in a worktree, in a saved session there: Merge
 * asks that agent to merge it, with no agent to choose (see `mergeWorktree`).
 */
export function useWorktreeHasAgent(projectRoot: string, worktreePath: string | null): boolean {
  return useAppStore(
    (state) =>
      worktreePath !== null &&
      state.savedSessions.some(
        (saved) => saved.projectRoot === projectRoot && saved.worktreePath === worktreePath,
      ),
  )
}

/**
 * What merges a worktree, at `worktreePath`, in which no agent has worked,
 * into the branch checked out in its project's own folder and then deletes it
 * and its branches (see `mergeWorktree`): under a label that says so, naming
 * that branch (only "Merge & Delete" while the folder is on no branch), the
 * agents to do it with, in a new session in the worktree. With `showSession`
 * false, as on the Tasks page, the agent's session starts without its page
 * showing, so the page stays as it is.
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
  /** Whether the agent's session shows; it does unless false. */
  showSession?: boolean
}) {
  const into = useAppStore((state) => state.projectFolders[projectRoot]?.branch ?? null)
  const mergeWorktree = useAppStore((state) => state.mergeWorktree)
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
          void mergeWorktree(projectRoot, worktreePath, agentId, { show: showSession })
        }
        testId={testId}
        failure="Could not start a session."
      />
    </Group>
  )
}

/**
 * Merge in a menu of a worktree, the sidebar's or a task's on the Tasks page:
 * an item that asks the agent that worked in it to merge it, or, in a
 * worktree no agent worked in, a submenu of the agents to merge it with (see
 * `MergeEntries`).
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
  /** The test id of the item, or of the item that opens the submenu. */
  testId: string
  /** The prefix of the agents' test ids. */
  agentTestId: string
  /** Whether the agent's session shows (see `MergeEntries`). */
  showSession?: boolean
}) {
  const hasAgent = useWorktreeHasAgent(projectRoot, worktreePath)
  const mergeWorktree = useAppStore((state) => state.mergeWorktree)
  const { Item, Sub, SubTrigger, SubContent } = components
  if (hasAgent) {
    return (
      <Item
        onClick={() => void mergeWorktree(projectRoot, worktreePath, null, { show: showSession })}
        data-testid={testId}
      >
        <GitMergeIcon />
        Merge
      </Item>
    )
  }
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
