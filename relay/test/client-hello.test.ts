import { describe, expect, it } from 'vitest'
import { readServerName } from '../client-hello.ts'
import { clientHello } from './support.ts'

/** The records that hold a ClientHello, each with no more than `size` bytes of it. */
function inRecords(hello: Buffer, size: number): Buffer {
  const message = hello.subarray(5)
  const records: Buffer[] = []
  for (let at = 0; at < message.length; at += size) {
    const part = message.subarray(at, at + size)
    records.push(Buffer.from([22, 3, 1, part.length >> 8, part.length & 255]), part)
  }
  return Buffer.concat(records)
}

describe('readServerName', () => {
  it('reads the name, in lowercase', async () => {
    expect(readServerName(await clientHello('0123.hoot'))).toBe('0123.hoot')
    expect(readServerName(await clientHello('Relay.HOOT'))).toBe('relay.hoot')
  })

  it('waits for the rest of it, and reads nothing after it', async () => {
    const hello = await clientHello('0123.hoot')
    for (let length = 0; length < hello.length; length++) {
      expect(readServerName(hello.subarray(0, length))).toBeUndefined()
    }
    expect(readServerName(Buffer.concat([hello, Buffer.from('more')]))).toBe('0123.hoot')
  })

  it('reads one that is split over records', async () => {
    const hello = await clientHello('0123.hoot')
    for (const size of [1, 3, 100]) {
      const records = inRecords(hello, size)
      expect(readServerName(records)).toBe('0123.hoot')
      expect(readServerName(records.subarray(0, -1))).toBeUndefined()
    }
  })

  it('finds none where there is none', async () => {
    expect(readServerName(await clientHello(undefined))).toBeNull()
    expect(readServerName(Buffer.from('GET / HTTP/1.1\r\n\r\n'))).toBeNull()
    // A ServerHello, a ClientHello of nothing, and one that something else comes in the middle of.
    expect(readServerName(Buffer.from([22, 3, 3, 0, 4, 2, 0, 0, 0]))).toBeNull()
    expect(readServerName(Buffer.from([22, 3, 3, 0, 4, 1, 0, 0, 0]))).toBeNull()
    expect(readServerName(Buffer.from([22, 3, 3, 0, 4, 1, 0, 0, 9, 23, 3, 3, 0, 1, 0]))).toBeNull()
  })

  it('takes a damaged one without failing', async () => {
    const hello = await clientHello('0123.hoot')
    for (let at = 0; at < hello.length; at++) {
      for (const byte of [0, 1, 127, 255]) {
        const damaged = Buffer.from(hello)
        damaged[at] = byte
        expect(() => readServerName(damaged)).not.toThrow()
      }
    }
  })
})
