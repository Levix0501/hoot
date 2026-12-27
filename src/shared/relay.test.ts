import { describe, expect, it } from 'vitest'
import { computerName, relayServerName } from './relay'

describe('relayServerName', () => {
  it.each([
    ['relay.example.com', 'relay.relay.example.com'],
    ['Relay.Example.COM', 'relay.relay.example.com'],
    ['my-relay.xn--fiqs8s', 'relay.my-relay.xn--fiqs8s'],
    ['1.example.com', 'relay.1.example.com'],
    ['nas', 'relay.nas'],
  ])('is under the name of the relay at %s', (host, serverName) => {
    expect(relayServerName('relay', host)).toBe(serverName)
  })

  it.each([
    '203.0.113.7',
    '2001:db8::1',
    'fe80::1%en0',
    // Names that a resolver may know, but that TLS does not take.
    'my_nas.example.com',
    'relay.example.com.',
    '-relay.example.com',
    'relay-.example.com',
    'relay..example.com',
  ])('is under `hoot` at %s, which cannot be in a server name', (host) => {
    expect(relayServerName('relay', host)).toBe('relay.hoot')
  })

  it('asks for a computer by half of its fingerprint, and is never too long', () => {
    const name = computerName('0123456789abcdef'.repeat(4))
    expect(relayServerName(name, 'relay.example.com')).toBe(
      '0123456789abcdef0123456789abcdef.relay.example.com',
    )
    const long = `${'a.'.repeat(108)}test`
    expect(relayServerName(name, long)).toHaveLength(253)
    expect(relayServerName(name, `a${long}`)).toBe('0123456789abcdef0123456789abcdef.hoot')
  })
})
