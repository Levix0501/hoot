import { WorkflowCircle06Icon } from '@hugeicons/core-free-icons'
import { rich, useMessages } from '../lib/messages'
import { useAppStore } from '../store/app-store'
import { Icon } from './icon'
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
 * into the branch checked out in its project's own folder, leaving the
 * worktree as it is (see `mergeWorktree`): the agents to do it with, in a
 * new session in the worktree, under a label that names that branch, but
 * for a folder on no branch. With `showSession` false, as on the Tasks page,
 * the agent's session starts without its page showing, so the page stays as
 * it is.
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
  const t = useMessages()
  const into = useAppStore((state) => state.projectFolders[projectRoot]?.branch ?? null)
  const mergeWorktree = useAppStore((state) => state.mergeWorktree)
  const { Group, Label } = components
  return (
    <Group>
      {into !== null && (
        <Label>
          {/* A long branch name widens the menu only so far. */}
          <span className="block max-w-80 min-w-0 truncate">
            {rich(t.worktrees.mergeInto(<span data-user-text="">{into}</span>))}
          </span>
        </Label>
      )}
      <ProjectAgentMenuEntries
        components={components}
        projectRoot={projectRoot}
        onSelect={(agentId) =>
          void mergeWorktree(projectRoot, worktreePath, agentId, { show: showSession })
        }
        testId={testId}
        failure={t.common.couldNotStartSession}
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
  const t = useMessages()
  const hasAgent = useWorktreeHasAgent(projectRoot, worktreePath)
  const mergeWorktree = useAppStore((state) => state.mergeWorktree)
  const { Item, Sub, SubTrigger, SubContent } = components
  if (hasAgent) {
    return (
      <Item
        onClick={() => void mergeWorktree(projectRoot, worktreePath, null, { show: showSession })}
        data-testid={testId}
      >
        <Icon icon={WorkflowCircle06Icon} />
        {t.worktrees.merge}
      </Item>
    )
  }
  return (
    <Sub>
      <SubTrigger data-testid={testId}>
        <Icon icon={WorkflowCircle06Icon} />
        {t.worktrees.merge}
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
