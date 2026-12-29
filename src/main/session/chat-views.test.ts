// The chat view of a session from end to end: the plugin Hoot gives Claude
// Code (resources/claude-code-chat-plugin) and Hoot's side of it, with
// stand-ins for Claude Code and the window.
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  inBatches,
  picturesIn,
  rowOf,
  type register as Register,
  type Row,
} from '../../../resources/claude-code-chat-plugin/hooks/chat-view'
import {
  EMPTY_CHAT_VIEW,
  withChatViewEvent,
  type ChatViewContent,
  type ChatViewEvent,
} from '../../shared/chat-view'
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
function startHoot(terminal: () => Terminal | null = () => null) {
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
        if (!views.report(SESSION, chatViewReport.parse(body))) throw new Error('409')
        return {}
      }
      return Promise.race([answer(), gone])
    },
    quit: () => quit.abort(),
  }
}

type Hoot = ReturnType<typeof startHoot>

/** What ends the plugins of a test's sessions. */
const hoots: Array<() => void> = []

afterEach(() => {
  vi.useRealTimers()
  for (const end of hoots.splice(0)) end()
})

interface Listed {
  uuid: string
  role: 'user' | 'assistant'
  text: string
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
  register(((event: string, hook: (...args: unknown[]) => unknown) => {
    hooks.set(event, hook)
  }) as Parameters<typeof Register>[0])

  let rows: Listed[] = []
  let appended = 0
  let requests = 0
  let lost = 0
  const box = { text: '', cursor: 0, aside: '', takesText: true, sendsOnEnter: true }
  const aborted: string[] = []
  const $ = {
    env: { get: async (name: string) => env[name] },
    clock: { sleep: (ms: number) => sleep(ms) },
    http: {
      fetch: async (url: string, init: { body: string; headers: Record<string, string> }) => {
        requests += 1
        expect(init.headers['hoot-session-id']).toBe(SESSION)
        if (url.endsWith('/events') && lost-- > 0) throw new Error('fetch failed')
        const answer = await hoot().answer(url.split('/').at(-1)!, JSON.parse(init.body))
        return { ok: true, text: JSON.stringify(answer) }
      },
    },
    session: {
      messages: async (args: { last: number } | { after: string }) => {
        if ('last' in args) return rows.slice(-args.last)
        const index = rows.findIndex(({ uuid }) => uuid === args.after)
        return index === -1 ? { deny: 'No such message.' } : rows.slice(index + 1)
      },
    },
    prompt: {
      read: async () => ({ text: box.text, cursor: box.cursor }),
      fill: async ({ text, cursor }: { text: string; cursor?: number }) => {
        if (!box.takesText) return { isFilled: false }
        Object.assign(box, { text, cursor: cursor ?? text.length })
        return { isFilled: true, text, cursor: box.cursor }
      },
    },
    turn: { abort: async ({ turnId }: { turnId: string }) => aborted.push(turnId) },
    command: { list: async () => [{ name: 'compact', description: 'Sums up' }, { name: 'clear' }] },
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

  /** Adds a row to the conversation, which is listed once the hooks let it be. */
  const append = async (
    role: 'user' | 'assistant',
    text: string,
    door: string,
    more: Partial<Listed> = {},
  ) => {
    const uuid = `row-${(appended += 1)}`
    const event = { uuid, door, message: { type: role, content: text } }
    await fire('session.append', event, async () => {
      if (door !== 'queue') rows.push({ uuid, role, text, ...more })
    })
  }
  /** Adds a row Claude Code shows but does not list, or one the model alone reads. */
  const appendUnlisted = async (door: string, message: object, content: string) =>
    fire('session.append', {
      uuid: `row-${(appended += 1)}`,
      door,
      message: { ...message, content: [{ type: 'text', text: content }] },
    })
  return {
    box,
    aborted,
    requests: () => requests,
    /** Loses the next request that tells Hoot something. */
    loseNext: () => void (lost = 1),
    start: () => fire('session.start', {}),
    state: (status: string, waitingFor?: string) =>
      fire('session.state', { status, ...(waitingFor && { waitingFor }) }),
    startTurn: (agentId?: string, turnId = 't1') => fire('turn.start', { turnId, agentId }),
    endTurn: (agentId?: string) => fire('turn.complete', { turnId: 't1', agentId }),
    says: (text: string) => append('user', text, 'prompt'),
    /** Something came of the call `id`, of which its tool recorded `result`. */
    gets: (id: string, text: string, result: unknown) =>
      append('user', '', 'tool', { toolResults: [{ tool_use_id: id, text, result }] }),
    async clear() {
      rows = []
      await append('user', '<command-name>/clear</command-name>', 'command')
    },
    /** Sends a message while a turn runs, which waits for the agent to read it. */
    async queue(text: string) {
      await fire('prompt.submit', { text, turnId: 't1', origin: { kind: 'composer' } })
      await append('user', text, 'queue')
    },
    async readQueued(text: string) {
      const message = { type: 'attachment', name: 'queued_command' }
      await appendUnlisted('delivery', message, `The user sent a message:\n${text}`)
      await append('user', text, 'queue')
    },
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
    async writes(pieces: readonly string[], agentId?: string) {
      const stream = (await fire('turn.step', { turnId: 't1', agentId }, async function* () {
        for (const text of pieces) {
          yield { kind: 'text', index: 0, text }
          await sleep(20)
        }
        if (agentId === undefined) await append('assistant', pieces.join(''), 'response')
        return 'stepped'
      } as never)) as AsyncGenerator<unknown, unknown>
      let next = await stream.next()
      while (next.done !== true) next = await stream.next()
      return next.value
    },
    type(data: string) {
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
      if (!text.startsWith('/')) {
        void fire('prompt.submit', { text, origin: { kind: 'composer' } })
      }
    },
  }
}

type ClaudeCode = Awaited<ReturnType<typeof startClaudeCode>>

/** A session in a Hoot, with its plugin connected. */
async function startSession() {
  let claude: ClaudeCode | null = null
  const hoot = startHoot(() => claude)
  claude = await startClaudeCode(() => hoot)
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
    expect(hoot.told.filter(({ type }) => type !== 'state' && type !== 'available')).toEqual([])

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
