import { describe, expect, it } from 'vitest'
import type { Issue } from '../../src/shared/issues'
import type { RemoteProject } from '../src/remote/host'
import { NO_SIGNALS } from '../src/state/session-watch'
import { emptyView, type ComputerView } from '../src/state/store'
import { taskItems } from '../src/state/tasks'

const shop: RemoteProject = { id: 1, root: '/work/shop', name: 'Shop' }
const blog: RemoteProject = { id: 2, root: '/work/blog', name: 'Blog' }

function issue(id: number, project: RemoteProject): Issue {
  return {
    id,
    projectId: project.id,
    title: `Issue ${id}`,
    description: '',
    status: 'todo',
    priority: 0,
    createdAt: id,
    completedAt: null,
    branch: null,
  }
}

/** A computer with a task in the queue, and one whose agent works on it in another project. */
const view: ComputerView = {
  ...emptyView('Studio'),
  link: 'connected',
  projects: [shop, blog],
  issues: [issue(1, shop), issue(2, blog)],
  queued: [
    {
      issueId: 1,
      agent: { id: 'agent-1', name: 'Codex', harness: 'codex', providerId: 'openai' },
      queuedAt: 10,
    },
  ],
  worktrees: {
    [blog.root]: [
      {
        path: '/worktrees/blog/issue-2',
        branch: 'issue-2',
        displayName: 'issue-2',
        name: null,
        issueId: 2,
        createdAt: 20,
        missing: false,
      },
    ],
  },
  sessions: {
    'session-1': {
      info: {
        id: 'session-1',
        projectRoot: blog.root,
        worktreePath: '/worktrees/blog/issue-2',
        savedSessionId: 'saved-1',
        toolId: 'claude',
        providerId: 'anthropic',
        issueId: 2,
        status: 'running',
        exit: null,
        program: null,
      },
      known: true,
      customName: null,
      createdAt: 30,
      signals: { ...NO_SIGNALS, programStatus: 'working' },
    },
  },
}

describe('taskItems', () => {
  it("has each task with its project, its agent and its agent's light", () => {
    expect(taskItems(view)).toMatchObject([
      {
        issue: { id: 1 },
        project: { name: 'Shop' },
        stage: 'queued',
        agent: { toolId: 'codex' },
        state: null,
        sessionId: null,
      },
      {
        issue: { id: 2 },
        project: { name: 'Blog' },
        stage: 'working',
        agent: { toolId: 'claude' },
        state: 'working',
        sessionId: 'session-1',
      },
    ])
  })

  it('has them still while the computer is offline, whose lights say so', () => {
    expect(taskItems({ ...view, link: 'offline' })).toMatchObject([
      { project: { name: 'Shop' }, stage: 'queued', state: null },
      { project: { name: 'Blog' }, stage: 'needs-you', state: 'offline' },
    ])
  })
})
