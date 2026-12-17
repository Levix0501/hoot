import type { IssuePriority } from './issues'

/**
 * The All work page's chat, where needs come in: the user says what needs
 * doing in one of their projects, and the agent of Hoot's they picked to
 * write issues, an OpenCode one, answers with an issue about that project,
 * written from what the user says and attaches alone, which what is said
 * next changes until the user confirms it. The agent runs in Hoot's main
 * process; the window keeps the conversation.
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
  /** Markdown. */
  description: string
}

export type ChatMediaKind = 'image' | 'video' | 'file' | 'folder'

/**
 * Something attached in the chat: the copy Hoot keeps of a picture, a video
 * or another file, or a folder, which stays where it is.
 */
export interface ChatMedia {
  id: string
  /** Where the copy is, or the folder itself; the agent is given it. */
  path: string
  name: string
  kind: ChatMediaKind
}

/**
 * What a pick of things to attach is of: files and folders together, which
 * one dialog picks on macOS only, or files, or folders.
 */
export type ChatMediaPick = 'any' | 'files' | 'folders'

/** What attaching came to: what was attached, and what could not be, with why. */
export interface ChatMediaAttached {
  attached: ChatMedia[]
  failed: { name: string; message: string }[]
}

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
  /** The conversation it belongs to, which goes on in one conversation of OpenCode's. */
  conversation: string
  /**
   * The project the user picked above the chat's box, which the issue the
   * message asks for is about unless the message says otherwise; `null` for
   * none, and while an issue is being talked about, as it has its own.
   */
  picked: number | null
  /** The id of the agent of Hoot's that writes the issue, an OpenCode one. */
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

/**
 * What the window tells of a file it attaches, for Hoot to keep a copy of
 * it, or of a folder, which is attached as it is.
 */
export interface ChatMediaSource {
  name: string
  /** Its media type, such as `image/png`; may be empty. */
  type: string
  /** The file's or the folder's path, for one dropped; empty for a pasted file. */
  path: string
  /** A pasted file's content, which has no path. */
  bytes: Uint8Array | null
}

/** The most a file attached in the chat may hold. */
export const MAX_CHAT_MEDIA_BYTES = 512 * 1024 * 1024

/** The most a message to the chat's agent may hold. */
export const MAX_CHAT_TEXT_LENGTH = 100_000

const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp']
const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm', '.m4v', '.ogv']

/** What a file attached in the chat shows as: by its media type, else by its extension. */
export function chatMediaKind(type: string, name: string): ChatMediaKind {
  if (type.startsWith('image/')) return 'image'
  if (type.startsWith('video/')) return 'video'
  const dot = name.lastIndexOf('.')
  const extension = dot === -1 ? '' : name.slice(dot).toLowerCase()
  if (IMAGE_EXTENSIONS.includes(extension)) return 'image'
  if (VIDEO_EXTENSIONS.includes(extension)) return 'video'
  return 'file'
}
