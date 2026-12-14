import { describe, expect, it } from 'vitest'
import {
  DEFAULT_REMOTE_PORT,
  formatAddress,
  isLoopbackHost,
  isPairingCode,
  olderHoot,
  parseAddress,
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
