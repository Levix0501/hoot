import path from 'node:path'
import { z } from 'zod'
import type { ChatInfo, SavedSessionInfo } from '../../shared/chats'
import {
  MAX_OPENED_FILE_BYTES,
  type AddFileResult,
  type CreateEntryResult,
  type FileVersion,
  type ListFolderResult,
  type ReadFileResult,
  type RenameEntryResult,
  type TrashEntriesResult,
  type WriteFileResult,
} from '../../shared/files'
import { REPORTED_EVENTS, type HookEventReport } from '../../shared/hoot-cli'
import type {
  CreateSavedSessionResult,
  DeleteChatResult,
  StartSessionRequest,
  StartSessionResult,
} from '../../shared/ipc'
import type { KeptProgramStatus } from '../../shared/program-status'
import type { ProjectFolderInfo } from '../../shared/project-folders'
import { PROVIDER_MARKS } from '../../shared/providers'
import type { SessionSnapshot } from '../../shared/pty-protocol'
import type { RemoteAgent, RemoteProject } from '../../shared/remote'
import type { SessionExit, SessionInfo } from '../../shared/session'
import { CODING_TOOL_IDS, TOOL_IDS } from '../../shared/tools'
import type {
  CreateWorktreeRequest,
  CreateWorktreeResult,
  NewWorktreeOptionsResult,
  RemoveWorktreeResult,
  StartDeletionResult,
  StartMergeResult,
  WorktreeInfo,
} from '../../shared/worktrees'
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

/**
 * What the host shows a paired computer of its projects, besides the
 * projects: the sessions of its projects, not of its chats, their saved
 * sessions, the projects' worktrees and own folders, and the agents a
 * session there can start with. Paths are the host's.
 */
export interface HostState {
  sessions: SessionInfo[]
  savedSessions: SavedSessionInfo[]
  /** By the root of each project. */
  worktrees: Record<string, WorktreeInfo[]>
  /** By the root of each project. */
  projectFolders: Record<string, ProjectFolderInfo>
  agents: RemoteAgent[] | null
}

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
  /** A session of a project, maybe of a saved session; not of a chat. */
  startSession(request: StartSessionRequest): Promise<StartSessionResult>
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
  ): Promise<CreateSavedSessionResult>
  renameSavedSession(id: string, name: string): void
  setSavedSessionTitle(id: string, title: string): void
  deleteSavedSession(id: string): Promise<DeleteChatResult>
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
  /** Moves entries to the host's Trash. */
  trashEntries(
    root: string,
    worktreePath: string | null,
    entries: string[],
  ): Promise<TrashEntriesResult>
  /*
   * What the host's own window does with its projects' worktrees, by the
   * host's paths: the New Worktree dialog's options and its Create, Remove
   * for a missing worktree, and the saved sessions whose agents merge or
   * delete one. A new worktree, and each saved session, is listed before
   * the answer comes.
   */
  /** For a new worktree made from the worktree at `from`, or from none for `null`. */
  newWorktreeOptions(root: string, from: string | null): Promise<NewWorktreeOptionsResult>
  worktreeSubmodules(
    root: string,
    participants: Array<{ relativePath: string; base: string }>,
  ): Promise<string[]>
  createWorktree(request: CreateWorktreeRequest): Promise<CreateWorktreeResult>
  removeWorktree(root: string, worktreePath: string): Promise<RemoveWorktreeResult>
  startMerge(root: string, worktreePath: string, agentId: string): Promise<StartMergeResult>
  startDeletion(root: string, worktreePath: string, agentId: string): Promise<StartDeletionResult>
  /**
   * The client's window got the focus: the host reads its projects'
   * worktrees and folders again, as when its own window gets it, so that
   * what changed there outside Hoot, such as a worktree's folder deleted,
   * shows.
   */
  windowFocused(): void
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
] as const satisfies (keyof HostFunctions)[]

/**
 * The host's functions whose answer a call waits for as long as the
 * connection stays up, rather than `CALL_TIMEOUT_MS`: those that run Git
 * there, which may take minutes, as making a worktree does, and which the
 * host's own window waits for without a limit too.
 */
export const UNTIMED_HOST_CALLS: readonly (keyof HostFunctions)[] = [
  'newWorktreeOptions',
  'worktreeSubmodules',
  'createWorktree',
  'removeWorktree',
  'startMerge',
  'startDeletion',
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
  sessionUpdated(session: SessionInfo): void
  sessionHookEvent(id: string, report: HookEventReport): void
  /** Sessions that started, or that the host took in again after it restarted. */
  sessionsAdded(sessions: SessionInfo[]): void
  sessionClosed(id: string): void
  sessionRenamed(id: string, name: string | null): void
  /**
   * The size of the session's terminal, which a window showing it gives it
   * no more of: told after each window says what it has room for, or no
   * longer shows it.
   */
  sessionResized(id: string, cols: number, rows: number): void
  savedSessionsChanged(sessions: SavedSessionInfo[]): void
  worktreesChanged(root: string, worktrees: WorktreeInfo[]): void
  worktreesRemoved(root: string, paths: string[]): void
  projectFolderChanged(root: string, folder: ProjectFolderInfo): void
  agentsChanged(agents: RemoteAgent[] | null): void
  /** An entry the client's window follows changed (see `watchFiles`): told that window alone. */
  filesChanged(folder: string, entry: string): void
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
  'worktreesChanged',
  'worktreesRemoved',
  'projectFolderChanged',
  'agentsChanged',
  'filesChanged',
] as const satisfies (keyof ClientFunctions)[]

/** The changes the host tells every paired computer it serves. */
export type HostEvents = Omit<ClientFunctions, 'projectsChanged' | 'listed'>

const name = z.string().max(1_000).transform(cleanName)

export const helloMessage = z.object({
  type: z.literal('hello'),
  protocol: z.number(),
  name,
})

export const welcomeMessage = z.object({
  type: z.literal('welcome'),
  protocol: z.number(),
  name,
})

export const refusedMessage = z.object({
  type: z.literal('refused'),
  reason: z.enum(['unpaired', 'incompatible']),
})

/** The most projects a computer lists, which this one keeps with the other settings. */
export const MAX_REMOTE_PROJECTS = 1_000

export const remoteProject = z.object({
  id: z.number(),
  root: z.string().max(4_096),
  name: z.string().max(1_000),
})

export const remoteProjects = z.array(remoteProject).max(MAX_REMOTE_PROJECTS)

/*
 * What the host sends of its sessions and the rest, as the client takes it:
 * what it does not know is left out, and a path is one of the host's, never
 * longer than a path can be.
 */

/** The most of each kind of thing a host lists, beyond which it is taken for broken. */
const MAX_LISTED = 10_000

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

export const hostSession = z.object({
  id,
  projectRoot: hostPath,
  worktreePath: hostPath.nullable(),
  // The host lists no session of a chat.
  chatId: z.null(),
  savedSessionId: id.nullable(),
  toolId: z.enum(TOOL_IDS),
  providerId: z.string().max(1_000).nullable(),
  issueId: z.number().int().positive().nullable(),
  status: z.enum(['running', 'exited']),
  exit: sessionExit.nullable(),
  program: z.string().max(1_000).nullable(),
}) satisfies z.ZodType<SessionInfo>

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
  agentId: z.string().max(1_000).nullable(),
} satisfies { [K in Exclude<keyof ChatInfo, 'projectRoot' | 'worktreePath'>]: z.ZodType }

export const hostSavedSession = z.object({
  ...chatInfo,
  projectRoot: hostPath,
  worktreePath: hostPath.nullable(),
}) satisfies z.ZodType<SavedSessionInfo>

export const hostWorktree = z.object({
  path: hostPath,
  branch: z.string().max(1_000).nullable(),
  displayName: z.string().max(1_000),
  name: z.string().max(1_000).nullable(),
  createdAt: time,
  missing: z.boolean(),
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
