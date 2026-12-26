import type { DatabaseSync } from 'node:sqlite'
import { messages } from '../../shared/i18n/messages'
import { dueRunTime, nextRunTime, normalizeSchedule, scheduleProblem } from '../../shared/schedule'
import {
  KEPT_RUNS,
  normalizeScheduledTaskName,
  type ScheduledRun,
  type ScheduledTask,
  type ScheduledTaskChanges,
  type ScheduledTaskDraft,
  type ScheduledTaskTarget,
} from '../../shared/scheduled-tasks'
import { transaction } from '../database/database'

interface TaskRow {
  id: number
  project_id: number | null
  name: string
  prompt: string
  target: ScheduledTaskTarget
  agent_id: string | null
  schedule: string | null
  paused: number
  followed_until: number
  pinned: number
  last_run_at: number | null
  created_at: number
  updated_at: number
}

interface RunRow {
  id: number
  task_id: number
  at: number
  outcome: ScheduledRun['outcome']
  session_id: string | null
  message: string | null
}

function runFromRow(row: RunRow): ScheduledRun {
  return {
    id: row.id,
    at: row.at,
    outcome: row.outcome,
    sessionId: row.session_id,
    message: row.message,
  }
}

const TASK_COLUMNS =
  'id, project_id, name, prompt, target, agent_id, schedule, paused, followed_until, pinned, last_run_at, created_at, updated_at'
const RUN_COLUMNS = 'id, task_id, at, outcome, session_id, message'
/** The projects currently in the list. */
const LISTED_PROJECTS = 'SELECT id FROM projects WHERE list_position IS NOT NULL'
/** Limits queries to shown tasks: those without a project and those of listed projects. */
const SHOWN = `(project_id IS NULL OR project_id IN (${LISTED_PROJECTS}))`

function savedName(raw: string): string {
  const name = normalizeScheduledTaskName(raw)
  if (name === '') throw new Error(messages().scheduled.needsName)
  return name
}

function savedPrompt(raw: string): string {
  const prompt = raw.trim()
  if (prompt === '') throw new Error(messages().scheduled.needsInstructions)
  return prompt
}

function savedSchedule(raw: string | null): string | null {
  if (raw === null) return null
  if (scheduleProblem(raw) !== null) throw new Error(messages().scheduled.invalidSchedule)
  return normalizeSchedule(raw)
}

/**
 * The scheduled tasks, with their latest runs, stored in SQLite. Only those
 * without a project and those belonging to listed projects are readable or
 * editable, and run; the tasks of a removed project remain in the database
 * and return when the project is added again.
 */
export class ScheduledTaskStore {
  private readonly statements

  constructor(
    private readonly db: DatabaseSync,
    /** The clock used for timestamps, in milliseconds since the Unix epoch. */
    private readonly now: () => number = Date.now,
  ) {
    this.statements = {
      list: db.prepare(`SELECT ${TASK_COLUMNS} FROM scheduled_tasks WHERE ${SHOWN} ORDER BY id`),
      get: db.prepare(`SELECT ${TASK_COLUMNS} FROM scheduled_tasks WHERE id = ? AND ${SHOWN}`),
      listedProject: db.prepare(
        'SELECT id FROM projects WHERE id = ? AND list_position IS NOT NULL',
      ),
      insert: db.prepare(
        `INSERT INTO scheduled_tasks
           (project_id, name, prompt, target, agent_id, schedule, paused, followed_until, pinned,
            last_run_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      ),
      update: db.prepare(
        `UPDATE scheduled_tasks
         SET project_id = ?, name = ?, prompt = ?, target = ?, agent_id = ?, schedule = ?,
             paused = ?, followed_until = COALESCE(?, followed_until), pinned = ?, updated_at = ?
         WHERE id = ? AND ${SHOWN}`,
      ),
      delete: db.prepare(`DELETE FROM scheduled_tasks WHERE id = ? AND ${SHOWN}`),
      follow: db.prepare('UPDATE scheduled_tasks SET followed_until = ? WHERE id = ?'),
      followedAhead: db.prepare(
        'UPDATE scheduled_tasks SET followed_until = ? WHERE followed_until > ?',
      ),
      ran: db.prepare('UPDATE scheduled_tasks SET last_run_at = ? WHERE id = ?'),
      runs: db.prepare(`SELECT ${RUN_COLUMNS} FROM scheduled_runs ORDER BY id DESC`),
      runsOf: db.prepare(
        `SELECT ${RUN_COLUMNS} FROM scheduled_runs WHERE task_id = ? ORDER BY id DESC`,
      ),
      insertRun: db.prepare(
        'INSERT INTO scheduled_runs (task_id, at, outcome, session_id, message) VALUES (?, ?, ?, ?, ?)',
      ),
      moveRun: db.prepare('UPDATE scheduled_runs SET at = ? WHERE id = ?'),
      settleRun: db.prepare(
        'UPDATE scheduled_runs SET settled = 1 WHERE session_id = ? AND settled = 0',
      ),
      unsettledRuns: db.prepare(
        `SELECT session_id FROM scheduled_runs
         WHERE task_id = ? AND session_id IS NOT NULL AND settled = 0 ORDER BY id`,
      ),
      dropRuns: db.prepare(
        `DELETE FROM scheduled_runs
         WHERE task_id = ? AND id NOT IN (
           SELECT id FROM scheduled_runs WHERE task_id = ? ORDER BY id DESC LIMIT ${KEPT_RUNS}
         )`,
      ),
    }
  }

  private taskFromRow(row: TaskRow, runs: ScheduledRun[]): ScheduledTask {
    const paused = row.paused === 1
    return {
      id: row.id,
      projectId: row.project_id,
      name: row.name,
      prompt: row.prompt,
      target: row.target,
      agentId: row.agent_id,
      schedule: row.schedule,
      paused,
      nextRunAt: row.schedule === null || paused ? null : nextRunTime(row.schedule, this.now()),
      pinned: row.pinned === 1,
      runs,
      lastRunAt: row.last_run_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  /** All tasks without a project and those of listed projects. */
  list(): ScheduledTask[] {
    const runs = Map.groupBy(
      this.statements.runs.all() as unknown as RunRow[],
      (run) => run.task_id,
    )
    return (this.statements.list.all() as unknown as TaskRow[]).map((row) =>
      this.taskFromRow(row, (runs.get(row.id) ?? []).map(runFromRow)),
    )
  }

  get(id: number): ScheduledTask | null {
    const row = this.statements.get.get(id) as TaskRow | undefined
    if (row === undefined) return null
    const runs = this.statements.runsOf.all(id) as unknown as RunRow[]
    return this.taskFromRow(row, runs.map(runFromRow))
  }

  private hasListedProject(projectId: number): boolean {
    return this.statements.listedProject.get(projectId) !== undefined
  }

  /**
   * Creates a task in a listed project, or without one (`projectId: null`),
   * which runs on its schedule from now on unless it is `paused`. Returns
   * `null` when `projectId` does not belong to a listed project. Throws when
   * the name or the prompt is blank, or the schedule is none.
   */
  create(draft: ScheduledTaskDraft, paused = false): ScheduledTask | null {
    const name = savedName(draft.name)
    const prompt = savedPrompt(draft.prompt)
    const schedule = savedSchedule(draft.schedule)
    if (draft.projectId !== null && !this.hasListedProject(draft.projectId)) return null
    const at = this.now()
    const { lastInsertRowid } = this.statements.insert.run(
      draft.projectId,
      name,
      prompt,
      draft.target,
      draft.agentId,
      schedule,
      paused && schedule !== null ? 1 : 0,
      at,
      draft.pinned === true ? 1 : 0,
      at,
      at,
    )
    return this.get(Number(lastInsertRowid))
  }

  /**
   * Updates the specified fields of a task. Given another schedule, or no
   * longer paused, it runs from now on, whatever it missed before. Returns
   * `null` when the task does not exist (or its project is unlisted) or when
   * moving to an unlisted project.
   */
  update(id: number, changes: ScheduledTaskChanges): ScheduledTask | null {
    const current = this.get(id)
    if (!current) return null
    const projectId = changes.projectId !== undefined ? changes.projectId : current.projectId
    if (projectId !== null && !this.hasListedProject(projectId)) return null
    const name = changes.name !== undefined ? savedName(changes.name) : current.name
    const prompt = changes.prompt !== undefined ? savedPrompt(changes.prompt) : current.prompt
    const target = changes.target ?? current.target
    const agentId = changes.agentId !== undefined ? changes.agentId : current.agentId
    const schedule =
      changes.schedule !== undefined ? savedSchedule(changes.schedule) : current.schedule
    // One that only runs by hand has nothing to pause.
    const paused = schedule !== null && (changes.paused ?? current.paused)
    const pinned = changes.pinned ?? current.pinned
    const contentChanged =
      changes.projectId !== undefined ||
      changes.name !== undefined ||
      changes.prompt !== undefined ||
      changes.target !== undefined ||
      changes.agentId !== undefined ||
      changes.schedule !== undefined
    const at = this.now()
    const startsAnew = schedule !== current.schedule || (current.paused && !paused)
    this.statements.update.run(
      projectId,
      name,
      prompt,
      target,
      agentId,
      schedule,
      paused ? 1 : 0,
      startsAnew ? at : null,
      pinned ? 1 : 0,
      contentChanged ? at : current.updatedAt,
      id,
    )
    return this.get(id)
  }

  /**
   * Duplicates an existing shown task, unpinned and with no prior run
   * history. One with a schedule is paused, so that the two do not both run.
   */
  duplicate(id: number): ScheduledTask | null {
    const source = this.get(id)
    if (!source) return null
    const { prompt, projectId, target, agentId, schedule } = source
    const name = normalizeScheduledTaskName(messages().scheduled.copyOf(source.name))
    return this.create({ name, prompt, projectId, target, agentId, schedule }, true)
  }

  /** The tasks whose schedule had them run since it was last followed (see `follow`), oldest first. */
  due(): ScheduledTask[] {
    const now = this.now()
    // The clock was set back since: it is followed from now on.
    this.statements.followedAhead.run(now, now)
    return (this.statements.list.all() as unknown as TaskRow[]).flatMap((row) => {
      const { id, schedule, paused, followed_until: followed } = row
      if (schedule === null || paused === 1) return []
      return dueRunTime(schedule, followed, now) === null ? [] : (this.get(id) ?? [])
    })
  }

  /** A task's schedule is followed up to now: whatever it was due until then is over. */
  follow(id: number): void {
    this.statements.follow.run(this.now(), id)
  }

  /**
   * Records how a run of a shown task went, now, and returns the updated
   * task. One that did not start for the same reason as the one before
   * takes its place, so that the runs before those stay.
   */
  recordRun(id: number, run: Omit<ScheduledRun, 'id' | 'at'>): ScheduledTask | null {
    const { outcome, sessionId, message } = run
    return transaction(this.db, () => {
      const task = this.get(id)
      if (!task) return null
      const at = this.now()
      const [last] = task.runs
      if (outcome !== 'started' && last?.outcome === outcome && last.message === message) {
        this.statements.moveRun.run(at, last.id)
      } else {
        this.statements.insertRun.run(id, at, outcome, sessionId, message)
        this.statements.dropRuns.run(id, id)
      }
      if (outcome === 'started') this.statements.ran.run(at, id)
      return this.get(id)
    })
  }

  /** The saved sessions of a task's runs that are not settled (see `settleRun`), by their ids, oldest first. */
  unsettledRuns(id: number): string[] {
    const rows = this.statements.unsettledRuns.all(id) as unknown as { session_id: string }[]
    return rows.map((row) => row.session_id)
  }

  /**
   * The saved session of a run, by its id, is left as it is from now on: a
   * window showed it, or it has been put away. Any other session's id does
   * nothing.
   */
  settleRun(sessionId: string): void {
    this.statements.settleRun.run(sessionId)
  }

  /** Permanently deletes a shown task and its runs; returns `false` when not found. */
  delete(id: number): boolean {
    return this.statements.delete.run(id).changes > 0
  }
}
