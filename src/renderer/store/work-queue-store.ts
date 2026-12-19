import { create } from 'zustand'
import type { QueuedAgent, QueuedIssue } from '../../shared/work-queue'
import { api } from '../lib/api'
import { toast } from '../lib/toast'

export type { QueuedAgent, QueuedIssue } from '../../shared/work-queue'

/**
 * The Tasks page's queue: the issues added to it, each waiting for the
 * agent it was added for, until that agent is started on it. Hoot keeps it
 * (see `WorkQueue`), for this window and for the phones paired with this
 * computer; the window shows each change at once, and then the queue as
 * Hoot tells it.
 */

/** The key the window kept the queue under before Hoot kept it, from when the page was called All work. */
const KEPT_KEY = 'hoot.all-work.queue'

/** What the window kept of the queue before Hoot kept it; `null` for nothing. */
function readKept(): unknown[] | null {
  try {
    const kept = localStorage.getItem(KEPT_KEY)
    if (kept === null) return null
    const parsed = JSON.parse(kept) as unknown
    return Array.isArray(parsed) ? parsed : []
  } catch {
    // Nothing usable was kept.
    return []
  }
}

function forgetKept(): void {
  try {
    localStorage.removeItem(KEPT_KEY)
  } catch {
    // It is read once more next time, and taken in as it was.
  }
}

export interface WorkQueueState {
  queued: QueuedIssue[]
  /** Adds an issue to the queue for an agent, or moves it to the queue's end for another. */
  enqueue(issueId: number, agent: QueuedAgent): void
  /** Takes an issue out of the queue; it stays in the issue list. */
  dequeue(issueId: number): void
  /** Queues an issue for another agent, in the same place. */
  setAgent(issueId: number, agent: QueuedAgent): void
}

/** Shows the queue as Hoot has it, after a change it refused. */
function reload(message: string): void {
  toast.error('Could not change the queue.', { description: message })
  void api.listQueue().then(
    (queued) => useWorkQueue.setState({ queued }),
    (error: unknown) => console.error('Could not list the queue:', error),
  )
}

export const useWorkQueue = create<WorkQueueState>()((set, get) => ({
  queued: [],

  enqueue(issueId, agent) {
    set({
      queued: [
        ...get().queued.filter((entry) => entry.issueId !== issueId),
        { issueId, agent, queuedAt: Date.now() },
      ],
    })
    void api.enqueueIssue(issueId, agent.id).then(
      (result) => {
        if (!result.ok) reload(result.message)
      },
      (error: unknown) => reload(String(error)),
    )
  },

  dequeue(issueId) {
    const { queued } = get()
    if (!queued.some((entry) => entry.issueId === issueId)) return
    set({ queued: queued.filter((entry) => entry.issueId !== issueId) })
    void api.dequeueIssue(issueId).catch((error: unknown) => reload(String(error)))
  },

  setAgent(issueId, agent) {
    set({
      queued: get().queued.map((entry) =>
        entry.issueId === issueId ? { ...entry, agent } : entry,
      ),
    })
    void api.setQueuedAgent(issueId, agent.id).then(
      (result) => {
        if (!result.ok) reload(result.message)
      },
      (error: unknown) => reload(String(error)),
    )
  },
}))

/**
 * Shows the queue as Hoot has it, and each change, wherever it came from:
 * this window, a phone, or an agent started on an issue in it. What the
 * window kept of it before Hoot kept it goes to Hoot first, once.
 */
export async function startWorkQueue(): Promise<void> {
  api.onQueueChanged((queued) => useWorkQueue.setState({ queued }))
  const kept = readKept()
  if (kept !== null) {
    try {
      await api.takeKeptQueue(kept as QueuedIssue[])
      forgetKept()
    } catch (error) {
      console.error('Could not take in the queue the window kept:', error)
    }
  }
  try {
    useWorkQueue.setState({ queued: await api.listQueue() })
  } catch (error) {
    console.error('Could not list the queue:', error)
  }
}
