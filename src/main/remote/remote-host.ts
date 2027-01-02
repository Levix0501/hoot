import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { AddressInfo, Socket } from 'node:net'
import os from 'node:os'
import tls, { type TLSSocket } from 'node:tls'
import { createBirpc, type BirpcReturn } from 'birpc'
import { deserializeRpcMessage, serializeRpcMessage } from '../../pty-host/rpc-errors'
import { messages } from '../../shared/i18n/messages'
import type { Issue } from '../../shared/issues'
import type { ScheduledTask } from '../../shared/scheduled-tasks'
import type { QueuedIssue } from '../../shared/work-queue'
import {
  DEFAULT_REMOTE_PORT,
  formatAddress,
  formatRelayAddress,
  PAIRING_CODE_LENGTH,
  PAIRING_CODE_LIFETIME_MS,
  pairingLink,
  REMOTE_PROTOCOL_VERSION,
  type PairedComputer,
  type RemoteAddress,
  type RemoteProject,
  type SharingState,
} from '../../shared/remote'
import { windowsPtyFor, type WindowsPty } from '../../shared/windows-pty'
import { fingerprintOf } from './certificate'
import { readLines, writeLine } from './lines'
import { pairAsHost, PAIRING_PROTOCOL } from './pairing'
import { RelayLink } from './relay-link'
import {
  CALL_TIMEOUT_MS,
  CLIENT_EVENTS,
  GREETING_TIMEOUT_MS,
  helloMessage,
  helloVersion,
  IDLE_TIMEOUT_MS,
  MAX_GREETING_LINE,
  MAX_LISTED,
  MAX_SESSION_LINE,
  rpcMessage,
  SESSION_PROTOCOL,
  type ClientFunctions,
  type HostEvents,
  type HostFunctions,
  type HostState,
} from './remote-protocol'
import type { RemoteStore } from './remote-store'
import { isLocalSource, reachableAddresses } from './sources'

/** How many ports after the first one sharing tries when another program has it. */
const PORT_ATTEMPTS = 10

/** How long a TLS handshake may take. */
const HANDSHAKE_TIMEOUT_MS = 10_000

/** How many codes may be tried while pairing is open, before it stops. */
export const MAX_PAIRING_GUESSES = 5

/**
 * How many connections may be open at once, from any computers, and from one
 * address: so many over the network, and as many through the relay.
 */
export const MAX_CONNECTIONS = 64
export const MAX_CONNECTIONS_PER_ADDRESS = 8

/** What a paired computer's window does as a viewer of the host's sessions and files. */
type ViewerFunctions =
  | 'resizeSession'
  | 'leaveSession'
  | 'watchFiles'
  | 'openChatView'
  | 'closeChatView'

/** What a paired computer does as itself, from any of its connections: its talks with the agent that writes issues. */
type ComputerFunctions = 'sendIssueChat' | 'stopIssueChat' | 'forgetIssueChat'

/** The most a part of a listing holds as JSON, well within a line (see `MAX_SESSION_LINE`). */
const LISTING_PART_LENGTH = 8 * 1024 * 1024

/**
 * Items in parts of at most `MAX_LISTED` items and `LISTING_PART_LENGTH` as
 * JSON, but for an item longer than that, which makes a part of its own.
 */
export function listingParts<T>(items: readonly T[]): T[][] {
  const parts: T[][] = []
  let part: T[] = []
  let length = 0
  for (const item of items) {
    const itemLength = JSON.stringify(item).length + 1
    if (
      part.length === MAX_LISTED ||
      (part.length > 0 && length + itemLength > LISTING_PART_LENGTH)
    ) {
      parts.push(part)
      part = []
      length = 0
    }
    part.push(item)
    length += itemLength
  }
  if (part.length > 0) parts.push(part)
  return parts
}

/**
 * What the host does for a paired computer besides listing its projects, as
 * it does for its own window, which checks what comes in the same way: it
 * may be anything. A paired computer's window is a viewer of the host's
 * sessions, as the host's own is, which `viewer` names; `computer` names the
 * paired computer, by its fingerprint, whichever of its connections it is.
 */
export type HostApi = {
  [
    K in Exclude<
      keyof HostFunctions,
      'ping' | 'leaveSessions' | ViewerFunctions | ComputerFunctions
    >
  ]: (...args: unknown[]) => ReturnType<HostFunctions[K]>
} & {
  [K in ViewerFunctions]: (viewer: string, ...args: unknown[]) => ReturnType<HostFunctions[K]>
} & {
  [K in ComputerFunctions]: (computer: string, ...args: unknown[]) => ReturnType<HostFunctions[K]>
} & {
  /**
   * A viewer shows none of the sessions nor files: its window reloaded, or
   * its computer's connection closed.
   */
  viewerLeft(viewer: string): void
  /** Settles once what `state` gives is known, as after Hoot started. */
  ready(): Promise<void>
  /** What the computers show of this one now. */
  state(): HostState
  /** What the computers show of this one's issues now. */
  issues(): Issue[]
  /** What the computers show of this one's scheduled tasks now. */
  scheduledTasks(): ScheduledTask[]
  /** The Tasks page's queue now. */
  queue(): QueuedIssue[]
}

export interface RemoteHostOptions {
  store: RemoteStore
  /** The projects this computer lists to the others. */
  listProjects(): RemoteProject[]
  /** This computer's name, as the others show it. */
  name(): string
  /** Whether a connection from `remote` to `local` may go on: by default, one from the local network. */
  allowSource?(remote: string | undefined, local: string | undefined): boolean
  /**
   * The ports to listen on, the first that is free, after the one it
   * listened on last: by default the usual one and those after it, then one
   * the system picks.
   */
  ports?(): number[]
  /** For tests: the addresses this computer has, by default those of its network interfaces. */
  addresses?(): string[]
  /** For tests: the system the others are told this computer has, by default its own. */
  platform?: string
  /** For tests: the pseudo terminal sessions here run in, by default this computer's. */
  windowsPty?: WindowsPty | null
}

/** A paired computer connected to this one. */
interface Session {
  /** The viewer this connection's window is. */
  viewer: string
  fingerprint: string
  /** Whether it wants raw terminal output (`sessionData`). */
  terminalData: boolean
  rpc: BirpcReturn<ClientFunctions, HostFunctions>
}

/** The code shown while pairing, and how many times it was tried. */
interface Pairing {
  code: string
  /** What the link holds to pair through the relay with, instead of the code. */
  secret: string
  expiresAt: number
  guesses: number
  timer: NodeJS.Timeout
}

function newCode(): string {
  return String(crypto.randomInt(0, 10 ** PAIRING_CODE_LENGTH)).padStart(PAIRING_CODE_LENGTH, '0')
}

/**
 * The connections that came one way, over the network or through the relay,
 * from before their handshakes. Each way has its own, so that those who come
 * through the relay, as anyone may, take no place of those on the network.
 */
class Connections {
  private readonly open = new Set<Socket>()
  /** How many of them each address has. */
  private readonly perAddress = new Map<string, number>()

  /** Takes a connection in from `address`, unless there are too many. Says whether it did. */
  add(socket: Socket, address: string): boolean {
    const others = this.perAddress.get(address) ?? 0
    if (this.open.size >= MAX_CONNECTIONS || others >= MAX_CONNECTIONS_PER_ADDRESS) return false
    this.open.add(socket)
    this.perAddress.set(address, others + 1)
    socket.once('close', () => {
      this.open.delete(socket)
      const left = (this.perAddress.get(address) ?? 1) - 1
      if (left > 0) this.perAddress.set(address, left)
      else this.perAddress.delete(address)
    })
    return true
  }

  /** Ends them all, also those whose handshakes go on. */
  end(): void {
    for (const socket of this.open) socket.destroy()
  }
}

/** What `listenOnFirstFree` needs of a server. */
interface Listening {
  once(event: 'error', listener: (error: Error) => void): unknown
  once(event: 'listening', listener: () => void): unknown
  off(event: 'error', listener: (error: Error) => void): unknown
  off(event: 'listening', listener: () => void): unknown
  listen(port: number): unknown
  address(): AddressInfo | string | null
}

/**
 * Listens on the first of the ports that is free, and gives the port. A
 * port Windows keeps for itself, as for Hyper-V, is refused as not allowed
 * rather than taken, and is passed over too.
 */
export async function listenOnFirstFree(server: Listening, ports: number[]): Promise<number> {
  let lastError: unknown = null
  for (const port of ports) {
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => {
          server.off('listening', onListening)
          reject(error)
        }
        const onListening = () => {
          server.off('error', onError)
          resolve()
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(port)
      })
      return (server.address() as AddressInfo).port
    } catch (error) {
      lastError = error
      const { code } = error as NodeJS.ErrnoException
      if (code !== 'EADDRINUSE' && code !== 'EACCES') break
    }
  }
  throw lastError instanceof Error ? lastError : new Error(messages().computers.noFreePort)
}

/**
 * This computer as a host of the others: while sharing is on, it listens
 * for them on the local network, and takes those that come from elsewhere
 * through its relay, if it has one; it pairs one that has the code it
 * shows, and lists its projects to the ones that paired.
 *
 * Through the relay, the code pairs no one: anyone may try there, and it is
 * short enough to be guessed. The secret in the link does, which is not.
 */
export class RemoteHost extends EventEmitter<{ changed: []; paired: [name: string] }> {
  private server: tls.Server | null = null
  private status: SharingState['status'] = 'off'
  private error: string | null = null
  private port: number | null = null
  private pairing: Pairing | null = null
  /** Whether codes are shown: a new one each time the last runs out. */
  private showing = false
  private locked = false
  /** This computer's place at its relay, while it shares and has one. */
  private relay: RelayLink | null = null
  private readonly local = new Connections()
  private readonly relayed = new Connections()
  /** Those whose handshakes ended, as TLS sockets. */
  private readonly sockets = new Set<TLSSocket>()
  private readonly sessions = new Map<TLSSocket, Session>()
  /** The same, by the viewer each connection's window is. */
  private readonly viewers = new Map<string, Session>()
  private api: HostApi | null = null
  private readonly apiSet = Promise.withResolvers<HostApi>()
  /** How many connections were served, which tells their viewers apart. */
  private served = 0
  /** The ids of the projects listed last, whose issues the computers show. */
  private listedProjects: string | null = null

  constructor(private readonly options: RemoteHostOptions) {
    super()
  }

  /** What Hoot does for paired computers, from when it can. */
  setApi(api: HostApi): void {
    this.api = api
    this.apiSet.resolve(api)
  }

  /** Tells every connected computer something that happened here. */
  broadcast<K extends keyof HostEvents>(event: K, ...args: Parameters<HostEvents[K]>): void {
    this.tellSessions(null, event, ...args)
  }

  /** Tells every connected computer except those whose viewers are in `excluded`. */
  broadcastExcept<K extends keyof HostEvents>(
    excluded: ReadonlySet<string>,
    event: K,
    ...args: Parameters<HostEvents[K]>
  ): void {
    this.tellSessions(excluded, event, ...args)
  }

  private tellSessions<K extends keyof HostEvents>(
    excluded: ReadonlySet<string> | null,
    event: K,
    ...args: Parameters<HostEvents[K]>
  ): void {
    for (const session of this.sessions.values()) {
      // Chat-only clients opt out of raw terminal output.
      if ((event as string) === 'sessionData' && !session.terminalData) continue
      if (excluded?.has(session.viewer) === true) continue
      const send = session.rpc.$callEvent as (
        name: K,
        ...rest: Parameters<HostEvents[K]>
      ) => Promise<void>
      // A connection that closed meanwhile is ended already.
      send(event, ...args).catch(() => {})
    }
  }

  /** Tells one connected computer's window something meant for it alone. */
  tell<K extends keyof HostEvents>(
    viewer: string,
    event: K,
    ...args: Parameters<HostEvents[K]>
  ): void {
    const session = this.viewers.get(viewer)
    if (session === undefined) return
    const send = session.rpc.$callEvent as (
      name: K,
      ...rest: Parameters<HostEvents[K]>
    ) => Promise<void>
    send(event, ...args).catch(() => {})
  }

  /** Tells one paired computer something meant for it alone, over each of its connections. */
  tellComputer<K extends keyof HostEvents>(
    computer: string,
    event: K,
    ...args: Parameters<HostEvents[K]>
  ): void {
    for (const session of this.sessions.values()) {
      if (session.fingerprint !== computer) continue
      const send = session.rpc.$callEvent as (
        name: K,
        ...rest: Parameters<HostEvents[K]>
      ) => Promise<void>
      send(event, ...args).catch(() => {})
    }
  }

  /**
   * Makes a TLS server that shows this computer's certificate, for the
   * connections that come through the relay, or for those that do not.
   */
  private makeServer(relayed: boolean): tls.Server {
    const identity = this.options.store.identity()
    const server = tls.createServer({
      key: identity.key,
      cert: identity.cert,
      minVersion: 'TLSv1.3',
      requestCert: true,
      // Neither end has a certificate anyone signed: each checks the other's fingerprint.
      rejectUnauthorized: false,
      ALPNProtocols: [SESSION_PROTOCOL, PAIRING_PROTOCOL],
      handshakeTimeout: HANDSHAKE_TIMEOUT_MS,
    })
    server.on('secureConnection', (socket) => this.accept(socket, relayed))
    // A handshake that failed or timed out: the socket is gone already.
    server.on('tlsClientError', () => {})
    return server
  }

  /** Starts listening, unless it already does; says why it could not, if it could not. */
  async start(): Promise<void> {
    if (this.server !== null) return
    let server: tls.Server
    try {
      server = this.makeServer(false)
    } catch (error) {
      this.fail(error)
      return
    }
    const allowSource = this.options.allowSource ?? isLocalSource
    server.on('connection', (socket: Socket) => {
      const address = socket.remoteAddress
      // Before the handshake: one from elsewhere learns nothing, not even the certificate.
      if (
        address === undefined ||
        !allowSource(address, socket.localAddress) ||
        !this.local.add(socket, address)
      ) {
        socket.destroy()
      }
    })
    this.server = server
    // The port it listened on last first, where the other computers look for it.
    const kept = this.options.store.port
    const usual = this.options.ports?.() ?? [
      ...Array.from({ length: PORT_ATTEMPTS }, (_, index) => DEFAULT_REMOTE_PORT + index),
      // The system's pick, which it then listens on first next time.
      0,
    ]
    const ports = kept === null ? usual : [kept, ...usual.filter((port) => port !== kept)]
    try {
      const port = await listenOnFirstFree(server, ports)
      if (this.server !== server) return
      this.status = 'listening'
      this.error = null
      this.port = port
      this.options.store.setPort(port)
      server.on('error', (error) => console.error('Sharing with other computers failed:', error))
      this.joinRelay()
      this.emit('changed')
    } catch (error) {
      if (this.server !== server) return
      this.server = null
      server.close()
      this.fail(error)
    }
  }

  /** Stops listening and ends every connection, and pairing. */
  async stop(): Promise<void> {
    const server = this.server
    this.server = null
    this.status = 'off'
    this.error = null
    this.port = null
    this.endPairing()
    this.locked = false
    this.leaveRelay()
    for (const socket of this.sockets) socket.destroy()
    this.local.end()
    this.emit('changed')
    if (server === null) return
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  /** Leaves the relay for another, or for none. */
  setRelay(address: RemoteAddress | null): void {
    this.leaveRelay()
    this.options.store.setRelay(address)
    this.joinRelay()
    this.emit('changed')
  }

  /** Takes this computer's place at its relay anew, if it has one: after sleep, say. */
  reconnectRelay(): void {
    this.relay?.start()
  }

  private joinRelay(): void {
    const address = this.options.store.relay
    if (address === null || this.status !== 'listening') return
    // Listens on no port: it is given the connections that come through the relay.
    const server = this.makeServer(true)
    this.relay = new RelayLink({
      address,
      identity: () => this.options.store.identity(),
      changed: () => this.emit('changed'),
      called: (socket, from) => {
        if (this.relayed.add(socket, from)) server.emit('connection', socket)
        // Once the answer is sent, so that the relay ends the call at once.
        else socket.destroySoon()
      },
    })
    this.relay.start()
  }

  private leaveRelay(): void {
    this.relay?.stop()
    this.relay = null
    this.relayed.end()
  }

  /** The addresses on the network this computer can be reached at, without the port. */
  private addresses(): string[] {
    return this.options.addresses?.() ?? reachableAddresses()
  }

  private fail(error: unknown): void {
    this.status = 'failed'
    this.error = error instanceof Error ? error.message : String(error)
    this.emit('changed')
  }

  state(): SharingState {
    const listening = this.status === 'listening' && this.port !== null
    const port = this.port ?? DEFAULT_REMOTE_PORT
    const hosts = listening ? this.addresses() : []
    const { relay } = this.options.store
    const { pairing } = this
    return {
      on: this.options.store.sharing,
      status: this.status,
      error: this.error,
      addresses: hosts.map((host) => formatAddress({ host, port })),
      relay: relay && {
        address: formatRelayAddress(relay),
        connection: this.relay?.connection ?? 'offline',
      },
      pairing:
        pairing !== null
          ? {
              code: pairing.code,
              expiresAt: pairing.expiresAt,
              link:
                hosts.length > 0
                  ? pairingLink({
                      hosts,
                      port,
                      code: pairing.code,
                      fingerprint: this.options.store.identity().fingerprint,
                      ...(relay && { relay: { ...relay, secret: pairing.secret } }),
                    })
                  : null,
            }
          : this.locked
            ? 'locked'
            : null,
    }
  }

  /** The computers that paired with this one, and whether each is connected now. */
  pairedComputers(): PairedComputer[] {
    const connected = new Set([...this.sessions.values()].map((session) => session.fingerprint))
    return this.options.store.paired().map((paired) => ({
      id: paired.id,
      name: paired.name,
      connected: connected.has(paired.id),
    }))
  }

  /** Shows a code to pair a computer with, a new one each time the last runs out, until stopped. */
  startPairing(): void {
    if (this.server === null) return
    this.endPairing()
    this.showing = true
    this.locked = false
    this.nextCode(0)
    this.emit('changed')
  }

  /**
   * Shows no more codes. The one shown pairs no one from then on, unless
   * its link was copied, and may still be on its way to the other device:
   * then it does until it runs out.
   */
  stopPairing(linkCopied = false): void {
    if (this.pairing === null && !this.locked) return
    if (!linkCopied) this.endPairing()
    this.showing = false
    this.locked = false
    this.emit('changed')
  }

  /** Forgets a computer that paired, and ends its connections. */
  removePaired(id: string): void {
    this.options.store.removePaired(id)
    for (const [socket, session] of this.sessions) {
      if (session.fingerprint === id) socket.destroy()
    }
    this.emit('changed')
  }

  /**
   * Lists the projects again to every connected computer, and the issues
   * and scheduled tasks when other projects are listed: those of a project
   * removed no longer show, and those of one added again do.
   */
  projectsChanged(): void {
    const before = this.listedProjects
    const projects = this.listProjects()
    const others = this.listedProjects !== before
    for (const session of this.sessions.values()) {
      session.rpc.projectsChanged(projects).catch(() => {})
      if (others && this.api !== null) {
        this.listIssues(session.rpc, this.api)
        this.listScheduledTasks(session.rpc, this.api)
      }
    }
  }

  /** Lists the scheduled tasks again to every connected computer: one was made, changed, run or deleted. */
  scheduledTasksChanged(): void {
    if (this.api === null) return
    for (const session of this.sessions.values()) this.listScheduledTasks(session.rpc, this.api)
  }

  /** The projects to list, whose ids it keeps. */
  private listProjects(): RemoteProject[] {
    const projects = this.options.listProjects()
    this.listedProjects = JSON.stringify(
      projects.map((project) => project.id).toSorted((a, b) => a - b),
    )
    return projects
  }

  /** Tells a computer that connected what it shows of this one besides the projects. */
  private async list(rpc: BirpcReturn<ClientFunctions, HostFunctions>): Promise<void> {
    const api = await this.apiSet.promise
    try {
      await api.ready()
    } catch (error) {
      console.error('Could not list this computer’s sessions to another:', error)
      return
    }
    if (rpc.$closed) return
    rpc.listed(api.state()).catch(() => {})
    this.listIssues(rpc, api)
    this.listScheduledTasks(rpc, api)
    this.listQueue(rpc, api)
  }

  /** Tells a computer connected the queue, after its issues (see `queueChanged`). */
  private listQueue(rpc: BirpcReturn<ClientFunctions, HostFunctions>, api: HostApi): void {
    let queued: QueuedIssue[]
    try {
      queued = api.queue()
    } catch (error) {
      console.error('Could not list this computer’s queue to another:', error)
      return
    }
    rpc.queueChanged(queued).catch(() => {})
  }

  /** Lists this computer's issues to a computer connected, in parts (see `issuesListing`). */
  private listIssues(rpc: BirpcReturn<ClientFunctions, HostFunctions>, api: HostApi): void {
    let issues: Issue[]
    try {
      issues = api.issues()
    } catch (error) {
      console.error('Could not list this computer’s issues to another:', error)
      return
    }
    for (const part of listingParts(issues)) rpc.issuesListing(part).catch(() => {})
    rpc.issuesListed().catch(() => {})
  }

  /** Lists this computer's scheduled tasks to a computer connected, in parts (see `routinesListing`). */
  private listScheduledTasks(rpc: BirpcReturn<ClientFunctions, HostFunctions>, api: HostApi): void {
    let tasks: ScheduledTask[]
    try {
      tasks = api.scheduledTasks()
    } catch (error) {
      console.error('Could not list this computer’s scheduled tasks to another:', error)
      return
    }
    for (const part of listingParts(tasks)) rpc.routinesListing(part).catch(() => {})
    rpc.routinesListed().catch(() => {})
  }

  private nextCode(guesses: number): void {
    const expiresAt = Date.now() + PAIRING_CODE_LIFETIME_MS
    const timer = setTimeout(() => {
      // Guesses carry over: a new code does not give more of them.
      if (this.showing) this.nextCode(this.pairing?.guesses ?? 0)
      else this.endPairing()
      this.emit('changed')
    }, PAIRING_CODE_LIFETIME_MS)
    timer.unref()
    const secret = crypto.randomBytes(16).toString('base64url')
    this.pairing = { code: newCode(), secret, expiresAt, guesses, timer }
  }

  private endPairing(): void {
    if (this.pairing !== null) clearTimeout(this.pairing.timer)
    this.pairing = null
  }

  private accept(socket: TLSSocket, relayed: boolean): void {
    const certificate = socket.getPeerCertificate(true)
    const raw = (certificate as { raw?: Buffer } | null)?.raw
    if (this.server === null || !raw) {
      socket.destroy()
      return
    }
    const fingerprint = fingerprintOf(raw)
    this.sockets.add(socket)
    socket.on('error', () => {})
    socket.once('close', () => this.sockets.delete(socket))
    socket.setTimeout(IDLE_TIMEOUT_MS, () => socket.destroy())
    if (fingerprint === this.options.store.identity().fingerprint) socket.destroy()
    else if (socket.alpnProtocol === PAIRING_PROTOCOL) void this.pair(socket, fingerprint, relayed)
    else if (socket.alpnProtocol === SESSION_PROTOCOL) this.serve(socket, fingerprint)
    else socket.destroy()
  }

  private async pair(socket: TLSSocket, fingerprint: string, relayed: boolean): Promise<void> {
    const outcome = await pairAsHost(socket, {
      guess: () => {
        const pairing = this.pairing
        if (pairing === null) return { failure: this.locked ? 'locked' : 'expired' }
        // No one guesses it, so tries are not counted, with which anyone could end pairing.
        if (relayed) return { code: pairing.secret }
        // The others being tried took the last guesses.
        if (pairing.guesses >= MAX_PAIRING_GUESSES) return { failure: 'locked' }
        pairing.guesses++
        return { code: pairing.code }
      },
      use: (code) => {
        if (code !== (relayed ? this.pairing?.secret : this.pairing?.code)) return false
        this.endPairing()
        return true
      },
      name: this.options.name(),
      fingerprint: this.options.store.identity().fingerprint,
      clientFingerprint: fingerprint,
    })
    // Once the outcome is sent: pairing is over, whatever the other end does.
    socket.destroySoon()
    if (outcome.ok) {
      this.options.store.addPaired({ id: fingerprint, name: outcome.name, pairedAt: Date.now() })
      this.emit('paired', outcome.name)
      this.emit('changed')
    } else if (!relayed && this.pairing !== null && this.pairing.guesses >= MAX_PAIRING_GUESSES) {
      this.endPairing()
      this.locked = true
      this.emit('changed')
    }
  }

  /**
   * A connection of the session protocol: welcomed if it paired, then
   * served. Until then it may say hello once, and only for so long.
   */
  private serve(socket: TLSSocket, fingerprint: string): void {
    const refuse = (reason: 'unpaired' | 'incompatible') => {
      onMessage = () => {}
      writeLine(socket, { type: 'refused', reason, protocol: REMOTE_PROTOCOL_VERSION })
      socket.destroySoon()
    }
    let onMessage = (message: unknown) => {
      // The version first: a Hoot that speaks another may say the rest otherwise.
      const version = helloVersion.safeParse(message)
      if (!version.success) {
        socket.destroy()
        return
      }
      const paired = this.options.store.paired().find((known) => known.id === fingerprint)
      if (paired === undefined) {
        refuse('unpaired')
        return
      }
      if (version.data.protocol !== REMOTE_PROTOCOL_VERSION) {
        refuse('incompatible')
        return
      }
      const hello = helloMessage.safeParse(message)
      if (!hello.success) {
        socket.destroy()
        return
      }
      clearTimeout(greeting)
      if (hello.data.name !== paired.name) {
        this.options.store.addPaired({ ...paired, name: hello.data.name })
      }
      const { relay } = this.options.store
      writeLine(socket, {
        type: 'welcome',
        protocol: REMOTE_PROTOCOL_VERSION,
        name: this.options.name(),
        addresses: this.addresses(),
        relay: relay && formatRelayAddress(relay),
        platform: this.options.platform ?? process.platform,
        windowsPty:
          this.options.windowsPty !== undefined
            ? this.options.windowsPty
            : (windowsPtyFor(process.platform, os.release()) ?? null),
      })
      let rpcHandler: ((message: unknown) => unknown) | null = null
      const viewer = `${fingerprint}:${++this.served}`
      const api = (): HostApi => {
        if (this.api === null) throw new Error(messages().computers.notReady)
        return this.api
      }
      const functions: HostFunctions = {
        ping: () => true,
        getSessionSnapshot: (id) => api().getSessionSnapshot(id),
        startSession: (request) => api().startSession(request),
        closeSession: (id) => api().closeSession(id),
        writeSession: (...args) => api().writeSession(...args),
        resizeSession: (...args) => api().resizeSession(viewer, ...args),
        leaveSession: (...args) => api().leaveSession(viewer, ...args),
        leaveSessions: () => api().viewerLeft(viewer),
        renameSession: (...args) => api().renameSession(...args),
        createSavedSession: (...args) => api().createSavedSession(...args),
        renameSavedSession: (...args) => api().renameSavedSession(...args),
        setSavedSessionTitle: (...args) => api().setSavedSessionTitle(...args),
        deleteSavedSession: (id) => api().deleteSavedSession(id),
        archiveSession: (id) => api().archiveSession(id),
        unarchiveSession: (id) => api().unarchiveSession(id),
        listFolder: (...args) => api().listFolder(...args),
        listFiles: (...args) => api().listFiles(...args),
        findFile: (...args) => api().findFile(...args),
        readFile: (...args) => api().readFile(...args),
        writeFile: (...args) => api().writeFile(...args),
        addFile: (...args) => api().addFile(...args),
        watchFiles: (...args) => api().watchFiles(viewer, ...args),
        entryLocation: (...args) => api().entryLocation(...args),
        createEntry: (...args) => api().createEntry(...args),
        renameEntry: (...args) => api().renameEntry(...args),
        moveEntries: (...args) => api().moveEntries(...args),
        trashEntries: (...args) => api().trashEntries(...args),
        newWorktreeOptions: (...args) => api().newWorktreeOptions(...args),
        worktreeSubmodules: (...args) => api().worktreeSubmodules(...args),
        createWorktree: (request) => api().createWorktree(request),
        removeWorktree: (...args) => api().removeWorktree(...args),
        mergeWorktree: (...args) => api().mergeWorktree(...args),
        worktreeLosses: (...args) => api().worktreeLosses(...args),
        deleteWorktree: (...args) => api().deleteWorktree(...args),
        windowFocused: () => api().windowFocused(),
        listChatViews: () => api().listChatViews(),
        openChatView: (...args) => api().openChatView(viewer, ...args),
        closeChatView: (...args) => api().closeChatView(viewer, ...args),
        sendChatViewMessage: (...args) => api().sendChatViewMessage(...args),
        steerChatViewMessage: (...args) => api().steerChatViewMessage(...args),
        retractChatViewMessage: (...args) => api().retractChatViewMessage(...args),
        stopChatView: (...args) => api().stopChatView(...args),
        answerChatView: (...args) => api().answerChatView(...args),
        listChatViewCommands: (...args) => api().listChatViewCommands(...args),
        changeChatViewSettings: (...args) => api().changeChatViewSettings(...args),
        compactChatView: (...args) => api().compactChatView(...args),
        createIssue: (issue) => api().createIssue(issue),
        updateIssue: (...args) => api().updateIssue(...args),
        deleteIssue: (id) => api().deleteIssue(id),
        sendIssueToAgent: (...args) => api().sendIssueToAgent(...args),
        enqueueIssue: (...args) => api().enqueueIssue(...args),
        dequeueIssue: (...args) => api().dequeueIssue(...args),
        setQueuedAgent: (...args) => api().setQueuedAgent(...args),
        sendIssueChat: (...args) => api().sendIssueChat(fingerprint, ...args),
        stopIssueChat: (...args) => api().stopIssueChat(fingerprint, ...args),
        forgetIssueChat: (...args) => api().forgetIssueChat(fingerprint, ...args),
        addIssueMedia: (...args) => api().addIssueMedia(...args),
        readIssueMedia: (...args) => api().readIssueMedia(...args),
        createRoutine: (draft) => api().createRoutine(draft),
        updateRoutine: (...args) => api().updateRoutine(...args),
        duplicateRoutine: (id) => api().duplicateRoutine(id),
        deleteRoutine: (id) => api().deleteRoutine(id),
        runRoutine: (request) => api().runRoutine(request),
      }
      const rpc = createBirpc<ClientFunctions, HostFunctions>(functions, {
        post: (outgoing) => writeLine(socket, outgoing),
        on: (handler) => {
          rpcHandler = handler
        },
        serialize: serializeRpcMessage,
        deserialize: deserializeRpcMessage,
        eventNames: [...CLIENT_EVENTS],
        timeout: CALL_TIMEOUT_MS,
        // Only the functions above, not what their object inherits.
        resolver: (name, resolved) => (Object.hasOwn(functions, name) ? resolved : undefined),
      })
      onMessage = (next) => {
        const parsed = rpcMessage.safeParse(next)
        if (!parsed.success || rpcHandler === null) {
          socket.destroy()
          return
        }
        void Promise.resolve(rpcHandler(parsed.data)).catch(() => socket.destroy())
      }
      const session = { viewer, fingerprint, terminalData: hello.data.terminalData, rpc }
      this.sessions.set(socket, session)
      this.viewers.set(viewer, session)
      socket.once('close', () => {
        this.sessions.delete(socket)
        this.viewers.delete(viewer)
        if (!rpc.$closed) rpc.$close(new Error(messages().computers.connectionClosed))
        this.api?.viewerLeft(viewer)
        this.emit('changed')
      })
      this.emit('changed')
      // What the computer shows of this one, from the start: the projects at
      // once, the rest once Hoot knows it. Each is read as it is sent, so that
      // every change sent after it is newer.
      rpc.projectsChanged(this.listProjects()).catch(() => {})
      void this.list(rpc)
    }
    const greeting = setTimeout(() => socket.destroy(), GREETING_TIMEOUT_MS)
    socket.once('close', () => clearTimeout(greeting))
    readLines(
      socket,
      () => (this.sessions.has(socket) ? MAX_SESSION_LINE : MAX_GREETING_LINE),
      (message) => onMessage(message),
    )
  }
}
