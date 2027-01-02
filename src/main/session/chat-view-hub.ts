import {
  EMPTY_CHAT_VIEW,
  MAX_CHAT_VIEW_ROWS,
  ROWS_ALONE,
  withChatViewEvent,
  type ChatViewAnswer,
  type ChatViewChange,
  type ChatViewCommand,
  type ChatViewContent,
  type ChatViewEvent,
  type ChatViewRetraction,
  type ChatViewSendHow,
  type ChatViewSendResult,
  type ChatViewSteerResult,
  type ChatViewSubagent,
  type ChatViewTool,
  type ChatViewUsage,
} from '../../shared/chat-view'
import type { ChatViewState } from '../../shared/ipc'
import type { ChatPicture, SessionChats } from './session-chats'

/** The local Electron window as a viewer of the chat views. */
export const WINDOW = 'window'

/** The chat views of sessions as Hoot's window and the computers connected to it work with them. */
export interface SessionChatViews extends Omit<SessionChats, 'open' | 'close'> {
  /** A viewer shows a session's chat, or asks for more of it: from its last `rows` rows on. */
  open(viewer: string, sessionId: string, rows: number): void
  /** A viewer shows the session's chat no more. */
  close(viewer: string, sessionId: string): void
  /** A viewer shows none of the chat views any more. */
  viewerLeft(viewer: string): void
  /** Forgets the chat view of a session that is gone. */
  forget(sessionId: string): void
}

export interface ChatViewHubOptions {
  /** Tells the local Electron window. */
  tellLocal(sessionId: string, events: ChatViewEvent[]): void
  /** Tells one remote viewer. */
  tellViewer(viewer: string, sessionId: string, events: ChatViewEvent[]): void
  /** Tells every connected remote client. */
  broadcast(sessionId: string, events: ChatViewEvent[]): void
  /** Tells every connected remote client except `excluded`; defaults to `broadcast`. */
  broadcastExcept?(excluded: ReadonlySet<string>, sessionId: string, events: ChatViewEvent[]): void
}

interface Entry {
  tool: ChatViewTool | null
  content: ChatViewContent
  /** Each viewer's asked row count: `WINDOW`, or a remote viewer's id. */
  viewers: Map<string, number>
  /** The row count the underlying chats were asked for; 0 while closed. */
  openedRows: number
}

/** Whether an event carries lightweight metadata that every client needs. */
function isMetadata(event: ChatViewEvent): boolean {
  return (
    event.type === 'available' ||
    event.type === 'state' ||
    event.type === 'asks' ||
    event.type === 'settings' ||
    event.type === 'context'
  )
}

function clampRows(rows: number): number {
  const count = Number.isFinite(rows) ? Math.trunc(rows) : 1
  return Math.min(Math.max(1, count), MAX_CHAT_VIEW_ROWS)
}

function maxRows(viewers: ReadonlyMap<string, number>): number {
  let most = 1
  for (const rows of viewers.values()) if (rows > most) most = rows
  return most
}

/** What a viewer that joins an already open chat view is told at once. */
export function snapshotEvents(content: ChatViewContent, requestedRows: number): ChatViewEvent[] {
  const events: ChatViewEvent[] = []
  const allRows = content.rows ?? []
  const trimmed = allRows.length > requestedRows
  const rows = trimmed ? allRows.slice(-requestedRows) : [...allRows]
  events.push({ type: 'rows', rows, reset: true, earlier: content.earlier || trimmed })
  if (content.thought !== null) {
    events.push({
      type: 'thought',
      id: content.thought.id,
      from: 0,
      text: content.thought.text,
      ...(content.thought.began !== undefined && { began: content.thought.began }),
      ...(content.thought.ended !== undefined && { ended: content.thought.ended }),
    })
  }
  if (content.answer !== null) {
    events.push({ type: 'answer', id: content.answer.id, from: 0, text: content.answer.text })
  }
  if (content.calls.length > 0) events.push({ type: 'calls', uses: [...content.calls] })
  if (content.queued.length > 0) {
    events.push({
      type: 'queued',
      texts: [...content.queued],
      retractable: content.retractable,
    })
  }
  if (content.began.length > 0 || content.now.length > 0) {
    events.push({ type: 'notices', began: [...content.began], now: [...content.now] })
  }
  if (content.offered.length > 0) events.push({ type: 'offered', modes: [...content.offered] })
  if (content.written > 0) events.push({ type: 'written', tokens: content.written })
  return events
}

/**
 * The chat views of sessions, shared by every viewer: the local window and
 * the computers connected to Hoot. Each session's stream is kept once and
 * told to the viewers that show it; a viewer that joins later is given what
 * is already there, and the underlying chat is closed only when the last
 * viewer leaves.
 */
export class ChatViewHub implements SessionChatViews {
  private readonly entries = new Map<string, Entry>()

  constructor(
    private readonly underlying: SessionChats,
    private readonly options: ChatViewHubOptions,
  ) {}

  private entry(sessionId: string): Entry {
    let entry = this.entries.get(sessionId)
    if (entry === undefined) {
      entry = { tool: null, content: EMPTY_CHAT_VIEW, viewers: new Map(), openedRows: 0 }
      this.entries.set(sessionId, entry)
    }
    return entry
  }

  /** Takes in what the underlying chat views tell of a session and routes it to viewers. */
  take(sessionId: string, events: ChatViewEvent[]): void {
    if (events.length === 0) return
    const entry = this.entry(sessionId)
    let reopen = false
    for (const event of events) {
      if (event.type === 'available') {
        entry.tool = event.tool
        entry.content = EMPTY_CHAT_VIEW
        entry.openedRows = 0
        if (event.tool !== null && entry.viewers.size > 0) {
          entry.openedRows = maxRows(entry.viewers)
          reopen = true
        }
      } else {
        entry.content = withChatViewEvent(entry.content, event)
      }
    }
    const metadata = events.filter(isMetadata)
    const hasStream = metadata.length < events.length
    // The local window gets every metadata event, and stream events while it shows the chat.
    if (entry.viewers.has(WINDOW)) this.options.tellLocal(sessionId, events)
    else if (metadata.length > 0) this.options.tellLocal(sessionId, metadata)
    // Remote clients: metadata to everyone; stream batches go to subscribed viewers only.
    if (!hasStream) {
      if (metadata.length > 0) this.options.broadcast(sessionId, metadata)
    } else {
      const subscribed = new Set<string>()
      for (const viewer of entry.viewers.keys()) {
        if (viewer === WINDOW) continue
        subscribed.add(viewer)
        this.options.tellViewer(viewer, sessionId, events)
      }
      if (metadata.length > 0) {
        if (this.options.broadcastExcept) {
          this.options.broadcastExcept(subscribed, sessionId, metadata)
        } else this.options.broadcast(sessionId, metadata)
      }
    }
    if (reopen) this.underlying.open(sessionId, entry.openedRows)
  }

  open(viewer: string, sessionId: string, rows: number): void {
    const requested = clampRows(rows)
    const entry = this.entry(sessionId)
    entry.viewers.set(viewer, requested)
    const wanted = maxRows(entry.viewers)
    if (entry.openedRows === 0 || wanted > entry.openedRows) {
      entry.openedRows = wanted
      this.underlying.open(sessionId, wanted)
      return
    }
    if (entry.content.rows === null) return
    const events = snapshotEvents(entry.content, requested)
    if (events.length === 0) return
    if (viewer === WINDOW) this.options.tellLocal(sessionId, events)
    else this.options.tellViewer(viewer, sessionId, events)
  }

  close(viewer: string, sessionId: string): void {
    const entry = this.entries.get(sessionId)
    if (entry === undefined) return
    entry.viewers.delete(viewer)
    if (entry.viewers.size > 0) return
    entry.openedRows = 0
    entry.content = { ...entry.content, ...ROWS_ALONE, rows: null }
    this.underlying.close(sessionId)
  }

  viewerLeft(viewer: string): void {
    for (const [sessionId, entry] of this.entries) {
      if (entry.viewers.has(viewer)) this.close(viewer, sessionId)
    }
  }

  forget(sessionId: string): void {
    this.entries.delete(sessionId)
  }

  list(): Record<string, ChatViewState> {
    return this.underlying.list()
  }

  draft(sessionId: string): Promise<string | null> {
    return this.underlying.draft(sessionId)
  }

  setDraft(sessionId: string, text: string): Promise<boolean> {
    return this.underlying.setDraft(sessionId, text)
  }

  send(sessionId: string, text: string, how?: ChatViewSendHow): Promise<ChatViewSendResult> {
    return how === undefined || how === 'now'
      ? this.underlying.send(sessionId, text)
      : this.underlying.send(sessionId, text, how)
  }

  steer(sessionId: string, text: string): Promise<ChatViewSteerResult> {
    return this.underlying.steer(sessionId, text)
  }

  retract(sessionId: string, text: string): Promise<ChatViewRetraction> {
    return this.underlying.retract(sessionId, text)
  }

  stop(sessionId: string): Promise<string> {
    return this.underlying.stop(sessionId)
  }

  async rewind(sessionId: string, before: string): Promise<boolean> {
    return (await this.underlying.rewind?.(sessionId, before)) ?? false
  }

  answer(sessionId: string, askId: number, answer: ChatViewAnswer): void {
    this.underlying.answer(sessionId, askId, answer)
  }

  editPlan(sessionId: string, askId: number, plan: string): void {
    this.underlying.editPlan?.(sessionId, askId, plan)
  }

  commands(sessionId: string): Promise<ChatViewCommand[]> {
    return this.underlying.commands(sessionId)
  }

  picture(sessionId: string, call: string, index: number): Promise<ChatPicture | null> {
    return this.underlying.picture(sessionId, call, index)
  }

  async change(sessionId: string, change: ChatViewChange): Promise<boolean> {
    return (await this.underlying.change?.(sessionId, change)) ?? false
  }

  async usage(sessionId: string): Promise<ChatViewUsage | null> {
    return (await this.underlying.usage?.(sessionId)) ?? null
  }

  async compact(sessionId: string): Promise<boolean> {
    return (await this.underlying.compact?.(sessionId)) ?? false
  }

  async readSubagent(
    sessionId: string,
    request: { toolUseId: string; agentId?: string },
  ): Promise<ChatViewSubagent | null> {
    return (await this.underlying.readSubagent?.(sessionId, request)) ?? null
  }
}
