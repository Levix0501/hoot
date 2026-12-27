import net from 'node:net'
import os from 'node:os'

type Interfaces = NodeJS.Dict<os.NetworkInterfaceInfo[]>

/**
 * Where connections to this computer's port may come from: the local
 * network only. Those from elsewhere come through its relay, if it has one,
 * where no code pairs (see `RemoteHost`). Pairing and pinned certificates
 * keep out computers that did not pair, wherever they are; this keeps a
 * computer that is open to the internet, by a forwarded port or a public
 * address, from taking guesses at a pairing code from there.
 */

/** An IPv4 address as a number, or `null` for anything else. */
export function ipv4Number(address: string): number | null {
  const parts = address.split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const byte = Number(part)
    if (byte > 255) return null
    value = value * 256 + byte
  }
  return value
}

/** Whether an IPv4 address is in a block of `bits` leading bits. */
function inBlock(address: number, block: string, bits: number): boolean {
  const start = ipv4Number(block)!
  const size = 2 ** (32 - bits)
  return address >= start && address < start + size
}

/** An address without the IPv6 prefix of an IPv4-mapped address, or the zone of a scoped one. */
function plain(address: string): string {
  const lower = address.toLowerCase().replace(/%.*$/, '')
  return lower.startsWith('::ffff:') && lower.includes('.') ? lower.slice(7) : lower
}

/** Whether an IPv4 address is in Tailscale's and other carrier-grade NAT's range. */
export function isSharedAddress(address: string): boolean {
  const value = ipv4Number(plain(address))
  return value !== null && inBlock(value, '100.64.0.0', 10)
}

/** This computer's network interfaces, or none while the system cannot list them. */
function networkInterfaces(): Interfaces {
  try {
    return os.networkInterfaces()
  } catch {
    return {}
  }
}

/**
 * Whether an IPv6 address is on the subnet of one of the interfaces, as the
 * global addresses of a home network are.
 */
function onIpv6Subnet(address: string, interfaces: Interfaces): boolean {
  const subnets = new net.BlockList()
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv6' || entry.internal || entry.cidr === null) continue
      const prefix = Number(entry.cidr.slice(entry.cidr.lastIndexOf('/') + 1))
      // No prefix would take every address.
      if (!Number.isInteger(prefix) || prefix < 1 || prefix > 128) continue
      try {
        subnets.addSubnet(entry.address, prefix, 'ipv6')
      } catch {
        // Not an address Node reads: no subnet to take.
      }
    }
  }
  try {
    return subnets.check(address, 'ipv6')
  } catch {
    return false
  }
}

/**
 * Whether a connection from `remote` to `local` comes from the local
 * network: loopback, private and link-local addresses, a carrier-grade NAT
 * address when it came in on one (Tailscale and the like give those), or an
 * address on the subnet of one of this computer's network interfaces.
 */
export function isLocalSource(
  remote: string | undefined,
  local: string | undefined,
  interfaces: Interfaces = networkInterfaces(),
): boolean {
  if (remote === undefined) return false
  const address = plain(remote)
  const value = ipv4Number(address)
  if (value === null) {
    if (!address.includes(':')) return false
    // Loopback, link-local fe80::/10 and unique local fc00::/7.
    if (address === '::1' || /^fe[89ab]/.test(address) || /^f[cd]/.test(address)) return true
    return onIpv6Subnet(address, interfaces)
  }
  if (
    inBlock(value, '127.0.0.0', 8) ||
    inBlock(value, '10.0.0.0', 8) ||
    inBlock(value, '172.16.0.0', 12) ||
    inBlock(value, '192.168.0.0', 16) ||
    inBlock(value, '169.254.0.0', 16)
  ) {
    return true
  }
  if (inBlock(value, '100.64.0.0', 10)) return local !== undefined && isSharedAddress(local)
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue
      const own = ipv4Number(entry.address)
      const mask = ipv4Number(entry.netmask)
      if (own === null || mask === null || mask === 0) continue
      // As unsigned 32-bit numbers: JavaScript's bitwise operators give signed ones.
      if ((own & mask) >>> 0 === (value & mask) >>> 0) return true
    }
  }
  return false
}

/**
 * Whether a network interface is one that virtual machines or containers on
 * this computer reach it through, by its name: macOS's bridges for them,
 * VMware's, VirtualBox's, Docker's and libvirt's, and on Windows those of
 * WSL and Hyper-V's Default Switch. Other computers cannot reach its address.
 */
export function isVirtualInterface(name: string): boolean {
  return (
    // Lowercase, as macOS and Linux name them: Windows's vEthernet is not a veth.
    /^(bridge|vmnet|vboxnet|docker|br-|virbr|veth|lxcbr|cni|flannel)/.test(name) ||
    /^vEthernet \((WSL|Default Switch)/i.test(name) ||
    /VirtualBox Host-Only|VMware Network Adapter/i.test(name)
  )
}

/**
 * The IPv4 addresses other computers on the network can reach this one at:
 * every interface's, except loopback, self-assigned link-local ones, those
 * of virtual machines' and containers' networks, and those of 198.18.0.0/15,
 * a block set aside for benchmarks that no network uses, which proxies take
 * for their virtual interfaces in TUN mode.
 */
export function reachableAddresses(interfaces: Interfaces = networkInterfaces()): string[] {
  const addresses: string[] = []
  for (const [name, entries] of Object.entries(interfaces)) {
    if (isVirtualInterface(name)) continue
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue
      const value = ipv4Number(entry.address)
      if (value === null) continue
      if (inBlock(value, '169.254.0.0', 16) || inBlock(value, '198.18.0.0', 15)) continue
      if (!addresses.includes(entry.address)) addresses.push(entry.address)
    }
  }
  return addresses
}
