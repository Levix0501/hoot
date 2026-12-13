import crypto from 'node:crypto'

/**
 * A self-signed X.509 certificate, the identity this computer shows other
 * computers in TLS, with its ECDSA P-256 key. Node makes keys but not
 * certificates, so the certificate is put together here, in DER as RFC 5280
 * has it: BoringSSL, which Electron runs on, refuses DER that is not strictly
 * so, which OpenSSL accepts. Ed25519 keys would be smaller, but BoringSSL
 * does not offer them in TLS by default.
 */
export interface Certificate {
  /** The private key, in PKCS #8 PEM. */
  key: string
  /** The certificate, in PEM. */
  cert: string
}

/** A DER element of a tag and its contents. */
function element(tag: number, contents: Buffer): Buffer {
  const length = contents.length
  let header: Buffer
  if (length < 0x80) {
    header = Buffer.from([tag, length])
  } else {
    const bytes: number[] = []
    for (let rest = length; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256)
    header = Buffer.from([tag, 0x80 | bytes.length, ...bytes])
  }
  return Buffer.concat([header, contents])
}

const sequence = (...items: Buffer[]) => element(0x30, Buffer.concat(items))
const set = (...items: Buffer[]) => element(0x31, Buffer.concat(items))

/** A positive INTEGER of these big-endian bytes, in its shortest form. */
function integer(value: Buffer): Buffer {
  let start = 0
  while (start < value.length - 1 && value[start] === 0) start++
  const bytes = value.subarray(start)
  return element(0x02, bytes[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes)
}

function objectIdentifier(dotted: string): Buffer {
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
  return element(0x06, Buffer.from(bytes))
}

/** A time as RFC 5280 has it: UTCTime through 2049, GeneralizedTime from 2050. */
function time(date: Date): Buffer {
  const iso = date.toISOString()
  const digits = iso.slice(0, 19).replace(/[-:T]/g, '')
  return date.getUTCFullYear() < 2050
    ? element(0x17, Buffer.from(`${digits.slice(2)}Z`, 'ascii'))
    : element(0x18, Buffer.from(`${digits}Z`, 'ascii'))
}

/** A name of one common name. */
function name(commonName: string): Buffer {
  return sequence(
    set(sequence(objectIdentifier('2.5.4.3'), element(0x0c, Buffer.from(commonName)))),
  )
}

const ECDSA_WITH_SHA256 = sequence(objectIdentifier('1.2.840.10045.4.3.2'))

/**
 * A serial number of 16 random bytes: positive, as RFC 5280 asks, and with
 * a first byte that is not 0, which strict DER would drop.
 */
function serialNumber(): Buffer {
  const bytes = crypto.randomBytes(16)
  bytes[0] = (bytes[0]! & 0x7f) | 0x01
  return integer(bytes)
}

function pem(label: string, der: Buffer): string {
  const lines = der.toString('base64').match(/.{1,64}/g) ?? []
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`
}

/**
 * Makes a key and a self-signed certificate for it, which never expires:
 * other computers trust it by its fingerprint, which they keep from pairing.
 */
export function makeCertificate(commonName = 'Hoot', now = new Date()): Certificate {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const subject = name(commonName)
  const tbs = sequence(
    // Version 3, which extensions need.
    element(0xa0, integer(Buffer.from([2]))),
    serialNumber(),
    ECDSA_WITH_SHA256,
    subject,
    // From a day before, for a clock that is a little behind.
    sequence(time(new Date(now.getTime() - 86_400_000)), time(new Date('9999-12-31T23:59:59Z'))),
    subject,
    publicKey.export({ type: 'spki', format: 'der' }),
    // Not a certificate authority.
    element(0xa3, sequence(sequence(objectIdentifier('2.5.29.19'), element(0x04, sequence())))),
  )
  const signature = crypto.sign('sha256', tbs, privateKey)
  const der = sequence(
    tbs,
    ECDSA_WITH_SHA256,
    element(0x03, Buffer.concat([Buffer.from([0]), signature])),
  )
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    cert: pem('CERTIFICATE', der),
  }
}

/** The SHA-256 fingerprint of a certificate, as DER bytes, in lowercase hex. */
export function fingerprintOf(der: Buffer): string {
  return crypto.createHash('sha256').update(der).digest('hex')
}

/** The DER bytes of a certificate in PEM. */
export function certificateDer(certificatePem: string): Buffer {
  return new crypto.X509Certificate(certificatePem).raw
}
