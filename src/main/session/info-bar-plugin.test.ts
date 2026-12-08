// The plugin Hoot gives Claude Code (resources/claude-code-plugin), with
// stand-ins for Claude Code's side of it.
import { describe, expect, it, vi } from 'vitest'
import {
  INFO_BAR_FILE,
  InfoBarState,
  todoProgress,
  toolTarget,
  type register as Register,
} from '../../../resources/claude-code-plugin/hooks/info-bar'
import { HOOT_ENV } from '../../shared/hoot-cli'
import { parseInfoBarReport, type InfoBarReport } from '../../shared/info-bar'

describe('toolTarget', () => {
  it('names what a tool works on', () => {
    expect(toolTarget('Bash', { command: '  pnpm check\npnpm test' })).toBe('pnpm check')
    expect(toolTarget('Read', { file_path: '/repo/src/a.ts' })).toBe('a.ts')
    expect(toolTarget('Edit', { file_path: 'C:\\repo\\src\\b.ts' })).toBe('b.ts')
    expect(toolTarget('NotebookEdit', { notebook_path: '/repo/n.ipynb' })).toBe('n.ipynb')
    expect(toolTarget('Grep', { pattern: 'TODO' })).toBe('TODO')
    expect(toolTarget('WebFetch', { url: 'https://example.com/docs' })).toBe('example.com')
    expect(toolTarget('WebFetch', { url: 'not a url' })).toBe('not a url')
    expect(toolTarget('WebSearch', { query: 'xterm' })).toBe('xterm')
    expect(toolTarget('Agent', { description: 'Find the bug' })).toBe('Find the bug')
    expect(toolTarget('Skill', { skill: 'review' })).toBe('review')
  })

  it('names nothing for another tool, or arguments of the wrong kind, and nothing long', () => {
    expect(toolTarget('mcp__server__tool', { command: 'ls' })).toBe('')
    expect(toolTarget('Bash', { command: 3 })).toBe('')
    expect(toolTarget('Bash', { command: 'x'.repeat(300) })).toHaveLength(200)
  })
})

describe('todoProgress', () => {
  it('counts the todos done, and names the one in progress', () => {
    expect(
      todoProgress([
        { text: 'One', status: 'completed' },
        { text: 'Two', status: 'in_progress' },
        { text: 'Three', status: 'pending' },
      ]),
    ).toEqual({ text: 'Two', done: 1, total: 3 })
    expect(todoProgress([{ text: 'One', status: 'pending' }])).toEqual({
      text: null,
      done: 0,
      total: 1,
    })
  })

  it('tells nothing of a list that is empty or done', () => {
    expect(todoProgress([])).toBeNull()
    expect(todoProgress([{ text: 'One', status: 'completed' }])).toBeNull()
  })
})

/** A call to TodoWrite that writes these two todos, as they stand. */
function todoWrite(first: string, second: string) {
  return {
    todos: [
      { content: 'Write the bar', status: first, activeForm: 'Writing the bar' },
      { content: 'Test the bar', status: second, activeForm: 'Testing the bar' },
      { content: 3, status: 'pending' },
    ],
  }
}

/** What answering TaskCreate comes to, for the task it created. */
function created(id: string) {
  return { result: { task: { id, subject: 'x' } } }
}

describe('InfoBarState', () => {
  const done = { result: {} }

  it('keeps the tools that run until they end', () => {
    const state = new InfoBarState()
    state.toolStarted('t1', 'Bash', { command: 'sleep 3' }, 1_000)
    state.toolStarted('t2', 'Read', { file_path: '/a/b.ts' }, 1_500)
    expect(state.report().tools).toEqual([
      { name: 'Bash', target: 'sleep 3', startedAt: 1_000 },
      { name: 'Read', target: 'b.ts', startedAt: 1_500 },
    ])
    state.toolEnded('t1', 'Bash', { command: 'sleep 3' }, { deny: 'no' }, false)
    expect(state.report().tools.map((tool) => tool.name)).toEqual(['Read'])
  })

  it('follows a todo list TodoWrite writes, but not a subagent’s, nor a call that failed', () => {
    const state = new InfoBarState()
    const todos = todoWrite
    state.toolEnded('t1', 'TodoWrite', todos('in_progress', 'pending'), done, false)
    expect(state.report().todos).toEqual({ text: 'Write the bar', done: 0, total: 2 })
    state.toolEnded('t2', 'TodoWrite', todos('completed', 'completed'), done, true)
    state.toolEnded('t3', 'TodoWrite', todos('completed', 'completed'), { isError: true }, false)
    expect(state.report().todos).toEqual({ text: 'Write the bar', done: 0, total: 2 })
    state.toolEnded('t4', 'TodoWrite', todos('completed', 'completed'), done, false)
    expect(state.report().todos).toBeNull()
  })

  it('follows the tasks TaskCreate and TaskUpdate make and change, a subagent’s too', () => {
    const state = new InfoBarState()
    state.toolEnded('t1', 'TaskCreate', { subject: 'Write the bar' }, created('1'), false)
    state.toolEnded('t2', 'TaskCreate', { subject: 'Test the bar' }, created('2'), true)
    expect(state.report().todos).toEqual({ text: null, done: 0, total: 2 })
    state.toolEnded('t3', 'TaskUpdate', { taskId: '1', status: 'in_progress' }, done, false)
    expect(state.report().todos).toEqual({ text: 'Write the bar', done: 0, total: 2 })
    state.toolEnded('t4', 'TaskUpdate', { taskId: '1', subject: 'Draw the bar' }, done, false)
    expect(state.report().todos?.text).toBe('Draw the bar')
    state.toolEnded('t5', 'TaskUpdate', { taskId: '1', status: 'completed' }, done, false)
    state.toolEnded('t6', 'TaskUpdate', { taskId: '2', status: 'deleted' }, done, false)
    expect(state.report().todos).toBeNull()
    state.toolEnded('t7', 'TaskCreate', { subject: 'Ship it' }, created('3'), false)
    expect(state.report().todos).toEqual({ text: null, done: 1, total: 2 })
  })

  it('tells no progress of tasks made before it, as in a conversation resumed', () => {
    const state = new InfoBarState()
    state.toolEnded(
      't1',
      'TaskCreate',
      { subject: 'New' },
      { result: { task: { id: '9' } } },
      false,
    )
    state.toolEnded('t2', 'TaskUpdate', { taskId: '4', status: 'completed' }, done, false)
    expect(state.report().todos).toBeNull()
  })

  it('starts over with the conversation, keeping the model and effort level', () => {
    const state = new InfoBarState()
    state.model = 'claude-opus-5-5'
    state.effort = 'high'
    state.context = 40
    state.toolStarted('t1', 'Bash', { command: 'ls' }, 1)
    state.toolEnded('t2', 'TaskCreate', { subject: 'A' }, { result: { task: { id: '1' } } }, false)
    state.clear()
    expect(state.report()).toEqual({
      model: 'claude-opus-5-5',
      modelLabel: null,
      effort: 'high',
      context: null,
      tools: [],
      todos: null,
    })
  })

  it('writes a report Hoot takes as it is', () => {
    const state = new InfoBarState()
    state.model = 'claude-opus-5-5'
    state.context = 12.5
    state.toolStarted('t1', 'Bash', { command: 'ls' }, 1)
    const report: InfoBarReport = state.report()
    expect(parseInfoBarReport(JSON.parse(JSON.stringify(report)))).toEqual(report)
  })
})

it('reads the variable Hoot names the file in', () => {
  expect(INFO_BAR_FILE).toBe(HOOT_ENV.infoBarFile)
})

/** A stand-in for Claude Code running the plugin in a session, with the plugin freshly loaded. */
async function session(env: Record<string, string>) {
  vi.resetModules()
  const plugin = await import('../../../resources/claude-code-plugin/hooks/info-bar')
  const hooks = new Map<string, (...args: unknown[]) => unknown>()
  const register: typeof Register = plugin.register
  register(((event: string, hook: (...args: unknown[]) => unknown) => {
    hooks.set(event, hook)
  }) as Parameters<typeof Register>[0])
  const writes: Array<{ path: string; report: InfoBarReport }> = []
  let usage: unknown = {
    startedAt: 100,
    context: { tokens: 1_000, percent: 10, breakdown: { percentage: 26, modelLabel: 'Opus 5.5' } },
  }
  const $ = {
    env: { get: async (name: string) => env[name] },
    fs: {
      write: async (path: string, text: string) => {
        writes.push({ path, report: JSON.parse(text) as InfoBarReport })
      },
    },
    session: { model: async () => 'claude-opus-5-5', usage: async () => usage },
  }
  const hook = (event: string) => {
    const found = hooks.get(event)
    if (found === undefined) throw new Error(`No hook for ${event}`)
    return found
  }
  return {
    hooks,
    writes,
    last: () => writes.at(-1)?.report,
    setUsage: (next: unknown) => {
      usage = next
    },
    start: () => hook('session.start')($, {}, async () => 'started'),
    measure: () => hook('session.measure')($, {}, async () => 'measured'),
    async step(event: Record<string, unknown>) {
      const stream = hook('turn.step')($, event, async function* () {
        yield 'chunk'
        return 'stepped'
      }) as AsyncGenerator<unknown, unknown>
      const chunks: unknown[] = []
      let next = await stream.next()
      while (next.done !== true) {
        chunks.push(next.value)
        next = await stream.next()
      }
      return { chunks, result: next.value }
    },
    call: (event: Record<string, unknown>, answer: () => Promise<unknown>) =>
      hook('tool.call')($, event, answer),
  }
}

describe("the plugin's hooks", () => {
  it('hooks only events every Claude Code Hoot runs has', async () => {
    const claude = await session({})
    expect([...claude.hooks.keys()].toSorted()).toEqual([
      'session.measure',
      'session.start',
      'tool.call',
      'turn.step',
    ])
  })

  it('does nothing in a session Hoot did not start', async () => {
    const claude = await session({})
    expect(await claude.start()).toBe('started')
    expect(await claude.step({ model: 'x', effort: 'high' })).toEqual({
      chunks: ['chunk'],
      result: 'stepped',
    })
    expect(await claude.call({ tool: 'Bash', tool_use_id: 't1' }, async () => 'ran')).toBe('ran')
    expect(await claude.measure()).toBe('measured')
    expect(claude.writes).toEqual([])
  })

  it('writes the model, the effort level, the context and the tools as they change', async () => {
    const claude = await session({ HOOT_INFO_BAR_FILE: '/hoot/s.info-bar.json' })
    await claude.start()
    expect(claude.writes.map((write) => write.path)).toEqual(['/hoot/s.info-bar.json'])
    expect(claude.last()).toEqual({
      model: 'claude-opus-5-5',
      modelLabel: 'Opus 5.5',
      effort: null,
      context: 26,
      tools: [],
      todos: null,
    })
    // Each request reads the context as far as the conversation went.
    claude.setUsage({
      startedAt: 100,
      context: {
        tokens: 2_000,
        percent: 20,
        breakdown: { percentage: 31, modelLabel: 'Opus 5.5' },
      },
    })
    expect(await claude.step({ model: 'claude-opus-5-5', effort: 'xhigh' })).toEqual({
      chunks: ['chunk'],
      result: 'stepped',
    })
    expect(claude.last()).toMatchObject({ effort: 'xhigh', context: 31 })
    // A subagent's request changes nothing.
    await claude.step({ model: 'claude-haiku-5-5', effort: 'low', agentId: 'a1' })
    expect(claude.last()?.effort).toBe('xhigh')
    const answer = Promise.withResolvers<unknown>()
    const running = claude.call(
      { tool: 'Bash', tool_use_id: 't1', command: 'sleep 3' },
      () => answer.promise,
    )
    await vi.waitFor(() =>
      expect(claude.last()?.tools.map((tool) => tool.target)).toEqual(['sleep 3']),
    )
    answer.resolve({ result: 'done' })
    expect(await running).toEqual({ result: 'done' })
    expect(claude.last()?.tools).toEqual([])
    // A subagent's tool does not show.
    const writes = claude.writes.length
    await claude.call({ tool: 'Read', tool_use_id: 't2', agentId: 'a1' }, async () => 'read')
    expect(claude.writes).toHaveLength(writes)
  })

  it('takes the context against the whole window where Claude Code gives no breakdown', async () => {
    const claude = await session({ HOOT_INFO_BAR_FILE: '/hoot/s.json' })
    claude.setUsage({ startedAt: 100, context: { tokens: 500, percent: 10 } })
    await claude.start()
    expect(claude.last()).toMatchObject({ modelLabel: null, context: 10 })
    claude.setUsage({ startedAt: 100, context: { percent: 0 } })
    await claude.measure()
    expect(claude.last()?.context).toBeNull()
  })

  it('starts over when the conversation does, as /clear starts it', async () => {
    const claude = await session({ HOOT_INFO_BAR_FILE: '/hoot/s.json' })
    await claude.start()
    await claude.call({ tool: 'TaskCreate', tool_use_id: 't1', subject: 'A' }, async () => ({
      result: { task: { id: '1' } },
    }))
    expect(claude.last()?.todos).toEqual({ text: null, done: 0, total: 1 })
    await claude.measure()
    expect(claude.last()?.todos).not.toBeNull()
    claude.setUsage({ startedAt: 200, context: { tokens: 10, percent: 1 } })
    await claude.measure()
    expect(claude.last()).toMatchObject({ context: 1, todos: null })
  })

  it('still ends a tool whose call failed, and passes the failure on', async () => {
    const claude = await session({ HOOT_INFO_BAR_FILE: '/hoot/s.json' })
    await expect(
      claude.call({ tool: 'Bash', tool_use_id: 't1', command: 'x' }, async () => {
        throw new Error('stopped')
      }),
    ).rejects.toThrow('stopped')
    expect(claude.last()?.tools).toEqual([])
  })
})
