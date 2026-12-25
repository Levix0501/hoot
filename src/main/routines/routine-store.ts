import type { DatabaseSync } from 'node:sqlite'
import { messages } from '../../shared/i18n/messages'
import {
  normalizeRoutineName,
  type Routine,
  type RoutineChanges,
  type RoutineDraft,
  type RoutineTarget,
} from '../../shared/routines'

interface RoutineRow {
  id: number
  project_id: number | null
  name: string
  prompt: string
  target: RoutineTarget
  agent_id: string | null
  pinned: number
  last_run_at: number | null
  created_at: number
  updated_at: number
}

function routineFromRow(row: RoutineRow): Routine {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    prompt: row.prompt,
    target: row.target,
    agentId: row.agent_id,
    pinned: row.pinned === 1,
    lastRunAt: row.last_run_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const COLUMNS =
  'id, project_id, name, prompt, target, agent_id, pinned, last_run_at, created_at, updated_at'
/** The projects currently in the list. */
const LISTED_PROJECTS = 'SELECT id FROM projects WHERE list_position IS NOT NULL'
/** Limits queries to shown routines: those without a project and those of listed projects. */
const SHOWN = `(project_id IS NULL OR project_id IN (${LISTED_PROJECTS}))`

function savedName(raw: string): string {
  const name = normalizeRoutineName(raw)
  if (name === '') throw new Error(messages().routines.needsName)
  return name
}

function savedPrompt(raw: string): string {
  const prompt = raw.trim()
  if (prompt === '') throw new Error(messages().routines.needsInstructions)
  return prompt
}

/**
 * User-defined repeatable routines stored in SQLite. Only those without a
 * project and those belonging to listed projects are readable or editable;
 * routines of a removed project remain in the database and return when the
 * project is added again.
 */
export class RoutineStore {
  private readonly statements

  constructor(
    db: DatabaseSync,
    /** The clock used for timestamps, in milliseconds since the Unix epoch. */
    private readonly now: () => number = Date.now,
  ) {
    this.statements = {
      list: db.prepare(`SELECT ${COLUMNS} FROM routines WHERE ${SHOWN} ORDER BY id`),
      get: db.prepare(`SELECT ${COLUMNS} FROM routines WHERE id = ? AND ${SHOWN}`),
      listedProject: db.prepare(
        'SELECT id FROM projects WHERE id = ? AND list_position IS NOT NULL',
      ),
      insert: db.prepare(
        `INSERT INTO routines
           (project_id, name, prompt, target, agent_id, pinned, last_run_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      ),
      update: db.prepare(
        `UPDATE routines
         SET project_id = ?, name = ?, prompt = ?, target = ?, agent_id = ?, pinned = ?, updated_at = ?
         WHERE id = ? AND ${SHOWN}`,
      ),
      recordRun: db.prepare(`UPDATE routines SET last_run_at = ? WHERE id = ? AND ${SHOWN}`),
      delete: db.prepare(`DELETE FROM routines WHERE id = ? AND ${SHOWN}`),
    }
  }

  /** All routines without a project and those of listed projects. */
  list(): Routine[] {
    return (this.statements.list.all() as unknown as RoutineRow[]).map(routineFromRow)
  }

  get(id: number): Routine | null {
    const row = this.statements.get.get(id) as RoutineRow | undefined
    return row ? routineFromRow(row) : null
  }

  private hasListedProject(projectId: number): boolean {
    return this.statements.listedProject.get(projectId) !== undefined
  }

  /**
   * Creates a routine in a listed project, or without one (`projectId: null`).
   * Returns `null` when `projectId` does not belong to a listed project.
   * Throws when name or prompt is blank.
   */
  create(draft: RoutineDraft): Routine | null {
    const name = savedName(draft.name)
    const prompt = savedPrompt(draft.prompt)
    if (draft.projectId !== null && !this.hasListedProject(draft.projectId)) return null
    const at = this.now()
    const result = this.statements.insert.run(
      draft.projectId,
      name,
      prompt,
      draft.target,
      draft.agentId,
      draft.pinned ? 1 : 0,
      at,
      at,
    )
    return {
      id: Number(result.lastInsertRowid),
      projectId: draft.projectId,
      name,
      prompt,
      target: draft.target,
      agentId: draft.agentId,
      pinned: draft.pinned,
      lastRunAt: null,
      createdAt: at,
      updatedAt: at,
    }
  }

  /**
   * Updates the specified fields of a routine. Returns `null` when the routine
   * does not exist (or its project is unlisted) or when moving to an unlisted project.
   */
  update(id: number, changes: RoutineChanges): Routine | null {
    const current = this.get(id)
    if (!current) return null
    const projectId = changes.projectId !== undefined ? changes.projectId : current.projectId
    if (projectId !== null && !this.hasListedProject(projectId)) return null
    const name = changes.name !== undefined ? savedName(changes.name) : current.name
    const prompt = changes.prompt !== undefined ? savedPrompt(changes.prompt) : current.prompt
    const target = changes.target ?? current.target
    const agentId = changes.agentId !== undefined ? changes.agentId : current.agentId
    const pinned = changes.pinned ?? current.pinned
    const contentChanged =
      changes.projectId !== undefined ||
      changes.name !== undefined ||
      changes.prompt !== undefined ||
      changes.target !== undefined ||
      changes.agentId !== undefined
    const updatedAt = contentChanged ? this.now() : current.updatedAt
    const result = this.statements.update.run(
      projectId,
      name,
      prompt,
      target,
      agentId,
      pinned ? 1 : 0,
      updatedAt,
      id,
    )
    if (result.changes === 0) return null
    return {
      ...current,
      projectId,
      name,
      prompt,
      target,
      agentId,
      pinned,
      updatedAt,
    }
  }

  /** Duplicates an existing shown routine, unpinned and with no prior run history. */
  duplicate(id: number): Routine | null {
    const source = this.get(id)
    if (!source) return null
    return this.create({
      name: normalizeRoutineName(messages().routines.copyOf(source.name)),
      prompt: source.prompt,
      projectId: source.projectId,
      target: source.target,
      agentId: source.agentId,
      pinned: false,
    })
  }

  /** Records the latest run timestamp of a shown routine and returns the updated record. */
  recordRun(id: number): Routine | null {
    const at = this.now()
    const result = this.statements.recordRun.run(at, id)
    if (result.changes === 0) return null
    return this.get(id)
  }

  /** Permanently deletes a shown routine; returns `false` when not found. */
  delete(id: number): boolean {
    return this.statements.delete.run(id).changes > 0
  }
}
