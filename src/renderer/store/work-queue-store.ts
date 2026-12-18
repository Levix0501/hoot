import { create } from 'zustand'
import type { CodingToolId } from '../../shared/tools'

/**
 * The Tasks page's queue: the issues added to it, each waiting for the
 * agent it was added for, until the user starts that agent on it. It is
 * kept for the next time Hoot opens.
 */

/** The agent an issue is queued for, as it was named when picked. */
export interface QueuedAgent {
  id: string
  name: string
  harness: CodingToolId
  providerId: string
}

/** An issue in the queue. */
export interface QueuedIssue {
  issueId: number
  agent: QueuedAgent
  /** When it was added, in milliseconds since the Unix epoch, which orders issues of one priority. */
  queuedAt: number
}

/** The key the queue was first kept under, from when the page was called All work. */
const KEPT_KEY = 'hoot.all-work.queue'

const isQueuedAgent = (value: unknown): value is QueuedAgent => {
  if (typeof value !== 'object' || value === null) return false
  const agent = value as Record<string, unknown>
  return (
    typeof agent.id === 'string' &&
    typeof agent.name === 'string' &&
    typeof agent.harness === 'string' &&
    typeof agent.providerId === 'string'
  )
}

const isQueuedIssue = (value: unknown): value is QueuedIssue => {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  return (
    Number.isSafeInteger(entry.issueId) &&
    typeof entry.queuedAt === 'number' &&
    isQueuedAgent(entry.agent)
  )
}

function readKept(): QueuedIssue[] {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT_KEY) ?? '[]') as unknown
    return Array.isArray(kept) ? kept.filter(isQueuedIssue) : []
  } catch {
    // Nothing usable was kept.
    return []
  }
}

function keep(queued: readonly QueuedIssue[]): void {
  try {
    localStorage.setItem(KEPT_KEY, JSON.stringify(queued))
  } catch {
    // The issues stay in the issue list either way.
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

export const useWorkQueue = create<WorkQueueState>()((set, get) => ({
  queued: readKept(),

  enqueue(issueId, agent) {
    set({
      queued: [
        ...get().queued.filter((entry) => entry.issueId !== issueId),
        { issueId, agent, queuedAt: Date.now() },
      ],
    })
  },

  dequeue(issueId) {
    const { queued } = get()
    if (queued.some((entry) => entry.issueId === issueId)) {
      set({ queued: queued.filter((entry) => entry.issueId !== issueId) })
    }
  },

  setAgent(issueId, agent) {
    set({
      queued: get().queued.map((entry) =>
        entry.issueId === issueId ? { ...entry, agent } : entry,
      ),
    })
  },
}))

useWorkQueue.subscribe((state, previous) => {
  if (state.queued !== previous.queued) keep(state.queued)
})
