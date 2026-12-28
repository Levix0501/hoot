import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import type {
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewCommand,
  ChatViewEvent,
  ChatViewSendResult,
} from '../../shared/chat-view'
import { claudeDecision } from '../../shared/claude-conversation'
import type { ChatViewState } from '../../shared/ipc'

/**
 * What the plugin of a session's chat view asks for (see `NextRequest` in
 * resources/claude-code-chat-plugin/hooks/chat-view.ts). A session goes on
 * with the plugin it started with as Hoot is updated, so what a request has
 * more than these is left out.
 */
export const chatViewNextRequest = z.object({
  connection: z.number().int().nullable(),
  view: z.number().int().nullable(),
  reply: z.object({ id: z.number().int(), value: z.unknown() }).optional(),
})

const row = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant', 'notice']),
  text: z.string(),
  uses: z.array(z.object({ id: z.string(), name: z.string(), input: z.unknown() })).optional(),
  results: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        isError: z.boolean(),
        result: z.unknown().optional(),
      }),
    )
    .optional(),
})

/** What the plugin tells of the session. */
export const chatViewReport = z.object({
  connection: z.number().int(),
  view: z.number().int().nullable(),
  events: z.array(
    z.discriminatedUnion('type', [
      z.object({
        type: z.literal('state'),
        // One Hoot does not know is something it does.
        status: z.enum(['busy', 'waiting', 'idle']).catch('busy'),
        waitingFor: z.string().nullable(),
        turn: z.string().nullable(),
      }),
      z.object({
        type: z.literal('rows'),
        rows: z.array(row),
        reset: z.boolean(),
        earlier: z.boolean(),
      }),
      z.object({
        type: z.literal('answer'),
        id: z.number().int().nullable(),
        from: z.number().int().nonnegative(),
        text: z.string(),
      }),
      z.object({ type: z.literal('queued'), texts: z.array(z.string()) }),
    ]),
  ),
})

/**
 * What a hook of Claude Code's `PermissionRequest` is given of what it asks,
 * and whether the session may skip permissions (see `claudeDecision`).
 */
export const chatViewAskRequest = z.object({
  skips: z.boolean(),
  input: z.object({
    tool_name: z.string(),
    tool_input: z.record(z.string(), z.unknown()).optional(),
    permission_suggestions: z.array(z.unknown()).optional(),
    agent_type: z.string().optional(),
  }),
})

export type ChatViewNextRequest = z.infer<typeof chatViewNextRequest>
export type ChatViewReport = z.infer<typeof chatViewReport>
export type ChatViewAskRequest = z.infer<typeof chatViewAskRequest>

/** Something the plugin is to do, whose outcome comes with its next request. */
type Command = { id: number } & (
  | { do: 'fill'; text: string; cursor?: number }
  | { do: 'read' }
  | { do: 'abort'; turn: string }
  | { do: 'commands' }
)

/** What the plugin is answered. */
export interface ChatViewNextAnswer {
  connection: number
  view: { id: number; rows: number } | null
  command?: Command
  /** Another took this one's place, as when Claude Code loaded it again. */
  stop?: true
}

/** How long a request of the plugin's waits for something to do. */
const WAIT_MS = 25_000
/** How long a plugin that asks for nothing more is taken to be there still. */
const GONE_MS = 10_000
/** How long the plugin may take to do something. */
const COMMAND_MS = 8_000
/** Between a text put into the input box and the Enter that sends it, so that the two do not come as one paste. */
const ENTER_DELAY_MS = 50
/** When to look whether Claude Code sent the text, after the Enter. */
const SENT_CHECKS_MS = [100, 200, 400, 800]
/** How long a turn may take to stop on Escape. */
const STOP_MS = 400

/** What a session's input box has, and how many messages were sent from it so far. */
const inputBox = z.object({ text: z.string(), submitted: z.number() })
type InputBox = z.infer<typeof inputBox>

/** A plugin that is connected, for its session. */
interface Link extends Omit<ChatViewState, 'asks'> {
  connection: number
  /** Its request that waits for something to do, with the view it feeds. */
  request: { view: number | null; answer(next: ChatViewNextAnswer): void } | null
  commands: Command[]
  /** What waits for the outcome of a command, by its id. */
  replies: Map<number, (value: unknown) => void>
  gone: NodeJS.Timeout | null
}

/** Something Claude Code asks, whose hook waits for the user's answer. */
interface PendingAsk {
  ask: ChatViewAsk
  /** Gives the hook the user's answer; `null` leaves it to the terminal. */
  settle(answer: ChatViewAnswer | null): void
}

export interface ChatViewsOptions {
  /** Types into a session's terminal, as the user would. */
  write(sessionId: string, data: string): void
  /** A text is in the session's input box as if typed there, about to be sent. */
  typed(sessionId: string, text: string): void
  /** Tells the window of a session's chat view, what happened at once in one go. */
  tell(sessionId: string, events: ChatViewEvent[]): void
}

/**
 * The chat views of the sessions, each between the plugin that runs in its
 * session's Claude Code and the window: the plugin asks over and over what
 * to do, and tells of the conversation while the window shows it; the
 * messages the user writes there go into Claude Code's own input box, and
 * are sent with Enter, as if typed in the terminal; and what Claude Code
 * asks to be allowed waits, in a hook, for an answer from there, while its
 * terminal asks the same.
 */
export class ChatViews {
  private readonly links = new Map<string, Link>()
  /** The views the window shows, by their sessions. */
  private readonly views = new Map<string, { id: number; rows: number }>()
  private readonly asks = new Map<string, PendingAsk[]>()
  /** The last number given to a connection, a view, a command or an ask. */
  private lastId = 0

  constructor(private readonly options: ChatViewsOptions) {}

  /** The sessions that can be shown as a chat now, with what each does. */
  list(): Record<string, ChatViewState> {
    return Object.fromEntries(
      [...this.links].map(([sessionId, { status, waitingFor, turn }]) => [
        sessionId,
        { status, waitingFor, turn, asks: this.asksOf(sessionId) },
      ]),
    )
  }

  /** Answers the plugin of a session once there is something to do, or after a while. */
  async next(
    sessionId: string,
    request: ChatViewNextRequest,
    closed: AbortSignal,
  ): Promise<ChatViewNextAnswer> {
    const before = this.links.get(sessionId)
    const { connection } = request
    if (before !== undefined && connection !== null && connection !== before.connection) {
      return { connection, view: null, stop: true }
    }
    const connects = before === undefined || connection === null
    const link = connects ? this.connect(sessionId, before) : before
    if (link.gone !== null) clearTimeout(link.gone)
    link.gone = null
    if (request.reply !== undefined) link.replies.get(request.reply.id)?.(request.reply.value)
    // It gives up on one that waits as it sends another.
    link.request?.answer({ connection: link.connection, view: this.viewOf(sessionId) })
    const answer = await new Promise<ChatViewNextAnswer>((resolve) => {
      const nothing = () => done({ connection: link.connection, view: this.viewOf(sessionId) })
      const timer = setTimeout(nothing, WAIT_MS)
      const done = (next: ChatViewNextAnswer) => {
        clearTimeout(timer)
        closed.removeEventListener('abort', nothing)
        if (link.request?.answer === done) link.request = null
        resolve(next)
      }
      link.request = { view: request.view, answer: done }
      closed.addEventListener('abort', nothing, { once: true })
      // One that connects learns its number at once.
      if (connects || closed.aborted) nothing()
      else this.answerPlugin(sessionId, link)
    })
    if (this.links.get(sessionId) === link && link.request === null) {
      link.gone = setTimeout(() => this.disconnect(sessionId, link), GONE_MS)
    }
    return answer
  }

  /** Takes what the plugin of a session tells of it; false where it is not the one connected. */
  report(sessionId: string, { connection, view, events }: ChatViewReport): boolean {
    const link = this.links.get(sessionId)
    if (link?.connection !== connection) return false
    const shown = view !== null && view === this.views.get(sessionId)?.id
    const told = events.filter(({ type }) => type === 'state' || shown)
    for (const event of told) if (event.type === 'state') this.changed(sessionId, link, event)
    if (told.length > 0) this.options.tell(sessionId, told)
    return true
  }

  /**
   * Waits for the user's answer to what Claude Code asks, as its hook's
   * output; `null` once it is answered in the terminal, and at once in a
   * session without a chat view.
   */
  async ask(
    sessionId: string,
    { input, skips }: ChatViewAskRequest,
    closed: AbortSignal,
  ): Promise<unknown> {
    if (!this.links.has(sessionId) || closed.aborted) return null
    const ask: ChatViewAsk = {
      id: (this.lastId += 1),
      tool: input.tool_name,
      input: input.tool_input ?? {},
      agent: input.agent_type ?? null,
      suggestions: input.permission_suggestions ?? [],
    }
    return new Promise((resolve) => {
      const nothing = () => pending.settle(null)
      const pending: PendingAsk = {
        ask,
        settle: (answer) => {
          closed.removeEventListener('abort', nothing)
          this.setAsks(
            sessionId,
            (this.asks.get(sessionId) ?? []).filter((other) => other !== pending),
          )
          resolve(answer === null ? null : claudeDecision(ask, answer, skips))
        },
      }
      closed.addEventListener('abort', nothing, { once: true })
      this.setAsks(sessionId, [...(this.asks.get(sessionId) ?? []), pending])
    })
  }

  /** The window shows a session's chat, or asks for more of it: from its last `rows` rows on. */
  open(sessionId: string, rows: number): void {
    this.views.set(sessionId, { id: (this.lastId += 1), rows })
    this.wake(sessionId)
  }

  /** The window shows the session's chat no more. */
  close(sessionId: string): void {
    this.views.delete(sessionId)
    this.wake(sessionId)
  }

  /** The text in a session's input box; `null` where it cannot be read. */
  async draft(sessionId: string): Promise<string | null> {
    return (await this.box(sessionId))?.text ?? null
  }

  /** Puts a text in a session's input box in place of what it has, and tells whether it took it. */
  async setDraft(sessionId: string, text: string): Promise<boolean> {
    return (await this.fill(sessionId, text)) !== null
  }

  /** Sends a message, as typed into the session's input box. */
  async send(sessionId: string, text: string): Promise<ChatViewSendResult> {
    // With the caret at its start: after the name of a file Enter completes that, and after a backslash it starts a new line.
    const filled = await this.fill(sessionId, text, 0)
    if (filled === null) return 'refused'
    await sleep(ENTER_DELAY_MS)
    this.options.typed(sessionId, text)
    this.options.write(sessionId, '\r')
    for (const wait of SENT_CHECKS_MS) {
      await sleep(wait)
      const box = await this.box(sessionId)
      // One that has something in it can have given back what the user had put aside there.
      if (box === null || box.text === '' || box.submitted > filled.submitted) return 'sent'
    }
    return 'unsent'
  }

  /** Stops the turn that runs, as Escape does in the terminal; one that does not end by it is ended. */
  async stop(sessionId: string): Promise<void> {
    const turn = this.links.get(sessionId)?.turn ?? null
    if (turn === null) return
    this.options.write(sessionId, '\x1b')
    await sleep(STOP_MS)
    // Not one that has begun since, as of a message that waited for this one's end.
    if (this.links.get(sessionId)?.turn !== turn) return
    await this.command(sessionId, { do: 'abort', turn })
  }

  /** Gives Claude Code the user's answer to what it asked. */
  answer(sessionId: string, askId: number, answer: ChatViewAnswer): void {
    this.asks
      .get(sessionId)
      ?.find(({ ask }) => ask.id === askId)
      ?.settle(answer)
  }

  /** The commands a session takes as messages that start with a slash. */
  async commands(sessionId: string): Promise<ChatViewCommand[]> {
    const listed = z
      .array(z.object({ name: z.string(), description: z.string().catch('') }))
      .safeParse(await this.command(sessionId, { do: 'commands' }))
    return listed.success ? listed.data : []
  }

  /** The session ended, or is gone. */
  forget(sessionId: string): void {
    this.views.delete(sessionId)
    const link = this.links.get(sessionId)
    if (link !== undefined) this.disconnect(sessionId, link)
  }

  /** What is in a session's input box; `null` where it cannot be read. */
  private async box(sessionId: string): Promise<InputBox | null> {
    return inputBox.safeParse(await this.command(sessionId, { do: 'read' })).data ?? null
  }

  /** Puts a text in a session's input box, with the caret at `cursor` or its end; `null` where the box takes none. */
  private async fill(sessionId: string, text: string, cursor?: number): Promise<InputBox | null> {
    const filled = await this.command(sessionId, {
      do: 'fill',
      text,
      ...(cursor !== undefined && { cursor }),
    })
    return inputBox.extend({ isFilled: z.literal(true) }).safeParse(filled).data ?? null
  }

  private viewOf(sessionId: string): { id: number; rows: number } | null {
    return this.views.get(sessionId) ?? null
  }

  private asksOf(sessionId: string): ChatViewAsk[] {
    return (this.asks.get(sessionId) ?? []).map(({ ask }) => ask)
  }

  private setAsks(sessionId: string, asks: PendingAsk[]): void {
    if (asks.length === 0) this.asks.delete(sessionId)
    else this.asks.set(sessionId, asks)
    this.options.tell(sessionId, [{ type: 'asks', asks: this.asksOf(sessionId) }])
  }

  /** Leaves what Claude Code asked to its terminal. */
  private release(sessionId: string): void {
    for (const pending of this.asks.get(sessionId) ?? []) pending.settle(null)
  }

  /** A plugin connected, in place of the one that was, if any. */
  private connect(sessionId: string, before: Link | undefined): Link {
    const link: Link = {
      connection: (this.lastId += 1),
      status: 'idle',
      waitingFor: null,
      turn: null,
      request: null,
      commands: [],
      replies: new Map(),
      gone: null,
    }
    this.links.set(sessionId, link)
    if (before === undefined) this.options.tell(sessionId, [{ type: 'available', available: true }])
    else this.drop(before)
    return link
  }

  private disconnect(sessionId: string, link: Link): void {
    if (this.links.get(sessionId) !== link) return
    this.links.delete(sessionId)
    this.drop(link)
    this.release(sessionId)
    this.options.tell(sessionId, [{ type: 'available', available: false }])
  }

  /** Ends what waits for a plugin that is gone. */
  private drop(link: Link): void {
    if (link.gone !== null) clearTimeout(link.gone)
    link.request?.answer({ connection: link.connection, view: null, stop: true })
    for (const reply of link.replies.values()) reply(null)
  }

  private changed(
    sessionId: string,
    link: Link,
    { status, waitingFor, turn }: Omit<ChatViewState, 'asks'>,
  ): void {
    // Whatever it waited for was answered: here, or in the terminal, whose hooks wait on.
    if (link.status === 'waiting' && status !== 'waiting') this.release(sessionId)
    Object.assign(link, { status, waitingFor, turn })
  }

  private wake(sessionId: string): void {
    const link = this.links.get(sessionId)
    if (link !== undefined) this.answerPlugin(sessionId, link)
  }

  /** Answers the plugin's request that waits, if there is something for it to do. */
  private answerPlugin(sessionId: string, link: Link): void {
    if (link.request === null) return
    const view = this.viewOf(sessionId)
    const command = link.commands.shift()
    if (command === undefined && link.request.view === (view?.id ?? null)) return
    link.request.answer({ connection: link.connection, view, ...(command && { command }) })
  }

  /** Has the plugin do something, and gives its outcome; `null` where it could not. */
  private async command(
    sessionId: string,
    command: Command extends infer C ? (C extends Command ? Omit<C, 'id'> : never) : never,
  ): Promise<unknown> {
    const link = this.links.get(sessionId)
    if (link === undefined) return null
    const id = (this.lastId += 1)
    return new Promise((resolve) => {
      const timer = setTimeout(() => done(null), COMMAND_MS)
      const done = (value: unknown) => {
        clearTimeout(timer)
        link.replies.delete(id)
        link.commands = link.commands.filter((queued) => queued.id !== id)
        resolve(value)
      }
      link.replies.set(id, done)
      link.commands.push({ id, ...command } as Command)
      this.answerPlugin(sessionId, link)
    })
  }
}
