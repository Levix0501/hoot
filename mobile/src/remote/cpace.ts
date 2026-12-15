import { ristretto255, ristretto255_hasher } from '@noble/curves/ed25519.js'
import { bytesToNumberLE } from '@noble/curves/utils.js'
import { sha512 } from '@noble/hashes/sha2.js'
import { concatBytes, utf8ToBytes } from './bytes'

/**
 * CPace over ristretto255 with SHA-512, as draft-irtf-cfrg-cpace has it, in
 * its initiator-responder form, as the computers run it (see the desktop's
 * `src/main/remote/cpace.ts`): two parties who share the pairing code end
 * with the same key, and one who does not know the code learns nothing from
 * a run to guess it with, other than whether the one code tried was right.
 */

const DSI = utf8ToBytes('CPaceRistretto255')
/** The block size of SHA-512, which the generator string pads to. */
const S_IN_BYTES = 128

/** A byte string after its length, in LEB128. */
function prependLength(data: Uint8Array): Uint8Array {
  const bytes: number[] = []
  let length = data.length
  do {
    let byte = length & 0x7f
    length = Math.floor(length / 128)
    if (length > 0) byte |= 0x80
    bytes.push(byte)
  } while (length > 0)
  return concatBytes(Uint8Array.from(bytes), data)
}

/** Byte strings, each after its length. */
export function lvCat(...items: Uint8Array[]): Uint8Array {
  return concatBytes(...items.map(prependLength))
}

function generatorString(prs: Uint8Array, ci: Uint8Array, sid: Uint8Array): Uint8Array {
  const padding = Math.max(
    0,
    S_IN_BYTES - 1 - prependLength(prs).length - prependLength(DSI).length,
  )
  return lvCat(DSI, prs, new Uint8Array(padding), ci, sid)
}

/** The group element both parties start from, which only the shared secret leads to. */
function generator(prs: Uint8Array, ci: Uint8Array, sid: Uint8Array) {
  const derive = ristretto255_hasher.deriveToCurve
  if (derive === undefined) throw new Error('ristretto255 cannot derive elements.')
  return derive(sha512(generatorString(prs, ci, sid)))
}

/** A random scalar other than 0, of 64 random bytes at a time. */
function randomScalar(random: (length: number) => Uint8Array): bigint {
  for (;;) {
    const scalar = ristretto255.Point.Fn.create(bytesToNumberLE(random(64)))
    if (scalar !== 0n) return scalar
  }
}

/** One party's side of a run: the share it sends, and the secret it makes of the other's. */
export interface CpaceParty {
  /** This party's share, to send to the other. */
  share: Uint8Array
  /**
   * The secret both parties have when they used the same secret: of the
   * other's share, which must be a valid element that is not the identity.
   */
  secretWith(otherShare: Uint8Array): Uint8Array
}

/**
 * Starts a run with the shared secret `prs`, the channel identifier `ci`
 * and the session id `sid`, which both parties must use alike; `random`
 * gives random bytes.
 */
export function cpaceStart(
  prs: Uint8Array,
  ci: Uint8Array,
  random: (length: number) => Uint8Array,
  sid: Uint8Array = new Uint8Array(0),
): CpaceParty {
  const scalar = randomScalar(random)
  const share = generator(prs, ci, sid).multiply(scalar).toBytes()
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
      return secret.toBytes()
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
  sid: Uint8Array = new Uint8Array(0),
): Uint8Array {
  return sha512(
    concatBytes(
      lvCat(concatBytes(DSI, utf8ToBytes('_ISK')), sid, secret),
      lvCat(initiator.share, initiator.ad),
      lvCat(responder.share, responder.ad),
    ),
  )
}
