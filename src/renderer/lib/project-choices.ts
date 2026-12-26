import type { Messages } from '../../shared/i18n/messages'
import { projectLabel, type IssueProject } from './issue-projects'
import type { PropertyOption } from './issue-properties'

/**
 * A project as the project pickers offer it: a project's id, or `null` for
 * no project.
 */
export type ProjectChoice = number | null

/**
 * The choices, in the order they are offered: no project, unless `withNone`
 * is false, as for a scheduled task, which needs one; then the projects in the order
 * given. Another computer's projects are named with the computer's name
 * before them, unless `withComputers` is false, as when they all are of the
 * computer of the issue they are offered for.
 */
export function projectOptions(
  projects: readonly IssueProject[],
  { common }: Messages,
  { withComputers = true, withNone = true }: { withComputers?: boolean; withNone?: boolean } = {},
): PropertyOption<ProjectChoice>[] {
  return [
    ...(withNone ? [{ value: null, label: common.noProject }] : []),
    ...projects.map((project) => ({
      value: project.id,
      label: withComputers ? projectLabel(project) : project.name,
    })),
  ]
}
