import { create } from 'zustand'
import { AUTO_START_OFF, autoStartLimitOf } from '../../shared/auto-start'
import { messages } from '../../shared/i18n/messages'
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
  /** Whether the window has had the queue from Hoot since it opened; until then it shows none. */
  listed: boolean
  /**
   * How many issues the queue starts by itself to have under way at once, as
   * the user set it; 0 for none (see `startAutoStart`).
   */
  autoStart: number
  /** Adds an issue to the queue for an agent, or moves it to the queue's end for another. */
  enqueue(issueId: number, agent: QueuedAgent): void
  /** Takes an issue out of the queue, without deleting it. */
  dequeue(issueId: number): void
  /** Queues an issue for another agent, in the same place. */
  setAgent(issueId: number, agent: QueuedAgent): void
  /** Sets how many issues the queue starts by itself to have under way at once, 0 for none. */
  setAutoStart(limit: number): void
}

/** Shows the queue as Hoot has it, after a change it refused. */
function reload(message: string): void {
  toast.error(messages().tasks.couldNotChangeQueue, { description: message })
  void api.listQueue().then(
    (queued) => useWorkQueue.setState({ queued }),
    (error: unknown) => console.error('Could not list the queue:', error),
  )
}

/** Whether the user picked how many issues start by themselves since the window opened, which is newer than what Hoot kept. */
let autoStartPicked = false

export const useWorkQueue = create<WorkQueueState>()((set, get) => ({
  queued: [],
  listed: false,
  autoStart: AUTO_START_OFF,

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

  setAutoStart(limit) {
    autoStartPicked = true
    const kept = autoStartLimitOf(limit)
    if (kept === get().autoStart) return
    set({ autoStart: kept })
    api.setAutoStartLimit(kept)
  },
}))

/**
 * Shows the queue as Hoot has it, and each change, wherever it came from:
 * this window, a phone, or an agent started on an issue in it, and how many
 * issues it starts by itself as the user left it. What the window kept of
 * the queue before Hoot kept it goes to Hoot first, once.
 */
export async function startWorkQueue(): Promise<void> {
  api.onQueueChanged((queued) => useWorkQueue.setState({ queued, listed: true }))
  void api.getWindowState().then(
    ({ autoStartLimit }) => {
      if (!autoStartPicked) useWorkQueue.setState({ autoStart: autoStartLimitOf(autoStartLimit) })
    },
    (error: unknown) => console.error('Could not read how many tasks start by themselves:', error),
  )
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
    useWorkQueue.setState({ queued: await api.listQueue(), listed: true })
  } catch (error) {
    console.error('Could not list the queue:', error)
  }
}
