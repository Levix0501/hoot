import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  cleanName as desktopCleanName,
  PAIRING_PROTOCOL as DESKTOP_PAIRING_PROTOCOL,
} from '../../src/main/remote/pairing'
import { cpaceKey as desktopKey, cpaceStart as desktopStart } from '../../src/main/remote/cpace'
import {
  CALL_TIMEOUT_MS as DESKTOP_CALL_TIMEOUT_MS,
  GREETING_TIMEOUT_MS as DESKTOP_GREETING_TIMEOUT_MS,
  HOST_EVENTS as DESKTOP_HOST_EVENTS,
  IDLE_TIMEOUT_MS as DESKTOP_IDLE_TIMEOUT_MS,
  MAX_GREETING_LINE as DESKTOP_MAX_GREETING_LINE,
  MAX_SESSION_LINE as DESKTOP_MAX_SESSION_LINE,
  PING_INTERVAL_MS as DESKTOP_PING_INTERVAL_MS,
  SESSION_PROTOCOL as DESKTOP_SESSION_PROTOCOL,
  UNTIMED_HOST_CALLS as DESKTOP_UNTIMED_HOST_CALLS,
} from '../../src/main/remote/remote-protocol'
import { REMOTE_PROTOCOL_VERSION } from '../../src/shared/remote'
import { agentTitle, hostAgent } from '../src/remote/host'
import { fromBase64, toBase64 } from '../src/remote/bytes'
import { fingerprintOf, publicKeyInfo } from '../src/remote/certificate'
import { cpaceKey, cpaceStart } from '../src/remote/cpace'
import {
  CALL_TIMEOUT_MS,
  cleanName,
  GREETING_TIMEOUT_MS,
  HOST_EVENTS,
  IDLE_TIMEOUT_MS,
  MAX_GREETING_LINE,
  MAX_SESSION_LINE,
  PAIRING_PROTOCOL,
  PING_INTERVAL_MS,
  PROTOCOL_VERSION,
  SESSION_PROTOCOL,
  UNTIMED_HOST_CALLS,
} from '../src/remote/protocol'
import { phoneIdentity } from './node-transport'

describe('the protocol', () => {
  // A change to the desktop's protocol is to be made in the phone's too.
  it('is the one the computers speak', () => {
    expect(PROTOCOL_VERSION).toBe(REMOTE_PROTOCOL_VERSION)
    expect(SESSION_PROTOCOL).toBe(DESKTOP_SESSION_PROTOCOL)
    expect(PAIRING_PROTOCOL).toBe(DESKTOP_PAIRING_PROTOCOL)
    expect(HOST_EVENTS).toEqual(DESKTOP_HOST_EVENTS)
    expect(UNTIMED_HOST_CALLS).toEqual(DESKTOP_UNTIMED_HOST_CALLS)
    expect(MAX_SESSION_LINE).toBe(DESKTOP_MAX_SESSION_LINE)
    expect(MAX_GREETING_LINE).toBe(DESKTOP_MAX_GREETING_LINE)
    expect(GREETING_TIMEOUT_MS).toBe(DESKTOP_GREETING_TIMEOUT_MS)
    expect(CALL_TIMEOUT_MS).toBe(DESKTOP_CALL_TIMEOUT_MS)
    expect(PING_INTERVAL_MS).toBe(DESKTOP_PING_INTERVAL_MS)
    expect(IDLE_TIMEOUT_MS).toBe(DESKTOP_IDLE_TIMEOUT_MS)
  })

  it('cleans names as the computers do', () => {
    for (const name of [
      'Levi’s iPhone',
      '  Pixel 9  ',
      'a\u0000b\u202ec\u2066d',
      '',
      '😀'.repeat(150),
      `${'x'.repeat(99)} y`,
    ]) {
      expect(cleanName(name)).toBe(desktopCleanName(name))
    }
  })
})

describe('base64', () => {
  it('is written and read as Node does', () => {
    for (let length = 0; length < 70; length++) {
      const bytes = crypto.randomBytes(length)
      const text = bytes.toString('base64')
      expect(toBase64(bytes)).toBe(text)
      expect(Buffer.from(fromBase64(text)!).equals(bytes)).toBe(true)
      expect(Buffer.from(fromBase64(text.replace(/=+$/, ''))!).equals(bytes)).toBe(true)
    }
  })

  it('is not taken from other text', () => {
    expect(fromBase64('ab$d')).toBeNull()
    expect(fromBase64('abcde')).toBeNull()
    expect(fromBase64('ab=c')).toBeNull()
  })
})

describe('the certificate', () => {
  it('holds a P-256 key as Node writes it', () => {
    const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const jwk = publicKey.export({ format: 'jwk' })
    const point = Buffer.concat([
      Buffer.from([4]),
      Buffer.from(jwk.x!, 'base64url'),
      Buffer.from(jwk.y!, 'base64url'),
    ])
    expect(Buffer.from(publicKeyInfo(point))).toEqual(
      publicKey.export({ type: 'spki', format: 'der' }),
    )
    expect(() => publicKeyInfo(point.subarray(1))).toThrow('Not an uncompressed P-256 point.')
  })

  it('is one Node reads, signed by its own key, which never expires', async () => {
    const phone = await phoneIdentity()
    const certificate = new crypto.X509Certificate(phone.certificate)
    expect(certificate.subject).toBe('CN=Hoot')
    expect(certificate.issuer).toBe('CN=Hoot')
    expect(certificate.ca).toBe(false)
    expect(certificate.verify(crypto.createPublicKey(phone.key))).toBe(true)
    expect(new Date(certificate.validTo).getUTCFullYear()).toBe(9999)
    expect(new Date(certificate.validFrom).getTime()).toBeLessThan(Date.now())
    expect(fingerprintOf(phone.certificate)).toBe(
      certificate.fingerprint256.replaceAll(':', '').toLowerCase(),
    )
  })
})

function random(length: number): Buffer {
  return crypto.randomBytes(length)
}

/** The keys a phone and a computer end with, of their codes and channels. */
function keys(phoneCode: string, hostCode: string, hostChannel = Buffer.alloc(32, 1)) {
  const channel = Buffer.alloc(32, 1)
  const phone = cpaceStart(Buffer.from(phoneCode), channel, random)
  const host = desktopStart(Buffer.from(hostCode), hostChannel)
  const phoneAd = Buffer.from('phone')
  const hostAd = Buffer.from('host')
  return {
    phone: Buffer.from(
      cpaceKey(
        phone.secretWith(host.share),
        { share: phone.share, ad: phoneAd },
        { share: host.share, ad: hostAd },
      ),
    ),
    host: desktopKey(
      host.secretWith(phone.share),
      { share: phone.share, ad: phoneAd },
      { share: host.share, ad: hostAd },
    ),
  }
}

describe('CPace', () => {
  it('ends with the computer’s key for the same code', () => {
    const { phone, host } = keys('482913', '482913')
    expect(phone).toEqual(host)
  })

  it('ends with another key for another code, or another channel', () => {
    const wrong = keys('482913', '482914')
    expect(wrong.phone).not.toEqual(wrong.host)
    const relayed = keys('482913', '482913', Buffer.alloc(32, 2))
    expect(relayed.phone).not.toEqual(relayed.host)
  })

  it('refuses a share that is no element', () => {
    const phone = cpaceStart(Buffer.from('482913'), Buffer.alloc(32), random)
    expect(() => phone.secretWith(Buffer.alloc(32, 0xff))).toThrow('The share is not an element.')
    expect(() => phone.secretWith(Buffer.alloc(32))).toThrow('The share is the identity.')
  })
})

describe('an agent a computer lists', () => {
  it('reads without a model from a computer that does not send one, and is titled by its name', () => {
    const agent = hostAgent.parse({
      id: 'claude',
      harness: 'claude',
      name: 'Claude Code',
      isDefault: true,
    })
    expect(agent).toMatchObject({ model: null, effort: null })
    expect(agentTitle(agent)).toBe('Claude Code')
  })

  it('is titled with its model and effort level, else its model alone', () => {
    expect(agentTitle({ name: 'Assistant', model: 'claude-opus-5-5', effort: 'max' })).toBe(
      'claude-opus-5-5 · max',
    )
    expect(agentTitle({ name: 'Assistant', model: 'claude-opus-5-5', effort: null })).toBe(
      'claude-opus-5-5',
    )
  })
})
