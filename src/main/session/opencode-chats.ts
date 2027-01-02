import { basename } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import {
  eventsAfterRows,
  NOTHING_AFTER_ROWS,
  type AfterRows,
  type ToldAfterRows,
} from '../../shared/after-rows'
import {
  ROWS_ALONE,
  type ChatViewAnswer,
  type ChatViewAsk,
  type ChatViewChange,
  type ChatViewCommand,
  type ChatViewEvent,
  type ChatViewLimit,
  type ChatViewRow,
  type ChatViewRetraction,
  type ChatViewSendHow,
  type ChatViewSendResult,
  type ChatViewSteerResult,
  type ChatViewSettings,
  type ChatViewUsage,
  type ChatViewUsagePart,
} from '../../shared/chat-view'
import { picturesOf } from '../../shared/chat-view-pictures'
import { fieldsOf, listOf, textOf, type Fields } from '../../shared/conversation-parts'
import type { ContextFill } from '../../shared/info-bar'
import type { ChatViewState } from '../../shared/ipc'
import {
  openCodeAgentName,
  openCodeAnswers,
  openCodeCallRow,
  openCodeMessageText,
  openCodePermission,
  openCodePictures,
  openCodeQuestions,
  openCodeRows,
  openCodeTextRow,
  type OpenCodeText,
} from '../../shared/opencode-conversation'
import type { ProgramState } from '../../shared/program-status'
import type { OpenCodeAttachment } from '../../shared/pty-protocol'
import type { OpenCodeServer } from '../providers/opencode-config'
import { pastedRequest } from '../worktrees/worktree-merges'
import type { OpenCodeConnection, OpenCodeListener } from './opencode-client'
import {
  isCompacting,
  lightMessage,
  shownInbox,
  shownMessages,
  withOpenCodeEvent,
  type OpenCodeConversation,
  type OpenCodeEvent,
} from './opencode-messages'
import type { OpenCodeShown } from './opencode-plugin'
import {
  commandOf,
  NOT_BACK,
  waitWhile,
  pictureIn,
  type ChatPicture,
  type SessionChats,
} from './session-chats'

/** How many messages of a conversation are read at a time. */
const MESSAGES = 100
/** How often to try to connect to a server, and how many times in a row. */
const CONNECT = { waitMs: 500, tries: 20 }
/** How long what is being written waits for more of it. */
const WRITTEN_MS = 30
/** How long the agent has to read a message before it shows as one that waits. */
const UNREAD_MS = 150
/** How long the terminal has to answer by itself what is asked, as one that skips permissions does. */
const ASKED_MS = 250
/** How long the terminal has to go to a conversation Hoot began for it. */
const BEGUN_MS = 3_000

/** The one command of the terminal's own that the server takes as well, as OpenCode describes it. */
const COMPACT: ChatViewCommand = { name: 'compact', description: 'Compact session' }

/** What the server tells of a text being written: the kind of it, and whether it is begun with, goes on or is over. */
const TEXT_EVENT = /^session\.(text|reasoning)\.(started|delta|ended)$/

/** What MCP servers ask is of no conversation: it is asked in all of its folder's. */
const ANY_CONVERSATION = 'global'

/** What is known of a conversation the window need not show. */
interface Conversation {
  /** The one whose subagent's it is; `null` for one of the user's. */
  parent: string | null
  agent: unknown
}

/** A text that is being written. */
interface Written {
  conversation: string
  kind: OpenCodeText
  /** The row it is to be (see `openCodeTextRow`). */
  row: string
  text: string
  /** Since when, in milliseconds since the Unix epoch. */
  began: number
}

/** A server, with the sessions whose terminals are windows of it. */
interface Host {
  readonly server: OpenCodeServer
  readonly links: Set<Link>
  /** `null` while there is none, or Hoot is still to learn what runs there. */
  connection: OpenCodeConnection | null
  /** What happened while Hoot learned that, which comes after it. */
  held: OpenCodeEvent[]
  /** The conversations that run, each with what its turn goes by. */
  running: Map<string, string>
  /** The texts being written, by their rows. */
  readonly writing: Map<string, Written>
  /** The calls that wait to be allowed, each by its row (see `openCodeCallRow`), by what they are asked for in. */
  readonly asked: Map<string, string>
  /** When the user answered for a call, by its row. */
  readonly answered: Map<string, number>
  readonly conversations: Map<string, Conversation>
}

/** Something OpenCode asks. */
interface Pending {
  /** What it goes by, as the call it is asked for does. */
  id: string
  kind: 'permission' | 'form'
  /** The conversation it is asked in, which can be a subagent's. */
  conversation: string
  call: { message: string; id: string }
  /** What the window shows of it; `null` for what only the terminal can answer. */
  ask: ChatViewAsk | null
  /** Whether it is for the user: not before it is known what it is, or as long as the terminal may answer it. */
  isOpen: boolean
}

/** A conversation as the window shows it; an empty one where the next message begins one. */
interface Page {
  conversation: string | null
  /** The folder it is about. */
  folder: string
  read: OpenCodeConversation
  /** Whether there is more of it than was read. */
  earlier: boolean
  /** What happened while it was read, which comes after that; `null` once it was. */
  held: OpenCodeEvent[] | null
  asks: Pending[]
  /** Has the window told what is new, at a time. */
  timer: { at: number; id: NodeJS.Timeout } | null
  /** What the window was told last. */
  told: ToldAfterRows & {
    read: OpenCodeConversation | null
    rows: readonly ChatViewRow[] | null
  }
}

/** A session whose terminal is a window of a server of Hoot's. */
interface Link {
  readonly sessionId: string
  readonly host: Host
  /** The folder its terminal works in. */
  folder: string
  /** The conversation its terminal is on; `null` where the next message begins one. */
  conversation: string | null
  /** The conversation Hoot began for it last, which the terminal has yet to go to. */
  begun: { id: string; at: number } | null
  /** The commands the server takes, and the skills it has, which are taken like them. */
  commands: ReadonlySet<string>
  skills: ReadonlySet<string>
  /** How many rows the window wants of the conversation; `null` while it does not show it. */
  rows: number | null
  page: Page | null
  /** Primary agents offered by the server, in its order (e.g. `build`, `plan`). */
  agents: string[]
  /** Settings picked in the chat view, overriding the terminal's `shown` until that changes. */
  picked: {
    agent?: string
    model?: { providerID: string; id: string; variant?: string }
  }
  /** Last terminal state read from `options.shown`. */
  lastShown: OpenCodeShown | null
  /** Current model, variant and agent reported to the window. */
  settings: ChatViewSettings | null
  /** Latest context window occupancy. */
  context: ContextFill | null
  /** Session cost in USD, if reported. */
  cost: number | null
  told: Pick<ChatViewState, 'status' | 'since' | 'turn' | 'compacting' | 'asks'> & {
    settings: ChatViewSettings | null
    context: ContextFill | null
  }
}

export interface OpenCodeChatsOptions {
  connect(server: OpenCodeServer, listener: OpenCodeListener): Promise<OpenCodeConnection>
  /** What the terminal of a session is at; `null` where it does not tell. */
  shown(sessionId: string): Promise<OpenCodeShown | null>
  /** Types into a session's terminal, as the user would. */
  write(sessionId: string, data: string): void
  /** What the terminal of a session says it does. */
  programState(sessionId: string): Promise<ProgramState | null>
  /** Tells the window of a session's chat view, what happened at once in one go. */
  tell(sessionId: string, events: ChatViewEvent[]): void
  /** Resolves a model choice in Hoot's names into OpenCode's `{ providerID, id }`. */
  resolveModel?(
    sessionId: string,
    providerId: string,
    model: string | null,
  ): { providerID: string; id: string } | null
  /** Records a model or effort change made from the chat view. */
  onChanged?(sessionId: string, change: ChatViewChange): void
}

const NOTHING_TOLD: Link['told'] = {
  status: 'idle',
  since: null,
  turn: null,
  compacting: false,
  asks: [],
  settings: null,
  context: null,
}

const OC_PART_ORDER: readonly ChatViewUsagePart['kind'][] = [
  'messages',
  'tools',
  'system',
  'memory',
  'skills',
]

function openCodePartKind(id: unknown): ChatViewUsagePart['kind'] | null {
  switch (id) {
    case 'chat':
    case 'reasoning':
    case 'media':
    case 'compaction':
    case 'notices':
      return 'messages'
    case 'baseline':
      return 'system'
    case 'codemode':
    case 'files':
    case 'shell':
    case 'agents':
    case 'mcp':
    case 'cm_catalog':
      return 'tools'
    case 'agents_global':
    case 'agents_local':
      return 'memory'
    case 'skills':
      return 'skills'
    default:
      return null
  }
}

function openCodeContextOf(data: Fields): ContextFill | null {
  const win = fieldsOf(data.window)
  const tokens = typeof win.measured === 'number' ? win.measured : null
  const limit = typeof win.limit === 'number' ? win.limit : null
  if (tokens === null || limit === null || limit <= 0) return null
  return { percent: Math.min(100, (tokens / limit) * 100), tokens, window: limit }
}

function openCodePartsOf(data: Fields): ChatViewUsagePart[] {
  const totals = new Map<ChatViewUsagePart['kind'], number>()
  for (const bucket of listOf(data.buckets)) {
    const tokens = typeof bucket.tokens === 'number' ? bucket.tokens : 0
    if (tokens <= 0) continue
    const kind = openCodePartKind(bucket.id)
    if (kind !== null) totals.set(kind, (totals.get(kind) ?? 0) + tokens)
  }
  return OC_PART_ORDER.flatMap((kind) => {
    const tokens = totals.get(kind) ?? 0
    return tokens > 0 ? [{ kind, tokens }] : []
  })
}

function openCodeLimitsOf(data: Fields): ChatViewLimit[] {
  const limits: ChatViewLimit[] = []
  const go = fieldsOf(data.go)
  for (const [key, minutes] of [
    ['rolling', 300],
    ['weekly', 10_080],
  ] as const) {
    const meter = fieldsOf(go[key])
    if (typeof meter.percent !== 'number') continue
    limits.push({
      minutes,
      percent: meter.percent,
      resets: typeof meter.resetsAt === 'number' ? meter.resetsAt : null,
    })
  }
  for (const budget of listOf(data.budgets)) {
    const limit = typeof budget.limit === 'number' ? budget.limit : 0
    const spent = typeof budget.spent === 'number' ? budget.spent : 0
    if (limit <= 0) continue
    limits.push({
      minutes: null,
      percent: (spent / limit) * 100,
      resets: typeof budget.resetsAt === 'number' ? budget.resetsAt : null,
    })
  }
  return limits
}

function openCodeModelRefOf(value: unknown): {
  providerID: string
  id: string
  variant?: string
} | null {
  const fields = fieldsOf(value)
  const providerID = textOf(fields.providerID)
  const id = textOf(fields.id ?? fields.modelID)
  if (providerID === '' || id === '') return null
  const variant = textOf(fields.variant)
  return variant === '' ? { providerID, id } : { providerID, id, variant }
}

function pathOf(conversation: string): string {
  return `/api/session/${encodeURIComponent(conversation)}`
}

/** `path`, asked for a folder. */
function inFolder(path: string, folder: string): string {
  return `${path}?${new URLSearchParams({ 'location[directory]': folder }).toString()}`
}

function conversationOf({ parentID, agent }: Fields): Conversation {
  return { parent: textOf(parentID) || null, agent }
}

/** Whether a conversation is `whose`, or that of a subagent of its, as far as Hoot knows. */
function isWithin({ conversations }: Host, conversation: string, whose: string | null): boolean {
  let at: string | null = conversation
  while (at !== null && at !== whose) at = conversations.get(at)?.parent ?? null
  return at !== null
}

/** Whether a row tells the same as before. */
function isSame(before: ChatViewRow, now: ChatViewRow | undefined): boolean {
  return now === before || JSON.stringify(now) === JSON.stringify(before)
}

/**
 * What the window has yet to be told of the rows of a conversation, of which
 * it was told `told`: what is new, and the calls that changed, which take
 * their places; or all of it anew, where anything else changed.
 */
function rowsEvent(
  told: readonly ChatViewRow[] | null,
  rows: ChatViewRow[],
  earlier: boolean,
): (ChatViewEvent & { type: 'rows' }) | null {
  const places = (told ?? []).flatMap((before, at) => (isSame(before, rows[at]) ? [] : [at]))
  const canStay = places.every((at) => rows[at]?.id === told![at]!.id && rows[at].uses)
  if (told === null || !canStay) return { type: 'rows', rows, reset: true, earlier }
  const fresh = [...places.map((at) => rows[at]!), ...rows.slice(told.length)]
  return fresh.length === 0 ? null : { type: 'rows', rows: fresh, reset: false, earlier: false }
}

/**
 * The chat views of the OpenCode sessions. The terminal of each is a window
 * of a server of Hoot's (see `OpenCodeServers`), and Hoot is another client
 * of that server, one for all its sessions. Which conversation the terminal
 * is on, and what the user picked there for the next message, only the
 * terminal knows, which Hoot's plugin in it tells (see `OpenCodeShown`). A
 * conversation is read as the window shows it, and followed from there on;
 * what the user writes in the chat goes to the server as the terminal sends
 * it, and what OpenCode asks is asked in both, where the first answer
 * counts.
 */
export class OpenCodeChats implements SessionChats {
  private readonly links = new Map<string, Link>()
  /** The servers, by where they listen. */
  private readonly hosts = new Map<string, Host>()
  /** The last number given to an answer being written or something asked. */
  private lastId = 0

  constructor(private readonly options: OpenCodeChatsOptions) {}

  has(sessionId: string): boolean {
    return this.links.has(sessionId)
  }

  list(): Record<string, ChatViewState> {
    return Object.fromEntries(
      [...this.links.values()]
        .filter(({ host }) => host.connection !== null)
        .map((link) => [
          link.sessionId,
          {
            tool: 'opencode',
            waitingFor: null,
            since: link.told.since,
            ...this.stateOf(link),
            ...(link.settings !== null && { settings: link.settings }),
            ...(link.context !== null && { context: link.context }),
          },
        ]),
    )
  }

  /** Follows a session whose terminal was started in `folder` as a window of a server of Hoot's. */
  follow(
    sessionId: string,
    { url, password, conversation }: OpenCodeAttachment,
    folder: string,
  ): void {
    if (this.links.has(sessionId)) return
    const known = this.hosts.get(url)
    const host: Host = known ?? {
      server: { url, password },
      links: new Set(),
      connection: null,
      held: [],
      running: new Map(),
      writing: new Map(),
      asked: new Map(),
      answered: new Map(),
      conversations: new Map(),
    }
    const link: Link = {
      sessionId,
      host,
      folder,
      conversation,
      begun: null,
      commands: new Set(),
      skills: new Set(),
      rows: null,
      page: null,
      agents: [],
      picked: {},
      lastShown: null,
      settings: null,
      context: null,
      cost: null,
      told: NOTHING_TOLD,
    }
    this.links.set(sessionId, link)
    host.links.add(link)
    if (known === undefined) {
      this.hosts.set(url, host)
      void this.connect(host)
    } else if (host.connection !== null) this.connected(link)
  }

  /** Takes in the conversation a message of the user's went to, as the terminal of a session tells. */
  conversationReported(sessionId: string, conversation: string): void {
    const link = this.links.get(sessionId)
    if (link === undefined || link.conversation === conversation) return
    link.conversation = conversation
    void this.read(link)
  }

  open(sessionId: string, rows: number): void {
    const link = this.links.get(sessionId)
    if (link === undefined) return
    link.rows = rows
    void this.look(link).then(() => this.read(link))
  }

  close(sessionId: string): void {
    const link = this.links.get(sessionId)
    if (link === undefined) return
    link.rows = null
    this.leavePage(link)
    this.update(link)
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

  /**
   * Sends a message as the terminal does: in the conversation it is on, or a
   * new one, to the agent and the model picked there.
   */
  async send(
    sessionId: string,
    text: string,
    how: ChatViewSendHow = 'now',
  ): Promise<ChatViewSendResult> {
    const link = this.links.get(sessionId)
    const connection = link?.host.connection
    if (link === undefined || connection == null) return 'refused'
    const { text: words, pictures } = picturesOf(text)
    const command = commandOf(words)
    if (command !== null && !takes(link, command.name)) {
      await this.commands(sessionId)
      if (!takes(link, command.name)) return 'refused'
    }
    const { page } = link
    // What is said while it asks something is in place of an answer to that.
    const asked = page?.asks.find(
      ({ isOpen, conversation }) => isOpen && conversation === page.conversation,
    )
    if (asked?.ask != null && command === null) {
      this.answer(sessionId, asked.ask.id, { allow: false })
      await waitWhile(() => this.stateOf(link).turn !== null)
    }
    const before = link.conversation
    const shown = await this.look(link)
    if (link.conversation !== before) void this.read(link)
    const wantedAgent = link.picked.agent ?? shown?.agent ?? null
    const wantedModel = link.picked.model ?? shown?.model ?? null
    try {
      const path = pathOf(
        link.conversation ??
          (await this.begin(link, connection, { agent: wantedAgent, model: wantedModel })),
      )
      if (wantedAgent !== null) {
        const { agent } = fieldsOf((await connection.request('GET', path)).data)
        if (agent !== wantedAgent) {
          await connection.request('POST', `${path}/agent`, { agent: wantedAgent })
        }
      }
      if (wantedModel !== null) {
        await connection.request('POST', `${path}/model`, { model: wantedModel })
      }
      if (how === 'queue' && command !== null && this.stateOf(link).turn !== null) {
        await waitWhile(() => this.stateOf(link).turn !== null)
      }
      const [to, body] = messageFor(link, command, words, pictures, how)
      await connection.request('POST', `${path}/${to}`, body)
      return 'sent'
    } catch (error) {
      console.error('OpenCode did not take a message:', error)
      return 'refused'
    }
  }

  async steer(sessionId: string, text: string): Promise<ChatViewSteerResult> {
    const link = this.links.get(sessionId)
    const page = link?.page
    if (link === undefined || page == null || page.conversation === null) return 'refused'
    const message = unread(page.read).findLast((each) => each.text === text)
    if (message === undefined) {
      if (this.stateOf(link).turn === null) {
        return (await this.send(sessionId, text, 'now')) === 'sent' ? 'sent' : 'refused'
      }
      return 'refused'
    }
    const command = commandOf(picturesOf(text).text)
    if (command !== null && command.name === COMPACT.name && this.stateOf(link).turn !== null) {
      return 'queued'
    }
    const path = `${pathOf(page.conversation)}/inbox/${encodeURIComponent(message.id)}`
    if ((await this.request(link.host, 'PATCH', path, { delivery: 'steer' })) === null) {
      return 'queued'
    }
    return 'sent'
  }

  async retract(sessionId: string, text: string): Promise<ChatViewRetraction> {
    const link = this.links.get(sessionId)
    const page = link?.page
    if (link === undefined || page == null || page.conversation === null) return NOT_BACK
    const message = unread(page.read).findLast((each) => each.text === text)
    if (message === undefined) return NOT_BACK
    const { id } = message
    const path = `${pathOf(page.conversation)}/inbox/${encodeURIComponent(id)}`
    if ((await this.request(link.host, 'DELETE', path)) === null) return NOT_BACK
    // The server says as much of one that was read by then, which is in the conversation.
    await waitWhile(() => page.read.inbox.some((item) => item.id === id))
    return { isBack: !page.read.messages.some((read) => read.id === id), rest: '' }
  }

  async stop(sessionId: string): Promise<string> {
    const link = this.links.get(sessionId)
    if (link !== undefined && this.stateOf(link).turn !== null) {
      // What waits to be read is, as after Escape in the terminal.
      await this.interrupt(link, link.conversation!, '?resume=true')
    }
    return ''
  }

  /**
   * As the terminal does it, which can have what is gone again until the next
   * message is sent. What was taken back before is gone for good then, as
   * the files that went back with it would not stay so otherwise.
   */
  async rewind(sessionId: string, before: string): Promise<boolean> {
    const link = this.links.get(sessionId)
    if (link?.conversation == null) return false
    const { host, conversation } = link
    const path = pathOf(conversation)
    const post = (to: string, body?: object) => this.request(host, 'POST', to, body)
    if (host.running.has(conversation)) await this.interrupt(link, conversation)
    // It comes to rest some time after it says that a turn is over.
    await post(`/api/experimental/session/${encodeURIComponent(conversation)}/wait`)
    await post(`${path}/revert/commit`)
    return (await post(`${path}/revert/stage`, { messageID: before, files: false })) !== null
  }

  async change(sessionId: string, change: ChatViewChange): Promise<boolean> {
    const link = this.links.get(sessionId)
    if (link === undefined || link.host.connection === null) return false
    if ('mode' in change) {
      if (link.conversation !== null) {
        const res = await this.request(link.host, 'POST', `${pathOf(link.conversation)}/agent`, {
          agent: change.mode,
        })
        if (res === null) return false
      }
      link.picked.agent = change.mode
      this.setSettings(link, { mode: change.mode })
      return true
    }
    if ('model' in change) {
      const resolved =
        this.options.resolveModel?.(sessionId, change.providerId, change.model) ?? null
      if (resolved === null) return false
      const model = { providerID: resolved.providerID, id: resolved.id }
      if (link.conversation !== null) {
        const res = await this.request(link.host, 'POST', `${pathOf(link.conversation)}/model`, {
          model,
        })
        if (res === null) return false
      }
      link.picked.model = model
      this.setSettings(link, {
        model: { provider: model.providerID, id: model.id },
        effort: null,
      })
      this.options.onChanged?.(sessionId, change)
      return true
    }
    const current = link.picked.model ?? link.lastShown?.model ?? null
    const providerID = current?.providerID ?? link.settings?.model?.provider ?? null
    const id = current?.id ?? link.settings?.model?.id ?? null
    if (providerID === null || id === null) return false
    const model = { providerID, id, variant: change.effort }
    if (link.conversation !== null) {
      const res = await this.request(link.host, 'POST', `${pathOf(link.conversation)}/model`, {
        model,
      })
      if (res === null) return false
    }
    link.picked.model = model
    this.setSettings(link, { effort: change.effort })
    this.options.onChanged?.(sessionId, change)
    return true
  }

  async compact(sessionId: string): Promise<boolean> {
    const link = this.links.get(sessionId)
    if (link === undefined || link.conversation === null || link.host.connection === null) {
      return false
    }
    return (
      (await this.request(link.host, 'POST', `${pathOf(link.conversation)}/compact`, {})) !== null
    )
  }

  async usage(sessionId: string): Promise<ChatViewUsage | null> {
    const link = this.links.get(sessionId)
    if (link === undefined || link.host.connection === null) return null
    const [contextRes, limitsRes] = await Promise.all([
      link.conversation === null
        ? Promise.resolve(null)
        : this.request(
            link.host,
            'GET',
            `/api/experimental/session/${encodeURIComponent(link.conversation)}/context/usage`,
            undefined,
            true,
          ),
      this.request(
        link.host,
        'GET',
        inFolder('/api/experimental/usage/limits', link.folder),
        undefined,
        true,
      ),
    ])
    const contextData = fieldsOf(contextRes?.data)
    const context = openCodeContextOf(contextData)
    if (context !== null) {
      link.context = context
      this.update(link)
    }
    return {
      parts: openCodePartsOf(contextData),
      limits: openCodeLimitsOf(fieldsOf(limitsRes?.data)),
      cost: link.cost,
    }
  }

  private setSettings(link: Link, patch: Partial<ChatViewSettings>): void {
    const base: ChatViewSettings = link.settings ?? {
      model: null,
      effort: null,
      mode: null,
      modes: link.agents,
    }
    link.settings = { ...base, ...patch, modes: patch.modes ?? link.agents }
    this.update(link)
  }

  private async loadAgents(link: Link): Promise<void> {
    const listed = await this.request(
      link.host,
      'GET',
      inFolder('/api/agent', link.folder),
      undefined,
      true,
    )
    const agents = listOf(listed?.data)
      .filter(
        (entry) => entry.hidden !== true && (entry.mode === 'primary' || entry.mode === 'all'),
      )
      .map((entry) => textOf(entry.id) || textOf(entry.name))
      .filter((name) => name !== '')
    if (agents.length === 0) return
    link.agents = agents
    this.setSettings(link, { modes: agents })
  }

  private async readContext(link: Link): Promise<void> {
    const { conversation } = link
    if (conversation === null || link.host.connection === null) return
    const res = await this.request(
      link.host,
      'GET',
      `/api/experimental/session/${encodeURIComponent(conversation)}/context/usage`,
      undefined,
      true,
    )
    if (link.conversation !== conversation || res === null) return
    const context = openCodeContextOf(fieldsOf(res.data))
    if (context !== null) {
      link.context = context
      this.update(link)
    }
  }

  answer(sessionId: string, askId: number, answer: ChatViewAnswer): void {
    const link = this.links.get(sessionId)
    const page = link?.page
    const pending = page?.asks.find(({ ask }) => ask?.id === askId)
    if (link === undefined || page == null || pending?.ask == null) return
    page.asks = page.asks.filter((other) => other !== pending)
    this.update(link)
    const { kind, conversation, id, ask } = pending
    const path = `${pathOf(conversation)}/${kind}/${id}`
    if (kind === 'permission') {
      const decision = !answer.allow ? 'reject' : answer.always === true ? 'always' : 'once'
      void this.request(link.host, 'POST', `${path}/reply`, { decision })
    } else if (!answer.allow) void this.request(link.host, 'DELETE', path)
    else {
      const answers = openCodeAnswers(ask, answer.answers ?? {})
      void this.request(link.host, 'POST', `${path}/reply`, { answer: answers })
    }
  }

  async commands(sessionId: string): Promise<ChatViewCommand[]> {
    const link = this.links.get(sessionId)
    if (link === undefined) return []
    const folder = link.page?.folder ?? link.folder
    const listed = await Promise.all(
      ['/api/command', '/api/skill'].map((path) =>
        this.request(link.host, 'GET', inFolder(path, folder)),
      ),
    )
    const [commands, skills] = listed.map((each) => listOf(each?.data))
    link.commands = new Set(commands!.map(({ name }) => textOf(name)))
    const others = skills!.filter(({ id }) => !link.commands.has(textOf(id)))
    link.skills = new Set(others.map(({ id }) => textOf(id)))
    return [
      COMPACT,
      ...[...commands!, ...others].map(({ id, name, description }) => ({
        name: textOf(id) || textOf(name),
        description: textOf(description),
      })),
    ]
  }

  async picture(sessionId: string, call: string, index: number): Promise<ChatPicture | null> {
    const link = this.links.get(sessionId)
    const conversation = link?.page?.conversation
    if (link === undefined || conversation == null) return null
    const [message, ...id] = call.split('/')
    const part = await this.part(link.host, conversation, { message: message!, id: id.join('/') })
    const file = openCodePictures(fieldsOf(part?.state).content)[index]
    return pictureIn(textOf(file?.uri))
  }

  forget(sessionId: string): void {
    const link = this.links.get(sessionId)
    if (link === undefined) return
    const { host } = link
    this.links.delete(sessionId)
    host.links.delete(link)
    if (host.connection !== null) this.unavailable(link)
    if (host.links.size > 0) return
    host.connection?.close()
    host.connection = null
    if (this.hosts.get(host.server.url) === host) this.hosts.delete(host.server.url)
  }

  /** Has a server do something, or tell something; `null` where it does not. */
  private async request(
    { connection }: Host,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: object,
    quiet = false,
  ): Promise<Fields | null> {
    if (connection === null) return null
    try {
      return await connection.request(method, path, body)
    } catch (error) {
      if (!quiet) console.error('OpenCode did not do what its chat asked:', error)
      return null
    }
  }

  /**
   * Stops the turn of a conversation. What it asks to be allowed is turned
   * down before: the terminal, which is not told that it no longer asks,
   * would go on to show it.
   */
  private async interrupt({ host, page }: Link, conversation: string, how = ''): Promise<void> {
    const path = pathOf(conversation)
    const asked = page?.asks.find(
      (pending) => pending.kind === 'permission' && pending.conversation === conversation,
    )
    if (asked !== undefined) {
      await this.request(host, 'POST', `${path}/permission/${asked.id}/reply`, {
        decision: 'reject',
      })
    }
    await this.request(host, 'POST', `${path}/interrupt${how}`)
  }

  /** Connects to a server, and learns what runs there. */
  private async connect(host: Host): Promise<void> {
    let failure: unknown
    for (let tries = 0; tries < CONNECT.tries; tries += 1) {
      if (tries > 0) await sleep(CONNECT.waitMs)
      if (host.links.size === 0) return
      let connection: OpenCodeConnection | null = null
      let isLost = false
      host.held = []
      try {
        connection = await this.options.connect(host.server, {
          happened: (events) => this.happened(host, events),
          closed: () => {
            isLost = true
            if (host.connection !== null) this.disconnected(host)
          },
        })
        const { data } = await connection.request('GET', '/api/session/active')
        if (isLost) continue
        if (host.links.size === 0) return connection.close()
        host.running = new Map(Object.keys(fieldsOf(data)).map((id) => [id, id]))
      } catch (error) {
        failure = error
        connection?.close()
        continue
      }
      host.connection = connection
      for (const id of host.running.keys()) void this.learn(host, id)
      for (const link of host.links) this.connected(link)
      this.happened(host, host.held)
      return
    }
    console.error('Could not connect to a server of OpenCode:', failure)
    this.hosts.delete(host.server.url)
  }

  private connected(link: Link): void {
    this.options.tell(link.sessionId, [{ type: 'available', tool: 'opencode' }])
    void this.loadAgents(link)
    void this.look(link)
    this.update(link)
  }

  /** The server is gone, or no longer tells Hoot anything: Hoot connects to it again. */
  private disconnected(host: Host): void {
    host.connection = null
    host.running.clear()
    host.writing.clear()
    for (const link of host.links) this.unavailable(link)
    void this.connect(host)
  }

  private unavailable(link: Link): void {
    this.leavePage(link)
    link.rows = null
    link.settings = null
    link.context = null
    link.told = NOTHING_TOLD
    this.options.tell(link.sessionId, [{ type: 'available', tool: null }])
  }

  /** Learns whose a conversation is. */
  private async learn(host: Host, conversation: string): Promise<void> {
    if (host.conversations.has(conversation)) return
    let at: string | null = conversation
    while (at !== null && !host.conversations.has(at)) {
      const session = await this.request(host, 'GET', pathOf(at))
      if (session === null) return
      host.conversations.set(at, conversationOf(fieldsOf(session.data)))
      at = host.conversations.get(at)!.parent
    }
    for (const link of host.links) this.update(link)
  }

  private happened(host: Host, events: readonly OpenCodeEvent[]): void {
    if (host.connection === null) {
      host.held.push(...events)
      return
    }
    for (const event of events) {
      this.note(host, event)
      for (const link of host.links) this.take(link, event)
    }
    // What is being written comes in many small pieces.
    const isWritten = events.every(({ type }) => TEXT_EVENT.exec(type)?.[2] === 'delta')
    for (const link of host.links) {
      const { page } = link
      if (!isWritten) this.update(link)
      else if (page !== null && events.some(({ data }) => data.sessionID === page.conversation)) {
        this.later(link, page, WRITTEN_MS)
      }
    }
  }

  /** Takes in what Hoot keeps of all conversations of a server. */
  private note(host: Host, { id, type, created, data }: OpenCodeEvent): void {
    const { running, writing, asked, answered, conversations } = host
    const conversation = textOf(data.sessionID)
    const stopWriting = (is: (conversation: string, row: string) => boolean) => {
      for (const [each, text] of writing) if (is(text.conversation, each)) writing.delete(each)
    }
    switch (type) {
      case 'session.created':
        conversations.set(conversation, conversationOf(data))
        return
      case 'session.deleted':
        conversations.delete(conversation)
        for (const link of host.links) {
          if (link.conversation !== conversation) continue
          link.conversation = null
          void this.read(link)
        }
        return
      case 'session.execution.started':
        running.set(conversation, id)
        if (!conversations.has(conversation)) void this.learn(host, conversation)
        return
      case 'session.execution.succeeded':
      case 'session.execution.failed':
      case 'session.execution.interrupted':
        running.delete(conversation)
        stopWriting((each) => each === conversation)
        return
      case 'session.step.ended':
      case 'session.step.failed':
        stopWriting((_, each) => each.startsWith(`${textOf(data.assistantMessageID)}/`))
        return
      case 'permission.asked': {
        const { id: request, call } = pendingOf('permission', data)
        asked.set(request, openCodeCallRow(call.message, call.id))
        return
      }
      case 'permission.replied': {
        const request = textOf(data.requestID)
        const call = asked.get(request)
        if (call !== undefined) answered.set(call, created)
        asked.delete(request)
        return
      }
    }
    const [, kind, what] = TEXT_EVENT.exec(type) ?? []
    if (kind !== 'text' && kind !== 'reasoning') return
    const row = openCodeTextRow(data.assistantMessageID, kind, data.ordinal)
    if (what === 'started') writing.set(row, { conversation, kind, row, text: '', began: created })
    else if (what === 'ended') writing.delete(row)
    else {
      // Not one Hoot has not seen the start of, which shows once it is written.
      const written = writing.get(row)
      if (written !== undefined) written.text += textOf(data.delta)
    }
  }

  /** Takes in what happened in the conversation the window shows, or one of its subagents'. */
  private take(link: Link, event: OpenCodeEvent): void {
    const { page } = link
    if (page === null) return
    if (page.held !== null) {
      page.held.push(event)
      return
    }
    const { type, data } = event
    const settle = (is: (pending: Pending) => boolean) => {
      page.asks = page.asks.filter((pending) => !is(pending))
    }
    switch (type) {
      case 'permission.asked':
        void this.asked(link, page, 'permission', data, event.folder)
        return
      case 'form.created':
        void this.asked(link, page, 'form', fieldsOf(data.form), event.folder)
        return
      case 'permission.replied':
        settle(({ id }) => id === data.requestID)
        return
      case 'form.replied':
      case 'form.cancelled':
        settle(({ id }) => id === data.id)
        return
      // What is asked at once with something the user turns down is not told of by itself.
      case 'session.tool.success':
      case 'session.tool.failed':
        settle(({ call }) => call.id === data.id && call.message === data.assistantMessageID)
        break
      case 'session.execution.succeeded':
      case 'session.execution.failed':
      case 'session.execution.interrupted':
        settle(({ conversation }) => conversation === data.sessionID)
    }
    if (data.sessionID !== page.conversation) return
    if (type === 'session.model.selected') {
      const ref = openCodeModelRefOf(data.model)
      if (ref !== null) {
        link.picked.model = ref
        this.setSettings(link, {
          model: { provider: ref.providerID, id: ref.id },
          effort: ref.variant ?? null,
        })
      }
    }
    if (type === 'session.step.ended' || type === 'session.execution.succeeded') {
      void this.readContext(link)
    }
    page.read = withOpenCodeEvent(page.read, event)
    if (type === 'session.moved') {
      page.folder = textOf(fieldsOf(data.location).directory) || page.folder
    }
    // It was taken back further than what was read.
    if (type === 'session.revert.staged' && shownMessages(page.read).length === 0) {
      void this.read(link)
    }
  }

  /** Something is asked, which is put before the user once it is known what it is. */
  private async asked(
    link: Link,
    page: Page,
    kind: Pending['kind'],
    request: Fields,
    folder: string,
  ): Promise<void> {
    const pending = pendingOf(kind, request)
    if (page.asks.some(({ id }) => id === pending.id)) return
    // From now on, so that what answers it takes it away.
    page.asks = [...page.asks, pending]
    const [isPages] = await Promise.all([
      this.find(link.host, page, pending, request, folder),
      sleep(ASKED_MS),
    ])
    if (link.page !== page || !page.asks.includes(pending)) return
    pending.isOpen = isPages
    // Never before one the user has in front of them.
    page.asks = page.asks.filter((other) => other !== pending)
    if (isPages) page.asks.push(pending)
    this.update(link)
  }

  /** Finds out what is asked, if it is so in the conversation of `page`; tells whether it is. */
  private async find(
    host: Host,
    page: Page,
    pending: Pending,
    request: Fields,
    folder: string,
  ): Promise<boolean> {
    const { kind, conversation, call } = pending
    const isAny = conversation === ANY_CONVERSATION
    if (!isAny) await this.learn(host, conversation)
    if (isAny ? folder !== page.folder : !isWithin(host, conversation, page.conversation)) {
      return false
    }
    const asked =
      kind === 'form'
        ? openCodeQuestions(request)
        : openCodePermission(request, await this.part(host, conversation, call))
    const agent =
      isAny || conversation === page.conversation
        ? null
        : openCodeAgentName(host.conversations.get(conversation)?.agent) || 'Agent'
    if (asked !== null) pending.ask = { id: (this.lastId += 1), agent, ...asked }
    return true
  }

  /** A call as its conversation has it, by its message and its id there; `null` where it cannot be found. */
  private async part(
    host: Host,
    conversation: string,
    { message, id }: Pending['call'],
  ): Promise<Fields | null> {
    if (message === '') return null
    const path = `${pathOf(conversation)}/message/${encodeURIComponent(message)}`
    const read = await this.request(host, 'GET', path)
    return listOf(fieldsOf(read?.data).content).find((part) => part.id === id) ?? null
  }

  /** Goes where the terminal of a session is, and tells what it says. */
  private async look(link: Link): Promise<OpenCodeShown | null> {
    const shown = await this.options.shown(link.sessionId)
    if (shown === null) return null
    const prev = link.lastShown
    link.lastShown = shown
    if (prev !== null) {
      if (shown.agent !== prev.agent) delete link.picked.agent
      if (!isDeepStrictEqual(shown.model, prev.model)) delete link.picked.model
    }
    const { begun } = link
    const isGoing = begun !== null && Date.now() - begun.at < BEGUN_MS
    link.conversation = shown.conversation ?? (isGoing ? begun.id : null)
    link.folder = shown.folder ?? link.folder
    const model = link.picked.model ?? shown.model
    const agent = link.picked.agent ?? shown.agent
    if (model !== null || agent !== null) {
      this.setSettings(link, {
        ...(model !== null && {
          model: { provider: model.providerID, id: model.id },
          effort: model.variant ?? null,
        }),
        ...(agent !== null && { mode: agent }),
      })
    }
    return shown
  }

  /** Begins a conversation, which Hoot's plugin has the terminal go to. */
  private async begin(
    link: Link,
    connection: OpenCodeConnection,
    shown: {
      agent: string | null
      model: { providerID: string; id: string; variant?: string } | null
    } | null,
  ): Promise<string> {
    const { data } = await connection.request('POST', '/api/session', {
      location: { directory: link.folder },
      ...(shown?.agent && { agent: shown.agent }),
      ...(shown?.model && { model: shown.model }),
      metadata: { hootSession: link.sessionId },
    })
    const id = textOf(fieldsOf(data).id)
    link.begun = { id, at: Date.now() }
    link.conversation = id
    void this.read(link)
    return id
  }

  /** What a session does, and what the user is asked. */
  private stateOf({
    host,
    conversation,
    page,
  }: Link): Pick<ChatViewState, 'status' | 'turn' | 'compacting' | 'asks'> {
    const { running } = host
    const turn = conversation === null ? null : (running.get(conversation) ?? null)
    const asks = (page?.asks ?? []).filter(({ isOpen }) => isOpen)
    const runs = turn !== null || [...running.keys()].some((id) => isWithin(host, id, conversation))
    const status = asks.length > 0 ? 'waiting' : runs ? 'busy' : 'idle'
    const compacting = page !== null && isCompacting(page.read)
    return { status, turn, compacting, asks: asks.flatMap(({ ask }) => ask ?? []) }
  }

  /** Tells the window of a session what is new. */
  private update(link: Link): void {
    const { host, page, told } = link
    if (host.connection === null || (page !== null && page.held !== null)) return
    const events = page === null ? [] : this.pageEvents(link, page)
    const { status, turn, compacting, asks } = this.stateOf(link)
    // Not in another turn, which a subagent can go on before and after.
    const isSameTurn = turn === told.turn || turn === null || told.turn === null
    const goesOn = status === told.status && isSameTurn
    // What it was at before Hoot looked, it can have been for long.
    const since = goesOn || told === NOTHING_TOLD ? told.since : Date.now()
    if (!goesOn || turn !== told.turn || compacting !== told.compacting) {
      events.push({ type: 'state', status, since, waitingFor: null, turn, compacting })
    }
    if (asks.length !== told.asks.length || asks.some((ask, at) => ask !== told.asks[at])) {
      events.push({ type: 'asks', asks })
    }
    if (link.settings !== null && !isDeepStrictEqual(link.settings, told.settings)) {
      events.push({ type: 'settings', settings: link.settings })
    }
    if (!isDeepStrictEqual(link.context, told.context)) {
      events.push({ type: 'context', context: link.context })
    }
    link.told = {
      status,
      since,
      turn,
      compacting,
      asks,
      settings: link.settings,
      context: link.context,
    }
    if (events.length > 0) this.options.tell(link.sessionId, events)
  }

  /** What is new in a conversation. */
  private pageEvents(link: Link, page: Page): ChatViewEvent[] {
    const { writing, answered } = link.host
    const { read, told, earlier } = page
    const events: ChatViewEvent[] = []
    if (read !== told.read) {
      const rows = openCodeRows(shownMessages(read), (row) => writing.has(row)).map((row) =>
        onceAnswered(row, answered),
      )
      const event = rowsEvent(told.rows, rows, earlier)
      if (event !== null) events.push(event)
      // The window forgets the rest with the rows it had.
      if (event?.reset === true) Object.assign(told, ROWS_ALONE)
      Object.assign(told, { read, rows })
    }
    const written = [...writing.values()].filter(
      ({ conversation }) => conversation === page.conversation,
    )
    const thought = written.findLast(({ kind }) => kind === 'reasoning') ?? null
    const texts = written.filter(({ kind, text }) => kind === 'text' && text.trim() !== '')
    const now = Date.now()
    const waiting = unread(read)
    const queued = waiting.filter(({ shows }) => shows <= now).map(({ text }) => text)
    const next = Math.min(...waiting.map(({ shows }) => shows).filter((at) => at > now))
    if (Number.isFinite(next)) this.later(link, page, next - now)
    const after: AfterRows = {
      thought: thought && { id: thought.row, text: thought.text, began: thought.began },
      answer:
        texts.length === 0
          ? null
          : { key: texts[0]!.row, text: texts.map(({ text }) => text).join('\n\n') },
      // One is among the rows as soon as the agent begins to write it.
      calls: [],
      queued,
      retractable: queued.length,
    }
    return [...events, ...eventsAfterRows(told, after)]
  }

  /** Has the window told what is new in so long, unless it is sooner anyway. */
  private later(link: Link, page: Page, ms: number): void {
    const at = Date.now() + ms
    if (page.timer !== null) {
      if (page.timer.at <= at) return
      clearTimeout(page.timer.id)
    }
    const id = setTimeout(() => {
      page.timer = null
      if (link.page === page) this.update(link)
    }, ms)
    page.timer = { at, id }
  }

  /** The window shows the conversation no more, or anew. */
  private leavePage(link: Link): void {
    if (link.page?.timer != null) clearTimeout(link.page.timer.id)
    link.page = null
  }

  /** Reads the conversation of a session for the window, if that shows it, and follows it from there on. */
  private async read(link: Link): Promise<void> {
    const { host, conversation, rows, page: before } = link
    if (host.connection === null || rows === null) return this.update(link)
    this.leavePage(link)
    const page: Page = {
      conversation,
      folder: link.folder,
      read: { messages: [], inbox: [], revertedFrom: null },
      earlier: false,
      held: [],
      asks: [],
      timer: null,
      told: { read: null, rows: null, ...NOTHING_AFTER_ROWS },
    }
    link.page = page
    try {
      if (conversation !== null) {
        await this.fill(link, host, host.connection, page, conversation, rows, before)
      }
    } catch (error) {
      console.error('Could not read a conversation of OpenCode:', error)
    }
    if (link.page !== page) return
    const held = page.held ?? []
    page.held = null
    for (const event of held) this.take(link, event)
    this.update(link)
  }

  /** Reads a conversation from its last `rows` rows on, with what is asked in it. */
  private async fill(
    link: Link,
    host: Host,
    connection: OpenCodeConnection,
    page: Page,
    conversation: string,
    rows: number,
    before: Page | null,
  ): Promise<void> {
    const path = pathOf(conversation)
    const listed = async (from: string) => listOf((await connection.request('GET', from)).data)
    const session = fieldsOf((await connection.request('GET', path)).data)
    page.folder = textOf(fieldsOf(session.location).directory) || page.folder
    host.conversations.set(conversation, conversationOf(session))
    const sessionCost = typeof session.cost === 'number' ? session.cost : null
    if (sessionCost !== null) link.cost = sessionCost
    const sessionModel = openCodeModelRefOf(session.model)
    const sessionAgent = textOf(session.agent) || null
    const pickedModel = link.picked.model ?? sessionModel
    const pickedAgent = link.picked.agent ?? sessionAgent
    if (pickedModel !== null || pickedAgent !== null) {
      link.settings = {
        model:
          pickedModel === null
            ? (link.settings?.model ?? null)
            : { provider: pickedModel.providerID, id: pickedModel.id },
        effort:
          pickedModel !== null ? (pickedModel.variant ?? null) : (link.settings?.effort ?? null),
        mode: pickedAgent ?? link.settings?.mode ?? null,
        modes: link.agents,
      }
    }
    void this.readContext(link)
    const revertedFrom = textOf(fieldsOf(session.revert).messageID) || null
    // What waits to be read first, as it is among the messages after that.
    const inbox = await listed(`${path}/inbox`)
    const [, permissions, forms] = await Promise.all([
      this.readMessages(connection, page, `${path}/message`, { inbox, revertedFrom }, rows),
      listed(inFolder('/api/permission/request', page.folder)),
      listed(inFolder('/api/form', page.folder)),
    ])
    const requests = [
      ...permissions.map((request) => ['permission', request] as const),
      ...forms.map((request) => ['form', request] as const),
    ]
    for (const [kind, request] of requests) {
      // The same to the window as before, where the user may have begun to answer it.
      const known = before?.asks.find(({ id, isOpen }) => isOpen && id === request.id)
      const pending = known ?? pendingOf(kind, request)
      pending.isOpen =
        known !== undefined || (await this.find(host, page, pending, request, page.folder))
      if (pending.isOpen) page.asks.push(pending)
    }
  }

  /** Reads the last messages of a conversation, as many as make so many rows. */
  private async readMessages(
    connection: OpenCodeConnection,
    page: Page,
    path: string,
    rest: Omit<OpenCodeConversation, 'messages'>,
    rows: number,
  ): Promise<void> {
    let from = `${path}?limit=${MESSAGES}&order=desc`
    let messages: Fields[] = []
    for (;;) {
      const { data, cursor } = await connection.request('GET', from)
      const read = listOf(data)
      messages = [...read.map(lightMessage).toReversed(), ...messages]
      page.read = { ...rest, messages }
      page.earlier = read.length === MESSAGES
      if (!page.earlier || openCodeRows(shownMessages(page.read)).length >= rows) return
      const next = encodeURIComponent(textOf(fieldsOf(cursor).next))
      from = `${path}?limit=${MESSAGES}&cursor=${next}`
    }
  }
}

/** A row with each call as of when the user `answered` for it: how long they took is not how long it did. */
function onceAnswered(row: ChatViewRow, answered: ReadonlyMap<string, number>): ChatViewRow {
  if (row.uses?.some(({ id }) => answered.has(id)) !== true) return row
  return {
    ...row,
    uses: row.uses.map((use) => ({ ...use, began: answered.get(use.id) ?? use.began })),
  }
}

/** The messages of the user's that the agent has yet to read, and from when on each shows as one that waits. */
function unread(read: OpenCodeConversation): { id: string; text: string; shows: number }[] {
  return shownInbox(read)
    .filter(({ type }) => type === 'user')
    .map(({ id, time, payload }) => ({
      id: textOf(id),
      text: openCodeMessageText(fieldsOf(payload)),
      shows: Number(fieldsOf(time).created) + UNREAD_MS,
    }))
}

/** Whether the chat takes a command: the others are the terminal's, as those that open a menu there. */
function takes({ commands, skills }: Link, command: string): boolean {
  return command === COMPACT.name || commands.has(command) || skills.has(command)
}

/** Something asked, by its request, before it is known what it is. */
function pendingOf(kind: Pending['kind'], request: Fields): Pending {
  // A question says in another place which call it is asked by.
  const call = fieldsOf(kind === 'permission' ? request.source : fieldsOf(request.metadata).tool)
  return {
    id: textOf(request.id),
    kind,
    conversation: textOf(request.sessionID),
    call: { message: textOf(call.messageID), id: textOf(call.id) },
    ask: null,
    isOpen: false,
  }
}

/** What a message is to the server: where it goes, and what goes there. */
function messageFor(
  { commands }: Link,
  command: ReturnType<typeof commandOf>,
  text: string,
  pictures: readonly string[],
  how: ChatViewSendHow = 'now',
): [to: string, body: object] {
  const files = pictures.map((path) => ({ uri: pathToFileURL(path).href, name: basename(path) }))
  const more = files.length === 0 ? {} : { files }
  const delivery =
    how === 'queue' ? { delivery: 'queue' } : how === 'steer' ? { delivery: 'steer' } : {}
  if (command === null) return ['prompt', { text, ...more, ...delivery }]
  const { name, rest } = command
  if (name === COMPACT.name) return ['compact', {}]
  if (commands.has(name)) return ['command', { name, text: rest, ...more }]
  // A skill, as the terminal has it in a message.
  const mention = `@${name}`
  const skill = { id: name, mention: { start: 0, end: mention.length, text: mention } }
  return [
    'prompt',
    { text: rest === '' ? mention : `${mention} ${rest}`, skills: [skill], ...more, ...delivery },
  ]
}
