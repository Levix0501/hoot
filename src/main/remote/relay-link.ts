import type { TLSSocket } from 'node:tls'
import { z } from 'zod'
import {
  MAX_RELAY_LINE,
  RELAY_NAME,
  RELAY_PING_INTERVAL_MS,
  RELAY_PROTOCOL,
  RELAY_PROTOCOL_VERSION,
  relayServerName,
  type ComputerMessage,
} from '../../shared/relay'
import type { RelayState, RemoteAddress } from '../../shared/remote'
import { readLines, writeLine } from './lines'
import { open, RETRY_DELAYS_MS } from './remote-computers'
import type { Identity } from './remote-store'

/**
 * How long this computer leaves its place at the relay to another Hoot that
 * took it with the same certificate, as one copied from another computer
 * has: the two would take it from each other over and over.
 */
const REPLACED_DELAY_MS = 5 * 60_000

/** How many calls are answered at once: the relay gives up on the rest by itself. */
const MAX_ANSWERING = 16

/** What the relay sends that matters here (see `RelayMessage`): what else comes is passed over. */
const relayMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('registered') }),
  z.object({ type: z.literal('call'), call: z.string(), address: z.string() }),
  z.object({ type: z.literal('replaced') }),
])

export interface RelayLinkOptions {
  /** Where the relay is. */
  address: RemoteAddress
  identity(): Identity
  /** Its `connection` changed. */
  changed(): void
  /** A device at the IP address `from` calls this computer: what `socket` brings is from it. */
  called(socket: TLSSocket, from: string): void
}

/**
 * This computer's place at a relay, through which devices on other networks
 * reach it (see `src/shared/relay.ts`): kept from when it starts until it
 * stops, and taken again whenever it was lost.
 */
export class RelayLink {
  connection: RelayState['connection'] = 'connecting'
  /** Counts the tries to connect, and the stops: nothing comes of an earlier try. */
  private tries = 0
  /** The connection it registered on, over which it is told of calls. */
  private socket: TLSSocket | null = null
  private retry: NodeJS.Timeout | undefined
  /** How many tries failed in a row. */
  private failures = 0
  private answering = 0

  constructor(private readonly options: RelayLinkOptions) {}

  /**
   * Connects, anew if it did before: after sleep, the connection may be gone
   * without this computer having heard of it.
   */
  start(): void {
    this.stop()
    this.failures = 0
    this.set('connecting')
    void this.connect()
  }

  /** Takes no more calls. Those answered go on. */
  stop(): void {
    this.tries++
    clearTimeout(this.retry)
    this.socket?.destroy()
    this.socket = null
  }

  private set(connection: RelayState['connection']): void {
    if (this.connection === connection) return
    this.connection = connection
    this.options.changed()
  }

  /** Opens a connection to the relay: `null` when it cannot, or no longer should. */
  private async dial(): Promise<TLSSocket | null> {
    const { tries } = this
    const { address, identity } = this.options
    const itself = relayServerName(RELAY_NAME, address.host)
    const opened = await open(address, identity(), RELAY_PROTOCOL, itself)
    if (!opened.ok) return null
    if (tries === this.tries) return opened.socket
    opened.socket.destroy()
    return null
  }

  private async connect(): Promise<void> {
    const current = ++this.tries
    const socket = await this.dial()
    if (current !== this.tries) return
    if (socket === null) {
      this.retryLater()
      return
    }
    this.socket = socket
    let replaced = false
    let heard = true
    readLines(socket, MAX_RELAY_LINE, (line) => {
      heard = true
      const message = relayMessage.safeParse(line).data
      if (message?.type === 'registered') {
        this.failures = 0
        this.set('connected')
      } else if (message?.type === 'call') {
        void this.answer(message.call, message.address)
      } else if (message?.type === 'replaced') {
        replaced = true
      }
    })
    const pinger = setInterval(() => {
      if (heard) writeLine(socket, { type: 'ping' } satisfies ComputerMessage)
      else socket.destroy()
      heard = false
    }, RELAY_PING_INTERVAL_MS)
    socket.once('close', () => {
      clearInterval(pinger)
      if (current !== this.tries) return
      this.socket = null
      this.retryLater(replaced ? REPLACED_DELAY_MS : undefined)
    })
    writeLine(socket, {
      type: 'register',
      version: RELAY_PROTOCOL_VERSION,
    } satisfies ComputerMessage)
  }

  /** Connects again after about `delay`: by default, a longer one after each failure in a row. */
  private retryLater(
    delay = RETRY_DELAYS_MS[Math.min(this.failures++, RETRY_DELAYS_MS.length - 1)]!,
  ): void {
    this.set('offline')
    // Not at the same moment as every other computer of a relay that was gone for a while.
    this.retry = setTimeout(() => void this.connect(), delay * (0.5 + Math.random()))
  }

  /** Answers a call, on a connection of its own. */
  private async answer(call: string, from: string): Promise<void> {
    if (this.answering >= MAX_ANSWERING) return
    this.answering++
    const socket = await this.dial()
    this.answering--
    if (socket === null) return
    // The other computer may be far away: each key press is sent at once.
    socket.setNoDelay(true)
    writeLine(socket, { type: 'answer', call } satisfies ComputerMessage)
    this.options.called(socket, from)
  }
}
