import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import {
  isBeingDeleted,
  isWorktreeExpanded,
  sessionWorktrees,
  useAppStore,
} from '../store/app-store'
import { cn } from '../lib/utils'
import { worktreeRows, type WorktreeRow } from '../store/worktree-rows'
import { PlaceSessions, SLIDING_ROWS, usePlace } from './place-sessions'
import { Collapsible, CollapsibleContent } from './ui/collapsible'
import { WorktreeItem } from './worktree-item'

/**
 * A project as its rows in the sidebar show it: one of this computer's, or
 * one of another computer's, whose root is as the window knows it (see
 * `remotePath`).
 */
export type ListedProject = Pick<Project, 'root' | 'name'>

/**
 * A worktree in the sidebar: its row, with the rows of its sessions below it
 * while it is expanded (see `isWorktreeExpanded`), which slide open and
 * closed as a project's rows do; with 8px more room above it than rows have
 * between them, but at the top of its project's. With one session, open or
 * closed, its row is the session's too, and it does not expand (see
 * `WorktreeItem`). While it is being deleted, its rows stay as they were,
 * grey, and take nothing from the pointer or the keyboard.
 */
function WorktreeEntry({ projectRoot, worktree }: { projectRoot: string; worktree: WorktreeRow }) {
  const place = usePlace(projectRoot, worktree.path)
  const expandable = place.sessions.length + place.closed.length > 1
  const expanded = useAppStore(
    (state) => expandable && isWorktreeExpanded(state, worktree.path, place.sessions.length),
  )
  const setWorktreeExpanded = useAppStore((state) => state.setWorktreeExpanded)
  const deleting = useAppStore((state) => isBeingDeleted(state, worktree.path))
  return (
    <Collapsible
      render={<li inert={deleting} />}
      open={expanded}
      onOpenChange={(open) => setWorktreeExpanded(worktree.path, open)}
      className="not-first:mt-2"
      data-testid="worktree"
    >
      <WorktreeItem
        projectRoot={projectRoot}
        worktree={worktree}
        place={place}
        expanded={expanded}
        deleting={deleting}
      />
      <CollapsibleContent
        render={<ul />}
        className={cn(SLIDING_ROWS, deleting && 'opacity-50')}
        data-testid="worktree-rows"
      >
        <PlaceSessions place={place} id={worktree.path} depth={2} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * What slides open below a project's row while it is expanded: the rows of
 * the sessions in its own folder, whose row is the project's (see
 * `PlaceSessions`), then its worktrees, newest first by when they were made,
 * each with the rows of its sessions.
 */
export function ProjectRows({ project }: { project: ListedProject }) {
  const place = usePlace(project.root, null)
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
    <CollapsibleContent render={<ul />} className={SLIDING_ROWS} data-testid="project-rows">
      <PlaceSessions place={place} id={project.root} depth={1} />
      {rows.map((worktree) => (
        <WorktreeEntry key={worktree.path} projectRoot={project.root} worktree={worktree} />
      ))}
    </CollapsibleContent>
  )
}
