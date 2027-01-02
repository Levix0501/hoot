import { describe, expect, it } from 'vitest'
import type { ChatViewAsk, ChatViewRow, ChatViewToolResult, ToolCall } from './chat-view'
import {
  claudeAskCard,
  claudeDecision,
  claudeItems,
  claudePlanFile,
  claudeWords,
  namesPastedPicture,
  toolCall,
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
    if (item.kind === 'background') return [item.state, item.call?.subject ?? null, item.text]
    if (item.kind === 'questions') return ['questions', item.answers]
    return item.kind === 'stopped' || item.kind === 'ended' ? [item.kind] : [item.kind, item.text]
  })

const use = (id: string, command: string) => ({ id, name: 'Bash', input: { command } })

const resultRow = (id: string): ChatViewRow =>
  row('user', '', { results: [{ id, text: 'ok', isError: false }] })

/** What Claude Code is told where the user wants something changed in a plan. */
const feedback = (words: string) =>
  (
    claudeWords(words) as {
      hookSpecificOutput: { decision: { behavior: string; message: string } }
    }
  ).hookSpecificOutput.decision

/** Whether the first call of `rows` runs, is done or failed. */
const status = (rows: ChatViewRow[], busy: boolean) => {
  const item = claudeItems(rows, busy)[0]
  return item?.kind === 'calls' ? item.calls[0]!.status : null
}

it("tells a picture that is in Claude Code's input box alone", () => {
  expect(namesPastedPicture('[Image #12] What is wrong?')).toBe(true)
  expect(namesPastedPicture('[Pasted text #1 +29 lines] [Image]')).toBe(false)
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

  it('has when a call began and was done, by its result where the user was asked something in it', () => {
    const calling = row('assistant', '', { uses: [{ ...use('1', 'ls'), began: 10 }] })
    const times = (result: Partial<ChatViewToolResult>) => {
      const came = row('user', '', { results: [{ id: '1', text: '', isError: false, ...result }] })
      const [item] = claudeItems([calling, came], false)
      return item?.kind === 'calls' && [item.calls[0]!.began, item.calls[0]!.ended]
    }
    expect(times({})).toEqual([10, undefined])
    expect(times({ ended: 30 })).toEqual([10, 30])
    expect(times({ began: 20, ended: 30 })).toEqual([20, 30])
  })

  it('ends a turn once, whether it was done or the user stopped it, with how long that took', () => {
    const answer = row('assistant', 'Done.')
    const ended = row('ended', '', { id: 'e', took: 5_000 })
    const stopped = row('user', '[Request interrupted by user]', { id: 's' })
    const ends = (...rows: ChatViewRow[]) => claudeItems([answer, ...rows], false).slice(1)
    expect(ends(ended)).toEqual([{ kind: 'ended', id: 'e', took: 5_000 }])
    expect(ends(stopped)).toEqual([{ kind: 'stopped', id: 's' }])
    const both = [{ kind: 'stopped', id: 's', took: 5_000 }]
    expect(ends(stopped, ended)).toEqual(both)
    expect(ends(ended, stopped)).toEqual(both)
    // The end of another turn.
    expect(ends(ended, answer, stopped)).toHaveLength(3)
  })

  it('has a plan by itself, approved or not, and what the user wants changed in it as their message', () => {
    const plan = { kind: 'plan', id: '1', text: '# Plan', approved: false }
    const input = { plan: plan.text }
    const asked = row('assistant', '', { uses: [{ id: '1', name: 'ExitPlanMode', input }] })
    const after = (text: string, isError = true) =>
      claudeItems([asked, row('user', '', { results: [{ id: '1', text, isError }] })], true)
    expect(claudeItems([asked], true)).toEqual([plan])
    expect(after('User has approved your plan.', false)).toEqual([{ ...plan, approved: true }])
    // What it says by then, and what Claude may do from then on.
    const result = { id: '1', text: '', result: { plan: '# Another' }, isError: false }
    const came = row('user', '', { results: [{ ...result, mode: 'auto' }] })
    expect(claudeItems([asked, came], true)).toEqual([
      { ...plan, text: '# Another', approved: true, mode: 'auto' },
    ])
    const stopped = "The user doesn't want to take this action right now. STOP what you are doing"
    expect(after(stopped)).toEqual([plan])
    const { message } = feedback('Smaller steps')
    expect(after(message)).toEqual([
      plan,
      { kind: 'message', id: '1/words', text: 'Smaller steps' },
    ])
    // What went wrong is a call as any other.
    expect(after('You are not in plan mode.')).toMatchObject([
      {
        kind: 'calls',
        calls: [{ status: 'failed', parts: [{ kind: 'prose' }, { failed: true }] }],
      },
    ])
  })

  it('has questions by themselves, with the answers, and what the user said in place of any as their message', () => {
    const input = { questions: [{ question: 'Which?', options: [{ label: 'Blue' }] }] }
    const asks = { id: '1', name: 'AskUserQuestion', input }
    const after = (result: Partial<ChatViewToolResult>) => {
      const came = { id: '1', text: '', isError: false, ...result }
      return claudeItems(
        [row('assistant', '', { uses: [asks] }), row('user', '', { results: [came] })],
        true,
      )
    }
    const options = [{ label: 'Blue', description: '', preview: null }]
    const questions = [{ question: 'Which?', header: '', options, several: false }]
    const asked = { kind: 'questions', id: '1', questions }
    const waits = row('assistant', '', { uses: [asks] })
    expect(claudeItems([waits], true)).toEqual([{ ...asked, answers: null }])
    // It has yet to write what it asks.
    const unwritten = row('assistant', '', { uses: [{ ...asks, input: {} }] })
    expect(claudeItems([unwritten], true)).toEqual([])
    const answers = { 'Which?': 'Blue' }
    expect(after({ result: { answers } })).toEqual([{ ...asked, answers: ['Blue'] }])
    const none = { ...asked, answers: [''] }
    const stopped = "The user doesn't want to take this action right now. STOP what you are doing"
    expect(after({ text: stopped, isError: true })).toEqual([none])
    expect(after({ text: feedback('Neither').message, isError: true })).toEqual([
      none,
      { kind: 'message', id: '1/words', text: 'Neither' },
    ])
    // Claude Code's own words, not the user's.
    const talks = 'The user wants to clarify these questions.'
    expect(after({ text: feedback(talks).message, isError: true })).toEqual([none])
    // What went wrong is a call as any other.
    expect(after({ text: 'InputValidationError', isError: true })).toMatchObject([
      { kind: 'calls', calls: [{ status: 'failed', subject: 'Which?' }] },
    ])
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
          '<system-reminder>\nBe brief.\n</system-reminder>\nWhat is <task-notification>?',
        ),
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
      ['message', 'What is <task-notification>?'],
      ['message', 'Read this:\nline 1\nline 2\nand go on'],
      ['compacted', 'So far…'],
      ['note', 'Unknown command: /nothing'],
    ])
  })

  it('has with a message when it was sent, and whether the conversation can go back to before it', () => {
    const known = { at: 5, rewinds: true }
    expect(
      claudeItems([row('user', 'Look', known), row('user', 'Go'), row('assistant', 'Yes')], false),
    ).toMatchObject([
      { kind: 'message', text: 'Look', ...known },
      expect.not.objectContaining({ at: expect.anything(), rewinds: expect.anything() }),
      { kind: 'prose', text: 'Yes' },
    ])
  })

  it('tells of something in the background by the call that began it, not by what Claude says that is for', () => {
    const told = (...lines: string[]) =>
      row('user', `<task-notification>\n<task-id>b1</task-id>\n${lines.join('\n')}`)
    const ended = (id: string, state: string) =>
      told(
        `<tool-use-id>${id}</tool-use-id>`,
        `<status>${state}</status>`,
        '<summary>Background command "Run the tests" ended</summary>\n</task-notification>',
      )
    expect(
      shown([
        row('assistant', '', { uses: [use('1', 'npm test')] }),
        resultRow('1'),
        ended('1', 'completed'),
        ended('1', 'failed'),
        ended('1', 'killed'),
        // Begun further up than what is shown.
        ended('0', 'completed'),
        told(
          '<summary>Monitor event: "Watch the server"</summary>',
          '<event>Ready\n<status>failed</status></event>\n</task-notification>',
        ),
      ]),
    ).toEqual([
      ['calls', 'npm test'],
      ['done', 'npm test', ''],
      ['failed', 'npm test', ''],
      ['stopped', 'npm test', ''],
      ['done', null, ''],
      ['running', null, 'Ready\n<status>failed</status>'],
    ])
  })

  it('has a summary of what came before without what Claude Code tells the model around it', () => {
    const start =
      'This session is being continued from a previous conversation that ran out of context.'
    const reminder = '<system-reminder>\n<tools-used>Bash</tools-used>\n</system-reminder>'
    const more = 'If you need specific details from before compaction (like code), read it at: /a'
    const summary = '1. The task:\n   Fix it.'
    const whole = `${start} The summary below covers it.\n\n${reminder}\nSummary:\n${summary}`
    const goOn = '\nContinue the conversation from where it left off.'
    expect(shown([row('user', `${whole}\n\n${more}${goOn}`)])).toEqual([['compacted', summary]])
    // One that took that over from the summary before it.
    expect(shown([row('user', `${whole}\n\n${more}\n\n${more}${goOn}`)])).toEqual([
      ['compacted', summary],
    ])
    expect(shown([row('user', `${whole}`)])).toEqual([['compacted', summary]])
  })

  it('updates a background subagent call in place with outcome, usage and answer without a trailing background row', () => {
    const agent = {
      id: 'a',
      name: 'Agent',
      input: { description: 'Count', subagent_type: 'Explore', prompt: 'Count it' },
      began: 1_000,
    }
    const launched = {
      isAsync: true,
      status: 'async_launched',
      agentId: 'agent_x',
      resolvedModel: 'claude-haiku-4-5-20251001',
    }
    const text = 'Async agent launched successfully. (This tool result is internal metadata.)'
    const started = [
      row('assistant', '', { uses: [agent] }),
      row('user', '', {
        results: [{ id: 'a', text, isError: false, result: launched, began: 1_000, ended: 1_020 }],
      }),
    ]
    const told = (
      result: string,
      outcomeStatus = 'completed',
      at = 9_500,
      usage = '<usage><total_tokens>4200</total_tokens><tool_uses>5</tool_uses></usage>',
    ) =>
      row(
        'user',
        `<task-notification>\n<tool-use-id>a</tool-use-id>\n<status>${outcomeStatus}</status>\n<summary>Done</summary>\n<result>${result}</result>\n${usage}\n</task-notification>`,
        { at },
      )
    const callOf = (busy: boolean, ...rows: ChatViewRow[]) => {
      const items = claudeItems([...started, ...rows], busy)
      const first = items[0]
      return {
        items,
        call: first?.kind === 'calls' ? first.calls[0]! : undefined,
      }
    }

    // While running in the background before any notification arrives.
    const active = callOf(true)
    expect(active.call?.status).toBe('running')
    expect(active.call?.ended).toBeUndefined()
    expect(active.call?.subagent).toEqual({
      id: 'agent_x',
      type: 'Explore',
      model: 'claude-haiku-4-5-20251001',
      background: true,
    })
    expect(active.call?.parts.map((part) => 'text' in part && part.text)).toEqual(['Count it'])

    // Once completed: updates status, end time, usage and answer without emitting a duplicate background row.
    const done = callOf(false, told('It has **1** line.\n\n- `a.txt`'))
    expect(done.items.map((item) => item.kind)).toEqual(['calls'])
    expect(done.call?.status).toBe('done')
    expect(done.call?.ended).toBe(9_500)
    expect(done.call?.subagent).toMatchObject({ toolCalls: 5, tokens: 4200 })
    expect(done.call?.parts.map((part) => 'text' in part && part.text)).toEqual([
      'Count it',
      'It has **1** line.\n\n- `a.txt`',
    ])

    // Failed background subagent marks the call failed.
    const failed = callOf(false, told('Exit code 1', 'failed', 12_000, ''))
    expect(failed.call?.status).toBe('failed')
    expect(failed.call?.ended).toBe(12_000)

    // Falls back to parsing agentId from result text and ignores inherit/default model placeholders.
    const fallback = claudeItems(
      [
        row('assistant', '', {
          uses: [
            {
              id: 'b',
              name: 'Agent',
              input: { description: 'Fallback', model: 'inherit', run_in_background: 'true' },
            },
          ],
        }),
        row('user', '', {
          results: [
            {
              id: 'b',
              text: 'Async agent launched successfully.\nagentId: a9f001 (internal ID)',
              isError: false,
            },
          ],
        }),
      ],
      true,
    )
    const fallbackCall = fallback[0]?.kind === 'calls' ? fallback[0].calls[0] : undefined
    expect(fallbackCall?.status).toBe('running')
    expect(fallbackCall?.subagent).toEqual({ id: 'a9f001', background: true })

    // Latest notification wins when a subagent completes again.
    expect(
      callOf(false, told('One.'), told('Two.')).call?.parts.map(
        (part) => 'text' in part && part.text,
      ),
    ).toEqual(['Count it', 'Two.'])

    // Claude was told during its turn, of which the user is told by the call alone.
    const reminder = row(
      'user',
      `<system-reminder>\nThis is an automated event.\n\n${told('It has 1.').text}\n</system-reminder>`,
    )
    expect(callOf(false, reminder).call?.parts.map((part) => 'text' in part && part.text)).toEqual([
      'Count it',
      'It has 1.',
    ])
    expect(shown([reminder])).toEqual([])
  })
})

/** The calls of Claude's by which it keeps what it means to do, each with what came of it, as what they show. */
const tasks = (...calls: [name: string, input: object, result: object | null, text?: string][]) => {
  const rows = calls.flatMap(([name, input, result, text = ''], index) => [
    row('assistant', '', { uses: [{ id: `t${index}`, name, input }] }),
    ...(result === null
      ? []
      : [row('user', '', { results: [{ id: `t${index}`, text, isError: false, result }] })]),
  ])
  const [item] = claudeItems(rows, true)
  const marks = { open: ' ', now: '>', done: 'x', dropped: '-' }
  return (item?.kind === 'calls' ? item.calls : []).map(({ subject, status: how, parts }) => [
    subject,
    ...parts.map((part) =>
      part.kind === 'todos'
        ? part.todos.map((todo) => `${marks[todo.status]} ${todo.text}`).join(', ')
        : `${how}: ${'text' in part ? part.text : part.kind}`,
    ),
  ])
}
const create = (id: string, subject: string): [string, object, object] => [
  'TaskCreate',
  { subject, description: 'At length' },
  { task: { id, subject } },
]
const update = (taskId: string, input: object): [string, object, object] => [
  'TaskUpdate',
  { taskId, ...input },
  { success: true, taskId },
]

describe('what Claude means to do', () => {
  it('is all of it at each call that tells of one thing', () => {
    expect(
      tasks(
        create('1', 'Look'),
        create('2', 'Build'),
        update('1', { status: 'in_progress' }),
        update('1', { status: 'completed' }),
        update('2', { subject: 'Build it' }),
        update('2', { status: 'deleted' }),
      ),
    ).toEqual([
      ['Look', '  Look'],
      ['Build', '  Look,   Build'],
      ['Look', '> Look,   Build'],
      ['Look', 'x Look,   Build'],
      ['Build it', 'x Look,   Build it'],
      ['Build it', 'x Look'],
    ])
  })

  it('starts anew once all of it is done', () => {
    const done = update('1', { status: 'completed' })
    expect(tasks(create('1', 'Look'), done, create('2', 'Build')).at(-1)).toEqual([
      'Build',
      '  Build',
    ])
  })

  it('is known by a list of it, or has the number of a thing that nothing names', () => {
    const listed = [
      { id: '3', subject: 'Test', status: 'in_progress' },
      { id: '4', subject: 'Ship', status: 'pending' },
    ]
    expect(
      tasks(
        update('3', { status: 'completed' }),
        ['TaskList', {}, { tasks: listed }],
        ['TaskGet', { taskId: '4' }, { task: listed[1]! }],
      ),
    ).toEqual([
      ['', 'x #3'],
      ['', '> Test,   Ship'],
      ['Ship', '> Test,   Ship'],
    ])
  })

  it('stays as it was where a call failed, or has yet to be done', () => {
    const wrong = { success: false, taskId: '9' }
    expect(
      tasks(
        create('1', 'Look'),
        ['TaskUpdate', { taskId: '9', status: 'completed' }, wrong, 'Task not found'],
        ['TaskCreate', { subject: 'Build' }, null],
        update('1', { status: 'completed' }),
      ),
    ).toEqual([
      ['Look', '  Look'],
      ['', 'failed: Task not found'],
      ['Build', '  Look,   Build'],
      ['Look', 'x Look'],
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

/** What came of a command that failed. */
const failed = (text: string) =>
  call('Bash', { command: 'npm test' }, { text, isError: true }).parts.slice(1)

/** What there is to see of a search of Claude's that came to `results`. */
const search = (...results: unknown[]) =>
  call('WebSearch', { query: 'owls' }, { text: 'Links: […]', result: { results } }).parts
const pages = (...of: { title: string; url: string }[]) => ({
  kind: 'pages',
  pages: of.map(({ title, url }) => ({ title, address: url, excerpt: '' })),
})

describe('toolCall', () => {
  it('says what it is for on one line', () => {
    expect(call('Bash', { command: 'ls', description: 'List the files' }).subject).toBe('ls')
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

  it('shows a command and what it printed, in the colors of a terminal', () => {
    const printed = '\x1b[32ma.txt\x1b[0m'
    expect(call('Bash', { command: 'ls' }, { text: `\x1b[2K\x1b[?25l${printed}\n` }).parts).toEqual(
      [
        { kind: 'command', text: 'ls', language: 'sh' },
        { kind: 'output', text: printed, failed: false },
      ],
    )
    expect(
      call('Bash', { command: 'true' }, { text: '(Bash completed with no output)' }).parts,
    ).toHaveLength(1)
  })

  it('shows what a command is for with it, where Claude says that, and one that it watches as well', () => {
    const purpose = 'See what fails'
    const given = { command: 'tail -f a.log', description: purpose }
    const command = { kind: 'command', text: 'tail -f a.log', language: 'sh', purpose }
    expect(call('Bash', given, null).parts).toEqual([command])
    expect(call('PowerShell', given, null).parts).toEqual([{ ...command, language: 'ps1' }])
    expect(call('Monitor', { ...given, timeout_ms: 1 }, null)).toMatchObject({
      subject: 'tail -f a.log',
      parts: [command],
    })
    // Not a command, but an address.
    const socket = { ws: { url: 'wss://a.dev' }, description: 'Deploys' }
    expect(call('Monitor', socket, null)).toMatchObject({
      subject: 'Deploys',
      parts: [inputPart(socket)],
    })
  })

  it('tells what a command that failed ended with apart from what it printed', () => {
    expect(failed('Exit code 1\nIt broke')).toEqual([
      { kind: 'output', text: 'It broke', failed: true, exit: 1 },
    ])
    expect(failed('Exit code 127')).toEqual([{ kind: 'output', text: '', failed: true, exit: 127 }])
    expect(failed('Command timed out after 2m')).toEqual([
      { kind: 'output', text: 'Command timed out after 2m', failed: true },
    ])
  })

  it('shows what went wrong with how a tool was called', () => {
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

  it('has the pictures the tool gave back, and none of what stands for them in its words', () => {
    const shot = '[Image: source: /me/.claude/cache/a [1].png]'
    expect(call('Read', { file_path: '/a.png' }, { pictures: 1 })).toMatchObject({
      pictures: 1,
      parts: [],
    })
    expect(
      call('mcp__shots__both', {}, { text: `${shot}\nTwo of them.\n${shot}`, pictures: 2 }),
    ).toMatchObject({
      pictures: 2,
      parts: [{ kind: 'output', text: 'Two of them.', failed: false }],
    })
    // Where the picture does not show, its words are what there is of it.
    const without = call('mcp__shots__both', {}, { text: shot })
    expect(without).toMatchObject({ parts: [{ kind: 'output', text: shot }] })
    expect(without).not.toHaveProperty('pictures')
  })

  it('leaves out what Claude Code adds to a file for the model, but no line of the file', () => {
    const note = '<system-reminder>This memory is 3 days old.</system-reminder>'
    const read = (text: string) => call('Read', { file_path: '/a.md' }, { text }).parts
    expect(read(`${note}\n1\tone\n2\t${note}`)).toEqual([
      { kind: 'output', text: `1\tone\n2\t${note}`, failed: false },
    ])
    expect(read(note)).toEqual([])
    expect(call('Bash', { command: 'cat a' }, { text: note }).parts).toHaveLength(2)
  })

  it('shows a list, and what a subagent was asked and said', () => {
    expect(
      call('TodoWrite', {
        todos: [
          { content: 'One', status: 'completed' },
          { content: 'Two', status: 'in_progress' },
          { content: 'Three', status: 'pending' },
        ],
      }),
    ).toMatchObject({
      subject: 'Two',
      parts: [
        {
          kind: 'todos',
          todos: [
            { text: 'One', status: 'done' },
            { text: 'Two', status: 'now' },
            { text: 'Three', status: 'open' },
          ],
        },
      ],
    })
    expect(call('Agent', { prompt: 'Look' }, { text: 'Found it' }).parts).toEqual([
      { kind: 'prose', text: 'Look' },
      { kind: 'prose', text: 'Found it' },
    ])
  })

  it('leaves out what a tool says for Claude around what a subagent answered, or of a skill', () => {
    const framed = '[Subagent hand-back] The report follows:\n  It has 1 line.\nagentId: x'
    const content = [{ type: 'text', text: 'It has 1 line.' }]
    expect(
      call('Agent', { prompt: 'Look' }, { text: framed, result: { status: 'completed', content } })
        .parts[1],
    ).toEqual({ kind: 'prose', text: 'It has 1 line.' })
    expect(call('Skill', { skill: 'commit' }, { text: 'Launching skill: commit' }).parts).toEqual(
      [],
    )
  })

  it('shows the pages a search found, each once, and what the model says of them', () => {
    const owls = { title: 'Owls', url: 'https://owls.dev/a' }
    const bats = { title: 'Bats', url: 'https://bats.dev/' }
    expect(
      search({ content: [owls, bats] }, 'Owls hunt at **night**.', { content: [owls] }),
    ).toEqual([pages(owls, bats), { kind: 'prose', text: 'Owls hunt at **night**.' }])
    expect(search('<search_query>owls</search_query>')).toEqual([pages()])
    expect(search('Owls hunt at night.')).toEqual([{ kind: 'prose', text: 'Owls hunt at night.' }])
    expect(search({ content: [{ title: 'Bad', url: 'file:///etc/hosts' }] })).toEqual([pages()])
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
  return card.kind === 'approval' ? card.calls[0]!.parts : null
}
const inputPart = (input: object) => ({ kind: 'input', input })

describe('claudeAskCard', () => {
  it('asks to allow a call, and says what allowing it from now on takes in', () => {
    expect(ask('Bash', { command: 'npm test' })).toMatchObject({
      kind: 'approval',
      calls: [{ name: 'Bash', subject: 'npm test' }],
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
      { kind: 'command', text: 'npm test', language: 'sh', purpose: 'Run the tests' },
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
    const plan = { kind: 'plan', plan: '# Plan', stops: true, takesWords: true }
    expect(ask('ExitPlanMode', { plan: '# Plan' })).toEqual({
      ...plan,
      modes: ['auto', 'default'],
      edits: false,
    })
    // Where there is none to show, it is a call like any other.
    expect(ask('ExitPlanMode', {}).kind).toBe('approval')
    expect(ask('AskUserQuestion', {}).kind).toBe('approval')
  })

  it('has a plan that the user can edit where its file is known, and the mode of a session that may skip permissions', () => {
    const input = { plan: '# Plan', planFilePath: '/plans/a.md' }
    const card = claudeAskCard({
      id: 1,
      tool: 'ExitPlanMode',
      input,
      agent: null,
      suggestions: [],
      skips: true,
      edited: '# Another',
    })
    expect(card).toMatchObject({
      plan: '# Plan',
      edited: '# Another',
      edits: true,
      modes: ['bypassPermissions', 'default'],
    })
    expect(claudePlanFile({ tool: 'ExitPlanMode', input })).toBe('/plans/a.md')
    expect(claudePlanFile({ tool: 'ExitPlanMode', input: { plan: '# Plan' } })).toBeNull()
    expect(claudePlanFile({ tool: 'Write', input })).toBeNull()
  })
})

/** What Claude Code is told of the user's answer. */
const decision = (asked: Partial<ChatViewAsk>, answer: Parameters<typeof claudeDecision>[1]) => {
  const all = claudeDecision({ tool: 'Bash', input: {}, suggestions: [], ...asked }, answer)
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

  it('has Claude go on with its plan by the words of the user, without an end to its turn', () => {
    expect(feedback('Smaller steps')).toEqual({
      behavior: 'deny',
      message: expect.stringMatching(/the user said:\nSmaller steps$/),
    })
  })

  it('approves a plan, into the mode the user picked', () => {
    const plan = { tool: 'ExitPlanMode', input: { plan: '# Plan' } }
    expect(decision(plan, { allow: true })).toEqual({ behavior: 'allow', updatedInput: plan.input })
    expect(decision(plan, { allow: true, mode: 'acceptEdits' })).toEqual({
      behavior: 'allow',
      updatedInput: plan.input,
      updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }],
    })
    // As the user edited it.
    expect(decision({ ...plan, edited: '# Another' }, { allow: true })).toEqual({
      behavior: 'allow',
      updatedInput: { plan: '# Another' },
    })
  })
})
