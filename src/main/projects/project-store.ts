import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Project } from '../../shared/ipc'
import { transaction } from '../database/database'

interface ProjectRow {
  id: number
  root: string
  /** The name the user gave it; `null` when it goes by its folder's. */
  name: string | null
}

function projectFromRow({ id, root, name }: ProjectRow): Project {
  return { id, root, name: name ?? folderName(root) }
}

function folderName(root: string): string {
  return path.basename(root) || root
}

/**
 * The project list, kept in the database. A removed project keeps its row,
 * and so its id and its issues, and the same root added again brings it back
 * at the end of the list.
 */
export class ProjectStore {
  private readonly statements

  constructor(private readonly db: DatabaseSync) {
    this.statements = {
      list: db.prepare(
        'SELECT id, root, name FROM projects WHERE list_position IS NOT NULL ORDER BY list_position',
      ),
      byRoot: db.prepare('SELECT id, root, name, list_position FROM projects WHERE root = ?'),
      nextPosition: db.prepare(
        'SELECT coalesce(max(list_position), 0) + 1 AS position FROM projects',
      ),
      insert: db.prepare('INSERT INTO projects (root, name, list_position) VALUES (?, ?, ?)'),
      setPosition: db.prepare('UPDATE projects SET list_position = ? WHERE id = ?'),
      setName: db.prepare('UPDATE projects SET name = ? WHERE id = ?'),
      unlist: db.prepare(
        'UPDATE projects SET list_position = NULL WHERE root = ? AND list_position IS NOT NULL',
      ),
    }
  }

  /** The projects in the list, in its order. */
  list(): Project[] {
    return (this.statements.list.all() as unknown as ProjectRow[]).map(projectFromRow)
  }

  /** The project in the list with this root. */
  find(root: string): Project | undefined {
    return this.list().find((project) => project.root === root)
  }

  /**
   * Adds a project to the end of the list with the name typed for it, or its
   * folder's when that is blank. One in the list already keeps its place, and
   * its name too unless another was typed.
   */
  add(root: string, typed = ''): { added: boolean; project: Project } {
    return transaction(this.db, () => {
      const trimmed = typed.trim()
      const name = trimmed === '' || trimmed === folderName(root) ? null : trimmed
      const row = this.statements.byRoot.get(root) as
        | (ProjectRow & { list_position: number | null })
        | undefined
      if (row && row.list_position !== null) {
        if (trimmed === '') return { added: false, project: projectFromRow(row) }
        this.statements.setName.run(name, row.id)
        return { added: false, project: projectFromRow({ ...row, name }) }
      }
      const { position } = this.statements.nextPosition.get() as { position: number }
      if (row) {
        this.statements.setPosition.run(position, row.id)
        this.statements.setName.run(name, row.id)
        return { added: true, project: projectFromRow({ ...row, name }) }
      }
      const { lastInsertRowid } = this.statements.insert.run(root, name, position)
      return { added: true, project: projectFromRow({ id: Number(lastInsertRowid), root, name }) }
    })
  }

  /**
   * Puts the projects in the list in the order of `ids`. Those it leaves out
   * follow in the order they had, and an id of none in the list is passed over.
   */
  reorder(ids: readonly number[]): void {
    transaction(this.db, () => {
      const listed = this.list().map((project) => project.id)
      const order = new Set([...ids.filter((id) => listed.includes(id)), ...listed])
      // After every position taken so far: no two projects can share one, not
      // even while they change places.
      let { position } = this.statements.nextPosition.get() as { position: number }
      for (const id of order) this.statements.setPosition.run(position++, id)
    })
  }

  /** Takes a project out of the list; its row and issues stay. */
  remove(root: string): boolean {
    return transaction(this.db, () => this.statements.unlist.run(root).changes > 0)
  }
}
