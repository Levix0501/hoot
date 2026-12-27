/**
 * Reads whom a TLS connection is for from its first bytes, the ClientHello
 * (RFC 8446, 4.1.2), whose server name (RFC 6066, 3) is not encrypted.
 */

/** The longest ClientHello taken: with a post-quantum key it is about 2 KiB. */
export const MAX_CLIENT_HELLO = 16 * 1024

const HANDSHAKE_RECORD = 22
const CLIENT_HELLO = 1
const SERVER_NAME = 0

/**
 * The body of the ClientHello that `data` starts with, which may be split
 * over several records: `undefined` while more of it is to come, `null` when
 * it starts with something else.
 */
function clientHello(data: Buffer): Buffer | null | undefined {
  const parts: Buffer[] = []
  let at = 0
  while (at + 5 <= data.length && data[at] === HANDSHAKE_RECORD) {
    const end = at + 5 + data.readUInt16BE(at + 3)
    parts.push(data.subarray(at + 5, end))
    at = end
  }
  const message = Buffer.concat(parts)
  if (message.length > 0 && message[0] !== CLIENT_HELLO) return null
  if (message.length >= 4) {
    const end = 4 + message.readUIntBE(1, 3)
    if (message.length >= end) return message.subarray(4, end)
  }
  return at < data.length && data[at] !== HANDSHAKE_RECORD ? null : undefined
}

/**
 * The server name in the ClientHello that `data` starts with, in lowercase:
 * `undefined` while more of it is to come, `null` when there is none.
 */
export function readServerName(data: Buffer): string | null | undefined {
  const hello = clientHello(data)
  if (hello === undefined || hello === null) return hello
  try {
    // The version and the random bytes, then the session id, the cipher
    // suites and the compression methods, each after its length.
    let at = 2 + 32
    at += 1 + hello.readUInt8(at)
    at += 2 + hello.readUInt16BE(at)
    at += 1 + hello.readUInt8(at)
    const end = at + 2 + hello.readUInt16BE(at)
    at += 2
    while (at < end) {
      const type = hello.readUInt16BE(at)
      const length = hello.readUInt16BE(at + 2)
      if (type === SERVER_NAME) {
        // The length of the list of names, which holds one: its type, its length, and the name.
        const nameLength = hello.readUInt16BE(at + 7)
        return hello.toString('latin1', at + 9, at + 9 + nameLength).toLowerCase()
      }
      at += 4 + length
    }
  } catch {
    // A length points past its end: not a ClientHello.
  }
  return null
}
