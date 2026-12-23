import type { Messages } from '../../shared/i18n/messages'
import {
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  type IssuePriority,
  type IssueStatus,
} from '../../shared/issues'

/** A value of an issue's property, as pickers and menus offer it. */
export interface PropertyOption<T> {
  value: T
  label: string
  /** The digit that picks it while a picker or menu of the property is open, if any. */
  shortcut?: string
}

/** The statuses, in the order of their workflow, each picked by its own number. */
export function statusOptions({ issues }: Messages): PropertyOption<IssueStatus>[] {
  return ISSUE_STATUSES.map((value, index) => ({
    value,
    label: issues.statuses[value],
    shortcut: String(index + 1),
  }))
}

/** The priorities, none first, each picked by its own number. */
export function priorityOptions({ issues }: Messages): PropertyOption<IssuePriority>[] {
  return ISSUE_PRIORITIES.map((value) => ({
    value,
    label: issues.priorities[value],
    shortcut: String(value),
  }))
}

/** The option of the digit typed while a picker of the property is open, if any. */
export function optionOfDigit<T>(
  options: ReadonlyArray<PropertyOption<T>>,
  key: string,
): PropertyOption<T> | null {
  return options.find((option) => option.shortcut === key) ?? null
}
