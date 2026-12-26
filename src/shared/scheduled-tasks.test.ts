import { describe, expect, it } from 'vitest'
import {
  filterScheduledTasks,
  isScheduledTaskValid,
  normalizeScheduledTaskName,
  promptPreview,
  promptText,
  scheduledTaskStatus,
  sortScheduledTasks,
  type ScheduledTask,
} from './scheduled-tasks'

function makeTask(overrides: Partial<ScheduledTask> = {}): ScheduledTask {
  return {
    id: 1,
    name: 'Sync mirror',
    prompt: 'Pull upstream/main and push to mirror/main.',
    projectId: 10,
    target: 'local',
    agentId: null,
    schedule: null,
    paused: false,
    nextRunAt: null,
    pinned: false,
    runs: [],
    lastRunAt: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    ...overrides,
  }
}

const idsOf = (tasks: readonly ScheduledTask[]) => tasks.map((task) => task.id)

describe('scheduled tasks domain helpers', () => {
  it('normalizes names and validates drafts', () => {
    expect(normalizeScheduledTaskName('  Sync\n\tmirror   branch  ')).toBe('Sync mirror branch')
    const draft = { name: 'Sync', prompt: 'Pull and push', schedule: null }
    expect(isScheduledTaskValid(draft)).toBe(true)
    expect(isScheduledTaskValid({ ...draft, prompt: '   ' })).toBe(false)
    expect(isScheduledTaskValid({ ...draft, name: '  ' })).toBe(false)
    expect(isScheduledTaskValid({ ...draft, schedule: '0 9 * * 1-5' })).toBe(true)
    expect(isScheduledTaskValid({ ...draft, schedule: '*/5 * * * *' })).toBe(false)
    expect(isScheduledTaskValid({ ...draft, schedule: '' })).toBe(false)
  })

  it('shows a prompt line by line, and the start of it without blank lines', () => {
    expect(promptText('hi<br>')).toBe('hi')
    expect(promptText('hi<br/>there<br />\nagain\r\n\r\nbye\n')).toBe('hi\nthere\nagain\n\nbye')
    expect(promptText('literal \\<br> and `<br>`')).toBe('literal \\<br> and `<br>`')
    expect(promptPreview('line 1  \nline 2\n\n  line 3<br>line 4')).toBe(
      'line 1\nline 2\nline 3\nline 4',
    )
  })

  it('tells whether a task runs by itself', () => {
    expect(scheduledTaskStatus({ schedule: '0 9 * * *', paused: false })).toBe('active')
    expect(scheduledTaskStatus({ schedule: '0 9 * * *', paused: true })).toBe('paused')
    expect(scheduledTaskStatus({ schedule: null, paused: false })).toBe('manual')
  })

  it('filters by status and search query', () => {
    const tasks = [
      makeTask({ id: 1, name: 'Sync mirror', schedule: '0 9 * * *' }),
      makeTask({ id: 2, name: 'Draft notes', schedule: '0 9 * * *', paused: true }),
      makeTask({ id: 3, name: 'Review diff', prompt: 'Check git status before committing.' }),
    ]
    expect(idsOf(filterScheduledTasks(tasks, { status: null, query: ' ' }))).toEqual([1, 2, 3])
    expect(idsOf(filterScheduledTasks(tasks, { status: 'active', query: '' }))).toEqual([1])
    expect(idsOf(filterScheduledTasks(tasks, { status: 'paused', query: '' }))).toEqual([2])
    expect(idsOf(filterScheduledTasks(tasks, { status: null, query: 'GIT STATUS' }))).toEqual([3])
    expect(filterScheduledTasks(tasks, { status: 'paused', query: 'git status' })).toEqual([])
  })

  it('sorts by the next run, then those run or changed last, or by name', () => {
    const tasks = [
      makeTask({ id: 1, name: 'task 10', updatedAt: 500 }),
      makeTask({ id: 2, name: 'Task 9', pinned: true, updatedAt: 100 }),
      makeTask({ id: 3, name: 'zebra', updatedAt: 200, lastRunAt: 900 }),
      makeTask({ id: 4, name: 'Émile', nextRunAt: 9_000 }),
      makeTask({ id: 5, name: 'apple', nextRunAt: 7_000, updatedAt: 100 }),
    ]
    expect(idsOf(sortScheduledTasks(tasks, 'next-run'))).toEqual([5, 4, 3, 1, 2])
    expect(idsOf(sortScheduledTasks(tasks, 'name'))).toEqual([5, 4, 2, 1, 3])
  })
})
