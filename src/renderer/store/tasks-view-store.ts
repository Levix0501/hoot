import { create } from 'zustand'
import type { WorkSections } from './work-items'

/**
 * How the Tasks pages show the work, all of them the same: what is beside
 * their list, which of its groups are folded, and the issue being written in
 * there.
 */

/** What a Tasks page shows beside its list: an issue, by its id, or the form a new task is written in. */
export type ShownTask = number | 'new'

/** A group of the list. */
export type WorkGroup = keyof WorkSections

export interface TasksView {
  /** What shows beside the list; `undefined` until anything did. */
  shown: ShownTask | undefined
  /** The issue that showed there last, to go back to from the form; `undefined` for none. */
  lastIssue: number | undefined
  folded: ReadonlySet<WorkGroup>
  /** The issue whose title or description has the keyboard, which the user may be changing; `null` for none. */
  writtenIn: number | null
}

const GROUPS: readonly WorkGroup[] = ['needsYou', 'working', 'queued', 'todo', 'completed']

const FOLDED_KEY = 'hoot.tasks.folded'

/** The groups folded as the user left them; at first, what is completed. */
function keptFolds(): ReadonlySet<WorkGroup> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? 'null')
    if (Array.isArray(kept)) return new Set(GROUPS.filter((group) => kept.includes(group)))
  } catch {
    // As at first.
  }
  return new Set(['completed'])
}

export const useTasksView = create<TasksView>()(() => ({
  shown: undefined,
  lastIssue: undefined,
  folded: keptFolds(),
  writtenIn: null,
}))

/** Shows an issue, or the form, beside the list. */
export function showBesideTasks(shown: ShownTask): void {
  useTasksView.setState(shown === 'new' ? { shown } : { shown, lastIssue: shown })
}

/** Goes back from the form to the issue that showed before it, if any. */
export function leaveTaskForm(): void {
  const { shown, lastIssue } = useTasksView.getState()
  if (shown === 'new') useTasksView.setState({ shown: lastIssue })
}

/** Folds a group of the list, or unfolds it, also for the next time Hoot opens. */
export function foldWorkGroup(group: WorkGroup, fold: boolean): void {
  const { folded } = useTasksView.getState()
  if (folded.has(group) === fold) return
  const next = new Set(GROUPS.filter((each) => (each === group ? fold : folded.has(each))))
  useTasksView.setState({ folded: next })
  try {
    localStorage.setItem(FOLDED_KEY, JSON.stringify([...next]))
  } catch {
    // Keeping it is a convenience.
  }
}

/** Notes the issue the user writes in; `null` once they no longer do. */
export function noteWrittenIn(issueId: number | null): void {
  if (useTasksView.getState().writtenIn !== issueId) useTasksView.setState({ writtenIn: issueId })
}

/**
 * What a page shows beside its list, whose work is `sections`: what was
 * `picked`, unless it is an issue that left the list, as with its project;
 * else the list's first issue that is not completed, or without one, the
 * form.
 */
export function shownBeside(sections: WorkSections, picked: ShownTask | undefined): ShownTask {
  if (picked === 'new') return picked
  const { needsYou, working, queued, todo, completed } = sections
  const open = [...needsYou, ...working, ...queued, ...todo]
  if (picked !== undefined && [...open, ...completed].some(({ issue }) => issue.id === picked)) {
    return picked
  }
  return open[0]?.issue.id ?? 'new'
}
