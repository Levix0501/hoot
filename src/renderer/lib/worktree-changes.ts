import { parseDiffFromFile, type ChangeTypes, type FileDiffMetadata } from '@pierre/diffs'
import type { WorktreeChange } from '../../shared/worktrees'

/** A file a worktree changed, as its changes show it. */
export interface ChangedFile {
  path: string
  name: string
  /** The folder it is in, from the worktree's root; empty at the root. */
  folder: string
  /** The path it had before, for a file renamed; `null` otherwise. */
  oldPath: string | null
  type: ChangeTypes
  added: number
  removed: number
  /** Why its lines are left out (see `WorktreeChange`); `null` when they show. */
  omitted: WorktreeChange['omitted']
  diff: FileDiffMetadata
  /** What Hoot read of it, which tells whether it changed since. */
  read: WorktreeChange
  /** How many times it was read not as it was before, by which its diff on screen is drawn again. */
  version: number
}

/** Paths in a file tree's order: a folder's entries before the files beside it, each by name. */
export function treeOrder(a: string, b: string): number {
  const left = a.split('/')
  const right = b.split('/')
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    if (left[index] === right[index]) continue
    const leftFolder = index < left.length - 1
    const rightFolder = index < right.length - 1
    if (leftFolder !== rightFolder) return leftFolder ? -1 : 1
    return left[index].localeCompare(right[index])
  }
  return left.length - right.length
}

/**
 * A changed file from what Hoot read of it, its lines compared as Git would:
 * a line that differs only by the carriage return at its end is the same,
 * as when Git converts line endings. One whose text is left out has no lines.
 */
export function changedFile(change: WorktreeChange, version = 1): ChangedFile {
  const diff = parseDiffFromFile(
    change.status === 'added'
      ? null
      : { name: change.oldPath ?? change.path, contents: change.before ?? '' },
    change.status === 'deleted' ? null : { name: change.path, contents: change.after ?? '' },
    { stripTrailingCr: true },
  )
  const slash = change.path.lastIndexOf('/')
  return {
    path: change.path,
    name: change.path.slice(slash + 1),
    folder: change.path.slice(0, Math.max(slash, 0)),
    oldPath: change.oldPath,
    type: diff.type,
    added: diff.hunks.reduce((sum, hunk) => sum + hunk.additionLines, 0),
    removed: diff.hunks.reduce((sum, hunk) => sum + hunk.deletionLines, 0),
    omitted: change.omitted,
    diff,
    read: change,
    version,
  }
}

const sameRead = (a: WorktreeChange, b: WorktreeChange): boolean =>
  a.path === b.path &&
  a.oldPath === b.oldPath &&
  a.status === b.status &&
  a.before === b.before &&
  a.after === b.after &&
  a.omitted === b.omitted

/**
 * The changed files, in a file tree's order, from what Hoot read: a file
 * read as it was in `previous` stays as it was there, not compared again,
 * and `previous` itself stays when no file changed.
 */
export function changedFiles(
  previous: readonly ChangedFile[] | null,
  changes: readonly WorktreeChange[],
): readonly ChangedFile[] {
  const known = new Map(previous?.map((file) => [file.path, file]))
  const next = changes
    .map((change) => {
      const before = known.get(change.path)
      if (before === undefined) return changedFile(change)
      return sameRead(before.read, change) ? before : changedFile(change, before.version + 1)
    })
    .toSorted((a, b) => treeOrder(a.path, b.path))
  const same =
    previous !== null &&
    next.length === previous.length &&
    next.every((file, index) => file === previous[index])
  return same ? previous : next
}

/** Whether a file has lines to show, which its head folds and unfolds. */
export const hasLines = (file: ChangedFile): boolean => file.diff.hunks.length > 0
