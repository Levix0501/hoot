import { getRandomBytes } from 'expo-crypto'
import HootTls from '../../modules/hoot-tls'
import { fromBase64, toBase64 } from '../remote/bytes'
import { fingerprintOf, makeCertificate } from '../remote/certificate'
import type { Channel, Transport } from '../remote/channel'
import { MAX_GREETING_LINE } from '../remote/protocol'

/**
 * The protocol's connections over the phone's native TLS (see
 * `modules/hoot-tls`), and the phone's identity, whose key the system's
 * keystore keeps.
 */

/**
 * The native module counts a line's UTF-8 bytes, the protocol its
 * characters, each of which takes at most this many bytes.
 */
const BYTES_PER_CHARACTER = 3

/** The open connections, by the native module's ids. */
const channels = new Map<string, NativeChannel>()

/** Ids of connections that closed before their channel was made. */
const closedEarly = new Set<string>()

let listening = false

function listen(): void {
  if (listening) return
  listening = true
  HootTls.addListener('onLine', ({ id, line }) => channels.get(id)?.take(line))
  HootTls.addListener('onClose', ({ id }) => {
    const channel = channels.get(id)
    if (channel) channel.ended()
    else closedEarly.add(id)
  })
}

class NativeChannel implements Channel {
  closed = false
  private listener: ((message: unknown) => void) | null = null
  private readonly waiting: unknown[] = []
  private readonly closeListeners = new Set<() => void>()

  constructor(
    private readonly id: string,
    readonly fingerprint: string,
    readonly binding: Uint8Array,
  ) {}

  /** A line that came: a message, unless it is blank; a line that is not JSON ends the connection. */
  take(line: string): void {
    if (this.closed || line.trim() === '') return
    let message: unknown
    try {
      message = JSON.parse(line)
    } catch {
      this.close()
      return
    }
    if (this.listener === null) this.waiting.push(message)
    else this.listener(message)
  }

  send(message: unknown): void {
    if (!this.closed) HootTls.send(this.id, JSON.stringify(message))
  }

  listen(listener: ((message: unknown) => void) | null): void {
    this.listener = listener
    // What came before, to whichever listens, while one does.
    while (this.waiting.length > 0) {
      const current = this.listener
      if (current === null) return
      current(this.waiting.shift())
    }
  }

  onClose(listener: () => void): () => void {
    if (this.closed) {
      listener()
      return () => {}
    }
    this.closeListeners.add(listener)
    return () => this.closeListeners.delete(listener)
  }

  setMaxLine(length: number): void {
    if (!this.closed) HootTls.setMaxLine(this.id, length * BYTES_PER_CHARACTER)
  }

  close(): void {
    if (this.closed) return
    HootTls.close(this.id)
    this.ended()
  }

  /** The connection closed, from either end. */
  ended(): void {
    if (this.closed) return
    this.closed = true
    channels.delete(this.id)
    const listeners = [...this.closeListeners]
    this.closeListeners.clear()
    // After what runs now, as a socket's close comes; by no timer, as Android
    // holds those back while the app is in the background.
    queueMicrotask(() => {
      for (const listener of listeners) listener()
    })
  }
}

export const nativeTransport: Transport = {
  async open({ host, port, protocol, fingerprint, serverName }) {
    listen()
    let opened
    try {
      opened = await HootTls.connect({
        host,
        port,
        alpn: protocol,
        fingerprint: fingerprint ?? null,
        serverName: serverName ?? null,
      })
    } catch {
      return { ok: false, error: 'unreachable' }
    }
    if (!opened.ok) return { ok: false, error: opened.error }
    const binding = fromBase64(opened.binding)
    if (binding === null || binding.length !== 32 || closedEarly.delete(opened.id)) {
      HootTls.close(opened.id)
      return { ok: false, error: binding === null ? 'not-hoot' : 'unreachable' }
    }
    const channel = new NativeChannel(opened.id, opened.fingerprint, binding)
    channels.set(opened.id, channel)
    HootTls.setMaxLine(opened.id, MAX_GREETING_LINE * BYTES_PER_CHARACTER)
    HootTls.startReading(opened.id)
    return { ok: true, channel }
  },
}

/** Random bytes, as pairing and the certificate take them. */
export function randomBytes(length: number): Uint8Array {
  return getRandomBytes(length)
}

let identity: Promise<string> | null = null

/**
 * The fingerprint of the phone's certificate, by which computers know it:
 * the key and its certificate are made the first time.
 */
export function phoneFingerprint(): Promise<string> {
  identity ??= makeIdentity().catch((error: unknown) => {
    identity = null
    throw error
  })
  return identity
}

async function makeIdentity(): Promise<string> {
  const kept = await HootTls.identity()
  const certificate = kept.certificate ? fromBase64(kept.certificate) : null
  if (certificate !== null) return fingerprintOf(certificate)
  const publicKey = fromBase64(kept.publicKey)
  if (publicKey === null) throw new Error('The phone has no key.')
  const made = await makeCertificate({
    publicKey,
    sign: async (data) => {
      const signature = fromBase64(await HootTls.sign(toBase64(data)))
      if (signature === null) throw new Error('The key did not sign.')
      return signature
    },
    random: randomBytes(16),
  })
  await HootTls.setCertificate(toBase64(made))
  return fingerprintOf(made)
}

/** Forgets the phone's key: computers no longer know it, and it pairs anew. */
export async function resetIdentity(): Promise<void> {
  identity = null
  await HootTls.resetIdentity()
}
