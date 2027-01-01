/**
 * The changes that bring the database's tables from one version to the next,
 * in order: the database at version `n` has had the first `n` applied, and
 * records `n` in its `PRAGMA user_version`. Add new changes at the end; never
 * change one that a released Hoot may have applied.
 */
export const MIGRATIONS: readonly string[] = [
  // 1: projects and issues.
  `
  -- Every project ever added. A project keeps its row, and so its id and
  -- issues, when it is removed from the list, and comes back with them when
  -- the same root is added again.
  CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    -- The canonical path of the main worktree's top-level directory.
    root TEXT NOT NULL UNIQUE,
    -- Where the project is in the list, which is ordered by it; NULL while it is not in the list.
    list_position INTEGER UNIQUE
  ) STRICT;

  CREATE TABLE issues (
    -- Also the issue's number, as in ISS-12: from 1 in the order the issues
    -- were created. AUTOINCREMENT never gives a number again, not even one of
    -- an issue that was deleted.
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    -- The project it belongs to; NULL for none.
    project_id INTEGER REFERENCES projects (id),
    title TEXT NOT NULL CHECK (title <> ''),
    -- Markdown; may be empty.
    description TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('backlog', 'todo', 'in_progress', 'done', 'canceled')),
    -- 0 for none, then 1 (urgent) to 4 (low).
    priority INTEGER NOT NULL CHECK (priority BETWEEN 0 AND 4),
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- When the issue last became done or canceled, in milliseconds since the
    -- Unix epoch; NULL while it is neither.
    completed_at INTEGER,
    CHECK ((completed_at IS NOT NULL) = (status IN ('done', 'canceled')))
  ) STRICT;

  CREATE INDEX issues_by_project ON issues (project_id);
  `,
  // 2: the issues' progress through their workflow.
  `
  -- What happened to each issue in its workflow, in the order it happened: a
  -- run of a step started, the outcome of a run was reported, or the user
  -- started the workflow over. An issue's progress is read from its last
  -- record; an issue without any has not started. The records go with their
  -- issue when it is deleted.
  CREATE TABLE workflow_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    issue_id INTEGER NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('step-started', 'step-reported', 'started-over')),
    -- The id of the step in the workflow's definition; NULL when the workflow started over.
    step TEXT,
    -- The name of the outcome reported; NULL for any other record.
    outcome TEXT,
    -- Who reported the outcome, 'agent' or 'user'; NULL for any other record.
    reporter TEXT CHECK (reporter IN ('agent', 'user')),
    -- The agent's summary of the step, in Markdown; NULL for any other record.
    summary TEXT,
    -- Milliseconds since the Unix epoch.
    at INTEGER NOT NULL,
    CHECK ((step IS NULL) = (kind = 'started-over')),
    CHECK ((outcome IS NOT NULL) = (kind = 'step-reported')),
    CHECK ((reporter IS NOT NULL) = (kind = 'step-reported')),
    CHECK ((summary IS NOT NULL) = (reporter IS 'agent'))
  ) STRICT;

  CREATE INDEX workflow_records_by_issue ON workflow_records (issue_id, id);
  `,
  // 3: sub-issues.
  `
  -- The parent of each issue that has one, one row per sub-issue, in the
  -- order the sub-issues last became sub-issues of their parent: an issue
  -- that gets another parent gets a new row, and so goes after the parent's
  -- other sub-issues. An issue without a row is a top-level issue. Deleting
  -- either issue deletes the row, so the sub-issues of a deleted issue become
  -- top-level issues, keeping their own sub-issues.
  CREATE TABLE sub_issues (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    issue_id INTEGER NOT NULL UNIQUE REFERENCES issues (id) ON DELETE CASCADE,
    parent_id INTEGER NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
    CHECK (issue_id <> parent_id)
  ) STRICT;

  CREATE INDEX sub_issues_by_parent ON sub_issues (parent_id, id);
  `,
  // 4: dependencies between issues.
  `
  -- That an issue is blocked by another, which it waits for, one row per
  -- dependency, in the order they were made. The issues may belong to
  -- different projects, or to none. Deleting either issue deletes the row.
  CREATE TABLE issue_dependencies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    -- The issue that waits.
    issue_id INTEGER NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
    -- The issue it waits for.
    blocked_by_id INTEGER NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
    UNIQUE (issue_id, blocked_by_id),
    CHECK (issue_id <> blocked_by_id)
  ) STRICT;

  CREATE INDEX issue_dependencies_by_blocker ON issue_dependencies (blocked_by_id, id);
  `,
  // 5: labels, which now mark how far an issue has come through its workflow,
  // instead of the records of its progress, which go.
  `
  DROP TABLE workflow_records;

  -- Groups of labels, of which an issue carries at most one label.
  CREATE TABLE label_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (name <> ''),
    -- The name in lower case: no two groups have the same name, whatever its case.
    name_key TEXT NOT NULL UNIQUE,
    -- The name of the workflow whose group it is, which alone changes it and
    -- its labels; NULL for a group of the user's own.
    workflow TEXT UNIQUE
  ) STRICT;

  -- The labels, which belong to no project: any issue can carry any of them.
  CREATE TABLE labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (name <> ''),
    -- The name in lower case: no two labels have the same name, whatever its
    -- case, those in groups included.
    name_key TEXT NOT NULL UNIQUE,
    -- Six hexadecimal digits in lower case, without '#'.
    color TEXT NOT NULL CHECK (length(color) = 6 AND color NOT GLOB '*[^0-9a-f]*'),
    -- May be empty.
    description TEXT NOT NULL,
    -- The group it is in; NULL for none. Deleting a group leaves its labels
    -- without one.
    group_id INTEGER REFERENCES label_groups (id) ON DELETE SET NULL
  ) STRICT;

  CREATE INDEX labels_by_group ON labels (group_id);

  -- The labels each issue carries. Deleting the issue or the label deletes the row.
  CREATE TABLE issue_labels (
    issue_id INTEGER NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
    label_id INTEGER NOT NULL REFERENCES labels (id) ON DELETE CASCADE,
    PRIMARY KEY (issue_id, label_id)
  ) STRICT;

  CREATE INDEX issue_labels_by_label ON issue_labels (label_id);

  -- Each label an issue was given or had taken off, in the order it happened,
  -- for the issue's activity. Deleting a label adds none, and leaves those
  -- of it, which keep the label as it was written then.
  CREATE TABLE label_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    issue_id INTEGER NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('added', 'removed')),
    -- The label as it was written then, such as 'Spec-driven › Design', and its color then.
    label TEXT NOT NULL,
    color TEXT NOT NULL,
    -- Who changed it: 'user', in the window, or 'agent', with hoot.
    actor TEXT NOT NULL CHECK (actor IN ('user', 'agent')),
    -- Milliseconds since the Unix epoch.
    at INTEGER NOT NULL
  ) STRICT;

  CREATE INDEX label_events_by_issue ON label_events (issue_id, id);
  `,
  // 6: chats, which belong to no project.
  `
  -- Every chat: a conversation with an agent that belongs to no project. A
  -- chat keeps its row while Hoot runs; Hoot removes it when its conversation
  -- never got a message.
  CREATE TABLE chats (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    tool_id TEXT NOT NULL CHECK (tool_id IN ('claude', 'codex', 'opencode')),
    -- The folder its agent runs in, which Hoot creates.
    folder TEXT NOT NULL,
    -- The agent's own id of the conversation; NULL until Hoot learns it.
    conversation_id TEXT,
    -- The last terminal title the agent set in the conversation; may be empty.
    title TEXT NOT NULL DEFAULT '',
    -- The name the user gave it; NULL while it has none.
    custom_name TEXT,
    -- Whether the conversation has been sent a message.
    has_messages INTEGER NOT NULL DEFAULT 0 CHECK (has_messages IN (0, 1)),
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- When the chat was last opened, which orders the sidebar's Chats group.
    opened_at INTEGER NOT NULL
  ) STRICT;

  CREATE INDEX chats_by_opened ON chats (opened_at DESC, created_at DESC);
  `,
  // 7: worktrees made by the New Worktree dialog, with their names, and the
  // saved sessions listed below them, which are chats of a worktree.
  `
  -- Every worktree Hoot made while asking for a name, kept by its root: the
  -- name the dialog gave it, which its row shows above the branch, and when
  -- it was made, which orders the rows. Worktrees Hoot did not make that way
  -- have no row, and show their branch alone.
  CREATE TABLE worktrees (
    -- The root directory, as Git records it.
    path TEXT PRIMARY KEY,
    -- The root of the project whose repository the worktree belongs to.
    project_root TEXT NOT NULL,
    name TEXT NOT NULL CHECK (name <> ''),
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE INDEX worktrees_by_project ON worktrees (project_root, created_at);

  -- A chat with a worktree is a saved session of that worktree, listed below
  -- its row, instead of a chat in the Chats group: its folder is the
  -- worktree's root, and it stays as long as it has a message.
  ALTER TABLE chats ADD COLUMN project_root TEXT;
  ALTER TABLE chats ADD COLUMN worktree_path TEXT;

  CREATE INDEX chats_by_worktree ON chats (worktree_path, created_at);
  `,
  // 8: chats and saved sessions the user deleted.
  `
  -- A chat or saved session the user deleted keeps its row, out of the
  -- sidebar, so that its conversation stays its own: no other chat or saved
  -- session in its folder takes the conversation up, nor does Hoot list it
  -- again as one of its own. NULL while it is not deleted; otherwise when it
  -- was, in milliseconds since the Unix epoch.
  ALTER TABLE chats ADD COLUMN deleted_at INTEGER;
  `,
  // 9: the conversations agents reported.
  `
  -- Whether the agent itself reported the conversation the chat or saved
  -- session is in, which Hoot then does not change by what the agent
  -- recorded in its folder: 1 when it did, 0 when Hoot read the
  -- conversation from those records or gave the agent its id.
  ALTER TABLE chats ADD COLUMN conversation_reported INTEGER NOT NULL DEFAULT 0
    CHECK (conversation_reported IN (0, 1));
  `,
  // 10: the runs of Codex and OpenCode chats that reported no conversation.
  `
  -- The run of the agent of a Codex or OpenCode chat or saved session whose
  -- conversation its agent did not report, which Hoot began and has not seen
  -- end, while the agent reported no conversation in it, so that Hoot reads
  -- what it did when it starts again after quitting without seeing it end:
  -- when Hoot began to start the agent, in milliseconds since the Unix epoch,
  -- NULL when there is no such run.
  ALTER TABLE chats ADD COLUMN unreported_run_started_at INTEGER;
  `,
  // 11: model providers, the agents made of them, and the provider each chat runs on.
  `
  -- The user's model providers, in the order they were made. The agents' own
  -- models, their subscriptions and OpenCode's free models, have no row.
  CREATE TABLE providers (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK (name <> ''),
    -- The preset it was made from, which gives its mark; NULL for one Hoot does not know.
    preset_id TEXT,
    -- In plain text, as the agents' own configuration files keep it.
    api_key TEXT NOT NULL,
    -- How it takes the key: as a bearer token, or in an x-api-key header.
    key_header TEXT NOT NULL CHECK (key_header IN ('bearer', 'x-api-key')),
    -- A JSON object: its address for each format it serves, such as 'anthropic'.
    urls TEXT NOT NULL,
    -- A JSON array of model ids, the one a new agent takes first leading.
    models TEXT NOT NULL,
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL
  ) STRICT;

  -- The agents the new session menus offer: a coding tool, run on a provider's
  -- model, in the order they were made.
  CREATE TABLE agents (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    harness TEXT NOT NULL CHECK (harness IN ('claude', 'codex', 'opencode')),
    -- A row of providers, or the id of the harness's own models.
    provider_id TEXT NOT NULL,
    -- The name the user gave it; NULL for the one made from its provider.
    name TEXT,
    -- Whether the new session menus list it.
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    -- The model and effort level its sessions start with; NULL for the harness's default.
    model TEXT,
    effort TEXT,
    -- A JSON array of the arguments added to the end of its sessions' own.
    extra_args TEXT NOT NULL DEFAULT '[]',
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL
  ) STRICT;

  -- The provider and model a chat or saved session runs on, which it keeps
  -- when its agent changes or goes: a row of providers, or the id of the
  -- harness's own models. NULL for one made before providers, which runs on
  -- its agent's own configuration until Hoot records the provider it names.
  ALTER TABLE chats ADD COLUMN provider_id TEXT;
  ALTER TABLE chats ADD COLUMN model TEXT;
  -- The agent it was made with, whose effort level and extra arguments its
  -- sessions take while it is there; NULL for none.
  ALTER TABLE chats ADD COLUMN agent_id TEXT;
  `,
  // 12: the plan of its preset a provider is on, and the cloud Claude Code reaches it through.
  `
  -- The plan or region of its preset; NULL for a preset without plans, and for
  -- a provider made before plans, whose addresses tell its plan.
  ALTER TABLE providers ADD COLUMN plan_id TEXT;
  -- A JSON object: the cloud and where in it, such as
  -- {"kind": "vertex", "region": "global", "project": "my-project"}; NULL for
  -- a provider reached at its addresses alone.
  ALTER TABLE providers ADD COLUMN cloud TEXT;
  `,
  // 13: the models of its provider a Claude Code agent runs Claude Code's roles on.
  `
  -- A JSON object: the model mapped to each of Claude Code's roles, such as
  -- {"haiku": "deepseek-v4.1-flash"}; a role left out takes its default.
  ALTER TABLE agents ADD COLUMN model_map TEXT NOT NULL DEFAULT '{}';
  `,
  // 14: chats and saved sessions the user archived.
  `
  -- A chat or saved session the user archived stays in Hoot, out of the
  -- sidebar, on the settings' Archive page, until it is unarchived or deleted
  -- for good: when it was archived, in milliseconds since the Unix epoch.
  -- NULL while it is not archived.
  ALTER TABLE chats ADD COLUMN archived_at INTEGER;
  `,
  // 15: Antigravity CLI among the harnesses of chats, saved sessions and agents.
  `
  -- SQLite changes a CHECK only by making the table again: each is made anew
  -- with the columns it has, in their order, and takes the rows of the old.
  CREATE TABLE chats_15 (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    tool_id TEXT NOT NULL CHECK (tool_id IN ('claude', 'codex', 'opencode', 'antigravity')),
    -- The folder its agent runs in, which Hoot creates.
    folder TEXT NOT NULL,
    -- The agent's own id of the conversation; NULL until Hoot learns it.
    conversation_id TEXT,
    -- The last terminal title the agent set in the conversation; may be empty.
    title TEXT NOT NULL DEFAULT '',
    -- The name the user gave it; NULL while it has none.
    custom_name TEXT,
    -- Whether the conversation has been sent a message.
    has_messages INTEGER NOT NULL DEFAULT 0 CHECK (has_messages IN (0, 1)),
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- When the chat was last opened, which orders the sidebar's Chats group.
    opened_at INTEGER NOT NULL,
    -- For a saved session, its project and worktree (see version 7).
    project_root TEXT,
    worktree_path TEXT,
    -- When the user deleted it (see version 8).
    deleted_at INTEGER,
    -- Whether the agent reported its conversation (see version 9).
    conversation_reported INTEGER NOT NULL DEFAULT 0 CHECK (conversation_reported IN (0, 1)),
    -- The run Hoot has not seen end (see version 10).
    unreported_run_started_at INTEGER,
    -- Its provider, model and agent (see version 11).
    provider_id TEXT,
    model TEXT,
    agent_id TEXT,
    -- When the user archived it (see version 14).
    archived_at INTEGER
  ) STRICT;

  INSERT INTO chats_15 (
    id, tool_id, folder, conversation_id, title, custom_name, has_messages, created_at,
    opened_at, project_root, worktree_path, deleted_at, conversation_reported,
    unreported_run_started_at, provider_id, model, agent_id, archived_at
  )
  SELECT
    id, tool_id, folder, conversation_id, title, custom_name, has_messages, created_at,
    opened_at, project_root, worktree_path, deleted_at, conversation_reported,
    unreported_run_started_at, provider_id, model, agent_id, archived_at
  FROM chats;

  DROP TABLE chats;
  ALTER TABLE chats_15 RENAME TO chats;
  CREATE INDEX chats_by_opened ON chats (opened_at DESC, created_at DESC);
  CREATE INDEX chats_by_worktree ON chats (worktree_path, created_at);

  CREATE TABLE agents_15 (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    harness TEXT NOT NULL CHECK (harness IN ('claude', 'codex', 'opencode', 'antigravity')),
    -- A row of providers, or the id of the harness's own models.
    provider_id TEXT NOT NULL,
    -- The name the user gave it; NULL for the one made from its provider.
    name TEXT,
    -- Whether the new session menus list it.
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    -- The model and effort level its sessions start with; NULL for the harness's default.
    model TEXT,
    effort TEXT,
    -- A JSON array of the arguments added to the end of its sessions' own.
    extra_args TEXT NOT NULL DEFAULT '[]',
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- The models of its provider Claude Code's roles run on (see version 13).
    model_map TEXT NOT NULL DEFAULT '{}'
  ) STRICT;

  INSERT INTO agents_15 (
    id, harness, provider_id, name, enabled, model, effort, extra_args, created_at, model_map
  )
  SELECT id, harness, provider_id, name, enabled, model, effort, extra_args, created_at, model_map
  FROM agents;

  DROP TABLE agents;
  ALTER TABLE agents_15 RENAME TO agents;
  `,
  // 16: user-defined repeatable routines.
  `
  -- Reusable prompts the user runs on demand with an agent, either in a
  -- project's own folder or a fresh worktree, or without a project as a chat.
  -- Routines of a removed project stay in the database until it is added again.
  CREATE TABLE routines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    -- The project it runs in; NULL for a global routine (runs as a chat).
    project_id INTEGER REFERENCES projects (id),
    name TEXT NOT NULL CHECK (name <> ''),
    -- Instructions sent to the agent as the session's first message.
    prompt TEXT NOT NULL CHECK (prompt <> ''),
    -- Where a project-scoped routine runs: the project's own folder, or a fresh worktree.
    target TEXT NOT NULL DEFAULT 'local' CHECK (target IN ('local', 'worktree')),
    -- The configured agent id to run with; NULL for Hoot's current default agent.
    agent_id TEXT,
    -- Whether the routine is pinned to the front of the Deck.
    pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    -- When the routine was last run, in milliseconds since the Unix epoch; NULL before first run.
    last_run_at INTEGER,
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE INDEX routines_by_project ON routines (project_id);
  `,
  // 17: Pi among the harnesses of chats, saved sessions and agents.
  `
  -- SQLite changes a CHECK only by making the table again: each is made anew
  -- with the columns it has, in their order, and takes the rows of the old.
  CREATE TABLE chats_17 (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    tool_id TEXT NOT NULL CHECK (tool_id IN ('claude', 'codex', 'opencode', 'antigravity', 'pi')),
    -- The folder its agent runs in, which Hoot creates.
    folder TEXT NOT NULL,
    -- The agent's own id of the conversation; NULL until Hoot learns it.
    conversation_id TEXT,
    -- The last terminal title the agent set in the conversation; may be empty.
    title TEXT NOT NULL DEFAULT '',
    -- The name the user gave it; NULL while it has none.
    custom_name TEXT,
    -- Whether the conversation has been sent a message.
    has_messages INTEGER NOT NULL DEFAULT 0 CHECK (has_messages IN (0, 1)),
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- When the chat was last opened, which orders the sidebar's Chats group.
    opened_at INTEGER NOT NULL,
    -- For a saved session, its project and worktree (see version 7).
    project_root TEXT,
    worktree_path TEXT,
    -- When the user deleted it (see version 8).
    deleted_at INTEGER,
    -- Whether the agent reported its conversation (see version 9).
    conversation_reported INTEGER NOT NULL DEFAULT 0 CHECK (conversation_reported IN (0, 1)),
    -- The run Hoot has not seen end (see version 10).
    unreported_run_started_at INTEGER,
    -- Its provider, model and agent (see version 11).
    provider_id TEXT,
    model TEXT,
    agent_id TEXT,
    -- When the user archived it (see version 14).
    archived_at INTEGER
  ) STRICT;

  INSERT INTO chats_17 (
    id, tool_id, folder, conversation_id, title, custom_name, has_messages, created_at,
    opened_at, project_root, worktree_path, deleted_at, conversation_reported,
    unreported_run_started_at, provider_id, model, agent_id, archived_at
  )
  SELECT
    id, tool_id, folder, conversation_id, title, custom_name, has_messages, created_at,
    opened_at, project_root, worktree_path, deleted_at, conversation_reported,
    unreported_run_started_at, provider_id, model, agent_id, archived_at
  FROM chats;

  DROP TABLE chats;
  ALTER TABLE chats_17 RENAME TO chats;
  CREATE INDEX chats_by_opened ON chats (opened_at DESC, created_at DESC);
  CREATE INDEX chats_by_worktree ON chats (worktree_path, created_at);

  CREATE TABLE agents_17 (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    harness TEXT NOT NULL CHECK (harness IN ('claude', 'codex', 'opencode', 'antigravity', 'pi')),
    -- A row of providers, or the id of the harness's own models.
    provider_id TEXT NOT NULL,
    -- The name the user gave it; NULL for the one made from its provider.
    name TEXT,
    -- Whether the new session menus list it.
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    -- The model and effort level its sessions start with; NULL for the harness's default.
    model TEXT,
    effort TEXT,
    -- A JSON array of the arguments added to the end of its sessions' own.
    extra_args TEXT NOT NULL DEFAULT '[]',
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- The models of its provider Claude Code's roles run on (see version 13).
    model_map TEXT NOT NULL DEFAULT '{}'
  ) STRICT;

  INSERT INTO agents_17 (
    id, harness, provider_id, name, enabled, model, effort, extra_args, created_at, model_map
  )
  SELECT id, harness, provider_id, name, enabled, model, effort, extra_args, created_at, model_map
  FROM agents;

  DROP TABLE agents;
  ALTER TABLE agents_17 RENAME TO agents;
  `,
  // 18: issues without labels, sub-issues, dependencies or the activity of their labels.
  `
  -- Each table goes before those it refers to, and its indexes with it.
  DROP TABLE issue_labels;
  DROP TABLE label_events;
  DROP TABLE labels;
  DROP TABLE label_groups;
  DROP TABLE issue_dependencies;
  DROP TABLE sub_issues;
  `,
  // 19: the branch an issue's worktree is made on, and the worktrees Hoot
  // made for issues, which it no longer tells by their branches' names.
  `
  -- The branch the worktree of an issue is made on, as the agent that wrote
  -- the issue named it; NULL for none, which makes it issue- and its number.
  ALTER TABLE issues ADD COLUMN branch TEXT CHECK (branch <> '');

  -- SQLite changes a column's constraints only by making the table again:
  -- the worktrees made for issues have no name, but the issue.
  CREATE TABLE worktrees_19 (
    -- The root directory, as Git records it.
    path TEXT PRIMARY KEY,
    -- The root of the project whose repository the worktree belongs to.
    project_root TEXT NOT NULL,
    -- The name the New Worktree dialog gave it; NULL for one made for an issue.
    name TEXT CHECK (name <> ''),
    -- The issue it was made for; NULL for one made with the dialog. Not a
    -- reference: the issue may be deleted, and its number is never given again.
    issue_id INTEGER,
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    CHECK (name IS NOT NULL OR issue_id IS NOT NULL)
  ) STRICT;

  INSERT INTO worktrees_19 (path, project_root, name, issue_id, created_at)
  SELECT path, project_root, name, NULL, created_at FROM worktrees;

  DROP TABLE worktrees;
  ALTER TABLE worktrees_19 RENAME TO worktrees;
  CREATE INDEX worktrees_by_project ON worktrees (project_root, created_at);
  `,
  // 20: the Tasks page's queue, which the window kept until now, so that the
  // phones paired with this computer see it and add to it too.
  `
  -- The issues added to the queue, each waiting for the agent it was added
  -- for until that agent is started on it. Deleting the issue takes it out.
  CREATE TABLE work_queue (
    issue_id INTEGER PRIMARY KEY REFERENCES issues (id) ON DELETE CASCADE,
    -- The agent, as it was when picked, which its row shows also once the
    -- agent is gone: its id, its name, its harness and its provider.
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    harness TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    -- When it was added, in milliseconds since the Unix epoch, which orders
    -- the issues of one priority.
    queued_at INTEGER NOT NULL
  ) STRICT;
  `,
  // 21: issues without the backlog status.
  `
  -- An issue in the backlog is to do now, which is where new issues start.
  -- SQLite changes a CHECK only by making the table again: issues is made
  -- anew with the statuses it has, in their order, and takes the rows of the
  -- old, with the backlog as To Do.
  --
  -- Dropping issues would take the queue's rows with it, as they refer to it
  -- with ON DELETE CASCADE, so the queue is kept aside first, without that
  -- reference, and put back once issues is made.
  CREATE TABLE work_queue_21 (
    issue_id INTEGER PRIMARY KEY,
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    harness TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    queued_at INTEGER NOT NULL
  ) STRICT;

  INSERT INTO work_queue_21 (issue_id, agent_id, agent_name, harness, provider_id, queued_at)
  SELECT issue_id, agent_id, agent_name, harness, provider_id, queued_at FROM work_queue;

  DROP TABLE work_queue;

  CREATE TABLE issues_21 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    -- The project it belongs to; NULL for none.
    project_id INTEGER REFERENCES projects (id),
    title TEXT NOT NULL CHECK (title <> ''),
    -- Markdown; may be empty.
    description TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'done', 'canceled')),
    -- 0 for none, then 1 (urgent) to 4 (low).
    priority INTEGER NOT NULL CHECK (priority BETWEEN 0 AND 4),
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- When the issue last became done or canceled, in milliseconds since the
    -- Unix epoch; NULL while it is neither.
    completed_at INTEGER,
    -- The branch the worktree of an issue is made on (see version 19).
    branch TEXT CHECK (branch <> ''),
    CHECK ((completed_at IS NOT NULL) = (status IN ('done', 'canceled')))
  ) STRICT;

  INSERT INTO issues_21 (id, project_id, title, description, status, priority, created_at,
      completed_at, branch)
  SELECT id, project_id, title, description,
    CASE status WHEN 'backlog' THEN 'todo' ELSE status END,
    priority, created_at, completed_at, branch
  FROM issues;

  -- The numbers issued stay issued, even those of deleted issues.
  INSERT INTO sqlite_sequence (name, seq)
    SELECT 'issues_21', seq FROM sqlite_sequence
    WHERE name = 'issues'
      AND seq > 0
      AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'issues_21');
  UPDATE sqlite_sequence
    SET seq = (SELECT seq FROM sqlite_sequence WHERE name = 'issues')
    WHERE name = 'issues_21'
      AND seq < (SELECT seq FROM sqlite_sequence WHERE name = 'issues');

  DROP TABLE issues;
  ALTER TABLE issues_21 RENAME TO issues;
  CREATE INDEX issues_by_project ON issues (project_id);

  CREATE TABLE work_queue (
    -- The issues added to the queue, each waiting for the agent it was added
    -- for until that agent is started on it. Deleting the issue takes it out.
    issue_id INTEGER PRIMARY KEY REFERENCES issues (id) ON DELETE CASCADE,
    -- The agent, as it was when picked, which its row shows also once the
    -- agent is gone: its id, its name, its harness and its provider.
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    harness TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    -- When it was added, in milliseconds since the Unix epoch, which orders
    -- the issues of one priority.
    queued_at INTEGER NOT NULL
  ) STRICT;

  INSERT INTO work_queue (issue_id, agent_id, agent_name, harness, provider_id, queued_at)
  SELECT issue_id, agent_id, agent_name, harness, provider_id, queued_at FROM work_queue_21;

  DROP TABLE work_queue_21;
  `,
  // 22: the names the user gives projects.
  `
  -- The name typed for the project as it was created; NULL for none, when it
  -- goes by its folder's.
  ALTER TABLE projects ADD COLUMN name TEXT CHECK (name <> '');
  `,
  // 23: the icons the user picks for projects.
  `
  -- A JSON object: the icon picked for the project, such as
  -- {"kind":"emoji","emoji":"🚀"}; NULL for none, when it shows a plain folder.
  ALTER TABLE projects ADD COLUMN icon TEXT;
  `,
  // 24: routines as scheduled tasks, which also run by themselves, and their runs.
  `
  -- The routines there are have no schedule: they run only as the user has
  -- them run, as before.
  ALTER TABLE routines RENAME TO scheduled_tasks;
  DROP INDEX routines_by_project;
  CREATE INDEX scheduled_tasks_by_project ON scheduled_tasks (project_id);

  -- When it runs: a cron expression of five fields, in the computer's local
  -- time; NULL for one that runs only as the user has it run.
  ALTER TABLE scheduled_tasks ADD COLUMN schedule TEXT CHECK (schedule <> '');
  -- Whether it does not run on its schedule for now.
  ALTER TABLE scheduled_tasks ADD COLUMN paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1));
  -- Up to when its schedule has been followed, in milliseconds since the Unix
  -- epoch: the times it was to run at until then are over.
  ALTER TABLE scheduled_tasks ADD COLUMN followed_until INTEGER NOT NULL DEFAULT 0;

  -- The latest runs of each scheduled task, which go with it.
  CREATE TABLE scheduled_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES scheduled_tasks (id) ON DELETE CASCADE,
    -- When it started, or would have, in milliseconds since the Unix epoch.
    at INTEGER NOT NULL,
    -- Its session started; the one before still went on; or it could not start.
    outcome TEXT NOT NULL CHECK (outcome IN ('started', 'skipped', 'failed')),
    -- The saved session it started. Not a reference: that may be deleted.
    session_id TEXT,
    -- Why it failed, or what to know of the worktree it started in.
    message TEXT,
    -- Whether its session is left as it is once the task runs again: a window
    -- showed it, or Hoot put it away already.
    settled INTEGER NOT NULL DEFAULT 0 CHECK (settled IN (0, 1))
  ) STRICT;

  CREATE INDEX scheduled_runs_by_task ON scheduled_runs (task_id, id);

  -- Of the runs until now, only when each routine's last one was is known.
  INSERT INTO scheduled_runs (task_id, at, outcome)
    SELECT id, last_run_at, 'started' FROM scheduled_tasks
    WHERE last_run_at IS NOT NULL ORDER BY id;
  `,
  // 25: DeepSeek Harness among the harnesses of chats, saved sessions and agents.
  `
  -- SQLite changes a CHECK only by making the table again: each is made anew
  -- with the columns it has, in their order, and takes the rows of the old.
  CREATE TABLE chats_25 (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    tool_id TEXT NOT NULL CHECK (
      tool_id IN ('claude', 'codex', 'opencode', 'antigravity', 'pi', 'deepseek')
    ),
    -- The folder its agent runs in, which Hoot creates.
    folder TEXT NOT NULL,
    -- The agent's own id of the conversation; NULL until Hoot learns it.
    conversation_id TEXT,
    -- The last terminal title the agent set in the conversation; may be empty.
    title TEXT NOT NULL DEFAULT '',
    -- The name the user gave it; NULL while it has none.
    custom_name TEXT,
    -- Whether the conversation has been sent a message.
    has_messages INTEGER NOT NULL DEFAULT 0 CHECK (has_messages IN (0, 1)),
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- When the chat was last opened, which orders the sidebar's Chats group.
    opened_at INTEGER NOT NULL,
    -- For a saved session, its project and worktree (see version 7).
    project_root TEXT,
    worktree_path TEXT,
    -- When the user deleted it (see version 8).
    deleted_at INTEGER,
    -- Whether the agent reported its conversation (see version 9).
    conversation_reported INTEGER NOT NULL DEFAULT 0 CHECK (conversation_reported IN (0, 1)),
    -- The run Hoot has not seen end (see version 10).
    unreported_run_started_at INTEGER,
    -- Its provider, model and agent (see version 11).
    provider_id TEXT,
    model TEXT,
    agent_id TEXT,
    -- When the user archived it (see version 14).
    archived_at INTEGER
  ) STRICT;

  INSERT INTO chats_25 (
    id, tool_id, folder, conversation_id, title, custom_name, has_messages, created_at,
    opened_at, project_root, worktree_path, deleted_at, conversation_reported,
    unreported_run_started_at, provider_id, model, agent_id, archived_at
  )
  SELECT
    id, tool_id, folder, conversation_id, title, custom_name, has_messages, created_at,
    opened_at, project_root, worktree_path, deleted_at, conversation_reported,
    unreported_run_started_at, provider_id, model, agent_id, archived_at
  FROM chats;

  DROP TABLE chats;
  ALTER TABLE chats_25 RENAME TO chats;
  CREATE INDEX chats_by_opened ON chats (opened_at DESC, created_at DESC);
  CREATE INDEX chats_by_worktree ON chats (worktree_path, created_at);

  CREATE TABLE agents_25 (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    harness TEXT NOT NULL CHECK (
      harness IN ('claude', 'codex', 'opencode', 'antigravity', 'pi', 'deepseek')
    ),
    -- A row of providers, or the id of the harness's own models.
    provider_id TEXT NOT NULL,
    -- The name the user gave it; NULL for the one made from its provider.
    name TEXT,
    -- Whether the new session menus list it.
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    -- The model and effort level its sessions start with; NULL for the harness's default.
    model TEXT,
    effort TEXT,
    -- A JSON array of the arguments added to the end of its sessions' own.
    extra_args TEXT NOT NULL DEFAULT '[]',
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- The models of its provider Claude Code's roles run on (see version 13).
    model_map TEXT NOT NULL DEFAULT '{}'
  ) STRICT;

  INSERT INTO agents_25 (
    id, harness, provider_id, name, enabled, model, effort, extra_args, created_at, model_map
  )
  SELECT id, harness, provider_id, name, enabled, model, effort, extra_args, created_at, model_map
  FROM agents;

  DROP TABLE agents;
  ALTER TABLE agents_25 RENAME TO agents;
  `,
  // 26: the agents in the user's order, and the harnesses Hoot makes no agent
  // for by itself any more.
  `
  -- Where the agent is in the list, which is ordered by it. A new session
  -- starts with the first that can be used.
  ALTER TABLE agents ADD COLUMN list_position INTEGER NOT NULL DEFAULT 0;
  -- Those there are, as the menus listed them: by their harnesses, those of a
  -- harness in the order they were made.
  UPDATE agents SET list_position = listed.position
  FROM (
    SELECT id, row_number() OVER (
      ORDER BY CASE harness
        WHEN 'claude' THEN 0 WHEN 'codex' THEN 1 WHEN 'opencode' THEN 2
        WHEN 'antigravity' THEN 3 WHEN 'pi' THEN 4 ELSE 5
      END, created_at, rowid
    ) - 1 AS position
    FROM agents
  ) AS listed
  WHERE listed.id = agents.id;

  -- The harnesses found installed, each given an agent then unless it had one.
  CREATE TABLE seen_harnesses (
    id TEXT PRIMARY KEY
  ) STRICT;
  `,
  // 27: the effort level a chat or saved session runs at.
  `
  -- The effort level it runs at, once picked for the session; NULL for its
  -- agent's effort level, or the harness's default.
  ALTER TABLE chats ADD COLUMN effort TEXT;
  `,
  // 28: Grok Build among the harnesses of chats, saved sessions and agents.
  `
  -- SQLite changes a CHECK only by making the table again: each is made anew
  -- with the columns it has, in their order, and takes the rows of the old.
  CREATE TABLE chats_28 (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    tool_id TEXT NOT NULL CHECK (
      tool_id IN ('claude', 'codex', 'opencode', 'antigravity', 'pi', 'deepseek', 'grok')
    ),
    -- The folder its agent runs in, which Hoot creates.
    folder TEXT NOT NULL,
    -- The agent's own id of the conversation; NULL until Hoot learns it.
    conversation_id TEXT,
    -- The last terminal title the agent set in the conversation; may be empty.
    title TEXT NOT NULL DEFAULT '',
    -- The name the user gave it; NULL while it has none.
    custom_name TEXT,
    -- Whether the conversation has been sent a message.
    has_messages INTEGER NOT NULL DEFAULT 0 CHECK (has_messages IN (0, 1)),
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- When the chat was last opened, which orders the sidebar's Chats group.
    opened_at INTEGER NOT NULL,
    -- For a saved session, its project and worktree (see version 7).
    project_root TEXT,
    worktree_path TEXT,
    -- When the user deleted it (see version 8).
    deleted_at INTEGER,
    -- Whether the agent reported its conversation (see version 9).
    conversation_reported INTEGER NOT NULL DEFAULT 0 CHECK (conversation_reported IN (0, 1)),
    -- The run Hoot has not seen end (see version 10).
    unreported_run_started_at INTEGER,
    -- Its provider, model and agent (see version 11).
    provider_id TEXT,
    model TEXT,
    agent_id TEXT,
    -- When the user archived it (see version 14).
    archived_at INTEGER,
    -- The effort level it runs at (see version 27).
    effort TEXT
  ) STRICT;

  INSERT INTO chats_28 (
    id, tool_id, folder, conversation_id, title, custom_name, has_messages, created_at,
    opened_at, project_root, worktree_path, deleted_at, conversation_reported,
    unreported_run_started_at, provider_id, model, agent_id, archived_at, effort
  )
  SELECT
    id, tool_id, folder, conversation_id, title, custom_name, has_messages, created_at,
    opened_at, project_root, worktree_path, deleted_at, conversation_reported,
    unreported_run_started_at, provider_id, model, agent_id, archived_at, effort
  FROM chats;

  DROP TABLE chats;
  ALTER TABLE chats_28 RENAME TO chats;
  CREATE INDEX chats_by_opened ON chats (opened_at DESC, created_at DESC);
  CREATE INDEX chats_by_worktree ON chats (worktree_path, created_at);

  CREATE TABLE agents_28 (
    -- A UUID that Hoot picks.
    id TEXT PRIMARY KEY,
    harness TEXT NOT NULL CHECK (
      harness IN ('claude', 'codex', 'opencode', 'antigravity', 'pi', 'deepseek', 'grok')
    ),
    -- A row of providers, or the id of the harness's own models.
    provider_id TEXT NOT NULL,
    -- The name the user gave it; NULL for the one made from its provider.
    name TEXT,
    -- Whether the new session menus list it.
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    -- The model and effort level its sessions start with; NULL for the harness's default.
    model TEXT,
    effort TEXT,
    -- A JSON array of the arguments added to the end of its sessions' own.
    extra_args TEXT NOT NULL DEFAULT '[]',
    -- Milliseconds since the Unix epoch.
    created_at INTEGER NOT NULL,
    -- The models of its provider Claude Code's roles run on (see version 13).
    model_map TEXT NOT NULL DEFAULT '{}',
    -- Where the agent is in the list (see version 26).
    list_position INTEGER NOT NULL DEFAULT 0
  ) STRICT;

  INSERT INTO agents_28 (
    id, harness, provider_id, name, enabled, model, effort, extra_args, created_at, model_map,
    list_position
  )
  SELECT
    id, harness, provider_id, name, enabled, model, effort, extra_args, created_at, model_map,
    list_position
  FROM agents;

  DROP TABLE agents;
  ALTER TABLE agents_28 RENAME TO agents;
  `,
]
