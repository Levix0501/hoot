import { isIssueOpen, statusOnceDiscarded } from '../../shared/issues'
import type { IssueStore } from './issue-store'

/**
 * Makes the issue of a worktree deleted once its work was merged done,
 * unless it is done or canceled already, or gone.
 */
export function completeIssue(issues: Pick<IssueStore, 'get' | 'update'>, issueId: number): void {
  const issue = issues.get(issueId)
  if (issue !== null && isIssueOpen(issue)) issues.update(issueId, { status: 'done' })
}

/**
 * Takes the issue of a worktree whose work was thrown away out of progress
 * (see `statusOnceDiscarded`), unless it is gone.
 */
export function discardIssue(issues: Pick<IssueStore, 'get' | 'update'>, issueId: number): void {
  const issue = issues.get(issueId)
  if (issue === null) return
  const status = statusOnceDiscarded(issue.status)
  if (status !== issue.status) issues.update(issueId, { status })
}
