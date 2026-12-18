import { describe, expect, it } from 'vitest'
import {
  ISSUE_BRANCH_MAX_LENGTH,
  isIssueBranchName,
  issueBranchAttempt,
  issueBranchName,
  issueBranchOf,
  issueOfBranch,
  issueWorktree,
  worktreeIssue,
} from './issue-worktrees'
import type { WorktreeInfo } from './worktrees'

/** A worktree of the project gamma on a branch, or detached for `null`. */
function worktree(branch: string | null, changes: Partial<WorktreeInfo> = {}): WorktreeInfo {
  const name = branch?.replaceAll('/', '-') ?? 'abc1234'
  return {
    path: `/home/.hoot/worktrees/gamma/${name}`,
    branch,
    displayName: branch ?? name,
    name: null,
    issueId: null,
    createdAt: 0,
    missing: false,
    locked: false,
    lockReason: null,
    innerMembers: [],
    ...changes,
  }
}

describe('issueBranchName', () => {
  it("is `issue-` and the issue's number", () => {
    expect(issueBranchName(1)).toBe('issue-1')
    expect(issueBranchName(12)).toBe('issue-12')
    expect(issueBranchName(13)).toBe('issue-13')
  })
})

describe('issueBranchOf', () => {
  it('keeps a branch written as asked', () => {
    expect(issueBranchOf('fix/coupon-field-width')).toBe('fix/coupon-field-width')
    expect(issueBranchOf('feat/oauth2-login')).toBe('feat/oauth2-login')
    expect(issueBranchOf('docs/api/retries')).toBe('docs/api/retries')
    expect(issueBranchOf('coupon-field-width')).toBe('coupon-field-width')
  })

  it('makes each part between slashes lower case words joined by hyphens', () => {
    expect(issueBranchOf(' `Feat/Dark Mode` ')).toBe('feat/dark-mode')
    expect(issueBranchOf('fix/login_error.')).toBe('fix/login-error')
    expect(issueBranchOf('fix: login error')).toBe('fix-login-error')
    expect(issueBranchOf('Fix/Zürich Straße')).toBe('fix/zuerich-strasse')
    expect(issueBranchOf('/fix//login/')).toBe('fix/login')
  })

  it('is none for a name with text that cannot become ASCII, or a part of nothing but symbols', () => {
    expect(issueBranchOf('fix/修复登录')).toBeNull()
    expect(issueBranchOf('修复/login')).toBeNull()
    expect(issueBranchOf('feat/…')).toBeNull()
    expect(issueBranchOf('')).toBeNull()
    expect(issueBranchOf(' / ')).toBeNull()
  })

  it('cuts a long name back to its last whole word within the limit', () => {
    const words = Array.from({ length: 40 }, (_, index) => `word${index}`).join('-')
    const branch = issueBranchOf(`feat/${words}`)!
    expect(branch.length).toBeLessThanOrEqual(ISSUE_BRANCH_MAX_LENGTH)
    expect(`feat/${words}`.startsWith(`${branch}-`)).toBe(true)
    // A word longer than that is cut where it reaches the limit, in its own part.
    expect(issueBranchOf(`fix/${'a'.repeat(200)}`)).toBe(
      `fix/${'a'.repeat(ISSUE_BRANCH_MAX_LENGTH - 4)}`,
    )
  })

  it('keeps what it makes as it is', () => {
    for (const name of ['Feat/Dark Mode', 'fix: login error', `feat/${'long-word-'.repeat(20)}`]) {
      const branch = issueBranchOf(name)!
      expect(issueBranchOf(branch)).toBe(branch)
      expect(isIssueBranchName(branch)).toBe(true)
    }
    expect(isIssueBranchName('Feat/Dark Mode')).toBe(false)
    expect(isIssueBranchName('fix/修复')).toBe(false)
  })
})

describe('issueBranchAttempt', () => {
  it('tries the name itself first, then with -2, -3 and on', () => {
    expect(issueBranchAttempt('issue-7', 1)).toBe('issue-7')
    expect(issueBranchAttempt('issue-7', 2)).toBe('issue-7-2')
    expect(issueBranchAttempt('fix/login', 3)).toBe('fix/login-3')
  })
})

describe('issueOfBranch', () => {
  it('is the number of the issue whose branch it is', () => {
    expect(issueOfBranch('issue-1')).toBe(1)
    expect(issueOfBranch('issue-12')).toBe(12)
    expect(issueOfBranch('issue-12-2')).toBe(12)
    expect(issueOfBranch('issue-12-login')).toBe(12)
    expect(issueOfBranch('issue-12-')).toBe(12)
  })

  it('is none for the branches of no issue', () => {
    for (const branch of [
      'main',
      'issue-',
      'issue-x',
      'issue-1x',
      'issue-01',
      'issue-0',
      'ISSUE-1',
      'feat/issue-1',
      'iss-1',
      'issue-99999999999999999999',
    ]) {
      expect(issueOfBranch(branch)).toBeNull()
    }
  })
})

describe('worktreeIssue', () => {
  it('is the issue Hoot made the worktree for, whatever its branch', () => {
    expect(worktreeIssue(worktree('fix/login', { issueId: 4 }))).toBe(4)
    expect(worktreeIssue(worktree('issue-9', { issueId: 4 }))).toBe(4)
    expect(worktreeIssue(worktree(null, { issueId: 4 }))).toBe(4)
  })

  it("is, for a worktree of no record, the issue whose number its branch has, as Hoot named issues' branches before", () => {
    expect(worktreeIssue(worktree('issue-9'))).toBe(9)
    expect(worktreeIssue(worktree('issue-9-2'))).toBe(9)
    expect(worktreeIssue(worktree('fix/login'))).toBeNull()
    expect(worktreeIssue(worktree(null))).toBeNull()
  })
})

describe('issueWorktree', () => {
  it('is the worktree Hoot made for the issue', () => {
    const own = worktree('fix/login', { issueId: 1 })
    expect(issueWorktree([worktree('main'), worktree('fix/login-2', { issueId: 2 }), own], 1)).toBe(
      own,
    )
  })

  it("is a worktree on one of the issue's branches, as Hoot named them before", () => {
    const own = worktree('issue-1-2')
    expect(issueWorktree([worktree('main'), own, worktree('issue-10')], 1)).toBe(own)
    expect(issueWorktree([worktree('issue-1')], 1)?.branch).toBe('issue-1')
  })

  it("is none without a worktree for the issue, also one on another's branch made for it", () => {
    expect(issueWorktree([], 1)).toBeNull()
    expect(
      issueWorktree([worktree('issue-10'), worktree('issue-12-2'), worktree(null)], 1),
    ).toBeNull()
    expect(issueWorktree([worktree('issue-1', { issueId: 2 })], 1)).toBeNull()
  })

  it('leaves out a worktree whose folder is missing', () => {
    const missing = worktree('issue-1', { missing: true })
    expect(issueWorktree([missing], 1)).toBeNull()
    const second = worktree('fix/login', { issueId: 1 })
    expect(issueWorktree([missing, second], 1)).toBe(second)
  })

  it('is the first of several in the order of the sidebar, whatever order they are given in', () => {
    const second = worktree('issue-1-2')
    const first = worktree('fix/login', { issueId: 1, createdAt: 5 })
    expect(issueWorktree([second, first], 1)).toBe(first)
    expect(issueWorktree([first, second], 1)).toBe(first)
    // Two worktrees of a branch are told apart by their paths, as the sidebar does.
    const one = worktree('issue-1')
    const other = worktree('issue-1', { path: '/home/.hoot/worktrees/gamma/issue-1-2' })
    expect(issueWorktree([other, one], 1)).toBe(one)
  })
})
