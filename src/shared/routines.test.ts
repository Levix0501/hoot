import { describe, expect, it } from 'vitest'
import {
  emptyRoutineDraft,
  filterRoutines,
  isRoutineValid,
  normalizeRoutineName,
  routinePromptPreview,
  sortRoutines,
  type Routine,
} from './routines'

function makeRoutine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: 1,
    name: 'Sync mirror',
    prompt: 'Pull upstream/main and push to mirror/main.',
    projectId: 10,
    target: 'local',
    agentId: null,
    pinned: false,
    lastRunAt: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    ...overrides,
  }
}

describe('routines domain helpers', () => {
  it('normalizes names and validates drafts', () => {
    expect(normalizeRoutineName('  Sync\n\tmirror   branch  ')).toBe('Sync mirror branch')
    expect(isRoutineValid(emptyRoutineDraft())).toBe(false)
    expect(isRoutineValid({ name: 'Sync', prompt: '   ' })).toBe(false)
    expect(isRoutineValid({ name: '  ', prompt: 'Run tests' })).toBe(false)
    expect(isRoutineValid({ name: 'Sync', prompt: 'Pull and push' })).toBe(true)
  })

  it('formats Markdown prompts cleanly for card previews', () => {
    expect(routinePromptPreview('hi<br>')).toBe('hi')
    expect(routinePromptPreview('hi<br/>there<br />again')).toBe('hi\nthere\nagain')
    expect(routinePromptPreview('line 1  \nline 2\n\nline 3')).toBe('line 1\nline 2\nline 3')
    expect(routinePromptPreview('literal \\<br> tag')).toBe('literal \\<br> tag')
  })

  it('filters by project, agent, and search query', () => {
    const items = [
      makeRoutine({ id: 1, name: 'Sync mirror', projectId: 10, agentId: 'claude-1' }),
      makeRoutine({ id: 2, name: 'Draft notes', projectId: 20, agentId: null }),
      makeRoutine({
        id: 3,
        name: 'Review diff',
        prompt: 'Check git status before committing.',
        projectId: null,
        agentId: 'codex-1',
      }),
    ]

    expect(filterRoutines(items, { projects: [null] }).map((r) => r.id)).toEqual([3])
    expect(filterRoutines(items, { projects: [10, null] }).map((r) => r.id)).toEqual([1, 3])
    expect(filterRoutines(items, { agent: 'default' }).map((r) => r.id)).toEqual([2])
    expect(filterRoutines(items, { agent: 'claude-1' }).map((r) => r.id)).toEqual([1])
    expect(filterRoutines(items, { query: 'GIT STATUS' }).map((r) => r.id)).toEqual([3])
  })

  it('sorts pinned routines first, then most recently run or updated', () => {
    const items = [
      makeRoutine({ id: 1, pinned: false, updatedAt: 500, lastRunAt: null }),
      makeRoutine({ id: 2, pinned: true, updatedAt: 100, lastRunAt: null }),
      makeRoutine({ id: 3, pinned: false, updatedAt: 200, lastRunAt: 900 }),
      makeRoutine({ id: 4, pinned: true, updatedAt: 300, lastRunAt: 800 }),
    ]

    expect(sortRoutines(items).map((r) => r.id)).toEqual([4, 2, 3, 1])
  })
})
