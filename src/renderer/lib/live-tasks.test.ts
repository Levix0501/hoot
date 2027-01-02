import { describe, expect, it } from 'vitest'
import type { ChatViewItem, ChatViewRow, Todo, ToolCall } from '../../shared/chat-view'
import { antigravityItems } from '../../shared/antigravity-conversation'
import { codexConversationRows, codexItems } from '../../shared/codex-conversation'
import { openCodeItems, openCodeRows } from '../../shared/opencode-conversation'
import { CHAT_READERS } from './chat-readers'
import { liveTaskList, STALE_AFTER_TURNS, TODO_LIST_TOOLS } from './live-tasks'

const todo = (text: string, status: Todo['status']): Todo => ({ text, status })

/** A call as the readers make one, with a `todos` part where `todos` is given. */
function call(name: string, todos: Todo[] | null, rest: Partial<ToolCall> = {}): ToolCall {
  return {
    id: name,
    name,
    subject: '',
    file: null,
    lines: null,
    status: 'done',
    parts: todos === null ? [] : [{ kind: 'todos', todos }],
    ...rest,
  }
}

const callsItem = (...calls: ToolCall[]): ChatViewItem => ({ kind: 'calls', id: 'calls', calls })
const message = (id: string): ChatViewItem => ({ kind: 'message', id, text: 'Go on' })

/** The step a list of these to-dos is at, as the selector picks it. */
function currentOf(todos: Todo[]): Todo | null {
  return liveTaskList([callsItem(call('TodoWrite', todos))])?.current ?? null
}

/** The rows of a tool call of Claude's and what came of it, where `result` is given. */
function claudeTool(id: string, name: string, input: unknown, result?: unknown): ChatViewRow[] {
  return [
    { id: `${id}/use`, role: 'assistant', text: '', uses: [{ id, name, input }] },
    ...(result === undefined
      ? []
      : [
          {
            id: `${id}/result`,
            role: 'user' as const,
            text: '',
            results: [{ id, text: '', isError: false, result }],
          },
        ]),
  ]
}

describe('liveTaskList', () => {
  it('has nothing where no checklist tool showed one', () => {
    expect(liveTaskList([])).toBeNull()
    expect(liveTaskList([message('u1'), { kind: 'prose', id: 'a1', text: 'Hi' }])).toBeNull()
    expect(liveTaskList([callsItem(call('Bash', null))])).toBeNull()
  })

  it('picks the latest snapshot, in the order the calls came', () => {
    const first = call('TodoWrite', [todo('Look', 'now'), todo('Build', 'open')])
    const second = call('TodoWrite', [todo('Look', 'done'), todo('Build', 'now')])
    const tasks = liveTaskList([message('u1'), callsItem(first, second)])
    expect(tasks).toMatchObject({
      done: 1,
      total: 2,
      allDone: false,
      current: { text: 'Build', status: 'now' },
    })
    expect(tasks?.todos).toEqual([todo('Look', 'done'), todo('Build', 'now')])

    const third = call('TodoWrite', [todo('Look', 'done'), todo('Build', 'done')])
    expect(liveTaskList([callsItem(first, second), message('u2'), callsItem(third)])).toMatchObject(
      { done: 2, total: 2, allDone: true, current: null },
    )
  })

  it('reads Claude TodoWrite and the task tools it keeps one thing at a time in', () => {
    const written = claudeTool(
      'w1',
      'TodoWrite',
      {
        todos: [
          { content: 'Look', status: 'in_progress' },
          { content: 'Build', status: 'pending' },
        ],
      },
      { todos: [] },
    )
    const tasks = liveTaskList(CHAT_READERS.claude.items(written, false))
    expect(tasks).toMatchObject({
      done: 0,
      total: 2,
      allDone: false,
      current: { text: 'Look', status: 'now' },
    })
    expect(tasks?.todos.map(({ text, status }) => `${status}:${text}`)).toEqual([
      'now:Look',
      'open:Build',
    ])

    const tasksMade = [
      ...claudeTool(
        't1',
        'TaskCreate',
        { subject: 'Look' },
        { task: { id: '1', subject: 'Look' } },
      ),
      ...claudeTool(
        't2',
        'TaskCreate',
        { subject: 'Build' },
        { task: { id: '2', subject: 'Build' } },
      ),
      ...claudeTool(
        't3',
        'TaskUpdate',
        { taskId: '1', status: 'in_progress' },
        { success: true, taskId: '1' },
      ),
      ...claudeTool(
        't4',
        'TaskUpdate',
        { taskId: '1', status: 'completed' },
        { success: true, taskId: '1' },
      ),
    ]
    expect(liveTaskList(CHAT_READERS.claude.items(tasksMade, false))).toMatchObject({
      done: 1,
      total: 2,
      current: { text: 'Build', status: 'open' },
    })

    const listed = claudeTool(
      'l1',
      'TaskList',
      {},
      {
        tasks: [
          { id: '3', subject: 'Test', status: 'in_progress' },
          { id: '4', subject: 'Ship', status: 'pending' },
        ],
      },
    )
    expect(liveTaskList(CHAT_READERS.claude.items(listed, false))).toMatchObject({
      done: 0,
      total: 2,
      current: { text: 'Test', status: 'now' },
    })

    const deleted = [
      ...claudeTool(
        't1',
        'TaskCreate',
        { subject: 'Look' },
        { task: { id: '1', subject: 'Look' } },
      ),
      ...claudeTool(
        't2',
        'TaskUpdate',
        { taskId: '1', status: 'deleted' },
        { success: true, taskId: '1' },
      ),
    ]
    expect(liveTaskList(CHAT_READERS.claude.items(deleted, false))).toBeNull()
  })

  it('reads Codex Plan snapshots of its to-do list', () => {
    const rows = codexConversationRows([
      {
        id: 'u1',
        status: 'completed',
        items: [
          { type: 'userMessage', id: 'm1', content: [{ type: 'text', text: 'Go' }] },
          {
            type: 'todoList',
            id: 'p1',
            steps: [
              { step: 'Look', status: 'completed' },
              { step: 'Change', status: 'inProgress' },
            ],
          },
        ],
      },
    ])
    const tasks = liveTaskList(codexItems(rows, false))
    expect(tasks).toMatchObject({
      done: 1,
      total: 2,
      allDone: false,
      current: { text: 'Change', status: 'now' },
    })
    expect(tasks?.todos.map(({ status }) => status)).toEqual(['done', 'now'])
  })

  it('reads OpenCode and Antigravity lists with dropped items', () => {
    const openCode = openCodeRows([
      { id: 'msg_u', type: 'user', text: 'Go' },
      {
        id: 'msg_a',
        type: 'assistant',
        agent: 'build',
        content: [
          {
            type: 'tool',
            id: 'call_1',
            name: 'todowrite',
            state: {
              status: 'completed',
              input: {
                todos: [
                  { content: 'Look', status: 'completed' },
                  { content: 'Build', status: 'in_progress' },
                  { content: 'Ship', status: 'cancelled' },
                ],
              },
              content: [],
              metadata: {},
            },
          },
        ],
      },
    ])
    const fromOpenCode = liveTaskList(openCodeItems(openCode, false))
    expect(fromOpenCode).toMatchObject({
      done: 1,
      total: 2,
      allDone: false,
      current: { text: 'Build', status: 'now' },
    })
    expect(fromOpenCode?.active.map(({ text }) => text)).toEqual(['Look', 'Build'])
    expect(fromOpenCode?.todos.map(({ text, status }) => `${status}:${text}`)).toEqual([
      'done:Look',
      'now:Build',
      'dropped:Ship',
    ])

    const fromAntigravity = liveTaskList(
      antigravityItems(
        [
          {
            id: 'c1/call',
            role: 'assistant',
            text: '',
            uses: [
              {
                id: 'c1',
                name: 'update_steps',
                input: {
                  steps: [
                    { title: 'Look', status: 'completed' },
                    { title: 'Build', status: 'in_progress' },
                    { title: 'Skip me', status: 'skipped' },
                  ],
                },
              },
            ],
          },
          {
            id: 'c1/result',
            role: 'user',
            text: '',
            results: [{ id: 'c1', text: '', isError: false }],
          },
        ],
        false,
      ),
    )
    expect(fromAntigravity).toMatchObject({
      done: 1,
      total: 2,
      current: { text: 'Build', status: 'now' },
    })
    expect(fromAntigravity?.todos.at(-1)).toEqual({ text: 'Skip me', status: 'dropped' })
  })

  it('ignores failed and still-written calls, so the list does not flicker', () => {
    const good = call('TodoWrite', [todo('Look', 'now'), todo('Build', 'open')])
    const failed = call('TodoWrite', [todo('Other', 'now')], { status: 'failed' })
    expect(liveTaskList([callsItem(good, failed)])).toMatchObject({
      current: { text: 'Look' },
      total: 2,
    })

    const writing = call('TodoWrite', [todo('Partial', 'open')], { writing: true })
    expect(liveTaskList([callsItem(good, writing)])).toMatchObject({ current: { text: 'Look' } })
    expect(liveTaskList([callsItem(writing)])).toBeNull()

    // A call whose arguments are not all there yet is passed over for one that showed a list.
    const unfinished = call('TodoWrite', null, { status: 'running' })
    expect(liveTaskList([callsItem(good, unfinished)])).toMatchObject({ current: { text: 'Look' } })
  })

  it('hides once the agent clears the list', () => {
    const good = call('TodoWrite', [todo('Look', 'now')])
    // TodoWrite({ todos: [] }) and deleting the last task both leave no todos part.
    expect(liveTaskList([callsItem(good, call('TodoWrite', null))])).toBeNull()
    expect(liveTaskList([callsItem(good, call('TodoWrite', []))])).toBeNull()
    // A clear that failed changes nothing.
    expect(
      liveTaskList([callsItem(good, call('TodoWrite', null, { status: 'failed' }))]),
    ).not.toBeNull()
    // A tool that does not keep the list does not clear it either.
    expect(liveTaskList([callsItem(good, call('Bash', null))])).not.toBeNull()
  })

  it('excludes dropped items from progress and hides a list where all are dropped', () => {
    const mixed = [
      todo('One', 'done'),
      todo('Two', 'done'),
      todo('Gone', 'dropped'),
      todo('Also gone', 'dropped'),
    ]
    expect(liveTaskList([callsItem(call('TodoWrite', mixed))])).toEqual({
      todos: mixed,
      active: mixed.slice(0, 2),
      done: 2,
      total: 2,
      allDone: true,
      current: null,
    })
    expect(liveTaskList([callsItem(call('TodoWrite', [todo('Gone', 'dropped')]))])).toBeNull()
  })

  it('keeps a completed list for the rest of its turn, and hides it once a new turn starts', () => {
    const done = callsItem(call('TodoWrite', [todo('Look', 'done'), todo('Build', 'done')]))
    expect(liveTaskList([message('u1'), done])).toMatchObject({ allDone: true, current: null })
    expect(liveTaskList([message('u1'), done], { hasPendingTurn: true })).toBeNull()
    expect(liveTaskList([message('u1'), done, message('u2')])).toBeNull()
  })

  it('keeps an unfinished list for a couple of turns after, and hides it as stale after three', () => {
    const open = callsItem(call('TodoWrite', [todo('Look', 'now'), todo('Build', 'open')]))
    expect(liveTaskList([open])).not.toBeNull()
    expect(liveTaskList([open, message('u2')])).toMatchObject({ current: { text: 'Look' } })
    expect(liveTaskList([open, message('u2'), message('u3')])).not.toBeNull()
    expect(STALE_AFTER_TURNS).toBe(3)
    expect(liveTaskList([open, message('u2'), message('u3'), message('u4')])).toBeNull()
    // A message on its way counts as one of those turns.
    expect(liveTaskList([open, message('u2')], { hasPendingTurn: true })).not.toBeNull()
    expect(liveTaskList([open, message('u2'), message('u3')], { hasPendingTurn: true })).toBeNull()
  })

  it('picks the first step in progress, else the first pending one, else none', () => {
    expect(currentOf([todo('A', 'open'), todo('B', 'now'), todo('C', 'now')])).toEqual(
      todo('B', 'now'),
    )
    expect(currentOf([todo('A', 'open'), todo('B', 'open'), todo('C', 'done')])).toEqual(
      todo('A', 'open'),
    )
    expect(currentOf([todo('A', 'done'), todo('B', 'done'), todo('C', 'dropped')])).toBeNull()
  })

  it('knows the tools that author or replace the whole list', () => {
    expect([...TODO_LIST_TOOLS].toSorted()).toEqual([
      'Plan',
      'TaskCreate',
      'TaskList',
      'TaskUpdate',
      'TodoWrite',
    ])
  })
})
