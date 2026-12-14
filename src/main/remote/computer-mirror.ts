import type { BirpcReturn } from 'birpc'
import { z } from 'zod'
import type { SavedSessionInfo } from '../../shared/chats'
import type { HookEventReport } from '../../shared/hoot-cli'
import type {
  CreateSavedSessionResult,
  DeleteChatResult,
  StartSessionRequest,
  StartSessionResult,
} from '../../shared/ipc'
import type { ProjectFolderInfo } from '../../shared/project-folders'
import type { SessionSnapshot } from '../../shared/pty-protocol'
import { parseRemotePath, remotePath, type RemoteAgent } from '../../shared/remote'
import type { SessionInfo } from '../../shared/session'
import type { WorktreeInfo } from '../../shared/worktrees'
import {
  hostAgent,
  hostAgents,
  hostCreateSavedResult,
  hostDeleteResult,
  hostHookEvent,
  hostList,
  hostPath,
  hostProjectFolder,
  hostSavedSession,
  hostSession,
  hostSessionId,
  hostSnapshot,
  hostStartResult,
  hostState,
  hostWorktree,
  terminalDimension,
  type ClientFunctions,
  type HostFunctions,
} from './remote-protocol'

type HostRpc = BirpcReturn<HostFunctions, ClientFunctions>

type HostSession = z.infer<typeof hostSession>
type HostSavedSession = z.infer<typeof hostSavedSession>
type HostWorktree = z.infer<typeof hostWorktree>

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

/** What this computer's window hears of another computer's projects. */
export interface MirrorEvents {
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
  worktreesChanged(root: string, worktrees: WorktreeInfo[]): void
  worktreesRemoved(root: string, paths: string[]): void
  projectFolderChanged(root: string, folder: ProjectFolderInfo): void
  agentsChanged(): void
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

/**
 * What this computer's window shows of another computer's projects, as that
 * computer lists it: its projects' sessions, their saved sessions, the
 * projects' worktrees and own folders, with each of its paths after the
 * prefix that tells it from this computer's (see `remotePath`); and the
 * agents a session there starts with. It stays while the connection is
 * down, so that the window keeps showing it, and what the computer lists
 * once it is back replaces it. What the window does with the computer's
 * sessions and saved sessions goes there, with the computer's own paths.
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
  /** By the root of each project, as the window knows it. */
  private readonly worktrees = new Map<string, WorktreeInfo[]>()
  /** By the root of each project, as the window knows it. */
  private readonly folders = new Map<string, ProjectFolderInfo>()
  /** See `RemoteComputer.agents`. */
  agents: RemoteAgent[] | null = null

  constructor(
    readonly computerId: string,
    private readonly options: ComputerMirrorOptions,
  ) {}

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
    worktreesChanged: (root, worktrees) => this.takeWorktrees(root, worktrees),
    worktreesRemoved: (root, paths) => this.takeRemovedWorktrees(root, paths),
    projectFolderChanged: (root, folder) => this.takeFolder(root, folder),
    agentsChanged: (agents) => this.takeAgents(agents),
  }

  /** The connection is up: what the computer lists next replaces what the window kept. */
  connected(rpc: HostRpc): void {
    this.rpc = rpc
    this.kept = new Set(this.sessions.keys())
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
    for (const root of this.worktrees.keys()) this.options.events.worktreesChanged(root, [])
    this.worktrees.clear()
    this.folders.clear()
  }

  listSessions(): SessionInfo[] {
    return [...this.sessions.values()]
  }

  listSavedSessions(): SavedSessionInfo[] {
    return this.savedSessions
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

  /** The computer's own path of a path the window gives, if it is one of the computer's. */
  ownPath(value: string): string | null {
    const parsed = parseRemotePath(value)
    return parsed?.computerId === this.computerId ? parsed.path : null
  }

  async startSession(request: StartSessionRequest): Promise<StartSessionResult> {
    const projectRoot = this.ownPath(request.projectRoot)
    const worktreePath = request.worktreePath === null ? null : this.ownPath(request.worktreePath)
    if (
      projectRoot === null ||
      (request.worktreePath !== null && worktreePath === null) ||
      (request.chatId ?? null) !== null ||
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

  private notConnected(): string {
    return `${this.options.name()} is not connected.`
  }

  private unreadable(): string {
    return `${this.options.name()} answered in a way this Hoot cannot read.`
  }

  /** What a call that failed says: the connection closed, or the call took too long. */
  private failed(error: unknown): string {
    if (this.rpc === null) return `The connection to ${this.options.name()} closed.`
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

  private worktree(worktree: HostWorktree): WorktreeInfo {
    return { ...worktree, path: this.windowPath(worktree.path) }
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

  private takeAgents(value: unknown): void {
    const parsed = hostAgents.safeParse(value)
    if (!parsed.success) return
    this.agents = parsed.data === null ? null : readable(hostAgent, parsed.data)
    this.options.events.agentsChanged()
  }
}
