import { describe, expect, it } from 'vitest'
import type { Fields } from '../../shared/conversation-parts'
import {
  lightMessage,
  shownInbox,
  shownMessages,
  withOpenCodeEvent,
  type OpenCodeConversation,
} from './opencode-messages'

const NOTHING: OpenCodeConversation = { messages: [], inbox: [], revertedFrom: null }

/** What happened in a conversation, one thing after the other, each by its type and what it tells. */
type Happened = [type: string, data?: Fields]

/** A conversation once all that `happened` in it, each of which the server tells twice. */
function after(happened: Happened[], before = NOTHING): OpenCodeConversation {
  return happened.reduce((conversation, [type, data = {}], index) => {
    const event = { id: `evt_${index}`, type: `session.${type}`, created: index, data, folder: '' }
    return withOpenCodeEvent(withOpenCodeEvent(conversation, event), event)
  }, before)
}

const sent = (id: string, text: string, type = 'user'): Happened => [
  'inbox.enqueued',
  { inboxID: id, item: { type, payload: { text }, delivery: 'steer' } },
]
const read = (id: string): Happened => ['inbox.delivered', { inboxID: id }]
/** Something of the step `m1`. */
const inStep = (type: string, data: Fields = {}): Happened => [
  type,
  { assistantMessageID: 'm1', ...data },
]
const STEP = inStep('step.started', { agent: 'build', started: 0 })
/** The step `m1` of a conversation. */
const stepOf = ({ messages }: OpenCodeConversation) =>
  messages.find(({ id }) => id === 'm1') as Fields
/** When the call `c1` was written, ran and was done, the last thing that happened to it being `type`. */
const timeOf = (type: string) => {
  const name = inStep('tool.input.started', { id: 'c1', name: 'shell' })
  const ran = inStep('tool.called', { id: 'c1', input: {} })
  const { content } = stepOf(after([STEP, name, ran, inStep(type, { id: 'c1' })]))
  return (content as Fields[])[0]!.time
}

describe('a message of the user’s', () => {
  it('waits until the agent reads it, which puts it in the conversation', () => {
    const both = after([sent('a', 'One'), sent('b', 'Two')])
    expect(both.inbox).toMatchObject([{ id: 'a', payload: { text: 'One' } }, { id: 'b' }])
    expect(both.messages).toEqual([])
    const later = after([sent('a', 'One'), sent('b', 'Two'), read('b')])
    expect(later.messages).toEqual([{ id: 'b', type: 'user', text: 'Two', time: { created: 2 } }])
    expect(later.inbox).toMatchObject([{ id: 'a' }])
    expect(after([sent('a', 'One'), ['inbox.cancelled', { inboxID: 'a' }]])).toEqual(NOTHING)
  })

  it('is no longer waited for where the conversation has it already', () => {
    const before = { ...NOTHING, messages: [{ id: 'a', type: 'user', text: 'One' }] }
    expect(after([sent('a', 'One'), read('a')], before)).toEqual(before)
  })

  it('can be another thing sent, which only its own events tell of', () => {
    expect(after([sent('a', '', 'compaction'), read('a')])).toEqual(NOTHING)
    expect(after([sent('a', 'Done.', 'synthetic'), read('a')]).messages).toMatchObject([
      { type: 'synthetic', text: 'Done.' },
    ])
  })
})

describe('a step of the agent’s', () => {
  it('has what it wrote and the tools it called, in the order they began', () => {
    const texts = after([
      STEP,
      inStep('text.started', { ordinal: 0 }),
      inStep('text.ended', { ordinal: 0, text: 'I look.' }),
      inStep('tool.input.started', { id: 'c1', name: 'read' }),
      inStep('text.started', { ordinal: 1 }),
    ])
    expect(stepOf(texts).content).toEqual([
      { type: 'text', text: 'I look.' },
      {
        type: 'tool',
        id: 'c1',
        name: 'read',
        state: { status: 'streaming' },
        time: { created: 3 },
      },
      { type: 'text', text: '' },
    ])
    // One whose beginning was missed.
    const missed = after([STEP, inStep('text.ended', { ordinal: 0, text: 'So.' })])
    expect(stepOf(missed).content).toEqual([{ type: 'text', text: 'So.' }])
  })

  it('has what it thought beside what it wrote, with when it began and was done', () => {
    const begun = [
      STEP,
      inStep('reasoning.started', { ordinal: 0 }),
      inStep('reasoning.ended', { ordinal: 0, text: 'Hm.' }),
      inStep('text.started', { ordinal: 0 }),
      inStep('reasoning.started', { ordinal: 1 }),
    ]
    expect(stepOf(after(begun)).content).toEqual([
      { type: 'reasoning', text: 'Hm.', time: { created: 1, completed: 2 } },
      { type: 'text', text: '' },
      { type: 'reasoning', text: '', time: { created: 4 } },
    ])
  })

  it('tells how each call goes', () => {
    const call = (...more: Happened[]) => {
      const begun: Happened[] = [STEP, inStep('tool.input.started', { id: 'c1', name: 'shell' })]
      const [part] = stepOf(after([...begun, ...more])).content as Fields[]
      return part!.state
    }
    const called = inStep('tool.called', { id: 'c1', input: { command: 'ls' } })
    const goes = inStep('tool.progress', { id: 'c1', metadata: { shellID: 's' } })
    expect(call(called, goes)).toEqual({
      status: 'running',
      input: { command: 'ls' },
      metadata: { shellID: 's' },
    })
    const content = [
      { type: 'text', text: 'a.txt' },
      { type: 'file', mime: 'image/png', uri: 'data:image/png;base64,…' },
    ]
    const done = inStep('tool.success', { id: 'c1', content, metadata: { exit: 0 } })
    expect(call(called, goes, done)).toEqual({
      status: 'completed',
      input: { command: 'ls' },
      content: [
        { type: 'text', text: 'a.txt' },
        { type: 'file', mime: 'image/png' },
      ],
      metadata: { exit: 0 },
    })
    const error = { type: 'aborted', message: 'Tool execution interrupted' }
    // Also before it was written in full.
    expect(call(inStep('tool.failed', { id: 'c1', error }))).toMatchObject({
      status: 'error',
      input: {},
      error,
    })
  })

  it('tells when each call began and was done', () => {
    expect(timeOf('tool.progress')).toEqual({ created: 1, ran: 2 })
    for (const type of ['tool.success', 'tool.failed']) {
      expect(timeOf(type)).toEqual({ created: 1, ran: 2, completed: 3 })
    }
  })

  it('has what went wrong in it, until it is tried again', () => {
    const error = { type: 'api', message: 'Overloaded' }
    const failed = after([STEP, inStep('retry.scheduled', { attempt: 1, error })])
    expect(stepOf(failed)).toMatchObject({ retry: { error } })
    const again = after([STEP, inStep('retry.scheduled', { error }), STEP])
    expect(stepOf(again).retry).toBeUndefined()
    const over = after([
      STEP,
      inStep('retry.scheduled', { error }),
      inStep('step.failed', { error }),
    ])
    expect(stepOf(over)).toMatchObject({ error, retry: undefined })
    // One that ended stays as it did.
    expect(
      stepOf(after([STEP, inStep('step.ended'), inStep('step.failed', { error })])).error,
    ).toBe(undefined)
  })

  it('ends with its turn, where nothing else told of that', () => {
    const { messages } = after([STEP, ['execution.interrupted', { reason: 'user' }]])
    expect(messages).toMatchObject([
      { id: 'm1', error: { type: 'aborted' } },
      { id: 'msg_1', type: 'idle', outcome: 'interrupted' },
    ])
    const error = { type: 'api', message: 'Overloaded' }
    expect(after([STEP, ['execution.failed', { error }]]).messages).toMatchObject([
      { error },
      { type: 'idle', outcome: 'failed', error },
    ])
    const ended = after([STEP, inStep('step.ended'), ['execution.succeeded']])
    expect(ended.messages[0]!.error).toBeUndefined()
    // The next server goes on with it.
    expect(after([STEP, ['execution.interrupted', { reason: 'shutdown' }]]).messages).toHaveLength(
      1,
    )
  })
})

it('has what else happened as a message, named after what made it', () => {
  const [plan, opus] = [{ agent: 'plan', previous: 'build' }, { id: 'opus' }]
  const shell = { id: 'sh1', command: 'ls' }
  const { messages } = after([
    ['agent.selected', plan],
    ['model.selected', { model: opus }],
    ['moved', { location: { directory: '/b' } }],
    ['synthetic', { text: 'x', description: 'Done' }],
    ['skill.activated', { id: 'tidy', name: 'tidy', text: '…' }],
    ['shell.started', { shell }],
    ['shell.ended', { shell, output: { output: 'a.txt' } }],
    ['usage.updated'],
  ])
  expect(messages).toMatchObject([
    { id: 'msg_0', type: 'agent-switched', ...plan },
    { id: 'msg_1', type: 'model-switched', model: opus },
    { id: 'msg_2', type: 'location-switched', location: { directory: '/b' } },
    { id: 'msg_3', type: 'synthetic', description: 'Done' },
    { id: 'msg_4', type: 'skill', name: 'tidy' },
    { id: 'msg_5', type: 'shell', command: 'ls', output: { output: 'a.txt' } },
  ])
})

it('has a summary of what came before from its start to its end', () => {
  const begun: Happened = ['compaction.started', { reason: 'manual', inputID: 'c' }]
  expect(after([begun]).messages).toMatchObject([{ id: 'c', status: 'running' }])
  const done = after([begun, ['compaction.ended', { text: '## Objective' }]])
  expect(done.messages).toMatchObject([
    { id: 'c', type: 'compaction', status: 'completed', summary: '## Objective' },
  ])
  const error = { type: 'aborted', message: 'Stopped' }
  expect(after([begun, ['compaction.failed', { error }]]).messages).toMatchObject([
    { status: 'failed', error },
  ])
})

it('hides what the user took back, which goes once they go on from there', () => {
  const messages = ['a', 'b', 'c'].map((id) => ({ id, type: 'user', text: id }))
  const before = { ...NOTHING, messages }
  const back: Happened = ['revert.staged', { revert: { messageID: 'b' } }]
  const shown = (...happened: Happened[]) =>
    shownMessages(after(happened, before)).map(({ id }) => id)
  expect(shown(back)).toEqual(['a'])
  expect(after([back], before).messages).toHaveLength(3)
  expect(shown(back, ['revert.cleared'])).toEqual(['a', 'b', 'c'])
  expect(shown(back, ['revert.committed', { to: 'b' }])).toEqual(['a'])
  // One that is further back than what was read.
  expect(shownMessages({ ...before, revertedFrom: 'z' })).toEqual([])
})

it('has what was sent since go with what the user took back, of which the server tells nothing', () => {
  const back: Happened = ['revert.staged', { revert: { messageID: 'b' } }]
  const waiting = (...happened: Happened[]) => {
    const sentBefore = [sent('a', 'Before'), sent('b', 'No'), read('b'), sent('c', 'Since')]
    return shownInbox(after([...sentBefore, back, ...happened])).map(({ id }) => id)
  }
  expect(waiting()).toEqual(['a'])
  expect(waiting(['revert.cleared'])).toEqual(['a', 'c'])
  expect(waiting(['revert.committed', { to: 'b' }])).toEqual(['a'])
})

it('leaves out what is in the files of a message', () => {
  const files = [{ name: 'a.png', mime: 'image/png', data: 'iVBOR…' }]
  expect(lightMessage({ id: 'a', type: 'user', text: 'Look.', files })).toEqual({
    id: 'a',
    type: 'user',
    text: 'Look.',
    files: [{ name: 'a.png', mime: 'image/png' }],
  })
  const content = [{ type: 'file', mime: 'image/png', uri: 'data:…' }]
  expect(
    lightMessage({
      type: 'assistant',
      content: [
        { type: 'text', text: 'So.' },
        { type: 'tool', state: { content } },
      ],
    }).content,
  ).toEqual([
    { type: 'text', text: 'So.' },
    { type: 'tool', state: { content: [{ type: 'file', mime: 'image/png' }] } },
  ])
})
