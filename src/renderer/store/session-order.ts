import { CHATS_FOLDER, folderKey } from '../../shared/files'
import type { Project } from '../../shared/ipc'

/**
 * Sessions in sidebar order: grouped by project in the order of the project
 * list. Within a project come first the sessions in its own folder, which
 * its row stands for, then those of each of its worktrees in the order of
 * the worktree rows (`worktreeOrder` gives the roots of a project's worktree
 * rows); each in the order the sessions are given in.
 */
export function sidebarOrder<T extends { projectRoot: string; worktreePath: string | null }>(
  projects: readonly Project[],
  sessions: readonly T[],
  worktreeOrder: (projectRoot: string) => readonly string[] = () => [],
): T[] {
  const roots = new Set(projects.map((project) => project.root))
  return [
    ...projects.flatMap((project) => {
      const own = sessions.filter((session) => session.projectRoot === project.root)
      const worktrees = worktreeOrder(project.root)
      const listed = new Set(worktrees)
      return [
        ...own.filter((session) => session.worktreePath === null),
        ...worktrees.flatMap((path) => own.filter((session) => session.worktreePath === path)),
        // Not expected: every worktree a session runs in has a row.
        ...own.filter(
          (session) => session.worktreePath !== null && !listed.has(session.worktreePath),
        ),
      ]
    }),
    // Not expected: a session's project leaves the list only after it is closed.
    ...sessions.filter((session) => !roots.has(session.projectRoot)),
  ]
}

/**
 * The session `offset` steps from the current one in sidebar order, wrapping
 * around at either end.
 */
export function relativeSession(
  order: readonly string[],
  current: string | null,
  offset: 1 | -1,
): string | null {
  if (order.length === 0) return null
  const index = current === null ? -1 : order.indexOf(current)
  if (index === -1) return offset === 1 ? order[0]! : order.at(-1)!
  return order[(index + offset + order.length) % order.length]!
}

/** The key in `layouts` of the row of tabs of no folder, where only files are (see `CHATS_FOLDER`). */
export const CHAT_TABS = folderKey(CHATS_FOLDER)

/**
 * The row of tabs that a folder's tabs are in, its sessions', its files' and
 * its web pages', by its key in `layouts`: its project's root, as a project
 * has one row, for its own folder and its worktrees together.
 */
export function tabStrip(folder: { projectRoot: string }): string {
  return folder.projectRoot
}

/**
 * The key of a session's tab: the id of its saved session, which the
 * session that continues it after an unexpected end keeps, or else its own
 * id.
 */
export function tabKey(session: { id: string; savedSessionId: string | null }): string {
  return session.savedSessionId ?? session.id
}
