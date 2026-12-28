import type { ChatViewAnswer, ChatViewCommand, ChatViewSendResult } from '../../shared/chat-view'
import type { ChatViewState } from '../../shared/ipc'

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
  /** Stops the turn that runs, as Escape does in the terminal. */
  stop(sessionId: string): Promise<void>
  /** Gives the agent the user's answer to what it asked. */
  answer(sessionId: string, askId: number, answer: ChatViewAnswer): void
  /** The commands a session takes as messages that start with a slash. */
  commands(sessionId: string): Promise<ChatViewCommand[]>
}

/** The chat views of all sessions: those `codex` has, and the others, which are Claude Code's. */
export function allChats(
  claude: SessionChats,
  codex: SessionChats & { has(sessionId: string): boolean },
): SessionChats {
  const of = (sessionId: string) => (codex.has(sessionId) ? codex : claude)
  return {
    list: () => ({ ...claude.list(), ...codex.list() }),
    open: (sessionId, rows) => of(sessionId).open(sessionId, rows),
    close: (sessionId) => of(sessionId).close(sessionId),
    draft: (sessionId) => of(sessionId).draft(sessionId),
    setDraft: (sessionId, text) => of(sessionId).setDraft(sessionId, text),
    send: (sessionId, text) => of(sessionId).send(sessionId, text),
    stop: (sessionId) => of(sessionId).stop(sessionId),
    answer: (sessionId, askId, answer) => of(sessionId).answer(sessionId, askId, answer),
    commands: (sessionId) => of(sessionId).commands(sessionId),
  }
}
