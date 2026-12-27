import { EventEmitter } from 'node:events'
import tls, { type TLSSocket } from 'node:tls'
import { createBirpc } from 'birpc'
import { deserializeRpcMessage, serializeRpcMessage } from '../../pty-host/rpc-errors'
import type { ArchivedSessionInfo, SavedSessionInfo } from '../../shared/chats'
import type { HookEventReport } from '../../shared/hoot-cli'
import { messages } from '../../shared/i18n/messages'
import type { Issue } from '../../shared/issues'
import type { ProjectFolderInfo } from '../../shared/project-folders'
import type { ScheduledTask } from '../../shared/scheduled-tasks'
import type { SessionInfo } from '../../shared/session'
import type { WindowsPty } from '../../shared/windows-pty'
import type { WorktreeInfo } from '../../shared/worktrees'
import {
  formatAddress,
  olderHoot,
  parseAddress,
  parseRemoteId,
  parseRemotePath,
  readPairingLink,
  REMOTE_PROTOCOL_VERSION,
  type AddComputerError,
  type AddComputerResult,
  type OlderHoot,
  type RemoteAddress,
  type RemoteComputer,
  type RemoteConnection,
  type RemoteProject,
} from '../../shared/remote'
import { fingerprintOf } from './certificate'
import { ComputerMirror } from './computer-mirror'
import { readLines, writeLine } from './lines'
import { pairAsClient, PAIRING_PROTOCOL } from './pairing'
import {
  CALL_TIMEOUT_MS,
  GREETING_TIMEOUT_MS,
  HOST_EVENTS,
  IDLE_TIMEOUT_MS,
  MAX_GREETING_LINE,
  MAX_SESSION_LINE,
  PING_INTERVAL_MS,
  refusedMessage,
  remoteProjects,
  rpcMessage,
  SESSION_PROTOCOL,
  UNTIMED_HOST_CALLS,
  welcomeMessage,
  welcomeVersion,
  type ClientFunctions,
  type HostFunctions,
} from './remote-protocol'
import type { Identity, RemoteStore, StoredComputer } from './remote-store'

/** How long to wait before each try to connect again, the last over and over. */
export const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000]

/** How long connecting, through the TLS handshake, may take. */
const CONNECT_TIMEOUT_MS = 10_000

/** How long a pairing connection is given to close by itself once pairing ended. */
const CLOSE_TIMEOUT_MS = 5_000

/** Errors of connecting that mean nothing could be reached at the address. */
const UNREACHABLE = new Set([
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'ENETUNREACH',
  'ENETDOWN',
  'EADDRNOTAVAIL',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EAI_FAIL',
  'EAI_NONAME',
])

type NotOpened = { ok: false; error: AddComputerError; localNetwork?: boolean }

type Opened = { ok: true; socket: TLSSocket; fingerprint: string } | NotOpened

/** Where to pair with a computer, and the code it shows. */
interface PairingPlace {
  /** Its addresses, without the port: one that was typed, or each that a pairing link gives. */
  hosts: readonly string[]
  port: number
  code: string
  /** The fingerprint of its certificate, as a pairing link gives it: no other computer is paired with. */
  fingerprint?: string
}

/**
 * Waits for the answer `answer` brings to a call of the computer's function
 * `name`: for as long as the connection stays up for one of
 * `UNTIMED_HOST_CALLS`, else for `timeoutMs` at most, after which the call
 * fails and its answer, if it comes, is dropped.
 */
async function awaitAnswer(name: string, answer: Promise<unknown>, timeoutMs: number) {
  if ((UNTIMED_HOST_CALLS as readonly string[]).includes(name)) {
    await answer
    return
  }
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(messages().computers.noAnswerInTime)), timeoutMs)
    // It never keeps Hoot running by itself.
    timer.unref()
  })
  try {
    await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Opens a TLS connection of `protocol` to an address, and gives the
 * fingerprint of the certificate the other end showed, which the caller
 * checks: no one signed it. `servername` says who is asked for there, when
 * the address is a relay's (see `src/shared/relay.ts`).
 */
export function open(
  address: RemoteAddress,
  identity: Identity,
  protocol: string,
  servername?: string,
): Promise<Opened> {
  return new Promise((resolve) => {
    let settled = false
    const socket = tls.connect({
      host: address.host,
      port: address.port,
      servername,
      key: identity.key,
      cert: identity.cert,
      minVersion: 'TLSv1.3',
      ALPNProtocols: [protocol],
      rejectUnauthorized: false,
    })
    const finish = (opened: Opened) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (!opened.ok) socket.destroy()
      resolve(opened)
    }
    const timer = setTimeout(() => finish({ ok: false, error: 'unreachable' }), CONNECT_TIMEOUT_MS)
    socket.on('error', (error: NodeJS.ErrnoException) => {
      const code = error.code ?? ''
      if (code === 'ECONNREFUSED') finish({ ok: false, error: 'not-sharing' })
      else if (UNREACHABLE.has(code)) {
        // What macOS answers when it keeps Hoot from the local network, too.
        const localNetwork = process.platform === 'darwin' && code === 'EHOSTUNREACH'
        finish({ ok: false, error: 'unreachable', ...(localNetwork && { localNetwork }) })
      }
      // A handshake that failed: whatever answered does not speak Hoot's TLS.
      else finish({ ok: false, error: 'not-hoot' })
    })
    socket.once('secureConnect', () => {
      const raw = (socket.getPeerCertificate(true) as { raw?: Buffer } | null)?.raw
      if (socket.alpnProtocol !== protocol || !raw) finish({ ok: false, error: 'not-hoot' })
      else finish({ ok: true, socket, fingerprint: fingerprintOf(raw) })
    })
  })
}

/** How little a failure to connect says of what to do, of those at a computer's addresses. */
function vagueness({ error, localNetwork }: NotOpened): number {
  if (error === 'not-sharing') return 0
  if (error === 'not-hoot') return 1
  return localNetwork === true ? 2 : 3
}

/**
 * Opens a connection to pair at whichever of a computer's addresses answers
 * first: all are tried at once, as nothing says which network the two share.
 * One that opens later is closed, which takes none of the guesses the
 * computer allows. When none opens, the failure told is the one that says
 * most.
 */
function openToPair(
  { hosts, port, fingerprint }: PairingPlace,
  identity: Identity,
): Promise<(Extract<Opened, { ok: true }> & { host: string }) | NotOpened> {
  return new Promise((resolve) => {
    let reached = false
    const attempt = async (host: string): Promise<NotOpened> => {
      const opened = await open({ host, port }, identity, PAIRING_PROTOCOL)
      if (!opened.ok) return opened
      // On this network, the address may be another computer's.
      const wanted = fingerprint === undefined || opened.fingerprint === fingerprint
      if (wanted && !reached) {
        reached = true
        resolve({ ...opened, host })
      } else opened.socket.destroy()
      return { ok: false, error: 'unreachable' }
    }
    void Promise.all(hosts.map(attempt)).then((failures) => {
      // Not heard once one was reached.
      resolve(failures.toSorted((a, b) => vagueness(a) - vagueness(b))[0]!)
    })
  })
}

interface LinkOptions {
  identity(): Identity
  name(): string
  /** How long a call waits for its answer, but one of `UNTIMED_HOST_CALLS`. */
  callTimeoutMs: number
  changed(): void
  /** The name the computer gave when it welcomed this one. */
  named(name: string): void
  /** The projects the computer listed. */
  listed(projects: RemoteProject[]): void
  /** What the window shows of the computer's projects besides them. */
  mirror: ComputerMirror
}

/**
 * The connection to one computer: kept open while it can be, and tried
 * again, less and less often, while it cannot; not once the computer
 * refuses this one, until asked to, but for its older Hoot, which may be
 * updated there at any time: it is tried again now and then. Another
 * computer at its address, or this one with a new certificate, shows it
 * unpaired, but it is still looked for there, now and then too: the
 * address may have been another's only for a while.
 */
class ComputerLink {
  connection: RemoteConnection = 'connecting'
  /** Its system, as it said when it last welcomed this one. */
  platform: string | null = null
  /** The pseudo terminal its sessions run in, as it said then. */
  windowsPty: WindowsPty | null = null
  private socket: TLSSocket | null = null
  private trying = false
  private retry: NodeJS.Timeout | null = null
  private failures = 0
  private stopped = false

  constructor(
    private readonly computer: StoredComputer,
    private readonly options: LinkOptions,
  ) {}

  start(): void {
    void this.connect()
  }

  stop(): void {
    this.stopped = true
    if (this.retry !== null) clearTimeout(this.retry)
    this.retry = null
    this.socket?.destroy()
  }

  /** Tries again now, unless it is connected or trying already. */
  reconnect(): void {
    if (this.stopped || this.trying || this.socket !== null) return
    if (this.retry !== null) clearTimeout(this.retry)
    this.retry = null
    this.failures = 0
    this.set('connecting')
    void this.connect()
  }

  private set(connection: RemoteConnection): void {
    if (this.connection === connection) return
    this.connection = connection
    this.options.changed()
  }

  /** Tries again later, showing the computer as `connection` until then. */
  private retryLater(connection: RemoteConnection = 'offline'): void {
    if (this.stopped) return
    const delay = RETRY_DELAYS_MS[Math.min(this.failures, RETRY_DELAYS_MS.length - 1)]!
    this.failures++
    this.set(connection)
    this.retry = setTimeout(() => {
      this.retry = null
      void this.connect()
    }, delay)
  }

  private async connect(): Promise<void> {
    this.trying = true
    let identity: Identity
    try {
      identity = this.options.identity()
    } catch (error) {
      console.error('Could not read this computer’s certificate:', error)
      this.trying = false
      this.retryLater()
      return
    }
    const opened = await open(
      { host: this.computer.host, port: this.computer.port },
      identity,
      SESSION_PROTOCOL,
    )
    if (this.stopped) {
      if (opened.ok) opened.socket.destroy()
      this.trying = false
      return
    }
    if (!opened.ok) {
      this.trying = false
      this.retryLater()
      return
    }
    const { socket, fingerprint } = opened
    if (fingerprint !== this.computer.id) {
      socket.destroy()
      this.trying = false
      this.failures = RETRY_DELAYS_MS.length - 1
      this.retryLater('unpaired')
      return
    }
    this.socket = socket
    this.greet(socket)
  }

  private greet(socket: TLSSocket): void {
    let refusal: 'unpaired' | OlderHoot | null = null
    let pinger: NodeJS.Timeout | null = null
    let close: (() => void) | null = null
    const greeting = setTimeout(() => socket.destroy(), GREETING_TIMEOUT_MS)
    socket.setTimeout(IDLE_TIMEOUT_MS, () => socket.destroy())
    let onMessage = (message: unknown) => {
      clearTimeout(greeting)
      const refused = refusedMessage.safeParse(message)
      if (refused.success) {
        const { reason, protocol } = refused.data
        refusal = reason === 'incompatible' ? olderHoot(protocol) : reason
        socket.destroy()
        return
      }
      // The version first: a Hoot that speaks another may say the rest otherwise.
      const version = welcomeVersion.safeParse(message)
      if (!version.success) {
        socket.destroy()
        return
      }
      if (version.data.protocol !== REMOTE_PROTOCOL_VERSION) {
        refusal = olderHoot(version.data.protocol)
        socket.destroy()
        return
      }
      const welcome = welcomeMessage.safeParse(message)
      if (!welcome.success) {
        socket.destroy()
        return
      }
      this.platform = welcome.data.platform
      this.windowsPty = welcome.data.windowsPty
      let rpcHandler: ((message: unknown) => unknown) | null = null
      const { mirror } = this.options
      const functions: ClientFunctions = {
        projectsChanged: (projects) => this.list(projects),
        ...mirror.functions,
      }
      const rpc = createBirpc<HostFunctions, ClientFunctions>(functions, {
        post: (next) => writeLine(socket, next),
        on: (handler) => {
          rpcHandler = handler
        },
        serialize: serializeRpcMessage,
        deserialize: deserializeRpcMessage,
        eventNames: [...HOST_EVENTS],
        // Each call waits for its answer as long as its function may take.
        timeout: -1,
        onRequest: (request, send) => awaitAnswer(request.m, send(), this.options.callTimeoutMs),
        resolver: (name, resolved) => (Object.hasOwn(functions, name) ? resolved : undefined),
      })
      close = () => {
        if (!rpc.$closed) rpc.$close(new Error(messages().computers.connectionClosed))
        mirror.disconnected(rpc)
      }
      onMessage = (next) => {
        const parsed = rpcMessage.safeParse(next)
        if (!parsed.success || rpcHandler === null) {
          socket.destroy()
          return
        }
        void Promise.resolve(rpcHandler(parsed.data)).catch(() => socket.destroy())
      }
      this.failures = 0
      this.trying = false
      if (welcome.data.name !== this.computer.name) this.options.named(welcome.data.name)
      // The computer lists its projects and the rest by itself, in order.
      mirror.connected(rpc)
      this.set('connected')
      pinger = setInterval(() => {
        rpc.ping().catch(() => socket.destroy())
      }, PING_INTERVAL_MS)
    }
    readLines(
      socket,
      () => (this.connection === 'connected' ? MAX_SESSION_LINE : MAX_GREETING_LINE),
      (message) => onMessage(message),
    )
    socket.once('close', () => {
      clearTimeout(greeting)
      if (pinger !== null) clearInterval(pinger)
      close?.()
      if (this.socket !== socket) return
      this.socket = null
      this.trying = false
      if (this.stopped) return
      if (refusal === 'update-there') {
        this.failures = RETRY_DELAYS_MS.length - 1
        this.retryLater(refusal)
      } else if (refusal !== null) this.set(refusal)
      else this.retryLater()
    })
    writeLine(socket, {
      type: 'hello',
      protocol: REMOTE_PROTOCOL_VERSION,
      name: this.options.name(),
    })
  }

  /** Projects as the computer listed them, which may be anything. */
  private list(value: unknown): void {
    const parsed = remoteProjects.safeParse(value)
    if (parsed.success) this.options.listed(parsed.data)
  }
}

/** What the window hears of the other computers' projects (see `MirrorEvents`). */
export interface RemoteComputersEvents {
  /** The computers changed: their names, connections, projects or agents. */
  changed: []
  'session-data': [id: string, data: string, seq: number | undefined]
  'session-updated': [session: SessionInfo]
  'session-hook-event': [id: string, report: HookEventReport]
  'sessions-added': [sessions: SessionInfo[]]
  'sessions-reconnected': [sessions: SessionInfo[]]
  'session-closed': [id: string]
  'session-renamed': [id: string, name: string | null]
  'session-resized': [id: string, cols: number, rows: number]
  'saved-sessions-changed': []
  'archived-changed': []
  'worktrees-changed': [root: string, worktrees: WorktreeInfo[]]
  'worktrees-removed': [root: string, paths: string[]]
  'project-folder-changed': [root: string, folder: ProjectFolderInfo]
  /** An entry the window's file panel follows in a folder of another computer's changed. */
  'files-changed': [folder: string, entry: string]
  /** Issues created or changed there, or that show now, by their ids in the window. */
  'issues-changed': [issues: Issue[]]
  /** Issues deleted there, or that no longer show. */
  'issues-deleted': [ids: number[]]
  'scheduled-tasks-changed': []
}

/**
 * The computers this one connects to: it pairs with one when the user adds
 * it, and stays connected to each, to show its projects, and what this
 * computer's window shows of them besides (see `ComputerMirror`).
 */
export class RemoteComputers extends EventEmitter<RemoteComputersEvents> {
  private readonly links = new Map<string, ComputerLink>()
  /** By the computer's id, also while it is not connected. */
  private readonly mirrors = new Map<string, ComputerMirror>()

  constructor(
    private readonly options: {
      store: RemoteStore
      /** This computer's name, as the others show it. */
      name(): string
      /** Whether this computer has a session of its own, saved or not, by an id. */
      isLocal?(id: string): boolean
      /** For tests: how long a call waits for its answer, but one of `UNTIMED_HOST_CALLS`. */
      callTimeoutMs?: number
    },
  ) {
    super()
  }

  /** The sessions of the computers' projects, as the window knows them. */
  sessions(): SessionInfo[] {
    return [...this.mirrors.values()].flatMap((mirror) => mirror.listSessions())
  }

  savedSessions(): SavedSessionInfo[] {
    return [...this.mirrors.values()].flatMap((mirror) => mirror.listSavedSessions())
  }

  /** The saved sessions the computers archived. */
  archived(): ArchivedSessionInfo[] {
    return [...this.mirrors.values()].flatMap((mirror) => mirror.listArchived())
  }

  /** The scheduled tasks of the computers, by their ids in the window (see `remoteId`). */
  scheduledTasks(): ScheduledTask[] {
    return [...this.mirrors.values()].flatMap((mirror) => mirror.scheduledTasks.list())
  }

  /** By the root of each project, as the window knows it. */
  worktrees(): Record<string, WorktreeInfo[]> {
    return Object.fromEntries(
      [...this.mirrors.values()].flatMap((mirror) => mirror.listWorktrees()),
    )
  }

  /** By the root of each project, as the window knows it. */
  projectFolders(): Record<string, ProjectFolderInfo> {
    return Object.fromEntries([...this.mirrors.values()].flatMap((mirror) => mirror.listFolders()))
  }

  /** The issues of the computers, by their ids in the window (see `remoteId`), as are the rest. */
  issues(): Issue[] {
    return [...this.mirrors.values()].flatMap((mirror) => mirror.issues.list())
  }

  /**
   * The computer of an id the window gives to another computer's issue,
   * label, group or project (see `remoteId`).
   */
  ofId(id: number): ComputerMirror | undefined {
    const slot = parseRemoteId(id)?.slot
    return slot === undefined ? undefined : this.ofSlot(slot)
  }

  /** The computer with this slot (see `RemoteComputer.slot`). */
  ofSlot(slot: number): ComputerMirror | undefined {
    return [...this.mirrors.values()].find((mirror) => mirror.slot === slot)
  }

  /** The computer of a session the window knows, or is starting there. */
  ofSession(id: string): ComputerMirror | undefined {
    return [...this.mirrors.values()].find((mirror) => mirror.hasSession(id))
  }

  ofSavedSession(id: string): ComputerMirror | undefined {
    return [...this.mirrors.values()].find((mirror) => mirror.hasSavedSession(id))
  }

  /** The computer of a saved session the window knows, archived or not. */
  ofRecord(id: string): ComputerMirror | undefined {
    return [...this.mirrors.values()].find(
      (mirror) => mirror.hasSavedSession(id) || mirror.hasArchived(id),
    )
  }

  /** The computer added with this id. */
  byId(id: string): ComputerMirror | undefined {
    return this.mirrors.get(id)
  }

  /** The computer of a path the window gives as one of another computer's (see `remotePath`). */
  ofPath(path: string): ComputerMirror | undefined {
    return [...this.mirrors.values()].find((mirror) => mirror.ownPath(path) !== null)
  }

  /**
   * Whether a path the window gives is the root of a project of another
   * computer, as that computer last listed them.
   */
  hasProject(root: string): boolean {
    const there = parseRemotePath(root)
    if (there === null) return false
    const computer = this.options.store.computers().find((known) => known.id === there.computerId)
    return computer?.projects.some((project) => project.root === there.path) === true
  }

  /** The window shows none of the computers' sessions, as after it reloaded. */
  leaveSessions(): void {
    for (const mirror of this.mirrors.values()) mirror.leaveSessions()
  }

  /**
   * The window got the focus: the computers connected read their projects'
   * worktrees and folders again, as this one does then.
   */
  windowFocused(): void {
    for (const mirror of this.mirrors.values()) mirror.windowFocused()
  }

  /** Connects to every computer that was added. */
  start(): void {
    for (const computer of this.options.store.computers()) this.link(computer)
    this.emit('changed')
  }

  stop(): void {
    for (const link of this.links.values()) link.stop()
    this.links.clear()
  }

  list(): RemoteComputer[] {
    return this.options.store.computers().map((computer) => this.view(computer))
  }

  /**
   * Pairs with the computer at an address, with the code it shows, and adds
   * it, in the place of the one with the id `replacing` when it is given:
   * the computer paired again.
   */
  async add(text: string, code: string, replacing?: string): Promise<AddComputerResult> {
    const address = parseAddress(text)
    if (address === null) return { ok: false, error: 'invalid-address' }
    return this.pair({ hosts: [address.host], port: address.port, code }, replacing)
  }

  /** The same, by the link the computer gives beside the code (see `pairingLink`). */
  async addByLink(text: string, replacing?: string): Promise<AddComputerResult> {
    const target = readPairingLink(text.trim())
    if (target === null) return { ok: false, error: 'invalid-link' }
    const result = await this.pair(target, replacing)
    // The computer shows a newer code by now: no one mistyped the link's.
    return !result.ok && result.error === 'wrong-code' ? { ok: false, error: 'expired' } : result
  }

  private async pair(place: PairingPlace, replacing?: string): Promise<AddComputerResult> {
    const { store } = this.options
    const identity = store.identity()
    const opened = await openToPair(place, identity)
    if (!opened.ok) return opened
    const { socket, fingerprint, host } = opened
    try {
      if (fingerprint === identity.fingerprint) return { ok: false, error: 'self' }
      const outcome = await pairAsClient(socket, {
        code: place.code,
        name: this.options.name(),
        fingerprint: identity.fingerprint,
        hostFingerprint: fingerprint,
      })
      if (!outcome.ok) return { ok: false, error: outcome.error }
      const previous = store.computers().find((known) => known.id === fingerprint)
      const computer: StoredComputer = {
        id: fingerprint,
        // Kept for the same computer. One paired again with another certificate takes a new
        // one: it may be Hoot set up again there, with other things under the same numbers.
        slot: previous?.slot ?? store.newSlot(),
        name: outcome.hostName,
        host,
        port: place.port,
        addedAt: previous?.addedAt ?? Date.now(),
        projects: previous?.projects ?? [],
      }
      for (const id of [fingerprint, replacing]) {
        if (id === undefined) continue
        this.links.get(id)?.stop()
        this.links.delete(id)
      }
      // Another computer's, which the window then no longer shows.
      if (replacing !== undefined && replacing !== fingerprint) this.forgetMirror(replacing)
      store.saveComputer(computer, replacing ?? fingerprint)
      this.link(computer)
      this.emit('changed')
      return { ok: true, computer: this.view(computer) }
    } finally {
      socket.end()
      setTimeout(() => socket.destroy(), CLOSE_TIMEOUT_MS).unref()
    }
  }

  remove(id: string): void {
    this.links.get(id)?.stop()
    this.links.delete(id)
    this.forgetMirror(id)
    this.options.store.removeComputer(id)
    this.emit('changed')
  }

  reconnect(id: string): void {
    this.links.get(id)?.reconnect()
  }

  /**
   * Tries again now to connect to every computer that is offline, or whose
   * Hoot was older: after sleep, say.
   */
  reconnectOffline(): void {
    for (const link of this.links.values()) {
      if (link.connection === 'offline' || link.connection === 'update-there') link.reconnect()
    }
  }

  private view(computer: StoredComputer): RemoteComputer {
    return {
      id: computer.id,
      slot: computer.slot,
      name: computer.name,
      address: formatAddress({ host: computer.host, port: computer.port }),
      // Until Hoot starts connecting, as it does once it is ready.
      connection: this.links.get(computer.id)?.connection ?? 'connecting',
      projects: computer.projects,
      agents: this.mirrors.get(computer.id)?.agents ?? null,
      platform: this.links.get(computer.id)?.platform ?? null,
      windowsPty: this.links.get(computer.id)?.windowsPty ?? null,
    }
  }

  private forgetMirror(id: string): void {
    this.mirrors.get(id)?.forget()
    this.mirrors.delete(id)
  }

  /** What the window shows of a computer's projects besides them, kept from link to link. */
  private mirrorOf(computer: StoredComputer): ComputerMirror {
    const kept = this.mirrors.get(computer.id)
    if (kept !== undefined) return kept
    const mirror: ComputerMirror = new ComputerMirror(computer.id, computer.slot, {
      name: () =>
        this.options.store.computers().find((known) => known.id === computer.id)?.name ??
        computer.name,
      taken: (id) =>
        (this.options.isLocal?.(id) ?? false) ||
        [...this.mirrors.values()].some(
          (other) =>
            other !== mirror &&
            (other.hasSession(id) || other.hasSavedSession(id) || other.hasArchived(id)),
        ),
      events: {
        sessionData: (...args) => this.emit('session-data', ...args),
        sessionUpdated: (...args) => this.emit('session-updated', ...args),
        sessionHookEvent: (...args) => this.emit('session-hook-event', ...args),
        sessionsAdded: (...args) => this.emit('sessions-added', ...args),
        sessionsReconnected: (...args) => this.emit('sessions-reconnected', ...args),
        sessionClosed: (...args) => this.emit('session-closed', ...args),
        sessionRenamed: (...args) => this.emit('session-renamed', ...args),
        sessionResized: (...args) => this.emit('session-resized', ...args),
        savedSessionsChanged: () => this.emit('saved-sessions-changed'),
        archivedChanged: () => this.emit('archived-changed'),
        worktreesChanged: (...args) => this.emit('worktrees-changed', ...args),
        worktreesRemoved: (...args) => this.emit('worktrees-removed', ...args),
        projectFolderChanged: (...args) => this.emit('project-folder-changed', ...args),
        filesChanged: (...args) => this.emit('files-changed', ...args),
        agentsChanged: () => {
          if (this.mirrors.get(computer.id) === mirror) this.emit('changed')
        },
        issuesChanged: (issues) => this.emit('issues-changed', issues),
        issuesDeleted: (ids) => this.emit('issues-deleted', ids),
        scheduledTasksChanged: () => this.emit('scheduled-tasks-changed'),
      },
    })
    this.mirrors.set(computer.id, mirror)
    return mirror
  }

  private link(computer: StoredComputer): void {
    const { store } = this.options
    this.links.get(computer.id)?.stop()
    const update = (change: (computer: StoredComputer) => StoredComputer) => {
      if (this.links.get(computer.id) !== link) return
      const current = store.computers().find((known) => known.id === computer.id)
      if (current === undefined) return
      const changed = change(current)
      if (JSON.stringify(changed) === JSON.stringify(current)) return
      store.saveComputer(changed)
      this.emit('changed')
    }
    const link: ComputerLink = new ComputerLink(computer, {
      identity: () => store.identity(),
      name: this.options.name,
      callTimeoutMs: this.options.callTimeoutMs ?? CALL_TIMEOUT_MS,
      changed: () => {
        if (this.links.get(computer.id) === link) this.emit('changed')
      },
      named: (name) => update((current) => ({ ...current, name })),
      listed: (projects) => update((current) => ({ ...current, projects })),
      mirror: this.mirrorOf(computer),
    })
    this.links.set(computer.id, link)
    link.start()
  }
}
