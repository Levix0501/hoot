import { describe, expect, it } from 'vitest'
import type { SavedSessionInfo } from '../../shared/chats'
import type { Project } from '../../shared/ipc'
import type { Issue } from '../../shared/issues'
import { remoteId } from '../../shared/remote'
import type { WorktreeInfo } from '../../shared/worktrees'
import {
  agentsIn,
  agentsStopped,
  nextToStart,
  workItems,
  workSections,
  type AutoStartSource,
  type FailedStart,
  type WorkSession,
  type WorkSource,
} from './work-items'
import type { QueuedIssue } from './work-queue-store'
import { listedSessions } from './worktree-rows'

const ROOT = '/projects/shop'
const OTHER_ROOT = '/projects/blog'

function issue(id: number, changes: Partial<Issue> = {}): Issue {
  return {
    id,
    projectId: 1,
    title: `Issue ${id}`,
    description: '',
    status: 'todo',
    priority: 0,
    createdAt: id,
    completedAt: null,
    branch: null,
    ...changes,
  }
}

function worktree(issueId: number, changes: Partial<WorktreeInfo> = {}): WorktreeInfo {
  const branch = `issue-${issueId}`
  return {
    path: `/worktrees/shop/${branch}`,
    branch,
    displayName: branch,
    name: null,
    issueId: null,
    createdAt: issueId * 1000,
    missing: false,
    deleting: false,
    locked: false,
    lockReason: null,
    innerMembers: [],
    ...changes,
  }
}

let nextSession = 1

/** A running Claude Code session in the worktree of `issueId`, at rest unless `changes` say otherwise. */
function session(issueId: number | null, changes: Partial<WorkSession> = {}): WorkSession {
  return {
    id: `session-${nextSession++}`,
    projectRoot: ROOT,
    worktreePath: issueId === null ? null : worktree(issueId).path,
    savedSessionId: null,
    agentId: null,
    providerId: null,
    createdAt: nextSession,
    toolId: 'claude',
    status: 'running',
    exit: null,
    title: '',
    workingSince: null,
    attention: null,
    turns: [],
    failure: null,
    programStatus: 'idle',
    unread: false,
    stateSince: null,
    ...changes,
  }
}

function saved(issueId: number, id: string, createdAt: number): SavedSessionInfo {
  return {
    id,
    toolId: 'codex',
    folder: worktree(issueId).path,
    projectRoot: ROOT,
    worktreePath: worktree(issueId).path,
    conversationId: null,
    title: '',
    customName: null,
    hasMessages: true,
    createdAt,
    lastOpenedAt: createdAt,
    providerId: 'openai',
    model: null,
    agentId: null,
  } as SavedSessionInfo
}

function queued(issueId: number, queuedAt: number): QueuedIssue {
  return {
    issueId,
    agent: { id: 'agent-1', name: 'OpenCode', harness: 'opencode', providerId: 'opencode' },
    queuedAt,
  }
}

const SHOP: Project = { id: 1, root: ROOT, name: 'shop', icon: null }
const BLOG: Project = {
  id: 2,
  root: OTHER_ROOT,
  name: 'blog',
  icon: { kind: 'icon', name: 'feather', color: 'blue' },
}

function source(changes: Partial<WorkSource> = {}): WorkSource {
  return {
    issues: [],
    projects: [SHOP, BLOG],
    worktrees: {},
    sessions: [],
    savedSessions: [],
    queued: [],
    sending: [],
    ...changes,
  }
}

const stages = (work: WorkSource) =>
  Object.fromEntries(workItems(work).map((item) => [item.issue.id, item.stage]))

/** The item of issue 1, whose agent was sent it as its first message, in its worktree. */
const sentItem = (changes: Partial<WorkSession>) =>
  workItems(
    source({
      issues: [issue(1)],
      worktrees: { [ROOT]: [worktree(1)] },
      sessions: [session(1, { firstMessagePending: true, ...changes })],
    }),
  )[0]!

describe('workItems', () => {
  it('lists a queued issue with the agent it is queued for until it has a worktree', () => {
    const work = source({ issues: [issue(1)], queued: [queued(1, 10)] })
    const [item] = workItems(work)
    expect(item).toMatchObject({
      stage: 'queued',
      state: null,
      worktree: null,
      project: SHOP,
      agent: { id: 'agent-1', toolId: 'opencode', providerId: 'opencode', model: null },
    })
    const started = workItems({ ...work, worktrees: { [ROOT]: [worktree(1)] } })
    expect(started[0]).toMatchObject({ stage: 'needs-you', state: 'ended', queued: null })
  })

  it('dates each issue from when it got where it is', () => {
    const work = source({
      issues: [
        issue(1),
        issue(2),
        issue(3),
        issue(4),
        issue(5, { status: 'done', completedAt: 50 }),
        issue(6, { createdAt: 60 }),
      ],
      queued: [queued(1, 10)],
      worktrees: { [ROOT]: [worktree(2), worktree(3), worktree(4)] },
      sessions: [session(2, { stateSince: 20 })],
      savedSessions: [{ ...saved(3, 'saved-3', 25), lastOpenedAt: 30 }],
    })
    const since = Object.fromEntries(workItems(work).map((item) => [item.issue.id, item.since]))
    // Queued since it was added; at its session's light; its saved session
    // last opened; its worktree made, without a session; done since done; to
    // do since it was created.
    expect(since).toEqual({ 1: 10, 2: 20, 3: 30, 4: 4000, 5: 50, 6: 60 })
  })

  it("finds an issue's worktree by the issue Hoot made it for, not by another issue's branch it shares", () => {
    // Issue 1 was sent first, on the branch issue 2 was written with too.
    const first = worktree(1, {
      path: '/worktrees/shop/fix-login',
      branch: 'fix/login',
      issueId: 1,
    })
    const work = source({
      issues: [issue(1, { branch: 'fix/login' }), issue(2, { branch: 'fix/login' })],
      queued: [queued(2, 10)],
      worktrees: { [ROOT]: [first] },
    })
    expect(stages(work)).toEqual({ 1: 'needs-you', 2: 'queued' })
    expect(workItems(work)[0]?.worktree).toBe(first)
  })

  it('keeps a queued issue in the queue while its worktree is being created, also once it is listed', () => {
    const work = source({
      issues: [issue(1)],
      queued: [queued(1, 10)],
      worktrees: { [ROOT]: [worktree(1)] },
      sending: [1],
    })
    expect(workItems(work)[0]).toMatchObject({ stage: 'queued', worktree: null })
    // Out of the queue while it is still being sent, as Hoot takes it out
    // just before the window has its agent's session, or sent from its page,
    // its agent starts in its worktree.
    const leaving = workItems({ ...work, queued: [] })[0]!
    expect(leaving).toMatchObject({ stage: 'working', state: 'starting', worktree: worktree(1) })
    // Once its agent has it, it is out of the queue and no longer being sent.
    const handed = workItems({
      ...work,
      queued: [],
      sending: [],
      sessions: [session(1, { status: 'starting' })],
    })
    expect(handed[0]).toMatchObject({ stage: 'working', state: 'starting' })
  })

  it('shows an agent sent the issue as starting until it goes on to it', () => {
    for (const programStatus of [null, 'idle'] as const) {
      const ready = sentItem({ programStatus })
      expect(ready).toMatchObject({ stage: 'working', state: 'starting' })
    }
    expect(sentItem({ programStatus: 'working', firstMessagePending: false })).toMatchObject({
      stage: 'working',
      state: 'working',
    })
    const done = sentItem({ programStatus: 'done', unread: true, firstMessagePending: false })
    expect(done).toMatchObject({ stage: 'needs-you', state: 'done' })
  })

  it('has open issues that are neither queued nor have a worktree to do', () => {
    const work = source({ issues: [issue(1), issue(2, { status: 'in_progress' })] })
    expect(stages(work)).toEqual({ 1: 'todo', 2: 'todo' })
    expect(workItems(work)[0]).toMatchObject({
      project: SHOP,
      state: null,
      sessionId: null,
      savedSessionId: null,
      worktree: null,
      agent: null,
      queued: null,
    })
  })

  it('has an issue without a project to do, also while the queue keeps its place', () => {
    const work = source({ issues: [issue(1, { projectId: null })], queued: [queued(1, 10)] })
    expect(workItems(work)[0]).toMatchObject({
      stage: 'todo',
      project: null,
      projectRoot: '',
      agent: null,
      queued: null,
    })
    expect(stages({ ...work, issues: [issue(1)] })).toEqual({ 1: 'queued' })
  })

  it('lists the issues of every project, each with its own', () => {
    const work = source({
      issues: [
        issue(1),
        issue(2, { projectId: 2 }),
        issue(3, { projectId: 2, status: 'done', completedAt: 9 }),
      ],
      worktrees: { [OTHER_ROOT]: [worktree(2)] },
    })
    const items = workItems(work)
    expect(items.map(({ issue: { id }, project }) => [id, project])).toEqual([
      [1, SHOP],
      [2, BLOG],
      [3, BLOG],
    ])
    expect(items[1]).toMatchObject({ stage: 'needs-you', projectRoot: OTHER_ROOT })
  })

  it("leaves out another computer's issues and those of a project not in the list", () => {
    const work = source({
      issues: [issue(remoteId(1, 4)), issue(6, { projectId: 9 })],
      queued: [queued(remoteId(1, 4), 1), queued(6, 3)],
    })
    expect(workItems(work)).toEqual([])
  })

  it("takes the state of the issue's agent that calls for the user soonest", () => {
    const issues = [issue(1), issue(2), issue(3), issue(4)]
    const worktrees = { [ROOT]: [worktree(1), worktree(2), worktree(3), worktree(4)] }
    const asking = session(1, { programStatus: 'blocked' })
    const work = source({
      issues,
      worktrees,
      sessions: [
        session(1, { programStatus: 'working' }),
        asking,
        session(2, { programStatus: 'working' }),
        session(2, { programStatus: 'done', unread: true }),
        session(3, { programStatus: 'done', unread: true }),
        session(4),
      ],
    })
    const items = Object.fromEntries(workItems(work).map((item) => [item.issue.id, item]))
    expect(items[1]).toMatchObject({ stage: 'needs-you', state: 'waiting', sessionId: asking.id })
    expect(items[2]).toMatchObject({ stage: 'working', state: 'working' })
    expect(items[3]).toMatchObject({ stage: 'needs-you', state: 'done' })
    expect(items[4]).toMatchObject({ stage: 'needs-you', state: 'idle' })
  })

  it('goes by agent sessions only, not by Terminal sessions', () => {
    const work = source({
      issues: [issue(1)],
      worktrees: { [ROOT]: [worktree(1)] },
      sessions: [session(1, { toolId: 'shell', programStatus: null })],
    })
    expect(workItems(work)[0]).toMatchObject({
      stage: 'needs-you',
      state: 'ended',
      sessionId: null,
    })
  })

  it("opens the worktree's latest saved session again while none of its agents' is open", () => {
    const work = source({
      issues: [issue(1)],
      worktrees: { [ROOT]: [worktree(1)] },
      savedSessions: [
        saved(1, 'older', 1),
        { ...saved(1, 'newer', 2), agentId: 'agent-2', model: 'gpt-5.5-codex' },
      ],
    })
    expect(workItems(work)[0]).toMatchObject({
      state: 'ended',
      sessionId: null,
      savedSessionId: 'newer',
      agent: { id: 'agent-2', toolId: 'codex', providerId: 'openai', model: 'gpt-5.5-codex' },
    })
  })

  it('has the agent of the session it shows, with the model kept of it', () => {
    const work = source({
      issues: [issue(1), issue(2)],
      worktrees: { [ROOT]: [worktree(1), worktree(2)] },
      sessions: [
        session(1, { savedSessionId: 'kept', toolId: 'codex', providerId: 'openai' }),
        // As hoot starts one, of which nothing is kept.
        session(2, { agentId: 'agent-3', providerId: 'claude' }),
      ],
      savedSessions: [
        { ...saved(1, 'kept', 1), agentId: 'agent-2', model: 'gpt-5.5' },
        saved(1, 'later', 2),
      ],
    })
    expect(workItems(work)).toMatchObject([
      {
        savedSessionId: null,
        agent: { id: 'agent-2', toolId: 'codex', providerId: 'openai', model: 'gpt-5.5' },
      },
      { agent: { id: 'agent-3', toolId: 'claude', providerId: 'claude', model: null } },
    ])
  })

  it('keeps an issue where it was while its worktree is being deleted, though its sessions closed', () => {
    const sessions = [session(1, { programStatus: 'working' })]
    const savedSessions = [saved(1, 'saved-1', 5)]
    const [before] = workItems(
      source({
        issues: [issue(1)],
        worktrees: { [ROOT]: [worktree(1)] },
        sessions,
        savedSessions,
      }),
    )
    expect(before).toMatchObject({ stage: 'working', state: 'working' })
    const deleting = source({
      issues: [issue(1)],
      worktrees: { [ROOT]: [worktree(1, { deleting: true })] },
      ...listedSessions<WorkSession, SavedSessionInfo>({
        sessions: [],
        savedSessions: [],
        deletingWorktrees: { [worktree(1).path]: { sessions, savedSessions } },
      }),
    })
    expect(workItems(deleting)).toEqual([{ ...before, worktree: worktree(1, { deleting: true }) }])
  })

  it('has no agent on completed issues, also in the queue or with a worktree', () => {
    const work = source({
      issues: [
        issue(1, { status: 'done', completedAt: 5 }),
        issue(2, { status: 'canceled', completedAt: 6 }),
      ],
      queued: [queued(2, 10)],
      worktrees: { [ROOT]: [worktree(1)] },
      sessions: [session(1, { programStatus: 'working' })],
    })
    const none = { state: null, sessionId: null, worktree: null, agent: null, queued: null }
    expect(workItems(work)).toMatchObject([
      { stage: 'done', since: 5, ...none },
      { stage: 'canceled', since: 6, ...none },
    ])
  })
})

describe('workSections', () => {
  it('orders the queue by priority, then by when the issues were added', () => {
    const work = source({
      issues: [
        issue(1, { priority: 0 }),
        issue(2, { priority: 3 }),
        issue(3, { priority: 1 }),
        issue(4, { priority: 3 }),
      ],
      queued: [queued(1, 1), queued(4, 2), queued(2, 3), queued(3, 4)],
    })
    const { queued: queue } = workSections(workItems(work))
    expect(queue.map((item) => item.issue.id)).toEqual([3, 4, 2, 1])
  })

  it('puts what calls for the user soonest first, then the oldest issue', () => {
    const work = source({
      issues: [issue(1), issue(2), issue(3), issue(4)],
      worktrees: { [ROOT]: [worktree(1), worktree(2), worktree(3), worktree(4)] },
      sessions: [
        session(1, { programStatus: 'done', unread: true }),
        session(2, { programStatus: 'blocked' }),
        session(3, { programStatus: 'error' }),
        session(4, { programStatus: 'blocked' }),
      ],
    })
    const { needsYou } = workSections(workItems(work))
    expect(needsYou.map((item) => item.issue.id)).toEqual([2, 4, 3, 1])
  })

  it('puts the latest started work first', () => {
    const work = source({
      issues: [issue(1), issue(2)],
      worktrees: { [ROOT]: [worktree(1, { createdAt: 20 }), worktree(2, { createdAt: 10 })] },
      sessions: [
        session(1, { programStatus: 'working' }),
        session(2, { programStatus: 'working' }),
      ],
    })
    const { working } = workSections(workItems(work))
    expect(working.map((item) => item.issue.id)).toEqual([1, 2])
  })

  it('orders what is to do by status, those in progress first, then priority, then newest first', () => {
    const work = source({
      issues: [
        issue(1),
        issue(2, { priority: 2 }),
        issue(3),
        issue(4, { priority: 1 }),
        issue(5, { status: 'in_progress' }),
      ],
    })
    const { todo } = workSections(workItems(work))
    expect(todo.map((item) => item.issue.id)).toEqual([5, 4, 2, 3, 1])
  })

  it('puts all completed issues together, done or canceled, the latest first', () => {
    const issues = Array.from({ length: 9 }, (_, index) =>
      issue(index + 1, { status: index % 2 === 0 ? 'done' : 'canceled', completedAt: index }),
    )
    const { completed } = workSections(workItems(source({ issues })))
    expect(completed.map((item) => item.issue.id)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1])
  })
})

describe('agentsIn', () => {
  const { path } = worktree(1)

  it('tells that they ended without an open session of one there', () => {
    expect(agentsIn([], path)).toEqual({ shown: null, state: 'ended' })
    const elsewhere = [session(2), session(null), session(1, { toolId: 'shell' })]
    expect(agentsIn(elsewhere, path)).toEqual({ shown: null, state: 'ended' })
  })

  it('takes the one that calls for the user soonest, the latest of those that do alike', () => {
    const idle = session(1, { createdAt: 1 })
    const later = session(1, { createdAt: 3 })
    const between = session(1, { createdAt: 2 })
    expect(agentsIn([idle, later, between], path)).toEqual({ shown: later, state: 'idle' })
    const working = session(1, { programStatus: 'working' })
    expect(agentsIn([idle, working, later], path)).toEqual({ shown: working, state: 'working' })
    const asking = session(1, { programStatus: 'blocked' })
    expect(agentsIn([working, asking], path)).toEqual({ shown: asking, state: 'waiting' })
  })
})

describe('agentsStopped', () => {
  it('tells agents that are done, seen or not, or ended', () => {
    const states = [
      'done',
      'idle',
      'ended',
      'waiting',
      'error',
      'ended-unexpectedly',
      'starting',
      'working',
      'running',
      'offline',
    ] as const
    expect(states.filter(agentsStopped)).toEqual(['done', 'idle', 'ended'])
  })
})

/** Issues 1 and 2 under way, each with a worktree, and 3 to 5 queued, 4 the most urgent. */
function autoSource(changes: Partial<AutoStartSource> = {}): AutoStartSource {
  return {
    ...source({
      issues: [
        issue(1, { status: 'in_progress' }),
        issue(2, { status: 'in_progress' }),
        issue(3),
        issue(4, { priority: 1 }),
        issue(5),
      ],
      worktrees: { [ROOT]: [worktree(1), worktree(2)] },
      queued: [queued(3, 30), queued(4, 40), queued(5, 50)],
    }),
    limit: 3,
    failed: new Map(),
    held: null,
    ...changes,
  }
}

/** The id of the issue to start by itself next in `autoSource` with `changes`; `null` for none. */
const next = (changes: Partial<AutoStartSource> = {}) =>
  nextToStart(autoSource(changes))?.issue.id ?? null

/** Issue 4 failed to start as it was queued then. */
const failedFour = (start: FailedStart) => new Map([[4, start]])

describe('nextToStart', () => {
  it("starts the queue's first issue while fewer are under way than the limit", () => {
    expect(next()).toBe(4)
    expect(next({ limit: 5 })).toBe(4)
  })

  it('starts none while off, or once as many are under way as the limit, or more', () => {
    expect(next({ limit: 0 })).toBeNull()
    expect(next({ limit: 2 })).toBeNull()
    expect(next({ limit: 1 })).toBeNull()
  })

  it('counts an issue with a worktree until the worktree is gone, also once it is back to do', () => {
    const issues = autoSource().issues.map((entry) =>
      entry.id === 2 ? issue(2, { status: 'todo' }) : entry,
    )
    expect(next({ issues, limit: 2 })).toBeNull()
    expect(next({ issues, limit: 2, worktrees: { [ROOT]: [worktree(1)] } })).toBe(4)
  })

  it('starts none that is not queued, nor one that lost its project', () => {
    expect(next({ queued: [] })).toBeNull()
    const issues = autoSource().issues.map((entry) =>
      entry.id === 4 ? { ...entry, projectId: null } : entry,
    )
    expect(next({ issues })).toBe(3)
  })

  it('counts neither done nor canceled issues, nor issues of another computer', () => {
    const work = autoSource()
    const issues = [
      ...work.issues.filter((entry) => entry.id > 2),
      issue(1, { status: 'done' }),
      issue(2, { status: 'canceled' }),
      issue(remoteId(1, 9), { status: 'in_progress' }),
    ]
    expect(next({ issues, limit: 1 })).toBe(4)
  })

  it('counts an issue being started, and starts the next one', () => {
    expect(next({ sending: [4] })).toBeNull()
    expect(next({ sending: [4], limit: 4 })).toBe(3)
  })

  it('leaves alone the issue the user is writing in', () => {
    expect(next({ held: 4 })).toBe(3)
  })

  it('tries no issue again that could not be started, while it stays queued so', () => {
    const agentId = queued(4, 40).agent.id
    expect(next({ failed: failedFour({ agentId, queuedAt: 40 }) })).toBe(3)
    // Added again, or queued for another agent.
    expect(next({ failed: failedFour({ agentId, queuedAt: 10 }) })).toBe(4)
    expect(next({ failed: failedFour({ agentId: 'agent-2', queuedAt: 40 }) })).toBe(4)
  })

  it('starts none when every queued issue is left alone', () => {
    const agentId = queued(3, 30).agent.id
    const failed = new Map([
      [3, { agentId, queuedAt: 30 }],
      [5, { agentId, queuedAt: 50 }],
    ])
    expect(next({ failed, held: 4 })).toBeNull()
  })
})
