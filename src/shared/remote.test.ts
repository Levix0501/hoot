import { describe, expect, it } from 'vitest'
import { DEFAULT_REMOTE_PORT, formatAddress, isPairingCode, parseAddress } from './remote'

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
