import slugify from '@sindresorhus/slugify'
import { hasUntransliterableText } from './worktree-names'

/**
 * The name of the branch Hoot creates for an issue without a branch of its
 * own: `issue-` and its number, such as `issue-12`.
 */
export function issueBranchName(issueId: number): string {
  return `issue-${issueId}`
}

/** The longest branch an issue keeps, in characters. */
export const ISSUE_BRANCH_MAX_LENGTH = 100

/**
 * The branch an issue keeps for a name given for it, as the agent that
 * wrote the issue gives one: each part between slashes transliterated and
 * slugified, as `fix/login-error` for `Fix/Login error`, cut back to the
 * last whole word within `ISSUE_BRANCH_MAX_LENGTH`. Every such name is one
 * Git takes for a branch. `null` for a name with text that cannot become
 * ASCII, such as Chinese, or with a part that comes to nothing, as one of
 * symbols alone: what would be left of it would not say what it named.
 */
export function issueBranchOf(name: string): string | null {
  if (hasUntransliterableText(name)) return null
  const parts = name
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part !== '')
  if (parts.length === 0) return null
  const slugs = parts.map((part) => slugify(part))
  if (slugs.includes('')) return null
  const branch = slugs.join('/')
  if (branch.length <= ISSUE_BRANCH_MAX_LENGTH) return branch
  // One past the limit, to tell whether the word there ends at it.
  const cut = branch.slice(0, ISSUE_BRANCH_MAX_LENGTH + 1)
  const dash = cut.lastIndexOf('-')
  // Back to the end of a whole word of the last part, never to a part
  // before it; a word that long is cut where it reaches the limit.
  const end = dash > cut.lastIndexOf('/') ? dash : ISSUE_BRANCH_MAX_LENGTH
  return cut.slice(0, end).replace(/[-/]+$/, '')
}

/** Whether a name is a branch an issue keeps as it is (see `issueBranchOf`). */
export function isIssueBranchName(name: string): boolean {
  return issueBranchOf(name) === name
}

/**
 * The name tried for an issue's branch at an attempt, counted from 1: the
 * name itself first, then the name with `-2`, `-3` and on, while a branch of
 * the name tried before exists.
 */
export function issueBranchAttempt(name: string, attempt: number): string {
  return attempt === 1 ? name : `${name}-${attempt}`
}
