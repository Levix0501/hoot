import { Fragment, useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Project } from '../../shared/ipc'
import { cn } from '../lib/utils'
import { hasLocalSessions, sessionWorktrees, useAppStore } from '../store/app-store'
import { worktreeRows, type WorktreeRow } from '../store/worktree-rows'
import { LocalItem } from './local-item'
import { SavedSessionItem } from './saved-session-item'
import { SessionItem } from './session-item'
import { WorktreeItem } from './worktree-item'
import { Collapsible, CollapsibleContent } from './ui/collapsible'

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
 * The rows below a project's or a worktree's row, which slide open and
 * closed. Like Issues and New chat, they are 1px apart, and 1px below that
 * row.
 */
export const SLIDING_ROWS = `${SLIDING} flex flex-col gap-px [&>:first-child]:mt-px`

/**
 * The line saying a project, a worktree or a Local row has no sessions, in
 * the place of their rows, as small as a session's name. It keeps its height
 * while the list is measured closed, before it slides open: shrunk to its
 * text there, the list would slide open short and then jump.
 */
function NoSessions({ className, testId }: { className: string; testId: string }) {
  return (
    <li
      className={cn('flex h-7.5 shrink-0 items-center text-xs text-muted-foreground', className)}
      data-testid={testId}
    >
      No sessions
    </li>
  )
}

/**
 * A worktree's sessions, below its row, or with a `path` of `null`, those in
 * the project's own folder, below its Local row; in the order they were
 * made: the saved sessions, and the sessions started there that Hoot does not
 * keep, such as those of an issue; or a line saying there are none.
 */
function WorktreeSessions({ projectRoot, path }: { projectRoot: string; path: string | null }) {
  const sessions = useAppStore(
    useShallow((state) =>
      state.sessions.filter(
        (session) =>
          session.chatId === null &&
          session.projectRoot === projectRoot &&
          session.worktreePath === path,
      ),
    ),
  )
  const savedSessions = useAppStore(
    useShallow((state) =>
      state.savedSessions.filter(
        (saved) => saved.projectRoot === projectRoot && saved.worktreePath === path,
      ),
    ),
  )
  const rows = [
    ...savedSessions.map((saved) => ({
      at: saved.createdAt,
      key: `saved-${saved.id}`,
      row: <SavedSessionItem saved={saved} />,
    })),
    ...sessions
      .filter((session) => session.savedSessionId === null)
      .map((session) => ({
        at: session.createdAt,
        key: session.id,
        row: <SessionItem session={session} />,
      })),
  ].toSorted((a, b) => a.at - b.at)
  if (rows.length === 0) {
    // Where its sessions' icons would be.
    return <NoSessions className="pl-8" testId="no-worktree-sessions" />
  }
  return rows.map((entry) => <Fragment key={entry.key}>{entry.row}</Fragment>)
}

/**
 * A worktree in the sidebar: its row, with the rows of its sessions below it
 * while it is expanded, or a line saying it has none.
 */
function WorktreeEntry({ project, worktree }: { project: ListedProject; worktree: WorktreeRow }) {
  const expanded = useAppStore((state) => !state.collapsedWorktrees.has(worktree.path))
  const setWorktreeExpanded = useAppStore((state) => state.setWorktreeExpanded)
  return (
    <Collapsible
      render={<li />}
      open={expanded}
      onOpenChange={(open) => setWorktreeExpanded(project.root, worktree.path, open)}
      data-testid="worktree"
      data-worktree-path={worktree.path}
    >
      <WorktreeItem projectRoot={project.root} worktree={worktree} expanded={expanded} />
      <CollapsibleContent render={<ul />} className={SLIDING_ROWS} data-testid="worktree-rows">
        <WorktreeSessions projectRoot={project.root} path={worktree.path} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * A project's Local row, for the sessions in its own folder, with their rows
 * below it while it is expanded; only while it has such sessions.
 */
function LocalEntry({ project }: { project: ListedProject }) {
  const shown = useAppStore((state) => hasLocalSessions(state, project.root))
  const expanded = useAppStore((state) => !state.collapsedLocal.has(project.root))
  const setLocalExpanded = useAppStore((state) => state.setLocalExpanded)
  if (!shown) return null
  return (
    <Collapsible
      render={<li />}
      open={expanded}
      onOpenChange={(open) => setLocalExpanded(project.root, open)}
      data-testid="local"
      data-project-root={project.root}
    >
      <LocalItem project={project} expanded={expanded} />
      <CollapsibleContent render={<ul />} className={SLIDING_ROWS} data-testid="local-rows">
        <WorktreeSessions projectRoot={project.root} path={null} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * A project's worktrees, after its Local row, newest first by when they were
 * made; each with its sessions below it.
 */
function ProjectWorktrees({ project }: { project: ListedProject }) {
  const listed = useAppStore((state) => state.worktrees[project.root])
  const known = useAppStore((state) => state.knownWorktrees)
  const withSessions = useAppStore(
    useShallow((state) => sessionWorktrees(state.sessions, project.root)),
  )
  const rows = useMemo(
    () => worktreeRows(listed, withSessions, known),
    [listed, withSessions, known],
  )
  return rows.map((worktree) => (
    <WorktreeEntry key={worktree.path} project={project} worktree={worktree} />
  ))
}

/**
 * What slides open below a project's row while it is expanded: its Local row
 * and its worktrees, or a line saying it has no sessions.
 */
export function ProjectRows({ project }: { project: ListedProject }) {
  // Whether nothing is listed below its row: known once its worktrees have been read.
  // Saved sessions of a worktree show only below the worktree's row.
  const empty = useAppStore(
    (state) =>
      state.worktrees[project.root]?.length === 0 &&
      !state.sessions.some((session) => session.projectRoot === project.root) &&
      !hasLocalSessions(state, project.root),
  )
  return (
    <CollapsibleContent render={<ul />} className={SLIDING_ROWS} data-testid="project-rows">
      {empty ? (
        // Where its worktrees' icons would be.
        <NoSessions className="pl-5" testId="no-sessions" />
      ) : (
        <>
          <LocalEntry project={project} />
          <ProjectWorktrees project={project} />
        </>
      )}
    </CollapsibleContent>
  )
}
