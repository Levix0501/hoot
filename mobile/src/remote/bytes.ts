/**
 * Bytes and the text they travel as: lines of JSON carry them in base64, and
 * fingerprints are written in hex. The phone has no Buffer, as Node has.
 */

export { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

const VALUES = new Map([...ALPHABET].map((char, index) => [char, index]))

/** Bytes in base64, padded, as Node's Buffer writes it. */
export function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index]!
    const b = bytes[index + 1]
    const c = bytes[index + 2]
    text += ALPHABET[a >> 2]
    text += ALPHABET[((a & 0x03) << 4) | ((b ?? 0) >> 4)]
    text += b === undefined ? '=' : ALPHABET[((b & 0x0f) << 2) | ((c ?? 0) >> 6)]
    text += c === undefined ? '=' : ALPHABET[c & 0x3f]
  }
  return text
}

/**
 * The bytes of base64, padded or not; `null` for text that is not base64:
 * with other characters, or of a length no bytes give.
 */
export function fromBase64(text: string): Uint8Array | null {
  const unpadded = text.replace(/={1,2}$/, '')
  if (unpadded.length % 4 === 1) return null
  if (text.length !== unpadded.length && text.length % 4 !== 0) return null
  const bytes = new Uint8Array(Math.floor((unpadded.length * 3) / 4))
  let bits = 0
  let count = 0
  let offset = 0
  for (const char of unpadded) {
    const value = VALUES.get(char)
    if (value === undefined) return null
    // At most 13 bits wait to be taken.
    bits = ((bits << 6) | value) & 0x3fff
    count += 6
    if (count >= 8) {
      count -= 8
      bytes[offset++] = (bits >> count) & 0xff
    }
  }
  return bytes
}

/** Whether two byte strings are the same, taking as long whichever byte differs. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let difference = 0
  for (let index = 0; index < a.length; index++) difference |= a[index]! ^ b[index]!
  return difference === 0
}
