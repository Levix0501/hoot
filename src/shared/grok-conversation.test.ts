import { describe, expect, it } from 'vitest'
import type {
  AskCard,
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewRow,
  ChatViewToolResult,
  ChatViewToolUse,
} from './chat-view'
import {
  GROK_PLAN_MODES,
  grokAnswer,
  grokAskCard,
  grokEditsOf,
  grokItems,
  grokPlanFeedback,
  grokToolName,
} from './grok-conversation'

function callRows(use: ChatViewToolUse, result: ChatViewToolResult | null = null): ChatViewRow[] {
  return [
    { id: `${use.id}/call`, role: 'assistant', text: '', uses: [use] },
    ...(result === null
      ? []
      : [{ id: `${use.id}/result`, role: 'user' as const, text: '', results: [result] }]),
  ]
}

function ask(
  tool: string,
  input: Record<string, unknown>,
  suggestions: unknown[] = [],
): ChatViewAsk {
  return { id: 1, tool, input, agent: null, suggestions }
}

describe('grokEditsOf', () => {
  it('sums what changed in each file across diff blocks, and skips a blank path', () => {
    expect(
      grokEditsOf([
        { path: 'src/a.ts', oldText: 'a\n', newText: 'a\nb\n' },
        { path: 'src/a.ts', oldText: 'c\n', newText: '' },
        { path: ' ', oldText: '', newText: 'x' },
      ]),
    ).toEqual([
      {
        path: 'src/a.ts',
        added: 1,
        removed: 2,
        places: [
          { before: 'a\n', after: 'a\nb\n' },
          { before: 'c\n', after: '' },
        ],
      },
    ])
  })
})

describe('grokToolName', () => {
  it('names calls by the name Grok Build gives them, then by their kind', () => {
    expect(grokToolName('bash', '')).toBe('Bash')
    expect(grokToolName('run_terminal_cmd', '')).toBe('Shell')
    expect(grokToolName('run_terminal_command', '')).toBe('Shell')
    expect(grokToolName('read_file', '')).toBe('Read')
    expect(grokToolName('edit_file', '')).toBe('Edit')
    expect(grokToolName('search_replace', '')).toBe('Edit')
    expect(grokToolName('write_file', '')).toBe('Write')
    expect(grokToolName('delete_file', '')).toBe('Delete')
    expect(grokToolName('list_dir', '')).toBe('ListDir')
    expect(grokToolName('grep', '')).toBe('Grep')
    expect(grokToolName('grep_search', '')).toBe('Grep search')
    expect(grokToolName('search_files', '')).toBe('Search')
    expect(grokToolName('find_files', '')).toBe('Glob')
    expect(grokToolName('web_search', '')).toBe('WebSearch')
    expect(grokToolName('fetch_url', '')).toBe('WebFetch')
    expect(grokToolName('spawn_agent', '')).toBe('Task')
    expect(grokToolName('spawn_subagent', '')).toBe('Task')
    expect(grokToolName('todo_write', '')).toBe('TodoWrite')
    expect(grokToolName('ask_user_question', '')).toBe('AskUserQuestion')
    expect(grokToolName('exit_plan_mode', '')).toBe('ExitPlanMode')
    expect(grokToolName('', 'execute')).toBe('Bash')
    expect(grokToolName('', 'fetch')).toBe('WebFetch')
    expect(grokToolName('my_tool', '')).toBe('My tool')
    expect(grokToolName('', '')).toBe('Tool')
  })
})

describe('grokItems', () => {
  it('formats Bash with its command, purpose, exit code and shell', () => {
    const items = grokItems(
      callRows(
        { id: 'c1', name: 'Bash', input: { command: 'npm test', description: 'Run tests' } },
        {
          id: 'c1',
          text: 'FAIL src/app.test.ts\n[exit code: 1]',
          isError: false,
          result: { exit: 1, shell: 'ps1' },
        },
      ),
      false,
    )
    expect(items).toEqual([
      {
        kind: 'calls',
        id: 'c1',
        calls: [
          {
            id: 'c1',
            name: 'Bash',
            subject: 'npm test',
            file: null,
            lines: null,
            status: 'failed',
            parts: [
              { kind: 'command', text: 'npm test', language: 'ps1', purpose: 'Run tests' },
              { kind: 'output', text: 'FAIL src/app.test.ts', failed: true, exit: 1 },
            ],
          },
        ],
      },
    ])
  })

  it('shows a command that runs while busy as running, with its output once it ends', () => {
    const use: ChatViewToolUse = { id: 'c1', name: 'Bash', input: { command: 'sleep 9' } }
    const running = grokItems(callRows(use), true)
    expect(running[0]).toMatchObject({ kind: 'calls', calls: [{ status: 'running' }] })
    const done = grokItems(callRows(use, { id: 'c1', text: 'done', isError: false }), false)
    expect(done[0]).toMatchObject({ kind: 'calls', calls: [{ status: 'done' }] })
  })

  it('takes edits from diff blocks once done, and from the input before', () => {
    const use: ChatViewToolUse = {
      id: 'c1',
      name: 'Edit',
      input: { file_path: 'src/a.ts', old_string: 'old', new_string: 'new' },
    }
    expect(grokItems(callRows(use), true)[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          name: 'Edit',
          file: 'src/a.ts',
          status: 'running',
          parts: [{ kind: 'edit', name: 'src/a.ts', before: 'old', after: 'new' }],
        },
      ],
    })
    const done = grokItems(
      callRows(use, {
        id: 'c1',
        text: '',
        isError: false,
        result: {
          edits: grokEditsOf([{ path: 'src/a.ts', oldText: 'old\n', newText: 'new\nextra\n' }]),
        },
      }),
      false,
    )
    expect(done[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          name: 'Edit',
          file: 'src/a.ts',
          lines: { added: 2, removed: 1 },
          parts: [{ kind: 'edit', name: 'src/a.ts', before: 'old\n', after: 'new\nextra\n' }],
        },
      ],
    })
  })

  it('shows a write with its code and lines, and a failed one as failed', () => {
    const use: ChatViewToolUse = {
      id: 'c1',
      name: 'Write',
      input: { file_path: 'b.ts', content: 'a\nb\n' },
    }
    const done = grokItems(callRows(use, { id: 'c1', text: '', isError: false }), false)
    expect(done[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          name: 'Write',
          file: 'b.ts',
          lines: { added: 2, removed: 0 },
          parts: [{ kind: 'code', name: 'b.ts', text: 'a\nb\n' }],
        },
      ],
    })
    const failed = grokItems(callRows(use, { id: 'c1', text: 'denied', isError: true }), false)
    expect(failed[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          status: 'failed',
          parts: [
            { kind: 'code', name: 'b.ts', text: 'a\nb\n' },
            { kind: 'output', text: 'denied', failed: true },
          ],
        },
      ],
    })
  })

  it('shows read, search, fetch, task and todo calls', () => {
    const read = grokItems(
      callRows(
        { id: 'c1', name: 'Read', input: { file_path: 'a.ts' } },
        { id: 'c1', text: 'const a = 1', isError: false },
      ),
      false,
    )
    expect(read[0]).toMatchObject({
      kind: 'calls',
      calls: [{ name: 'Read', subject: 'a.ts', file: 'a.ts' }],
    })
    const search = grokItems(
      callRows(
        { id: 'c1', name: 'WebSearch', input: { queries: ['hoot', 'acp'] } },
        { id: 'c1', text: 'Found pages', isError: false },
      ),
      false,
    )
    expect(search[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          name: 'Web search',
          subject: 'hoot, acp',
          parts: [{ kind: 'prose', text: 'Found pages' }],
        },
      ],
    })
    const fetch = grokItems(
      callRows(
        { id: 'c1', name: 'WebFetch', input: { url: 'https://example.com' } },
        { id: 'c1', text: 'ok', isError: false },
      ),
      false,
    )
    expect(fetch[0]).toMatchObject({
      kind: 'calls',
      calls: [{ name: 'WebFetch', subject: 'https://example.com' }],
    })
    const task = grokItems(
      callRows(
        { id: 'c1', name: 'Task', input: { description: 'Review', prompt: 'Look at it' } },
        { id: 'c1', text: 'LGTM', isError: false },
      ),
      false,
    )
    expect(task[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          name: 'Agent',
          subject: 'Review',
          parts: [
            { kind: 'prose', text: 'Look at it' },
            { kind: 'output', text: 'LGTM', failed: false },
          ],
        },
      ],
    })
    const todo = grokItems(
      callRows(
        {
          id: 'c1',
          name: 'TodoWrite',
          input: {
            todos: [
              { content: 'One', status: 'in_progress' },
              { content: 'Two', status: 'completed' },
            ],
          },
        },
        { id: 'c1', text: '', isError: false },
      ),
      false,
    )
    expect(todo[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          name: 'TodoWrite',
          subject: 'One',
          parts: [
            {
              kind: 'todos',
              todos: [
                { text: 'One', status: 'now' },
                { text: 'Two', status: 'done' },
              ],
            },
          ],
        },
      ],
    })
  })

  it('shows another tool by its input and title', () => {
    const items = grokItems(
      callRows(
        { id: 'c1', name: 'custom_tool', input: { foo: 'bar' } },
        { id: 'c1', text: 'done', isError: false, result: { title: 'Custom thing' } },
      ),
      false,
    )
    expect(items[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          name: 'custom_tool',
          subject: 'Custom thing',
          parts: [
            { kind: 'input', input: { foo: 'bar' } },
            { kind: 'output', text: 'done', failed: false },
          ],
        },
      ],
    })
  })

  it('shows a plan call as a plan, with the words of the user where they gave any', () => {
    const use: ChatViewToolUse = {
      id: 'c1',
      name: 'ExitPlanMode',
      input: { plan: 'Step one' },
    }
    const cancelled = grokItems(
      callRows(use, {
        id: 'c1',
        text: JSON.stringify({ outcome: 'cancelled', feedback: 'smaller' }),
        isError: false,
      }),
      false,
    )
    expect(cancelled).toEqual([
      { kind: 'plan', id: 'c1', text: 'Step one', approved: false },
      { kind: 'message', id: 'c1/words', text: 'smaller' },
    ])
    const approved = grokItems(
      callRows(use, { id: 'c1', text: JSON.stringify({ outcome: 'approved' }), isError: false }),
      false,
    )
    expect(approved).toEqual([{ kind: 'plan', id: 'c1', text: 'Step one', approved: true }])
    const abandoned = grokItems(
      callRows(use, { id: 'c1', text: JSON.stringify({ outcome: 'abandoned' }), isError: false }),
      false,
    )
    expect(abandoned).toEqual([{ kind: 'plan', id: 'c1', text: 'Step one', approved: false }])
  })

  it('shows the questions of an asked tool with the answers it got', () => {
    const use: ChatViewToolUse = {
      id: 'c1',
      name: 'AskUserQuestion',
      input: {
        questions: [
          {
            question: 'Which color?',
            header: 'Color',
            options: [
              { label: 'Red', description: 'Warm' },
              { label: 'Blue', description: 'Cool' },
            ],
          },
        ],
      },
    }
    expect(grokItems(callRows(use), true)).toEqual([
      {
        kind: 'questions',
        id: 'c1',
        questions: [
          {
            question: 'Which color?',
            header: 'Color',
            options: [
              { label: 'Red', description: 'Warm', preview: null },
              { label: 'Blue', description: 'Cool', preview: null },
            ],
            several: false,
          },
        ],
        answers: null,
      },
    ])
    const answered = grokItems(
      callRows(use, {
        id: 'c1',
        text: JSON.stringify({ outcome: 'accepted', answers: { 'Which color?': ['Red'] } }),
        isError: false,
      }),
      false,
    )
    expect(answered).toEqual([
      {
        kind: 'questions',
        id: 'c1',
        questions: [
          {
            question: 'Which color?',
            header: 'Color',
            options: [
              { label: 'Red', description: 'Warm', preview: null },
              { label: 'Blue', description: 'Cool', preview: null },
            ],
            several: false,
          },
        ],
        answers: ['Red'],
      },
    ])
    // Structured answers attached to result.result (as GrokSession reads from rawOutput.UserAnswered).
    const structured = grokItems(
      callRows(use, {
        id: 'c1',
        text: 'User has answered your questions: "Which color?"="Blue".',
        isError: false,
        result: { answers: { 'Which color?': ['Blue'] } },
      }),
      false,
    )
    expect(structured[0]).toMatchObject({ kind: 'questions', answers: ['Blue'] })
    // Fallback to Grok Build's plain-text summary when result.result has no structured answers.
    const plainSummary = grokItems(
      callRows(use, {
        id: 'c1',
        text: 'User has answered your questions: "Which color?"="Blue". You can now continue.',
        isError: false,
      }),
      false,
    )
    expect(plainSummary[0]).toMatchObject({ kind: 'questions', answers: ['Blue'] })
  })
})

describe('grokAskCard', () => {
  it('shows the questions of ask_user_question, with their headers, options and previews', () => {
    const card = grokAskCard(
      ask('ask_user_question', {
        questions: [
          {
            question: 'Which color?',
            header: 'Color',
            options: [
              { label: 'Red', description: 'Warm', preview: 'R' },
              { label: 'Blue', description: 'Cool' },
            ],
          },
          {
            question: 'Which ones?',
            multiSelect: true,
            options: [{ label: 'A' }, { label: 'B' }],
          },
        ],
      }),
    )
    expect(card).toEqual({
      kind: 'questions',
      questions: [
        {
          question: 'Which color?',
          header: 'Color',
          options: [
            { label: 'Red', description: 'Warm', preview: 'R' },
            { label: 'Blue', description: 'Cool', preview: null },
          ],
          several: false,
        },
        {
          question: 'Which ones?',
          header: '',
          options: [
            { label: 'A', description: '', preview: null },
            { label: 'B', description: '', preview: null },
          ],
          several: true,
        },
      ],
    })
  })

  it('passes the current value of a local choice along', () => {
    const withCurrent = grokAskCard(
      ask('choice', {
        questions: [
          {
            question: 'Model',
            current: 'a',
            options: [{ label: 'a' }, { label: 'b' }],
            takesWords: false,
          },
        ],
      }),
    )
    expect(withCurrent).toMatchObject({ kind: 'questions', passes: true })
    const without = grokAskCard(
      ask('choice', { questions: [{ question: 'Model', options: [{ label: 'a' }] }] }),
    )
    expect(without).not.toHaveProperty('passes')
    // No questions at all: not a questions card.
    expect(grokAskCard(ask('choice', { questions: [] })).kind).toBe('approval')
  })

  it('shows exit_plan_mode as a plan card with the modes to go on with', () => {
    const card = grokAskCard(ask('exit_plan_mode', { plan: 'Do it' }))
    expect(card).toEqual({
      kind: 'plan',
      plan: 'Do it',
      modes: GROK_PLAN_MODES,
      takesWords: false,
      stops: true,
    })
    expect(grokAskCard(ask('exit_plan_mode', { plan: '' }))).toMatchObject({
      kind: 'plan',
      plan: null,
    })
    expect(GROK_PLAN_MODES).toEqual(['default', 'auto', 'bypassPermissions'])
  })

  it('shows a tool’s permission request as an approval card with what it is given and may allow always', () => {
    const card = grokAskCard(
      ask('Bash', { given: { command: 'rm -rf build', description: 'Clean' } }, [
        { kind: 'allow_always', name: 'Bash' },
      ]),
    )
    expect(card).toMatchObject({
      kind: 'approval',
      always: { kind: 'these', these: ['Bash'], session: true },
      calls: [{ name: 'Bash', subject: 'rm -rf build' }],
    })
    expect(grokAskCard(ask('Bash', { given: { command: 'ls' } })).kind).toBe('approval')
    expect(
      (grokAskCard(ask('Bash', { given: { command: 'ls' } })) as { always: unknown }).always,
    ).toBeNull()
  })
})

describe('grokAnswer', () => {
  const questionsAsk = ask('ask_user_question', {
    questions: [
      {
        question: 'Which color?',
        options: [{ label: 'Red', preview: 'R' }, { label: 'Blue' }],
      },
      { question: 'Which ones?', multiSelect: true, options: [{ label: 'A' }, { label: 'B' }] },
      { question: 'Skipped?', options: [{ label: 'Yes' }] },
      { question: 'Name?' },
    ],
  })

  it('maps answers to the protocol: labels, Other, annotations and skipped questions left out', () => {
    const answer: ChatViewAnswer = {
      allow: true,
      answers: {
        'Which color?': 'Red',
        'Which ones?': 'A, B, more',
        'Name?': 'Hoot',
      },
    }
    expect(grokAnswer(questionsAsk, answer)).toEqual({
      outcome: 'accepted',
      answers: {
        'Which color?': ['Red'],
        'Which ones?': ['A', 'B', 'Other'],
        'Name?': ['Other'],
      },
      annotations: {
        'Which color?': { preview: 'R' },
        'Which ones?': { notes: 'more' },
        'Name?': { notes: 'Hoot' },
      },
    })
  })

  it('gives Other alone for words of the user’s, with no preview, and cancels when told no', () => {
    expect(
      grokAnswer(
        ask('ask_user_question', {
          questions: [{ question: 'Which color?', options: [{ label: 'Red' }] }],
        }),
        { allow: true, answers: { 'Which color?': 'Green' } },
      ),
    ).toEqual({
      outcome: 'accepted',
      answers: { 'Which color?': ['Other'] },
      annotations: { 'Which color?': { notes: 'Green' } },
    })
    expect(grokAnswer(questionsAsk, { allow: false })).toEqual({ outcome: 'cancelled' })
  })

  it('maps a local choice as the answers to its questions', () => {
    const choice = ask('choice', {
      questions: [{ question: 'Model', options: [{ label: 'a' }, { label: 'b' }] }],
    })
    expect(grokAnswer(choice, { allow: true, answers: { Model: 'b' } })).toEqual({
      outcome: 'accepted',
      answers: { Model: ['b'] },
    })
    expect(grokAnswer(choice, { allow: false })).toEqual({ outcome: 'cancelled' })
  })

  it('answers a plan as approved or abandoned, and its feedback in the user’s words', () => {
    const plan = ask('exit_plan_mode', { plan: 'Plan' })
    expect(grokAnswer(plan, { allow: true, mode: 'auto' })).toEqual({ outcome: 'approved' })
    expect(grokAnswer(plan, { allow: false })).toEqual({ outcome: 'abandoned' })
    expect(grokPlanFeedback(plan, 'smaller')).toEqual({ outcome: 'cancelled', feedback: 'smaller' })
  })

  it('answers a permission request by the choice of the user', () => {
    const approval = ask('Bash', { given: { command: 'ls' } })
    expect(grokAnswer(approval, { allow: true, always: true })).toBe('allow_always')
    expect(grokAnswer(approval, { allow: true })).toBe('allow_once')
    expect(grokAnswer(approval, { allow: false })).toBe('reject_once')
  })
})

describe('the types of cards', () => {
  it('keeps the plan modes of Grok Build', () => {
    const card: AskCard = grokAskCard(ask('exit_plan_mode', { plan: 'x' }))
    expect(card.kind).toBe('plan')
  })
})
