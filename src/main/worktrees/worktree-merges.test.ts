import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProgramState } from '../../shared/program-status'
import type { WorktreeInfo } from '../../shared/worktrees'
import {
  followProgramStatus,
  pastedRequest,
  WorktreeMerges,
  type StatusFollower,
  type TerminalSnapshot,
  type WorktreeMerge,
} from './worktree-merges'

const ROOT = '/work/app'
const WORKTREE = '/home/me/.hoot/worktrees/app/issue-12'
const REQUEST = 'Merge this worktree into the project folder.'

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
    deleting: false,
    locked: false,
    lockReason: null,
    innerMembers: [],
    ...changes,
  }
}

/** The merge of the worktree by the agent of saved-1, whose session-1 runs. */
const merge: WorktreeMerge = {
  projectRoot: ROOT,
  worktreePath: WORKTREE,
  issueId: 12,
  savedSessionId: 'saved-1',
  runningSessionId: 'session-1',
  request: REQUEST,
}

/** A snapshot of a terminal whose program last reported `state`, and the chunks up to `seq`. */
function snapshotAt(state: ProgramState | null, seq = 5): TerminalSnapshot {
  return {
    snapshot: 'screen',
    tail: '',
    seq,
    programStatus: { records: state === null ? [] : [{ id: null, state }], shell: null },
  }
}

/** A follower of a session's status, which the tests make report. */
interface FakeFollower {
  changed: (status: ProgramState | null) => void
  from: TerminalSnapshot | undefined
  written: string[]
  /** When the agent ended each turn it was told was at rest. */
  rests: number[]
  bracketed: boolean
  disposed: boolean
}

/** Merges with fake sessions, issues and worktrees, and the followers made. */
function setUp(snapshot: TerminalSnapshot | null = snapshotAt('idle')) {
  const followers: FakeFollower[] = []
  /** The saved session of each session. */
  const savedSessions = new Map<string, string>([
    ['session-1', 'saved-1'],
    ['session-2', 'saved-1'],
    ['other', 'saved-9'],
  ])
  const options = {
    savedSessionIdOf: vi.fn<(id: string) => string | null>((id) => savedSessions.get(id) ?? null),
    snapshot: vi.fn<(id: string) => Promise<TerminalSnapshot | null>>(async () => snapshot),
    write: vi.fn<(id: string, data: string) => void>(),
    followStatus: vi.fn<
      (changed: (status: ProgramState | null) => void, from?: TerminalSnapshot) => StatusFollower
    >((changed, from) => {
      const follower: FakeFollower = {
        changed,
        from,
        written: [],
        rests: [],
        bracketed: true,
        disposed: false,
      }
      followers.push(follower)
      return {
        write: (data) => follower.written.push(data),
        agentRested: (stoppedAt) => follower.rests.push(stoppedAt),
        bracketedPaste: () => follower.bracketed,
        flushed: async () => {},
        dispose: () => {
          follower.disposed = true
        },
      }
    }),
    merged: vi.fn<(root: string, worktreePath: string) => Promise<boolean>>(async () => true),
    completeIssue: vi.fn<(issueId: number) => void>(),
    startTimeoutMs: 1_000,
    enterDelayMs: 0,
    beginTimeoutMs: 0,
  }
  const merges = new WorktreeMerges(options)
  /** What the agent last followed reports. */
  const report = (status: ProgramState | null) => followers.at(-1)?.changed(status)
  return { merges, options, followers, report }
}

/** Lets what is under way settle. */
const settled = async () => {
  for (let tick = 0; tick < 5; tick++) await new Promise((resolve) => setTimeout(resolve, 0))
}

afterEach(() => {
  vi.useRealTimers()
})

describe('a merge by the agent of a session that runs', () => {
  it('sends the request to its agent at rest, pasted, then Enter, and makes the issue done once the agent stops after it with the worktree merged', async () => {
    const { merges, options, followers, report } = setUp()
    merges.start(merge)
    await settled()
    // Followed from what its terminal holds.
    expect(options.snapshot).toHaveBeenCalledWith('session-1')
    expect(followers).toHaveLength(1)
    expect(followers[0]?.from).toEqual(snapshotAt('idle'))
    expect(options.write.mock.calls).toEqual([
      ['session-1', `\x1b[200~${REQUEST}\x1b[201~`],
      ['session-1', '\r'],
    ])
    expect(options.merged).not.toHaveBeenCalled()

    report('working')
    expect(options.merged).not.toHaveBeenCalled()
    report('done')
    await settled()
    expect(options.merged).toHaveBeenCalledWith(ROOT, WORKTREE)
    expect(options.completeIssue).toHaveBeenCalledWith(12)
    expect(merges.underWay(ROOT, WORKTREE)).toBeNull()
    expect(followers[0]?.disposed).toBe(true)
    // Nothing more is sent to its agent.
    expect(options.write).toHaveBeenCalledTimes(2)
  })

  it('sends it once its agent stops working or waiting for the user, and not while it does', async () => {
    const { merges, options, report } = setUp(snapshotAt('working'))
    merges.start(merge)
    await settled()
    expect(options.write).not.toHaveBeenCalled()
    report('blocked')
    await settled()
    expect(options.write).not.toHaveBeenCalled()
    report('error')
    await settled()
    expect(options.write.mock.calls.map(([, data]) => data)).toEqual([
      `\x1b[200~${REQUEST}\x1b[201~`,
      '\r',
    ])
  })

  it('presses Enter only once its agent is at rest again when it asks the user something just after the paste', async () => {
    const { merges, options, report } = setUp()
    options.enterDelayMs = 200
    merges.start(merge)
    await settled()
    expect(options.write).toHaveBeenCalledTimes(1)
    // A question, which Enter would answer.
    report('blocked')
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(options.write).toHaveBeenCalledTimes(1)
    report('idle')
    await settled()
    expect(options.write).toHaveBeenCalledTimes(2)
    // Not pasted again.
    expect(options.write.mock.calls[1]).toEqual(['session-1', '\r'])
  })

  it('pastes the request as typed for an agent that takes no bracketed paste', async () => {
    const { merges, options, followers } = setUp(snapshotAt('working'))
    merges.start(merge)
    await settled()
    followers[0]!.bracketed = false
    followers[0]!.changed('idle')
    await settled()
    expect(options.write.mock.calls[0]).toEqual(['session-1', REQUEST])
  })

  it('leaves the issue as it is while the worktree is not merged, and makes it done after a later stop of its agent once it is', async () => {
    const { merges, options, report } = setUp()
    options.merged.mockResolvedValueOnce(false)
    merges.start(merge)
    await settled()
    report('working')
    report('done')
    await settled()
    expect(options.merged).toHaveBeenCalledTimes(1)
    expect(options.completeIssue).not.toHaveBeenCalled()
    expect(merges.underWay(ROOT, WORKTREE)).toEqual({
      savedSessionId: 'saved-1',
      sessionId: 'session-1',
    })
    // Not while its agent works or waits on the user.
    report('working')
    report('blocked')
    await settled()
    expect(options.merged).toHaveBeenCalledTimes(1)

    report('idle')
    await settled()
    expect(options.merged).toHaveBeenCalledTimes(2)
    expect(options.completeIssue).toHaveBeenCalledWith(12)
    expect(merges.underWay(ROOT, WORKTREE)).toBeNull()
  })

  it('asks its agent again when Merge is chosen again, each time it stopped with something left to merge', async () => {
    const { merges, options, report } = setUp()
    options.merged.mockResolvedValueOnce(false).mockResolvedValueOnce(false)
    merges.start(merge)
    await settled()
    for (const [stopped, request] of [
      ['done', 'Merge it now.'],
      ['error', 'And now.'],
    ] as const) {
      report('working')
      report(stopped)
      await settled()
      options.write.mockClear()
      merges.askAgain(ROOT, WORKTREE, request)
      await settled()
      expect(options.write.mock.calls).toEqual([
        ['session-1', `\x1b[200~${request}\x1b[201~`],
        ['session-1', '\r'],
      ])
    }
    expect(options.completeIssue).not.toHaveBeenCalled()

    // Followed as before.
    report('working')
    report('done')
    await settled()
    expect(options.completeIssue).toHaveBeenCalledWith(12)
    expect(merges.underWay(ROOT, WORKTREE)).toBeNull()
  })

  it('asks it again when it did not begin in time, as when a dialog of its own took the request', async () => {
    const { merges, options } = setUp()
    options.beginTimeoutMs = 50
    merges.start(merge)
    await settled()
    expect(options.write).toHaveBeenCalledTimes(2)
    await new Promise((resolve) => setTimeout(resolve, 60))
    merges.askAgain(ROOT, WORKTREE, REQUEST)
    await settled()
    expect(options.write).toHaveBeenCalledTimes(4)
  })

  it('does not ask again an agent still to be asked, asked just now, or at work', async () => {
    const { merges, options, report } = setUp(snapshotAt('working'))
    merges.start(merge)
    await settled()
    // Asked once it stops, as it was going to be.
    merges.askAgain(ROOT, WORKTREE, 'Again.')
    await settled()
    expect(options.write).not.toHaveBeenCalled()
    report('done')
    await settled()
    const asked = [
      ['session-1', `\x1b[200~${REQUEST}\x1b[201~`],
      ['session-1', '\r'],
    ]
    expect(options.write.mock.calls).toEqual(asked)
    // The second click of a double click, before it begins.
    options.beginTimeoutMs = 10_000
    merges.askAgain(ROOT, WORKTREE, 'Again.')
    options.beginTimeoutMs = 0
    // On it, or waiting for the user meanwhile.
    report('working')
    merges.askAgain(ROOT, WORKTREE, 'Again.')
    report('blocked')
    merges.askAgain(ROOT, WORKTREE, 'Again.')
    // Without a merge under way.
    merges.askAgain(ROOT, `${WORKTREE}-2`, 'Again.')
    report('working')
    report('done')
    await settled()
    expect(options.write.mock.calls).toEqual(asked)
  })

  it('goes on when its agent is asked again while the worktree is checked, also when that finds it merged', async () => {
    const { merges, options, report } = setUp()
    const first = Promise.withResolvers<boolean>()
    options.merged.mockImplementationOnce(() => first.promise)
    merges.start(merge)
    await settled()
    report('working')
    report('done')
    options.enterDelayMs = 50
    merges.askAgain(ROOT, WORKTREE, REQUEST)
    // Pasted, with Enter still to be pressed.
    expect(options.write).toHaveBeenCalledTimes(3)
    first.resolve(true)
    await settled()
    expect(merges.underWay(ROOT, WORKTREE)).not.toBeNull()
    await vi.waitFor(() => expect(options.write).toHaveBeenCalledTimes(4))
    expect(options.write.mock.calls[3]).toEqual(['session-1', '\r'])
    report('working')
    report('done')
    await settled()
    expect(options.completeIssue).toHaveBeenCalledExactlyOnceWith(12)
  })

  it('checks again at the next rest when the check fails, and ends for a worktree for no issue once it is merged', async () => {
    const { merges, options, report } = setUp()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    options.merged.mockRejectedValueOnce(new Error('No.'))
    merges.start({ ...merge, issueId: null })
    await settled()
    report('working')
    report('done')
    await settled()
    expect(error).toHaveBeenCalledTimes(1)
    expect(merges.underWay(ROOT, WORKTREE)).not.toBeNull()
    report('working')
    report('done')
    await settled()
    expect(options.merged).toHaveBeenCalledTimes(2)
    expect(merges.underWay(ROOT, WORKTREE)).toBeNull()
    expect(options.completeIssue).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('checks once more when its agent comes to rest again while the worktree is checked', async () => {
    const { merges, options, report } = setUp()
    const first = Promise.withResolvers<boolean>()
    options.merged.mockImplementationOnce(() => first.promise)
    merges.start(merge)
    await settled()
    report('working')
    report('done')
    report('working')
    report('idle')
    expect(options.merged).toHaveBeenCalledTimes(1)
    first.resolve(false)
    await settled()
    expect(options.merged).toHaveBeenCalledTimes(2)
    expect(options.completeIssue).toHaveBeenCalledWith(12)
  })

  it('reads the output that came while the snapshot was read after it, without what it holds', async () => {
    const read = Promise.withResolvers<TerminalSnapshot | null>()
    const { merges, options, followers } = setUp()
    options.snapshot.mockImplementationOnce(() => read.promise)
    merges.start(merge)
    merges.sessionData('session-1', 'held', 5)
    merges.sessionData('session-1', 'after', 6)
    expect(followers).toHaveLength(0)
    read.resolve(snapshotAt('working', 5))
    await settled()
    expect(followers[0]?.written).toEqual(['after'])
    merges.sessionData('session-1', 'live', 7)
    expect(followers[0]?.written).toEqual(['after', 'live'])
  })

  it('tells the follower of its session that its agent is at rest, also once the snapshot is read', async () => {
    const read = Promise.withResolvers<TerminalSnapshot | null>()
    const { merges, options, followers } = setUp()
    options.snapshot.mockImplementationOnce(() => read.promise)
    merges.start(merge)
    merges.sessionData('session-1', 'after', 6)
    merges.agentRested('session-1', 1_000)
    read.resolve(snapshotAt('working', 5))
    await settled()
    // In order with the output, after what came before it.
    expect(followers[0]?.written).toEqual(['after'])
    expect(followers[0]?.rests).toEqual([1_000])
    merges.agentRested('session-1', 2_000)
    // Not that of another session.
    merges.agentRested('other', 3_000)
    expect(followers[0]?.rests).toEqual([1_000, 2_000])
  })

  it('follows a session still starting from its start', async () => {
    const { merges, options, followers, report } = setUp(null)
    merges.start(merge)
    merges.sessionData('session-1', 'first', 1)
    await settled()
    expect(followers).toHaveLength(1)
    expect(followers[0]?.from).toBeUndefined()
    expect(followers[0]?.written).toEqual(['first'])
    report('idle')
    await settled()
    expect(options.write).toHaveBeenCalledTimes(2)
  })

  it('ends when its session closes or ends, or the worktree is gone or being deleted, leaving the issue as it is', async () => {
    for (const end of [
      (merges: WorktreeMerges) => merges.sessionGone('session-1'),
      (merges: WorktreeMerges) => merges.worktreesChanged(ROOT, []),
      (merges: WorktreeMerges) =>
        merges.worktreesChanged(ROOT, [worktree(WORKTREE, { missing: true })]),
      (merges: WorktreeMerges) =>
        merges.worktreesChanged(ROOT, [worktree(WORKTREE, { deleting: true })]),
      (merges: WorktreeMerges) => merges.worktreesRemoved(ROOT, [WORKTREE]),
    ]) {
      const { merges, options, report } = setUp(snapshotAt('working'))
      merges.start(merge)
      await settled()
      // Not for another session, worktree or project.
      merges.sessionGone('other')
      merges.worktreesChanged(ROOT, [worktree(WORKTREE), worktree(`${WORKTREE}-2`)])
      merges.worktreesChanged('/work/other', [])
      merges.worktreesRemoved(ROOT, [`${WORKTREE}-2`])
      expect(merges.underWay(ROOT, WORKTREE)).not.toBeNull()

      end(merges)
      expect(merges.underWay(ROOT, WORKTREE)).toBeNull()
      report('idle')
      await settled()
      expect(options.write).not.toHaveBeenCalled()
      expect(options.merged).not.toHaveBeenCalled()
      expect(options.completeIssue).not.toHaveBeenCalled()
    }
  })

  it('takes the place of a merge of the worktree under way', async () => {
    const { merges, options, followers } = setUp(snapshotAt('working'))
    merges.start(merge)
    await settled()
    merges.start({ ...merge, request: 'Again.' })
    await settled()
    expect(followers[0]?.disposed).toBe(true)
    followers[1]?.changed('idle')
    await settled()
    expect(options.write.mock.calls[0]).toEqual(['session-1', '\x1b[200~Again.\x1b[201~'])
  })
})

describe('a merge by the agent of a saved session that is to start', () => {
  const resumed: WorktreeMerge = { ...merge, runningSessionId: null }

  it('follows the session of the saved session that starts from its start, and sends the request once it is ready', async () => {
    const { merges, options, followers, report } = setUp()
    merges.start(resumed)
    expect(merges.underWay(ROOT, WORKTREE)).toEqual({ savedSessionId: 'saved-1', sessionId: null })
    // Another saved session's.
    merges.sessionData('other', 'x')
    expect(followers).toHaveLength(0)
    merges.sessionData('session-2', 'a')
    merges.sessionData('session-2', 'b')
    expect(options.snapshot).not.toHaveBeenCalled()
    expect(followers).toHaveLength(1)
    expect(followers[0]?.written).toEqual(['a', 'b'])
    expect(merges.underWay(ROOT, WORKTREE)).toEqual({
      savedSessionId: 'saved-1',
      sessionId: 'session-2',
    })
    report('idle')
    await settled()
    expect(options.write.mock.calls.map(([id]) => id)).toEqual(['session-2', 'session-2'])
  })

  it('follows the one that takes over, as when it is resumed again, pasting the request there', async () => {
    const { merges, options, followers } = setUp()
    options.enterDelayMs = 20
    merges.start(resumed)
    merges.sessionData('session-1', 'a')
    followers[0]?.changed('idle')
    expect(options.write).toHaveBeenCalledTimes(1)
    followers[0]?.changed('blocked')
    merges.sessionData('session-2', 'b')
    expect(followers[0]?.disposed).toBe(true)
    // What the earlier one reports no longer counts.
    followers[0]?.changed('idle')
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(options.write).toHaveBeenCalledTimes(1)
    followers[1]?.changed('idle')
    await vi.waitFor(() => expect(options.write).toHaveBeenCalledTimes(3))
    expect(options.write.mock.calls.slice(1)).toEqual([
      ['session-2', `\x1b[200~${REQUEST}\x1b[201~`],
      ['session-2', '\r'],
    ])
  })

  it('pastes the request into the one that took over at rest while it was pasted into the one before', async () => {
    const { merges, options, followers } = setUp()
    options.enterDelayMs = 20
    merges.start(resumed)
    merges.sessionData('session-1', 'a')
    followers[0]?.changed('idle')
    merges.sessionData('session-2', 'b')
    followers[1]?.changed('idle')
    // Not while the paste into the one before is under way.
    expect(options.write).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(options.write).toHaveBeenCalledTimes(3))
    expect(options.write.mock.calls.slice(1)).toEqual([
      ['session-2', `\x1b[200~${REQUEST}\x1b[201~`],
      ['session-2', '\r'],
    ])
  })

  it('ends when none starts in time', async () => {
    vi.useFakeTimers()
    const { merges, options } = setUp()
    merges.start(resumed)
    vi.advanceTimersByTime(999)
    expect(merges.underWay(ROOT, WORKTREE)).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(merges.underWay(ROOT, WORKTREE)).toBeNull()
    merges.sessionData('session-1', 'a')
    expect(options.followStatus).not.toHaveBeenCalled()
  })

  it('only checks the worktree for a new session, which had the request as its first message', async () => {
    const { merges, options, report } = setUp()
    options.merged.mockResolvedValueOnce(false)
    merges.start({ ...resumed, request: null })
    merges.sessionData('session-1', 'a')
    // Ready, before it takes up its first message.
    report('idle')
    await settled()
    expect(options.write).not.toHaveBeenCalled()
    expect(options.completeIssue).not.toHaveBeenCalled()
    report('working')
    report('done')
    await settled()
    expect(options.merged).toHaveBeenCalledTimes(2)
    expect(options.completeIssue).toHaveBeenCalledWith(12)
  })
})

describe('pastedRequest', () => {
  it('pastes the request between brackets, without escapes, with the line breaks a terminal sends', () => {
    expect(pastedRequest('a\x1b[201~b\r\nc\nd', true)).toBe('\x1b[200~a\u241b[201~b\rc\rd\x1b[201~')
    expect(pastedRequest('a\nb', false)).toBe('a\rb')
  })
})

describe('followProgramStatus', () => {
  it('takes an agent at rest whose turn ended while commands run on in the background', async () => {
    const changes: Array<ProgramState | null> = []
    const follower = followProgramStatus((status) => changes.push(status))
    follower.write('\x1b]7501;state=working:app=claude-code\x1b\\')
    follower.agentRested(Date.now())
    await follower.flushed()
    expect(changes).toEqual(['working', 'done'])
    // A turn reported well after the one that ended goes on working.
    follower.write('\x1b]7501;state=working:app=claude-code\x1b\\')
    follower.agentRested(Date.now() - 5_000)
    await follower.flushed()
    expect(changes).toEqual(['working', 'done', 'working'])
    follower.dispose()
  })

  it('follows what the program reports of its status, in output split anywhere', async () => {
    const changes: Array<ProgramState | null> = []
    const follower = followProgramStatus((status) => changes.push(status))
    follower.write('Thinking… \x1b]7501;state=working:app=claude-code\x1b\\')
    follower.write('\x1b[2K\x1b]7501;state=do')
    follower.write('ne:app=claude-code\x07 done')
    await vi.waitFor(() => expect(changes).toEqual(['working', 'done']))
    expect(follower.bracketedPaste()).toBe(false)
    follower.dispose()
  })

  it('goes on from a snapshot: its modes, and what its programs reported up to it', async () => {
    const changes: Array<ProgramState | null> = []
    const follower = followProgramStatus((status) => changes.push(status), {
      snapshot: 'prompt\x1b[?2004h',
      tail: '',
      seq: 3,
      programStatus: { records: [{ id: null, state: 'working' }], shell: null },
    })
    await follower.flushed()
    expect(follower.bracketedPaste()).toBe(true)
    // Taken over, not reported again.
    expect(changes).toEqual([])
    follower.write('\x1b]7501;state=working:app=claude-code\x1b\\')
    follower.write('\x1b]7501;state=idle:app=claude-code\x1b\\')
    await follower.flushed()
    expect(changes).toEqual(['idle'])
    follower.dispose()
  })
})
