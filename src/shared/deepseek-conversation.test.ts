import { describe, expect, it } from 'vitest'
import type { ChatViewAsk, ToolCall } from './chat-view'
import {
  deepSeekAnswer,
  deepSeekAskCard,
  deepSeekItems,
  deepSeekPlanFeedback,
  deepSeekRows,
  type DeepSeekEvent,
} from './deepseek-conversation'

const text = (written: string) => [{ type: 'text', text: written }]
const user = (id: string, written: string, source: object = { kind: 'user' }): DeepSeekEvent => ({
  type: 'user/message',
  data: { id, content: text(written), source },
})
const call = (name: string, given: unknown): DeepSeekEvent => ({
  type: 'tool/call',
  data: { callId: 'c1', name, arguments: JSON.stringify(given) },
})
const result = (written: string, more: { isError?: boolean; meta?: unknown } = {}) => ({
  type: 'tool/result',
  data: {
    message: { toolCallId: 'c1', content: text(written), isError: more.isError ?? false },
    meta: more.meta,
  },
})
const rowsOf = (...events: DeepSeekEvent[]) => events.flatMap(deepSeekRows)
const end = (reason: object) => rowsOf({ type: 'turn/end', data: { turn: 3, reason } })

/** What a call shows as, with what came of it, if anything. */
function calls(name: string, given: unknown, came?: DeepSeekEvent, busy = true): ToolCall[] {
  const events = [call(name, given), ...(came === undefined ? [] : [came])]
  const [item] = deepSeekItems(rowsOf(...events), busy)
  return item?.kind === 'calls' ? item.calls : []
}

const asks = (input: Record<string, unknown>, tool = 'bash'): ChatViewAsk => ({
  id: 7,
  tool,
  input,
  agent: null,
  suggestions: [],
})

describe('what happens in a conversation', () => {
  it('is what the user and the harness wrote, and nothing the harness tells itself', () => {
    const rows = rowsOf(
      user('u1', 'Fix the tests'),
      user('u2', 'You are in /work.', { kind: 'reminder' }),
      user('u3', 'The job ended: 0', { kind: 'tool-jobs', summary: 'npm test ended' }),
      {
        type: 'assistant/message',
        data: {
          message: {
            id: 'a1',
            content: [{ type: 'reasoning', text: 'Hm' }, ...text('First.'), ...text('Then.')],
          },
        },
      },
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    )
    expect(rows).toEqual([
      { id: 'u1', role: 'user', text: 'Fix the tests' },
      { id: 'u3', role: 'notice', text: 'npm test ended' },
      { id: 'a1', role: 'assistant', text: 'First.\n\nThen.' },
    ])
  })

  it('says why a turn ended otherwise than by itself', () => {
    const stopped = [{ id: 'turn:3', role: 'stopped', text: '' }]
    expect(end({ kind: 'aborted' })).toEqual(stopped)
    expect(end({ kind: 'interrupted' })).toEqual(stopped)
    expect(end({ kind: 'error', error: { message: '401 Unauthorized' } })).toEqual([
      { id: 'turn:3', role: 'notice', level: 'error', text: '401 Unauthorized' },
    ])
    expect(end({ kind: 'max-tokens' })[0]!.role).toBe('notice')
  })

  it('has a command by what the user typed, and what it printed', () => {
    const run = { commandId: 'k', name: 'compact', args: ' the plan' }
    const done = { commandId: 'k', kind: 'success', text: 'Compacted.' }
    expect(
      rowsOf(
        { type: 'command/run', data: run },
        { type: 'command/done', data: done },
        { type: 'command/done', data: { ...done, kind: 'error' } },
      ),
    ).toEqual([
      { id: 'k', role: 'user', text: '/compact the plan' },
      { id: 'k/done', role: 'output', text: 'Compacted.' },
      { id: 'k/done', role: 'notice', level: 'error', text: 'Compacted.' },
    ])
    const summary = { compactionId: 'z', summary: text('What went before.') }
    expect(rowsOf({ type: 'compaction/summary', data: summary })).toEqual([
      { id: 'z', role: 'compacted', text: 'What went before.' },
    ])
  })
})

describe('a call', () => {
  it('has how many pictures came of it, and not what the harness says of one it read', () => {
    const picture = { type: 'image', attachment: {} }
    const message = { toolCallId: 'c1', content: [...text('A picture.'), picture, picture] }
    const came = { type: 'tool/result', data: { message } }
    expect(calls('read_image', { file_path: 'a.png' }, came)).toMatchObject([
      { name: 'View image', file: 'a.png', pictures: 2, parts: [] },
    ])
    expect(calls('mcp__shots__both', {}, came)).toMatchObject([
      { pictures: 2, parts: [{ kind: 'output', text: 'A picture.' }] },
    ])
    expect(calls('read_image', { file_path: 'a.png' }, result('Gone'))[0]).not.toHaveProperty(
      'pictures',
    )
  })

  it('runs while nothing came of it and the harness is at work', () => {
    expect(calls('bash', { command: 'npm test' })[0]!.status).toBe('running')
    expect(calls('bash', { command: 'npm test' }, undefined, false)[0]!.status).toBe('done')
  })

  it('of a command shows it with what it printed, and failed where it says it went wrong', () => {
    const given = { command: 'npm test', description: 'Run the tests' }
    const [ran] = calls('bash', given, result('3 passed'))
    expect(ran).toMatchObject({ name: 'Bash', subject: 'Run the tests', status: 'done' })
    expect(ran!.parts.map((part) => ('text' in part ? part.text : ''))).toEqual([
      'npm test',
      '3 passed',
    ])
    expect(calls('bash', given, result('(no output)'))[0]!.parts).toHaveLength(1)
    expect(calls('bash', given, result('1 failed\n[exit code: 1]'))[0]!.status).toBe('failed')
    expect(calls('bash', given, result('fine\n[exit code: 0]'))[0]!.status).toBe('done')
    expect(calls('bash', given, result('No.', { isError: true }))[0]!.status).toBe('failed')
  })

  it('of an edit shows the places it changed, as the harness recorded them', () => {
    const diffs = [
      { path: '/work/a.ts', oldText: 'one\ntwo\nthree', newText: 'one\n2\nthree' },
      { path: '/work/a.ts', oldText: 'x', newText: 'x\ny' },
    ]
    const given = { file_path: '/work/a.ts', old_string: 'two', new_string: '2' }
    const [edited] = calls('edit', given, result('Edited.', { meta: { diffs } }))
    expect(edited).toMatchObject({ name: 'Edit', file: '/work/a.ts' })
    expect(edited!.lines).toEqual({ added: 2, removed: 1 })
    expect(edited!.parts).toEqual([
      { kind: 'edit', name: '/work/a.ts', before: 'one\ntwo\nthree', after: 'one\n2\nthree' },
      { kind: 'edit', name: '/work/a.ts', before: 'x', after: 'x\ny' },
    ])
    // Before it is done, what the model wants of it.
    expect(calls('edit', given)[0]!.parts).toEqual([
      { kind: 'edit', name: '/work/a.ts', before: 'two', after: '2' },
    ])
    const [written] = calls('write', { file_path: '/work/b.ts', content: 'a\nb\n' }, result('Ok'))
    expect(written).toMatchObject({ name: 'Write', lines: { added: 2, removed: 0 } })
  })

  it('of a patch is one for each file it changes', () => {
    const patch = [
      '*** Begin Patch',
      '*** Add File: new.ts',
      '+one',
      '+two',
      '*** Update File: src/old.ts',
      '*** Move to: src/other.ts',
      '@@',
      '-a',
      '+b',
      '*** Delete File: gone.ts',
      '*** End Patch',
    ].join('\n')
    const diffs = [{ path: '/work/src/other.ts', oldText: 'a', newText: 'b' }]
    const shown = calls('apply_patch', { input: patch }, result('Done', { meta: { diffs } }))
    expect(shown.map(({ id, name, subject, lines }) => [id, name, subject, lines])).toEqual([
      ['c1', 'Write', 'new.ts', { added: 2, removed: 0 }],
      ['c1/1', 'Edit', 'src/old.ts → src/other.ts', { added: 1, removed: 1 }],
      ['c1/2', 'Delete', 'gone.ts', null],
    ])
    const failed = calls('apply_patch', { input: patch }, result('No such file', { isError: true }))
    expect(failed.map(({ status }) => status)).toEqual(['failed', 'failed', 'failed'])
    expect(failed.filter(({ parts }) => JSON.stringify(parts).includes('No such'))).toHaveLength(1)
  })

  it('of a question shows what the user answered', () => {
    const questions = [
      { id: 'q1', question: 'Which?' },
      { id: 'q2', question: 'Why?' },
    ]
    const answers = [
      { id: 'q1', selected: ['A', 'B'] },
      { id: 'q2', selected: [], custom: 'It is faster' },
    ]
    const [asked] = calls('ask_user_question', { questions }, result(JSON.stringify({ answers })))
    expect(asked!.parts).toEqual([
      {
        kind: 'answers',
        answers: [
          { question: 'Which?', answer: 'A, B' },
          { question: 'Why?', answer: 'It is faster' },
        ],
      },
    ])
  })

  it('of any other tool goes by its name, with what it was given', () => {
    const [other] = calls('mcp__docs__find', { query: 'panes' }, result('Found'))
    expect(other!.subject).toBe('panes')
    expect(other!.parts.length).toBeGreaterThan(1)
    // What the model wrote that is no JSON.
    const broken = { type: 'tool/call', data: { callId: 'c1', name: 'read', arguments: '{"fi' } }
    expect(deepSeekItems(rowsOf(broken), false)).toHaveLength(1)
  })
})

describe('what the harness asks', () => {
  it('is to be allowed a call, with why, and is answered once', () => {
    const given = { command: 'curl x', sandbox_permissions: 'network', timeoutMs: 5 }
    const ask = asks({ given, reason: 'Needs the network' })
    const card = deepSeekAskCard(ask)
    expect(card).toMatchObject({ kind: 'approval', always: null, calls: [{ name: 'Bash' }] })
    const shown = JSON.stringify(card)
    expect(shown).toContain('Needs the network')
    expect(shown).not.toContain('sandbox_permissions')
    expect(deepSeekAnswer(ask, { allow: true })).toBe('allowed-once')
    expect(deepSeekAnswer(ask, { allow: false })).toBe('rejected')
    expect(deepSeekPlanFeedback(ask, 'no')).toBeNull()
  })

  it('is questions, answered by what is picked and written, each by its id', () => {
    const questions = [
      {
        id: 'q1',
        question: 'Which?',
        options: [{ label: 'A' }, { label: 'B, or C' }, { label: 'D' }],
        multiSelect: true,
      },
      {
        id: 'q2',
        question: 'Why?',
        detail: 'In a word.',
        options: [{ label: 'Fast' }],
        current: 'Fast',
      },
    ]
    const ask = asks({ questions })
    expect(deepSeekAskCard(ask)).toMatchObject({
      kind: 'questions',
      questions: [
        { question: 'Which?', several: true },
        { question: 'Why?\n\nIn a word.', current: 'Fast' },
      ],
    })
    const answers = { 'Which?': 'A, B, or C, and E', 'Why?\n\nIn a word.': 'Fast' }
    expect(deepSeekAnswer(ask, { allow: true, answers })).toEqual({
      answers: [
        { id: 'q1', selected: ['A', 'B, or C'], custom: 'and E' },
        { id: 'q2', selected: ['Fast'] },
      ],
    })
    // What is written that only starts as an option is no pick of it.
    const other = { 'Which?': 'D', 'Why?\n\nIn a word.': 'Faster, it is' }
    expect(deepSeekAnswer(ask, { allow: true, answers: other })).toEqual({
      answers: [
        { id: 'q1', selected: ['D'] },
        { id: 'q2', selected: [], custom: 'Faster, it is' },
      ],
    })
    expect(deepSeekAnswer(ask, { allow: false })).toBeNull()
  })

  it('is a plan to approve, or to change by what the user says of it', () => {
    const plan = {
      id: 'p',
      question: 'Go on?',
      detail: '# Plan',
      intent: { kind: 'plan-review', approve: 'Approve' },
      options: [{ label: 'Approve' }, { label: 'Keep planning' }],
    }
    const ask = asks({ questions: [plan] }, 'questions')
    expect(deepSeekAskCard(ask)).toEqual({ kind: 'plan', plan: '# Plan' })
    expect(deepSeekAnswer(ask, { allow: true })).toEqual({
      answers: [{ id: 'p', selected: ['Approve'] }],
    })
    expect(deepSeekAnswer(ask, { allow: false })).toBeNull()
    expect(deepSeekPlanFeedback(ask, 'Smaller steps')).toEqual({
      answers: [{ id: 'p', selected: ['Keep planning'], custom: 'Smaller steps' }],
    })
  })
})
