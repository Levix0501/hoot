import type { ProjectIcon } from './project-icons'
import type { ProviderMark } from './providers'
import { DEFAULT_RELAY_PORT } from './relay'
import type { CodingToolId } from './tools'
import type { WindowsPty } from './windows-pty'

/**
 * The version of the protocol two Hoots speak over the network. A Hoot
 * connects only to one that speaks the same version; of two that do not,
 * the one with the lower version is the one to update.
 */
export const REMOTE_PROTOCOL_VERSION = 1

/**
 * Which of two Hoots that speak different protocol versions is the older,
 * and so the one to update: this one, or the other.
 */
export type OlderHoot = 'update-here' | 'update-there'

/** Which is the older, of this Hoot and another that speaks protocol version `theirs`. */
export function olderHoot(theirs: number): OlderHoot {
  return theirs > REMOTE_PROTOCOL_VERSION ? 'update-here' : 'update-there'
}

/** The port Hoot listens on for its other computers, unless another program has it. */
export const DEFAULT_REMOTE_PORT = 4668

/** How long a pairing code can be used, in milliseconds. */
export const PAIRING_CODE_LIFETIME_MS = 5 * 60_000

/** How many digits a pairing code has. */
export const PAIRING_CODE_LENGTH = 6

/** The relay through which this computer is reached from other networks (see `relay.ts`). */
export interface RelayState {
  /** Its address, with the port when it is not a relay's usual one. */
  address: string
  /** This computer's own connection to it: `offline` while sharing is off, too. */
  connection: 'connecting' | 'connected' | 'offline'
}

/**
 * Whether other computers may connect to this one, where they find it, and
 * the code that pairs one, while it is shown.
 */
export interface SharingState {
  /** Whether the user let other computers connect. */
  on: boolean
  /** Listening for them, or why not: `failed` when no port could be listened on. */
  status: 'off' | 'listening' | 'failed'
  /** What listening failed with, while `status` is `failed`. */
  error: string | null
  /**
   * The addresses on the local network that this computer can be reached
   * at, with the port when it is not the usual one; none while not listening.
   */
  addresses: string[]
  /** The relay it can be reached through besides, once the user typed one. */
  relay: RelayState | null
  /**
   * The code to type on the other device, while pairing, with the link it
   * scans or is given instead (see `pairingLink`), `null` while this computer
   * has no address to put in it; `locked` once too many wrong codes were
   * typed, until pairing starts again; `null` otherwise.
   */
  pairing: { code: string; expiresAt: number; link: string | null } | 'locked' | null
}

/** A computer that paired with this one, which may connect to it. */
export interface PairedComputer {
  /** The SHA-256 fingerprint of its certificate, in hex. */
  id: string
  /** Its name, as it gave it when it paired. */
  name: string
  /** Whether it is connected now. */
  connected: boolean
}

/**
 * How this computer's connection to another is: `unpaired` when the other
 * no longer knows it, or no longer is the computer it paired with;
 * `update-here` or `update-there` when the two speak different protocol
 * versions, and this one's Hoot or the other's is the older (see
 * `OlderHoot`).
 */
export type RemoteConnection = 'connecting' | 'connected' | 'offline' | 'unpaired' | OlderHoot

/** A project on another computer, as that computer lists it. */
export interface RemoteProject {
  /** Its id on that computer. */
  id: number
  /** Its folder on that computer. */
  root: string
  name: string
  /** The icon picked for it there; `null` for none. */
  icon: ProjectIcon | null
}

/**
 * An agent another computer starts sessions of its projects with, as its
 * New Session menus show it.
 */
export interface RemoteAgent {
  /** Its id on that computer. */
  id: string
  harness: CodingToolId
  /** Its name there. */
  name: string
  /** The model it runs, as its title there shows it; `null` where it is not known. */
  model: string | null
  /** The effort level it starts at, as its title there shows it; `null` where it takes none or is not known. */
  effort: string | null
  /** The mark of its provider, which badges the harness's icon; `null` for none. */
  mark: ProviderMark | null
  /** Whether a session there starts with it when none is picked. */
  isDefault: boolean
}

/** Another computer, whose projects this one shows: as it last listed them while connected. */
export interface RemoteComputer {
  /** The SHA-256 fingerprint of its certificate, in hex. */
  id: string
  /** The number its ids take in the window (see `remoteId`). */
  slot: number
  name: string
  /** The address it was added with, as `formatAddress` writes it. */
  address: string
  connection: RemoteConnection
  projects: RemoteProject[]
  /**
   * The agents a session there can start with, in the order its menus list
   * them; `null` until it said, and while it is still looking for them.
   */
  agents: RemoteAgent[] | null
  /** Its system, as a `process.platform` value; `null` until it first connected. */
  platform: string | null
  /**
   * The pseudo terminal its sessions run in, if it is Windows; `null` for
   * none, and until it first connected.
   */
  windowsPty: WindowsPty | null
}

const REMOTE_PATH_PREFIX = 'hoot-remote:'

const REMOTE_PATH = /^hoot-remote:([0-9a-f]{64}):([\s\S]+)$/

/**
 * A path on another computer as this one's window knows it: after a prefix
 * that names the computer, and that no path of this computer's starts with.
 * Every path that comes from another computer takes it before the window
 * sees it, and leaves it on the way back, so that nothing another computer
 * says names a folder of this one.
 */
export function remotePath(computerId: string, path: string): string {
  return `${REMOTE_PATH_PREFIX}${computerId}:${path}`
}

/**
 * The computer and its own path of a path `remotePath` made; `null` for
 * anything else.
 */
export function parseRemotePath(value: string): { computerId: string; path: string } | null {
  const match = REMOTE_PATH.exec(value)
  return match === null ? null : { computerId: match[1]!, path: match[2]! }
}

/**
 * Whether a path is another computer's, also one that `parseRemotePath`
 * cannot read: never to be taken for one of this computer's.
 */
export function isRemotePath(value: string): boolean {
  return value.startsWith(REMOTE_PATH_PREFIX)
}

/**
 * How many ids each computer has room for in the window (see `remoteId`):
 * this computer's own ids are below it.
 */
export const REMOTE_ID_SCALE = 2 ** 32

/** The most computers a window tells apart by their ids: their ids stay safe integers. */
export const MAX_REMOTE_SLOT = 2 ** 21 - 1

/**
 * An id of another computer's issue, scheduled task or project as this
 * one's window knows it: the computer's slot, a number this computer gave it
 * when it was added and gives no other, times `REMOTE_ID_SCALE`, plus the
 * id it has there. This computer's own ids are below `REMOTE_ID_SCALE`,
 * so that the two never meet, and the window tells the computer and the
 * number it has there from the id alone.
 */
export function remoteId(slot: number, id: number): number {
  return slot * REMOTE_ID_SCALE + id
}

/** The computer's slot and its own id of an id `remoteId` made; `null` for one of this computer's. */
export function parseRemoteId(id: number): { slot: number; id: number } | null {
  if (id < REMOTE_ID_SCALE) return null
  return { slot: Math.floor(id / REMOTE_ID_SCALE), id: id % REMOTE_ID_SCALE }
}

/** Everything about other computers that the window shows. */
export interface RemoteState {
  sharing: SharingState
  paired: PairedComputer[]
  computers: RemoteComputer[]
}

/** Why adding a computer failed. */
export type AddComputerError =
  /** The address could not be read. */
  | 'invalid-address'
  /** The text is not a link a computer gives to pair with it. */
  | 'invalid-link'
  /** Nothing could be reached at the address. */
  | 'unreachable'
  /** The computer is there, but nothing listens on the port: sharing is off. */
  | 'not-sharing'
  /** Something answered that is not Hoot, or not a Hoot that can pair. */
  | 'not-hoot'
  /** The address is this computer's own. */
  | 'self'
  /** The other Hoot speaks a newer protocol version: this one is to be updated first. */
  | 'update-here'
  /** The other Hoot speaks an older protocol version: it is to be updated first. */
  | 'update-there'
  | 'wrong-code'
  /** The other computer shows no code now: it ran out, or pairing was closed there. */
  | 'expired'
  /** The other computer stopped pairing after too many wrong codes, until a new code is shown. */
  | 'locked'

export type AddComputerResult =
  | { ok: true; computer: RemoteComputer }
  | {
      ok: false
      error: AddComputerError
      /**
       * Whether macOS may have kept Hoot from the local network, which looks
       * like a computer that cannot be reached.
       */
      localNetwork?: boolean
    }

/** An address to connect to: a host name or IP address, and a port. */
export interface RemoteAddress {
  host: string
  port: number
}

const PORT = /^\d{1,5}$/

function parsePort(text: string): number | null {
  if (!PORT.test(text)) return null
  const value = Number(text)
  return value >= 1 && value <= 65_535 ? value : null
}

/**
 * Reads an address as the user types it: a host name or IPv4 address, with
 * `:port` or without; an IPv6 address, in brackets with `:port` or without,
 * or bare. Without a port, it is `usualPort`, by default Hoot's.
 */
export function parseAddress(text: string, usualPort = DEFAULT_REMOTE_PORT): RemoteAddress | null {
  const trimmed = text.trim()
  if (trimmed === '' || /\s/.test(trimmed)) return null
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']')
    if (end === -1) return null
    const host = trimmed.slice(1, end)
    if (!host.includes(':')) return null
    const rest = trimmed.slice(end + 1)
    if (rest === '') return { host, port: usualPort }
    if (!rest.startsWith(':')) return null
    const value = parsePort(rest.slice(1))
    return value === null ? null : { host, port: value }
  }
  const colons = trimmed.split(':').length - 1
  // A bare IPv6 address, which can have no port.
  if (colons > 1) return { host: trimmed, port: usualPort }
  if (colons === 1) {
    const [host, portText] = trimmed.split(':') as [string, string]
    const value = parsePort(portText)
    return host === '' || value === null ? null : { host, port: value }
  }
  return { host: trimmed, port: usualPort }
}

/** An address as Hoot shows it: without the port when it is `usualPort`, by default Hoot's. */
export function formatAddress(
  { host, port }: RemoteAddress,
  usualPort = DEFAULT_REMOTE_PORT,
): string {
  const shown = host.includes(':') ? `[${host}]` : host
  return port === usualPort ? shown : `${shown}:${port}`
}

/** Reads the address of a relay as `parseAddress` does; without a port, it is a relay's usual one. */
export function parseRelayAddress(text: string): RemoteAddress | null {
  const address = parseAddress(text, DEFAULT_RELAY_PORT)
  return address !== null && isBareHost(address.host) ? address : null
}

/** The address of a relay as Hoot shows it: without the port when it is a relay's usual one. */
export function formatRelayAddress(address: RemoteAddress): string {
  return formatAddress(address, DEFAULT_RELAY_PORT)
}

/**
 * Whether a link's host, as a URL has it, names the computer the link was
 * printed on: `localhost`, `127.0.0.1`, `[::1]`, or the address that a
 * server listening on all of its addresses prints, `0.0.0.0` or `[::]`.
 */
export function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '0.0.0.0' ||
    hostname === '[::1]' ||
    hostname === '[::]' ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
  )
}

/**
 * Where a link in a session on another computer, added at `address`, leads:
 * one to that computer itself, as `http://localhost:5173` that a program
 * there prints for a server it started, goes to the computer at its
 * address, at the same port and path; any other link as it is.
 */
export function remoteLinkTarget(link: string, address: string): string {
  const computer = parseAddress(address)
  if (computer === null) return link
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return link
  }
  if (!isLoopbackHost(url.hostname)) return link
  // An address a URL cannot hold, as an IPv6 address with a zone, leaves the link as it is.
  url.hostname = computer.host.includes(':') ? `[${computer.host}]` : computer.host
  return url.href
}

/** Whether `text` is a pairing code as it is typed: its six digits. */
export function isPairingCode(text: string): boolean {
  return new RegExp(`^\\d{${PAIRING_CODE_LENGTH}}$`).test(text)
}

/**
 * What a device pairs with a computer by when it is given the link shown
 * beside the pairing code: every address the computer has, so that the
 * device finds it on whichever network the two share, the code, and the
 * fingerprint of the computer's certificate, so that the device pairs with
 * no other computer that answers at one of the addresses.
 */
export interface PairingTarget {
  /** The computer's addresses, without the port. */
  hosts: string[]
  port: number
  code: string
  /** The SHA-256 fingerprint of the computer's certificate, in hex. */
  fingerprint: string
  /**
   * The relay the computer is reached through from other networks, if it
   * has one, and the secret that pairs there in the place of the code: a
   * relay is reached from anywhere, where six digits could be guessed.
   */
  relay?: RemoteAddress & { secret: string }
}

/** The most addresses a pairing link holds: more would make its QR code hard to read. */
export const MAX_PAIRING_LINK_HOSTS = 8

const PAIRING_LINK_START = 'hoot://pair?'

const BARE_HOST = /^[\w.%:-]{1,253}$/

/**
 * Whether `text` is a host as a pairing link holds it, and a computer tells
 * a phone it has: a name, or an IPv4 or IPv6 address, without a port.
 */
export function isBareHost(text: string): boolean {
  return BARE_HOST.test(text)
}

const FINGERPRINT = /^[0-9a-f]{64}$/

const SECRET = /^[\w-]{16,64}$/

/**
 * The link that pairs with a computer, copied or held by its QR code:
 * `hoot://pair?h=192.168.1.20&h=100.101.102.103&c=482913&f=…`, with an `h`
 * for each address, and a `p` for the port when it is not the usual one;
 * with a relay, `r` is its address and `s` the secret that pairs there.
 * The phone app opens `hoot:` links, so that the phone's own camera takes
 * one to it too.
 */
export function pairingLink({ hosts, port, code, fingerprint, relay }: PairingTarget): string {
  const query = hosts
    .slice(0, MAX_PAIRING_LINK_HOSTS)
    .map((host) => `h=${encodeURIComponent(host)}`)
  if (port !== DEFAULT_REMOTE_PORT) query.push(`p=${port}`)
  query.push(`c=${code}`, `f=${fingerprint}`)
  if (relay !== undefined) {
    query.push(`r=${encodeURIComponent(formatRelayAddress(relay))}`, `s=${relay.secret}`)
  }
  return PAIRING_LINK_START + query.join('&')
}

/**
 * What a pairing link holds, from the values of its query, as a router
 * gives them too: `null` unless it holds all of it. Values it does not
 * know are passed over, for a later Hoot may add some.
 */
export function pairingTarget(query: ReadonlyMap<string, readonly string[]>): PairingTarget | null {
  const only = (key: string) => {
    const values = query.get(key) ?? []
    return values.length === 1 ? values[0]! : null
  }
  const hosts = [...new Set(query.get('h') ?? [])]
  if (hosts.length === 0 || hosts.length > MAX_PAIRING_LINK_HOSTS || !hosts.every(isBareHost)) {
    return null
  }
  const portText = query.has('p') ? only('p') : String(DEFAULT_REMOTE_PORT)
  const port = portText === null ? null : parsePort(portText)
  const code = only('c')
  const fingerprint = only('f')
  if (port === null || code === null || !isPairingCode(code)) return null
  if (fingerprint === null || !FINGERPRINT.test(fingerprint)) return null
  // Without its relay when it cannot be read, as a later Hoot may write it: the addresses do.
  const relay = parseRelayAddress(only('r') ?? '')
  const secret = only('s')
  const relayed = relay !== null && secret !== null && SECRET.test(secret)
  return {
    hosts,
    port,
    code,
    fingerprint,
    ...(relayed && { relay: { ...relay, secret } }),
  }
}

/** The first address of a pairing link, as the user knows the computer by it. */
export function pairingAddress({ hosts, port }: PairingTarget): string {
  return formatAddress({ host: hosts[0]!, port })
}

/** Reads a pairing link: `null` for any other text, as other QR codes hold. */
export function readPairingLink(text: string): PairingTarget | null {
  if (!text.startsWith(PAIRING_LINK_START)) return null
  const query = new Map<string, string[]>()
  for (const part of text.slice(PAIRING_LINK_START.length).split('&')) {
    const equals = part.indexOf('=')
    if (equals === -1) return null
    let key: string
    let value: string
    try {
      key = decodeURIComponent(part.slice(0, equals))
      value = decodeURIComponent(part.slice(equals + 1))
    } catch {
      return null
    }
    const values = query.get(key)
    if (values === undefined) query.set(key, [value])
    else values.push(value)
  }
  return pairingTarget(query)
}
