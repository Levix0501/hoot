import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EMPTY_CHAT_VIEW,
  withChatViewEvent,
  type ChatViewContent,
  type ChatViewEvent,
} from '../../shared/chat-view'
import { withPictures } from '../../shared/chat-view-pictures'
import { codexItems } from '../../shared/codex-conversation'
import { fieldsOf, type Fields } from '../../shared/conversation-parts'
import type { ProgramState } from '../../shared/program-status'
import { removeTestFolder } from '../test-support'
import { CodexChats } from './codex-chats'
import type { CodexConnection, CodexListener } from './codex-client'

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

/** What a program says of itself when it is at rest, and while a menu of its asks something. */
const READY = '\x1b]7501;state=idle\x1b\\'
const MENU = '\x1b]7501;state=blocked:id=update\x1b\\'

interface Kept {
  thread: Fields
  turns: Fields[]
  mode: string
  policy: { approvalPolicy: string; sandbox: Fields }
}

const user = (id: string, text: string, clientId: string | null = null) => ({
  type: 'userMessage',
  id,
  clientId,
  content: [{ type: 'text', text }],
})
const says = (id: string, text: string, more: Fields = {}) => ({
  type: 'agentMessage',
  id,
  text,
  ...more,
})
const runs = (id: string, command: string, more: Fields = {}) => ({
  type: 'commandExecution',
  id,
  command,
  status: 'inProgress',
  ...more,
})
/** What a subagent of the conversation did, `kind` as `started`. */
const activity = (kind: string, agentThreadId: string) => ({
  type: 'subAgentActivity',
  id: `${agentThreadId}-${kind}`,
  kind,
  agentThreadId,
  agentPath: `/root/${agentThreadId}`,
})
const turn = (id: string, ...items: Fields[]) => ({ id, status: 'completed', items })

/** Stands in for the app server of a Codex, as a client beside its terminal sees it. */
class FakeCodex {
  readonly kept = new Map<string, Kept>()
  readonly calls: [string, Fields][] = []
  readonly replies: [unknown, unknown][] = []
  /** What it answers in place of the usual, by the method; an error is why it does not do it. */
  readonly answers = new Map<string, (params: Fields) => unknown>()
  /** Why no client gets to it, if none does. */
  down: Error | null = null
  tries = 0
  listener: CodexListener | null = null

  constructor() {
    this.has('t1')
  }

  /** Has a conversation, one of the user's unless `thread` says otherwise. */
  has(id: string, turns: Fields[] = [], thread: Fields = {}): Kept {
    const kept: Kept = {
      thread: { id, cwd: FOLDER, status: { type: 'idle' }, createdAt: 100, ...thread },
      turns,
      mode: 'default',
      policy: { approvalPolicy: 'on-request', sandbox: { type: 'workspaceWrite' } },
    }
    this.kept.set(id, kept)
    return kept
  }

  connect = async (_socket: string, listener: CodexListener): Promise<CodexConnection> => {
    this.tries += 1
    if (this.down !== null) throw this.down
    this.listener = listener
    return {
      request: async (method, params) => {
        const given = fieldsOf(params)
        this.calls.push([method, given])
        const answer = this.answers.get(method)
        const result = answer === undefined ? this.usual(method, given) : answer(given)
        if (result instanceof Error) throw result
        return fieldsOf(result)
      },
      reply: (id, result) => this.replies.push([id, result]),
      close: () => {
        this.listener = null
      },
    }
  }

  private usual(method: string, params: Fields): unknown {
    const kept = this.kept.get(String(params.threadId))
    switch (method) {
      case 'thread/loaded/list':
        return { data: [...this.kept.keys()] }
      case 'thread/read':
        return { thread: kept?.thread }
      case 'thread/resume':
        if (kept === undefined || kept.turns.length === 0) return new Error('no rollout found')
        return {
          thread: kept.thread,
          collaborationMode: { mode: kept.mode },
          ...kept.policy,
          initialTurnsPage: this.page(kept, fieldsOf(params.initialTurnsPage)),
        }
      case 'thread/turns/list':
        return this.page(kept!, params)
      case 'thread/revert':
        kept!.turns.splice(kept!.turns.findIndex(({ id }) => id === params.beforeTurnId))
        this.tell('thread/reverted', {}, String(params.threadId))
        return {}
      default:
        return {}
    }
  }

  /** The turns of a conversation before `cursor`, the last first. */
  private page({ turns }: Kept, { limit, cursor }: Fields) {
    const end = cursor === undefined ? turns.length : Number(cursor)
    const start = Math.max(0, end - Number(limit))
    return {
      data: turns.slice(start, end).toReversed(),
      nextCursor: start === 0 ? null : String(start),
    }
  }

  /** What it was asked to do by `method`. */
  asked(method: string): Fields[] {
    return this.calls.filter(([called]) => called === method).map(([, params]) => params)
  }

  tell(method: string, params: Fields = {}, threadId = 't1'): void {
    this.listener!.notified(method, { threadId, ...params })
  }

  /** What the conversation does, which every client is told. */
  does(status: 'active' | 'idle', threadId = 't1', activeFlags: string[] = []): void {
    const kept = this.kept.get(threadId)!
    const now = { type: status, ...(status === 'active' && { activeFlags }) }
    kept.thread = { ...kept.thread, status: now }
    this.tell('thread/status/changed', { status: now }, threadId)
  }

  begin(id: string): void {
    this.does('active')
    this.tell('turn/started', { turn: { id } })
  }

  starts(turnId: string, item: Fields, threadId = 't1'): void {
    this.tell('item/started', { turnId, item }, threadId)
  }

  ends(turnId: string, item: Fields, threadId = 't1'): void {
    this.tell('item/completed', { turnId, item }, threadId)
  }

  writes(turnId: string, itemId: string, delta: string): void {
    this.tell('item/agentMessage/delta', { turnId, itemId, delta })
  }

  end(id: string, status = 'completed', error: unknown = null): void {
    this.tell('turn/completed', { turn: { id, status, error } })
    this.does('idle')
  }

  asks(id: number, method: string, params: Fields, threadId = 't1'): void {
    this.listener!.asked(id, method, { threadId, turnId: 'u1', ...params })
  }
}

/** A session whose terminal is attached to `codex`, with what its window was told. */
function startSession({
  codex = new FakeCodex(),
  found = false,
  skips = false,
  ready = true,
}: { codex?: FakeCodex; found?: boolean; skips?: boolean; ready?: boolean } = {}) {
  const told: ChatViewEvent[] = []
  const typed: string[] = []
  const terminal = { state: 'blocked' as ProgramState | null }
  const chats = new CodexChats({
    connect: codex.connect,
    write: (_id, data) => typed.push(data),
    programState: async () => terminal.state,
    tell: (_id, events) => told.push(...events),
    resolveModel: (_id, _providerId, model) => model,
  })
  chats.follow(ID, { socket: '/s.sock', skipsPermissions: skips }, found)
  if (ready && !found) chats.terminalWrote(ID, READY)
  const content = (): ChatViewContent => told.reduce(withChatViewEvent, EMPTY_CHAT_VIEW)
  return {
    codex,
    chats,
    told,
    typed,
    terminal,
    content,
    /** What the window shows of the conversation: what was written, and the calls by what they are for. */
    lines: () =>
      codexItems(content().rows ?? [], content().status !== 'idle').flatMap((item) => {
        if (item.kind === 'calls') {
          return item.calls.map(({ name, subject, status }) => `${name} ${subject} (${status})`)
        }
        if (item.kind === 'stopped' || item.kind === 'compacted' || item.kind === 'ended')
          return [item.kind]
        if (item.kind === 'questions') return [`asked: ${item.answers?.join() ?? ''}`]
        if (item.kind === 'notice') return [`${item.level}: ${item.text}${item.detail}`]
        return [`${item.kind}: ${item.text}`]
      }),
  }
}

/** One whose window shows a conversation of these turns. */
async function showConversation(...turns: Fields[]) {
  const codex = new FakeCodex()
  codex.has('t1', turns)
  const session = startSession({ codex })
  await after()
  session.chats.open(ID, 400)
  await after()
  return session
}

const HELLO = turn('u0', user('a', 'hello'), says('b', 'Hi.'))

describe('a session', () => {
  it('can be shown as a chat once Codex is ready in its terminal, which connects first', async () => {
    const { chats, codex, told } = startSession({ ready: false })
    chats.terminalWrote(ID, `loading${MENU}`)
    await after(5_000)
    expect(codex.tries).toBe(0)
    chats.terminalWrote(ID, READY.slice(0, 9))
    chats.terminalWrote(ID, READY.slice(9))
    await after()
    expect(codex.tries).toBe(1)
    expect(told).toEqual([{ type: 'available', tool: 'codex' }])
    const rest = { status: 'idle', since: null, waitingFor: null, turn: null, asks: [] }
    expect(chats.list()).toEqual({ [ID]: { tool: 'codex', ...rest, compacting: false } })
    chats.terminalWrote(ID, READY)
    await after()
    expect(codex.tries).toBe(1)
  })

  it('is connected to where only its hook tells of it, and at once where it has long run', async () => {
    const hooked = startSession({ ready: false })
    hooked.chats.conversationReported(ID, 't1')
    const found = startSession({ found: true })
    await after()
    expect([hooked.codex.tries, found.codex.tries]).toEqual([1, 1])
    expect(found.told).toEqual([{ type: 'available', tool: 'codex' }])
  })

  it('is tried again while its server takes no clients, but not where there is none', async () => {
    const codex = new FakeCodex()
    codex.down = Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })
    const busy = startSession({ codex })
    await after(1_100)
    expect(codex.tries).toBe(3)
    codex.down = null
    await after(500)
    expect(busy.told).toHaveLength(1)

    const without = new FakeCodex()
    without.down = Object.assign(new Error('no such file'), { code: 'ENOENT' })
    const alone = startSession({ codex: without })
    await after(5_000)
    expect([without.tries, alone.told.length]).toEqual([1, 0])
    expect(alone.chats.list()).toEqual({})
  })

  it('has no chat while its server is gone, and is connected to again', async () => {
    const { codex, chats, told, content } = await showConversation(HELLO)
    codex.listener!.closed()
    expect(told.at(-1)).toEqual({ type: 'available', tool: null })
    expect(await chats.send(ID, 'still there?')).toBe('refused')
    await after()
    expect(told.at(-1)).toEqual({ type: 'available', tool: 'codex' })
    // The window asks for it anew.
    expect(content().rows).toBeNull()
  })

  it('is forgotten as it ends', async () => {
    const { codex, chats, told } = await showConversation(HELLO)
    expect(chats.has(ID)).toBe(true)
    chats.forget(ID)
    expect(told.at(-1)).toEqual({ type: 'available', tool: null })
    expect([chats.has(ID), codex.listener]).toEqual([false, null])
  })
})

describe('the conversation', () => {
  it("is the user's one that something happened in last", async () => {
    const codex = new FakeCodex()
    codex.has('t1', [HELLO], { updatedAt: 200 })
    codex.has('older', [turn('x', user('a', 'older'))], { updatedAt: 150 })
    codex.has('title', [turn('x', user('a', 'title'))], { updatedAt: 300, ephemeral: true })
    codex.has('agent', [turn('x', user('a', 'agent'))], { updatedAt: 300, parentThreadId: 't1' })
    const { chats, lines } = startSession({ codex })
    await after()
    chats.open(ID, 400)
    await after()
    expect(lines()).toEqual(['message: hello', 'prose: Hi.'])
  })

  it('is told only while the window shows it, from its last turns on, and earlier ones when asked', async () => {
    const turns = Array.from({ length: 50 }, (_, at) => turn(`u${at}`, user('a', `${at}`)))
    const codex = new FakeCodex()
    codex.has('t1', turns)
    const { chats, content, lines, told } = startSession({ codex })
    await after()
    codex.begin('u50')
    codex.ends('u50', user('a', '50'))
    codex.end('u50')
    expect(told.filter(({ type }) => type === 'rows')).toEqual([])
    chats.open(ID, 30)
    await after()
    // By 20 turns at a time, until there are as many rows.
    expect([lines().length, lines()[0], content().earlier]).toEqual([40, 'message: 10', true])
    chats.open(ID, 60)
    await after()
    expect([lines().length, lines()[0], content().earlier]).toEqual([50, 'message: 0', false])
    chats.close(ID)
    expect(codex.asked('thread/unsubscribe')).toEqual([{ threadId: 't1' }])
  })

  it('goes on as Codex writes and works, in the order things began', async () => {
    const { codex, content, lines, told } = await showConversation(HELLO)
    codex.begin('u1')
    codex.ends('u1', user('c', 'Look at it.'))
    codex.starts('u1', says('d', ''))
    codex.writes('u1', 'd', 'I look')
    codex.writes('u1', 'd', ' at')
    expect(content()).toMatchObject({ status: 'busy', turn: 'u1', answer: null })
    expect(content().since).toBe(Date.now())
    await after(30)
    expect(content().answer?.text).toBe('I look at')
    // It shows after what is still being written.
    codex.starts('u1', runs('e', "/bin/zsh -lc 'npm test'"))
    codex.writes('u1', 'd', ' it.')
    await after(30)
    expect(content().answer?.text).toBe('I look at it.')
    expect(told.at(-1)).toMatchObject({ type: 'answer', from: 9, text: ' it.' })
    expect(lines()).toEqual(['message: hello', 'prose: Hi.', 'message: Look at it.'])
    codex.ends('u1', says('d', 'I look at it.'))
    expect(content().answer).toBeNull()
    expect(lines().slice(3)).toEqual(['prose: I look at it.', 'Shell npm test (running)'])
    // What came of a call is told at once, whatever is being written.
    codex.starts('u1', says('f', ''))
    codex.writes('u1', 'f', 'Mean')
    await after(30)
    codex.ends('u1', runs('e', "/bin/zsh -lc 'npm test'", { status: 'completed' }))
    expect(lines().at(-1)).toBe('Shell npm test (done)')
    codex.ends('u1', says('f', 'Meanwhile.'))
    codex.end('u1')
    expect(content()).toMatchObject({ status: 'idle', turn: null })
    expect(lines().at(-1)).toBe('prose: Meanwhile.')
  })

  it('has what Codex thinks as it does, a part with a title of its own at a time', async () => {
    const { codex, content } = await showConversation(HELLO)
    const thinks = (what: string, more: Fields) =>
      codex.tell(`item/reasoning/${what}`, { turnId: 'u1', itemId: 'r', ...more })
    const thoughts = () =>
      content()
        .rows!.filter(({ role }) => role === 'thought')
        .map(({ id, text, began, ended }) => [id, text, ended! - began!])
    codex.begin('u1')
    const startedAtMs = Date.now()
    codex.starts('u1', { type: 'reasoning', id: 'r', summary: [], content: [], startedAtMs })
    // Before it tells any of it, or where it tells none.
    expect(content().thought).toEqual({ id: 'u1/r/0', text: '', began: startedAtMs })
    thinks('summaryPartAdded', { summaryIndex: 0 })
    thinks('summaryTextDelta', { summaryIndex: 0, delta: '**One**' })
    await after(1_000)
    expect(content().thought).toMatchObject({ id: 'u1/r/0', text: '**One**' })
    expect(thoughts()).toEqual([])
    thinks('summaryPartAdded', { summaryIndex: 1 })
    thinks('summaryTextDelta', { summaryIndex: 1, delta: '**Two' })
    await after(30)
    expect(content().thought).toMatchObject({ id: 'u1/r/1', text: '**Two' })
    expect(thoughts()).toEqual([['u1/r/0', '**One**', 1_000]])
    thinks('summaryTextDelta', { summaryIndex: 1, delta: '**' })
    await after(470)
    codex.ends('u1', {
      type: 'reasoning',
      id: 'r',
      summary: ['**One**', '**Two**'],
      startedAtMs,
      completedAtMs: Date.now(),
    })
    expect(content().thought).toBeNull()
    expect(thoughts()).toEqual([
      ['u1/r/0', '**One**', 1_000],
      ['u1/r/1', '**Two**', 500],
    ])
  })

  it('has the thoughts themselves of a model that does not sum them up', async () => {
    const { codex, content, chats } = await showConversation(HELLO)
    const thought = { type: 'reasoning', id: 'r', summary: [], startedAtMs: Date.now() }
    codex.begin('u1')
    codex.starts('u1', { ...thought, content: [] })
    const delta = { turnId: 'u1', itemId: 'r', contentIndex: 0, delta: 'We need' }
    codex.tell('item/reasoning/textDelta', delta)
    await after(30)
    expect(content().thought?.text).toBe('We need')
    // The window comes to it in the middle.
    const comes = async (...parts: string[]) => {
      const items = [user('a', 'Go.'), { ...thought, content: parts }]
      codex.kept.get('t1')!.turns = [{ ...turn('u1', ...items), status: 'inProgress' }]
      chats.open(ID, 400)
      await after()
    }
    await comes('We need')
    expect(content().thought).toMatchObject({ id: 'u1/r/0', text: 'We need' })
    expect(content().rows).toMatchObject([{ role: 'user' }])
    await comes('We need to', 'Then')
    expect(content().thought).toMatchObject({ id: 'u1/r/1', text: 'Then' })
    expect(content().rows).toMatchObject([{ role: 'user' }, { id: 'u1/r/0', text: 'We need to' }])
    codex.end('u1', 'interrupted')
    expect(content().thought).toBeNull()
    expect(content().rows!.slice(2)).toMatchObject([
      { id: 'u1/r/1', role: 'thought', text: 'Then' },
      { role: 'stopped' },
    ])
  })

  it('keeps what was written and shows what ran as ended where a turn is stopped', async () => {
    const { codex, lines } = await showConversation(HELLO)
    codex.begin('u1')
    codex.starts('u1', runs('c', 'npm test'))
    codex.starts('u1', says('d', ''))
    codex.writes('u1', 'd', 'Half of')
    codex.end('u1', 'interrupted')
    expect(lines().slice(2)).toEqual(['Shell npm test (done)', 'prose: Half of', 'stopped'])
  })

  it('keeps what was written before another message that Codex reads in the middle of it', async () => {
    const { codex, lines } = await showConversation(HELLO)
    codex.begin('u1')
    codex.ends('u1', user('c', 'Look.'))
    codex.starts('u1', says('d', ''))
    codex.writes('u1', 'd', 'I lo')
    // It breaks that off, and tells no end of it.
    codex.ends('u1', user('e', 'Not there.'))
    codex.ends('u1', says('f', 'Fine.'))
    expect(lines().slice(2)).toEqual([
      'message: Look.',
      'prose: I lo',
      'message: Not there.',
      'prose: Fine.',
    ])
  })

  it('is told to be summed up until that is done, or stopped', async () => {
    const { codex, chats, content } = await showConversation(HELLO)
    const summary = { type: 'contextCompaction', id: 'c' }
    codex.begin('u1')
    codex.starts('u1', summary)
    expect([content().compacting, chats.list()[ID]!.compacting]).toEqual([true, true])
    codex.ends('u1', summary)
    expect(content()).toMatchObject({ compacting: false, turn: 'u1' })
    codex.starts('u1', { ...summary, id: 'd' })
    codex.end('u1', 'interrupted')
    expect(content()).toMatchObject({ compacting: false, turn: null })
  })

  it('says why a turn failed', async () => {
    const { codex, lines } = await showConversation(HELLO)
    codex.begin('u1')
    codex.end('u1', 'failed', { message: 'The model is overloaded.' })
    expect(lines().at(-1)).toBe('error: The model is overloaded.')
  })

  it('is empty until its first message', async () => {
    const { codex, chats, content, lines } = startSession()
    await after()
    chats.open(ID, 400)
    await after()
    expect(content()).toMatchObject({ rows: [], earlier: false })
    // The server has nothing to tell of it at first either.
    codex.does('active')
    await after(250)
    expect(lines()).toEqual([])
    codex.kept.get('t1')!.turns = [{ ...turn('u0', user('a', 'first')), status: 'inProgress' }]
    await after(100)
    expect(content().turn).toBe('u0')
    expect(lines()).toEqual(['message: first'])
  })

  it('goes on from what was read, with what happened meanwhile', async () => {
    const codex = new FakeCodex()
    const running = turn('u1', user('c', 'Go'), says('d', 'I st'), runs('e', 'make'))
    codex.has('t1', [HELLO, { ...running, status: 'inProgress', startedAt: 1_798_000_000 }], {
      status: { type: 'active', activeFlags: [] },
    })
    const { chats, content, lines } = startSession({ codex })
    await after()
    chats.open(ID, 400)
    codex.writes('u1', 'd', 'art.')
    // Until then it is not known since when it runs.
    expect(content()).toMatchObject({ status: 'busy', since: null, rows: null })
    await after(30)
    expect(content().answer?.text).toBe('I start.')
    expect(content().since).toBe(1_798_000_000_000)
    codex.ends('u1', says('d', 'I start.'))
    expect(lines().slice(2)).toEqual(['message: Go', 'prose: I start.', 'Shell make (running)'])
  })

  it('is read again where the user goes back in it', async () => {
    const { codex, lines } = await showConversation(HELLO, turn('u1', user('c', 'Not this')))
    codex.kept.get('t1')!.turns.pop()
    codex.tell('thread/reverted')
    await after()
    expect(lines()).toEqual(['message: hello', 'prose: Hi.'])
  })

  it('goes with the terminal to another one, but not with what Hoot itself reads', async () => {
    const { codex, lines, content } = await showConversation(HELLO)
    codex.has('t2', [turn('x', user('a', 'another'))])
    // Of one Hoot went on with a moment ago, the server tells the same.
    codex.tell('thread/goal/cleared')
    // The start of a subagent's, or of one Codex keeps for itself, is none of the user's.
    codex.tell('thread/started', { thread: { id: 't3', parentThreadId: 't1' } })
    codex.tell('thread/started', { thread: { id: 't4', ephemeral: true } })
    await after()
    expect(lines()).toHaveLength(2)
    codex.tell('thread/goal/cleared', {}, 't2')
    await after()
    expect(lines()).toEqual(['message: another'])
    expect(codex.asked('thread/unsubscribe')).toEqual([{ threadId: 't1' }])
    codex.has('t5')
    codex.tell('thread/started', { thread: codex.kept.get('t5')!.thread }, 't5')
    await after()
    expect(content().rows).toEqual([])
  })
})

const warning = (text: string, detail = '') => ({ level: 'warning', text, detail })
/** How a hook that ran ended, and what it said. */
const hook = (status: string, ...entries: [kind: string, text: string][]) => ({
  run: { status, entries: entries.map(([kind, text]) => ({ kind, text })) },
})

describe('what Codex warns of', () => {
  it('shows beside the conversation where it is about none, also in a window loaded again', async () => {
    const codex = new FakeCodex()
    codex.has('t1', [HELLO])
    // It is told as a client connects, before that knows of a conversation.
    codex.answers.set('thread/loaded/list', () => {
      const rules = { summary: 'Error parsing rules.', details: 'No such rule.\n--> bad.rules:1\n' }
      for (const params of [rules, rules]) codex.tell('configWarning', params, '')
      codex.tell(
        'deprecationNotice',
        { summary: 'Setting x is gone.\n  Use y:\n    y = true', details: null },
        '',
      )
      return { data: ['t1'] }
    })
    const { chats, content, told, lines } = startSession({ codex })
    await after()
    const began = [
      warning('Error parsing rules.', '\nNo such rule.\n--> bad.rules:1'),
      warning('Setting x is gone.', '\nUse y:\n  y = true'),
    ]
    expect(content()).toMatchObject({ began, now: [] })
    for (let times = 0; times < 2; times += 1) {
      told.splice(0)
      chats.open(ID, 400)
      await after()
      expect(content()).toMatchObject({ began, now: [] })
    }
    codex.tell('warning', { message: 'Codex has little room left.' }, '')
    expect(content().began.at(-1)).toEqual(warning('Codex has little room left.'))
    expect(lines()).toHaveLength(2)
  })

  it('has the MCP servers it could not start, which it is asked for one at a time', async () => {
    const codex = new FakeCodex()
    codex.has('t1', [HELLO])
    const states: Record<string, string> = {
      files: 'connected',
      notes: 'authenticationRequired',
      browser: 'failed',
    }
    codex.answers.set('config/read', () => ({ config: { mcp_servers: states } }))
    codex.answers.set('mcpServerStatus/list', ({ serverName }) => ({
      data: [{ name: serverName, runtimeStatus: states[String(serverName)] }],
    }))
    const { chats, content } = startSession({ codex })
    await after()
    // Asking takes time, for a chat the user may never look at.
    expect(codex.asked('mcpServerStatus/list')).toEqual([])
    chats.open(ID, 400)
    await after()
    expect(content().began).toEqual([warning('MCP startup incomplete (failed: browser, notes)')])
    codex.tell('mcpServer/startupStatus/updated', { name: 'notes', status: 'ready' })
    codex.tell('mcpServer/startupStatus/updated', { name: 'files', status: 'failed' })
    expect(content().began).toEqual([warning('MCP startup incomplete (failed: browser, files)')])

    // Asking starts a server that a later conversation has not needed yet.
    codex.calls.splice(0)
    states.browser = 'connected'
    states.files = 'failed'
    codex.has('t2', [turn('x', user('a', 'another'))])
    codex.tell('thread/goal/cleared', {}, 't2')
    await after()
    expect(codex.asked('mcpServerStatus/list').map(({ serverName }) => serverName)).toEqual([
      'browser',
      'files',
    ])
    expect(content().began).toEqual([warning('MCP startup incomplete (failed: files)')])
  })

  it('shows once in the conversation, after the message it is about', async () => {
    const { codex, lines } = await showConversation(HELLO)
    const unknown = { message: 'Nothing is known of this model.\nIt may do worse.' }
    codex.tell('warning', unknown)
    codex.tell('guardianWarning', { message: 'Automatic approval review approved (risk: low)' })
    codex.begin('u1')
    expect(lines()).toHaveLength(2)
    codex.ends('u1', user('c', 'Go'))
    codex.starts('u1', says('d', ''))
    codex.writes('u1', 'd', 'I st')
    codex.tell('warning', { message: 'The network is slow.' })
    codex.ends('u1', says('d', 'I start.'))
    codex.end('u1')
    const warned = [
      'message: Go',
      'warning: Nothing is known of this model.\nIt may do worse.',
      'warning: The network is slow.',
      'prose: I start.',
    ]
    expect(lines().slice(2)).toEqual(warned)
    // It says so in each turn, and of each conversation there is.
    codex.tell('warning', unknown)
    codex.begin('u2')
    codex.ends('u2', user('e', 'Go on'))
    codex.tell('warning', { message: 'Not for this one.' }, 't2')
    expect(lines().slice(2)).toEqual([...warned, 'message: Go on'])
  })

  it('has the hooks that failed, or kept something from happening', async () => {
    const { codex, lines } = await showConversation(HELLO)
    codex.begin('u1')
    codex.tell('hook/completed', { turnId: 'u1', ...hook('failed', ['error', 'exit code 1']) })
    codex.ends('u1', user('c', 'Go'))
    codex.tell('hook/completed', { turnId: 'u1', ...hook('completed', ['warning', 'All good.']) })
    const blocked = hook('blocked', ['context', 'For the agent.'], ['feedback', 'Not here.'])
    codex.tell('hook/completed', { turnId: 'u1', ...blocked })
    codex.end('u1')
    // One that ran beside the turn, and longer.
    codex.tell('hook/completed', { turnId: 'u1', ...hook('stopped') })
    expect(lines().slice(2)).toEqual([
      'message: Go',
      'error: Hook failed\nexit code 1',
      'error: Blocked by hook\nNot here.',
      'error: Hook stopped',
    ])
  })

  it('says what is wrong while a request is tried again', async () => {
    const { codex, content, lines } = await showConversation(HELLO)
    codex.begin('u1')
    codex.ends('u1', user('c', 'Go'))
    const error = { message: 'Reconnecting... 1/5', additionalDetails: '503 Service Unavailable' }
    codex.tell('error', { turnId: 'u1', willRetry: true, error })
    expect(content().now).toEqual([warning('Reconnecting... 1/5', '\n503 Service Unavailable')])
    codex.starts('u1', says('d', ''))
    expect(content().now).toEqual([])
    codex.tell('error', { turnId: 'u1', willRetry: true, error })
    codex.tell('error', { turnId: 'u1', willRetry: false, error: { message: 'No answer.' } })
    codex.end('u1', 'failed', { message: 'No answer.' })
    expect(content().now).toEqual([])
    expect(lines().slice(2)).toEqual(['message: Go', 'error: No answer.'])
  })
})

/** A session whose window shows its conversation, of which Codex has `item`, whatever it is asked for. */
async function showItem(item: Fields) {
  const codex = new FakeCodex()
  codex.answers.set('thread/items/read', () => ({ data: [{ turnId: 'u1', item }] }))
  const session = startSession({ codex })
  await after()
  session.chats.open(ID, 400)
  await after()
  return session
}

describe('a picture a tool gave back', () => {
  it('is what Codex has of it', async () => {
    const content = [
      { type: 'text', text: 'Here.' },
      { type: 'image', mimeType: 'image/png', data: 'AAEC' },
    ]
    const { codex, chats } = await showItem({ type: 'mcpToolCall', result: { content } })
    const picture = { type: 'image/png', bytes: Buffer.from([0, 1, 2]) }
    expect(await chats.picture(ID, 'u1/call/1', 0)).toEqual(picture)
    expect(codex.asked('thread/items/read')).toEqual([
      { threadId: 't1', turnId: 'u1', itemIds: ['call/1'] },
    ])
    expect(await chats.picture(ID, 'u1/call/1', 1)).toBeNull()
    expect(await chats.picture('another', 'u1/call/1', 0)).toBeNull()
    codex.answers.set('thread/items/read', () => new Error('thread not loaded'))
    expect(await chats.picture(ID, 'u1/call/1', 0)).toBeNull()
  })

  it('is in a file where Codex looked at one, as long as that is as it was', async () => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'hoot-codex-pictures-'))
    try {
      const file = path.join(folder, 'shot.png')
      await fs.writeFile(file, new Uint8Array([0, 1, 2]))
      const at = 1_798_000_000_000
      const looked = { type: 'imageView', path: file, completedAtMs: at }
      const { codex, chats } = await showItem(looked)
      const shows = async (changedAt: number) => {
        await fs.utimes(file, changedAt / 1000, changedAt / 1000)
        return (await chats.picture(ID, 'u1/call', 0)) !== null
      }
      expect(await shows(at - 1_000)).toBe(true)
      expect(await chats.picture(ID, 'u1/call', 0)).toEqual({
        type: 'image/png',
        bytes: Buffer.from([0, 1, 2]),
      })
      expect(await shows(at + 1_000)).toBe(false)
      const gone = { ...looked, path: path.join(folder, 'gone.png') }
      codex.answers.set('thread/items/read', () => ({ data: [{ turnId: 'u1', item: gone }] }))
      expect(await chats.picture(ID, 'u1/call', 0)).toBeNull()
    } finally {
      await removeTestFolder(folder)
    }
  })
})

describe('a message', () => {
  it('waits until Codex read it, by the id it was sent with', async () => {
    const { codex, chats, content, lines } = await showConversation(HELLO)
    const sent = chats.send(ID, 'Go on.')
    await after(150)
    expect(await sent).toBe('sent')
    const [{ clientUserMessageId: id, ...first }] = codex.asked('turn/start') as [Fields]
    expect(first).toEqual({
      threadId: 't1',
      input: [{ type: 'text', text: 'Go on.', text_elements: [] }],
    })
    // It started a turn at once.
    expect(content().queued).toEqual([])
    codex.begin('u1')
    codex.ends('u1', user('c', 'Go on.', String(id)))
    expect(lines().at(-1)).toBe('message: Go on.')

    // During a turn, Codex reads it when it can.
    void chats.send(ID, 'And this.')
    await after(149)
    expect(content().queued).toEqual([])
    await after(1)
    expect(content().queued).toEqual(['And this.'])
    const [, second] = codex.asked('turn/start')
    codex.ends('u1', user('d', 'And this.', String(second!.clientUserMessageId)))
    expect(content().queued).toEqual([])
  })

  it('holds a queued send during a turn, and Send now calls turn/start', async () => {
    const { codex, chats, content } = await showConversation(HELLO)
    void chats.send(ID, 'Go on.')
    await after(150)
    codex.begin('u1')
    expect(await chats.send(ID, 'And this.', 'queue')).toBe('sent')
    expect(codex.asked('turn/start')).toHaveLength(1)
    expect(content().queued).toEqual(['And this.'])
    void chats.steer(ID, 'And this.')
    await after(150)
    expect(codex.asked('turn/start')).toHaveLength(2)
  })

  it('leaves a queued message where Codex cannot steer this turn', async () => {
    const { codex, chats, content } = await showConversation(HELLO)
    void chats.send(ID, 'Go on.')
    await after(150)
    codex.begin('u1')
    expect(await chats.send(ID, 'And this.', 'queue')).toBe('sent')
    codex.answers.set('turn/start', () => new Error('cannot steer a compact turn'))
    expect(await chats.steer(ID, 'And this.')).toBe('queued')
    expect(content().queued).toEqual(['And this.'])
  })

  it('has the pictures it names, also without a word', async () => {
    const { codex, chats } = await showConversation(HELLO)
    void chats.send(ID, withPictures('What is it?', ['/me/a shot.png']))
    void chats.send(ID, withPictures('', ['/me/b.png']))
    await after(150)
    expect(codex.asked('turn/start').map(({ input }) => input)).toEqual([
      [
        { type: 'text', text: 'What is it?', text_elements: [] },
        { type: 'localImage', path: '/me/a shot.png' },
      ],
      [{ type: 'localImage', path: '/me/b.png' }],
    ])
  })

  it('is kept while Codex takes none, and then sent once, one after the other', async () => {
    const { codex, chats, content } = await showConversation(HELLO)
    codex.begin('u1')
    codex.answers.set('turn/start', () => new Error('cannot steer a compact turn'))
    expect(await chats.send(ID, 'one')).toBe('sent')
    expect(await chats.send(ID, 'two')).toBe('sent')
    expect(content().queued).toEqual(['one', 'two'])
    codex.answers.delete('turn/start')
    codex.calls.length = 0
    codex.end('u1')
    // The first one's turn can be over before the second is sent.
    await after(50)
    codex.begin('u2')
    codex.end('u2')
    await after(1_000)
    const texts = codex
      .asked('turn/start')
      .map(({ input }) => fieldsOf((input as Fields[])[0]).text)
    expect(texts).toEqual(['one', 'two'])
    expect(content().queued).toEqual([])
  })

  it('can be taken back only while it is kept', async () => {
    const { codex, chats, content } = await showConversation(HELLO)
    codex.begin('u1')
    void chats.send(ID, 'read soon')
    await after(150)
    codex.answers.set('turn/start', () => new Error('cannot steer a compact turn'))
    for (const text of ['one', 'two', 'one']) expect(await chats.send(ID, text)).toBe('sent')
    expect(content()).toMatchObject({ queued: ['read soon', 'one', 'two', 'one'], retractable: 3 })
    expect(await chats.retract(ID, 'read soon')).toEqual({ isBack: false, rest: '' })
    expect(await chats.retract(ID, 'one')).toEqual({ isBack: true, rest: '' })
    expect(content()).toMatchObject({ queued: ['read soon', 'one', 'two'], retractable: 2 })
    expect(await chats.retract('another', 'one')).toEqual({ isBack: false, rest: '' })
  })

  it('is refused where Codex does not take it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { codex, chats, content } = await showConversation(HELLO)
    codex.answers.set('turn/start', () => new Error('no such thread'))
    expect(await chats.send(ID, 'Go on.')).toBe('refused')
    expect(content().queued).toEqual([])
    expect(error).toHaveBeenCalledOnce()
    expect(await chats.send('another', 'Go on.')).toBe('refused')
  })

  it("runs Codex's own command or a skill, where it starts with one, and leaves others to the terminal", async () => {
    const { codex, chats } = await showConversation(HELLO)
    codex.answers.set('skills/list', () => ({
      data: [
        {
          skills: [
            { name: 'greet', path: '/skills/greet/SKILL.md', description: 'Greets', enabled: true },
            { name: 'off', path: '/skills/off/SKILL.md', description: 'Off', enabled: false },
          ],
        },
      ],
    }))
    expect((await chats.commands(ID)).map(({ name }) => name)).toEqual([
      'compact',
      'review',
      'greet',
    ])
    expect(codex.asked('skills/list')).toEqual([{ cwds: [FOLDER] }])

    expect(await chats.send(ID, '/compact')).toBe('sent')
    expect(codex.asked('thread/compact/start')).toEqual([{ threadId: 't1' }])
    expect(await chats.send(ID, '/review')).toBe('sent')
    expect(await chats.send(ID, '/review only the tests')).toBe('sent')
    expect(codex.asked('review/start').map(({ target }) => target)).toEqual([
      { type: 'uncommittedChanges' },
      { type: 'custom', instructions: 'only the tests' },
    ])
    void chats.send(ID, '/greet the world')
    void chats.send(ID, '/etc/hosts is a file')
    await after(150)
    expect(codex.asked('turn/start').map(({ input }) => input)).toEqual([
      [
        { type: 'text', text: '$greet the world', text_elements: [] },
        { type: 'skill', name: 'greet', path: '/skills/greet/SKILL.md' },
      ],
      [{ type: 'text', text: '/etc/hosts is a file', text_elements: [] }],
    ])
    for (const command of ['/model', '/status', '/off']) {
      expect(await chats.send(ID, command)).toBe('refused')
    }
  })

  it('stays in the chat as the terminal shows again, but for a command only that takes', async () => {
    const { chats, typed, terminal } = await showConversation(HELLO)
    terminal.state = 'idle'
    expect(await chats.draft()).toBeNull()
    for (const draft of ['', 'half a thought', '/compact', '/etc/hosts is a file']) {
      expect(await chats.setDraft(ID, draft)).toBe(false)
    }
    expect(typed).toEqual([])
    expect(await chats.setDraft(ID, '/rename a\n\x1b[201~b')).toBe(true)
    expect(typed).toEqual(['\x1b[200~/rename a\r\u241b[201~b\x1b[201~'])
    // A menu that is open there would take it for an answer.
    terminal.state = 'blocked'
    expect(await chats.setDraft(ID, '/model')).toBe(false)
    expect(typed).toHaveLength(1)
  })
})

it('stops the turn that runs, and nothing where none does', async () => {
  const { codex, chats } = await showConversation(HELLO)
  await chats.stop(ID)
  expect(codex.asked('turn/interrupt')).toEqual([])
  codex.begin('u1')
  await chats.stop(ID)
  expect(codex.asked('turn/interrupt')).toEqual([{ threadId: 't1', turnId: 'u1' }])
})

const APPROVE = 'item/commandExecution/requestApproval'
const command = (itemId: string) => ({ itemId, command: 'npm publish', cwd: FOLDER })

/** A session that says three things to a Codex that can go back in the conversation, which the window shows. */
async function talked() {
  const codex = new FakeCodex()
  const turns = [HELLO, turn('u1', user('c', 'Go on.')), turn('u2', user('d', 'And this.'))]
  codex.has('t1', turns, { historyMode: 'paginated' })
  const session = startSession({ codex })
  await after()
  session.chats.open(ID, 400)
  await after()
  codex.calls.length = 0
  return { ...session, methods: () => codex.calls.map(([method]) => method) }
}

describe('going back', () => {
  it('leaves what came before a message, which the terminal reads again too', async () => {
    const { codex, chats, lines, methods } = await talked()
    expect(await chats.rewind(ID, 'u1/c')).toBe(true)
    expect(codex.asked('thread/revert')).toEqual([{ threadId: 't1', beforeTurnId: 'u1' }])
    expect(lines()).toEqual(['message: hello', 'prose: Hi.'])
    // It is read once, when all of that is done.
    expect(methods()).toEqual([
      'thread/revert',
      'thread/loaded/list',
      'thread/read',
      'thread/archive',
      'thread/unarchive',
      'thread/resume',
    ])
  })

  it('leaves the terminal alone while a subagent works, which that would end', async () => {
    const { codex, chats, lines } = await talked()
    codex.has('a1', [], { parentThreadId: 't1', status: { type: 'active', activeFlags: [] } })
    expect(await chats.rewind(ID, 'u1/c')).toBe(true)
    expect(codex.asked('thread/archive')).toEqual([])
    expect(lines()).toHaveLength(2)
  })

  it('never leaves the conversation in the archive', async () => {
    const { codex, chats } = await talked()
    let refuses = 2
    codex.answers.set('thread/unarchive', () => (refuses-- > 0 ? new Error('not yet') : {}))
    const went = chats.rewind(ID, 'u1/c')
    await after(200)
    expect(await went).toBe(true)
    expect(codex.asked('thread/unarchive')).toHaveLength(3)
  })

  it('needs no window that shows the conversation', async () => {
    const { codex, chats, methods } = await talked()
    chats.close(ID)
    expect(await chats.rewind(ID, 'u1/c')).toBe(true)
    expect(codex.kept.get('t1')!.turns).toHaveLength(1)
    expect(methods().filter((method) => /resume|unsubscribe/.test(method))).toEqual([
      'thread/unsubscribe',
      'thread/unsubscribe',
    ])
  })

  it('is said not to be done where Codex does not do it', async () => {
    const { codex, chats, lines } = await talked()
    codex.answers.set('thread/revert', () => new Error('no'))
    expect(await chats.rewind(ID, 'u1/c')).toBe(false)
    expect([lines().length, codex.asked('thread/archive')]).toEqual([4, []])
    chats.forget(ID)
    expect(await chats.rewind(ID, 'u1/c')).toBe(false)
  })

  it('is to before a message that a turn began with, not one that came to it later', async () => {
    const { codex, content } = await talked()
    codex.begin('u3')
    codex.ends('u3', user('e', 'Look.'))
    codex.ends('u3', user('f', 'Not there.'))
    codex.ends('u3', says('g', 'Fine.'))
    const rows = content().rows!.slice(-3)
    expect(rows.map(({ text, rewinds }) => [text, rewinds === true])).toEqual([
      ['Look.', true],
      ['Not there.', false],
      ['Fine.', false],
    ])
  })
})

describe('what Codex asks', () => {
  it('is asked in the chat too, until it is answered there or in the terminal', async () => {
    const { codex, chats, content, typed } = await showConversation(HELLO)
    codex.begin('u1')
    codex.asks(0, APPROVE, command('c'))
    codex.asks(1, APPROVE, command('d'))
    expect(content()).toMatchObject({
      status: 'waiting',
      asks: [
        { agent: null, tool: 'commandExecution', input: { script: 'npm publish' } },
        { agent: null },
      ],
    })
    expect(chats.list()[ID]).toMatchObject({ status: 'waiting', asks: content().asks })
    chats.answer(ID, content().asks[0]!.id, { allow: true })
    expect(codex.replies).toEqual([[0, { decision: 'accept' }]])
    expect(content().asks).toHaveLength(1)
    codex.tell('serverRequest/resolved', { requestId: 1 })
    expect(content()).toMatchObject({ status: 'busy', asks: [] })
    await after(1_000)
    // The terminal takes back itself what its own conversation asked.
    expect(typed).toEqual([])
  })

  it('is asked of the window again as that shows the conversation anew', async () => {
    const { codex, chats, content } = await showConversation(HELLO)
    codex.begin('u1')
    codex.kept.get('t1')!.turns.push({ ...turn('u1', user('c', 'Go')), status: 'inProgress' })
    codex.asks(0, APPROVE, command('c'))
    const { id } = content().asks[0]!
    // The server asks again what it waits for as Hoot reads more.
    chats.open(ID, 800)
    codex.asks(0, APPROVE, command('c'))
    await after()
    expect(content().asks.map((ask) => ask.id)).toEqual([id])
    chats.close(ID)
    expect(content().asks).toEqual([])
  })

  it('stops the turn where the user puts questions away, which have no such answer', async () => {
    const { codex, chats, content } = await showConversation(HELLO)
    codex.begin('u1')
    const questions = [{ id: 'q', header: 'Color', question: 'Which?', options: [] }]
    codex.asks(0, 'item/tool/requestUserInput', { itemId: 'c', questions })
    chats.answer(ID, content().asks[0]!.id, { allow: false })
    expect(codex.replies).toEqual([])
    expect(codex.asked('turn/interrupt')).toEqual([{ threadId: 't1', turnId: 'u1' }])
  })

  it('is told no where the user writes something else, which goes to it once that ended its turn', async () => {
    const questions = [{ id: 'q', header: 'Color', question: 'Which?', options: [] }]
    const asked = [
      { method: APPROVE, params: command('c'), replies: [[0, { decision: 'cancel' }]] },
      // To which there is no such answer, so that its turn is stopped.
      {
        method: 'item/tool/requestUserInput',
        params: { itemId: 'c', questions },
        replies: [],
      },
    ]
    for (const { method, params, replies } of asked) {
      const { codex, chats, content } = await showConversation(HELLO)
      codex.begin('u1')
      codex.asks(0, method, params)
      const sent = chats.send(ID, 'Only build it')
      expect(content().asks).toEqual([])
      expect(codex.replies).toEqual(replies)
      expect(codex.asked('turn/interrupt')).toHaveLength(replies.length === 0 ? 1 : 0)
      await after(500)
      expect(codex.asked('turn/start')).toEqual([])
      codex.end('u1', 'interrupted')
      await after(200)
      expect(await sent).toBe('sent')
      expect(codex.asked('turn/start')).toMatchObject([{ input: [{ text: 'Only build it' }] }])
    }
  })

  it('is asked for a subagent also after the user writes something', async () => {
    const { codex, chats, content } = await showConversation(HELLO)
    codex.has('a1', [], { parentThreadId: 't1', source: { subAgent: {} } })
    codex.begin('u1')
    codex.ends('u1', { ...activity('started', 'a1'), agentPath: '/root/helper' })
    codex.asks(0, APPROVE, command('c'), 'a1')
    expect(content().asks).toMatchObject([{ agent: 'helper' }])
    void chats.send(ID, 'And the docs')
    await after(100)
    expect(content().asks).toHaveLength(1)
    expect(codex.replies).toEqual([])
  })

  it('waits without a card where only the terminal can answer', async () => {
    const { codex, content } = await showConversation(HELLO)
    codex.begin('u1')
    codex.asks(0, 'item/permissions/requestApproval', { itemId: 'c' })
    expect(content()).toMatchObject({ status: 'waiting', asks: [] })
    // Not one that is for another client to do.
    codex.tell('serverRequest/resolved', { requestId: 0 })
    codex.asks(1, 'item/tool/call', { itemId: 'c' })
    expect(content().status).toBe('busy')
  })

  it("shows the changes, also a subagent's, by its name, and closes its menu in the terminal", async () => {
    const { codex, chats, content, typed, terminal } = await showConversation(HELLO)
    codex.begin('u1')
    codex.ends('u1', { ...activity('started', 'a1'), agentPath: '/root/helper' })
    const changes = [{ path: '/work/a.ts', kind: { type: 'add' }, diff: 'one\n' }]
    const change = { type: 'fileChange', id: 'd', status: 'inProgress', changes }
    codex.starts('x1', change, 'a1')
    codex.asks(0, 'item/fileChange/requestApproval', { itemId: 'd', turnId: 'x1' }, 'a1')
    expect(content().asks).toMatchObject([
      { agent: 'helper', tool: 'fileChange', input: { changes: [{ path: '/work/a.ts' }] } },
    ])
    chats.answer(ID, content().asks[0]!.id, { allow: true, always: true })
    expect(codex.replies).toEqual([[0, { decision: 'acceptForSession' }]])
    await after(300)
    expect(typed).toEqual(['\x1b'])
    // Nothing is typed where the terminal shows no menu.
    terminal.state = 'working'
    codex.asks(1, APPROVE, command('e'), 'a1')
    chats.answer(ID, content().asks[0]!.id, { allow: false })
    await after(300)
    expect(typed).toHaveLength(1)
  })

  it('is told of the subagents that run, too, as the window shows the conversation', async () => {
    const { codex, chats } = await showConversation({
      ...turn(
        'u0',
        user('a', 'With help'),
        activity('started', 'one'),
        activity('started', 'two'),
        activity('completed', 'one'),
      ),
      status: 'inProgress',
    })
    const resumed = codex.asked('thread/resume').map(({ threadId }) => threadId)
    expect(resumed).toEqual(['t1', 'two'])
    chats.close(ID)
    const left = codex.asked('thread/unsubscribe').map(({ threadId }) => threadId)
    expect(left).toEqual(['t1', 'one', 'two'])
  })

  /** The questions Codex goes on without an answer to, in a message. */
  const LATER = says('q', '', { questions: [{ title: 'Which color?', options: ['Red'] }] })

  it('can be questions Codex goes on without an answer to, which a message answers', async () => {
    const { codex, chats, content } = await showConversation(HELLO)
    codex.begin('u1')
    codex.ends('u1', LATER)
    codex.end('u1')
    expect(content()).toMatchObject({ status: 'idle', asks: [{ tool: 'questions' }] })
    const { id } = content().asks[0]!
    // It is the same card as more of the conversation is read.
    codex.kept.get('t1')!.turns.push(turn('u1', user('c', 'Ask me'), LATER))
    chats.open(ID, 800)
    await after()
    expect(content().asks.map((ask) => ask.id)).toEqual([id])
    chats.answer(ID, id, { allow: true, answers: { 'Which color?': 'Blue' } })
    await after(150)
    const [{ input }] = codex.asked('turn/start') as [{ input: Fields[] }]
    expect(input[0]!.text).toContain('"answer":"Blue"')
    // Nor is it asked again.
    chats.open(ID, 1_200)
    await after()
    expect(content().asks).toEqual([])
  })

  it('asks them no more once the user wrote anything after them', async () => {
    const { codex, content } = await showConversation(
      turn('u0', user('a', 'Ask me'), LATER, user('b', 'Never mind')),
    )
    expect(content().asks).toEqual([])
    codex.begin('u1')
    codex.ends('u1', { ...LATER, id: 'r' })
    expect(content().asks).toHaveLength(1)
    codex.ends('u1', user('c', 'Never mind'))
    expect(content().asks).toEqual([])
  })
})

describe('a plan', () => {
  const PLAN = { type: 'plan', id: 'p', text: '# Tidy up' }

  /** A session whose turn made a plan, which the terminal asks about, too. */
  async function planned() {
    const session = await showConversation(HELLO)
    const { codex } = session
    codex.kept.get('t1')!.thread = { ...codex.kept.get('t1')!.thread, model: 'gpt-6' }
    codex.answers.set('config/read', () => ({ config: { model_reasoning_effort: 'high' } }))
    codex.begin('u1')
    codex.starts('u1', { ...PLAN, text: '' })
    codex.ends('u1', PLAN)
    expect(session.content().asks).toEqual([])
    codex.end('u1')
    expect(session.content().asks).toMatchObject([{ tool: 'plan' }])
    return session
  }

  it('is gone on with as the terminal does it, whose menu is closed', async () => {
    const { codex, chats, content, typed } = await planned()
    chats.answer(ID, content().asks[0]!.id, { allow: true })
    expect(content().asks).toEqual([])
    await after(120)
    expect(typed).toEqual(['\x1b'])
    expect(codex.asked('turn/start')).toEqual([
      {
        threadId: 't1',
        input: [{ type: 'text', text: 'Implement the plan.', text_elements: [] }],
        collaborationMode: {
          mode: 'default',
          settings: { model: 'gpt-6', reasoning_effort: 'high', developer_instructions: null },
        },
      },
    ])
  })

  it('is the same from its first word on, as a call that has it', async () => {
    const { codex, content } = await showConversation(HELLO)
    codex.begin('u1')
    codex.starts('u1', { ...PLAN, text: '' })
    expect(content().calls).toEqual([])
    codex.tell('item/plan/delta', { turnId: 'u1', itemId: 'p', delta: '# Ti' })
    await after(50)
    const call = { id: 'u1/p', name: 'plan', input: { plan: '# Ti' } }
    expect([content().answer, content().calls]).toEqual([null, [call]])
    codex.ends('u1', PLAN)
    expect(content().calls).toEqual([])
    expect(content().rows!.at(-1)!.uses).toEqual([{ ...call, input: { plan: PLAN.text } }])
  })

  it('is put away, with the menu of the terminal, as the user writes what to change in it', async () => {
    const { codex, chats, content, typed } = await planned()
    void chats.send(ID, 'Smaller steps')
    expect(content().asks).toEqual([])
    await after(120)
    expect(typed).toEqual(['\x1b'])
    expect(codex.asked('turn/start')).toMatchObject([{ input: [{ text: 'Smaller steps' }] }])
  })

  it('is left where the user keeps planning, or answers in the terminal', async () => {
    const kept = await planned()
    kept.chats.answer(ID, kept.content().asks[0]!.id, { allow: false })
    await after(1_000)
    expect([kept.typed, kept.codex.asked('turn/start')]).toEqual([['\x1b'], []])

    const answered = await planned()
    answered.codex.begin('u2')
    expect(answered.content().asks).toEqual([])
    expect(answered.typed).toEqual([])
  })

  it('is asked about in a conversation opened later, only where Codex still plans', async () => {
    for (const mode of ['plan', 'default']) {
      const codex = new FakeCodex()
      codex.has('t1', [turn('u0', user('a', 'Plan it'), PLAN)]).mode = mode
      const { chats, content } = startSession({ codex })
      await after()
      chats.open(ID, 400)
      await after()
      expect(content().asks).toHaveLength(mode === 'plan' ? 1 : 0)
    }
  })
})

describe('a review', () => {
  const ENTERED = { type: 'enteredReviewMode', id: 'r1', review: 'current changes' }
  const PROMPT = user('r2', 'Review the current code changes.')
  const EXITED = { type: 'exitedReviewMode', id: 'r3', review: 'All is well.' }
  const SHOWN = [
    'note: Code review started: current changes',
    'Shell git diff (done)',
    'prose: All is well.',
  ]

  /** What the server tells of one: all but how it begins as of the reviewer's turn, `v1`. */
  function finish(codex: FakeCodex) {
    codex.starts('v1', says('r4', ''))
    codex.writes('v1', 'r4', '{"findings": []}')
    codex.ends('v1', EXITED)
    codex.starts('v1', says('r5', ''))
    codex.ends('v1', says('r5', 'All is well.'))
    codex.end('v1')
  }

  it('shows what is looked at and what came of it, not what the reviewer is told and writes', async () => {
    const { codex, chats, content, lines } = await showConversation(HELLO)
    codex.does('active')
    codex.ends('v1', ENTERED)
    codex.tell('turn/started', { turn: { id: 'u1' } })
    codex.ends('v1', PROMPT)
    codex.starts('v1', runs('r6', 'git diff'))
    // The conversation has the reviewer's turn under its own id while that runs.
    const kept = codex.kept.get('t1')!
    kept.turns.push({ ...turn('u1', PROMPT, runs('r6', 'git diff')), status: 'inProgress' })
    chats.open(ID, 800)
    await after()
    expect(content().turn).toBe('u1')
    expect(lines().slice(2)).toEqual([SHOWN[0], 'Shell git diff (running)'])
    codex.ends('v1', runs('r6', 'git diff', { status: 'completed' }))
    finish(codex)
    expect(content()).toMatchObject({ turn: null, answer: null })
    expect(lines().slice(2)).toEqual(SHOWN)

    // Kept, it is two turns, of which the first never ends.
    kept.turns.splice(1, 1, { ...turn('u1', PROMPT), status: 'interrupted' })
    kept.turns.push(turn('v1', ENTERED, EXITED, says('r5', 'All is well.')))
    chats.open(ID, 1_200)
    await after()
    expect(lines().slice(2)).toEqual([SHOWN[0], SHOWN[2]])
  })

  it('is told from any other turn where Hoot comes to it in the middle', async () => {
    const reading = { ...turn('u1', PROMPT, says('r4', '{"fin')), status: 'inProgress' }
    const { codex, content, lines } = await showConversation(HELLO, reading)
    expect(content().answer?.text).toBe('{"fin')
    codex.writes('v1', 'r4', 'dings"')
    await after(30)
    expect(content().answer).toBeNull()
    finish(codex)
    expect(lines().slice(2)).toEqual([
      'message: Review the current code changes.',
      'prose: All is well.',
    ])
  })
})

describe('a session that skips permissions', () => {
  const FREE = { approvalPolicy: 'never', sandboxPolicy: { type: 'dangerFullAccess' } }

  it('has the conversation it goes on with skip them, and those begun in it', async () => {
    const codex = new FakeCodex()
    const kept = codex.has('t1', [HELLO])
    startSession({ codex, skips: true })
    await after()
    expect(codex.asked('thread/settings/update')).toEqual([{ threadId: 't1', ...FREE }])
    kept.policy = { approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } }
    codex.has('t2')
    codex.tell('thread/started', { thread: codex.kept.get('t2')!.thread }, 't2')
    await after()
    expect(codex.asked('thread/settings/update').at(-1)).toEqual({ threadId: 't2', ...FREE })
  })

  it('leaves it to the user once they picked otherwise', async () => {
    const codex = new FakeCodex()
    codex.has('t1', [HELLO])
    startSession({ codex, skips: true })
    await after()
    // The conversation asks again by now, as its settings say.
    codex.has('t2')
    codex.tell('thread/started', { thread: codex.kept.get('t2')!.thread }, 't2')
    await after()
    expect(codex.asked('thread/settings/update')).toHaveLength(1)
  })

  it('is left as it is where Hoot finds it running', async () => {
    const codex = new FakeCodex()
    codex.has('t1', [HELLO])
    startSession({ codex, skips: true, found: true })
    await after()
    expect(codex.asked('thread/settings/update')).toEqual([])
  })
})

describe('settings, context, compact and usage', () => {
  it('tracks settings and context updates, changes settings, compacts, and reads rate limits', async () => {
    const codex = new FakeCodex()
    codex.has('t1', [HELLO])
    codex.answers.set('config/read', () => ({
      config: { model: 'gpt-5.4', model_reasoning_effort: 'medium' },
    }))
    codex.answers.set('account/rateLimits/read', () => ({
      rateLimits: {
        primary: { usedPercent: 32, windowDurationMins: 300, resetsAt: 1_700_000_000 },
        secondary: { usedPercent: 18, windowDurationMins: 10_080, resetsAt: 1_700_500_000 },
      },
    }))
    const { chats, content } = startSession({ codex })
    await after()
    expect(content().settings).toMatchObject({
      model: { provider: null, id: 'gpt-5.4' },
      effort: 'medium',
      mode: 'acceptEdits',
    })

    codex.tell('thread/tokenUsage/updated', {
      tokenUsage: { last: { totalTokens: 60_000 }, modelContextWindow: 200_000 },
    })
    expect(content().context).toEqual({ percent: 30, tokens: 60_000, window: 200_000 })

    expect(
      await chats.change(ID, { model: 'gpt-5.4-mini', providerId: 'chatgpt-subscription' }),
    ).toBe(true)
    expect(await chats.change(ID, { effort: 'high' })).toBe(true)
    expect(await chats.change(ID, { mode: 'plan' })).toBe(true)
    expect(codex.asked('thread/settings/update')).toEqual([
      { threadId: 't1', model: 'gpt-5.4-mini' },
      { threadId: 't1', effort: 'high' },
      {
        threadId: 't1',
        collaborationMode: {
          mode: 'plan',
          settings: {
            model: 'gpt-5.4-mini',
            reasoning_effort: 'high',
            developer_instructions: null,
          },
        },
      },
    ])
    expect(content().settings).toMatchObject({
      model: { provider: null, id: 'gpt-5.4-mini' },
      effort: 'high',
      mode: 'plan',
    })

    codex.tell('thread/settings/updated', {
      threadSettings: {
        model: 'gpt-5.4',
        effort: 'low',
        collaborationMode: { mode: 'default' },
        approvalPolicy: 'never',
        sandboxPolicy: { type: 'dangerFullAccess' },
      },
    })
    expect(content().settings).toMatchObject({
      model: { provider: null, id: 'gpt-5.4' },
      effort: 'low',
      mode: 'bypassPermissions',
    })

    expect(await chats.compact(ID)).toBe(true)
    expect(codex.asked('thread/compact/start')).toEqual([{ threadId: 't1' }])

    expect(await chats.usage(ID)).toEqual({
      parts: [],
      limits: [
        { minutes: 300, percent: 32, resets: 1_700_000_000_000 },
        { minutes: 10_080, percent: 18, resets: 1_700_500_000_000 },
      ],
      cost: null,
    })
  })
})
