import crypto from 'node:crypto'
import net, { type AddressInfo, type Socket } from 'node:net'
import tls, { type TLSSocket } from 'node:tls'
import { fingerprintOf, makeCertificate } from '../src/main/remote/certificate.ts'
import {
  computerServerName,
  MAX_RELAY_LINE,
  RELAY_PROTOCOL,
  RELAY_PROTOCOL_VERSION,
  RELAY_SERVER_NAME,
  RELAY_SILENCE_MS,
  type RelayMessage,
} from '../src/shared/relay.ts'
import { MAX_CLIENT_HELLO, readServerName } from './client-hello.ts'

const LIMITS = {
  /** How many connections may be open at once. */
  connections: 20_000,
  /** How many of them may be from one address. */
  connectionsPerAddress: 500,
  /** How many calls one computer may have at once. */
  calls: 64,
  /** How many of them may be from one address, which the devices of a household share. */
  callsPerAddress: 16,
}

const TIMES = {
  /** How long a connection may take to say what it is for, at each step. */
  greeting: 10_000,
  /** How long a computer may take to answer a call. */
  answer: 10_000,
  /** How long a computer that registered may be silent. */
  silence: RELAY_SILENCE_MS,
  /** How long nothing may pass through a call, either way. */
  idle: 5 * 60_000,
  /** The same once one of the two is gone, and the other has only what is on its way to get. */
  closing: 10_000,
}

/** The fatal alert of TLS for a server name that no one here has (RFC 6066, 3). */
const UNRECOGNIZED_NAME = Buffer.from([21, 3, 3, 0, 2, 2, 112])

export interface RelayOptions {
  /** The port to listen on; with 0, one the system picks. */
  port: number
  /** For tests: other limits. */
  limits?: Partial<typeof LIMITS>
  /** For tests: other times, in milliseconds. */
  times?: Partial<typeof TIMES>
}

export interface Relay {
  /** The port it listens on. */
  port: number
  /** Stops listening and ends every connection. */
  close(): Promise<void>
}

/** A computer that registered. */
interface Computer {
  /** The connection it is told of calls on. */
  socket: TLSSocket
  /** Those who are calling it or joined to it, with the source of each. */
  callers: Map<Socket, string>
}

/** A call that a computer was told of and has not answered. */
interface Call {
  caller: Socket
  /** The server name of the computer it is for, which alone may answer it. */
  serverName: string
  timer: NodeJS.Timeout
}

/** An IP address without what a socket for both IPv4 and IPv6 puts before an IPv4 one. */
function plainAddress(address: string | undefined): string {
  return (address ?? '').replace(/^::ffff:(?=\d+\.)/i, '')
}

/**
 * Who a connection counts as: its address, or for IPv6 the /64 network the
 * address is in, as one computer may use every address of its network.
 */
export function sourceOf(address: string | undefined): string {
  const plain = plainAddress(address)
  if (!plain.includes(':')) return plain
  // `::` stands for as many groups of 0 as are missing from eight.
  const missing = 9 - plain.split(':').length
  const groups = plain.replace('::', `:${'0:'.repeat(missing)}`).split(':')
  return groups.slice(0, 4).join(':')
}

/** The JSON object of a line, or null. */
function parse(line: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(line)
    return typeof value === 'object' ? (value as Record<string, unknown> | null) : null
  } catch {
    return null
  }
}

/**
 * The next message that comes; what comes after it is left for whoever reads
 * next. The connection ends if none comes in time, or if it is not one.
 */
function nextMessage(socket: TLSSocket, time: number): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let waiting: Buffer = Buffer.alloc(0)
    const timer = setTimeout(() => socket.destroy(), time)
    const stop = () => {
      clearTimeout(timer)
      socket.off('data', onData)
      socket.off('close', stop)
      socket.pause()
    }
    const onData = (chunk: Buffer) => {
      waiting = waiting.length > 0 ? Buffer.concat([waiting, chunk]) : chunk
      const end = waiting.indexOf(10)
      if (end === -1 && waiting.length <= MAX_RELAY_LINE) return
      stop()
      const message = end === -1 ? null : parse(waiting.toString('utf8', 0, end))
      if (message === null) {
        socket.destroy()
        return
      }
      socket.unshift(waiting.subarray(end + 1))
      resolve(message)
    }
    socket.on('data', onData)
    socket.once('close', stop)
    socket.resume()
  })
}

function send(socket: TLSSocket, message: RelayMessage): void {
  if (socket.writable) socket.write(`${JSON.stringify(message)}\n`)
}

/** Tells a device that the computer it asks for is not here. */
function refuse(caller: Socket): void {
  caller.write(UNRECOGNIZED_NAME)
  caller.destroySoon()
}

/**
 * Starts a relay: a place that a computer running Hoot and the devices
 * paired with it can both connect to, when they cannot reach each other. It
 * joins a device's connection to the computer it asks for, and passes on
 * what they send, which is encrypted from one to the other: it can neither
 * read it nor pass for either of them (see `src/shared/relay.ts`).
 *
 * It keeps nothing. A computer is known by its certificate, whose key it
 * proves to have, for as long as it is connected.
 */
export async function startRelay(options: RelayOptions): Promise<Relay> {
  const limits = { ...LIMITS, ...options.limits }
  const times = { ...TIMES, ...options.times }
  const connections = new Set<Socket>()
  const connectionsBySource = new Map<string, number>()
  /** The computers that registered, by the server names that ask for them. */
  const computers = new Map<string, Computer>()
  const calls = new Map<string, Call>()

  /** A device asks for a computer. */
  function call(caller: Socket, serverName: string): void {
    const computer = computers.get(serverName)
    if (computer === undefined) {
      refuse(caller)
      return
    }
    const source = sourceOf(caller.remoteAddress)
    const fromThere = [...computer.callers.values()].filter((other) => other === source)
    if (computer.callers.size >= limits.calls || fromThere.length >= limits.callsPerAddress) {
      caller.destroy()
      return
    }
    const id = crypto.randomUUID()
    const timer = setTimeout(() => {
      calls.delete(id)
      refuse(caller)
    }, times.answer)
    calls.set(id, { caller, serverName, timer })
    computer.callers.set(caller, source)
    caller.once('close', () => {
      clearTimeout(timer)
      calls.delete(id)
      computer.callers.delete(caller)
    })
    send(computer.socket, { type: 'call', call: id, address: plainAddress(caller.remoteAddress) })
  }

  /** A computer answers a call, on a connection it opened for it. */
  function answer(socket: TLSSocket, serverName: string, id: unknown): void {
    const answered = typeof id === 'string' ? calls.get(id) : undefined
    // The caller left or was refused by now, or it called another computer.
    if (answered === undefined || answered.serverName !== serverName) {
      socket.destroy()
      return
    }
    calls.delete(id as string)
    clearTimeout(answered.timer)
    join(answered.caller, socket)
  }

  /** Passes on what comes on each of two connections to the other. */
  function join(caller: Socket, computer: TLSSocket): void {
    const directions = [
      [caller, computer],
      [computer, caller],
    ] as const
    for (const [from, to] of directions) {
      from.setTimeout(times.idle, () => from.destroy())
      from.pipe(to)
    }
    for (const [from, to] of directions) {
      from.once('close', () => {
        // What it sent before still arrives. What the other sends now is for no one.
        to.end()
        to.resume()
        to.setTimeout(times.closing)
      })
    }
  }

  /** A computer wants to be told of its calls, on this connection from now on. */
  function register(socket: TLSSocket, serverName: string): void {
    const earlier = computers.get(serverName)
    const computer: Computer = { socket, callers: new Map() }
    computers.set(serverName, computer)
    socket.once('end', () => socket.destroy())
    socket.once('close', () => {
      if (computers.get(serverName) === computer) computers.delete(serverName)
    })
    if (earlier !== undefined) {
      send(earlier.socket, { type: 'replaced' })
      earlier.socket.destroySoon()
    }
    send(socket, { type: 'registered', version: RELAY_PROTOCOL_VERSION })
  }

  // Listens on no port: it is given the connections that ask for the relay itself.
  const greeter = tls.createServer({
    // Computers do not check who the relay is, as they trust it with nothing:
    // a new certificate each time will do.
    ...makeCertificate('Hoot relay'),
    minVersion: 'TLSv1.3',
    requestCert: true,
    // A computer signed its certificate itself, and is known by its fingerprint.
    rejectUnauthorized: false,
    ALPNProtocols: [RELAY_PROTOCOL],
    handshakeTimeout: times.greeting,
  })
  greeter.on('tlsClientError', (_error, socket) => socket.destroy())
  greeter.on('secureConnection', async (socket) => {
    socket.on('error', () => {})
    const certificate = socket.getPeerX509Certificate()
    if (certificate === undefined || socket.alpnProtocol !== RELAY_PROTOCOL) {
      socket.destroy()
      return
    }
    const serverName = computerServerName(fingerprintOf(certificate.raw))
    const first = await nextMessage(socket, times.greeting)
    if (first.type === 'answer') {
      answer(socket, serverName, first.call)
    } else if (first.type === 'register') {
      register(socket, serverName)
      while (!socket.destroyed) {
        const message = await nextMessage(socket, times.silence)
        if (message.type === 'ping') send(socket, { type: 'pong' })
      }
    } else {
      socket.destroy()
    }
  })

  const server = net.createServer(
    // Half open: one end of a call may be done sending while the other is not.
    { allowHalfOpen: true, noDelay: true, keepAlive: true, keepAliveInitialDelay: 60_000 },
    (socket) => {
      const source = sourceOf(socket.remoteAddress)
      const others = connectionsBySource.get(source) ?? 0
      if (others >= limits.connectionsPerAddress) {
        socket.destroy()
        return
      }
      connections.add(socket)
      connectionsBySource.set(source, others + 1)
      const timer = setTimeout(() => socket.destroy(), times.greeting)
      socket.on('error', () => {})
      socket.once('close', () => {
        clearTimeout(timer)
        connections.delete(socket)
        const left = connectionsBySource.get(source)! - 1
        if (left > 0) connectionsBySource.set(source, left)
        else connectionsBySource.delete(source)
      })
      let start = Buffer.alloc(0)
      const onData = (chunk: Buffer) => {
        start = Buffer.concat([start, chunk])
        const serverName = readServerName(start)
        if (serverName === undefined && start.length <= MAX_CLIENT_HELLO) return
        if (!serverName) {
          socket.destroy()
          return
        }
        clearTimeout(timer)
        socket.off('data', onData)
        socket.pause()
        // For whoever takes the connection from here, who reads it from its start.
        socket.unshift(start)
        if (serverName === RELAY_SERVER_NAME) greeter.emit('connection', socket)
        else call(socket, serverName)
      }
      socket.on('data', onData)
    },
  )
  server.maxConnections = limits.connections

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, () => {
      server.off('error', reject)
      resolve()
    })
  })
  // One connection could not be taken, and the relay goes on.
  server.on('error', (error) => console.error(error.message))

  return {
    port: (server.address() as AddressInfo).port,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        for (const socket of connections) socket.destroy()
      }),
  }
}
