import type { IssueNames } from '../../shared/issue-naming'
import { isIssueBranchName, typedIssueBranch } from '../../shared/issue-worktrees'
import { ISSUE_PRIORITIES, type IssuePriority } from '../../shared/issues'

/**
 * A task as it is being written in a project's New task form, before it is
 * added to the queue (see `useNewTask`): what needs doing, in the user's own
 * words, and the names it goes by, which they give it or an agent does.
 */

/** What a draft goes by, which an agent can fill in. */
export interface DraftNames {
  title: string
  /** The branch its worktree is to be made on, as it is typed; blank leaves it to Hoot (see `Issue.branch`). */
  branch: string
  priority: IssuePriority
}

export interface TaskDraft extends DraftNames {
  /** What needs doing: Markdown, with its pictures and videos in it (see `issueMediaReference`). */
  body: string
  /** The project picked for it, by its id; `null` for the page's own. */
  projectId: number | null
  /** What an agent filled in last, which one may fill in anew while it is still there. */
  named: DraftNames
}

const NO_NAMES: DraftNames = { title: '', branch: '', priority: 0 }

/** The draft of a page nothing was written on. */
export const NO_DRAFT: TaskDraft = { ...NO_NAMES, body: '', projectId: null, named: NO_NAMES }

/** The names of a draft an agent may fill in: those the user left blank, or as an agent filled them in. */
export function openNames(draft: TaskDraft): Record<keyof DraftNames, boolean> {
  const { named } = draft
  return {
    title: draft.title.trim() === '' || draft.title === named.title,
    branch: draft.branch.trim() === '' || draft.branch === named.branch,
    priority: draft.priority === 0 || draft.priority === named.priority,
  }
}

/**
 * Whether an agent can name a draft: its title, its branch or its priority is
 * open to it, and something says what the draft is about, be it what was
 * written or a title of the user's own.
 */
export function canName(draft: TaskDraft): boolean {
  const open = openNames(draft)
  return (open.title || open.branch || open.priority) && (draft.body.trim() !== '' || !open.title)
}

/**
 * What an agent's names change on a draft, `now`, from how it was as the
 * agent was asked, `asked`: those that were open to it then and that the
 * user left alone meanwhile, where it gave one.
 */
export function filledIn(asked: TaskDraft, now: TaskDraft, names: IssueNames): Partial<DraftNames> {
  const open = openNames(asked)
  const filled: Partial<DraftNames> = {}
  if (open.title && now.title === asked.title) filled.title = names.title
  if (open.branch && now.branch === asked.branch && names.branch !== null) {
    filled.branch = names.branch
  }
  if (open.priority && now.priority === asked.priority && names.priority !== 0) {
    filled.priority = names.priority
  }
  return filled
}

/** Whether a branch, as it is typed, is one an issue can have, or blank. */
export function branchUsable(typed: string): boolean {
  const branch = typedIssueBranch(typed)
  return branch === '' || isIssueBranchName(branch)
}

/** Whether a draft can be added to the queue: it has a title, and no branch it could not have. */
export function canQueue(draft: TaskDraft): boolean {
  return draft.title.trim() !== '' && branchUsable(draft.branch)
}

/**
 * The project of a draft on the page of the project `pageId`: the one picked,
 * while it is there, else the page's own; `null` where that is not one of
 * `projects`, as another computer's is not.
 */
export function draftProject<Project extends { id: number }>(
  pageId: number,
  draft: TaskDraft,
  projects: readonly Project[],
): Project | null {
  return (
    projects.find((project) => project.id === draft.projectId) ??
    projects.find((project) => project.id === pageId) ??
    null
  )
}

/** The drafts by the ids of the projects whose pages they are on; a page without one has a blank one. */
export type Drafts = Readonly<Record<number, TaskDraft>>

const isBlank = (draft: TaskDraft): boolean =>
  draft.body === '' &&
  draft.title === '' &&
  draft.branch === '' &&
  draft.priority === 0 &&
  draft.projectId === null

/** The drafts with `draft` on the page of the project `pageId`, which has none once it is blank. */
export function withDraft(drafts: Drafts, pageId: number, draft: TaskDraft): Drafts {
  const changed: Record<number, TaskDraft> = { ...drafts }
  if (isBlank(draft)) delete changed[pageId]
  else changed[pageId] = draft
  return changed
}

/** What is kept of the New task forms for the next time Hoot opens. */
export interface KeptDrafts {
  /** The id of the agent picked to name tasks (see `chatAgent`); `null` for none picked. */
  namer: string | null
  /** The id of the agent picked to work on them, likewise. */
  assignee: string | null
  drafts: Drafts
}

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const listOf = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.map(recordOf) : []

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')

const idOf = (value: unknown): number | null => (Number.isSafeInteger(value) ? Number(value) : null)

const agentOf = (value: unknown): string | null => (typeof value === 'string' ? value : null)

function namesFrom(value: unknown): DraftNames {
  const { title, branch, priority } = recordOf(value)
  return {
    title: textOf(title),
    branch: textOf(branch),
    priority: ISSUE_PRIORITIES.find((candidate) => candidate === priority) ?? 0,
  }
}

function draftFrom(value: unknown): TaskDraft {
  const { body, projectId, named } = recordOf(value)
  return {
    ...namesFrom(value),
    body: textOf(body),
    projectId: idOf(projectId),
    named: namesFrom(named),
  }
}

/** What was kept of the New task forms, as far as it is of use. */
export function keptDrafts(value: unknown): KeptDrafts {
  const { namer, assignee, drafts } = recordOf(value)
  let kept: Drafts = {}
  for (const [pageId, draft] of Object.entries(recordOf(drafts))) {
    kept = withDraft(kept, Number(pageId), draftFrom(draft))
  }
  return { namer: agentOf(namer), assignee: agentOf(assignee), drafts: kept }
}

/** A path as code in Markdown, whatever backticks it holds. */
export const pathAsCode = (path: string): string =>
  path.includes('`') ? `\`\` ${path} \`\`` : `\`${path}\``

/**
 * What the page tasks were written on before this one kept, in a chat with
 * an agent and by hand, as drafts: for each project, the task written by
 * hand, else the last one the agent wrote that was not queued yet, else the
 * message that was not sent, with what was attached to either by its path.
 */
export function draftsFromChat(value: unknown): KeptDrafts {
  const chat = recordOf(value)
  const picked = idOf(chat.projectId)
  const withAttached = (text: unknown, attached: unknown): string =>
    [textOf(text).trim(), ...listOf(attached).map((media) => pathAsCode(textOf(media.path)))]
      .filter((part) => part !== '')
      .join('\n\n')
  const written: { pageId: number | null; draft: TaskDraft }[] = [
    { pageId: picked, draft: draftFrom(chat.manual) },
    ...listOf(chat.cards)
      .toReversed()
      .map((card) => ({
        pageId: idOf(card.projectId) ?? picked,
        draft: { ...draftFrom(card), body: withAttached(card.body, card.media), projectId: null },
      })),
    { pageId: picked, draft: { ...NO_DRAFT, body: withAttached(chat.text, chat.composing) } },
  ]
  let drafts: Drafts = {}
  for (const { pageId, draft } of written) {
    if (pageId !== null && drafts[pageId] === undefined) drafts = withDraft(drafts, pageId, draft)
  }
  return { namer: agentOf(chat.writer), assignee: null, drafts }
}
