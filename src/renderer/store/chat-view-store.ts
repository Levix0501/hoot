import type { Terminal } from '@xterm/xterm'
import { create } from 'zustand'
import {
  CHAT_VIEW_ROWS,
  EMPTY_CHAT_VIEW,
  MAX_CHAT_VIEW_ROWS,
  ROWS_ALONE,
  SHORT_TURN_MS,
  unsaidNotices,
  withChatViewEvent,
  type ChatViewAnswer,
  type ChatViewAsk,
  type ChatViewContent,
  type ChatViewEvent,
  type ChatViewNotice,
  type ChatViewRow,
  type ChatViewSendHow,
  type ChatViewTool,
} from '../../shared/chat-view'
import { claudeHasChatView, codexHasChatView } from '../../shared/chat-view-versions'
import type { AgentsState } from '../../shared/agents'
import { isChatPicture, picturesOf, withPictures } from '../../shared/chat-view-pictures'
import { namesPastedPicture } from '../../shared/claude-conversation'
import { perFile } from '../../shared/conversation-parts'
import { messages } from '../../shared/i18n/messages'
import type { ToolId } from '../../shared/tools'
import { api } from '../lib/api'
import { shownFile, type ChatPicture } from '../lib/chat-pictures'
import { askedId, CHAT_READERS, keptQuestions } from '../lib/chat-readers'
import { bytesOf, readPicture } from '../lib/picture-actions'
import { toast } from '../lib/toast'
import { droppedPathsText } from '../terminal/dropped-paths'
import { watchNotices, type NoticeWatch, type TerminalNotices } from '../terminal/terminal-notices'
import type { UiSession } from './app-store'

/** A message on its way from the chat into the conversation. */
export interface SendingMessage {
  id: number
  text: string
  /** Whether the agent was at something else as it was sent, which it reads it after. */
  waits: boolean
}

/** A message that waits for the agent of a chat to read it, as it shows. */
export interface WaitingMessage {
  text: string
  /** Whether it can be taken back. */
  canGo: boolean
}

/** A row of the conversation that its agent does not keep. */
interface AddedRow {
  row: ChatViewRow
  /** The row it came after; `null` where it was the first. */
  after: string | null
}

/** A message recalled into the box with Up or Down, which is not the draft. */
export interface RecalledMessage {
  id: string
  text: string
}

/** Where the user took a chat back to: before a message of theirs, which went to the message box (see `rewindChat`). */
export interface Rewind {
  /** The message, by its id in the conversation. */
  id: string
  /** It, as it went to the message box, with its pictures after its text (see `withPictures`). */
  text: string
  /** All that was in the message box then (see `isAsRewound`). */
  draft: string
  /** The user's last message in all of the conversation, by its id: with another after that, it went on. */
  last: string
}

/** What the window has of a session's chat (see `SessionChats` in the main process). */
export interface ChatView {
  /** The tool of the session, while it can be shown as a chat; `null` while it cannot. */
  tool: ChatViewTool | null
  /**
   * Present while a session started from the new-session composer is launching
   * and waiting for its chat plugin/server to connect; cleared once connected
   * or after the startup fallback timeout.
   */
  starting: { tool: ChatViewTool; sentAt: number } | null
  /** When the new-session layer began sliding down behind the box, for animation hand-over. */
  railClosingAt: number | null
  content: ChatViewContent
  /** How many of the conversation's last rows it was asked for. */
  rows: number
  /** The messages sent that are not in the conversation yet, the first first. */
  sending: readonly SendingMessage[]
  /** The messages being taken back, by what they say, which the agent has until it is done (see `takeBackMessage`). */
  retracted: readonly string[]
  /** What the agent warned of in the conversation, what else it asked there, and where it was done, which it does not keep: the rows have it, also once they are told anew. */
  added: readonly AddedRow[]
  /** What it warned of since the user's last message, in its terminal alone, before the conversation came. */
  said: readonly ChatViewNotice[]
  /** What the user answered in the chat last, by the id of what was asked: to each question, in its words, and nothing for no. */
  answered: { ask: number; answers: Readonly<Record<string, string>> } | null
  /** The message that the one on its way is sent in place of, by its id, for as long as the conversation has it (see `shownChat`). */
  replaced: string | null
}

/** What is kept of the chats while Hoot is closed, as their sessions go on. */
interface KeptChats {
  /** The sessions the user shows as a chat, by their ids, the one picked last first. */
  shown: readonly string[]
  /** Those the user went back to the terminal of, likewise; the others of a tool that `showsFirst` are a chat. */
  terminals: readonly string[]
  /** What the user is writing in each, and under its plan (see `planDraft`). */
  drafts: Readonly<Record<string, string>>
  /** Where the user took each back to that has yet to go on from there. */
  rewinds: Readonly<Record<string, Rewind>>
}

export interface ChatViewsState extends KeptChats {
  views: Readonly<Record<string, ChatView | undefined>>
  /** The recalled message shown in a session's box, while Up or Down walks history. */
  recalled: Readonly<Record<string, RecalledMessage | undefined>>
}

const KEPT_KEY = 'hoot.chat-view'
/** How many sessions are kept: those that ended while Hoot was closed are not told apart. */
const MAX_KEPT = 200

/**
 * How long a message that was sent shows as such, where nothing of it comes
 * into the conversation: a command can do what it does without a word there,
 * and what else is slow to come is held up, as by a hook of the user's.
 */
const ARRIVAL_MS = { command: 1_500, message: 15_000 }

const NEW_VIEW: ChatView = {
  tool: null,
  starting: null,
  railClosingAt: null,
  content: EMPTY_CHAT_VIEW,
  rows: CHAT_VIEW_ROWS,
  sending: [],
  retracted: [],
  added: [],
  said: [],
  answered: null,
  replaced: null,
}

/** How long a seeded chat waits for its plugin/server before falling back to the terminal. */
const STARTING_FALLBACK_MS = 3_000

/** The ids in what was kept of a list of them. */
function idsOf(kept: unknown): string[] {
  return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : []
}

/** What was kept of each session, by its id, where that can be told. */
function eachOf<T>(kept: unknown, is: (value: unknown) => value is T): Record<string, T> {
  const entries = Object.entries(typeof kept === 'object' && kept !== null ? kept : {})
  return Object.fromEntries(entries.filter((entry): entry is [string, T] => is(entry[1])))
}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

function isRewind(value: unknown): value is Rewind {
  if (typeof value !== 'object' || value === null) return false
  const { id, text, draft, last } = value as Partial<Record<keyof Rewind, unknown>>
  return [id, text, draft, last].every(isText)
}

/** What was kept, as far as it can be told. */
export function keptChats(kept: unknown): KeptChats {
  const { shown, terminals, drafts, rewinds } = (
    typeof kept === 'object' && kept !== null ? kept : {}
  ) as Partial<Record<keyof KeptChats, unknown>>
  return {
    shown: idsOf(shown),
    terminals: idsOf(terminals),
    drafts: eachOf(drafts, isText),
    rewinds: eachOf(rewinds, isRewind),
  }
}

function readKept(): KeptChats {
  try {
    return keptChats(JSON.parse(localStorage.getItem(KEPT_KEY) ?? 'null'))
  } catch {
    return keptChats(null)
  }
}

export const useChatViews = create<ChatViewsState>()(() => ({
  views: {},
  recalled: {},
  ...readKept(),
}))

/** What the user writes under the plan a session's agent asks about is kept by, beside what is in the message box. */
export function planDraft(sessionId: string): string {
  return `${sessionId}/plan`
}

/** Whether a session can be shown as a chat now. */
export function hasChat({ views }: ChatViewsState, sessionId: string): boolean {
  const view = views[sessionId]
  return (view?.tool ?? view?.starting?.tool ?? null) !== null
}

/**
 * Whether a session shows as a chat, over its terminal: where it can, as long
 * as the user picked that, or, for a tool whose sessions are a chat first, did
 * not pick the terminal.
 */
export function showsChat(state: ChatViewsState, sessionId: string): boolean {
  const view = state.views[sessionId]
  if (view?.starting != null) return !state.terminals.includes(sessionId)
  const tool = view?.tool ?? null
  if (tool === null) return false
  return CHAT_READERS[tool].showsFirst
    ? !state.terminals.includes(sessionId)
    : state.shown.includes(sessionId)
}

/** Whether a local session of `toolId` can open directly as a chat view when started with a first message. */
export function canStartAsChat(toolId: ToolId, agents: AgentsState | null): toolId is ChatViewTool {
  if (toolId === 'shell') return false
  if (toolId === 'claude') {
    const version = agents?.agents.find((a) => a.id === 'claude')?.installation?.version ?? null
    return claudeHasChatView(version)
  }
  if (toolId === 'codex') {
    const version = agents?.agents.find((a) => a.id === 'codex')?.installation?.version ?? null
    return codexHasChatView(version)
  }
  return true
}

/**
 * Seeds a newly started session so it shows as a chat immediately with its
 * first message on its way, keeping the composer stationary and handing over
 * the closing animation of the new-session layer. Falls back to the terminal
 * if nothing connects within `STARTING_FALLBACK_MS`.
 */
export function seedStartingChat(
  sessionId: string,
  tool: ChatViewTool,
  firstMessage: string,
  sentAt: number = Date.now(),
): void {
  const id = (lastMessage += 1)
  keep(({ shown, terminals, ...kept }) => ({
    ...kept,
    shown: [sessionId, ...shown.filter((other) => other !== sessionId)],
    terminals: terminals.filter((other) => other !== sessionId),
  }))
  changeView(sessionId, (view) => ({
    ...view,
    starting: { tool, sentAt },
    railClosingAt: sentAt,
    sending: [...view.sending, { id, text: firstMessage, waits: false }],
  }))
  setTimeout(() => {
    const current = useChatViews.getState().views[sessionId]
    if (current?.starting != null && current.tool === null) {
      changeView(sessionId, (view) => ({ ...view, starting: null }))
    }
  }, STARTING_FALLBACK_MS)
}

/**
 * Whether a session is about to show as a chat: one of a tool that
 * `showsFirst`, whose program has yet to connect.
 */
export function awaitsChat(
  { views, terminals }: ChatViewsState,
  { id, toolId, status }: Pick<UiSession, 'id' | 'toolId' | 'status'>,
): boolean {
  const readers: Partial<Record<ToolId, { showsFirst: boolean }>> = CHAT_READERS
  return (
    readers[toolId]?.showsFirst === true &&
    status !== 'exited' &&
    views[id] === undefined &&
    !terminals.includes(id)
  )
}

/** Changes what is kept of the chats. */
function keep(change: (kept: KeptChats) => KeptChats): void {
  const before = useChatViews.getState()
  const { shown, terminals, drafts, rewinds } = change(before)
  useChatViews.setState({ shown, terminals, drafts, rewinds })
  try {
    const kept: KeptChats = {
      shown: shown.slice(0, MAX_KEPT),
      terminals: terminals.slice(0, MAX_KEPT),
      drafts,
      rewinds,
    }
    localStorage.setItem(KEPT_KEY, JSON.stringify(kept))
  } catch {
    // Keeping it is a convenience.
  }
}

function changeView(sessionId: string, change: (view: ChatView) => ChatView): void {
  useChatViews.setState(({ views }) => ({
    views: { ...views, [sessionId]: change(views[sessionId] ?? NEW_VIEW) },
  }))
}

/** The rows of the calls that `rows` tell the outcome of, where they came before: what the user said to a plan is in that. */
function callRows({ rows: before }: ChatViewContent, rows: readonly ChatViewRow[]): ChatViewRow[] {
  const ids = new Set(rows.flatMap(({ results = [] }) => results).map(({ id }) => id))
  if (ids.size === 0) return []
  return (before ?? []).filter(({ uses = [] }) => uses.some(({ id }) => ids.has(id)))
}

/** The messages of the user's, sent from the chat or the terminal, that `event` is the first to tell of. */
function messagesTold({ tool, content }: ChatView, event: ChatViewEvent): string[] {
  const texts: string[] = []
  if (event.type === 'queued') texts.push(...event.texts)
  if (event.type === 'rows' && tool !== null) {
    // All of a conversation is told anew with what was there before.
    const told = new Set(content.rows?.map(({ id }) => id))
    const rows = event.rows.filter(({ id }) => !told.has(id))
    const items = CHAT_READERS[tool].items([...callRows(content, rows), ...rows], false)
    texts.push(...items.flatMap((item) => (item.kind === 'message' ? [item.text] : [])))
  }
  // Those that waited to be read were told of then.
  for (const text of content.queued) {
    const at = texts.indexOf(text)
    if (at !== -1) texts.splice(at, 1)
  }
  return texts
}

/**
 * Those of `sending` that are still on their way once a message of `text`
 * came: where none is the same, as a command reads otherwise in the
 * conversation, it is the first.
 */
function stillSending(sending: readonly SendingMessage[], text: string): readonly SendingMessage[] {
  const same = sending.findIndex((message) => message.text === text)
  return sending.toSpliced(Math.max(same, 0), 1)
}

/** Whether a message is the command that has the agent write what came before down in short, of which nothing but that comes. */
function compacts({ text }: SendingMessage): boolean {
  return /^\/compact(?=\s|$)/.test(text)
}

/** A chat with these messages on their way: with none, there is none that another is sent in place of either. */
function withSending(view: ChatView, sending: readonly SendingMessage[]): ChatView {
  return { ...view, sending, replaced: sending.length === 0 ? null : view.replaced }
}

/** Those of a chat's messages that are still on their way once `event` is told. */
function sendingAfter(view: ChatView, event: ChatViewEvent): readonly SendingMessage[] {
  const { sending, content } = view
  if (event.type === 'state' && event.compacting === true && !content.compacting) {
    return sending.filter((message) => !compacts(message))
  }
  const told = messagesTold(view, event)
  // Before the conversation came, it is not known which of its messages are new.
  const isFirst = event.type === 'rows' && content.rows === null
  const news = isFirst
    ? told.filter((text) => sending.some((message) => message.text === text))
    : told
  return news.reduce(stillSending, sending)
}

/** A chat whose conversation was told anew, with what was added to it `before`, each where it came. */
function withAdded(view: ChatView, before: ChatView): ChatView {
  const { content, added } = view
  const rows = [...(content.rows ?? [])]
  const has = (id: string) => rows.some((row) => row.id === id)
  // What came before all else is not of another one that was gone to.
  const isSame = !content.earlier && (before.content.rows ?? []).some(({ id }) => has(id))
  for (const { row, after } of added) {
    const at = rows.findIndex(({ id }) => id === after)
    // What its agent keeps after all, as how long a turn took.
    if (has(row.id) || (row.role === 'ended' && rows[at + 1]?.role === 'ended')) continue
    if (at !== -1 || (after === null && isSame)) rows.splice(at + 1, 0, row)
  }
  return { ...view, content: { ...content, rows } }
}

let lastSaid = 0

/**
 * A chat with what its agent warned of in its terminal alone since the user's
 * last message, as far as the conversation lacks it. Before that came, it
 * waits.
 */
function withSaid(view: ChatView, said: readonly ChatViewNotice[]): ChatView {
  const { tool, content } = view
  if (tool === null || content.rows === null) return { ...view, said }
  const { rows } = content
  const message = CHAT_READERS[tool].items(rows, false).findLast(({ kind }) => kind === 'message')
  const since = rows.slice(rows.findIndex(({ id }) => id === message?.id) + 1)
  return unsaidNotices(said, since).reduce<ChatView>(
    (next, notice) => {
      const id = `terminal:${(lastSaid += 1)}`
      return withEvent(next, { type: 'warned', row: { id, role: 'notice', ...notice } })
    },
    { ...view, said: [] },
  )
}

/**
 * The row that says how long an agent worked that is done `now`, but was not
 * `before`; `null` where that is not known, or nothing to speak of, or
 * nothing shows of what it did.
 */
function endRow(before: ChatViewContent, now: ChatViewContent): ChatViewRow | null {
  const { status, since, worked, rows } = now
  if (status !== 'idle' || before.status === 'idle') return null
  if (worked === null || worked < SHORT_TURN_MS) return null
  const last = rows?.at(-1)
  if (last === undefined || last.role === 'ended') return null
  return { id: `ended:${since}`, role: 'ended', text: '', took: worked }
}

/**
 * Whether an agent that works, as it did before, was done in between, for too
 * short a time for that to be told: since when it works, and in which turn,
 * are others then. Where only the first is, it had asked the user something.
 */
function wasDone(
  { status, since, turn }: ChatViewContent,
  next: Pick<ChatViewContent, 'status' | 'since' | 'turn'>,
): boolean {
  if (status === 'idle' || next.status !== 'busy') return false
  if (since === null || next.since === since) return false
  // What a subagent does by itself is of no turn.
  return next.turn !== turn || (turn === null && status === 'busy')
}

/** Whether a row tells of what an agent did, rather than of what it was told. */
function isOwn({ role, level }: ChatViewRow): boolean {
  return (
    role === 'assistant' ||
    role === 'thought' ||
    role === 'stopped' ||
    role === 'compacted' ||
    level !== undefined
  )
}

/**
 * How many of `rows`, told as an agent was done or after, are of the turn
 * that is over: all up to the last of its own, as it can have read a message
 * in that turn, but begins another with one that waited for it to be done,
 * or with what it is told by itself, as that a subagent finished.
 */
function rowsOver(rows: readonly ChatViewRow[]): number {
  return rows.findLastIndex(isOwn) + 1
}

/**
 * The row with the questions the user has just answered in the chat, or not,
 * which an agent that now `asks` the rest has done with; `null` where it
 * keeps them itself, or nothing is to stay of them.
 */
function answeredRow(
  { tool, content, answered }: ChatView,
  asks: readonly ChatViewAsk[],
): ChatViewRow | null {
  const ask = content.asks.find(({ id }) => id === answered?.ask)
  if (tool === null || ask === undefined || asks.some(({ id }) => id === ask.id)) return null
  const { items, askCard } = CHAT_READERS[tool]
  const card = askCard!(ask)
  if (card.kind !== 'questions' || card.passes) return null
  const { questions } = card
  if (keptQuestions(items(content.rows ?? [], true), questions) !== null) return null
  const answers = questions.map(({ question }) => answered!.answers[question] ?? '')
  return { id: askedId(ask), role: 'assistant', text: '', asked: { questions, answers } }
}

function rowsEvent(rows: ChatViewRow[]): ChatViewEvent {
  return { type: 'rows', rows, reset: false, earlier: false }
}

/**
 * A chat told `event`, whose last row says that its agent was done, with what
 * is still of that turn before that: an agent can be done before the last it
 * wrote is in the conversation, and what it warned of in its terminal is read
 * there a little later. `null` where nothing is.
 */
function withLate(view: ChatView, event: ChatViewEvent): ChatView | null {
  const { content, added } = view
  const end = content.rows?.at(-1)
  if (content.status !== 'idle' || end?.role !== 'ended') return null
  const before: ChatView = {
    ...view,
    content: { ...content, rows: content.rows!.slice(0, -1) },
    added: added.filter(({ row }) => row !== end),
  }
  const ended: ChatViewEvent = { type: 'warned', row: end }
  if (event.type === 'warned') return [event, ended].reduce(withEvent, before)
  if (event.type !== 'rows' || event.reset) return null
  const over = rowsOver(event.rows)
  if (over === 0) return null
  const [late, next] = [event.rows.slice(0, over), event.rows.slice(over)]
  return [rowsEvent(late), ended, rowsEvent(next)].reduce(withEvent, before)
}

/** What the window has of a chat once `event` is told. */
export function withEvent(view: ChatView, event: ChatViewEvent): ChatView {
  if (event.type === 'available') {
    if (event.tool !== null && view.tool === null && view.starting !== null) {
      return {
        ...NEW_VIEW,
        tool: event.tool,
        rows: view.rows,
        sending: view.sending,
        railClosingAt: view.railClosingAt,
      }
    }
    return { ...NEW_VIEW, tool: event.tool, rows: view.rows }
  }
  if (event.type === 'state' && wasDone(view.content, event)) {
    const done = { ...event, status: 'idle', turn: null } as const
    return [done, event].reduce(withEvent, view)
  }
  const late = withLate(view, event)
  if (late !== null) return late
  const content = withChatViewEvent(view.content, event)
  // What comes until the conversation is back is of what goes, not the message that takes its place.
  const goesBack =
    view.replaced !== null && (content.rows ?? []).some(({ id }) => id === view.replaced)
  const next = withSending(
    { ...view, content, replaced: goesBack ? view.replaced : null },
    goesBack ? view.sending : sendingAfter(view, event),
  )
  if (event.type === 'warned') {
    const after = view.content.rows?.at(-1)?.id ?? null
    return { ...next, added: [...view.added, { row: event.row, after }] }
  }
  // The agent does not keep these, no more than what it warns of.
  const row =
    event.type === 'asks' ? answeredRow(view, event.asks) : endRow(view.content, next.content)
  if (row !== null) return withEvent(next, { type: 'warned', row })
  return event.type === 'rows' && event.reset ? withSaid(withAdded(next, view), view.said) : next
}

/**
 * A chat as it shows. Where the user took it back to before a message, that
 * and all that came after it does not, though the agent only goes back there
 * once the next is sent, for which that goes on until it did.
 */
export function shownChat(view: ChatView, rewind?: Rewind): ChatView {
  const { content, replaced } = view
  const from = rewind?.id ?? replaced
  const at = from === null ? -1 : (content.rows ?? []).findIndex(({ id }) => id === from)
  if (at === -1) return view
  const { earlier, began, now, settings, context } = content
  const rows = content.rows!.slice(0, at)
  return {
    ...view,
    content: { ...EMPTY_CHAT_VIEW, rows, earlier, began, now, settings, context },
    // What was on its way as the user took it back goes as well.
    sending: rewind === undefined ? view.sending : [],
  }
}

/** The messages that wait for the agent of a chat to read them, the next one first. */
export function waitingMessages({ content, sending, retracted }: ChatView): WaitingMessage[] {
  const { queued, retractable } = content
  const waiting = queued.map((text, index) => ({
    text,
    canGo: index >= queued.length - retractable,
  }))
  for (const text of retracted) {
    const at = waiting.findLastIndex((message) => message.canGo && message.text === text)
    if (at !== -1) waiting.splice(at, 1)
  }
  // Those on their way to the others.
  const next = sending.filter(({ waits }) => waits)
  return [...waiting, ...next.map(({ text }) => ({ text, canGo: false }))]
}

/**
 * What is told at once of a chat, in the order it came: that the agent was
 * done is told after the rows there are by then, and so after a message that
 * waited for it, which another turn begins with.
 */
function inOrder(view: ChatView, events: readonly ChatViewEvent[]): readonly ChatViewEvent[] {
  const { content } = view
  const state = events.find((event) => event.type === 'state')
  const told = events.filter((event) => event.type === 'rows')
  if (state === undefined || told.some(({ reset }) => reset)) return events
  const isDone = content.status !== 'idle' && state.status === 'idle'
  if (!isDone && !wasDone(content, state)) return events
  const rows = told.flatMap((event) => event.rows)
  const over = rowsOver(rows)
  if (over === rows.length) return events
  const done = { ...state, status: 'idle', turn: null } as const
  const others = events.filter((event) => event.type !== 'rows')
  return [rowsEvent(rows.slice(0, over)), done, rowsEvent(rows.slice(over)), ...others]
}

/** What the window has of a chat once its agent's terminal shows other things it warns of. */
export function withNotices(view: ChatView, { began, now, said }: TerminalNotices): ChatView {
  const next = withEvent(view, { type: 'notices', began, now })
  return said === null ? next : withSaid(next, said)
}

/** What follows the terminal of each session the window has. */
const watches = new Map<string, NoticeWatch>()

/** Whether an agent asks about its plan, now or after something else. */
function asksPlan({ tool, content: { asks } }: ChatView): boolean {
  const askCard = tool === null ? null : CHAT_READERS[tool].askCard
  return askCard !== null && asks.some((ask) => askCard(ask).kind === 'plan')
}

/** Takes in what the main process tells of a session's chat. */
function takeEvents(sessionId: string, events: readonly ChatViewEvent[]): void {
  changeView(sessionId, (view) => inOrder(view, events).reduce(withEvent, view))
  const { views, drafts } = useChatViews.getState()
  const written = drafts[planDraft(sessionId)]
  if (written !== undefined && !asksPlan(views[sessionId]!)) {
    // The plan was answered otherwise, as in the terminal, before this was sent.
    setChatDraft(planDraft(sessionId), '')
    setChatDraft(sessionId, joined(written, drafts[sessionId] ?? '', '\n'))
  }
  followRewind(sessionId, events)
  for (const event of events) {
    if (event.type === 'available') watches.get(sessionId)?.follow(event.tool)
  }
  // One the user shows as a chat, whose agent only connects now.
  const state = useChatViews.getState()
  const connected = events.some((event) => event.type === 'available' && event.tool !== null)
  if (connected && showsChat(state, sessionId)) openChat(sessionId)
}

/** Has the chat of a session show what its agent says in its terminal alone. */
export function watchTerminal(sessionId: string, terminal: Terminal): void {
  const watch = watchNotices(
    terminal,
    (notices) => changeView(sessionId, (view) => withNotices(view, notices)),
    (tokens) => changeView(sessionId, (view) => withEvent(view, { type: 'written', tokens })),
    (modes) => changeView(sessionId, (view) => withEvent(view, { type: 'offered', modes })),
  )
  watches.set(sessionId, watch)
  watch.follow(useChatViews.getState().views[sessionId]?.tool ?? null)
}

/** Has the main process tell of a session's conversation. */
function openChat(sessionId: string): void {
  api.openChatView(sessionId, useChatViews.getState().views[sessionId]?.rows ?? CHAT_VIEW_ROWS)
}

/** Follows the chats of the sessions, starting with those there are. */
export function startChatViews(): void {
  // What is told before the first list is newer than it, or in it already.
  let held: [string, ChatViewEvent[]][] | null = []
  api.onChatViewEvents((sessionId, events) => {
    if (held === null) takeEvents(sessionId, events)
    else held.push([sessionId, events])
  })
  void api
    .listChatViews()
    .then((views) => {
      for (const [sessionId, { tool, asks, settings, context, ...state }] of Object.entries(
        views,
      )) {
        const events: ChatViewEvent[] = [
          { type: 'available', tool },
          { type: 'state', ...state },
          { type: 'asks', asks },
        ]
        if (settings != null) events.push({ type: 'settings', settings })
        if (context !== undefined) events.push({ type: 'context', context })
        takeEvents(sessionId, events)
      }
    })
    .catch((error: unknown) => console.error('Could not list the chats of the sessions:', error))
    .finally(() => {
      for (const [sessionId, events] of held ?? []) takeEvents(sessionId, events)
      held = null
    })
}

/** What was begun with the input box of each session's agent last, which the next waits for. */
const boxes = new Map<string, Promise<void>>()

/** Does something with the input box of a session's agent, after what was begun with it before. */
function withBox(sessionId: string, act: () => Promise<void>): void {
  const turn = (boxes.get(sessionId) ?? Promise.resolve())
    .then(act)
    .catch((error: unknown) => console.error("Could not reach the agent's input box:", error))
    .then(() => {
      if (boxes.get(sessionId) === turn) boxes.delete(sessionId)
    })
  boxes.set(sessionId, turn)
}

/** Two pieces of a message as one, with the pictures of both after its text (see `withPictures`). */
function joined(first: string, second: string, between = ''): string {
  const [one, other] = [picturesOf(first), picturesOf(second)]
  const text = [one.text, other.text].filter((part) => part !== '').join(between)
  return withPictures(text, [...new Set([...one.pictures, ...other.pictures])])
}

/** The sessions whose agent's input box still has the text the user went on writing in the chat. */
const leftInBox = new Set<string>()

/** What the message box of `place` shows: a recalled message, or else the draft. */
export function chatShown(place: string): string {
  const { drafts, recalled } = useChatViews.getState()
  return recalled?.[place]?.text ?? drafts[place] ?? ''
}

/** Puts a recalled message in the box of `place`, or takes it out, without writing the draft. */
export function setChatRecalled(place: string, entry: RecalledMessage | null): void {
  useChatViews.setState(({ recalled }) => {
    if (entry === null) {
      if (recalled?.[place] === undefined) return {}
      const { [place]: _gone, ...others } = recalled
      return { recalled: others }
    }
    return { recalled: { ...recalled, [place]: entry } }
  })
}

/** Sets what the user is writing in a session's chat, or under its plan (see `planDraft`). */
export function setChatDraft(place: string, text: string): void {
  setChatRecalled(place, null)
  keep(({ drafts: { [place]: _before, ...others }, ...kept }) => ({
    ...kept,
    drafts: text === '' ? others : { ...others, [place]: text },
  }))
}

/**
 * Shows a session as a chat, over its terminal, or its terminal again. What
 * the user was writing goes along, from the one into the other: what is in
 * the agent's input box is nowhere else, so that a message Hoot sends there
 * meanwhile does not take it along, but for a text with a picture pasted
 * there, which goes with it. A box that takes no text, as while the agent
 * asks something in its terminal, leaves it in the chat. Where the user took
 * the chat back, the agent goes back there as its terminal shows.
 */
export function showChat(sessionId: string, chat: boolean): void {
  if (chat === showsChat(useChatViews.getState(), sessionId)) return
  const picked = (ids: readonly string[], isPicked: boolean) => {
    const others = ids.filter((id) => id !== sessionId)
    return isPicked ? [sessionId, ...others] : others
  }
  keep(({ shown, terminals, ...kept }) => ({
    ...kept,
    shown: picked(shown, chat),
    terminals: picked(terminals, !chat),
  }))
  if (chat) openChat(sessionId)
  else {
    api.closeChatView(sessionId)
    changeView(sessionId, (view) => ({
      ...view,
      content: { ...view.content, ...ROWS_ALONE, rows: null },
      sending: [],
      replaced: null,
    }))
  }
  withBox(sessionId, async () => {
    // Not once the user has gone back.
    const state = useChatViews.getState()
    if (showsChat(state, sessionId) !== chat) return
    const draft = state.drafts[sessionId] ?? ''
    if (!chat) {
      const rewind = state.rewinds[sessionId]
      if (rewind !== undefined) {
        // The terminal is to have what the chat has.
        setRewind(sessionId, null)
        await api.rewindChatView(sessionId, rewind.id).catch(() => false)
      }
      if (draft === '' && !leftInBox.has(sessionId)) return
      if (!(await api.setChatViewDraft(sessionId, draft))) return
      leftInBox.delete(sessionId)
      // What was written there meanwhile, with the chat shown again, stays.
      if (useChatViews.getState().drafts[sessionId] === draft) setChatDraft(sessionId, '')
      return
    }
    const box = await api.getChatViewDraft(sessionId)
    if (box === null || box === '' || !showsChat(useChatViews.getState(), sessionId)) return
    setChatDraft(sessionId, joined(box, useChatViews.getState().drafts[sessionId] ?? ''))
    if (namesPastedPicture(box)) leftInBox.add(sessionId)
    else await api.setChatViewDraft(sessionId, '')
  })
}

/** Shows a session as a chat, or a chat as its terminal; a session without a chat stays as it is. */
export function toggleChat(sessionId: string): void {
  const state = useChatViews.getState()
  if (hasChat(state, sessionId)) showChat(sessionId, !showsChat(state, sessionId))
}

/**
 * Adds files dropped on a session's chat, or pasted there, to the message the
 * user is writing: a picture as one the agent looks at, and the path of any
 * other where the caret is, as a terminal pastes it.
 */
export async function addChatFiles(sessionId: string, files: readonly File[]): Promise<void> {
  const paths: string[] = []
  for (const file of files) {
    const path = api.pathForFile(file) || (await savedPicture(sessionId, async () => file))
    if (path !== null) paths.push(path)
  }
  addPaths(sessionId, paths)
}

/** The files that a session's agent read or changed, by the paths its tools were given. */
export function filesInChat(sessionId: string): string[] {
  const { tool, content } = useChatViews.getState().views[sessionId] ?? NEW_VIEW
  if (tool === null) return []
  return CHAT_READERS[tool]
    .items(content.rows ?? [], false)
    .flatMap((item) => (item.kind === 'calls' ? item.calls.flatMap(perFile) : []))
    .flatMap(({ file }) => file ?? [])
}

/** Adds a picture of a chat to the message the user is writing, as it shows. */
export async function addChatPicture(sessionId: string, picture: ChatPicture): Promise<void> {
  const path = shownFile(picture) ?? (await savedPicture(sessionId, () => readPicture(picture)))
  if (path !== null) addPaths(sessionId, [path])
}

/** The path of the file a picture that is in none is saved in for a session's agent; `null` where it cannot be. */
async function savedPicture(sessionId: string, read: () => Promise<Blob>): Promise<string | null> {
  try {
    const picture = await read()
    return await api.addChatViewPicture(sessionId, picture.type, await bytesOf(picture))
  } catch (error) {
    console.error('Could not add a picture:', error)
    toast.error(messages().issues.couldNotAddPicture)
    return null
  }
}

/** Adds files by their paths to the message the user is writing (see `addChatFiles`). */
function addPaths(sessionId: string, paths: readonly string[]): void {
  chatField(sessionId)?.focus()
  const others = paths.filter((path) => !isChatPicture(path))
  const text = droppedPathsText(others, api.droppedPathQuoting)
  // As typed there, so that it can be undone.
  if (text !== '') document.execCommand('insertText', false, text)
  const draft = chatShown(sessionId)
  setChatDraft(sessionId, joined(draft, withPictures('', paths.filter(isChatPicture))))
}

let lastMessage = 0

/**
 * Sends what the user wrote in a session's chat, in the message box or under
 * its plan (`place`, see `planDraft`), which shows in the conversation at
 * once. One the agent does not take goes to the message box, which a toast
 * says. What is under a plan is what to change in it, unless the user has
 * just `approved` that. Where they took the chat back, the agent goes back
 * there first.
 */
export function sendChatMessage(
  sessionId: string,
  place = sessionId,
  approved = false,
  how: ChatViewSendHow = 'now',
): void {
  const { rewinds } = useChatViews.getState()
  const text = chatShown(place).trimEnd()
  if (text === '') return
  const id = (lastMessage += 1)
  setChatDraft(place, '')
  const rewind = rewinds[sessionId]
  if (rewind !== undefined) {
    sendFrom(sessionId, rewind, { id, text })
    return
  }
  changeView(sessionId, (view) => {
    const { status, asks, turn } = view.content
    // What is said in place of an answer, as what to change in its plan, the agent goes on with at once.
    const isAnswer = !approved && asks[0]?.agent === null
    const waits =
      how === 'steer'
        ? false
        : how === 'queue'
          ? turn !== null && !isAnswer
          : (status !== 'idle' && !isAnswer) || view.sending.length > 0
    const answered = isAnswer ? { ask: asks[0]!.id, answers: {} } : view.answered
    return { ...view, answered, sending: [...view.sending, { id, text, waits }] }
  })
  withBox(sessionId, () => deliver(sessionId, { id, text }, how))
}

/** Has a message no longer show as on its way. */
function endSending(sessionId: string, sent: number): void {
  changeView(sessionId, (view) =>
    withSending(
      view,
      view.sending.filter(({ id }) => id !== sent),
    ),
  )
}

/** Gives a session's agent a message that shows as on its way; one it does not take goes to the message box, which a toast says. */
async function deliver(
  sessionId: string,
  { id, text }: Pick<SendingMessage, 'id' | 'text'>,
  how: ChatViewSendHow = 'now',
): Promise<void> {
  const result = await (
    how === 'now'
      ? api.sendChatViewMessage(sessionId, text)
      : api.sendChatViewMessage(sessionId, text, how)
  ).catch(() => 'refused' as const)
  if (result === 'sent') {
    if (how === 'steer') {
      const view = useChatViews.getState().views[sessionId]
      if (view !== undefined && waitingMessages(view).some((message) => message.text === text)) {
        endSending(sessionId, id)
        toast.error(messages().chatView.couldNotSendNow)
        return
      }
    }
    const { command, message } = ARRIVAL_MS
    setTimeout(() => endSending(sessionId, id), text.startsWith('/') ? command : message)
    return
  }
  notSent(sessionId, { id, text }, how)
}

/** A message that shows as on its way was not sent: it goes to the message box, which a toast says. */
function notSent(
  sessionId: string,
  { id, text }: Pick<SendingMessage, 'id' | 'text'>,
  how: ChatViewSendHow = 'now',
): void {
  endSending(sessionId, id)
  setChatDraft(sessionId, joined(text, useChatViews.getState().drafts[sessionId] ?? '', '\n'))
  const { couldNotSend, couldNotSendNow, showTerminal } = messages().chatView
  toast.error(how === 'steer' ? couldNotSendNow : couldNotSend, {
    action: { label: showTerminal, onClick: () => showChat(sessionId, false) },
  })
}

/**
 * Puts a waiting message into the turn that is running. The card goes at
 * once; one the agent reads just then stays gone, and one the host leaves
 * queued shows again.
 */
export function sendWaitingNow(sessionId: string, text: string): void {
  const view = useChatViews.getState().views[sessionId]
  if (view === undefined) return
  if (!waitingMessages(view).some((message) => message.canGo && message.text === text)) return
  changeView(sessionId, (each) => ({ ...each, retracted: [...each.retracted, text] }))
  withBox(sessionId, async () => {
    const result = await api.steerChatViewMessage(sessionId, text).catch(() => 'refused' as const)
    if (result === 'sent') await waitUntilUnreadGone(sessionId, text)
    changeView(sessionId, (each) => {
      const at = each.retracted.indexOf(text)
      return at === -1 ? each : { ...each, retracted: each.retracted.toSpliced(at, 1) }
    })
    if (result === 'sent') return
    const now = useChatViews.getState().views[sessionId]
    const still = now !== undefined && waitingMessages(now).some((message) => message.text === text)
    if (result === 'queued' || still) toast.error(messages().chatView.couldNotSendNow)
  })
}

/** Whether a chat still has this text waiting, including one hidden as it is sent now. */
function stillUnread({ content, sending }: ChatView, text: string): boolean {
  return content.queued.includes(text) || sending.some((each) => each.waits && each.text === text)
}

/** Waits until a message sent now is no longer waiting, or until that wait is long enough. */
async function waitUntilUnreadGone(sessionId: string, text: string): Promise<void> {
  for (let waited = 0; waited < 2_000; waited += 30) {
    const view = useChatViews.getState().views[sessionId]
    if (view === undefined || !stillUnread(view, text)) return
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
}

/** Sends a message from where the user took a session's chat back to. Where the agent cannot go back there, all is as it was before. */
function sendFrom(
  sessionId: string,
  rewind: Rewind,
  { id, text }: Pick<SendingMessage, 'id' | 'text'>,
): void {
  changeView(sessionId, (view) => ({
    ...view,
    replaced: rewind.id,
    sending: [{ id, text, waits: false }],
  }))
  setRewind(sessionId, null)
  withBox(sessionId, async () => {
    const isBack = await api.rewindChatView(sessionId, rewind.id).catch(() => false)
    if (isBack) return deliver(sessionId, { id, text })
    setRewind(sessionId, rewind)
    notSent(sessionId, { id, text })
  })
}

/** Puts a message into the message box of a session's chat, above what is there. */
function putFirst(sessionId: string, text: string): void {
  setChatDraft(sessionId, joined(text, chatShown(sessionId), '\n\n'))
}

/**
 * Takes back a message that waits for a session's agent to read it: for good,
 * or, where the user `edits` it, to the message box. It goes at once; one the
 * agent reads just then is there again.
 */
export function takeBackMessage(sessionId: string, text: string, edits = false): void {
  changeView(sessionId, (view) => ({ ...view, retracted: [...view.retracted, text] }))
  if (edits) putFirst(sessionId, text)
  withBox(sessionId, async () => {
    const { isBack, rest: others } = await api
      .retractChatViewMessage(sessionId, text)
      .catch(() => ({ isBack: false, rest: '' }))
    changeView(sessionId, (view) => {
      const at = view.retracted.indexOf(text)
      return at === -1 ? view : { ...view, retracted: view.retracted.toSpliced(at, 1) }
    })
    if (edits && !isBack) {
      const draft = useChatViews.getState().drafts[sessionId] ?? ''
      setChatDraft(sessionId, draftWithout(draft, text))
    }
    if (others !== '') putFirst(sessionId, others)
  })
}

/** Sets where the user took a session's chat back to; `null` for nowhere. */
function setRewind(sessionId: string, rewind: Rewind | null): void {
  keep(({ rewinds: { [sessionId]: _before, ...others }, ...kept }) => ({
    ...kept,
    rewinds: rewind === null ? others : { ...others, [sessionId]: rewind },
  }))
}

/** The id of the user's last message in a conversation; an empty text for none. */
function lastMessageOf({ tool, content }: ChatView): string {
  if (tool === null) return ''
  const items = CHAT_READERS[tool].items(content.rows ?? [], false)
  return items.findLast(({ kind }) => kind === 'message')?.id ?? ''
}

/** What is in the message box besides a message that went there, for as long as that is as it was; all of it once it is not. */
function draftWithout(draft: string, message: string): string {
  const [all, gone] = [picturesOf(draft), picturesOf(message)]
  const start = `${gone.text}\n\n`
  let { text } = all
  if (text === gone.text) text = ''
  else if (gone.text !== '' && text.startsWith(start)) text = text.slice(start.length)
  else if (gone.text !== '') return draft
  return withPictures(
    text,
    all.pictures.filter((picture) => !gone.pictures.includes(picture)),
  )
}

/**
 * Takes a session's chat back to before a message of the user's: that goes
 * to the message box, above what is there, and all that came after it goes,
 * which the agent stops at. The agent itself goes back there as the next
 * message is sent, or its terminal shows: until then the user can have all
 * of it again (see `undoRewind`), and pick what is to go on from there.
 */
export function rewindChat(sessionId: string, { id, text }: Pick<Rewind, 'id' | 'text'>): void {
  const { views, drafts, rewinds } = useChatViews.getState()
  const view = views[sessionId]!
  // In place of one that it was taken back to before.
  const written = draftWithout(drafts[sessionId] ?? '', rewinds[sessionId]?.text ?? '')
  const draft = joined(text, written, '\n\n')
  setRewind(sessionId, { id, text, draft, last: lastMessageOf(view) })
  setChatDraft(sessionId, draft)
  if (view.content.turn !== null || view.sending.length > 0) rest(sessionId)
}

/** Has all of a session's chat back that the user took back, and the message no longer in the message box, unless they changed it. */
export function undoRewind(sessionId: string): void {
  const { drafts, rewinds } = useChatViews.getState()
  const rewind = rewinds[sessionId]
  if (rewind === undefined) return
  setRewind(sessionId, null)
  setChatDraft(sessionId, draftWithout(drafts[sessionId] ?? '', rewind.text))
}

/** Whether the user took a session's chat back, and wrote nothing since: that is what they did last. */
export function isAsRewound(sessionId: string): boolean {
  const { drafts, rewinds } = useChatViews.getState()
  return rewinds[sessionId] !== undefined && rewinds[sessionId].draft === drafts[sessionId]
}

/** The sessions whose agents are stopped, as the user took their chats back. */
const resting = new Set<string>()

/** How long an agent has to be at nothing to have come to rest, as a message that waited for the end of its turn begins the next, and how often to look, in milliseconds. */
const REST = { quietMs: 300, checkMs: 30 }

/** Stops what the agent of a session is at whose chat the user took back, until it is at nothing. */
function rest(sessionId: string): void {
  if (resting.has(sessionId)) return
  resting.add(sessionId)
  withBox(sessionId, async () => {
    try {
      for (let quiet = 0; quiet < REST.quietMs; quiet += REST.checkMs) {
        const { views, rewinds } = useChatViews.getState()
        if (rewinds[sessionId] === undefined) return
        if ((views[sessionId]?.content.turn ?? null) !== null) {
          await stopChatTurn(sessionId)
          quiet = 0
        }
        await new Promise((resolve) => setTimeout(resolve, REST.checkMs))
      }
    } finally {
      resting.delete(sessionId)
    }
  })
}

/**
 * Takes in what was told of a session's chat that the user took back. With
 * another message of theirs, as from the terminal on their phone, it goes on
 * as it was; what the agent begins by itself, as once a task in the
 * background is done, goes with the rest.
 */
function followRewind(sessionId: string, events: readonly ChatViewEvent[]): void {
  const { views, rewinds } = useChatViews.getState()
  const rewind = rewinds[sessionId]
  const view = views[sessionId]!
  const { rows, turn } = view.content
  if (rewind === undefined || rows === null) return
  const last = lastMessageOf(view)
  if (resting.has(sessionId)) {
    // One that waited, which the agent read before it stopped.
    if (last !== rewind.last) setRewind(sessionId, { ...rewind, last })
  } else if (last !== rewind.last || !rows.some(({ id }) => id === rewind.id)) {
    setRewind(sessionId, null)
    toast.info(messages().chatView.rewindUndone)
  } else if (turn !== null && events.some((event) => event.type === 'rows' && !event.reset)) {
    rest(sessionId)
  }
}

/**
 * Stops the turn a session's agent is in; the messages it gives back unread
 * go back where they were written, below one that the user took the chat back
 * to before, which they came after.
 */
export async function stopChatTurn(sessionId: string): Promise<void> {
  changeView(sessionId, (view) => {
    const [ask] = view.content.asks
    return ask === undefined ? view : { ...view, answered: { ask: ask.id, answers: {} } }
  })
  const unread = await api.stopChatView(sessionId)
  if (unread === '') return
  const { drafts, rewinds } = useChatViews.getState()
  const draft = drafts[sessionId] ?? ''
  const rewind = rewinds[sessionId]
  const written = rewind === undefined ? draft : draftWithout(draft, rewind.text)
  const first = written === draft ? '' : rewind!.text
  const text = joined(joined(first, unread, '\n\n'), written, '\n\n')
  setChatDraft(sessionId, text)
  if (rewind?.draft === draft) setRewind(sessionId, { ...rewind, draft: text })
}

/** Answers what a session's agent asks, by its id. */
export function answerChat(sessionId: string, askId: number, answer: ChatViewAnswer): void {
  api.answerChatView(sessionId, askId, answer)
  const answers = (answer.allow ? answer.answers : undefined) ?? {}
  changeView(sessionId, (view) => ({ ...view, answered: { ask: askId, answers } }))
  chatField(sessionId)?.focus({ preventScroll: true })
}

/** Has the plan a session's agent asks about say this, as the user edited it. */
export function editPlan(sessionId: string, askId: number, plan: string): void {
  api.editChatViewPlan(sessionId, askId, plan)
  changeView(sessionId, (view) => {
    const asks = view.content.asks.map((ask) => (ask.id === askId ? { ...ask, edited: plan } : ask))
    return { ...view, content: { ...view.content, asks } }
  })
}

/** Whether earlier rows of a conversation can be shown than those it has. */
export function hasEarlier({ content, rows }: ChatView): boolean {
  return content.earlier && rows < MAX_CHAT_VIEW_ROWS
}

/** Shows more of a session's conversation, further back. */
export function showEarlier(sessionId: string): void {
  changeView(sessionId, (view) => ({
    ...view,
    rows: Math.min(MAX_CHAT_VIEW_ROWS, view.rows + CHAT_VIEW_ROWS),
  }))
  openChat(sessionId)
}

/** Forgets the chat of a session that is gone from the window. */
export function forgetChat(sessionId: string): void {
  watches.get(sessionId)?.stop()
  watches.delete(sessionId)
  leftInBox.delete(sessionId)
  const { views, shown, terminals, drafts, rewinds } = useChatViews.getState()
  if (views[sessionId] !== undefined) {
    const { [sessionId]: _gone, ...others } = views
    useChatViews.setState({ views: others })
  }
  if (rewinds[sessionId] !== undefined) setRewind(sessionId, null)
  setChatRecalled(sessionId, null)
  const places = [sessionId, planDraft(sessionId)]
  if ([...shown, ...terminals, ...Object.keys(drafts)].some((place) => places.includes(place))) {
    for (const place of places) setChatDraft(place, '')
    const others = (ids: readonly string[]) => ids.filter((id) => id !== sessionId)
    keep((kept) => ({ ...kept, shown: others(kept.shown), terminals: others(kept.terminals) }))
  }
}

/**
 * What takes the keyboard in a session's chat, while a pane shows it: where a
 * message is written, or what says that the agent waits in its terminal.
 */
export function chatField(sessionId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-chat-view="${sessionId}"] [data-chat-field]`)
}

/** The card of what a session's agent asks in its chat, but for a plan, while a pane shows it, which can have the keyboard too. */
export function chatAsk(sessionId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-chat-view="${sessionId}"] [data-chat-asks]`)
}
