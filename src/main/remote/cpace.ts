import crypto from 'node:crypto'
import { ristretto255, ristretto255_hasher } from '@noble/curves/ed25519.js'
import { bytesToNumberLE } from '@noble/curves/utils.js'

/**
 * CPace over ristretto255 with SHA-512, as draft-irtf-cfrg-cpace has it, in
 * its initiator-responder form: two parties who share a low-entropy secret,
 * the pairing code, end with the same key, and one who does not know the
 * code learns nothing from a run to guess it with, other than whether the one
 * code tried in it was right.
 *
 * Pairing runs it inside TLS with the channel's exporter as the channel
 * identifier, so that a run relayed between two TLS connections, as a
 * machine in the middle would relay it, ends with different keys.
 */

const DSI = Buffer.from('CPaceRistretto255')
/** The block size of SHA-512, which the generator string pads to. */
const S_IN_BYTES = 128

/** A byte string after its length, in LEB128. */
function prependLength(data: Uint8Array): Buffer {
  const bytes: number[] = []
  let length = data.length
  do {
    let byte = length & 0x7f
    length = Math.floor(length / 128)
    if (length > 0) byte |= 0x80
    bytes.push(byte)
  } while (length > 0)
  return Buffer.concat([Buffer.from(bytes), data])
}

/** Byte strings, each after its length. */
export function lvCat(...items: Uint8Array[]): Buffer {
  return Buffer.concat(items.map(prependLength))
}

function generatorString(prs: Uint8Array, ci: Uint8Array, sid: Uint8Array): Buffer {
  const padding = Math.max(
    0,
    S_IN_BYTES - 1 - prependLength(prs).length - prependLength(DSI).length,
  )
  return lvCat(DSI, prs, Buffer.alloc(padding), ci, sid)
}

/** The group element both parties start from, which only the shared secret leads to. */
function generator(prs: Uint8Array, ci: Uint8Array, sid: Uint8Array) {
  const hash = crypto
    .createHash('sha512')
    .update(generatorString(prs, ci, sid))
    .digest()
  const derive = ristretto255_hasher.deriveToCurve
  if (derive === undefined) throw new Error('ristretto255 cannot derive elements.')
  return derive(hash)
}

/** A random scalar other than 0. */
function randomScalar(): bigint {
  for (;;) {
    const scalar = ristretto255.Point.Fn.create(bytesToNumberLE(crypto.randomBytes(64)))
    if (scalar !== 0n) return scalar
  }
}

/** One party's side of a run: the share it sends, and the secret it makes of the other's. */
export interface CpaceParty {
  /** This party's share, to send to the other. */
  share: Buffer
  /**
   * The secret both parties have when they used the same secret: of the
   * other's share, which must be a valid element that is not the identity.
   */
  secretWith(otherShare: Uint8Array): Buffer
}

/**
 * Starts a run with the shared secret `prs`, the channel identifier `ci`
 * and the session id `sid`, which both parties must use alike.
 */
export function cpaceStart(
  prs: Uint8Array,
  ci: Uint8Array,
  sid: Uint8Array = Buffer.alloc(0),
): CpaceParty {
  const scalar = randomScalar()
  const share = Buffer.from(generator(prs, ci, sid).multiply(scalar).toBytes())
  return {
    share,
    secretWith(otherShare) {
      let other: InstanceType<typeof ristretto255.Point>
      try {
        other = ristretto255.Point.fromBytes(otherShare)
      } catch {
        throw new Error('The share is not an element.')
      }
      const secret = other.multiply(scalar)
      if (secret.equals(ristretto255.Point.ZERO)) throw new Error('The share is the identity.')
      return Buffer.from(secret.toBytes())
    },
  }
}

/**
 * The intermediate session key: of the secret, and of each party's share
 * and associated data, the initiator's first.
 */
export function cpaceKey(
  secret: Uint8Array,
  initiator: { share: Uint8Array; ad: Uint8Array },
  responder: { share: Uint8Array; ad: Uint8Array },
  sid: Uint8Array = Buffer.alloc(0),
): Buffer {
  return crypto
    .createHash('sha512')
    .update(lvCat(Buffer.concat([DSI, Buffer.from('_ISK')]), sid, secret))
    .update(lvCat(initiator.share, initiator.ad))
    .update(lvCat(responder.share, responder.ad))
    .digest()
}
