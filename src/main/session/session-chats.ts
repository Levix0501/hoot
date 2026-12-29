import type {
  ChatViewAnswer,
  ChatViewCommand,
  ChatViewEvent,
  ChatViewSendResult,
} from '../../shared/chat-view'
import type { ChatViewState } from '../../shared/ipc'

/** A picture a tool gave back. */
export interface ChatPicture {
  type: string
  bytes: Uint8Array<ArrayBuffer>
}

/** The picture in a `data:` address; `null` for any other address. */
export function pictureIn(uri: string): ChatPicture | null {
  const [start, type] = /^data:(image\/[^;,]+)(?:;[^,]*)?;base64,/i.exec(uri) ?? []
  if (start === undefined || type === undefined) return null
  return { type, bytes: Buffer.from(uri.slice(start.length), 'base64') }
}

/** Answers the window as it asks for a picture a tool gave back, at an address `toolPictureUrl` made. */
export function pictureResponse(picture: ChatPicture | null): Response {
  return picture?.type.startsWith('image/')
    ? new Response(picture.bytes, { headers: { 'Content-Type': picture.type } })
    : new Response(null, { status: 404 })
}

/** The chat views of sessions, as the window works with them. */
export interface SessionChats {
  /** The sessions that can be shown as a chat now, with what each does. */
  list(): Record<string, ChatViewState>
  /** The window shows a session's chat, or asks for more of it: from its last `rows` rows on. */
  open(sessionId: string, rows: number): void
  /** The window shows the session's chat no more. */
  close(sessionId: string): void
  /** The text in a session's input box; `null` where it cannot be read. */
  draft(sessionId: string): Promise<string | null>
  /** Puts a text in a session's input box in place of what it has, and tells whether it took it. */
  setDraft(sessionId: string, text: string): Promise<boolean>
  /** Sends a message, as one written in the session's terminal. */
  send(sessionId: string, text: string): Promise<ChatViewSendResult>
  /**
   * Stops the turn that runs, as Escape does in the terminal, and gives the
   * messages the agent had yet to read where it gives them back, as Pi does;
   * an empty text for none.
   */
  stop(sessionId: string): Promise<string>
  /** Gives the agent the user's answer to what it asked. */
  answer(sessionId: string, askId: number, answer: ChatViewAnswer): void
  /** The commands a session takes as messages that start with a slash. */
  commands(sessionId: string): Promise<ChatViewCommand[]>
  /** The picture at `index` of those a call of a tool gave back, as the agent has it; `null` where that cannot be had. */
  picture(sessionId: string, call: string, index: number): Promise<ChatPicture | null>
}

/** The chat views of all sessions: those that one of `others` has, and the rest, which plugins have. */
export function allChats(
  plugins: SessionChats,
  others: readonly (SessionChats & { has(sessionId: string): boolean })[],
): SessionChats {
  const of = (sessionId: string) => others.find((chats) => chats.has(sessionId)) ?? plugins
  return {
    list: () => Object.assign({}, ...[plugins, ...others].map((chats) => chats.list())),
    open: (sessionId, rows) => of(sessionId).open(sessionId, rows),
    close: (sessionId) => of(sessionId).close(sessionId),
    draft: (sessionId) => of(sessionId).draft(sessionId),
    setDraft: (sessionId, text) => of(sessionId).setDraft(sessionId, text),
    send: (sessionId, text) => of(sessionId).send(sessionId, text),
    stop: (sessionId) => of(sessionId).stop(sessionId),
    answer: (sessionId, askId, answer) => of(sessionId).answer(sessionId, askId, answer),
    commands: (sessionId) => of(sessionId).commands(sessionId),
    picture: (sessionId, call, index) => of(sessionId).picture(sessionId, call, index),
  }
}

/** The command a message is, with what it is to do; not a path, which goes on with another slash. */
export function commandOf(message: string): { name: string; rest: string } | null {
  const [, name, rest = ''] = /^\/([a-z][\w:.-]*)(?:\s+([\s\S]*))?$/i.exec(message) ?? []
  return name === undefined ? null : { name, rest }
}

/** How many of its first characters two texts have in common. */
function commonStart(one: string, other: string): number {
  if (other.startsWith(one)) return one.length
  const most = Math.min(one.length, other.length)
  let at = 0
  while (at < most && one[at] === other[at]) at += 1
  return at
}

/** What the window was told last of what comes after the rows of a conversation. */
export interface ToldAfterRows {
  answer: { id: number; text: string } | null
  queued: readonly string[]
}

/**
 * What the window has yet to be told of the answer being written, which is
 * empty for none, and of the messages that wait to be read, once it was told
 * `told`, which is brought up to date.
 */
export function eventsAfterRows(
  told: ToldAfterRows,
  answer: string,
  queued: readonly string[],
  nextId: () => number,
): ChatViewEvent[] {
  const events: ChatViewEvent[] = []
  if (answer === '') {
    if (told.answer !== null) events.push({ type: 'answer', id: null, from: 0, text: '' })
    told.answer = null
  } else if (answer !== told.answer?.text) {
    const from = told.answer === null ? 0 : commonStart(told.answer.text, answer)
    told.answer = { id: told.answer?.id ?? nextId(), text: answer }
    events.push({ type: 'answer', id: told.answer.id, from, text: answer.slice(from) })
  }
  if (queued.length !== told.queued.length || queued.some((each, at) => each !== told.queued[at])) {
    told.queued = [...queued]
    events.push({ type: 'queued', texts: [...queued] })
  }
  return events
}
