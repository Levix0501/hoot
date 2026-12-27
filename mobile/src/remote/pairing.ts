import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { z } from 'zod'
import type { RemoteAddress } from '../../../src/shared/remote'
import { fromBase64, hexToBytes, sameBytes, toBase64, utf8ToBytes } from './bytes'
import {
  messageQueue,
  openFirst,
  type Channel,
  type OpenError,
  type Transport,
  type Whereabouts,
} from './channel'
import { cpaceKey, cpaceStart, lvCat } from './cpace'
import {
  cleanName,
  olderHoot,
  PAIRING_PROTOCOL,
  PAIRING_STEP_TIMEOUT_MS,
  PROTOCOL_VERSION,
  type OlderHoot,
} from './protocol'

/**
 * Pairing the phone with a computer, as another computer pairs with it (see
 * the desktop's `src/main/remote/pairing.ts`): inside a TLS connection whose
 * certificates are not trusted yet, the two run CPace with the code the
 * computer shows, and confirm to each other that they ended with the same
 * key, which is bound to the connection and to both certificates. Each then
 * keeps the other's fingerprint, by which it trusts it from then on.
 */

/**
 * What a party adds to the key: its role, its certificate's fingerprint and
 * its name, as it sent it.
 */
function associatedData(role: 'client' | 'host', fingerprint: string, name: string): Uint8Array {
  return lvCat(utf8ToBytes(`hoot ${role}`), hexToBytes(fingerprint), utf8ToBytes(name))
}

/** What a party sends to show that it ended with the key. */
function confirmation(key: Uint8Array, role: 'client' | 'host'): Uint8Array {
  return hmac(sha256, key, utf8ToBytes(`hoot-pair confirm ${role}`))
}

/** 32 bytes in base64. */
const bytes32 = z
  .string()
  .max(64)
  .transform((text, context) => {
    const bytes = fromBase64(text)
    if (bytes === null || bytes.length !== 32) {
      context.addIssue({ code: 'custom', message: 'Not 32 bytes in base64.' })
      return z.NEVER
    }
    return bytes
  })
/** A name as it came, which goes into the key; it is cleaned to be shown. */
const name = z.string().max(1_000)

const replyMessage = z.object({
  type: z.literal('pair-reply'),
  name,
  share: bytes32,
  confirm: bytes32,
})
const failedMessage = z.object({
  type: z.literal('pair-failed'),
  reason: z.enum(['wrong-code', 'expired', 'locked', 'incompatible']),
  protocol: z.number(),
})
const pairedMessage = z.object({ type: z.literal('paired') })

/** Why pairing failed. */
export type PairingFailure = 'wrong-code' | 'expired' | 'locked' | OlderHoot | 'not-hoot'

/** Why pairing failed, as the computer said: which Hoot is the older, when that is why. */
function failureOf({ reason, protocol }: z.infer<typeof failedMessage>): PairingFailure {
  return reason === 'incompatible' ? olderHoot(protocol) : reason
}

export type ClientPairing = { ok: true; hostName: string } | { ok: false; error: PairingFailure }

export interface PairingOptions {
  /** The code the computer shows, or what pairs in its place. */
  code: string
  /** The phone's name, as the computer lists it. */
  name: string
  /** The fingerprint of the phone's certificate. */
  fingerprint: string
  /** Random bytes. */
  random(length: number): Uint8Array
}

/**
 * The phone's side of pairing, over a connection of the pairing protocol;
 * the computer's certificate is the one the connection showed.
 */
export async function pairAsClient(
  channel: Channel,
  options: PairingOptions,
): Promise<ClientPairing> {
  const messages = messageQueue(channel)
  const ownName = cleanName(options.name)
  try {
    const party = cpaceStart(utf8ToBytes(options.code), channel.binding, options.random)
    channel.send({
      type: 'pair',
      protocol: PROTOCOL_VERSION,
      name: ownName,
      share: toBase64(party.share),
    })
    const answer = await messages.next(PAIRING_STEP_TIMEOUT_MS)
    const failed = failedMessage.safeParse(answer)
    if (failed.success) return { ok: false, error: failureOf(failed.data) }
    const reply = replyMessage.safeParse(answer)
    if (!reply.success) return { ok: false, error: 'not-hoot' }
    let key: Uint8Array
    try {
      key = cpaceKey(
        party.secretWith(reply.data.share),
        { share: party.share, ad: associatedData('client', options.fingerprint, ownName) },
        {
          share: reply.data.share,
          ad: associatedData('host', channel.fingerprint, reply.data.name),
        },
      )
    } catch {
      return { ok: false, error: 'wrong-code' }
    }
    if (!sameBytes(confirmation(key, 'host'), reply.data.confirm)) {
      return { ok: false, error: 'wrong-code' }
    }
    channel.send({ type: 'pair-confirm', confirm: toBase64(confirmation(key, 'client')) })
    const outcome = await messages.next(PAIRING_STEP_TIMEOUT_MS)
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

/** Where to pair: where a computer is, with what only the link in the QR code it shows gives. */
export interface PairingPlace extends Whereabouts {
  /**
   * The fingerprint of the computer's certificate: no other computer that
   * answers at one of the addresses is paired with, nor even told the
   * phone's certificate.
   */
  fingerprint?: string
  /** Its relay, with the secret that pairs there in the place of the code. */
  relay?: RemoteAddress & { secret: string }
}

export type PairedAt =
  /** `host` is the address it paired at, `null` for the computer's relay. */
  | { ok: true; hostName: string; fingerprint: string; host: string | null }
  | { ok: false; error: PairingFailure | OpenError }

/**
 * Pairs with the computer at whichever of its addresses answers first (see
 * `openFirst`): those that answer later are closed before they pair, which
 * takes none of the guesses the computer allows.
 */
export async function pairAt(
  transport: Transport,
  place: PairingPlace,
  options: PairingOptions,
): Promise<PairedAt> {
  const reached = await openFirst(transport, place, {
    protocol: PAIRING_PROTOCOL,
    ...(place.fingerprint !== undefined && { fingerprint: place.fingerprint }),
  })
  if (!reached.ok) return reached
  const { channel, host } = reached
  const code = host === null && place.relay ? place.relay.secret : options.code
  try {
    const outcome = await pairAsClient(channel, { ...options, code })
    if (!outcome.ok) return outcome
    return { ok: true, hostName: outcome.hostName, fingerprint: channel.fingerprint, host }
  } finally {
    channel.close()
  }
}
