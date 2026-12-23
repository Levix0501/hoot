import { create } from 'zustand'
import type { WorktreeChangesResult } from '../../shared/worktrees'
import { changedFiles, type ChangedFile } from '../lib/worktree-changes'

/** What a worktree changed, as read last, or why that could not be told. */
export interface ReadChanges {
  /** The changed files, in a file tree's order; `null` until first read. */
  files: readonly ChangedFile[] | null
  /** Why they could not be read, the last time they could not. */
  failure: string | null
  /** Whether its agent was at rest as they were read, and has not worked since. */
  atRest: boolean
}

/** Changes not read yet. */
export const UNREAD: ReadChanges = { files: null, failure: null, atRest: false }

/** What each worktree changed as read last, by its path, which shows at once wherever it shows next. */
export const useChanges = create<{
  byWorktree: Readonly<Record<string, ReadChanges | undefined>>
}>()(() => ({ byWorktree: {} }))

function setChanges(worktreePath: string, change: (before: ReadChanges) => ReadChanges): void {
  useChanges.setState((state) => {
    const before = state.byWorktree[worktreePath] ?? UNREAD
    const after = change(before)
    if (after === before) return state
    return { byWorktree: { ...state.byWorktree, [worktreePath]: after } }
  })
}

/**
 * Takes in what reading a worktree's changes came to, which began while its
 * agent was at rest or not (`atRest`). Those read before stay when they
 * could not be read again.
 */
export function takeChanges(
  worktreePath: string,
  result: WorktreeChangesResult,
  atRest: boolean,
): void {
  setChanges(worktreePath, (before) => {
    if (!result.ok) return { ...before, failure: result.message }
    const files = changedFiles(before.files, result.files)
    const same = files === before.files && before.failure === null && before.atRest === atRest
    return same ? before : { files, failure: null, atRest }
  })
}

/** Notes that a worktree's agent works: it may leave other changes than those read before. */
export function noteAgentAtWork(worktreePath: string): void {
  setChanges(worktreePath, (before) => (before.atRest ? { ...before, atRest: false } : before))
}

/**
 * The files to merge and review in a worktree: those it changed, once read
 * with its agent at rest; `null` before, and when it changed none, which
 * leaves nothing to merge or review.
 */
export function filesToReview(changes: ReadChanges): readonly ChangedFile[] | null {
  const { files, atRest } = changes
  return atRest && files !== null && files.length > 0 ? files : null
}
