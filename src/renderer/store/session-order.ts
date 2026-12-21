import { folderKey, type PanelFolder } from '../../shared/files'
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
 * The session shown once the sessions in `closing` are closed: the current
 * one if it stays; otherwise the first remaining tab after it in its row of
 * tabs, else the last remaining one before it there; once its row has no tab
 * left, the first remaining session after it in switch order that `canShow`
 * allows, else the last such one before it; otherwise none. `strip` gives
 * the row of a session's tab (see `tabStrip`).
 */
export function currentAfterClosing<T extends { id: string }>(
  order: readonly T[],
  current: string | null,
  closing: ReadonlySet<string>,
  strip: (session: T) => string,
  canShow: (session: T) => boolean = () => true,
): string | null {
  if (current === null || !closing.has(current)) return current
  const index = order.findIndex((session) => session.id === current)
  const row = index === -1 ? null : strip(order[index]!)
  const stays = (session: T) => !closing.has(session.id)
  const after = order.slice(index + 1).filter(stays)
  const before = order.slice(0, Math.max(index, 0)).filter(stays)
  const inRow = (session: T) => strip(session) === row
  const next =
    after.find(inRow) ?? before.findLast(inRow) ?? after.find(canShow) ?? before.findLast(canShow)
  return next?.id ?? null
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

/**
 * The key in `layouts` of the chats' row of tabs, which no folder's root
 * is: the roots of projects and worktrees are absolute paths.
 */
export const CHAT_TABS = 'chats'

/**
 * The row of tabs a session's tab is in, by its key in `layouts`: for a
 * chat's session, the row of the folder it is open in (`openIn`), or the
 * chats' (`CHAT_TABS`) when it is open in none; otherwise the root of the
 * worktree the session runs in, which for the project's own folder is the
 * project's root.
 */
export function tabStrip(session: {
  projectRoot: string
  worktreePath: string | null
  chatId: string | null
  openIn: PanelFolder | null
}): string {
  if (session.chatId === null) return session.worktreePath ?? session.projectRoot
  return session.openIn === null ? CHAT_TABS : folderKey(session.openIn)
}

/**
 * The row of tabs of a project's folder that the main area shows once the
 * project is chosen in the column of projects, by its key: of the rows that
 * have tabs open in the project's own folder and in its worktrees — those
 * of its sessions and of the chats open beside them, in the order of
 * `sessions`, then those where only files are open, as `files` gives the
 * open files of each folder by key — the one the main area showed last, as
 * `shown` lists the rows it showed, the one shown last first; else the
 * first of them. `null` while none has tabs open.
 */
export function projectRow(
  projectRoot: string,
  sessions: readonly {
    projectRoot: string
    worktreePath: string | null
    chatId: string | null
    openIn: PanelFolder | null
  }[],
  files: Readonly<Record<string, { folder: PanelFolder; tabs: readonly unknown[] }>>,
  shown: readonly string[],
): string | null {
  const rows = [
    ...sessions.flatMap((session) => {
      const folder = session.chatId === null ? session : session.openIn
      return folder?.projectRoot === projectRoot ? [tabStrip(session)] : []
    }),
    ...Object.entries(files).flatMap(([key, open]) =>
      open.folder.projectRoot === projectRoot && open.tabs.length > 0 ? [key] : [],
    ),
  ]
  return shown.find((row) => rows.includes(row)) ?? rows[0] ?? null
}

/**
 * The key of a session's tab: the id of its saved session or chat, which
 * the session that continues it after an unexpected end keeps, or else its
 * own id.
 */
export function tabKey(session: {
  id: string
  savedSessionId: string | null
  chatId: string | null
}): string {
  return session.savedSessionId ?? session.chatId ?? session.id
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
