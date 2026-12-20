import { parseRemoteId } from './remote'

/** Where an issue is in its life, in the order of its workflow. */
export const ISSUE_STATUSES = ['todo', 'in_progress', 'done', 'canceled'] as const
export type IssueStatus = (typeof ISSUE_STATUSES)[number]

/** How urgent an issue is, numbered as Linear does: 0 for none, then urgent (1) to low (4). */
export const ISSUE_PRIORITIES = [0, 1, 2, 3, 4] as const
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number]

/** How the interface writes each status. */
export const STATUS_LABELS: Readonly<Record<IssueStatus, string>> = {
  todo: 'Todo',
  in_progress: 'In Progress',
  done: 'Done',
  canceled: 'Canceled',
}

/** How the interface writes each priority. */
export const PRIORITY_LABELS: Readonly<Record<IssuePriority, string>> = {
  0: 'No priority',
  1: 'Urgent',
  2: 'High',
  3: 'Medium',
  4: 'Low',
}

/** A note of what to do, or of what went wrong, in a project or in none yet. */
export interface Issue {
  /**
   * Also its number, as in `#12`: from 1 in the order the issues were
   * created. Never given again, not even once the issue is deleted, and the
   * same whichever project the issue is in.
   */
  id: number
  /** The id of the project it belongs to, or `null` for none. */
  projectId: number | null
  title: string
  /** Markdown; may be empty. */
  description: string
  status: IssueStatus
  priority: IssuePriority
  /** When it was created, in milliseconds since the Unix epoch. */
  createdAt: number
  /** When it last became done or canceled, in milliseconds since the Unix epoch; `null` while it is neither. */
  completedAt: number | null
  /**
   * The branch its worktree is made on, as the agent that wrote it named it,
   * such as `fix/login-error` (see `issueBranchOf`); `null` for none, which
   * makes it `issue-` and its number.
   */
  branch: string | null
}

/** The longest title and description Hoot saves, in UTF-16 code units. */
export const ISSUE_TITLE_MAX_LENGTH = 10_000
export const ISSUE_DESCRIPTION_MAX_LENGTH = 1_000_000

/** The title saved for what was entered: without whitespace around it. Empty when there is none. */
export function issueTitle(entered: string): string {
  return entered.trim()
}

/** A title as the title fields take it, typed or pasted: on one line, each line break a space. */
export function oneLineTitle(text: string): string {
  return text.replace(/\r\n?|\n/g, ' ')
}

export interface NewIssue {
  /** The project it is to belong to, which must be in the list, or `null` for none. */
  projectId: number | null
  /** As entered; saved without the whitespace around it, and must not be empty then. */
  title: string
  description: string
  status: IssueStatus
  priority: IssuePriority
  /** Its branch (see `Issue.branch`), which must be one an issue keeps as it is; none when left out. */
  branch?: string | null
}

/**
 * What changes about an issue; what is left out stays as it is. A title is
 * saved without the whitespace around it, and must not be empty then; a
 * project must be in the list, and `null` takes the issue out of its project.
 */
export type IssueChanges = Partial<
  Pick<Issue, 'title' | 'description' | 'status' | 'priority' | 'projectId'>
>

export type IssueResult = { ok: true; issue: Issue } | { ok: false; message: string }

/** Whether issues in a status are completed: done, or canceled. */
export function isCompleted(status: IssueStatus): boolean {
  return status === 'done' || status === 'canceled'
}

/** Whether an issue is still to be dealt with: neither done nor canceled. */
export function isIssueOpen(issue: Pick<Issue, 'status'>): boolean {
  return !isCompleted(issue.status)
}

/**
 * The status of an issue once work on it has started, that is once a session
 * started for it runs: In Progress for an issue to do, and any other status
 * as it is.
 */
export function statusOnceStarted(status: IssueStatus): IssueStatus {
  return status === 'todo' ? 'in_progress' : status
}

/**
 * The status of an issue once the work on it was thrown away, as when its
 * worktree is deleted without being merged: To Do for an issue in progress,
 * which no one works on any longer, and any other status as it is.
 */
export function statusOnceDiscarded(status: IssueStatus): IssueStatus {
  return status === 'in_progress' ? 'todo' : status
}

/**
 * The statuses in the order a list of issues shows them, as Linear's lists
 * do: the closest to done first, then the done and the canceled issues.
 */
export const STATUS_GROUP_ORDER: readonly IssueStatus[] = [
  'in_progress',
  'todo',
  'done',
  'canceled',
]

/** Urgent first and no priority last. */
function priorityRank(priority: IssuePriority): number {
  return priority === 0 ? ISSUE_PRIORITIES.length : priority
}

/**
 * The order of the issues in a status group: completed issues the most
 * recently completed first; the others by priority, urgent first and those
 * without one last, then newest first.
 */
export function compareInGroup(a: Issue, b: Issue): number {
  if (isCompleted(a.status) && isCompleted(b.status)) {
    return (b.completedAt ?? 0) - (a.completedAt ?? 0) || b.id - a.id
  }
  return (
    priorityRank(a.priority) - priorityRank(b.priority) || b.createdAt - a.createdAt || b.id - a.id
  )
}

/** The issues one after another, in the order a list of issues shows them. */
export function listOrder<T extends Issue>(issues: readonly T[]): T[] {
  return STATUS_GROUP_ORDER.flatMap((status) =>
    issues.filter((issue) => issue.status === status).toSorted(compareInGroup),
  )
}

/**
 * How an issue is referred to: `#` and its number, such as `#12`; for
 * another computer's issue, the number it has there.
 */
export function issueIdentifier(id: number): string {
  return `#${parseRemoteId(id)?.id ?? id}`
}

/**
 * The first message sent to an agent when an issue is handed to it in a new
 * worktree: its title as a Markdown heading, followed by its description
 * after a blank line, if any. Starting with `# `, the text never starts as a
 * command or a mode of the agent's input would, such as `/` or `!`.
 */
export function issueFirstMessage(issue: Pick<Issue, 'title' | 'description'>): string {
  const head = `# ${issue.title}`
  const description = issue.description.trim()
  return description === '' ? head : `${head}\n\n${description}`
}
