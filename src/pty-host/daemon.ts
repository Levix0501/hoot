import { timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import net, { type Server, type Socket } from 'node:net'
import path from 'node:path'
import { createBirpc, type BirpcReturn } from 'birpc'
import type { IPty } from 'node-pty'
import { z } from 'zod'
import { REPORTED_EVENTS, stopsAtRest, type HookEventReport } from '../shared/hoot-cli'
import { readNdjson, writeNdjson } from './ndjson-stream'
import { deserializeRpcMessage, serializeRpcMessage } from './rpc-errors'
import {
  PTY_PROTOCOL_VERSION,
  type DaemonHookMessage,
  type DaemonHookReply,
  type PtyHostEvents,
  type PtyHostFunctions,
  type PtyHostHello,
  type PtySessionMetadata,
  type PtySessionRecord,
  type PtySpawnRequest,
} from '../shared/pty-protocol'
import { CONPTY_OPTIONS } from './conpty'
import { endWindowsSession } from './end-windows-session'
import { programName } from './program-name'
import { watchSessionPid } from './session-pid'
import { TerminalScreen } from './terminal-screen'

/** How often the foreground program is polled on Unix, matching VS Code's pty host. */
const PROGRAM_POLL_MS = 200

/** How long the daemon waits with no client and no sessions before exiting cleanly. */
const DEFAULT_IDLE_EXIT_MS = 10_000

/**
 * How long the daemon keeps sessions that have all ended while no Hoot is
 * attached, so that the next Hoot shows how they ended, before it exits.
 */
const DEFAULT_ORPHAN_EXIT_MS = 24 * 60 * 60 * 1_000

/** Maximum hook events buffered per session while no Hoot main process is attached. */
const MAX_BUFFERED_HOOK_EVENTS = 200

/** How long a forced shutdown waits for running sessions to exit before returning. */
const FORCE_SHUTDOWN_WAIT_MS = 2_000

const hookEventSchema = z.strictObject({
  event: z.enum(REPORTED_EVENTS),
  startedAt: z.number().finite(),
  subagent: z.boolean(),
  turn: z.string().min(1).nullable(),
  conversationId: z.string().min(1).nullable().optional(),
  source: z.string().min(1).nullable().optional(),
  reason: z.string().min(1).nullable().optional(),
  folder: z.string().min(1).nullable().optional(),
  provider: z.string().min(1).max(1_000).nullable().optional(),
  model: z.string().min(1).max(1_000).nullable().optional(),
  backgroundTasks: z.array(z.string().min(1).max(100)).max(100).nullable().optional(),
}) satisfies z.ZodType<HookEventReport>

const daemonHookMessageSchema = z.strictObject({
  type: z.literal('hoot-hook'),
  sessionId: z.string().min(1).max(100),
  report: hookEventSchema,
}) satisfies z.ZodType<DaemonHookMessage>

export interface PtyFactory {
  spawn(
    file: string,
    args: string[],
    options: {
      name: string
      cols: number
      rows: number
      cwd: string
      env: Record<string, string | undefined>
      encoding?: string | null
      useConptyDll?: boolean
    },
  ): IPty
}

export interface PtyHostDaemonOptions {
  /** Unix domain socket path or Windows named pipe to listen on. */
  socketPath: string
  /** Optional state file recording daemon PID, version, and socket path. */
  statePath?: string | null
  /** Hoot application version that launched this daemon. */
  appVersion: string
  /**
   * The secret a client sends before any remote call (see
   * `DaemonAuthMessage`), noted in the state file for the next Hoot.
   */
  token: string
  /** Staged runtime identifier on Windows, or `null` elsewhere. */
  runtimeKey?: string | null
  /** Node-pty implementation (replaceable for tests). */
  pty: PtyFactory
  /**
   * Ends a session's process and those it started, as `terminatePty` does by
   * default; replaceable for tests, whose sessions have no process of their
   * own, so that their pids reach no real one.
   */
  endProcess?: (child: IPty, signal: string) => void
  /** Idle exit delay when no client is connected and no sessions remain. */
  idleExitMs?: number
  /** Exit delay when no client is connected and every session has ended. */
  orphanExitMs?: number
  /** Called once the daemon has closed its server and cleaned up. */
  onStopped?: () => void
  platform?: NodeJS.Platform
}

interface DaemonSession {
  id: string
  pty: IPty | null
  screen: TerminalScreen
  /** True while a renderer xterm.js instance is live and answering VT queries. */
  rendererAttached: boolean
  pid: number
  status: 'running' | 'exited'
  exit: { exitCode: number; signal: number } | null
  program: string | null
  meta: PtySessionMetadata | null
  bufferedHookEvents: HookEventReport[]
  cleanupPaths: string[]
  stopWatchingPid: () => void
  stopReporting: () => void
  exitWaiters: Array<() => void>
}

interface AttachedClient {
  socket: Socket
  rpc: BirpcReturn<PtyHostEvents, PtyHostFunctions>
}

/** Removes Electron-as-Node variables before spawning a user shell or agent. */
function cleanSessionEnv(
  source: Record<string, string>,
  platform: NodeJS.Platform,
): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(source)) {
    const name = platform === 'win32' ? key.toUpperCase() : key
    if (name === 'ELECTRON_RUN_AS_NODE') continue
    env[key] = value
  }
  return env
}

/** Removes session temporary files or folders once the session's process ends. */
function runCleanupPaths(paths: string[]): void {
  for (const target of paths) {
    try {
      fs.rmSync(target, { recursive: true, force: true })
    } catch {
      // Leave behind what could not be removed.
    }
  }
}

/**
 * Checks whether another daemon is already accepting connections at `socketPath`.
 * Used on Unix before removing a stale socket file so concurrent startups
 * never unlink an active daemon's socket.
 */
function isSocketListening(socketPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.createConnection(socketPath)
    const done = (listening: boolean) => {
      probe.removeAllListeners()
      probe.destroy()
      resolve(listening)
    }
    probe.once('connect', () => done(true))
    probe.once('error', () => done(false))
    probe.setTimeout(500, () => done(false))
  })
}

/**
 * Detached background daemon that owns every node-pty session, keeps a
 * headless xterm.js state machine for each session so Hoot can reconnect after
 * closing or updating without losing output, buffers hook events received
 * while Hoot is away, and cleans up session temp files on exit.
 */
export class PtyHostDaemon {
  private readonly sessions = new Map<string, DaemonSession>()
  private readonly server: Server
  private readonly startedAt = Date.now()
  private readonly platform: NodeJS.Platform
  private readonly idleExitMs: number
  private readonly orphanExitMs: number
  private readonly sockets = new Set<Socket>()
  private activeClient: AttachedClient | null = null
  private idleTimer: NodeJS.Timeout | null = null
  private stopping = false
  private stopped = false

  constructor(private readonly options: PtyHostDaemonOptions) {
    this.platform = options.platform ?? process.platform
    this.idleExitMs = options.idleExitMs ?? DEFAULT_IDLE_EXIT_MS
    this.orphanExitMs = options.orphanExitMs ?? DEFAULT_ORPHAN_EXIT_MS
    this.server = net.createServer((socket) => this.handleConnection(socket))
  }

  /** Starts listening on `socketPath`. Returns `false` if another daemon already owns it. */
  async start(): Promise<boolean> {
    const { socketPath } = this.options
    const unix = this.platform !== 'win32'
    if (unix) {
      fs.mkdirSync(path.dirname(socketPath), { recursive: true })
      if (fs.existsSync(socketPath)) {
        if (await isSocketListening(socketPath)) return false
        fs.rmSync(socketPath, { force: true })
      }
    }
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(socketPath, () => {
        this.server.off('error', reject)
        resolve()
      })
    })
    if (unix) {
      try {
        fs.chmodSync(socketPath, 0o600)
      } catch {
        // Ignore if the platform does not support chmod on sockets.
      }
    }
    try {
      this.writeStateFile()
    } catch (error) {
      // Without its secret noted, no Hoot could control this daemon.
      await this.closeServer()
      throw error
    }
    this.scheduleIdleCheck()
    return true
  }

  /** Stops the daemon; with `force`, ends every running PTY session first. */
  async stop(force = false): Promise<void> {
    if (this.stopped) return
    if (!force && this.sessions.size > 0) return
    if (this.stopping) return
    this.stopping = true
    this.clearIdleTimer()
    await this.disposeSessions(force)
    await this.closeServer()
  }

  private async disposeSessions(force: boolean): Promise<void> {
    if (force) {
      const running = [...this.sessions.values()].filter((session) => session.status === 'running')
      const exits = running.map((session) => this.killAndWait(session))
      await Promise.race([
        Promise.allSettled(exits),
        new Promise<void>((resolve) => setTimeout(resolve, FORCE_SHUTDOWN_WAIT_MS)),
      ])
    }

    for (const session of this.sessions.values()) {
      session.stopWatchingPid()
      session.stopReporting()
      if (session.cleanupPaths.length > 0) {
        const paths = session.cleanupPaths.splice(0)
        runCleanupPaths(paths)
      }
      session.screen.dispose()
    }
    this.sessions.clear()
  }

  private async closeServer(): Promise<void> {
    if (this.stopped) return
    this.activeClient = null
    for (const socket of this.sockets) socket.destroy()
    this.sockets.clear()

    await new Promise<void>((resolve) => {
      if (!this.server.listening) {
        resolve()
        return
      }
      this.server.close(() => resolve())
    })

    if (this.platform !== 'win32') {
      fs.rmSync(this.options.socketPath, { force: true })
    }
    if (this.options.statePath) {
      fs.rmSync(this.options.statePath, { force: true })
    }
    this.stopped = true
    this.options.onStopped?.()
  }

  /**
   * Notes the daemon's pid, version and secret for the next Hoot, in a file
   * only the user can read.
   */
  private writeStateFile(): void {
    if (!this.options.statePath) return
    fs.mkdirSync(path.dirname(this.options.statePath), { recursive: true })
    const temporary = `${this.options.statePath}.${process.pid}.tmp`
    fs.writeFileSync(
      temporary,
      JSON.stringify({
        pid: process.pid,
        socketPath: this.options.socketPath,
        appVersion: this.options.appVersion,
        protocolVersion: PTY_PROTOCOL_VERSION,
        runtimeKey: this.options.runtimeKey ?? null,
        startedAt: this.startedAt,
        token: this.options.token,
      }),
      { mode: 0o600 },
    )
    fs.renameSync(temporary, this.options.statePath)
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
  }

  private runningCount(): number {
    let running = 0
    for (const session of this.sessions.values()) {
      if (session.status === 'running') running += 1
    }
    return running
  }

  /**
   * Exits soon once no Hoot is attached and no session is left, or a day
   * after every session left has ended, as when no Hoot ever comes back for
   * them (one of another protocol cannot).
   */
  private scheduleIdleCheck(): void {
    this.clearIdleTimer()
    if (this.stopping || this.stopped) return
    if (this.activeClient !== null || this.runningCount() > 0) return
    const empty = this.sessions.size === 0
    this.idleTimer = setTimeout(
      () => {
        this.idleTimer = null
        if (this.activeClient !== null || this.runningCount() > 0) return
        void this.stop(true)
      },
      empty ? this.idleExitMs : this.orphanExitMs,
    )
    this.idleTimer.unref()
  }

  /** Whether `token` is the daemon's secret, compared in constant time. */
  private isToken(token: unknown): boolean {
    if (typeof token !== 'string') return false
    const given = Buffer.from(token)
    const expected = Buffer.from(this.options.token)
    return given.length === expected.length && timingSafeEqual(given, expected)
  }

  private handleConnection(socket: Socket): void {
    this.sockets.add(socket)
    let rpcHandler: ((message: unknown) => void) | null = null
    let rpc: BirpcReturn<PtyHostEvents, PtyHostFunctions> | null = null

    const ensureRpc = (): BirpcReturn<PtyHostEvents, PtyHostFunctions> => {
      if (rpc !== null) return rpc
      const clientRpc: BirpcReturn<PtyHostEvents, PtyHostFunctions> = createBirpc<
        PtyHostEvents,
        PtyHostFunctions
      >(
        this.createFunctions(socket, (): BirpcReturn<PtyHostEvents, PtyHostFunctions> => clientRpc),
        {
          post: (message) => writeNdjson(socket, message),
          on: (handler) => {
            rpcHandler = handler
          },
          serialize: serializeRpcMessage,
          deserialize: deserializeRpcMessage,
          eventNames: ['data', 'exit', 'pid', 'program', 'hookEvent'],
        },
      )
      rpc = clientRpc
      return clientRpc
    }

    let authenticated = false
    const detach = readNdjson(socket, (message) => {
      const type =
        typeof message === 'object' && message !== null
          ? (message as Record<string, unknown>).type
          : undefined
      if (type === 'hoot-hook') {
        const reply = this.handleDaemonHook(message)
        writeNdjson(socket, reply)
        socket.end()
        return
      }
      if (!authenticated) {
        // Only Hoot, which reads the secret from the state file, may call.
        if (type === 'hoot-auth' && this.isToken((message as Record<string, unknown>).token)) {
          authenticated = true
          return
        }
        socket.destroy()
        return
      }
      ensureRpc()
      rpcHandler?.(message)
    })

    const cleanup = () => {
      this.sockets.delete(socket)
      detach()
      if (this.activeClient?.socket === socket) {
        this.activeClient = null
        for (const session of this.sessions.values()) session.rendererAttached = false
        this.scheduleIdleCheck()
      }
      rpc?.$close(new Error('Client disconnected.'))
      rpc = null
      rpcHandler = null
    }

    socket.once('close', cleanup)
    socket.once('error', cleanup)
  }

  private handleDaemonHook(raw: unknown): DaemonHookReply {
    const parsed = daemonHookMessageSchema.safeParse(raw)
    if (!parsed.success) return { ok: false, message: 'Invalid hook event.' }
    const { sessionId, report } = parsed.data
    const session = this.sessions.get(sessionId)
    if (!session || session.meta?.toolId === 'shell') {
      return { ok: false, message: 'No such session.' }
    }
    if (this.activeClient !== null) {
      void this.activeClient.rpc.hookEvent(sessionId, report)
      return { ok: true }
    }
    session.bufferedHookEvents.push(report)
    if (session.bufferedHookEvents.length > MAX_BUFFERED_HOOK_EVENTS) {
      session.bufferedHookEvents.splice(
        0,
        session.bufferedHookEvents.length - MAX_BUFFERED_HOOK_EVENTS,
      )
    }
    // As a window would take it, for the one that takes the session over.
    if (stopsAtRest(report)) session.screen.agentRested(report.startedAt)
    return { ok: true }
  }

  private createFunctions(
    socket: Socket,
    getRpc: () => BirpcReturn<PtyHostEvents, PtyHostFunctions>,
  ): PtyHostFunctions {
    const functions: PtyHostFunctions = {
      hello: (): PtyHostHello => ({
        protocolVersion: PTY_PROTOCOL_VERSION,
        appVersion: this.options.appVersion,
        pid: process.pid,
        runtimeKey: this.options.runtimeKey ?? null,
        startedAt: this.startedAt,
        sessionCount: this.sessions.size,
        runningCount: this.runningCount(),
        functions: Object.keys(functions),
      }),

      attach: (): PtySessionRecord[] => {
        if (this.activeClient && this.activeClient.socket !== socket) {
          this.activeClient.socket.destroy()
        }
        this.activeClient = { socket, rpc: getRpc() }
        this.clearIdleTimer()
        const records: PtySessionRecord[] = []
        for (const session of this.sessions.values()) {
          records.push({
            id: session.id,
            pid: session.pid,
            status: session.status,
            exit: session.exit,
            program: session.program,
            title: session.screen.currentTitle,
            cols: session.screen.cols,
            rows: session.screen.rows,
            meta: session.meta ? { ...session.meta } : null,
            bufferedHookEvents: session.bufferedHookEvents.splice(0),
            cleanupPaths: [...session.cleanupPaths],
          })
        }
        return records
      },

      spawn: (request: PtySpawnRequest): number => {
        this.clearIdleTimer()
        const env = cleanSessionEnv(request.env, this.platform)
        const child = this.options.pty.spawn(request.file, request.args, {
          name: 'xterm-256color',
          cols: request.cols,
          rows: request.rows,
          cwd: request.cwd,
          env,
          encoding: 'utf8',
          ...CONPTY_OPTIONS,
        })
        const record: DaemonSession = {
          id: request.id,
          pty: child,
          rendererAttached: this.activeClient !== null,
          screen: new TerminalScreen({
            cols: request.cols,
            rows: request.rows,
            onQueryReply: (reply) => {
              if (!record.rendererAttached && record.pty !== null) {
                record.pty.write(reply)
              }
            },
            windowHasIt: () => record.rendererAttached,
          }),
          pid: child.pid,
          status: 'running',
          exit: null,
          program: null,
          meta: request.meta ? { ...request.meta } : null,
          bufferedHookEvents: [],
          cleanupPaths: request.cleanupPaths ? [...request.cleanupPaths] : [],
          stopWatchingPid: () => {},
          stopReporting: () => {},
          exitWaiters: [],
        }
        this.sessions.set(request.id, record)

        child.onData((data) => {
          const seq = record.screen.write(data)
          if (this.activeClient !== null) {
            void this.activeClient.rpc.data(request.id, data, seq)
          }
        })

        record.stopWatchingPid =
          record.pid > 0
            ? () => {}
            : watchSessionPid(child, (startedPid) => {
                record.pid = startedPid
                if (this.activeClient !== null) {
                  void this.activeClient.rpc.pid(request.id, startedPid)
                }
              })

        record.stopReporting = request.reportProgram
          ? this.reportProgram(record, child, request.file)
          : () => {}

        child.onExit(({ exitCode, signal }) => {
          record.stopWatchingPid()
          record.stopReporting()
          record.pty = null
          record.status = 'exited'
          record.exit = { exitCode, signal: signal ?? 0 }
          if (record.cleanupPaths.length > 0) {
            const paths = record.cleanupPaths.splice(0)
            runCleanupPaths(paths)
          }
          for (const resolve of record.exitWaiters.splice(0)) resolve()
          if (this.activeClient !== null) {
            void this.activeClient.rpc.exit(request.id, exitCode, signal ?? 0)
          }
          this.scheduleIdleCheck()
        })

        return record.pid
      },

      write: (id: string, data: string, binary: boolean): void => {
        const session = this.sessions.get(id)
        if (!session?.pty) return
        session.pty.write(binary ? Buffer.from(data, 'binary') : data)
      },

      resize: (id: string, cols: number, rows: number): void => {
        const session = this.sessions.get(id)
        if (!session) return
        session.screen.resize(cols, rows)
        if (!session.pty) return
        try {
          session.pty.resize(cols, rows)
        } catch {
          // The process may have exited between the request and the resize.
        }
      },

      kill: (id: string, signal: string): void => {
        const session = this.sessions.get(id)
        if (!session?.pty) return
        this.terminatePty(session.pty, signal)
      },

      noteUnread: (id: string, unread: boolean): void => {
        this.sessions.get(id)?.screen.noteUnread(unread)
      },

      agentRested: (id: string, stoppedAt: number): void => {
        this.sessions.get(id)?.screen.agentRested(stoppedAt)
      },

      updateMeta: (id, patch): void => {
        const session = this.sessions.get(id)
        if (!session?.meta) return
        session.meta = { ...session.meta, ...patch }
      },

      snapshot: async (id: string) => {
        const session = this.sessions.get(id)
        if (!session) return null
        const snap = await session.screen.snapshot()
        if (this.activeClient !== null) session.rendererAttached = true
        return snap
      },

      remove: (id: string): void => {
        const session = this.sessions.get(id)
        if (!session) return
        if (session.pty !== null) {
          this.terminatePty(session.pty, 'SIGHUP')
        }
        session.stopWatchingPid()
        session.stopReporting()
        if (session.cleanupPaths.length > 0) {
          const paths = session.cleanupPaths.splice(0)
          runCleanupPaths(paths)
        }
        session.screen.dispose()
        this.sessions.delete(id)
        this.scheduleIdleCheck()
      },

      shutdown: async (force = false): Promise<void> => {
        if (this.stopped || this.stopping) return
        if (!force && this.sessions.size > 0) return
        this.stopping = true
        this.clearIdleTimer()
        await this.disposeSessions(force)
        // Reply to the caller before closing the server and exiting.
        setTimeout(() => void this.closeServer(), 10)
      },
    }
    return functions
  }

  private reportProgram(record: DaemonSession, child: IPty, file: string): () => void {
    // Its terminal follows the program by the name the windows have of it, as
    // theirs do: node-pty gives the shell first as the path of the file it
    // started, then by the name of its process.
    let followed: string | null = null
    const follow = (name: string) => {
      const program = programName(name, this.platform)
      if (program === '' || program === followed) return
      followed = program
      record.screen.foregroundChanged(program)
    }
    if (this.platform === 'win32') {
      const once = setTimeout(() => {
        record.program = file
        follow(file)
        if (this.activeClient !== null) {
          void this.activeClient.rpc.program(record.id, file)
        }
      })
      return () => clearTimeout(once)
    }
    let reported: string | undefined
    const report = () => {
      let name: string | undefined
      try {
        name = child.process
      } catch {
        return
      }
      if (!name || name === reported) return
      reported = name
      record.program = name
      follow(name)
      if (this.activeClient !== null) {
        void this.activeClient.rpc.program(record.id, name)
      }
    }
    const first = setTimeout(report)
    const poll = setInterval(report, PROGRAM_POLL_MS)
    return () => {
      clearTimeout(first)
      clearInterval(poll)
    }
  }

  private terminatePty(child: IPty, signal: string): void {
    if (this.options.endProcess) {
      this.options.endProcess(child, signal)
      return
    }
    if (this.platform === 'win32') {
      void endWindowsSession(child)
      return
    }
    try {
      process.kill(-child.pid, signal)
    } catch {
      try {
        child.kill(signal)
      } catch {
        // Already exited.
      }
    }
  }

  private async killAndWait(session: DaemonSession): Promise<void> {
    if (session.pty === null || session.status !== 'running') return
    const exited = new Promise<void>((resolve) => session.exitWaiters.push(resolve))
    this.terminatePty(session.pty, 'SIGHUP')
    let done = false
    await Promise.race([
      exited.then(() => {
        done = true
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 1_000)),
    ])
    if (!done && session.pty !== null) {
      this.terminatePty(session.pty, 'SIGKILL')
      await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, 500))])
    }
  }
}
