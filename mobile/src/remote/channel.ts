import { messages } from '../../../src/shared/i18n/messages'

/**
 * A TLS connection to a computer as the protocol takes it: lines of JSON both
 * ways. The phone's TLS runs in a native module (see `modules/hoot-tls`),
 * which splits what comes into lines; tests run it on Node's TLS instead.
 */
export interface Channel {
  /** The SHA-256 fingerprint of the certificate the computer showed, in lowercase hex. */
  readonly fingerprint: string
  /**
   * The connection's channel binding, as RFC 9266 has it: 32 bytes of the
   * TLS exporter with the label `EXPORTER-Channel-Binding`, the same on both
   * ends of this connection and on no other.
   */
  readonly binding: Uint8Array
  /** Whether the connection closed, after which nothing is sent or comes. */
  readonly closed: boolean
  /** Sends a message as a line of JSON, unless the connection closed. */
  send(message: unknown): void
  /**
   * Takes each message that comes, in order: what came before is given to
   * the listener at once, a line that is not JSON ends the connection.
   * `null` keeps what comes until another listener is set.
   */
  listen(listener: ((message: unknown) => void) | null): void
  /** Calls `listener` once the connection closed, or at once if it has. */
  onClose(listener: () => void): () => void
  /** The longest line the connection takes; a longer one ends it. */
  setMaxLine(length: number): void
  close(): void
}

/** Why a connection could not be opened. */
export type OpenError =
  /** Nothing answered at the address. */
  | 'unreachable'
  /** The computer is there, but nothing listens on the port: sharing is off. */
  | 'not-sharing'
  /** Something answered that does not speak Hoot's TLS. */
  | 'not-hoot'
  /** The computer showed another certificate than the one asked for. */
  | 'wrong-computer'
  /** The phone's system kept the app from the local network (iOS asks the user first). */
  | 'local-network'

export type Opened = { ok: true; channel: Channel } | { ok: false; error: OpenError }

export interface OpenRequest {
  host: string
  port: number
  protocol: string
  fingerprint?: string
}

/** Opens TLS connections to computers, with the phone's certificate. */
export interface Transport {
  /**
   * Opens a connection of the ALPN protocol `protocol`, which the computer
   * must take. With `fingerprint`, the computer must show the certificate
   * of it, or the handshake ends before the phone shows its own.
   */
  open(request: OpenRequest): Promise<Opened>
}

export type Reached = { ok: true; channel: Channel; host: string } | { ok: false; error: OpenError }

/** The failures to tell first, when no address of a computer answered as it. */
const TELLING: readonly OpenError[] = ['local-network', 'not-sharing', 'not-hoot', 'unreachable']

/**
 * Opens a connection to a computer at whichever of its addresses `hosts`
 * answers first: all are tried at once, as the phone cannot tell which
 * network the two share now, the home's own, or one that Tailscale or the
 * like makes. A connection that opens after the first is closed. When none
 * opens, the failure told is the one the user can do most about: the
 * phone's system keeping the app from the local network first, and
 * another computer at an address only when there was one at every address,
 * as a network the phone is on may give one of them to another computer.
 */
export function openFirst(
  transport: Transport,
  hosts: readonly string[],
  request: Omit<OpenRequest, 'host'>,
): Promise<Reached> {
  if (hosts.length === 0) return Promise.resolve({ ok: false, error: 'unreachable' })
  return new Promise((resolve) => {
    let pending = hosts.length
    let reached = false
    const errors = new Set<OpenError>()
    for (const host of hosts) {
      transport
        .open({ ...request, host })
        .catch((): Opened => ({ ok: false, error: 'unreachable' }))
        .then((opened) => {
          pending--
          if (opened.ok) {
            if (reached) opened.channel.close()
            else {
              reached = true
              resolve({ ok: true, channel: opened.channel, host })
            }
          } else errors.add(opened.error)
          if (pending > 0 || reached) return
          const error =
            errors.size === 1 && errors.has('wrong-computer')
              ? 'wrong-computer'
              : (TELLING.find((telling) => errors.has(telling)) ?? 'unreachable')
          resolve({ ok: false, error })
        })
    }
  })
}

/**
 * The messages of a connection one at a time, as an exchange of a few
 * steps reads them: `next` gives the next message, or fails once the
 * connection closes or nothing came in time.
 */
export function messageQueue(channel: Channel) {
  const queued: unknown[] = []
  let waiting: { resolve(message: unknown): void; reject(error: Error): void } | null = null
  channel.listen((message) => {
    if (waiting === null) {
      queued.push(message)
      return
    }
    const { resolve } = waiting
    waiting = null
    resolve(message)
  })
  const stopWatching = channel.onClose(() => {
    if (waiting === null) return
    const { reject } = waiting
    waiting = null
    reject(new Error(messages().computers.connectionClosed))
  })
  return {
    next(timeoutMs: number): Promise<unknown> {
      if (queued.length > 0) return Promise.resolve(queued.shift())
      if (channel.closed) return Promise.reject(new Error(messages().computers.connectionClosed))
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting = null
          reject(new Error(messages().phone.noAnswerInTime))
        }, timeoutMs)
        waiting = {
          resolve: (message) => {
            clearTimeout(timer)
            resolve(message)
          },
          reject: (error) => {
            clearTimeout(timer)
            reject(error)
          },
        }
      })
    },
    /** Stops reading, so that another reader can take the connection's next messages. */
    stop() {
      stopWatching()
      channel.listen(null)
    },
  }
}
