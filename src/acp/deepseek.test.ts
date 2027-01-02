import type * as acp from '@agentclientprotocol/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AcpSession } from '../shared/acp-session'
import type { Agent, AgentEnd, AgentListener } from './agent'
import { Conversation } from './conversation'
import { DeepSeekSession } from './deepseek'

type Message = Record<string, unknown>
interface Model {
  id: string
  name: string
}

/**
 * A stand-in for the harness, as Hoot's program has it: its server for the
 * protocol, and Hoot's plugin in it.
 */
class Harness {
  listener!: AgentListener
  /** What it was asked over the protocol, and what its plugin was told. */
  readonly requests: { method: string; params: Message }[] = []
  readonly told: Message[] = []
  hasPlugin = true
  /** Its models by provider; one it has no credentials for lists only the model that is set. */
  providers: Record<string, Model[]> = {
    'deepseek-official': [],
    'deepseek-account': [
      { id: 'deepseek-flash', name: 'Flash' },
      { id: 'deepseek-v4-pro', name: 'Pro' },
    ],
  }
  model = { provider: 'deepseek-official', id: 'deepseek-v4-flash' }
  effort = 'high'
  commands = [{ name: 'compact', description: 'Compact' }]
  picture = { type: 'image/png', data: 'AAEC' }
  /** The conversation it makes of another, once it is asked to. */
  fork: string | null = 's-2'
  /** Whether the agent has yet to read a message it is to give back. */
  givesBack = true
  /** Settles the prompt it is at. */
  finish: (reason: acp.StopReason | Error) => void = () => {}
  private end: (how: AgentEnd) => void = () => {}

  start(listener: AgentListener): Agent {
    this.listener = listener
    const ended = new Promise<AgentEnd>((resolve) => {
      this.end = resolve
    })
    return {
      request: ((method: string, params: Message) => this.answer(method, params)) as never,
      notify: (async (method: string, params: Message) => {
        this.requests.push({ method, params })
        this.finish('cancelled')
      }) as never,
      tell: (message) => {
        this.told.push(message as Message)
        const { do: what, id } = message as { do: string; id: number }
        if (what === 'commands') this.tell({ told: 'reply', id, value: this.commands })
        if (what === 'picture') this.tell({ told: 'reply', id, value: this.picture })
        if (what === 'fork') this.tell({ told: 'reply', id, value: this.fork })
        if (what === 'retract') this.tell({ told: 'reply', id, value: this.givesBack })
        if (what === 'mode' || what === 'compact') this.tell({ told: 'reply', id, value: true })
      },
      ended,
      close: () => this.end({ code: 0, errors: '' }),
    }
  }

  tell(message: Message): void {
    this.listener.told(message)
  }

  event(type: string, data: unknown, session?: string): void {
    this.tell({ told: 'event', session, event: { type, data, time: 1_000 } })
  }

  /** The model writes these pieces, after what it wrote before; `null` is where it begins anew. */
  writes(...pieces: (Message | null)[]): void {
    for (const piece of pieces) this.tell({ told: 'written', piece })
  }

  asked(method: string): Message[] {
    return this.requests.filter((each) => each.method === method).map(({ params }) => params)
  }

  private get options(): acp.SessionConfigOption[] {
    const { provider, id } = this.model
    const groups = Object.entries(this.providers).map(([group, models]) => ({
      group,
      name: group,
      options: (group === provider && !models.some((model) => model.id === id)
        ? [{ id, name: id }, ...models]
        : models
      ).map((model) => ({ value: JSON.stringify([group, model.id]), name: model.name })),
    }))
    return [
      {
        id: 'model',
        name: 'Model',
        type: 'select',
        currentValue: JSON.stringify([provider, id]),
        options: groups.filter(({ options }) => options.length > 0),
      },
      {
        id: 'reasoning_effort',
        name: 'Reasoning effort',
        type: 'select',
        currentValue: this.effort,
        options: ['off', 'low', 'high', 'max'].map((value) => ({ value, name: value })),
      },
    ]
  }

  private async answer(method: string, params: Message): Promise<unknown> {
    this.requests.push({ method, params })
    switch (method) {
      case 'initialize':
        if (this.hasPlugin) this.tell({ told: 'ready' })
        return {}
      case 'session/new':
        return {
          sessionId: `s-${this.asked('session/new').length}`,
          configOptions: this.options,
        }
      case 'session/resume':
        return { configOptions: this.options }
      case 'session/close':
        return {}
      case 'session/set_config_option': {
        const value = String(params.value)
        if (params.configId === 'model') {
          const [provider, id] = JSON.parse(value) as [string, string]
          if (this.providers[provider] === undefined) throw new Error(`No provider ${provider}`)
          this.model = { provider, id }
        } else this.effort = value
        return { configOptions: this.options }
      }
      case 'session/prompt':
        return new Promise((resolve, reject) => {
          this.finish = (reason) =>
            reason instanceof Error ? reject(reason) : resolve({ stopReason: reason })
        })
      default:
        throw new Error(`No ${method}`)
    }
  }
}

let harness: Harness
vi.mock('./agent', () => ({
  startAgent: (_file: string, _args: string[], listener: AgentListener) => harness.start(listener),
}))

beforeEach(() => {
  harness = new Harness()
})
afterEach(() => void vi.useRealTimers())

const given: AcpSession = {
  file: 'dsh',
  args: [],
  conversation: null,
  provider: null,
  reportedAs: null,
  model: 'deepseek-flash',
  effort: null,
  message: null,
  words: {
    starting: '',
    working: '',
    stopped: '',
    compacted: '',
    allow: '',
    deny: '',
    approvePlan: '',
    keepPlanning: '',
    model: 'The model',
    effort: 'The effort',
  },
}

/** A session with the harness, begun as `more` says. */
function start(more: Partial<AcpSession> = {}) {
  const conversation = new Conversation()
  const sent: string[] = []
  const picked: unknown[] = []
  const session = new DeepSeekSession(
    { ...given, ...more },
    conversation,
    (id) => sent.push(id),
    (id, model) => picked.push([id, model]),
  )
  const texts = () => conversation.rows.map(({ role, text }) => `${role}: ${text}`)
  return { conversation, session, sent, picked, texts }
}

/** Lets what was begun come to where it waits for something else. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

const words = (text: string) => [{ type: 'text', text }]
/** What the harness tells of a call as the agent makes it, and as something came of it. */
const called = (callId: string) => ({ type: 'tool/call', data: { callId, name: 'bash' } })
const gaveBack = (toolCallId: string) => ({
  type: 'tool/result',
  data: { message: { toolCallId, content: words('Ok') } },
})

type Started = ReturnType<typeof start>

/** The harness is at a turn, in which the user wrote this. */
async function working(started: Started, text = 'Fix it'): Promise<void> {
  await started.session.open()
  await started.session.send(text)
  harness.tell({ told: 'status', status: 'running' })
}

/** A session in which the user wrote these, each by its own text, and the agent is at rest. */
async function talked(...texts: string[]): Promise<Started> {
  const started = start()
  await started.session.open()
  for (const text of texts) {
    harness.event('user/message', { id: text, content: words(text), source: { kind: 'user' } })
  }
  return started
}

describe('a session', () => {
  it('begins a conversation on the model and level picked, then sends the first message', async () => {
    const started = start({ model: 'deepseek-v4-pro', effort: 'max', message: 'Fix the tests' })
    // Shown as one that waits meanwhile.
    expect(started.conversation.waiting).toEqual(['Fix the tests'])
    await started.session.open()
    await settled()
    // On the provider it has credentials for, rather than the one it began with.
    expect(harness.model).toEqual({ provider: 'deepseek-account', id: 'deepseek-v4-pro' })
    expect(harness.effort).toBe('max')
    expect(harness.asked('session/prompt')).toEqual([
      { sessionId: 's-1', prompt: words('Fix the tests') },
    ])
    expect(started.conversation.waiting).toEqual([])
    expect(started.conversation.turn).not.toBeNull()
    expect(started.sent).toEqual(['s-1'])
  })

  it('goes on with a conversation, with what was said in it', async () => {
    const started = start({ conversation: 's-0' })
    const opening = started.session.open()
    const said = { id: 'u1', content: words('Before'), source: { kind: 'user' } }
    harness.tell({ told: 'before', events: [{ type: 'user/message', data: said }] })
    await opening
    expect(harness.asked('session/new')).toEqual([])
    expect(harness.asked('session/resume')).toMatchObject([{ sessionId: 's-0' }])
    expect(started.texts()).toEqual(['user: Before'])
  })

  it("runs a provider of the user's, whether or not the harness lists the model", async () => {
    harness.providers['hoot-p1'] = []
    const started = start({ provider: 'hoot-p1', model: 'some-model' })
    await started.session.open()
    expect(harness.model).toEqual({ provider: 'hoot-p1', id: 'some-model' })
    expect(started.texts()).toEqual([])
  })

  it('says where the harness does not have what was picked', async () => {
    const started = start({ provider: 'gone', effort: 'max' })
    await started.session.open()
    expect(started.texts()).toEqual(['notice: No provider gone'])
    // Nor is the level, one of that model's, given to another.
    expect(harness.effort).toBe('high')
    expect(started.conversation.isOpen).toBe(true)
  })

  it('leaves it to the harness to say that it has credentials for no model', async () => {
    harness.providers = {}
    const started = start({ model: 'deepseek-v4-pro', effort: 'max' })
    await started.session.open()
    expect(harness.asked('session/set_config_option')).toEqual([])
    expect(started.texts()).toEqual([])
    expect(started.conversation.isOpen).toBe(true)
  })
})

describe('going back', () => {
  it('goes on in another conversation, like the one it was before the message', async () => {
    const started = await talked('One', 'Two', 'Three')
    const { conversation, session } = started
    // Picked since.
    const pick = { sessionId: 's-1', configId: 'reasoning_effort', value: 'max' }
    void session.send('/effort')
    await settled()
    session.answer(conversation.asks[0]!, { allow: true, answers: { 'The effort': 'max' } })
    await settled()
    expect(harness.asked('session/set_config_option').at(-1)).toEqual(pick)
    // As the other has it.
    harness.effort = 'high'
    expect(await session.rewind('Two')).toBe(true)
    expect(harness.told.at(-1)).toMatchObject({ do: 'fork', session: 's-1', before: 'Two' })
    expect(harness.asked('session/resume')).toMatchObject([{ sessionId: 's-2' }])
    expect(harness.asked('session/close')).toEqual([{ sessionId: 's-1' }])
    expect(harness.asked('session/set_config_option').at(-1)).toEqual({ ...pick, sessionId: 's-2' })
    expect(started.texts()).toEqual(['user: One'])
    // Hoot goes on in that one, whatever is said next.
    expect(started.sent.at(-1)).toBe('s-2')
    // What goes on in the one it left is none of this one's.
    harness.event('user/message', { id: 'x', content: words('x'), source: { kind: 'user' } }, 's-1')
    harness.tell({ told: 'status', session: 's-1', status: 'running' })
    expect(started.texts()).toEqual(['user: One'])
    expect(conversation.turn).toBeNull()
    await session.send('Four')
    expect(harness.asked('session/prompt')).toEqual([{ sessionId: 's-2', prompt: words('Four') }])
  })

  it('begins a new one before the first message, with what is sent meanwhile', async () => {
    const started = await talked('One', 'Two')
    const goes = started.session.rewind('One')
    await started.session.send('Three')
    expect(await goes).toBe(true)
    expect(harness.told).toEqual([])
    expect(started.texts()).toEqual([])
    expect(harness.asked('session/close')).toEqual([{ sessionId: 's-1' }])
    expect(harness.asked('session/prompt')).toMatchObject([{ sessionId: 's-2' }])
  })

  it('stays where it is while a turn runs, and where the harness cannot', async () => {
    const started = await talked('One', 'Two')
    harness.fork = null
    expect(await started.session.rewind('Two')).toBe(false)
    harness.fork = 's-2'
    void started.session.send('Three')
    await settled()
    expect(await started.session.rewind('Two')).toBe(false)
    expect(harness.asked('session/resume')).toEqual([])
    expect(started.texts()).toEqual(['user: One', 'user: Two'])
  })
})

describe('a turn', () => {
  it('shows what the plugin tells of it, once, and how it went', async () => {
    const started = start()
    await working(started)
    const { conversation } = started
    harness.event('user/message', { id: 'u1', content: words('Fix it'), source: { kind: 'user' } })
    harness.writes({ type: 'text-delta', text: 'I ' }, { type: 'text-delta', text: 'will.' })
    expect(conversation.answer?.text).toBe('I will.')
    // The protocol tells the same.
    harness.listener.updated({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'I will.' },
    })
    harness.event('assistant/message', { message: { id: 'a1', content: words('I will.') } })
    expect(conversation.answer).toBeNull()
    harness.event('session/title', { title: 'Tests' })
    harness.event('turn/end', { turn: 1, reason: { kind: 'completed' } })
    harness.tell({ told: 'status', status: 'idle' })
    harness.finish('end_turn')
    await settled()
    expect(started.texts()).toEqual(['user: Fix it', 'assistant: I will.'])
    expect(conversation).toMatchObject({ turn: null, went: 'done', title: 'Tests' })
  })

  it('has what the model thinks and calls as it writes that, then the rows of it, by the same ids', async () => {
    const started = start()
    await working(started)
    const { conversation } = started
    const thinks = (text: string) => harness.writes({ type: 'reasoning-delta', text })
    const calls = (argumentsDelta: string, name?: string) =>
      harness.writes({ type: 'tool-call-delta', id: 'c1', name, argumentsDelta })
    harness.writes(null)
    thinks('Let me ')
    thinks('see.')
    const { id, began } = conversation.thought!
    expect(conversation.thought).toEqual({ id, text: 'Let me see.', began: expect.any(Number) })
    harness.writes({ type: 'text-delta', text: 'I look.' })
    expect(conversation.thought!.ended).toBeGreaterThanOrEqual(began!)
    // Some models think again in the same message.
    thinks('Now.')
    expect(conversation.thought).toEqual({ id, text: 'Let me see.\n\nNow.', began })
    calls('{"description":"List', 'bash')
    calls(' it","comm')
    const [call] = conversation.calls
    expect(call).toEqual({
      id: 'c1',
      name: 'bash',
      input: { description: 'List it' },
      began: expect.any(Number),
    })
    const thought = { ...conversation.thought! }
    const content = [{ type: 'reasoning', text: 'Let me see.\n\nNow.' }, ...words('I look.')]
    harness.event('assistant/message', { message: { id: 'a1', content } })
    expect(conversation.rows).toEqual([
      { ...thought, role: 'thought' },
      { id: 'a1', role: 'assistant', text: 'I look.' },
    ])
    // The call is told of until it runs.
    expect(conversation).toMatchObject({ thought: null, answer: null, calls: [call] })
    harness.event('tool/call', called('c1').data)
    expect(conversation.calls).toEqual([])
    expect(conversation.rows.at(-1)!.uses).toMatchObject([{ id: 'c1', began: call!.began }])
    // What came to nothing.
    for (const end of [() => harness.writes(null), () => harness.finish('cancelled')]) {
      thinks('And')
      calls('{', 'bash')
      expect([conversation.thought?.text, conversation.calls.length]).toEqual(['And', 1])
      harness.tell({ told: 'status', status: 'idle' })
      end()
      await settled()
      expect([conversation.thought, conversation.calls.length]).toEqual([null, 0])
    }
  })

  it('has when each call began and was done, but not how long the user took to allow one', async () => {
    const started = start({ conversation: 's-0' })
    const opening = started.session.open()
    // What was done before is not of now.
    harness.tell({ told: 'before', events: [called('c0'), gaveBack('c0')] })
    await opening
    await working(started)
    for (const { type, data } of [called('c1'), gaveBack('c1'), called('c2')]) {
      harness.event(type, data)
    }
    harness.tell({ told: 'asked', id: 1, kind: 'approval', tool: 'bash', given: '{}', reason: '' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const answered = Date.now()
    harness.tell({ told: 'withdrawn', id: 1 })
    harness.event('tool/result', gaveBack('c2').data)
    const [before, first, second] = started.conversation.rows.flatMap((row) => row.results ?? [])
    expect(before).not.toHaveProperty('began')
    expect(before).not.toHaveProperty('ended')
    const times = [first!.began, first!.ended, answered, second!.began, second!.ended]
    expect(times).toEqual(times.map(() => expect.any(Number)))
    expect(times.toSorted((a, b) => a! - b!)).toEqual(times)
  })

  it('goes on while what the agent had others do does', async () => {
    const started = start()
    await working(started)
    harness.tell({ told: 'status', status: 'idle' })
    expect(started.conversation.turn).not.toBeNull()
    harness.finish('end_turn')
    await settled()
    expect(started.conversation.turn).toBeNull()
    // The agent begins one by itself, as a job it started ends.
    harness.tell({ told: 'status', status: 'running' })
    expect(started.conversation.turn).not.toBeNull()
  })

  it('is at summing the conversation up until that is done, or the turn is over', async () => {
    const started = start()
    await working(started)
    const { conversation } = started
    harness.event('compaction/start', {})
    expect(conversation.isCompacting).toBe(true)
    harness.event('compaction/end', {})
    expect(conversation.isCompacting).toBe(false)
    harness.event('compaction/start', {})
    harness.event('turn/end', { turn: 1, reason: { kind: 'aborted' } })
    harness.tell({ told: 'status', status: 'idle' })
    harness.finish('cancelled')
    await settled()
    expect(conversation).toMatchObject({ isCompacting: false, turn: null })
  })

  it('says why it failed, once', async () => {
    const started = start()
    await working(started)
    const reason = { kind: 'error', error: { message: '401 Unauthorized' } }
    harness.event('turn/end', { turn: 1, reason })
    harness.tell({ told: 'status', status: 'idle' })
    harness.finish(new Error('turn failed: 401 Unauthorized'))
    await settled()
    expect(started.texts()).toEqual(['notice: 401 Unauthorized'])
    expect(started.conversation.went).toBe('error')
    // What the harness does not begin a turn for, its plugin tells nothing of.
    await started.session.send('Again')
    harness.finish(new Error('the ACP bridge has been disposed'))
    await settled()
    expect(started.texts().at(-1)).toBe('notice: the ACP bridge has been disposed')
  })

  it('reads a message sent meanwhile, which waits until then', async () => {
    const started = start()
    await working(started)
    await started.session.send('And the types')
    expect(harness.told).toEqual([
      { do: 'steer', session: 's-1', message: expect.any(String), text: 'And the types' },
    ])
    expect(harness.asked('session/prompt')).toHaveLength(1)
    harness.tell({ told: 'waiting', texts: ['And the types'] })
    expect(started.conversation.waiting).toEqual(['And the types'])
    harness.tell({ told: 'waiting', texts: [] })
    expect(started.conversation.waiting).toEqual([])
    expect(started.sent).toEqual(['s-1', 's-1'])
  })

  it('holds a queued send even with the plugin, and Send now uses steer', async () => {
    const started = start()
    await working(started)
    await started.session.send('And the types', undefined, 'queue')
    expect(harness.told).toEqual([])
    expect(started.conversation.waiting).toEqual(['And the types'])
    expect(await started.session.steer('And the types')).toBe('sent')
    expect(harness.told).toEqual([
      { do: 'steer', session: 's-1', message: expect.any(String), text: 'And the types' },
    ])
  })

  it('gives back a message sent meanwhile, unless it has read it', async () => {
    const started = start()
    await working(started)
    await started.session.send('And the types')
    expect(await started.session.retract('And the types')).toBe(true)
    const asked = { do: 'retract', id: expect.any(Number), session: 's-1', text: 'And the types' }
    expect(harness.told.at(-1)).toEqual(asked)
    harness.givesBack = false
    expect(await started.session.retract('And the types')).toBe(false)
  })

  it('is stopped, giving back what the agent had yet to read', async () => {
    const started = start()
    await working(started)
    await started.session.send('And the types')
    const stopping = started.session.stop()
    harness.tell({ told: 'discarded', text: 'And the types' })
    harness.event('turn/end', { turn: 1, reason: { kind: 'aborted' } })
    harness.tell({ told: 'status', status: 'idle' })
    expect(await stopping).toEqual(['And the types'])
    expect(harness.asked('session/cancel')).toEqual([{ sessionId: 's-1' }])
    expect(started.texts()).toEqual(['stopped: '])
    expect(started.conversation).toMatchObject({ turn: null, went: 'idle' })
  })
})

describe('what the harness asks', () => {
  const approval = { told: 'asked', id: 4, kind: 'approval', tool: 'bash', reason: 'Network' }

  it('waits for the answer, and for none once it was withdrawn', async () => {
    const started = start()
    await working(started)
    harness.tell({ ...approval, given: '{"command":"curl x"}' })
    const [ask] = started.conversation.asks
    expect(ask).toMatchObject({
      tool: 'bash',
      input: { given: { command: 'curl x' }, reason: 'Network' },
    })
    started.session.answer(ask!, { allow: true })
    expect(harness.told).toEqual([{ do: 'answer', id: 4, answer: 'allowed-once' }])
    expect(started.conversation.asks).toEqual([])
    harness.tell({ ...approval, id: 5, given: null })
    harness.tell({ told: 'withdrawn', id: 5 })
    expect(started.conversation.asks).toEqual([])
    // An answer that comes too late goes nowhere.
    started.session.answer(ask!, { allow: true })
    expect(harness.told).toHaveLength(1)
  })

  it('ends its turn where the user answers no question, and goes on with what they wrote before', async () => {
    const started = start()
    await working(started)
    const questions = [{ id: 'q', question: 'Which?', options: [{ label: 'A' }] }]
    harness.tell({ told: 'asked', id: 1, kind: 'questions', questions })
    started.session.answer(started.conversation.asks[0]!, { allow: false })
    harness.tell({ told: 'withdrawn', id: 1 })
    harness.tell({ told: 'discarded', text: 'Look at main first' })
    harness.tell({ told: 'status', status: 'idle' })
    await settled()
    expect(harness.asked('session/cancel')).toHaveLength(1)
    expect(harness.asked('session/prompt').at(-1)).toEqual({
      sessionId: 's-1',
      prompt: words('Look at main first'),
    })
  })

  it('is told no where the user writes something else, which it goes on with', async () => {
    const started = start()
    await working(started)
    harness.tell({ ...approval, given: null })
    await started.session.send('Use the cache')
    expect(harness.told).toMatchObject([
      { do: 'answer', id: 4, answer: 'rejected' },
      { do: 'steer', text: 'Use the cache' },
    ])

    // Putting questions away ends its turn.
    const questions = [{ id: 'q', question: 'Which?', options: [{ label: 'A' }] }]
    harness.tell({ told: 'asked', id: 1, kind: 'questions', questions })
    await started.session.send('Neither')
    expect(harness.asked('session/cancel')).toHaveLength(1)
    harness.tell({ told: 'withdrawn', id: 1 })
    harness.tell({ told: 'status', status: 'idle' })
    await settled()
    expect(harness.asked('session/prompt').at(-1)).toMatchObject({ prompt: words('Neither') })
    expect(harness.told).toHaveLength(2)
  })

  it.each([
    [
      'in the terminal',
      ({ session, conversation }: Started) => session.changePlan(conversation.asks[0]!, 'Smaller'),
    ],
    ['by a message', ({ session }: Started) => session.send('Smaller')],
  ])('is a plan that the user can have changed, %s', async (_, change) => {
    const started = start()
    await working(started)
    const plan = {
      id: 'p',
      question: 'Go on?',
      intent: { kind: 'plan-review', approve: 'Approve' },
      options: [{ label: 'Approve' }, { label: 'Revise' }],
    }
    harness.tell({ told: 'asked', id: 1, kind: 'questions', questions: [plan] })
    await change(started)
    expect(harness.told.at(-1)).toEqual({
      do: 'answer',
      id: 1,
      answer: { answers: [{ id: 'p', selected: ['Revise'], custom: 'Smaller' }] },
    })
  })
})

describe('a command', () => {
  it("is one of the harness's, or picks a model or a level, which Hoot is told", async () => {
    harness.providers['deepseek-official'] = [{ id: 'deepseek-flash', name: 'Flash' }]
    const started = start()
    await started.session.open()
    // Those of Hoot's own are told in its words.
    expect(await started.session.commands()).toEqual([
      { name: 'model', description: 'The model' },
      { name: 'effort', description: 'The effort' },
      expect.objectContaining({ name: 'compact' }),
    ])
    await started.session.send('/compact the plan')
    expect(harness.told.at(-1)).toEqual({ do: 'run', session: 's-1', line: '/compact the plan' })
    await started.session.send('/model')
    const [ask] = started.conversation.asks
    // Two of one name are told apart by their providers.
    const labels = ['Flash (deepseek-official)', 'Flash (deepseek-account)', 'Pro']
    expect(ask!.input.questions).toMatchObject([
      { question: 'The model', options: labels.map((label) => ({ label })), current: labels[0] },
    ])
    started.session.answer(ask!, { allow: true, answers: { 'The model': 'Pro' } })
    await settled()
    expect(harness.model).toEqual({ provider: 'deepseek-account', id: 'deepseek-v4-pro' })
    expect(started.picked).toEqual([
      ['s-1', { provider: 'deepseek-account', id: 'deepseek-v4-pro' }],
    ])
    await started.session.send('/effort')
    started.session.answer(started.conversation.asks[0]!, {
      allow: true,
      answers: { 'The effort': 'low' },
    })
    await settled()
    expect(harness.effort).toBe('low')
    expect(started.picked).toHaveLength(1)
    expect(harness.asked('session/prompt')).toEqual([])
    // One the harness does not have is a message.
    await started.session.send('/nope')
    expect(harness.asked('session/prompt')).toHaveLength(1)
  })

  it('that picks nothing changes nothing', async () => {
    const started = start()
    await started.session.open()
    const set = harness.asked('session/set_config_option').length
    await started.session.send('/model')
    started.session.answer(started.conversation.asks[0]!, { allow: false })
    await settled()
    expect(started.conversation.asks).toEqual([])
    // Nor does the one it is on.
    await started.session.send('/effort')
    const [ask] = started.conversation.asks
    expect(ask!.input.questions).toMatchObject([{ question: 'The effort', current: 'high' }])
    started.session.answer(ask!, { allow: true, answers: { 'The effort': 'high' } })
    await settled()
    expect(started.conversation.asks).toEqual([])
    expect(harness.asked('session/set_config_option')).toHaveLength(set)
  })
})

it('has the pictures a call gave back, which the plugin finds', async () => {
  const started = start()
  await started.session.open()
  expect(await started.session.picture('c1', 2)).toEqual({ type: 'image/png', data: 'AAEC' })
  const asked = { do: 'picture', id: expect.any(Number), session: 's-1', call: 'c1', index: 2 }
  expect(harness.told.at(-1)).toEqual(asked)
})

/** A session in which the plugin tells nothing. */
async function bare() {
  vi.useFakeTimers()
  harness.hasPlugin = false
  const started = start()
  const opening = started.session.open()
  await vi.advanceTimersByTimeAsync(3_000)
  await opening
  vi.useRealTimers()
  return started
}

describe('without the plugin, as in a harness it no longer fits', () => {
  it('shows what the protocol tells', async () => {
    const started = await bare()
    expect((await started.session.commands()).map(({ name }) => name)).toEqual(['model', 'effort'])
    expect(await started.session.picture('c1', 0)).toBeNull()
    await started.session.send('Fix it')
    // The next waits here, as the harness would not take it.
    await started.session.send('And this')
    for (const text of ['Not this', 'Not this']) await started.session.send(text)
    expect(await started.session.retract('Not this')).toBe(true)
    expect(started.conversation.waiting).toEqual(['And this', 'Not this'])
    expect(await started.session.retract('Not this')).toBe(true)
    expect(await started.session.retract('Not this')).toBe(false)
    expect(started.conversation.waiting).toEqual(['And this'])
    const { updated } = harness.listener
    updated({ sessionUpdate: 'tool_call', toolCallId: 'c', title: 'bash', rawInput: { a: 1 } })
    const content = [{ type: 'content' as const, content: { type: 'text' as const, text: 'Ok' } }]
    updated({ sessionUpdate: 'tool_call_update', toolCallId: 'c', status: 'completed', content })
    updated({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'Fixed.' },
    })
    harness.finish('end_turn')
    await settled()
    expect(started.texts()).toEqual([
      'user: Fix it',
      'assistant: ',
      'user: ',
      'assistant: Fixed.',
      'user: And this',
    ])
    const times = { began: expect.any(Number), ended: expect.any(Number) }
    const result = { id: 'c', text: 'Ok', isError: false, ...times }
    expect(started.conversation.rows[2]!.results).toEqual([result])
    harness.finish('cancelled')
    await settled()
    expect(started.texts().at(-1)).toBe('stopped: ')
  })

  it('asks what the protocol asks', async () => {
    const started = await bare()
    await started.session.send('Fix it')
    const request = {
      sessionId: 's-1',
      toolCall: { toolCallId: 'c', title: 'bash', rawInput: { command: 'ls' } },
      options: [
        { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
        { optionId: 'no', name: 'No', kind: 'reject_once' },
      ],
    } satisfies acp.RequestPermissionRequest
    const withdrawn = new AbortController()
    for (const [allow, optionId] of [
      [true, 'yes'],
      [false, 'no'],
    ] as const) {
      const answered = harness.listener.asked(request, withdrawn.signal)
      const [ask] = started.conversation.asks
      expect(ask).toMatchObject({ tool: 'bash', input: { given: { command: 'ls' } } })
      started.session.answer(ask!, { allow })
      expect(await answered).toEqual({ outcome: { outcome: 'selected', optionId } })
    }
    const answered = harness.listener.asked(request, withdrawn.signal)
    withdrawn.abort()
    expect(await answered).toEqual({ outcome: { outcome: 'cancelled' } })
    expect(started.conversation.asks).toEqual([])
  })
})

describe('settings, context, modes and compact', () => {
  it('tracks usage_update and modes, and forwards model, effort, mode and compact changes', async () => {
    const started = start()
    await started.session.open()
    await settled()
    harness.tell({
      told: 'modes',
      preset: 'read-only',
      presets: ['read-only', 'workspace-write', 'danger-full-access'],
      plan: false,
      hasPlan: true,
    })
    expect(started.conversation.settings).toEqual({
      model: { provider: 'deepseek-account', id: 'deepseek-flash' },
      effort: 'high',
      mode: 'default',
      modes: ['default', 'acceptEdits', 'bypassPermissions', 'plan'],
    })

    harness.listener.updated({
      sessionUpdate: 'usage_update',
      used: 45_000,
      size: 150_000,
    })
    expect(started.conversation.context).toEqual({ percent: 30, tokens: 45_000, window: 150_000 })

    expect(await started.session.setModel('deepseek-account', 'deepseek-v4-pro')).toBe(true)
    expect(await started.session.setEffort('max')).toBe(true)
    expect(await started.session.setMode('plan')).toBe(true)
    expect(await started.session.compact()).toBe(true)
    expect(started.conversation.settings).toEqual({
      model: { provider: 'deepseek-account', id: 'deepseek-v4-pro' },
      effort: 'max',
      mode: 'plan',
      modes: ['default', 'acceptEdits', 'bypassPermissions', 'plan'],
    })
    expect(harness.told.some((msg) => msg.do === 'mode' && msg.plan === true)).toBe(true)
    expect(harness.told.some((msg) => msg.do === 'compact')).toBe(true)
  })
})
