import { unwatchFile, watchFile } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import type {
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewChange,
  ChatViewCommand,
  ChatViewEvent,
  ChatViewLimit,
  ChatViewRetraction,
  ChatViewSendHow,
  ChatViewSendResult,
  ChatViewSteerResult,
  ChatViewSettings,
  ChatViewSubagent,
  ChatViewUsage,
  ChatViewUsagePart,
} from '../../shared/chat-view'
import { picturesOf } from '../../shared/chat-view-pictures'
import {
  claudeDecision,
  claudePlanFile,
  claudeWords,
  isClaudeCompaction,
  namesPastedPicture,
} from '../../shared/claude-conversation'
import type { ContextFill } from '../../shared/info-bar'
import type { ChatViewState } from '../../shared/ipc'
import { piMessageText } from '../../shared/pi-conversation'
import { readClaudeSubagent } from './claude-subagent'
import { ClaudeTranscript } from './claude-transcript'
import {
  commandOf,
  NOT_BACK,
  waitWhile,
  type ChatPicture,
  type SessionChats,
} from './session-chats'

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
  tool: z.enum(['claude', 'pi', 'deepseek', 'antigravity', 'grok']).default('claude'),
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
      z.object({
        type: z.literal('queued'),
        texts: z.array(z.string()),
        // Of Pi and DeepSeek Harness: Hoot itself takes those of Claude Code back.
        retractable: z.number().int().nonnegative().optional(),
      }),
      // For DeepSeek Harness alone: all it asks now.
      z.object({ type: z.literal('asks'), asks: z.array(chatViewAsk) }),
      z.object({
        type: z.literal('settings'),
        settings: z.object({
          model: z.object({ provider: z.string().nullable(), id: z.string() }).nullable(),
          effort: z.string().nullable(),
          mode: z.string().nullable(),
          modes: z.array(z.string()),
        }),
      }),
      z.object({
        type: z.literal('context'),
        context: z
          .object({
            percent: z.number(),
            tokens: z.number(),
            window: z.number().nullable(),
          })
          .nullable(),
      }),
      // Claude Code alone: its own command asks for Enter in the terminal.
      z.object({ type: z.literal('confirm') }),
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
  | { do: 'send'; text: string; pictures: string[]; how?: 'queue' | 'steer' }
  /** For Claude Code: puts a message into the turn that is running. */
  | { do: 'steer'; text: string }
  /** For Pi and DeepSeek Harness: takes back a message it has yet to read, the last that says this, and tells whether that was done. */
  | { do: 'retract'; text: string }
  /** For Pi and DeepSeek Harness: stops the turn, and gives the messages it had yet to read. */
  | { do: 'stop'; turn: string }
  /** For DeepSeek Harness alone: gives it the user's answer to what it asks. */
  | { do: 'answer'; ask: number; answer: ChatViewAnswer }
  /** For Claude Code: runs `/model` or `/effort` between turns. */
  | { do: 'pick'; what: 'model' | 'effort'; value: string }
  /** For Pi and DeepSeek Harness: switches the model, optionally registering a provider in Pi first. */
  | {
      do: 'pickModel'
      provider: string | null
      model: string
      register?: { name: string; reportedAs: string; config: Record<string, unknown> }
    }
  /** For Pi and DeepSeek Harness: changes the effort / thinking level. */
  | { do: 'pickEffort'; effort: string }
  /** For DeepSeek Harness: switches permission preset or plan mode. */
  | { do: 'pickMode'; mode: string }
  /** Has the agent compact the conversation context. */
  | { do: 'compact' }
  /** For Claude Code: reads context breakdown, rate limits, and cost. */
  | { do: 'usage' }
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
/** What is in the input box as the messages that wait are taken back into it, before it: they come with a line break. */
const MARK = ' '
/** When to look whether they are there. */
const BACK_CHECKS_MS = [10, 20, 40, 80, 160]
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
/** How long Shift+Tab may take to move Claude Code to the next mode, and how often to look. */
const MODE_STEP = { mostMs: 500, checkMs: 25, maxSteps: 6 }

/** A model choice translated for the tool a session runs. */
export type ResolvedPluginModel =
  | { tool: 'claude'; model: string }
  | {
      tool: 'pi'
      provider: string
      model: string
      register?: { name: string; reportedAs: string; config: Record<string, unknown> }
    }
  | { tool: 'deepseek'; provider: string | null; model: string }
  | { tool: 'grok'; provider: string | null; model: string }

/** Pending setting changes queued while Claude Code is busy or waiting. */
interface PendingClaude {
  model?: { value: string; change: Extract<ChatViewChange, { model: string | null }> }
  effort?: { value: string; change: Extract<ChatViewChange, { effort: string }> }
  mode?: string
}

/** What a session's input box has, and how many messages were sent from it so far, which Pi's does not tell. */
const inputBox = z.object({ text: z.string(), submitted: z.number().default(0) })
type InputBox = z.infer<typeof inputBox>

/** A plugin that is connected, for its session, with what it asks by itself. */
interface Link extends ChatViewState {
  connection: number
  /** The messages its agent has yet to read, as the plugin told of them. */
  queued: readonly string[]
  /** Whether Claude Code has given them back just now, to be given all but one again, of which the window is not told. */
  givesBack: boolean
  /** Its request that waits for something to do, with the view it feeds. */
  request: { view: number | null; answer(next: ChatViewNextAnswer): void } | null
  commands: Command[]
  /** What waits for the outcome of a command, by its id. */
  replies: Map<number, (value: unknown) => void>
  gone: NodeJS.Timeout | null
  /** The last reported settings from the plugin, before pending overlays. */
  rawSettings: ChatViewSettings | null
  /** The settings told to the window, with missing modes removed and pending changes applied. */
  settings: ChatViewSettings | null
  /** How full the context window is, where reported by the plugin. */
  context: ContextFill | null
  /** Modes a Shift+Tab cycle skipped in Claude Code, so they are not offered again. */
  missingModes: Set<string>
  /** Changes queued while Claude Code is busy or waiting. */
  pendingClaude: PendingClaude | null
  /** Serializes Claude Code setting switches so they never interleave. */
  claudeOps: Promise<void>
}

/** Something Claude Code asks, whose hook waits for the user's answer. */
interface PendingAsk {
  ask: ChatViewAsk
  /** Settled once what the user edited in its plan is in the file of that. */
  saved: Promise<void>
  /** Gives the hook the user's answer; `null` leaves it to the terminal. */
  settle(answer: ChatViewAnswer | { words: string } | null): void
}

/** What a message that waits says: with the pictures sent with it to Pi. */
function saidIn(tool: Link['tool'], text: string): string {
  return tool === 'pi' ? piMessageText(text) : text
}

/** Whether a message has something that was pasted into the terminal, which only its input box has. */
function hasPasted(text: string): boolean {
  return namesPastedPicture(text) || text.includes('<pasted_content')
}

/**
 * What the window is told of the messages that wait, of which the last
 * `retractable` can be taken back. Claude Code gives back all or none.
 */
function queuedOf({ tool, status, queued }: Link, retractable = 0): ChatViewEvent {
  const givesBack = tool === 'claude' && status !== 'waiting' && !queued.some(hasPasted)
  return {
    type: 'queued',
    texts: queued.map((text) => saidIn(tool, text)),
    retractable: givesBack ? queued.length : retractable,
  }
}

/** What waited that is no message, if it says anything. */
function others(text: string): { text: string; at: null }[] {
  return text === '' ? [] : [{ text, at: null }]
}

/**
 * The messages in what Claude Code gave back of those that `waited`, one
 * below the other, each with its place among them: those it has not read
 * yet, and what waited between them that is none, such as a command.
 */
function messagesIn(
  back: string,
  waited: readonly string[],
): { text: string; at: number | null }[] {
  let found: { text: string; at: number | null }[] = []
  let rest = `\n${back}\n`
  // It read the first ones first.
  for (const [at, text] of [...waited.entries()].toReversed()) {
    const begins = rest.lastIndexOf(`\n${text}\n`)
    if (begins === -1) continue
    found = [{ text, at }, ...others(rest.slice(begins + text.length + 2, -1)), ...found]
    rest = rest.slice(0, begins + 1)
  }
  return [...others(rest.slice(1, -1)), ...found]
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
  /** Translates a model choice in Hoot's names into the tool's own; `null` when it cannot run in this session. */
  resolveModel?(
    sessionId: string,
    providerId: string,
    model: string | null,
  ): ResolvedPluginModel | null
  /** Records a model or effort change made from the chat view. */
  onChanged?(sessionId: string, change: ChatViewChange): void
  /** Restores Claude Code's settings file keys written by `/model` or `/effort` once `run` completes. */
  preserveClaudeSettings?<T>(sessionId: string, run: () => Promise<T>): Promise<T>
}

/** Maps a Claude Code breakdown category id to one of Hoot's usage part kinds. */
function claudePartKind(id: unknown): ChatViewUsagePart['kind'] | null {
  switch (id) {
    case 'messages':
      return 'messages'
    case 'system_prompt':
      return 'system'
    case 'system_tools':
    case 'mcp_tools':
    case 'mcp_instructions':
    case 'custom_agents':
      return 'tools'
    case 'memory_files':
      return 'memory'
    case 'skills':
      return 'skills'
    default:
      return null
  }
}

const PART_ORDER: readonly ChatViewUsagePart['kind'][] = [
  'messages',
  'tools',
  'system',
  'memory',
  'skills',
]

/** Parses Claude Code's `$.session.usage({ breakdown: 'summary' })` into `ChatViewUsage`. */
export function claudeUsageOf(raw: unknown): ChatViewUsage | null {
  if (typeof raw !== 'object' || raw === null) return null
  const data = raw as {
    context?: {
      breakdown?: {
        categories?: Array<{ id?: unknown; tokens?: unknown; kind?: unknown }>
      }
    }
    rateLimits?: Array<{ kind?: unknown; percentUsed?: unknown; resetsAt?: unknown }>
    cost?: { usd?: unknown }
  }
  const totals = new Map<ChatViewUsagePart['kind'], number>()
  for (const category of data.context?.breakdown?.categories ?? []) {
    if (category.kind !== 'used' || typeof category.tokens !== 'number' || category.tokens <= 0) {
      continue
    }
    const kind = claudePartKind(category.id)
    if (kind !== null) totals.set(kind, (totals.get(kind) ?? 0) + category.tokens)
  }
  const parts: ChatViewUsagePart[] = PART_ORDER.flatMap((kind) => {
    const tokens = totals.get(kind) ?? 0
    return tokens > 0 ? [{ kind, tokens }] : []
  })
  const limits: ChatViewLimit[] = []
  for (const entry of data.rateLimits ?? []) {
    if (typeof entry.percentUsed !== 'number') continue
    const minutes = entry.kind === 'five_hour' ? 300 : entry.kind === 'seven_day' ? 10_080 : null
    if (minutes === null && entry.kind !== 'spend_limit') continue
    const parsed = typeof entry.resetsAt === 'string' ? Date.parse(entry.resetsAt) : Number.NaN
    limits.push({
      minutes,
      percent: entry.percentUsed,
      resets: Number.isFinite(parsed) ? parsed : null,
    })
  }
  const cost = typeof data.cost?.usd === 'number' ? data.cost.usd : null
  return { parts, limits, cost }
}

/** Applies missing-mode filtering and pending Claude Code overrides to raw plugin settings. */
function shownSettingsOf(link: Link): ChatViewSettings | null {
  const base = link.rawSettings
  if (base === null) return null
  const modes =
    link.missingModes.size === 0
      ? base.modes
      : base.modes.filter((mode) => !link.missingModes.has(mode))
  const pending = link.pendingClaude
  if (pending === null) return { ...base, modes }
  return {
    model:
      pending.model !== undefined
        ? { provider: base.model?.provider ?? null, id: pending.model.value }
        : base.model,
    effort: pending.effort !== undefined ? pending.effort.value : base.effort,
    mode: pending.mode !== undefined ? pending.mode : base.mode,
    modes,
  }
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
      [...this.links].map(
        ([sessionId, { tool, status, since, waitingFor, turn, compacting, settings, context }]) => [
          sessionId,
          {
            tool,
            status,
            since,
            waitingFor,
            turn,
            compacting,
            asks: this.asksOf(sessionId),
            ...(settings !== null && { settings }),
            ...(context !== null && { context }),
          },
        ],
      ),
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
    let incremental: ClaudeTranscript | undefined
    if (link.tool === 'claude' && conversation !== undefined && shown() !== undefined) {
      const file = this.options.transcriptOf(sessionId)
      if (conversation.reset) {
        const transcript =
          file === null ? undefined : await ClaudeTranscript.read(file, conversation.rows)
        // The view, or the plugin, can be another by now.
        Object.assign(shown() ?? {}, { transcript })
        if (this.links.get(sessionId) !== link) return false
      } else if (file !== null && conversation.rows.some(isClaudeCompaction)) {
        incremental = await ClaudeTranscript.read(file, conversation.rows)
        if (this.links.get(sessionId) !== link) return false
      }
    }
    const feeds = shown()
    const told = events
      .filter(
        ({ type }) =>
          type === 'state' ||
          type === 'asks' ||
          type === 'settings' ||
          type === 'context' ||
          type === 'confirm' ||
          feeds !== undefined,
      )
      .map((event) => {
        if (event.type === 'rows') {
          const transcript = incremental ?? feeds?.transcript
          if (transcript !== undefined) return { ...event, rows: transcript.complete(event.rows) }
        }
        return event
      })
    const waited = link.status === 'waiting'
    for (const event of told) {
      if (event.type === 'confirm') this.options.write(sessionId, '\r')
      if (event.type === 'state') this.changed(sessionId, link, event)
      if (event.type === 'asks') link.asks = event.asks
      if (event.type === 'rows' && event.reset) link.queued = []
      if (event.type === 'queued') link.queued = event.texts
      if (event.type === 'settings') {
        link.rawSettings = event.settings
        link.settings = shownSettingsOf(link)
      }
      if (event.type === 'context') link.context = event.context
    }
    const news = told.flatMap((event): ChatViewEvent[] => {
      if (event.type === 'confirm') return []
      if (event.type === 'settings') {
        return link.settings === null ? [] : [{ type: 'settings', settings: link.settings }]
      }
      if (event.type !== 'queued') return [event]
      return link.givesBack ? [] : [queuedOf(link, event.retractable)]
    })
    // While Claude Code asks something, its input box takes nothing, and so gives nothing back.
    const isOther = link.tool === 'claude' && waited !== (link.status === 'waiting')
    if (isOther && link.queued.length > 0 && !link.givesBack) news.push(queuedOf(link))
    if (news.length > 0) this.options.tell(sessionId, news)
    if (link.tool === 'claude' && link.pendingClaude !== null) {
      const canRunMode = link.pendingClaude.mode !== undefined && link.status !== 'waiting'
      const canRunPick =
        (link.pendingClaude.model !== undefined || link.pendingClaude.effort !== undefined) &&
        link.status === 'idle'
      if (canRunMode || canRunPick) void this.flushClaude(sessionId, link)
    }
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
    const link = this.links.get(sessionId)
    if (link !== undefined) link.queued = []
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
  async send(
    sessionId: string,
    text: string,
    how: ChatViewSendHow = 'now',
  ): Promise<ChatViewSendResult> {
    const tool = this.links.get(sessionId)?.tool
    if (tool === 'pi' || tool === 'antigravity' || tool === 'grok') {
      return this.sendWithPictures(sessionId, text, how)
    }
    if (tool === 'deepseek') return this.give(sessionId, text, [], how)
    const asked = this.asks.get(sessionId)?.[0]
    // What a subagent asks is of no account to the agent the user talks to.
    if (asked?.ask.agent === null && commandOf(text) === null) {
      asked.settle({ words: text })
      return 'sent'
    }
    await this.goesOn(sessionId)
    if (how === 'steer' && (this.links.get(sessionId)?.turn ?? null) !== null) {
      return this.steerClaude(sessionId, text)
    }
    return this.enter(sessionId, text)
  }

  async steer(sessionId: string, text: string): Promise<ChatViewSteerResult> {
    const link = this.links.get(sessionId)
    if (link === undefined) return 'refused'
    const at = link.queued.findLastIndex((told) => saidIn(link.tool, told) === text)
    if (at === -1) {
      if (link.turn === null) {
        return (await this.send(sessionId, text, 'now')) === 'sent' ? 'sent' : 'refused'
      }
      return 'refused'
    }
    if (link.tool === 'claude') {
      const taken = await this.retract(sessionId, text)
      if (!taken.isBack) return 'refused'
      if (link.turn === null) {
        return (await this.enter(sessionId, text)) === 'sent' ? 'sent' : 'refused'
      }
      if (commandOf(text) !== null) {
        await this.enter(sessionId, text)
        return 'queued'
      }
      const steered = await this.steerClaude(sessionId, text)
      if (steered === 'sent') return 'sent'
      return this.fallbackClaude(sessionId, text)
    }
    const taken = await this.command(sessionId, { do: 'steer', text })
    if (taken === 'queued' || taken === 'sent' || taken === 'refused') return taken
    if (taken === true) return 'sent'
    return 'refused'
  }

  /** Puts a message into Claude Code's running turn, if this version can. */
  private async steerClaude(sessionId: string, text: string): Promise<ChatViewSendResult> {
    const taken = await this.command(sessionId, { do: 'steer', text })
    return taken === true || taken === 'sent' ? 'sent' : 'refused'
  }

  /** Stops the turn, sends this message, and leaves the rest of the queue. */
  private async fallbackClaude(sessionId: string, text: string): Promise<ChatViewSteerResult> {
    const link = this.links.get(sessionId)
    const rest = (link?.queued ?? []).filter((each) => saidIn('claude', each) !== text)
    await this.stop(sessionId)
    const sent = await this.enter(sessionId, text)
    if (sent !== 'sent') return 'refused'
    for (const each of rest) {
      if (link?.queued.includes(each) !== true) await this.enter(sessionId, each)
    }
    return 'sent'
  }

  /** Has Claude Code take a text from its input box, as Enter does. */
  private async enter(sessionId: string, text: string): Promise<ChatViewSendResult> {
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

  async retract(sessionId: string, text: string): Promise<ChatViewRetraction> {
    const link = this.links.get(sessionId)
    const at = link?.queued.findLastIndex((told) => saidIn(link.tool, told) === text) ?? -1
    if (link === undefined || at === -1) return NOT_BACK
    if (link.tool === 'claude') return this.retractFromClaude(sessionId, link, at)
    const { queued } = link
    const isBack = (await this.command(sessionId, { do: 'retract', text: queued[at]! })) === true
    // The plugin tells of it a moment later.
    if (isBack) await waitWhile(() => link.queued === queued)
    return { isBack, rest: '' }
  }

  /**
   * Claude Code gives back all the messages that wait at once, into its input
   * box, as the user presses Up there; the others are sent again, in their
   * order. What was in the box is there again afterwards.
   */
  private async retractFromClaude(
    sessionId: string,
    link: Link,
    index: number,
  ): Promise<ChatViewRetraction> {
    const { queued } = link
    const box = await this.box(sessionId)
    // The picture of one that is written there would not be with it afterwards.
    if (box === null || namesPastedPicture(box.text)) return NOT_BACK
    link.givesBack = true
    try {
      const back = await this.allBack(sessionId)
      if (back === null) return NOT_BACK
      const found = messagesIn(back, queued)
      const isBack = found.some(({ at }) => at === index)
      const again = found.filter(({ at }) => at !== index).map(({ text }) => text)
      for (const [at, text] of again.entries()) {
        if ((await this.enter(sessionId, text)) === 'sent') continue
        return { isBack, rest: again.slice(at).join('\n\n') }
      }
      await waitWhile(() => link.queued === queued)
      return { isBack, rest: '' }
    } finally {
      await this.fill(sessionId, box.text)
      link.givesBack = false
      this.options.tell(sessionId, [queuedOf(link)])
    }
  }

  /** Has Claude Code put the messages that wait into its input box, and gives them; `null` where none does any more. */
  private async allBack(sessionId: string): Promise<string | null> {
    if ((await this.fill(sessionId, MARK)) === null) return null
    this.options.write(sessionId, '\x1b[A')
    for (const wait of BACK_CHECKS_MS) {
      await sleep(wait)
      const { text = '' } = (await this.box(sessionId)) ?? {}
      if (text.endsWith(`\n${MARK}`)) return text.slice(0, -`\n${MARK}`.length)
    }
    // It went to the last message of its history instead.
    this.options.write(sessionId, '\x1b[B')
    return null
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
    if (tool === 'pi' || tool === 'deepseek' || tool === 'antigravity' || tool === 'grok') {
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

  async change(sessionId: string, change: ChatViewChange): Promise<boolean> {
    const link = this.links.get(sessionId)
    if (link === undefined) return false
    if (link.tool === 'claude') return this.changeClaude(sessionId, link, change)
    if (link.tool === 'pi') return this.changePi(sessionId, change)
    if (link.tool === 'grok') return this.changeGrok(sessionId, change)
    return this.changeDeepSeek(sessionId, change)
  }

  async compact(sessionId: string): Promise<boolean> {
    if (!this.links.has(sessionId)) return false
    return (await this.command(sessionId, { do: 'compact' })) === true
  }

  async usage(sessionId: string): Promise<ChatViewUsage | null> {
    const link = this.links.get(sessionId)
    if (link?.tool !== 'claude') return null
    return claudeUsageOf(await this.command(sessionId, { do: 'usage' }))
  }

  async readSubagent(
    sessionId: string,
    request: { toolUseId: string; agentId?: string },
  ): Promise<ChatViewSubagent | null> {
    const link = this.links.get(sessionId)
    if (link?.tool !== 'claude') return null
    const file = this.options.transcriptOf(sessionId)
    if (file === null) return null
    return readClaudeSubagent(file, request)
  }

  private tellSettings(sessionId: string, link: Link): void {
    link.settings = shownSettingsOf(link)
    if (link.settings !== null) {
      this.options.tell(sessionId, [{ type: 'settings', settings: link.settings }])
    }
  }

  private async changeClaude(
    sessionId: string,
    link: Link,
    change: ChatViewChange,
  ): Promise<boolean> {
    if ('mode' in change) {
      if (link.missingModes.has(change.mode)) return false
      if (link.status === 'waiting') {
        link.pendingClaude = { ...link.pendingClaude, mode: change.mode }
        this.tellSettings(sessionId, link)
        return true
      }
      return this.runClaudeOp(link, () => this.cycleClaudeMode(sessionId, link, change.mode))
    }
    if ('model' in change) {
      const resolved = this.options.resolveModel?.(sessionId, change.providerId, change.model)
      if (resolved?.tool !== 'claude') return false
      if (link.status !== 'idle') {
        link.pendingClaude = {
          ...link.pendingClaude,
          model: { value: resolved.model, change },
        }
        this.tellSettings(sessionId, link)
        return true
      }
      return this.runClaudeOp(link, () =>
        this.pickClaude(sessionId, 'model', resolved.model, change),
      )
    }
    if (link.status !== 'idle') {
      link.pendingClaude = {
        ...link.pendingClaude,
        effort: { value: change.effort, change },
      }
      this.tellSettings(sessionId, link)
      return true
    }
    return this.runClaudeOp(link, () => this.pickClaude(sessionId, 'effort', change.effort, change))
  }

  private runClaudeOp(link: Link, op: () => Promise<boolean>): Promise<boolean> {
    const next = link.claudeOps.then(op, op)
    link.claudeOps = next.then(
      () => {},
      () => {},
    )
    return next
  }

  private async pickClaude(
    sessionId: string,
    what: 'model' | 'effort',
    value: string,
    change: ChatViewChange,
  ): Promise<boolean> {
    const run = async () => (await this.command(sessionId, { do: 'pick', what, value })) === true
    const ok =
      this.options.preserveClaudeSettings === undefined
        ? await run()
        : await this.options.preserveClaudeSettings(sessionId, run)
    if (ok) this.options.onChanged?.(sessionId, change)
    return ok
  }

  private async cycleClaudeMode(sessionId: string, link: Link, wanted: string): Promise<boolean> {
    const start = link.rawSettings?.mode ?? null
    if (start === wanted) return true
    const stopped = () => this.links.get(sessionId) !== link || link.status === 'waiting'
    for (let step = 0; step < MODE_STEP.maxSteps; step += 1) {
      if (stopped()) return false
      const before = link.rawSettings?.mode ?? null
      this.options.write(sessionId, '\x1b[Z')
      let changed = false
      for (let waited = 0; waited < MODE_STEP.mostMs; waited += MODE_STEP.checkMs) {
        await sleep(MODE_STEP.checkMs)
        if (stopped()) return false
        if ((link.rawSettings?.mode ?? null) !== before) {
          changed = true
          break
        }
      }
      if (!changed) return false
      const now = link.rawSettings?.mode ?? null
      if (now === wanted) return true
      if (start !== null && now === start) {
        link.missingModes.add(wanted)
        this.tellSettings(sessionId, link)
        return false
      }
    }
    return false
  }

  private async flushClaude(sessionId: string, link: Link): Promise<void> {
    await this.runClaudeOp(link, async () => {
      if (this.links.get(sessionId) !== link || link.pendingClaude === null) return false
      const pending = link.pendingClaude
      if (pending.mode !== undefined && link.status !== 'waiting') {
        const mode = pending.mode
        delete pending.mode
        if (pending.model === undefined && pending.effort === undefined) link.pendingClaude = null
        await this.cycleClaudeMode(sessionId, link, mode)
      }
      if (link.status !== 'idle') {
        this.tellSettings(sessionId, link)
        return true
      }
      if (pending.model !== undefined) {
        const { value, change } = pending.model
        delete pending.model
        if (pending.effort === undefined && pending.mode === undefined) link.pendingClaude = null
        await this.pickClaude(sessionId, 'model', value, change)
      }
      if (pending.effort !== undefined && link.status === 'idle') {
        const { value, change } = pending.effort
        delete pending.effort
        if (pending.model === undefined && pending.mode === undefined) link.pendingClaude = null
        await this.pickClaude(sessionId, 'effort', value, change)
      }
      if (
        link.pendingClaude !== null &&
        link.pendingClaude.model === undefined &&
        link.pendingClaude.effort === undefined &&
        link.pendingClaude.mode === undefined
      ) {
        link.pendingClaude = null
      }
      this.tellSettings(sessionId, link)
      return true
    })
  }

  private async changePi(sessionId: string, change: ChatViewChange): Promise<boolean> {
    if ('mode' in change) return false
    if ('effort' in change) {
      const ok =
        (await this.command(sessionId, { do: 'pickEffort', effort: change.effort })) === true
      if (ok) this.options.onChanged?.(sessionId, change)
      return ok
    }
    const resolved = this.options.resolveModel?.(sessionId, change.providerId, change.model)
    if (resolved?.tool !== 'pi') return false
    const ok =
      (await this.command(sessionId, {
        do: 'pickModel',
        provider: resolved.provider,
        model: resolved.model,
        ...(resolved.register !== undefined && { register: resolved.register }),
      })) === true
    if (ok) this.options.onChanged?.(sessionId, change)
    return ok
  }

  private async changeDeepSeek(sessionId: string, change: ChatViewChange): Promise<boolean> {
    if ('mode' in change) {
      return (await this.command(sessionId, { do: 'pickMode', mode: change.mode })) === true
    }
    if ('effort' in change) {
      const ok =
        (await this.command(sessionId, { do: 'pickEffort', effort: change.effort })) === true
      if (ok) this.options.onChanged?.(sessionId, change)
      return ok
    }
    const resolved = this.options.resolveModel?.(sessionId, change.providerId, change.model)
    if (resolved?.tool !== 'deepseek') return false
    const ok =
      (await this.command(sessionId, {
        do: 'pickModel',
        provider: resolved.provider,
        model: resolved.model,
      })) === true
    if (ok) this.options.onChanged?.(sessionId, change)
    return ok
  }

  private async changeGrok(sessionId: string, change: ChatViewChange): Promise<boolean> {
    if ('mode' in change) {
      return (await this.command(sessionId, { do: 'pickMode', mode: change.mode })) === true
    }
    if ('effort' in change) {
      const ok =
        (await this.command(sessionId, { do: 'pickEffort', effort: change.effort })) === true
      if (ok) this.options.onChanged?.(sessionId, change)
      return ok
    }
    const resolved = this.options.resolveModel?.(sessionId, change.providerId, change.model)
    if (resolved?.tool !== 'grok') return false
    const ok =
      (await this.command(sessionId, {
        do: 'pickModel',
        provider: resolved.provider,
        model: resolved.model,
      })) === true
    if (ok) this.options.onChanged?.(sessionId, change)
    return ok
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

  /** Pi and Antigravity take pictures with a message, but none with a command, which names them. */
  private async sendWithPictures(
    sessionId: string,
    message: string,
    how: ChatViewSendHow = 'now',
  ): Promise<ChatViewSendResult> {
    const { text, pictures } = picturesOf(message)
    return commandOf(text) === null
      ? this.give(sessionId, text, pictures, how)
      : this.give(sessionId, message, [], how)
  }

  /** Has the plugin give its agent a message. */
  private async give(
    sessionId: string,
    text: string,
    pictures: string[],
    how: ChatViewSendHow = 'now',
  ): Promise<ChatViewSendResult> {
    const isTaken = await this.command(sessionId, {
      do: 'send',
      text,
      pictures,
      ...(how === 'now' ? {} : { how }),
    })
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
      queued: [],
      givesBack: false,
      request: null,
      commands: [],
      replies: new Map(),
      gone: null,
      rawSettings: null,
      settings: null,
      context: null,
      missingModes: new Set(),
      pendingClaude: null,
      claudeOps: Promise.resolve(),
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
