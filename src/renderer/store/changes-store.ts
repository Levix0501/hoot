import type { CodeViewItemScrollTarget, CodeViewLineScrollTarget } from '@pierre/diffs'
import { create } from 'zustand'
import type { WorktreeChangesResult } from '../../shared/worktrees'
import { changedFiles, type ChangedFile } from '../lib/worktree-changes'

/** What a worktree changed, as read last, or why that could not be told. */
export interface ReadChanges {
  /** The changed files, in a file tree's order; `null` until first read. */
  files: readonly ChangedFile[] | null
  /** Whether its work was merged as they were read (see `WorktreeChangesResult`). */
  merged: boolean
  /** Why they could not be read, the last time they could not. */
  failure: string | null
  /** Whether its agent was at rest as they were read, and has not worked since. */
  atRest: boolean
}

/** Changes not read yet. */
export const UNREAD: ReadChanges = { files: null, merged: false, failure: null, atRest: false }

/** How a file's lines show: one column, old beside new, or old beside new on a wide enough view. */
export type DiffMode = 'unified' | 'split' | 'auto'

/** How a worktree's changes show in their tab, as long as they have it, also while another shows. */
export interface ChangesView {
  /** Whether long lines wrap. */
  wrap: boolean
  mode: DiffMode
  /** The files folded, once the user folded or unfolded one; `null` till then. */
  folds: ReadonlySet<string> | null
  /** The width of the changed files' pane, in CSS pixels. */
  filesWidth: number
  /** The file or line the diffs were scrolled to as they last left the screen; `null` at their start. */
  place: CodeViewItemScrollTarget | CodeViewLineScrollTarget | null
}

/** The width of the changed files' pane until it is dragged. */
export const FILES_WIDTH = 250

/** How changes show at first. */
export const NEW_VIEW: ChangesView = {
  wrap: false,
  mode: 'auto',
  folds: null,
  filesWidth: FILES_WIDTH,
  place: null,
}

/** A one-shot request to scroll a worktree's changes view to a specific file. */
export interface ChangesTarget {
  path: string
  seq: number
}

let nextTargetSeq = 0

/**
 * What each worktree changed as read last, by its path, which shows at once
 * wherever it shows next, and how the changes show in their tab.
 */
export const useChanges = create<{
  byWorktree: Readonly<Record<string, ReadChanges | undefined>>
  views: Readonly<Record<string, ChangesView | undefined>>
  targets: Readonly<Record<string, ChangesTarget | undefined>>
}>()(() => ({ byWorktree: {}, views: {}, targets: {} }))

function setChanges(worktreePath: string, change: (before: ReadChanges) => ReadChanges): void {
  useChanges.setState((state) => {
    const before = state.byWorktree[worktreePath] ?? UNREAD
    const after = change(before)
    if (after === before) return state
    return { byWorktree: { ...state.byWorktree, [worktreePath]: after } }
  })
}

/**
 * Takes in what reading a worktree's changes came to. With `atRest`, its
 * agent was at rest as that began, so that they are there to take over (see
 * `readyWork`); without, what is known of that stays. Those read before stay
 * when they could not be read again.
 */
export function takeChanges(
  worktreePath: string,
  result: WorktreeChangesResult,
  atRest: boolean,
): void {
  setChanges(worktreePath, (before) => {
    if (!result.ok) return { ...before, failure: result.message }
    const files = changedFiles(before.files, result.files)
    const { merged } = result
    const rests = before.atRest || atRest
    const same =
      files === before.files &&
      merged === before.merged &&
      before.failure === null &&
      before.atRest === rests
    return same ? before : { files, merged, failure: null, atRest: rests }
  })
}

/** Notes that a worktree's agent works: it may leave other changes than those read before. */
export function noteAgentAtWork(worktreePath: string): void {
  setChanges(worktreePath, (before) => (before.atRest ? { ...before, atRest: false } : before))
}

/** What a worktree has for the user to take over: the files it changed, to merge and review, or that they are merged. */
export type ReadyWork = readonly ChangedFile[] | 'merged'

/**
 * What a worktree has for the user to take over, once read with its agent at
 * rest; `null` before, and while it changed nothing. Merged comes first:
 * merged as commits of its own, as by a squash merge, it still differs from
 * where it parted.
 */
export function readyWork({ files, merged, atRest }: ReadChanges): ReadyWork | null {
  if (!atRest || files === null) return null
  if (merged) return 'merged'
  return files.length > 0 ? files : null
}

/** How a worktree's changes show in their tab. */
export function changesView(worktreePath: string): ChangesView {
  return useChanges.getState().views[worktreePath] ?? NEW_VIEW
}

/** Changes how a worktree's changes show in their tab. */
export function setChangesView(worktreePath: string, change: Partial<ChangesView>): void {
  useChanges.setState(({ views }) => ({
    views: { ...views, [worktreePath]: { ...(views[worktreePath] ?? NEW_VIEW), ...change } },
  }))
}

/** Has a worktree's changes show as at first, as in a new tab. */
export function resetChangesView(worktreePath: string): void {
  useChanges.setState(({ views }) => ({ views: { ...views, [worktreePath]: undefined } }))
}

/** Requests that a worktree's changes tab unfold and scroll to `path`. */
export function focusChangesFile(worktreePath: string, path: string): void {
  nextTargetSeq += 1
  const seq = nextTargetSeq
  useChanges.setState(({ targets }) => ({ targets: { ...targets, [worktreePath]: { path, seq } } }))
}

/** Clears a consumed focus request for `worktreePath` if its sequence still matches. */
export function clearChangesTarget(worktreePath: string, seq: number): void {
  useChanges.setState(({ targets }) =>
    targets[worktreePath]?.seq === seq
      ? { targets: { ...targets, [worktreePath]: undefined } }
      : {},
  )
}
