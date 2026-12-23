import { describe, expect, it } from 'vitest'
import { en } from '../../shared/i18n/en'
import { buildRoutineScopeOptions, resolveRoutineScope, routineScopeKey } from './routine-scopes'

describe('routine scope helpers', () => {
  const projects = [
    { id: 1, name: 'hoot' },
    { id: 2, name: 'web' },
  ]

  const routines = [{ projectId: 1 }, { projectId: 1 }, { projectId: null }]

  it('builds ordered options with accurate counts', () => {
    expect(buildRoutineScopeOptions(projects, routines, en)).toEqual([
      { value: 'all', label: 'All scopes', kind: 'all', count: 3 },
      { value: 1, label: 'hoot', kind: 'project', count: 2 },
      { value: 2, label: 'web', kind: 'project', count: 0 },
      { value: 'global', label: 'Global', kind: 'global', count: 1 },
    ])
  })

  it('falls back to all when a selected project disappears', () => {
    expect(resolveRoutineScope(1, projects)).toBe(1)
    expect(resolveRoutineScope(99, projects)).toBe('all')
    expect(resolveRoutineScope('global', projects)).toBe('global')
  })

  it('produces stable string keys for scopes', () => {
    expect(routineScopeKey('all')).toBe('all')
    expect(routineScopeKey('global')).toBe('global')
    expect(routineScopeKey(42)).toBe('project:42')
  })
})
