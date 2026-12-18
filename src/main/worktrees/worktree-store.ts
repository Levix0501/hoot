import type { DatabaseSync } from 'node:sqlite'

/**
 * A worktree Hoot made while asking for its name, as its row shows it, or
 * made for an issue.
 */
export interface RecordedWorktree {
  /** Its root directory, as Git records it. */
  path: string
  /** The name the New Worktree dialog gave it; `null` for one made for an issue. */
  name: string | null
  /** The issue it was made for; `null` for one made with the dialog. */
  issueId: number | null
  /** Milliseconds since the Unix epoch, when Hoot made it. */
  createdAt: number
}

interface WorktreeRow {
  path: string
  name: string | null
  issue_id: number | null
  created_at: number
}

/**
 * The worktrees Hoot made with the New Worktree dialog, and those it made
 * for issues, kept in the database by root: their names or their issues,
 * and when Hoot made them. Worktrees made any other way have no row here,
 * and show without a name.
 */
export class WorktreeStore {
  private readonly statements

  constructor(db: DatabaseSync) {
    this.statements = {
      forProject: db.prepare(
        'SELECT path, name, issue_id, created_at FROM worktrees WHERE project_root = ?',
      ),
      record: db.prepare(
        `INSERT INTO worktrees (path, project_root, name, issue_id, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (path) DO UPDATE SET project_root = excluded.project_root,
                                          name = excluded.name,
                                          issue_id = excluded.issue_id,
                                          created_at = excluded.created_at`,
      ),
      remove: db.prepare('DELETE FROM worktrees WHERE path = ?'),
    }
  }

  /** The worktrees Hoot made in a project, by root. */
  forProject(projectRoot: string): Map<string, RecordedWorktree> {
    const rows = this.statements.forProject.all(projectRoot) as unknown as WorktreeRow[]
    return new Map(
      rows.map((row) => [
        row.path,
        { path: row.path, name: row.name, issueId: row.issue_id, createdAt: row.created_at },
      ]),
    )
  }

  /** Records a worktree Hoot made, with the name it showed and when it made it. */
  record(projectRoot: string, path: string, name: string, createdAt: number): void {
    this.statements.record.run(path, projectRoot, name, null, createdAt)
  }

  /** Records a worktree Hoot made for an issue, and when it made it. */
  recordForIssue(projectRoot: string, path: string, issueId: number, createdAt: number): void {
    this.statements.record.run(path, projectRoot, null, issueId, createdAt)
  }

  /** Forgets a worktree that is deleted or removed. */
  remove(path: string): void {
    this.statements.remove.run(path)
  }
}
