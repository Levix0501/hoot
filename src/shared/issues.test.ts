import { describe, expect, it } from 'vitest'
import {
  isCompleted,
  isIssueOpen,
  issueFirstMessage,
  issueIdentifier,
  issueTitle,
  listOrder,
  oneLineTitle,
  statusOnceDiscarded,
  statusOnceStarted,
  type Issue,
} from './issues'

function issue(id: number, changes: Partial<Issue>): Issue {
  return {
    id,
    projectId: 1,
    title: `#${id}`,
    description: '',
    status: 'todo',
    priority: 0,
    createdAt: 0,
    completedAt: null,
    branch: null,
    ...changes,
  }
}

describe('issueTitle', () => {
  it('drops the whitespace around a title, and leaves nothing of a blank one', () => {
    expect(issueTitle('  Restore sessions  ')).toBe('Restore sessions')
    expect(issueTitle('\t a  b \n')).toBe('a  b')
    expect(issueTitle(' \t \t')).toBe('')
  })
})

describe('oneLineTitle', () => {
  it('puts a title on one line, each line break a space, and keeps everything else', () => {
    expect(oneLineTitle('Fix\r\nthe\nlogin\rbug')).toBe('Fix the login bug')
    expect(oneLineTitle('\n a\tb \r\n\r\n')).toBe('  a\tb   ')
    expect(oneLineTitle('Restore sessions')).toBe('Restore sessions')
  })
})

describe('isCompleted and isIssueOpen', () => {
  it('count done and canceled issues as completed, and every other as open', () => {
    expect(isCompleted('done')).toBe(true)
    expect(isCompleted('canceled')).toBe(true)
    for (const status of ['todo', 'in_progress'] as const) {
      expect(isCompleted(status)).toBe(false)
      expect(isIssueOpen({ status })).toBe(true)
    }
    expect(isIssueOpen({ status: 'done' })).toBe(false)
  })
})

describe('statusOnceStarted', () => {
  it('puts an issue to do in progress, and leaves every other status', () => {
    expect(statusOnceStarted('todo')).toBe('in_progress')
    expect(statusOnceStarted('in_progress')).toBe('in_progress')
    expect(statusOnceStarted('done')).toBe('done')
    expect(statusOnceStarted('canceled')).toBe('canceled')
  })
})

describe('statusOnceDiscarded', () => {
  it('takes an issue in progress back to to do, and leaves every other status', () => {
    expect(statusOnceDiscarded('in_progress')).toBe('todo')
    expect(statusOnceDiscarded('todo')).toBe('todo')
    expect(statusOnceDiscarded('done')).toBe('done')
    expect(statusOnceDiscarded('canceled')).toBe('canceled')
  })
})

describe('listOrder', () => {
  const issues = [
    issue(1, { status: 'todo', priority: 0, createdAt: 100 }),
    issue(2, { status: 'todo', priority: 3, createdAt: 50 }),
    issue(3, { status: 'todo', priority: 1, createdAt: 10 }),
    issue(4, { status: 'todo', priority: 3, createdAt: 60 }),
    issue(5, { status: 'done', completedAt: 400, priority: 1 }),
    issue(6, { status: 'done', completedAt: 900 }),
    issue(7, { status: 'in_progress' }),
    issue(8, { status: 'canceled', completedAt: 100 }),
    issue(9, { status: 'todo', priority: 0, createdAt: 100 }),
  ]

  it('lists by status, the closest to done first, then done and canceled', () => {
    expect(listOrder(issues).map(({ id }) => id)).toEqual([7, 3, 4, 2, 9, 1, 6, 5, 8])
  })

  it('orders by priority, urgent first and none last, then newest first, then the later created', () => {
    const todo = listOrder(issues).filter((entry) => entry.status === 'todo')
    expect(todo.map(({ id }) => id)).toEqual([3, 4, 2, 9, 1])
  })

  it('orders completed issues by when they were completed, the most recent first', () => {
    const done = listOrder(issues).filter((entry) => entry.status === 'done')
    expect(done.map(({ id }) => id)).toEqual([6, 5])
  })
})

describe('issueIdentifier', () => {
  it('is # and the number, in decimal digits without leading zeros', () => {
    expect(issueIdentifier(1)).toBe('#1')
    expect(issueIdentifier(12)).toBe('#12')
    expect(issueIdentifier(1_000_000)).toBe('#1000000')
  })
})

describe('issueFirstMessage', () => {
  it('joins the heading with the trimmed description after a blank line', () => {
    expect(
      issueFirstMessage({
        title: 'Fix the login button',
        description: '\n  It is cut off.\n\n- On Windows\n',
      }),
    ).toBe('# Fix the login button\n\nIt is cut off.\n\n- On Windows')
  })

  it('uses only the heading when there is no description', () => {
    expect(issueFirstMessage({ title: 'Tidy up', description: '' })).toBe('# Tidy up')
    expect(issueFirstMessage({ title: 'B', description: ' \n\t' })).toBe('# B')
  })

  it('starts with # , whatever the title starts with', () => {
    expect(issueFirstMessage({ title: '/compact the logs', description: '' })).toBe(
      '# /compact the logs',
    )
  })
})
