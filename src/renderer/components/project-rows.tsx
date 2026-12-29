import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { useAppStore } from '../store/app-store'
import { listedSessions, projectBranches } from '../store/worktree-rows'
import { ProjectItem } from './project-item'
import { WorktreeItem } from './worktree-item'

/**
 * A project in the sidebar: its sessions, open and closed, by branch, those
 * in its own folder first, then those in its worktrees (see
 * `projectBranches`). Those of a worktree being deleted stay as they were
 * until it is gone (see `listedSessions`). The project is one of this
 * computer's, or one of another computer's, whose root is as the window knows
 * it (see `remotePath`).
 */
export function ProjectRows({ project }: { project: Pick<Project, 'root' | 'name'> }) {
  const { root } = project
  const sessions = useAppStore(
    useShallow((state) =>
      listedSessions(state).sessions.filter(({ projectRoot }) => projectRoot === root),
    ),
  )
  const savedSessions = useAppStore(
    useShallow((state) =>
      listedSessions(state).savedSessions.filter(({ projectRoot }) => projectRoot === root),
    ),
  )
  const listed = useAppStore((state) => state.worktrees[root])
  const known = useAppStore((state) => state.knownWorktrees)
  const branches = useMemo(
    () => projectBranches(sessions, savedSessions, listed, known),
    [sessions, savedSessions, listed, known],
  )
  return (
    <ul className="flex min-w-0 flex-col gap-3" data-testid="project-rows">
      {branches.map(({ worktree, sessions: there }) =>
        worktree === null ? (
          <ProjectItem key={root} project={project} sessions={there} />
        ) : (
          <WorktreeItem
            key={worktree.path}
            projectRoot={root}
            worktree={worktree}
            sessions={there}
          />
        ),
      )}
    </ul>
  )
}
