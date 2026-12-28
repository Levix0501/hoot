import { describe, expect, it } from 'vitest'
import type { ChatViewAsk, ChatViewRow, ChatViewToolResult, ToolCall } from './chat-view'
import {
  claudeAskCard,
  claudeDecision,
  claudeItems,
  isClaudePicture,
  namesPastedPicture,
  picturesOf,
  toolCall,
  withPictures,
} from './claude-conversation'

let ids = 0
const row = (role: ChatViewRow['role'], text: string, more: Partial<ChatViewRow> = {}) => ({
  id: `r${(ids += 1)}`,
  role,
  text,
  ...more,
})
/** What the items of `rows` are, each by its kind and what it says. */
const shown = (rows: ChatViewRow[], busy = false) =>
  claudeItems(rows, busy).map((item) => {
    if (item.kind === 'calls') return ['calls', ...item.calls.map(({ subject }) => subject)]
    if (item.kind === 'compacted') return ['compacted', item.summary]
    return item.kind === 'stopped' ? ['stopped'] : [item.kind, item.text]
  })

const use = (id: string, command: string) => ({ id, name: 'Bash', input: { command } })

const resultRow = (id: string): ChatViewRow =>
  row('user', '', { results: [{ id, text: 'ok', isError: false }] })

/** Whether the first call of `rows` runs, is done or failed. */
const status = (rows: ChatViewRow[], busy: boolean) => {
  const item = claudeItems(rows, busy)[0]
  return item?.kind === 'calls' ? item.calls[0]!.status : null
}

describe('the pictures of a message', () => {
  it('are named after its text, and told from it again', () => {
    const message = withPictures('What is wrong?', ['/me/a.png', '/me/a shot.JPG'])
    expect(message).toBe('What is wrong? @/me/a.png @"/me/a shot.JPG"')
    // Also of one being written: with a space at its end, of pictures alone, without any.
    for (const [text, pictures] of [
      ['What is wrong?', ['/me/a.png', '/me/a shot.JPG']],
      ['one\ntwo ', ['C:\\Users\\me\\a.webp']],
      ['', ['/me/截屏2026-12-28 13.41.07.png']],
      ['', []],
      ['/review', ['/me/a.gif']],
    ] as [string, string[]][]) {
      expect(picturesOf(withPictures(text, pictures))).toEqual({ text, pictures })
    }
  })

  it('are none of the files it names for something else', () => {
    for (const text of [
      'Read @/me/a.ts',
      'See @src/a.png',
      'me@/me/a.png',
      '@/me/a.png is wrong',
    ]) {
      expect(picturesOf(text)).toEqual({ text, pictures: [] })
    }
    expect(['/a/b.svg', 'a.png', '/a/"b".png', '/a/b.mp4', '/a/png'].some(isClaudePicture)).toBe(
      false,
    )
  })

  it("can be in Claude Code's input box alone", () => {
    expect(namesPastedPicture('[Image #12] What is wrong?')).toBe(true)
    expect(namesPastedPicture('[Pasted text #1 +29 lines] [Image]')).toBe(false)
  })
})

describe('claudeItems', () => {
  it('shows what the user and Claude wrote, and the calls in between that follow one another as one', () => {
    expect(
      shown([
        row('user', 'Fix it'),
        row('assistant', 'Let me look.', { uses: [use('1', 'ls')] }),
        resultRow('1'),
        row('assistant', '', { uses: [use('2', 'cat a'), use('3', 'cat b')] }),
        resultRow('2'),
        resultRow('3'),
        row('assistant', 'Fixed.'),
        row('assistant', '', { uses: [use('4', 'git diff')] }),
      ]),
    ).toEqual([
      ['message', 'Fix it'],
      ['prose', 'Let me look.'],
      ['calls', 'ls', 'cat a', 'cat b'],
      ['prose', 'Fixed.'],
      ['calls', 'git diff'],
    ])
  })

  it('has a call run until something came of it, while Claude is busy', () => {
    const calling = row('assistant', '', { uses: [{ id: '1', name: 'Bash', input: {} }] })
    const came = (isError: boolean) =>
      row('user', '', { results: [{ id: '1', text: '', isError }] })
    expect(status([calling], true)).toBe('running')
    expect(status([calling], false)).toBe('done')
    expect(status([calling, came(false)], true)).toBe('done')
    expect(status([calling, came(true)], true)).toBe('failed')
  })

  it('tells what the user wrote from what Claude Code writes in their name', () => {
    expect(
      shown([
        row(
          'user',
          '<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>opus</command-args>',
        ),
        row('user', '<local-command-stdout>Set to \x1b[1mOpus\x1b[22m</local-command-stdout>'),
        row('user', '<bash-input>git status</bash-input>'),
        row('user', '<bash-stdout>clean</bash-stdout><bash-stderr></bash-stderr>'),
        row('user', '<bash-stdout></bash-stdout><bash-stderr></bash-stderr>'),
        row(
          'user',
          '<task-notification>\n<task-id>b1</task-id>\n<summary>The build is done</summary>\n</task-notification>',
        ),
        row('user', '[Request interrupted by user for tool use]'),
        row('user', '<system-reminder>\nBe brief.\n</system-reminder>'),
        row('user', 'Look\n<system-reminder>\nBe brief.\n</system-reminder>'),
        row(
          'user',
          'Read this:\n<pasted_content id="a1">\nline 1\nline 2\n</pasted_content>\nand go on',
        ),
        row(
          'user',
          'This session is being continued from a previous conversation that ran out of context. So far…',
        ),
        row('notice', '\x1b[2mUnknown command: /nothing\x1b[22m'),
      ]),
    ).toEqual([
      ['message', '/model opus'],
      ['output', 'Set to Opus'],
      ['message', '! git status'],
      ['output', 'clean'],
      ['note', 'The build is done'],
      ['stopped'],
      ['message', 'Look'],
      ['message', 'Read this:\nline 1\nline 2\nand go on'],
      [
        'compacted',
        'This session is being continued from a previous conversation that ran out of context. So far…',
      ],
      ['note', 'Unknown command: /nothing'],
    ])
  })
})

/** A tool call as shown, with `result` as what came of it. */
const call = (
  name: string,
  input: unknown,
  result: Partial<ChatViewToolResult> | null = { text: 'ok' },
): ToolCall =>
  toolCall(
    { id: '1', name, input },
    result === null ? null : { id: '1', text: '', isError: false, ...result },
    true,
  )

describe('toolCall', () => {
  it('says what it is for on one line', () => {
    expect(call('Bash', { command: 'ls', description: 'List the files' }).subject).toBe(
      'List the files',
    )
    expect(call('Bash', { command: '\n  ls -la\n  pwd' }).subject).toBe('ls -la')
    expect(call('Grep', { pattern: 'TODO', path: 'src' }).subject).toBe('TODO')
    expect(call('Read', { file_path: '/work/a.ts' })).toMatchObject({
      subject: '/work/a.ts',
      file: '/work/a.ts',
    })
    expect(call('AskUserQuestion', { questions: [{ question: 'Which one?' }] }).subject).toBe(
      'Which one?',
    )
    expect(call('mcp__github__list_issues', { query: 'bug' })).toMatchObject({
      name: 'github: list_issues',
      subject: 'bug',
    })
    // What a model that gets it wrong may give.
    for (const input of [null, 'ls', [], {}, { command: 3 }]) {
      expect(call('Bash', input).subject).toBe('')
    }
  })

  it('shows a command and what it printed, without the colors of a terminal', () => {
    expect(call('Bash', { command: 'ls' }, { text: '\x1b[32ma.txt\x1b[0m\n' }).parts).toEqual([
      { kind: 'code', text: 'ls', name: 'command.sh' },
      { kind: 'output', text: 'a.txt', failed: false },
    ])
    expect(
      call('Bash', { command: 'true' }, { text: '(Bash completed with no output)' }).parts,
    ).toHaveLength(1)
    expect(
      call(
        'Read',
        { file_path: '/a' },
        { text: '<tool_use_error>No file</tool_use_error>', isError: true },
      ),
    ).toMatchObject({
      status: 'failed',
      parts: [{ kind: 'output', text: 'No file', failed: true }],
    })
  })

  const hunk = {
    oldStart: 1,
    oldLines: 3,
    newStart: 1,
    newLines: 4,
    lines: [' one', '-two', '+TWO', '+two and a half', ' three'],
  }

  it('shows an edit as asked for, and once done, as what it did to the file', () => {
    const input = { file_path: '/a.txt', old_string: 'two', new_string: 'TWO' }
    expect(call('Edit', input, null)).toMatchObject({
      lines: null,
      parts: [{ kind: 'edit', name: '/a.txt', before: 'two', after: 'TWO' }],
    })
    expect(call('Edit', input, { result: { structuredPatch: [hunk] } })).toMatchObject({
      lines: { added: 2, removed: 1 },
      parts: [
        {
          kind: 'patch',
          patch: [
            '--- a//a.txt',
            '+++ b//a.txt',
            '@@ -1,3 +1,4 @@',
            ' one',
            '-two',
            '+TWO',
            '+two and a half',
            ' three',
            '',
          ].join('\n'),
        },
      ],
    })
    expect(call('Edit', input, { text: 'String not found', isError: true })).toMatchObject({
      lines: null,
      status: 'failed',
      parts: [{ kind: 'edit' }, { kind: 'output', text: 'String not found', failed: true }],
    })
  })

  it('shows a new file whole, with how many lines it has', () => {
    const input = { file_path: '/a.txt', content: 'one\ntwo\n' }
    expect(call('Write', input, { result: { structuredPatch: [] } })).toMatchObject({
      lines: { added: 2, removed: 0 },
      parts: [{ kind: 'code', text: 'one\ntwo\n', name: '/a.txt' }],
    })
    expect(call('Write', { ...input, content: '' }, {}).lines).toBeNull()
  })

  it('shows what the user answered, a plan, a list, and what a subagent was asked and said', () => {
    expect(
      call(
        'AskUserQuestion',
        { questions: [{ question: 'Which?' }] },
        { result: { answers: { 'Which?': 'Blue' } } },
      ).parts,
    ).toEqual([{ kind: 'answers', answers: [{ question: 'Which?', answer: 'Blue' }] }])
    expect(call('ExitPlanMode', { plan: '# Plan\n\n1. Look' })).toMatchObject({
      subject: 'Plan',
      parts: [{ kind: 'prose', text: '# Plan\n\n1. Look' }],
    })
    expect(
      call('TodoWrite', {
        todos: [
          { content: 'One', status: 'completed' },
          { content: 'Two', status: 'pending' },
        ],
      }).parts,
    ).toEqual([{ kind: 'prose', text: '- [x] One\n- [ ] Two' }])
    expect(call('Agent', { prompt: 'Look' }, { text: 'Found it' }).parts).toEqual([
      { kind: 'prose', text: 'Look' },
      { kind: 'prose', text: 'Found it' },
    ])
  })
})

const ask = (tool: string, input: Record<string, unknown>, suggestions: unknown[] = []) =>
  claudeAskCard({ id: 7, tool, input, agent: null, suggestions })

const rules = (destination: string, ...ruleContents: string[]) => ({
  type: 'addRules',
  behavior: 'allow',
  destination,
  rules: ruleContents.map((ruleContent) => ({ toolName: 'Bash', ruleContent })),
})

/** What allowing a command from now on takes in, where Claude Code suggests `suggestions`. */
const always = (...suggestions: unknown[]) => {
  const card = ask('Bash', { command: 'npm test' }, suggestions)
  return card.kind === 'approval' ? card.always : undefined
}

/** What there is to see of a call the user is to allow. */
const partsOf = (tool: string, input: Record<string, unknown>) => {
  const card = ask(tool, input)
  return card.kind === 'approval' ? card.call.parts : null
}
const inputPart = (input: object) => ({
  kind: 'code',
  text: JSON.stringify(input, null, 2),
  name: 'input.json',
})

describe('claudeAskCard', () => {
  it('asks to allow a call, and says what allowing it from now on takes in', () => {
    expect(ask('Bash', { command: 'npm test' })).toMatchObject({
      kind: 'approval',
      call: { name: 'Bash', subject: 'npm test' },
      always: null,
    })
    expect(always(rules('localSettings', 'npm test:*', 'npm run:*'))).toEqual({
      kind: 'these',
      these: ['npm test:*', 'npm run:*'],
      session: false,
    })
    expect(always(rules('session', 'npm test:*'))).toMatchObject({ session: true })
    expect(
      always({
        type: 'addRules',
        behavior: 'allow',
        destination: 'session',
        rules: [{ toolName: 'mcp__github__get' }],
      }),
    ).toMatchObject({ these: ['github: get'] })
    expect(always({ type: 'setMode', mode: 'acceptEdits', destination: 'session' })).toEqual({
      kind: 'edits',
    })
    expect(
      always({ type: 'addDirectories', directories: ['/tmp'], destination: 'session' }),
    ).toEqual({ kind: 'these', these: ['/tmp'], session: true })
  })

  it('has all of what the call is to do in sight, each once', () => {
    const command = { command: 'npm test', description: 'Run the tests', timeout: 60_000 }
    expect(partsOf('Bash', { ...command, dangerouslyDisableSandbox: true })).toEqual([
      { kind: 'code', text: 'npm test', name: 'command.sh' },
      inputPart({ dangerouslyDisableSandbox: true }),
    ])
    expect(partsOf('Bash', { ...command, run_in_background: false })).toHaveLength(1)
    expect(partsOf('Grep', { pattern: 'key', path: '/etc' })).toEqual([inputPart({ path: '/etc' })])
    expect(partsOf('Read', { file_path: '/etc/hosts' })).toEqual([])
    const edit = { file_path: '/a.ts', old_string: 'one', new_string: 'two' }
    expect(partsOf('Edit', { ...edit, replace_all: false })).toHaveLength(1)
    expect(partsOf('Edit', { ...edit, replace_all: true })).toEqual([
      expect.objectContaining({ kind: 'edit' }),
      inputPart({ replace_all: true }),
    ])
    const query = { sql: 'drop table issues', force: true }
    expect(partsOf('mcp__db__query', query)).toEqual([inputPart(query)])
  })

  it('offers nothing for good that it cannot say all of', () => {
    expect(always({ type: 'setMode', mode: 'bypassPermissions' })).toBeNull()
    expect(always({ type: 'addRules', behavior: 'deny', rules: [] })).toBeNull()
    expect(always({ type: 'somethingNew' })).toBeNull()
    expect(
      always(
        { type: 'setMode', mode: 'acceptEdits', destination: 'session' },
        { type: 'addDirectories', directories: ['/tmp'], destination: 'session' },
      ),
    ).toBeNull()
  })

  it('asks the questions of its own tool, and to approve a plan', () => {
    const input = {
      questions: [
        {
          question: 'Which color?',
          header: 'Color',
          multiSelect: true,
          options: [
            { label: 'Red', description: 'A red one' },
            { label: 'Blue', preview: 'blue' },
          ],
        },
      ],
    }
    expect(ask('AskUserQuestion', input)).toEqual({
      kind: 'questions',
      questions: [
        {
          question: 'Which color?',
          header: 'Color',
          several: true,
          options: [
            { label: 'Red', description: 'A red one', preview: null },
            { label: 'Blue', description: '', preview: 'blue' },
          ],
        },
      ],
    })
    expect(ask('ExitPlanMode', { plan: '# Plan' })).toEqual({ kind: 'plan', plan: '# Plan' })
    // Where there is none to show, it is a call like any other.
    expect(ask('ExitPlanMode', {}).kind).toBe('approval')
    expect(ask('AskUserQuestion', {}).kind).toBe('approval')
  })
})

/** What Claude Code is told of the user's answer. */
const decision = (
  asked: Partial<ChatViewAsk>,
  ...answer: [Parameters<typeof claudeDecision>[1], boolean?]
) => {
  const [given, skips = false] = answer
  const all = claudeDecision({ tool: 'Bash', input: {}, suggestions: [], ...asked }, given, skips)
  return (all as { hookSpecificOutput: { decision: unknown } }).hookSpecificOutput.decision
}

describe('claudeDecision', () => {
  it('allows a call, once or from now on, or stops the turn', () => {
    const suggestions = [{ type: 'addRules' }]
    expect(decision({ suggestions }, { allow: true })).toEqual({ behavior: 'allow' })
    expect(decision({ suggestions }, { allow: true, always: true })).toEqual({
      behavior: 'allow',
      updatedPermissions: suggestions,
    })
    expect(decision({}, { allow: false })).toEqual({ behavior: 'deny', interrupt: true })
  })

  it('gives the answers with the questions', () => {
    const input = { questions: [{ question: 'Which?' }] }
    expect(
      decision({ tool: 'AskUserQuestion', input }, { allow: true, answers: { 'Which?': 'Blue' } }),
    ).toEqual({ behavior: 'allow', updatedInput: { ...input, answers: { 'Which?': 'Blue' } } })
  })

  it('approves a plan, into skipping permissions where the session was started so', () => {
    const plan = { tool: 'ExitPlanMode', input: { plan: '# Plan' } }
    expect(decision(plan, { allow: true })).toEqual({ behavior: 'allow', updatedInput: plan.input })
    expect(decision(plan, { allow: true }, true)).toEqual({
      behavior: 'allow',
      updatedInput: plan.input,
      updatedPermissions: [{ type: 'setMode', mode: 'bypassPermissions', destination: 'session' }],
    })
  })
})
