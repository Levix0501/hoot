import { describe, expect, it } from 'vitest'
import { cpaceKey, cpaceStart, lvCat } from './cpace'

const ci = Buffer.alloc(32, 7)

/** A whole run, the initiator with one code and the responder with another. */
function run(initiatorCode: string, responderCode: string, responderCi = ci) {
  const initiator = cpaceStart(Buffer.from(initiatorCode), ci)
  const responder = cpaceStart(Buffer.from(responderCode), responderCi)
  const a = { share: initiator.share, ad: Buffer.from('a') }
  const b = { share: responder.share, ad: Buffer.from('b') }
  return {
    initiatorKey: cpaceKey(initiator.secretWith(responder.share), a, b),
    responderKey: cpaceKey(responder.secretWith(initiator.share), a, b),
  }
}

describe('lvCat', () => {
  it('puts each string after its length in LEB128', () => {
    expect(lvCat(Buffer.from('ab'), Buffer.alloc(0))).toEqual(Buffer.from([2, 0x61, 0x62, 0]))
    const long = Buffer.alloc(200, 1)
    expect(lvCat(long).subarray(0, 2)).toEqual(Buffer.from([0xc8, 0x01]))
  })
})

describe('CPace', () => {
  it('gives both parties the same key when they use the same code', () => {
    const { initiatorKey, responderKey } = run('482913', '482913')
    expect(initiatorKey).toHaveLength(64)
    expect(initiatorKey).toEqual(responderKey)
  })

  it('gives different keys for different codes', () => {
    const { initiatorKey, responderKey } = run('482913', '482914')
    expect(initiatorKey).not.toEqual(responderKey)
  })

  it('gives different keys over different channels, as a relayed run has', () => {
    const { initiatorKey, responderKey } = run('482913', '482913', Buffer.alloc(32, 8))
    expect(initiatorKey).not.toEqual(responderKey)
  })

  it('gives different keys when the associated data differ', () => {
    const initiator = cpaceStart(Buffer.from('482913'), ci)
    const responder = cpaceStart(Buffer.from('482913'), ci)
    const key = (adB: string) =>
      cpaceKey(
        initiator.secretWith(responder.share),
        { share: initiator.share, ad: Buffer.from('a') },
        { share: responder.share, ad: Buffer.from(adB) },
      )
    expect(key('b')).not.toEqual(key('c'))
  })

  it('makes a new share every run', () => {
    expect(cpaceStart(Buffer.from('482913'), ci).share).not.toEqual(
      cpaceStart(Buffer.from('482913'), ci).share,
    )
  })

  it('refuses a share that is not an element, or the identity', () => {
    const party = cpaceStart(Buffer.from('482913'), ci)
    expect(() => party.secretWith(Buffer.alloc(32, 0xff))).toThrow('not an element')
    expect(() => party.secretWith(Buffer.alloc(31))).toThrow('not an element')
    // The identity's encoding is 32 zero bytes.
    expect(() => party.secretWith(Buffer.alloc(32))).toThrow('identity')
  })
})
