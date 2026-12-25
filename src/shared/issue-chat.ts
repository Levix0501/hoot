import type { IssuePriority } from './issues'

/**
 * The phone's chat, where needs come in: the user says what needs doing in
 * one of their projects, and the agent of Hoot's they picked to write
 * issues, of any harness, answers with an issue about that project, written
 * from what the user says and attaches alone, which what is said next
 * changes until the user confirms it. The agent runs in the main process of
 * the Hoot the phone is connected to; the phone keeps the conversation.
 */

/** What the chat's agent is doing right now. */
export type ChatActivity =
  | { kind: 'thinking' }
  | { kind: 'tool'; tool: string; target: string }
  | { kind: 'writing' }
  | { kind: 'retrying'; message: string }

/** An issue as the chat's agent writes it, and as it is shown it again. */
export interface ChatIssueText {
  title: string
  /** The project of this computer's it is about; `null` for none. */
  projectId: number | null
  priority: IssuePriority
  /** The branch its worktree is made on (see `Issue.branch`); `null` for none. */
  branch: string | null
  /** Markdown. */
  description: string
}

export type ChatMediaKind = 'image' | 'video' | 'file' | 'folder'

/** Something attached, as a turn tells the agent of it. */
export interface ChatTurnAttachment {
  name: string
  kind: ChatMediaKind
  path: string
  /** Attached to this very message, rather than to an earlier one. */
  fresh: boolean
}

/** One message to the chat's agent, with what it is about. */
export interface ChatTurn {
  /** The conversation it belongs to, which goes on in one conversation of the agent's. */
  conversation: string
  /**
   * The project the user picked above the chat's box, which the issue the
   * message asks for is about unless the message says otherwise; `null` for
   * none, and while an issue is being talked about, as it has its own.
   */
  picked: number | null
  /** The id of the agent of Hoot's that writes the issue. */
  agentId: string
  text: string
  /** The issue being talked about, as the user has it now; `null` for none. */
  draft: ChatIssueText | null
  attachments: ChatTurnAttachment[]
}

/** What the agent made of a turn: an issue, what it says instead, or nothing as it was stopped. */
export type ChatOutcome =
  | { kind: 'issue'; issue: ChatIssueText }
  | { kind: 'reply'; text: string }
  | { kind: 'stopped' }

/** A call's value, or what went wrong, in words the window shows. */
export type ChatResult<T> = { ok: true; value: T } | { ok: false; message: string }

/** The most a message to the chat's agent may hold. */
export const MAX_CHAT_TEXT_LENGTH = 100_000
