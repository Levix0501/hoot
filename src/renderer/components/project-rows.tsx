import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { hasLocalSessions, sessionWorktrees, useAppStore } from '../store/app-store'
import { worktreeRows } from '../store/worktree-rows'
import { CollapsibleContent } from './ui/collapsible'
import { WorktreeItem } from './worktree-item'

/**
 * A project as its rows in the sidebar show it: one of this computer's, or
 * one of another computer's, whose root is as the window knows it (see
 * `remotePath`).
 */
export type ListedProject = Pick<Project, 'root' | 'name'>

/**
 * What slides open and closed below a row or a group's title, as the sidebar
 * itself slides, or shows and hides at once when the system reduces motion.
 * What reaches more than 2px past it is cut off, so that the focus ring of a
 * row, 2px wide, shows whole, also at its top and bottom. (Chromium keeps
 * such a margin only when the sides are cut off too.)
 */
export const SLIDING =
  'h-(--collapsible-panel-height) min-w-0 overflow-clip transition-[height] duration-200 ease-linear [overflow-clip-margin:2px] data-ending-style:h-0 data-starting-style:h-0 motion-reduce:duration-0'

/**
 * The rows below a project's row, which slide open and closed. Like the
 * projects' rows, they are 1px apart, and 1px below that row.
 */
export const SLIDING_ROWS = `${SLIDING} flex flex-col gap-px [&>:first-child]:mt-px`

/**
 * The line saying a project has no sessions, in the place of its worktrees'
 * rows, as small as a session's name, where their names start. It keeps its
 * height while the list is measured closed, before it slides open: shrunk to
 * its text there, the list would slide open short and then jump.
 */
function NoSessions() {
  return (
    <li
      className="flex h-7.5 shrink-0 items-center pl-[30px] text-xs text-muted-foreground"
      data-testid="no-sessions"
    >
      No sessions
    </li>
  )
}

/**
 * What slides open below a project's row while it is expanded: its
 * worktrees, newest first by when they were made, each a row with its
 * sessions; or a line saying it has no sessions, while it has no worktrees
 * and no sessions in its own folder, whose row is the project's.
 */
export function ProjectRows({ project }: { project: ListedProject }) {
  const listed = useAppStore((state) => state.worktrees[project.root])
  const known = useAppStore((state) => state.knownWorktrees)
  const withSessions = useAppStore(
    useShallow((state) => sessionWorktrees(state.sessions, project.root)),
  )
  const rows = useMemo(
    () => worktreeRows(listed, withSessions, known),
    [listed, withSessions, known],
  )
  // Known once its worktrees have been read.
  const empty = useAppStore(
    (state) => listed?.length === 0 && rows.length === 0 && !hasLocalSessions(state, project.root),
  )
  return (
    <CollapsibleContent render={<ul />} className={SLIDING_ROWS} data-testid="project-rows">
      {empty ? (
        <NoSessions />
      ) : (
        rows.map((worktree) => (
          <WorktreeItem key={worktree.path} projectRoot={project.root} worktree={worktree} />
        ))
      )}
    </CollapsibleContent>
  )
}
