import { create } from 'zustand'
import type { WorkSections } from './work-items'

/**
 * How the Tasks pages show the work: what is beside their list, which of its
 * groups are folded, and the issue being written in there.
 */

/** What a Tasks page shows beside its list: an issue, by its id, or the form a new task is written in. */
export type ShownTask = number | 'new'

/** A group of the list. */
export type WorkGroup = keyof WorkSections

export interface TasksView {
  /** What each project's page shows, by the project's root; `undefined` until it showed anything. */
  shown: Readonly<Record<string, ShownTask | undefined>>
  /** The issue each project's page showed last, to go back to from the form, by the project's root. */
  lastIssue: Readonly<Record<string, number | undefined>>
  /** The groups folded, on every project's page. */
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
  shown: {},
  lastIssue: {},
  folded: keptFolds(),
  writtenIn: null,
}))

/** Shows an issue, or the form, beside the list of a project's tasks. */
export function showBesideTasks(root: string, shown: ShownTask): void {
  useTasksView.setState((state) => ({
    shown: { ...state.shown, [root]: shown },
    lastIssue: shown === 'new' ? state.lastIssue : { ...state.lastIssue, [root]: shown },
  }))
}

/** Goes back from the form to the issue a project's page showed before it, if any. */
export function leaveTaskForm(root: string): void {
  const { shown, lastIssue } = useTasksView.getState()
  if (shown[root] === 'new') useTasksView.setState({ shown: { ...shown, [root]: lastIssue[root] } })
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
 * What the page of the project whose work is `sections` shows beside its
 * list: what was `picked`, unless it is an issue that left the list, as for
 * another project; else the list's first issue that is not completed, or
 * without one, the form.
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
