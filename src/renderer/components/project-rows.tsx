import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { placeBranch, useAppStore } from '../store/app-store'
import { listedSessions, projectRows } from '../store/worktree-rows'
import { ClosedSessionItem, SessionItem } from './place-sessions'
import { WorktreeItem } from './worktree-item'

/**
 * A project as its rows in the sidebar show it: one of this computer's, or
 * one of another computer's, whose root is as the window knows it (see
 * `remotePath`).
 */
export type ListedProject = Pick<Project, 'root' | 'name'>

/**
 * The rows below a project's: of its sessions, open and closed, in its own
 * folder and in its worktrees, and of its worktrees without any, in the order
 * they were made (see `projectRows`). Those of a worktree being deleted stay
 * as they were until it is gone (see `listedSessions`).
 */
export function ProjectRows({ project: { root } }: { project: ListedProject }) {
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
  const branch = useAppStore((state) => placeBranch(state, root, null))
  const rows = useMemo(
    () => projectRows(sessions, savedSessions, listed, known),
    [sessions, savedSessions, listed, known],
  )
  return (
    <ul className="mt-px flex min-w-0 flex-col gap-px empty:hidden" data-testid="project-rows">
      {rows.map(({ key, open, closed, worktree, first }) => {
        if (closed !== null && !first) return <ClosedSessionItem key={key} saved={closed} />
        if (worktree === null) {
          return open !== null && <SessionItem key={key} session={open} branch={branch} />
        }
        return (
          <WorktreeItem
            key={key}
            projectRoot={root}
            worktree={worktree}
            open={open}
            closed={closed}
            first={first}
          />
        )
      })}
    </ul>
  )
}
