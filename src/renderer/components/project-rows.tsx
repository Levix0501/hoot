import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { isRemotePath } from '../../shared/remote'
import { isBeingDeleted, placeBranch, sessionWorktrees, useAppStore } from '../store/app-store'
import { tabKey } from '../store/session-order'
import { agentsIn } from '../store/work-items'
import { worktreeRows, type WorktreeRow } from '../store/worktree-rows'
import { ClosedSessions, SessionItem, usePlace } from './place-sessions'
import { useReadyWork } from './tasks/work-changes'
import { WorktreeItem } from './worktree-item'

/**
 * A project as its rows in the sidebar show it: one of this computer's, or
 * one of another computer's, whose root is as the window knows it (see
 * `remotePath`).
 */
export type ListedProject = Pick<Project, 'root' | 'name'>

/**
 * The rows of a worktree in the sidebar: one for each of its open sessions,
 * in the order they were made; without one, that of its session opened last,
 * the others being closed rows of their own (see `ClosedSessions`); and
 * without any session, a row of its own. While it is being deleted, they
 * stay as they were, grey, and take nothing from the pointer or the keyboard.
 */
function WorktreeEntry({ projectRoot, worktree }: { projectRoot: string; worktree: WorktreeRow }) {
  const { sessions, closed } = usePlace(projectRoot, worktree.path)
  // What one on another computer changed is not read.
  const readable = !worktree.missing && !isRemotePath(projectRoot)
  const agents = agentsIn(sessions, worktree.path)
  const ready = useReadyWork(projectRoot, readable ? worktree.path : null, agents.state)
  const deleting = useAppStore((state) => isBeingDeleted(state, worktree.path))
  const row = { projectRoot, worktree, ready, deleting }
  if (sessions.length === 0) {
    const last = closed[0] ?? null
    return <WorktreeItem key={last?.id ?? ''} {...row} open={null} closed={last} first />
  }
  return sessions.map((session, index) => (
    <WorktreeItem
      // The one it stays as the session closes and opens again.
      key={tabKey(session)}
      {...row}
      open={session}
      closed={null}
      first={index === 0}
    />
  ))
}

/**
 * The rows below a project's: of the open sessions in its own folder, whose
 * row is the project's; of its worktrees, newest first by when they were
 * made; and then of its closed sessions, each a row of its own (see
 * `ClosedSessions`).
 */
export function ProjectRows({ project }: { project: ListedProject }) {
  const { sessions } = usePlace(project.root, null)
  const branch = useAppStore((state) => placeBranch(state, project.root, null))
  const listed = useAppStore((state) => state.worktrees[project.root])
  const known = useAppStore((state) => state.knownWorktrees)
  const withSessions = useAppStore(
    useShallow((state) => sessionWorktrees(state.sessions, project.root)),
  )
  const rows = useMemo(
    () => worktreeRows(listed, withSessions, known),
    [listed, withSessions, known],
  )
  return (
    <ul className="mt-px flex min-w-0 flex-col gap-px empty:hidden" data-testid="project-rows">
      {sessions.map((session) => (
        <SessionItem key={tabKey(session)} session={session} branch={branch} />
      ))}
      {rows.map((worktree) => (
        <WorktreeEntry key={worktree.path} projectRoot={project.root} worktree={worktree} />
      ))}
      <ClosedSessions projectRoot={project.root} />
    </ul>
  )
}
