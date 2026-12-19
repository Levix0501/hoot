import type { CodingToolId } from './tools'

/**
 * The Tasks page's queue: the issues added to it, each waiting for the
 * agent it was added for, until that agent is started on it. Hoot keeps it
 * with its issues, for its own window and for the phones paired with it.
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

/** Whether the queue changed as asked, or why not. */
export type QueueResult = { ok: true } | { ok: false; message: string }
