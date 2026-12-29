/**
 * Remote calls and types shared between the main process, the detached pty
 * host daemon, and the renderer's session host controls.
 */
import type { HookEventReport } from './hoot-cli'
import type { KeptProgramStatus } from './program-status'
import type { ToolId } from './tools'

/**
 * The version of the protocol between the main process and the detached pty
 * host daemon, which names the daemon's socket and state file (see
 * `ptyHostSocketPath`), so that a Hoot only ever talks to a daemon of its own
 * protocol. A new function the daemon provides keeps the version, as does a
 * new field of what a function returns that a Hoot can do without: a Hoot
 * that adopts an older daemon checks `PtyHostClient.supports` before calling
 * a function, and finds such a field absent. Any other change to the
 * functions, events or their arguments bumps it; an
 * updated Hoot then starts a daemon of its own for new sessions, while the
 * old daemon keeps the sessions it has until they end.
 */
export const PTY_PROTOCOL_VERSION = 1

/**
 * The app server of a Codex session's own, which its terminal is attached to
 * and Hoot connects to as well, for the session's chat view.
 */
export interface CodexServer {
  /** The path of the socket it listens on. */
  socket: string
  /**
   * Whether the conversation the session goes on with is to skip
   * permissions, which its terminal cannot say itself of one that is there
   * already.
   */
  skipsPermissions: boolean
}

/**
 * The server of Hoot's that the terminal of an OpenCode session is attached
 * to, with others of the same OpenCode, and Hoot connects to as well, for the
 * session's chat view.
 */
export interface OpenCodeAttachment {
  /** Where it listens. */
  url: string
  password: string
  /** The conversation the terminal started on; `null` for a new one, which its first message begins. */
  conversation: string | null
}

/**
 * Metadata stored alongside each session in the daemon so a newly started or
 * updated Hoot can reconstruct its sessions after reconnecting.
 */
export interface PtySessionMetadata {
  projectRoot: string
  worktreePath: string | null
  /**
   * The chat a Hoot that still had chats started the session for, which ends
   * once this one finds it; `null` for every session this one starts.
   */
  chatId: string | null
  savedSessionId: string | null
  toolId: ToolId
  providerId: string | null
  issueId: number | null
  /** User-given name for a session that is no saved session's, if any. */
  customName: string | null
  /** When the session was created, in milliseconds since the Unix epoch. */
  createdAt: number
  /**
   * The staged runtime whose `hoot` and plugins the session's environment
   * names (see `prepareDaemonRuntime`), which is kept while the session
   * runs; `null` when the environment names the install folder's.
   */
  resourcesKey: string | null
  /** For a Codex session started with an app server of its own, that server. */
  codexServer?: CodexServer
  /** For an OpenCode session attached to a server of Hoot's, that server. */
  openCodeServer?: OpenCodeAttachment
  /** For a Pi session, that Hoot's extension in it can show it as a chat, which that of an earlier Hoot cannot. */
  chatView?: true
}

export interface PtySpawnRequest {
  id: string
  file: string
  args: string[]
  cwd: string
  env: Record<string, string>
  cols: number
  rows: number
  /**
   * Whether the pty host reports the program in the foreground of the
   * session's terminal (see `PtyHostEvents.program`): for a Terminal session,
   * which is named after it.
   */
  reportProgram: boolean
  /** Metadata kept by the daemon so reconnecting restores the session. */
  meta?: PtySessionMetadata
  /** Files or folders the daemon removes once the session exits. */
  cleanupPaths?: string[]
}

/** Terminal snapshot captured in the daemon together with its stream sequence. */
export interface PtySessionSnapshot {
  /** Serialized ANSI state (scrollback + active screen + modes + cursor). */
  snapshot: string
  /**
   * The raw output that followed the serialized state, which the daemon's
   * terminal had not parsed yet: written after `snapshot`, it brings the
   * terminal up to `seq`.
   */
  tail: string
  cols: number
  rows: number
  title: string
  /**
   * The sequence number of the last output chunk that `snapshot` and `tail`
   * hold together: live chunks up to it are already in them.
   */
  seq: number
  /**
   * What the daemon's terminal kept of what the session's programs reported
   * of their status up to `snapshot`, which the window's terminal goes on
   * from before it reads `tail`; absent from a daemon older than that.
   */
  programStatus?: KeptProgramStatus
  /**
   * Whether the session's program finished something that no window has
   * shown since (see `ProgramLight.unread`): as the last window to show the
   * session noted it, and after what its program reported while no window
   * had it; absent from a daemon older than that.
   */
  unread?: boolean
}

/** Full session snapshot returned to the renderer when restoring a terminal. */
export interface SessionSnapshot extends PtySessionSnapshot {
  customName: string | null
  createdAt: number
  /** Hook events received while no window was attached, oldest first. */
  hookEvents?: HookEventReport[]
}

/** State of a session held by the daemon when Hoot attaches. */
export interface PtySessionRecord {
  id: string
  pid: number
  status: 'running' | 'exited'
  exit: { exitCode: number; signal: number } | null
  program: string | null
  title: string
  cols: number
  rows: number
  meta: PtySessionMetadata | null
  /** Hook events received while no Hoot main process was attached, oldest first. */
  bufferedHookEvents: HookEventReport[]
  /** Paths the daemon will remove when the session exits. */
  cleanupPaths: string[]
}

/** Identity and counts reported by the detached pty host daemon. */
export interface PtyHostHello {
  protocolVersion: number
  appVersion: string
  pid: number
  /** Staged runtime key on Windows, or `null` elsewhere. */
  runtimeKey: string | null
  startedAt: number
  sessionCount: number
  runningCount: number
  /** The names of the functions the daemon provides (see `PtyHostClient.supports`). */
  functions: string[]
}

/** Status of the background session host shown in Settings and controls. */
export interface SessionHostStatus {
  running: boolean
  pid: number | null
  appVersion: string | null
  /** True when the running daemon belongs to a different version of Hoot. */
  outdated: boolean
  runningSessions: number
  totalSessions: number
}

/** Provided by the pty host daemon. */
export interface PtyHostFunctions {
  /** Returns daemon identity, protocol version, and session counts without attaching. */
  hello(): PtyHostHello
  /**
   * Attaches this client as the active Hoot main process, begins streaming
   * live events to it, and returns every session currently held by the daemon
   * along with any buffered hook events (which are drained on attach).
   */
  attach(): PtySessionRecord[]
  /**
   * Starts a process in a new pseudo terminal and returns its pid, or `0` on
   * Windows while node-pty connects ConPTY asynchronously (see `PtyHostEvents.pid`).
   */
  spawn(request: PtySpawnRequest): number
  write(id: string, data: string, binary: boolean): void
  resize(id: string, cols: number, rows: number): void
  /**
   * Sends a signal to the session's process group. On Windows, which has no
   * signals, it ends the session's process, those started under it, and those
   * attached to its console instead.
   */
  kill(id: string, signal: string): void
  /**
   * Notes whether the window has the session's program as having finished
   * something the user has not viewed since (see `PtySessionSnapshot.unread`).
   */
  noteUnread(id: string, unread: boolean): void
  /**
   * Takes in that the session's agent ended its turn at `stoppedAt`, in
   * milliseconds since the Unix epoch, and is at rest while commands it
   * started run on in the background, as one of its hooks told Hoot (see
   * `stopsAtRest`): what its screen keeps of its status says so too.
   */
  agentRested(id: string, stoppedAt: number): void
  /** Updates mutable session metadata stored in the daemon. */
  updateMeta(
    id: string,
    patch: Partial<Pick<PtySessionMetadata, 'providerId' | 'customName'>>,
  ): void
  /** Flushes the session's headless terminal and returns its serialized snapshot. */
  snapshot(id: string): Promise<PtySessionSnapshot | null>
  /** Forgets an exited session in the daemon, freeing its terminal buffer. */
  remove(id: string): void
  /**
   * Stops the daemon. With `force: false` (default), exits only when no
   * sessions remain; with `force: true`, ends every running session first.
   */
  shutdown(force?: boolean): Promise<void>
}

/** Provided by the main process; the pty host daemon reports through these. */
export interface PtyHostEvents {
  data(id: string, data: string, seq?: number): void
  exit(id: string, exitCode: number, signal: number): void
  /**
   * The session's real pid once node-pty knows it, when `spawn` returned `0`
   * on Windows.
   */
  pid(id: string, pid: number): void
  /**
   * The program in the foreground of the terminal of a session started with
   * `reportProgram`, once the session has started and whenever another takes
   * its place: as node-pty names it outside Windows, sometimes as a path; on
   * Windows, which tells no foreground program, the file the session started.
   */
  program(id: string, name: string): void
  /**
   * A hook event delivered to the daemon (for example while the main app's
   * HTTP server was restarting) while a client is attached.
   */
  hookEvent(id: string, report: HookEventReport): void
}

/**
 * The first NDJSON line a client sends before any remote call: the secret
 * the daemon noted in its state file, which only Hoot reads. A connection
 * that sends anything else, other than a `DaemonHookMessage`, is closed, so
 * that a session's processes, which are told where the daemon listens, can
 * report hook events but cannot start, write to or end sessions.
 */
export interface DaemonAuthMessage {
  type: 'hoot-auth'
  token: string
}

/**
 * One-shot NDJSON message sent by `hoot hook` to the daemon socket when the
 * main app's HTTP server is not running (closed or restarting for an update).
 */
export interface DaemonHookMessage {
  type: 'hoot-hook'
  sessionId: string
  report: HookEventReport
}

export type DaemonHookReply = { ok: true } | { ok: false; message: string }
