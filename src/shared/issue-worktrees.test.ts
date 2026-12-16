import { describe, expect, it } from 'vitest'
import {
  isIssueBranch,
  issueBranchAttempt,
  issueBranchName,
  issueOfBranch,
  issueWorktree,
} from './issue-worktrees'
import type { WorktreeInfo } from './worktrees'

/** A worktree of the project gamma on a branch, or detached for `null`. */
function worktree(branch: string | null, changes: Partial<WorktreeInfo> = {}): WorktreeInfo {
  const name = branch ?? 'abc1234'
  return {
    path: `/home/.hoot/worktrees/gamma/${name}`,
    branch,
    displayName: name,
    name: null,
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

describe('issueBranchAttempt', () => {
  it('tries the name itself first, then with -2, -3 and on', () => {
    expect(issueBranchAttempt('issue-7', 1)).toBe('issue-7')
    expect(issueBranchAttempt('issue-7', 2)).toBe('issue-7-2')
    expect(issueBranchAttempt('issue-7', 3)).toBe('issue-7-3')
  })
})

describe('isIssueBranch', () => {
  it("takes `issue-` and the issue's number alone, or followed by a dash and anything", () => {
    expect(isIssueBranch('issue-1', 1)).toBe(true)
    expect(isIssueBranch('issue-1-2', 1)).toBe(true)
    expect(isIssueBranch('issue-1-aaa', 1)).toBe(true)
    expect(isIssueBranch('issue-1-', 1)).toBe(true)
  })

  it('leaves out the branches of other numbers and other names', () => {
    expect(isIssueBranch('issue-10', 1)).toBe(false)
    expect(isIssueBranch('issue-10-2', 1)).toBe(false)
    expect(isIssueBranch('issue-1x', 1)).toBe(false)
    expect(isIssueBranch('ISSUE-1', 1)).toBe(false)
    expect(isIssueBranch('feat/issue-1', 1)).toBe(false)
    expect(isIssueBranch('issue-01', 1)).toBe(false)
    expect(isIssueBranch('iss-1', 1)).toBe(false)
    expect(isIssueBranch('iss-1-fix', 1)).toBe(false)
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

  it('agrees with isIssueBranch', () => {
    for (const branch of ['issue-1', 'issue-1-2', 'issue-10', 'issue-10-2', 'issue-1x']) {
      expect(isIssueBranch(branch, 1)).toBe(issueOfBranch(branch) === 1)
      expect(isIssueBranch(branch, 10)).toBe(issueOfBranch(branch) === 10)
    }
  })
})

describe('issueWorktree', () => {
  it("is the worktree on one of the issue's branches", () => {
    const own = worktree('issue-1-2')
    expect(issueWorktree([worktree('main'), own, worktree('issue-10')], 1)).toBe(own)
    expect(issueWorktree([worktree('issue-1')], 1)?.branch).toBe('issue-1')
  })

  it("is none without a worktree on one of the issue's branches", () => {
    expect(issueWorktree([], 1)).toBeNull()
    expect(
      issueWorktree([worktree('issue-10'), worktree('issue-12-2'), worktree(null)], 1),
    ).toBeNull()
  })

  it('leaves out a worktree whose folder is missing', () => {
    const missing = worktree('issue-1', { missing: true })
    expect(issueWorktree([missing], 1)).toBeNull()
    const second = worktree('issue-1-2')
    expect(issueWorktree([missing, second], 1)).toBe(second)
  })

  it('is the first of several in the order of the sidebar, whatever order they are given in', () => {
    const second = worktree('issue-1-2')
    const first = worktree('issue-1')
    expect(issueWorktree([second, first], 1)).toBe(first)
    expect(issueWorktree([first, second], 1)).toBe(first)
    // Two worktrees of a branch are told apart by their paths, as the sidebar does.
    const other = worktree('issue-1', { path: '/home/.hoot/worktrees/gamma/issue-1-2' })
    expect(issueWorktree([other, first], 1)).toBe(first)
  })
})
