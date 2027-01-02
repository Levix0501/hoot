// The chat view of a Pi session from end to end: what Hoot's extension for
// Pi does for it (resources/pi-extension/chat-view.ts) and Hoot's side of it,
// through the server they talk over, with stand-ins for Pi and the window.
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, describe, expect, it } from 'vitest'
import {
  followChat,
  inBatches,
  rowsOf,
  type PiChatApi,
  type PiChatContext,
  type PiEntry,
  type PiMessage,
} from '../../../resources/pi-extension/chat-view'
import {
  EMPTY_CHAT_VIEW,
  withChatViewEvent,
  type ChatViewContent,
  type ChatViewEvent,
  type ChatViewRow,
} from '../../shared/chat-view'
import { HootServer } from '../hoot-cli/hoot-server'
import { startTestHoot, type TestHoot } from '../hoot-cli/test-support'

const SESSION = 'gamma-session'

const ends: Array<() => unknown> = []

afterEach(async () => {
  for (const end of ends.splice(0).toReversed()) await end()
})

/** Hoot as it runs, with the window it tells. */
async function startHoot() {
  let content: ChatViewContent = EMPTY_CHAT_VIEW
  const told: ChatViewEvent[] = []
  const frames: ChatViewContent[] = []
  const hoot: TestHoot = await startTestHoot((_id, events) => {
    content = events.reduce(withChatViewEvent, content)
    told.push(...events)
    frames.push(content)
  })
  ends.push(() => hoot.stop())
  const { chatViews: views } = hoot
  return {
    ...hoot,
    told,
    /** The chat after each time the window was told something, which is what it draws. */
    frames,
    content: () => content,
    texts: () => (content.rows ?? []).map(({ role, text }) => `${role}: ${text}`),
    state: () => views.list()[SESSION] ?? null,
    send: (text: string) => views.send(SESSION, text),
    stopTurn: () => views.stop(SESSION),
  }
}

type Hoot = Awaited<ReturnType<typeof startHoot>>

const user = (text: string): PiMessage => ({ role: 'user', content: [{ type: 'text', text }] })
const answer = (text: string, more: Partial<PiMessage> = {}): PiMessage => ({
  role: 'assistant',
  content: [{ type: 'text', text }],
  ...more,
})

/**
 * A stand-in for Pi with Hoot's extension, as far as that sees of it: the
 * conversation, the input box, and an agent that does what a test has it do.
 */
function startPi(hoot: { socket: string }, mode = 'tui') {
  type Handler = (event: unknown, context: PiChatContext) => void
  type Command = Parameters<PiChatApi['registerCommand']>[1]
  const handlers = new Map<string, Handler[]>()
  /** The commands of Hoot's extension. */
  const own = new Map<string, Command>()
  const entries = new Map<string, PiEntry>()
  /** What the test looks at, and sets. */
  const pi = {
    leaf: null as string | null,
    box: '',
    hasKey: true,
    hasModel: true,
    modelObj: { provider: 'openai', id: 'gpt-5' } as { provider: string; id: string },
    thinking: 'medium' as string,
    contextUsage: { tokens: 40_000, contextWindow: 200_000, percent: 20 } as
      | {
          tokens: number | null
          contextWindow: number
          percent: number | null
        }
      | undefined,
    registered: [] as Array<{ name: string; config: unknown }>,
    /** Whether it sums the conversation up. */
    compacts: false,
    runs: false,
    /** The messages that wait for the agent to read them. */
    waiting: [] as string[],
    /** What it was given, with how many pictures. */
    given: [] as string[],
    compactions: [] as Array<string | undefined>,
    commands: [
      { name: 'hello', description: 'Say hello', source: 'extension' },
      { name: 'greet', source: 'prompt' },
      { name: 'skill:probing', description: 'How to probe', source: 'skill' },
    ],
  }
  const context: PiChatContext = {
    mode,
    cwd: import.meta.dirname,
    get model() {
      return pi.hasModel ? pi.modelObj : undefined
    },
    modelRegistry: {
      hasConfiguredAuth: () => pi.hasKey,
      find: (provider: string, id: string) => ({ provider, id }),
    },
    getContextUsage: () => pi.contextUsage,
    sessionManager: { getLeafId: () => pi.leaf, getEntry: (id) => entries.get(id) },
    ui: {
      getEditorText: () => pi.box,
      setEditorText: (text) => void (pi.box = text),
      setStatus: () => {},
    },
    isIdle: () => !pi.runs && !pi.compacts,
    hasPendingMessages: () => pi.waiting.length > 0,
    abort: () => {
      pi.box = [...pi.waiting.splice(0), pi.box].filter((text) => text.trim() !== '').join('\n\n')
      setImmediate(() => (pi.compacts ? endCompaction() : stopped()))
    },
    compact: ({ customInstructions }) => {
      pi.compactions.push(customInstructions)
      pi.compacts = true
      emit('session_before_compact')
    },
  }
  const emit = (event: string, given: object = {}) => {
    for (const handler of handlers.get(event) ?? []) handler(given, context)
  }
  const append = (entry: Omit<PiEntry, 'id' | 'parentId'>) => {
    const id = `e${entries.size + 1}`
    entries.set(id, { ...entry, id, parentId: pi.leaf })
    pi.leaf = id
    return id
  }
  /** A message as it comes into the conversation: once Pi's extensions know of it. */
  const add = (message: PiMessage) => {
    emit('message_start', { message })
    emit('message_end', { message })
    return append({ type: 'message', message })
  }
  const begin = (text: string) => {
    pi.runs = true
    emit('agent_start')
    add(user(text))
  }
  const end = () => {
    pi.runs = false
    emit('agent_settled')
  }
  const stopped = () => {
    if (!pi.runs) return
    add(answer('', { stopReason: 'aborted' }))
    end()
  }
  const endCompaction = (summary?: string) => {
    if (summary !== undefined) append({ type: 'compaction', summary })
    // Nothing is told of its end.
    pi.compacts = false
  }
  /** Takes a message in, as from its input box or an extension. */
  const take = (text: string) => {
    if (pi.compacts) throw new Error('Cannot submit a prompt while compaction is in progress.')
    emit('input', { text, ...(pi.runs && { streamingBehavior: 'steer' }) })
    if (pi.runs) pi.waiting.push(text)
    else if (pi.hasKey) begin(text)
  }
  /** Goes to an entry, as Pi before 1.8.0, which stays where it is with the last. */
  const navigateTree = async (id: string) => {
    if (pi.runs || pi.compacts) throw new Error('Wait for the current response to finish.')
    if (id === pi.leaf) return
    const { parentId, message } = entries.get(id)!
    pi.leaf = message?.role === 'user' ? parentId : id
    if (message?.role === 'user') pi.box ||= 'What was said there'
    emit('session_tree')
  }
  const api: PiChatApi = {
    on: (event, handler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler as Handler])
    },
    getCommands: () => [
      ...pi.commands,
      ...[...own.keys()].map((name) => ({ name, source: 'extension' })),
    ],
    registerCommand: (name, command) => void own.set(name, command),
    getThinkingLevel: () => pi.thinking,
    setThinkingLevel: (level) => {
      pi.thinking = level
      emit('thinking_level_select', { thinkingLevel: level })
    },
    setModel: async (model) => {
      const ref = model as { provider?: unknown; id?: unknown }
      pi.modelObj = { provider: String(ref.provider ?? ''), id: String(ref.id ?? '') }
      emit('model_select', { model: pi.modelObj })
      return true
    },
    registerProvider: (name, config) => {
      pi.registered.push({ name, config })
    },
    sendUserMessage: (content) => {
      const pieces = typeof content === 'string' ? [{ type: 'text', text: content }] : content
      const text = pieces.flatMap((piece) => ('text' in piece ? [piece.text] : [])).join('\n')
      const command = own.get(text.slice(1))
      if (command !== undefined) return void command.handler('', { navigateTree })
      pi.given.push(`${text}${' (picture)'.repeat(pieces.length - 1)}`)
      if (!text.startsWith('/hello')) setImmediate(() => take(text))
    },
  }
  followChat(api, hoot.socket, SESSION)
  emit('session_start')
  ends.push(() => emit('session_shutdown'))
  return Object.assign(pi, {
    emit,
    append,
    add,
    take,
    end,
    endCompaction,
    /** The agent reads what waits, one message after the other. */
    reads: () => {
      for (const text of pi.waiting.splice(0)) add(user(text))
    },
    /** The model writes `texts`, each one piece after the other, and ends with the message. */
    async writes(...texts: string[]) {
      const content = [{ type: 'text', text: '' }]
      const message: PiMessage = { role: 'assistant', content }
      emit('message_start', { message })
      for (const text of texts) {
        content[0]!.text += text
        emit('message_update', { message })
        await sleep(60)
      }
      emit('message_end', { message })
      append({ type: 'message', message })
    },
  })
}

/** A Hoot and a Pi session in it, connected. */
async function startSession() {
  const hoot = await startHoot()
  const pi = startPi(hoot)
  await expect.poll(hoot.state).not.toBeNull()
  return { hoot, pi, views: hoot.chatViews }
}

/** The same, shown as a chat. */
async function startChat() {
  const session = await startSession()
  session.views.open(SESSION, 400)
  await expect.poll(() => session.hoot.content().rows).not.toBeNull()
  return session
}

const image = (data: string) => ({ type: 'image', data, mimeType: 'image/png' })

/** Whether a text shows in each frame from the first that has it on, in the conversation or on its way there. */
function staysFrom({ frames }: Hoot, text: string): boolean {
  const has = ({ rows, answer: written, queued }: ChatViewContent) =>
    [...(rows ?? []).map((row) => row.text), written?.text ?? '', ...queued].some((each) =>
      each.includes(text),
    )
  const first = frames.findIndex(has)
  return first !== -1 && frames.slice(first).every(has)
}

describe('the conversation', () => {
  it('is told once the window shows it, from its last rows on, and what follows', async () => {
    const { hoot, pi, views } = await startSession()
    for (const text of ['one', 'two', 'three']) pi.add(user(text))
    await sleep(50)
    expect(
      hoot.told.filter(
        ({ type }) =>
          type !== 'available' && type !== 'state' && type !== 'settings' && type !== 'context',
      ),
    ).toEqual([])
    views.open(SESSION, 2)
    await expect.poll(hoot.texts).toEqual(['user: two', 'user: three'])
    expect(hoot.content().earlier).toBe(true)
    pi.add(answer('four'))
    await expect.poll(hoot.texts).toEqual(['user: two', 'user: three', 'assistant: four'])
    views.open(SESSION, 400)
    await expect.poll(() => hoot.texts().length).toBe(4)
    expect(hoot.content().earlier).toBe(false)
  })

  it('has what the model writes as it writes it, and then its row, never both or neither', async () => {
    const { hoot, pi } = await startChat()
    pi.take('Hello')
    await pi.writes('One, ', 'two, ', 'three.')
    pi.end()
    await expect.poll(hoot.texts).toEqual(['user: Hello', 'assistant: One, two, three.'])
    await expect.poll(() => hoot.state()?.status).toBe('idle')
    const drawn = hoot.frames.map(({ rows, answer: written }) => [
      written?.text ?? '',
      (rows ?? []).some(({ text }) => text.startsWith('One')),
    ])
    expect(drawn).toContainEqual(['One,', false])
    expect(drawn).toContainEqual(['One, two,', false])
    expect(drawn.filter(([text, row]) => text !== '' && row)).toEqual([])
    expect(staysFrom(hoot, 'One')).toBe(true)
  })

  it('has what the model thinks and calls as it writes that, then the rows of it, by the same ids', async () => {
    const { hoot, pi } = await startChat()
    const message: PiMessage = { role: 'assistant', content: [] }
    const writes = async (...content: object[]) => {
      Object.assign(message, { content })
      pi.emit('message_update', { message })
      await sleep(60)
    }
    const thinking = { type: 'thinking', thinking: 'Let me see.' }
    pi.take('Look')
    pi.emit('message_start', { message })
    await writes({ type: 'thinking', thinking: 'Let me' })
    await expect.poll(() => hoot.content().thought?.text).toBe('Let me')
    const { id, began } = hoot.content().thought!
    await writes(thinking)
    await writes(thinking, { type: 'text', text: 'I look.' })
    await expect.poll(() => hoot.content().thought?.ended).toBeGreaterThanOrEqual(began!)
    const thought = { ...hoot.content().thought! }
    expect(thought).toMatchObject({ id, text: 'Let me see.', began })
    // The field Pi has last may go on.
    await writes(thinking, call('c1', { command: 'ls', description: 'Li' }))
    await expect.poll(() => hoot.content().calls).toMatchObject([{ input: { command: 'ls' } }])
    const [writing] = hoot.content().calls
    expect(writing).toMatchObject({ id: 'c1', name: 'bash', began: expect.any(Number) })
    pi.emit('message_end', { message })
    pi.append({ type: 'message', message })
    await expect
      .poll(() => hoot.content().rows)
      .toMatchObject([
        { role: 'user' },
        { ...thought, role: 'thought' },
        { role: 'assistant', uses: [{ id: 'c1', began: writing!.began }] },
      ])
    expect(hoot.content()).toMatchObject({ thought: null, answer: null, calls: [] })
    // Neither twice in what the window draws, nor gone from it.
    const drawn = hoot.frames.map(({ rows, thought: thinks, calls }) => [
      Number(thinks !== null) + (rows ?? []).filter(({ role }) => role === 'thought').length,
      calls.length + (rows ?? []).flatMap(({ uses = [] }) => uses).length,
    ])
    for (const which of [0, 1]) {
      const counts = drawn.map((each) => each[which])
      expect(counts.slice(counts.indexOf(1)).every((count) => count === 1)).toBe(true)
    }
  })

  it('has what came of a call while others made with it run, and once', async () => {
    const { hoot, pi } = await startChat()
    pi.take('Both')
    const calls = ['a', 'b'].map((id) => call(id, { command: id }))
    pi.add({ role: 'assistant', content: calls, stopReason: 'toolUse' })
    const result = { content: [{ type: 'text', text: 'done' }] }
    pi.emit('tool_execution_end', { toolCallId: 'a', result, isError: false })
    // One a script made is no call of the model's.
    pi.emit('tool_execution_end', {
      toolCallId: 'a/1',
      parentToolCallId: 'a',
      result,
      isError: false,
    })
    const results = () => (hoot.content().rows ?? []).flatMap((row) => row.results ?? [])
    await expect.poll(results).toMatchObject([{ id: 'a', text: 'done', isError: false }])
    for (const toolCallId of ['a', 'b']) pi.add({ role: 'toolResult', toolCallId, ...result })
    await expect.poll(() => results().map(({ id }) => id)).toEqual(['a', 'a', 'b'])
  })

  it('has which of the files written were not there before', async () => {
    const { hoot, pi } = await startChat()
    pi.take('Write them')
    const paths = [path.basename(import.meta.filename), 'none/new.ts', '~/new.ts']
    for (const [index, given] of paths.entries()) {
      const toolCallId = `w${index}`
      const args = { path: given, content: 'let a' }
      pi.add({ role: 'assistant', content: [call(toolCallId, args)], stopReason: 'toolUse' })
      pi.emit('tool_execution_start', { toolCallId, toolName: 'write', args })
      const result = { content: [{ type: 'text', text: 'Successfully wrote' }] }
      pi.emit('tool_execution_end', { toolCallId, result, isError: false })
      pi.add({ role: 'toolResult', toolCallId, ...result })
    }
    // Those of a script are told with it.
    const nested = {
      toolCallId: 's/1',
      toolName: 'write',
      args: { path: 'new.ts' },
      parentToolCallId: 's',
    }
    pi.emit('tool_execution_start', nested)
    pi.add({ role: 'toolResult', toolCallId: 's', content: [] })
    const results = () => (hoot.content().rows ?? []).flatMap((row) => row.results ?? [])
    await expect.poll(() => results().map(({ id }) => id)).toEqual(['w0', 'w1', 'w2', 's'])
    expect(results().map(({ result }) => result)).toEqual([
      {},
      { newFiles: ['w1'] },
      {},
      { newFiles: ['s/1'] },
    ])
  })

  it('has when each call began and was done, but not how long the user took to answer in one', async () => {
    const { hoot, pi } = await startChat()
    const finish = (toolCallId: string) => {
      const result = { content: [{ type: 'text', text: 'done' }] }
      pi.emit('tool_execution_end', { toolCallId, result, isError: false })
      pi.add({ role: 'toolResult', toolCallId, ...result })
    }
    pi.take('Both')
    pi.add({ role: 'assistant', content: [call('a', {})], stopReason: 'toolUse' })
    finish('a')
    pi.add({ role: 'assistant', content: [call('b', {})], stopReason: 'toolUse' })
    pi.emit('ui_prompt_start', { kind: 'confirm' })
    await sleep(20)
    const answered = Date.now()
    pi.emit('ui_prompt_end')
    finish('b')
    const results = () => (hoot.content().rows ?? []).flatMap((row) => row.results ?? [])
    await expect.poll(() => results().map(({ id }) => id)).toEqual(['a', 'b'])
    const [first, second] = results()
    const times = [first!.began, first!.ended, answered, second!.began, second!.ended]
    expect(times).toEqual(times.map(() => expect.any(Number)))
    expect(times.toSorted((a, b) => a! - b!)).toEqual(times)
  })

  it('has the pictures a tool gave back, each once it is asked for', async () => {
    const { hoot, pi, views } = await startChat()
    const read = { content: [{ type: 'text', text: 'Read image file' }, image('AAEC')] }
    const shows = async (id: string, index = 0) => {
      const picture = await views.picture(SESSION, id, index)
      return picture === null ? null : [picture.type, ...picture.bytes]
    }
    const png = ['image/png', 0, 1, 2]
    const told = () =>
      (hoot.content().rows ?? [])
        .flatMap((row) => row.results ?? [])
        .map(({ id, pictures }) => [id, pictures])
    pi.take('Look')
    pi.add({ role: 'assistant', content: [call('a', {}), call('b', {})], stopReason: 'toolUse' })
    // Done, while the others that were made with it run.
    pi.emit('tool_execution_end', { toolCallId: 'a', result: read, isError: false })
    await expect.poll(told).toEqual([['a', 1]])
    expect(await shows('a')).toEqual(png)
    // Told of, right before the conversation has it.
    const message: PiMessage = { role: 'toolResult', toolCallId: 'a', ...read }
    pi.emit('message_start', { message })
    pi.emit('message_end', { message })
    expect(await shows('a')).toEqual(png)
    pi.append({ type: 'message', message })
    const long = { content: [image('x'.repeat(7_000_001))] }
    pi.add({ role: 'toolResult', toolCallId: 'b', ...long })
    pi.add(answer('Two pictures.'))
    expect(await shows('a')).toEqual(png)
    expect([await shows('a', 1), await shows('b'), await shows('c')]).toEqual([null, null, null])
    await expect.poll(told).toEqual([
      ['a', 1],
      ['a', 1],
      ['b', 1],
    ])
  })

  it('starts anew on another of its branches, and in another conversation', async () => {
    const { hoot, pi } = await startChat()
    const first = pi.add(user('one'))
    pi.add(answer('two'))
    await expect.poll(() => hoot.texts().length).toBe(2)
    pi.leaf = first
    pi.append({ type: 'branch_summary', summary: 'It said two.' })
    pi.emit('session_tree')
    await expect
      .poll(hoot.texts)
      .toEqual(['user: one', 'notice: Branch summary', 'assistant: It said two.'])

    pi.emit('session_shutdown')
    const next = startPi(hoot)
    await expect.poll(hoot.texts).toEqual([])
    next.add(user('in the new one'))
    await expect.poll(hoot.texts).toEqual(['user: in the new one'])
    // It was there all along.
    expect(hoot.told.filter(({ type }) => type === 'available')).toEqual([
      { type: 'available', tool: 'pi' },
    ])
  })

  it('goes on in a Hoot that starts again', async () => {
    const { hoot, pi, views } = await startChat()
    pi.add(user('one'))
    await expect.poll(hoot.texts).toEqual(['user: one'])
    views.forget(SESSION)
    await hoot.server.stop()
    pi.add(answer('two'))
    const again = new HootServer({
      address: hoot.socket,
      hasSession: () => true,
      chatViews: views,
    } as unknown as ConstructorParameters<typeof HootServer>[0])
    await again.start()
    ends.push(() => again.stop())
    await expect.poll(hoot.state).not.toBeNull()
    views.open(SESSION, 400)
    await expect.poll(hoot.texts).toEqual(['user: one', 'assistant: two'])
  })

  it('is told only of a Pi in a terminal', async () => {
    const hoot = await startHoot()
    const pi = startPi(hoot, 'print')
    pi.take('Hello')
    await sleep(100)
    expect(hoot.state()).toBeNull()
  })
})

describe('what Pi does', () => {
  it('is told with a turn while it runs or sums the conversation up, whether or not the chat shows', async () => {
    const { hoot, pi } = await startSession()
    expect(hoot.state()).toMatchObject({ tool: 'pi', status: 'idle', turn: null, asks: [] })
    pi.take('Hello')
    await expect.poll(() => hoot.state()?.status).toBe('busy')
    const { turn, since } = hoot.state()!
    expect(turn).not.toBeNull()
    // The next begins at once.
    await sleep(5)
    pi.end()
    pi.take('And this')
    await expect.poll(() => hoot.state()?.turn).not.toBe(turn)
    expect(hoot.state()?.since).toBeGreaterThan(since!)
    pi.end()
    await expect.poll(() => hoot.state()).toMatchObject({ status: 'idle', turn: null })
    // Of whose end Pi tells nothing.
    pi.compacts = true
    pi.emit('session_before_compact')
    await expect.poll(() => hoot.state()).toMatchObject({ status: 'busy', compacting: true })
    expect(hoot.state()?.turn).not.toBe(turn)
    pi.endCompaction('All of it.')
    await expect.poll(() => hoot.state()).toMatchObject({ status: 'idle', compacting: false })
  })

  it('is to sum the conversation up in a run too, until that is done, or did not go well', async () => {
    const { hoot, pi } = await startSession()
    pi.take('Hello')
    for (const ended of ['session_compact', 'session_compact_failed', 'agent_start']) {
      pi.emit('session_before_compact')
      await expect.poll(() => hoot.state()?.compacting).toBe(true)
      pi.emit(ended)
      await expect.poll(() => hoot.state()).toMatchObject({ status: 'busy', compacting: false })
    }
  })

  it('waits for the user where an extension asks something, which the terminal alone can answer', async () => {
    const { hoot, pi, views } = await startChat()
    pi.emit('ui_prompt_start', { kind: 'select', title: 'Which color?' })
    await expect
      .poll(() => hoot.state())
      .toMatchObject({ status: 'waiting', waitingFor: 'Which color?' })
    expect(await hoot.send('Hello')).toBe('refused')
    expect(await views.draft(SESSION)).toBeNull()
    expect(await views.setDraft(SESSION, 'Hello')).toBe(false)
    pi.emit('ui_prompt_end')
    await expect.poll(() => hoot.state()).toMatchObject({ status: 'idle', waitingFor: null })
    expect(await views.setDraft(SESSION, 'Hello')).toBe(true)
    expect(await views.draft(SESSION)).toBe('Hello')
    expect(pi).toMatchObject({ box: 'Hello', given: [] })
  })

  it('says why it could not sum the conversation up, unless the user stopped it', async () => {
    const { hoot, pi } = await startChat()
    pi.emit('session_compact_failed', { errorMessage: undefined })
    pi.emit('session_compact_failed', { errorMessage: 'Compaction failed: too short' })
    await expect.poll(hoot.texts).toEqual(['notice: Compaction failed: too short'])
  })
})

describe('a message', () => {
  it('has the agent run, or is read by it as it runs, and shows all the time', async () => {
    const { hoot, pi } = await startChat()
    expect(await hoot.send('Fix the bug')).toBe('sent')
    await expect.poll(hoot.texts).toEqual(['user: Fix the bug'])
    // Not as one that waits.
    expect(hoot.frames.flatMap(({ queued }) => queued)).toEqual([])
    expect(await hoot.send('and test it')).toBe('sent')
    pi.take('typed in the terminal')
    await expect.poll(() => hoot.content().queued).toEqual(['and test it', 'typed in the terminal'])
    pi.reads()
    await expect
      .poll(hoot.texts)
      .toEqual(['user: Fix the bug', 'user: and test it', 'user: typed in the terminal'])
    expect(hoot.content().queued).toEqual([])
    expect(staysFrom(hoot, 'and test it')).toBe(true)
  })

  it('holds a queued send until the turn ends, and Send now gives it to Pi', async () => {
    const { hoot, pi, views } = await startChat()
    expect(await hoot.send('Fix the bug')).toBe('sent')
    await expect.poll(hoot.texts).toEqual(['user: Fix the bug'])
    expect(await views.send(SESSION, 'and test it', 'queue')).toBe('sent')
    await expect.poll(() => hoot.content().queued).toEqual(['and test it'])
    expect(pi.given).toEqual(['Fix the bug'])
    expect(await views.steer(SESSION, 'and test it')).toBe('sent')
    await expect.poll(() => hoot.content().queued).toEqual([])
    expect(pi.given).toEqual(['Fix the bug', 'and test it'])
  })

  it('gives Pi a steered send even while another message is queued', async () => {
    const { hoot, pi, views } = await startChat()
    expect(await hoot.send('Fix the bug')).toBe('sent')
    await expect.poll(hoot.texts).toEqual(['user: Fix the bug'])
    expect(await views.send(SESSION, 'later', 'queue')).toBe('sent')
    await expect.poll(() => hoot.content().queued).toEqual(['later'])
    expect(await views.send(SESSION, 'now please', 'steer')).toBe('sent')
    await expect.poll(() => pi.given).toEqual(['Fix the bug', 'now please'])
    expect(hoot.content().queued).toContain('later')
  })

  it('waits no more once it was taken back in the terminal', async () => {
    const { hoot, pi } = await startChat()
    pi.take('Go')
    await hoot.send('Wait')
    await expect.poll(() => hoot.content().queued).toEqual(['Wait'])
    pi.waiting = []
    await expect.poll(() => hoot.content().queued).toEqual([])
  })

  it('goes with its pictures, but for a command, which names them', async () => {
    const { hoot, pi } = await startChat()
    const picture = path.join(hoot.directory, 'a shot.png')
    fs.writeFileSync(picture, Buffer.from('89504e470d0a1a0a', 'hex'))
    expect(await hoot.send(`Look at this @"${picture}"`)).toBe('sent')
    expect(pi.given).toEqual([`<file name="${picture}"></file>\nLook at this (picture)`])
    pi.end()
    expect(await hoot.send(`/greet @"${picture}"`)).toBe('sent')
    expect(pi.given.at(-1)).toBe(`/greet @"${picture}"`)
    pi.end()
    // Neither what is no picture, nor what is not there.
    const other = path.join(hoot.directory, 'other.png')
    fs.writeFileSync(other, 'text')
    expect(await hoot.send(`This @${other}`)).toBe('refused')
    expect(await hoot.send(`This @${path.join(hoot.directory, 'gone.png')}`)).toBe('refused')
    expect(pi.given).toHaveLength(2)
  })

  it('can call the commands Pi takes as one, which are listed', async () => {
    const { hoot, pi, views } = await startChat()
    expect(await views.commands(SESSION)).toEqual([
      { name: 'compact', description: 'Manually compact the session context' },
      { name: 'hello', description: 'Say hello' },
      { name: 'greet', description: '' },
      { name: 'skill:probing', description: 'How to probe' },
    ])
    expect(await hoot.send('/hello there')).toBe('sent')
    expect(await hoot.send('/skill:probing this')).toBe('sent')
    expect(pi.given).toEqual(['/hello there', '/skill:probing this'])
    pi.end()
    expect(await hoot.send('/compact keep the names')).toBe('sent')
    expect(pi.compactions).toEqual(['keep the names'])
    pi.endCompaction()
  })

  it('is refused where only the terminal knows what to do with it', async () => {
    const { hoot, pi } = await startChat()
    for (const text of ['/model', '/nothing such', '!ls', '!!ls', ' !ls']) {
      expect(await hoot.send(text)).toBe('refused')
    }
    expect(pi.given).toEqual([])
    // A path is no command, nor is an exclamation mark alone.
    for (const text of ['/tmp/a.txt is what I mean', '!']) {
      expect(await hoot.send(text)).toBe('sent')
      pi.end()
    }
  })

  it('is refused where Pi has no model, or no key for it', async () => {
    const { hoot, pi } = await startChat()
    pi.hasModel = false
    expect(await hoot.send('Hello')).toBe('refused')
    expect(pi.given).toEqual([])
    Object.assign(pi, { hasModel: true, hasKey: false })
    expect(await hoot.send('Hello')).toBe('refused')
    expect(pi.given).toEqual(['Hello'])
    expect(hoot.content()).toMatchObject({ rows: [], queued: [] })
  })

  it('waits while Pi sums the conversation up, and then goes, each once, in their order', async () => {
    const { hoot, pi } = await startChat()
    await hoot.send('/compact')
    for (const text of ['one', 'two', 'three']) expect(await hoot.send(text)).toBe('sent')
    await expect.poll(() => hoot.content().queued).toEqual(['one', 'two', 'three'])
    expect(pi.given).toEqual([])
    pi.endCompaction('All of it.')
    await expect.poll(() => pi.waiting).toEqual(['two', 'three'])
    pi.reads()
    await expect
      .poll(hoot.texts)
      .toEqual(['compacted: All of it.', 'user: one', 'user: two', 'user: three'])
    expect(pi.given).toEqual(['one', 'two', 'three'])
    expect(hoot.content().queued).toEqual([])
    expect(['one', 'two', 'three'].every((text) => staysFrom(hoot, text))).toBe(true)
  })

  it('can be taken back until Pi was given it', async () => {
    const { hoot, pi, views } = await startChat()
    pi.take('Go')
    await hoot.send('Wait')
    await expect.poll(() => hoot.content().queued).toEqual(['Wait'])
    expect(hoot.content().retractable).toBe(0)
    expect(await views.retract(SESSION, 'Wait')).toEqual({ isBack: false, rest: '' })
    pi.reads()
    pi.end()

    await hoot.send('/compact')
    for (const text of ['one', 'two', 'one']) await hoot.send(text)
    await expect.poll(() => hoot.content().queued).toEqual(['one', 'two', 'one'])
    expect(hoot.content().retractable).toBe(3)
    expect(await views.retract(SESSION, 'one')).toEqual({ isBack: true, rest: '' })
    expect(hoot.content()).toMatchObject({ queued: ['one', 'two'], retractable: 2 })
    pi.endCompaction()
    await expect.poll(() => pi.waiting).toEqual(['two'])
    expect(pi.given).toEqual(['Wait', 'one', 'two'])
  })

  it('has its pictures as it is taken back', async () => {
    const { hoot, pi, views } = await startChat()
    const picture = path.join(hoot.directory, 'a shot.png')
    fs.writeFileSync(picture, Buffer.from('89504e470d0a1a0a', 'hex'))
    await hoot.send('/compact')
    const message = `Look at this @"${picture}"`
    await hoot.send(message)
    await expect.poll(() => hoot.content().queued).toEqual([message])
    expect(await views.retract(SESSION, message)).toMatchObject({ isBack: true })
    expect(hoot.content().queued).toEqual([])
    pi.endCompaction()
  })
})

describe('stopping', () => {
  it('gives back the messages that waited, and leaves the input box as it was', async () => {
    const { hoot, pi } = await startChat()
    pi.box = 'half a thought'
    await hoot.send('Go')
    expect(await hoot.stopTurn()).toBe('')
    await expect.poll(hoot.texts).toEqual(['user: Go', 'stopped: '])
    expect(pi.box).toBe('half a thought')

    await hoot.send('Go')
    await hoot.send('First')
    await hoot.send('Second')
    await expect.poll(() => hoot.content().queued).toEqual(['First', 'Second'])
    expect(await hoot.stopTurn()).toBe('First\n\nSecond')
    expect(pi.box).toBe('half a thought')
    await expect.poll(() => hoot.content().queued).toEqual([])
    // And there is nothing left to stop.
    await expect.poll(() => hoot.state()?.turn).toBeNull()
    expect(await hoot.stopTurn()).toBe('')
  })

  it('has what an extension asks go, which Pi leaves in its terminal', async () => {
    const { hoot, pi } = await startChat()
    pi.take('Go')
    pi.emit('ui_prompt_start', { kind: 'confirm', title: 'May it?' })
    await expect.poll(() => hoot.state()?.status).toBe('waiting')
    const stopped = hoot.stopTurn()
    await expect.poll(() => hoot.written).toEqual(['\x1b'])
    pi.emit('ui_prompt_end')
    await stopped
    await hoot.send('Go on')
    await hoot.stopTurn()
    expect(hoot.written).toHaveLength(1)
  })

  it('gives back those that waited for Pi to sum the conversation up', async () => {
    const { hoot, pi } = await startChat()
    await hoot.send('/compact')
    await hoot.send('After that')
    await expect.poll(() => hoot.content().queued).toEqual(['After that'])
    expect(await hoot.stopTurn()).toBe('After that')
    await expect.poll(() => hoot.state()?.status).toBe('idle')
    expect(hoot.content().queued).toEqual([])
    expect(pi).toMatchObject({ given: [], box: '' })
  })
})

/** A chat in which the user said two things, with the ids of both. */
async function talked() {
  const chat = await startChat()
  const { hoot, pi } = chat
  const [first] = [pi.add(user('one')), pi.add(answer('1'))]
  const [second] = [pi.add(user('two')), pi.add(answer('2'))]
  await expect.poll(() => hoot.texts().length).toBe(4)
  return { ...chat, first, second }
}

describe('going back', () => {
  it("goes on from before a message of the user's, with the input box as it was", async () => {
    const { hoot, pi, views, first, second } = await talked()
    expect(await views.rewind(SESSION, second)).toBe(true)
    await expect.poll(hoot.texts).toEqual(['user: one', 'assistant: 1'])
    expect(pi.box).toBe('')
    await hoot.send('three')
    await expect.poll(hoot.texts).toEqual(['user: one', 'assistant: 1', 'user: three'])
    pi.end()
    pi.box = 'half a thought'
    expect(await views.rewind(SESSION, first)).toBe(true)
    await expect.poll(hoot.texts).toEqual([])
    expect(pi).toMatchObject({ given: ['three'], box: 'half a thought' })
    // What it does that by is no command for the user.
    const listed = (await views.commands(SESSION)).map(({ name }) => name)
    expect(listed).toEqual(['compact', 'hello', 'greet', 'skill:probing'])
  })

  it('has Pi stop first, at what waits as well', async () => {
    const { hoot, pi, views } = await talked()
    await hoot.send('three')
    await hoot.send('four')
    await expect.poll(() => hoot.content().queued).toEqual(['four'])
    expect(await views.rewind(SESSION, hoot.content().rows!.at(-1)!.id)).toBe(true)
    await expect.poll(() => hoot.texts().length).toBe(4)
    expect(hoot.content().queued).toEqual([])
    expect(pi).toMatchObject({ runs: false, waiting: [], box: '' })
  })

  it('goes back before the last entry too, where Pi before 1.8.0 stays', async () => {
    const { hoot, pi, views } = await talked()
    const last = pi.add(user('three'))
    expect(await views.rewind(SESSION, last)).toBe(true)
    await expect.poll(() => hoot.texts().length).toBe(4)
    expect(pi.box).toBe('')
  })

  it('goes nowhere as an extension asks something, nor from what is not there', async () => {
    const { hoot, pi, views, second } = await talked()
    expect(await views.rewind(SESSION, 'nowhere')).toBe(false)
    pi.emit('ui_prompt_start', { kind: 'select' })
    await expect.poll(() => hoot.state()?.status).toBe('waiting')
    const went = views.rewind(SESSION, second)
    await sleep(100)
    expect(hoot.texts()).toHaveLength(4)
    pi.emit('ui_prompt_end')
    await went
  })
})

/** The rows of an entry that is no more than this. */
const rows = (entry: Partial<PiEntry>): ChatViewRow[] =>
  rowsOf({ type: 'message', id: 'e1', parentId: null, ...entry })

const call = (id: string, input: unknown) => ({
  type: 'toolCall',
  id,
  name: 'bash',
  arguments: input,
})

const longRow = (id: string): ChatViewRow => ({ id, role: 'user', text: 'x'.repeat(400_000) })

describe('the rows of an entry', () => {
  it('are what the model thought, wrote and called, and how its message ended', () => {
    const content = [
      { type: 'thinking', thinking: 'Hm.' },
      { type: 'thinking', thinking: 'secret', redacted: true },
      { type: 'text', text: 'One.\n' },
      { type: 'text', text: 'Two.' },
      call('c1', { command: 'ls' }),
    ]
    const uses = [{ id: 'c1', name: 'bash', input: { command: 'ls' } }]
    const thought = { id: 'e1/thought', role: 'thought', text: 'Hm.' }
    const wrote = { id: 'e1', role: 'assistant', text: 'One.\n\nTwo.', uses }
    expect(rows({ message: { role: 'assistant', content } })).toEqual([thought, wrote])
    // Pi runs none of the calls then.
    expect(rows({ message: { role: 'assistant', content, stopReason: 'aborted' } })).toEqual([
      thought,
      { id: 'e1', role: 'assistant', text: 'One.\n\nTwo.' },
      { id: 'e1/end', role: 'stopped', text: '' },
    ])
    const failed: PiMessage = { role: 'assistant', content: [], stopReason: 'error' }
    expect(rows({ message: { ...failed, errorMessage: '529 overloaded' } })).toEqual([
      { id: 'e1/end', role: 'notice', level: 'error', text: '529 overloaded' },
    ])
    // As Pi before 1.5.1 has some of what the user stopped, in Node and in Bun.
    for (const errorMessage of ['This operation was aborted', 'The operation was aborted.']) {
      expect(rows({ message: { ...failed, errorMessage } })).toEqual([
        { id: 'e1/end', role: 'stopped', text: '' },
      ])
    }
    expect(rows({ message: answer('One, t', { stopReason: 'length' }) })).toEqual([
      { id: 'e1', role: 'assistant', text: 'One, t' },
      {
        id: 'e1/end',
        role: 'notice',
        level: 'error',
        text: 'Response was truncated before completion.',
      },
    ])
    expect(rows({ message: answer(' ') })).toEqual([])
  })

  it('are what came of a call, with what the tool recorded that the chat shows', () => {
    const message: PiMessage = {
      role: 'toolResult',
      toolCallId: 'c1',
      content: [{ type: 'text', text: 'Read image file' }, image('AAEC')],
      details: { patch: '@@ -1 +1 @@', diff: 'left out' },
      nestedCalls: { calls: [{ id: 'c1/1' }] },
      isError: false,
    }
    expect(rows({ message })).toEqual([
      {
        id: 'e1',
        role: 'user',
        text: '',
        results: [
          {
            id: 'c1',
            text: 'Read image file',
            isError: false,
            pictures: 1,
            result: { patch: '@@ -1 +1 @@', calls: [{ id: 'c1/1' }] },
          },
        ],
      },
    ])
  })

  it('are a message of theirs, which the conversation can go back to before', () => {
    expect(rows({ message: { ...user('Hello'), timestamp: 5 } })).toEqual([
      { id: 'e1', role: 'user', text: 'Hello', at: 5, rewinds: true },
    ])
  })

  it('are a command the user ran, and what it printed', () => {
    const ran: PiMessage = { role: 'bashExecution', command: 'ls', output: 'a.ts\n', exitCode: 0 }
    expect(rows({ message: ran })).toEqual([
      { id: 'e1', role: 'user', text: '! ls' },
      { id: 'e1/output', role: 'output', text: 'a.ts' },
    ])
    expect(
      rows({ message: { ...ran, output: '', excludeFromContext: true } }).map(({ text }) => text),
    ).toEqual(['!! ls'])
    expect(rows({ message: { ...ran, exitCode: 2 } })[1]?.text).toBe('a.ts\n(exit 2)')
    expect(rows({ message: { ...ran, output: '', cancelled: true } })[1]?.text).toBe('(cancelled)')
  })

  it('are what an extension shows, and a summary, and nothing for the notes Pi keeps', () => {
    const content = 'Hello, you!'
    expect(rows({ type: 'custom_message', content, display: true })).toEqual([
      { id: 'e1', role: 'assistant', text: content },
    ])
    expect(rows({ type: 'compaction', summary: 'All.' })).toEqual([
      { id: 'e1', role: 'compacted', text: 'All.' },
    ])
    for (const entry of [
      { type: 'custom_message', content, display: false },
      { type: 'model_change' },
      { message: { role: 'system', content } },
    ]) {
      expect(rows(entry)).toEqual([])
    }
  })

  it('are cut where they are long', () => {
    const long = 'x'.repeat(300_000)
    expect(rows({ message: user(long) })[0]?.text).toHaveLength(200_002)
    const [use] = rows({
      message: { role: 'assistant', content: [call('c1', { command: long, list: [long] })] },
    })[0]!.uses!
    const input = use!.input as { command: string; list: string[] }
    expect([input.command.length, input.list[0]!.length]).toEqual([20_002, 20_002])
    // The start and the end of what a tool printed.
    const text = `start${long}end`
    const message = { role: 'toolResult', content: [{ type: 'text', text }] }
    const printed = rows({ message })[0]!.results![0]!.text
    expect([printed.startsWith('start'), printed.endsWith('end'), printed.length]).toEqual([
      true,
      true,
      20_003,
    ])
  })

  it('are told in parts where there is a lot of them', () => {
    const parts = inBatches(['1', '2', '3', '4', '5'].map(longRow))
    expect(parts.map((part) => part.map(({ id }) => id))).toEqual([['1', '2'], ['3', '4'], ['5']])
    expect(inBatches([])).toEqual([[]])
  })
})

describe('settings, context and compact', () => {
  it('reports model, effort and context and applies mid-session changes and compact', async () => {
    const { hoot, pi, views } = await startSession()
    await expect
      .poll(() => hoot.content().settings)
      .toEqual({
        model: { provider: 'openai', id: 'gpt-5' },
        effort: 'medium',
        mode: null,
        modes: [],
      })
    expect(hoot.content().context).toEqual({ percent: 20, tokens: 40_000, window: 200_000 })

    // Change thinking effort mid-session.
    expect(await views.change(SESSION, { effort: 'high' })).toBe(true)
    await expect.poll(() => hoot.content().settings?.effort).toBe('high')
    expect(pi.thinking).toBe('high')

    // Trigger compaction mid-session.
    expect(await views.compact(SESSION)).toBe(true)
    expect(pi.compactions).toHaveLength(1)
  })
})
