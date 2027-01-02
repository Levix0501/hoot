import os from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EMPTY_CHAT_VIEW,
  withChatViewEvent,
  type ChatViewContent,
  type ChatViewEvent,
} from '../../shared/chat-view'
import { withPictures } from '../../shared/chat-view-pictures'
import { fieldsOf, listOf, type Fields } from '../../shared/conversation-parts'
import { openCodeAskCard, openCodeItems } from '../../shared/opencode-conversation'
import type { ProgramState } from '../../shared/program-status'
import { OpenCodeChats } from './opencode-chats'
import type { OpenCodeConnection, OpenCodeListener } from './opencode-client'
import { withOpenCodeEvent, type OpenCodeConversation } from './opencode-messages'
import type { OpenCodeShown } from './opencode-plugin'

// So that the tests' clock is the one it waits by.
vi.mock('node:timers/promises', () => ({
  setTimeout: (ms: number) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms)
    }),
}))

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Lets so much time pass, and what was begun come to its end. */
const after = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

const ID = 'session-1'
const FOLDER = '/work/project'
const SERVER = { url: 'http://127.0.0.1:5000', password: 'secret' }

interface Kept {
  info: Fields
  conversation: OpenCodeConversation
}

const says = (id: string, text: string) => ({
  id,
  type: 'assistant',
  time: { created: 1, completed: 2 },
  content: [{ type: 'text', text }],
})
const user = (id: string, text: string) => ({ id, type: 'user', time: { created: 1 }, text })

/** Stands in for a server of OpenCode's, as a client beside its terminals sees it. */
class FakeOpenCode {
  readonly kept = new Map<string, Kept>()
  readonly running = new Set<string>()
  permissions: Fields[] = []
  forms: Fields[] = []
  /** What it was asked for, but for what it only tells. */
  readonly calls: [string, unknown][] = []
  /** How many times something was read, by where it is. */
  readonly reads: string[] = []
  /** Extra GET responses by pathname for tests. */
  readonly extra = new Map<string, Fields>()
  /** What it does not do, by where that is, and why. */
  readonly refuses = new Map<string, Error>()
  /** A message the agent reads just as it is to be taken back. */
  delivers: string | null = null
  /** Whether no client gets to it. */
  isDown = false
  tries = 0
  listener: OpenCodeListener | null = null
  private lastEvent = 0

  constructor() {
    this.has('s1')
  }

  /** Has a conversation of these messages, one of the user's unless `info` says otherwise. */
  has(id: string, messages: Fields[] = [], info: Fields = {}): Kept {
    const kept: Kept = {
      info: { id, agent: 'build', location: { directory: FOLDER }, ...info },
      conversation: { messages, inbox: [], revertedFrom: null },
    }
    this.kept.set(id, kept)
    return kept
  }

  connect = async (_server: unknown, listener: OpenCodeListener): Promise<OpenCodeConnection> => {
    this.tries += 1
    if (this.isDown) throw new Error('refused')
    this.listener = listener
    return {
      request: async (method, path, body) => {
        const { pathname, searchParams } = new URL(path, SERVER.url)
        const refusal = this.refuses.get(pathname)
        if (method === 'GET') {
          this.reads.push(pathname)
          if (refusal !== undefined) throw refusal
          return this.told(pathname, searchParams)
        }
        this.calls.push([path, method === 'DELETE' ? 'gone' : body])
        if (refusal !== undefined) throw refusal
        const [, id, inboxID] = /^\/api\/session\/(\w+)\/inbox\/(\w+)$/.exec(pathname) ?? []
        if (method === 'DELETE' && inboxID !== undefined) {
          const outcome = this.delivers === inboxID ? 'delivered' : 'cancelled'
          this.happens(`session.inbox.${outcome}`, { inboxID }, id)
        }
        if (pathname !== '/api/session') return {}
        const { metadata, location, agent } = fieldsOf(body)
        this.has('made', [], { location, agent })
        this.happens('session.created', { metadata }, 'made')
        return { data: { id: 'made' } }
      },
      close: () => {
        this.listener = null
      },
    }
  }

  /** What it tells of `path`. */
  private told(path: string, query: URLSearchParams): Fields {
    const custom = this.extra.get(path)
    if (custom !== undefined) return custom
    const [, id, more] = /^\/api\/session\/(\w+)(?:\/(.+))?$/.exec(path) ?? []
    if (path === '/api/session/active') {
      return { data: Object.fromEntries([...this.running].map((each) => [each, {}])) }
    }
    if (path === '/api/command')
      return { data: [{ name: 'init', description: 'Create AGENTS.md' }] }
    if (path === '/api/skill') {
      return { data: [{ id: 'init' }, { id: 'release', name: 'Release', description: 'Ship it' }] }
    }
    if (path === '/api/permission/request') return { data: this.permissions }
    if (path === '/api/form') return { data: this.forms }
    const kept = this.kept.get(id!)
    if (kept === undefined) throw new Error('Session not found')
    const { messages, inbox, revertedFrom } = kept.conversation
    if (more === undefined) {
      return {
        data: {
          ...kept.info,
          revert: revertedFrom === null ? undefined : { messageID: revertedFrom },
        },
      }
    }
    if (more === 'inbox') return { data: inbox }
    if (more !== 'message') return { data: messages.find((each) => more.endsWith(String(each.id))) }
    // The last first, from `cursor` back.
    const end = Number(query.get('cursor') ?? messages.length)
    const start = Math.max(0, end - Number(query.get('limit')))
    return { data: messages.slice(start, end).toReversed(), cursor: { next: String(start) } }
  }

  /** Something happens in a conversation, which every client is told. */
  happens(type: string, data: Fields = {}, sessionID = 's1'): void {
    this.lastEvent += 1
    const event = {
      id: `evt_${this.lastEvent}`,
      type,
      created: Date.now(),
      data: { sessionID, ...data },
      folder: FOLDER,
    }
    const kept = this.kept.get(sessionID)
    if (kept !== undefined) kept.conversation = withOpenCodeEvent(kept.conversation, event)
    if (type === 'session.execution.started') this.running.add(sessionID)
    else if (type.startsWith('session.execution.')) this.running.delete(sessionID)
    this.listener?.happened([event])
  }

  /** The user sends a message, which the agent reads at once unless it `waits`. */
  hears(id: string, text: string, waits = false): void {
    this.happens('session.inbox.enqueued', {
      inboxID: id,
      item: { type: 'user', payload: { text } },
    })
    if (!waits) this.happens('session.inbox.delivered', { inboxID: id })
  }

  begins(sessionID = 's1'): void {
    this.happens('session.execution.started', {}, sessionID)
  }

  ends(outcome = 'succeeded', sessionID = 's1', more: Fields = {}): void {
    this.happens(`session.execution.${outcome}`, more, sessionID)
  }

  /** Something of the step `message` happens. */
  inStep(type: string, data: Fields = {}, message = 'm1', sessionID = 's1'): void {
    this.happens(`session.${type}`, { assistantMessageID: message, ...data }, sessionID)
  }

  runs(id: string, name: string, input: Fields, message = 'm1', sessionID = 's1'): void {
    this.inStep('tool.input.started', { id, name }, message, sessionID)
    this.inStep('tool.called', { id, input }, message, sessionID)
  }

  /** It asks to be allowed what the call `id` is to do. */
  asks(request: string, id: string, more: Fields = {}, sessionID = 's1', messageID = 'm1'): void {
    const asked = {
      id: request,
      sessionID,
      action: 'shell',
      resources: ['npm test'],
      save: ['npm *'],
      source: { type: 'tool', messageID, id },
      ...more,
    }
    this.permissions = [...this.permissions, asked]
    this.happens('permission.asked', asked, sessionID)
  }
}

/** A session whose terminal is attached to `server`, with what its window was told. */
function startSession({
  server = new FakeOpenCode(),
  conversation = 's1' as string | null,
}: { server?: FakeOpenCode; conversation?: string | null } = {}) {
  const told: ChatViewEvent[] = []
  const typed: string[] = []
  const terminal = {
    state: 'idle' as ProgramState | null,
    /** What it is at, as its plugin tells; `null` where that says nothing. */
    shown: null as OpenCodeShown | null,
  }
  const chats = new OpenCodeChats({
    connect: server.connect,
    shown: async () => terminal.shown,
    write: (_id, data) => typed.push(data),
    programState: async () => terminal.state,
    tell: (id, events) => {
      if (id === ID) told.push(...events)
    },
  })
  chats.follow(ID, { ...SERVER, conversation }, FOLDER)
  const content = (): ChatViewContent => told.reduce(withChatViewEvent, EMPTY_CHAT_VIEW)
  return {
    server,
    chats,
    told,
    typed,
    terminal,
    content,
    /** What the window shows of the conversation: what was written, and the calls by what they are for. */
    lines: () =>
      openCodeItems(content().rows ?? [], content().status !== 'idle').flatMap((item) => {
        if (item.kind === 'calls') {
          return item.calls.map(({ name, subject, status }) => `${name} ${subject} (${status})`)
        }
        if (item.kind === 'stopped' || item.kind === 'compacted' || item.kind === 'ended')
          return [item.kind]
        if (item.kind === 'questions') return [`asked: ${item.answers?.join() ?? ''}`]
        return [`${item.kind}: ${item.text}`]
      }),
  }
}

/** One whose window shows a conversation of these messages. */
async function showConversation(...messages: Fields[]) {
  const server = new FakeOpenCode()
  server.has('s1', messages)
  const session = startSession({ server })
  await after()
  session.chats.open(ID, 400)
  await after()
  return session
}

const HELLO = [user('u0', 'hello'), says('m0', 'Hi.')]

const at = (more: Partial<OpenCodeShown> = {}): OpenCodeShown => ({
  conversation: 's1',
  folder: FOLDER,
  agent: null,
  model: null,
  ...more,
})

describe('a session', () => {
  it('can be shown as a chat once Hoot is connected to its server, as others there are', async () => {
    const { chats, server, told } = startSession()
    chats.follow('session-2', { ...SERVER, conversation: 's2' }, FOLDER)
    await after()
    chats.follow('session-3', { ...SERVER, conversation: null }, FOLDER)
    expect(server.tries).toBe(1)
    expect(told).toEqual([{ type: 'available', tool: 'opencode' }])
    const rest = { status: 'idle', since: null, waitingFor: null, turn: null, asks: [] }
    const state = { tool: 'opencode', ...rest, compacting: false }
    expect(chats.list()).toEqual({ [ID]: state, 'session-2': state, 'session-3': state })
    chats.forget('session-2')
    chats.forget('session-3')
    expect([chats.has('session-2'), chats.has(ID), server.listener]).not.toContain(null)
    chats.forget(ID)
    expect(told.at(-1)).toEqual({ type: 'available', tool: null })
    expect([chats.has(ID), server.listener]).toEqual([false, null])
  })

  it('is tried again while its server takes no clients, for a while', async () => {
    const server = new FakeOpenCode()
    server.isDown = true
    const { told, chats } = startSession({ server })
    await after(1_100)
    expect([server.tries, told.length]).toEqual([3, 0])
    server.isDown = false
    await after(500)
    expect(told).toHaveLength(1)

    vi.spyOn(console, 'error').mockImplementation(() => {})
    server.isDown = true
    server.listener!.closed()
    expect(told.at(-1)).toEqual({ type: 'available', tool: null })
    expect(await chats.send(ID, 'still there?')).toBe('refused')
    await after(60_000)
    expect(server.tries).toBe(24)
    expect(chats.list()).toEqual({})
  })

  it('says what it does while the window does not show it, also what ran before Hoot came', async () => {
    const server = new FakeOpenCode()
    server.running.add('s1')
    const { content, chats } = startSession({ server })
    await after()
    expect(content()).toMatchObject({ status: 'busy', since: null, rows: null })
    expect(content().turn).not.toBeNull()
    server.ends()
    expect(content()).toMatchObject({ status: 'idle', turn: null })
    server.begins()
    expect(chats.list()[ID]).toMatchObject({ status: 'busy', since: Date.now() })
    // Another turn that begins at once.
    const { turn } = content()
    await after(1_000)
    server.listener!.happened(
      ['succeeded', 'started'].map((what) => ({
        id: `evt_${what}`,
        type: `session.execution.${what}`,
        created: Date.now(),
        data: { sessionID: 's1' },
        folder: FOLDER,
      })),
    )
    expect(content()).toMatchObject({ status: 'busy', since: Date.now() })
    expect(content().turn).not.toBe(turn)
    // It is another conversation that runs.
    server.ends()
    server.has('s2')
    server.begins('s2')
    await after()
    expect(content().status).toBe('idle')
  })

  it('works as long as a subagent of its does, by no turn of its own', async () => {
    const { server, content } = await showConversation(...HELLO)
    server.happens('session.created', { parentID: 's1', agent: 'general' }, 'child')
    server.begins('child')
    expect(content()).toMatchObject({ status: 'busy', turn: null })
    server.ends('succeeded', 'child')
    expect(content().status).toBe('idle')
    // One from before Hoot came, whose own subagent runs.
    server.has('older', [], { parentID: 's1' })
    server.has('grandchild', [], { parentID: 'older' })
    server.begins('grandchild')
    await after()
    expect(content().status).toBe('busy')
  })
})

describe('the conversation', () => {
  it('is told only while the window shows it, from its last rows on, and earlier ones when asked', async () => {
    const server = new FakeOpenCode()
    server.has(
      's1',
      Array.from({ length: 250 }, (_, index) => user(`u${index}`, `${index}`)),
    )
    const { chats, content, lines, told } = startSession({ server })
    await after()
    server.hears('u250', '250')
    expect(told.filter(({ type }) => type === 'rows')).toEqual([])
    chats.open(ID, 150)
    await after()
    expect([lines().length, lines()[0], content().earlier]).toEqual([200, 'message: 51', true])
    chats.open(ID, 300)
    await after()
    expect([lines().length, lines()[0], content().earlier]).toEqual([251, 'message: 0', false])
    chats.close(ID)
    const count = told.length
    server.hears('u251', '251')
    expect(told).toHaveLength(count)
  })

  it('goes on as OpenCode writes and works', async () => {
    const { server, content, lines, told } = await showConversation(...HELLO)
    server.begins()
    server.hears('u1', 'Look at it.')
    server.inStep('step.started')
    server.inStep('text.started', { ordinal: 0 })
    server.inStep('text.delta', { ordinal: 0, delta: 'I look' })
    server.inStep('text.delta', { ordinal: 0, delta: ' at' })
    expect(content()).toMatchObject({ status: 'busy', answer: null })
    await after(30)
    expect(content().answer?.text).toBe('I look at')
    server.inStep('text.delta', { ordinal: 0, delta: ' it.' })
    await after(30)
    expect(told.at(-1)).toMatchObject({ type: 'answer', from: 9, text: ' it.' })
    expect(lines()).toEqual(['message: hello', 'prose: Hi.', 'message: Look at it.'])
    server.inStep('text.ended', { ordinal: 0, text: 'I look at it.' })
    expect(content().answer).toBeNull()
    server.runs('c1', 'shell', { command: 'npm test' })
    expect(lines().slice(3)).toEqual(['prose: I look at it.', 'Shell npm test (running)'])
    // What came of the call takes its place, and only that is told.
    const count = told.length
    server.inStep('tool.success', { id: 'c1', content: [{ type: 'text', text: 'ok' }] })
    expect(told.slice(count)).toMatchObject([{ type: 'rows', reset: false }])
    expect(
      told.slice(count).flatMap((event) => (event.type === 'rows' ? event.rows : [])),
    ).toHaveLength(1)
    expect(lines().slice(3)).toEqual(['prose: I look at it.', 'Shell npm test (done)'])
    server.inStep('step.ended')
    server.ends()
    expect(content()).toMatchObject({ status: 'idle', turn: null })
  })

  it('is told to be summed up until that is done, or did not go well', async () => {
    const { server, chats, content } = await showConversation(...HELLO)
    server.begins()
    server.happens('session.compaction.started', { reason: 'auto', inputID: 'c' })
    expect([content().compacting, chats.list()[ID]!.compacting]).toEqual([true, true])
    server.happens('session.compaction.ended', { text: '## Objective' })
    expect(content()).toMatchObject({ compacting: false, status: 'busy' })
    server.happens('session.compaction.started', { reason: 'auto', inputID: 'd' })
    expect(content().compacting).toBe(true)
    server.happens('session.compaction.failed', { error: { type: 'aborted' } })
    expect(content().compacting).toBe(false)
  })

  it('has what the agent thinks as it does, and each call from when it begins to write that', async () => {
    const { server, content, lines } = await showConversation()
    server.begins()
    server.inStep('step.started')
    const began = Date.now()
    server.inStep('reasoning.started', { ordinal: 0 })
    // Before it tells any of it, or where it tells none.
    expect(content().thought).toEqual({ id: 'm1/reasoning:0', text: '', began })
    server.inStep('reasoning.delta', { ordinal: 0, delta: '**Looking' })
    await after(30)
    server.inStep('reasoning.delta', { ordinal: 0, delta: ' at it**' })
    await after(30)
    expect(content()).toMatchObject({ thought: { text: '**Looking at it**' }, rows: [] })
    server.inStep('reasoning.ended', { ordinal: 0, text: '**Looking at it**' })
    // By the same id, so that it stays where it is.
    expect(content().thought).toBeNull()
    expect(content().rows).toMatchObject([
      { id: 'm1/reasoning:0', role: 'thought', began, ended: began + 60 },
    ])
    server.inStep('text.started', { ordinal: 0 })
    server.inStep('text.delta', { ordinal: 0, delta: 'I look.' })
    await after(30)
    expect(content()).toMatchObject({ thought: null, answer: { text: 'I look.' } })
    server.inStep('text.ended', { ordinal: 0, text: 'I look.' })
    server.inStep('tool.input.started', { id: 'c1', name: 'shell' })
    const calls = () =>
      openCodeItems(content().rows!, true).flatMap((item) =>
        item.kind === 'calls' ? item.calls : [],
      )
    expect(calls()).toMatchObject([
      { name: 'Shell', subject: '', status: 'running', writing: true },
    ])
    await after(1_000)
    server.inStep('tool.called', { id: 'c1', input: { command: 'npm test' } })
    expect(calls()[0]).toMatchObject({ subject: 'npm test', began: Date.now() - 1_000 })
    expect(calls()[0]).not.toHaveProperty('writing')
    expect(lines()).toEqual([
      'thought: **Looking at it**',
      'prose: I look.',
      'Shell npm test (running)',
    ])
  })

  it('tells an answer that follows another apart from it', async () => {
    const { server, content } = await showConversation()
    server.begins()
    server.inStep('step.started')
    server.inStep('text.started', { ordinal: 0 })
    server.inStep('text.delta', { ordinal: 0, delta: 'First' })
    await after(30)
    const first = content().answer?.id
    server.inStep('text.ended', { ordinal: 0, text: 'First.' })
    server.inStep('text.started', { ordinal: 1 })
    server.inStep('text.delta', { ordinal: 1, delta: 'Then' })
    await after(30)
    expect(content().answer?.text).toBe('Then')
    expect(content().answer?.id).not.toBe(first)
  })

  it('shows what was written before the window showed it, and what comes after once that is there', async () => {
    const server = new FakeOpenCode()
    const { chats, content, lines } = startSession({ server })
    await after()
    server.begins()
    server.inStep('step.started')
    server.inStep('text.started', { ordinal: 0 })
    server.inStep('text.delta', { ordinal: 0, delta: 'It began' })
    chats.open(ID, 400)
    await after()
    expect(content().answer?.text).toBe('It began')
    // As more of it is asked for, too.
    server.inStep('text.delta', { ordinal: 0, delta: ' before' })
    chats.open(ID, 800)
    await after()
    expect(content().answer?.text).toBe('It began before')
    server.inStep('text.ended', { ordinal: 0, text: 'It began before.' })
    expect(content().answer).toBeNull()
    expect(lines()).toEqual(['prose: It began before.'])
  })

  it('has the pictures a tool gave back, each once it is asked for', async () => {
    const png = 'data:image/png;base64,AAEC'
    const content = [
      { type: 'text', text: 'Here.' },
      { type: 'file', mime: 'application/pdf', uri: 'data:application/pdf;base64,AAEC' },
      { type: 'file', mime: 'image/png', uri: png },
    ]
    const call = { type: 'tool', id: 'c/1', name: 'shots_take' }
    const {
      server,
      chats,
      content: shown,
    } = await showConversation(user('u1', 'Look.'), {
      ...says('m1', 'I look.'),
      content: [{ ...call, state: { status: 'completed', input: {}, content } }],
    })
    const calls = openCodeItems(shown().rows ?? [], false).flatMap((item) =>
      item.kind === 'calls' ? item.calls : [],
    )
    expect(calls).toMatchObject([{ id: 'm1/c/1', pictures: 1 }])
    // Nothing the window or Hoot keeps has what is in it.
    expect(JSON.stringify(shown())).not.toContain('AAEC')
    const picture = { type: 'image/png', bytes: Buffer.from([0, 1, 2]) }
    expect(await chats.picture(ID, 'm1/c/1', 0)).toEqual(picture)
    expect(await chats.picture(ID, 'm1/c/1', 1)).toBeNull()
    expect(await chats.picture(ID, 'm1/c/2', 0)).toBeNull()
    expect(await chats.picture('another', 'm1/c/1', 0)).toBeNull()
    server.refuses.set('/api/session/s1/message/m1', new Error('refused'))
    expect(await chats.picture(ID, 'm1/c/1', 0)).toBeNull()
  })

  it('forgets what was being written where the user stopped it', async () => {
    const { server, content, lines } = await showConversation()
    server.begins()
    server.inStep('step.started')
    server.inStep('text.started', { ordinal: 0 })
    server.inStep('text.delta', { ordinal: 0, delta: 'Half' })
    await after(30)
    server.ends('interrupted', 's1', { reason: 'user' })
    expect(content().answer).toBeNull()
    expect(lines()).toEqual(['stopped'])
  })

  it('shows a message as one that waits only where the agent does not read it at once', async () => {
    const { server, content, lines } = await showConversation()
    server.begins()
    server.hears('u1', 'Now', true)
    await after(100)
    expect(content().queued).toEqual([])
    server.happens('session.inbox.delivered', { inboxID: 'u1' })
    server.hears('u2', 'Later', true)
    await after(150)
    expect([content().queued, lines()]).toEqual([['Later'], ['message: Now']])
    server.happens('session.inbox.delivered', { inboxID: 'u2' })
    expect([content().queued, lines()]).toEqual([[], ['message: Now', 'message: Later']])
  })

  it('gives back a message the agent has yet to read', async () => {
    const { server, chats, content, lines } = await showConversation()
    server.begins()
    for (const [id, text] of [
      ['u1', 'One'],
      ['u2', 'Two'],
      ['u3', 'One'],
    ] as const) {
      server.hears(id, text, true)
    }
    await after(150)
    expect(content()).toMatchObject({ queued: ['One', 'Two', 'One'], retractable: 3 })
    const back = (text: string) => {
      const given = chats.retract(ID, text)
      return after().then(() => given)
    }
    expect(await back('One')).toEqual({ isBack: true, rest: '' })
    expect(content()).toMatchObject({ queued: ['One', 'Two'], retractable: 2 })
    expect(server.calls.at(-1)).toEqual(['/api/session/s1/inbox/u3', 'gone'])
    // One the agent reads just then.
    server.delivers = 'u1'
    expect(await back('One')).toEqual({ isBack: false, rest: '' })
    expect([content().queued, lines()]).toEqual([['Two'], ['message: One']])
    server.refuses.set('/api/session/s1/inbox/u2', new Error('refused'))
    expect(await back('Two')).toEqual({ isBack: false, rest: '' })
    expect(await back('Three')).toEqual({ isBack: false, rest: '' })
    expect(content().queued).toEqual(['Two'])
  })

  it('goes on from what was read, with what happened meanwhile', async () => {
    const server = new FakeOpenCode()
    server.has('s1', HELLO)
    const { chats, content, lines } = startSession({ server })
    await after()
    chats.open(ID, 400)
    server.begins()
    server.hears('u1', 'More', true)
    await Promise.resolve()
    server.happens('session.inbox.delivered', { inboxID: 'u1' })
    server.inStep('step.started')
    server.runs('c1', 'read', { path: '/work/a.ts' })
    await after()
    expect(lines().slice(2)).toEqual(['message: More', 'Read /work/a.ts (running)'])
    expect(content().status).toBe('busy')
  })

  it('leaves out what the user took back, until they undo that', async () => {
    const { server, lines } = await showConversation(...HELLO, user('u1', 'No'), says('m1', 'Ok'))
    server.happens('session.revert.staged', { revert: { messageID: 'u1' } })
    expect(lines()).toEqual(['message: hello', 'prose: Hi.'])
    server.happens('session.revert.cleared')
    expect(lines()).toHaveLength(4)
  })

  it('is read further back where the user took back more than was read', async () => {
    const server = new FakeOpenCode()
    server.has(
      's1',
      Array.from({ length: 250 }, (_, index) => user(`u${index}`, `${index}`)),
    )
    const { chats, lines } = startSession({ server })
    await after()
    chats.open(ID, 50)
    await after()
    expect(lines()).toHaveLength(100)
    server.happens('session.revert.staged', { revert: { messageID: 'u120' } })
    await after()
    expect(lines().at(-1)).toBe('message: 119')
  })

  it('is empty where the terminal is on none, and once it is deleted', async () => {
    const none = startSession({ conversation: null })
    await after()
    none.chats.open(ID, 400)
    await after()
    expect(none.content()).toMatchObject({ rows: [], earlier: false, status: 'idle' })

    const { server, content } = await showConversation(...HELLO)
    server.happens('session.deleted')
    expect(content().rows).toEqual([])
  })

  it('is shown empty where it cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const server = new FakeOpenCode()
    server.refuses.set('/api/session/s1/message', new Error('broken'))
    const { chats, content } = startSession({ server })
    await after()
    chats.open(ID, 400)
    await after()
    expect(content().rows).toEqual([])
  })

  it('is the one its terminal is on, which it tells as the window shows it and with each message', async () => {
    const server = new FakeOpenCode()
    server.has('s1', HELLO)
    server.has('s2', [user('u0', 'the other')])
    server.has('s3', [user('u0', 'a third')])
    const { chats, terminal, lines } = startSession({ server })
    terminal.shown = at({ conversation: 's2' })
    await after()
    chats.open(ID, 400)
    await after()
    expect(lines()).toEqual(['message: the other'])
    chats.conversationReported(ID, 's3')
    await after()
    expect(lines()).toEqual(['message: a third'])
  })
})

/** A session whose agent runs a command, which it is to be allowed. */
async function askToRun() {
  const session = await showConversation()
  const { server } = session
  server.begins()
  server.inStep('step.started')
  server.runs('c1', 'shell', { command: 'npm test', workdir: '/work' })
  return session
}

describe('what OpenCode asks', () => {
  it('is asked with the call it is about, once the terminal did not answer it by itself', async () => {
    const { server, content } = await askToRun()
    server.asks('p1', 'c1')
    await after(200)
    expect(content()).toMatchObject({ status: 'busy', asks: [] })
    await after(50)
    expect(content()).toMatchObject({ status: 'waiting', asks: [{ tool: 'shell', agent: null }] })
    const card = openCodeAskCard(content().asks[0]!)
    expect(card).toMatchObject({
      kind: 'approval',
      calls: [{ name: 'Shell', subject: 'npm test' }],
      always: { these: ['npm *'] },
    })
    server.happens('permission.replied', { requestID: 'p1', reply: 'once' })
    expect(content()).toMatchObject({ status: 'busy', asks: [] })
    // As where permissions are skipped.
    server.asks('p2', 'c1')
    await after(10)
    server.happens('permission.replied', { requestID: 'p2', reply: 'once' })
    await after(1_000)
    expect(content().asks).toEqual([])
  })

  it('leaves out of how long its call took how long the user did, also once that is read anew', async () => {
    const { server, chats, content } = await askToRun()
    const began = Date.now()
    server.asks('p1', 'c1')
    await after(10_000)
    server.happens('permission.replied', { requestID: 'p1', reply: 'once' })
    await after(3_000)
    server.inStep('tool.success', { id: 'c1', content: [] })
    const times = () => {
      const [use] = (content().rows ?? []).flatMap(({ uses = [] }) => uses).toReversed()
      return [use!.began! - began, use!.ended! - began]
    }
    expect(times()).toEqual([10_000, 13_000])
    chats.open(ID, 500)
    await after()
    expect(times()).toEqual([10_000, 13_000])
  })

  it('is no longer once its call or its turn is over, as where another was turned down', async () => {
    const { server, content } = await askToRun()
    server.runs('c2', 'shell', { command: 'npm run lint' })
    server.asks('p1', 'c1')
    server.asks('p2', 'c2')
    await after(250)
    expect(content().asks).toHaveLength(2)
    server.inStep('tool.failed', { id: 'c2', error: { message: 'turned down' } })
    expect(content().asks).toHaveLength(1)
    server.ends('interrupted', 's1', { reason: 'user' })
    expect(content()).toMatchObject({ status: 'idle', asks: [] })
  })

  it('is asked in the order it came before the user, whatever took longer to find out', async () => {
    const { server, content } = await askToRun()
    server.asks('p1', 'c1', { resources: ['one'] })
    await after(100)
    server.asks('p2', 'c1', { resources: ['two'] })
    await after(250)
    expect(content().asks.map(({ input }) => input.resources)).toEqual([['one'], ['two']])
  })

  it('is answered with what the user picks', async () => {
    const { server, chats, content } = await askToRun()
    for (const id of ['p1', 'p2', 'p3']) server.asks(id, 'c1')
    await after(250)
    const [one, two, three] = content().asks.map(({ id }) => id)
    chats.answer(ID, one!, { allow: true })
    expect(content().asks).toHaveLength(2)
    chats.answer(ID, two!, { allow: true, always: true })
    chats.answer(ID, three!, { allow: false })
    chats.answer(ID, 99, { allow: true })
    await after()
    expect(server.calls).toEqual([
      ['/api/session/s1/permission/p1/reply', { decision: 'once' }],
      ['/api/session/s1/permission/p2/reply', { decision: 'always' }],
      ['/api/session/s1/permission/p3/reply', { decision: 'reject' }],
    ])
    expect(content()).toMatchObject({ status: 'busy', asks: [] })
  })

  it('is asked for a subagent by its name, and answered in its conversation', async () => {
    const { server, chats, content } = await askToRun()
    server.has('child', [], { parentID: 's1', agent: 'general' })
    server.begins('child')
    server.inStep('step.started', {}, 'm9', 'child')
    server.runs('c1', 'shell', { command: 'ls' }, 'm9', 'child')
    server.asks('p1', 'c1', { resources: ['ls'] }, 'child', 'm9')
    // Of no concern to this one.
    server.has('s2')
    server.asks('p2', 'c1', {}, 's2')
    await after(250)
    expect(content().asks).toMatchObject([{ agent: 'General', input: { resources: ['ls'] } }])
    expect(openCodeAskCard(content().asks[0]!)).toMatchObject({ calls: [{ subject: 'ls' }] })
    chats.answer(ID, content().asks[0]!.id, { allow: true })
    await after()
    expect(server.calls).toEqual([['/api/session/child/permission/p1/reply', { decision: 'once' }]])
  })

  it('is asked at once where it was before the window showed it, and stays as more is read', async () => {
    const server = new FakeOpenCode()
    const { chats, content } = startSession({ server })
    await after()
    server.begins()
    server.inStep('step.started')
    server.runs('c1', 'shell', { command: 'npm test' })
    server.asks('p1', 'c1')
    chats.open(ID, 400)
    await after()
    expect(content()).toMatchObject({ status: 'waiting', asks: [{ tool: 'shell' }] })
    const [ask] = content().asks
    chats.open(ID, 800)
    await after(1_000)
    expect(content().asks).toEqual([ask])
    // The window asks no more once it shows it no more.
    chats.close(ID)
    expect(content()).toMatchObject({ status: 'busy', asks: [] })
  })

  const QUESTION = {
    id: 'f1',
    sessionID: 's1',
    metadata: { kind: 'question', tool: { messageID: 'm1', id: 'c1' } },
    fields: [
      {
        key: 'q0',
        title: 'Color',
        description: 'Which color?',
        type: 'string',
        options: [{ value: 'red', label: 'Red', description: 'Warm' }],
      },
    ],
  }

  it('can be questions, which are answered or put away', async () => {
    const { server, chats, content } = await askToRun()
    const answer = async (given: Parameters<typeof chats.answer>[2]) => {
      server.happens('form.created', { form: QUESTION })
      await after(250)
      expect(openCodeAskCard(content().asks[0]!)).toMatchObject({
        kind: 'questions',
        questions: [{ question: 'Which color?' }],
      })
      chats.answer(ID, content().asks[0]!.id, given)
      await after()
    }
    await answer({ allow: true, answers: { 'Which color?': 'Red' } })
    await answer({ allow: false })
    expect(server.calls).toEqual([
      ['/api/session/s1/form/f1/reply', { answer: { q0: 'red' } }],
      ['/api/session/s1/form/f1', 'gone'],
    ])
  })

  it('is told no where the user writes something else, but not where a subagent asks', async () => {
    const { server, chats, content } = await askToRun()
    /** The user writes this in place of an answer, which ends the turn, before the agent has it. */
    const instead = async (text: string) => {
      const before = server.calls.length
      const sent = chats.send(ID, text)
      await after(500)
      const [no, ...others] = server.calls.slice(before)
      expect(others).toEqual([])
      server.ends('interrupted', 's1', { reason: 'user' })
      await after(50)
      expect(await sent).toBe('sent')
      expect(server.calls.slice(before + 1)).toEqual([['/api/session/s1/prompt', { text }]])
      return no
    }
    server.asks('p1', 'c1')
    await after(250)
    expect(await instead('Only build it')).toEqual([
      '/api/session/s1/permission/p1/reply',
      { decision: 'reject' },
    ])
    server.begins()
    server.happens('form.created', { form: QUESTION })
    await after(250)
    expect(await instead('Neither')).toEqual(['/api/session/s1/form/f1', 'gone'])

    server.has('child', [], { parentID: 's1', agent: 'general' })
    server.begins('child')
    server.inStep('step.started', {}, 'm9', 'child')
    server.runs('c1', 'shell', { command: 'ls' }, 'm9', 'child')
    server.asks('p2', 'c1', { resources: ['ls'] }, 'child', 'm9')
    await after(250)
    expect(await chats.send(ID, 'Go on')).toBe('sent')
    expect(content().asks).toMatchObject([{ agent: 'General' }])
    expect(server.calls.slice(4)).toEqual([['/api/session/s1/prompt', { text: 'Go on' }]])
  })

  it('is left to the terminal where it is no question, as what an MCP server asks in this folder', async () => {
    const { server, content } = await askToRun()
    const form = {
      id: 'f2',
      sessionID: 'global',
      metadata: { kind: 'mcp-elicitation' },
      fields: [{ key: 'token', type: 'string' }],
    }
    server.happens('form.created', { form })
    await after(250)
    expect(content()).toMatchObject({ status: 'waiting', asks: [] })
    server.happens('form.cancelled', { id: 'f2' })
    expect(content().status).toBe('busy')
    const listener = server.listener!
    const event = { id: 'e', type: 'form.created', created: 0, data: { form } }
    listener.happened([{ ...event, folder: '/elsewhere' }])
    await after(1_000)
    expect(content().status).toBe('busy')
  })
})

describe('a message', () => {
  it('goes to the conversation, to the agent and the model picked in the terminal', async () => {
    const { server, chats, terminal } = await showConversation(...HELLO)
    expect(await chats.send(ID, 'Go on.')).toBe('sent')
    const model = { providerID: 'own', id: 'big', variant: 'high' }
    terminal.shown = at({ agent: 'plan', model })
    expect(await chats.send(ID, 'Plan it.')).toBe('sent')
    terminal.shown = at({ agent: 'build' })
    expect(await chats.send(ID, 'Build it.')).toBe('sent')
    expect(server.calls).toEqual([
      ['/api/session/s1/prompt', { text: 'Go on.' }],
      ['/api/session/s1/agent', { agent: 'plan' }],
      ['/api/session/s1/model', { model }],
      ['/api/session/s1/prompt', { text: 'Plan it.' }],
      ['/api/session/s1/prompt', { text: 'Build it.' }],
    ])
  })

  it('takes its pictures along', async () => {
    const { server, chats } = await showConversation()
    const picture = join(os.tmpdir(), 'a b.png')
    await chats.send(ID, withPictures('What is this?', [picture]))
    expect(server.calls).toEqual([
      [
        '/api/session/s1/prompt',
        {
          text: 'What is this?',
          files: [{ uri: pathToFileURL(picture).href, name: 'a b.png' }],
        },
      ],
    ])
  })

  it('can be a command of the server’s, one of its skills, or the wish to sum up', async () => {
    const { server, chats } = await showConversation()
    expect(await chats.commands(ID)).toEqual([
      { name: 'compact', description: 'Compact session' },
      { name: 'init', description: 'Create AGENTS.md' },
      { name: 'release', description: 'Ship it' },
    ])
    for (const text of [
      '/init in short',
      '/release',
      '/release the app',
      '/compact',
      '/etc/hosts',
    ]) {
      expect(await chats.send(ID, text)).toBe('sent')
    }
    const skill = { id: 'release', mention: { start: 0, end: 8, text: '@release' } }
    expect(server.calls).toEqual([
      ['/api/session/s1/command', { name: 'init', text: 'in short' }],
      ['/api/session/s1/prompt', { text: '@release', skills: [skill] }],
      ['/api/session/s1/prompt', { text: '@release the app', skills: [skill] }],
      ['/api/session/s1/compact', {}],
      ['/api/session/s1/prompt', { text: '/etc/hosts' }],
    ])
  })

  it('that is a command only the terminal takes is left to it, which is given it to send', async () => {
    const { server, chats, terminal, typed } = await showConversation()
    expect(await chats.send(ID, '/models')).toBe('refused')
    expect(server.calls).toEqual([])
    terminal.state = 'blocked'
    expect(await chats.setDraft(ID, '/models')).toBe(false)
    terminal.state = 'idle'
    expect(await chats.setDraft(ID, '/models')).toBe(true)
    expect(typed).toEqual(['\x1b[200~/models\x1b[201~'])
    // What is no such command stays in the chat.
    expect(await chats.setDraft(ID, 'half a sentence')).toBe(false)
    expect(await chats.setDraft(ID, '/init')).toBe(false)
    expect(typed).toHaveLength(1)
    expect(await chats.draft()).toBeNull()
  })

  it('begins a conversation where the terminal is on none, which the next one goes on with', async () => {
    const { server, chats, terminal, lines } = startSession({ conversation: null })
    const model = { providerID: 'own', id: 'big' }
    terminal.shown = at({ conversation: null, folder: '/work/other', agent: 'plan', model })
    await after()
    chats.open(ID, 400)
    await after()
    expect(await chats.send(ID, 'Hello.')).toBe('sent')
    server.happens(
      'session.inbox.enqueued',
      {
        inboxID: 'u1',
        item: { type: 'user', payload: { text: 'Hello.' } },
      },
      'made',
    )
    server.happens('session.inbox.delivered', { inboxID: 'u1' }, 'made')
    await after()
    expect(lines()).toEqual(['message: Hello.'])
    // Before the terminal says that it went there.
    expect(await chats.send(ID, 'And more.')).toBe('sent')
    const directory = '/work/other'
    expect(server.calls.map(([path]) => path)).toEqual([
      '/api/session',
      '/api/session/made/model',
      '/api/session/made/prompt',
      '/api/session/made/model',
      '/api/session/made/prompt',
    ])
    expect(server.calls[0]![1]).toEqual({
      location: { directory },
      agent: 'plan',
      model,
      metadata: { hootSession: ID },
    })
    // It went on to an empty one since.
    await after(5_000)
    chats.open(ID, 400)
    await after()
    expect(lines()).toEqual([])
  })

  it('goes where the terminal went meanwhile, which the window then shows', async () => {
    const { server, chats, terminal, lines } = await showConversation(...HELLO)
    server.has('s2', [user('u0', 'the other')])
    terminal.shown = at({ conversation: 's2' })
    expect(await chats.send(ID, 'Go on.')).toBe('sent')
    expect(server.calls).toEqual([['/api/session/s2/prompt', { text: 'Go on.' }]])
    await after()
    expect(lines()).toEqual(['message: the other'])
  })

  it('that the server does not take is given back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { server, chats } = await showConversation()
    server.refuses.set('/api/session/s1/prompt', new Error('no such file'))
    expect(await chats.send(ID, 'Go on.')).toBe('refused')
  })

  it('posts a queued send with queue delivery, and Send now with steer', async () => {
    const { server, chats } = await showConversation()
    server.begins()
    expect(await chats.send(ID, 'Later', 'queue')).toBe('sent')
    expect(server.calls.at(-1)).toEqual([
      '/api/session/s1/prompt',
      { text: 'Later', delivery: 'queue' },
    ])
    server.hears('u2', 'Later', true)
    expect(await chats.steer(ID, 'Later')).toBe('sent')
    expect(server.calls.at(-1)).toEqual(['/api/session/s1/inbox/u2', { delivery: 'steer' }])
  })
})

describe('stopping', () => {
  it('ends the turn that runs, and has OpenCode read what waits', async () => {
    const { server, chats } = await showConversation()
    await chats.stop(ID)
    expect(server.calls).toEqual([])
    server.begins()
    await chats.stop(ID)
    expect(server.calls).toEqual([['/api/session/s1/interrupt?resume=true', undefined]])
  })

  it('turns down first what is asked, which the terminal would go on to ask', async () => {
    const { server, chats } = await showConversation()
    server.begins()
    server.inStep('step.started')
    server.runs('c1', 'shell', { command: 'npm test' })
    server.asks('p1', 'c1')
    await chats.stop(ID)
    expect(server.calls).toEqual([
      ['/api/session/s1/permission/p1/reply', { decision: 'reject' }],
      ['/api/session/s1/interrupt?resume=true', undefined],
    ])
  })
})

describe('going back', () => {
  /** What the server is asked for, once the turn that runs is stopped. */
  const BACK = [
    ['/api/experimental/session/s1/wait', undefined],
    ['/api/session/s1/revert/commit', undefined],
    ['/api/session/s1/revert/stage', { messageID: 'u1', files: false }],
  ]

  it('is to before a message, as the terminal does it, and leaves the files as they are', async () => {
    const { server, chats, content } = await showConversation(...HELLO, user('u1', 'No'))
    expect(content().rows!.map(({ rewinds }) => rewinds === true)).toEqual([true, false, true])
    expect(await chats.rewind(ID, 'u1')).toBe(true)
    expect(server.calls).toEqual(BACK)
  })

  it('stops the turn that runs first, and not to go on with what waits', async () => {
    const { server, chats } = await showConversation(...HELLO, user('u1', 'No'))
    server.begins()
    // Also where the window does not show it any more.
    chats.close(ID)
    expect(await chats.rewind(ID, 'u1')).toBe(true)
    expect(server.calls).toEqual([['/api/session/s1/interrupt', undefined], ...BACK])
  })

  it('is said not to be done where OpenCode does not do it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { server, chats } = await showConversation(...HELLO, user('u1', 'No'))
    server.refuses.set('/api/session/s1/revert/stage', new Error('busy'))
    expect(await chats.rewind(ID, 'u1')).toBe(false)
    chats.forget(ID)
    expect(await chats.rewind(ID, 'u1')).toBe(false)
  })
})

describe('what it reads', () => {
  it('is what waits to be read before the messages, among which that is after it', async () => {
    const { server } = await showConversation(...HELLO)
    const inbox = server.reads.indexOf('/api/session/s1/inbox')
    expect(inbox).toBeGreaterThan(-1)
    expect(server.reads.indexOf('/api/session/s1/message')).toBeGreaterThan(inbox)
    expect(listOf(server.kept.get('s1')!.conversation.inbox)).toEqual([])
  })
})

describe('settings, context, compact and usage', () => {
  it('loads primary agents, changes model/effort/mode, compacts, and reads usage details', async () => {
    const server = new FakeOpenCode()
    server.has('s1', HELLO, {
      agent: 'build',
      model: { providerID: 'anthropic', id: 'claude-sonnet-4-6', variant: 'medium' },
      cost: 0.42,
    })
    server.extra.set('/api/agent', {
      data: [
        { id: 'build', name: 'Build', mode: 'primary' },
        { id: 'plan', name: 'Plan', mode: 'primary' },
        { id: 'explore', name: 'Explore', mode: 'subagent' },
        { id: 'hidden', name: 'Hidden', mode: 'primary', hidden: true },
      ],
    })
    server.extra.set('/api/experimental/session/s1/context/usage', {
      data: {
        window: { measured: 50_000, limit: 200_000 },
        buckets: [
          { id: 'baseline', tokens: 8_000 },
          { id: 'shell', tokens: 12_000 },
          { id: 'chat', tokens: 30_000 },
        ],
      },
    })
    server.extra.set('/api/experimental/usage/limits', {
      data: {
        go: { rolling: { percent: 25, resetsAt: 1_700_000_000_000 } },
        budgets: [{ spent: 5, limit: 20, resetsAt: 1_700_100_000_000 }],
      },
    })
    const events: ChatViewEvent[] = []
    let state = EMPTY_CHAT_VIEW
    const chats = new OpenCodeChats({
      connect: server.connect,
      shown: async () => at({ conversation: 's1' }),
      tell: (_id, list) => {
        events.push(...list)
        state = list.reduce(withChatViewEvent, state)
      },
      write: () => {},
      programState: async () => null,
      resolveModel: (_id, providerId, model) =>
        model === null
          ? null
          : providerId === 'p1'
            ? { providerID: 'hoot-p1', id: model }
            : { providerID: 'openai', id: model },
    })
    chats.follow(ID, { ...SERVER, conversation: 's1' }, FOLDER)
    await after()
    chats.open(ID, 400)
    await after()

    expect(state.settings).toEqual({
      model: { provider: 'anthropic', id: 'claude-sonnet-4-6' },
      effort: 'medium',
      mode: 'build',
      modes: ['build', 'plan'],
    })
    expect(state.context).toEqual({ percent: 25, tokens: 50_000, window: 200_000 })

    expect(await chats.change(ID, { mode: 'plan' })).toBe(true)
    expect(await chats.change(ID, { model: 'deepseek-pro', providerId: 'p1' })).toBe(true)
    expect(await chats.change(ID, { effort: 'high' })).toBe(true)
    expect(await chats.compact(ID)).toBe(true)
    expect(server.calls).toEqual([
      ['/api/session/s1/agent', { agent: 'plan' }],
      ['/api/session/s1/model', { model: { providerID: 'hoot-p1', id: 'deepseek-pro' } }],
      [
        '/api/session/s1/model',
        { model: { providerID: 'hoot-p1', id: 'deepseek-pro', variant: 'high' } },
      ],
      ['/api/session/s1/compact', {}],
    ])
    expect(state.settings).toEqual({
      model: { provider: 'hoot-p1', id: 'deepseek-pro' },
      effort: 'high',
      mode: 'plan',
      modes: ['build', 'plan'],
    })

    expect(await chats.usage(ID)).toEqual({
      parts: [
        { kind: 'messages', tokens: 30_000 },
        { kind: 'tools', tokens: 12_000 },
        { kind: 'system', tokens: 8_000 },
      ],
      limits: [
        { minutes: 300, percent: 25, resets: 1_700_000_000_000 },
        { minutes: null, percent: 25, resets: 1_700_100_000_000 },
      ],
      cost: 0.42,
    })
    expect(events.some((e) => e.type === 'settings')).toBe(true)
  })
})
