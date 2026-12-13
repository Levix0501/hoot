import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { AddressInfo, Socket } from 'node:net'
import tls, { type TLSSocket } from 'node:tls'
import { createBirpc, type BirpcReturn } from 'birpc'
import { deserializeRpcMessage, serializeRpcMessage } from '../../pty-host/rpc-errors'
import {
  DEFAULT_REMOTE_PORT,
  formatAddress,
  PAIRING_CODE_LENGTH,
  PAIRING_CODE_LIFETIME_MS,
  REMOTE_PROTOCOL_VERSION,
  type PairedComputer,
  type RemoteProject,
  type SharingState,
} from '../../shared/remote'
import { fingerprintOf } from './certificate'
import { readLines, writeLine } from './lines'
import { pairAsHost, PAIRING_PROTOCOL } from './pairing'
import {
  CALL_TIMEOUT_MS,
  GREETING_TIMEOUT_MS,
  helloMessage,
  IDLE_TIMEOUT_MS,
  MAX_GREETING_LINE,
  MAX_SESSION_LINE,
  rpcMessage,
  SESSION_PROTOCOL,
  type ClientFunctions,
  type HostFunctions,
} from './remote-protocol'
import type { RemoteStore } from './remote-store'
import { isLocalSource, reachableAddresses } from './sources'

/** How many ports after the first one sharing tries when another program has it. */
const PORT_ATTEMPTS = 10

/** How long a TLS handshake may take. */
const HANDSHAKE_TIMEOUT_MS = 10_000

/** How many codes may be tried while pairing is open, before it stops. */
export const MAX_PAIRING_GUESSES = 5

/** How many connections may be open at once, from any computers, and from one address. */
const MAX_CONNECTIONS = 64
export const MAX_CONNECTIONS_PER_ADDRESS = 8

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
   * listened on last: by default the usual one and those after it.
   */
  ports?(): number[]
}

/** A paired computer connected to this one. */
interface Session {
  fingerprint: string
  rpc: BirpcReturn<ClientFunctions, HostFunctions>
}

/** The code shown while pairing, and how many times it was tried. */
interface Pairing {
  code: string
  expiresAt: number
  guesses: number
  timer: NodeJS.Timeout
}

function newCode(): string {
  return String(crypto.randomInt(0, 10 ** PAIRING_CODE_LENGTH)).padStart(PAIRING_CODE_LENGTH, '0')
}

/** Listens on the first of the ports that is free, and gives the port. */
async function listen(server: tls.Server, ports: number[]): Promise<number> {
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
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') break
    }
  }
  throw lastError instanceof Error ? lastError : new Error('No port was free.')
}

/**
 * This computer as a host of the others: while sharing is on, it listens
 * for them on the local network; it pairs one that has the code it shows,
 * and lists its projects to the ones that paired.
 */
export class RemoteHost extends EventEmitter<{ changed: []; paired: [name: string] }> {
  private server: tls.Server | null = null
  private status: SharingState['status'] = 'off'
  private error: string | null = null
  private port: number | null = null
  private pairing: Pairing | null = null
  private locked = false
  /** The connections that came from where they may, from before their handshakes. */
  private readonly connections = new Set<Socket>()
  /** How many of those each address has open. */
  private readonly perAddress = new Map<string, number>()
  /** Those whose handshakes ended, as TLS sockets. */
  private readonly sockets = new Set<TLSSocket>()
  private readonly sessions = new Map<TLSSocket, Session>()

  constructor(private readonly options: RemoteHostOptions) {
    super()
  }

  /** Starts listening, unless it already does; says why it could not, if it could not. */
  async start(): Promise<void> {
    if (this.server !== null) return
    let server: tls.Server
    try {
      const identity = this.options.store.identity()
      server = tls.createServer({
        key: identity.key,
        cert: identity.cert,
        minVersion: 'TLSv1.3',
        requestCert: true,
        // Neither end has a certificate anyone signed: each checks the other's fingerprint.
        rejectUnauthorized: false,
        ALPNProtocols: [SESSION_PROTOCOL, PAIRING_PROTOCOL],
        handshakeTimeout: HANDSHAKE_TIMEOUT_MS,
      })
    } catch (error) {
      this.fail(error)
      return
    }
    const allowSource = this.options.allowSource ?? isLocalSource
    server.maxConnections = MAX_CONNECTIONS
    server.on('connection', (socket: Socket) => {
      const address = socket.remoteAddress
      // Before the handshake: one from elsewhere learns nothing, not even the certificate.
      if (
        address === undefined ||
        !allowSource(address, socket.localAddress) ||
        (this.perAddress.get(address) ?? 0) >= MAX_CONNECTIONS_PER_ADDRESS
      ) {
        socket.destroy()
        return
      }
      // Ended when sharing stops, also while its handshake goes on.
      this.connections.add(socket)
      this.perAddress.set(address, (this.perAddress.get(address) ?? 0) + 1)
      socket.once('close', () => {
        this.connections.delete(socket)
        const left = (this.perAddress.get(address) ?? 1) - 1
        if (left > 0) this.perAddress.set(address, left)
        else this.perAddress.delete(address)
      })
    })
    server.on('secureConnection', (socket) => this.accept(socket))
    // A handshake that failed or timed out: the socket is gone already.
    server.on('tlsClientError', () => {})
    this.server = server
    // The port it listened on last first, where the other computers look for it.
    const kept = this.options.store.port
    const usual =
      this.options.ports?.() ??
      Array.from({ length: PORT_ATTEMPTS }, (_, index) => DEFAULT_REMOTE_PORT + index)
    const ports = kept === null ? usual : [kept, ...usual.filter((port) => port !== kept)]
    try {
      const port = await listen(server, ports)
      if (this.server !== server) return
      this.status = 'listening'
      this.error = null
      this.port = port
      this.options.store.setPort(port)
      server.on('error', (error) => console.error('Sharing with other computers failed:', error))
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
    for (const socket of this.sockets) socket.destroy()
    for (const socket of this.connections) socket.destroy()
    this.emit('changed')
    if (server === null) return
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  private fail(error: unknown): void {
    this.status = 'failed'
    this.error = error instanceof Error ? error.message : String(error)
    this.emit('changed')
  }

  state(): SharingState {
    const listening = this.status === 'listening' && this.port !== null
    const port = this.port ?? DEFAULT_REMOTE_PORT
    return {
      on: this.options.store.sharing,
      status: this.status,
      error: this.error,
      addresses: listening ? reachableAddresses().map((host) => formatAddress({ host, port })) : [],
      pairing:
        this.pairing !== null
          ? { code: this.pairing.code, expiresAt: this.pairing.expiresAt }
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
    this.locked = false
    this.nextCode(0)
    this.emit('changed')
  }

  stopPairing(): void {
    if (this.pairing === null && !this.locked) return
    this.endPairing()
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

  /** Lists the projects again to every connected computer. */
  projectsChanged(): void {
    if (this.sessions.size === 0) return
    const projects = this.options.listProjects()
    for (const session of this.sessions.values()) session.rpc.projectsChanged(projects)
  }

  private nextCode(guesses: number): void {
    const expiresAt = Date.now() + PAIRING_CODE_LIFETIME_MS
    const timer = setTimeout(() => {
      // Guesses carry over: a new code does not give more of them.
      this.nextCode(this.pairing?.guesses ?? 0)
      this.emit('changed')
    }, PAIRING_CODE_LIFETIME_MS)
    timer.unref()
    this.pairing = { code: newCode(), expiresAt, guesses, timer }
  }

  private endPairing(): void {
    if (this.pairing !== null) clearTimeout(this.pairing.timer)
    this.pairing = null
  }

  private accept(socket: TLSSocket): void {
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
    else if (socket.alpnProtocol === PAIRING_PROTOCOL) void this.pair(socket, fingerprint)
    else if (socket.alpnProtocol === SESSION_PROTOCOL) this.serve(socket, fingerprint)
    else socket.destroy()
  }

  private async pair(socket: TLSSocket, fingerprint: string): Promise<void> {
    const outcome = await pairAsHost(socket, {
      guess: () => {
        const pairing = this.pairing
        if (pairing === null) return { failure: this.locked ? 'locked' : 'expired' }
        // The others being tried took the last guesses.
        if (pairing.guesses >= MAX_PAIRING_GUESSES) return { failure: 'locked' }
        pairing.guesses++
        return { code: pairing.code }
      },
      use: (code) => {
        if (this.pairing?.code !== code) return false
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
    } else if (this.pairing !== null && this.pairing.guesses >= MAX_PAIRING_GUESSES) {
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
      writeLine(socket, { type: 'refused', reason })
      socket.destroySoon()
    }
    let onMessage = (message: unknown) => {
      const hello = helloMessage.safeParse(message)
      if (!hello.success) {
        socket.destroy()
        return
      }
      const paired = this.options.store.paired().find((known) => known.id === fingerprint)
      if (paired === undefined) {
        refuse('unpaired')
        return
      }
      if (hello.data.protocol !== REMOTE_PROTOCOL_VERSION) {
        refuse('incompatible')
        return
      }
      clearTimeout(greeting)
      if (hello.data.name !== paired.name) {
        this.options.store.addPaired({ ...paired, name: hello.data.name })
      }
      writeLine(socket, {
        type: 'welcome',
        protocol: REMOTE_PROTOCOL_VERSION,
        name: this.options.name(),
      })
      let rpcHandler: ((message: unknown) => unknown) | null = null
      const functions: HostFunctions = {
        listProjects: () => this.options.listProjects(),
        ping: () => true,
      }
      const rpc = createBirpc<ClientFunctions, HostFunctions>(functions, {
        post: (outgoing) => writeLine(socket, outgoing),
        on: (handler) => {
          rpcHandler = handler
        },
        serialize: serializeRpcMessage,
        deserialize: deserializeRpcMessage,
        eventNames: ['projectsChanged'],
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
      this.sessions.set(socket, { fingerprint, rpc })
      socket.once('close', () => {
        this.sessions.delete(socket)
        if (!rpc.$closed) rpc.$close(new Error('The connection closed.'))
        this.emit('changed')
      })
      this.emit('changed')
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
