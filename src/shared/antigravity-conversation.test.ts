import { describe, expect, it } from 'vitest'
import {
  antigravityAnswer,
  antigravityAskCard,
  antigravityAskForm,
  antigravityEditsOf,
  antigravityFormContent,
  antigravityItems,
  normalizeAntigravityPath,
} from './antigravity-conversation'
import type { ChatViewAsk, ChatViewRow, ChatViewToolResult, ChatViewToolUse } from './chat-view'

function callRows(use: ChatViewToolUse, result: ChatViewToolResult | null = null): ChatViewRow[] {
  return [
    { id: `${use.id}/call`, role: 'assistant', text: '', uses: [use] },
    ...(result === null
      ? []
      : [{ id: `${use.id}/result`, role: 'user' as const, text: '', results: [result] }]),
  ]
}

describe('normalizeAntigravityPath', () => {
  it('strips the leading slash before Windows drive letters and keeps POSIX paths intact', () => {
    expect(normalizeAntigravityPath('/C:/Users/Admin/hello.txt')).toBe('C:/Users/Admin/hello.txt')
    expect(normalizeAntigravityPath('/d:\\work\\app.ts')).toBe('d:\\work\\app.ts')
    expect(normalizeAntigravityPath('/Users/alice/app.ts')).toBe('/Users/alice/app.ts')
  })
})

describe('antigravityEditsOf', () => {
  it('computes line counts and normalizes paths from ACP diff blocks', () => {
    const edits = antigravityEditsOf([
      {
        path: '/C:/work/hello.txt',
        oldText: 'line 1\nline 2\nline 3\n',
        newText: 'line 1\nline 2 edited\nline 3\n',
      },
    ])
    expect(edits).toEqual([
      {
        path: 'C:/work/hello.txt',
        added: 1,
        removed: 1,
        places: [
          {
            before: 'line 1\nline 2\nline 3\n',
            after: 'line 1\nline 2 edited\nline 3\n',
          },
        ],
      },
    ])
  })
})

describe('antigravityItems', () => {
  it('formats run_command with shell language, purpose, exit code and stripped header', () => {
    const items = antigravityItems(
      callRows(
        {
          id: 'c1',
          name: 'run_command',
          input: { CommandLine: 'npm test', toolSummary: 'Run unit tests' },
        },
        {
          id: 'c1',
          text: 'Command exited with code 1.\n\nCommand output:\nFAIL src/app.test.ts\n',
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
            name: 'PowerShell',
            subject: 'npm test',
            file: null,
            lines: null,
            status: 'failed',
            parts: [
              { kind: 'command', text: 'npm test', language: 'ps1', purpose: 'Run unit tests' },
              { kind: 'output', text: 'FAIL src/app.test.ts', failed: true, exit: 1 },
            ],
          },
        ],
      },
    ])
  })

  it('formats read_file without the line-range banner and normalizes Windows paths', () => {
    const items = antigravityItems(
      callRows(
        { id: 'c1', name: 'read_file', input: { Path: '/C:/work/a.ts' } },
        { id: 'c1', text: 'Showing lines 1-2 of 2\nconst a = 1\nconst b = 2', isError: false },
      ),
      false,
    )
    expect(items[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          name: 'Read',
          subject: 'C:/work/a.ts',
          file: 'C:/work/a.ts',
          status: 'done',
          parts: [{ kind: 'output', text: 'const a = 1\nconst b = 2', failed: false }],
        },
      ],
    })
  })

  it('formats edit_file from live input before completion and from ACP diffs after completion', () => {
    const running = antigravityItems(
      callRows({
        id: 'c1',
        name: 'edit_file',
        input: { Path: '/work/a.ts', Target: 'old', Replacement: 'new' },
      }),
      true,
    )
    expect(running[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          name: 'Edit',
          file: '/work/a.ts',
          status: 'running',
          parts: [{ kind: 'edit', name: '/work/a.ts', before: 'old', after: 'new' }],
        },
      ],
    })

    const edits = antigravityEditsOf([
      { path: '/work/a.ts', oldText: 'old\n', newText: 'new\nextra\n' },
    ])
    const done = antigravityItems(
      callRows(
        {
          id: 'c1',
          name: 'edit_file',
          input: { Path: '/work/a.ts', Target: 'old', Replacement: 'new' },
        },
        { id: 'c1', text: '', isError: false, result: { edits } },
      ),
      false,
    )
    expect(done[0]).toMatchObject({
      kind: 'calls',
      calls: [
        {
          name: 'Edit',
          file: '/work/a.ts',
          lines: { added: 2, removed: 1 },
          status: 'done',
          parts: [{ kind: 'edit', name: '/work/a.ts', before: 'old\n', after: 'new\nextra\n' }],
        },
      ],
    })
  })

  it('formats write_file, update_steps, search_web, invoke_subagent and hides pending ask_question', () => {
    const rows: ChatViewRow[] = [
      ...callRows(
        { id: 'w1', name: 'write_file', input: { Path: '/work/new.ts', Content: 'a\nb\n' } },
        { id: 'w1', text: '', isError: false },
      ),
      ...callRows(
        {
          id: 't1',
          name: 'update_steps',
          input: {
            steps: [
              { title: 'Inspect', status: 'done' },
              { title: 'Build', status: 'in_progress' },
              { title: 'Skip me', status: 'skipped' },
            ],
          },
        },
        { id: 't1', text: '', isError: false },
      ),
      ...callRows(
        { id: 's1', name: 'search_web', input: { query: 'antigravity acp' } },
        { id: 's1', text: 'Summary text', isError: false },
      ),
      ...callRows(
        {
          id: 'a1',
          name: 'invoke_subagent',
          input: { Role: 'Codebase Researcher', Prompt: 'Find hooks' },
        },
        { id: 'a1', text: 'Found hooks', isError: false },
      ),
      ...callRows({
        id: 'q1',
        name: 'ask_question',
        input: { questions: [{ question: 'Pick one', options: ['A', 'B'] }] },
      }),
    ]
    const items = antigravityItems(rows, true)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      kind: 'calls',
      calls: [
        { name: 'Write', file: '/work/new.ts', lines: { added: 2, removed: 0 } },
        {
          name: 'TodoWrite',
          subject: 'Build',
          parts: [
            {
              kind: 'todos',
              todos: [
                { text: 'Inspect', status: 'done' },
                { text: 'Build', status: 'now' },
                { text: 'Skip me', status: 'dropped' },
              ],
            },
          ],
        },
        {
          name: 'Web search',
          subject: 'antigravity acp',
          parts: [{ kind: 'prose', text: 'Summary text' }],
        },
        { name: 'Agent', subject: 'Codebase Researcher' },
      ],
    })
  })
})

describe('antigravityAskCard and antigravityAnswer', () => {
  it('renders a choice picker card with passes and maps the selected label back', () => {
    const ask: ChatViewAsk = {
      id: 1,
      tool: 'choice',
      input: {
        questions: [
          {
            id: 'model',
            question: 'Model',
            current: 'Gemini Neon',
            options: [
              { label: 'Gemini Neon', description: '' },
              { label: 'Gemini Helium', description: '' },
            ],
          },
        ],
      },
      agent: null,
      suggestions: [],
    }
    expect(antigravityAskCard(ask)).toEqual({
      kind: 'questions',
      passes: true,
      questions: [
        {
          question: 'Model',
          header: '',
          current: 'Gemini Neon',
          several: false,
          options: [
            { label: 'Gemini Neon', description: '', preview: null },
            { label: 'Gemini Helium', description: '', preview: null },
          ],
        },
      ],
    })
    expect(antigravityAnswer(ask, { allow: true, answers: { Model: 'Gemini Helium' } })).toEqual({
      answers: [{ id: 'model', selected: ['Gemini Helium'] }],
    })
    expect(antigravityAnswer(ask, { allow: false })).toBeNull()
  })

  it('renders an approval card for tool permission requests and maps allow/always/deny', () => {
    const ask: ChatViewAsk = {
      id: 2,
      tool: 'run_command',
      input: { given: { CommandLine: 'rm -rf dist', toolSummary: 'Clean build' } },
      agent: null,
      suggestions: [{ optionId: 'always', name: 'Always allow', kind: 'allow_always' }],
    }
    expect(antigravityAskCard(ask)).toMatchObject({
      kind: 'approval',
      always: { kind: 'these', these: ['Always allow'], session: true },
      calls: [{ name: 'Shell', subject: 'rm -rf dist' }],
    })
    expect(antigravityAnswer(ask, { allow: true })).toBe('allow_once')
    expect(antigravityAnswer(ask, { allow: true, always: true })).toBe('allow_always')
    expect(antigravityAnswer(ask, { allow: false })).toBe('reject_once')
  })
})

/** A schema object of `properties`, as agy writes one, with anything else it has beside. */
const askFormSchema = (properties: Record<string, unknown>, extra: object = {}) =>
  antigravityAskForm({ type: 'object', properties, ...extra })

describe('antigravityAskForm and antigravityFormContent', () => {
  // What `agy acp` 1.5.15+ sends as a form elicitation for its two questions: one of a choice, one of several.
  const SCHEMA = {
    type: 'object',
    properties: {
      q1: {
        type: 'string',
        title: 'Which color do I prefer?',
        oneOf: [
          { const: '1', title: 'Red' },
          { const: '2', title: 'Blue' },
        ],
      },
      q1_other: {
        type: 'string',
        title: 'Other',
        description: 'Optional free-form answer to: Which color do I prefer?',
      },
      q2: {
        type: 'array',
        title: 'Which fruits do I like?',
        items: {
          anyOf: [
            { const: '1', title: 'Apple' },
            { const: '2', title: 'Pear' },
            { const: '3', title: 'Plum' },
          ],
        },
      },
      q2_other: {
        type: 'string',
        title: 'Other',
        description: 'Optional free-form answer to: Which fruits do I like?',
      },
    },
  }

  it('reads each question with its options, kind of choice and room for words', () => {
    expect(antigravityAskForm(SCHEMA)).toEqual({
      questions: [
        {
          question: 'Which color do I prefer?',
          header: '',
          options: [
            { label: 'Red', description: '' },
            { label: 'Blue', description: '' },
          ],
          multiSelect: false,
        },
        {
          question: 'Which fruits do I like?',
          header: '',
          options: [
            { label: 'Apple', description: '' },
            { label: 'Pear', description: '' },
            { label: 'Plum', description: '' },
          ],
          multiSelect: true,
        },
      ],
      fields: [
        { key: 'q1', multiple: false, values: ['1', '2'], other: 'q1_other' },
        { key: 'q2', multiple: true, values: ['1', '2', '3'], other: 'q2_other' },
      ],
    })
  })

  it('takes a question without its own words field, in agy order', () => {
    const { q1, q2 } = SCHEMA.properties
    const form = antigravityAskForm({ type: 'object', properties: { q2, q1 } })
    expect(form?.questions.map(({ question, takesWords }) => [question, takesWords])).toEqual([
      ['Which color do I prefer?', false],
      ['Which fruits do I like?', false],
    ])
    expect(form?.fields.map(({ key }) => key)).toEqual(['q1', 'q2'])
  })

  it('reads a question that only takes words from its qN_other field', () => {
    const form = antigravityAskForm({
      type: 'object',
      properties: {
        q1_other: { type: 'string', title: 'Which release version should we tag?' },
      },
    })
    expect(form).toEqual({
      questions: [
        {
          question: 'Which release version should we tag?',
          header: '',
          options: [],
          multiSelect: false,
        },
      ],
      fields: [{ key: null, multiple: false, values: [], other: 'q1_other' }],
    })
    expect(antigravityFormContent(form!, [{ selected: [], custom: ' v0.1.64 ' }])).toEqual({
      q1_other: 'v0.1.64',
    })
  })

  it('keeps option descriptions, takes enum options, and reads no other shape', () => {
    const form = antigravityAskForm({
      type: 'object',
      properties: {
        q1: {
          type: 'string',
          title: 'Deployment target?',
          oneOf: [
            { const: 'staging', title: 'Staging', description: 'Internal QA cluster' },
            { const: 'prod', title: 'Production', description: '   ' },
          ],
        },
        q2: { type: 'string', title: 'Release channel?', enum: ['beta', 'stable'] },
        q3: {
          type: 'array',
          title: 'Platforms?',
          items: { type: 'string', enum: ['mac', 'win'] },
        },
      },
    })
    expect(form?.questions[0]?.options).toEqual([
      { label: 'Staging', description: 'Internal QA cluster' },
      { label: 'Production', description: '' },
    ])
    expect(
      antigravityFormContent(form!, [
        { selected: ['Staging'] },
        { selected: ['stable'] },
        { selected: ['mac', 'win'] },
      ]),
    ).toEqual({ q1: 'staging', q2: 'stable', q3: ['mac', 'win'] })

    expect(antigravityAskForm(null)).toBeNull()
    expect(askFormSchema({})).toBeNull()
    expect(
      askFormSchema({ q1: SCHEMA.properties.q1, token: { type: 'string', title: 'Token' } }),
    ).toBeNull()
    expect(askFormSchema({ q1_other: { type: 'string', title: '   ' } })).toBeNull()
    expect(askFormSchema({ q1_other: { type: 'number', title: 'Count?' } })).toBeNull()
    expect(askFormSchema({ q1: SCHEMA.properties.q1 }, { required: ['q1'] })).toBeNull()
    expect(askFormSchema({ q1: { ...SCHEMA.properties.q1, oneOf: [] } })).toBeNull()
    expect(askFormSchema({ q1: { ...SCHEMA.properties.q1, title: undefined } })).toBeNull()
  })

  it('sends picked option values under the field, a list for several, and words in their own field', () => {
    const form = antigravityAskForm(SCHEMA)!
    expect(
      antigravityFormContent(form, [
        { selected: ['Blue'] },
        { selected: ['Apple', 'Plum'], custom: ' Kiwi ' },
      ]),
    ).toEqual({ q1: '2', q2: ['1', '3'], q2_other: 'Kiwi' })
    expect(
      antigravityFormContent(form, [{ selected: [], custom: 'Purple' }, { selected: [] }]),
    ).toEqual({ q1_other: 'Purple' })
  })

  it('renders the questions of an ask_question ask in the card and maps the answer back', () => {
    const form = antigravityAskForm(SCHEMA)!
    const ask: ChatViewAsk = {
      id: 3,
      tool: 'ask_question',
      input: { questions: form.questions },
      agent: null,
      suggestions: [],
    }
    expect(antigravityAskCard(ask)).toEqual({
      kind: 'questions',
      questions: [
        {
          question: 'Which color do I prefer?',
          header: '',
          options: [
            { label: 'Red', description: '', preview: null },
            { label: 'Blue', description: '', preview: null },
          ],
          several: false,
        },
        {
          question: 'Which fruits do I like?',
          header: '',
          options: [
            { label: 'Apple', description: '', preview: null },
            { label: 'Pear', description: '', preview: null },
            { label: 'Plum', description: '', preview: null },
          ],
          several: true,
        },
      ],
    })
    expect(
      antigravityAnswer(ask, {
        allow: true,
        answers: {
          'Which color do I prefer?': 'Blue',
          'Which fruits do I like?': 'Apple, Plum, Kiwi',
        },
      }),
    ).toEqual({
      answers: [
        { id: '', selected: ['Blue'] },
        { id: '', selected: ['Apple', 'Plum'], custom: 'Kiwi' },
      ],
    })
    expect(antigravityAnswer(ask, { allow: false })).toBeNull()
  })
})
