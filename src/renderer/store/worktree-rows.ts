import { folderName } from '../../shared/paths'
import { compareWorktrees, type WorktreeInfo } from '../../shared/worktrees'
import { tabKey } from './session-order'

/**
 * A worktree row of the sidebar: of a worktree Git lists, or of one Git no
 * longer lists that still has open sessions, which shows as missing.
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
 * The worktrees of a project with rows in the sidebar, newest first: those
 * Git lists, and those its sessions run in that Git no longer lists, as they
 * were last known.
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
interface AnySession<S, R> {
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

/** A row below a project's in the sidebar: that of a session, or of a worktree without any. */
interface ProjectRow<S, R> extends AnySession<S, R> {
  /**
   * The worktree it is in; `null` for a session in the project's own folder,
   * and for a closed one while the worktrees have not been read.
   */
  worktree: WorktreeRow | null
  /** Whether it is the first row of its worktree, which stands for the worktree too. */
  first: boolean
}

/**
 * The rows below a project's in the sidebar, in the order they were made, the
 * oldest on top: one for each of its sessions, open or closed, whichever of
 * its folders it is in, and one for each worktree without any, by when the
 * worktree was made. A row thus stays where it is as its session closes and
 * opens again, and that of a new session comes last. A closed session whose
 * worktree is gone has none. `listed` is `undefined` while the worktrees have
 * not been read.
 */
export function projectRows<
  S extends OpenSession & InWorktree,
  R extends SavedSession & InWorktree,
>(
  sessions: readonly S[],
  savedSessions: readonly R[],
  listed: readonly WorktreeInfo[] | undefined,
  known: Readonly<Record<string, WorktreeInfo>>,
): ProjectRow<S, R>[] {
  const openIn = sessions.flatMap(({ worktreePath }) => worktreePath ?? [])
  const worktrees = worktreeRows(listed, openIn, known)
  const rows: ProjectRow<S, R>[] = []
  const withRow = new Set<string>()
  for (const session of sessionsAsMade(sessions, savedSessions)) {
    const path = (session.open ?? session.closed)?.worktreePath ?? null
    const worktree = worktrees.find((row) => row.path === path) ?? null
    if (path === null || worktree === null) {
      if (path !== null && listed !== undefined) continue
      rows.push({ ...session, worktree: null, first: false })
    } else {
      rows.push({ ...session, worktree, first: !withRow.has(path) })
      withRow.add(path)
    }
  }
  for (const worktree of worktrees) {
    const { path, createdAt } = worktree
    if (withRow.has(path)) continue
    rows.push({ key: path, madeAt: createdAt, open: null, closed: null, worktree, first: true })
  }
  return rows.toSorted(byMaking)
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
