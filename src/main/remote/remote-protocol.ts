import path from 'node:path'
import { z } from 'zod'
import type {
  ChatViewAnswer,
  ChatViewChange,
  ChatViewCommand,
  ChatViewEvent,
  ChatViewRetraction,
  ChatViewSendHow,
  ChatViewSendResult,
  ChatViewSteerResult,
} from '../../shared/chat-view'
import type { ArchivedSessionInfo, NewSessionOptions, SavedSessionInfo } from '../../shared/chats'
import {
  isEntryPath,
  isFolderPath,
  MAX_OPENED_FILE_BYTES,
  type AddFileResult,
  type AddressChanges,
  type CreateEntryResult,
  type EntryMove,
  type FileVersion,
  type FolderListing,
  type FoundFile,
  type ListFolderResult,
  type MoveEntriesResult,
  type ReadFileResult,
  type RenameEntryResult,
  type TrashEntriesResult,
  type WriteFileResult,
} from '../../shared/files'
import { REPORTED_EVENTS, type HookEventReport } from '../../shared/hoot-cli'
import type {
  ArchiveChatResult,
  ChatViewState,
  CreateSavedSessionResult,
  DeleteChatResult,
  StartSessionRequest,
  StartSessionResult,
  UnarchiveChatResult,
} from '../../shared/ipc'
import type { ChatActivity, ChatOutcome, ChatResult, ChatTurn } from '../../shared/issue-chat'
import { issueMediaNameOf, type AddIssueMediaResult } from '../../shared/issue-media'
import type { Issue, IssueChanges, IssueResult, NewIssue } from '../../shared/issues'
import type { KeptProgramStatus } from '../../shared/program-status'
import type { ProjectFolderInfo } from '../../shared/project-folders'
import { PROVIDER_MARKS } from '../../shared/providers'
import type { SessionSnapshot } from '../../shared/pty-protocol'
import { REMOTE_ID_SCALE, type RemoteAgent, type RemoteProject } from '../../shared/remote'
import {
  RUN_OUTCOMES,
  SCHEDULED_TASK_PROMPT_MAX_LENGTH,
  SCHEDULED_TASK_TARGETS,
  type DeleteScheduledTaskResult,
  type RunScheduledTaskResult,
  type ScheduledRun,
  type ScheduledTask,
  type ScheduledTaskChanges,
  type ScheduledTaskDraft,
  type ScheduledTaskResult,
} from '../../shared/scheduled-tasks'
import type { SessionExit, SessionInfo } from '../../shared/session'
import { CODING_TOOL_IDS, TOOL_IDS } from '../../shared/tools'
import type {
  CreateWorktreeRequest,
  CreateWorktreeResult,
  DeleteWorktreeResult,
  MergeWorktreeResult,
  NewWorktreeOptionsResult,
  RemoveWorktreeResult,
  SendIssueToAgentResult,
  WorktreeInfo,
  WorktreeLossesResult,
} from '../../shared/worktrees'
import type { QueuedIssue, QueueResult } from '../../shared/work-queue'
import { issueDescription, issuePriority, issueStatus, issueTitle } from '../issues/issue-schemas'
import { projectIcon } from '../projects/project-icon'
import { cleanName } from './pairing'

/**
 * What two Hoots say over a connection of the session protocol: the client
 * says hello, the host welcomes it if they paired, or refuses it, and from
 * then on both call each other's functions through birpc, one JSON line a
 * message.
 */

/**
 * The ALPN protocol of a connection over which a paired computer works with
 * this one. It stays the same from version to version, which hello and
 * welcome carry, so that a Hoot can tell another that their versions cannot
 * work together.
 */
export const SESSION_PROTOCOL = 'hoot'

/**
 * The longest line of a session connection: of a snapshot of a session's
 * terminal, with its scrollback, at most.
 */
export const MAX_SESSION_LINE = 64 * 1024 * 1024

/** The longest line before the two ends greeted each other: before either knows the other. */
export const MAX_GREETING_LINE = 4_096

/** How long a connection waits for the other end's hello or welcome. */
export const GREETING_TIMEOUT_MS = 15_000

/** How long a remote call waits for its answer. */
export const CALL_TIMEOUT_MS = 30_000

/** How often a client checks that the host is still there. */
export const PING_INTERVAL_MS = 15_000

/** How long a connection may be silent before it is taken for dead. */
export const IDLE_TIMEOUT_MS = 45_000

/** A session as the host tells of it: a Hoot that still has chats takes none without `chatId`. */
export interface SentSession extends SessionInfo {
  chatId: null
}

export function sentSession(session: SessionInfo): SentSession {
  return { ...session, chatId: null }
}

/**
 * What the host shows a paired computer of itself, besides the projects and
 * the issues: the sessions of its projects, the projects' saved sessions,
 * those archived, the projects' worktrees and own folders, and the agents a
 * session there can start with. Paths are the host's.
 */
export interface HostState {
  sessions: SentSession[]
  savedSessions: SavedSessionInfo[]
  /** Always none: a Hoot that still has chats reads no state without them. */
  chats: never[]
  archived: ArchivedSessionInfo[]
  /** By the root of each project. */
  worktrees: Record<string, WorktreeInfo[]>
  /** By the root of each project. */
  projectFolders: Record<string, ProjectFolderInfo>
  agents: RemoteAgent[] | null
}

/** Whether an issue was deleted, or why not. */
export type DeleteIssueResult = { ok: true } | { ok: false; message: string }

/**
 * The largest file the file panel adds to a folder of the host's, as a
 * picture pasted into a document: as base64, it fits in a line.
 */
export const MAX_REMOTE_ADDED_FILE_BYTES = 32 * 1024 * 1024

/** What reading a file gives over the connection: a picture's bytes in base64. */
export type HostReadFileResult =
  | Exclude<ReadFileResult, { kind: 'image' }>
  | { kind: 'image'; base64: string; version: FileVersion }

/**
 * What a paired computer may do on the host. What it sends is checked as
 * what the host's own window sends.
 */
export interface HostFunctions {
  ping(): true
  getSessionSnapshot(id: string): Promise<SessionSnapshot | null>
  /** A session of a project, maybe of a saved session; not of an issue. */
  startSession(
    request: StartSessionRequest,
  ): Promise<{ ok: true; session: SentSession } | Extract<StartSessionResult, { ok: false }>>
  closeSession(id: string): Promise<void>
  writeSession(id: string, data: string, binary: boolean): void
  /**
   * The size the client's window has room for while it shows the session:
   * the session's terminal takes the smallest of those of the windows
   * showing it (see `ClientFunctions.sessionResized`).
   */
  resizeSession(id: string, cols: number, rows: number): void
  /** The client's window no longer shows the session. */
  leaveSession(id: string): void
  /** The client's window shows none of the host's sessions, as after it reloaded. */
  leaveSessions(): void
  renameSession(id: string, name: string | null): void
  createSavedSession(
    root: string,
    worktreePath: string | null,
    agentId: string,
    options?: NewSessionOptions,
  ): Promise<CreateSavedSessionResult>
  renameSavedSession(id: string, name: string): void
  setSavedSessionTitle(id: string, title: string): void
  deleteSavedSession(id: string): Promise<DeleteChatResult>
  /** Archives a saved session, as its archive button does there: listed before the answer comes. */
  archiveSession(id: string): Promise<ArchiveChatResult>
  unarchiveSession(id: string): Promise<UnarchiveChatResult>
  /*
   * The file panel's, in a folder of the host's projects: a project's own
   * folder, or one of its worktrees, by the host's paths. Entries are named
   * as the panel names them (see `src/shared/files.ts`).
   */
  listFolder(
    root: string,
    worktreePath: string | null,
    directory: string,
  ): Promise<ListFolderResult>
  /** The files of the folder that Git does not ignore, and those changed last. */
  listFiles(root: string, worktreePath: string | null): Promise<FolderListing>
  /** The file of the folder that a path typed or pasted leads to. */
  findFile(root: string, worktreePath: string | null, text: string): Promise<FoundFile | null>
  readFile(root: string, worktreePath: string | null, file: string): Promise<HostReadFileResult>
  writeFile(
    root: string,
    worktreePath: string | null,
    file: string,
    content: string,
    expected: FileVersion,
    bom: boolean,
  ): Promise<WriteFileResult>
  /** A picture pasted into `document`, in base64, kept next to it (see `addFileNextTo`). */
  addFile(
    root: string,
    worktreePath: string | null,
    document: string,
    name: string,
    base64: string,
  ): Promise<AddFileResult>
  /**
   * Follows these entries of the folder for the client's window, in place
   * of what it followed before; nothing for a `root` of `null`.
   */
  watchFiles(root: string | null, worktreePath: string | null, entries: string[]): void
  /** Where an entry is on the host: the path Copy Path gives. */
  entryLocation(root: string, worktreePath: string | null, entry: string): Promise<string | null>
  createEntry(root: string, worktreePath: string | null, entry: string): Promise<CreateEntryResult>
  renameEntry(
    root: string,
    worktreePath: string | null,
    from: string,
    to: string,
  ): Promise<RenameEntryResult>
  /** Moves entries within the folder, with the links and pictures that lead to them and from them. */
  moveEntries(
    root: string,
    worktreePath: string | null,
    moves: readonly EntryMove[],
    earlier: readonly AddressChanges[],
  ): Promise<MoveEntriesResult>
  /** Moves entries to the host's Trash. */
  trashEntries(
    root: string,
    worktreePath: string | null,
    entries: string[],
  ): Promise<TrashEntriesResult>
  /*
   * What the host's own window does with its projects' worktrees, by the
   * host's paths: the New Worktree dialog's options and its Create, Remove
   * for a missing worktree, Merge, and Delete. A new worktree, and each saved
   * session, is listed before the answer comes.
   */
  /** For a new worktree made from the worktree at `from`, or from none for `null`. */
  newWorktreeOptions(root: string, from: string | null): Promise<NewWorktreeOptionsResult>
  worktreeSubmodules(
    root: string,
    participants: Array<{ relativePath: string; base: string }>,
  ): Promise<string[]>
  createWorktree(request: CreateWorktreeRequest): Promise<CreateWorktreeResult>
  removeWorktree(root: string, worktreePath: string): Promise<RemoveWorktreeResult>
  mergeWorktree(
    root: string,
    worktreePath: string,
    agentId: string | null,
  ): Promise<MergeWorktreeResult>
  worktreeLosses(root: string, worktreePath: string): Promise<WorktreeLossesResult>
  deleteWorktree(
    root: string,
    worktreePath: string,
    discard: boolean,
  ): Promise<DeleteWorktreeResult>
  /**
   * The client's window got the focus: the host reads its projects'
   * worktrees and folders again, as when its own window gets it, so that
   * what changed there outside Hoot, such as a worktree's folder deleted,
   * shows.
   */
  windowFocused(): void
  /** Active chat views on this computer, with each session's current state. */
  listChatViews(): Promise<Record<string, ChatViewState>>
  /** Subscribes this viewer to a session's chat view from its last `rows` rows on. */
  openChatView(sessionId: string, rows: number): void
  /** Unsubscribes this viewer from a session's chat view. */
  closeChatView(sessionId: string): void
  sendChatViewMessage(
    sessionId: string,
    text: string,
    how?: ChatViewSendHow,
  ): Promise<ChatViewSendResult>
  steerChatViewMessage(sessionId: string, text: string): Promise<ChatViewSteerResult>
  retractChatViewMessage(sessionId: string, text: string): Promise<ChatViewRetraction>
  stopChatView(sessionId: string): Promise<string>
  answerChatView(sessionId: string, askId: number, answer: ChatViewAnswer): void
  listChatViewCommands(sessionId: string): Promise<ChatViewCommand[]>
  changeChatViewSettings(sessionId: string, change: ChatViewChange): Promise<boolean>
  compactChatView(sessionId: string): Promise<boolean>
  /*
   * What the host's own window does with its issues, by the host's ids.
   * What it changes is told before the answer comes (see
   * `ClientFunctions.issuesChanged`).
   */
  createIssue(issue: NewIssue): Promise<IssueResult>
  updateIssue(id: number, changes: IssueChanges): Promise<IssueResult>
  deleteIssue(id: number): Promise<DeleteIssueResult>
  /**
   * Sends an issue of a project to an agent: in a new worktree on the
   * issue's branch, a saved session sent the issue first, both listed before
   * the answer comes.
   */
  sendIssueToAgent(root: string, issueId: number, agentId: string): Promise<SendIssueToAgentResult>
  /*
   * What the host's own window does with the Tasks page's queue, by the
   * host's ids. What it changes is told before the answer comes (see
   * `ClientFunctions.queueChanged`).
   */
  enqueueIssue(issueId: number, agentId: string): Promise<QueueResult>
  dequeueIssue(issueId: number): Promise<QueueResult>
  setQueuedAgent(issueId: number, agentId: string): Promise<QueueResult>
  /**
   * Says a turn of a conversation with the agent that writes issues there,
   * with nothing attached; resolves with what the agent made of it. Each
   * computer's conversations are its own, whatever their ids, and what the
   * agent does in them is told that computer alone (see
   * `ClientFunctions.issueChatActivity`).
   */
  sendIssueChat(turn: ChatTurn): Promise<ChatResult<ChatOutcome>>
  /** Stops what the agent does in one of the computer's conversations. */
  stopIssueChat(conversation: string): void
  /** One of the computer's conversations is over: its next turn would start afresh. */
  forgetIssueChat(conversation: string): void
  /**
   * Keeps a picture or a video added to the description of an issue there,
   * of the type `type`, in base64 (see `IssueMediaStore.add`).
   */
  addIssueMedia(type: string, base64: string): Promise<AddIssueMediaResult>
  /**
   * Up to `length` bytes of a picture or a video of an issue there, from
   * `start`, in base64, with the size of the whole file: of the file kept
   * under `file`, or of the one at `file`, a path there; `null` when there
   * is no such file.
   */
  readIssueMedia(
    file: string,
    start: number,
    length: number,
  ): Promise<{ base64: string; size: number } | null>
  /*
   * What the host's own window does with its scheduled tasks, by the host's
   * ids: they are listed again before the answer comes (see
   * `routinesListing`). The protocol has them by the name they had before
   * they had schedules, routines, as Hoot from then and the phone app do.
   */
  /** `draft` without a schedule is of one that only runs by hand. */
  createRoutine(draft: SentTaskDraft): Promise<SentTaskResult>
  updateRoutine(id: number, changes: ScheduledTaskChanges): Promise<SentTaskResult>
  /** Only a Hoot from before calls it: newer ones do not duplicate tasks. */
  duplicateRoutine(id: number): Promise<SentTaskResult>
  deleteRoutine(id: number): Promise<DeleteScheduledTaskResult>
  /**
   * Runs a task now with one of the host's agents: in a saved session of its
   * project, maybe in a new worktree, listed before the answer comes, which
   * the client then starts.
   */
  runRoutine(request: SentRunRequest): Promise<SentRunResult>
}

/** The host's functions that answer nothing: what the client sends as events. */
export const HOST_EVENTS = [
  'writeSession',
  'resizeSession',
  'leaveSession',
  'leaveSessions',
  'renameSession',
  'renameSavedSession',
  'setSavedSessionTitle',
  'watchFiles',
  'windowFocused',
  'openChatView',
  'closeChatView',
  'answerChatView',
  'stopIssueChat',
  'forgetIssueChat',
] as const satisfies (keyof HostFunctions)[]

/**
 * The host's functions whose answer a call waits for as long as the
 * connection stays up, rather than `CALL_TIMEOUT_MS`: those that run Git
 * there, which may take minutes, as making a worktree does, and which the
 * host's own window waits for without a limit too; moving entries, which
 * takes as long as there are documents to read; and adding a picture or a
 * video to an issue there, which takes as long as the file is large; and a
 * turn of the agent that writes issues, which takes as long as it works.
 */
export const UNTIMED_HOST_CALLS: readonly (keyof HostFunctions)[] = [
  'newWorktreeOptions',
  'worktreeSubmodules',
  'createWorktree',
  'removeWorktree',
  'mergeWorktree',
  'worktreeLosses',
  'deleteWorktree',
  'sendIssueToAgent',
  'runRoutine',
  'moveEntries',
  'addIssueMedia',
  'sendIssueChat',
]

/**
 * What the host tells a paired computer, in order: its projects as soon as
 * it welcomed the computer, and the rest of what it shows (see `HostState`)
 * as soon as it knows it; then each change as it happens. The client takes
 * them in the order they come, each newer than the last.
 */
export interface ClientFunctions {
  projectsChanged(projects: RemoteProject[]): void
  listed(state: HostState): void
  sessionData(id: string, data: string, seq: number | null): void
  sessionUpdated(session: SentSession): void
  sessionHookEvent(id: string, report: HookEventReport): void
  /** Sessions that started, or that the host took in again after it restarted. */
  sessionsAdded(sessions: SentSession[]): void
  sessionClosed(id: string): void
  sessionRenamed(id: string, name: string | null): void
  /**
   * The size of the session's terminal, which a window showing it gives it
   * no more of: told after each window says what it has room for, or no
   * longer shows it.
   */
  sessionResized(id: string, cols: number, rows: number): void
  savedSessionsChanged(sessions: SavedSessionInfo[]): void
  archivedChanged(sessions: ArchivedSessionInfo[]): void
  worktreesChanged(root: string, worktrees: WorktreeInfo[]): void
  worktreesRemoved(root: string, paths: string[]): void
  projectFolderChanged(root: string, folder: ProjectFolderInfo): void
  agentsChanged(agents: RemoteAgent[] | null): void
  /** An entry the client's window follows changed (see `watchFiles`): told that window alone. */
  filesChanged(folder: string, entry: string): void
  /**
   * The issues the host's own window shows, a part at a time so that no line
   * is too long, which `issuesListed` ends: told as the computer connects,
   * and again whenever the host lists other projects, whose issues then show
   * or no longer do.
   */
  issuesListing(issues: Issue[]): void
  /** With the parts before, the issues replace what the client kept. */
  issuesListed(): void
  /** Issues created or changed, as they are now. */
  issuesChanged(issues: Issue[]): void
  issuesDeleted(ids: number[]): void
  /**
   * The host's scheduled tasks (see `HostFunctions.createRoutine`), a part at
   * a time so that no line is too long, which `routinesListed` ends: told as
   * the computer connects, and again whenever they change, or the host lists
   * other projects, whose tasks then show or no longer do.
   */
  routinesListing(tasks: ScheduledTask[]): void
  /** With the parts before, the tasks replace what the client kept. */
  routinesListed(): void
  /**
   * The Tasks page's queue, as it is now: told as the computer connects,
   * after the issues, and whenever it changes.
   */
  queueChanged(queued: QueuedIssue[]): void
  /**
   * What the agent that writes issues is doing in one of the computer's
   * conversations (see `HostFunctions.sendIssueChat`), as it changes.
   */
  issueChatActivity(conversation: string, activity: ChatActivity): void
  /** What a session's chat view is told, in the order it happens (see `ChatViewEvent`). */
  chatViewEvents(sessionId: string, events: ChatViewEvent[]): void
}

/** Every function of `ClientFunctions`, all of which the host sends as events. */
export const CLIENT_EVENTS = [
  'projectsChanged',
  'listed',
  'sessionData',
  'sessionUpdated',
  'sessionHookEvent',
  'sessionsAdded',
  'sessionClosed',
  'sessionRenamed',
  'sessionResized',
  'savedSessionsChanged',
  'archivedChanged',
  'worktreesChanged',
  'worktreesRemoved',
  'projectFolderChanged',
  'agentsChanged',
  'filesChanged',
  'issuesListing',
  'issuesListed',
  'issuesChanged',
  'issuesDeleted',
  'routinesListing',
  'routinesListed',
  'queueChanged',
  'issueChatActivity',
  'chatViewEvents',
] as const satisfies (keyof ClientFunctions)[]

/** The changes the host tells every paired computer it serves. */
export type HostEvents = Omit<
  ClientFunctions,
  | 'projectsChanged'
  | 'listed'
  | 'issuesListing'
  | 'issuesListed'
  | 'routinesListing'
  | 'routinesListed'
>

const name = z.string().max(1_000).transform(cleanName)

/*
 * How two Hoots greet each other. Whatever else a later protocol version
 * changes, it keeps what these say of the version: a `hello` and a
 * `welcome` with the version each speaks, read before anything else of
 * them, and a `refused` with `reason` `incompatible` and its own version,
 * so that a Hoot always tells whether it or the other is the older, which
 * the user then updates.
 */

/** What a `hello` says of the version it speaks, which is read before the rest of it. */
export const helloVersion = z.object({
  type: z.literal('hello'),
  protocol: z.number(),
})

export const helloMessage = helloVersion.extend({
  name,
  /** Whether this client wants raw terminal output (`sessionData`). Chat-only clients set `false`. */
  terminalData: z.boolean().default(true),
})

/** What a `welcome` says of the version it speaks, which is read before the rest of it. */
export const welcomeVersion = z.object({
  type: z.literal('welcome'),
  protocol: z.number(),
})

export const welcomeMessage = welcomeVersion.extend({
  name,
  /**
   * The addresses the computer has now, without the port, which a phone
   * keeps to find it again on another network they share: none from a
   * Hoot before it said them.
   */
  addresses: z.array(z.string().max(253)).max(32).optional(),
  /**
   * The relay it is reached through from other networks now (see
   * `formatRelayAddress`), which a phone keeps too: `null` when it has none,
   * and nothing from a Hoot before it said so.
   */
  relay: z.string().max(300).nullable().optional(),
  /** The computer's system, as a `process.platform` value. */
  platform: z.string().max(32),
  /** The pseudo terminal sessions run in on the computer, if it is Windows. */
  windowsPty: z
    .object({ backend: z.literal('conpty'), buildNumber: z.number().int().nonnegative() })
    .nullable(),
})

export const refusedMessage = z.object({
  type: z.literal('refused'),
  reason: z.enum(['unpaired', 'incompatible']),
  /** The version the refusing computer speaks. */
  protocol: z.number(),
})

/** The most projects a computer lists, which this one keeps with the other settings. */
export const MAX_REMOTE_PROJECTS = 1_000

export const remoteProject = z.object({
  id: z.number(),
  root: z.string().max(4_096),
  name: z.string().max(1_000),
  // An older Hoot lists none, and a newer one may list some this one does not have.
  icon: projectIcon.nullable().catch(null),
})

export const remoteProjects = z.array(remoteProject).max(MAX_REMOTE_PROJECTS)

/*
 * What the host sends of its sessions and the rest, as the client takes it:
 * what it does not know is left out, and a path is one of the host's, never
 * longer than a path can be.
 */

/** The most of each kind of thing a host lists, beyond which it is taken for broken. */
export const MAX_LISTED = 10_000

const id = z.string().min(1).max(100)
/** A path as the host has it: whole, as on macOS, Linux or Windows. */
export const hostPath = z
  .string()
  .min(1)
  .max(4_096)
  .refine((value) => path.posix.isAbsolute(value) || path.win32.isAbsolute(value))
const text = z.string().max(100_000)
const count = z.number().int().nonnegative()
const time = z.number().finite()

export const hostSessionId = id

const sessionExit = z.object({
  code: z.number().int().nullable(),
  signal: z.string().max(100).nullable(),
  abnormal: z.boolean(),
}) satisfies z.ZodType<SessionExit>

export const hostSession = z
  .object({
    id,
    projectRoot: hostPath,
    worktreePath: hostPath.nullable(),
    // The chat of one of a host that still has chats, which is left out here.
    chatId: z.null().optional(),
    savedSessionId: id.nullable(),
    toolId: z.enum(TOOL_IDS),
    providerId: z.string().max(1_000).nullable(),
    issueId: z.number().int().positive().nullable(),
    status: z.enum(['running', 'exited']),
    exit: sessionExit.nullable(),
    program: z.string().max(1_000).nullable(),
    sentFirstMessage: z.boolean().optional(),
    chatView: z.literal(true).optional(),
  })
  .transform(({ chatId: _chatId, ...session }) => session) satisfies z.ZodType<SessionInfo>

/** A list the host sends, each of whose items the client checks on its own. */
export const hostList = z.array(z.unknown()).max(MAX_LISTED)

/** What the host sends by the root of each of its projects, each of which the client checks. */
export const hostByRoot = z
  .record(z.string(), z.unknown())
  .refine((byRoot) => Object.keys(byRoot).length <= MAX_REMOTE_PROJECTS)

/** A hook event as the client's window takes it: without the host's folder. */
export const hostHookEvent = z.object({
  event: z.enum(REPORTED_EVENTS),
  startedAt: time,
  subagent: z.boolean(),
  turn: z.string().min(1).max(1_000).nullable(),
  conversationId: z.string().min(1).max(1_000).nullable().optional(),
  source: z.string().min(1).max(1_000).nullable().optional(),
  reason: z.string().min(1).max(1_000).nullable().optional(),
  provider: z.string().min(1).max(1_000).nullable().optional(),
  model: z.string().min(1).max(1_000).nullable().optional(),
  backgroundTasks: z.array(z.string().min(1).max(100)).max(100).nullable().optional(),
}) satisfies z.ZodType<HookEventReport>

const keptProgramStatus = z.object({
  records: z
    .array(
      z.object({
        id: z.string().max(1_000).nullable(),
        state: z.enum(['idle', 'working', 'blocked', 'done', 'error']),
      }),
    )
    .max(1_000),
  shell: z.string().max(1_000).nullable(),
  since: time.nullable().optional(),
}) satisfies z.ZodType<KeptProgramStatus>

export const terminalDimension = z.number().int().positive().max(9_999)

export const hostSnapshot = z.object({
  snapshot: z.string(),
  tail: z.string(),
  cols: terminalDimension,
  rows: terminalDimension,
  title: text,
  seq: count,
  programStatus: keptProgramStatus.optional(),
  unread: z.boolean().optional(),
  customName: text.nullable(),
  createdAt: time,
  hookEvents: z.array(hostHookEvent).max(1_000).optional(),
}) satisfies z.ZodType<SessionSnapshot>

const chatInfo = {
  id,
  toolId: z.enum(CODING_TOOL_IDS),
  folder: hostPath,
  conversationId: z.string().max(1_000).nullable(),
  title: text,
  customName: text.nullable(),
  hasMessages: z.boolean(),
  createdAt: time,
  lastOpenedAt: time,
  providerId: z.string().max(1_000).nullable(),
  model: z.string().max(1_000).nullable(),
  effort: z.string().max(100).nullable().default(null),
  agentId: z.string().max(1_000).nullable(),
} satisfies { [K in Exclude<keyof SavedSessionInfo, 'projectRoot' | 'worktreePath'>]: z.ZodType }

export const hostSavedSession = z.object({
  ...chatInfo,
  projectRoot: hostPath,
  worktreePath: hostPath.nullable(),
}) satisfies z.ZodType<SavedSessionInfo>

/** A saved session archived: a chat of a host that still has them has no project, and is left out. */
export const hostArchivedSession = z.object({
  ...chatInfo,
  projectRoot: hostPath,
  worktreePath: hostPath.nullable(),
  archivedAt: time,
}) satisfies z.ZodType<ArchivedSessionInfo>

export const hostWorktree = z.object({
  path: hostPath,
  branch: z.string().max(1_000).nullable(),
  displayName: z.string().max(1_000),
  name: z.string().max(1_000).nullable(),
  // By the host's id; none from a host of a version before Hoot recorded it.
  issueId: z.number().int().positive().lt(REMOTE_ID_SCALE).nullable().default(null),
  createdAt: time,
  missing: z.boolean(),
  // Not told by a host of a version before Hoot listed the worktrees it deletes.
  deleting: z.boolean().default(false),
  locked: z.boolean(),
  lockReason: text.nullable(),
  // Relative to the worktree's root.
  innerMembers: z.array(z.string().min(1).max(4_096)).max(1_000),
}) satisfies z.ZodType<WorktreeInfo>

export const hostProjectFolder = z.object({
  missing: z.boolean(),
  branch: z.string().max(1_000).nullable(),
  displayName: z.string().max(1_000),
}) satisfies z.ZodType<ProjectFolderInfo>

export const hostAgent = z.object({
  id,
  harness: z.enum(CODING_TOOL_IDS),
  name: z.string().max(1_000),
  // Absent from a host that does not title its agents with their model yet.
  model: z.string().max(1_000).nullable().default(null),
  effort: z.string().max(200).nullable().default(null),
  mark: z.enum(PROVIDER_MARKS).nullable(),
  isDefault: z.boolean(),
}) satisfies z.ZodType<RemoteAgent>

/** The agents, or `null` while the host is still finding them. */
export const hostAgents = z.array(z.unknown()).max(1_000).nullable()

/**
 * What the host lists of itself as a computer connects (see `HostState`):
 * each item is checked on its own, so that one this Hoot cannot read, as
 * of an agent it does not know, leaves out only that item.
 */
export const hostState = z.object({
  sessions: hostList,
  savedSessions: hostList,
  archived: hostList,
  worktrees: hostByRoot,
  projectFolders: hostByRoot,
  agents: hostAgents,
})

/** Why the host did not do something, as it says it. */
const failure = z.object({ ok: z.literal(false), message: text })

/** How long base64 makes `bytes` bytes. */
function base64Length(bytes: number): number {
  return Math.ceil(bytes / 3) * 4
}

/** The path of an entry of a folder the file panel shows, as the host names it. */
export const hostEntryPath = z.string().max(4_096)

const fileVersion = z.object({
  mtimeMs: z.number().finite(),
  size: z.number().int().nonnegative(),
}) satisfies z.ZodType<FileVersion>

/** Why the host could not do something with its files, as it says it. */
const filesFailure = z.object({ kind: z.literal('error'), message: text })

/** An entry of a folder the host lists: by its name, not a path. */
export const hostFolderEntry = z.object({
  name: z
    .string()
    .min(1)
    .max(1_024)
    .refine((value) => !/[/\0]/.test(value) && value !== '.' && value !== '..'),
  directory: z.boolean(),
})

/** A folder's entries, each of which the client checks on its own (see `hostFolderEntry`). */
export const hostListFolderResult = z.union([
  z.object({ kind: z.literal('listed'), entries: z.array(z.unknown()).max(100_000) }),
  z.object({ kind: z.literal('missing') }),
  filesFailure,
])

/** The path of a file of a folder the host lists: one in the folder. */
export const hostListedFile = hostEntryPath.refine(
  (entry) => entry !== '' && !isFolderPath(entry) && isEntryPath(entry),
)

/** A folder's files, each of which the client checks on its own (see `hostListedFile`). */
export const hostFolderListing = z.object({
  files: z.array(z.unknown()).max(100_000),
  changed: z.array(z.unknown()).max(1_000),
})

export const hostFoundFile = z
  .object({ path: hostListedFile, folder: hostEntryPath })
  .nullable() satisfies z.ZodType<FoundFile | null>

export const hostReadFileResult = z.union([
  z.object({
    kind: z.literal('text'),
    content: z.string().max(MAX_OPENED_FILE_BYTES),
    version: fileVersion,
    bom: z.boolean(),
  }),
  z.object({
    kind: z.literal('image'),
    base64: z.string().max(base64Length(MAX_OPENED_FILE_BYTES)),
    version: fileVersion,
  }),
  z.object({ kind: z.literal('not-text') }),
  z.object({ kind: z.literal('too-large'), size: z.number().nonnegative() }),
  z.object({ kind: z.literal('missing') }),
  filesFailure,
]) satisfies z.ZodType<HostReadFileResult>

export const hostWriteFileResult = z.union([
  z.object({ kind: z.literal('saved'), version: fileVersion }),
  z.object({ kind: z.literal('changed') }),
  z.object({ kind: z.literal('missing') }),
  filesFailure,
]) satisfies z.ZodType<WriteFileResult>

export const hostAddFileResult = z.union([
  z.object({ kind: z.literal('added'), file: hostEntryPath }),
  filesFailure,
]) satisfies z.ZodType<AddFileResult>

/** A picture the file panel adds to a folder of the host's, in base64. */
export const hostAddedFile = z.string().max(base64Length(MAX_REMOTE_ADDED_FILE_BYTES))

export const hostCreateEntryResult = z.union([
  z.object({ kind: z.literal('created') }),
  z.object({ kind: z.literal('exists') }),
  filesFailure,
]) satisfies z.ZodType<CreateEntryResult>

export const hostRenameEntryResult = z.union([
  z.object({ kind: z.literal('renamed') }),
  z.object({ kind: z.literal('exists') }),
  z.object({ kind: z.literal('missing') }),
  filesFailure,
]) satisfies z.ZodType<RenameEntryResult>

/** What moving entries changed in a document: also what a client gives to have it back. */
export const addressChanges = z.object({
  document: hostEntryPath,
  addresses: z
    .array(z.object({ from: z.string().max(16_384), to: z.string().max(16_384) }))
    .max(100_000),
}) satisfies z.ZodType<AddressChanges>

export const hostMoveEntriesResult = z.union([
  z.object({
    kind: z.literal('moved'),
    failed: z.array(z.object({ entry: hostEntryPath, message: text })).max(10_000),
    changed: z.array(addressChanges).max(100_000),
    unchanged: z.array(hostEntryPath).max(100_000),
  }),
  filesFailure,
]) satisfies z.ZodType<MoveEntriesResult>

export const hostTrashEntriesResult = z.union([
  z.object({
    kind: z.literal('trashed'),
    failed: z.array(z.object({ entry: hostEntryPath, message: text })).max(10_000),
  }),
  filesFailure,
]) satisfies z.ZodType<TrashEntriesResult>

const branchName = z.string().min(1).max(1_000)
const branches = z.array(branchName).max(100_000)
/**
 * A repository's path in a project, as the New Worktree dialog names it:
 * `''` for the project's own.
 */
const repositoryPath = z.string().max(4_096)

export const hostNewWorktreeOptionsResult = z.union([
  z.object({
    ok: z.literal(true),
    options: z.object({
      branches,
      current: branchName.nullable(),
      nested: z
        .array(
          z.object({
            relativePath: repositoryPath.min(1),
            branches,
            current: branchName.nullable(),
            hasCommits: z.boolean(),
          }),
        )
        .max(1_000),
      source: z
        .object({
          branch: branchName.nullable(),
          innerMembers: z
            .array(z.object({ relativePath: repositoryPath.min(1), branch: branchName.nullable() }))
            .max(1_000),
        })
        .nullable(),
    }),
  }),
  failure,
]) satisfies z.ZodType<NewWorktreeOptionsResult>

export const hostSubmodules = z.array(repositoryPath).max(100_000)

export const hostCreateWorktreeResult = z.union([
  z.object({
    ok: z.literal(true),
    path: hostPath,
    branch: branchName,
    name: z.string().max(10_000),
    session: hostSavedSession,
    warning: text.nullable(),
  }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(['invalid', 'branch-exists', 'failed']),
    message: text,
  }),
])

export const hostStartResult = z.union([
  z.object({ ok: z.literal(true), session: hostSession }),
  failure,
])

/** A saved session the host made, as for New Session, Merge or Delete, or why it made none. */
export const hostCreateSavedResult = z.union([
  z.object({ ok: z.literal(true), session: hostSavedSession }),
  failure,
])

export const hostDeleteResult = z.union([z.object({ ok: z.literal(true) }), failure])

/** Whether deleting a worktree there would lose work, or why that cannot be told. */
export const hostWorktreeLossesResult = z.union([
  z.object({ ok: z.literal(true), losesWork: z.boolean() }),
  failure,
]) satisfies z.ZodType<WorktreeLossesResult>

/** What came of merging a worktree there. */
export const hostMergeWorktreeResult = z.union([
  z.object({ ok: z.literal(true), merge: z.literal('sent'), sessionId: id }),
  z.object({ ok: z.literal(true), merge: z.literal('start'), session: hostSavedSession }),
  failure,
]) satisfies z.ZodType<MergeWorktreeResult>

/** What came of deleting a worktree there. */
export const hostDeleteWorktreeResult = z.union([
  z.object({ ok: z.literal(true), warning: text.optional() }),
  z.object({ ok: z.literal(false), reason: z.literal('loses-work') }),
  z.object({ ok: z.literal(false), reason: z.literal('failed'), message: text }),
]) satisfies z.ZodType<DeleteWorktreeResult>

export const hostArchiveResult = z.union([
  z.object({ ok: z.literal(true), archived: z.boolean() }),
  failure,
])

/*
 * The host's issues, as the client takes them, by the host's ids: each item
 * is checked on its own, as the rest of what the host lists is.
 */

/** An id of the host's issues and the rest that a window here can take (see `remoteId`). */
export const hostRowId = z.number().int().positive().lt(REMOTE_ID_SCALE)
const rowId = hostRowId

/** The most issues the host lists, beyond which it is taken for broken. */
export const MAX_ISSUE_ITEMS = 1_000_000

/** A part of a listing (see `issuesListing`), whose items the client checks on its own. */
export const hostListingPart = z.array(z.unknown()).max(MAX_LISTED)

export const hostIssue = z.object({
  id: rowId,
  projectId: rowId.nullable(),
  title: issueTitle,
  description: issueDescription,
  status: issueStatus,
  priority: issuePriority,
  createdAt: time,
  completedAt: time.nullable(),
  // None from a host of a version before issues had branches.
  branch: z.string().max(1_000).nullable().default(null),
}) satisfies z.ZodType<Issue>

/** Issues, or ids, the host told of together: at most as many as a part of a listing. */
export const hostIssueList = hostListingPart

export const hostIssueResult = z.union([
  z.object({ ok: z.literal(true), issue: hostIssue }),
  failure,
])

/** The most of a picture or a video of an issue a client reads at a time: as base64, well within a line. */
export const MAX_ISSUE_MEDIA_PART_BYTES = 4 * 1024 * 1024

/** A picture or a video a client adds to the description of an issue of the host's, in base64. */
export const hostAddedIssueMedia = z.string().max(base64Length(MAX_REMOTE_ADDED_FILE_BYTES))

export const hostAddIssueMediaResult = z.union([
  z.object({
    kind: z.literal('added'),
    reference: z.string().refine((value) => issueMediaNameOf(value) !== null),
  }),
  z.object({ kind: z.literal('error'), message: text }),
]) satisfies z.ZodType<AddIssueMediaResult>

export const hostReadIssueMediaResult = z
  .object({
    base64: z.string().max(base64Length(MAX_ISSUE_MEDIA_PART_BYTES)),
    size: z.number().int().nonnegative(),
  })
  .nullable()

export const hostSendIssueResult = z.union([
  z.object({
    ok: z.literal(true),
    path: hostPath,
    branch: branchName,
    session: hostSavedSession,
    warning: text.nullable(),
  }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(['no-base', 'failed', 'invalid']),
    message: text,
  }),
])

/*
 * The host's scheduled tasks, as the client takes them, by the host's ids:
 * each one in a listing is checked on its own, as the rest of what the host
 * lists is.
 */

const hostScheduledRun = z.object({
  id: rowId,
  at: time,
  outcome: z.enum(RUN_OUTCOMES),
  sessionId: hostSessionId.nullable(),
  message: text.nullable(),
}) satisfies z.ZodType<ScheduledRun>

/** The runs of a task of which it is only known when the last was. */
function lastRunAlone(at: number | null): ScheduledRun[] {
  return at === null ? [] : [{ id: 1, at, outcome: 'started', sessionId: null, message: null }]
}

export const hostScheduledTask = z
  .object({
    id: rowId,
    name: z.string().max(1_000),
    prompt: z.string().max(SCHEDULED_TASK_PROMPT_MAX_LENGTH),
    projectId: rowId.nullable(),
    target: z.enum(SCHEDULED_TASK_TARGETS),
    agentId: z.string().max(1_000).nullable(),
    // A Hoot from before tasks had a schedule leaves these out: its tasks only
    // run by hand, and it tells no more of their runs than `lastRunAt`.
    schedule: z.string().max(1_000).nullable().default(null),
    paused: z.boolean().default(false),
    nextRunAt: time.nullable().default(null),
    runs: z.array(hostScheduledRun).max(MAX_LISTED).optional(),
    pinned: z.boolean(),
    lastRunAt: time.nullable(),
    createdAt: time,
    updatedAt: time,
  })
  .transform((task) => ({
    ...task,
    runs: task.runs ?? lastRunAlone(task.lastRunAt),
  })) satisfies z.ZodType<ScheduledTask>

/** What a scheduled task is made with there: without `schedule`, it only runs by hand. */
export type SentTaskDraft = Omit<ScheduledTaskDraft, 'schedule'> &
  Partial<Pick<ScheduledTaskDraft, 'schedule'>>

/** What a change to a scheduled task came to there: `routine` is the task. */
export type SentTaskResult =
  | { ok: true; routine: ScheduledTask }
  | Exclude<ScheduledTaskResult, { ok: true }>

export function sentTaskResult(result: ScheduledTaskResult): SentTaskResult {
  return result.ok ? { ok: true, routine: result.task } : result
}

export const hostTaskResult = z.union([
  z.object({ ok: z.literal(true), routine: hostScheduledTask }),
  failure,
])

/** A scheduled task to run now, by its id. */
export interface SentRunRequest {
  routineId: number
  agentId: string
}

/** What running a scheduled task now came to there: `routine` is the task, and every run is of one kind. */
export type SentRunResult =
  | (Omit<Extract<RunScheduledTaskResult, { ok: true }>, 'task'> & {
      kind: 'saved-session'
      routine: ScheduledTask
    })
  | Exclude<RunScheduledTaskResult, { ok: true }>

export function sentRunResult(result: RunScheduledTaskResult): SentRunResult {
  if (!result.ok) return result
  const { task, ...run } = result
  return { ...run, kind: 'saved-session', routine: task }
}

export const hostRunResult = z.union([
  z.object({
    ok: z.literal(true),
    session: hostSavedSession,
    worktreePath: hostPath.nullable(),
    branch: branchName.nullable(),
    warning: text.nullable(),
    routine: hostScheduledTask,
  }),
  failure,
])

/** A birpc message as it may come from the other end, before birpc reads it. */
export const rpcMessage = z.union([
  z.object({
    t: z.literal('q'),
    i: z.string().optional(),
    m: z.string(),
    a: z.array(z.unknown()),
    o: z.boolean().optional(),
  }),
  z.object({
    t: z.literal('s'),
    i: z.string(),
    r: z.unknown().optional(),
    e: z.unknown().optional(),
  }),
])
