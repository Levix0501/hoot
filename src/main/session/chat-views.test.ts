// The chat view of a session from end to end: the plugin Hoot gives Claude
// Code (resources/claude-code-chat-plugin) and Hoot's side of it, with
// stand-ins for Claude Code and the window.
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  inBatches,
  picturesIn,
  rowOf,
  writtenInput,
  type register as Register,
  type Row,
} from '../../../resources/claude-code-chat-plugin/hooks/chat-view'
import {
  EMPTY_CHAT_VIEW,
  withChatViewEvent,
  type ChatViewContent,
  type ChatViewEvent,
  type ChatViewRow,
} from '../../shared/chat-view'
import { claudeDecision, claudeWords } from '../../shared/claude-conversation'
import { writtenInput as writtenInputInHoot } from '../../shared/conversation-parts'
import { CHAT_BRIDGE_HEADER, HOOT_ENV } from '../../shared/hoot-cli'
import { removeTestFolder, thoughtSignature } from '../test-support'
import {
  ChatViews,
  chatViewAskRequest,
  chatViewNextRequest,
  chatViewReport,
  type ChatViewNextAnswer,
} from './chat-views'

const SESSION = 'session-1'
/** What the plugin asks for first. */
const connecting = { tool: 'claude', connection: null, view: null } as const

/** Claude Code's own input box, as its plugins reach it, and what its terminal is typed. */
interface Terminal {
  /** Takes what is typed into the terminal. */
  type(data: string): void
}

/** Hoot as it runs: its chat views, with the window they tell. */
function startHoot(
  terminal: () => Terminal | null = () => null,
  transcript: string | null = null,
  extra: Partial<ConstructorParameters<typeof ChatViews>[0]> = {},
) {
  let content: ChatViewContent = EMPTY_CHAT_VIEW
  const told: ChatViewEvent[] = []
  const frames: ChatViewContent[] = []
  const typed: string[] = []
  const views = new ChatViews({
    write: (_id, data) => terminal()?.type(data),
    typed: (_id, text) => typed.push(text),
    tell: (_id, events) => {
      content = events.reduce(withChatViewEvent, content)
      told.push(...events)
      frames.push(content)
    },
    transcriptOf: () => transcript,
    ...extra,
  })
  const quit = new AbortController()
  hoots.push(() => views.forget(SESSION))
  return {
    views,
    told,
    /** The chat after each time the window was told something, which is what it draws. */
    frames,
    typed,
    content: () => content,
    texts: () => (content.rows ?? []).map(({ role, text }) => `${role}: ${text}`),
    available: () => SESSION in views.list(),
    /** Answers a request of the plugin's, as the server for hoot does, until it quits. */
    async answer(path: string, body: unknown): Promise<unknown> {
      const gone = new Promise<never>((_resolve, reject) => {
        const fail = () => reject(new Error('connect ENOENT'))
        if (quit.signal.aborted) fail()
        else quit.signal.addEventListener('abort', fail, { once: true })
      })
      const answer = async () => {
        if (path === 'next')
          return views.next(SESSION, chatViewNextRequest.parse(body), quit.signal)
        if (!(await views.report(SESSION, chatViewReport.parse(body)))) throw new Error('409')
        return {}
      }
      return Promise.race([answer(), gone])
    },
    quit: () => quit.abort(),
  }
}

type Hoot = ReturnType<typeof startHoot>

/** Between two pieces of what the model thinks and calls: longer than the plugin waits, so that each is told by itself. */
const PIECE_MS = 80
/** How long a thought goes on for: longer than a note to the user may take, so that it is told by then. */
const THOUGHT_MS = 300

/** What ends the plugins of a test's sessions. */
const hoots: Array<() => void | Promise<void>> = []

afterEach(async () => {
  vi.useRealTimers()
  for (const end of hoots.splice(0)) await end()
})

interface Listed {
  uuid: string
  role: 'user' | 'assistant'
  text: string
  toolUses?: object[]
  toolResults?: object[]
}

/** A Claude Code session with the plugin freshly loaded, in the Hoot `hoot` gives. */
async function startClaudeCode(
  hoot: () => Hoot,
  env: Record<string, string> = { HOOT_SOCKET: '/hoot.sock', HOOT_SESSION_ID: SESSION },
) {
  vi.resetModules()
  const { register } = await import('../../../resources/claude-code-chat-plugin/hooks/chat-view')
  const hooks = new Map<string, (...args: unknown[]) => unknown>()
  register(((event: string, ...rest: unknown[]) => {
    // Some are for one value alone, which comes before the hook.
    hooks.set(event, rest.at(-1) as (...args: unknown[]) => unknown)
  }) as Parameters<typeof Register>[0])

  let rows: Listed[] = []
  let appended = 0
  let requests = 0
  let lost = 0
  let reply: { ok: boolean; text: string } | null = null
  const box = { text: '', cursor: 0, aside: '', takesText: true, sendsOnEnter: true }
  /** What waits for the turn that runs to read it, the first first, and what was sent before. */
  const waiting: string[] = []
  const history: string[] = []
  const conversation = {
    id: 'conversation-1',
    lists: true,
    /** Whether a hook of another plugin's keeps it as it is. */
    keeps: false,
    /** What happens just as it is to go back. */
    meanwhile: null as (() => Promise<void>) | null,
  }
  /** What the session is at. */
  let status = 'idle'
  /** The turn of the session's own agent that runs. */
  let turn: string | null = null
  /** The permission mode the session is in, and which modes Shift+Tab cycles through. */
  let mode = 'plan'
  let model = 'claude-opus-5-5'
  const cycle = ['default', 'acceptEdits', 'plan', 'auto']
  const commandsRun: Array<{ command: string; args?: string }> = []
  let compacted = 0
  let usageResponse: unknown = { startedAt: 0, context: {}, rateLimits: [] }
  const aborted: string[] = []
  /** Every request the plugin made of Hoot, with what it carried. */
  const fetches: Array<{
    url: string
    headers: Record<string, string>
    socketPath?: string
  }> = []
  const $ = {
    env: { get: async (name: string) => env[name] },
    fs: { read: async (path: string) => fs.promises.readFile(path, 'utf8') },
    clock: { sleep: (ms: number) => sleep(ms) },
    http: {
      fetch: async (
        url: string,
        init: { body: string; headers: Record<string, string>; socketPath?: string },
      ) => {
        requests += 1
        expect(init.headers['hoot-session-id']).toBe(SESSION)
        fetches.push({
          url,
          headers: init.headers,
          ...(init.socketPath !== undefined && { socketPath: init.socketPath }),
        })
        if (url.endsWith('/events') && lost-- > 0) throw new Error('fetch failed')
        if (url.endsWith('/events') && reply !== null) {
          const given = reply
          reply = null
          return given
        }
        const answer = await hoot().answer(url.split('/').at(-1)!, JSON.parse(init.body))
        return { ok: true, text: JSON.stringify(answer) }
      },
    },
    session: {
      id: async () => conversation.id,
      messages: async (args: { last: number } | { after: string } | { id: string }) => {
        if ('id' in args) return rows.map(({ uuid, ...row }) => ({ ...row, handle: uuid }))
        if ('last' in args) return rows.slice(-args.last)
        const index = rows.findIndex(({ uuid }) => uuid === args.after)
        return index === -1 ? { deny: 'No such message.' } : rows.slice(index + 1)
      },
      load: async ({ id, messages }: { id?: string; messages: Array<{ handle: string }> }) => {
        const { meanwhile } = conversation
        conversation.meanwhile = null
        await meanwhile?.()
        if (turn !== null) throw new Error('A turn is running.')
        if (conversation.keeps) return { skip: true }
        if (id !== undefined && messages.length === 0) throw new Error('It needs a message.')
        rows = rows.filter(({ uuid }) => messages.some(({ handle }) => handle === uuid))
        if (id === undefined) conversation.id = 'conversation-2'
        const done = id === undefined ? 'cleared' : 'rewound'
        const message = { type: 'system', name: 'informational' }
        await appendUnlisted('notice', message, `hoot-chat: ${done} the conversation`)
        return { id: conversation.id }
      },
      model: async () => model,
      usage: async () => usageResponse,
      compact: async () => {
        compacted += 1
        return {}
      },
    },
    state: { get: async () => ({ value: mode }) },
    prompt: {
      read: async () => ({ text: box.text, cursor: box.cursor }),
      fill: async ({ text, cursor }: { text: string; cursor?: number }) => {
        if (!box.takesText) return { isFilled: false }
        Object.assign(box, { text, cursor: cursor ?? text.length })
        return { isFilled: true, text, cursor: box.cursor }
      },
      submit: async ({ text, wait }: { text: string; wait?: boolean; asUser?: boolean }) => {
        // `wait: false` puts the message into the turn that is running.
        if (wait === false && turn !== null) {
          history.push(text)
          await append('user', text, 'steer')
          return {}
        }
        await take(text)
        return {}
      },
    },
    turn: { abort: async ({ turnId }: { turnId: string }) => aborted.push(turnId) },
    command: {
      list: async () => [{ name: 'compact', description: 'Sums up' }, { name: 'clear' }],
      run: async (args: { command: string; args?: string }) => {
        commandsRun.push(args)
        if (args.command === 'model' && args.args) model = args.args
        return {}
      },
    },
  }
  /** What a turn's hook asks for is called off as the user stops the turn, so nothing may be. */
  const calledOff = new Proxy(
    {},
    {
      get() {
        throw new Error('user-cancel')
      },
    },
  )
  const fire = async (
    event: string,
    value: unknown,
    next: () => Promise<unknown> = async () => {},
  ) => hooks.get(event)!(event === 'session.start' ? $ : calledOff, value, next)

  /** Adds a row to the conversation, which is listed a moment after the hooks let it be. */
  const append = async (
    role: 'user' | 'assistant',
    text: string,
    door: string,
    more: Partial<Listed> = {},
    content: unknown = text,
  ) => {
    const uuid = `row-${(appended += 1)}`
    const event = { uuid, door, message: { type: role, content } }
    await fire('session.append', event)
    if (door === 'queue' || !conversation.lists) return
    await sleep(5)
    rows.push({ uuid, role, text, ...more })
  }
  /** The model takes a step, whose response comes in these pieces. */
  const step = async (
    pieces: () => AsyncGenerator<object, void>,
    agentId?: string,
  ): Promise<unknown> => {
    const stream = (await fire('turn.step', { turnId: 't1', agentId }, async function* () {
      yield* pieces()
      return 'stepped'
    } as never)) as AsyncGenerator<unknown, unknown>
    let next = await stream.next()
    while (next.done !== true) next = await stream.next()
    return next.value
  }
  /** Adds a row Claude Code shows but does not list, or one the model alone reads. */
  const appendUnlisted = async (door: string, message: object, content: string) =>
    fire('session.append', {
      uuid: `row-${(appended += 1)}`,
      door,
      message: { ...message, content: [{ type: 'text', text: content }] },
    })
  /** Takes what was in the input box: a message at once, or, during a turn, as one that waits, as a command does. */
  const take = async (text: string) => {
    history.push(text)
    const isCommand = text.startsWith('/')
    if (turn !== null) waiting.push(text)
    if (isCommand) return
    const during = turn === null ? {} : { turnId: turn }
    await fire('prompt.submit', { text, ...during, origin: { kind: 'composer' } })
    if (turn !== null) await append('user', text, 'queue')
  }
  return {
    box,
    waiting,
    /** Whether the rows that join the conversation are listed. */
    conversation,
    aborted,
    commandsRun,
    compacted: () => compacted,
    setUsage: (next: unknown) => {
      usageResponse = next
    },
    requests: () => requests,
    fetches: () => fetches,
    /** Loses the next request that tells Hoot something. */
    loseNext: () => void (lost = 1),
    /** Gives `given` for the next request that tells Hoot something. */
    replyNext: (given: { ok: boolean; text: string }) => void (reply = given),
    start: () => fire('session.start', {}),
    state(now: string, waitingFor?: string) {
      status = now
      return fire('session.state', { status, ...(waitingFor && { waitingFor }) })
    },
    /** Goes on in another permission mode. */
    enters(name: string) {
      mode = name
      return fire('state.set', { value: name })
    },
    startTurn: (agentId?: string, turnId = 't1') => {
      if (agentId === undefined) turn = turnId
      return fire('turn.start', { turnId, agentId })
    },
    endTurn: (agentId?: string) => {
      if (agentId === undefined) turn = null
      return fire('turn.complete', { turnId: 't1', agentId })
    },
    /** Sums a conversation up, for as long as `work` takes. */
    compacts: (work: Promise<void>, agentId?: string) =>
      fire('session.compact', { trigger: 'auto', messages: [], agentId }, () => work),
    /** Sums a conversation up while keeping the last `kept` rows after the summary in `session.messages`. */
    compactKeeping: (kept: number, summary: string, summaryUuid: string) =>
      fire('session.compact', { trigger: 'manual', messages: [] }, async () => {
        const at = Math.max(0, rows.length - kept)
        rows.splice(at, 0, { uuid: summaryUuid, role: 'user', text: summary })
        await fire('session.append', {
          uuid: summaryUuid,
          door: 'compact',
          message: { type: 'user', content: summary },
        })
      }),
    /** Lists the current rows' uuids in order. */
    rowIds: () => rows.map(({ uuid }) => uuid),
    says: (text: string) => append('user', text, 'prompt'),
    /** The model makes a call `id`. */
    calls: (id: string) =>
      append(
        'assistant',
        '',
        'response',
        { toolUses: [{ tool_use_id: id, tool: 'Bash', input: {} }] },
        [{ type: 'tool_use', id }],
      ),
    /** Something came of the call `id`, of which its tool recorded `result`. */
    gets: (id: string, text: string, result: unknown) =>
      append('user', '', 'tool', { toolResults: [{ tool_use_id: id, text, result }] }, [
        { type: 'tool_result', tool_use_id: id },
      ]),
    async clear() {
      rows = []
      await append('user', '<command-name>/clear</command-name>', 'command')
    },
    /** Sends a message while a turn runs, which waits for the agent to read it. */
    queue: take,
    async readQueued(text: string) {
      if (waiting.includes(text)) waiting.splice(waiting.indexOf(text), 1)
      const message = { type: 'attachment', name: 'queued_command' }
      await appendUnlisted('delivery', message, `The user sent a message:\n${text}`)
      await append('user', text, 'queue')
    },
    /** Tells the model during its turn that something ended which went on in the background. */
    tellsEnded: (notification: string) =>
      appendUnlisted(
        'delivery',
        { type: 'attachment', name: 'queued_command' },
        `<system-reminder>\nAn automated event.\n\n${notification}\n</system-reminder>`,
      ),
    /** Runs a command that prints something. */
    async prints(command: string, output: string) {
      const message = { type: 'system', name: 'local_command' }
      await appendUnlisted('command', message, `<command-name>${command}</command-name>`)
      const printed = `<local-command-stdout>${output}</local-command-stdout>`
      await appendUnlisted('command', message, printed)
      await appendUnlisted('note', { type: 'user', isMeta: true }, `The user ran ${command}.`)
    },
    /** Tells the user something, or, by another name, itself. */
    notes: (text: string, name = 'informational') =>
      appendUnlisted('notice', { type: 'system', name }, text),
    /** Writes an answer a piece at a time; its row joins the conversation as it ends. */
    writes: (pieces: readonly string[], agentId?: string) =>
      step(async function* () {
        for (const text of pieces) {
          yield { kind: 'text', index: 0, text }
          await sleep(20)
        }
        if (agentId === undefined) await append('assistant', pieces.join(''), 'response')
      }, agentId),
    /** Takes a step in these parts, for which it writes so many tokens. */
    steps: (parts: ReadonlyArray<'thinking' | 'text'>, tokens: number, agentId?: string) =>
      step(async function* () {
        for (const [index, kind] of parts.entries()) {
          yield { kind, index, text: 'Hm.' }
          await sleep(kind === 'thinking' ? THOUGHT_MS : PIECE_MS)
        }
        yield { kind: 'stop', stopReason: 'tool_use', usage: { output_tokens: tokens } }
      }, agentId),
    /** Thinks, writes the user a note in these pieces, which comes as a thought does, and makes the call `id`. */
    notesAndCalls: (note: readonly string[], id: string) =>
      step(async function* () {
        const row = (thinking: string, kind: 'thinking' | 'narration') =>
          append('assistant', '', 'response', {}, [
            { type: 'thinking', thinking, signature: thoughtSignature(kind) },
          ])
        yield { kind: 'thinking', index: 0, text: 'Hm.' }
        await row('Hm.', 'thinking')
        for (const text of note) {
          yield { kind: 'thinking', index: 1, text }
          await sleep(PIECE_MS)
        }
        await row(note.join(''), 'narration')
        yield { kind: 'tool', index: 2, id, name: 'Bash' }
        const uses = { toolUses: [{ tool_use_id: id, tool: 'Bash', input: {} }] }
        await append('assistant', '', 'response', uses, [{ type: 'tool_use', id }])
      }),
    /** Thinks these one after the other, each for `ms` milliseconds before all it tells of it comes at once. */
    thinks: (thoughts: readonly string[], ms: number) =>
      step(async function* () {
        for (const [index, text] of thoughts.entries()) {
          await sleep(ms)
          yield { kind: 'thinking', index, text }
          const said = [{ type: 'thinking', thinking: text, signature: 's' }]
          await append('assistant', '', 'response', {}, said)
        }
      }),
    /**
     * Thinks a piece at a time, then writes the calls of Bash with these
     * inputs, likewise. Each has a row of its own as it ends, of which Claude
     * Code lists no thought. The user stops it before the last ends, if `stopped`.
     */
    thinksAndCalls: (
      thought: readonly string[],
      calls: Readonly<Record<string, readonly string[]>>,
      stopped = false,
    ) =>
      step(async function* () {
        yield { kind: 'engine' }
        for (const text of thought) {
          yield { kind: 'thinking', index: 0, text }
          await sleep(PIECE_MS)
        }
        const made = Object.entries(calls)
        if (stopped && made.length === 0) return
        const said = [{ type: 'thinking', thinking: thought.join(''), signature: 's' }]
        await append('assistant', '', 'response', {}, said)
        for (const [at, [id, pieces]] of made.entries()) {
          yield { kind: 'tool', index: at + 1, id, name: 'Bash' }
          for (const json of pieces) {
            yield { kind: 'input', index: at + 1, json }
            await sleep(PIECE_MS)
          }
          if (stopped && at === made.length - 1) return
          const input = JSON.parse(pieces.join(''))
          const uses = { toolUses: [{ tool_use_id: id, tool: 'Bash', input }] }
          await append('assistant', '', 'response', uses, [{ type: 'tool_use', id }])
        }
        yield { kind: 'stop' }
      }),
    type(data: string) {
      if (data === '\x1b[Z') {
        const at = cycle.indexOf(mode)
        mode = cycle[(at + 1) % cycle.length]!
        void fire('state.set', { value: mode })
        return
      }
      if (data === '\x1b[A') {
        // What waits comes back into the box, before what is written there; else the last of what was sent does.
        const back = waiting.splice(0)
        box.text = back.length > 0 ? [...back, box.text].join('\n') : (history.at(-1) ?? box.text)
        for (const text of back) if (!text.startsWith('/')) void append('user', text, 'queue')
        return
      }
      if (data === '\x1b[B') box.text = ''
      if (data !== '\r') return
      const { text, aside } = box
      const before = text.slice(0, box.cursor)
      if (!box.sendsOnEnter || /(?:\\|@(?:"[^"]*"|\S+))$/.test(before)) {
        // It starts a new line, or completes the name of a file.
        box.text = `${before}\n${text.slice(box.cursor)}`
        return
      }
      // What the user put aside comes back once a message is sent.
      Object.assign(box, { text: aside, cursor: aside.length, aside: '' })
      void take(text)
    },
  }
}

type ClaudeCode = Awaited<ReturnType<typeof startClaudeCode>>

/** A session in a Hoot, with its plugin connected. */
async function startSession(
  extra: Partial<ConstructorParameters<typeof ChatViews>[0]> = {},
  env?: Record<string, string>,
) {
  let claude: ClaudeCode | null = null
  const hoot = startHoot(() => claude, null, extra)
  claude = await startClaudeCode(() => hoot, env)
  await claude.start()
  await expect.poll(hoot.available).toBe(true)
  return { hoot, claude, views: hoot.views }
}

/** What tells that whoever asked waits on. */
const never = () => new AbortController().signal

describe('the conversation', () => {
  it('is told once the window shows it, from its last rows on, and what follows', async () => {
    const { hoot, claude, views } = await startSession()
    expect(hoot.told[0]).toEqual({ type: 'available', tool: 'claude' })
    await claude.says('one')
    await claude.writes(['two'])
    await claude.says('three')
    await claude.state('busy')
    await expect.poll(() => views.list()[SESSION]?.status).toBe('busy')
    expect(
      hoot.told.filter(
        ({ type }) => type !== 'state' && type !== 'available' && type !== 'settings',
      ),
    ).toEqual([])

    views.open(SESSION, 2)
    await expect.poll(hoot.texts).toEqual(['assistant: two', 'user: three'])
    expect(hoot.content().earlier).toBe(true)
    views.open(SESSION, 400)
    await expect.poll(hoot.texts).toEqual(['user: one', 'assistant: two', 'user: three'])
    expect(hoot.content().earlier).toBe(false)

    const before = hoot.told.length
    await claude.says('four')
    await expect.poll(() => hoot.texts().at(-1)).toBe('user: four')
    expect(hoot.told.slice(before)).toEqual([
      {
        type: 'rows',
        rows: [expect.objectContaining({ text: 'four' })],
        reset: false,
        earlier: false,
      },
    ])

    views.close(SESSION)
    await sleep(20)
    const closed = hoot.told.length
    await claude.says('five')
    await sleep(20)
    expect(hoot.told.length).toBe(closed)
  })

  it('starts anew where Claude Code no longer has the last row told, as after /clear', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('one')
    await expect.poll(hoot.texts).toEqual(['user: one'])
    await claude.clear()
    await expect.poll(hoot.texts).toEqual(['user: <command-name>/clear</command-name>'])
  })

  it('is told anew where something told did not come through', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('one')
    await expect.poll(hoot.texts).toEqual(['user: one'])
    claude.loseNext()
    await claude.says('two')
    await expect.poll(hoot.texts, { timeout: 2_000 }).toEqual(['user: one', 'user: two'])
    await claude.says('three')
    await expect.poll(() => hoot.texts().at(-1)).toBe('user: three')
  })

  it("goes over Hoot's chat bridge on Windows, and finds it again once Hoot starts again", async () => {
    const folder = fs.mkdtempSync(join(os.tmpdir(), 'hoot-chat-bridge-'))
    hoots.push(() => removeTestFolder(folder))
    const file = join(folder, 'chat-view-bridge.json')
    fs.writeFileSync(file, JSON.stringify({ url: 'http://127.0.0.1:4101', token: 'token-a' }))
    // As on Windows: the named pipe is named too, and Claude Code's mods reach none.
    const { hoot, claude, views } = await startSession(
      {},
      {
        [HOOT_ENV.socket]: '\\\\.\\pipe\\hoot-test',
        [HOOT_ENV.chatBridge]: file,
        [HOOT_ENV.sessionId]: SESSION,
      },
    )
    views.open(SESSION, 400)
    expect(claude.fetches()[0]).toEqual({
      url: 'http://127.0.0.1:4101/chat-view/next',
      headers: expect.objectContaining({ [CHAT_BRIDGE_HEADER]: 'token-a' }),
    })
    // Hoot starts again elsewhere: the file names another address and token.
    fs.writeFileSync(file, JSON.stringify({ url: 'http://127.0.0.1:4102', token: 'token-b' }))
    claude.loseNext()
    await claude.says('one')
    await expect.poll(hoot.texts, { timeout: 2_000 }).toEqual(['user: one'])
    expect(
      claude.fetches().find(({ url }) => url.startsWith('http://127.0.0.1:4102/'))?.headers[
        CHAT_BRIDGE_HEADER
      ],
    ).toBe('token-b')
    // Also once an old address rejects the token, or another program answers non-JSON there.
    fs.writeFileSync(file, JSON.stringify({ url: 'http://127.0.0.1:4103', token: 'token-c' }))
    claude.replyNext({ ok: false, text: 'unauthorized' })
    await claude.says('two')
    await expect.poll(hoot.texts, { timeout: 2_000 }).toEqual(['user: one', 'user: two'])
    expect(
      claude.fetches().find(({ url }) => url.startsWith('http://127.0.0.1:4103/'))?.headers[
        CHAT_BRIDGE_HEADER
      ],
    ).toBe('token-c')
    fs.writeFileSync(file, JSON.stringify({ url: 'http://127.0.0.1:4104', token: 'token-d' }))
    claude.replyNext({ ok: true, text: '<html></html>' })
    await claude.says('three')
    await expect
      .poll(hoot.texts, { timeout: 2_000 })
      .toEqual(['user: one', 'user: two', 'user: three'])
    expect(
      claude.fetches().find(({ url }) => url.startsWith('http://127.0.0.1:4104/'))?.headers[
        CHAT_BRIDGE_HEADER
      ],
    ).toBe('token-d')
  })

  it('has a row as soon as Claude Code lists it, however long nothing follows', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    for (const text of ['one', 'two', 'three']) {
      await claude.says(text)
      await expect.poll(() => hoot.texts().at(-1), { timeout: 200 }).toBe(`user: ${text}`)
    }
  })

  it('goes on after a row that is listed nowhere', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('one')
    await expect.poll(hoot.texts).toEqual(['user: one'])
    claude.conversation.lists = false
    await claude.says('two')
    await claude.state('busy')
    await expect.poll(() => views.list()[SESSION]?.status).toBe('busy')
    claude.conversation.lists = true
    await claude.says('three')
    await expect.poll(hoot.texts).toEqual(['user: one', 'user: three'])
  })

  it('has an answer as it is written, and then its row, never both or neither', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Tell me')
    expect(await claude.writes(['The ', 'answer ', 'is ', 'here.'])).toBe('stepped')
    await expect.poll(() => hoot.texts().at(-1)).toBe('assistant: The answer is here.')
    await expect.poll(() => hoot.content().answer).toBeNull()
    const frames = hoot.frames.map(({ rows, answer }) => [
      (rows ?? []).filter(({ role }) => role === 'assistant').length,
      answer?.text ?? null,
    ])
    const first = frames.findIndex(([, answer]) => answer !== null)
    const written = frames.slice(first)
    expect(written.length).toBeGreaterThan(2)
    for (const [answers, text] of written) expect(answers === 0).toBe(text !== null)
  })

  it('has what the model thinks and calls as it writes that, and then the rows, never both or neither', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Look at it')
    // For a while it tells only that it thinks.
    await claude.thinksAndCalls(['', '', '', '', 'Let me ', 'look at ', 'the tests.'], {
      c1: ['{"command":"ls', ' -la","descri', 'ption":"List the files"}'],
      c2: ['{"command":', '"pwd"}'],
    })
    const rows = () => hoot.content().rows ?? []
    await expect
      .poll(() => rows().map(({ role }) => role))
      .toEqual(['user', 'thought', 'assistant', 'assistant'])
    await expect.poll(() => hoot.content().calls).toEqual([])
    expect(hoot.content().thought).toBeNull()
    const [, thought, first] = rows()
    expect(thought).toMatchObject({ text: 'Let me look at the tests.' })

    /** Expects of the frames that they have a thing in some of the ways of `parts`, one after the other, and then, for good, its row. */
    const expectSeen = (
      parts: readonly string[],
      isRow: (row: ChatViewRow) => boolean,
      now: (content: ChatViewContent) => string | null,
    ) => {
      const frames = hoot.frames.map((content) => {
        const isWritten = content.rows?.some(isRow) === true
        expect(isWritten && now(content) !== null).toBe(false)
        return isWritten ? 'row' : now(content)
      })
      const seen = frames.filter((one, at) => one !== null && one !== frames[at - 1])
      expect(seen.length).toBeGreaterThan(2)
      expect(seen).toEqual([...parts, 'row'].filter((part) => seen.includes(part)))
      expect(seen.at(-1)).toBe('row')
    }
    expectSeen(
      ['', 'Let me ', 'Let me look at ', 'Let me look at the tests.'],
      ({ role }) => role === 'thought',
      (content) => content.thought?.text ?? null,
    )
    const command = '"command":"ls -la"'
    expectSeen(
      ['{}', `{${command}}`, `{${command},"description":"List the files"}`],
      ({ uses }) => uses?.[0]?.id === 'c1',
      ({ calls }) => {
        const call = calls.find(({ id }) => id === 'c1')
        return call === undefined ? null : JSON.stringify(call.input)
      },
    )

    // The row goes by the id that was told before, and begins where that did.
    const told = hoot.told.filter((event) => event.type === 'thought' && event.id !== null)
    expect(new Set(told.map((event) => 'id' in event && event.id))).toEqual(new Set([thought!.id]))
    expect(told[0]).toMatchObject({ began: thought!.began })
    expect(thought!.ended! - thought!.began!).toBeGreaterThanOrEqual(200)
    // A call began as the model did to write it.
    expect(first!.uses![0]!.began).toBeGreaterThanOrEqual(thought!.ended!)
    expect(first!.uses![0]!.began).toBeLessThan(thought!.ended! + 2 * PIECE_MS)

    // Also in a view that opens later, which Claude Code tells nothing of the thought.
    views.open(SESSION, 400)
    await sleep(30)
    expect(rows()[1]).toEqual(thought)
  })

  it('has how long the model thought since it was asked, though what it tells of that comes at once', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Look at it')
    // Of the third it does not tell, so it is part of the last.
    await claude.thinks(['Let me look.', 'At the tests.', '', 'So it is.'], 200)
    const thoughts = () => (hoot.content().rows ?? []).filter(({ role }) => role === 'thought')
    await expect.poll(() => thoughts().length).toBe(3)
    const times = thoughts().map(({ began, ended }) => ended! - began!)
    for (const [at, least] of [150, 150, 350].entries()) {
      expect(times[at]).toBeGreaterThan(least)
    }
    expect(thoughts()[1]!.began).toBeGreaterThan(thoughts()[0]!.began! + 150)
  })

  it('has how much the model wrote in the turn before it thinks, where that is known', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Look at it')
    const told = () =>
      hoot.told.flatMap((event) =>
        event.type === 'thought' && event.id !== null ? [event.before] : [],
      )
    await claude.startTurn()
    await claude.steps(['thinking'], 400)
    await claude.steps(['thinking'], 3_000, 'agent-1')
    // Two in a row are one to the user, but what comes after something else is not.
    await claude.steps(['thinking', 'thinking', 'text', 'thinking'], 160)
    await claude.steps(['thinking'], 90)
    await expect.poll(told).toEqual([0, 400, 400, undefined, 560])
    await claude.startTurn(undefined, 't2')
    await claude.steps(['thinking'], 50)
    await expect.poll(() => told().at(-1)).toBe(0)
  })

  it('has a note the model writes to the user between its calls as its words, not as a thought', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Look at it')
    await claude.notesAndCalls(['It is all in price.ts.'], 'c1')
    await expect
      .poll(hoot.texts)
      .toEqual([
        'user: Look at it',
        'thought: Hm.',
        'assistant: It is all in price.ts.',
        'assistant: ',
      ])
    const thoughts = () => hoot.frames.map(({ thought }) => thought?.text ?? '').join()
    expect(thoughts()).not.toContain('price')

    // One that takes far longer is a thought until its row says what it is.
    await claude.notesAndCalls(['Each ', 'price ', 'is ', 'read ', 'twice.'], 'c2')
    await expect
      .poll(() => hoot.texts().slice(4))
      .toEqual(['thought: Hm.', 'assistant: Each price is read twice.', 'assistant: '])
    expect(thoughts()).toContain('Each price')
    expect(hoot.content().thought).toBeNull()

    // Also in a view that opens later, which Claude Code tells nothing of the note.
    const before = hoot.texts()
    views.open(SESSION, 400)
    await sleep(30)
    expect(hoot.texts()).toEqual(before)
  })

  it('has nothing more of what the model was writing as the user stopped it', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Look at it')
    await claude.thinksAndCalls(['', '', '', 'Let me ', 'look.'], {}, true)
    await expect.poll(() => hoot.content().thought).toBeNull()
    expect(hoot.frames.some(({ thought }) => thought !== null)).toBe(true)
    await claude.thinksAndCalls(['Let me look.'], { c1: ['{"command":"ls"', ',"desc'] }, true)
    await expect.poll(() => hoot.content().calls).toEqual([])
    expect(hoot.frames.some(({ calls }) => calls.length > 0)).toBe(true)
    await expect
      .poll(() => hoot.content().rows?.map(({ role }) => role))
      .toEqual(['user', 'thought'])
  })

  it('has no thought where Claude Code gives none of its text', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Look at it')
    await claude.thinksAndCalls([''], { c1: ['{"command":"ls"}'] })
    await expect.poll(() => hoot.content().rows?.at(-1)?.uses).toBeDefined()
    expect(hoot.content().rows?.some(({ role }) => role === 'thought')).toBe(false)
    expect(hoot.content().thought).toBeNull()
  })

  it('has how many pictures a tool gave back, each of which is asked for by its call', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    const shots = ['AAEC', 'x'.repeat(7_000_001)].map((data) => ({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data },
    }))
    await claude.gets('c1', 'Here.', [{ type: 'text', text: 'Here.' }, ...shots])
    const results = () => (hoot.content().rows ?? []).flatMap((row) => row.results ?? [])
    await expect.poll(results).toEqual([{ id: 'c1', text: 'Here.', isError: false, pictures: 2 }])
    const picture = { type: 'image/png', bytes: Buffer.from([0, 1, 2]) }
    expect(await views.picture(SESSION, 'c1', 0)).toEqual(picture)
    // Longer than what the plugin can tell at once, one there is none of, and one of no call.
    expect(await views.picture(SESSION, 'c1', 1)).toBeNull()
    expect(await views.picture(SESSION, 'c1', 2)).toBeNull()
    expect(await views.picture(SESSION, 'c2', 0)).toBeNull()
    expect(await views.picture('another', 'c1', 0)).toBeNull()
  })

  it('has when each call began and was done, but not how long the user took to allow one', async () => {
    const { hoot, claude, views } = await startSession()
    const before = Date.now()
    await claude.state('busy')
    await claude.calls('c1')
    await claude.gets('c1', 'Done.', {})
    // One that is allowed, and one that is turned down, which has a result before the session goes on.
    await claude.calls('c2')
    await claude.state('waiting', 'permission prompt')
    await sleep(150)
    await claude.state('busy')
    await claude.gets('c2', 'Done.', {})
    await claude.calls('c3')
    await claude.state('waiting', 'permission prompt')
    await sleep(150)
    await claude.gets('c3', 'Not allowed.', {})
    await claude.state('busy')
    // Also of what it did before the chat showed.
    views.open(SESSION, 400)
    const results = () => (hoot.content().rows ?? []).flatMap((row) => row.results ?? [])
    await expect.poll(() => results().map(({ id }) => id)).toEqual(['c1', 'c2', 'c3'])
    const times = [before, ...results().flatMap(({ began, ended }) => [began, ended]), Date.now()]
    expect(times).toEqual(times.map(() => expect.any(Number)))
    expect(times.toSorted((a, b) => a! - b!)).toEqual(times)
    const [one, two, three] = results().map(({ began, ended }) => ended! - began!)
    expect(Math.max(one!, two!)).toBeLessThan(100)
    expect(three).toBe(0)
    expect(views.list()[SESSION]!.status).toBe('busy')
  })

  it('is told to be summed up while it is, however that ends, unlike one of a subagent', async () => {
    const { hoot, claude } = await startSession()
    const isCompacting = () => hoot.content().compacting
    await claude.startTurn()
    const done = Promise.withResolvers<void>()
    const summed = claude.compacts(done.promise)
    await expect.poll(isCompacting).toBe(true)
    done.resolve()
    await summed
    await expect.poll(isCompacting).toBe(false)

    const stopped = Promise.withResolvers<void>()
    const failed = claude.compacts(stopped.promise)
    await expect.poll(isCompacting).toBe(true)
    stopped.reject(new Error('Request was aborted.'))
    await expect(failed).rejects.toThrow('Request was aborted.')
    await expect.poll(isCompacting).toBe(false)

    // One the agent does not wait for.
    void claude.compacts(new Promise(() => {}))
    await expect.poll(isCompacting).toBe(true)
    await claude.writes(['So.'])
    await expect.poll(isCompacting).toBe(false)

    const count = hoot.told.length
    void claude.compacts(new Promise(() => {}), 'agent-1')
    await claude.state('busy')
    await expect.poll(() => hoot.told.length).toBeGreaterThan(count)
    expect(isCompacting()).toBe(false)
  })

  it('reloads and orders a live compaction whose summary precedes preserved rows', async () => {
    const dir = fs.mkdtempSync(join(os.tmpdir(), 'hoot-compact-'))
    const file = join(dir, 'transcript.jsonl')
    try {
      const { hoot, claude, views } = await startSession({ transcriptOf: () => file })
      views.open(SESSION, 400)
      await claude.says('Check it')
      await claude.writes(['All good.'])
      await expect.poll(hoot.texts).toEqual(['user: Check it', 'assistant: All good.'])
      const [userId, replyId] = claude.rowIds()
      const summary =
        'This session is being continued from a previous conversation that ran out of context.\n\nSummary:\nChecked.'
      const start = Date.parse('2026-12-31T13:45:00.000Z')
      const at = (seconds: number) => ({
        timestamp: new Date(start + seconds * 1000).toISOString(),
      })
      const lines = [
        { type: 'user', uuid: userId, message: { role: 'user', content: 'Check it' }, ...at(0) },
        {
          type: 'assistant',
          uuid: replyId,
          message: { role: 'assistant', content: [{ type: 'text', text: 'All good.' }] },
          ...at(5),
        },
        { type: 'system', subtype: 'turn_duration', uuid: 'dur-1', durationMs: 5_000, ...at(5.1) },
        {
          type: 'system',
          subtype: 'compact_boundary',
          uuid: 'bound-1',
          logicalParentUuid: 'dur-1',
          compactMetadata: {
            preservedSegment: { headUuid: replyId, anchorUuid: 'sum-1', tailUuid: 'dur-1' },
          },
          ...at(20),
        },
        {
          type: 'user',
          uuid: 'sum-1',
          isCompactSummary: true,
          message: { role: 'user', content: summary },
          ...at(20),
        },
      ]
      fs.writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
      await claude.compactKeeping(1, summary, 'sum-1')
      await expect
        .poll(() => (hoot.content().rows ?? []).map(({ id, role }) => `${role}:${id}`))
        .toEqual([`user:${userId}`, `assistant:${replyId}`, 'ended:ended:dur-1', 'user:sum-1'])
    } finally {
      removeTestFolder(dir)
    }
  })

  it('orders a compact summary even when reported in a non-reset batch', async () => {
    const dir = fs.mkdtempSync(join(os.tmpdir(), 'hoot-compact-inc-'))
    const file = join(dir, 'transcript.jsonl')
    try {
      const hoot = startHoot(() => null, file)
      const { views } = hoot
      const next = await views.next(SESSION, connecting, never())
      views.open(SESSION, 400)
      const opened = await views.next(
        SESSION,
        { tool: 'claude', connection: next.connection, view: null },
        never(),
      )
      const summary =
        'This session is being continued from a previous conversation that ran out of context.\n\nSummary:\nChecked.'
      const start = Date.parse('2026-12-31T13:45:00.000Z')
      const at = (seconds: number) => ({
        timestamp: new Date(start + seconds * 1000).toISOString(),
      })
      const lines = [
        { type: 'user', uuid: 'u1', message: { role: 'user', content: 'Check it' }, ...at(0) },
        {
          type: 'assistant',
          uuid: 'a1',
          message: { role: 'assistant', content: [{ type: 'text', text: 'All good.' }] },
          ...at(5),
        },
        {
          type: 'system',
          subtype: 'compact_boundary',
          uuid: 'b1',
          logicalParentUuid: 'a1',
          compactMetadata: {
            preservedSegment: { headUuid: 'a1', anchorUuid: 's1', tailUuid: 'a1' },
          },
          ...at(10),
        },
        {
          type: 'user',
          uuid: 's1',
          isCompactSummary: true,
          message: { role: 'user', content: summary },
          ...at(10),
        },
      ]
      fs.writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
      const report = (rows: ChatViewRow[], reset: boolean) =>
        views.report(
          SESSION,
          chatViewReport.parse({
            connection: next.connection,
            view: opened.view!.id,
            events: [{ type: 'rows', rows, reset, earlier: false }],
          }),
        )
      await report([{ id: 'u1', role: 'user', text: 'Check it' }], true)
      await report(
        [
          { id: 's1', role: 'user', text: summary },
          { id: 'a1', role: 'assistant', text: 'All good.' },
        ],
        false,
      )
      expect((hoot.content().rows ?? []).map(({ id }) => id)).toEqual(['u1', 'a1', 's1'])
    } finally {
      removeTestFolder(dir)
    }
  })

  it('has nothing of what a subagent writes', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Ask it')
    await claude.startTurn('agent-1')
    await claude.writes(['For the agent alone.'], 'agent-1')
    await sleep(20)
    expect(hoot.told.some(({ type }) => type === 'answer')).toBe(false)
    expect(views.list()[SESSION]?.turn).toBeNull()
  })

  it('has a message sent during a turn as one that waits, then where the turn read it', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Start')
    await claude.startTurn()
    await claude.state('busy')
    await claude.queue('And this')
    await expect.poll(() => hoot.content().queued).toEqual(['And this'])
    await claude.readQueued('And this')
    await claude.writes(['Done.'])
    await expect.poll(hoot.texts).toEqual(['user: Start', 'user: And this', 'assistant: Done.'])
    expect(hoot.content().queued).toEqual([])
    // It is listed in none of Claude Code's rows, so that the plugin has to remember where it goes.
    views.open(SESSION, 400)
    await sleep(30)
    expect(hoot.texts()).toEqual(['user: Start', 'user: And this', 'assistant: Done.'])
  })

  it('has when each message was sent, and which of them it can go back to before', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    const from = Date.now()
    await claude.says('Start')
    await claude.says('<bash-input>ls</bash-input>')
    await claude.gets('call', 'done', {})
    await claude.prints('/context', '12%')
    await claude.startTurn()
    await claude.state('busy')
    await claude.queue('And this')
    const sent = Date.now()
    await sleep(20)
    await claude.readQueued('And this')
    await claude.writes(['Done.'])
    await expect.poll(() => hoot.texts().at(-1)).toBe('assistant: Done.')
    const told = hoot.content().rows!.map(({ at, rewinds }) => [at !== undefined, rewinds ?? false])
    expect(told).toEqual([
      [true, true],
      [true, false],
      [false, false],
      [true, false],
      [true, false],
      [true, false],
      [false, false],
    ])
    const times = hoot.content().rows!.flatMap(({ at }) => at ?? [])
    expect(times.every((at) => at >= from && at <= Date.now())).toBe(true)
    // Not when the turn read it.
    expect(times.at(-1)).toBeLessThanOrEqual(sent)
  })

  it('has what the model is told during a turn of what ended in the background, as no message of the user', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Start')
    await claude.startTurn()
    await claude.state('busy')
    await claude.queue('Wait')
    const ended = '<task-notification>\n<result>Wait for more.</result>\n</task-notification>'
    await claude.tellsEnded(ended)
    await expect.poll(() => hoot.texts().at(-1)).toContain(ended)
    expect(hoot.content().queued).toEqual(['Wait'])
    await claude.readQueued('Wait')
    await expect.poll(() => hoot.texts().at(-1)).toBe('user: Wait')
    expect(hoot.texts()).toHaveLength(3)
  })

  it('has what commands print, and what Claude Code tells the user, where they came', async () => {
    const { hoot, claude, views } = await startSession()
    const context = [
      'user: <command-name>/context</command-name>',
      'user: <local-command-stdout>12%</local-command-stdout>',
    ]
    // Before there is anything it lists.
    await claude.prints('/context', '12%')
    views.open(SESSION, 400)
    await expect.poll(hoot.texts).toEqual(context)
    await claude.says('Hello')
    await claude.notes('Unknown command: /nothing')
    await claude.notes('turn 12', 'turn_duration')
    const shown = [...context, 'user: Hello', 'notice: Unknown command: /nothing']
    await expect.poll(hoot.texts).toEqual(shown)

    // A message read in a turn right after such a row.
    await claude.startTurn()
    await claude.state('busy')
    await claude.queue('And this')
    await claude.readQueued('And this')
    await claude.writes(['Done.'])
    const all = [...shown, 'user: And this', 'assistant: Done.']
    await expect.poll(hoot.texts).toEqual(all)
    views.open(SESSION, 400)
    await sleep(30)
    expect(hoot.texts()).toEqual(all)
    // Rows further back than the view goes.
    views.open(SESSION, 1)
    await expect.poll(hoot.texts).toEqual(['assistant: Done.'])

    await claude.clear()
    views.open(SESSION, 400)
    await expect.poll(hoot.texts).toEqual(['user: <command-name>/clear</command-name>'])
  })

  it('goes on in a Hoot that started again, as the session does', async () => {
    let claude: ClaudeCode | null = null
    let hoot = startHoot(() => claude)
    claude = await startClaudeCode(() => hoot)
    await claude.start()
    await expect.poll(hoot.available).toBe(true)
    await claude.says('one')
    await claude.startTurn()
    await claude.state('busy')

    const old = hoot
    hoot = startHoot(() => claude)
    old.quit()
    await expect.poll(hoot.available).toBe(true)
    await expect.poll(() => hoot.views.list()[SESSION]?.turn).toBe('t1')
    hoot.views.open(SESSION, 400)
    await expect.poll(hoot.texts).toEqual(['user: one'])
  })

  it('has what its transcript has of it from before the session went on with it', async () => {
    const folder = fs.mkdtempSync(join(os.tmpdir(), 'hoot-chat-view-'))
    hoots.push(() => removeTestFolder(folder))
    const file = join(folder, 'conversation.jsonl')
    const timestamp = '2026-12-30T08:00:00.000Z'
    const said = { role: 'assistant', content: [{ type: 'thinking', thinking: 'So it is.' }] }
    const lines = [
      { type: 'user', uuid: 'row-1', message: { role: 'user', content: 'one' }, timestamp },
      { type: 'assistant', uuid: 'row-2', message: said, timestamp },
    ]
    fs.writeFileSync(file, lines.map((line) => JSON.stringify(line)).join('\n'))
    let claude: ClaudeCode | null = null
    const hoot = startHoot(() => claude, file)
    claude = await startClaudeCode(() => hoot)
    await claude.start()
    await claude.says('one')
    await claude.writes([''])
    await claude.state('idle')
    await expect.poll(hoot.available).toBe(true)
    hoot.views.open(SESSION, 400)
    await expect.poll(hoot.texts).toEqual(['user: one', 'thought: So it is.'])
    // What comes next is told as it always is.
    await claude.says('two')
    await expect.poll(() => hoot.texts().at(-1)).toBe('user: two')
    expect(hoot.told.filter(({ type }) => type === 'rows')).toHaveLength(2)
  })

  it('is not told by a session Hoot did not start', async () => {
    const hoot = startHoot()
    const claude = await startClaudeCode(() => hoot, {})
    await claude.start()
    await claude.says('one')
    await sleep(20)
    expect(claude.requests()).toBe(0)
  })
})

const longRow = (id: string): Row => ({ id, role: 'user', text: 'x'.repeat(400_000) })

describe('the plugin', () => {
  it('stops once another took its place', async () => {
    const { hoot } = await startSession()
    const second = await startClaudeCode(() => hoot)
    await second.start()
    await expect.poll(second.requests).toBeGreaterThan(1)
    hoot.views.open(SESSION, 400)
    await second.says('from the second')
    await expect.poll(hoot.texts).toEqual(['user: from the second'])
    expect(hoot.told.filter(({ type }) => type === 'available')).toEqual([
      { type: 'available', tool: 'claude' },
    ])
  })

  it('is taken to be gone once it asks for nothing more', async () => {
    vi.useFakeTimers()
    const { views, told, available } = startHoot()
    const { connection } = await views.next(SESSION, connecting, never())
    let answer: ChatViewNextAnswer | null = null
    void views.next(SESSION, { ...connecting, connection }, never()).then((next) => (answer = next))
    await vi.advanceTimersByTimeAsync(24_000)
    expect(answer).toBeNull()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(answer).toEqual({ connection, view: null })
    await vi.advanceTimersByTimeAsync(9_000)
    expect(available()).toBe(true)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(available()).toBe(false)
    expect(told.at(-1)).toEqual({ type: 'available', tool: null })
  })

  it('tells long texts cut, and none of the file an edit was made to', () => {
    const row = rowOf({
      uuid: 'u1',
      role: 'user',
      text: '',
      toolUses: [{ tool_use_id: 't1', tool: 'Write', input: { content: 'x'.repeat(30_000) } }],
      toolResults: [
        {
          tool_use_id: 't1',
          text: 'y'.repeat(30_000),
          result: { originalFile: 'z'.repeat(1_000), structuredPatch: [] },
        },
        { tool_use_id: 't2', text: 'No such file', isError: true, result: 'No such file' },
      ],
    })
    expect(row.uses?.[0]).toMatchObject({ id: 't1', name: 'Write' })
    expect(row.uses?.[0]?.input).toEqual({ content: `${'x'.repeat(20_000)}\n…` })
    expect(row.results?.[0]?.text).toHaveLength(20_002)
    expect(row.results?.[0]?.result).toEqual({ structuredPatch: [] })
    expect(row.results?.[1]).toEqual({
      id: 't2',
      text: 'No such file',
      isError: true,
      result: undefined,
    })
  })

  // The plugin brings one of its own, being all there is of Hoot in Claude Code.
  it.each([
    ['the plugin', writtenInput],
    ['Hoot', writtenInputInHoot],
  ])(
    'reads the texts that are whole in the input of a call that is being written, in %s',
    (_, read) => {
      const input = {
        command: 'echo "a\\\\b, {c}" # \u4e2d\n',
        timeout: 5_000,
        run_in_background: false,
        description: 'Say it',
        edits: [{ old_string: 'one' }],
        after: 'a list',
      }
      const json = JSON.stringify(input)
      const upTo = (text: string) => read(json.slice(0, json.indexOf(text) + text.length))
      const { command, description } = input
      expect(read('')).toEqual({})
      expect(upTo('"command":"echo')).toEqual({})
      expect(upTo('"timeout":5')).toEqual({ command })
      expect(upTo('"description":"Say it')).toEqual({ command })
      expect(upTo('"description":"Say it"')).toEqual({ command, description })
      expect(read(json)).toEqual({ command, description })
      expect(read(JSON.stringify(input, null, 2))).toEqual({ command, description })
      expect(read('{"command":"\\u12"}')).toEqual({})
    },
  )

  it('finds the pictures a tool gave back, by what each kind of tool recorded', () => {
    const png = { type: 'image/png', data: 'AAEC' }
    expect(picturesIn({ type: 'image', file: { type: 'image/png', base64: 'AAEC' } })).toEqual([
      png,
    ])
    const printed = 'data:image/png;base64,AAEC\n'
    expect(picturesIn({ stdout: printed, stderr: '', isImage: true })).toEqual([png])
    const block = { type: 'image', source: { media_type: 'image/png', data: 'AAEC' } }
    expect(picturesIn([null, { type: 'text', text: 'Here.' }, block, block])).toEqual([png, png])
    for (const record of [
      undefined,
      null,
      'data:image/png;base64,AAEC',
      { stdout: printed, isImage: false },
      { type: 'text', file: { content: 'a' } },
      { type: 'image' },
      [{ type: 'image', source: {} }],
    ]) {
      expect(picturesIn(record)).toEqual([])
    }
  })

  it('tells a long conversation in parts', () => {
    const parts = inBatches(['1', '2', '3', '4', '5'].map(longRow))
    expect(parts.map((part) => part.map(({ id }) => id))).toEqual([['1', '2'], ['3', '4'], ['5']])
    expect(inBatches([])).toEqual([[]])
  })
})

describe('a message', () => {
  it("goes into Claude Code's input box, and is sent with Enter", async () => {
    const { hoot, claude, views } = await startSession()
    expect(await views.send(SESSION, 'Fix the bug\nand test it')).toBe('sent')
    expect(claude.box.text).toBe('')
    expect(hoot.typed).toEqual(['Fix the bug\nand test it'])
  })

  it('still queues a message sent with Enter during a turn', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    await claude.says('Start')
    await claude.startTurn()
    await claude.state('busy')
    expect(await views.send(SESSION, 'And this')).toBe('sent')
    await expect.poll(() => hoot.content().queued).toEqual(['And this'])
  })

  it('puts a queued message into the turn that is running when it is sent now', async () => {
    const { hoot, claude, views } = await waitsWith('one', 'two')
    expect(await views.steer(SESSION, 'two')).toBe('sent')
    expect(claude.waiting).toEqual(['one'])
    await expect.poll(() => hoot.content().queued).toEqual(['one'])
    await expect.poll(() => hoot.texts()).toContain('user: two')
  })

  it('is sent where it ends with what Enter would do something else after', async () => {
    const { claude, views } = await startSession()
    for (const text of ['a path\\', 'Look @src/app.ts', 'Look @"/me/a shot.png"', '/compact']) {
      expect(await views.send(SESSION, text)).toBe('sent')
      expect(claude.box.text).toBe('')
    }
  })

  it('is sent where the box gives back what the user had put aside', async () => {
    const { claude, views } = await startSession()
    claude.box.aside = 'half a thought'
    expect(await views.send(SESSION, 'Hello')).toBe('sent')
    expect(claude.box.text).toBe('half a thought')
  })

  it('is written on from its end in the box', async () => {
    const { claude, views } = await startSession()
    expect(await views.setDraft(SESSION, 'half a thought')).toBe(true)
    expect(claude.box).toMatchObject({ text: 'half a thought', cursor: 14 })
  })

  it('is refused where the box takes no text, and nothing is typed then', async () => {
    const { hoot, claude, views } = await startSession()
    claude.box.takesText = false
    const typed = vi.spyOn(claude, 'type')
    expect(await views.send(SESSION, 'Hello')).toBe('refused')
    expect(typed).not.toHaveBeenCalled()
    expect(hoot.typed).toEqual([])
  })

  it("is unsent where Enter does not send, as with keys of the user's own", async () => {
    const { claude, views } = await startSession()
    claude.box.sendsOnEnter = false
    expect(await views.send(SESSION, 'Hello')).toBe('unsent')
    expect(claude.box.text).toBe('\nHello')
  })

  it('starts with what is in the box, and the commands there are', async () => {
    const { claude, views } = await startSession()
    claude.box.text = 'half a thought'
    expect(await views.draft(SESSION)).toBe('half a thought')
    expect(await views.commands(SESSION)).toEqual([
      { name: 'compact', description: 'Sums up' },
      { name: 'clear', description: '' },
    ])
  })

  it('reaches no session without a plugin', async () => {
    const { views } = startHoot()
    expect(await views.send(SESSION, 'Hello')).toBe('refused')
    expect(await views.draft(SESSION)).toBeNull()
    expect(await views.commands(SESSION)).toEqual([])
  })
})

/** A session at a turn, with messages that wait for it to read them. */
async function waitsWith(...texts: string[]) {
  const session = await startSession()
  const { hoot, claude, views } = session
  views.open(SESSION, 400)
  await claude.says('Start')
  await claude.startTurn()
  await claude.state('busy')
  for (const text of texts) await claude.queue(text)
  const messages = texts.filter((text) => !text.startsWith('/'))
  await expect.poll(() => hoot.content().queued).toEqual(messages)
  return session
}

describe('a message that waits', () => {
  it('is taken back, and the others wait on, in their order, with the input box as it was', async () => {
    const { hoot, claude, views } = await waitsWith('one', 'two\nand more', 'three')
    expect(hoot.content().retractable).toBe(3)
    claude.box.text = 'half a thought'
    const before = hoot.frames.length
    expect(await views.retract(SESSION, 'two\nand more')).toEqual({ isBack: true, rest: '' })
    expect(claude).toMatchObject({ waiting: ['one', 'three'], box: { text: 'half a thought' } })
    expect(hoot.content()).toMatchObject({ queued: ['one', 'three'], retractable: 2 })
    // That the others were gone meanwhile does not show.
    const shown = hoot.frames.slice(before).map(({ queued }) => queued)
    expect(shown.filter((queued) => !queued.includes('one') || !queued.includes('three'))).toEqual(
      [],
    )
    await claude.readQueued('one')
    await expect.poll(() => hoot.content().queued).toEqual(['three'])
    expect(hoot.texts().at(-1)).toBe('user: one')
  })

  it('is the last of those that say the same', async () => {
    const { claude, views } = await waitsWith('again', 'one', 'again')
    expect(await views.retract(SESSION, 'again')).toMatchObject({ isBack: true })
    expect(claude.waiting).toEqual(['again', 'one'])
  })

  it('goes with no command that waits beside it', async () => {
    const { claude, views } = await waitsWith('one', '/compact', 'two')
    expect(await views.retract(SESSION, 'one')).toEqual({ isBack: true, rest: '' })
    expect(claude.waiting).toEqual(['/compact', 'two'])
  })

  it('is not back where it was read by then', async () => {
    const { claude, views } = await waitsWith('one', 'two')
    claude.waiting.shift()
    expect(await views.retract(SESSION, 'one')).toEqual({ isBack: false, rest: '' })
    expect(claude.waiting).toEqual(['two'])
    // Where none waits any more, the key brings back what was sent last.
    claude.waiting.length = 0
    claude.box.text = 'half a thought'
    expect(await views.retract(SESSION, 'two')).toEqual({ isBack: false, rest: '' })
    expect(claude.box.text).toBe('half a thought')
    expect(await views.retract(SESSION, 'three')).toEqual({ isBack: false, rest: '' })
  })

  it('gives back the others too where Claude Code does not take them again', async () => {
    const { claude, views } = await waitsWith('one', 'two', 'three')
    const type = claude.type.bind(claude)
    vi.spyOn(claude, 'type').mockImplementation((data) => {
      type(data)
      if (data === '\r') claude.box.takesText = false
    })
    expect(await views.retract(SESSION, 'one')).toEqual({ isBack: true, rest: 'three' })
    expect(claude.waiting).toEqual(['two'])
  })

  it('cannot be taken back while that would lose something, or is not to be had', async () => {
    const pasted = '<pasted_content id="1">\na\n</pasted_content>'
    const { hoot, claude, views } = await waitsWith('one')
    const typed = vi.spyOn(claude, 'type')
    // What was pasted there is a mark in the input box, which another would not have.
    await claude.queue(pasted)
    await expect.poll(() => hoot.content().retractable).toBe(0)
    await claude.readQueued(pasted)
    await expect.poll(() => hoot.content().retractable).toBe(1)
    claude.box.text = 'Look at [Image #1]'
    expect(await views.retract(SESSION, 'one')).toMatchObject({ isBack: false })
    // Its box takes nothing while it asks something.
    await claude.state('waiting', 'permission')
    await expect.poll(() => hoot.content().retractable).toBe(0)
    await claude.state('busy')
    await expect.poll(() => hoot.content().retractable).toBe(1)
    expect(typed).not.toHaveBeenCalled()
  })
})

describe('stopping', () => {
  it('presses Escape, and ends a turn that goes on all the same', async () => {
    const { hoot, claude, views } = await startSession()
    const typed = vi.spyOn(claude, 'type')
    await views.stop(SESSION)
    expect(typed).not.toHaveBeenCalled()

    await claude.startTurn()
    await expect.poll(() => views.list()[SESSION]?.turn).toBe('t1')
    typed.mockImplementationOnce(() => void claude.endTurn())
    await views.stop(SESSION)
    expect(typed).toHaveBeenCalledExactlyOnceWith('\x1b')
    expect(claude.aborted).toEqual([])
    expect(hoot.content().turn).toBeNull()

    await claude.startTurn()
    await expect.poll(() => views.list()[SESSION]?.turn).toBe('t1')
    await views.stop(SESSION)
    expect(claude.aborted).toEqual(['t1'])
  })

  it('leaves the turn alone that starts as the one it stops ends', async () => {
    const { claude, views } = await startSession()
    await claude.startTurn()
    await expect.poll(() => views.list()[SESSION]?.turn).toBe('t1')
    vi.spyOn(claude, 'type').mockImplementationOnce(
      () => void claude.endTurn().then(() => claude.startTurn(undefined, 't2')),
    )
    await views.stop(SESSION)
    expect(views.list()[SESSION]?.turn).toBe('t2')
    expect(claude.aborted).toEqual([])
  })
})

/** A session with two messages and their answers, which the window shows. */
async function talked() {
  const session = await startSession()
  session.views.open(SESSION, 400)
  await session.claude.says('one')
  await session.claude.writes(['two'])
  await session.claude.says('three')
  await session.claude.writes(['four'])
  await expect.poll(session.hoot.texts).toHaveLength(4)
  const back = (text: string) =>
    session.views.rewind(
      SESSION,
      session.hoot.content().rows!.find((row) => row.text === text)?.id ?? 'none',
    )
  return { ...session, back }
}

describe('going back', () => {
  it('leaves what came before a message, from which the conversation goes on', async () => {
    const { hoot, claude, back } = await talked()
    expect(await back('three')).toBe(true)
    await expect.poll(hoot.texts).toEqual(['user: one', 'assistant: two'])
    await claude.says('five')
    await expect.poll(hoot.texts).toEqual(['user: one', 'assistant: two', 'user: five'])
  })

  it('leaves none before the first', async () => {
    const { hoot, claude, back } = await talked()
    expect(await back('one')).toBe(true)
    await expect.poll(hoot.texts).toEqual([])
    await claude.says('five')
    await expect.poll(hoot.texts).toEqual(['user: five'])
  })

  it('takes what is listed nowhere along where that came after', async () => {
    const { hoot, claude, views, back } = await talked()
    await claude.prints('/context', '12%')
    await claude.says('five')
    await expect.poll(hoot.texts).toHaveLength(7)
    expect(await back('five')).toBe(true)
    await expect.poll(hoot.texts).toHaveLength(6)
    expect(await back('three')).toBe(true)
    await expect.poll(hoot.texts).toEqual(['user: one', 'assistant: two'])
    views.open(SESSION, 400)
    await sleep(30)
    expect(hoot.texts()).toEqual(['user: one', 'assistant: two'])
  })

  it('stops what the agent does first, also what waited for the end of that', async () => {
    const { hoot, claude, views, back } = await talked()
    await claude.startTurn()
    await claude.state('busy')
    await expect.poll(() => views.list()[SESSION]?.turn).toBe('t1')
    claude.conversation.meanwhile = async () => {
      await claude.startTurn(undefined, 't2')
      await claude.state('busy')
    }
    const typed = vi
      .spyOn(claude, 'type')
      .mockImplementation(() => void claude.endTurn().then(() => claude.state('idle')))
    expect(await back('three')).toBe(true)
    expect(typed.mock.calls).toEqual([['\x1b'], ['\x1b']])
    await expect.poll(hoot.texts).toEqual(['user: one', 'assistant: two'])
  })

  it('leaves alone what goes on in the background', async () => {
    const { hoot, claude, views, back } = await talked()
    await claude.state('busy')
    await expect.poll(() => views.list()[SESSION]?.status).toBe('busy')
    const typed = vi.spyOn(claude, 'type')
    const began = Date.now()
    expect(await back('three')).toBe(true)
    expect(Date.now() - began).toBeLessThan(1_000)
    expect(typed).not.toHaveBeenCalled()
    await expect.poll(hoot.texts).toEqual(['user: one', 'assistant: two'])
  })

  it('is said not to be done where Claude Code does not do it', async () => {
    const { hoot, claude, views, back } = await talked()
    expect(await back('none')).toBe(false)
    claude.conversation.keeps = true
    expect(await back('three')).toBe(false)
    expect(hoot.texts()).toHaveLength(4)
    views.forget(SESSION)
    expect(await views.rewind(SESSION, 'row-1')).toBe(false)
  })
})

/** What the hook of a call that asks to be allowed hands Hoot. */
const asking = (tool_name: string, tool_input: Record<string, unknown>) =>
  chatViewAskRequest.parse({
    skips: false,
    input: {
      hook_event_name: 'PermissionRequest',
      tool_name,
      tool_input,
      permission_suggestions: [{ type: 'addRules' }],
    },
  })

/** The file of a plan, which is gone once the test is over. */
function planFile(plan: string): string {
  const folder = fs.mkdtempSync(join(os.tmpdir(), 'hoot-plan-'))
  hoots.push(() => removeTestFolder(folder))
  const file = join(folder, 'plan.md')
  fs.writeFileSync(file, plan)
  return file
}

describe('what Claude Code asks', () => {
  it('waits for the answer given in the chat', async () => {
    const { hoot, claude, views } = await startSession()
    await claude.state('waiting', 'permission')
    const decision = views.ask(SESSION, asking('Bash', { command: 'ls' }), never())
    const ask = hoot.content().asks[0]!
    expect(ask).toEqual({
      id: expect.any(Number),
      tool: 'Bash',
      input: { command: 'ls' },
      agent: null,
      suggestions: [{ type: 'addRules' }],
    })
    expect(views.list()[SESSION]?.asks).toEqual([ask])
    // Not an answer to something else.
    views.answer(SESSION, ask.id + 1, { allow: false })
    expect(hoot.content().asks).toEqual([ask])
    views.answer(SESSION, ask.id, { allow: true })
    expect(await decision).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'allow' },
      },
    })
    expect(hoot.content().asks).toEqual([])
  })

  it('is answered with nothing once it was answered in the terminal, or its hook ended', async () => {
    const { hoot, claude, views } = await startSession()
    await claude.state('waiting', 'permission')
    await expect.poll(() => views.list()[SESSION]?.status).toBe('waiting')
    const inTerminal = views.ask(SESSION, asking('Bash', { command: 'ls' }), never())
    await claude.state('busy')
    expect(await inTerminal).toBeNull()
    expect(hoot.content().asks).toEqual([])

    const ended = new AbortController()
    const decision = views.ask(SESSION, asking('Bash', { command: 'ls' }), ended.signal)
    expect(hoot.content().asks).toHaveLength(1)
    ended.abort()
    expect(await decision).toBeNull()
    expect(hoot.content().asks).toEqual([])
  })

  it('is about a plan, which what the user writes is to change, but not a command of theirs', async () => {
    const { hoot, views } = await startSession()
    const decision = views.ask(SESSION, asking('ExitPlanMode', { plan: '# Plan' }), never())
    expect(await views.send(SESSION, '/compact')).toBe('sent')
    expect(hoot.content().asks).toHaveLength(1)
    expect(await views.send(SESSION, 'Smaller steps')).toBe('sent')
    expect(await decision).toEqual(claudeWords('Smaller steps'))
    expect(hoot.content().asks).toEqual([])
    expect(hoot.typed).toEqual(['/compact'])
  })

  it('is given what the user writes in place of an answer, but not what a subagent asks', async () => {
    const { hoot, views } = await startSession()
    const input = { questions: [{ question: 'Which?', options: [{ label: 'A' }] }] }
    const questions = views.ask(SESSION, asking('AskUserQuestion', input), never())
    const next = views.ask(SESSION, asking('Bash', { command: 'ls' }), never())
    expect(await views.send(SESSION, 'Neither')).toBe('sent')
    expect(await questions).toEqual(claudeWords('Neither'))
    expect(hoot.content().asks).toMatchObject([{ tool: 'Bash' }])
    expect(await views.send(SESSION, 'Look first')).toBe('sent')
    expect(await next).toEqual(claudeWords('Look first'))

    const command = asking('Bash', { command: 'ls' })
    command.input.agent_type = 'Explore'
    void views.ask(SESSION, command, never())
    expect(await views.send(SESSION, 'Go on')).toBe('sent')
    expect(hoot.content().asks).toMatchObject([{ agent: 'Explore' }])
    expect(hoot.typed).toEqual(['Go on'])
  })

  it('is about a plan the user can edit, which is in its file at once, and in what they approve', async () => {
    const { hoot, views } = await startSession()
    const file = planFile('# Plan')
    const input = { plan: '# Plan', planFilePath: file }
    const decision = views.ask(SESSION, asking('ExitPlanMode', input), never())
    const { id } = hoot.content().asks[0]!
    // Not of something else.
    views.editPlan(SESSION, id + 1, '# None')
    views.editPlan(SESSION, id, '# One')
    views.editPlan(SESSION, id, '# Another')
    expect(views.list()[SESSION]?.asks[0]).toMatchObject({ input, edited: '# Another' })
    await expect.poll(() => fs.readFileSync(file, 'utf8')).toBe('# Another')
    views.answer(SESSION, id, { allow: true, mode: 'auto' })
    const plan = { tool: 'ExitPlanMode', input, suggestions: [], edited: '# Another' }
    expect(await decision).toEqual(claudeDecision(plan, { allow: true, mode: 'auto' }))
  })

  it('has what its plan says since it was edited elsewhere, as from the terminal', async () => {
    const { hoot, views } = await startSession()
    const file = planFile('# Plan')
    const input = { plan: '# Plan', planFilePath: file }
    void views.ask(SESSION, asking('ExitPlanMode', input), never())
    // One that is gone, or says nothing, is no other plan.
    fs.writeFileSync(file, ' ')
    await sleep(700)
    expect(hoot.content().asks[0]).not.toHaveProperty('edited')
    fs.writeFileSync(file, '# From the terminal')
    await expect.poll(() => hoot.content().asks[0]?.edited).toBe('# From the terminal')
  })

  it('tells in which mode the session went on, once each call was done', async () => {
    const { hoot, claude, views } = await startSession()
    views.open(SESSION, 400)
    const modes = () =>
      (hoot.content().rows ?? []).flatMap(({ results = [] }) => results.map(({ mode }) => mode))
    await claude.calls('1')
    await claude.gets('1', 'Ok', null)
    await expect.poll(modes).toEqual(['plan'])
    await claude.enters('auto')
    await claude.calls('2')
    await claude.gets('2', 'User has approved your plan.', null)
    await expect.poll(modes).toEqual(['plan', 'auto'])
  })

  it('takes a message sent right after the answer once it goes on', async () => {
    const { hoot, claude, views } = await startSession()
    await claude.state('waiting', 'permission')
    await expect.poll(() => views.list()[SESSION]?.status).toBe('waiting')
    // What it asks is where its input box is, until then.
    claude.box.takesText = false
    void views.ask(SESSION, asking('ExitPlanMode', { plan: '# Plan' }), never())
    views.answer(SESSION, hoot.content().asks[0]!.id, { allow: true })
    const sent = views.send(SESSION, 'Start with the button')
    await sleep(60)
    claude.box.takesText = true
    await claude.state('busy')
    expect(await sent).toBe('sent')
    expect(hoot.typed).toEqual(['Start with the button'])
  })

  it('is left to the terminal in a session without a plugin, and as the plugin goes', async () => {
    const { views } = startHoot()
    expect(await views.ask(SESSION, asking('Bash', {}), never())).toBeNull()
    const session = await startSession()
    const decision = session.views.ask(SESSION, asking('Bash', {}), never())
    session.views.forget(SESSION)
    expect(await decision).toBeNull()
    expect(session.hoot.available()).toBe(false)
  })
})

describe('settings, usage and compact', () => {
  it('changes model, effort and mode, compacts, and parses usage details', async () => {
    let preserved = 0
    const { hoot, claude, views } = await startSession({
      resolveModel: (_id, _providerId, model) =>
        model === null ? null : { tool: 'claude', model },
      preserveClaudeSettings: async (_id, run) => {
        preserved += 1
        return run()
      },
    })
    await expect.poll(() => hoot.content().settings?.model?.id).toBe('claude-opus-5-5')

    expect(
      await views.change(SESSION, {
        providerId: 'claude-subscription',
        model: 'claude-sonnet-4-6',
      }),
    ).toBe(true)
    expect(preserved).toBe(1)
    expect(claude.commandsRun).toContainEqual({ command: 'model', args: 'claude-sonnet-4-6' })
    await expect.poll(() => hoot.content().settings?.model?.id).toBe('claude-sonnet-4-6')

    expect(await views.change(SESSION, { effort: 'max' })).toBe(true)
    expect(preserved).toBe(2)
    expect(claude.commandsRun).toContainEqual({ command: 'effort', args: 'max' })
    await expect.poll(() => hoot.content().settings?.effort).toBe('max')

    expect(await views.change(SESSION, { mode: 'auto' })).toBe(true)
    await expect.poll(() => hoot.content().settings?.mode).toBe('auto')

    // Requesting a mode not in the Shift+Tab cycle returns false and prunes it from modes.
    expect(await views.change(SESSION, { mode: 'bypassPermissions' })).toBe(false)
    expect(hoot.content().settings?.modes).not.toContain('bypassPermissions')

    // Compacting calls session.compact.
    expect(await views.compact(SESSION)).toBe(true)
    expect(claude.compacted()).toBe(1)

    // Changing model while busy shows optimistically and applies once idle.
    await claude.state('busy')
    await expect.poll(() => views.list()[SESSION]?.status).toBe('busy')
    expect(
      await views.change(SESSION, { providerId: 'claude-subscription', model: 'claude-opus-5-5' }),
    ).toBe(true)
    expect(hoot.content().settings?.model?.id).toBe('claude-opus-5-5')
    expect(claude.commandsRun.filter((c) => c.args === 'claude-opus-5-5')).toHaveLength(0)
    await claude.state('idle')
    await expect
      .poll(() => claude.commandsRun.filter((c) => c.args === 'claude-opus-5-5').length)
      .toBe(1)

    // Usage breakdown, rate limits, and cost.
    const resetsFive = Date.parse('2026-12-31T10:00:00.000Z')
    const resetsSeven = Date.parse('2027-01-05T10:00:00.000Z')
    claude.setUsage({
      startedAt: 1000,
      cost: { usd: 1.25 },
      context: {
        breakdown: {
          categories: [
            { id: 'system_prompt', tokens: 6_000, kind: 'used' },
            { id: 'system_tools', tokens: 10_000, kind: 'used' },
            { id: 'memory_files', tokens: 4_000, kind: 'used' },
            { id: 'messages', tokens: 30_000, kind: 'used' },
          ],
        },
      },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 40, resetsAt: '2026-12-31T10:00:00.000Z' },
        { kind: 'seven_day', percentUsed: 15, resetsAt: '2027-01-05T10:00:00.000Z' },
      ],
    })
    expect(await views.usage(SESSION)).toEqual({
      parts: [
        { kind: 'messages', tokens: 30_000 },
        { kind: 'tools', tokens: 10_000 },
        { kind: 'system', tokens: 6_000 },
        { kind: 'memory', tokens: 4_000 },
      ],
      limits: [
        { minutes: 300, percent: 40, resets: resetsFive },
        { minutes: 10_080, percent: 15, resets: resetsSeven },
      ],
      cost: 1.25,
    })
  })
})
