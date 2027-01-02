import { setTimeout as sleep } from 'node:timers/promises'
import type {
  ChatViewAnswer,
  ChatViewChange,
  ChatViewCommand,
  ChatViewRetraction,
  ChatViewSendHow,
  ChatViewSendResult,
  ChatViewSteerResult,
  ChatViewSubagent,
  ChatViewUsage,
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
  /** Sends a message, as one written in the session's terminal. `how` omitted is `now`. */
  send(sessionId: string, text: string, how?: ChatViewSendHow): Promise<ChatViewSendResult>
  /** Takes a queued message and puts it into the turn that is running. */
  steer(sessionId: string, text: string): Promise<ChatViewSteerResult>
  /** Takes back a message that waits for the agent to read it, by what it says: the last of those that say the same. */
  retract(sessionId: string, text: string): Promise<ChatViewRetraction>
  /**
   * Stops the turn that runs, as Escape does in the terminal, and gives the
   * messages the agent had yet to read where it gives them back, as Pi does;
   * an empty text for none.
   */
  stop(sessionId: string): Promise<string>
  /**
   * Takes the conversation back to before a message of the user's, by the id
   * of its row, where that says it can (see `ChatViewRow.rewinds`), once what
   * the agent does is stopped. The files stay as they are. Tells whether it
   * did; where not, the conversation is as it was.
   */
  rewind?(sessionId: string, before: string): Promise<boolean>
  /** Gives the agent the user's answer to what it asked. */
  answer(sessionId: string, askId: number, answer: ChatViewAnswer): void
  /** Has the plan the agent asks about say this, where the user can edit it. */
  editPlan?(sessionId: string, askId: number, plan: string): void
  /** The commands a session takes as messages that start with a slash. */
  commands(sessionId: string): Promise<ChatViewCommand[]>
  /** The picture at `index` of those a call of a tool gave back, as the agent has it; `null` where that cannot be had. */
  picture(sessionId: string, call: string, index: number): Promise<ChatPicture | null>
  /**
   * Has the agent go on with another model, effort or mode from its next
   * step on, as far as its tool takes that from here (see
   * `ChatViewContent.settings`), and tells whether it does. A change asked
   * for while it works can wait for the end of its turn.
   */
  change?(sessionId: string, change: ChatViewChange): Promise<boolean>
  /** What the agent used so far, as far as its tool tells; `null` where it tells nothing of that. */
  usage?(sessionId: string): Promise<ChatViewUsage | null>
  /** Has the agent write the conversation down in short, to go on from, and tells whether it began that. */
  compact?(sessionId: string): Promise<boolean>
  /** Reads a subagent's own conversation where the session's agent records one; `null` when unavailable. */
  readSubagent?(
    sessionId: string,
    request: { toolUseId: string; agentId?: string },
  ): Promise<ChatViewSubagent | null>
}

/** What came of taking back a message that the agent has read by then, or does not give back. */
export const NOT_BACK: ChatViewRetraction = { isBack: false, rest: '' }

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
    send: (sessionId, text, how) =>
      how === undefined || how === 'now'
        ? of(sessionId).send(sessionId, text)
        : of(sessionId).send(sessionId, text, how),
    steer: (sessionId, text) => of(sessionId).steer(sessionId, text),
    retract: (sessionId, text) => of(sessionId).retract(sessionId, text),
    stop: (sessionId) => of(sessionId).stop(sessionId),
    rewind: async (sessionId, before) => (await of(sessionId).rewind?.(sessionId, before)) ?? false,
    answer: (sessionId, askId, answer) => of(sessionId).answer(sessionId, askId, answer),
    editPlan: (sessionId, askId, plan) => of(sessionId).editPlan?.(sessionId, askId, plan),
    commands: (sessionId) => of(sessionId).commands(sessionId),
    picture: (sessionId, call, index) => of(sessionId).picture(sessionId, call, index),
    change: async (sessionId, change) => (await of(sessionId).change?.(sessionId, change)) ?? false,
    usage: async (sessionId) => (await of(sessionId).usage?.(sessionId)) ?? null,
    compact: async (sessionId) => (await of(sessionId).compact?.(sessionId)) ?? false,
    readSubagent: async (sessionId, request) =>
      (await of(sessionId).readSubagent?.(sessionId, request)) ?? null,
  }
}

/** How long something that is about to be over takes at most, and how often to look whether it is. */
const OVER = { mostMs: 2_000, checkMs: 30 }

/**
 * Waits for something that is about to be over, for as long as it `holds`.
 * One is the turn in which the user said no to what the agent asked: a
 * message that comes before that ends with it, so that the agent never reads
 * it.
 */
export async function waitWhile(holds: () => boolean): Promise<void> {
  for (let waited = 0; holds() && waited < OVER.mostMs; waited += OVER.checkMs) {
    await sleep(OVER.checkMs)
  }
}

/** The command a message is, with what it is to do; not a path, which goes on with another slash. */
export function commandOf(message: string): { name: string; rest: string } | null {
  const [, name, rest = ''] = /^\/([a-z][\w:.-]*)(?:\s+([\s\S]*))?$/i.exec(message) ?? []
  return name === undefined ? null : { name, rest }
}
