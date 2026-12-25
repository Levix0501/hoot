import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Project } from '../../shared/ipc'
import type { ProjectIcon } from '../../shared/project-icons'
import { transaction } from '../database/database'
import { projectIcon } from './project-icon'

interface ProjectRow {
  id: number
  root: string
  /** The name the user gave it; `null` when it goes by its folder's. */
  name: string | null
  /** The icon the user picked for it, as JSON; `null` for none. */
  icon: string | null
}

/** The icon a row holds; `null` for none, or one this Hoot cannot read. */
function iconOf(json: string | null): ProjectIcon | null {
  if (json === null) return null
  try {
    return projectIcon.parse(JSON.parse(json))
  } catch {
    return null
  }
}

function projectFromRow({ id, root, name, icon }: ProjectRow): Project {
  return { id, root, name: name ?? folderName(root), icon: iconOf(icon) }
}

function folderName(root: string): string {
  return path.basename(root) || root
}

/** The name and the icon a project's row holds, of those it is given. */
function rowOf(root: string, typed: string, icon: ProjectIcon | null) {
  const name = typed.trim()
  return {
    name: name === '' || name === folderName(root) ? null : name,
    icon: icon && JSON.stringify(icon),
  }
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
        'SELECT id, root, name, icon FROM projects WHERE list_position IS NOT NULL ORDER BY list_position',
      ),
      byRoot: db.prepare('SELECT id, root, name, icon, list_position FROM projects WHERE root = ?'),
      nextPosition: db.prepare(
        'SELECT coalesce(max(list_position), 0) + 1 AS position FROM projects',
      ),
      insert: db.prepare(
        'INSERT INTO projects (root, name, icon, list_position) VALUES (?, ?, ?, ?)',
      ),
      setPosition: db.prepare('UPDATE projects SET list_position = ? WHERE id = ?'),
      edit: db.prepare('UPDATE projects SET name = ?, icon = ? WHERE id = ?'),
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
   * folder's when that is blank, and the icon picked for it, if any. One in
   * the list already keeps its place, and its name and icon too unless
   * others were given.
   */
  add(
    root: string,
    typed = '',
    picked: ProjectIcon | null = null,
  ): { added: boolean; project: Project } {
    return transaction(this.db, () => {
      const given = rowOf(root, typed, picked)
      const row = this.statements.byRoot.get(root) as
        | (ProjectRow & { list_position: number | null })
        | undefined
      if (row && row.list_position !== null) {
        const name = typed.trim() === '' ? row.name : given.name
        const icon = given.icon ?? row.icon
        this.statements.edit.run(name, icon, row.id)
        return { added: false, project: projectFromRow({ ...row, name, icon }) }
      }
      const { position } = this.statements.nextPosition.get() as { position: number }
      if (row) {
        this.statements.setPosition.run(position, row.id)
        this.statements.edit.run(given.name, given.icon, row.id)
        return { added: true, project: projectFromRow({ ...row, ...given }) }
      }
      const { lastInsertRowid } = this.statements.insert.run(root, given.name, given.icon, position)
      return {
        added: true,
        project: projectFromRow({ id: Number(lastInsertRowid), root, ...given }),
      }
    })
  }

  /** Gives a project in the list the name typed for it, or its folder's when that is blank, and an icon. */
  edit(root: string, typed: string, icon: ProjectIcon | null): void {
    const project = this.find(root)
    if (project === undefined) return
    const given = rowOf(root, typed, icon)
    this.statements.edit.run(given.name, given.icon, project.id)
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
