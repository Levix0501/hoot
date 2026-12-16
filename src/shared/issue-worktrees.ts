import { compareWorktrees, type WorktreeInfo } from './worktrees'

/**
 * The name of the branch Hoot creates for an issue: `issue-` and its number,
 * such as `issue-12`.
 */
export function issueBranchName(issueId: number): string {
  return `issue-${issueId}`
}

/**
 * The name tried for an issue's branch at an attempt, counted from 1: the
 * name itself first, then the name with `-2`, `-3` and on, while a branch of
 * the name tried before exists.
 */
export function issueBranchAttempt(name: string, attempt: number): string {
  return attempt === 1 ? name : `${name}-${attempt}`
}

/** Whether a branch is one of an issue's: `issue-12`, or a name that starts with `issue-12-`. */
export function isIssueBranch(branch: string, issueId: number): boolean {
  const prefix = issueBranchName(issueId)
  return branch === prefix || branch.startsWith(`${prefix}-`)
}

/**
 * The number of the issue a branch is one of (see `isIssueBranch`): 12 for
 * `issue-12`, `issue-12-2` or `issue-12-login`; `null` for any other name.
 */
export function issueOfBranch(branch: string): number | null {
  const match = /^issue-([1-9]\d*)(?:-|$)/.exec(branch)
  if (match === null) return null
  const issueId = Number(match[1])
  return Number.isSafeInteger(issueId) ? issueId : null
}

/**
 * The worktree work on an issue goes on in, among the worktrees of the
 * project the issue belongs to: one whose folder exists, on one of the
 * issue's branches; the first in the sidebar's order when there are several.
 * `null` when there is none.
 */
export function issueWorktree(
  worktrees: readonly WorktreeInfo[],
  issueId: number,
): WorktreeInfo | null {
  const candidates = worktrees.filter(
    (worktree) =>
      !worktree.missing && worktree.branch !== null && isIssueBranch(worktree.branch, issueId),
  )
  return candidates.toSorted(compareWorktrees)[0] ?? null
}
