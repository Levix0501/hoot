import os from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ipv4Number,
  isLocalSource,
  isSharedAddress,
  isVirtualInterface,
  reachableAddresses,
} from './sources'

type Interfaces = NodeJS.Dict<os.NetworkInterfaceInfo[]>

function ipv4(address: string, netmask: string, internal = false): os.NetworkInterfaceInfo {
  return { address, netmask, family: 'IPv4', mac: '00:00:00:00:00:00', internal, cidr: null }
}

function ipv6(address: string, prefix: number): os.NetworkInterfaceInfo {
  return {
    address,
    netmask: '',
    family: 'IPv6',
    mac: '00:00:00:00:00:00',
    internal: false,
    cidr: `${address}/${prefix}`,
    scopeid: 0,
  }
}

const interfaces: Interfaces = {
  lo0: [ipv4('127.0.0.1', '255.0.0.0', true)],
  en0: [ipv4('203.0.113.7', '255.255.255.0')],
  utun4: [ipv4('100.101.102.103', '255.255.255.255')],
  en5: [ipv4('169.254.10.20', '255.255.0.0')],
  bridge100: [ipv4('192.168.64.1', '255.255.255.0')],
  'vEthernet (WSL (Hyper-V firewall))': [ipv4('172.20.0.1', '255.255.240.0')],
}

describe('ipv4Number', () => {
  it('reads dotted IPv4 addresses only', () => {
    expect(ipv4Number('0.0.0.0')).toBe(0)
    expect(ipv4Number('255.255.255.255')).toBe(2 ** 32 - 1)
    expect(ipv4Number('192.168.1.20')).toBe(((192 * 256 + 168) * 256 + 1) * 256 + 20)
    const texts = ['256.0.0.1', '1.2.3', '1.2.3.4.5', 'a.b.c.d', '::1', '1..2.3']
    expect(texts.map(ipv4Number)).toEqual(texts.map(() => null))
  })
})

describe('isLocalSource', () => {
  it('takes loopback, private and link-local addresses, IPv4-mapped too', () => {
    const remotes = [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.20',
      '169.254.3.4',
      '::ffff:192.168.1.20',
      '::1',
      'fe80::1%en0',
      'fd12:3456::1',
      'FC00::1',
    ]
    expect(remotes.filter((remote) => !isLocalSource(remote, '192.168.1.2', {}))).toEqual([])
  })

  it('refuses public addresses, unless on the subnet of one of the interfaces', () => {
    const remotes = ['8.8.8.8', '172.32.0.1', '2001:db8::1', '::ffff:8.8.8.8', undefined]
    expect(remotes.filter((remote) => isLocalSource(remote, '192.168.1.2', interfaces))).toEqual([])
    expect(isLocalSource('203.0.113.99', '203.0.113.7', interfaces)).toBe(true)
    expect(isLocalSource('203.0.114.99', '203.0.113.7', interfaces)).toBe(false)
  })

  it('takes an IPv6 address on the subnet of one of the interfaces', () => {
    const home: Interfaces = {
      en0: [ipv6('fe80::1c2b:3a4d:5e6f:7081', 64), ipv6('2001:db8:1:2::10', 64)],
      utun0: [ipv6('2001:db8:ffff::1', 0)],
    }
    expect(isLocalSource('2001:db8:1:2:aaaa::99', '2001:db8:1:2::10', home)).toBe(true)
    expect(isLocalSource('2001:db8:1:3::99', '2001:db8:1:2::10', home)).toBe(false)
    // An interface without a prefix takes nothing.
    expect(isLocalSource('2606:4700::1111', '2001:db8:1:2::10', home)).toBe(false)
  })

  it('takes a carrier-grade NAT address only on a connection that came in on one', () => {
    expect(isLocalSource('100.64.1.2', '100.101.102.103', interfaces)).toBe(true)
    expect(isLocalSource('::ffff:100.64.1.2', '::ffff:100.101.102.103', interfaces)).toBe(true)
    expect(isLocalSource('100.64.1.2', '192.168.1.2', interfaces)).toBe(false)
    expect(isSharedAddress('100.127.255.255')).toBe(true)
    expect(isSharedAddress('100.128.0.0')).toBe(false)
  })
})

describe('reachableAddresses', () => {
  it('lists the IPv4 addresses of the interfaces, without loopback and self-assigned ones', () => {
    expect(reachableAddresses(interfaces)).toEqual(['203.0.113.7', '100.101.102.103'])
    expect(reachableAddresses({})).toEqual([])
  })

  it('leaves out the networks of virtual machines and containers', () => {
    const virtual = [
      'bridge100',
      'vmnet8',
      'vboxnet0',
      'docker0',
      'br-1a2b3c',
      'virbr0',
      'vEthernet (WSL (Hyper-V firewall))',
      'vEthernet (Default Switch)',
      'VirtualBox Host-Only Network',
      'VMware Network Adapter VMnet1',
    ]
    expect(virtual.filter((name) => !isVirtualInterface(name))).toEqual([])
    const real = ['en0', 'en1', 'utun4', 'Wi-Fi', 'Ethernet', 'vEthernet (External)', 'eth0']
    expect(real.filter(isVirtualInterface)).toEqual([])
  })

  it("leaves out the addresses of proxies' virtual interfaces", () => {
    expect(
      reachableAddresses({
        Ethernet: [ipv4('192.168.110.49', '255.255.255.0')],
        Mihomo: [ipv4('198.18.0.1', '255.255.0.0')],
        utun7: [ipv4('198.19.255.254', '255.255.255.252')],
        utun8: [ipv4('198.17.255.254', '255.255.255.252')],
        utun9: [ipv4('198.20.0.1', '255.255.255.252')],
      }),
    ).toEqual(['192.168.110.49', '198.17.255.254', '198.20.0.1'])
  })
})

describe('while the system cannot list the network interfaces', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists no addresses, and still takes connections from private addresses', () => {
    vi.spyOn(os, 'networkInterfaces').mockImplementation(() => {
      throw new Error('uv_interface_addresses returned Unknown system error 1')
    })
    expect(reachableAddresses()).toEqual([])
    expect(isLocalSource('192.168.1.20', '192.168.1.10')).toBe(true)
    expect(isLocalSource('203.0.113.9', '203.0.113.7')).toBe(false)
  })
})
