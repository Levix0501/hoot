import { EventEmitter } from 'node:events'
import type { DatabaseSync } from 'node:sqlite'
import { CODING_TOOL_IDS, type CodingToolId } from '../../shared/tools'
import type { QueuedAgent, QueuedIssue } from '../../shared/work-queue'
import { observeTransactions, transaction } from '../database/database'
import type { IssueStore } from './issue-store'

interface QueueRow {
  issue_id: number
  agent_id: string
  agent_name: string
  harness: string
  provider_id: string
  queued_at: number
}

const isHarness = (value: string): value is CodingToolId =>
  (CODING_TOOL_IDS as readonly string[]).includes(value)

function queuedFromRow(row: QueueRow): QueuedIssue | null {
  if (!isHarness(row.harness)) return null
  return {
    issueId: row.issue_id,
    agent: {
      id: row.agent_id,
      name: row.agent_name,
      harness: row.harness,
      providerId: row.provider_id,
    },
    queuedAt: row.queued_at,
  }
}

/**
 * The Tasks page's queue (see `QueuedIssue`), kept in the database with
 * the issues: this computer's window and the phones paired with it add
 * issues to it, and an issue leaves it as its agent starts on it, or as it
 * is deleted. It says when it changed, once that is saved, whoever changed
 * it.
 */
export class WorkQueue extends EventEmitter<{ changed: [queued: QueuedIssue[]] }> {
  private readonly statements
  /** The queue as it was said last, to tell a change. */
  private said: string

  constructor(
    private readonly db: DatabaseSync,
    private readonly issues: Pick<IssueStore, 'get'>,
    /** The time to record, in milliseconds since the Unix epoch. */
    private readonly now: () => number = Date.now,
  ) {
    super()
    this.statements = {
      list: db.prepare(
        `SELECT issue_id, agent_id, agent_name, harness, provider_id, queued_at
         FROM work_queue ORDER BY queued_at, issue_id`,
      ),
      has: db.prepare('SELECT 1 FROM work_queue WHERE issue_id = ?'),
      insert: db.prepare(
        `INSERT INTO work_queue
           (issue_id, agent_id, agent_name, harness, provider_id, queued_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ),
      delete: db.prepare('DELETE FROM work_queue WHERE issue_id = ?'),
      setAgent: db.prepare(
        `UPDATE work_queue SET agent_id = ?, agent_name = ?, harness = ?, provider_id = ?
         WHERE issue_id = ?`,
      ),
    }
    this.said = JSON.stringify(this.list())
    // Said once a change is saved: one of the queue's own, or an issue in it
    // deleted, which takes it out of the queue with it.
    observeTransactions(db, {
      begin: () => {},
      beforeCommit: () => {},
      end: (committed) => {
        if (!committed) return
        const queued = this.list()
        const text = JSON.stringify(queued)
        if (text === this.said) return
        this.said = text
        this.emit('changed', queued)
      },
    })
  }

  /** The issues in the queue, in the order they were added. */
  list(): QueuedIssue[] {
    return (this.statements.list.all() as unknown as QueueRow[]).flatMap((row) => {
      const queued = queuedFromRow(row)
      return queued === null ? [] : [queued]
    })
  }

  /** Whether an issue is in the queue. */
  has(issueId: number): boolean {
    return this.statements.has.get(issueId) !== undefined
  }

  /**
   * Adds an issue to the queue for an agent, at its end, also when it was in
   * it already, for another agent or the same. `false` when there is no such
   * issue to be seen.
   */
  enqueue(issueId: number, agent: QueuedAgent): boolean {
    return transaction(this.db, () => {
      if (this.issues.get(issueId) === null) return false
      this.statements.delete.run(issueId)
      this.insert(issueId, agent, this.now())
      return true
    })
  }

  /** Takes an issue out of the queue; it stays an issue. */
  dequeue(issueId: number): void {
    transaction(this.db, () => {
      this.statements.delete.run(issueId)
    })
  }

  /** Queues an issue for another agent, in the same place. `false` when it is not in the queue. */
  setAgent(issueId: number, agent: QueuedAgent): boolean {
    return transaction(this.db, () => {
      const { changes } = this.statements.setAgent.run(
        agent.id,
        agent.name,
        agent.harness,
        agent.providerId,
        issueId,
      )
      return Number(changes) > 0
    })
  }

  /**
   * Takes in what a window kept of the queue before Hoot kept it: each issue
   * that is still there and not in the queue yet, in its place.
   */
  takeKept(kept: readonly QueuedIssue[]): void {
    transaction(this.db, () => {
      for (const entry of kept) {
        if (this.issues.get(entry.issueId) === null) continue
        if (this.has(entry.issueId)) continue
        this.insert(entry.issueId, entry.agent, entry.queuedAt)
      }
    })
  }

  private insert(issueId: number, agent: QueuedAgent, queuedAt: number): void {
    this.statements.insert.run(
      issueId,
      agent.id,
      agent.name,
      agent.harness,
      agent.providerId,
      queuedAt,
    )
  }
}
