import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import {
  eventsAfterRows,
  NOTHING_AFTER_ROWS,
  type AfterRows,
  type ToldAfterRows,
} from '../../shared/after-rows'
import type {
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewChange,
  ChatViewCommand,
  ChatViewEvent,
  ChatViewLimit,
  ChatViewNotice,
  ChatViewRow,
  ChatViewRetraction,
  ChatViewSendHow,
  ChatViewSendResult,
  ChatViewSteerResult,
  ChatViewSettings,
  ChatViewStatus,
  ChatViewUsage,
} from '../../shared/chat-view'
import { picturesOf } from '../../shared/chat-view-pictures'
import type { ContextFill } from '../../shared/info-bar'
import {
  asksUser,
  codexAgentName,
  codexAnswers,
  codexAsk,
  codexConversationRows,
  codexEndRows,
  codexHookNotice,
  CODEX_IMPLEMENTS,
  codexPictures,
  codexPlan,
  codexPlanRow,
  codexQuestions,
  codexReply,
  codexRows,
  codexThoughtRow,
  codexThoughts,
  codexTurnOf,
  codexWarning,
  hasAgentEnded,
  isCodexText,
} from '../../shared/codex-conversation'
import { fieldsOf, listOf, textOf, type Fields } from '../../shared/conversation-parts'
import type { ChatViewState } from '../../shared/ipc'
import { issueMediaPathType } from '../../shared/issue-media'
import { parseProgramStatusReport, type ProgramState } from '../../shared/program-status'
import type { CodexServer } from '../../shared/pty-protocol'
import { pastedRequest } from '../worktrees/worktree-merges'
import type { CodexConnection, CodexListener, RequestId } from './codex-client'
import {
  commandOf,
  NOT_BACK,
  waitWhile,
  pictureIn,
  type ChatPicture,
  type SessionChats,
} from './session-chats'

/** How many turns of a conversation are read at a time. */
const TURNS = 20
/** How often to try to connect to a session's server, and how many times in a row. */
const CONNECT = { waitMs: 500, tries: 20 }
/** How often to try to read a conversation whose first turn has just begun, and how many times. */
const READ = { waitMs: 100, tries: 50 }
/** How long the server may take to tell that a conversation was gone on with, after Hoot did so. */
const RESUMED_MS = 1_000
/** How long what is being written waits for more of it. */
const WRITTEN_MS = 30
/** How long a message Codex took has to come into the conversation before it shows as one that waits. */
const UNREAD_MS = 150
/** How long the terminal has to take in what was answered elsewhere, before it is looked at. */
const TERMINAL_MS = 300
/** Between the Escape that closes a menu of the terminal's and what is done instead of it. */
const CLOSED_MS = 120
/** How often to try to take a conversation out of the archive, and how many times. */
const UNARCHIVE = { waitMs: 100, tries: 20 }
/** The longest report of a program about itself, of which a part can be at the end of what a terminal wrote (see `parseProgramStatusReport`). */
const REPORT_LENGTH = 4_096

/** What an MCP server is that Codex could not start, or that the user has to sign in to first. */
const FAILED = new Set<unknown>(['failed', 'authenticationRequired'])

/** A report of a program about itself, in what a terminal wrote. */
// oxlint-disable-next-line no-control-regex
const REPORT = /\x1b\]7501;([^\x07\x1b]*)(?:\x07|\x1b\\)/g

/** Codex's own commands that its app server takes, as Codex describes them. */
const COMMANDS: readonly ChatViewCommand[] = [
  {
    name: 'compact',
    description: 'summarize conversation to prevent hitting the context limit',
  },
  { name: 'review', description: 'review my current changes and find issues' },
]

/** A conversation the terminal of a session is on. */
interface Conversation {
  id: string
  /** The folder it is about. */
  folder: string
}

/** Something Codex asks. */
interface Pending {
  /** What the window shows of it; `null` for what only the terminal can answer. */
  ask: ChatViewAsk | null
  /**
   * How it is answered: a request of the server's, by its id and the turn it
   * is of; a question Codex goes on without an answer to, by its message; or
   * a plan, by the item it is.
   */
  by:
    | { kind: 'request'; id: RequestId; conversation: string; turn: string }
    | { kind: 'message' | 'plan'; item: string }
}

/** Something of a conversation that is told once what began before it is. */
interface Piece {
  /** `null` for a text that is still being written. */
  rows: ChatViewRow[] | null
  /** What of it is being written, by the item it is of, and the row it is to be. */
  text: string
  item: string
  row: string
  /** Of a thought: which part of its item it is (see `codexThoughts`), and when Codex began with it. */
  thought: { part: number; began: number } | null
  isPlan?: boolean
}

/** A message the user sent from the chat that is not in the conversation yet. */
interface Message {
  id: string
  text: string
  input: readonly unknown[]
  /** Being sent; taken by Codex, which has yet to read it; or kept until the turn, which takes none, is over. */
  state: 'sending' | 'sent' | 'kept'
}

/** A conversation as the window shows it. */
interface Page {
  conversation: Conversation
  /** What happened while it was read, which comes after that; `null` once it was. */
  held: ((page: Page) => void)[] | null
  /** Whether it could be read, so that the server tells of it: not before it has a message. */
  joined: boolean
  /** Whether Codex can go back in it, as it cannot in one of an earlier version's. */
  rewinds: boolean
  turn: string | null
  /** The message it began with, by its item. */
  message: string | null
  /** Whether Codex is writing what came before down in short, to go on from. */
  compacting: boolean
  pieces: Piece[]
  /** The calls that run, by their items' ids. */
  running: Map<string, Fields>
  /** The changes Codex is about to make, by their items' ids, also those of its subagents. */
  changes: Map<string, unknown>
  /** The subagents, by their conversations. */
  agents: Map<string, { name: string | null; runs: boolean }>
  /** The plan the turn made, by its item, if any. */
  plan: string | null
  /** The last turn whose message came: what Codex warns of in a turn shows after that. */
  begun: string | null
  /** What it warned of before the message of the turn came. */
  early: ChatViewNotice[]
  asks: Pending[]
  /** Has the window told in a moment of what is being written. */
  timer: NodeJS.Timeout | null
  /** What the window was told last. */
  told: ToldAfterRows
}

/** What Codex warns of beside the conversation. */
type Notices = Omit<Extract<ChatViewEvent, { type: 'notices' }>, 'type'>

const NO_NOTICES: Notices = { began: [], now: [] }
/** Modes Hoot offers for Codex, in the menu's order. */
const CODEX_MODES = ['acceptEdits', 'plan', 'auto', 'bypassPermissions']

const NOTHING_TOLD: Link['told'] = {
  status: 'idle',
  since: null,
  turn: null,
  compacting: false,
  asks: [],
  notices: NO_NOTICES,
  settings: null,
  context: null,
}

/** A session whose terminal is attached to an app server of its own. */
interface Link {
  readonly sessionId: string
  readonly server: CodexServer
  /** What its terminal wrote last, while Hoot waits for it to be ready; `null` once it was. */
  output: string | null
  /** Whether Hoot found it running, or lost it for a while, rather than has just started it. */
  found: boolean
  connection: CodexConnection | null
  conversation: Conversation | null
  status: ChatViewStatus
  /** Since when, in milliseconds since the Unix epoch; `null` where Hoot found it at that. */
  since: number | null
  /** Whether the conversations it begins skip permissions, as it was started to. */
  skips: boolean
  /** Whether Hoot itself has its conversation go back now, and reads it once it has. */
  rewinds: boolean
  /** The conversations Hoot itself has just gone on with, which the server tells of as of those the terminal does. */
  resumed: Set<string>
  /** The skills Codex has for the conversation, with the files they are in. */
  skills: Map<string, string>
  /** The questions and plans the user was asked, by their items; `null` once answered or put away. */
  asked: Map<string, Pending | null>
  /** The messages the user sent that are not in the conversation yet, the first first. */
  messages: Message[]
  /**
   * The review the turn that runs is, if it is one: whether it goes on, so
   * that what is written is the reviewer's, not the conversation's, and the
   * rows that tell of it, if Hoot was told as it began.
   */
  review: { runs: boolean; rows: ChatViewRow[] } | null
  /** What Codex warned of that is about no conversation, such as a setting it does not know. */
  warnings: ChatViewNotice[]
  /** The MCP servers it could not start; `null` before it was asked for them. */
  failedServers: Set<string> | null
  /** What it warned of in the conversation: the same again is told once, as in the terminal. */
  warned: Set<string>
  /** The request it is about to try again, by what went wrong; `null` for none. */
  retry: ChatViewNotice | null
  /** How many rows the window wants of the conversation; `null` while it does not show it. */
  rows: number | null
  page: Page | null
  /** What the window is to be told of what happens now. */
  events: ChatViewEvent[]
  /** Current model, effort and permission mode reported by Codex. */
  settings: ChatViewSettings | null
  /** Latest context window fill reported by Codex. */
  context: ContextFill | null
  told: Pick<ChatViewState, 'status' | 'since' | 'turn' | 'compacting'> & {
    asks: readonly Pending[]
    notices: Notices
    settings: ChatViewSettings | null
    context: ContextFill | null
  }
}

export interface CodexChatsOptions {
  connect(socket: string, listener: CodexListener): Promise<CodexConnection>
  /** Types into a session's terminal, as the user would. */
  write(sessionId: string, data: string): void
  /** What the terminal of a session says it does. */
  programState(sessionId: string): Promise<ProgramState | null>
  /** Tells the window of a session's chat view, what happened at once in one go. */
  tell(sessionId: string, events: ChatViewEvent[]): void
  /** Resolves a model pick in Hoot's names to Codex's model id; `null` when it belongs to another provider. */
  resolveModel?(sessionId: string, providerId: string, model: string | null): string | null
  /** Records a model or effort change made from the chat view. */
  onChanged?(sessionId: string, change: ChatViewChange): void
}

/** Maps Codex's collaboration mode, approval policy, reviewer and sandbox to Hoot's mode names. */
function codexModeOf(source: Fields): string {
  if (fieldsOf(source.collaborationMode).mode === 'plan') return 'plan'
  const sandbox = fieldsOf(source.sandboxPolicy ?? source.sandbox).type
  if (source.approvalPolicy === 'never' && sandbox === 'dangerFullAccess') {
    return 'bypassPermissions'
  }
  if (
    source.approvalsReviewer === 'auto_review' ||
    source.approvalsReviewer === 'guardian_subagent'
  ) {
    return 'auto'
  }
  if (sandbox === 'workspaceWrite') return 'acceptEdits'
  return 'default'
}

/** Extracts `ChatViewSettings` from a `thread/resume` answer or `thread/settings/updated` payload. */
function codexSettingsOf(source: Fields): ChatViewSettings | null {
  const model = textOf(source.model)
  if (model === '') return null
  const effort = textOf(source.effort ?? source.reasoningEffort) || null
  return {
    model: { provider: null, id: model },
    effort,
    mode: codexModeOf(source),
    modes: CODEX_MODES,
  }
}

/** Extracts `ContextFill` from a `thread/tokenUsage/updated` notification. */
function codexContextOf(params: Fields): ContextFill | null {
  const usage = fieldsOf(params.tokenUsage)
  const last = fieldsOf(usage.last)
  const tokens = typeof last.totalTokens === 'number' ? last.totalTokens : null
  if (tokens === null) return null
  const window = typeof usage.modelContextWindow === 'number' ? usage.modelContextWindow : null
  const percent = window !== null && window > 0 ? Math.min(100, (tokens / window) * 100) : 0
  return { percent, tokens, window }
}

/** Extracts rate limits from `account/rateLimits/read`. */
function codexLimitsOf(response: Fields | null): ChatViewLimit[] {
  const snap = fieldsOf(response?.rateLimits)
  const limits: ChatViewLimit[] = []
  for (const key of ['primary', 'secondary'] as const) {
    const win = fieldsOf(snap[key])
    if (typeof win.usedPercent !== 'number') continue
    const minutes = typeof win.windowDurationMins === 'number' ? win.windowDurationMins : null
    const rawReset = typeof win.resetsAt === 'number' ? win.resetsAt : null
    // Codex reports Unix timestamps in seconds.
    const resets = rawReset === null ? null : rawReset < 1e12 ? rawReset * 1_000 : rawReset
    limits.push({ minutes, percent: win.usedPercent, resets })
  }
  return limits
}

/** Whether a conversation is one the user has, rather than a subagent's, or one Codex keeps for itself. */
function isUsers({ ephemeral, parentThreadId, threadSource }: Fields): boolean {
  return ephemeral !== true && !parentThreadId && (threadSource ?? 'user') === 'user'
}

/** When something happened in a conversation last, in seconds since the Unix epoch. */
function lastUsed({ createdAt, updatedAt, recencyAt }: Fields): number {
  return Math.max(...[createdAt, updatedAt, recencyAt].map((at) => Number(at) || 0))
}

/** What the server says a conversation does. */
function statusOf(value: unknown): ChatViewStatus {
  const { type, activeFlags } = fieldsOf(value)
  if (type !== 'active') return 'idle'
  return Array.isArray(activeFlags) && activeFlags.length > 0 ? 'waiting' : 'busy'
}

/**
 * The chat views of the Codex sessions. The terminal of each is attached to
 * an app server of the session's own (see `codexServerLaunch`), and so is
 * Hoot, a second client that finds out which conversation the terminal is
 * on. Only while the window shows it as a chat does Hoot follow what happens
 * in it; the messages the user writes there start a turn as those written in
 * the terminal do, or go to the one that runs, and what Codex asks is asked
 * in both, where the first answer counts.
 */
export class CodexChats implements SessionChats {
  private readonly links = new Map<string, Link>()
  /** The last number given to an answer being written or something asked. */
  private lastId = 0

  constructor(private readonly options: CodexChatsOptions) {}

  has(sessionId: string): boolean {
    return this.links.has(sessionId)
  }

  list(): Record<string, ChatViewState> {
    return Object.fromEntries(
      [...this.links.values()]
        .filter(({ conversation }) => conversation !== null)
        .map((link) => [
          link.sessionId,
          {
            tool: 'codex',
            status: this.statusOf(link),
            since: link.since,
            waitingFor: null,
            turn: link.page?.turn ?? null,
            compacting: link.page?.compacting ?? false,
            asks: shown(link.page?.asks ?? []),
            ...(link.settings !== null && { settings: link.settings }),
            ...(link.context !== null && { context: link.context }),
          },
        ]),
    )
  }

  /**
   * Follows a session whose terminal is attached to `server`. One that has
   * just started is connected to once its terminal was: whose client is the
   * first gives its name to all the server asks of others. `found` is one
   * that has long run, as Hoot started again.
   */
  follow(sessionId: string, server: CodexServer, found: boolean): void {
    if (this.links.has(sessionId)) return
    const link: Link = {
      sessionId,
      server,
      output: '',
      found,
      connection: null,
      conversation: null,
      status: 'idle',
      since: null,
      skips: server.skipsPermissions,
      rewinds: false,
      resumed: new Set(),
      skills: new Map(),
      asked: new Map(),
      messages: [],
      review: null,
      warnings: [],
      failedServers: null,
      warned: new Set(),
      retry: null,
      rows: null,
      page: null,
      events: [],
      settings: null,
      context: null,
      told: NOTHING_TOLD,
    }
    this.links.set(sessionId, link)
    if (found) this.terminalReady(link)
  }

  /** Takes in what a session's terminal wrote, which tells when Codex is ready there. */
  terminalWrote(sessionId: string, data: string): void {
    const link = this.links.get(sessionId)
    if (link === undefined || link.output === null) return
    const output = link.output + data
    const reports = [...output.matchAll(REPORT)].map(([, body]) => parseProgramStatusReport(body!))
    // Before it is, a menu can ask something, as whether to update, which reports with an id.
    if (reports.some((report) => report?.id === null)) this.terminalReady(link)
    else link.output = output.slice(-REPORT_LENGTH)
  }

  /** Takes in the conversation a session is on, as Codex tells with each message the user sends. */
  conversationReported(sessionId: string, id: string): void {
    const link = this.links.get(sessionId)
    if (link === undefined) return
    if (link.output !== null) this.terminalReady(link)
    else if (link.conversation !== null && link.conversation.id !== id) void this.look(link, id)
  }

  open(sessionId: string, rows: number): void {
    const link = this.links.get(sessionId)
    if (link === undefined) return
    link.rows = rows
    // A window that was loaded again knows nothing of it.
    link.told.notices = NO_NOTICES
    void this.read(link)
  }

  close(sessionId: string): void {
    const link = this.links.get(sessionId)
    if (link === undefined) return
    link.rows = null
    this.update(link, () => this.leavePage(link))
  }

  /** Its terminal keeps what is written there to itself. */
  async draft(): Promise<string | null> {
    return null
  }

  /**
   * What the user writes in the chat stays there, for them to find it again,
   * but for a command only the terminal takes, which is written there for
   * them to send.
   */
  async setDraft(sessionId: string, text: string): Promise<boolean> {
    const link = this.links.get(sessionId)
    const command = commandOf(text)
    if (link === undefined || command === null || takes(link, command.name)) return false
    if ((await this.options.programState(sessionId)) === 'blocked') return false
    this.options.write(sessionId, pastedRequest(text, true))
    return true
  }

  async send(
    sessionId: string,
    text: string,
    how: ChatViewSendHow = 'now',
  ): Promise<ChatViewSendResult> {
    const link = this.links.get(sessionId)
    if (link?.conversation == null) return 'refused'
    const { text: words, pictures } = picturesOf(text)
    const command = commandOf(words)
    const input: unknown[] = pictures.map((path) => ({ type: 'localImage', path }))
    const running = (link.page?.turn ?? null) !== null
    if (command === null) {
      if (words !== '') input.unshift({ type: 'text', text: words, text_elements: [] })
      return this.sendMessage(link, text, input, how)
    }
    const { name, rest } = command
    if (!takes(link, name)) await this.commands(sessionId)
    if (!takes(link, name)) return 'refused'
    const skill = isOwn(name) ? undefined : link.skills.get(name)
    if (skill !== undefined) {
      const called = `$${name}${rest === '' ? '' : ` ${rest}`}`
      input.unshift(
        { type: 'text', text: called, text_elements: [] },
        { type: 'skill', name, path: skill },
      )
      return this.sendMessage(link, text, input, how)
    }
    if (how === 'queue' && running) {
      const message: Message = { id: randomUUID(), text, input, state: 'kept' }
      this.update(link, () => {
        link.messages.push(message)
      })
      return 'sent'
    }
    const threadId = link.conversation.id
    const target =
      rest === '' ? { type: 'uncommittedChanges' } : { type: 'custom', instructions: rest }
    await this.putAskAway(link)
    const done =
      name === 'review'
        ? await this.request(link, 'review/start', { threadId, target })
        : await this.request(link, 'thread/compact/start', { threadId })
    return done === null ? 'refused' : 'sent'
  }

  async steer(sessionId: string, text: string): Promise<ChatViewSteerResult> {
    const link = this.links.get(sessionId)
    const message = link?.messages.findLast((each) => each.state === 'kept' && each.text === text)
    if (link === undefined || message === undefined) return 'refused'
    const command = commandOf(picturesOf(text).text)
    if (command !== null && (command.name === 'review' || command.name === 'compact')) {
      if ((link.page?.turn ?? null) !== null) return 'queued'
    }
    const result = await this.startTurn(link, message)
    if (result === 'kept') return 'queued'
    return result === 'refused' ? 'refused' : 'sent'
  }

  /** What Codex has, it does not give back. */
  async retract(sessionId: string, text: string): Promise<ChatViewRetraction> {
    const link = this.links.get(sessionId)
    const message = link?.messages.findLast((each) => each.state === 'kept' && each.text === text)
    if (link === undefined || message === undefined) return NOT_BACK
    this.update(link, () => {
      link.messages = link.messages.filter((other) => other !== message)
    })
    return { isBack: true, rest: '' }
  }

  async stop(sessionId: string): Promise<string> {
    const link = this.links.get(sessionId)
    const page = link?.page
    if (link !== undefined && page != null && page.turn !== null) {
      const params = { threadId: page.conversation.id, turnId: page.turn }
      await this.request(link, 'turn/interrupt', params)
    }
    return ''
  }

  /** Codex itself ends the turn that runs as it goes back. */
  async rewind(sessionId: string, before: string): Promise<boolean> {
    const link = this.links.get(sessionId)
    if (link?.conversation == null) return false
    const { id: threadId } = link.conversation
    link.rewinds = true
    try {
      const params = { threadId, beforeTurnId: codexTurnOf(before) }
      if ((await this.request(link, 'thread/revert', params)) === null) return false
      await this.refreshTerminal(link, threadId)
    } finally {
      link.rewinds = false
    }
    // The server tells it to who had it go back from then on.
    if (link.rows === null) await this.unsubscribe(link, threadId)
    await this.read(link)
    return true
  }

  answer(sessionId: string, askId: number, answer: ChatViewAnswer): void {
    const link = this.links.get(sessionId)
    const page = link?.page
    const pending = page?.asks.find(({ ask }) => ask?.id === askId)
    if (link === undefined || page == null || pending?.ask == null) return
    this.update(link, () => {
      page.asks = page.asks.filter((other) => other !== pending)
    })
    const { ask, by } = pending
    switch (by.kind) {
      case 'request': {
        const reply = codexReply(ask, answer)
        if (reply === null) {
          const params = { threadId: by.conversation, turnId: by.turn }
          void this.request(link, 'turn/interrupt', params)
        } else link.connection?.reply(by.id, reply)
        if (by.conversation !== page.conversation.id) void this.closeLeftOver(link)
        return
      }
      case 'message':
        link.asked.set(by.item, null)
        if (!answer.allow) return
        void this.sendMessage(link, '', [
          { type: 'text', text: codexAnswers(ask, answer.answers ?? {}), text_elements: [] },
        ])
        return
      case 'plan':
        link.asked.set(by.item, null)
        void this.closePlan(link).then(() => {
          if (answer.allow) void this.goByPlan(link, page)
        })
    }
  }

  async commands(sessionId: string): Promise<ChatViewCommand[]> {
    const link = this.links.get(sessionId)
    if (link?.conversation == null) return []
    const cwds = [link.conversation.folder]
    const listed = await this.request(link, 'skills/list', { cwds })
    const skills = listOf(listed?.data)
      .flatMap(({ skills: all }) => listOf(all))
      .filter(({ enabled }) => enabled === true)
    link.skills = new Map(skills.map(({ name, path }) => [textOf(name), textOf(path)]))
    return [
      ...COMMANDS,
      ...skills.map((skill) => ({
        name: textOf(skill.name),
        description: textOf(skill.shortDescription) || textOf(skill.description),
      })),
    ]
  }

  /** Codex keeps what a tool of an MCP server's gave back, but of a picture it looked at only the file. */
  async picture(sessionId: string, call: string, index: number): Promise<ChatPicture | null> {
    const link = this.links.get(sessionId)
    const threadId = link?.page?.conversation.id
    if (link === undefined || threadId === undefined) return null
    const [turnId, ...item] = call.split('/')
    const params = { threadId, turnId, itemIds: [item.join('/')] }
    const read = await this.request(link, 'thread/items/read', params)
    const picture = codexPictures(fieldsOf(listOf(read?.data)[0]?.item))[index]
    if (picture === undefined) return null
    return 'uri' in picture ? pictureIn(picture.uri) : pictureAt(picture.path, picture.at)
  }

  async change(sessionId: string, change: ChatViewChange): Promise<boolean> {
    const link = this.links.get(sessionId)
    const threadId = link?.conversation?.id
    if (link === undefined || threadId === undefined) return false
    if ('model' in change) {
      const model = this.options.resolveModel?.(sessionId, change.providerId, change.model) ?? null
      if (model === null) return false
      const updated = await this.request(link, 'thread/settings/update', { threadId, model })
      if (updated === null) return false
      this.update(link, () => {
        if (link.settings !== null) {
          link.settings = { ...link.settings, model: { provider: null, id: model } }
        }
      })
      this.options.onChanged?.(sessionId, change)
      return true
    }
    if ('effort' in change) {
      const updated = await this.request(link, 'thread/settings/update', {
        threadId,
        effort: change.effort,
      })
      if (updated === null) return false
      this.update(link, () => {
        if (link.settings !== null) link.settings = { ...link.settings, effort: change.effort }
      })
      this.options.onChanged?.(sessionId, change)
      return true
    }
    const model = link.settings?.model?.id ?? ''
    const effort = link.settings?.effort ?? null
    const collaboration = (mode: 'plan' | 'default') =>
      model === ''
        ? undefined
        : { mode, settings: { model, reasoning_effort: effort, developer_instructions: null } }
    const workspaceWrite = {
      type: 'workspaceWrite',
      writableRoots: [],
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
      networkAccess: false,
    }
    let params: Record<string, unknown>
    switch (change.mode) {
      case 'plan':
        params = { threadId, collaborationMode: collaboration('plan') }
        break
      case 'acceptEdits':
        params = {
          threadId,
          collaborationMode: collaboration('default'),
          approvalPolicy: 'on-request',
          approvalsReviewer: 'user',
          sandboxPolicy: workspaceWrite,
        }
        break
      case 'auto':
        params = {
          threadId,
          collaborationMode: collaboration('default'),
          approvalPolicy: 'on-request',
          approvalsReviewer: 'auto_review',
          sandboxPolicy: workspaceWrite,
        }
        break
      case 'bypassPermissions':
        params = {
          threadId,
          collaborationMode: collaboration('default'),
          approvalPolicy: 'never',
          sandboxPolicy: { type: 'dangerFullAccess' },
        }
        break
      default:
        return false
    }
    const updated = await this.request(link, 'thread/settings/update', params)
    if (updated === null) return false
    this.update(link, () => {
      if (link.settings !== null) link.settings = { ...link.settings, mode: change.mode }
    })
    return true
  }

  async compact(sessionId: string): Promise<boolean> {
    const link = this.links.get(sessionId)
    const threadId = link?.conversation?.id
    if (link === undefined || threadId === undefined) return false
    return (await this.request(link, 'thread/compact/start', { threadId })) !== null
  }

  async usage(sessionId: string): Promise<ChatViewUsage | null> {
    const link = this.links.get(sessionId)
    if (link === undefined) return null
    const response = await this.request(link, 'account/rateLimits/read', {})
    const limits = codexLimitsOf(response)
    return { parts: [], limits, cost: null }
  }

  forget(sessionId: string): void {
    const link = this.links.get(sessionId)
    if (link === undefined) return
    this.links.delete(sessionId)
    this.disconnected(link)
  }

  private follows(link: Link): boolean {
    return this.links.get(link.sessionId) === link
  }

  /** Does something with a session, and tells the window in one go what came of it. */
  private update(link: Link, act: () => void): void {
    act()
    if (link.conversation === null) return
    const { page, events, told, since, settings, context } = link
    link.events = []
    if (page?.held === null) {
      events.push(...eventsAfterRows(page.told, afterRows(page, link.messages)))
    }
    const status = this.statusOf(link)
    const turn = page?.turn ?? null
    const compacting = page?.compacting ?? false
    const does = status !== told.status || since !== told.since
    if (does || turn !== told.turn || compacting !== told.compacting) {
      events.push({ type: 'state', status, since, waitingFor: null, turn, compacting })
    }
    const asks = page?.asks ?? []
    if (asks.length !== told.asks.length || asks.some((ask, index) => ask !== told.asks[index])) {
      events.push({ type: 'asks', asks: shown(asks) })
    }
    const notices = noticesOf(link)
    if (!isDeepStrictEqual(notices, told.notices)) events.push({ type: 'notices', ...notices })
    if (settings !== null && !isDeepStrictEqual(settings, told.settings)) {
      events.push({ type: 'settings', settings })
    }
    if (!isDeepStrictEqual(context, told.context)) {
      events.push({ type: 'context', context })
    }
    link.told = { status, since, turn, compacting, asks, notices, settings, context }
    if (events.length > 0) this.options.tell(link.sessionId, events)
  }

  /** What a session does: also while something is asked that the server does not count, as by a subagent. */
  private statusOf({ status, page }: Link): ChatViewStatus {
    const asked = page?.asks.some(({ by }) => by.kind === 'request') ?? false
    return asked ? 'waiting' : status
  }

  /** Has the server of a session do something; `null` where it does not. */
  private async request(link: Link, method: string, params: object): Promise<Fields | null> {
    if (link.connection === null) return null
    try {
      return await link.connection.request(method, params)
    } catch (error) {
      console.error('Codex did not do what its chat asked:', error)
      return null
    }
  }

  /** Codex is ready in a session's terminal, and so connected to its server. */
  private terminalReady(link: Link): void {
    link.output = null
    void this.connect(link)
  }

  /** Connects to a session's server; not to one that is not there, as where Codex could not start one. */
  private async connect(link: Link): Promise<void> {
    for (let tries = 0; tries < CONNECT.tries; tries += 1) {
      if (tries > 0) await sleep(CONNECT.waitMs)
      if (!this.follows(link)) return
      let connection: CodexConnection
      try {
        connection = await this.options.connect(link.server.socket, {
          notified: (method, params) => this.notified(link, method, params),
          asked: (id, method, params) => this.asked(link, id, method, params),
          closed: () => {
            this.disconnected(link)
            if (this.follows(link)) void this.connect(link)
          },
        })
      } catch (error) {
        if (fieldsOf(error).code === 'ENOENT') return
        continue
      }
      if (!this.follows(link)) return connection.close()
      link.connection = connection
      await this.look(link)
      return
    }
  }

  private disconnected(link: Link): void {
    if (link.page?.timer != null) clearTimeout(link.page.timer)
    link.connection?.close()
    const had = link.conversation !== null
    Object.assign(link, { connection: null, conversation: null, found: true })
    Object.assign(link, { status: 'idle', since: null })
    Object.assign(link, { page: null, rows: null, messages: [], review: null, events: [] })
    Object.assign(link, {
      warnings: [],
      failedServers: null,
      warned: new Set(),
      retry: null,
      settings: null,
      context: null,
    })
    link.told = NOTHING_TOLD
    if (had) this.options.tell(link.sessionId, [{ type: 'available', tool: null }])
  }

  /**
   * Finds out which conversation the terminal is on: `id`, if that is one of
   * the user's, or as Hoot connects, the one something happened in last.
   */
  private async look(link: Link, id?: string): Promise<void> {
    const { connection } = link
    if (connection === null) return
    try {
      const threads = await threadsOf(connection, id)
      const latest = threads
        .filter(isUsers)
        .toSorted((a, b) => lastUsed(a) - lastUsed(b))
        .at(-1)
      if (latest === undefined || link.connection !== connection) return
      // One the server told of meanwhile is newer.
      if (id === undefined && link.conversation !== null) return
      this.moved(link, latest, id === undefined && !link.found)
    } catch (error) {
      console.error('Could not tell which conversation Codex is on:', error)
    }
  }

  /** The terminal is on another conversation: one it `began`, or went on with. */
  private moved(link: Link, thread: Fields, began: boolean): void {
    const before = link.conversation
    const conversation = { id: textOf(thread.id), folder: textOf(thread.cwd) }
    if (before?.id === conversation.id) return
    this.update(link, () => {
      this.leavePage(link)
      link.conversation = conversation
      link.status = statusOf(thread.status)
      link.since = null
      link.messages = []
      link.review = null
      link.warned = new Set()
      link.context = null
      if (before === null) link.events.push({ type: 'available', tool: 'codex' })
    })
    if (began && link.skips) void this.skipPermissions(link, before, conversation)
    void this.readSettings(link, conversation)
    void this.read(link)
  }

  /** Reads initial settings for a new or idle thread where `readTurns` may not run yet. */
  private async readSettings(link: Link, conversation: Conversation): Promise<void> {
    const read = await this.request(link, 'config/read', {
      cwd: conversation.folder,
      includeLayers: false,
    })
    if (link.conversation !== conversation || link.settings !== null || read === null) return
    const config = fieldsOf(read.config)
    const model = textOf(config.model)
    if (model === '') return
    const effort = textOf(config.model_reasoning_effort) || null
    const mode = link.skips ? 'bypassPermissions' : 'acceptEdits'
    this.update(link, () => {
      if (link.settings === null) {
        link.settings = { model: { provider: null, id: model }, effort, mode, modes: CODEX_MODES }
      }
    })
  }

  /**
   * Has a conversation skip permissions, in a session started to that goes
   * on with an earlier one, which the terminal can then not say itself. As
   * in any other session that skips them, one begun later does too, until
   * the user picked otherwise in the one `before`.
   */
  private async skipPermissions(
    link: Link,
    before: Conversation | null,
    { id: threadId }: Conversation,
  ): Promise<void> {
    if (before !== null) {
      try {
        const { approvalPolicy, sandbox } = await this.resume(link, before.id)
        link.skips = approvalPolicy === 'never' && fieldsOf(sandbox).type === 'dangerFullAccess'
        if (link.page?.conversation.id !== before.id) void this.unsubscribe(link, before.id)
      } catch {
        // One without a message cannot be read, and is as it began.
      }
    }
    if (!link.skips) return
    await this.request(link, 'thread/settings/update', {
      threadId,
      approvalPolicy: 'never',
      sandboxPolicy: { type: 'dangerFullAccess' },
    })
  }

  /** Has the server tell Hoot of a conversation from now on, and what it is like. */
  private async resume(link: Link, threadId: string, more: object = {}): Promise<Fields> {
    const { connection } = link
    if (connection === null) throw new Error('not connected')
    link.resumed.add(threadId)
    try {
      return await connection.request('thread/resume', { threadId, excludeTurns: true, ...more })
    } finally {
      setTimeout(() => link.resumed.delete(threadId), RESUMED_MS).unref()
    }
  }

  /**
   * Has the terminal of a session read its conversation again once that went
   * back, as it goes on showing all of it otherwise. It does so with one that
   * comes out of the archive. Going there ends the subagents that run: while
   * one does, the terminal is left as it is.
   */
  private async refreshTerminal(link: Link, threadId: string): Promise<void> {
    if (link.connection === null) return
    const threads = await threadsOf(link.connection).catch(() => null)
    const others = threads?.filter(({ id }) => id !== threadId)
    if (others?.every(({ status }) => statusOf(status) === 'idle') !== true) return
    if ((await this.request(link, 'thread/archive', { threadId })) === null) return
    for (let tries = 1; tries <= UNARCHIVE.tries; tries += 1) {
      if ((await this.request(link, 'thread/unarchive', { threadId })) !== null) return
      await sleep(UNARCHIVE.waitMs)
    }
  }

  private async unsubscribe(link: Link, threadId: string): Promise<void> {
    await link.connection?.request('thread/unsubscribe', { threadId }).catch(() => {})
  }

  /** The window shows the conversation no more, or another. */
  private leavePage(link: Link): void {
    const { page } = link
    if (page === null) return
    if (page.timer !== null) clearTimeout(page.timer)
    link.page = null
    link.retry = null
    if (page.joined) {
      for (const id of [page.conversation.id, ...page.agents.keys()])
        void this.unsubscribe(link, id)
    }
  }

  /** Reads the conversation for the window, if that shows it, and follows it from there on. */
  private async read(link: Link): Promise<void> {
    const { conversation, rows: wanted, page: before } = link
    if (link.connection === null || conversation === null || wanted === null) return
    if (before?.timer != null) clearTimeout(before.timer)
    const page: Page = {
      conversation,
      held: [],
      joined: before?.joined ?? false,
      rewinds: false,
      turn: before?.turn ?? null,
      message: null,
      compacting: false,
      pieces: [],
      running: new Map(),
      changes: before?.changes ?? new Map(),
      agents: before?.agents ?? new Map(),
      plan: null,
      begun: before?.begun ?? null,
      early: before?.early ?? [],
      asks: before?.asks ?? [],
      timer: null,
      told: { ...NOTHING_AFTER_ROWS },
    }
    link.page = page
    void this.readServers(link, conversation)
    for (let tries = 1; ; tries += 1) {
      try {
        const { resumed, turns, earlier } = await this.readTurns(link, conversation.id, wanted)
        if (link.page !== page) return
        this.update(link, () => this.show(link, page, resumed, turns, earlier))
        return
      } catch (error) {
        if (link.page !== page) return
        // One without a message has nothing to read yet, and what follows is told once it has.
        if (link.status === 'idle' || tries === READ.tries) {
          if (link.status !== 'idle')
            console.error('Could not read a conversation of Codex:', error)
          this.update(link, () => {
            page.held = null
            page.turn = null
            link.events.push({ type: 'rows', rows: [], reset: true, earlier: false })
          })
          return
        }
      }
      await sleep(READ.waitMs)
      if (link.page !== page) return
    }
  }

  /** The last turns of a conversation, as many as make so many rows, the first first. */
  private async readTurns(
    link: Link,
    threadId: string,
    wanted: number,
  ): Promise<{ resumed: Fields; turns: Fields[]; earlier: boolean }> {
    const asked = { limit: TURNS, sortDirection: 'desc', itemsView: 'full' }
    const resumed = await this.resume(link, threadId, { initialTurnsPage: asked })
    const turns: Fields[] = []
    let count = 0
    let read = fieldsOf(resumed.initialTurnsPage)
    for (;;) {
      const page = listOf(read.data)
      turns.push(...page)
      count += page.reduce((sum, { items }) => sum + listOf(items).length, 0)
      const cursor = read.nextCursor ?? null
      if (cursor === null || count >= wanted) {
        return { resumed, turns: turns.toReversed(), earlier: cursor !== null }
      }
      read = await link.connection!.request('thread/turns/list', { threadId, cursor, ...asked })
    }
  }

  /**
   * Finds out which MCP servers Codex could not start for a conversation,
   * which it told only its terminal, as that began. It is asked for one at a
   * time: asked for all, it starts those that failed anew. Of a later
   * conversation only for those, as asking also starts one that waits there
   * until it is needed.
   */
  private async readServers(link: Link, conversation: Conversation): Promise<void> {
    const { id: threadId, folder: cwd } = conversation
    const names = [...(link.failedServers ?? [])]
    if (link.failedServers === null) {
      const read = await this.request(link, 'config/read', { cwd, includeLayers: false })
      names.push(...Object.keys(fieldsOf(fieldsOf(read?.config).mcp_servers)))
    }
    const states = await Promise.all(
      names.map(async (serverName) => {
        const params = { threadId, serverName, detail: 'toolsAndAuthOnly' }
        const listed = await this.request(link, 'mcpServerStatus/list', params)
        return listOf(listed?.data)[0]?.runtimeStatus
      }),
    )
    if (link.conversation !== conversation) return
    this.update(link, () => {
      link.failedServers = new Set(names.filter((_, index) => FAILED.has(states[index])))
    })
  }

  /** Tells the window of a conversation that was read, and what happened in it since. */
  private show(link: Link, page: Page, resumed: Fields, turns: Fields[], earlier: boolean): void {
    const held = page.held ?? []
    page.held = null
    page.joined = true
    page.asks = page.asks.filter(({ by }) => by.kind === 'request')
    const settings = codexSettingsOf(resumed)
    if (settings !== null) link.settings = settings
    const { status, historyMode } = fieldsOf(resumed.thread)
    link.status = statusOf(status)
    page.rewinds = historyMode === 'paginated'
    const last = turns.at(-1)
    const runs = last?.status === 'inProgress'
    const over = runs ? turns.slice(0, -1) : turns
    const rows = codexConversationRows(over, page.rewinds)
    link.events.push({ type: 'rows', rows, reset: true, earlier })
    page.turn = null
    const all = turns.flatMap(({ items }) => listOf(items))
    noteAgents(page, all)
    // The server tells what a subagent asked before only as its own conversation is gone on with.
    for (const [id, { runs: asks }] of page.agents) {
      if (asks) void this.resume(link, id).catch(() => {})
    }
    const read = new Set(all.map(({ clientId }) => clientId))
    link.messages = link.messages.filter(({ id }) => !read.has(id))
    if (runs) {
      page.turn = textOf(last.id)
      if (typeof last.startedAt === 'number') link.since ??= last.startedAt * 1_000
      this.put(link, page, link.review?.rows ?? [])
      for (const item of listOf(last.items)) {
        this.itemBegan(link, page, page.turn, item)
        if (isDone(item)) this.itemEnded(link, page, page.turn, item)
      }
    } else if (last !== undefined) {
      page.begun = textOf(last.id)
      const items = listOf(last.items)
      const planned = fieldsOf(resumed.collaborationMode).mode === 'plan'
      const plan = planned ? items.findLast(({ type }) => type === 'plan') : undefined
      if (plan !== undefined) page.plan = textOf(plan.id)
      this.askPlan(link, page, last.status)
      // What the user has not written anything after.
      const since = items.slice(items.findLastIndex(({ type }) => type === 'userMessage') + 1)
      for (const item of since) this.askQuestions(link, page, item)
    }
    for (const act of held) act(page)
  }

  private notified(link: Link, method: string, params: Fields): void {
    const id = textOf(params.threadId)
    const isCurrent = id !== '' && id === link.conversation?.id
    // The turn goes on, or is over.
    if (link.retry !== null && isCurrent && /^(?:item|turn)\//.test(method)) {
      this.update(link, () => (link.retry = null))
    }
    switch (method) {
      case 'thread/started': {
        const thread = fieldsOf(params.thread)
        if (isUsers(thread)) this.moved(link, thread, true)
        return
      }
      // The server tells what a conversation is to reach each time one is gone on with, as it is in the terminal.
      case 'thread/goal/updated':
      case 'thread/goal/cleared': {
        const resumed = (params.turnId ?? null) === null && !link.resumed.has(id)
        if (!isCurrent && resumed && link.conversation !== null) void this.look(link, id)
        return
      }
      case 'thread/status/changed':
        if (!isCurrent) return
        this.update(link, () => {
          const status = statusOf(params.status)
          if (status !== link.status) Object.assign(link, { status, since: Date.now() })
          if (status === 'idle') link.review = null
        })
        if (link.status === 'idle') void this.sendKept(link)
        // Its first turn began.
        else if (link.page?.held === null && !link.page.joined) void this.read(link)
        return
      case 'thread/reverted':
        if (isCurrent && !link.rewinds) void this.read(link)
        return
      case 'thread/settings/updated': {
        if (!isCurrent) return
        const settings = codexSettingsOf(fieldsOf(params.threadSettings))
        if (settings !== null) this.update(link, () => (link.settings = settings))
        return
      }
      case 'thread/tokenUsage/updated': {
        if (!isCurrent) return
        const context = codexContextOf(params)
        if (context !== null) this.update(link, () => (link.context = context))
        return
      }
      case 'serverRequest/resolved':
        this.onPage(link, (page) => {
          const { requestId } = params
          page.asks = page.asks.filter(({ by }) => by.kind !== 'request' || by.id !== requestId)
        })
        return
      case 'item/started':
      case 'item/completed':
        this.onPage(link, (page) => {
          const item = fieldsOf(params.item)
          const began = method === 'item/started'
          if (began && item.type === 'fileChange') page.changes.set(textOf(item.id), item.changes)
          if (!began) page.changes.delete(textOf(item.id))
          noteAgents(page, [item])
          if (!isCurrent) return
          const turn = this.turnOf(link, page, params)
          if (began) this.itemBegan(link, page, turn, item)
          else this.itemEnded(link, page, turn, item)
        })
        return
      case 'item/agentMessage/delta':
      case 'item/plan/delta':
      case 'item/reasoning/summaryPartAdded':
      case 'item/reasoning/summaryTextDelta':
      case 'item/reasoning/textDelta':
        if (isCurrent) this.wrote(link, params)
        return
      case 'turn/plan/updated':
        if (!isCurrent) return
        this.onPage(link, (page) => {
          const item = { type: 'todoList', id: 'todo-list', steps: params.plan }
          this.put(link, page, codexRows(this.turnOf(link, page, params), item, 'whole'))
        })
        return
      case 'turn/started':
        if (!isCurrent) return
        this.onPage(link, (page) => {
          page.turn = textOf(fieldsOf(params.turn).id)
          page.message = null
          page.plan = null
          page.asks = page.asks.filter(({ by }) => by.kind !== 'plan')
        })
        return
      case 'turn/completed':
        if (isCurrent)
          this.onPage(link, (page) => this.turnEnded(link, page, fieldsOf(params.turn)))
        return
      case 'configWarning':
      case 'deprecationNotice':
        this.warnBeside(link, codexWarning(params.summary, params.details))
        return
      case 'warning':
      case 'guardianWarning': {
        const message = textOf(params.message)
        // Its terminal does not say either that something was allowed.
        if (message.startsWith('Automatic approval review approved (')) return
        if (id === '') this.warnBeside(link, codexWarning(message))
        if (!isCurrent) return
        this.onPage(link, (page) => {
          if (!link.warned.has(message)) this.warn(link, page, page.turn, codexWarning(message))
          link.warned.add(message)
        })
        return
      }
      case 'hook/completed': {
        const notice = isCurrent ? codexHookNotice(params.run) : null
        if (notice === null) return
        this.onPage(link, (page) => this.warn(link, page, textOf(params.turnId), notice))
        return
      }
      case 'mcpServer/startupStatus/updated':
        if (!isCurrent) return
        this.update(link, () => {
          const name = textOf(params.name)
          if (params.status === 'failed') link.failedServers?.add(name)
          else link.failedServers?.delete(name)
        })
        return
      case 'error':
        if (!isCurrent || params.willRetry !== true) return
        this.update(link, () => {
          const { message, additionalDetails } = fieldsOf(params.error)
          link.retry = codexWarning(message, additionalDetails)
        })
    }
  }

  /** Takes in what Codex warns of that is about no conversation, once. */
  private warnBeside(link: Link, notice: ChatViewNotice): void {
    if (link.warnings.some((other) => isDeepStrictEqual(other, notice))) return
    this.update(link, () => link.warnings.push(notice))
  }

  /**
   * Tells the window what Codex warns of in a turn, which the conversation
   * does not keep: once the message of the turn came, which some of it is
   * told before.
   */
  private warn(link: Link, page: Page, turn: string | null, notice: ChatViewNotice): void {
    if (turn === null || turn !== page.begun) {
      page.early.push(notice)
      return
    }
    const id = `warned:${(this.lastId += 1)}`
    link.events.push({ type: 'warned', row: { id, role: 'notice', ...notice } })
  }

  /** The message of a turn came, or it is over without one. */
  private turnBegan(link: Link, page: Page, turn: string): void {
    page.begun = turn
    for (const notice of page.early.splice(0)) this.warn(link, page, turn, notice)
  }

  /** Does something with the conversation the window shows, once that was read. */
  private onPage(link: Link, act: (page: Page) => void): void {
    const { page } = link
    if (page === null) return
    if (page.held === null) this.update(link, () => act(page))
    else page.held.push(act)
  }

  private asked(link: Link, id: RequestId, method: string, params: Fields): void {
    if (!asksUser(method)) return
    this.onPage(link, (page) => {
      // The server asks again what it waits for as a conversation is read again.
      if (page.asks.some(({ by }) => by.kind === 'request' && by.id === id)) return
      const conversation = textOf(params.threadId)
      const { folder } = page.conversation
      const changes = page.changes.get(textOf(params.itemId))
      const asked = codexAsk(method, params, { changes, folder })
      const agent =
        conversation === page.conversation.id
          ? null
          : (page.agents.get(conversation)?.name ?? 'Agent')
      const by = { kind: 'request', id, conversation, turn: textOf(params.turnId) } as const
      const ask = asked === null ? null : { id: (this.lastId += 1), agent, ...asked }
      page.asks = [...page.asks, { ask, by }]
    })
  }

  /**
   * The turn something happens in: the one that runs. That it is told as of
   * another is how Hoot finds a review it was not told of as it began, whose
   * reviewer has a turn of its own.
   */
  private turnOf(link: Link, page: Page, { turnId }: Fields): string {
    if (page.turn === null) return textOf(turnId)
    if (turnId !== page.turn && link.review === null) {
      link.review = { runs: true, rows: [] }
      page.pieces = page.pieces.filter(({ rows }) => rows !== null)
      this.settle(link, page)
    }
    return page.turn
  }

  /** Something began in the conversation, which shows after all that began before. */
  private itemBegan(link: Link, page: Page, turn: string, item: Fields): void {
    const id = textOf(item.id)
    if (isCodexText(item.type)) {
      // What a reviewer writes is told again as what came of the review.
      if (link.review?.runs === true) return
      const row = `${turn}/${id}`
      if (item.type !== 'reasoning') {
        const [text, isPlan] = [textOf(item.text), item.type === 'plan']
        page.pieces.push({ rows: null, text, item: id, row, thought: null, isPlan })
        return
      }
      const parts = codexThoughts(item)
      const part = Math.max(0, parts.length - 1)
      const before = { ...item, summary: parts.slice(0, part), content: [] }
      this.put(link, page, codexRows(turn, before, 'whole'))
      page.pieces.push(thoughtPiece(id, row, part, parts[part]))
      return
    }
    if (item.type === 'fileChange') page.changes.set(id, item.changes)
    if (item.type === 'contextCompaction') page.compacting = true
    const rows = codexRows(turn, item, 'started')
    if (rows.length > 0 && !isDone(item)) page.running.set(id, item)
    this.put(link, page, rows)
  }

  private itemEnded(link: Link, page: Page, turn: string, item: Fields): void {
    const id = textOf(item.id)
    page.running.delete(id)
    const { type, clientId } = item
    if (type === 'userMessage') page.message ??= id
    const rows = codexRows(turn, item, 'done', page.rewinds && id === page.message)
    if (type === 'contextCompaction') page.compacting = false
    if (type === 'enteredReviewMode') link.review = { runs: true, rows }
    if (type === 'exitedReviewMode' && link.review !== null) link.review.runs = false
    const review = link.review?.runs === true ? link.review : null
    if (type === 'userMessage') {
      // What a reviewer is asked is not what the user wrote.
      if (review !== null && review.rows.length > 0) return
      link.messages = link.messages.filter((message) => message.id !== clientId)
      page.asks = page.asks.filter(({ by }) => by.kind !== 'message')
      this.cutShort(link, page)
    }
    const piece = page.pieces.find((each) => each.rows === null && each.item === id)
    if (piece === undefined) {
      if (!isCodexText(type) || review === null) this.put(link, page, rows)
    } else {
      // The parts of a thought before that are told already.
      const own = rows.slice(piece.thought?.part ?? 0)
      const [first] = own
      if (first?.role === 'thought') Object.assign(first, { ...thoughtTimes(piece), ...first })
      Object.assign(piece, {
        rows: own,
        text: piece.isPlan ? textOf(item.text) : (first?.text ?? ''),
      })
      this.settle(link, page)
    }
    if (type === 'userMessage') this.turnBegan(link, page, turn)
    if (type === 'plan') page.plan = id
    this.askQuestions(link, page, item)
  }

  /** Rows for the window, after what is being written. */
  private put(link: Link, page: Page, rows: ChatViewRow[]): void {
    if (rows.length === 0) return
    const waiting = new Set(page.pieces.flatMap((piece) => usesOf(piece.rows ?? [])))
    // What came of a call the window has goes where that is.
    const has =
      rows.every(({ id }) => id.endsWith('/done')) && !usesOf(rows).some((id) => waiting.has(id))
    if (page.pieces.length === 0 || has) {
      link.events.push({ type: 'rows', rows, reset: false, earlier: false })
    } else page.pieces.push({ rows, text: '', item: '', row: '', thought: null })
  }

  /** Tells the window what is written, up to what is still being. */
  private settle(link: Link, page: Page): void {
    const open = page.pieces.findIndex(({ rows }) => rows === null)
    const settled = page.pieces.splice(0, open === -1 ? page.pieces.length : open)
    const rows = settled.flatMap((piece) => piece.rows ?? [])
    if (rows.length > 0) link.events.push({ type: 'rows', rows, reset: false, earlier: false })
  }

  /** Nothing more comes of what is being written, of which Codex tells no end: it was stopped, or read another message. */
  private cutShort(link: Link, page: Page): void {
    for (const piece of page.pieces) {
      piece.rows ??= piece.text.trim() === '' ? [] : [writtenRow(piece)]
    }
    this.settle(link, page)
  }

  /** Codex wrote more of a text, or thought on, which the window is told with what else comes in a moment. */
  private wrote(link: Link, params: Fields): void {
    const { page } = link
    if (page === null) return
    const write = (to: Page) => {
      const turn = this.turnOf(link, to, params)
      const at = to.pieces.findIndex(({ item, rows }) => rows === null && item === params.itemId)
      let piece = to.pieces[at]
      if (piece === undefined) return
      const part = Number(params.summaryIndex ?? params.contentIndex)
      if (piece.thought !== null && part > piece.thought.part) {
        piece.rows = [writtenRow(piece)]
        piece = thoughtPiece(piece.item, `${turn}/${piece.item}`, part)
        to.pieces.splice(at + 1, 0, piece)
        this.settle(link, to)
      }
      piece.text += textOf(params.delta)
    }
    if (page.held !== null) {
      page.held.push(write)
      return
    }
    write(page)
    page.timer ??= setTimeout(() => {
      page.timer = null
      if (link.page === page) this.update(link, () => {})
    }, WRITTEN_MS)
  }

  private turnEnded(link: Link, page: Page, { id, status, error }: Fields): void {
    // A review ends by another id than it began with.
    const turn = page.turn ?? textOf(id)
    this.cutShort(link, page)
    for (const item of page.running.values()) {
      const stopped = codexRows(turn, { ...item, status: 'interrupted' }, 'done')
      this.put(link, page, stopped)
    }
    page.running.clear()
    this.turnBegan(link, page, turn)
    this.put(link, page, codexEndRows(turn, status, error))
    page.turn = null
    page.compacting = false
    link.review = null
    link.messages = link.messages.filter(({ state }) => state !== 'sent')
    this.askPlan(link, page, status)
  }

  /** Asks the user what an item says, once; not what they answered or put away. */
  private ask(
    link: Link,
    page: Page,
    by: { kind: 'message' | 'plan'; item: string },
    asked: Omit<ChatViewAsk, 'id' | 'agent'>,
  ): void {
    const before = link.asked.get(by.item)
    if (before === null) return
    const pending = before ?? { ask: { id: (this.lastId += 1), agent: null, ...asked }, by }
    link.asked.set(by.item, pending)
    page.asks = [...page.asks, pending]
  }

  /** Asks the user about the plan a turn made, as the terminal does once that is over. */
  private askPlan(link: Link, page: Page, status: unknown): void {
    const { plan } = page
    if (plan === null || status !== 'completed') return
    const asked = { tool: 'plan', input: {}, suggestions: [] }
    this.ask(link, page, { kind: 'plan', item: plan }, asked)
  }

  /** Asks the user what a message of Codex's does, which goes on meanwhile. */
  private askQuestions(link: Link, page: Page, item: Fields): void {
    const questions = codexQuestions(item)
    if (questions !== null) {
      this.ask(link, page, { kind: 'message', item: textOf(item.id) }, questions)
    }
  }

  /**
   * Sends a message: to the turn that runs, which Codex reads at once, or as
   * the start of one. A turn that takes none, as while Codex sums up what
   * came before, is waited for.
   */
  private async sendMessage(
    link: Link,
    text: string,
    input: readonly unknown[],
    how: ChatViewSendHow = 'now',
  ): Promise<ChatViewSendResult> {
    const message: Message = { id: randomUUID(), text, input, state: 'sending' }
    link.messages.push(message)
    await this.putAskAway(link)
    if (how === 'queue' && (link.page?.turn ?? null) !== null) {
      this.update(link, () => {
        message.state = 'kept'
      })
      return 'sent'
    }
    return (await this.startTurn(link, message)) === 'refused' ? 'refused' : 'sent'
  }

  /** Sends the messages that had to wait, in their order, until one has to again. */
  private async sendKept(link: Link): Promise<void> {
    const next = link.messages.find(({ state }) => state === 'kept')
    if (next === undefined) return
    const command = commandOf(picturesOf(next.text).text)
    if (command !== null && (command.name === 'review' || command.name === 'compact')) {
      this.update(link, () => {
        link.messages = link.messages.filter((other) => other !== next)
      })
      await this.send(link.sessionId, next.text)
      await this.sendKept(link)
      return
    }
    if ((await this.startTurn(link, next)) === 'sent') {
      await this.sendKept(link)
    }
  }

  /** Has Codex take a message, or keeps it for later. */
  private async startTurn(link: Link, message: Message): Promise<ChatViewSendResult | 'kept'> {
    const { connection, conversation } = link
    message.state = 'sending'
    const settle = (state: Message['state'] | null) =>
      this.update(link, () => {
        if (state !== null) message.state = state
        else link.messages = link.messages.filter((other) => other !== message)
      })
    try {
      if (connection === null || conversation === null) throw new Error('not connected')
      await connection.request('turn/start', {
        threadId: conversation.id,
        clientUserMessageId: message.id,
        input: message.input,
      })
    } catch (error) {
      const waits = /not ?steerable|cannot steer/i.test(String(error))
      if (!waits) console.error('Codex did not take a message:', error)
      settle(waits ? 'kept' : null)
      return waits ? 'kept' : 'refused'
    }
    await sleep(UNREAD_MS)
    settle((link.page?.turn ?? null) === null ? null : 'sent')
    return 'sent'
  }

  /** Closes the menu the terminal has for a plan, which the server knows nothing of. */
  private async closePlan(link: Link): Promise<void> {
    if (link.status !== 'idle') return
    this.options.write(link.sessionId, '\x1b')
    await sleep(CLOSED_MS)
  }

  /**
   * The user says something in place of an answer to what they are asked, such
   * as what to change in a plan. To anything else that is a no, which ends the
   * turn. What a subagent asks waits on.
   */
  private async putAskAway(link: Link): Promise<void> {
    const { page } = link
    const pending = page?.asks.find(
      ({ by }) =>
        by.kind === 'plan' || (by.kind === 'request' && by.conversation === page.conversation.id),
    )
    if (page == null || pending === undefined) return
    const { ask, by } = pending
    if (by.kind === 'request') {
      if (ask === null) return
      this.answer(link.sessionId, ask.id, { allow: false })
      await waitWhile(() => page.turn !== null)
      return
    }
    if (by.kind !== 'plan') return
    link.asked.set(by.item, null)
    this.update(link, () => {
      page.asks = page.asks.filter((other) => other !== pending)
    })
    await this.closePlan(link)
  }

  /**
   * Has Codex go on with its plan, as the terminal's own answer does: out of
   * the mode it made it in, with as much thought as it usually gives.
   */
  private async goByPlan(link: Link, page: Page): Promise<void> {
    const { id: threadId, folder: cwd } = page.conversation
    const read = await this.request(link, 'thread/read', { threadId })
    const configured = await this.request(link, 'config/read', { cwd, includeLayers: false })
    const settings = {
      model: fieldsOf(read?.thread).model,
      reasoning_effort: textOf(fieldsOf(configured?.config).model_reasoning_effort) || null,
      developer_instructions: null,
    }
    await this.request(link, 'turn/start', {
      threadId,
      input: [{ type: 'text', text: CODEX_IMPLEMENTS, text_elements: [] }],
      collaborationMode: { mode: 'default', settings },
    })
  }

  /**
   * Closes what the terminal goes on asking of a subagent's after it was
   * answered here: it only takes back what the session's own agent asked.
   */
  private async closeLeftOver(link: Link): Promise<void> {
    await sleep(TERMINAL_MS)
    const asks = link.page?.asks ?? []
    if (asks.some(({ by }) => by.kind === 'request') || link.status === 'waiting') return
    if ((await this.options.programState(link.sessionId)) !== 'blocked') return
    if (this.follows(link)) this.options.write(link.sessionId, '\x1b')
  }
}

/** The conversation with this id, or all that a server has at hand. */
async function threadsOf(connection: CodexConnection, id?: string): Promise<Fields[]> {
  const listed =
    id === undefined ? await connection.request('thread/loaded/list', {}) : { data: [id] }
  const ids = Array.isArray(listed.data) ? listed.data : []
  const read = async (threadId: unknown) =>
    fieldsOf((await connection.request('thread/read', { threadId })).thread)
  return Promise.all(ids.map(read))
}

function isOwn(command: string): boolean {
  return COMMANDS.some(({ name }) => name === command)
}

/** The picture in the file at `path`, as it was at `at`; `null` where it is gone, or another by now. */
async function pictureAt(path: string, at: number): Promise<ChatPicture | null> {
  const type = issueMediaPathType(path)
  if (type === null) return null
  try {
    const { mtimeMs } = await stat(path)
    return Math.floor(mtimeMs) > at ? null : { type, bytes: await readFile(path) }
  } catch {
    return null
  }
}

/** Whether the chat takes a command: the others are the terminal's, as those that open a menu there. */
function takes({ skills }: Link, command: string): boolean {
  return isOwn(command) || skills.has(command)
}

/** What Codex warns of beside the conversation: the MCP servers that failed, as its terminal says it. */
function noticesOf({ warnings, failedServers, retry }: Link): Notices {
  const failed = [...(failedServers ?? [])].toSorted().join(', ')
  const servers = failed === '' ? [] : [codexWarning(`MCP startup incomplete (failed: ${failed})`)]
  return { began: [...warnings, ...servers], now: retry === null ? [] : [retry] }
}

/** What the window shows of what Codex asks. */
function shown(asks: readonly Pending[]): ChatViewAsk[] {
  return asks.flatMap(({ ask }) => (ask === null ? [] : [ask]))
}

/** Whether an item of a turn that runs is done. */
function isDone({ type, status, completedAtMs }: Fields): boolean {
  if (type === 'userMessage' || typeof completedAtMs === 'number') return true
  return typeof status === 'string' && status !== 'inProgress'
}

/** Notes the subagents that items tell of. */
function noteAgents({ agents }: Page, items: readonly Fields[]): void {
  for (const { type, kind, agentThreadId, agentPath } of items) {
    if (type !== 'subAgentActivity') continue
    agents.set(textOf(agentThreadId), {
      name: codexAgentName(agentPath),
      runs: !hasAgentEnded(kind),
    })
  }
}

/** The ids of the calls that rows tell of. */
function usesOf(rows: readonly ChatViewRow[]): string[] {
  return rows.flatMap(({ uses }) => uses ?? []).map(({ id }) => id)
}

/** A part of what Codex thinks, which it has just begun with. */
function thoughtPiece(item: string, itemRow: string, part: number, text = ''): Piece {
  const row = codexThoughtRow(itemRow, part)
  return { rows: null, text, item, row, thought: { part, began: Date.now() } }
}

/** When Codex began with a thought that is done now. */
function thoughtTimes({ thought }: Piece): Pick<ChatViewRow, 'began' | 'ended'> {
  return thought === null ? {} : { began: thought.began, ended: Date.now() }
}

/** The row of a text that ends here. */
function writtenRow(piece: Piece): ChatViewRow {
  const { row: id, text, thought, isPlan } = piece
  if (isPlan) return codexPlanRow(id, text)
  return { id, role: thought === null ? 'assistant' : 'thought', text, ...thoughtTimes(piece) }
}

/** The messages that wait for Codex to read them. */
function unread(messages: readonly Message[]): Message[] {
  return messages.filter(({ state }) => state !== 'sending')
}

/** What comes after the rows of a conversation: what is being written, and the messages that wait. */
function afterRows({ pieces }: Page, messages: readonly Message[]): AfterRows {
  const thinks = pieces.findLast(({ rows, thought }) => rows === null && thought !== null)
  const written = pieces.filter(({ text, thought }) => thought === null && text.trim() !== '')
  const texts = written.filter(({ isPlan }) => !isPlan)
  const waiting = unread(messages)
  return {
    thought:
      thinks === undefined
        ? null
        : { id: thinks.row, text: thinks.text, began: thinks.thought!.began },
    answer:
      texts.length === 0
        ? null
        : { key: texts[0]!.row, text: texts.map(({ text }) => text).join('\n\n') },
    // Codex tells of no other before it runs.
    calls: written.filter(({ isPlan }) => isPlan).map(({ row, text }) => codexPlan(row, text)),
    queued: waiting.map(({ text }) => text),
    retractable: waiting.length - 1 - waiting.findLastIndex(({ state }) => state !== 'kept'),
  }
}
