import { folderName } from '../../shared/paths'
import { compareWorktrees, type WorktreeInfo } from '../../shared/worktrees'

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
 * The worktree rows of a project, in sidebar order: its worktrees as Git
 * lists them, and the worktrees its sessions run in that Git no longer lists,
 * as they were last known.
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

/**
 * Of the open sessions of a worktree, the one made first, whatever the order
 * of their tabs, whose row goes by the worktree's name (see `WorktreeItem`);
 * `undefined` without any. A saved session was made when Hoot first kept it,
 * however often it was opened since, as `savedSessions` has it.
 */
export function firstMade<S extends { savedSessionId: string | null; createdAt: number }>(
  sessions: readonly S[],
  savedSessions: readonly { id: string; createdAt: number }[],
): S | undefined {
  const madeAt = ({ savedSessionId, createdAt }: S) =>
    savedSessions.find(({ id }) => id === savedSessionId)?.createdAt ?? createdAt
  return sessions.toSorted((a, b) => madeAt(a) - madeAt(b))[0]
}

/** Something in a worktree, or with `null`, in none. */
interface InWorktree {
  worktreePath: string | null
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
