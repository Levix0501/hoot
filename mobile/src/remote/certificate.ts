import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, concatBytes, utf8ToBytes } from './bytes'

/**
 * The phone's identity in TLS, as a computer's is (see the desktop's
 * `src/main/remote/certificate.ts`): a self-signed X.509 certificate of an
 * ECDSA P-256 key, put together here in DER as RFC 5280 has it, since the
 * computers' BoringSSL refuses DER that is not strictly so. The key never
 * leaves the phone's keystore, which signs the certificate.
 */

/** A DER element of a tag and its contents. */
function element(tag: number, contents: Uint8Array): Uint8Array {
  const length = contents.length
  if (length < 0x80) return concatBytes(Uint8Array.of(tag, length), contents)
  const bytes: number[] = []
  for (let rest = length; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256)
  return concatBytes(Uint8Array.of(tag, 0x80 | bytes.length, ...bytes), contents)
}

const sequence = (...items: Uint8Array[]) => element(0x30, concatBytes(...items))
const set = (...items: Uint8Array[]) => element(0x31, concatBytes(...items))

/** A positive INTEGER of these big-endian bytes, in its shortest form. */
function integer(value: Uint8Array): Uint8Array {
  let start = 0
  while (start < value.length - 1 && value[start] === 0) start++
  const bytes = value.subarray(start)
  return element(0x02, bytes[0]! & 0x80 ? concatBytes(Uint8Array.of(0), bytes) : bytes)
}

function objectIdentifier(dotted: string): Uint8Array {
  const [first, second, ...rest] = dotted.split('.').map(Number) as [number, number, ...number[]]
  const bytes = [first * 40 + second]
  for (const arc of rest) {
    const groups: number[] = []
    for (let value = arc; ; value = Math.floor(value / 128)) {
      groups.unshift(value % 128)
      if (value < 128) break
    }
    bytes.push(...groups.map((group, index) => (index < groups.length - 1 ? group | 0x80 : group)))
  }
  return element(0x06, Uint8Array.from(bytes))
}

/** A BIT STRING of whole bytes. */
function bitString(bytes: Uint8Array): Uint8Array {
  return element(0x03, concatBytes(Uint8Array.of(0), bytes))
}

/** A time as RFC 5280 has it: UTCTime through 2049, GeneralizedTime from 2050. */
function time(date: Date): Uint8Array {
  const digits = date.toISOString().slice(0, 19).replace(/[-:T]/g, '')
  return date.getUTCFullYear() < 2050
    ? element(0x17, utf8ToBytes(`${digits.slice(2)}Z`))
    : element(0x18, utf8ToBytes(`${digits}Z`))
}

/** A name of one common name. */
function name(commonName: string): Uint8Array {
  return sequence(
    set(sequence(objectIdentifier('2.5.4.3'), element(0x0c, utf8ToBytes(commonName)))),
  )
}

const ECDSA_WITH_SHA256 = sequence(objectIdentifier('1.2.840.10045.4.3.2'))

/** The algorithm of a P-256 public key: an EC key on the named curve prime256v1. */
const P256_PUBLIC_KEY = sequence(
  objectIdentifier('1.2.840.10045.2.1'),
  objectIdentifier('1.2.840.10045.3.1.7'),
)

/** The length of an uncompressed P-256 point: 0x04, then x and y of 32 bytes each. */
const POINT_LENGTH = 65

/**
 * A P-256 public key as a certificate holds it (SubjectPublicKeyInfo), of
 * its uncompressed point, as the phone's keystore gives it.
 */
export function publicKeyInfo(point: Uint8Array): Uint8Array {
  if (point.length !== POINT_LENGTH || point[0] !== 0x04) {
    throw new Error('Not an uncompressed P-256 point.')
  }
  return sequence(P256_PUBLIC_KEY, bitString(point))
}

/**
 * A serial number of 16 random bytes: positive, as RFC 5280 asks, and with
 * a first byte that is not 0, which strict DER would drop.
 */
function serialNumber(random: Uint8Array): Uint8Array {
  if (random.length !== 16) throw new Error('A serial number takes 16 random bytes.')
  const bytes = Uint8Array.from(random)
  bytes[0] = (bytes[0]! & 0x7f) | 0x01
  return integer(bytes)
}

export interface CertificateRequest {
  /** The key's uncompressed P-256 point. */
  publicKey: Uint8Array
  /** Signs with the key: an ECDSA signature over the SHA-256 of `data`, in DER. */
  sign(data: Uint8Array): Promise<Uint8Array>
  /** 16 random bytes, for the serial number. */
  random: Uint8Array
  commonName?: string
  now?: Date
}

/**
 * A self-signed certificate of the key, in DER, which never expires: the
 * computers trust it by its fingerprint, which they keep from pairing.
 */
export async function makeCertificate({
  publicKey,
  sign,
  random,
  commonName = 'Hoot',
  now = new Date(),
}: CertificateRequest): Promise<Uint8Array> {
  const subject = name(commonName)
  const tbs = sequence(
    // Version 3, which extensions need.
    element(0xa0, integer(Uint8Array.of(2))),
    serialNumber(random),
    ECDSA_WITH_SHA256,
    subject,
    // From a day before, for a clock that is a little behind.
    sequence(time(new Date(now.getTime() - 86_400_000)), time(new Date('9999-12-31T23:59:59Z'))),
    subject,
    publicKeyInfo(publicKey),
    // Not a certificate authority.
    element(0xa3, sequence(sequence(objectIdentifier('2.5.29.19'), element(0x04, sequence())))),
  )
  return sequence(tbs, ECDSA_WITH_SHA256, bitString(await sign(tbs)))
}

/** The SHA-256 fingerprint of a certificate, as DER bytes, in lowercase hex. */
export function fingerprintOf(der: Uint8Array): string {
  return bytesToHex(sha256(der))
}
