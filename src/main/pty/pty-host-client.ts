import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import net, { type Socket } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { createBirpc, type BirpcReturn } from 'birpc'
import type { HookEventReport } from '../../shared/hoot-cli'
import { readNdjson, writeNdjson } from '../../pty-host/ndjson-stream'
import { deserializeRpcMessage, serializeRpcMessage } from '../../pty-host/rpc-errors'
import {
  PTY_PROTOCOL_VERSION,
  type DaemonAuthMessage,
  type PtyHostEvents,
  type PtyHostFunctions,
  type PtyHostHello,
  type PtySessionMetadata,
  type PtySessionRecord,
  type PtySessionSnapshot,
  type PtySpawnRequest,
  type SessionHostStatus,
} from '../../shared/pty-protocol'
import { readPtyHostState } from './address'
import type { DaemonRuntime } from './daemon-runtime'

/** How long to wait for a newly spawned daemon to begin accepting connections. */
const DEFAULT_START_TIMEOUT_MS = 10_000

/** How long a socket connect probe waits before giving up. */
const CONNECT_TIMEOUT_MS = 2_000

/**
 * How long a remote call waits for its answer. The slowest, a forced
 * shutdown, waits a few seconds for sessions to end.
 */
const DEFAULT_CALL_TIMEOUT_MS = 15_000

/**
 * How long Hoot keeps trying to reach the daemon again after the connection
 * closed unexpectedly, before it takes the daemon and its sessions for gone.
 */
const DEFAULT_RECONNECT_MS = 2_000

type PtyHostRpc = BirpcReturn<PtyHostFunctions, PtyHostEvents>

interface Connection {
  socket: Socket
  rpc: PtyHostRpc
  hello: PtyHostHello
  /** Settles once the socket has closed. */
  closed: Promise<void>
  /**
   * The daemon's events that arrived before the sessions `attach` returned
   * were taken (see the `attached` event); `null` once they were.
   */
  held: Array<() => void> | null
  dispose(): void
}

export interface PtyHostClientOptions {
  /** Unix domain socket path or Windows named pipe of the daemon. */
  socketPath: string
  /** Where the daemon notes its pid, version and secret (see `ptyHostStatePath`). */
  statePath: string
  /** Version of this Hoot app. */
  appVersion: string
  /** The key of the staged runtime this Hoot uses (see `daemonRuntimeKey`). */
  runtimeKey: string | null
  /** Prepares how to spawn the daemon when none is running yet. */
  resolveRuntime(): Promise<DaemonRuntime>
  /**
   * The folder the daemon runs in: not Hoot's install folder, which an
   * update replaces and which a process running in it keeps busy on Windows.
   */
  cwd: string
  /** Maximum time to wait for a freshly spawned daemon to listen. */
  startTimeoutMs?: number
  /** Maximum time a remote call waits for its answer. */
  callTimeoutMs?: number
  /** How long an unexpected disconnect is retried (see `DEFAULT_RECONNECT_MS`). */
  reconnectMs?: number
}

export interface PtyHostClientEvents {
  data: [id: string, data: string, seq?: number]
  exit: [id: string, exitCode: number, signal: number]
  /** See `PtyHostEvents.pid`. */
  pid: [id: string, pid: number]
  /** See `PtyHostEvents.program`. */
  program: [id: string, name: string]
  /** A hook event received by the daemon while attached. */
  'hook-event': [id: string, report: HookEventReport]
  /**
   * Hoot attached to a daemon: every session it holds, with the hook events
   * it kept while no Hoot was attached. Emitted before any event the daemon
   * sent after that, so that a listener that takes the sessions in at once
   * gets every event of theirs.
   */
  attached: [records: PtySessionRecord[]]
  /**
   * The daemon is gone: it stopped as asked (`expected`), or the connection
   * closed and the daemon could not be reached again.
   */
  'host-exit': [code: number, expected: boolean]
  /** Emitted when connection state or daemon identity changes. */
  'status-changed': []
}

function connectSocket(socketPath: string, timeoutMs = CONNECT_TIMEOUT_MS): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath)
    // For the socket's whole life, so that no error of it is ever unhandled:
    // a failing socket closes, which the connection then handles.
    socket.on('error', () => socket.destroy())
    const onError = (error: Error) => {
      cleanup()
      reject(error)
    }
    const onTimeout = () => {
      cleanup()
      socket.destroy()
      reject(new Error('Timed out connecting to the terminal host.'))
    }
    const onConnect = () => {
      cleanup()
      resolve(socket)
    }
    const cleanup = () => {
      socket.off('error', onError)
      socket.off('timeout', onTimeout)
      socket.off('connect', onConnect)
      socket.setTimeout(0)
    }
    socket.setTimeout(timeoutMs)
    socket.once('error', onError)
    socket.once('timeout', onTimeout)
    socket.once('connect', onConnect)
  })
}

/**
 * Connects to the detached pty host daemon over a local socket or named pipe.
 * Reattaches seamlessly on Hoot startup or update restart, spawns a new daemon
 * on demand when none is running, and detaches on normal quit so active
 * sessions keep running in the background.
 */
export class PtyHostClient extends EventEmitter<PtyHostClientEvents> {
  private connection: Connection | null = null
  private connecting: Promise<Connection> | null = null
  /** Settles once an unexpected disconnect has been handled, with or without a daemon. */
  private recovering: Promise<void> | null = null
  private detaching = false

  constructor(private readonly options: PtyHostClientOptions) {
    super()
  }

  get pid(): number | undefined {
    return this.connection?.hello.pid
  }

  get activeRuntimeKey(): string | null {
    return this.connection?.hello.runtimeKey ?? null
  }

  /**
   * Whether the attached daemon provides `name`, which an older daemon that
   * an updated Hoot adopted may not (see `PTY_PROTOCOL_VERSION`).
   */
  supports(name: keyof PtyHostFunctions): boolean {
    return this.connection?.hello.functions.includes(name) ?? false
  }

  /** Current host status for Settings and background session controls. */
  getStatus(runningSessions: number, totalSessions: number): SessionHostStatus {
    const hello = this.connection?.hello ?? null
    return {
      running: hello !== null,
      pid: hello?.pid ?? null,
      appVersion: hello?.appVersion ?? null,
      outdated: hello !== null && hello.appVersion !== this.options.appVersion,
      runningSessions,
      totalSessions,
    }
  }

  /**
   * Connects to an already-running daemon without spawning a new one, and
   * says whether there was one to adopt; its sessions come with the
   * `attached` event. An outdated daemon with no session left is retired.
   */
  async connectExisting(): Promise<boolean> {
    if (this.connection) return true
    return (await this.tryConnectExisting()) !== null
  }

  async spawn(request: PtySpawnRequest): Promise<number> {
    const connection = await this.ensureConnected()
    return connection.rpc.spawn(request)
  }

  write(id: string, data: string, binary: boolean): void {
    void this.connection?.rpc.write(id, data, binary)
  }

  resize(id: string, cols: number, rows: number): void {
    void this.connection?.rpc.resize(id, cols, rows)
  }

  kill(id: string, signal: string): void {
    void this.connection?.rpc.kill(id, signal)
  }

  updateMeta(
    id: string,
    patch: Partial<Pick<PtySessionMetadata, 'providerId' | 'customName'>>,
  ): void {
    void this.connection?.rpc.updateMeta(id, patch)
  }

  /**
   * Notes in the daemon whether the window has the session's program as
   * having finished something unseen, where the daemon takes that (see
   * `PtyHostFunctions.noteUnread`).
   */
  noteUnread(id: string, unread: boolean): void {
    if (this.supports('noteUnread')) void this.connection?.rpc.noteUnread(id, unread)
  }

  /**
   * Tells the daemon that the session's agent is at rest, where the daemon
   * takes that (see `PtyHostFunctions.agentRested`).
   */
  agentRested(id: string, stoppedAt: number): void {
    if (this.supports('agentRested')) void this.connection?.rpc.agentRested(id, stoppedAt)
  }

  async snapshot(id: string): Promise<PtySessionSnapshot | null> {
    const connection = this.connection
    if (!connection) return null
    try {
      return await connection.rpc.snapshot(id)
    } catch {
      return null
    }
  }

  remove(id: string): void {
    void this.connection?.rpc.remove(id)
  }

  /**
   * Detaches from the daemon when Hoot closes or restarts for an update.
   * Running sessions stay alive in the daemon; if zero sessions remain, asks
   * the idle daemon to shut down cleanly.
   */
  async detach(): Promise<void> {
    const connection = this.connection
    if (!connection) return
    this.detaching = true
    this.connection = null
    try {
      // Shut down cleanly if the daemon is completely idle (no sessions left).
      await Promise.race([connection.rpc.shutdown(false).catch(() => {}), delay(500)])
    } finally {
      connection.dispose()
      this.detaching = false
      this.emit('status-changed')
    }
  }

  /**
   * Forcefully stops the background daemon and ends every running session
   * inside it, waiting until the daemon closes its socket.
   */
  async stop(): Promise<void> {
    this.detaching = true
    try {
      // Also a daemon that listens while Hoot is not attached to it.
      const connection = this.connection ?? (await this.openRpcConnection().catch(() => null))
      this.connection = null
      if (!connection) return
      await this.shutdownAndWait(connection, true)
    } finally {
      this.detaching = false
      this.emit('status-changed')
    }
  }

  /** Stops the daemon, ending its sessions, and starts a new one of this Hoot's version. */
  async restart(): Promise<void> {
    await this.stop()
    await this.ensureConnected()
  }

  /**
   * Retires an outdated daemon once zero sessions remain so the next session
   * starts on the current version's daemon automatically; says whether it did.
   */
  async retireIfOutdatedAndIdle(): Promise<boolean> {
    const connection = this.connection
    if (!connection || !this.isOutdated(connection.hello)) return false
    try {
      const hello = await connection.rpc.hello()
      if (hello.sessionCount > 0) return false
      await this.stop()
      return true
    } catch {
      // Ignore probe failure during retirement.
      return false
    }
  }

  private isOutdated(hello: PtyHostHello): boolean {
    return (
      hello.appVersion !== this.options.appVersion || hello.runtimeKey !== this.options.runtimeKey
    )
  }

  private async ensureConnected(): Promise<Connection> {
    if (this.recovering) await this.recovering
    if (this.connection) return this.connection
    if (this.connecting) return this.connecting
    this.connecting = this.connectOrSpawn().finally(() => {
      this.connecting = null
    })
    return this.connecting
  }

  private async connectOrSpawn(): Promise<Connection> {
    const existing = await this.tryConnectExisting()
    if (existing) return existing

    const runtime = await this.options.resolveRuntime()
    this.spawnDaemonProcess(runtime)

    const timeoutMs = this.options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS
    const deadline = Date.now() + timeoutMs
    let attempt = 0
    let lastError: unknown = null
    while (Date.now() < deadline) {
      await delay(attempt < 5 ? 25 : attempt < 15 ? 50 : 100)
      attempt += 1
      try {
        const connection = await this.openRpcConnection()
        await this.attach(connection)
        return connection
      } catch (error) {
        lastError = error
      }
    }
    throw new Error(
      `The terminal host did not start in time: ${
        lastError instanceof Error ? lastError.message : String(lastError)
      }`,
    )
  }

  /**
   * Attaches to the daemon that listens, if any, and returns the connection;
   * `null` when none listens, or it was outdated and idle, and retired.
   */
  private async tryConnectExisting(): Promise<Connection | null> {
    let connection: Connection
    try {
      connection = await this.openRpcConnection()
    } catch {
      return null
    }
    // Daemons of other protocols listen elsewhere (see `ptyHostSocketPath`).
    if (connection.hello.protocolVersion !== PTY_PROTOCOL_VERSION) {
      connection.dispose()
      throw new Error(
        `A background terminal host (protocol v${connection.hello.protocolVersion}) is incompatible with this Hoot (protocol v${PTY_PROTOCOL_VERSION}).`,
      )
    }
    if (connection.hello.sessionCount === 0 && this.isOutdated(connection.hello)) {
      await this.shutdownAndWait(connection, false)
      return null
    }
    await this.attach(connection)
    return connection
  }

  /**
   * Attaches `connection`, hands its sessions to the `attached` listeners,
   * then lets through the events the daemon sent after them.
   */
  private async attach(connection: Connection): Promise<void> {
    let records: PtySessionRecord[]
    try {
      records = await connection.rpc.attach()
    } catch (error) {
      connection.dispose()
      throw error
    }
    this.installConnection(connection)
    this.emit('attached', records)
    const held = connection.held ?? []
    connection.held = null
    for (const emit of held) emit()
  }

  private async shutdownAndWait(connection: Connection, force: boolean): Promise<void> {
    await Promise.race([connection.rpc.shutdown(force).catch(() => {}), delay(3_000)])
    await Promise.race([connection.closed, delay(3_000)])
    connection.dispose()
  }

  /** Connects and authenticates with the secret the daemon noted, and says hello. */
  private async openRpcConnection(): Promise<Connection> {
    const state = readPtyHostState(this.options.statePath)
    if (state === null) throw new Error('The terminal host has not noted its secret.')
    const socket = await connectSocket(this.options.socketPath)
    let rpcHandler: ((message: unknown) => void) | null = null
    const detachReader = readNdjson(socket, (message) => rpcHandler?.(message))
    const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()))
    const connection = { socket, closed, held: [] } as unknown as Connection
    /** Passes on one of the daemon's events, or holds it until `attach` is done. */
    const forward = (emit: () => void) => {
      if (connection.held) connection.held.push(emit)
      else emit()
    }
    const rpc = createBirpc<PtyHostFunctions, PtyHostEvents>(
      {
        data: (id, data, seq) => forward(() => this.emit('data', id, data, seq)),
        exit: (id, exitCode, signal) => forward(() => this.emit('exit', id, exitCode, signal)),
        pid: (id, pid) => forward(() => this.emit('pid', id, pid)),
        program: (id, name) => forward(() => this.emit('program', id, name)),
        hookEvent: (id, report) => forward(() => this.emit('hook-event', id, report)),
      },
      {
        post: (message) => writeNdjson(socket, message),
        on: (handler) => {
          rpcHandler = handler
        },
        serialize: serializeRpcMessage,
        deserialize: deserializeRpcMessage,
        eventNames: ['write', 'resize', 'kill', 'updateMeta', 'remove'],
        timeout: this.options.callTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
      },
    )
    connection.rpc = rpc
    connection.dispose = () => {
      detachReader()
      if (!rpc.$closed) rpc.$close(new Error('Disconnected from the terminal host.'))
      socket.destroy()
    }
    // Pending calls fail at once when the daemon goes, rather than time out.
    void closed.then(() => {
      if (!rpc.$closed) rpc.$close(new Error('The terminal host closed the connection.'))
    })
    const auth: DaemonAuthMessage = { type: 'hoot-auth', token: state.token }
    writeNdjson(socket, auth)
    try {
      connection.hello = await rpc.hello()
      return connection
    } catch (error) {
      connection.dispose()
      throw error
    }
  }

  private installConnection(connection: Connection): void {
    this.connection = connection
    void connection.closed.then(() => {
      if (this.connection !== connection) return
      this.connection = null
      connection.dispose()
      this.emit('status-changed')
      if (this.detaching) {
        this.emit('host-exit', 0, true)
        return
      }
      this.recovering = this.recover().finally(() => {
        this.recovering = null
      })
    })
    this.emit('status-changed')
  }

  /**
   * After the connection closed unexpectedly, tries to attach to the daemon
   * again for a moment: it may still run, with every session, as when
   * another client took its place or the pipe failed. Only when it cannot be
   * reached is it taken for gone.
   */
  private async recover(): Promise<void> {
    const deadline = Date.now() + (this.options.reconnectMs ?? DEFAULT_RECONNECT_MS)
    do {
      try {
        if ((await this.tryConnectExisting()) !== null) return
      } catch {
        // Not one this Hoot can talk to.
      }
      await delay(100)
    } while (Date.now() < deadline)
    this.emit('host-exit', 1, false)
  }

  private spawnDaemonProcess(runtime: DaemonRuntime): void {
    const env: NodeJS.ProcessEnv = { ...process.env }
    delete env.NODE_OPTIONS
    if (runtime.runAsNode) env.ELECTRON_RUN_AS_NODE = '1'
    else delete env.ELECTRON_RUN_AS_NODE
    env.HOOT_PTY_SOCKET = this.options.socketPath
    env.HOOT_PTY_STATE = this.options.statePath
    env.HOOT_PTY_TOKEN = randomBytes(32).toString('base64url')
    env.HOOT_PTY_APP_VERSION = this.options.appVersion
    env.HOOT_PTY_RUNTIME_KEY = runtime.runtimeKey ?? ''

    const child = spawn(runtime.executable, [runtime.modulePath], {
      cwd: this.options.cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env,
    })
    // A daemon that could not start is noticed by the connection attempts.
    child.once('error', () => {})
    child.unref()
  }
}
