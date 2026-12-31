// Hoot's plugin for DeepSeek Harness (resources/deepseek-plugin/hoot.ts),
// with stand-ins for the harness it runs in and Hoot's program.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { apply } from '../../../resources/deepseek-plugin/hoot'

type Context = Parameters<typeof apply>[0]
type Listener = (...args: unknown[]) => unknown
type Message = Record<string, unknown>

/** What the plugin told Hoot's program. */
let told: Message[] = []
/** Lets the harness end while the channel is still open. */
const unref = vi.fn<() => void>()
const CHANNEL = ['send', 'connected', 'channel'] as const
const own = CHANNEL.map((name) => Object.getOwnPropertyDescriptor(process, name))

// The channel of the process that runs these tests is left alone: it is Vitest's.
beforeEach(() => {
  told = []
  unref.mockClear()
  const channel = {
    send: (message: Message) => told.push(message) > 0,
    connected: true,
    channel: { unref },
  }
  for (const name of CHANNEL) {
    Object.defineProperty(process, name, { value: channel[name], configurable: true })
  }
})
afterEach(() => {
  for (const [index, name] of CHANNEL.entries()) {
    if (own[index] === undefined) Reflect.deleteProperty(process, name)
    else Object.defineProperty(process, name, own[index])
  }
})

/** What a call gave back: a text, a picture, and one that is too long for Hoot. */
const PICTURES = [
  { type: 'text', text: 'Here.' },
  { type: 'image', attachment: 'small' },
  { type: 'image', attachment: 'large' },
]

const message = (id: string, text: string, kind = 'user') => ({
  id,
  content: [{ type: 'text', text }],
  source: { kind },
})

/** A step of a turn, up to where the agent has read these messages. */
const reads = (...messages: object[]) => [
  { type: 'agent/inbox/spliced' },
  { type: 'step/start' },
  ...messages.map((data) => ({ type: 'user/message', data })),
]

/** An agent of the harness, a subagent where it has that origin. */
function agentOf(id: string, origin?: string) {
  const inbox = {
    nextTurn: [] as { id: string }[],
    nextStep: [] as { id: string }[],
    remove(gone: string) {
      const lists = [this.nextStep, this.nextTurn]
      const list = lists.find((each) => each.some((item) => item.id === gone))
      list?.splice(
        list.findIndex((item) => item.id === gone),
        1,
      )
      return list !== undefined
    },
  }
  return {
    session: {
      header: { id, origin },
      readEvents: async () => [
        { type: 'user/message', data: message('u1', 'Before') },
        { type: 'agent/config', data: {} },
        { type: 'tool/call', data: { callId: 'c1', arguments: '{"command":"ls"}' } },
        { type: 'tool/result', data: { message: { toolCallId: 'c1', content: PICTURES } } },
      ],
    },
    inbox,
    status: 'running',
    steer: vi.fn<(given: object) => void>(),
  }
}

/** Where the harness keeps pictures, conversations, and what of those is yet to be stored. */
const attachments = {
  readImage: async (picture: string) => ({
    data: picture === 'small' ? Uint8Array.of(0, 1, 2) : new Uint8Array(6_000_000),
    ref: { mediaType: 'image/png' },
  }),
}
const sessions = { flush: vi.fn<(session: object) => Promise<boolean>>(async () => true) }
const fork = vi.fn<(id: string, from: object) => Promise<object>>(async () => ({
  close: async () => {},
}))
const sessionData = {
  open: vi.fn<(id: string, how: object) => Promise<object>>(async () => ({ fork })),
}

/** The plugin in a harness, which tells it things by `emit`. */
function load(services: Record<string, unknown> = { attachments, sessions, sessionData }) {
  const listeners = new Map<string, { listener: Listener; first: boolean }>()
  const agents = new Map<string, ReturnType<typeof agentOf>>()
  const execute = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {})
  const ends: (() => void)[] = []
  const others = process.listeners('message')
  apply({
    on: (name: string, listener: Listener, options?: { prepend: true }) =>
      listeners.set(name, { listener, first: options?.prepend === true }),
    effect: (run: () => () => void) => ends.push(run()),
    get: (service: string) => services[service],
    agents: { get: (id: string) => agents.get(id) },
    commands: {
      list: () => [{ name: 'plan', description: 'Plan first', argumentHint: 'what' }],
      execute,
    },
  } as unknown as Context)
  const listen = process.listeners('message').find((each) => !others.includes(each)) as Listener
  return {
    agents,
    execute,
    listeners,
    emit: (name: string, ...args: unknown[]) => listeners.get(name)!.listener(...args),
    /** Has Hoot's program ask something of the plugin. */
    ask: (request: object) => listen(request),
    unload: () => ends.forEach((end) => end()),
  }
}

/** What the harness tells of what a model writes, as that comes. */
const PIECES = [
  { type: 'reasoning-delta', index: 0, text: 'Hm' },
  { type: 'text-delta', index: 1, text: 'Hi' },
  { type: 'tool-call-delta', index: 2, id: 'c1', name: 'bash', argumentsDelta: '{' },
]

it('does nothing in a harness Hoot did not start', () => {
  Object.defineProperty(process, 'send', { value: undefined, configurable: true })
  const on = vi.fn<Listener>()
  apply({ on } as unknown as Context)
  expect(on).not.toHaveBeenCalled()
})

it('tells what happens in the session, and nothing of its subagents', async () => {
  const { emit, unload } = load()
  expect(told).toEqual([{ told: 'ready' }])
  expect(unref).toHaveBeenCalledOnce()
  told = []
  const agent = agentOf('s-1')
  for (const at of [agent, agentOf('s-2', 'subagent')]) {
    emit('session/event', at.session, { type: 'turn/start', data: { turn: 1 } })
    // What the harness keeps for itself.
    emit('session/event', at.session, { type: 'agent/config', data: {} })
    emit('agent/status', { agent: at, status: 'running' })
    const writes = (frame: object) => emit('agent/assistant-stream', { agent: at, frame })
    writes({ type: 'start' })
    for (const chunk of [...PIECES, { type: 'block-end' }]) writes({ type: 'chunk', chunk })
    // What is told as a message, and what came to nothing.
    for (const eventType of ['assistant/message', 'assistant/attempt']) {
      writes({ type: 'end', outcome: { kind: 'committed', eventType } })
    }
  }
  expect(told).toEqual([
    { told: 'event', session: 's-1', event: { type: 'turn/start', data: { turn: 1 } } },
    { told: 'status', session: 's-1', status: 'running' },
    ...[null, ...PIECES, null].map((piece) => ({ told: 'written', session: 's-1', piece })),
  ])
  unload()
})

it('tells what was said before in a conversation gone on with, not in a new one', async () => {
  const { emit, unload } = load()
  told = []
  await emit('agent/created', { agent: agentOf('s-1'), source: 'startup' })
  expect(told).toEqual([])
  await emit('agent/created', { agent: agentOf('s-1'), source: 'resume' })
  expect(told).toMatchObject([
    { told: 'before', events: [{ type: 'user/message' }, { type: 'tool/call' }, {}] },
    { told: 'before', events: [], all: true },
    { told: 'modes' },
    { told: 'waiting', texts: [] },
  ])
  unload()
})

it('makes a conversation of another before a message, which waits to be read no more', async () => {
  const { agents, ask, emit, unload } = load()
  const state = { ...message('state', 'You are in /work', 'context'), source: { form: 'snapshot' } }
  const agent = agentOf('s-1')
  agent.session.readEvents = async () =>
    [
      { type: 'turn/start' },
      // 1 to 4
      ...reads(message('one', 'One'), state),
      // 5 to 10
      ...reads(state, message('plan', 'Plan first', 'plan-mode'), message('two', 'Two'), state),
      { type: 'user/message', data: message('three', 'Three') },
    ].map((event) => ({ data: {}, ...event })) as never
  agents.set('s-1', agent)
  const before = async (id: string) => {
    told = []
    await ask({ do: 'fork', id: 1, session: 's-1', before: id })
    return told[0]!.value as string | null
  }
  const made = await before('one')
  expect(sessions.flush).toHaveBeenCalledExactlyOnceWith(agent.session)
  expect(sessionData.open).toHaveBeenCalledExactlyOnceWith('s-1', { mode: 'read' })
  expect(fork).toHaveBeenCalledExactlyOnceWith(made, { at: 1 })
  // What the agent reads before it, in the same step, stays, but for what it is told each time.
  await before('two')
  expect(fork.mock.lastCall![1]).toEqual({ at: 8 })
  await before('three')
  expect(fork.mock.lastCall![1]).toEqual({ at: 9 })
  expect(await before('none')).toBeNull()
  expect(fork).toHaveBeenCalledTimes(3)
  // What was said in it Hoot knows.
  told = []
  await emit('agent/created', { agent: agentOf(made!), source: 'resume' })
  expect(told).toEqual([])
  unload()
})

it('tells which messages can be gone back to, which are none in a harness that cannot', async () => {
  const event = { type: 'user/message', data: message('u1', 'Before'), time: 1_000 }
  for (const [services, more] of [
    [{ sessionData }, { rewinds: true }],
    [{}, {}],
  ]) {
    const { emit, unload } = load(services)
    told = []
    emit('session/event', agentOf('s-1').session, event)
    expect(told).toEqual([{ told: 'event', session: 's-1', event: { ...event, ...more } }])
    unload()
  }
})

it('gives the agent a message while it works, and tells those it has yet to read', () => {
  const { agents, ask, emit, unload } = load()
  const agent = agentOf('s-1')
  agents.set('s-1', agent)
  ask({ do: 'steer', session: 's-1', message: 'm', text: 'And this' })
  const steered = { id: 'm', role: 'user', content: [{ type: 'text', text: 'And this' }] }
  expect(agent.steer).toHaveBeenCalledExactlyOnceWith({ ...steered, source: { kind: 'user' } })
  told = []
  agent.inbox.nextStep.push(message('m', 'And this'), message('r', 'You are in /work', 'reminder'))
  emit('agent/inbox/inserted', { agent })
  agent.inbox.nextStep.length = 0
  emit('agent/inbox/claimed', { agent })
  emit('agent/inbox/discarded', { agent, message: message('m', 'And this') })
  expect(told).toEqual([
    { told: 'waiting', session: 's-1', texts: ['And this'] },
    { told: 'waiting', session: 's-1', texts: [] },
    { told: 'discarded', session: 's-1', text: 'And this' },
    { told: 'waiting', session: 's-1', texts: [] },
  ])
  // Of a session that is gone nothing is asked.
  ask({ do: 'steer', session: 's-9', message: 'm', text: 'x' })
  unload()
})

it('gives back a message the agent has yet to read, the last that says so', async () => {
  const { agents, ask, unload } = load()
  const agent = agentOf('s-1')
  agents.set('s-1', agent)
  agent.inbox.nextStep.push(message('a', 'This'), message('b', 'This', 'reminder'))
  agent.inbox.nextTurn.push(message('c', 'This'), message('d', 'That'))
  const back = async (text: string, session = 's-1') => {
    told = []
    await ask({ do: 'retract', id: 1, session, text })
    return told[0]!.value
  }
  const left = () => [...agent.inbox.nextStep, ...agent.inbox.nextTurn].map(({ id }) => id)
  expect(await back('This')).toBe(true)
  expect(left()).toEqual(['a', 'b', 'd'])
  expect(await back('This')).toBe(true)
  // Not what the harness tells the agent.
  expect(await back('This')).toBe(false)
  expect(left()).toEqual(['b', 'd'])
  expect(await back('That', 's-9')).toBeNull()
  unload()
})

it('lists the commands and runs them', async () => {
  const { agents, ask, execute, unload } = load()
  told = []
  await ask({ do: 'commands', id: 1, session: 's-1' })
  const agent = agentOf('s-1')
  agents.set('s-1', agent)
  await ask({ do: 'commands', id: 2, session: 's-1' })
  expect(told).toEqual([
    { told: 'reply', id: 1, value: null },
    { told: 'reply', id: 2, value: [{ name: 'plan', description: 'Plan first' }] },
  ])
  ask({ do: 'run', session: 's-1', line: '/plan it' })
  expect(execute).toHaveBeenCalledExactlyOnceWith(agent, '/plan it', [], expect.any(AbortSignal))
  unload()
})

it('gives each picture a call gave back, but one that is too long', async () => {
  const { agents, ask, unload } = load()
  agents.set('s-1', agentOf('s-1'))
  told = []
  const picture = { do: 'picture', session: 's-1', call: 'c1' }
  await ask({ ...picture, id: 1, index: 0 })
  await ask({ ...picture, id: 2, index: 1 })
  await ask({ ...picture, id: 3, index: 2 })
  await ask({ ...picture, id: 4, call: 'c2', index: 0 })
  expect(told).toEqual([
    { told: 'reply', id: 1, value: { type: 'image/png', data: 'AAEC' } },
    { told: 'reply', id: 2, value: null },
    { told: 'reply', id: 3, value: null },
    { told: 'reply', id: 4, value: null },
  ])
  unload()
})

it('asks to be allowed a call, before the protocol does, and gives the answer', async () => {
  const { ask, emit, listeners, unload } = load()
  expect(listeners.get('approval/request')!.first).toBe(true)
  told = []
  const agent = agentOf('s-1')
  const request = { agent, toolName: 'bash', callId: 'c1', reason: 'Network' }
  const allowed = emit('approval/request', request)
  await expect.poll(() => told).toHaveLength(1)
  expect(told[0]).toEqual({
    told: 'asked',
    id: 1,
    kind: 'approval',
    session: 's-1',
    tool: 'bash',
    call: 'c1',
    given: '{"command":"ls"}',
    reason: 'Network',
  })
  ask({ do: 'answer', id: 1, answer: 'allowed-once' })
  expect(await allowed).toBe('allowed-once')
  // One the harness waits for no more, as its turn was stopped.
  const stopped = new AbortController()
  const withdrawn = emit('approval/request', { ...request, signal: stopped.signal })
  await expect.poll(() => told).toHaveLength(2)
  stopped.abort()
  expect(await withdrawn).toBe('cancelled')
  expect(told.at(-1)).toEqual({ told: 'withdrawn', id: 2 })
  unload()
})

it('asks the user questions, which end with the harness', async () => {
  const { ask, emit, unload } = load()
  told = []
  const questions = [{ id: 'q', question: 'Which?' }]
  const answered = emit('user-questions/request', { agent: agentOf('s-1'), questions })
  expect(told).toEqual([{ told: 'asked', id: 1, kind: 'questions', session: 's-1', questions }])
  const answer = { answers: [{ id: 'q', selected: ['A'] }] }
  ask({ do: 'answer', id: 1, answer })
  expect(await answered).toEqual(answer)
  const left = emit('user-questions/request', { questions })
  unload()
  await expect(left).rejects.toThrow('The user did not answer.')
})
