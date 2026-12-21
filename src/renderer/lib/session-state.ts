import type { HookEventReport } from '../../shared/hoot-cli'
import { describeExit, isClaudeCodeWorkingTitle, type SessionExit } from '../../shared/session'
import type { ToolId } from '../../shared/tools'
import { afterProgramStatus, type ProgramState } from '../../shared/program-status'

/**
 * What the hooks of a Claude Code session last said waits for the user, until
 * Claude Code works again: a dialog of its own agent, or one of a subagent's,
 * which can stay open after the turn ends.
 */
export type Attention = 'waiting' | 'subagent-waiting' | null

/**
 * A turn of a Claude Code session's main agent that stopped on an API error,
 * by the id Claude Code gives it; `null` when its hook gave none.
 */
export interface Failure {
  turn: string | null
}

/** How many of a session's latest turns `StateSource.turns` keeps. */
const KEPT_TURNS = 16

/** What a session's state comes from. */
export interface StateSource {
  toolId: ToolId
  status: 'starting' | 'running' | 'exited'
  exit: SessionExit | null
  /** The terminal title the session's program set last. */
  title: string
  /**
   * When the output arrived that last set a working title after one that is
   * not, in milliseconds since the Unix epoch; `null` until there was one.
   */
  workingSince: number | null
  attention: Attention
  /**
   * The turns of the main agent that its hooks told of, by their start or
   * whatever event of the turn they reported first, by the ids Claude Code
   * gives them, oldest first: the latest `KEPT_TURNS` of them.
   */
  turns: readonly string[]
  /** The turn that stopped on an API error, until a later one starts. */
  failure: Failure | null
  /**
   * What the program in the session's terminal reports of its status (see
   * `ProgramStatusRecords.status`); `null` while it reports none, as before
   * its first report.
   */
  programStatus: ProgramState | null
  /**
   * The session's program stopped working, or waiting for the user, while
   * the session was not being viewed, or reported that it is done then, and
   * the user has not viewed it since.
   */
  unread: boolean
  /**
   * Whether the session runs on another computer that is not connected now,
   * which says nothing of it meanwhile; absent for this computer's.
   */
  offline?: boolean
  /**
   * Whether its agent was sent a first message as it started, and has not
   * gone on to it yet (see `afterStatusReport`); absent for a session whose
   * agent was sent none, or whose start the window did not see.
   */
  firstMessagePending?: boolean
}

/**
 * The state of a session, which its light shows: starting, until its process
 * runs, and for an agent sent a first message, until it goes on to it; ended,
 * or ended unexpectedly when the terminal host stopped; offline while it runs
 * on another computer that is not connected; and, while it runs, what its
 * program is doing, or running when it does not tell.
 */
export type SessionState =
  | 'offline'
  | 'starting'
  | 'working'
  | 'waiting'
  | 'done'
  | 'idle'
  | 'error'
  | 'running'
  | 'ended'
  | 'ended-unexpectedly'

/**
 * The state of a session. A running session whose program reports its status
 * (see `ProgramStatusRecords.status`) works, waits for the user or has
 * stopped on an error as it reports; once it stopped working or waiting
 * while it was not viewed, or reported that it is done then, it is done
 * until it is viewed, and idle otherwise.
 *
 * Without reports, as before Claude Code's first or once it has cleared
 * them, a running Claude Code session waits for the user while one of its
 * dialogs does, works while its title says so, has stopped on an error
 * otherwise once a turn of its main agent did, until a later turn starts
 * (while a background agent goes on, its dialogs and its work show first),
 * is done once it stopped working while it was not viewed, until it is
 * viewed, and is idle otherwise. Any other session runs.
 *
 * An agent sent a first message that it has not gone on to yet starts where
 * it would be idle, done or running: it has yet to begin, as when Claude Code
 * tells that it is idle once ready, just before it takes up the message.
 */
export function sessionState(session: StateSource): SessionState {
  if (session.status === 'exited') return session.exit?.abnormal ? 'ended-unexpectedly' : 'ended'
  if (session.offline === true) return 'offline'
  if (session.status === 'starting') return 'starting'
  switch (session.programStatus) {
    case 'working':
      return 'working'
    case 'blocked':
      return 'waiting'
    case 'error':
      return 'error'
    case 'done':
    case 'idle':
      return atRest(session)
    case null:
      break
  }
  if (session.toolId !== 'claude') return session.firstMessagePending ? 'starting' : 'running'
  if (session.attention === 'waiting' || session.attention === 'subagent-waiting') return 'waiting'
  if (isClaudeCodeWorkingTitle(session.title)) return 'working'
  if (session.failure !== null) return 'error'
  return atRest(session)
}

/**
 * The state of a running session whose program is at rest: done until what
 * it did unseen is viewed, idle otherwise, and starting while its agent has
 * yet to go on to the first message it was sent.
 */
function atRest(session: StateSource): SessionState {
  if (session.firstMessagePending) return 'starting'
  return session.unread ? 'done' : 'idle'
}

/** What changes about where a session's state comes from. */
export type StateChange = Partial<
  Pick<
    StateSource,
    | 'workingSince'
    | 'attention'
    | 'turns'
    | 'failure'
    | 'programStatus'
    | 'unread'
    | 'firstMessagePending'
  >
>

/**
 * What changes about a session's state when its program sets `title`, in
 * output that arrived at `arrivedAt`, given whether the user is viewing the
 * session. Claude Code working again ends the dialog it waited on, which the
 * user answered, and working at all goes on to the first message it was
 * sent. When it stops working, it is done unless the user is viewing it;
 * while it reports its status, what it reports tells that instead (see
 * `afterProgramStatus` in shared/program-status.ts).
 */
export function afterTitle(
  session: StateSource,
  title: string,
  viewed: boolean,
  arrivedAt: number,
): StateChange {
  if (session.toolId !== 'claude') return {}
  const read = session.programStatus === null ? { unread: false } : {}
  if (isClaudeCodeWorkingTitle(title)) {
    const begun = session.firstMessagePending ? { firstMessagePending: false } : {}
    if (isClaudeCodeWorkingTitle(session.title)) return { attention: null, ...read, ...begun }
    return { attention: null, ...read, ...begun, workingSince: arrivedAt }
  }
  if (isClaudeCodeWorkingTitle(session.title) && session.programStatus === null) {
    return { unread: !viewed }
  }
  return {}
}

/**
 * What changes about a session's state as the news of its start tells that
 * its agent was sent a first message (`sentFirstMessage`, see
 * `SessionInfo.sentFirstMessage`): it has yet to go on to it, unless it has
 * reported more than that it is idle, as it does once ready, by the time the
 * news comes.
 */
export function afterStarted(
  session: Pick<StateSource, 'programStatus'>,
  sentFirstMessage: boolean | undefined,
): StateChange {
  const ready = session.programStatus === null || session.programStatus === 'idle'
  return sentFirstMessage === true && ready ? { firstMessagePending: true } : {}
}

/**
 * What changes about a session's state when what its program reports of its
 * status changes to `status`, given whether the user is viewing the session:
 * what the light keeps of the reports (see `afterProgramStatus`), and that an
 * agent sent a first message has gone on to it once it reports anything but
 * that it is idle, such as that it works, or asks the user something first.
 */
export function afterStatusReport(
  session: StateSource,
  status: ProgramState | null,
  viewed: boolean,
): StateChange {
  const change: StateChange = afterProgramStatus(session, status, viewed)
  if (!session.firstMessagePending || status === null || status === 'idle') return change
  return { ...change, firstMessagePending: false }
}

/**
 * What changes about a running Claude Code session's state when one of its
 * hooks reports an event: a dialog that waits for the user opened; a turn
 * started, which ends an earlier turn's stop on an API error; a turn of the
 * main agent stopped on an API error (a subagent's error stops no turn: the
 * main agent takes the news of it in a turn of its own); or a turn ended,
 * which no dialog of the session's own agent waits on any more (a
 * subagent's can).
 *
 * Some turns of the main agent start without a UserPromptSubmit of their
 * own, such as the turn that answers a message the user queued while the
 * turn before it ran, or a bash-mode command: the first event of the main
 * agent's from a turn the hooks have not told of tells that it started.
 *
 * A report can arrive long after its hook ran, and after reports of later
 * hooks. A dialog or the end of a turn whose hook ran before Claude Code last
 * started working is over by now, such as a dialog the user has answered,
 * and changes nothing. Turns are told apart by their ids instead: the stop
 * of a turn older than one that has started changes nothing, nor does the
 * start of a turn whose stop came first.
 */
export function afterHookEvent(session: StateSource, report: HookEventReport): StateChange {
  if (session.toolId !== 'claude' || session.status !== 'running') return {}
  switch (report.event) {
    case 'UserPromptSubmit':
      return afterTurnStarted(session, report.turn)
    case 'StopFailure':
      return report.subagent ? {} : afterTurnFailed(session, report.turn)
    case 'ModelSelected':
    case 'PostModelSwitch':
      return {}
  }
  if (session.workingSince !== null && report.startedAt < session.workingSince) return {}
  // A subagent's events name the main agent's turn of the moment, which tells nothing of its start.
  const started =
    report.subagent || report.turn === null ? {} : afterTurnStarted(session, report.turn)
  switch (report.event) {
    case 'SessionStart':
    case 'SessionEnd':
      return {}
    case 'PermissionRequest':
    case 'Elicitation':
      return { ...started, attention: report.subagent ? 'subagent-waiting' : 'waiting' }
    case 'Stop':
      return session.attention === 'waiting' ? { ...started, attention: null } : started
  }
}

/** The latest turns of a session with `turn` after them. */
function withTurn(session: StateSource, turn: string): string[] {
  return [...session.turns, turn].slice(-KEPT_TURNS)
}

/** What changes when the turn `turn` of the main agent starts: a stop of an earlier one ends. */
function afterTurnStarted(session: StateSource, turn: string | null): StateChange {
  if (turn === null) return session.failure === null ? {} : { failure: null }
  if (session.turns.includes(turn)) return {}
  return { turns: withTurn(session, turn), failure: null }
}

/** What changes when the turn `turn` of the main agent stops on an API error, unless a later one has started. */
function afterTurnFailed(session: StateSource, turn: string | null): StateChange {
  if (turn === null) return { failure: { turn } }
  if (!session.turns.includes(turn)) return { turns: withTurn(session, turn), failure: { turn } }
  if (session.turns.at(-1) !== turn) return {}
  return { failure: { turn } }
}

/**
 * What a session's state says of where its agent is, which how long it has
 * been there goes by (see `UiSession.stateSince`): done and idle are where
 * it stopped, whether the user has viewed what it did since or not.
 */
export function statePhase(state: SessionState): SessionState {
  return state === 'idle' ? 'done' : state
}

/** A session as `stampStateSince` takes it. */
export interface StampedSession extends StateSource {
  id: string
  /** Since when its light shows where its agent is (see `statePhase`); `null` where that is not known. */
  stateSince: number | null
}

/**
 * Sessions as they are now (`sessions`), with `now` as the time since when
 * the light of each one that was among `previous` shows where its agent is,
 * where the light changed that (see `statePhase`); `null` where none did. A
 * computer going offline changes nothing of it, nor its coming back, which
 * says nothing of when the agent got where it is.
 */
export function stampStateSince<Session extends StampedSession>(
  previous: readonly Session[],
  sessions: readonly Session[],
  now: number,
): Session[] | null {
  const before = new Map(previous.map((session) => [session.id, session]))
  let stamped = false
  const after = sessions.map((session) => {
    const was = before.get(session.id)
    if (was === undefined || was === session) return session
    const phase = statePhase(sessionState(session))
    const old = statePhase(sessionState(was))
    if (phase === old || phase === 'offline' || old === 'offline') return session
    stamped = true
    return { ...session, stateSince: now }
  })
  return stamped ? after : null
}

/** The names of the states of running sessions. */
const STATE_NAMES: Record<Exclude<SessionState, 'ended' | 'ended-unexpectedly'>, string> = {
  offline: 'Offline',
  starting: 'Starting',
  working: 'Working',
  waiting: 'Waiting for you',
  done: 'Done',
  idle: 'Idle',
  error: 'Stopped by an error',
  running: 'Running',
}

/**
 * What a session's light says to screen readers: the name of its state, or
 * for a session that ended, how it ended, in a sentence.
 */
export function stateDescription(state: SessionState, exit: SessionExit | null): string {
  if (state === 'ended' || state === 'ended-unexpectedly') {
    return exit ? describeExit(exit) : 'The session has ended.'
  }
  return STATE_NAMES[state]
}

/**
 * Every state a session can be in, in the order a row that stands for
 * several sessions (a project's, a worktree's, a group's title or a sidebar
 * tab) picks its light from: first the states that need the user, the most
 * pressing first, then those of sessions at work, and last those of sessions
 * that run quietly. Each comes with how the row's description counts its
 * sessions in it: for one session, and for more.
 */
const SUMMED_UP: ReadonlyArray<[SessionState, string, string]> = [
  ['waiting', 'session waiting for you', 'sessions waiting for you'],
  ['ended-unexpectedly', 'session ended unexpectedly', 'sessions ended unexpectedly'],
  ['error', 'session stopped by an error', 'sessions stopped by an error'],
  ['ended', 'session ended', 'sessions ended'],
  ['done', 'session done', 'sessions done'],
  ['working', 'session working', 'sessions working'],
  ['starting', 'session starting', 'sessions starting'],
  ['offline', 'session offline', 'sessions offline'],
  ['idle', 'session idle', 'sessions idle'],
  ['running', 'session running', 'sessions running'],
]

/**
 * What a row that stands for several sessions shows of them: a light, and
 * what it says to screen readers.
 */
export interface SessionsSummary {
  state: SessionState
  description: string
}

/**
 * What a row that stands for several sessions shows of their states: the
 * light of the state first in `SUMMED_UP` that one of them is in, and a
 * description that counts the sessions in each state they are in, in that
 * order; `null` without sessions.
 */
export function sessionsSummary(states: readonly SessionState[]): SessionsSummary | null {
  const counted = SUMMED_UP.flatMap(([state, one, more]) => {
    const count = states.filter((candidate) => candidate === state).length
    if (count === 0) return []
    return [{ state, text: count === 1 ? `1 ${one}` : `${count} ${more}` }]
  })
  if (counted.length === 0) return null
  return { state: counted[0]!.state, description: counted.map(({ text }) => text).join(', ') }
}
