import { parseRemoteId } from './remote'

/** Where an issue is in its life, named after Linear's default workflow. */
export const ISSUE_STATUSES = ['backlog', 'todo', 'in_progress', 'done', 'canceled'] as const
export type IssueStatus = (typeof ISSUE_STATUSES)[number]

/** How urgent an issue is, numbered as Linear does: 0 for none, then urgent (1) to low (4). */
export const ISSUE_PRIORITIES = [0, 1, 2, 3, 4] as const
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number]

/** How the interface writes each status. */
export const STATUS_LABELS: Readonly<Record<IssueStatus, string>> = {
  backlog: 'Backlog',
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

/**
 * The issues the list shows: all of them, the active ones (to do or in
 * progress), or those in the backlog.
 */
export const ISSUE_VIEWS = ['all', 'active', 'backlog'] as const
export type IssueView = (typeof ISSUE_VIEWS)[number]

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
 * started for it runs: In Progress for an issue in the backlog or to do, and
 * any other status as it is.
 */
export function statusOnceStarted(status: IssueStatus): IssueStatus {
  return status === 'backlog' || status === 'todo' ? 'in_progress' : status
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
 * The statuses of the issue list, in the order it shows them, as Linear's
 * lists do: the closest to done first, then the done and the canceled issues.
 */
export const STATUS_GROUP_ORDER: readonly IssueStatus[] = [
  'in_progress',
  'todo',
  'backlog',
  'done',
  'canceled',
]

const VIEW_STATUSES: Record<IssueView, readonly IssueStatus[]> = {
  all: STATUS_GROUP_ORDER,
  active: ['in_progress', 'todo'],
  backlog: ['backlog'],
}

/** Whether a list showing a view shows an issue. */
export function inView(issue: Pick<Issue, 'status'>, view: IssueView): boolean {
  return VIEW_STATUSES[view].includes(issue.status)
}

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

export interface IssueGroup {
  status: IssueStatus
  issues: Issue[]
}

/** The issues a list shows for a view, grouped by status in the list's order; no empty groups. */
export function issueGroups(issues: readonly Issue[], view: IssueView): IssueGroup[] {
  return VIEW_STATUSES[view]
    .map((status) => ({
      status,
      issues: issues.filter((issue) => issue.status === status).toSorted(compareInGroup),
    }))
    .filter((group) => group.issues.length > 0)
}

/** The issues a list shows for a view, one after another, in the order it shows them. */
export function listOrder<T extends Issue>(issues: readonly T[], view: IssueView): T[] {
  return VIEW_STATUSES[view].flatMap((status) =>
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
 * What an issue dropped on an agent's terminal pastes into the agent's
 * input, as separate pastes: its title as a Markdown heading, then its
 * description, if any, after a blank line. Agents take a short paste as it is
 * and fold a long one into a placeholder, such as Claude Code's `[Pasted text
 * #1 +6 lines]`, so the issue shows by its title above the folded
 * description. Starting with `# `, the text never starts as a command or a
 * mode of the agent's input would, such as `/` or `!`.
 */
export function issuePasteParts(issue: Pick<Issue, 'title' | 'description'>): string[] {
  const head = `# ${issue.title}`
  const description = issue.description.trim()
  return description === '' ? [head] : [`${head}\n\n`, description]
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
