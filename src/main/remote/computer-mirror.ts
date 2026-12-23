import fs from 'node:fs/promises'
import type { BirpcReturn } from 'birpc'
import { z } from 'zod'
import type { ArchivedSessionInfo, ChatInfo, SavedSessionInfo } from '../../shared/chats'
import type {
  AddFileResult,
  CreateEntryResult,
  FileVersion,
  FolderListing,
  FoundFile,
  ListFolderResult,
  ReadFileResult,
  RenameEntryResult,
  TrashEntriesResult,
  WriteFileResult,
} from '../../shared/files'
import type { HookEventReport } from '../../shared/hoot-cli'
import { messages } from '../../shared/i18n/messages'
import type {
  ArchiveChatResult,
  CreateChatResult,
  CreateSavedSessionResult,
  DeleteChatResult,
  StartSessionRequest,
  StartSessionResult,
  UnarchiveChatResult,
} from '../../shared/ipc'
import type { ProjectFolderInfo } from '../../shared/project-folders'
import type { SessionSnapshot } from '../../shared/pty-protocol'
import type { AddIssueMediaResult } from '../../shared/issue-media'
import { parseRemotePath, remoteId, remotePath, type RemoteAgent } from '../../shared/remote'
import type { SessionInfo } from '../../shared/session'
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
import type { IssueMediaSource } from '../issues/issue-media'
import { IssueMirror, type IssueMirrorEvents } from './issue-mirror'
import {
  hostAddFileResult,
  hostAgent,
  hostAgents,
  hostArchivedSession,
  hostArchiveResult,
  hostChat,
  hostCreateChatResult,
  hostCreateEntryResult,
  hostCreateSavedResult,
  hostCreateWorktreeResult,
  hostDeleteResult,
  hostDeleteWorktreeResult,
  hostEntryPath,
  hostFolderEntry,
  hostFolderListing,
  hostFoundFile,
  hostHookEvent,
  hostList,
  hostListedFile,
  hostListFolderResult,
  hostMergeWorktreeResult,
  hostNewWorktreeOptionsResult,
  hostPath,
  hostProjectFolder,
  hostReadFileResult,
  hostRenameEntryResult,
  hostSavedSession,
  hostSendIssueResult,
  hostSession,
  hostSessionId,
  hostSnapshot,
  hostStartResult,
  hostState,
  hostSubmodules,
  hostTrashEntriesResult,
  hostWorktree,
  hostWorktreeLossesResult,
  hostWriteFileResult,
  hostAddIssueMediaResult,
  hostReadIssueMediaResult,
  MAX_ISSUE_MEDIA_PART_BYTES,
  MAX_REMOTE_ADDED_FILE_BYTES,
  MAX_SESSION_LINE,
  terminalDimension,
  type ClientFunctions,
  type HostFunctions,
} from './remote-protocol'
import { RoutineMirror, type RoutineMirrorEvents } from './routine-mirror'

type HostRpc = BirpcReturn<HostFunctions, ClientFunctions>

type HostSession = z.infer<typeof hostSession>
type HostSavedSession = z.infer<typeof hostSavedSession>
type HostChat = z.infer<typeof hostChat>
type HostArchivedSession = z.infer<typeof hostArchivedSession>
type HostWorktree = z.infer<typeof hostWorktree>

/** Why a file of `size` bytes cannot be added to another computer: it is too large; `null` when it can. */
export function remoteAddRefusal(size: number): string | null {
  return size > MAX_REMOTE_ADDED_FILE_BYTES
    ? messages().computers.fileTooLargeToAdd(MAX_REMOTE_ADDED_FILE_BYTES / 1024 / 1024)
    : null
}

/**
 * The items of a list the host sent that are what they should be: one that
 * is not, as of an agent this Hoot does not know, is left out alone.
 */
function readable<T>(schema: z.ZodType<T>, items: readonly unknown[]): T[] {
  return items.flatMap((item) => {
    const parsed = schema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

/** What the host sent by the root of each of its projects, where the root is a path. */
function byRoot(value: Record<string, unknown>): [root: string, value: unknown][] {
  return Object.entries(value).filter(([root]) => hostPath.safeParse(root).success)
}

/** A call's failure, saying why. */
function deletionFailedWith(message: string): { ok: false; reason: 'failed'; message: string } {
  return { ok: false, reason: 'failed', message }
}

function failedWith(message: string): { ok: false; message: string } {
  return { ok: false, message }
}

/** Creating a worktree's failure, saying why: not for a request that was invalid. */
function creationFailedWith(message: string): { ok: false; reason: 'failed'; message: string } {
  return { ok: false, reason: 'failed', message }
}

/** What this computer's window hears of another computer, and of its issues and routines. */
export interface MirrorEvents extends IssueMirrorEvents, RoutineMirrorEvents {
  sessionData(id: string, data: string, seq: number | undefined): void
  sessionUpdated(session: SessionInfo): void
  sessionHookEvent(id: string, report: HookEventReport): void
  sessionsAdded(sessions: SessionInfo[]): void
  /**
   * Sessions the window kept while the connection was down, as they are now
   * that it is back: their terminals missed what they wrote meanwhile.
   */
  sessionsReconnected(sessions: SessionInfo[]): void
  sessionClosed(id: string): void
  sessionRenamed(id: string, name: string | null): void
  sessionResized(id: string, cols: number, rows: number): void
  savedSessionsChanged(): void
  chatsChanged(): void
  archivedChanged(): void
  worktreesChanged(root: string, worktrees: WorktreeInfo[]): void
  worktreesRemoved(root: string, paths: string[]): void
  projectFolderChanged(root: string, folder: ProjectFolderInfo): void
  agentsChanged(): void
  filesChanged(folder: string, entry: string): void
}

export interface ComputerMirrorOptions {
  /** The computer's name, which says what is wrong. */
  name(): string
  events: MirrorEvents
  /**
   * Whether an id is another's already: of this computer's own session or
   * chat, or of another computer's, which none of this one's may have.
   */
  taken(id: string): boolean
}

const customName = z.string().max(10_000).nullable()

/** Why the file panel could not do something in a folder of the computer's. */
type FilesFailure = { kind: 'error'; message: string }

/** The folder the file panel shows there, by the computer's paths, and what of it it follows. */
interface Watch {
  root: string
  worktreePath: string | null
  entries: string[]
}

/**
 * What this computer's window shows of another computer, as that computer
 * lists it: the sessions of its projects and chats, the projects' saved
 * sessions, its chats, the chats and saved sessions it archived, the
 * projects' worktrees and own folders, with each of its paths after the
 * prefix that tells it from this computer's (see `remotePath`); and the
 * agents a session there starts with. It stays while the connection is
 * down, so that the window keeps showing it, and what the computer lists
 * once it is back replaces it. What the window does with the computer's
 * sessions, saved sessions and chats goes there, with the computer's own
 * paths.
 */
export class ComputerMirror {
  private rpc: HostRpc | null = null
  /** The computer's sessions, as the window knows them. */
  private readonly sessions = new Map<string, SessionInfo>()
  /**
   * Those the window is starting there, until the computer answers, and
   * whether the computer closed it meanwhile.
   */
  private readonly starting = new Map<string, { closed: boolean }>()
  /**
   * The sessions the window kept from before the connection went down,
   * until the computer lists its sessions again.
   */
  private kept: ReadonlySet<string> = new Set()
  private savedSessions: SavedSessionInfo[] = []
  private chats: ChatInfo[] = []
  private archived: ArchivedSessionInfo[] = []
  /** By the root of each project, as the window knows it. */
  private readonly worktrees = new Map<string, WorktreeInfo[]>()
  /** By the root of each project, as the window knows it. */
  private readonly folders = new Map<string, ProjectFolderInfo>()
  /** See `RemoteComputer.agents`. */
  agents: RemoteAgent[] | null = null
  /** What the window's file panel follows of a folder there, if it shows one. */
  private watching: Watch | null = null
  /** What the window shows of the computer's issues. */
  readonly issues: IssueMirror
  /** What the window shows of the computer's routines. */
  readonly routines: RoutineMirror

  constructor(
    readonly computerId: string,
    /** The computer's slot (see `RemoteComputer.slot`). */
    readonly slot: number,
    private readonly options: ComputerMirrorOptions,
  ) {
    this.issues = new IssueMirror({
      slot,
      events: options.events,
      ask: (schema, call, failure) => this.ask(schema, call, failure),
    })
    this.routines = new RoutineMirror({
      slot,
      events: options.events,
      ask: (schema, call, failure) => this.ask(schema, call, failure),
      chat: (id) => this.chats.find((chat) => chat.id === id),
      savedSession: (id) => this.savedSessions.find((saved) => saved.id === id),
      windowPath: (path) => this.windowPath(path),
      unreadable: () => this.unreadable(),
    })
  }

  /** The functions the computer calls on this one, besides listing its projects. */
  readonly functions: Omit<ClientFunctions, 'projectsChanged'> = {
    listed: (state) => this.takeListed(state),
    sessionData: (id, data, seq) => this.takeData(id, data, seq),
    sessionUpdated: (session) => this.takeUpdated(session),
    sessionHookEvent: (id, report) => this.takeHookEvent(id, report),
    sessionsAdded: (sessions) => this.takeAdded(sessions),
    sessionClosed: (id) => this.takeClosed(id),
    sessionRenamed: (id, name) => this.takeRenamed(id, name),
    sessionResized: (id, cols, rows) => this.takeResized(id, cols, rows),
    savedSessionsChanged: (sessions) => this.takeSavedSessions(sessions),
    chatsChanged: (chats) => this.takeChats(chats),
    archivedChanged: (sessions) => this.takeArchived(sessions),
    worktreesChanged: (root, worktrees) => this.takeWorktrees(root, worktrees),
    worktreesRemoved: (root, paths) => this.takeRemovedWorktrees(root, paths),
    projectFolderChanged: (root, folder) => this.takeFolder(root, folder),
    agentsChanged: (agents) => this.takeAgents(agents),
    filesChanged: (folder, entry) => this.takeFilesChanged(folder, entry),
    issuesListing: (issues) => this.issues.functions.issuesListing(issues),
    issuesListed: () => this.issues.functions.issuesListed(),
    issuesChanged: (issues) => this.issues.functions.issuesChanged(issues),
    issuesDeleted: (ids) => this.issues.functions.issuesDeleted(ids),
    routinesListing: (routines) => this.routines.functions.routinesListing(routines),
    routinesListed: () => this.routines.functions.routinesListed(),
    // The Tasks page shows this computer's work alone, and its chat writes here.
    queueChanged: () => {},
    issueChatActivity: () => {},
  }

  /**
   * The connection is up: what the computer lists next replaces what the
   * window kept. The file panel's folder there is followed again, and what
   * it shows of it looked at again, which may have changed meanwhile.
   */
  connected(rpc: HostRpc): void {
    this.rpc = rpc
    this.kept = new Set(this.sessions.keys())
    this.issues.connected()
    this.routines.connected()
    const watch = this.watching
    if (watch === null) return
    rpc.watchFiles(watch.root, watch.worktreePath, watch.entries).catch(() => {})
    const folder = this.windowPath(watch.worktreePath ?? watch.root)
    for (const entry of ['', ...watch.entries]) this.options.events.filesChanged(folder, entry)
  }

  /**
   * The connection went down: the window keeps showing what it showed. One
   * that went down after the next came up changes nothing.
   */
  disconnected(rpc: HostRpc): void {
    if (this.rpc === rpc) this.rpc = null
  }

  /** Takes everything out of the window: the computer was removed. */
  forget(): void {
    this.rpc = null
    const ids = [...this.sessions.keys()]
    this.sessions.clear()
    for (const id of ids) this.options.events.sessionClosed(id)
    if (this.savedSessions.length > 0) {
      this.savedSessions = []
      this.options.events.savedSessionsChanged()
    }
    if (this.chats.length > 0) {
      this.chats = []
      this.options.events.chatsChanged()
    }
    if (this.archived.length > 0) {
      this.archived = []
      this.options.events.archivedChanged()
    }
    for (const root of this.worktrees.keys()) this.options.events.worktreesChanged(root, [])
    this.worktrees.clear()
    this.folders.clear()
    this.issues.forget()
    this.routines.forget()
  }

  listSessions(): SessionInfo[] {
    return [...this.sessions.values()]
  }

  listSavedSessions(): SavedSessionInfo[] {
    return this.savedSessions
  }

  listChats(): ChatInfo[] {
    return this.chats
  }

  listArchived(): ArchivedSessionInfo[] {
    return this.archived
  }

  listWorktrees(): [root: string, worktrees: WorktreeInfo[]][] {
    return [...this.worktrees]
  }

  listFolders(): [root: string, folder: ProjectFolderInfo][] {
    return [...this.folders]
  }

  /** Whether the window knows a session of the computer's by this id, or is starting one. */
  hasSession(id: string): boolean {
    return this.sessions.has(id) || this.starting.has(id)
  }

  hasSavedSession(id: string): boolean {
    return this.savedSessions.some((saved) => saved.id === id)
  }

  hasChat(id: string): boolean {
    return this.chats.some((chat) => chat.id === id)
  }

  /** Whether the window knows a chat or saved session the computer archived by this id. */
  hasArchived(id: string): boolean {
    return this.archived.some((entry) => entry.id === id)
  }

  /** The computer's own path of a path the window gives, if it is one of the computer's. */
  ownPath(value: string): string | null {
    const parsed = parseRemotePath(value)
    return parsed?.computerId === this.computerId ? parsed.path : null
  }

  /** Starts a session there: of a project, maybe of a saved session, or of a chat, in its folder. */
  async startSession(request: StartSessionRequest): Promise<StartSessionResult> {
    const projectRoot = this.ownPath(request.projectRoot)
    const worktreePath = request.worktreePath === null ? null : this.ownPath(request.worktreePath)
    const chatId = request.chatId ?? null
    if (
      projectRoot === null ||
      (request.worktreePath !== null && worktreePath === null) ||
      (chatId !== null && (!this.hasChat(chatId) || request.worktreePath !== null)) ||
      request.issueId !== null ||
      this.hasSession(request.id) ||
      this.options.taken(request.id)
    ) {
      return { ok: false, message: 'Invalid session request.' }
    }
    const rpc = this.rpc
    if (rpc === null) return { ok: false, message: this.notConnected() }
    const start = { closed: false }
    this.starting.set(request.id, start)
    try {
      const answer = hostStartResult.safeParse(
        await rpc.startSession({
          id: request.id,
          projectRoot,
          worktreePath,
          chatId,
          savedSessionId: request.savedSessionId ?? null,
          toolId: request.toolId,
          agentId: request.agentId ?? null,
          issueId: null,
          cols: request.cols,
          rows: request.rows,
        }),
      )
      if (!answer.success) return { ok: false, message: this.unreadable() }
      if (!answer.data.ok) return answer.data
      if (answer.data.session.id !== request.id) return { ok: false, message: this.unreadable() }
      // The computer said it started before it answered, and maybe more
      // since, such as that it ended: what the window heard last is newest.
      return {
        ok: true,
        session: this.sessions.get(request.id) ?? this.session(answer.data.session),
      }
    } catch (error) {
      return { ok: false, message: this.failed(error) }
    } finally {
      this.starting.delete(request.id)
    }
  }

  async sessionSnapshot(id: string): Promise<SessionSnapshot | null> {
    const rpc = this.rpc
    if (rpc === null || !this.sessions.has(id)) return null
    try {
      const parsed = hostSnapshot.nullable().safeParse(await rpc.getSessionSnapshot(id))
      return parsed.success ? parsed.data : null
    } catch {
      return null
    }
  }

  /**
   * Closes a session there. While the connection is down, the window only
   * stops showing it: once it is back, the computer lists it again if it
   * still runs there.
   */
  async closeSession(id: string): Promise<void> {
    const rpc = this.rpc
    if (rpc === null) {
      this.sessions.delete(id)
      return
    }
    await rpc.closeSession(id).catch(() => {})
  }

  writeSession(id: string, data: string, binary: boolean): void {
    this.rpc?.writeSession(id, data, binary).catch(() => {})
  }

  resizeSession(id: string, cols: number, rows: number): void {
    this.rpc?.resizeSession(id, cols, rows).catch(() => {})
  }

  /**
   * The window no longer shows the session. While the connection is down
   * the computer counts no window of this one's anyway.
   */
  leaveSession(id: string): void {
    this.rpc?.leaveSession(id).catch(() => {})
  }

  /** The window shows none of the computer's sessions, as after it reloaded. */
  leaveSessions(): void {
    this.rpc?.leaveSessions().catch(() => {})
  }

  /** The window got the focus: the computer reads its projects' worktrees and folders again. */
  windowFocused(): void {
    this.rpc?.windowFocused().catch(() => {})
  }

  renameSession(id: string, name: string | null): void {
    this.rpc?.renameSession(id, name).catch(() => {})
  }

  async createSavedSession(
    root: string,
    worktreePath: string | null,
    agentId: string,
  ): Promise<CreateSavedSessionResult> {
    const projectRoot = this.ownPath(root)
    const worktree = worktreePath === null ? null : this.ownPath(worktreePath)
    if (projectRoot === null || (worktreePath !== null && worktree === null)) {
      return { ok: false, message: 'Invalid request.' }
    }
    const rpc = this.rpc
    if (rpc === null) return { ok: false, message: this.notConnected() }
    try {
      const answer = hostCreateSavedResult.safeParse(
        await rpc.createSavedSession(projectRoot, worktree, agentId),
      )
      if (!answer.success) return { ok: false, message: this.unreadable() }
      if (!answer.data.ok) return answer.data
      const { id } = answer.data.session
      // The computer listed it before it answered, unless it was taken for another's.
      const saved = this.savedSessions.find((known) => known.id === id)
      return saved ? { ok: true, session: saved } : { ok: false, message: this.unreadable() }
    } catch (error) {
      return { ok: false, message: this.failed(error) }
    }
  }

  renameSavedSession(id: string, name: string): void {
    this.rpc?.renameSavedSession(id, name).catch(() => {})
  }

  setSavedSessionTitle(id: string, title: string): void {
    this.rpc?.setSavedSessionTitle(id, title).catch(() => {})
  }

  async deleteSavedSession(id: string): Promise<DeleteChatResult> {
    const rpc = this.rpc
    if (rpc === null) return { ok: false, message: this.notConnected() }
    try {
      const answer = hostDeleteResult.safeParse(await rpc.deleteSavedSession(id))
      return answer.success ? answer.data : { ok: false, message: this.unreadable() }
    } catch (error) {
      return { ok: false, message: this.failed(error) }
    }
  }

  /** Makes a chat there of one of its agents, by its id (see `RemoteAgent`). */
  async createChat(agentId: string): Promise<CreateChatResult> {
    const answer = await this.ask(
      hostCreateChatResult,
      (rpc) => rpc.createChat(agentId),
      failedWith,
    )
    if (!answer.ok) return answer
    // The computer listed it before it answered, unless it was taken for another's.
    const chat = this.chats.find((known) => known.id === answer.chat.id)
    return chat ? { ok: true, chat } : failedWith(this.unreadable())
  }

  renameChat(id: string, name: string): void {
    this.rpc?.renameChat(id, name).catch(() => {})
  }

  setChatTitle(id: string, title: string): void {
    this.rpc?.setChatTitle(id, title).catch(() => {})
  }

  /** Deletes a chat there, archived or not. */
  deleteChat(id: string): Promise<DeleteChatResult> {
    return this.ask(hostDeleteResult, (rpc) => rpc.deleteChat(id), failedWith)
  }

  /** Archives a chat or saved session there, as its archive button does there. */
  archiveSession(id: string): Promise<ArchiveChatResult> {
    return this.ask(hostArchiveResult, (rpc) => rpc.archiveSession(id), failedWith)
  }

  unarchiveSession(id: string): Promise<UnarchiveChatResult> {
    return this.ask(hostDeleteResult, (rpc) => rpc.unarchiveSession(id), failedWith)
  }

  /** The computer's own paths of a folder the file panel shows there, if it is one of its. */
  private ownFolder(
    root: string,
    worktreePath: string | null,
  ): { root: string; worktreePath: string | null } | null {
    const ownRoot = this.ownPath(root)
    const ownWorktree = worktreePath === null ? null : this.ownPath(worktreePath)
    if (ownRoot === null || (worktreePath !== null && ownWorktree === null)) return null
    return { root: ownRoot, worktreePath: ownWorktree }
  }

  /**
   * Asks the computer something, and checks its answer as `schema` says;
   * when it gave none this Hoot can take, what `failure` makes of why.
   */
  private async ask<T, F>(
    schema: z.ZodType<T>,
    call: (rpc: HostRpc) => Promise<unknown>,
    failure: (message: string) => F,
  ): Promise<T | F> {
    const rpc = this.rpc
    if (rpc === null) return failure(this.notConnected())
    try {
      const answer = schema.safeParse(await call(rpc))
      return answer.success ? answer.data : failure(this.unreadable())
    } catch (error) {
      return failure(this.failed(error))
    }
  }

  /**
   * Asks the computer something about the files of a folder of its
   * projects, and checks its answer as `schema` says.
   */
  private async askFiles<T>(
    root: string,
    worktreePath: string | null,
    schema: z.ZodType<T>,
    ask: (rpc: HostRpc, root: string, worktreePath: string | null) => Promise<unknown>,
  ): Promise<T | FilesFailure> {
    const folder = this.ownFolder(root, worktreePath)
    if (folder === null) return { kind: 'error', message: 'Not a folder of the panel.' }
    return this.ask(
      schema,
      (rpc) => ask(rpc, folder.root, folder.worktreePath),
      (message): FilesFailure => ({ kind: 'error', message }),
    )
  }

  async listFolder(
    root: string,
    worktreePath: string | null,
    directory: string,
  ): Promise<ListFolderResult> {
    const result = await this.askFiles(root, worktreePath, hostListFolderResult, (rpc, ...folder) =>
      rpc.listFolder(...folder, directory),
    )
    // An entry this Hoot cannot take, as one named as no entry can be, is left out alone.
    return result.kind === 'listed'
      ? { kind: 'listed', entries: readable(hostFolderEntry, result.entries) }
      : result
  }

  /** The files of a folder there; none when it could not say, as a Hoot from before it could. */
  async listFiles(root: string, worktreePath: string | null): Promise<FolderListing> {
    const folder = this.ownFolder(root, worktreePath)
    const listing =
      folder === null
        ? null
        : await this.ask(
            hostFolderListing,
            (rpc) => rpc.listFiles(folder.root, folder.worktreePath),
            () => null,
          )
    return {
      files: readable(hostListedFile, listing?.files ?? []),
      changed: readable(hostListedFile, listing?.changed ?? []),
    }
  }

  /** The file of a folder there that a path typed or pasted leads to. */
  async findFile(
    root: string,
    worktreePath: string | null,
    text: string,
  ): Promise<FoundFile | null> {
    const folder = this.ownFolder(root, worktreePath)
    if (folder === null) return null
    return this.ask(
      hostFoundFile,
      (rpc) => rpc.findFile(folder.root, folder.worktreePath, text),
      () => null,
    )
  }

  async readFile(root: string, worktreePath: string | null, file: string): Promise<ReadFileResult> {
    const result = await this.askFiles(root, worktreePath, hostReadFileResult, (rpc, ...folder) =>
      rpc.readFile(...folder, file),
    )
    if (result.kind !== 'image') return result
    const bytes = Buffer.from(result.base64, 'base64')
    return { kind: 'image', bytes: new Uint8Array(bytes), version: result.version }
  }

  async writeFile(
    root: string,
    worktreePath: string | null,
    file: string,
    content: string,
    expected: FileVersion,
    bom: boolean,
  ): Promise<WriteFileResult> {
    // Longer than a line once escaped, it would end the connection.
    if (JSON.stringify(content).length > MAX_SESSION_LINE / 2) {
      return { kind: 'error', message: messages().computers.fileTooLargeToSave }
    }
    return this.askFiles(root, worktreePath, hostWriteFileResult, (rpc, ...folder) =>
      rpc.writeFile(...folder, file, content, expected, bom),
    )
  }

  /** Keeps a picture pasted into `document` next to it there (see `addFileNextTo`). */
  async addFile(
    root: string,
    worktreePath: string | null,
    document: string,
    name: string,
    bytes: Uint8Array,
  ): Promise<AddFileResult> {
    const refusal = remoteAddRefusal(bytes.byteLength)
    if (refusal !== null) return { kind: 'error', message: refusal }
    const base64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
    return this.askFiles(root, worktreePath, hostAddFileResult, (rpc, ...folder) =>
      rpc.addFile(...folder, document, name, base64),
    )
  }

  /** Keeps a picture or a video added to the description of an issue there (see `IssueMediaStore.add`). */
  async addIssueMedia(type: string, bytes: Uint8Array): Promise<AddIssueMediaResult> {
    const refusal = remoteAddRefusal(bytes.byteLength)
    if (refusal !== null) return { kind: 'error', message: refusal }
    const base64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
    return this.ask(
      hostAddIssueMediaResult,
      (rpc) => rpc.addIssueMedia(type, base64),
      (message): AddIssueMediaResult => ({ kind: 'error', message }),
    )
  }

  /**
   * Up to `length` bytes of a picture or a video of an issue there, from
   * `start`, with the size of the whole file: of the file kept under
   * `file`, or of the one at `file`, a path there; at most
   * `MAX_ISSUE_MEDIA_PART_BYTES` at a time. `null` when there is no such
   * file, or the computer could not say.
   */
  async readIssueMedia(
    file: string,
    start: number,
    length: number,
  ): Promise<{ bytes: Uint8Array; size: number } | null> {
    const answer = await this.ask(
      hostReadIssueMediaResult,
      (rpc) => rpc.readIssueMedia(file, start, Math.min(length, MAX_ISSUE_MEDIA_PART_BYTES)),
      () => null,
    )
    if (answer === null) return null
    return { bytes: new Uint8Array(Buffer.from(answer.base64, 'base64')), size: answer.size }
  }

  /** The pictures and videos of the issues there, copied a part at a time (see `givenIssueMedia`). */
  readonly issueMedia: IssueMediaSource = {
    size: async (name) => (await this.readIssueMedia(name, 0, 0))?.size ?? null,
    copy: async (name, destination) => {
      const file = await fs.open(destination, 'w')
      try {
        for (let start = 0; ;) {
          const part = await this.readIssueMedia(name, start, MAX_ISSUE_MEDIA_PART_BYTES)
          if (part === null) {
            throw new Error(messages().computers.couldNotRead(name, this.options.name()))
          }
          await file.write(part.bytes)
          start += part.bytes.byteLength
          if (start >= part.size || part.bytes.byteLength === 0) break
        }
      } catch (error) {
        await file.close()
        await fs.rm(destination, { force: true })
        throw error
      }
      await file.close()
    },
  }

  /**
   * Follows `entries` of a folder the file panel shows there, in place of
   * what it followed before, or nothing for a `root` of `null`: also while
   * the connection is down, from when it is back.
   */
  watchFiles(root: string | null, worktreePath: string | null, entries: string[]): void {
    const folder = root === null ? null : this.ownFolder(root, worktreePath)
    this.watching = folder === null ? null : { ...folder, entries }
    const watch = this.watching
    this.rpc
      ?.watchFiles(watch?.root ?? null, watch?.worktreePath ?? null, watch?.entries ?? [])
      .catch(() => {})
  }

  /** Where an entry of a folder there is on the computer: the path Copy Path gives. */
  async entryLocation(
    root: string,
    worktreePath: string | null,
    entry: string,
  ): Promise<string | null> {
    const folder = this.ownFolder(root, worktreePath)
    const rpc = this.rpc
    if (folder === null || rpc === null) return null
    try {
      const parsed = hostPath
        .nullable()
        .safeParse(await rpc.entryLocation(folder.root, folder.worktreePath, entry))
      return parsed.success ? parsed.data : null
    } catch {
      return null
    }
  }

  createEntry(
    root: string,
    worktreePath: string | null,
    entry: string,
  ): Promise<CreateEntryResult> {
    return this.askFiles(root, worktreePath, hostCreateEntryResult, (rpc, ...folder) =>
      rpc.createEntry(...folder, entry),
    )
  }

  renameEntry(
    root: string,
    worktreePath: string | null,
    from: string,
    to: string,
  ): Promise<RenameEntryResult> {
    return this.askFiles(root, worktreePath, hostRenameEntryResult, (rpc, ...folder) =>
      rpc.renameEntry(...folder, from, to),
    )
  }

  /** Moves entries of a folder there to the computer's Trash. */
  trashEntries(
    root: string,
    worktreePath: string | null,
    entries: string[],
  ): Promise<TrashEntriesResult> {
    return this.askFiles(root, worktreePath, hostTrashEntriesResult, (rpc, ...folder) =>
      rpc.trashEntries(...folder, entries),
    )
  }

  /**
   * The New Worktree dialog's options for a project there, made from the
   * worktree at `from`, if any.
   */
  async newWorktreeOptions(root: string, from?: string): Promise<NewWorktreeOptionsResult> {
    const projectRoot = this.ownPath(root)
    const source = from === undefined ? null : this.ownPath(from)
    if (projectRoot === null || (from !== undefined && source === null)) {
      return { ok: false, message: 'Invalid project.' }
    }
    return this.ask(
      hostNewWorktreeOptionsResult,
      (rpc) => rpc.newWorktreeOptions(projectRoot, source),
      failedWith,
    )
  }

  /** The submodules of the repositories of a project there that a new worktree would take. */
  async worktreeSubmodules(
    root: string,
    participants: Array<{ relativePath: string; base: string }>,
  ): Promise<string[]> {
    const projectRoot = this.ownPath(root)
    if (projectRoot === null) return []
    return this.ask(
      hostSubmodules,
      (rpc) => rpc.worktreeSubmodules(projectRoot, participants),
      (): string[] => [],
    )
  }

  /** Creates a worktree of a project there, with a saved session of the agent picked in it. */
  async createWorktree(request: CreateWorktreeRequest): Promise<CreateWorktreeResult> {
    const projectRoot = this.ownPath(request.projectRoot)
    if (projectRoot === null) return { ok: false, reason: 'invalid', message: 'Invalid request.' }
    const answer = await this.ask(
      hostCreateWorktreeResult,
      (rpc) => rpc.createWorktree({ ...request, projectRoot }),
      creationFailedWith,
    )
    if (!answer.ok) return answer
    // The computer listed the session before it answered, unless it was taken for another's.
    const session = this.savedSessions.find((known) => known.id === answer.session.id)
    if (!session) return creationFailedWith(this.unreadable())
    return { ...answer, path: this.windowPath(answer.path), session }
  }

  /** Removes a worktree there whose folder is missing, as its Remove does there. */
  async removeWorktree(root: string, worktreePath: string): Promise<RemoveWorktreeResult> {
    const projectRoot = this.ownPath(root)
    const worktree = this.ownPath(worktreePath)
    if (projectRoot === null || worktree === null) return { ok: false, message: 'Invalid request.' }
    return this.ask(
      hostDeleteResult,
      (rpc) => rpc.removeWorktree(projectRoot, worktree),
      failedWith,
    )
  }

  /**
   * Merges a worktree there, as Merge does there: its agent's session there
   * that runs is sent the request, or this window is to start the saved
   * session there whose agent merges it.
   */
  async mergeWorktree(
    root: string,
    worktreePath: string,
    agentId: string | null,
  ): Promise<MergeWorktreeResult> {
    const projectRoot = this.ownPath(root)
    const worktree = this.ownPath(worktreePath)
    if (projectRoot === null || worktree === null) return { ok: false, message: 'Invalid request.' }
    const answer = await this.ask(
      hostMergeWorktreeResult,
      (rpc) => rpc.mergeWorktree(projectRoot, worktree, agentId),
      failedWith,
    )
    if (!answer.ok) return answer
    // The computer listed the session before it answered, unless it was taken for another's.
    if (answer.merge === 'sent') {
      return this.sessions.has(answer.sessionId) ? answer : failedWith(this.unreadable())
    }
    const session = this.savedSessions.find((known) => known.id === answer.session.id)
    return session ? { ok: true, merge: 'start', session } : failedWith(this.unreadable())
  }

  /** Whether deleting a worktree there would lose work, as Delete asks there. */
  async worktreeLosses(root: string, worktreePath: string): Promise<WorktreeLossesResult> {
    const projectRoot = this.ownPath(root)
    const worktree = this.ownPath(worktreePath)
    if (projectRoot === null || worktree === null) return { ok: false, message: 'Invalid request.' }
    return this.ask(
      hostWorktreeLossesResult,
      (rpc) => rpc.worktreeLosses(projectRoot, worktree),
      failedWith,
    )
  }

  /** Deletes a worktree there, as Delete does there. */
  async deleteWorktree(
    root: string,
    worktreePath: string,
    discard: boolean,
  ): Promise<DeleteWorktreeResult> {
    const projectRoot = this.ownPath(root)
    const worktree = this.ownPath(worktreePath)
    if (projectRoot === null || worktree === null) return deletionFailedWith('Invalid request.')
    return this.ask(
      hostDeleteWorktreeResult,
      (rpc) => rpc.deleteWorktree(projectRoot, worktree, discard),
      deletionFailedWith,
    )
  }

  /**
   * Sends an issue of a project there to an agent there, in a new worktree
   * on the issue's branch, as its Send does there.
   */
  async sendIssueToAgent(
    root: string,
    issueId: number,
    agentId: string,
  ): Promise<SendIssueToAgentResult> {
    const projectRoot = this.ownPath(root)
    const issue = this.issues.ownId(issueId)
    if (projectRoot === null || issue === null) {
      return { ok: false, reason: 'invalid', message: 'Invalid request.' }
    }
    const answer = await this.ask(
      hostSendIssueResult,
      (rpc) => rpc.sendIssueToAgent(projectRoot, issue, agentId),
      creationFailedWith,
    )
    if (!answer.ok) return answer
    // The computer listed the session before it answered, unless it was taken for another's.
    const session = this.savedSessions.find((known) => known.id === answer.session.id)
    if (!session) return creationFailedWith(this.unreadable())
    return { ...answer, path: this.windowPath(answer.path), session }
  }

  private notConnected(): string {
    return messages().computers.notConnected(this.options.name())
  }

  private unreadable(): string {
    return messages().computers.unreadableAnswer(this.options.name())
  }

  /** What a call that failed says: the connection closed, or the call took too long. */
  private failed(error: unknown): string {
    if (this.rpc === null) return messages().computers.connectionToClosed(this.options.name())
    return error instanceof Error ? error.message : String(error)
  }

  /** A path of the computer's as the window knows it. */
  private windowPath(path: string): string {
    return remotePath(this.computerId, path)
  }

  private session(session: HostSession): SessionInfo {
    return {
      ...session,
      projectRoot: this.windowPath(session.projectRoot),
      worktreePath: session.worktreePath === null ? null : this.windowPath(session.worktreePath),
      // The computer's issues are not this one's.
      issueId: null,
    }
  }

  private savedSession(saved: HostSavedSession): SavedSessionInfo {
    return {
      ...saved,
      folder: this.windowPath(saved.folder),
      projectRoot: this.windowPath(saved.projectRoot),
      worktreePath: saved.worktreePath === null ? null : this.windowPath(saved.worktreePath),
    }
  }

  private chat(chat: HostChat): ChatInfo {
    return { ...chat, folder: this.windowPath(chat.folder) }
  }

  private archivedSession(entry: HostArchivedSession): ArchivedSessionInfo {
    return {
      ...entry,
      folder: this.windowPath(entry.folder),
      projectRoot: entry.projectRoot === null ? null : this.windowPath(entry.projectRoot),
      worktreePath: entry.worktreePath === null ? null : this.windowPath(entry.worktreePath),
    }
  }

  private worktree(worktree: HostWorktree): WorktreeInfo {
    return {
      ...worktree,
      path: this.windowPath(worktree.path),
      // As the window knows the computer's issues.
      issueId: worktree.issueId === null ? null : remoteId(this.slot, worktree.issueId),
    }
  }

  /** Whether the window takes what comes for a session: one it knows, or is starting. */
  private follows(id: unknown): id is string {
    return typeof id === 'string' && this.hasSession(id)
  }

  private takeListed(value: unknown): void {
    const parsed = hostState.safeParse(value)
    if (!parsed.success) {
      console.error('Another computer listed what Hoot cannot read:', parsed.error)
      return
    }
    const state = parsed.data
    const { events } = this.options
    // First what the sessions' rows go below and are named after.
    this.takeSavedSessions(state.savedSessions)
    this.takeChats(state.chats)
    this.takeArchived(state.archived)
    const roots = new Set<string>()
    for (const [root, worktrees] of byRoot(state.worktrees)) {
      roots.add(this.windowPath(root))
      this.takeWorktrees(root, worktrees)
    }
    for (const root of this.worktrees.keys()) {
      if (roots.has(root)) continue
      this.worktrees.delete(root)
      events.worktreesChanged(root, [])
    }
    this.folders.clear()
    for (const [root, folder] of byRoot(state.projectFolders)) this.takeFolder(root, folder)
    this.takeAgents(state.agents)
    const listed = new Map<string, SessionInfo>()
    for (const session of readable(hostSession, state.sessions)) {
      if (!this.options.taken(session.id)) listed.set(session.id, this.session(session))
    }
    for (const id of this.sessions.keys()) {
      if (listed.has(id)) continue
      this.sessions.delete(id)
      events.sessionClosed(id)
    }
    const added: SessionInfo[] = []
    const reconnected: SessionInfo[] = []
    for (const [id, session] of listed) {
      const known = this.sessions.has(id)
      this.sessions.set(id, session)
      if (this.kept.has(id)) reconnected.push(session)
      // Told of since the connection came up.
      else if (known) events.sessionUpdated(session)
      else if (!this.starting.has(id)) added.push(session)
    }
    this.kept = new Set()
    if (added.length > 0) events.sessionsAdded(added)
    if (reconnected.length > 0) events.sessionsReconnected(reconnected)
  }

  private takeData(id: unknown, data: unknown, seq: unknown): void {
    if (!this.follows(id) || typeof data !== 'string') return
    const sequence =
      typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 0 ? seq : undefined
    this.options.events.sessionData(id, data, sequence)
  }

  private takeUpdated(value: unknown): void {
    const parsed = hostSession.safeParse(value)
    if (!parsed.success || !this.follows(parsed.data.id)) return
    const session = this.session(parsed.data)
    if (this.sessions.has(session.id)) this.sessions.set(session.id, session)
    this.options.events.sessionUpdated(session)
  }

  private takeHookEvent(id: unknown, value: unknown): void {
    if (!this.follows(id)) return
    const parsed = hostHookEvent.safeParse(value)
    if (parsed.success) this.options.events.sessionHookEvent(id, parsed.data)
  }

  private takeAdded(value: unknown): void {
    const parsed = hostList.safeParse(value)
    if (!parsed.success) return
    const added: SessionInfo[] = []
    for (const info of readable(hostSession, parsed.data)) {
      const start = this.starting.get(info.id)
      if (this.sessions.has(info.id) || start?.closed || this.options.taken(info.id)) continue
      const session = this.session(info)
      this.sessions.set(info.id, session)
      // The window has the one it is starting.
      if (start === undefined) added.push(session)
    }
    if (added.length > 0) this.options.events.sessionsAdded(added)
  }

  private takeClosed(value: unknown): void {
    const parsed = hostSessionId.safeParse(value)
    if (!parsed.success) return
    const id = parsed.data
    const start = this.starting.get(id)
    if (start) start.closed = true
    if (this.sessions.delete(id) || start) this.options.events.sessionClosed(id)
  }

  private takeRenamed(id: unknown, name: unknown): void {
    if (typeof id !== 'string' || !this.sessions.has(id)) return
    const parsed = customName.safeParse(name)
    if (parsed.success) this.options.events.sessionRenamed(id, parsed.data)
  }

  private takeResized(id: unknown, cols: unknown, rows: unknown): void {
    if (!this.follows(id)) return
    const parsedCols = terminalDimension.safeParse(cols)
    const parsedRows = terminalDimension.safeParse(rows)
    if (parsedCols.success && parsedRows.success) {
      this.options.events.sessionResized(id, parsedCols.data, parsedRows.data)
    }
  }

  private takeSavedSessions(value: unknown): void {
    const parsed = hostList.safeParse(value)
    if (!parsed.success) return
    this.savedSessions = readable(hostSavedSession, parsed.data)
      .filter((saved) => !this.options.taken(saved.id))
      .map((saved) => this.savedSession(saved))
    this.options.events.savedSessionsChanged()
  }

  private takeChats(value: unknown): void {
    const parsed = hostList.safeParse(value)
    if (!parsed.success) return
    this.chats = readable(hostChat, parsed.data)
      .filter((chat) => !this.options.taken(chat.id))
      .map((chat) => this.chat(chat))
    this.options.events.chatsChanged()
  }

  private takeArchived(value: unknown): void {
    const parsed = hostList.safeParse(value)
    if (!parsed.success) return
    this.archived = readable(hostArchivedSession, parsed.data)
      .filter((entry) => !this.options.taken(entry.id))
      .map((entry) => this.archivedSession(entry))
    this.options.events.archivedChanged()
  }

  private takeWorktrees(root: unknown, value: unknown): void {
    const parsedRoot = hostPath.safeParse(root)
    const parsed = hostList.safeParse(value)
    if (!parsedRoot.success || !parsed.success) return
    const windowRoot = this.windowPath(parsedRoot.data)
    const worktrees = readable(hostWorktree, parsed.data).map((worktree) => this.worktree(worktree))
    this.worktrees.set(windowRoot, worktrees)
    this.options.events.worktreesChanged(windowRoot, worktrees)
  }

  private takeRemovedWorktrees(root: unknown, value: unknown): void {
    const parsedRoot = hostPath.safeParse(root)
    const parsed = z.array(hostPath).max(10_000).safeParse(value)
    if (!parsedRoot.success || !parsed.success) return
    this.options.events.worktreesRemoved(
      this.windowPath(parsedRoot.data),
      parsed.data.map((path) => this.windowPath(path)),
    )
  }

  private takeFolder(root: unknown, value: unknown): void {
    const parsedRoot = hostPath.safeParse(root)
    const parsed = hostProjectFolder.safeParse(value)
    if (!parsedRoot.success || !parsed.success) return
    const windowRoot = this.windowPath(parsedRoot.data)
    this.folders.set(windowRoot, parsed.data)
    this.options.events.projectFolderChanged(windowRoot, parsed.data)
  }

  private takeFilesChanged(folder: unknown, entry: unknown): void {
    const parsedFolder = hostPath.safeParse(folder)
    const parsedEntry = hostEntryPath.safeParse(entry)
    if (!parsedFolder.success || !parsedEntry.success) return
    this.options.events.filesChanged(this.windowPath(parsedFolder.data), parsedEntry.data)
  }

  private takeAgents(value: unknown): void {
    const parsed = hostAgents.safeParse(value)
    if (!parsed.success) return
    this.agents = parsed.data === null ? null : readable(hostAgent, parsed.data)
    this.options.events.agentsChanged()
  }
}
