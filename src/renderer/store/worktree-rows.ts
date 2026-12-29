import { folderName } from '../../shared/paths'
import { compareWorktrees, type WorktreeInfo } from '../../shared/worktrees'
import { tabKey } from './session-order'

/**
 * A worktree as the sidebar has it: one Git lists, or one Git no longer lists
 * that still has open sessions, which shows as missing.
 */
export type WorktreeRow = WorktreeInfo

function fallbackInfo(path: string): WorktreeInfo {
  return {
    path,
    branch: null,
    displayName: folderName(path),
    name: null,
    issueId: null,
    createdAt: 0,
    missing: true,
    deleting: false,
    locked: false,
    lockReason: null,
    innerMembers: [],
  }
}

/**
 * The worktrees of a project in the sidebar, newest first: those Git lists,
 * and those its sessions run in that Git no longer lists, as they were last
 * known.
 */
export function worktreeRows(
  listed: readonly WorktreeInfo[] | undefined,
  sessionWorktrees: readonly string[],
  known: Readonly<Record<string, WorktreeInfo>>,
): WorktreeRow[] {
  const rows: WorktreeRow[] = [...(listed ?? [])]
  const paths = new Set(rows.map((row) => row.path))
  for (const path of sessionWorktrees) {
    if (paths.has(path)) continue
    paths.add(path)
    rows.push({
      ...(known[path] ?? fallbackInfo(path)),
      missing: true,
      deleting: false,
      locked: false,
      lockReason: null,
    })
  }
  return rows.toSorted(compareWorktrees)
}

/** Something in a worktree, or with `null`, in none. */
interface InWorktree {
  worktreePath: string | null
}

/** What an open session's place among the others goes by. */
interface OpenSession {
  id: string
  savedSessionId: string | null
  createdAt: number
}

/** What a saved session's place among the others goes by, open or not. */
interface SavedSession {
  id: string
  createdAt: number
}

/** A session, open or closed. */
export interface AnySession<S, R> {
  /** The key of its tab (see `tabKey`), which it keeps as it closes and opens again. */
  key: string
  /** Milliseconds since the Unix epoch, when it was made (see `sessionsAsMade`). */
  madeAt: number
  /** The session, while it is open. */
  open: S | null
  /** The saved session, while it is closed. */
  closed: R | null
}

/** Orders by when each was made, and those made at the same moment always the same way. */
function byMaking(a: { key: string; madeAt: number }, b: { key: string; madeAt: number }): number {
  return a.madeAt - b.madeAt || a.key.localeCompare(b.key)
}

/**
 * Sessions, open and closed, in the order they were made, in which each stays
 * where it is as it closes and opens again. A saved session was made when Hoot
 * first kept it, however often it was opened since, as `savedSessions` has it.
 */
export function sessionsAsMade<S extends OpenSession, R extends SavedSession>(
  sessions: readonly S[],
  savedSessions: readonly R[],
): AnySession<S, R>[] {
  const keptAt = new Map(savedSessions.map(({ id, createdAt }) => [id, createdAt]))
  const openKeys = new Set(sessions.map(tabKey))
  return [
    ...sessions.map((session) => {
      const key = tabKey(session)
      return { key, madeAt: keptAt.get(key) ?? session.createdAt, open: session, closed: null }
    }),
    ...savedSessions
      .filter(({ id }) => !openKeys.has(id))
      .map((saved) => ({ key: saved.id, madeAt: saved.createdAt, open: null, closed: saved })),
  ].toSorted(byMaking)
}

/** Open sessions in the order they were made (see `sessionsAsMade`), whatever tabs they have. */
export function asMade<S extends OpenSession>(
  sessions: readonly S[],
  savedSessions: readonly SavedSession[],
): S[] {
  return sessionsAsMade(sessions, savedSessions).flatMap(({ open }) => open ?? [])
}

/** A branch of a project in the sidebar: the folder it is checked out in, and what is there. */
interface ProjectBranch<S, R> {
  /** The worktree; `null` for the project's own folder. */
  worktree: WorktreeRow | null
  /** The sessions there, open and closed, in the order they were made (see `sessionsAsMade`). */
  sessions: AnySession<S, R>[]
}

/**
 * The branches of a project in the sidebar, whether or not they have
 * sessions: first that of the project's own folder, then those of its
 * worktrees in the order these were made, the oldest first. Each thus stays
 * where it is, as do its sessions, while those close and open again, and a new
 * one comes last. The closed sessions of a worktree that is gone are in none,
 * nor are those of any while the worktrees have not been read, when `listed`
 * is `undefined`.
 */
export function projectBranches<
  S extends OpenSession & InWorktree,
  R extends SavedSession & InWorktree,
>(
  sessions: readonly S[],
  savedSessions: readonly R[],
  listed: readonly WorktreeInfo[] | undefined,
  known: Readonly<Record<string, WorktreeInfo>>,
): ProjectBranch<S, R>[] {
  const byFolder = Map.groupBy(
    sessionsAsMade(sessions, savedSessions),
    ({ open, closed }) => (open ?? closed)?.worktreePath ?? null,
  )
  const openIn = sessions.flatMap(({ worktreePath }) => worktreePath ?? [])
  const worktrees = worktreeRows(listed, openIn, known)
    .map((worktree) => {
      const there = byFolder.get(worktree.path) ?? []
      // Not known for one that is missing, unless Hoot made it: about when its first session was.
      const madeAt = worktree.createdAt || (there[0]?.madeAt ?? 0)
      return { worktree, sessions: there, madeAt }
    })
    .toSorted((a, b) => a.madeAt - b.madeAt)
  return [
    { worktree: null, sessions: byFolder.get(null) ?? [] },
    ...worktrees.map(({ worktree, sessions: there }) => ({ worktree, sessions: there })),
  ]
}

/** Something of a project. */
interface InProject {
  projectRoot: string
}

/**
 * The open sessions of every project in the order of their rows in the
 * sidebar: by project in the order of `projects`, those of other computers'
 * projects, which it does not have, last; and those of each by branch (see
 * `projectBranches`).
 */
export function sidebarOrder<
  S extends OpenSession & InWorktree & InProject,
  R extends SavedSession & InWorktree & InProject,
>(
  projects: readonly { root: string }[],
  { sessions, savedSessions }: { sessions: readonly S[]; savedSessions: readonly R[] },
  worktrees: Readonly<Record<string, readonly WorktreeInfo[]>>,
  known: Readonly<Record<string, WorktreeInfo>>,
): S[] {
  const roots = new Set([
    ...projects.map(({ root }) => root),
    ...sessions.map(({ projectRoot }) => projectRoot),
  ])
  return [...roots].flatMap((root) => {
    const isHere = ({ projectRoot }: InProject) => projectRoot === root
    return projectBranches(
      sessions.filter(isHere),
      savedSessions.filter(isHere),
      worktrees[root],
      known,
    ).flatMap((branch) => branch.sessions.flatMap(({ open }) => open ?? []))
  })
}

/** Sessions of the window: the open ones, and the saved ones, open or not. */
interface Sessions<S, R> {
  sessions: S[]
  savedSessions: R[]
}

/**
 * The sessions as the window lists them with what they work on: those of a
 * worktree being deleted as they were when that began (`deletingWorktrees`,
 * by worktree), whatever is left of them, so that what lists them stays
 * where and as it was until the worktree is gone.
 */
export function listedSessions<S extends InWorktree, R extends InWorktree>(
  now: Sessions<S, R> & { deletingWorktrees: Readonly<Record<string, Sessions<S, R>>> },
): Sessions<S, R> {
  const { deletingWorktrees } = now
  const before = Object.values(deletingWorktrees)
  if (before.length === 0) return now
  const stays = ({ worktreePath }: InWorktree) =>
    worktreePath === null || deletingWorktrees[worktreePath] === undefined
  return {
    sessions: [...now.sessions.filter(stays), ...before.flatMap(({ sessions }) => sessions)],
    savedSessions: [
      ...now.savedSessions.filter(stays),
      ...before.flatMap(({ savedSessions }) => savedSessions),
    ],
  }
}
