import { agentsChecking } from '../../shared/chats'
import { useAppStore, type AppState } from './app-store'
import { useTasksView } from './tasks-view-store'
import { nextToStart, type FailedStart } from './work-items'
import { useWorkQueue, type WorkQueueState } from './work-queue-store'

/**
 * Starting the Tasks page's queue by itself, as the user set it (see
 * shared/auto-start.ts): whenever fewer of this computer's issues are under
 * way than the limit, the queue's first issue is started, as its start button
 * would, one after another.
 *
 * An issue is under way from its start until it is completed or its
 * worktree is gone: while its agent works, waits on the user, failed or is
 * done, and once its session closed or its work is merged too, whoever
 * started it. So an agent that fails, at once or later, holds its place
 * until the user sees to it, and at most as many issues as the limit can go
 * wrong before nothing more starts; and the next issue starts from the work
 * merged by then.
 */

/**
 * Whether the window knows all that tells how many issues are under way and
 * how to start one: the issues and the worktrees as listed, the queue, and
 * the agents.
 */
function ready(app: AppState, queue: WorkQueueState): boolean {
  return (
    app.issuesListed &&
    app.worktreesListed &&
    queue.listed &&
    !agentsChecking(app.tools, app.providers)
  )
}

/** What of the window's state `nextToStart` and `ready` go by. */
const WATCHED: readonly (keyof AppState)[] = [
  'issues',
  'issuesListed',
  'projects',
  'worktrees',
  'worktreesListed',
  'sendingIssues',
  'tools',
  'providers',
]

let started = false

/**
 * Starts the queue's issues by themselves from now on, as the user set it
 * (see `nextToStart`), once the window knows what it needs to (see
 * `ready`): one at a time, the next once the last is started or could not
 * be, which the window says as it does for the start button. Called once,
 * as the window opens.
 */
export function startAutoStart(): void {
  if (started) return
  started = true
  const failed = new Map<number, FailedStart>()
  // Whether an issue is being started by itself, and whether a look for the next one is due.
  let starting = false
  let looking = false

  const startNext = async () => {
    const app = useAppStore.getState()
    const queue = useWorkQueue.getState()
    if (!ready(app, queue)) return
    // Those no longer in the queue are tried again if added again.
    for (const id of failed.keys()) {
      if (!queue.queued.some((entry) => entry.issueId === id)) failed.delete(id)
    }
    const next = nextToStart({
      issues: app.issues,
      projects: app.projects,
      worktrees: app.worktrees,
      queued: queue.queued,
      sending: app.sendingIssues,
      limit: queue.autoStart,
      failed,
      held: useTasksView.getState().writtenIn,
    })
    if (next === null || next.queued === null) return
    const { agent, queuedAt } = next.queued
    starting = true
    try {
      const sent = await app.sendIssueToAgent(next.issue.id, agent.id, { show: false, auto: true })
      if (!sent) failed.set(next.issue.id, { agentId: agent.id, queuedAt })
    } catch (error) {
      console.error('Could not start an issue of the queue:', error)
      failed.set(next.issue.id, { agentId: agent.id, queuedAt })
    } finally {
      starting = false
      look()
    }
  }

  /** Looks for an issue to start once what changed now has settled, unless one is being started. */
  const look = () => {
    if (looking) return
    looking = true
    setTimeout(() => {
      looking = false
      if (!starting) void startNext()
    })
  }

  useAppStore.subscribe((state, previous) => {
    if (WATCHED.some((key) => state[key] !== previous[key])) look()
  })
  useWorkQueue.subscribe((state, previous) => {
    if (
      state.queued !== previous.queued ||
      state.listed !== previous.listed ||
      state.autoStart !== previous.autoStart
    ) {
      look()
    }
  })
  useTasksView.subscribe((state, previous) => {
    if (state.writtenIn !== previous.writtenIn) look()
  })
  look()
}
