import { describe, expect, it, vi } from 'vitest'
import type { ProgramState } from '../../shared/program-status'
import type { WorktreeInfo } from '../../shared/worktrees'
import {
  followProgramStatus,
  WorktreeJobs,
  type WorktreeJob,
  type WorktreeJobBranch,
} from './worktree-jobs'

const ROOT = '/work/app'
const WORKTREE = '/home/me/.hoot/worktrees/app/issue-12'

/** A worktree of the project, as Git lists it. */
function worktree(path: string, changes: Partial<WorktreeInfo> = {}): WorktreeInfo {
  return {
    path,
    branch: 'issue-12',
    displayName: 'issue-12',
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

const merge: WorktreeJob = {
  kind: 'merge',
  savedSessionId: 'saved-1',
  projectRoot: ROOT,
  worktreePath: WORKTREE,
  issueId: 12,
  branches: [
    { repository: ROOT, branch: 'issue-12' },
    { repository: `${ROOT}/inner`, branch: 'issue-12' },
  ],
}

/** A follower of a session's status, which the tests make report. */
interface FakeFollower {
  changed: (status: ProgramState | null) => void
  write: ReturnType<typeof vi.fn<(data: string) => void>>
  dispose: ReturnType<typeof vi.fn<() => void>>
  /** When it was last written to, as `writes` counts. */
  lastWrite: number
}

/** Jobs with fake sessions, issues and Git, and the follower of each session's status made. */
function setUp() {
  /** How many times followers were written to, which tells which one was last. */
  let writes = 0
  const followers: FakeFollower[] = []
  /** The saved session of each session. */
  const savedSessions = new Map<string, string>([
    ['session-1', 'saved-1'],
    ['session-2', 'saved-1'],
    ['other', 'saved-9'],
  ])
  const options = {
    closeSessionsIn: vi.fn<(root: string, worktreePath: string) => Promise<void>>(async () => {}),
    savedSessionIdOf: vi.fn<(id: string) => string | null>((id) => savedSessions.get(id) ?? null),
    followStatus: vi.fn<(changed: (status: ProgramState | null) => void) => FakeFollower>(
      (changed) => {
        const follower: FakeFollower = {
          changed,
          write: vi.fn<(data: string) => void>(() => {
            follower.lastWrite = ++writes
          }),
          dispose: vi.fn<() => void>(),
          lastWrite: 0,
        }
        followers.push(follower)
        return follower
      },
    ),
    completeIssue: vi.fn<(issueId: number) => void>(),
    discardIssue: vi.fn<(issueId: number) => void>(),
    nothingLeftOf: vi.fn<
      (worktreePath: string, branches: readonly WorktreeJobBranch[]) => Promise<boolean>
    >(async () => true),
    deleteSession: vi.fn<(id: string) => Promise<void>>(async () => {}),
  }
  const jobs = new WorktreeJobs(options)
  /**
   * What the program of a session reports of its status, in output that
   * reaches its follower: none for a session no job follows.
   */
  const report = (status: ProgramState | null, sessionId = 'session-1') => {
    const before = writes
    jobs.sessionData(sessionId, 'output')
    followers.find((follower) => follower.lastWrite > before)?.changed(status)
  }
  return { jobs, options, followers, report }
}

/** Lets the checks under way settle. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('a worktree job', () => {
  it("closes the worktree's open sessions as it starts", () => {
    const { jobs, options } = setUp()
    jobs.start(merge)
    expect(options.closeSessionsIn).toHaveBeenCalledWith(ROOT, WORKTREE)
    expect(options.completeIssue).not.toHaveBeenCalled()
  })

  it('makes the issue of a merged worktree done once Git no longer lists the worktree, closing the sessions opened in it since', () => {
    const { jobs, options } = setUp()
    jobs.start(merge)
    options.closeSessionsIn.mockClear()
    // Still there, or another worktree, or another project's.
    jobs.worktreesChanged(ROOT, [worktree(WORKTREE), worktree(`${WORKTREE}-2`)])
    jobs.worktreesChanged('/work/other', [])
    jobs.worktreesRemoved('/work/other', [WORKTREE])
    jobs.worktreesRemoved(ROOT, [`${WORKTREE}-2`])
    expect(options.completeIssue).not.toHaveBeenCalled()
    expect(options.closeSessionsIn).not.toHaveBeenCalled()

    jobs.worktreesChanged(ROOT, [worktree(`${WORKTREE}-2`)])
    expect(options.completeIssue).toHaveBeenCalledWith(12)
    expect(options.discardIssue).not.toHaveBeenCalled()
    expect(options.closeSessionsIn).toHaveBeenCalledWith(ROOT, WORKTREE)
    // Once.
    jobs.worktreesRemoved(ROOT, [WORKTREE])
    jobs.worktreesChanged(ROOT, [])
    expect(options.completeIssue).toHaveBeenCalledTimes(1)
    expect(options.closeSessionsIn).toHaveBeenCalledTimes(1)
  })

  it('takes a worktree whose folder is missing, or that was cleaned up, for gone', () => {
    const { jobs, options } = setUp()
    jobs.start(merge)
    jobs.worktreesChanged(ROOT, [worktree(WORKTREE, { missing: true })])
    expect(options.completeIssue).toHaveBeenCalledWith(12)

    jobs.start({ ...merge, savedSessionId: 'saved-2', issueId: 13 })
    jobs.worktreesRemoved(ROOT, [WORKTREE])
    expect(options.completeIssue).toHaveBeenLastCalledWith(13)
  })

  it('takes the issue of a deleted worktree out of progress once it is gone, without making it done', () => {
    const { jobs, options } = setUp()
    jobs.start({ ...merge, kind: 'delete' })
    expect(options.discardIssue).not.toHaveBeenCalled()
    jobs.worktreesChanged(ROOT, [])
    expect(options.discardIssue).toHaveBeenCalledWith(12)
    // Once.
    jobs.worktreesRemoved(ROOT, [WORKTREE])
    expect(options.discardIssue).toHaveBeenCalledTimes(1)
    expect(options.completeIssue).not.toHaveBeenCalled()
  })

  it('leaves the issues alone for a worktree of no issue', () => {
    const { jobs, options } = setUp()
    jobs.start({ ...merge, kind: 'delete', issueId: null })
    jobs.start({ ...merge, savedSessionId: 'saved-2', issueId: null })
    jobs.worktreesChanged(ROOT, [])
    expect(options.completeIssue).not.toHaveBeenCalled()
    expect(options.discardIssue).not.toHaveBeenCalled()
    expect(options.closeSessionsIn).toHaveBeenCalledTimes(4)
  })

  it('deletes its session once the worktree is gone, its agent is at rest, and nothing is left of the worktree', async () => {
    const { jobs, options, report } = setUp()
    jobs.start(merge)
    report('working')
    jobs.worktreesChanged(ROOT, [])
    await settled()
    // While its agent works, as when it deletes the branches next.
    expect(options.nothingLeftOf).not.toHaveBeenCalled()
    expect(options.deleteSession).not.toHaveBeenCalled()

    report('done')
    await settled()
    expect(options.nothingLeftOf).toHaveBeenCalledWith(WORKTREE, merge.branches)
    expect(options.deleteSession).toHaveBeenCalledWith('saved-1')

    // The job ended with it.
    report('working')
    report('done')
    jobs.worktreesRemoved(ROOT, [WORKTREE])
    await settled()
    expect(options.deleteSession).toHaveBeenCalledTimes(1)
    expect(options.completeIssue).toHaveBeenCalledTimes(1)
  })

  it('deletes its session also when its agent was at rest before the worktree was gone, or reports that it is idle', async () => {
    const { jobs, options, report } = setUp()
    jobs.start(merge)
    report('done')
    await settled()
    expect(options.nothingLeftOf).not.toHaveBeenCalled()
    jobs.worktreesChanged(ROOT, [])
    await settled()
    expect(options.deleteSession).toHaveBeenCalledWith('saved-1')

    // As Codex, which reports that it is idle.
    jobs.start({ ...merge, savedSessionId: 'saved-9' })
    report('working', 'other')
    jobs.worktreesChanged(ROOT, [])
    report('idle', 'other')
    await settled()
    expect(options.deleteSession).toHaveBeenLastCalledWith('saved-9')
  })

  it('keeps its session while its agent waits for the user, or stopped on an error, or before it reported anything', async () => {
    const { jobs, options, report } = setUp()
    jobs.start(merge)
    jobs.worktreesChanged(ROOT, [])
    await settled()
    for (const status of ['blocked', 'error', null] as const) {
      report(status)
      await settled()
    }
    expect(options.nothingLeftOf).not.toHaveBeenCalled()
    expect(options.deleteSession).not.toHaveBeenCalled()
  })

  it('keeps its session while anything is left of the worktree, until its agent is at rest again with nothing left', async () => {
    const { jobs, options, report } = setUp()
    options.nothingLeftOf.mockResolvedValue(false)
    jobs.start(merge)
    jobs.worktreesChanged(ROOT, [])
    report('done')
    await settled()
    expect(options.nothingLeftOf).toHaveBeenCalledTimes(1)
    expect(options.deleteSession).not.toHaveBeenCalled()

    // Asked, its agent deletes the branch it left.
    options.nothingLeftOf.mockResolvedValue(true)
    report('working')
    report('done')
    await settled()
    expect(options.deleteSession).toHaveBeenCalledWith('saved-1')
  })

  it('keeps its session when its agent goes back to work while the worktree is looked at', async () => {
    const { jobs, options, report } = setUp()
    const looked = Promise.withResolvers<boolean>()
    options.nothingLeftOf.mockReturnValueOnce(looked.promise)
    jobs.start(merge)
    jobs.worktreesChanged(ROOT, [])
    report('done')
    report('working')
    looked.resolve(true)
    await settled()
    expect(options.deleteSession).not.toHaveBeenCalled()

    report('done')
    await settled()
    expect(options.deleteSession).toHaveBeenCalledWith('saved-1')
  })

  it('looks once more when its agent comes to rest again while the worktree is looked at', async () => {
    const { jobs, options, report } = setUp()
    const looked = Promise.withResolvers<boolean>()
    options.nothingLeftOf.mockReturnValueOnce(looked.promise)
    jobs.start(merge)
    jobs.worktreesChanged(ROOT, [])
    report('done')
    report('working')
    report('done')
    expect(options.nothingLeftOf).toHaveBeenCalledTimes(1)
    looked.resolve(false)
    await settled()
    expect(options.nothingLeftOf).toHaveBeenCalledTimes(2)
    expect(options.deleteSession).toHaveBeenCalledWith('saved-1')
  })

  it('ends as its session closes otherwise, as when the user closes or archives it', async () => {
    const { jobs, options, followers, report } = setUp()
    jobs.start(merge)
    report('done')
    options.closeSessionsIn.mockClear()
    jobs.sessionClosed('saved-9')
    jobs.sessionClosed(null)
    jobs.sessionClosed('saved-1')
    expect(followers[0]?.dispose).toHaveBeenCalled()

    jobs.worktreesChanged(ROOT, [])
    await settled()
    expect(options.closeSessionsIn).not.toHaveBeenCalled()
    expect(options.completeIssue).not.toHaveBeenCalled()
    expect(options.deleteSession).not.toHaveBeenCalled()
  })

  it("follows the output of its session alone, and of the session that took over its saved session's", () => {
    const { jobs, options, followers } = setUp()
    // None while no job runs.
    jobs.sessionData('session-1', 'before')
    expect(options.savedSessionIdOf).not.toHaveBeenCalled()

    jobs.start(merge)
    jobs.sessionData('other', 'not of the job')
    jobs.sessionData('unknown', 'of no saved session')
    expect(followers).toHaveLength(0)
    jobs.sessionData('session-1', 'a')
    jobs.sessionData('session-1', 'b')
    expect(followers).toHaveLength(1)
    expect(followers[0]?.write.mock.calls).toEqual([['a'], ['b']])

    jobs.sessionData('session-2', 'c')
    expect(followers).toHaveLength(2)
    expect(followers[0]?.dispose).toHaveBeenCalled()
    expect(followers[1]?.write.mock.calls).toEqual([['c']])
    // What the earlier one reports no longer counts.
    followers[0]?.changed('done')
    jobs.worktreesChanged(ROOT, [])
    expect(options.nothingLeftOf).not.toHaveBeenCalled()
  })
})

describe('followProgramStatus', () => {
  it('follows what the program reports of its status, in output split anywhere', async () => {
    const changes: Array<ProgramState | null> = []
    const follower = followProgramStatus((status) => changes.push(status))
    follower.write('Thinking… \x1b]7501;state=working:app=claude-code\x1b\\')
    follower.write('\x1b[2K\x1b]7501;state=do')
    follower.write('ne:app=claude-code\x07 done')
    await vi.waitFor(() => expect(changes).toEqual(['working', 'done']))
    follower.dispose()
  })
})
