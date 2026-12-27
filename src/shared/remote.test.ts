import { describe, expect, it } from 'vitest'
import { DEFAULT_RELAY_PORT } from './relay'
import {
  DEFAULT_REMOTE_PORT,
  formatAddress,
  formatRelayAddress,
  isLoopbackHost,
  isPairingCode,
  olderHoot,
  MAX_PAIRING_LINK_HOSTS,
  pairingAddress,
  pairingLink,
  pairingTarget,
  parseAddress,
  parseRelayAddress,
  readPairingLink,
  REMOTE_PROTOCOL_VERSION,
  remoteLinkTarget,
} from './remote'

describe('parseAddress', () => {
  it('reads a host name or IPv4 address, with a port or Hoot’s usual one', () => {
    expect(parseAddress('192.168.1.20')).toEqual({
      host: '192.168.1.20',
      port: DEFAULT_REMOTE_PORT,
    })
    expect(parseAddress(' 192.168.1.20:4700 ')).toEqual({ host: '192.168.1.20', port: 4700 })
    expect(parseAddress('mac-mini.local')).toEqual({
      host: 'mac-mini.local',
      port: DEFAULT_REMOTE_PORT,
    })
    expect(parseAddress('mac-mini.local:1')).toEqual({ host: 'mac-mini.local', port: 1 })
  })

  it('reads an IPv6 address, bare or in brackets with a port', () => {
    expect(parseAddress('fe80::1')).toEqual({ host: 'fe80::1', port: DEFAULT_REMOTE_PORT })
    expect(parseAddress('[fd00::2]')).toEqual({ host: 'fd00::2', port: DEFAULT_REMOTE_PORT })
    expect(parseAddress('[fd00::2]:65535')).toEqual({ host: 'fd00::2', port: 65_535 })
  })

  it('reads nothing else', () => {
    const texts = [
      '',
      '   ',
      'mac mini',
      ':4668',
      'host:',
      'host:0',
      'host:65536',
      'host:http',
      '[fd00::2',
      '[fd00::2]x',
      '[fd00::2]:',
      '[host]',
    ]
    expect(texts.map((text) => [text, parseAddress(text)])).toEqual(
      texts.map((text) => [text, null]),
    )
  })
})

describe('formatAddress', () => {
  it('leaves out the usual port, and brackets an IPv6 address with a port', () => {
    expect(formatAddress({ host: '192.168.1.20', port: DEFAULT_REMOTE_PORT })).toBe('192.168.1.20')
    expect(formatAddress({ host: '192.168.1.20', port: 4700 })).toBe('192.168.1.20:4700')
    expect(formatAddress({ host: 'fd00::2', port: 4700 })).toBe('[fd00::2]:4700')
    expect(formatAddress({ host: 'fd00::2', port: DEFAULT_REMOTE_PORT })).toBe('[fd00::2]')
  })

  it('writes what parseAddress reads back', () => {
    for (const text of ['192.168.1.20', '192.168.1.20:4700', '[fd00::2]:4700', 'mac-mini.local']) {
      expect(formatAddress(parseAddress(text)!)).toBe(text)
    }
  })
})

describe('isPairingCode', () => {
  it('takes six digits and nothing else', () => {
    expect(isPairingCode('482913')).toBe(true)
    expect(isPairingCode('000000')).toBe(true)
    expect(['48291', '4829134', '482 913', '48291a', ''].some(isPairingCode)).toBe(false)
  })
})

describe('parseRelayAddress', () => {
  it('reads an address, with the port of a relay when it has none', () => {
    expect(parseRelayAddress(' relay.example.com ')).toEqual({
      host: 'relay.example.com',
      port: DEFAULT_RELAY_PORT,
    })
    expect(parseRelayAddress('203.0.113.7:443')).toEqual({ host: '203.0.113.7', port: 443 })
    expect(parseRelayAddress('2001:db8::1')).toEqual({
      host: '2001:db8::1',
      port: DEFAULT_RELAY_PORT,
    })
  })

  it('takes nothing else', () => {
    for (const text of ['', ' ', 'https://relay.example.com', 'relay.example.com/', 'a b', 'a:0']) {
      expect(parseRelayAddress(text)).toBeNull()
    }
  })

  it('reads back what formatRelayAddress writes', () => {
    for (const text of ['relay.example.com', 'relay.example.com:4668', '[2001:db8::1]:443']) {
      expect(formatRelayAddress(parseRelayAddress(text)!)).toBe(text)
    }
    expect(formatRelayAddress({ host: 'relay.example.com', port: DEFAULT_RELAY_PORT })).toBe(
      'relay.example.com',
    )
  })
})

const FINGERPRINT = 'ab'.repeat(32)
const SECRET = 'Zm9vYmFyLWJhel9xdXV4LQ'

describe('pairingLink', () => {
  it('holds every address, the code and the fingerprint, and the port only when it is not the usual one', () => {
    const target = {
      hosts: ['192.168.1.20', '100.101.102.103'],
      port: DEFAULT_REMOTE_PORT,
      code: '482913',
      fingerprint: FINGERPRINT,
    }
    expect(pairingLink(target)).toBe(
      `hoot://pair?h=192.168.1.20&h=100.101.102.103&c=482913&f=${FINGERPRINT}`,
    )
    expect(pairingLink({ ...target, port: 4670 })).toContain('&p=4670&')
    const relay = { host: 'relay.example.com', port: DEFAULT_RELAY_PORT, secret: SECRET }
    expect(pairingLink({ ...target, relay })).toBe(
      `${pairingLink(target)}&r=relay.example.com&s=${SECRET}`,
    )
  })

  it('reads back as it was made', () => {
    for (const target of [
      {
        hosts: ['192.168.1.20'],
        port: DEFAULT_REMOTE_PORT,
        code: '000000',
        fingerprint: FINGERPRINT,
      },
      {
        hosts: ['fd7a:115c:a1e0::1', 'mac-mini.local'],
        port: 4670,
        code: '482913',
        fingerprint: FINGERPRINT,
        relay: { host: '2001:db8::1', port: 443, secret: SECRET },
      },
    ]) {
      expect(readPairingLink(pairingLink(target))).toEqual(target)
    }
  })

  it('holds no more addresses than a QR code keeps easy to read', () => {
    const hosts = Array.from(
      { length: MAX_PAIRING_LINK_HOSTS + 3 },
      (_, index) => `10.0.0.${index}`,
    )
    const link = pairingLink({
      hosts,
      port: DEFAULT_REMOTE_PORT,
      code: '482913',
      fingerprint: FINGERPRINT,
    })
    expect(readPairingLink(link)?.hosts).toEqual(hosts.slice(0, MAX_PAIRING_LINK_HOSTS))
  })
})

describe('pairingAddress', () => {
  it('is the first address, with the port when it is not the usual one', () => {
    const target = { hosts: ['192.168.1.20', '100.101.102.103'], code: '482913', fingerprint: '' }
    expect(pairingAddress({ ...target, port: DEFAULT_REMOTE_PORT })).toBe('192.168.1.20')
    expect(pairingAddress({ ...target, port: 50_000 })).toBe('192.168.1.20:50000')
  })
})

describe('readPairingLink', () => {
  const link = `hoot://pair?h=192.168.1.20&c=482913&f=${FINGERPRINT}`

  it('passes over values it does not know, as a later Hoot may add', () => {
    expect(readPairingLink(`${link}&n=Mac%20mini`)?.hosts).toEqual(['192.168.1.20'])
  })

  it('takes a relay only with its secret, and the rest without them', () => {
    const whole = `${link}&r=relay.example.com%3A443&s=${SECRET}`
    expect(readPairingLink(whole)?.relay).toEqual({
      host: 'relay.example.com',
      port: 443,
      secret: SECRET,
    })
    for (const text of [
      whole.replace(`&s=${SECRET}`, ''),
      whole.replace('&r=relay.example.com%3A443', ''),
      whole.replace(SECRET, 'short'),
      whole.replace(SECRET, `${SECRET}%20`),
      whole.replace('relay.example.com', 'https%3A%2F%2Frelay.example.com'),
      `${whole}&r=other.example.com`,
    ]) {
      expect(readPairingLink(text)).toEqual(readPairingLink(link))
    }
  })

  it('takes each address once', () => {
    expect(
      readPairingLink(`hoot://pair?h=10.0.0.2&h=10.0.0.2&c=482913&f=${FINGERPRINT}`)?.hosts,
    ).toEqual(['10.0.0.2'])
  })

  it('takes nothing that is not a whole pairing link', () => {
    for (const text of [
      '',
      'https://example.com/?h=192.168.1.20',
      link.replace('hoot://pair?', 'hoot://pairing?'),
      link.replace('h=192.168.1.20&', ''),
      link.replace('c=482913', 'c=48291'),
      link.replace('c=482913', 'c=482913&c=123456'),
      link.replace(`f=${FINGERPRINT}`, 'f=abc'),
      link.replace(`f=${FINGERPRINT}`, `f=${FINGERPRINT.toUpperCase()}`),
      `${link}&p=0`,
      `${link}&p=65536`,
      `${link}&p=4668&p=4669`,
      link.replace('192.168.1.20', '192.168.1.20%2Fpath'),
      link.replace('192.168.1.20', 'mac%20mini'),
      `${link}&%E0%A4%A=1`,
      `${link}&broken`,
    ]) {
      expect(readPairingLink(text)).toBeNull()
    }
  })

  it('reads the query a router gives', () => {
    const query = new Map([
      ['h', ['192.168.1.20', '100.101.102.103']],
      ['p', ['4670']],
      ['c', ['482913']],
      ['f', [FINGERPRINT]],
    ])
    expect(pairingTarget(query)).toEqual({
      hosts: ['192.168.1.20', '100.101.102.103'],
      port: 4670,
      code: '482913',
      fingerprint: FINGERPRINT,
    })
  })
})

describe('olderHoot', () => {
  it('takes the Hoot with the lower protocol version for the older one', () => {
    expect(olderHoot(REMOTE_PROTOCOL_VERSION + 1)).toBe('update-here')
    expect(olderHoot(REMOTE_PROTOCOL_VERSION - 1)).toBe('update-there')
  })
})

describe('isLoopbackHost', () => {
  it('takes the names and addresses a computer has for itself, as URLs write them', () => {
    const hosts = [
      'localhost',
      'app.localhost',
      '127.0.0.1',
      '127.1.2.3',
      '0.0.0.0',
      '[::1]',
      '[::]',
    ]
    expect(hosts.filter((host) => !isLoopbackHost(host))).toEqual([])
  })

  it('takes no other host for one', () => {
    const hosts = [
      'example.com',
      'localhost.example.com',
      '192.168.1.20',
      '128.0.0.1',
      '10.127.0.1',
      '[fd00::2]',
      'mac-mini.local',
    ]
    expect(hosts.filter(isLoopbackHost)).toEqual([])
  })

  it('reads hosts as the URL parser leaves them', () => {
    for (const link of [
      'http://LOCALHOST:3000',
      'http://127.1:3000',
      'http://[0:0:0:0:0:0:0:1]:3000',
    ]) {
      expect(isLoopbackHost(new URL(link).hostname)).toBe(true)
    }
  })
})

describe('remoteLinkTarget', () => {
  it('sends a link to the computer itself to its address, keeping the port, path, query and hash', () => {
    expect(remoteLinkTarget('http://localhost:5173/docs?page=2#top', '192.168.1.20')).toBe(
      'http://192.168.1.20:5173/docs?page=2#top',
    )
    expect(remoteLinkTarget('https://127.0.0.1:8443/', 'mac-mini.local:4700')).toBe(
      'https://mac-mini.local:8443/',
    )
    expect(remoteLinkTarget('http://0.0.0.0:3000', '[fd00::2]')).toBe('http://[fd00::2]:3000/')
    expect(remoteLinkTarget('http://[::1]:3000/', 'fd00::2')).toBe('http://[fd00::2]:3000/')
  })

  it('leaves a link to the computer itself on the usual port without one', () => {
    expect(remoteLinkTarget('http://localhost/', '192.168.1.20')).toBe('http://192.168.1.20/')
  })

  it('leaves any other link as it is', () => {
    for (const link of [
      'https://example.com/localhost',
      'http://192.168.1.30:3000/',
      'mailto:someone@localhost',
      'not a link',
    ]) {
      expect(remoteLinkTarget(link, '192.168.1.20')).toBe(link)
    }
  })

  it('leaves the link as it is when the address cannot go into it', () => {
    expect(remoteLinkTarget('http://localhost:3000/', '')).toBe('http://localhost:3000/')
    expect(remoteLinkTarget('http://localhost:3000/', 'fe80::1%en0')).toBe('http://localhost:3000/')
  })
})
