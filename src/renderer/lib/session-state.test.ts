import { describe, expect, it } from 'vitest'
import type { HookEvent, HookEventReport } from '../../shared/hoot-cli'
import type { SessionExit } from '../../shared/session'
import type { ProgramState } from '../../shared/program-status'
import {
  afterHookEvent,
  afterStarted,
  afterStatusReport,
  afterTitle,
  sessionsSummary,
  sessionState,
  stampStateSince,
  stateDescription,
  type StampedSession,
  type StateSource,
} from './session-state'

const claude = (changes: Partial<StateSource> = {}): StateSource => ({
  toolId: 'claude',
  status: 'running',
  exit: null,
  title: '✳ Claude Code',
  workingSince: null,
  attention: null,
  turns: [],
  failure: null,
  programStatus: null,
  unread: false,
  ...changes,
})

const exit = (changes: Partial<SessionExit>): SessionExit => ({
  code: null,
  signal: null,
  abnormal: false,
  ...changes,
})

/** A report of a hook that ran at `startedAt`, in the turn `turn`. */
const report = (
  event: HookEvent,
  startedAt: number,
  subagent = false,
  turn: string | null = null,
): HookEventReport => ({ event, startedAt, subagent, turn })

/**
 * A session after its program set the titles, the hooks reported the events,
 * and so on, a second apart: each title arrives at its step's time, and each
 * report comes from a hook that ran half a second earlier, after the step
 * before it, or `ranBefore` steps earlier still, for one that arrives late.
 */
function play(
  session: StateSource,
  ...steps: Array<
    | { title: string; viewed?: boolean }
    | { event: HookEvent; ranBefore?: number; subagent?: boolean; turn?: string }
  >
): StateSource {
  let current = session
  let clock = (session.workingSince ?? 0) + 1_000
  for (const step of steps) {
    clock += 1_000
    const change =
      'title' in step
        ? afterTitle(current, step.title, step.viewed ?? false, clock)
        : afterHookEvent(
            current,
            report(
              step.event,
              clock - 500 - 1_000 * (step.ranBefore ?? 0),
              step.subagent,
              step.turn ?? null,
            ),
          )
    current = { ...current, ...change, ...('title' in step ? { title: step.title } : {}) }
  }
  return current
}

/**
 * A session after what its program reports of its status changed to each of
 * `statuses` in turn, while the user viewed the session or not.
 */
function reported(
  session: StateSource,
  ...statuses: Array<{ status: ProgramState | null; viewed?: boolean }>
): StateSource {
  let current = session
  for (const { status, viewed } of statuses) {
    current = { ...current, ...afterStatusReport(current, status, viewed ?? false) }
  }
  return current
}

describe('sessionState', () => {
  it('is starting until the process runs, then running for any session but Claude Code', () => {
    for (const toolId of ['shell', 'codex', 'opencode', 'claude'] as const) {
      expect(sessionState({ ...claude(), toolId, status: 'starting' })).toBe('starting')
    }
    for (const toolId of ['shell', 'codex', 'opencode'] as const) {
      expect(sessionState({ ...claude({ title: '◐ Working' }), toolId })).toBe('running')
      expect(sessionState({ ...claude({ attention: 'waiting', unread: true }), toolId })).toBe(
        'running',
      )
    }
  })

  it('is ended, or ended unexpectedly when the terminal host stopped, for every tool', () => {
    for (const toolId of ['shell', 'claude'] as const) {
      const ended = { ...claude({ attention: 'waiting', title: '◐ x' }), toolId }
      expect(sessionState({ ...ended, status: 'exited', exit: exit({ code: 3 }) })).toBe('ended')
      expect(sessionState({ ...ended, status: 'exited', exit: exit({ signal: 'SIGKILL' }) })).toBe(
        'ended',
      )
      expect(sessionState({ ...ended, status: 'exited', exit: exit({ abnormal: true }) })).toBe(
        'ended-unexpectedly',
      )
    }
  })

  it('is, for Claude Code, waiting first, then working, stopped by an error, done or idle', () => {
    expect(sessionState(claude())).toBe('idle')
    expect(sessionState(claude({ title: '' }))).toBe('idle')
    expect(sessionState(claude({ title: '◐ Fix' }))).toBe('working')
    expect(sessionState(claude({ title: '◑ Fix' }))).toBe('working')
    expect(sessionState(claude({ unread: true }))).toBe('done')
    const failure = { turn: 't1' }
    expect(sessionState(claude({ attention: 'waiting', failure, unread: true }))).toBe('waiting')
    expect(sessionState(claude({ attention: 'subagent-waiting', failure }))).toBe('waiting')
    expect(sessionState(claude({ title: '◐ Fix', failure }))).toBe('working')
    expect(sessionState(claude({ failure, unread: true }))).toBe('error')
  })

  it("is, for every tool, what its program reports, over Claude Code's title and hooks", () => {
    for (const toolId of ['shell', 'codex', 'opencode', 'antigravity', 'claude'] as const) {
      const failure = { turn: 't1' }
      const session = { ...claude({ title: '◐ Fix', attention: 'waiting', failure }), toolId }
      expect(sessionState({ ...session, programStatus: 'working' })).toBe('working')
      expect(sessionState({ ...session, programStatus: 'blocked' })).toBe('waiting')
      expect(sessionState({ ...session, programStatus: 'error' })).toBe('error')
      expect(sessionState({ ...session, programStatus: 'idle' })).toBe('idle')
      expect(sessionState({ ...session, programStatus: 'done' })).toBe('idle')
      expect(sessionState({ ...session, programStatus: 'done', unread: true })).toBe('done')
      expect(sessionState({ ...session, programStatus: 'idle', unread: true })).toBe('done')
      expect(sessionState({ ...session, programStatus: 'working', status: 'starting' })).toBe(
        'starting',
      )
      expect(
        sessionState({
          ...session,
          programStatus: 'blocked',
          status: 'exited',
          exit: exit({ code: 1 }),
        }),
      ).toBe('ended')
    }
  })

  it('is offline while it runs on another computer that is not connected, whatever it did', () => {
    const offline = claude({ offline: true })
    expect(sessionState(offline)).toBe('offline')
    expect(sessionState({ ...offline, status: 'starting' })).toBe('offline')
    expect(sessionState({ ...offline, programStatus: 'blocked', unread: true })).toBe('offline')
    expect(sessionState({ ...offline, attention: 'waiting', title: '◐ Fix' })).toBe('offline')
    // Ended before the computer went, it stays so.
    expect(sessionState({ ...offline, status: 'exited', exit: exit({ code: 0 }) })).toBe('ended')
    expect(sessionState(claude({ offline: false, title: '◐ Fix' }))).toBe('working')
  })
})

/** A Codex session. */
const codex = (changes: Partial<StateSource> = {}) =>
  claude({ toolId: 'codex', title: '', ...changes })

describe('what a session whose program reports its status does', () => {
  it('is idle when it starts, and works while it says so', () => {
    const started = reported(codex(), { status: 'idle' })
    expect(sessionState(started)).toBe('idle')
    expect(sessionState(reported(started, { status: 'working' }))).toBe('working')
  })

  it('is idle after work the user saw end, and done after work they did not, until they view it', () => {
    // Claude Code reports that it is done.
    const working = reported(claude(), { status: 'idle' }, { status: 'working' })
    expect(sessionState(reported(working, { status: 'done', viewed: true }))).toBe('idle')
    const done = reported(working, { status: 'done' })
    expect(sessionState(done)).toBe('done')
    // Viewing it is up to the window, which marks it read.
    expect(sessionState({ ...done, unread: false })).toBe('idle')
    // Still done when it says that it is idle before the user saw what it did.
    expect(sessionState(reported(done, { status: 'idle' }))).toBe('done')
    // The next turn starts.
    expect(reported(done, { status: 'working' })).toMatchObject({ unread: false })
    // Codex reports that it is idle once it is done.
    const coding = reported(codex(), { status: 'idle' }, { status: 'working' })
    expect(sessionState(reported(coding, { status: 'idle' }))).toBe('done')
    expect(sessionState(reported(coding, { status: 'idle', viewed: true }))).toBe('idle')
  })

  it('is done when the first it reports is that it is done, unless the user saw it', () => {
    const command = codex({ toolId: 'shell' })
    expect(sessionState(reported(command, { status: 'done' }))).toBe('done')
    expect(sessionState(reported(command, { status: 'done', viewed: true }))).toBe('idle')
  })

  it('waits for the user while it is blocked, viewed or not, and is done once it stops unseen', () => {
    for (const viewed of [true, false]) {
      const blocked = reported(
        codex(),
        { status: 'idle' },
        { status: 'working' },
        { status: 'blocked', viewed },
      )
      expect(sessionState(blocked)).toBe('waiting')
      const approved = reported(blocked, { status: 'working', viewed: true })
      expect(sessionState(approved)).toBe('working')
      expect(sessionState(reported(approved, { status: 'idle', viewed }))).toBe(
        viewed ? 'idle' : 'done',
      )
      // Answered no, or no longer asked, it is idle at once.
      expect(sessionState(reported(blocked, { status: 'idle', viewed }))).toBe(
        viewed ? 'idle' : 'done',
      )
    }
  })

  it('has stopped by an error, viewed or not, until it works again', () => {
    for (const viewed of [true, false]) {
      const failed = reported(claude(), { status: 'working' }, { status: 'error', viewed })
      expect(sessionState(failed)).toBe('error')
      expect(sessionState({ ...failed, unread: false })).toBe('error')
      const retried = reported(failed, { status: 'working', viewed: true })
      expect(sessionState(retried)).toBe('working')
      expect(sessionState(reported(retried, { status: 'done', viewed: true }))).toBe('idle')
    }
  })

  it("is what Claude Code's title and hooks tell, or running, once it reports nothing again", () => {
    const command = codex({ toolId: 'shell' })
    expect(sessionState(reported(command, { status: 'working' }, { status: null }))).toBe('running')
    const cleared = reported(claude({ title: '✳ Fix' }), { status: 'blocked' }, { status: null })
    expect(sessionState(cleared)).toBe('idle')
    expect(sessionState({ ...cleared, title: '◐ Fix' })).toBe('working')
  })

  it('leaves whether Claude Code is done to what it reports, not to its title', () => {
    const done = reported(claude({ title: '◐ Fix' }), { status: 'working' }, { status: 'done' })
    // Its title goes on working, as for a background agent.
    expect(afterTitle(done, '◑ Fix', false, 9_000)).toEqual({ attention: null })
    expect(afterTitle(done, '✳ Fix', false, 9_000)).toEqual({})
    expect(afterTitle({ ...done, title: '✳ Fix' }, '◐ Fix', true, 9_000)).toEqual({
      attention: null,
      workingSince: 9_000,
    })
  })
})

describe('what a Claude Code session does', () => {
  it('is idle until its first turn, and works while its title says so', () => {
    const started = play(claude({ title: '' }), { title: '✳ Claude Code' })
    expect(sessionState(started)).toBe('idle')
    const working = play(started, { title: '◐ Fix' }, { title: '◑ Fix' })
    expect(sessionState(working)).toBe('working')
  })

  it('is idle after a turn the user saw end, and done after one they did not, until they view it', () => {
    const working = play(claude(), { title: '◐ Fix' })
    expect(sessionState(play(working, { title: '✳ Fix', viewed: true }))).toBe('idle')
    const done = play(working, { title: '✳ Fix', viewed: false })
    expect(sessionState(done)).toBe('done')
    // A title that is not a working one, set again, changes nothing.
    expect(sessionState(play(done, { title: '✳ Renamed', viewed: true }))).toBe('done')
    // Viewing it is up to the window, which marks it read.
    expect(sessionState({ ...done, unread: false })).toBe('idle')
    // The next turn starts.
    expect(play(done, { title: '◐ Fix' })).toMatchObject({ unread: false })
  })

  it('waits for the user while a dialog does, viewed or not, until Claude Code works again', () => {
    for (const viewed of [true, false]) {
      const asked = play(
        claude(),
        { title: '◐ Fix' },
        { title: '✳ Fix', viewed },
        { event: 'PermissionRequest' },
      )
      expect(sessionState(asked)).toBe('waiting')
      // Answered: Claude Code goes on, and ends its turn.
      const approved = play(asked, { title: '◐ Fix' })
      expect(sessionState(approved)).toBe('working')
      expect(
        sessionState(play(approved, { title: '✳ Fix', viewed: true }, { event: 'Stop' })),
      ).toBe('idle')
    }
    const elicited = play(
      claude(),
      { title: '◐ Fix' },
      { title: '✳ Fix' },
      { event: 'Elicitation' },
    )
    expect(sessionState(elicited)).toBe('waiting')
    // Denied: nothing is reported, and it waits until the next turn starts.
    expect(sessionState(play(elicited, { title: '✳ Fix', viewed: true }))).toBe('waiting')
    expect(sessionState(play(elicited, { title: '◐ Next' }))).toBe('working')
    // A report that arrives before the title of the dialog it tells of.
    const early = play(claude(), { title: '◐ Fix' }, { event: 'PermissionRequest' })
    expect(sessionState(early)).toBe('waiting')
    expect(sessionState(play(early, { title: '✳ Fix', viewed: true }))).toBe('waiting')
  })

  it('takes no late report of what is over by the time it arrives', () => {
    // A dialog the user answered before its report arrived, interrupted next:
    // idle, not waiting.
    const answered = play(
      claude(),
      { title: '◐ Fix' },
      { title: '✳ Fix' },
      { title: '◐ Fix' },
      { event: 'PermissionRequest', ranBefore: 1 },
    )
    expect(sessionState(answered)).toBe('working')
    expect(sessionState(play(answered, { title: '✳ Fix', viewed: true }))).toBe('idle')
    // An API error reported once the next turn had started, which ends at once.
    const retried = play(
      claude(),
      { title: '◐ Fix' },
      { event: 'UserPromptSubmit', turn: 't1' },
      { title: '✳ Fix', viewed: true },
      { title: '◐ Retry' },
      { event: 'UserPromptSubmit', turn: 't2' },
      { event: 'StopFailure', turn: 't1', ranBefore: 3 },
    )
    expect(sessionState(retried)).toBe('working')
    expect(sessionState(play(retried, { title: '✳ Retry', viewed: true }))).toBe('idle')
    // The start of a turn reported after the API error that stopped it.
    const failedFast = play(
      claude(),
      { title: '◐ Fix' },
      { title: '✳ Fix', viewed: true },
      { event: 'StopFailure', turn: 't1' },
      { event: 'UserPromptSubmit', turn: 't1', ranBefore: 2 },
    )
    expect(sessionState(failedFast)).toBe('error')
    // The end of a turn reported once the next one had asked the user something.
    const asked = play(
      claude(),
      { title: '◐ Fix' },
      { title: '✳ Fix', viewed: true },
      { title: '◐ Next' },
      { title: '✳ Next', viewed: true },
      { event: 'PermissionRequest' },
      { event: 'Stop', ranBefore: 3 },
    )
    expect(sessionState(asked)).toBe('waiting')
  })

  it('stops waiting when the turn ends, after a dialog answered before a report too late to tell', () => {
    // The hook's hoot started only after Claude Code worked again.
    const late = play(
      claude(),
      { title: '◐ Fix' },
      { title: '✳ Fix' },
      { title: '◐ Fix' },
      { event: 'PermissionRequest' },
    )
    expect(sessionState(late)).toBe('waiting')
    // The next change of the working title, or the end of the turn, sets it right.
    expect(sessionState(play(late, { title: '◑ Fix' }))).toBe('working')
    expect(sessionState(play(late, { title: '✳ Fix', viewed: true }, { event: 'Stop' }))).toBe(
      'idle',
    )
    expect(sessionState(play(late, { title: '✳ Fix', viewed: false }, { event: 'Stop' }))).toBe(
      'done',
    )
  })

  it("waits while a subagent's dialog does, also after the turn ends, until it is answered", () => {
    for (const viewed of [true, false]) {
      // A background agent asks to run a command while the turn goes on.
      const asked = play(
        claude(),
        { title: '◐ Fix' },
        { title: '✳ Fix', viewed },
        { event: 'PermissionRequest', subagent: true },
      )
      expect(sessionState(asked)).toBe('waiting')
      const ended = play(asked, { event: 'Stop' })
      expect(sessionState(ended)).toBe('waiting')
      // Answered: the agent goes on, and the session works again.
      expect(sessionState(play(ended, { title: '◐ Fix' }))).toBe('working')
      expect(sessionState(play(ended, { title: '◐ Fix' }, { title: '✳ Fix', viewed: true }))).toBe(
        'idle',
      )
    }
  })

  it('has stopped by an error, viewed or not, until its next turn starts', () => {
    for (const viewed of [true, false]) {
      const failed = play(
        claude(),
        { title: '◐ Fix' },
        { event: 'UserPromptSubmit', turn: 't1' },
        { title: '✳ Fix', viewed },
        { event: 'StopFailure', turn: 't1' },
      )
      expect(sessionState(failed)).toBe('error')
      expect(sessionState({ ...failed, unread: false })).toBe('error')
      expect(sessionState(play(failed, { title: '✳ Fix', viewed: true }))).toBe('error')
      const next = play(failed, { title: '◐ Retry' }, { event: 'UserPromptSubmit', turn: 't2' })
      expect(sessionState(next)).toBe('working')
      expect(sessionState(play(next, { title: '✳ Retry', viewed: true }))).toBe('idle')
      // Without the id of the turn, the start of the next one still ends it.
      const unnamed = play(
        claude(),
        { title: '◐ Fix' },
        { title: '✳ Fix', viewed },
        { event: 'StopFailure' },
      )
      expect(sessionState(unnamed)).toBe('error')
      expect(sessionState(play(unnamed, { event: 'UserPromptSubmit' }))).toBe(
        viewed ? 'idle' : 'done',
      )
    }
  })

  it('has stopped by an error until a turn starts that only its later events tell of', () => {
    for (const viewed of [true, false]) {
      // A message queued while the turn ran: its UserPromptSubmit names that turn, and the turn
      // that answers it once that one failed fires none, so its Stop tells of it first.
      const queued = play(
        claude(),
        { title: '◐ Fix' },
        { event: 'UserPromptSubmit', turn: 't1' },
        { event: 'UserPromptSubmit', turn: 't1' },
        { event: 'StopFailure', turn: 't1' },
      )
      expect(sessionState(queued)).toBe('working')
      expect(sessionState(play(queued, { title: '✳ Fix', viewed }))).toBe('error')
      const answered = play(queued, { event: 'Stop', turn: 't2' }, { title: '✳ Fix', viewed })
      expect(answered.failure).toBeNull()
      expect(sessionState(answered)).toBe(viewed ? 'idle' : 'done')
      // A bash-mode command after the API error, which the main agent answers.
      const failed = play(queued, { title: '✳ Fix', viewed })
      const bang = play(failed, { title: '◐ Fix' }, { event: 'Stop', turn: 't2' })
      expect(sessionState(play(bang, { title: '✳ Fix', viewed }))).toBe(viewed ? 'idle' : 'done')
      expect(
        sessionState(
          play(
            failed,
            { title: '◐ Fix' },
            { event: 'StopFailure', turn: 't2' },
            { title: '✳ Fix' },
          ),
        ),
      ).toBe('error')
      // A dialog of the main agent's in such a turn tells of it too.
      const asked = play(failed, { title: '◐ Fix' }, { event: 'PermissionRequest', turn: 't2' })
      expect(asked.failure).toBeNull()
      expect(sessionState(asked)).toBe('waiting')
    }
  })

  it('takes no start of a turn from a late report or from a subagent', () => {
    const failed = play(
      claude(),
      { title: '◐ Fix' },
      { event: 'UserPromptSubmit', turn: 't1' },
      { title: '✳ Fix', viewed: true },
      { event: 'StopFailure', turn: 't1' },
    )
    // The end of a turn whose hook ran before Claude Code last started working.
    expect(
      sessionState(
        play(
          failed,
          { title: '◐ Fix' },
          { event: 'Stop', turn: 't0', ranBefore: 2 },
          {
            title: '✳ Fix',
            viewed: true,
          },
        ),
      ),
    ).toBe('error')
    // A background agent's events name the main agent's turn of the moment.
    const agent = play(failed, { event: 'PermissionRequest', subagent: true, turn: 't2' })
    expect(agent.failure).toEqual({ turn: 't1' })
    expect(sessionState(play(agent, { title: '◐ Fix' }, { title: '✳ Fix', viewed: true }))).toBe(
      'error',
    )
    // The API error of a turn reported after a later turn told of itself by its end.
    expect(
      sessionState(
        play(
          claude(),
          { title: '◐ Fix' },
          { event: 'UserPromptSubmit', turn: 't1' },
          { event: 'Stop', turn: 't2' },
          { event: 'StopFailure', turn: 't1', ranBefore: 2 },
          { title: '✳ Fix', viewed: true },
        ),
      ),
    ).toBe('idle')
  })

  it("shows a background agent's dialog and work over an API error of the main agent's, until the next turn", () => {
    // A background agent asks to run a command, and then the main agent's request fails.
    const failed = play(
      claude(),
      { title: '◐ Fix' },
      { event: 'UserPromptSubmit', turn: 't1' },
      { title: '✳ Fix', viewed: true },
      { event: 'PermissionRequest', subagent: true, turn: 't1' },
      { event: 'StopFailure', turn: 't1' },
    )
    expect(sessionState(failed)).toBe('waiting')
    // Answered: the background agent works, and then it is done.
    const working = play(failed, { title: '◐ Fix' })
    expect(sessionState(working)).toBe('working')
    const agentDone = play(working, { title: '✳ Fix', viewed: true })
    expect(sessionState(agentDone)).toBe('error')
    // The main agent takes the notification that the agent is done: the next turn.
    const notified = play(agentDone, { title: '◐ Fix' }, { event: 'UserPromptSubmit', turn: 't2' })
    expect(sessionState(notified)).toBe('working')
    expect(sessionState(play(notified, { title: '✳ Fix', viewed: true }))).toBe('idle')
    // Which fails again.
    expect(
      sessionState(
        play(notified, { title: '✳ Fix', viewed: true }, { event: 'StopFailure', turn: 't2' }),
      ),
    ).toBe('error')
  })

  it("takes a background agent's API error for no stop of a turn", () => {
    const working = play(claude(), { title: '◐ Fix' }, { event: 'UserPromptSubmit', turn: 't1' })
    expect(afterHookEvent(working, report('StopFailure', 9_000, true, 't1'))).toEqual({})
    // The main agent goes on, and takes the news in a turn that ends as usual.
    expect(
      sessionState(
        play(
          working,
          { event: 'StopFailure', subagent: true, turn: 't1' },
          { title: '✳ Fix', viewed: true },
          { event: 'Stop', turn: 't1' },
          { title: '◐ Fix' },
          { event: 'UserPromptSubmit', turn: 't2' },
          { title: '✳ Fix', viewed: true },
          { event: 'Stop', turn: 't2' },
        ),
      ),
    ).toBe('idle')
  })

  it('keeps the ids of the latest turns only', () => {
    let session = claude()
    for (let n = 1; n <= 20; n++) {
      session = play(session, { event: 'UserPromptSubmit', turn: `t${n}` })
    }
    expect(session.turns).toEqual(Array.from({ length: 16 }, (_, n) => `t${n + 5}`))
  })

  it('takes no event of a hook for a session that is not running Claude Code', () => {
    for (const event of [
      'PermissionRequest',
      'Elicitation',
      'UserPromptSubmit',
      'StopFailure',
    ] as const) {
      expect(afterHookEvent({ ...claude(), toolId: 'shell' }, report(event, 0))).toEqual({})
      expect(afterHookEvent(claude({ status: 'starting' }), report(event, 0))).toEqual({})
      expect(
        afterHookEvent(claude({ status: 'exited', exit: exit({ code: 1 }) }), report(event, 0)),
      ).toEqual({})
    }
    expect(afterHookEvent(claude({ failure: { turn: 't1' } }), report('Stop', 0))).toEqual({})
    expect(afterTitle({ ...claude({ title: '◐ x' }), toolId: 'shell' }, '✳ x', false, 0)).toEqual(
      {},
    )
  })

  it('counts working from when the output that started it arrived', () => {
    expect(afterTitle(claude(), '◐ Fix', true, 5_000)).toEqual({
      attention: null,
      unread: false,
      workingSince: 5_000,
    })
    // Still working: the same start.
    expect(
      afterTitle(claude({ title: '◐ Fix', workingSince: 5_000 }), '◑ Fix', true, 6_000),
    ).toEqual({ attention: null, unread: false })
  })
})

describe('what an agent sent a first message does', () => {
  const sent = { firstMessagePending: true }

  it('has yet to go on to it as the news of its start comes, unless it reported more than being ready', () => {
    for (const programStatus of [null, 'idle'] as const) {
      expect(afterStarted({ programStatus }, true)).toEqual({ firstMessagePending: true })
    }
    for (const programStatus of ['working', 'blocked', 'error', 'done'] as const) {
      expect(afterStarted({ programStatus }, true)).toEqual({})
    }
    expect(afterStarted({ programStatus: null }, false)).toEqual({})
    expect(afterStarted({ programStatus: null }, undefined)).toEqual({})
  })

  it('starts until it goes on to the message, then is what it reports', () => {
    const claudeCode = claude({ title: '', ...sent })
    expect(sessionState(claudeCode)).toBe('starting')
    // Claude Code tells that it is idle once ready, just before it takes up the message.
    const ready = reported(claudeCode, { status: 'idle' })
    expect(sessionState(ready)).toBe('starting')
    const working = reported(ready, { status: 'working' })
    expect(working).toMatchObject({ firstMessagePending: false })
    expect(sessionState(working)).toBe('working')
    expect(sessionState(reported(working, { status: 'done' }))).toBe('done')
    expect(sessionState(reported(working, { status: 'done', viewed: true }))).toBe('idle')
    // Codex, and any agent but Claude Code, runs without reports, and is idle once ready.
    const coding = codex(sent)
    expect(sessionState(coding)).toBe('starting')
    expect(sessionState(reported(coding, { status: 'idle' }))).toBe('starting')
    const coded = reported(coding, { status: 'idle' }, { status: 'working' }, { status: 'idle' })
    expect(sessionState(coded)).toBe('done')
  })

  it('goes on to the message once it reports anything but that it is idle', () => {
    for (const status of ['working', 'blocked', 'error', 'done'] as const) {
      expect(afterStatusReport(codex(sent), status, false)).toMatchObject({
        firstMessagePending: false,
      })
    }
    for (const status of ['idle', null] as const) {
      expect(afterStatusReport(codex(sent), status, false)).not.toHaveProperty(
        'firstMessagePending',
      )
    }
    // Asked something first, it waits for the user, and is at rest once answered.
    const asked = reported(codex(sent), { status: 'blocked' })
    expect(sessionState(asked)).toBe('waiting')
    expect(sessionState(reported(asked, { status: 'idle', viewed: true }))).toBe('idle')
    const failed = reported(codex(sent), { status: 'error' })
    expect(sessionState(failed)).toBe('error')
    expect(sessionState(reported(failed, { status: 'idle', viewed: true }))).toBe('idle')
  })

  it("goes on to it once Claude Code's title says it works, when it reports nothing", () => {
    const ready = play(claude({ title: '', ...sent }), { title: '✳ Claude Code' })
    expect(sessionState(ready)).toBe('starting')
    const working = play(ready, { title: '◐ Fix' })
    expect(working).toMatchObject({ firstMessagePending: false })
    expect(sessionState(play(working, { title: '✳ Fix', viewed: true }))).toBe('idle')
    // Nor does a working title change anything of one sent none.
    expect(afterTitle(claude(), '◐ Fix', true, 5_000)).not.toHaveProperty('firstMessagePending')
  })

  it('waits, works, stops on an error or ends whatever it was sent, as its reports or hooks tell', () => {
    expect(sessionState(claude({ ...sent, attention: 'waiting' }))).toBe('waiting')
    expect(sessionState(claude({ ...sent, failure: { turn: 't1' } }))).toBe('error')
    expect(sessionState(claude({ ...sent, status: 'starting' }))).toBe('starting')
    expect(sessionState(claude({ ...sent, status: 'exited', exit: exit({ code: 1 }) }))).toBe(
      'ended',
    )
    expect(sessionState(claude({ ...sent, offline: true }))).toBe('offline')
  })
})

describe('stateDescription', () => {
  it("names a running session's state, and tells how an ended one ended", () => {
    const names = {
      starting: 'Starting',
      working: 'Working',
      waiting: 'Waiting for you',
      done: 'Done',
      idle: 'Idle',
      error: 'Stopped by an error',
      running: 'Running',
      offline: 'Offline',
    } as const
    for (const [state, name] of Object.entries(names)) {
      expect(stateDescription(state as keyof typeof names, null)).toBe(name)
    }
    expect(stateDescription('ended', exit({ code: 3 }))).toBe('Process exited with code 3.')
    expect(stateDescription('ended', exit({ signal: 'SIGKILL' }))).toBe(
      'Process terminated by signal SIGKILL.',
    )
    expect(stateDescription('ended-unexpectedly', exit({ abnormal: true }))).toBe(
      'The terminal host stopped unexpectedly. The session has ended.',
    )
  })
})

describe('sessionsSummary', () => {
  it('shows nothing without sessions', () => {
    expect(sessionsSummary([])).toBeNull()
  })

  it('shows the light of the state that needs the user most, and counts the sessions in each', () => {
    expect(sessionsSummary(['done', 'working'])).toEqual({
      state: 'done',
      description: '1 session done, 1 session working',
    })
    expect(sessionsSummary(['done', 'waiting', 'idle'])).toEqual({
      state: 'waiting',
      description: '1 session waiting for you, 1 session done, 1 session idle',
    })
    expect(sessionsSummary(['done', 'ended', 'waiting', 'running'])).toEqual({
      state: 'waiting',
      description: '1 session waiting for you, 1 session ended, 1 session done, 1 session running',
    })
    expect(sessionsSummary(['done', 'ended', 'error', 'waiting'])).toEqual({
      state: 'waiting',
      description:
        '1 session waiting for you, 1 session stopped by an error, 1 session ended, 1 session done',
    })
    expect(sessionsSummary(['done', 'ended', 'error', 'done'])).toEqual({
      state: 'error',
      description: '1 session stopped by an error, 1 session ended, 2 sessions done',
    })
    expect(
      sessionsSummary(['ended-unexpectedly', 'ended', 'ended-unexpectedly', 'ended-unexpectedly']),
    ).toEqual({
      state: 'ended-unexpectedly',
      description: '3 sessions ended unexpectedly, 1 session ended',
    })
    expect(sessionsSummary(['waiting', 'waiting', 'error', 'error', 'ended', 'ended'])).toEqual({
      state: 'waiting',
      description: '2 sessions waiting for you, 2 sessions stopped by an error, 2 sessions ended',
    })
  })

  it('shows sessions at work before quiet ones while none needs the user', () => {
    expect(sessionsSummary(['idle', 'working', 'running', 'working'])).toEqual({
      state: 'working',
      description: '2 sessions working, 1 session idle, 1 session running',
    })
    expect(sessionsSummary(['starting', 'working'])).toEqual({
      state: 'working',
      description: '1 session working, 1 session starting',
    })
    expect(sessionsSummary(['running', 'starting', 'idle'])).toEqual({
      state: 'starting',
      description: '1 session starting, 1 session idle, 1 session running',
    })
    expect(sessionsSummary(['running', 'idle', 'running'])).toEqual({
      state: 'idle',
      description: '1 session idle, 2 sessions running',
    })
    expect(sessionsSummary(['running'])).toEqual({
      state: 'running',
      description: '1 session running',
    })
  })

  it('shows offline sessions after those at work, before quiet ones', () => {
    expect(sessionsSummary(['idle', 'offline', 'offline'])).toEqual({
      state: 'offline',
      description: '2 sessions offline, 1 session idle',
    })
    expect(sessionsSummary(['offline', 'starting'])).toEqual({
      state: 'starting',
      description: '1 session starting, 1 session offline',
    })
  })
})

/** A Claude Code session whose program reports `programStatus`, its light so since 10. */
const stamped = (
  programStatus: ProgramState | null,
  changes: Partial<StampedSession> = {},
): StampedSession => ({ ...claude({ programStatus }), id: 'one', stateSince: 10, ...changes })

describe('stampStateSince', () => {
  it('stamps a session whose light changed where its agent is', () => {
    const before = [stamped('working'), stamped('working', { id: 'two' })]
    const after = [stamped('done'), before[1]!]
    expect(stampStateSince(before, after, 50)?.map((each) => each.stateSince)).toEqual([50, 10])
  })

  it('leaves the time of an agent that went on as it was, and of one at rest whether seen or not', () => {
    // Another report of the same work.
    expect(stampStateSince([stamped('working')], [stamped('working')], 50)).toBeNull()
    // Done until viewed, idle after.
    expect(
      stampStateSince(
        [stamped('done', { unread: true })],
        [stamped('done', { unread: false })],
        50,
      ),
    ).toBeNull()
    expect(stampStateSince([stamped('done')], [stamped('idle')], 50)).toBeNull()
  })

  it('leaves the time as it was while the computer is offline, and as it comes back', () => {
    const working = stamped('working')
    const offline = stamped('working', { offline: true })
    expect(stampStateSince([working], [offline], 50)).toBeNull()
    expect(stampStateSince([offline], [stamped('done')], 60)).toBeNull()
  })

  it('leaves a new session with the time it came with', () => {
    expect(stampStateSince([], [stamped('working', { stateSince: null })], 50)).toBeNull()
  })
})
