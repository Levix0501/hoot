import { unwatchFile, watchFile } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import type {
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewCommand,
  ChatViewEvent,
  ChatViewSendResult,
} from '../../shared/chat-view'
import { picturesOf } from '../../shared/chat-view-pictures'
import { claudeDecision, claudeWords, claudePlanFile } from '../../shared/claude-conversation'
import type { ChatViewState } from '../../shared/ipc'
import { piMessageText } from '../../shared/pi-conversation'
import { ClaudeTranscript } from './claude-transcript'
import { commandOf, type ChatPicture, type SessionChats } from './session-chats'

/**
 * What the plugin of a session's chat view asks for: Claude Code's (see
 * `NextRequest` in resources/claude-code-chat-plugin/hooks/chat-view.ts), for
 * Pi, Hoot's extension (see resources/pi-extension/chat-view.ts), or for
 * DeepSeek Harness, the program of Hoot's that runs in its session's terminal
 * (see src/acp/chat-link.ts). A session goes on with the plugin it started
 * with as Hoot is updated, so what a request has more than these is left out.
 */
export const chatViewNextRequest = z.object({
  /** The tool the plugin runs in; that of Claude Code does not say. */
  tool: z.enum(['claude', 'pi', 'deepseek']).default('claude'),
  connection: z.number().int().nullable(),
  view: z.number().int().nullable(),
  reply: z.object({ id: z.number().int(), value: z.unknown() }).optional(),
})

const uses = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    input: z.unknown(),
    began: z.number().optional(),
  }),
)

const row = z.object({
  id: z.string(),
  role: z.enum([
    'user',
    'assistant',
    'thought',
    'notice',
    'output',
    'stopped',
    'compacted',
    'ended',
  ]),
  text: z.string(),
  at: z.number().optional(),
  rewinds: z.boolean().optional(),
  began: z.number().optional(),
  ended: z.number().optional(),
  level: z.enum(['warning', 'error']).optional(),
  took: z.number().optional(),
  uses: uses.optional(),
  results: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        isError: z.boolean(),
        result: z.unknown().optional(),
        pictures: z.number().int().optional(),
        began: z.number().optional(),
        ended: z.number().optional(),
        mode: z.string().optional(),
      }),
    )
    .optional(),
})

/** What a plugin asks the user by itself, rather than by a hook (see `chatViewAskRequest`). */
const chatViewAsk = z.object({
  id: z.number().int(),
  tool: z.string(),
  input: z.record(z.string(), z.unknown()),
  agent: z.string().nullable(),
  suggestions: z.array(z.unknown()),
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
        since: z.number().nullable().default(null),
        waitingFor: z.string().nullable(),
        turn: z.string().nullable(),
        compacting: z.boolean().optional(),
      }),
      z.object({
        type: z.literal('rows'),
        rows: z.array(row),
        reset: z.boolean(),
        earlier: z.boolean(),
      }),
      z.object({
        type: z.literal('thought'),
        id: z.string().nullable(),
        from: z.number().int().nonnegative(),
        text: z.string(),
        began: z.number().optional(),
        ended: z.number().optional(),
        before: z.number().optional(),
      }),
      z.object({
        type: z.literal('answer'),
        id: z.number().int().nullable(),
        from: z.number().int().nonnegative(),
        text: z.string(),
      }),
      z.object({ type: z.literal('calls'), uses }),
      z.object({ type: z.literal('queued'), texts: z.array(z.string()) }),
      // For DeepSeek Harness alone: all it asks now.
      z.object({ type: z.literal('asks'), asks: z.array(chatViewAsk) }),
    ]),
  ),
})

/**
 * What a hook of Claude Code's `PermissionRequest` is given of what it asks,
 * and whether the session may skip permissions (see `ChatViewAsk`).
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
  | { do: 'commands' }
  /** Gives a picture that came of a call. */
  | { do: 'picture'; call: string; index: number }
  /** Takes the conversation back to before a message, for those that say it can. */
  | { do: 'rewind'; before: string }
  /** For Claude Code alone. */
  | { do: 'abort'; turn: string }
  /** For Pi and DeepSeek Harness: gives it a message, with the pictures at these paths, which only Pi takes apart from it. */
  | { do: 'send'; text: string; pictures: string[] }
  /** For Pi and DeepSeek Harness: stops the turn, and gives the messages it had yet to read. */
  | { do: 'stop'; turn: string }
  /** For DeepSeek Harness alone: gives it the user's answer to what it asks. */
  | { do: 'answer'; ask: number; answer: ChatViewAnswer }
)

/** What the plugin is answered. */
export interface ChatViewNextAnswer {
  connection: number
  view: { id: number; rows: number } | null
  command?: Command
  /** Another took this one's place, as when its agent loaded it again. */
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
/** How long an agent may take to come to rest before its conversation goes back, and how often to look whether it has. */
const REST = { mostMs: 3_000, checkMs: 30 }
/** How long after an Escape Pi takes another as the second of two, which open something else in its terminal. */
const ESCAPE_MS = 600
/** When to look whether Claude Code went on, once it was answered, so that its input box is there again. */
const ANSWERED_CHECKS_MS = [30, 50, 100, 200, 400, 800]
/** How often to look whether a plan was edited elsewhere, as from the terminal. */
const PLAN_CHECK_MS = 500

/** What a session's input box has, and how many messages were sent from it so far, which Pi's does not tell. */
const inputBox = z.object({ text: z.string(), submitted: z.number().default(0) })
type InputBox = z.infer<typeof inputBox>

/** A plugin that is connected, for its session, with what it asks by itself. */
interface Link extends ChatViewState {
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
  /** Settled once what the user edited in its plan is in the file of that. */
  saved: Promise<void>
  /** Gives the hook the user's answer; `null` leaves it to the terminal. */
  settle(answer: ChatViewAnswer | { words: string } | null): void
}

export interface ChatViewsOptions {
  /** Types into a session's terminal, as the user would. */
  write(sessionId: string, data: string): void
  /** A text is in the session's input box as if typed there, about to be sent. */
  typed(sessionId: string, text: string): void
  /** Tells the window of a session's chat view, what happened at once in one go. */
  tell(sessionId: string, events: ChatViewEvent[]): void
  /** The file Claude Code keeps the conversation of a session in; `null` where that is not known. */
  transcriptOf(sessionId: string): string | null
}

/** A view the window shows, which has so many rows of the conversation at least. */
interface View {
  id: number
  rows: number
  /** What Claude Code keeps beside the rows it lists, once the view was told of the conversation. */
  transcript?: ClaudeTranscript
}

/**
 * The chat views of the Claude Code, Pi and DeepSeek Harness sessions, each
 * between the plugin that runs in its session, which for Pi is Hoot's
 * extension and for DeepSeek Harness Hoot's program in its terminal, and the
 * window: the plugin asks over and over what to do, and tells of the
 * conversation while the window shows it. The messages the user writes there
 * go into Claude Code's own input box, and are sent with Enter, as if typed
 * in the terminal; to the others the plugin gives them. What Claude Code asks
 * to be allowed waits, in a hook, for an answer from there, while its
 * terminal asks the same; what DeepSeek Harness asks its plugin tells.
 */
export class ChatViews implements SessionChats {
  private readonly links = new Map<string, Link>()
  /** The views the window shows, by their sessions. */
  private readonly views = new Map<string, View>()
  private readonly asks = new Map<string, PendingAsk[]>()
  /** The last number given to a connection, a view, a command or an ask. */
  private lastId = 0

  constructor(private readonly options: ChatViewsOptions) {}

  list(): Record<string, ChatViewState> {
    return Object.fromEntries(
      [...this.links].map(([sessionId, { tool, status, since, waitingFor, turn, compacting }]) => [
        sessionId,
        { tool, status, since, waitingFor, turn, compacting, asks: this.asksOf(sessionId) },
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
    const link = connects ? this.connect(sessionId, request.tool, before) : before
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
  async report(sessionId: string, { connection, view, events }: ChatViewReport): Promise<boolean> {
    const link = this.links.get(sessionId)
    if (link?.connection !== connection) return false
    const shown = () => {
      const now = this.views.get(sessionId)
      return now?.id === view ? now : undefined
    }
    const conversation = events.find((event) => event.type === 'rows')
    if (link.tool === 'claude' && conversation?.reset === true && shown() !== undefined) {
      const file = this.options.transcriptOf(sessionId)
      const transcript =
        file === null ? undefined : await ClaudeTranscript.read(file, conversation.rows)
      // The view, or the plugin, can be another by now.
      Object.assign(shown() ?? {}, { transcript })
      if (this.links.get(sessionId) !== link) return false
    }
    const feeds = shown()
    const told = events
      .filter(({ type }) => type === 'state' || type === 'asks' || feeds !== undefined)
      .map((event) => {
        if (event.type === 'rows' && feeds?.transcript !== undefined) {
          return { ...event, rows: feeds.transcript.complete(event.rows) }
        }
        return event.type === 'queued' && link.tool === 'pi'
          ? { ...event, texts: event.texts.map(piMessageText) }
          : event
      })
    for (const event of told) {
      if (event.type === 'state') this.changed(sessionId, link, event)
      if (event.type === 'asks') link.asks = event.asks
    }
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
      ...(skips && { skips }),
    }
    return new Promise((resolve) => {
      const nothing = () => pending.settle(null)
      const file = claudePlanFile(ask)
      const readPlan = () => void this.readPlan(sessionId, pending, file!)
      const pending: PendingAsk = {
        ask,
        saved: Promise.resolve(),
        settle: (answer) => {
          closed.removeEventListener('abort', nothing)
          if (file !== null) unwatchFile(file, readPlan)
          this.setAsks(
            sessionId,
            (this.asks.get(sessionId) ?? []).filter((other) => other !== pending),
          )
          const output =
            answer === null
              ? null
              : 'words' in answer
                ? claudeWords(answer.words)
                : claudeDecision(pending.ask, answer)
          void pending.saved.then(() => resolve(output))
        },
      }
      closed.addEventListener('abort', nothing, { once: true })
      if (file !== null) watchFile(file, { interval: PLAN_CHECK_MS, persistent: false }, readPlan)
      this.setAsks(sessionId, [...(this.asks.get(sessionId) ?? []), pending])
    })
  }

  /**
   * Puts it in the plan's file at once, as the editor that Claude Code opens
   * from its terminal does: it goes by what is there, whatever is answered.
   */
  editPlan(sessionId: string, askId: number, plan: string): void {
    const pending = this.asks.get(sessionId)?.find(({ ask }) => ask.id === askId)
    const file = pending === undefined ? null : claudePlanFile(pending.ask)
    if (pending === undefined || file === null) return
    pending.ask = { ...pending.ask, edited: plan }
    pending.saved = pending.saved
      .then(() => writeFile(file, plan))
      .catch((error: unknown) => console.error('Could not save a plan:', error))
  }

  /** Takes in what the file of a plan says, once that was edited elsewhere. */
  private async readPlan(sessionId: string, pending: PendingAsk, file: string): Promise<void> {
    await pending.saved
    const plan = await readFile(file, 'utf8').catch(() => '')
    const { ask } = pending
    const isPending = this.asks.get(sessionId)?.includes(pending) === true
    if (!isPending || plan.trim() === '' || plan === (ask.edited ?? ask.input.plan)) return
    pending.ask = { ...ask, edited: plan }
    this.options.tell(sessionId, [{ type: 'asks', asks: this.asksOf(sessionId) }])
  }

  open(sessionId: string, rows: number): void {
    this.views.set(sessionId, { id: (this.lastId += 1), rows })
    this.wake(sessionId)
  }

  close(sessionId: string): void {
    this.views.delete(sessionId)
    this.wake(sessionId)
  }

  async draft(sessionId: string): Promise<string | null> {
    return (await this.box(sessionId))?.text ?? null
  }

  async setDraft(sessionId: string, text: string): Promise<boolean> {
    return (await this.fill(sessionId, text)) !== null
  }

  /**
   * Types it into the session's input box; Pi and DeepSeek Harness are given
   * it. What is said while Claude Code asks something is in place of an
   * answer to that, such as what to change in its plan.
   */
  async send(sessionId: string, text: string): Promise<ChatViewSendResult> {
    const tool = this.links.get(sessionId)?.tool
    if (tool === 'pi') return this.sendToPi(sessionId, text)
    if (tool === 'deepseek') return this.give(sessionId, text, [])
    const asked = this.asks.get(sessionId)?.[0]
    // What a subagent asks is of no account to the agent the user talks to.
    if (asked?.ask.agent === null && commandOf(text) === null) {
      asked.settle({ words: text })
      return 'sent'
    }
    await this.goesOn(sessionId)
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

  /** Waits for Claude Code to go on, where it was answered just now: it takes no text before that. */
  private async goesOn(sessionId: string): Promise<void> {
    for (const wait of ANSWERED_CHECKS_MS) {
      if (this.links.get(sessionId)?.status !== 'waiting') return
      await sleep(wait)
    }
  }

  /** Presses Escape, and ends a turn that goes on all the same; the others are stopped by their plugins. */
  async stop(sessionId: string): Promise<string> {
    const { tool, turn = null } = this.links.get(sessionId) ?? {}
    if (turn === null) return ''
    if (tool === 'pi' || tool === 'deepseek') {
      const unread = await this.command(sessionId, { do: 'stop', turn })
      if (tool === 'pi') await this.dismiss(sessionId)
      if (typeof unread !== 'string') return ''
      return tool === 'pi' ? piMessageText(unread) : unread
    }
    this.options.write(sessionId, '\x1b')
    await sleep(STOP_MS)
    // Not one that has begun since, as of a message that waited for this one's end.
    if (this.links.get(sessionId)?.turn === turn)
      await this.command(sessionId, { do: 'abort', turn })
    return ''
  }

  /** Closes what an extension of Pi's asks in the terminal: Pi leaves that open as it stops, and is not done before it is answered. */
  private async dismiss(sessionId: string): Promise<void> {
    const asks = () => this.links.get(sessionId)?.status === 'waiting'
    if (!asks()) return
    // Some close by themselves.
    await sleep(REST.checkMs)
    if (!asks()) return
    this.options.write(sessionId, '\x1b')
    for (let waited = 0; waited < ESCAPE_MS && asks(); waited += REST.checkMs) {
      await sleep(REST.checkMs)
    }
  }

  /** The conversation goes back between turns alone, whatever goes on in the background: a message that waited for the end of one begins another, which is stopped too. */
  async rewind(sessionId: string, before: string): Promise<boolean> {
    const latest = Date.now() + REST.mostMs
    const link = () => this.links.get(sessionId)
    for (;;) {
      while ((link()?.turn ?? null) !== null && Date.now() < latest) {
        await this.stop(sessionId)
        await sleep(REST.checkMs)
      }
      if ((await this.command(sessionId, { do: 'rewind', before })) === true) return true
      // The next turn can have begun just then.
      await sleep(REST.checkMs)
      if ((link()?.status ?? 'idle') === 'idle' || Date.now() >= latest) return false
    }
  }

  answer(sessionId: string, askId: number, answer: ChatViewAnswer): void {
    if (this.links.get(sessionId)?.asks.some(({ id }) => id === askId) === true) {
      void this.command(sessionId, { do: 'answer', ask: askId, answer })
      return
    }
    this.asks
      .get(sessionId)
      ?.find(({ ask }) => ask.id === askId)
      ?.settle(answer)
  }

  async picture(sessionId: string, call: string, index: number): Promise<ChatPicture | null> {
    const given = z
      .object({ type: z.string(), data: z.string() })
      .safeParse(await this.command(sessionId, { do: 'picture', call, index }))
    return given.success
      ? { type: given.data.type, bytes: Buffer.from(given.data.data, 'base64') }
      : null
  }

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

  /** Pi takes pictures with a message, but none with a command, which names them. */
  private async sendToPi(sessionId: string, message: string): Promise<ChatViewSendResult> {
    const { text, pictures } = picturesOf(message)
    return commandOf(text) === null
      ? this.give(sessionId, text, pictures)
      : this.give(sessionId, message, [])
  }

  /** Has the plugin give its agent a message. */
  private async give(
    sessionId: string,
    text: string,
    pictures: string[],
  ): Promise<ChatViewSendResult> {
    const isTaken = await this.command(sessionId, { do: 'send', text, pictures })
    return isTaken === true ? 'sent' : 'refused'
  }

  private viewOf(sessionId: string): ChatViewNextAnswer['view'] {
    const view = this.views.get(sessionId)
    return view === undefined ? null : { id: view.id, rows: view.rows }
  }

  private asksOf(sessionId: string): ChatViewAsk[] {
    const own = this.links.get(sessionId)?.asks ?? []
    return [...own, ...(this.asks.get(sessionId) ?? []).map((pending) => pending.ask)]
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
  private connect(sessionId: string, tool: Link['tool'], before: Link | undefined): Link {
    const link: Link = {
      tool,
      connection: (this.lastId += 1),
      status: 'idle',
      since: null,
      waitingFor: null,
      turn: null,
      asks: [],
      request: null,
      commands: [],
      replies: new Map(),
      gone: null,
    }
    this.links.set(sessionId, link)
    if (before === undefined) this.options.tell(sessionId, [{ type: 'available', tool }])
    else this.drop(before)
    return link
  }

  private disconnect(sessionId: string, link: Link): void {
    if (this.links.get(sessionId) !== link) return
    this.links.delete(sessionId)
    this.drop(link)
    this.release(sessionId)
    this.options.tell(sessionId, [{ type: 'available', tool: null }])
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
    { status, since, waitingFor, turn, compacting }: Omit<ChatViewState, 'tool' | 'asks'>,
  ): void {
    // Whatever it waited for was answered: here, or in the terminal, whose hooks wait on.
    if (link.status === 'waiting' && status !== 'waiting') this.release(sessionId)
    Object.assign(link, { status, since, waitingFor, turn, compacting })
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
