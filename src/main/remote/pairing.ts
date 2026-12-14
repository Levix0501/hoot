import crypto from 'node:crypto'
import type { TLSSocket } from 'node:tls'
import { z } from 'zod'
import { olderHoot, REMOTE_PROTOCOL_VERSION, type OlderHoot } from '../../shared/remote'
import { cpaceKey, cpaceStart, lvCat } from './cpace'
import { messageQueue, writeLine } from './lines'

/**
 * Pairing two computers: inside a TLS connection whose certificates are not
 * trusted yet, the two run CPace with the code the host shows, and confirm
 * to each other that they ended with the same key. That proves that both
 * know the code and that each sees the other's certificate: the key is
 * bound to the TLS channel and to both certificates' fingerprints. Each then
 * keeps the other's fingerprint, by which it trusts it from then on.
 *
 * One who does not know the code gets one guess per run; the host counts the
 * guesses and stops pairing after a few.
 */

/**
 * The ALPN protocol of a connection that pairs. It stays the same from
 * version to version, which the messages carry, so that a Hoot can tell
 * another that their versions cannot pair. Whatever else a later version
 * changes, it keeps what they say of the version: a `pair` with the
 * version it speaks, read before anything else of it, and a `pair-failed`
 * with `reason` `incompatible` and its own version, so that a Hoot always
 * tells whether it or the other is the older.
 */
export const PAIRING_PROTOCOL = 'hoot-pair'

/** The longest line of a pairing exchange. */
const MAX_LINE = 4_096

/** How long each step of the exchange waits for the other computer. */
const STEP_TIMEOUT_MS = 15_000

/** The longest name a computer gives itself. */
export const MAX_NAME_LENGTH = 100

/**
 * A computer's name as another gives it, to show and keep: without control
 * characters, or those that turn text around, and cut to so many
 * characters. Cleaning a clean name leaves it as it is.
 */
export function cleanName(name: string): string {
  const clean = name
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, '')
    .trim()
  // By code points, so that no character is cut in two.
  return [...clean].slice(0, MAX_NAME_LENGTH).join('').trim() || 'Computer'
}

/**
 * The channel binding of a TLS connection, as RFC 9266 has it: the same on
 * both ends. Its context is empty, which TLS 1.3 takes for no context.
 */
export function channelBinding(socket: TLSSocket): Buffer {
  return socket.exportKeyingMaterial(32, 'EXPORTER-Channel-Binding', Buffer.alloc(0))
}

/**
 * What a party adds to the key: its role, its certificate's fingerprint and
 * its name, as it sent it, before the other cleans it to show it.
 */
function associatedData(role: 'client' | 'host', fingerprint: string, name: string): Buffer {
  return lvCat(Buffer.from(`hoot ${role}`), Buffer.from(fingerprint, 'hex'), Buffer.from(name))
}

/** What a party sends to show that it ended with the key. */
function confirmation(key: Buffer, role: 'client' | 'host'): Buffer {
  return crypto.createHmac('sha256', key).update(`hoot-pair confirm ${role}`).digest()
}

function sameBytes(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

/** 32 bytes in base64. */
const bytes32 = z
  .string()
  .max(64)
  .transform((text) => Buffer.from(text, 'base64'))
  .refine((bytes) => bytes.length === 32)
/** A name as it came, which goes into the key; it is cleaned to be shown. */
const name = z.string().max(1_000)

/** What a `pair` says of the version it speaks, which is read before the rest of it. */
const pairVersion = z.object({ type: z.literal('pair'), protocol: z.number() })
const pairMessage = pairVersion.extend({ name, share: bytes32 })
const replyMessage = z.object({
  type: z.literal('pair-reply'),
  name,
  share: bytes32,
  confirm: bytes32,
})
const confirmMessage = z.object({ type: z.literal('pair-confirm'), confirm: bytes32 })
const failure = z.enum(['wrong-code', 'expired', 'locked', 'incompatible'])
const failedMessage = z.object({
  type: z.literal('pair-failed'),
  reason: failure,
  /** The version the failing computer speaks. */
  protocol: z.number(),
})
const pairedMessage = z.object({ type: z.literal('paired') })

export type PairingFailure =
  | Exclude<z.infer<typeof failure>, 'incompatible'>
  | OlderHoot
  | 'not-hoot'

/** Why pairing failed, as the other computer said: which Hoot is the older, when that is why. */
function failureOf({ reason, protocol }: z.infer<typeof failedMessage>): PairingFailure {
  return reason === 'incompatible' ? olderHoot(protocol) : reason
}

export type ClientPairing = { ok: true; hostName: string } | { ok: false; error: PairingFailure }

/**
 * The side of the computer that adds another: over a TLS connection with
 * the pairing protocol, whose other end showed the certificate with
 * `hostFingerprint`.
 */
export async function pairAsClient(
  socket: TLSSocket,
  options: { code: string; name: string; fingerprint: string; hostFingerprint: string },
): Promise<ClientPairing> {
  const messages = messageQueue(socket, MAX_LINE)
  const ownName = cleanName(options.name)
  try {
    const party = cpaceStart(Buffer.from(options.code), channelBinding(socket))
    writeLine(socket, {
      type: 'pair',
      protocol: REMOTE_PROTOCOL_VERSION,
      name: ownName,
      share: party.share.toString('base64'),
    })
    const answer = await messages.next(STEP_TIMEOUT_MS)
    const failed = failedMessage.safeParse(answer)
    if (failed.success) return { ok: false, error: failureOf(failed.data) }
    const reply = replyMessage.safeParse(answer)
    if (!reply.success) return { ok: false, error: 'not-hoot' }
    let key: Buffer
    try {
      key = cpaceKey(
        party.secretWith(reply.data.share),
        { share: party.share, ad: associatedData('client', options.fingerprint, ownName) },
        {
          share: reply.data.share,
          ad: associatedData('host', options.hostFingerprint, reply.data.name),
        },
      )
    } catch {
      return { ok: false, error: 'wrong-code' }
    }
    if (!sameBytes(confirmation(key, 'host'), reply.data.confirm)) {
      return { ok: false, error: 'wrong-code' }
    }
    writeLine(socket, {
      type: 'pair-confirm',
      confirm: confirmation(key, 'client').toString('base64'),
    })
    const outcome = await messages.next(STEP_TIMEOUT_MS)
    if (pairedMessage.safeParse(outcome).success) {
      return { ok: true, hostName: cleanName(reply.data.name) }
    }
    const refused = failedMessage.safeParse(outcome)
    return { ok: false, error: refused.success ? failureOf(refused.data) : 'not-hoot' }
  } catch {
    return { ok: false, error: 'not-hoot' }
  } finally {
    messages.stop()
  }
}

/** How a pairing run ended on the host: with the name the other computer gave, or not. */
export type HostPairing = { ok: true; name: string } | { ok: false }

/**
 * The side of the computer that shows the code: over a TLS connection with
 * the pairing protocol, whose other end showed the certificate with
 * `clientFingerprint`. `guess` gives the code shown now and takes one of the
 * guesses it allows, or says why there is none to try: none is shown, or no
 * guesses are left; `use` ends pairing with the code if it is still the one
 * shown, and says whether it was, so that a code pairs one computer only.
 */
export async function pairAsHost(
  socket: TLSSocket,
  options: {
    guess(): { code: string } | { failure: 'expired' | 'locked' }
    use(code: string): boolean
    name: string
    fingerprint: string
    clientFingerprint: string
  },
): Promise<HostPairing> {
  const messages = messageQueue(socket, MAX_LINE)
  const ownName = cleanName(options.name)
  const fail = (reason: z.infer<typeof failure>) => {
    writeLine(socket, { type: 'pair-failed', reason, protocol: REMOTE_PROTOCOL_VERSION })
    return { ok: false } as const
  }
  try {
    const first = await messages.next(STEP_TIMEOUT_MS)
    // The version first: a Hoot that speaks another may say the rest otherwise.
    const version = pairVersion.safeParse(first)
    if (!version.success) return { ok: false }
    if (version.data.protocol !== REMOTE_PROTOCOL_VERSION) return fail('incompatible')
    const request = pairMessage.safeParse(first)
    if (!request.success) return { ok: false }
    const guess = options.guess()
    if ('failure' in guess) return fail(guess.failure)
    const { code } = guess
    const party = cpaceStart(Buffer.from(code), channelBinding(socket))
    let key: Buffer
    try {
      key = cpaceKey(
        party.secretWith(request.data.share),
        {
          share: request.data.share,
          ad: associatedData('client', options.clientFingerprint, request.data.name),
        },
        { share: party.share, ad: associatedData('host', options.fingerprint, ownName) },
      )
    } catch {
      return fail('wrong-code')
    }
    writeLine(socket, {
      type: 'pair-reply',
      name: ownName,
      share: party.share.toString('base64'),
      confirm: confirmation(key, 'host').toString('base64'),
    })
    const confirmed = confirmMessage.safeParse(await messages.next(STEP_TIMEOUT_MS))
    if (!confirmed.success || !sameBytes(confirmation(key, 'client'), confirmed.data.confirm)) {
      return fail('wrong-code')
    }
    if (!options.use(code)) return fail('expired')
    writeLine(socket, { type: 'paired' })
    return { ok: true, name: cleanName(request.data.name) }
  } catch {
    return { ok: false }
  } finally {
    messages.stop()
  }
}
