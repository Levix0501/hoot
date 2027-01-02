import { setTimeout as sleep } from 'node:timers/promises'
import type { HootClient } from '../cli/client'
import type {
  ChatViewNextAnswer,
  ChatViewNextRequest,
  ChatViewReport,
} from '../main/session/chat-views'
import { eventsAfterRows, NOTHING_AFTER_ROWS, type ToldAfterRows } from '../shared/after-rows'
import { ROWS_ALONE, type ChatViewRow, type ChatViewStatus } from '../shared/chat-view'
import type { Conversation } from './conversation'
import type { Session } from './session'
import type { Terminal } from './terminal'

type ViewEvent = ChatViewReport['events'][number]
type Command = NonNullable<ChatViewNextAnswer['command']>

/** About how much JSON one request holds. */
const MAX_BATCH = 1_000_000
/** How long to wait between two pieces of what is being written. */
const WRITTEN_PAUSE_MS = 40
/** What tells of that alone. */
const WRITTEN = new Set(['thought', 'answer', 'calls'])

/** What a view was told of the conversation. */
interface Feed extends ToldAfterRows {
  view: number
  /** How many rows it starts with. */
  rows: number
  /** How many of the conversation's rows it was told; `null` before it was told of it. */
  told: number | null
  /** How many times the conversation had gone back by then. */
  wentBack: number
}

/** What a connection to Hoot was told of the session itself. */
interface Connection {
  id: number
  state: string
  asks: string
  settings: string
  context: string
}

/** How long to wait before Hoot is asked or told again, once it did not answer so many times. */
function pauseAfter(failures: number): number {
  return failures < 10 ? 500 : 5_000
}

/** `rows` in parts of about `MAX_BATCH` of JSON each; one part, without rows, for none. */
function inBatches(rows: readonly ChatViewRow[]): ChatViewRow[][] {
  const batches: ChatViewRow[][] = [[]]
  let size = 0
  for (const row of rows) {
    const { length } = JSON.stringify(row)
    if (size > 0 && size + length > MAX_BATCH) {
      batches.push([])
      size = 0
    }
    batches.at(-1)!.push(row)
    size += length
  }
  return batches
}

/**
 * Has Hoot's chat view show the session, as the plugins in other agents do
 * (see `ChatViews` in the main process): asks Hoot over and over what to do,
 * and tells it of the conversation while it shows it, each anew where Hoot
 * was away.
 */
export class ChatLink {
  private connection: Connection | null = null
  private feed: Feed | null = null
  /** Whether there may be something Hoot was not told of. */
  private isUntold = false
  private wake = () => {}
  /** What the agent was found to do last, in which turn, and since when, in milliseconds since the Unix epoch. */
  private does: { status: ChatViewStatus; turn: string | null; since: number } = {
    status: 'idle',
    turn: null,
    since: Date.now(),
  }

  constructor(
    private readonly hoot: HootClient,
    private readonly conversation: Conversation,
    private readonly session: Session,
    private readonly terminal: Terminal,
    private readonly tool: 'deepseek' | 'antigravity' | 'grok' = 'deepseek',
  ) {}

  start(): void {
    this.conversation.onChange(() => this.look())
    void this.run()
    void this.tell()
  }

  private look(): void {
    this.isUntold = true
    this.wake()
  }

  /** What the view was not told of the conversation yet, in requests to send one after the other. */
  private newsOf(view: Feed): ViewEvent[][] {
    const { rows, wentBack, thought, answer, calls, waiting: queued } = this.conversation
    if (view.wentBack !== wentBack) Object.assign(view, { told: null, wentBack })
    const reset = view.told === null
    const from = view.told ?? Math.max(0, rows.length - view.rows)
    const news = rows.slice(from)
    view.told = rows.length
    if (reset) Object.assign(view, ROWS_ALONE)
    const earlier = reset && from > 0
    const requests: ViewEvent[][] =
      reset || news.length > 0
        ? inBatches(news).map((batch, index) => {
            const first = index === 0
            return [{ type: 'rows', rows: batch, reset: reset && first, earlier: earlier && first }]
          })
        : [[]]
    // What is not a long run of rows goes with the last of them.
    const after = { thought, answer, calls, queued, retractable: queued.length }
    requests.at(-1)!.push(...eventsAfterRows(view, after))
    return requests
  }

  private news(to: Connection, view: Feed | null): ViewEvent[][] {
    const { asks, isCompacting: compacting } = this.conversation
    const turn = this.conversation.turn === null ? null : String(this.conversation.turn)
    const requests = view === null ? [[]] : this.newsOf(view)
    const events = requests.at(-1)!
    const isBusy = turn !== null || compacting
    const status = asks.length > 0 ? 'waiting' : isBusy ? 'busy' : 'idle'
    if (status !== this.does.status || turn !== this.does.turn) {
      this.does = { status, turn, since: Date.now() }
    }
    const state: ViewEvent = {
      type: 'state',
      ...this.does,
      waitingFor: asks[0]?.tool ?? null,
      compacting,
    }
    const [told, asked] = [JSON.stringify(state), JSON.stringify(asks)]
    if (to.state !== told) events.push(state)
    if (to.asks !== asked) events.push({ type: 'asks', asks: [...asks] })
    const settings = this.conversation.settings
    const toldSettings = settings === null ? '' : JSON.stringify(settings)
    if (settings !== null && to.settings !== toldSettings) {
      events.push({ type: 'settings', settings })
    }
    const context = this.conversation.context
    const toldContext = JSON.stringify(context)
    if (to.context !== toldContext) events.push({ type: 'context', context })
    Object.assign(to, { state: told, asks: asked, settings: toldSettings, context: toldContext })
    return requests.filter((each) => each.length > 0)
  }

  /** Tells Hoot what it was not told yet: one request after the other, so that what happens during one goes with the next. */
  private async tell(): Promise<void> {
    let failures = 0
    for (;;) {
      const to = this.connection
      if (to === null || !this.isUntold) {
        await new Promise<void>((resolve) => {
          this.wake = resolve
        })
        continue
      }
      this.isUntold = false
      const view = this.feed
      try {
        const requests = this.news(to, view)
        for (const events of requests) {
          await this.hoot.tellChatView({ connection: to.id, view: view?.view ?? null, events })
        }
        if (requests.at(-1)?.every(({ type }) => WRITTEN.has(type)) === true) {
          await sleep(WRITTEN_PAUSE_MS)
        }
        failures = 0
      } catch {
        // All of it anew, unless Hoot has quit (see `run`).
        Object.assign(to, { state: '', asks: '', settings: '', context: '' })
        if (view !== null) view.told = null
        this.isUntold = true
        failures += 1
        await sleep(pauseAfter(failures))
      }
    }
  }

  /** Asks Hoot what to do, over and over. */
  private async run(): Promise<void> {
    let failures = 0
    let reply: ChatViewNextRequest['reply']
    for (;;) {
      let next: ChatViewNextAnswer
      try {
        next = await this.hoot.nextInChatView({
          tool: this.tool,
          connection: this.connection?.id ?? null,
          view: this.feed?.view ?? null,
          ...(reply !== undefined && { reply }),
        })
      } catch {
        // Hoot has quit or starts again, and knows nothing of the view then.
        this.connection = null
        this.feed = null
        reply = undefined
        failures += 1
        await sleep(pauseAfter(failures))
        continue
      }
      failures = 0
      reply = undefined
      if (next.stop === true) return
      if (this.connection?.id !== next.connection) {
        this.connection = { id: next.connection, state: '', asks: '', settings: '', context: '' }
      }
      if ((next.view?.id ?? null) !== (this.feed?.view ?? null)) {
        this.feed =
          next.view === null
            ? null
            : {
                view: next.view.id,
                rows: next.view.rows,
                told: null,
                wentBack: this.conversation.wentBack,
                ...NOTHING_AFTER_ROWS,
              }
      }
      this.look()
      if (next.command !== undefined) {
        const value = await this.act(next.command).catch(() => null)
        reply = { id: next.command.id, value: value ?? null }
      }
    }
  }

  /** Does what Hoot asked for, and gives what came of it; `null` where it could not be done. */
  private async act(command: Command): Promise<unknown> {
    const { conversation, session, terminal } = this
    switch (command.do) {
      case 'send': {
        const pictures = command.pictures.length > 0 ? command.pictures : undefined
        if (command.how === undefined) {
          return pictures === undefined
            ? session.send(command.text)
            : session.send(command.text, pictures)
        }
        return session.send(command.text, pictures, command.how)
      }
      case 'steer':
        return (await session.steer?.(command.text)) ?? 'refused'
      case 'retract':
        return session.retract(command.text)
      case 'stop': {
        if (String(conversation.turn) !== command.turn) return null
        return (await session.stop()).join('\n\n')
      }
      case 'answer': {
        const ask = conversation.asks.find(({ id }) => id === command.ask)
        if (ask !== undefined) session.answer(ask, command.answer)
        return ask !== undefined
      }
      case 'read':
        return { text: terminal.text }
      case 'fill':
        terminal.text = command.text
        return { isFilled: true, text: command.text }
      case 'commands':
        return session.commands()
      case 'picture':
        return session.picture(command.call, command.index)
      case 'rewind':
        return (await session.rewind?.(command.before)) ?? false
      case 'pickModel':
        return (await session.setModel?.(command.provider, command.model)) ?? false
      case 'pickEffort':
        return (await session.setEffort?.(command.effort)) ?? false
      case 'pickMode':
        return (await session.setMode?.(command.mode)) ?? false
      case 'compact':
        return (await session.compact?.()) ?? false
      default:
        return null
    }
  }
}
