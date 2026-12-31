// Hoot's plugin for DeepSeek Harness, which tells Hoot what the harness's
// server for the Agent Client Protocol leaves out: each piece of what the
// model writes, what the harness did to a file, the pictures its tools gave
// back, what it asks the user, the commands it takes, the messages it has yet
// to read, and the conversation a session goes on with. It also makes the one a
// conversation goes on in once the user takes it back. Hoot has the harness
// of each session it starts load it, with `--patch`, beside whatever plugins
// the user has; the harness runs it in its own process, TypeScript and all.
//
// It and the program of Hoot's that started the harness (see
// src/acp/deepseek.ts) tell each other over the channel Node.js gives a
// process started with one. In a harness without such a channel it does
// nothing, and where it no longer fits the harness, the session goes on with
// what the protocol tells alone.

/** What the plugin reads of a message in a conversation. */
interface Message {
  readonly id: string
  readonly content: readonly { readonly type: string; readonly text?: string }[]
  readonly source: { readonly kind: string; readonly form?: string }
}

/** What the plugin reads of what a tool gave back. */
interface ToolMessage {
  readonly toolCallId: string
  readonly content: readonly {
    readonly type: string
    /** A picture's, by which the harness finds it (see `Attachments`). */
    readonly attachment?: unknown
  }[]
}

/** What the plugin reads of something that happened in a conversation. */
interface SessionEvent {
  readonly type: string
  readonly data: unknown
  /** When it did, in milliseconds since the Unix epoch. */
  readonly time: number
}

/** What the plugin reads of an agent, the session's own or one of its subagents. */
interface Agent {
  readonly session: {
    readonly header: {
      readonly id: string
      readonly parentSession?: string
      readonly origin?: string
    }
    readEvents(): Promise<readonly SessionEvent[]>
  }
  /** The messages it has yet to read. */
  readonly inbox: {
    readonly nextTurn: readonly Message[]
    readonly nextStep: readonly Message[]
    /** Tells whether it was still there. */
    remove(id: string): boolean
  }
  readonly status: 'idle' | 'running'
  steer(message: object): void
}

/** What the plugin reads of what a model does as it writes a message. */
interface StreamFrame {
  readonly type: 'start' | 'chunk' | 'end'
  readonly chunk?: { readonly type: string }
  /** What the harness made of it at its end: a message of the conversation, or nothing of that. */
  readonly outcome?: { readonly eventType?: string }
}

/** What the harness asks to be allowed. */
interface ApprovalRequest {
  readonly agent: Agent
  readonly toolName: string
  readonly callId?: string
  readonly reason?: string
  readonly signal?: AbortSignal
}

/** What the harness asks the user, a plan to approve among it. */
interface QuestionsRequest {
  readonly agent?: Agent
  readonly questions: readonly unknown[]
  readonly signal?: AbortSignal
}

/** Where the harness keeps the pictures of its conversations. */
interface Attachments {
  readImage(
    picture: unknown,
  ): Promise<{ readonly data: Uint8Array; readonly ref: { readonly mediaType: string } }>
}

/** Where the harness keeps its conversations. */
interface SessionData {
  open(
    id: string,
    how: { mode: 'read' },
  ): Promise<{
    /** Keeps another that has what happened in this one, up to and with the event at `at`. */
    fork(id: string, from: { at: number }): Promise<{ close(): Promise<void> }>
  }>
}

interface PermissionPresets {
  readonly names: readonly string[]
  current(session: Agent['session']): string
  setPreset?(request: { readonly sessionId: string; readonly preset: string }): unknown
}

/** What the plugin uses of the context the harness gives it. */
interface Context {
  get(service: 'attachments'): Attachments | undefined
  get(service: 'sessionData'): SessionData | undefined
  get(service: 'sessions'): { flush(session: Agent['session']): Promise<unknown> } | undefined
  get(service: 'permissionPresets'): PermissionPresets | undefined
  on(name: string, listener: (...args: never[]) => unknown, options?: { prepend: true }): void
  effect(run: () => () => void): void
  readonly agents: { get(id: string): Agent | undefined }
  readonly commands: {
    list(agent: Agent): readonly { readonly name: string; readonly description: string }[]
    execute(agent: Agent, line: string, files: [], signal: AbortSignal): Promise<unknown>
  }
}

/** What Hoot's program asks of the plugin. */
type Request =
  /** To send a message to an agent that is at work. */
  | { do: 'steer'; session: string; message: string; text: string }
  /** To run a command, such as `/plan`. */
  | { do: 'run'; session: string; line: string }
  /** To take back a message an agent has yet to read, by what it says. */
  | { do: 'retract'; id: number; session: string; text: string }
  | { do: 'commands'; id: number; session: string }
  /** A picture a call gave back, by its place among those. */
  | { do: 'picture'; id: number; session: string; call: string; index: number }
  /** Another conversation like the session's before a message of the user's, by its id. */
  | { do: 'fork'; id: number; session: string; before: string }
  /** Sets the permission preset or plan mode, replying with whether it succeeded. */
  | { do: 'mode'; id: number; session: string; preset?: string; plan?: boolean }
  /** Runs `/compact`, replying with whether it started. */
  | { do: 'compact'; id: number; session: string }
  /** The user's answer to what was asked, in the harness's own terms; none where it was withdrawn. */
  | { do: 'answer'; id: number; answer: unknown }

/** A request that is answered with what it asks for. */
type Wanted = Extract<Request, { id: number; session: string }>

export const name = 'hoot'

export const inject = ['agents', 'commands']

/** The pieces of what the model writes: what it thinks, its answer, and the calls of tools it makes. */
const WRITTEN = new Set(['reasoning-delta', 'text-delta', 'tool-call-delta'])

/** What happens in a conversation that Hoot makes something of; the rest is the harness's own. */
const TOLD =
  /^(?:user\/message|assistant\/message|tool\/(?:call|result)|turn\/(?:start|end)|command\/(?:run|done)|compaction\/(?:start|summary|end)|plan\/mode|permission\/preset|session\/title|llm\/retry)$/

/** How many events of a conversation gone on with are told at once. */
const AT_ONCE = 200
/** The longest picture given to Hoot, in base64: its server takes no more than 8 MB at once. */
const MAX_PICTURE = 7_000_000

function textOf({ content }: Message): string {
  return content.flatMap(({ type, text }) => (type === 'text' && text ? [text] : [])).join('\n')
}

function isFromUser({ source }: Message): boolean {
  return source.kind === 'user'
}

/** The messages of the user's that an agent has yet to read, the first first. */
function unreadBy({ inbox }: Agent): Message[] {
  return [...inbox.nextStep, ...inbox.nextTurn].filter(isFromUser)
}

/** Whether an agent's session is one that Hoot shows, not a subagent's. */
function isShown(agent: Agent): boolean {
  return agent.session.header.origin !== 'subagent'
}

/** Tells Hoot's program something, while it is there. */
function tell(what: object): void {
  if (process.connected) process.send!(what)
}

export function apply(ctx: Context): void {
  if (process.send === undefined) return
  const { agents, commands } = ctx
  /** What waits for the user's answer, by the number Hoot knows it by. */
  const asked = new Map<number, (answer: unknown) => void>()
  let lastAsk = 0
  /** The conversations made here, by their ids: what happened in them Hoot knows. */
  const forks = new Set<string>()

  /**
   * Asks the user, and settles with their answer; `null` once the harness
   * waits for none any more.
   */
  const ask = (what: object, signal: AbortSignal | undefined) =>
    new Promise<unknown>((resolve) => {
      const id = (lastAsk += 1)
      const settle = (answer: unknown) => {
        signal?.removeEventListener('abort', withdraw)
        asked.delete(id)
        resolve(answer)
      }
      const withdraw = () => {
        tell({ told: 'withdrawn', id })
        settle(null)
      }
      asked.set(id, settle)
      signal?.addEventListener('abort', withdraw, { once: true })
      tell({ told: 'asked', id, ...what })
    })

  /** Tells which messages of the user's the agent has yet to read. */
  const tellWaiting = ({ agent }: { agent: Agent }) => {
    if (!isShown(agent)) return
    tell({ told: 'waiting', session: agent.session.header.id, texts: unreadBy(agent).map(textOf) })
  }

  /** What happened, as it is told; only since its version 0.2.3 can the harness make a conversation of another. */
  const told = ({ type, data, time }: SessionEvent) => {
    const rewinds = type === 'user/message' && ctx.get('sessionData') !== undefined
    return { type, data, time, ...(rewinds && { rewinds }) }
  }

  /** Tells which permission presets and plan mode are active for an agent. */
  const tellModes = (agent: Agent, events?: readonly SessionEvent[]) => {
    if (!isShown(agent)) return
    const presets = ctx.get('permissionPresets')
    const listed = presets === undefined ? [] : [...presets.names]
    const preset = presets?.current(agent.session) ?? null
    const hasPlan = commands.list(agent).some(({ name: cmd }) => cmd === 'plan')
    let plan = false
    if (events !== undefined) {
      for (const each of events) {
        if (each.type === 'plan/mode') {
          plan = (each.data as { active?: boolean } | null)?.active === true
        }
      }
    }
    tell({
      told: 'modes',
      session: agent.session.header.id,
      preset,
      presets: listed,
      hasPlan,
      plan,
    })
  }

  ctx.on('agent/created', async ({ agent, source }: { agent: Agent; source: string }) => {
    const session = agent.session.header.id
    if (!isShown(agent) || source === 'startup' || forks.has(session)) return
    const events = (await agent.session.readEvents()).filter(({ type }) => TOLD.test(type))
    for (let at = 0; at < events.length; at += AT_ONCE) {
      tell({ told: 'before', session, events: events.slice(at, at + AT_ONCE).map(told) })
    }
    tell({ told: 'before', session, events: [], all: true })
    tellModes(agent, events)
    tellWaiting({ agent })
  })
  ctx.on('session/event', ({ header }: Agent['session'], event: SessionEvent) => {
    if (header.origin === 'subagent' || !TOLD.test(event.type)) return
    if (event.type === 'permission/preset') {
      const agent = agents.get(header.id)
      if (agent !== undefined) tellModes(agent)
      return
    }
    tell({ told: 'event', session: header.id, event: told(event) })
  })
  ctx.on('agent/status', ({ agent, status }: { agent: Agent; status: string }) => {
    if (isShown(agent)) tell({ told: 'status', session: agent.session.header.id, status })
  })
  ctx.on('agent/assistant-stream', ({ agent, frame }: { agent: Agent; frame: StreamFrame }) => {
    if (!isShown(agent)) return
    const { type, chunk = null, outcome } = frame
    // What it wrote is a message now, which is told as that.
    if (outcome?.eventType === 'assistant/message') return
    if (type === 'chunk' && !WRITTEN.has(chunk?.type ?? '')) return
    tell({ told: 'written', session: agent.session.header.id, piece: chunk })
  })
  ctx.on('agent/inbox/inserted', ({ agent }: { agent: Agent }) => {
    // An agent at rest begins with it at once.
    if (agent.status === 'running') tellWaiting({ agent })
  })
  ctx.on('agent/inbox/claimed', tellWaiting)
  ctx.on('agent/inbox/discarded', ({ agent, message }: { agent: Agent; message: Message }) => {
    if (isShown(agent) && isFromUser(message)) {
      tell({ told: 'discarded', session: agent.session.header.id, text: textOf(message) })
    }
    tellWaiting({ agent })
  })

  // Before the protocol's server, which does not tell the client why the
  // harness asks. Subagents ask nothing: what would need it is denied them.
  ctx.on(
    'approval/request',
    async ({ agent, toolName, callId, reason, signal }: ApprovalRequest) => {
      const answer = await ask(
        {
          kind: 'approval',
          session: agent.session.header.id,
          tool: toolName,
          call: callId ?? null,
          given: callId === undefined ? null : await givenTo(agent, callId),
          reason: reason ?? '',
        },
        signal,
      )
      return answer ?? 'cancelled'
    },
    { prepend: true },
  )
  ctx.on('user-questions/request', async ({ agent, questions, signal }: QuestionsRequest) => {
    const answer = await ask(
      { kind: 'questions', session: agent?.session.header.id ?? null, questions },
      signal,
    )
    if (answer === null) throw new Error('The user did not answer.')
    return answer
  })

  /** Makes a conversation like an agent's before a message, and gives its id; `null` where there is no such message. */
  const fork = async ({ session }: Agent, before: string): Promise<string | null> => {
    const at = lastBefore(await session.readEvents(), before)
    if (at === null) return null
    // Of what happened it takes what is stored.
    await ctx.get('sessions')!.flush(session)
    const stored = await ctx.get('sessionData')!.open(session.header.id, { mode: 'read' })
    const id = crypto.randomUUID()
    forks.add(id)
    await (await stored.fork(id, { at })).close()
    return id
  }

  /** What is asked for of the agent of a session; `null` where there is none. */
  const wanted = async (agent: Agent | undefined, request: Wanted): Promise<unknown> => {
    if (agent === undefined) return null
    if (request.do === 'picture') return pictureOf(ctx.get('attachments'), agent, request)
    if (request.do === 'fork') return fork(agent, request.before)
    if (request.do === 'retract') {
      const message = unreadBy(agent).findLast((each) => textOf(each) === request.text)
      return message !== undefined && agent.inbox.remove(message.id)
    }
    if (request.do === 'mode') {
      const signal = new AbortController().signal
      if (request.plan === true) {
        await commands.execute(agent, '/plan', [], signal)
        return true
      }
      if (request.plan === false) {
        await commands.execute(agent, '/plan off', [], signal)
      }
      if (request.preset !== undefined) {
        const presets = ctx.get('permissionPresets')
        if (presets?.setPreset !== undefined) {
          presets.setPreset({ sessionId: agent.session.header.id, preset: request.preset })
        } else {
          await commands.execute(agent, `/permission ${request.preset}`, [], signal)
        }
        tellModes(agent)
      }
      return true
    }
    if (request.do === 'compact') {
      void commands.execute(agent, '/compact', [], new AbortController().signal).catch(() => {})
      return true
    }
    const listed = commands.list(agent)
    return listed.map(({ name: command, description }) => ({ name: command, description }))
  }

  const listen = (request: Request) => {
    if (request.do === 'answer') return asked.get(request.id)?.(request.answer)
    const agent = agents.get(request.session)
    if ('id' in request) {
      const reply = (value: unknown) => tell({ told: 'reply', id: request.id, value })
      return wanted(agent, request).then(reply, () => reply(null))
    }
    if (agent === undefined) return
    if (request.do === 'steer') {
      return agent.steer({
        id: request.message,
        role: 'user',
        content: [{ type: 'text', text: request.text }],
        source: { kind: 'user' },
      })
    }
    // What came of it is among what is told of the conversation.
    commands.execute(agent, request.line, [], new AbortController().signal).catch(() => {})
  }
  process.on('message', listen)
  // The channel alone does not keep the harness running once Hoot's program is gone.
  process.channel?.unref()
  ctx.effect(() => () => {
    process.off('message', listen)
    for (const settle of asked.values()) settle(null)
  })
  tell({ told: 'ready' })
}

/**
 * Where a conversation is before a message: the last thing that happened
 * before the step the agent reads it in, so that it does not wait to be read
 * any more, or what that step reads before it.
 */
function lastBefore(events: readonly SessionEvent[], message: string): number | null {
  const at = events.findIndex(
    ({ type, data }) => type === 'user/message' && (data as Message).id === message,
  )
  const start = events.slice(0, Math.max(0, at)).findLastIndex(({ type }) => type === 'step/start')
  if (start < 1) return null
  const earlier = events
    .slice(start, at)
    // What the harness says of the state of things it says anew.
    .findLastIndex(
      ({ type, data }) => type === 'user/message' && (data as Message).source.form !== 'snapshot',
    )
  return earlier === -1 ? start - 1 : start + earlier
}

/** The picture at `index` of those a call of a tool gave back; `null` where it is not there, or too long. */
async function pictureOf(
  attachments: Attachments | undefined,
  agent: Agent,
  { call, index }: { call: string; index: number },
): Promise<{ type: string; data: string } | null> {
  const results = (await agent.session.readEvents()).flatMap(({ type, data }) =>
    type === 'tool/result' ? [(data as { message: ToolMessage }).message] : [],
  )
  const { content = [] } = results.findLast(({ toolCallId }) => toolCallId === call) ?? {}
  const picture = content.filter(({ type }) => type === 'image')[index]
  if (picture === undefined || attachments === undefined) return null
  const { data, ref } = await attachments.readImage(picture.attachment)
  const written = Buffer.from(data).toString('base64')
  return written.length > MAX_PICTURE ? null : { type: ref.mediaType, data: written }
}

/** What a call of a tool was given, by its id in the conversation of its agent; `null` where it is not there. */
async function givenTo(agent: Agent, callId: string): Promise<unknown> {
  const call = (await agent.session.readEvents()).findLast(
    ({ type, data }) => type === 'tool/call' && (data as { callId?: string }).callId === callId,
  )
  return call === undefined ? null : (call.data as { arguments: string }).arguments
}
