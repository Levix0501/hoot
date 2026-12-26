import { AUTO_START_OFF } from '../../shared/auto-start'
import type { SavedSessionInfo } from '../../shared/chats'
import type { Project } from '../../shared/ipc'
import {
  compareInGroup,
  STATUS_GROUP_ORDER,
  type Issue,
  type IssuePriority,
} from '../../shared/issues'
import { parseRemoteId } from '../../shared/remote'
import type { ToolId } from '../../shared/tools'
import type { QueuedIssue } from '../../shared/work-queue'
import { issueWorktree, type WorktreeInfo } from '../../shared/worktrees'
import { sessionState, type SessionState, type StateSource } from '../lib/session-state'

/**
 * The work the Tasks page lists: all of this computer's issues. Those handed
 * to an agent come first, by whose move it is: an issue waits on the user
 * while one of its agents asks something, stopped on an error, or is done or
 * at rest, and while none of them runs; it is worked on while one works; and
 * it is in the queue until its agent is started. Then come the issues no
 * agent has, which are to do, and at the end the completed ones.
 */

/** Where an issue of the list is: whose move it is, that no agent has it, or how it was completed. */
export type WorkStage = 'needs-you' | 'working' | 'queued' | 'todo' | 'done' | 'canceled'

/** A session as the list goes by it. */
export interface WorkSession extends StateSource {
  id: string
  projectRoot: string
  worktreePath: string | null
  /** The saved session whose agent it runs; `null` for every other session. */
  savedSessionId: string | null
  /** The agent of a session that is no saved session's, by its id; `null` for every other session. */
  agentId: string | null
  providerId: string | null
  createdAt: number
  /** Since when its light shows where its agent is; see `UiSession.stateSince`. */
  stateSince: number | null
}

/** The agent of an issue of the list. */
export interface WorkAgent {
  /** Its id on the Agents page, where it may be gone since; `null` where it is not known. */
  id: string | null
  toolId: ToolId
  providerId: string | null
  /** The model its session runs; `null` for the one the agent is set to. */
  model: string | null
}

/** An issue of the list. */
export interface WorkItem {
  issue: Issue
  stage: WorkStage
  /** The light of its agents, which the list shows; `null` before they start, and once it is completed. */
  state: SessionState | null
  /** The open session whose state that is, which a click shows; `null` for none. */
  sessionId: string | null
  /**
   * Without an open session of its agents, the latest saved session in its
   * worktree, which a click opens again; `null` otherwise.
   */
  savedSessionId: string | null
  /** Its project; `null` for an issue without one, which no agent can start on. */
  project: Project | null
  /** Its project's folder; empty for an issue without a project. */
  projectRoot: string
  /** The worktree its agents work in; `null` before they start, and once it is completed. */
  worktree: WorktreeInfo | null
  /** The agent it is queued for, or that works on it; `null` while it is to do, and once it is completed. */
  agent: WorkAgent | null
  /** Its place in the queue; `null` out of it. */
  queued: QueuedIssue | null
  /**
   * Milliseconds since the Unix epoch, since when it is where it is: in the
   * queue since it was added, to do since it was created, completed since it
   * was, and otherwise since the light of the session it shows last changed
   * where its agent is (see `UiSession.stateSince`), or without an open
   * session, since the latest saved one was last opened; `null` where that is
   * not known.
   */
  since: number | null
}

/** What the list is made from: the window's issues, projects, worktrees and sessions, and the queue. */
export interface WorkSource {
  issues: readonly Issue[]
  projects: readonly Project[]
  /** The worktrees of each project, by its folder. */
  worktrees: Readonly<Record<string, readonly WorktreeInfo[] | undefined>>
  sessions: readonly WorkSession[]
  savedSessions: readonly SavedSessionInfo[]
  queued: readonly QueuedIssue[]
  /** The issues whose worktree is being created for their agent. */
  sending: readonly number[]
}

/**
 * How soon each state of an issue's agents calls for the user, the soonest
 * first: an issue shows the state of its agent that calls soonest. An agent
 * at work holds the user's move off until it stops, so that an issue is
 * worked on while one of its agents works and none waits.
 */
const URGENCY: Readonly<Record<SessionState, number>> = {
  waiting: 0,
  error: 1,
  'ended-unexpectedly': 1,
  starting: 2,
  working: 2,
  running: 2,
  done: 3,
  idle: 4,
  ended: 5,
  offline: 5,
}

/** The states of the agents of an issue that is being worked on. */
const AT_WORK = URGENCY.working

/** The lights of an agent that stopped: blue, green, or a hollow ring once it ended. */
const STOPPED: ReadonlySet<SessionState> = new Set(['done', 'idle', 'ended'])

/**
 * Whether the agents of a worktree, in this state together (see
 * `agentsIn`), stopped, for the user to take over what they did there, if
 * anything (see `readyWork`): not while one works or waits on the user, nor
 * once one failed.
 */
export function agentsStopped(state: SessionState): boolean {
  return STOPPED.has(state)
}

/**
 * The agents of a worktree by the one that calls for the user soonest: its
 * open session, and its state. Without an open session of an agent, that is
 * `null`, and they ended. A Terminal session has no agent.
 */
export function agentsIn(
  sessions: readonly WorkSession[],
  worktreePath: string,
): { shown: WorkSession | null; state: SessionState } {
  let shown: WorkSession | null = null
  let state: SessionState = 'ended'
  for (const session of sessions) {
    if (session.toolId === 'shell') continue
    if (session.worktreePath !== worktreePath) continue
    const candidate = sessionState(session)
    const sooner =
      shown === null ||
      URGENCY[candidate] < URGENCY[state] ||
      (URGENCY[candidate] === URGENCY[state] && session.createdAt > shown.createdAt)
    if (sooner) {
      shown = session
      state = candidate
    }
  }
  return { shown, state }
}

/** The order of the queue's priorities: urgent first, those without one last. */
const priorityOrder = (priority: IssuePriority): number => (priority === 0 ? 5 : priority)

/**
 * An issue's item in its worktree: its agents' state, from their sessions
 * there. Without one, its agents ended, unless one is being sent the issue
 * (`sending`), which starts.
 */
function inWorktree(
  source: WorkSource,
  base: Pick<WorkItem, 'issue' | 'project' | 'projectRoot'>,
  worktree: WorktreeInfo,
  sending: boolean,
): WorkItem {
  const agents = agentsIn(source.sessions, worktree.path)
  const { shown } = agents
  const state = shown === null && sending ? 'starting' : agents.state
  // What is kept of the open session, or without one, the latest kept.
  const saved =
    shown === null
      ? source.savedSessions
          .filter((session) => session.worktreePath === worktree.path)
          .toSorted((a, b) => b.createdAt - a.createdAt)[0]
      : source.savedSessions.find((session) => session.id === shown.savedSessionId)
  const agent = shown ?? saved
  return {
    ...base,
    stage: URGENCY[state] === AT_WORK ? 'working' : 'needs-you',
    state,
    sessionId: shown?.id ?? null,
    savedSessionId: shown === null ? (saved?.id ?? null) : null,
    worktree,
    agent:
      agent === undefined
        ? null
        : {
            id: saved?.agentId ?? shown?.agentId ?? null,
            toolId: agent.toolId,
            providerId: agent.providerId,
            model: saved?.model ?? null,
          },
    queued: null,
    since: shown !== null ? shown.stateSince : (saved?.lastOpenedAt ?? worktree.createdAt),
  }
}

/**
 * The issues of the list, unordered: all of this computer's, but those of a
 * project that left the window's list. A queued issue stays in the queue
 * while its worktree is being created, also once Git lists the worktree,
 * until Hoot takes it out of the queue as its agent gets it; one being sent
 * whose worktree shows before its agent's session does is starting. One that
 * lost its project is to do, also while the queue keeps its place: its agent
 * would start in a worktree of the project.
 */
export function workItems(source: WorkSource): WorkItem[] {
  const queue = new Map(source.queued.map((entry) => [entry.issueId, entry]))
  const sending = new Set(source.sending)
  const items: WorkItem[] = []
  for (const issue of source.issues) {
    // Another computer's issues are that computer's work.
    if (parseRemoteId(issue.id) !== null) continue
    const project = source.projects.find((candidate) => candidate.id === issue.projectId)
    if (project === undefined && issue.projectId !== null) continue
    const base = { issue, project: project ?? null, projectRoot: project?.root ?? '' }
    // With no agent on it.
    const unstarted = {
      ...base,
      state: null,
      sessionId: null,
      savedSessionId: null,
      worktree: null,
      agent: null,
      queued: null,
    }
    if (issue.status === 'done' || issue.status === 'canceled') {
      items.push({ ...unstarted, stage: issue.status, since: issue.completedAt })
      continue
    }
    if (project === undefined) {
      items.push({ ...unstarted, stage: 'todo', since: issue.createdAt })
      continue
    }
    const queued = queue.get(issue.id)
    const sent = sending.has(issue.id)
    const worktree =
      queued !== undefined && sent
        ? null
        : issueWorktree(source.worktrees[project.root] ?? [], issue.id)
    if (worktree !== null) {
      items.push(inWorktree(source, base, worktree, sent))
    } else if (queued !== undefined) {
      items.push({
        ...unstarted,
        stage: 'queued',
        agent: {
          id: queued.agent.id,
          toolId: queued.agent.harness,
          providerId: queued.agent.providerId,
          model: null,
        },
        queued,
        since: queued.queuedAt,
      })
    } else {
      items.push({ ...unstarted, stage: 'todo', since: issue.createdAt })
    }
  }
  return items
}

/** The list's parts, in the order it shows them, each in its own order. */
export interface WorkSections {
  /** What calls for the user soonest first, then the issue waiting longest. */
  needsYou: WorkItem[]
  /** The latest started first. */
  working: WorkItem[]
  /** By priority, then in the order they were added. */
  queued: WorkItem[]
  /** Those in progress first, on which the user works alone; then by priority, then the newest first. */
  todo: WorkItem[]
  /** Those done and those canceled, the latest first. */
  completed: WorkItem[]
}

export function workSections(items: readonly WorkItem[]): WorkSections {
  const at = (stage: WorkStage) => items.filter((item) => item.stage === stage)
  const urgency = (item: WorkItem) => URGENCY[item.state ?? 'ended']
  const statusOrder = (item: WorkItem) => STATUS_GROUP_ORDER.indexOf(item.issue.status)
  return {
    needsYou: at('needs-you').toSorted(
      (a, b) => urgency(a) - urgency(b) || a.issue.id - b.issue.id,
    ),
    working: at('working').toSorted(
      (a, b) =>
        (b.worktree?.createdAt ?? 0) - (a.worktree?.createdAt ?? 0) || b.issue.id - a.issue.id,
    ),
    queued: at('queued').toSorted(
      (a, b) =>
        priorityOrder(a.issue.priority) - priorityOrder(b.issue.priority) ||
        (a.queued?.queuedAt ?? 0) - (b.queued?.queuedAt ?? 0),
    ),
    todo: at('todo').toSorted(
      (a, b) => statusOrder(a) - statusOrder(b) || compareInGroup(a.issue, b.issue),
    ),
    completed: items
      .filter((item) => item.stage === 'done' || item.stage === 'canceled')
      .toSorted((a, b) => compareInGroup(a.issue, b.issue)),
  }
}

/** How an issue that could not be started was in the queue then. */
export interface FailedStart {
  agentId: string
  queuedAt: number
}

/** What tells which issue to start by itself next, if any. */
export interface AutoStartSource extends Pick<
  WorkSource,
  'issues' | 'projects' | 'worktrees' | 'queued' | 'sending'
> {
  /** The most issues under way at once; `AUTO_START_OFF` for none started by itself. */
  limit: number
  /**
   * The issues that could not be started by themselves, by id, as they were
   * queued then: none is tried again while it stays in the queue so, for
   * the same agent; one added again or queued for another agent is.
   */
  failed: ReadonlyMap<number, FailedStart>
  /** The issue the user is writing in, whose agent would not get what is yet to be typed; `null` for none. */
  held: number | null
}

/** Whether a queued issue could not be started by itself, as it is queued now. */
function failedAsQueued(item: WorkItem, failed: ReadonlyMap<number, FailedStart>): boolean {
  const start = failed.get(item.issue.id)
  return (
    start !== undefined &&
    item.queued !== null &&
    start.agentId === item.queued.agent.id &&
    start.queuedAt === item.queued.queuedAt
  )
}

/**
 * The queued issue to start by itself now, in the queue's order (see
 * `workSections`): its first one that is not being started already, that the
 * user is not writing in, and that did not fail to start as it is queued;
 * while fewer issues are under way than the limit, counting those being
 * started. `null` for none.
 */
export function nextToStart(source: AutoStartSource): WorkItem | null {
  if (source.limit <= AUTO_START_OFF) return null
  // Whether an issue is under way does not depend on its agents: an issue
  // with a worktree of its own is, whatever their state.
  const { needsYou, working, queued } = workSections(
    workItems({ ...source, sessions: [], savedSessions: [] }),
  )
  const sending = new Set(source.sending)
  const starting = queued.filter((item) => sending.has(item.issue.id)).length
  if (needsYou.length + working.length + starting >= source.limit) return null
  return (
    queued.find(
      (item) =>
        !sending.has(item.issue.id) &&
        item.issue.id !== source.held &&
        !failedAsQueued(item, source.failed),
    ) ?? null
  )
}
