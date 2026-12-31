import { EventEmitter } from 'node:events'
import os from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { programName } from '../../pty-host/program-name'
import { stopsAtRest, type HookEventReport } from '../../shared/hoot-cli'
import { messages } from '../../shared/i18n/messages'
import type { StartSessionRequest } from '../../shared/ipc'
import type {
  CodexServer,
  OpenCodeAttachment,
  PtySessionMetadata,
  PtySessionRecord,
  PtySessionSnapshot,
  PtySpawnRequest,
  SessionSnapshot,
} from '../../shared/pty-protocol'
import { isNormalExit, type SessionExit, type SessionInfo } from '../../shared/session'
import type { ToolId } from '../../shared/tools'
import type { Env } from '../env/env'
import type { AgentLaunch, ChatLaunch, SentIssue } from './launch'

export interface SessionLaunch {
  file: string
  args: string[]
  env: Env
  /**
   * Removes what the launch made for the session, such as the file of the
   * issue it sends, once the session's process has ended or did not start.
   */
  cleanup?: () => void
  /**
   * Files or folders handed to the detached pty host daemon so it can remove
   * them when the session exits even if Hoot is closed.
   */
  cleanupPaths?: string[]
  /** See `PtySessionMetadata.resourcesKey`. */
  resourcesKey?: string | null
  /** Whether the agent is sent a first message that gives it work, which it starts on once ready. */
  sendsFirstMessage?: boolean
  /** The app server of a Codex session's own, for one that has one. */
  codexServer?: CodexServer
  /** The server of Hoot's an OpenCode session is attached to, for one that is. */
  openCodeServer?: OpenCodeAttachment
  /** See `PtySessionMetadata.chatView`. */
  chatView?: true
}

/** The subset of the pty host client the session manager depends on. */
export interface PtyHost {
  spawn(request: PtySpawnRequest): Promise<number>
  write(id: string, data: string, binary: boolean): void
  resize(id: string, cols: number, rows: number): void
  kill(id: string, signal: string): void
  updateMeta?(
    id: string,
    patch: Partial<Pick<PtySessionMetadata, 'providerId' | 'customName'>>,
  ): void
  noteUnread?(id: string, unread: boolean): void
  agentRested?(id: string, stoppedAt: number): void
  snapshot?(id: string): Promise<PtySessionSnapshot | null>
  remove?(id: string): void
  on(event: 'data', listener: (id: string, data: string, seq?: number) => void): unknown
  on(event: 'exit', listener: (id: string, exitCode: number, signal: number) => void): unknown
  on(event: 'pid', listener: (id: string, pid: number) => void): unknown
  on(event: 'program', listener: (id: string, name: string) => void): unknown
  on(event: 'hook-event', listener: (id: string, report: HookEventReport) => void): unknown
  on(event: 'host-exit', listener: (code: number, expected: boolean) => void): unknown
}

export interface SessionManagerOptions {
  host: PtyHost
  /**
   * Decides what a session runs in its working directory, given the issue it
   * sends Claude Code, if any, the conversation it continues, the agent it
   * starts, the session's id, and the root of its project.
   */
  resolveLaunch(
    toolId: ToolId,
    cwd: string,
    issue: SentIssue | null,
    chat: ChatLaunch | null,
    agent: AgentLaunch | null,
    sessionId: string,
    projectRoot: string,
  ): Promise<SessionLaunch>
  /** Sends a signal to a process group; replaceable for tests. */
  signalProcessGroup?: (pid: number, signal: NodeJS.Signals) => void
  /** How long to wait for a process to exit after SIGHUP before using SIGKILL. */
  killTimeoutMs?: number
}

export class SessionError extends Error {}

interface SessionRecord {
  info: SessionInfo
  /** True until the session's process has been started. */
  starting: boolean
  /** Settles once the start has finished, whether or not the process started. */
  started: Promise<void>
  pid: number | null
  /** Set once the session is being closed; settles when it is gone. */
  closing: Promise<void> | null
  exitWaiters: Array<() => void>
  /** The launch's cleanup, until it has run. */
  cleanup: (() => void) | null
  /** User-given custom name for sessions that are no saved session's, synced with the daemon. */
  customName: string | null
  /** When the session was created (ms since Unix epoch). */
  createdAt: number
  /** True for a restored session until the renderer reads its initial snapshot. */
  awaitingInitialSnapshot: boolean
  /** Hook events received while no window was attached, delivered on first snapshot. */
  pendingUiHookEvents: HookEventReport[]
  /** See `PtySessionMetadata.resourcesKey`. */
  resourcesKey: string | null
  /** See `PtySpawnRequest.cleanupPaths`. */
  cleanupPaths: string[]
  /** See `PtySessionMetadata.codexServer`. */
  codexServer: CodexServer | null
  /** See `PtySessionMetadata.openCodeServer`. */
  openCodeServer: OpenCodeAttachment | null
}

/** Summary returned by `SessionManager.restore`. */
export interface RestoredSessions {
  /** The sessions taken in, which the window does not know yet, oldest first. */
  added: SessionInfo[]
}

export function signalName(signal: number): string {
  const entry = Object.entries(os.constants.signals).find(([, value]) => value === signal)
  return entry ? entry[0] : `signal ${signal}`
}

function defaultSignalProcessGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal)
  } catch {
    // The group no longer exists.
  }
}

/**
 * Tracks every session Hoot runs: starting each one, routing its input and
 * output and the events of the hooks of its Claude Code or Codex, or of the
 * plugin of its OpenCode, following the program in the foreground of a
 * Terminal session's terminal, ending its process when it is closed or Hoot
 * quits, and marking the running ones ended when the pty host stops.
 * `started` reports a session whose process started, unless it is being
 * closed already; `updated` reports a change to a session that started;
 * `closed` reports such a session once it is gone: closed, or forgotten
 * with its worktree or project.
 */
export class SessionManager extends EventEmitter<{
  data: [id: string, data: string, seq?: number]
  input: [id: string, data: string]
  started: [session: SessionInfo]
  updated: [session: SessionInfo]
  'hook-event': [id: string, report: HookEventReport]
  /** The name the user gave a session changed (see `setCustomName`). */
  renamed: [id: string, customName: string | null]
  closed: [session: SessionInfo]
  /** Sessions taken in from the background pty host (see `restore`), oldest first. */
  restored: [sessions: SessionInfo[]]
}> {
  /** In the order the sessions were started. */
  private readonly records = new Map<string, SessionRecord>()
  private readonly killTimeoutMs: number
  private readonly signalProcessGroup: (pid: number, signal: NodeJS.Signals) => void

  constructor(private readonly options: SessionManagerOptions) {
    super()
    this.killTimeoutMs = options.killTimeoutMs ?? 2_000
    this.signalProcessGroup = options.signalProcessGroup ?? defaultSignalProcessGroup
    options.host.on('data', (id, data, seq) => {
      if (this.records.has(id)) this.emit('data', id, data, seq)
    })
    options.host.on('exit', (id, exitCode, signal) => {
      this.markExited(id, {
        code: signal > 0 ? null : exitCode,
        signal: signal > 0 ? signalName(signal) : null,
        abnormal: false,
      })
    })
    options.host.on('pid', (id, pid) => {
      const record = this.records.get(id)
      if (record && pid > 0) record.pid = pid
    })
    options.host.on('program', (id, name) => this.setProgram(id, name))
    options.host.on('hook-event', (id, report) => this.reportHookEvent(id, report))
    options.host.on('host-exit', (_code, expected) => {
      if (!expected) this.handleHostExit()
    })
  }

  /** Total sessions tracked (running plus unclosed ended sessions). */
  totalCount(): number {
    return this.records.size
  }

  /** Whether Hoot tracks a session with this id. */
  knows(id: string): boolean {
    return this.records.has(id)
  }

  /** The files and folders the sessions still running will remove when they end. */
  activeCleanupPaths(): Set<string> {
    const paths = new Set<string>()
    for (const record of this.records.values()) {
      if (isRunning(record)) for (const target of record.cleanupPaths) paths.add(target)
    }
    return paths
  }

  /** The staged runtimes the environments of the sessions still running name. */
  resourcesKeys(): Set<string> {
    const keys = new Set<string>()
    for (const record of this.records.values()) {
      if (isRunning(record) && record.resourcesKey !== null) keys.add(record.resourcesKey)
    }
    return keys
  }

  /**
   * Takes in the sessions the background pty host daemon holds as Hoot
   * attaches to it: as Hoot starts or restarts after an update, every one;
   * as it attaches again after the connection failed, those it knows are
   * brought up to date, ending those the daemon ended or no longer has. One
   * an earlier Hoot started for a chat is ended instead (see `endChat`).
   */
  restore(daemonSessions: readonly PtySessionRecord[]): RestoredSessions {
    const byId = new Map(daemonSessions.map((daemon) => [daemon.id, daemon]))
    for (const record of this.records.values()) {
      // One still starting may not have reached the daemon yet.
      if (record.starting || record.info.status !== 'running') continue
      const daemon = byId.get(record.info.id)
      if (daemon === undefined) {
        this.markExited(record.info.id, { code: null, signal: null, abnormal: true })
        continue
      }
      if (daemon.pid > 0) record.pid = daemon.pid
      for (const report of daemon.bufferedHookEvents) this.reportHookEvent(daemon.id, report)
      if (daemon.status === 'exited' && daemon.exit !== null) {
        this.markExited(daemon.id, exitOf(daemon.exit))
      }
    }

    const added: SessionInfo[] = []
    const pendingNormalExits: Array<{
      id: string
      record: SessionRecord
      hookEvents: HookEventReport[]
    }> = []

    for (const daemon of daemonSessions) {
      if (!daemon.meta || this.records.has(daemon.id)) continue
      const meta = daemon.meta
      if (meta.chatId !== null) {
        void this.endChat(daemon.id)
        continue
      }
      const exit: SessionExit | null =
        daemon.status === 'exited' && daemon.exit !== null ? exitOf(daemon.exit) : null
      const program =
        meta.toolId === 'shell' && daemon.program !== null ? programName(daemon.program) : null
      const info: SessionInfo = {
        id: daemon.id,
        projectRoot: meta.projectRoot,
        worktreePath: meta.worktreePath,
        savedSessionId: meta.savedSessionId,
        toolId: meta.toolId,
        providerId: meta.providerId,
        issueId: meta.issueId,
        status: daemon.status,
        exit,
        program: program === '' ? null : program,
        ...((meta.codexServer || meta.openCodeServer || meta.chatView) && { chatView: true }),
      }
      const record: SessionRecord = {
        info,
        starting: false,
        started: Promise.resolve(),
        pid: daemon.pid > 0 ? daemon.pid : null,
        closing: null,
        exitWaiters: [],
        cleanup: null,
        customName: meta.customName ?? null,
        createdAt: meta.createdAt,
        awaitingInitialSnapshot: true,
        pendingUiHookEvents: [...daemon.bufferedHookEvents],
        resourcesKey: meta.resourcesKey ?? null,
        cleanupPaths: [...daemon.cleanupPaths],
        codexServer: meta.codexServer ?? null,
        openCodeServer: meta.openCodeServer ?? null,
      }

      if (daemon.status === 'exited' && exit !== null && isNormalExit(exit)) {
        pendingNormalExits.push({
          id: daemon.id,
          record,
          hookEvents: daemon.bufferedHookEvents,
        })
        continue
      }

      this.records.set(daemon.id, record)
      added.push({ ...info })
      // Deliver buffered hook events to main-process listeners (e.g. ChatManager)
      // while keeping them queued in `pendingUiHookEvents` for the window.
      if (meta.toolId !== 'shell') {
        for (const report of daemon.bufferedHookEvents) {
          this.emit('hook-event', daemon.id, report)
        }
      }
      // One that ended while Hoot was away, which the window keeps showing:
      // its saved session reads what its run did.
      if (exit !== null) this.emit('updated', { ...info })
    }

    // Reconcile sessions that exited normally while Hoot was closed, then drop them.
    for (const { id, record, hookEvents } of pendingNormalExits) {
      this.records.set(id, record)
      if (record.info.toolId !== 'shell') {
        for (const report of hookEvents) this.emit('hook-event', id, report)
      }
      this.emit('updated', { ...record.info })
      this.records.delete(id)
      this.options.host.remove?.(id)
    }

    if (added.length > 0)
      this.emit(
        'restored',
        added.map((info) => ({ ...info })),
      )
    return { added }
  }

  /**
   * Returns a serialized terminal snapshot (plus restored metadata and any
   * hook events queued before the window attached) for a session. With
   * `keep`, as for another computer's window, the hook events stay queued
   * for this computer's.
   */
  async getSnapshot(id: string, keep = false): Promise<SessionSnapshot | null> {
    const record = this.records.get(id)
    if (!record || record.starting) return null
    const snapshot = await this.options.host.snapshot?.(id)
    if (!snapshot) return null
    if (!keep) record.awaitingInitialSnapshot = false
    const queued = keep ? [...record.pendingUiHookEvents] : record.pendingUiHookEvents.splice(0)
    const hookEvents = queued.length > 0 ? queued : undefined
    return {
      ...snapshot,
      customName: record.customName,
      createdAt: record.createdAt,
      ...(hookEvents ? { hookEvents } : {}),
    }
  }

  /**
   * Notes whether the window has the session's program as having finished
   * something the user has not viewed since, so that a window that takes the
   * session over shows it so too (see `PtySessionSnapshot.unread`).
   */
  noteUnread(id: string, unread: boolean): void {
    if (this.records.has(id)) this.options.host.noteUnread?.(id, unread)
  }

  /** Updates the user-given name for a session that is no saved session's, so it survives reconnects. */
  setCustomName(id: string, customName: string | null): void {
    const record = this.records.get(id)
    if (!record || record.customName === customName) return
    record.customName = customName
    this.options.host.updateMeta?.(id, { customName })
    this.emit('renamed', id, customName)
  }

  /** The sessions whose process has started, oldest first. */
  list(): SessionInfo[] {
    return [...this.records.values()]
      .filter((record) => !record.starting)
      .map((record) => ({ ...record.info }))
  }

  /**
   * How many sessions are starting or running, other than those being
   * closed: the window no longer shows them, and their processes end anyway.
   */
  runningCount(): number {
    return [...this.records.values()].filter(
      (record) => isRunning(record) && record.closing === null,
    ).length
  }

  /** The ids of a tool's sessions that are starting or running. */
  runningIdsOf(toolId: ToolId): string[] {
    return [...this.records.values()]
      .filter((record) => record.info.toolId === toolId && isRunning(record))
      .map((record) => record.info.id)
  }

  hasRunningSession(): boolean {
    return this.runningCount() > 0
  }

  /**
   * The root of the project of a session that is starting, running, or has
   * ended without being closed; `null` for any other id.
   */
  projectRootOf(id: string): string | null {
    return this.records.get(id)?.info.projectRoot ?? null
  }

  /**
   * The folder a session runs in: its worktree, or its project's root, for
   * a session `projectRootOf` gives a root of; `null` for any other id.
   */
  folderOf(id: string): string | null {
    const info = this.records.get(id)?.info
    return info === undefined ? null : (info.worktreePath ?? info.projectRoot)
  }

  /**
   * Records that a running session's agent went on with another provider, as
   * OpenCode's `/models` can switch to.
   */
  setProvider(id: string, providerId: string): void {
    const record = this.records.get(id)
    if (!record || record.info.providerId === providerId) return
    record.info = { ...record.info, providerId }
    this.options.host.updateMeta?.(id, { providerId })
    if (!record.starting) this.emit('updated', { ...record.info })
  }

  /** The tool a session runs, while Hoot knows the session; `null` for any other id. */
  toolIdOf(id: string): ToolId | null {
    return this.records.get(id)?.info.toolId ?? null
  }

  /** The provider a session runs on, while Hoot knows the session; `null` for none or unknown. */
  providerIdOf(id: string): string | null {
    return this.records.get(id)?.info.providerId ?? null
  }

  /** The app server of a Codex session's own (see `CodexServer`); `null` for any other session. */
  codexServerOf(id: string): CodexServer | null {
    return this.records.get(id)?.codexServer ?? null
  }

  /** The server of Hoot's an OpenCode session is attached to; `null` for any other session. */
  openCodeServerOf(id: string): OpenCodeAttachment | null {
    return this.records.get(id)?.openCodeServer ?? null
  }

  /** The saved session whose agent the session runs, if any. */
  savedSessionIdOf(id: string): string | null {
    return this.records.get(id)?.info.savedSessionId ?? null
  }

  /** Whether a session of the project, in its main worktree or any other, is starting or running. */
  isRunningIn(projectRoot: string): boolean {
    return [...this.records.values()].some(
      (record) => record.info.projectRoot === projectRoot && isRunning(record),
    )
  }

  /**
   * Whether a session of a project's worktree is open: starting, running, or
   * ended without being closed, as its tab stays.
   */
  hasOpenIn(projectRoot: string, worktreePath: string): boolean {
    return [...this.records.values()].some(
      (record) =>
        record.info.projectRoot === projectRoot && record.info.worktreePath === worktreePath,
    )
  }

  /**
   * Closes the open sessions of a project's worktree (see `hasOpenIn`), as
   * before a worktree that is gone is removed: settles once their processes
   * have ended.
   */
  async closeIn(projectRoot: string, worktreePath: string): Promise<void> {
    const ids = [...this.records.values()]
      .filter(
        (record) =>
          record.info.projectRoot === projectRoot && record.info.worktreePath === worktreePath,
      )
      .map((record) => record.info.id)
    await Promise.all(ids.map((id) => this.close(id)))
  }

  /**
   * Closes the sessions of a tool that are starting or running, as before
   * the program they run is uninstalled: settles once their processes have
   * ended.
   */
  async closeAllOf(toolId: ToolId): Promise<void> {
    await Promise.all(this.runningIdsOf(toolId).map((id) => this.close(id)))
  }

  /**
   * Closes the sessions of a saved session, by its id, whether they are
   * starting, running or ended, as before it is archived or deleted: settles
   * once their processes have ended.
   */
  async closeOf(chatId: string): Promise<void> {
    const ids = [...this.records.values()]
      .filter((record) => record.info.savedSessionId === chatId)
      .map((record) => record.info.id)
    await Promise.all(ids.map((id) => this.close(id)))
  }

  /**
   * Whether a session of a saved session, by its id, is starting or running,
   * other than one being closed.
   */
  runsOf(chatId: string): boolean {
    return [...this.records.values()].some(
      (record) =>
        record.info.savedSessionId === chatId && isRunning(record) && record.closing === null,
    )
  }

  /**
   * Starts a session; `issue` is what it sends Claude Code when it starts
   * for the issue the request names.
   */
  async start(
    request: StartSessionRequest,
    issue: SentIssue | null = null,
    chat: ChatLaunch | null = null,
    agent: AgentLaunch | null = null,
  ): Promise<SessionInfo> {
    if (this.records.has(request.id)) throw new SessionError(messages().sessions.exists)
    const { promise: started, resolve: settle } = Promise.withResolvers<void>()
    const createdAt = Date.now()
    const record: SessionRecord = {
      info: {
        id: request.id,
        projectRoot: request.projectRoot,
        worktreePath: request.worktreePath,
        savedSessionId: request.savedSessionId ?? null,
        toolId: request.toolId,
        providerId: agent?.provider?.id ?? null,
        issueId: request.issueId,
        status: 'running',
        exit: null,
        program: null,
      },
      starting: true,
      started,
      pid: null,
      closing: null,
      exitWaiters: [],
      cleanup: null,
      customName: null,
      createdAt,
      awaitingInitialSnapshot: false,
      pendingUiHookEvents: [],
      resourcesKey: null,
      cleanupPaths: [],
      codexServer: null,
      openCodeServer: null,
    }
    this.records.set(request.id, record)
    // A session in a worktree runs in the worktree's root.
    const cwd = request.worktreePath ?? request.projectRoot
    try {
      const launch = await this.options.resolveLaunch(
        request.toolId,
        cwd,
        issue,
        chat,
        agent,
        request.id,
        request.projectRoot,
      )
      record.cleanup = launch.cleanup ?? null
      record.resourcesKey = launch.resourcesKey ?? null
      record.cleanupPaths = launch.cleanupPaths ?? []
      record.codexServer = launch.codexServer ?? null
      record.openCodeServer = launch.openCodeServer ?? null
      if (record.codexServer !== null || record.openCodeServer !== null || launch.chatView) {
        record.info = { ...record.info, chatView: true }
      }
      if (record.closing) throw new SessionError(messages().sessions.closedBeforeStart)
      try {
        const pid = await this.options.host.spawn({
          id: request.id,
          file: launch.file,
          args: launch.args,
          cwd,
          env: launch.env,
          cols: request.cols,
          rows: request.rows,
          reportProgram: request.toolId === 'shell',
          meta: {
            projectRoot: record.info.projectRoot,
            worktreePath: record.info.worktreePath,
            chatId: null,
            savedSessionId: record.info.savedSessionId,
            toolId: record.info.toolId,
            providerId: record.info.providerId,
            issueId: record.info.issueId,
            customName: record.customName,
            createdAt,
            resourcesKey: record.resourcesKey,
            ...(record.codexServer && { codexServer: record.codexServer }),
            ...(record.openCodeServer && { openCodeServer: record.openCodeServer }),
            ...(launch.chatView && { chatView: launch.chatView }),
          },
          ...(launch.cleanupPaths ? { cleanupPaths: launch.cleanupPaths } : {}),
        })
        // On Windows node-pty returns 0 until ConPTY connects and reports the real pid via `pid`.
        if (pid > 0) record.pid = pid
      } catch (error) {
        throw new SessionError(
          messages().sessions.couldNotStartIt(
            error instanceof Error ? error.message : String(error),
          ),
        )
      }
      record.starting = false
      // As it starts, also that its agent was sent a first message, which is not kept.
      const info: SessionInfo = {
        ...record.info,
        ...(launch.sendsFirstMessage === true && { sentFirstMessage: true }),
      }
      // Not one closed meanwhile, which is about to go.
      if (record.closing === null) this.emit('started', { ...info })
      this.emit('updated', info)
      return info
    } catch (error) {
      cleanUp(record)
      if (this.records.get(request.id) === record) this.records.delete(request.id)
      throw error
    } finally {
      settle()
    }
  }

  /**
   * Passes on an event of a hook of a running Claude Code or Codex session,
   * or of the plugin Hoot gives a running OpenCode session, in order with its
   * output: from what the session wrote before the event was reported, and
   * before what it writes after. A Terminal session's are none: an OpenCode
   * started there is not Hoot's. The end of a turn at rest (see
   * `stopsAtRest`) goes to the daemon too, for the screen it keeps.
   */
  reportHookEvent(id: string, report: HookEventReport): void {
    const record = this.records.get(id)
    if (
      record &&
      !record.starting &&
      record.info.status === 'running' &&
      record.info.toolId !== 'shell'
    ) {
      if (stopsAtRest(report)) this.options.host.agentRested?.(id, report.startedAt)
      if (record.awaitingInitialSnapshot) record.pendingUiHookEvents.push(report)
      this.emit('hook-event', id, report)
    }
  }

  write(id: string, data: string, binary: boolean): void {
    const record = this.records.get(id)
    if (record && !record.starting && record.info.status === 'running') {
      this.options.host.write(id, data, binary)
      // What the user types, for a saved session: the commands that leave its
      // conversation for another, for the name it shows.
      if (!binary && record.info.savedSessionId !== null) this.emit('input', id, data)
    }
  }

  resize(id: string, cols: number, rows: number): void {
    const record = this.records.get(id)
    if (record && !record.starting && record.info.status === 'running') {
      this.options.host.resize(id, cols, rows)
    }
  }

  /**
   * Closes a session: ends its process if it is still starting or running,
   * waits until the process has exited, and forgets the session.
   */
  close(id: string): Promise<void> {
    const record = this.records.get(id)
    if (!record) return Promise.resolve()
    record.closing ??= (async () => {
      // A process that is still starting is ended as soon as it runs.
      await record.started
      if (this.records.get(id) !== record) return
      if (record.info.status === 'running') await this.terminate(record)
      // Also when the process did not report its exit in time.
      cleanUp(record)
      this.drop(id, record)
    })()
    return record.closing
  }

  /** Forgets the ended sessions of a project that is removed from the list. */
  forgetProject(projectRoot: string): void {
    for (const [id, record] of this.records) {
      if (record.info.projectRoot === projectRoot && !isRunning(record)) this.drop(id, record)
    }
  }

  /** Forgets the ended sessions of a worktree that is removed. */
  forgetWorktree(worktreePath: string): void {
    for (const [id, record] of this.records) {
      if (record.info.worktreePath === worktreePath && !isRunning(record)) this.drop(id, record)
    }
  }

  /**
   * Ends the process of every running session, when Hoot quits. Sessions that
   * are still starting are ended as soon as their process runs.
   */
  async endAll(): Promise<void> {
    const ending = [...this.records.values()].map((record) => {
      const closed = this.close(record.info.id)
      return record.starting ? Promise.resolve() : closed
    })
    await Promise.all(ending)
  }

  /** Forgets a session, which is gone now. */
  private drop(id: string, record: SessionRecord): void {
    if (this.records.get(id) !== record) return
    this.records.delete(id)
    this.options.host.remove?.(id)
    this.emit('closed', { ...record.info })
  }

  /** Ends a running session's process group: SIGHUP first, then SIGKILL. */
  private async terminate(record: SessionRecord): Promise<void> {
    const id = record.info.id
    const exited = this.waitForExit(record)
    this.options.host.kill(id, 'SIGHUP')
    if (await this.within(exited, this.killTimeoutMs)) return
    this.options.host.kill(id, 'SIGKILL')
    if (record.pid) this.signalProcessGroup(record.pid, 'SIGKILL')
    await this.within(exited, this.killTimeoutMs)
  }

  /**
   * Ends a session the daemon kept from an earlier Hoot that started it for a
   * chat, which this one has none of: SIGHUP first, then SIGKILL, which does
   * nothing once its process has ended.
   */
  private async endChat(id: string): Promise<void> {
    this.options.host.kill(id, 'SIGHUP')
    await delay(this.killTimeoutMs)
    this.options.host.kill(id, 'SIGKILL')
    this.options.host.remove?.(id)
  }

  private waitForExit(record: SessionRecord): Promise<void> {
    if (record.info.status !== 'running') return Promise.resolve()
    return new Promise((resolve) => record.exitWaiters.push(resolve))
  }

  private async within(promise: Promise<void>, ms: number): Promise<boolean> {
    let done = false
    await Promise.race([promise.then(() => (done = true)), delay(ms)])
    return done
  }

  /**
   * Records the program in the foreground of a running Terminal session's
   * terminal, which the pty host reported: by its name (see `programName`).
   */
  private setProgram(id: string, reported: string): void {
    const record = this.records.get(id)
    if (!record || record.info.toolId !== 'shell' || record.info.status !== 'running') return
    const program = programName(reported)
    if (program === '' || program === record.info.program) return
    record.info = { ...record.info, program }
    // A session that is still starting reports it once the start completes.
    if (!record.starting) this.emit('updated', { ...record.info })
  }

  private markExited(id: string, exit: SessionExit): void {
    const record = this.records.get(id)
    if (!record || record.info.status !== 'running') return
    record.info = { ...record.info, status: 'exited', exit }
    cleanUp(record)
    for (const resolve of record.exitWaiters.splice(0)) resolve()
    // A session that is still starting reports its state once the start completes.
    if (!record.starting) this.emit('updated', { ...record.info })
  }

  private handleHostExit(): void {
    for (const record of this.records.values()) {
      if (record.starting || record.info.status !== 'running') continue
      // The pty host owned the session's terminal. Make sure nothing it started
      // keeps running without it.
      if (record.pid) {
        const pid = record.pid
        this.signalProcessGroup(pid, 'SIGHUP')
        setTimeout(() => this.signalProcessGroup(pid, 'SIGKILL'), this.killTimeoutMs).unref()
      }
      this.markExited(record.info.id, { code: null, signal: null, abnormal: true })
    }
  }
}

/** How a session the daemon saw end ended, as Hoot tells it. */
function exitOf(exit: { exitCode: number; signal: number }): SessionExit {
  return {
    code: exit.signal > 0 ? null : exit.exitCode,
    signal: exit.signal > 0 ? signalName(exit.signal) : null,
    abnormal: false,
  }
}

function isRunning(record: SessionRecord): boolean {
  return record.starting || record.info.status === 'running'
}

/** Runs the launch's cleanup once. A cleanup that fails leaves the session as it is. */
function cleanUp(record: SessionRecord): void {
  const cleanup = record.cleanup
  record.cleanup = null
  try {
    cleanup?.()
  } catch {
    // What it could not remove stays behind.
  }
}
