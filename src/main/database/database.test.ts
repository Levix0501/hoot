import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import {
  databaseFile,
  migrate,
  observeTransactions,
  openDatabase,
  transaction,
  userVersion,
} from './database'
import { MIGRATIONS } from './migrations'

let directory: string
let file: string

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-database-'))
  file = databaseFile(directory)
})

afterEach(async () => {
  // A test that made a folder unreadable gives it back first.
  for (const entry of [directory, path.dirname(file)]) {
    if (fs.existsSync(entry)) fs.chmodSync(entry, 0o755)
  }
  await removeTestFolder(directory)
})

/** The tables and indexes of a database file, with their SQL. */
function schema(at: string): Array<Record<string, unknown>> {
  const db = new DatabaseSync(at, { readOnly: true })
  try {
    return db.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all()
  } finally {
    db.close()
  }
}

/** Opens the file the way a user's SQLite tool would, and runs some SQL in it. */
function withFile(at: string, sql: string): void {
  const db = new DatabaseSync(at)
  try {
    db.exec(sql)
  } finally {
    db.close()
  }
}

function versionOf(at: string): number {
  const db = new DatabaseSync(at, { readOnly: true })
  try {
    return userVersion(db)
  } finally {
    db.close()
  }
}

describe('databaseFile', () => {
  it('is hoot.db in the data folder of the user data directory', () => {
    // The user data directory of the installed Hoot, on this platform.
    const [userData, database] =
      process.platform === 'win32'
        ? [
            'C:\\Users\\me\\AppData\\Roaming\\Hoot',
            'C:\\Users\\me\\AppData\\Roaming\\Hoot\\data\\hoot.db',
          ]
        : [
            '/Users/me/Library/Application Support/Hoot',
            '/Users/me/Library/Application Support/Hoot/data/hoot.db',
          ]
    expect(databaseFile(userData)).toBe(database)
  })
})

/**
 * Windows keeps no permissions on folders that chmod could take away: it only
 * makes files read-only.
 */
const noFolderPermissions = process.platform === 'win32'

describe('openDatabase', () => {
  it('creates the data folder and the file, with the latest version of the tables', () => {
    expect(fs.existsSync(path.dirname(file))).toBe(false)
    const db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    db.close()
    expect(fs.statSync(file).isFile()).toBe(true)
    expect(versionOf(file)).toBeGreaterThanOrEqual(1)
    const names = schema(file).map((entry) => entry.name)
    expect(names).toEqual(expect.arrayContaining(['issues', 'projects']))
  })

  it('keeps what is in the file when it is opened again', () => {
    let db = openDatabase(file)
    db.exec("INSERT INTO projects (root, list_position) VALUES ('/work/alpha', 1)")
    db.close()
    db = openDatabase(file)
    expect(db.prepare('SELECT root FROM projects').all()).toEqual([{ root: '/work/alpha' }])
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    db.close()
  })

  it('applies the migrations after the recorded version, in order, and records each', () => {
    const migrations = ['CREATE TABLE one (a)', 'CREATE TABLE two (b)', 'CREATE TABLE three (c)']
    let db = openDatabase(file, migrations.slice(0, 1))
    expect(userVersion(db)).toBe(1)
    db.close()
    db = openDatabase(file, migrations)
    expect(userVersion(db)).toBe(3)
    db.close()
    expect(schema(file).map((entry) => entry.name)).toEqual(['one', 'three', 'two'])
  })

  it('refuses a file of a newer version, without changing a byte of it', () => {
    openDatabase(file).close()
    withFile(file, `PRAGMA user_version = ${MIGRATIONS.length + 1}`)
    const before = fs.readFileSync(file)
    expect(() => openDatabase(file)).toThrow(/newer version of Hoot/)
    expect(fs.readFileSync(file).equals(before)).toBe(true)
    expect(fs.readdirSync(path.dirname(file))).toEqual(['hoot.db'])
    expect(versionOf(file)).toBe(MIGRATIONS.length + 1)
  })

  it('rolls back every migration of a failed upgrade, leaving the file as it was', () => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    // A table with the name of one the first migration makes, but other columns.
    withFile(file, "CREATE TABLE issues (note TEXT); INSERT INTO issues VALUES ('kept')")
    const before = schema(file)
    expect(() => openDatabase(file)).toThrow(/already exists/)
    expect(versionOf(file)).toBe(0)
    expect(schema(file)).toEqual(before)
    const db = new DatabaseSync(file, { readOnly: true })
    expect(db.prepare('SELECT note FROM issues').all()).toEqual([{ note: 'kept' }])
    db.close()
  })

  it('refuses a file that is not a database, without changing a byte of it', () => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const content = Buffer.from('not a database'.repeat(300).slice(0, 4096))
    fs.writeFileSync(file, content)
    expect(() => openDatabase(file)).toThrow(/not a database/)
    expect(fs.readFileSync(file).equals(content)).toBe(true)
    expect(fs.readdirSync(path.dirname(file))).toEqual(['hoot.db'])
  })

  it('refuses a file it can read but not write', () => {
    openDatabase(file).close()
    const before = fs.readFileSync(file)
    fs.chmodSync(file, 0o444)
    expect(() => openDatabase(file)).toThrow(/readonly/)
    expect(fs.readFileSync(file).equals(before)).toBe(true)
  })

  it.skipIf(noFolderPermissions)('refuses a file in a folder it cannot write to', () => {
    openDatabase(file).close()
    fs.chmodSync(path.dirname(file), 0o555)
    expect(() => openDatabase(file)).toThrow(/readonly/)
  })

  it.skipIf(noFolderPermissions)(
    'refuses a file in a folder it cannot open, without changing it',
    () => {
      openDatabase(file).close()
      const before = fs.readFileSync(file)
      fs.chmodSync(path.dirname(file), 0o000)
      expect(() => openDatabase(file)).toThrow(/unable to open/)
      fs.chmodSync(path.dirname(file), 0o755)
      expect(fs.readFileSync(file).equals(before)).toBe(true)
    },
  )

  it.skipIf(noFolderPermissions)(
    'refuses a user data directory where it cannot create the data folder',
    () => {
      fs.chmodSync(directory, 0o555)
      expect(() => openDatabase(file)).toThrow(/EACCES/)
    },
  )
})

/** Inserts an issue, numbered as SQLite numbers rows, and returns its number. */
function insertIssue(
  db: DatabaseSync,
  columns: {
    projectId?: number | null
    status?: string
    priority?: number
    completedAt?: number | null
  },
): number {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO issues (project_id, title, description, status, priority, created_at,
        completed_at) VALUES (?, 'T', '', ?, ?, 0, ?)`,
    )
    .run(
      columns.projectId ?? null,
      columns.status ?? 'todo',
      columns.priority ?? 0,
      columns.completedAt ?? null,
    )
  return Number(lastInsertRowid)
}

describe('the tables', () => {
  it('number issues from 1, never giving a number again, also once its issue is deleted', () => {
    let db = openDatabase(file)
    db.exec("INSERT INTO projects (id, root, list_position) VALUES (1, '/work/g', 1)")
    expect(insertIssue(db, { projectId: 1 })).toBe(1)
    expect(insertIssue(db, {})).toBe(2)
    db.exec('DELETE FROM issues WHERE id = 2')
    expect(insertIssue(db, {})).toBe(3)
    db.exec('DELETE FROM issues')
    db.close()
    db = openDatabase(file)
    expect(insertIssue(db, { projectId: 1 })).toBe(4)
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    db.close()
  })

  it('refuse an issue of a project that was never added', () => {
    const db = openDatabase(file)
    expect(() => insertIssue(db, { projectId: 7 })).toThrow(/FOREIGN KEY constraint/)
    db.close()
  })

  it('refuse a status or priority Hoot does not know, and a completion time that does not fit the status', () => {
    const db = openDatabase(file)
    const insert = (status: string, priority: number, completedAt: number | null) =>
      insertIssue(db, { status, priority, completedAt })
    expect(() => insert('open', 0, null)).toThrow(/CHECK constraint/)
    expect(() => insert('todo', 5, null)).toThrow(/CHECK constraint/)
    expect(() => insert('todo', 0, 10)).toThrow(/CHECK constraint/)
    expect(() => insert('done', 0, null)).toThrow(/CHECK constraint/)
    expect(insert('done', 4, 10)).toBe(1)
    db.close()
  })
})

describe('the upgrade to sub-issues', () => {
  it('keeps what a database of the version before holds, every issue a top-level issue', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 2))
    db.exec(`
      INSERT INTO projects (id, root, list_position) VALUES (1, '/work/gamma', 1), (2, '/work/hotel', NULL);
      INSERT INTO issues (project_id, title, description, status, priority, created_at, completed_at)
        VALUES (1, 'X', 'Desc', 'todo', 2, 100, NULL), (NULL, 'Y', '', 'done', 0, 200, 300),
          (2, 'Z', '', 'backlog', 4, 400, NULL);
      INSERT INTO workflow_records (issue_id, kind, step, outcome, reporter, summary, at)
        VALUES (1, 'step-started', 'scope', NULL, NULL, NULL, 500);
    `)
    const tables = ['projects', 'issues', 'workflow_records']
    const before = tables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all())
    db.close()
    db = openDatabase(file, MIGRATIONS.slice(0, 3))
    expect(userVersion(db)).toBe(3)
    expect(tables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all())).toEqual(
      before,
    )
    expect(db.prepare('SELECT * FROM sub_issues').all()).toEqual([])
    db.close()
  })
})

describe('the upgrade to dependencies', () => {
  it('keeps what a database of the version before holds, without any dependency', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 3))
    db.exec(`
      INSERT INTO projects (id, root, list_position) VALUES (1, '/work/gamma', 1), (2, '/work/hotel', NULL);
      INSERT INTO issues (project_id, title, description, status, priority, created_at, completed_at)
        VALUES (1, 'X', 'Desc', 'todo', 2, 100, NULL), (NULL, 'Y', '', 'done', 0, 200, 300),
          (2, 'Z', '', 'backlog', 4, 400, NULL), (1, 'W', '', 'todo', 0, 500, NULL);
      INSERT INTO sub_issues (issue_id, parent_id) VALUES (2, 1), (4, 1), (3, 2);
      INSERT INTO workflow_records (issue_id, kind, step, outcome, reporter, summary, at)
        VALUES (1, 'step-started', 'scope', NULL, NULL, NULL, 500),
          (1, 'step-reported', 'scope', 'no-split', 'agent', 'One piece', 600);
    `)
    const tables = ['projects', 'issues', 'sub_issues', 'workflow_records']
    const before = tables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all())
    db.close()
    db = openDatabase(file, MIGRATIONS.slice(0, 4))
    expect(userVersion(db)).toBe(4)
    expect(tables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all())).toEqual(
      before,
    )
    expect(db.prepare('SELECT * FROM issue_dependencies').all()).toEqual([])
    db.close()
  })
})

/**
 * The columns the upgrade to providers adds to a chat, as they are for one
 * made before them: no provider, model or agent recorded.
 */
const PROVIDER_COLUMNS = { provider_id: null, model: null, agent_id: null }

/**
 * The columns an upgrade from before version 9 adds to a chat, as they are
 * for one whose agent reported no conversation, in no run Hoot did not see end.
 */
const REPORT_COLUMNS = {
  conversation_reported: 0,
  unreported_run_started_at: null,
  ...PROVIDER_COLUMNS,
}

/** The columns upgrades after version 13 add to a chat: archive timestamp and effort level. */
const ARCHIVE_COLUMNS = { archived_at: null, effort: null }

/** What version 27 adds to a chat. */
const EFFORT_COLUMNS = { effort: null }

/** What version 26 adds to the first agent. */
const ORDER_COLUMNS = { list_position: 0 }

describe('the upgrade to labels', () => {
  it('drops the records of the workflows and keeps everything else, no issue with a label', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 4))
    db.exec(`
      INSERT INTO projects (id, root, list_position) VALUES (1, '/work/gamma', 1), (2, '/work/hotel', NULL);
      INSERT INTO issues (project_id, title, description, status, priority, created_at, completed_at)
        VALUES (1, 'E1', 'Desc', 'todo', 2, 100, NULL), (1, 'E2', '', 'done', 0, 200, 300),
          (2, 'E3', '', 'backlog', 4, 400, NULL);
      INSERT INTO sub_issues (issue_id, parent_id) VALUES (2, 1);
      INSERT INTO issue_dependencies (issue_id, blocked_by_id) VALUES (3, 1);
      INSERT INTO workflow_records (issue_id, kind, step, outcome, reporter, summary, at)
        VALUES (1, 'step-started', 'scope', NULL, NULL, NULL, 500),
          (1, 'step-reported', 'scope', 'no-split', 'agent', 'One piece', 600),
          (1, 'step-started', 'design', NULL, NULL, NULL, 600);
    `)
    const tables = ['projects', 'issues', 'sub_issues', 'issue_dependencies']
    const before = tables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all())
    db.close()
    db = openDatabase(file, MIGRATIONS.slice(0, 5))
    expect(userVersion(db)).toBe(5)
    expect(tables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all())).toEqual(
      before,
    )
    expect(
      db.prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'workflow_records%'").all(),
    ).toEqual([])
    for (const table of ['label_groups', 'labels', 'issue_labels', 'label_events']) {
      expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([])
    }
    db.close()
  })

  it('upgrades a database of the first release, at version 1, too', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 1))
    db.exec(`
      INSERT INTO projects (id, root, list_position) VALUES (1, '/work/gamma', 1);
      INSERT INTO issues (project_id, title, description, status, priority, created_at, completed_at)
        VALUES (1, 'X', 'Desc', 'todo', 2, 100, NULL);
    `)
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT title FROM issues').all()).toEqual([{ title: 'X' }])
    db.close()
  })

  it('keeps the chats and saved sessions of an earlier version, none of them deleted', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 7))
    db.exec(`
      INSERT INTO chats (id, tool_id, folder, conversation_id, title, custom_name, has_messages,
          created_at, opened_at, project_root, worktree_path)
        VALUES ('chat', 'codex', '/home/.hoot/chats/codex-1', 'thread', 'T', NULL, 1, 1, 2, NULL, NULL),
          ('saved', 'claude', '/work/wt', 'c', '', 'Mine', 1, 3, 4, '/work/project', '/work/wt');
    `)
    const before = db.prepare('SELECT * FROM chats ORDER BY id').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM chats ORDER BY id').all()).toEqual(
      before.map((row) => ({
        ...row,
        deleted_at: null,
        ...REPORT_COLUMNS,
        ...ARCHIVE_COLUMNS,
      })),
    )
    db.close()
  })

  it('keeps the chats of an earlier version, with no conversation an agent reported', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 8))
    db.exec(`
      INSERT INTO chats (id, tool_id, folder, conversation_id, title, custom_name, has_messages,
          created_at, opened_at, project_root, worktree_path, deleted_at)
        VALUES ('chat', 'codex', '/home/.hoot/chats/codex-1', 'thread', 'T', NULL, 1, 1, 2, NULL,
          NULL, 5);
    `)
    const before = db.prepare('SELECT * FROM chats').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM chats').all()).toEqual(
      before.map((row) => ({ ...row, ...REPORT_COLUMNS, ...ARCHIVE_COLUMNS })),
    )
    expect(() => db.exec("UPDATE chats SET conversation_reported = 2 WHERE id = 'chat'")).toThrow(
      /CHECK constraint/,
    )
    db.close()
  })

  it('keeps the chats of the version before, with no run Hoot did not see end', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 9))
    db.exec(`
      INSERT INTO chats (id, tool_id, folder, conversation_id, title, custom_name, has_messages,
          created_at, opened_at, project_root, worktree_path, deleted_at, conversation_reported)
        VALUES ('saved', 'codex', '/work/wt', 'thread', 'T', NULL, 1, 1, 2, '/work/project',
          '/work/wt', NULL, 1);
    `)
    const before = db.prepare('SELECT * FROM chats').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM chats').all()).toEqual(
      before.map((row) => ({
        ...row,
        unreported_run_started_at: null,
        ...PROVIDER_COLUMNS,
        ...ARCHIVE_COLUMNS,
      })),
    )
    db.close()
  })

  it('keeps the chats of the version before providers, recording none for them, and adds the providers and agents', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 10))
    db.exec(`
      INSERT INTO chats (id, tool_id, folder, conversation_id, title, custom_name, has_messages,
          created_at, opened_at, project_root, worktree_path, deleted_at, conversation_reported,
          unreported_run_started_at)
        VALUES ('chat', 'claude', '/home/.hoot/chats/claude-code', 'c', 'T', NULL, 1, 1, 2, NULL,
          NULL, NULL, 1, NULL);
    `)
    const before = db.prepare('SELECT * FROM chats').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM chats').all()).toEqual(
      before.map((row) => ({ ...row, ...PROVIDER_COLUMNS, ...ARCHIVE_COLUMNS })),
    )
    db.exec(`
      INSERT INTO providers (id, name, preset_id, api_key, key_header, urls, models, created_at)
        VALUES ('p', 'Kimi', 'kimi', 'sk', 'bearer', '{}', '[]', 1);
      INSERT INTO agents (id, harness, provider_id, model, created_at)
        VALUES ('a', 'claude', 'p', NULL, 1);
    `)
    expect(db.prepare('SELECT enabled, extra_args FROM agents').get()).toEqual({
      enabled: 1,
      extra_args: '[]',
    })
    expect(() =>
      db.exec(
        "INSERT INTO agents (id, harness, provider_id, created_at) VALUES ('b', 'shell', 'p', 1)",
      ),
    ).toThrow(/CHECK constraint/)
    expect(() =>
      db.exec(`INSERT INTO providers (id, name, api_key, key_header, urls, models, created_at)
        VALUES ('q', '', 'sk', 'bearer', '{}', '[]', 1)`),
    ).toThrow(/CHECK constraint/)
    db.close()
  })

  it('keeps the chats, saved sessions and agents of the version before, and takes Antigravity CLI for them', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 14))
    db.exec(`
      INSERT INTO chats (id, tool_id, folder, conversation_id, title, custom_name, has_messages,
          created_at, opened_at, project_root, worktree_path, deleted_at, conversation_reported,
          unreported_run_started_at, provider_id, model, agent_id, archived_at)
        VALUES
          ('chat', 'codex', '/home/.hoot/chats/codex-1', 't', 'T', 'Mine', 1, 1, 2, NULL, NULL,
            NULL, 1, NULL, 'chatgpt-subscription', 'gpt-5', 'a', 9),
          ('saved', 'opencode', '/work/app', NULL, '', NULL, 0, 3, 4, '/work/app', '/work/app-wt',
            5, 0, 6, NULL, NULL, NULL, NULL);
      INSERT INTO agents (id, harness, provider_id, name, enabled, model, effort, extra_args,
          created_at, model_map)
        VALUES ('a', 'claude', 'p', 'Kimi', 0, 'kimi-k3', 'high', '["--verbose"]', 7,
          '{"haiku":"kimi-k3"}');
    `)
    const chats = db.prepare('SELECT * FROM chats ORDER BY id').all()
    const agents = db.prepare('SELECT * FROM agents').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM chats ORDER BY id').all()).toEqual(
      chats.map((row) => ({ ...row, ...EFFORT_COLUMNS })),
    )
    expect(db.prepare('SELECT * FROM agents').all()).toEqual(
      agents.map((row) => ({ ...row, ...ORDER_COLUMNS })),
    )
    db.exec(`
      INSERT INTO chats (id, tool_id, folder, created_at, opened_at)
        VALUES ('agy', 'antigravity', '/home/.hoot/chats/antigravity-1', 8, 8);
      INSERT INTO agents (id, harness, provider_id, created_at)
        VALUES ('b', 'antigravity', 'google-account', 8);
    `)
    expect(() =>
      db.exec(
        "INSERT INTO chats (id, tool_id, folder, created_at, opened_at) VALUES ('x', 'shell', '/x', 1, 1)",
      ),
    ).toThrow(/CHECK constraint/)
    expect(() =>
      db.exec(
        "INSERT INTO agents (id, harness, provider_id, created_at) VALUES ('c', 'shell', 'p', 1)",
      ),
    ).toThrow(/CHECK constraint/)
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'chats' AND sql IS NOT NULL ORDER BY name",
        )
        .all(),
    ).toEqual([{ name: 'chats_by_opened' }, { name: 'chats_by_worktree' }])
    db.close()
  })

  it('keeps the chats, saved sessions and agents of the version before, and takes Pi for them', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 16))
    db.exec(`
      INSERT INTO chats (id, tool_id, folder, conversation_id, title, custom_name, has_messages,
          created_at, opened_at, project_root, worktree_path, deleted_at, conversation_reported,
          unreported_run_started_at, provider_id, model, agent_id, archived_at)
        VALUES
          ('chat', 'antigravity', '/home/.hoot/chats/antigravity-1', 't', 'T', 'Mine', 1, 1, 2,
            NULL, NULL, NULL, 1, NULL, 'google-account', 'gemini-4', 'a', 9),
          ('saved', 'opencode', '/work/app', NULL, '', NULL, 0, 3, 4, '/work/app', '/work/app-wt',
            5, 0, 6, NULL, NULL, NULL, NULL);
      INSERT INTO agents (id, harness, provider_id, name, enabled, model, effort, extra_args,
          created_at, model_map)
        VALUES ('a', 'antigravity', 'google-account', NULL, 0, 'gemini-4', 'high',
          '["--verbose"]', 7, '{}');
    `)
    const chats = db.prepare('SELECT * FROM chats ORDER BY id').all()
    const agents = db.prepare('SELECT * FROM agents').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM chats ORDER BY id').all()).toEqual(
      chats.map((row) => ({ ...row, ...EFFORT_COLUMNS })),
    )
    expect(db.prepare('SELECT * FROM agents').all()).toEqual(
      agents.map((row) => ({ ...row, ...ORDER_COLUMNS })),
    )
    db.exec(`
      INSERT INTO chats (id, tool_id, folder, created_at, opened_at)
        VALUES ('pi', 'pi', '/home/.hoot/chats/pi-1', 8, 8);
      INSERT INTO agents (id, harness, provider_id, created_at)
        VALUES ('b', 'pi', 'pi-providers', 8);
    `)
    expect(() =>
      db.exec(
        "INSERT INTO chats (id, tool_id, folder, created_at, opened_at) VALUES ('x', 'shell', '/x', 1, 1)",
      ),
    ).toThrow(/CHECK constraint/)
    expect(() =>
      db.exec(
        "INSERT INTO agents (id, harness, provider_id, created_at) VALUES ('c', 'shell', 'p', 1)",
      ),
    ).toThrow(/CHECK constraint/)
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'chats' AND sql IS NOT NULL ORDER BY name",
        )
        .all(),
    ).toEqual([{ name: 'chats_by_opened' }, { name: 'chats_by_worktree' }])
    db.close()
  })

  it('keeps the chats, saved sessions and agents of the version before, and takes DeepSeek Harness for them', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 24))
    db.exec(`
      INSERT INTO chats (id, tool_id, folder, conversation_id, title, custom_name, has_messages,
          created_at, opened_at, project_root, worktree_path, deleted_at, conversation_reported,
          unreported_run_started_at, provider_id, model, agent_id, archived_at)
        VALUES
          ('chat', 'pi', '/home/.hoot/chats/pi-1', 't', 'T', 'Mine', 1, 1, 2,
            NULL, NULL, NULL, 1, NULL, 'pi-providers', 'openai/gpt-5.6', 'a', 9),
          ('saved', 'opencode', '/work/app', NULL, '', NULL, 0, 3, 4, '/work/app', '/work/app-wt',
            5, 0, 6, NULL, NULL, NULL, NULL);
      INSERT INTO agents (id, harness, provider_id, name, enabled, model, effort, extra_args,
          created_at, model_map)
        VALUES ('a', 'pi', 'pi-providers', NULL, 0, 'openai/gpt-5.6', 'high',
          '["--verbose"]', 7, '{}');
    `)
    const chats = db.prepare('SELECT * FROM chats ORDER BY id').all()
    const agents = db.prepare('SELECT * FROM agents').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM chats ORDER BY id').all()).toEqual(
      chats.map((row) => ({ ...row, ...EFFORT_COLUMNS })),
    )
    expect(db.prepare('SELECT * FROM agents').all()).toEqual(
      agents.map((row) => ({ ...row, ...ORDER_COLUMNS })),
    )
    db.exec(`
      INSERT INTO chats (id, tool_id, folder, created_at, opened_at)
        VALUES ('deepseek', 'deepseek', '/home/.hoot/chats/deepseek-1', 8, 8);
      INSERT INTO agents (id, harness, provider_id, created_at)
        VALUES ('b', 'deepseek', 'deepseek-account', 8);
    `)
    expect(() =>
      db.exec(
        "INSERT INTO chats (id, tool_id, folder, created_at, opened_at) VALUES ('x', 'shell', '/x', 1, 1)",
      ),
    ).toThrow(/CHECK constraint/)
    expect(() =>
      db.exec(
        "INSERT INTO agents (id, harness, provider_id, created_at) VALUES ('c', 'shell', 'p', 1)",
      ),
    ).toThrow(/CHECK constraint/)
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'chats' AND sql IS NOT NULL ORDER BY name",
        )
        .all(),
    ).toEqual([{ name: 'chats_by_opened' }, { name: 'chats_by_worktree' }])
    db.close()
  })
})

describe('the upgrade that takes labels, sub-issues and dependencies out', () => {
  it('drops their tables and keeps the projects, issues and chats as they were', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 17))
    db.exec(`
      INSERT INTO projects (id, root, list_position) VALUES (1, '/work/gamma', 1), (2, '/work/hotel', NULL);
      INSERT INTO issues (project_id, title, description, status, priority, created_at, completed_at)
        VALUES (1, 'E1', 'Desc', 'todo', 2, 100, NULL), (1, 'E2', '', 'done', 0, 200, 300),
          (2, 'E3', '', 'backlog', 4, 400, NULL);
      INSERT INTO sub_issues (issue_id, parent_id) VALUES (2, 1);
      INSERT INTO issue_dependencies (issue_id, blocked_by_id) VALUES (3, 1);
      INSERT INTO label_groups (name, name_key, workflow) VALUES ('Spec-driven', 'spec-driven', 'Spec-driven');
      INSERT INTO labels (name, name_key, color, description, group_id)
        VALUES ('triaging', 'triaging', '4ea7fc', '', 1), ('Bug', 'bug', 'eb5757', 'Broken', NULL);
      INSERT INTO issue_labels (issue_id, label_id) VALUES (1, 1), (1, 2), (3, 2);
      INSERT INTO label_events (issue_id, kind, label, color, actor, at)
        VALUES (1, 'added', 'Spec-driven › triaging', '4ea7fc', 'agent', 500);
      INSERT INTO chats (id, tool_id, folder, created_at, opened_at)
        VALUES ('chat', 'pi', '/home/.hoot/chats/pi-1', 8, 8);
    `)
    const tables = ['projects', 'issues', 'chats']
    const before = tables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all())
    db.close()
    db = openDatabase(file, MIGRATIONS.slice(0, 18))
    expect(userVersion(db)).toBe(18)
    expect(tables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all())).toEqual(
      before,
    )
    expect(
      db
        .prepare(
          `SELECT name FROM sqlite_schema WHERE tbl_name IN ('issue_labels', 'label_events',
            'labels', 'label_groups', 'issue_dependencies', 'sub_issues')`,
        )
        .all(),
    ).toEqual([])
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    db.exec(`DELETE FROM issues WHERE id = 1`)
    expect(db.prepare('SELECT id FROM issues ORDER BY id').all()).toEqual([{ id: 2 }, { id: 3 }])
    db.close()
  })
})

describe('the upgrade to the branches of issues', () => {
  it('keeps the issues, without a branch, and the worktrees named with the dialog, made for no issue', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 18))
    db.exec(`
      INSERT INTO projects (id, root, list_position) VALUES (1, '/work/gamma', 1);
      INSERT INTO issues (project_id, title, description, status, priority, created_at, completed_at)
        VALUES (1, 'E1', 'Desc', 'todo', 2, 100, NULL), (NULL, 'E2', '', 'done', 0, 200, 300);
      INSERT INTO worktrees (path, project_root, name, created_at)
        VALUES ('/home/.hoot/worktrees/gamma/fix-login', '/work/gamma', 'Fix login', 5);
    `)
    const issues = db.prepare('SELECT * FROM issues ORDER BY id').all()
    db.close()
    db = openDatabase(file, MIGRATIONS.slice(0, 19))
    expect(userVersion(db)).toBe(19)
    expect(db.prepare('SELECT * FROM issues ORDER BY id').all()).toEqual(
      issues.map((issue) => ({ ...issue, branch: null })),
    )
    expect(db.prepare('SELECT * FROM worktrees').all()).toEqual([
      {
        path: '/home/.hoot/worktrees/gamma/fix-login',
        project_root: '/work/gamma',
        name: 'Fix login',
        issue_id: null,
        created_at: 5,
      },
    ])
    // A worktree made for an issue has no name; one with neither, or an empty branch, is refused.
    db.exec(`INSERT INTO worktrees (path, project_root, issue_id, created_at)
      VALUES ('/w/fix-it', '/work/gamma', 1, 6)`)
    expect(() =>
      db.exec(
        `INSERT INTO worktrees (path, project_root, created_at) VALUES ('/w/x', '/work/gamma', 7)`,
      ),
    ).toThrow('CHECK constraint failed')
    expect(() => db.exec(`UPDATE issues SET branch = '' WHERE id = 1`)).toThrow(
      'CHECK constraint failed',
    )
    db.exec(`UPDATE issues SET branch = 'fix/login' WHERE id = 1`)
    // The issue a worktree was made for is deleted as any other.
    db.exec(`DELETE FROM issues WHERE id = 1`)
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    db.close()
  })
})

describe('the upgrade to the queue', () => {
  it('keeps the issues and starts with an empty queue, which an issue leaves as it is deleted', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 19))
    db.exec(`
      INSERT INTO projects (id, root, list_position) VALUES (1, '/work/delta', 1);
      INSERT INTO issues (project_id, title, description, status, priority, created_at, completed_at, branch)
        VALUES (1, 'Q1', '', 'todo', 2, 100, NULL, 'fix/q1'), (1, 'Q2', '', 'todo', 0, 200, NULL, NULL);
    `)
    const issues = db.prepare('SELECT * FROM issues ORDER BY id').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM issues ORDER BY id').all()).toEqual(issues)
    expect(db.prepare('SELECT * FROM work_queue').all()).toEqual([])
    db.exec(`
      INSERT INTO work_queue (issue_id, agent_id, agent_name, harness, provider_id, queued_at)
        VALUES (1, 'a1', 'Claude Code', 'claude', 'anthropic', 5), (2, 'a1', 'Claude Code', 'claude', 'anthropic', 6);
    `)
    // Each issue is in it once, and only an issue that is there.
    expect(() =>
      db.exec(`INSERT INTO work_queue (issue_id, agent_id, agent_name, harness, provider_id, queued_at)
        VALUES (1, 'a2', 'Pi', 'pi', 'p', 7)`),
    ).toThrow('UNIQUE constraint failed')
    expect(() =>
      db.exec(`INSERT INTO work_queue (issue_id, agent_id, agent_name, harness, provider_id, queued_at)
        VALUES (9, 'a2', 'Pi', 'pi', 'p', 7)`),
    ).toThrow('FOREIGN KEY constraint failed')
    db.exec(`DELETE FROM issues WHERE id = 1`)
    expect(db.prepare('SELECT issue_id FROM work_queue').all()).toEqual([{ issue_id: 2 }])
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    db.close()
  })
})

describe('the upgrade that takes the backlog out of the statuses', () => {
  it('makes backlog issues to do, keeps the queue and the numbers issued, and refuses a backlog', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 20))
    db.exec(`
      INSERT INTO projects (id, root, list_position) VALUES (1, '/work/india', 1);
      INSERT INTO issues (project_id, title, description, status, priority, created_at, completed_at, branch)
        VALUES (1, 'I1', '', 'backlog', 2, 100, NULL, NULL),
          (1, 'I2', '', 'todo', 0, 200, NULL, 'fix/i2'),
          (1, 'I3', '', 'done', 0, 300, 400, NULL),
          (1, 'I4', '', 'backlog', 4, 400, NULL, NULL);
      DELETE FROM issues WHERE id = 4;
      INSERT INTO work_queue (issue_id, agent_id, agent_name, harness, provider_id, queued_at)
        VALUES (1, 'a1', 'Claude Code', 'claude', 'anthropic', 5),
          (2, 'a1', 'Claude Code', 'claude', 'anthropic', 6);
    `)
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(
      db.prepare('SELECT id, status, completed_at, branch FROM issues ORDER BY id').all(),
    ).toEqual([
      { id: 1, status: 'todo', completed_at: null, branch: null },
      { id: 2, status: 'todo', completed_at: null, branch: 'fix/i2' },
      { id: 3, status: 'done', completed_at: 400, branch: null },
    ])
    expect(db.prepare('SELECT issue_id FROM work_queue ORDER BY issue_id').all()).toEqual([
      { issue_id: 1 },
      { issue_id: 2 },
    ])
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'issues' AND sql IS NOT NULL ORDER BY name",
        )
        .all(),
    ).toEqual([{ name: 'issues_by_project' }])
    // A backlog is no longer a status.
    expect(() =>
      db.exec(
        "INSERT INTO issues (title, description, status, priority, created_at) VALUES ('I5', '', 'backlog', 0, 500)",
      ),
    ).toThrow(/CHECK constraint/)
    // The number of the deleted issue is not given again.
    db.exec(
      "INSERT INTO issues (title, description, status, priority, created_at) VALUES ('I5', '', 'todo', 0, 500)",
    )
    expect(db.prepare("SELECT id FROM issues WHERE title = 'I5'").get()).toEqual({ id: 5 })
    // Deleting an issue still takes it out of the queue.
    db.exec('DELETE FROM issues WHERE id = 1')
    expect(db.prepare('SELECT issue_id FROM work_queue ORDER BY issue_id').all()).toEqual([
      { issue_id: 2 },
    ])
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    db.close()
  })
})

describe('the upgrade to the names of projects', () => {
  it('keeps the projects, which go by their folders as before', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 21))
    db.exec(`
      INSERT INTO projects (id, root, list_position) VALUES (1, '/work/india', 2), (2, '/work/juliet', NULL);
      INSERT INTO issues (project_id, title, description, status, priority, created_at)
        VALUES (1, 'I1', '', 'todo', 0, 100);
    `)
    const before = db.prepare('SELECT * FROM projects ORDER BY id').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM projects ORDER BY id').all()).toEqual(
      before.map((project) => ({ ...project, name: null, icon: null })),
    )
    expect(db.prepare('SELECT project_id FROM issues').all()).toEqual([{ project_id: 1 }])
    // A name is there or not, and never an empty one.
    expect(() => db.exec("UPDATE projects SET name = '' WHERE id = 1")).toThrow(/CHECK constraint/)
    db.exec("UPDATE projects SET name = 'India' WHERE id = 1")
    db.close()
  })
})

describe('the upgrade to the icons of projects', () => {
  it('keeps the projects and their names, and gives them no icon', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 22))
    db.exec(`
      INSERT INTO projects (id, root, name, list_position)
        VALUES (1, '/work/india', 'India', 2), (2, '/work/juliet', NULL, NULL);
    `)
    const before = db.prepare('SELECT * FROM projects ORDER BY id').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM projects ORDER BY id').all()).toEqual(
      before.map((project) => ({ ...project, icon: null })),
    )
    db.close()
  })
})

describe('the upgrade to scheduled tasks', () => {
  it('keeps the routines, which run only by hand as before', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 23))
    db.exec(`
      INSERT INTO projects (id, root, list_position) VALUES (1, '/work/kilo', 1), (2, '/work/lima', NULL);
      INSERT INTO routines
          (id, project_id, name, prompt, target, agent_id, pinned, last_run_at, created_at, updated_at)
        VALUES
          (1, 1, 'Release notes', 'Write them.', 'local', NULL, 1, 300, 100, 200),
          (2, 2, 'Dependencies', 'Check them.', 'worktree', 'a1', 0, NULL, 110, 110),
          (3, NULL, 'Of no project', 'Do it.', 'local', NULL, 0, NULL, 120, 120),
          (4, 1, 'Deleted', 'Gone.', 'local', NULL, 0, NULL, 130, 130);
      DELETE FROM routines WHERE id = 4;
    `)
    const before = db.prepare('SELECT * FROM routines ORDER BY id').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM scheduled_tasks ORDER BY id').all()).toEqual(
      before.map((routine) => ({ ...routine, schedule: null, paused: 0, followed_until: 0 })),
    )
    // The history of the one that has run starts with its last run.
    expect(db.prepare('SELECT * FROM scheduled_runs').all()).toEqual([
      {
        id: 1,
        task_id: 1,
        at: 300,
        outcome: 'started',
        session_id: null,
        message: null,
        settled: 0,
      },
    ])
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name LIKE 'scheduled%' AND sql IS NOT NULL ORDER BY name",
        )
        .all(),
    ).toEqual([{ name: 'scheduled_runs_by_task' }, { name: 'scheduled_tasks_by_project' }])
    // The number of the deleted one is not given again.
    db.exec(
      "INSERT INTO scheduled_tasks (name, prompt, created_at, updated_at) VALUES ('Next', 'Go.', 500, 500)",
    )
    expect(db.prepare("SELECT id FROM scheduled_tasks WHERE name = 'Next'").get()).toEqual({
      id: 5,
    })
    // A task still belongs to a project there is, and its runs go with it.
    expect(() => db.exec('UPDATE scheduled_tasks SET project_id = 9 WHERE id = 1')).toThrow(
      /FOREIGN KEY constraint/,
    )
    db.exec("INSERT INTO scheduled_runs (task_id, at, outcome) VALUES (1, 600, 'started')")
    db.exec('DELETE FROM scheduled_tasks WHERE id = 1')
    expect(db.prepare('SELECT * FROM scheduled_runs').all()).toEqual([])
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    db.close()
  })
})

describe('the upgrade to the order of agents', () => {
  it('keeps the agents as they were, in the order the menus listed them', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 25))
    const insert = db.prepare(
      `INSERT INTO agents (id, harness, provider_id, name, enabled, model, effort, extra_args,
       created_at, model_map) VALUES (?, ?, 'p', ?, ?, 'm', 'high', '["--verbose"]', ?, '{}')`,
    )
    insert.run('pi', 'pi', null, 0, 1)
    insert.run('late', 'claude', 'Late', 1, 5)
    insert.run('early', 'claude', null, 1, 2)
    insert.run('codex', 'codex', null, 1, 1)
    // Made at once, as those of the installed harnesses were.
    insert.run('early-too', 'claude', null, 0, 2)
    insert.run('deepseek', 'deepseek', null, 1, 0)
    const agents = db.prepare('SELECT * FROM agents ORDER BY id').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    const order = db.prepare('SELECT id FROM agents ORDER BY list_position').all()
    expect(order.map(({ id }) => id)).toEqual([
      'early',
      'early-too',
      'late',
      'codex',
      'pi',
      'deepseek',
    ])
    expect(db.prepare('SELECT * FROM agents ORDER BY id').all()).toEqual(
      agents.map((row) => ({ ...row, list_position: expect.any(Number) })),
    )
    // Each harness found installed is one Hoot has not seen yet.
    expect(db.prepare('SELECT * FROM seen_harnesses').all()).toEqual([])
    db.close()
  })
})

describe('the upgrade to Grok Build', () => {
  it('keeps each chat’s effort and each agent’s place, and takes Grok Build as a harness', () => {
    let db = openDatabase(file, MIGRATIONS.slice(0, 27))
    db.exec(`
      INSERT INTO chats (
        id, tool_id, folder, conversation_id, title, has_messages, created_at, opened_at,
        project_root, provider_id, model, agent_id, archived_at, effort
      ) VALUES
        ('chat-1', 'deepseek', '/w', 'c-1', 'Fix it', 1, 10, 20, '/w', 'p', 'm', 'a-1', 30, 'high'),
        ('chat-2', 'claude', '/w', NULL, '', 0, 11, 21, NULL, NULL, NULL, NULL, NULL, NULL);
      INSERT INTO agents (
        id, harness, provider_id, name, enabled, model, effort, extra_args, created_at,
        model_map, list_position
      ) VALUES
        ('a-1', 'deepseek', 'p', 'Main', 1, 'm', 'high', '["--verbose"]', 15, '{}', 2),
        ('a-2', 'claude', 'q', NULL, 0, NULL, NULL, '[]', 12, '{}', 0);
    `)
    const chats = db.prepare('SELECT * FROM chats ORDER BY id').all()
    const agents = db.prepare('SELECT * FROM agents ORDER BY id').all()
    db.close()
    db = openDatabase(file)
    expect(userVersion(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT * FROM chats ORDER BY id').all()).toEqual(chats)
    expect(db.prepare('SELECT * FROM agents ORDER BY id').all()).toEqual(agents)
    expect(db.prepare("SELECT effort FROM chats WHERE id = 'chat-1'").get()).toEqual({
      effort: 'high',
    })
    expect(db.prepare('SELECT id FROM agents ORDER BY list_position').all()).toEqual([
      { id: 'a-2' },
      { id: 'a-1' },
    ])
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'chats' AND sql IS NOT NULL ORDER BY name",
        )
        .all(),
    ).toEqual([{ name: 'chats_by_opened' }, { name: 'chats_by_worktree' }])
    // A chat and an agent of Grok Build's, which were refused before.
    db.exec(
      "INSERT INTO chats (id, tool_id, folder, created_at, opened_at) VALUES ('chat-3', 'grok', '/w', 40, 40)",
    )
    db.exec(
      "INSERT INTO agents (id, harness, provider_id, created_at, list_position) VALUES ('a-3', 'grok', 'grok-account', 40, 3)",
    )
    expect(db.prepare("SELECT tool_id FROM chats WHERE id = 'chat-3'").get()).toEqual({
      tool_id: 'grok',
    })
    expect(() =>
      db.exec(
        "INSERT INTO chats (id, tool_id, folder, created_at, opened_at) VALUES ('chat-4', 'nope', '/w', 41, 41)",
      ),
    ).toThrow(/CHECK constraint/)
    expect(() =>
      db.exec(
        "INSERT INTO agents (id, harness, provider_id, created_at) VALUES ('a-4', 'nope', 'p', 41)",
      ),
    ).toThrow(/CHECK constraint/)
    db.close()
  })
})

describe('migrate', () => {
  it('does nothing to a database at the latest version', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db, ['CREATE TABLE one (a)'])
    migrate(db, ['CREATE TABLE one (a)'])
    expect(userVersion(db)).toBe(1)
    db.close()
  })
})

describe('transaction', () => {
  it('commits what the body did, and rolls all of it back when the body throws', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('CREATE TABLE t (x)')
    expect(transaction(db, () => db.prepare('INSERT INTO t VALUES (1)').run().changes)).toBe(1)
    expect(() =>
      transaction(db, () => {
        db.exec('INSERT INTO t VALUES (2)')
        throw new Error('stop')
      }),
    ).toThrow('stop')
    expect(db.isTransaction).toBe(false)
    expect(db.prepare('SELECT x FROM t').all()).toEqual([{ x: 1 }])
    db.close()
  })

  it('runs inside another in a savepoint, whose changes alone a throw rolls back', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('CREATE TABLE t (x)')
    transaction(db, () => {
      db.exec('INSERT INTO t VALUES (1)')
      expect(() =>
        transaction(db, () => {
          db.exec('INSERT INTO t VALUES (2)')
          throw new Error('inner')
        }),
      ).toThrow('inner')
      transaction(db, () => db.exec('INSERT INTO t VALUES (3)'))
    })
    expect(db.prepare('SELECT x FROM t').all()).toEqual([{ x: 1 }, { x: 3 }])
    expect(() =>
      transaction(db, () => {
        transaction(db, () => db.exec('INSERT INTO t VALUES (4)'))
        throw new Error('outer')
      }),
    ).toThrow('outer')
    expect(db.prepare('SELECT x FROM t').all()).toEqual([{ x: 1 }, { x: 3 }])
    db.close()
  })

  it('tells its observers, once for the outermost, before its changes, before it commits and once it ended', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('CREATE TABLE t (x)')
    const told: string[] = []
    const stop = observeTransactions(db, {
      begin: () => told.push('begin'),
      beforeCommit: () => {
        told.push('before commit')
        db.exec('INSERT INTO t VALUES (9)')
      },
      end: (committed) => told.push(committed ? 'committed' : 'rolled back'),
    })
    transaction(db, () => transaction(db, () => db.exec('INSERT INTO t VALUES (1)')))
    expect(() =>
      transaction(db, () => {
        throw new Error('stop')
      }),
    ).toThrow('stop')
    expect(told).toEqual(['begin', 'before commit', 'committed', 'begin', 'rolled back'])
    expect(db.prepare('SELECT x FROM t').all()).toEqual([{ x: 1 }, { x: 9 }])
    stop()
    transaction(db, () => db.exec('INSERT INTO t VALUES (2)'))
    expect(told).toHaveLength(5)
    db.close()
  })
})
