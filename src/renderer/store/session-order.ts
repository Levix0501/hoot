import { CHATS_FOLDER, folderKey, type PanelFolder } from '../../shared/files'
import type { Project } from '../../shared/ipc'

/**
 * Sessions in sidebar order: grouped by project in the order of the project
 * list. Within a project come first the sessions in its own folder, which
 * its row stands for, then those of each of its worktrees in the order of
 * the worktree rows (`worktreeOrder` gives the roots of a project's worktree
 * rows); each in the order the sessions are given in, which is the order of
 * their tabs.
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
 * The row of tabs a session's tab is in, by its key in `layouts`: the root
 * of the worktree the session runs in, which for the project's own folder is
 * the project's root.
 */
export function tabStrip(session: { projectRoot: string; worktreePath: string | null }): string {
  return session.worktreePath ?? session.projectRoot
}

/**
 * The row of tabs of a project's folder that the main area shows for the
 * project, as once the project's tab is chosen, by its key: of
 * the rows that have tabs open in the project's own folder and in its
 * worktrees — those of its sessions, in the order of `sessions`, then those
 * where only files are open, as `files` gives the open files of each folder
 * by key, those where only web pages are (`browsers`), and the row of the
 * project's own folder where only the project's own pages are (`pages`) — the
 * one the main area showed last, as `shown` lists the rows it showed, the one
 * shown last first; else the first of them. `null` while none has tabs open.
 */
export function projectRow(
  projectRoot: string,
  sessions: readonly { projectRoot: string; worktreePath: string | null }[],
  files: Readonly<Record<string, { folder: PanelFolder; tabs: readonly unknown[] }>>,
  browsers: readonly { strip: string; folder: PanelFolder }[],
  shown: readonly string[],
  pages = false,
): string | null {
  const rows = [
    ...sessions.flatMap((session) =>
      session.projectRoot === projectRoot ? [tabStrip(session)] : [],
    ),
    ...Object.entries(files).flatMap(([key, open]) =>
      open.folder.projectRoot === projectRoot && open.tabs.length > 0 ? [key] : [],
    ),
    ...browsers.flatMap((tab) => (tab.folder.projectRoot === projectRoot ? [tab.strip] : [])),
    ...(pages ? [projectRoot] : []),
  ]
  return shown.find((row) => rows.includes(row)) ?? rows[0] ?? null
}

/**
 * The key of a session's tab: the id of its saved session, which the
 * session that continues it after an unexpected end keeps, or else its own
 * id.
 */
export function tabKey(session: { id: string; savedSessionId: string | null }): string {
  return session.savedSessionId ?? session.id
}

/**
 * Tabs, or the sessions of tabs, in the order of the tabs: first those whose
 * keys `order` has, in its order, which is the order of the tabs in their
 * panes; then the others in the order they were made, so that a new tab
 * comes last.
 */
export function inTabOrder<T extends { createdAt: number }>(
  tabs: readonly T[],
  key: (tab: T) => string,
  order: readonly string[],
): T[] {
  const places = new Map(order.map((tab, index) => [tab, index]))
  const place = (tab: T) => places.get(key(tab)) ?? order.length
  return tabs.toSorted((a, b) => place(a) - place(b) || a.createdAt - b.createdAt)
}
