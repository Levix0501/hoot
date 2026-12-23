import { createBirpc, type BirpcReturn } from 'birpc'
import { z } from 'zod'
import { messages } from '../../../src/shared/i18n/messages'
import { openFirst, type Channel, type Reached, type Transport } from './channel'
import {
  refusedMessage,
  welcomeMessage,
  welcomeVersion,
  type ClientFunctions,
  type HostFunctions,
  type Welcome,
} from './host'
import {
  CALL_TIMEOUT_MS,
  cleanName,
  GREETING_TIMEOUT_MS,
  HOST_EVENTS,
  IDLE_TIMEOUT_MS,
  MAX_GREETING_LINE,
  MAX_SESSION_LINE,
  olderHoot,
  PING_INTERVAL_MS,
  PROTOCOL_VERSION,
  SESSION_PROTOCOL,
  UNTIMED_HOST_CALLS,
  type OlderHoot,
} from './protocol'
import { deserializeRpcMessage, serializeRpcMessage } from './rpc-errors'

/**
 * Waits for the answer to a call of the computer's: as long as the
 * connection stays up for one of `UNTIMED_HOST_CALLS`, `timeoutMs` for any
 * other, as the desktop waits for the other computers.
 */
async function awaitAnswer(
  name: string,
  answer: Promise<unknown>,
  timeoutMs: number,
): Promise<void> {
  if ((UNTIMED_HOST_CALLS as readonly string[]).includes(name)) {
    await answer
    return
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(messages().phone.noAnswerInTime)), timeoutMs)
  })
  try {
    await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

/** The computer's functions, called over the connection. */
export type HostRpc = BirpcReturn<HostFunctions, ClientFunctions>

/**
 * How the phone's connection to a computer is: `unpaired` when the computer
 * no longer knows the phone, or other computers answer at its addresses;
 * `local-network` while the phone's system keeps the app from the local
 * network; `update-here` or `update-there` when the two speak different
 * protocol versions, and the phone's Hoot or the computer's is the older.
 */
export type LinkState =
  | 'connecting'
  | 'connected'
  | 'offline'
  | 'unpaired'
  | 'local-network'
  | OlderHoot

/** How long to wait before each try to connect again, the last over and over. */
const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000]

/** A birpc message as it may come from the computer, before birpc reads it. */
const rpcMessage = z.union([
  z.object({
    t: z.literal('q'),
    i: z.string().optional(),
    m: z.string(),
    a: z.array(z.unknown()),
    o: z.boolean().optional(),
  }),
  z.object({
    t: z.literal('s'),
    i: z.string(),
    r: z.unknown().optional(),
    e: z.unknown().optional(),
  }),
])

/** Where a computer is: each of its addresses, without the port, and the port. */
export interface Whereabouts {
  hosts: readonly string[]
  port: number
}

export interface LinkOptions {
  transport: Transport
  /** The computer: the fingerprint of its certificate. */
  id: string
  /** Where the computer is, read for each try, as it may tell the phone of other addresses. */
  where(): Whereabouts
  /** The phone's name, as the computer lists it. */
  name(): string
  /** What the computer calls on the phone. */
  functions: ClientFunctions
  /** The connection's state changed. */
  changed(state: LinkState): void
  /** The computer welcomed the phone, at the address `host`: calls go to it from now on. */
  connected(rpc: HostRpc, welcome: Welcome, host: string): void
  /** The connection the computer welcomed went down. */
  disconnected(rpc: HostRpc): void
  /** How long a call waits for the computer's answer; `CALL_TIMEOUT_MS` by default. */
  callTimeoutMs?: number
}

/**
 * The connection to one computer, as a computer keeps its own to another
 * (see the desktop's `ComputerLink`): kept open while it can be, and tried
 * again, less and less often, while it cannot; not once the computer
 * refuses the phone, until asked to, but for its older Hoot, which may be
 * updated at any time. While the app is in the background it is closed,
 * as the phone's system would close it anyway, and the computer stops
 * counting the phone as a viewer of its sessions at once.
 */
export class ComputerLink {
  state: LinkState = 'connecting'
  private channel: Channel | null = null
  private trying = false
  private retry: ReturnType<typeof setTimeout> | null = null
  private failures = 0
  private stopped = false
  private paused = false

  constructor(private readonly options: LinkOptions) {}

  start(): void {
    void this.connect()
  }

  /** Closes the connection for good. */
  stop(): void {
    this.stopped = true
    this.clearRetry()
    this.channel?.close()
  }

  /** Closes the connection until `resume`: the app went to the background. */
  pause(): void {
    if (this.stopped || this.paused) return
    this.paused = true
    this.clearRetry()
    this.channel?.close()
  }

  /** Connects again at once: the app came back to the foreground. */
  resume(): void {
    if (!this.paused) return
    this.paused = false
    this.reconnect()
  }

  /** Tries again now, unless it is connected or trying already. */
  reconnect(): void {
    if (this.stopped || this.paused || this.trying || this.channel !== null) return
    this.clearRetry()
    this.failures = 0
    this.set('connecting')
    void this.connect()
  }

  private clearRetry(): void {
    if (this.retry !== null) clearTimeout(this.retry)
    this.retry = null
  }

  private set(state: LinkState): void {
    if (this.state === state) return
    this.state = state
    this.options.changed(state)
  }

  /** Tries again later, showing the computer as `state` until then. */
  private retryLater(state: LinkState = 'offline'): void {
    if (this.stopped || this.paused) return
    const delay = RETRY_DELAYS_MS[Math.min(this.failures, RETRY_DELAYS_MS.length - 1)]!
    this.failures++
    this.set(state)
    this.retry = setTimeout(() => {
      this.retry = null
      void this.connect()
    }, delay)
  }

  private async connect(): Promise<void> {
    this.trying = true
    const { hosts, port } = this.options.where()
    const opened: Reached = await openFirst(this.options.transport, hosts, {
      port,
      protocol: SESSION_PROTOCOL,
      fingerprint: this.options.id,
    })
    this.trying = false
    if (this.stopped || this.paused) {
      if (opened.ok) opened.channel.close()
      return
    }
    if (!opened.ok) {
      if (opened.error === 'wrong-computer') {
        // Other computers at the addresses, maybe only for a while: looked for now and then.
        this.failures = RETRY_DELAYS_MS.length - 1
        this.retryLater('unpaired')
      } else if (opened.error === 'local-network') this.retryLater('local-network')
      else this.retryLater()
      return
    }
    this.channel = opened.channel
    this.greet(opened.channel, opened.host)
  }

  private greet(channel: Channel, host: string): void {
    let refusal: 'unpaired' | OlderHoot | null = null
    let rpc: HostRpc | null = null
    let pinger: ReturnType<typeof setInterval> | null = null
    let idle: ReturnType<typeof setTimeout> | null = null
    const greeting = setTimeout(() => channel.close(), GREETING_TIMEOUT_MS)
    // Silent for so long, the computer is taken for gone: it answers each ping.
    const heard = () => {
      if (idle !== null) clearTimeout(idle)
      idle = setTimeout(() => channel.close(), IDLE_TIMEOUT_MS)
    }
    heard()
    channel.setMaxLine(MAX_GREETING_LINE)
    let onMessage = (message: unknown) => {
      clearTimeout(greeting)
      const refused = refusedMessage.safeParse(message)
      if (refused.success) {
        const { reason, protocol } = refused.data
        refusal = reason === 'incompatible' ? olderHoot(protocol) : reason
        channel.close()
        return
      }
      // The version first: a Hoot that speaks another may say the rest otherwise.
      const version = welcomeVersion.safeParse(message)
      if (!version.success) {
        channel.close()
        return
      }
      if (version.data.protocol !== PROTOCOL_VERSION) {
        refusal = olderHoot(version.data.protocol)
        channel.close()
        return
      }
      const welcome = welcomeMessage.safeParse(message)
      if (!welcome.success) {
        channel.close()
        return
      }
      let rpcHandler: ((message: unknown) => unknown) | null = null
      const { functions } = this.options
      const welcomed: HostRpc = createBirpc<HostFunctions, ClientFunctions>(functions, {
        post: (next) => channel.send(next),
        on: (handler) => {
          rpcHandler = handler
        },
        serialize: serializeRpcMessage,
        deserialize: deserializeRpcMessage,
        // The desktop's whole list: birpc only looks the names of calls up in it.
        eventNames: [...HOST_EVENTS] as (keyof HostFunctions)[],
        // Each call waits for its answer as long as its function may take.
        timeout: -1,
        onRequest: (request, send) =>
          awaitAnswer(request.m, send(), this.options.callTimeoutMs ?? CALL_TIMEOUT_MS),
        // Only the functions above, not what their object inherits.
        resolver: (name, resolved) => (Object.hasOwn(functions, name) ? resolved : undefined),
      })
      rpc = welcomed
      channel.setMaxLine(MAX_SESSION_LINE)
      onMessage = (next) => {
        const parsed = rpcMessage.safeParse(next)
        if (!parsed.success || rpcHandler === null) {
          channel.close()
          return
        }
        void Promise.resolve(rpcHandler(parsed.data)).catch(() => channel.close())
      }
      this.failures = 0
      this.options.connected(welcomed, welcome.data, host)
      this.set('connected')
      pinger = setInterval(() => {
        welcomed.ping().catch(() => channel.close())
      }, PING_INTERVAL_MS)
    }
    channel.listen((message) => {
      heard()
      onMessage(message)
    })
    channel.onClose(() => {
      clearTimeout(greeting)
      if (idle !== null) clearTimeout(idle)
      if (pinger !== null) clearInterval(pinger)
      if (rpc !== null) {
        if (!rpc.$closed) rpc.$close(new Error(messages().computers.connectionClosed))
        this.options.disconnected(rpc)
      }
      if (this.channel !== channel) return
      this.channel = null
      if (this.stopped) return
      if (this.paused) {
        this.set('offline')
        return
      }
      if (refusal === 'update-there') {
        this.failures = RETRY_DELAYS_MS.length - 1
        this.retryLater(refusal)
      } else if (refusal !== null) this.set(refusal)
      else this.retryLater()
    })
    channel.send({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      name: cleanName(this.options.name()),
    })
  }
}
