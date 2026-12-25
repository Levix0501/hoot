import type { Messages } from '../../shared/i18n/messages'
import type { Project } from '../../shared/ipc'
import type { Routine } from '../../shared/routines'

/** Selected scope in the Routines filter bar: all routines, or a single project id. */
export type RoutineScope = 'all' | number

export type RoutineScopeKind = 'all' | 'project'

export interface RoutineScopeOption {
  value: RoutineScope
  label: string
  kind: RoutineScopeKind
  count: number
}

/** Falls back to `'all'` when the currently selected project no longer exists. */
export function resolveRoutineScope(
  scope: RoutineScope,
  projects: readonly Pick<Project, 'id'>[],
): RoutineScope {
  if (typeof scope === 'number' && !projects.some((project) => project.id === scope)) {
    return 'all'
  }
  return scope
}

/** Builds ordered scope options (all scopes, then the projects in sidebar order) with routine counts. */
export function buildRoutineScopeOptions(
  projects: readonly Pick<Project, 'id' | 'name'>[],
  routines: readonly Pick<Routine, 'projectId'>[],
  { routines: labels }: Messages,
): RoutineScopeOption[] {
  const counts = new Map<number | null, number>()
  for (const routine of routines) {
    counts.set(routine.projectId, (counts.get(routine.projectId) ?? 0) + 1)
  }

  return [
    { value: 'all', label: labels.allScopes, kind: 'all', count: routines.length },
    ...projects.map((project) => ({
      value: project.id,
      label: project.name,
      kind: 'project' as const,
      count: counts.get(project.id) ?? 0,
    })),
  ]
}

/** Stable string key for a {@link RoutineScope} (`'all'`, or `'project:<id>'`). */
export function routineScopeKey(scope: RoutineScope): string {
  return scope === 'all' ? scope : `project:${scope}`
}
