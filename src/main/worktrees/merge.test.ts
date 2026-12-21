import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { checkedOutBranch, mergeRequest, type MergePlan } from './merge'
import type { GitContext } from './repositories'
import { git, makeRepository, makeSandbox } from './test-support'

describe('mergeRequest', () => {
  const plan: MergePlan = {
    worktreeName: 'feature-x',
    worktreePath: '/home/me/.hoot/worktrees/app/feature-x',
    issueId: null,
    repositories: [
      { path: '/work/app', branch: 'feature-x', into: 'main' },
      { path: '/work/app/inner1', branch: 'feature-x', into: 'develop' },
    ],
  }

  it('says what to merge, the branch of each repository into the one checked out there, and that Hoot deletes the worktree and its branches then', () => {
    expect(mergeRequest(plan)).toBe(
      'Merge this worktree into the project folder: `feature-x` into `main` in /work/app and `feature-x` into `develop` in /work/app/inner1. Once everything in it is committed and merged, Hoot deletes the worktree and its branches.',
    )
    expect(mergeRequest({ ...plan, repositories: plan.repositories.slice(0, 1) })).toBe(
      'Merge this worktree into the project folder: `feature-x` into `main` in /work/app. Once everything in it is committed and merged, Hoot deletes the worktree and its branch.',
    )
  })

  it('says where a HEAD is on no branch, in the worktree or in the project folder', () => {
    expect(
      mergeRequest({
        ...plan,
        repositories: [
          { path: '/work/app', branch: null, into: 'main' },
          { path: '/work/app/inner1', branch: 'feature-x', into: null },
          { path: '/work/app/inner2', branch: 'feature-x', into: 'main' },
        ],
      }),
    ).toBe(
      "Merge this worktree into the project folder: the worktree's detached HEAD into `main` in /work/app, `feature-x` into the detached HEAD in /work/app/inner1, and `feature-x` into `main` in /work/app/inner2. Once everything in it is committed and merged, Hoot deletes the worktree and its branches.",
    )
    // Without a branch to delete, the worktree alone.
    expect(
      mergeRequest({
        ...plan,
        repositories: [{ path: '/work/app', branch: null, into: 'main' }],
      }),
    ).toBe(
      "Merge this worktree into the project folder: the worktree's detached HEAD into `main` in /work/app. Once everything in it is committed and merged, Hoot deletes the worktree.",
    )
  })

  it('says nothing of how to merge, which the agent judges itself', () => {
    expect(mergeRequest(plan)).not.toMatch(
      /git merge|git worktree|git branch|rebase|squash|conflict|push|force|-D\b|ask me|\btest|\bcheck/i,
    )
  })
})

describe('the branches of a repository', () => {
  let root: string
  let context: GitContext
  let repository: string

  beforeEach(() => {
    ;({ root, context } = makeSandbox('hoot-merge-'))
    repository = makeRepository(path.join(root, 'repository'))
  })

  afterEach(async () => {
    await removeTestFolder(root)
  })

  it('tells the branch checked out, or none on a detached HEAD', async () => {
    expect(await checkedOutBranch(context, repository)).toBe('main')
    git(repository, 'checkout', '-q', '--detach')
    expect(await checkedOutBranch(context, repository)).toBeNull()
  })
})
