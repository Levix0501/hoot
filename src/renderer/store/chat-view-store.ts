import type { Terminal } from '@xterm/xterm'
import { create } from 'zustand'
import {
  CHAT_VIEW_ROWS,
  EMPTY_CHAT_VIEW,
  MAX_CHAT_VIEW_ROWS,
  unsaidNotices,
  withChatViewEvent,
  type ChatViewAnswer,
  type ChatViewContent,
  type ChatViewEvent,
  type ChatViewNotice,
  type ChatViewRow,
  type ChatViewTool,
} from '../../shared/chat-view'
import { isChatPicture, picturesOf, withPictures } from '../../shared/chat-view-pictures'
import { namesPastedPicture } from '../../shared/claude-conversation'
import { messages } from '../../shared/i18n/messages'
import type { ToolId } from '../../shared/tools'
import { api } from '../lib/api'
import { CHAT_READERS } from '../lib/chat-readers'
import { toast } from '../lib/toast'
import { droppedPathsText } from '../terminal/dropped-paths'
import { watchNotices, type NoticeWatch, type TerminalNotices } from '../terminal/terminal-notices'
import type { UiSession } from './app-store'

/** A message on its way from the chat into the conversation. */
export interface SendingMessage {
  id: number
  text: string
}

/** What an agent warned of in the conversation, which does not keep it. */
interface AddedRow {
  row: ChatViewRow
  /** The row it came after; `null` where it was the first. */
  after: string | null
}

/** What the window has of a session's chat (see `SessionChats` in the main process). */
export interface ChatView {
  /** The tool of the session, while it can be shown as a chat; `null` while it cannot. */
  tool: ChatViewTool | null
  content: ChatViewContent
  /** How many of the conversation's last rows it was asked for. */
  rows: number
  /** The messages sent that are not in the conversation yet, the first first. */
  sending: readonly SendingMessage[]
  /** What the agent warned of in the conversation, which it does not keep: the rows have it, also once they are told anew. */
  added: readonly AddedRow[]
  /** What it warned of since the user's last message, in its terminal alone, before the conversation came. */
  said: readonly ChatViewNotice[]
}

/** What is kept of the chats while Hoot is closed, as their sessions go on. */
interface KeptChats {
  /** The sessions the user shows as a chat, by their ids, the one picked last first. */
  shown: readonly string[]
  /** Those the user went back to the terminal of, likewise; the others of a tool that `showsFirst` are a chat. */
  terminals: readonly string[]
  /** What the user is writing in each. */
  drafts: Readonly<Record<string, string>>
}

export interface ChatViewsState extends KeptChats {
  views: Readonly<Record<string, ChatView | undefined>>
}

const KEPT_KEY = 'hoot.chat-view'
/** How many sessions are kept: those that ended while Hoot was closed are not told apart. */
const MAX_KEPT = 200

/** How long a message that was sent shows as such, where nothing of it comes into the conversation. */
const ARRIVAL_MS = 1_500

const NEW_VIEW: ChatView = {
  tool: null,
  content: EMPTY_CHAT_VIEW,
  rows: CHAT_VIEW_ROWS,
  sending: [],
  added: [],
  said: [],
}

/** The ids in what was kept of a list of them. */
function idsOf(kept: unknown): string[] {
  return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : []
}

/** What was kept, as far as it can be told. */
export function keptChats(kept: unknown): KeptChats {
  const { shown, terminals, drafts } = (
    typeof kept === 'object' && kept !== null ? kept : {}
  ) as Partial<Record<keyof KeptChats, unknown>>
  return {
    shown: idsOf(shown),
    terminals: idsOf(terminals),
    drafts: Object.fromEntries(
      Object.entries(typeof drafts === 'object' && drafts !== null ? drafts : {}).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    ),
  }
}

function readKept(): KeptChats {
  try {
    return keptChats(JSON.parse(localStorage.getItem(KEPT_KEY) ?? 'null'))
  } catch {
    return keptChats(null)
  }
}

export const useChatViews = create<ChatViewsState>()(() => ({ views: {}, ...readKept() }))

/** Whether a session can be shown as a chat now. */
export function hasChat({ views }: ChatViewsState, sessionId: string): boolean {
  return (views[sessionId]?.tool ?? null) !== null
}

/**
 * Whether a session shows as a chat, over its terminal: where it can, as long
 * as the user picked that, or, for a tool whose sessions are a chat first, did
 * not pick the terminal.
 */
export function showsChat(state: ChatViewsState, sessionId: string): boolean {
  const tool = state.views[sessionId]?.tool ?? null
  if (tool === null) return false
  return CHAT_READERS[tool].showsFirst
    ? !state.terminals.includes(sessionId)
    : state.shown.includes(sessionId)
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
  const { shown, terminals, drafts } = change(before)
  useChatViews.setState({ shown, terminals, drafts })
  try {
    const kept: KeptChats = {
      shown: shown.slice(0, MAX_KEPT),
      terminals: terminals.slice(0, MAX_KEPT),
      drafts,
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

/** The messages of the user's, sent from the chat or the terminal, that `event` is the first to tell of. */
function messagesTold({ tool, content }: ChatView, event: ChatViewEvent): string[] {
  const texts: string[] = []
  if (event.type === 'queued') texts.push(...event.texts)
  if (event.type === 'rows' && tool !== null) {
    const items = CHAT_READERS[tool].items(event.rows, false)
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

/** A chat whose conversation was told anew, with what its agent warned of there `before`, each where it came. */
function withAdded(view: ChatView, before: ChatView): ChatView {
  const { content, added } = view
  const rows = [...(content.rows ?? [])]
  const has = (id: string) => rows.some((row) => row.id === id)
  // What came before all else is not of another one that was gone to.
  const isSame = !content.earlier && (before.content.rows ?? []).some(({ id }) => has(id))
  for (const { row, after } of added) {
    const at = rows.findIndex(({ id }) => id === after)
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

/** What the window has of a chat once `event` is told. */
export function withEvent(view: ChatView, event: ChatViewEvent): ChatView {
  if (event.type === 'available') return { ...NEW_VIEW, tool: event.tool, rows: view.rows }
  const next: ChatView = {
    ...view,
    content: withChatViewEvent(view.content, event),
    sending: messagesTold(view, event).reduce(stillSending, view.sending),
  }
  if (event.type === 'warned') {
    const after = view.content.rows?.at(-1)?.id ?? null
    return { ...next, added: [...view.added, { row: event.row, after }] }
  }
  return event.type === 'rows' && event.reset ? withSaid(withAdded(next, view), view.said) : next
}

/** What the window has of a chat once its agent's terminal shows other things it warns of. */
export function withNotices(view: ChatView, { began, now, said }: TerminalNotices): ChatView {
  const next = withEvent(view, { type: 'notices', began, now })
  return said === null ? next : withSaid(next, said)
}

/** What follows the terminal of each session the window has. */
const watches = new Map<string, NoticeWatch>()

/** Takes in what the main process tells of a session's chat. */
function takeEvents(sessionId: string, events: readonly ChatViewEvent[]): void {
  changeView(sessionId, (view) => events.reduce(withEvent, view))
  for (const event of events) {
    if (event.type === 'available') watches.get(sessionId)?.follow(event.tool)
  }
  // One the user shows as a chat, whose agent only connects now.
  const state = useChatViews.getState()
  const connected = events.some((event) => event.type === 'available' && event.tool !== null)
  if (connected && showsChat(state, sessionId)) openChat(sessionId)
}

/** Has the chat of a session show what its agent warns of in its terminal alone. */
export function watchTerminal(sessionId: string, terminal: Terminal): void {
  const watch = watchNotices(terminal, (notices) => {
    changeView(sessionId, (view) => withNotices(view, notices))
  })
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
      for (const [sessionId, { tool, status, waitingFor, turn, asks }] of Object.entries(views)) {
        takeEvents(sessionId, [
          { type: 'available', tool },
          { type: 'state', status, waitingFor, turn },
          { type: 'asks', asks },
        ])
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

/** Sets what the user is writing in a session's chat. */
export function setChatDraft(sessionId: string, text: string): void {
  keep(({ drafts: { [sessionId]: _before, ...others }, ...kept }) => ({
    ...kept,
    drafts: text === '' ? others : { ...others, [sessionId]: text },
  }))
}

/**
 * Shows a session as a chat, over its terminal, or its terminal again. What
 * the user was writing goes along, from the one into the other: what is in
 * the agent's input box is nowhere else, so that a message Hoot sends there
 * meanwhile does not take it along, but for a text with a picture pasted
 * there, which goes with it. A box that takes no text, as while the agent
 * asks something in its terminal, leaves it in the chat.
 */
export function showChat(sessionId: string, chat: boolean): void {
  if (chat === showsChat(useChatViews.getState(), sessionId)) return
  const picked = (ids: readonly string[], isPicked: boolean) => {
    const others = ids.filter((id) => id !== sessionId)
    return isPicked ? [sessionId, ...others] : others
  }
  keep(({ shown, terminals, drafts }) => ({
    shown: picked(shown, chat),
    terminals: picked(terminals, !chat),
    drafts,
  }))
  if (chat) openChat(sessionId)
  else {
    api.closeChatView(sessionId)
    changeView(sessionId, (view) => ({
      ...view,
      content: { ...view.content, rows: null, answer: null, queued: [] },
      sending: [],
    }))
  }
  withBox(sessionId, async () => {
    // Not once the user has gone back.
    const state = useChatViews.getState()
    if (showsChat(state, sessionId) !== chat) return
    const draft = state.drafts[sessionId] ?? ''
    if (!chat) {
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
    const path = api.pathForFile(file)
    if (path !== '') {
      paths.push(path)
      continue
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      paths.push(await api.addChatViewPicture(sessionId, file.type, bytes))
    } catch (error) {
      console.error('Could not save a pasted picture:', error)
      toast.error(messages().issues.couldNotAddPicture)
    }
  }
  chatField(sessionId)?.focus()
  const others = paths.filter((path) => !isChatPicture(path))
  const text = droppedPathsText(others, api.droppedPathQuoting)
  // As typed there, so that it can be undone.
  if (text !== '') document.execCommand('insertText', false, text)
  const draft = useChatViews.getState().drafts[sessionId] ?? ''
  setChatDraft(sessionId, joined(draft, withPictures('', paths.filter(isChatPicture))))
}

let lastMessage = 0

/**
 * Sends what the user wrote in a session's chat, which shows in the
 * conversation at once. One the agent does not take goes back where it was
 * written, which a toast says.
 */
export function sendChatMessage(sessionId: string): void {
  const text = (useChatViews.getState().drafts[sessionId] ?? '').trimEnd()
  if (text === '') return
  const id = (lastMessage += 1)
  setChatDraft(sessionId, '')
  changeView(sessionId, (view) => ({ ...view, sending: [...view.sending, { id, text }] }))
  const arrived = () =>
    changeView(sessionId, (view) => ({
      ...view,
      sending: view.sending.filter((message) => message.id !== id),
    }))
  withBox(sessionId, async () => {
    const result = await api.sendChatViewMessage(sessionId, text).catch(() => 'refused' as const)
    if (result === 'sent') {
      setTimeout(arrived, ARRIVAL_MS)
      return
    }
    arrived()
    setChatDraft(sessionId, joined(text, useChatViews.getState().drafts[sessionId] ?? '', '\n'))
    const { couldNotSend, showTerminal } = messages().chatView
    toast.error(couldNotSend, {
      action: { label: showTerminal, onClick: () => showChat(sessionId, false) },
    })
  })
}

/** Stops the turn a session's agent is in; the messages it gives back unread go back where they were written. */
export async function stopChatTurn(sessionId: string): Promise<void> {
  const unread = await api.stopChatView(sessionId)
  if (unread === '') return
  const draft = useChatViews.getState().drafts[sessionId] ?? ''
  setChatDraft(sessionId, joined(unread, draft, '\n\n'))
}

/** Answers what a session's agent asks, by its id. */
export function answerChat(sessionId: string, askId: number, answer: ChatViewAnswer): void {
  api.answerChatView(sessionId, askId, answer)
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
  const { views, shown, terminals, drafts } = useChatViews.getState()
  if (views[sessionId] !== undefined) {
    const { [sessionId]: _gone, ...others } = views
    useChatViews.setState({ views: others })
  }
  if ([...shown, ...terminals, ...Object.keys(drafts)].includes(sessionId)) {
    setChatDraft(sessionId, '')
    const others = (ids: readonly string[]) => ids.filter((id) => id !== sessionId)
    keep((kept) => ({ ...kept, shown: others(kept.shown), terminals: others(kept.terminals) }))
  }
}

/**
 * What takes the keyboard in a session's chat, while a pane shows it: where a
 * message is written, or what the agent asks.
 */
export function chatField(sessionId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-chat-view="${sessionId}"] [data-chat-field]`)
}
