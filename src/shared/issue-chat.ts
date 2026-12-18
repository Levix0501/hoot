import type { IssuePriority } from './issues'

/**
 * The All work page's chat, where needs come in: the user says what needs
 * doing in one of their projects, and the agent of Hoot's they picked to
 * write issues, an OpenCode or Claude Code one, answers with an issue about
 * that project, written from what the user says and attaches alone, which
 * what is said next changes until the user confirms it. The agent runs in
 * Hoot's main process; the window keeps the conversation.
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
  /** The conversation it belongs to, which goes on in one conversation of the agent's. */
  conversation: string
  /**
   * The project the user picked above the chat's box, which the issue the
   * message asks for is about unless the message says otherwise; `null` for
   * none, and while an issue is being talked about, as it has its own.
   */
  picked: number | null
  /** The id of the agent of Hoot's that writes the issue, an OpenCode or Claude Code one. */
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
 * What the window tells of a file or a folder it attaches: one with a path
 * is attached as it is, and a pasted file, which has none, is kept by Hoot.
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

/** The kind of file the icon of a file attached in the chat tells, by its name. */
export type ChatFileKind =
  | 'pdf'
  | 'spreadsheet'
  | 'presentation'
  | 'document'
  | 'model'
  | 'web'
  | 'code'
  | 'archive'
  | 'audio'
  | 'video'
  | 'image'
  | 'other'

/** A set of the names in `list`, which are apart by spaces. */
const names = (list: string): ReadonlySet<string> => new Set(list.split(' '))

const CODE_NAMES = names(
  'bash bazel build bzl c cc cpp cs css cxx dockerfile fish gradle go h hh hpp ini ipynb java js ' +
    'jsonc json jsx kt less lua m makefile mjs mk mm ninja php pl ps1 py rb rs scss sass sh sql ' +
    'swift toml ts tsx vue xml yaml yml zsh',
)
const TEXT_NAMES = names('dotenv env gitignore lock markdown md mdown mdx mkd rtf txt')

/** The kinds of files by the extensions of their names: a file is of the first that has its extension. */
const FILE_KINDS: [ChatFileKind, ReadonlySet<string>][] = [
  ['pdf', names('pdf')],
  ['spreadsheet', names('csv tsv xls xlsm xlsx numbers')],
  ['presentation', names('ppt pptx key')],
  ['document', names('doc docx pages')],
  ['model', names('3ds blend dae fbx glb gltf obj ply stl usdz')],
  ['web', names('html htm')],
  ['code', CODE_NAMES],
  ['document', TEXT_NAMES],
  ['archive', names('zip gz tgz tar bz2 xz 7z rar')],
  ['audio', names('aac aif aiff flac m4a mp3 oga ogg opus wav weba wma')],
  ['video', names('3gp avi m4v mkv mov mp4 mpeg mpg ogv webm wmv')],
  ['image', names('avif bmp gif heic heif jfif jpeg jpg png svg tif tiff webp')],
]

/**
 * The extension of a file's name, in lower case, as its kind goes by: all
 * of a name that starts with its only dot, such as `.env`, and the whole of
 * a name without one that is itself a kind's, such as `Makefile`.
 */
function kindExtension(name: string): string | null {
  const dot = name.lastIndexOf('.')
  if (dot === -1) {
    const whole = name.toLowerCase()
    return CODE_NAMES.has(whole) || TEXT_NAMES.has(whole) ? whole : null
  }
  return dot === name.length - 1 ? null : name.slice(dot + 1).toLowerCase()
}

/** What a file attached in the chat is, by the extension of its name. */
export function chatFileKind(name: string): ChatFileKind {
  const extension = kindExtension(name)
  if (extension === null) return 'other'
  return FILE_KINDS.find(([, extensions]) => extensions.has(extension))?.[0] ?? 'other'
}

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
