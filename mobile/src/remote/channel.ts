import { messages } from '../../../src/shared/i18n/messages'
import { computerName, relayServerName } from '../../../src/shared/relay'
import type { RemoteAddress } from '../../../src/shared/remote'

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
  /** The computer asked for, at a relay's address (see `relayServerName`). */
  serverName?: string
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

/** Where a computer is. */
export interface Whereabouts {
  /** Each of its addresses, without the port. */
  hosts: readonly string[]
  port: number
  /** The relay it is reached through from other networks, if it has one. */
  relay?: RemoteAddress | null
}

export type Reached =
  /** `host` is the address the computer answered at, `null` when it was reached through its relay. */
  { ok: true; channel: Channel; host: string | null } | { ok: false; error: OpenError }

/**
 * How long a computer's own addresses have to answer before its relay is
 * tried as well: on a network the two share they answer sooner, and the
 * relay is left alone.
 */
export const RELAY_DELAY_MS = 500

/**
 * How long until the relay is asked again, while the computer's own
 * addresses may still answer: a computer that started or woke up comes to
 * its relay a little later, and on another network its own addresses say
 * nothing until the try ends.
 */
export const RELAY_RETRY_MS = 2_000

/** The failures to tell first, when no address of a computer answered as it. */
const TELLING: readonly OpenError[] = ['local-network', 'not-sharing', 'not-hoot', 'unreachable']

/** The failure to tell when none of a computer's addresses answered as it, for `errors`. */
function toTell(errors: readonly (OpenError | null)[]): OpenError {
  return errors.length > 0 && errors.every((error) => error === 'wrong-computer')
    ? 'wrong-computer'
    : (TELLING.find((telling) => errors.includes(telling)) ?? 'unreachable')
}

/**
 * Opens a connection to a computer at whichever of its addresses answers
 * first: all are tried at once, as the phone cannot tell which network the
 * two share now, the home's own, or one that Tailscale or the like makes.
 * When none answers soon, as on a network they do not share, its relay is
 * tried beside them, now and then until they all failed: it is asked for the
 * computer by its fingerprint. A connection that opens after the first is
 * closed.
 *
 * When none opens, the failure told is the one the user can do most about:
 * the phone's system keeping the app from the local network first, and
 * another computer at an address only when there was one at every address,
 * as a network the phone is on may give one of them to another computer.
 * The relay's is not told, which only means that the computer is not there.
 */
export function openFirst(
  transport: Transport,
  { hosts, port, relay }: Whereabouts,
  request: Pick<OpenRequest, 'protocol' | 'fingerprint'>,
): Promise<Reached> {
  return new Promise((resolve) => {
    let reached = false
    /** Whether an address of the computer's own may still answer. */
    let waiting = true
    /** Tries one address, `host` or the relay's; gives why it failed, if it did. */
    const attempt = async (
      host: string | null,
      at: Pick<OpenRequest, 'host' | 'port' | 'serverName'>,
    ): Promise<OpenError | null> => {
      const opened = await transport
        .open({ ...request, ...at })
        .catch((): Opened => ({ ok: false, error: 'unreachable' }))
      if (!opened.ok) return opened.error
      if (reached) opened.channel.close()
      else {
        reached = true
        resolve({ ok: true, channel: opened.channel, host })
      }
      return null
    }
    const run = async () => {
      const own = Promise.all(hosts.map((host) => attempt(host, { host, port })))
      if (relay && request.fingerprint !== undefined) {
        const serverName = relayServerName(computerName(request.fingerprint), relay.host)
        void own.then(() => (waiting = false))
        /** Whether nothing opened yet, once the computer's own addresses had `ms` more to answer. */
        const silentFor = async (ms: number) => {
          await Promise.race([own, new Promise((wake) => setTimeout(wake, ms))])
          return !reached
        }
        let trying = await silentFor(RELAY_DELAY_MS)
        while (trying) {
          await attempt(null, { host: relay.host, port: relay.port, serverName })
          trying = waiting && (await silentFor(RELAY_RETRY_MS))
        }
      }
      const errors = await own
      if (!reached) resolve({ ok: false, error: toTell(errors) })
    }
    void run()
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
