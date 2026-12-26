import type { SavedSessionInfo } from './chats'
import { currentLanguage } from './i18n/messages'
import { scheduleProblem } from './schedule'
import { searchable } from './search'

/**
 * Where a scheduled task launches its session: in the project's own folder
 * (`local`), or in a fresh Git worktree (`worktree`).
 */
export const SCHEDULED_TASK_TARGETS = ['local', 'worktree'] as const
export type ScheduledTaskTarget = (typeof SCHEDULED_TASK_TARGETS)[number]

/** How many of its latest runs a scheduled task keeps. */
export const KEPT_RUNS = 50

/** How a run went: its session started, it was left out as the one before still went on, or it failed. */
export const RUN_OUTCOMES = ['started', 'skipped', 'failed'] as const

/** A run of a scheduled task, on its schedule or as the user had it run. */
export interface ScheduledRun {
  id: number
  /** When it started, or would have, in milliseconds since the Unix epoch. */
  at: number
  outcome: (typeof RUN_OUTCOMES)[number]
  /** The saved session it started, by its id, which may be gone since; `null` for none. */
  sessionId: string | null
  /** Why it failed, or what to know of the worktree it started in; `null` for nothing. */
  message: string | null
}

/** Instructions that Hoot hands to an agent on a schedule, or whenever the user has them run. */
export interface ScheduledTask {
  id: number
  name: string
  /** Instructions sent to the agent as the session's first message. */
  prompt: string
  /**
   * Project id the task belongs to and runs in, or `null` for one made
   * without a project, as earlier versions of Hoot could, which does not run
   * until it is given one.
   */
  projectId: number | null
  /** Session location when `projectId !== null`. */
  target: ScheduledTaskTarget
  /** Configured Hoot agent id, or `null` to use the current default agent. */
  agentId: string | null
  /** When it runs (see `schedule.ts`), by the clock of its computer; `null` for only when the user has it run. */
  schedule: string | null
  /** Whether it does not run on its schedule for now. */
  paused: boolean
  /** When it runs next, in Unix ms; `null` while it does not run by itself. */
  nextRunAt: number | null
  /** Whether earlier versions of Hoot, connected to this one, list it before the others. */
  pinned: boolean
  /** Its latest runs, last first (see `KEPT_RUNS`). */
  runs: ScheduledRun[]
  /** Unix ms timestamp of the most recent run that started, or `null` before the first. */
  lastRunAt: number | null
  createdAt: number
  updatedAt: number
}

/** What a scheduled task is made with. */
export type ScheduledTaskDraft = Pick<
  ScheduledTask,
  'name' | 'prompt' | 'projectId' | 'target' | 'agentId' | 'schedule'
> &
  Partial<Pick<ScheduledTask, 'pinned'>>

export type ScheduledTaskChanges = Partial<ScheduledTaskDraft & Pick<ScheduledTask, 'paused'>>

/** A scheduled task created, changed, or duplicated, or why not. */
export type ScheduledTaskResult = { ok: true; task: ScheduledTask } | { ok: false; message: string }

/** Whether a scheduled task was deleted, or why not. */
export type DeleteScheduledTaskResult = { ok: true } | { ok: false; message: string }

/** Request to run a scheduled task now, with a resolved Hoot agent. */
export interface RunScheduledTaskRequest {
  taskId: number
  agentId: string
}

/**
 * Outcome of running a scheduled task now: the saved session made for the
 * run, which the window starts, and the updated task.
 */
export type RunScheduledTaskResult =
  | {
      ok: true
      session: SavedSessionInfo
      worktreePath: string | null
      branch: string | null
      warning: string | null
      task: ScheduledTask
    }
  | { ok: false; message: string }

export const SCHEDULED_TASK_NAME_MAX_LENGTH = 120
export const SCHEDULED_TASK_PROMPT_MAX_LENGTH = 200_000

/** Trims a scheduled task's name and collapses line breaks into spaces. */
export function normalizeScheduledTaskName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, SCHEDULED_TASK_NAME_MAX_LENGTH)
}

/**
 * A scheduled task's prompt as its form shows it, line by line: the editor of
 * earlier versions of Hoot wrote a line break as `<br>`.
 */
export function promptText(prompt: string): string {
  return prompt
    .replace(/\r\n?/g, '\n')
    .replace(/(?<![\\`])<br\s*\/?>\n?/gi, '\n')
    .trim()
}

/** The start of a prompt, for where only a few lines of it show: without blank lines. */
export function promptPreview(prompt: string): string {
  return promptText(prompt).replace(/\s*\n\s*/g, '\n')
}

/** Whether a scheduled task's draft has enough information to be saved. */
export function isScheduledTaskValid(
  draft: Pick<ScheduledTaskDraft, 'name' | 'prompt' | 'schedule'>,
): boolean {
  return (
    normalizeScheduledTaskName(draft.name) !== '' &&
    draft.prompt.trim() !== '' &&
    (draft.schedule === null || scheduleProblem(draft.schedule) === null)
  )
}

/** Whether a scheduled task runs by itself: on its schedule, which is not paused, or only as the user has it run. */
export type ScheduledTaskStatus = 'active' | 'paused' | 'manual'

export function scheduledTaskStatus(
  task: Pick<ScheduledTask, 'schedule' | 'paused'>,
): ScheduledTaskStatus {
  if (task.schedule === null) return 'manual'
  return task.paused ? 'paused' : 'active'
}

export interface ScheduledTaskFilter {
  /** Those that run by themselves, or those paused; `null` for all. */
  status: 'active' | 'paused' | null
  query: string
}

/** Filters scheduled tasks by their status and a free-text query. */
export function filterScheduledTasks(
  tasks: readonly ScheduledTask[],
  filter: ScheduledTaskFilter,
): ScheduledTask[] {
  const query = searchable(filter.query.trim())
  return tasks.filter(
    (task) =>
      (filter.status === null || scheduledTaskStatus(task) === filter.status) &&
      (query === '' || searchable(`${task.name}\n${task.prompt}`).includes(query)),
  )
}

/** What the scheduled tasks are listed by: when they run next, or their names. */
export const SCHEDULED_TASK_ORDERS = ['next-run', 'name'] as const
export type ScheduledTaskOrder = (typeof SCHEDULED_TASK_ORDERS)[number]

/**
 * Sorts scheduled tasks by their names, or with those that run next first;
 * then those that do not run by themselves come last, the ones run or
 * changed last first.
 */
export function sortScheduledTasks(
  tasks: readonly ScheduledTask[],
  order: ScheduledTaskOrder,
): ScheduledTask[] {
  if (order === 'name') {
    const { compare } = new Intl.Collator(currentLanguage(), { numeric: true })
    return tasks.toSorted((a, b) => compare(a.name, b.name) || a.id - b.id)
  }
  const touchedAt = (task: ScheduledTask) => Math.max(task.lastRunAt ?? 0, task.updatedAt)
  return tasks.toSorted((a, b) => {
    const aNext = a.nextRunAt ?? Infinity
    const bNext = b.nextRunAt ?? Infinity
    if (aNext !== bNext) return aNext - bNext
    return touchedAt(b) - touchedAt(a) || a.id - b.id
  })
}
