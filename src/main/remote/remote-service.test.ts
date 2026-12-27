import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import tls from 'node:tls'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startRelay, type Relay } from '../../../relay/relay'
import {
  computerName,
  RELAY_PING_INTERVAL_MS,
  RELAY_PROTOCOL,
  type RelayMessage,
  relayServerName,
} from '../../shared/relay'
import {
  PAIRING_CODE_LIFETIME_MS,
  readPairingLink,
  REMOTE_PROTOCOL_VERSION,
  type PairingTarget,
  type RemoteProject,
  type RemoteState,
} from '../../shared/remote'
import type { WindowsPty } from '../../shared/windows-pty'
import { freePort, removeTestFolder } from '../test-support'
import { certificateDer, fingerprintOf, makeCertificate } from './certificate'
import { cpaceStart } from './cpace'
import { readLines } from './lines'
import {
  channelBinding,
  MAX_NAME_LENGTH,
  pairAsClient,
  PAIRING_PROTOCOL,
  type ClientPairing,
} from './pairing'
import { MAX_CONNECTIONS, MAX_CONNECTIONS_PER_ADDRESS, MAX_PAIRING_GUESSES } from './remote-host'
import { SESSION_PROTOCOL } from './remote-protocol'
import { RemoteService } from './remote-service'

let folder: string
/** Free ports for the Hoots that share in a test, which are two at most. */
let ports: number[]
const services: RemoteService[] = []
/** What else to end after a test. */
const cleanups: (() => unknown)[] = []

beforeEach(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-remote-'))
  ports = [await freePort(), await freePort()]
})

afterEach(async () => {
  vi.useRealTimers()
  await Promise.all(services.splice(0).map((running) => running.stop()))
  for (const cleanup of cleanups.splice(0)) await cleanup()
  await removeTestFolder(folder)
})

/**
 * A Hoot of its own, kept in the folder `directory` and named after it,
 * listening on a free port when sharing.
 */
function service(
  directory: string,
  {
    projects = () => [],
    allowSource,
    name = directory,
    isLocal,
    addresses,
    platform,
    windowsPty,
  }: {
    projects?: () => RemoteProject[]
    allowSource?: () => boolean
    name?: string
    isLocal?: (id: string) => boolean
    addresses?: () => string[]
    platform?: string
    windowsPty?: WindowsPty | null
  } = {},
): RemoteService {
  const created = new RemoteService({
    directory: path.join(folder, directory),
    listProjects: projects,
    name,
    isLocal,
    host: {
      ports: () => ports,
      ...(allowSource && { allowSource }),
      ...(addresses && { addresses }),
      ...(platform !== undefined && { platform }),
      ...(windowsPty !== undefined && { windowsPty }),
    },
  })
  services.push(created)
  return created
}

/** Resolves once the state of `service` passes `check`. */
function until(
  remote: RemoteService,
  check: (state: RemoteState) => boolean,
  timeoutMs = 5_000,
): Promise<RemoteState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      remote.off('changed', onChanged)
      reject(new Error(`Timed out: ${JSON.stringify(remote.getState())}`))
    }, timeoutMs)
    const onChanged = () => {
      const state = remote.getState()
      if (!check(state)) return
      clearTimeout(timer)
      remote.off('changed', onChanged)
      resolve(state)
    }
    remote.on('changed', onChanged)
    onChanged()
  })
}

/** Turns sharing on, starts pairing, and gives the address and the code. */
async function share(host: RemoteService): Promise<{ address: string; code: string }> {
  await host.start()
  await host.setSharing(true)
  host.startPairing()
  const { sharing } = host.getState()
  if (sharing.status !== 'listening') throw new Error(`Not listening: ${sharing.error}`)
  if (sharing.pairing === null || sharing.pairing === 'locked') throw new Error('No code shown.')
  const settings = JSON.parse(
    fs.readFileSync(path.join(folder, 'host', 'settings.json'), 'utf8'),
  ) as { remotePort: number }
  return { address: `127.0.0.1:${settings.remotePort}`, code: sharing.pairing.code }
}

/** An address where nothing is, which no name server is asked for, as it is no name. */
const NOWHERE = 'a..b'

/** The pairing link a Hoot shows now. */
function shownLink(host: RemoteService): string {
  const { pairing } = host.getState().sharing
  if (pairing === null || pairing === 'locked' || pairing.link === null) {
    throw new Error('No link shown.')
  }
  return pairing.link
}

/** The certificate and key a Hoot kept in the folder `directory`. */
function identityOf(directory: string): { key: string; cert: string } {
  const file = path.join(folder, directory, 'remote-identity.json')
  return JSON.parse(fs.readFileSync(file, 'utf8')) as { key: string; cert: string }
}

/**
 * A TLS connection of `protocol` to the host at `address`, from a computer
 * that never paired, or from one with `identity`, which keeps its end open
 * until the host closes its own. At a relay's address, `servername` asks
 * for the host.
 */
async function stranger(
  address: string,
  protocol: string,
  identity: { key: string; cert: string } = makeCertificate(),
  servername?: string,
): Promise<tls.TLSSocket> {
  const [host, port] = address.split(':') as [string, string]
  const { key, cert } = identity
  const options: tls.ConnectionOptions & { allowHalfOpen: boolean } = {
    host,
    port: Number(port),
    servername,
    key,
    cert,
    ALPNProtocols: [protocol],
    rejectUnauthorized: false,
    // Which Node takes, though its types leave it out.
    allowHalfOpen: true,
  }
  const socket = tls.connect(options)
  socket.on('error', () => {})
  await new Promise((resolve) => socket.once('secureConnect', resolve))
  return socket
}

/**
 * Something at the address `address` that answers as a Hoot with `identity`
 * would, on connections of `protocol`: with `answer` to each line it gets,
 * after which it ends the connection.
 */
async function fakeHost(
  address: string,
  identity: { key: string; cert: string },
  protocol: string,
  answer: () => unknown,
): Promise<tls.Server> {
  const [host, port] = address.split(':') as [string, string]
  const server = tls.createServer(
    {
      ...identity,
      minVersion: 'TLSv1.3',
      ALPNProtocols: [protocol],
      requestCert: true,
      rejectUnauthorized: false,
    },
    (socket) => {
      socket.on('error', () => {})
      readLines(socket, 4_096, () => socket.end(`${JSON.stringify(answer())}\n`))
    },
  )
  await new Promise<void>((resolve) => server.listen(Number(port), host, resolve))
  return server
}

/** Resolves once the host has closed the connection, which this end writes to meanwhile. */
function closedByHost(socket: tls.TLSSocket): Promise<void> {
  return new Promise((resolve) => {
    const writer = setInterval(() => socket.write('\n'), 50)
    socket.once('close', () => {
      clearInterval(writer)
      resolve()
    })
  })
}

/** A code that is not `code`. */
const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0')

const PROJECTS: RemoteProject[] = [
  {
    id: 1,
    root: '/Users/someone/api-server',
    name: 'api-server',
    icon: { kind: 'emoji', emoji: '🚀' },
  },
  { id: 2, root: '/Users/someone/ml-pipeline', name: 'ml-pipeline', icon: null },
]

describe('RemoteService', () => {
  it('pairs with the code the host shows, and lists the host’s projects', async () => {
    let projects = PROJECTS
    const host = service('host', { projects: () => projects })
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    const pairedName = new Promise((resolve) => host.once('paired', resolve))

    const result = await client.addComputer(address, code)
    expect(result).toMatchObject({ ok: true, computer: { name: 'host', address } })
    expect(await pairedName).toBe('client')
    // The code paired one computer: no more pairing until asked again.
    expect(host.getState().sharing.pairing).toBeNull()

    const connected = await until(
      client,
      ({ computers }) =>
        computers[0]?.connection === 'connected' && computers[0].projects.length > 0,
    )
    expect(connected.computers).toEqual([
      expect.objectContaining({ name: 'host', connection: 'connected', projects: PROJECTS }),
    ])
    expect((await until(host, ({ paired }) => paired[0]?.connected === true)).paired).toEqual([
      expect.objectContaining({ name: 'client', connected: true }),
    ])

    // The host lists its projects again when they change, also in their order alone.
    projects = PROJECTS.toReversed()
    host.projectsChanged()
    const reordered = await until(
      client,
      ({ computers }) => computers[0]?.projects[0]?.id === projects[0]!.id,
    )
    expect(reordered.computers[0]!.projects).toEqual(projects)
    projects = PROJECTS.slice(1)
    host.projectsChanged()
    await until(client, ({ computers }) => computers[0]?.projects.length === 1)

    // And the client keeps the computer, with its projects, for the next start.
    await client.stop()
    const again = service('client')
    expect(again.getState().computers).toEqual([
      expect.objectContaining({ name: 'host', address, projects: PROJECTS.slice(1) }),
    ])
  })

  it('pairs computers whose names are cut where a space falls', async () => {
    const host = service('host', { name: `${'h'.repeat(MAX_NAME_LENGTH - 1)} h` })
    const client = service('client', { name: `${'c'.repeat(MAX_NAME_LENGTH - 1)} c` })
    await client.start()
    const { address, code } = await share(host)
    const pairedName = new Promise((resolve) => host.once('paired', resolve))

    expect(await client.addComputer(address, code)).toMatchObject({
      ok: true,
      computer: { name: 'h'.repeat(MAX_NAME_LENGTH - 1) },
    })
    expect(await pairedName).toBe('c'.repeat(MAX_NAME_LENGTH - 1))
  })

  it('refuses a wrong code, and stops pairing after a few', async () => {
    const host = service('host')
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)

    for (let guess = 0; guess < MAX_PAIRING_GUESSES; guess++) {
      expect(await client.addComputer(address, wrong(code))).toEqual({
        ok: false,
        error: 'wrong-code',
      })
    }
    // The client learns that the code was wrong before the host learns that the client gave up.
    await until(host, ({ sharing }) => sharing.pairing === 'locked')
    // Not even the right code pairs now.
    expect(await client.addComputer(address, code)).toEqual({ ok: false, error: 'locked' })
    expect(host.getState().paired).toEqual([])
    expect(client.getState().computers).toEqual([])

    // Until pairing starts again, with a new code.
    host.startPairing()
    const { pairing } = host.getState().sharing
    if (pairing === null || pairing === 'locked') throw new Error('No code shown.')
    expect(await client.addComputer(address, pairing.code)).toMatchObject({ ok: true })
  })

  it('pairs again after a wrong code', async () => {
    const host = service('host')
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    expect(await client.addComputer(address, wrong(code))).toMatchObject({ error: 'wrong-code' })
    expect(await client.addComputer(address, code)).toMatchObject({ ok: true })
  })

  it('says why a computer could not be added', async () => {
    const client = service('client')
    await client.start()
    expect(await client.addComputer('not an address', '123456')).toEqual({
      ok: false,
      error: 'invalid-address',
    })

    // Nothing listens on the port.
    const closed = net.createServer()
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))
    const { port } = closed.address() as net.AddressInfo
    await new Promise<void>((resolve) => closed.close(() => resolve()))
    expect(await client.addComputer(`127.0.0.1:${port}`, '123456')).toEqual({
      ok: false,
      error: 'not-sharing',
    })

    // Something listens that is not Hoot.
    const other = net.createServer((socket) => socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'))
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
    const otherPort = (other.address() as net.AddressInfo).port
    expect(await client.addComputer(`127.0.0.1:${otherPort}`, '123456')).toEqual({
      ok: false,
      error: 'not-hoot',
    })
    other.close()

    // The host shows no code.
    const host = service('host')
    const { address } = await share(host)
    host.stopPairing()
    expect(await client.addComputer(address, '123456')).toEqual({ ok: false, error: 'expired' })

    // The address is this computer's own.
    await client.setSharing(true)
    const settings = JSON.parse(
      fs.readFileSync(path.join(folder, 'client', 'settings.json'), 'utf8'),
    ) as { remotePort: number }
    expect(await client.addComputer(`127.0.0.1:${settings.remotePort}`, '123456')).toEqual({
      ok: false,
      error: 'self',
    })
  })

  it('pairs by the link the host gives, at whichever address in it answers', async () => {
    const host = service('host', { addresses: () => [NOWHERE, '::1', '127.0.0.1'] })
    const client = service('client')
    await client.start()
    await share(host)

    // Another computer answers at the addresses: it is not paired with.
    const link = shownLink(host)
    const others = link.replace(/f=[0-9a-f]{64}/, `f=${'ab'.repeat(32)}`)
    expect(await client.addComputerByLink(others)).toEqual({ ok: false, error: 'unreachable' })

    // Nor with one of an older code: each try takes one guess, however many addresses answered.
    const older = link.replace(/c=(\d{6})/, (_, code: string) => `c=${wrong(code)}`)
    for (let guess = 1; guess < MAX_PAIRING_GUESSES; guess++) {
      expect(await client.addComputerByLink(older)).toEqual({ ok: false, error: 'expired' })
    }
    // As it is copied from a message, say.
    expect(await client.addComputerByLink(` ${link}\n`)).toMatchObject({
      ok: true,
      computer: { name: 'host' },
    })
    const { computers } = await until(
      client,
      (state) => state.computers[0]?.connection === 'connected',
    )
    expect(host.getState().paired).toEqual([expect.objectContaining({ name: 'client' })])

    // And again, once the host forgot it.
    host.removePaired(host.getState().paired[0]!.id)
    await until(client, (state) => state.computers[0]?.connection === 'unpaired')
    host.startPairing()
    expect(await client.addComputerByLink(shownLink(host), computers[0]!.id)).toMatchObject({
      ok: true,
      computer: { id: computers[0]!.id, slot: 1 },
    })
  })

  it('shows a new code as the last runs out, but none after one whose link was copied', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const host = service('host', { addresses: () => ['127.0.0.1'] })
    const client = service('client')
    await client.start()
    await share(host)
    const first = shownLink(host)
    vi.advanceTimersByTime(PAIRING_CODE_LIFETIME_MS)
    const second = shownLink(host)
    expect(second).not.toBe(first)

    // It still pairs once no more codes show, if it was copied.
    host.stopPairing(true)
    expect(shownLink(host)).toBe(second)
    expect(await client.addComputerByLink(second)).toMatchObject({ ok: true })
    expect(host.getState().sharing.pairing).toBeNull()

    host.startPairing()
    host.stopPairing(true)
    vi.advanceTimersByTime(PAIRING_CODE_LIFETIME_MS)
    expect(host.getState().sharing.pairing).toBeNull()
    // Else it ends at once.
    host.startPairing()
    host.stopPairing()
    expect(host.getState().sharing.pairing).toBeNull()
  })

  it('says why a link did not pair', async () => {
    const host = service('host', { addresses: () => [NOWHERE, '127.0.0.1'] })
    const client = service('client')
    await client.start()
    await share(host)
    const link = shownLink(host)

    expect(await host.addComputerByLink(link)).toEqual({ ok: false, error: 'self' })
    expect(await client.addComputerByLink('https://example.com')).toEqual({
      ok: false,
      error: 'invalid-link',
    })
    host.stopPairing()
    expect(await client.addComputerByLink(link)).toEqual({ ok: false, error: 'expired' })
    await host.setSharing(false)
    // Of its two addresses, the one where nothing is says less.
    expect(await client.addComputerByLink(link)).toEqual({ ok: false, error: 'not-sharing' })
  })

  it('takes no connection from outside the local network', async () => {
    const host = service('host', { allowSource: () => false })
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    expect(await client.addComputer(address, code)).toMatchObject({ ok: false })
    expect(host.getState().paired).toEqual([])
  })

  it('shows a computer that the host forgot as unpaired, and pairs it again', async () => {
    const host = service('host', { projects: () => PROJECTS })
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    await client.addComputer(address, code)
    const { computers } = await until(
      client,
      (state) => state.computers[0]?.connection === 'connected',
    )
    const id = computers[0]!.id
    expect(computers[0]?.slot).toBe(1)

    host.removePaired(host.getState().paired[0]!.id)
    expect(host.getState().paired).toEqual([])
    await until(client, (state) => state.computers[0]?.connection === 'unpaired')

    host.startPairing()
    const { pairing } = host.getState().sharing
    if (pairing === null || pairing === 'locked') throw new Error('No code shown.')
    expect(await client.addComputer(address, pairing.code, id)).toMatchObject({ ok: true })
    await until(client, (state) => state.computers[0]?.connection === 'connected')
    // With the slot it had: the window knows its issues by the same ids.
    expect(client.getState().computers).toEqual([expect.objectContaining({ id, slot: 1 })])
  })

  it('gives a computer whose Hoot was set up again another slot', async () => {
    const host = service('host', { projects: () => PROJECTS })
    const client = service('client')
    await client.start()
    const first = await share(host)
    await client.addComputer(first.address, first.code)
    const id = client.getState().computers[0]!.id
    await host.stop()
    fs.rmSync(path.join(folder, 'host', 'remote-identity.json'))

    // With another certificate, in its place: the ids of its issues may be another's now.
    const again = service('host', { projects: () => PROJECTS })
    const { address, code } = await share(again)
    expect(await client.addComputer(address, code, id)).toMatchObject({ ok: true })
    const { computers } = client.getState()
    expect(computers).toEqual([expect.objectContaining({ slot: 2 })])
    expect(computers[0]?.id).not.toBe(id)
  })

  it('shows a host that stopped sharing as offline, and connects again once it shares', async () => {
    const host = service('host', { projects: () => PROJECTS })
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    await client.addComputer(address, code)
    await until(client, (state) => state.computers[0]?.projects.length === PROJECTS.length)

    await host.setSharing(false)
    await until(client, (state) => state.computers[0]?.connection === 'offline')
    // The projects stay, as last listed.
    expect(client.getState().computers[0]?.projects).toEqual(PROJECTS)

    await host.setSharing(true)
    client.reconnectComputer(client.getState().computers[0]!.id)
    await until(client, (state) => state.computers[0]?.connection === 'connected')
  })

  it('forgets a computer that is removed', async () => {
    const host = service('host')
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    await client.addComputer(address, code)
    await until(host, ({ paired }) => paired[0]?.connected === true)

    client.removeComputer(client.getState().computers[0]!.id)
    expect(client.getState().computers).toEqual([])
    await until(host, ({ paired }) => paired[0]?.connected === false)
  })

  it('ends a connection that sends a long line before it says hello', async () => {
    const host = service('host')
    const { address } = await share(host)
    const socket = await stranger(address, SESSION_PROTOCOL)
    const ended = new Promise((resolve) => socket.once('end', resolve))
    socket.write('x'.repeat(5_000))
    await ended
    // The host ended it, before a newline could end the line.
    expect(socket.readableEnded).toBe(true)
    socket.destroy()
  })

  it('refuses a computer that did not pair, once, and ends its connection', async () => {
    const host = service('host')
    const { address } = await share(host)
    const socket = await stranger(address, SESSION_PROTOCOL)
    const lines: unknown[] = []
    readLines(socket, 4_096, (message) => lines.push(message))
    const hello = { type: 'hello', protocol: REMOTE_PROTOCOL_VERSION, name: 'Stranger' }
    socket.write(`${JSON.stringify(hello)}\n`.repeat(20))
    await closedByHost(socket)
    expect(lines).toEqual([
      { type: 'refused', reason: 'unpaired', protocol: REMOTE_PROTOCOL_VERSION },
    ])
  })

  it('refuses a paired computer of another protocol version, whatever else its hello says', async () => {
    const host = service('host')
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    await client.addComputer(address, code)
    await client.stop()

    const socket = await stranger(address, SESSION_PROTOCOL, identityOf('client'))
    const lines: unknown[] = []
    readLines(socket, 4_096, (message) => lines.push(message))
    socket.write(`${JSON.stringify({ type: 'hello', protocol: REMOTE_PROTOCOL_VERSION + 1 })}\n`)
    await closedByHost(socket)
    expect(lines).toEqual([
      { type: 'refused', reason: 'incompatible', protocol: REMOTE_PROTOCOL_VERSION },
    ])
  })

  it('tells which Hoot to update when the other speaks another protocol version', async () => {
    const host = service('host', { projects: () => PROJECTS })
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    await client.addComputer(address, code)
    await until(client, ({ computers }) => computers[0]?.connection === 'connected')
    const id = client.getState().computers[0]!.id
    await host.setSharing(false)
    await until(client, ({ computers }) => computers[0]?.connection === 'offline')

    // In the host's place, a Hoot of another version.
    let answer: unknown = {
      type: 'refused',
      reason: 'incompatible',
      protocol: REMOTE_PROTOCOL_VERSION + 1,
    }
    const other = await fakeHost(address, identityOf('host'), SESSION_PROTOCOL, () => answer)
    client.reconnectComputer(id)
    await until(client, ({ computers }) => computers[0]?.connection === 'update-here')

    answer = { type: 'refused', reason: 'incompatible', protocol: REMOTE_PROTOCOL_VERSION - 1 }
    client.reconnectComputer(id)
    await until(client, ({ computers }) => computers[0]?.connection === 'update-there')

    // One that welcomes it, but speaks another version, whatever else its welcome says.
    answer = { type: 'welcome', protocol: REMOTE_PROTOCOL_VERSION + 1 }
    client.reconnectComputer(id)
    await until(client, ({ computers }) => computers[0]?.connection === 'update-here')
    // With the projects as last listed.
    expect(client.getState().computers[0]?.projects).toEqual(PROJECTS)

    // Once the host speaks this one's version again.
    await new Promise((resolve) => other.close(resolve))
    await host.setSharing(true)
    client.reconnectComputer(id)
    await until(client, ({ computers }) => computers[0]?.connection === 'connected')
  })

  it('says which Hoot to update when the two cannot pair for their versions', async () => {
    const client = service('client')
    await client.start()
    const free = net.createServer()
    await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve))
    const address = `127.0.0.1:${(free.address() as net.AddressInfo).port}`
    await new Promise<void>((resolve) => free.close(() => resolve()))

    let theirs = REMOTE_PROTOCOL_VERSION + 1
    const other = await fakeHost(address, makeCertificate(), PAIRING_PROTOCOL, () => ({
      type: 'pair-failed',
      reason: 'incompatible',
      protocol: theirs,
    }))
    expect(await client.addComputer(address, '123456')).toEqual({ ok: false, error: 'update-here' })
    theirs = REMOTE_PROTOCOL_VERSION - 1
    expect(await client.addComputer(address, '123456')).toEqual({
      ok: false,
      error: 'update-there',
    })
    await new Promise((resolve) => other.close(resolve))
  })

  it('tells a computer of another protocol version so before pairing, without taking a guess', async () => {
    const host = service('host')
    const { address, code } = await share(host)
    const socket = await stranger(address, PAIRING_PROTOCOL)
    const lines: unknown[] = []
    readLines(socket, 4_096, (message) => lines.push(message))
    socket.write(`${JSON.stringify({ type: 'pair', protocol: REMOTE_PROTOCOL_VERSION + 1 })}\n`)
    await closedByHost(socket)
    expect(lines).toEqual([
      { type: 'pair-failed', reason: 'incompatible', protocol: REMOTE_PROTOCOL_VERSION },
    ])
    expect(host.getState().sharing.pairing).toMatchObject({ code })

    // The code pairs a computer of the same version still.
    const client = service('client')
    await client.start()
    expect(await client.addComputer(address, code)).toMatchObject({ ok: true })
  })

  it('tells its computers its system, and the pseudo terminal their sessions run in there', async () => {
    const windowsPty: WindowsPty = { backend: 'conpty', buildNumber: 26_200 }
    const host = service('host', { platform: 'win32', windowsPty })
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    expect(await client.addComputer(address, code)).toMatchObject({
      computer: { platform: null, windowsPty: null },
    })
    const { computers } = await until(
      client,
      (state) => state.computers[0]?.connection === 'connected',
    )
    expect(computers[0]).toMatchObject({ platform: 'win32', windowsPty })
  })

  it('shows a link to scan with the code: its addresses, port, code and certificate', async () => {
    const host = service('host', { addresses: () => ['192.168.1.20', '100.101.102.103'] })
    const { address, code } = await share(host)
    const { sharing } = host.getState()
    if (sharing.pairing === null || sharing.pairing === 'locked') throw new Error('No code shown.')
    expect(sharing.addresses).toEqual(
      ['192.168.1.20', '100.101.102.103'].map((shown) => `${shown}:${address.split(':')[1]}`),
    )
    expect(readPairingLink(sharing.pairing.link ?? '')).toEqual({
      hosts: ['192.168.1.20', '100.101.102.103'],
      port: Number(address.split(':')[1]),
      code,
      fingerprint: fingerprintOf(certificateDer(identityOf('host').cert)),
    })
  })

  it('shows no link to scan while it has no address', async () => {
    const host = service('host', { addresses: () => [] })
    await share(host)
    expect(host.getState().sharing.pairing).toMatchObject({ link: null })
  })

  it('tells its computers the addresses it has', async () => {
    const host = service('host', { addresses: () => ['192.168.1.20', '100.101.102.103'] })
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    await client.addComputer(address, code)
    await client.stop()

    const socket = await stranger(address, SESSION_PROTOCOL, identityOf('client'))
    const welcome = new Promise((resolve) => readLines(socket, 4_096, resolve))
    const hello = { type: 'hello', protocol: REMOTE_PROTOCOL_VERSION, name: 'client' }
    socket.write(`${JSON.stringify(hello)}\n`)
    expect(await welcome).toMatchObject({
      type: 'welcome',
      addresses: ['192.168.1.20', '100.101.102.103'],
      relay: null,
    })
    socket.destroy()
  })

  it('ends a pairing connection once pairing is over, whatever the other end does', async () => {
    const host = service('host')
    const { address } = await share(host)
    host.stopPairing()
    const socket = await stranger(address, PAIRING_PROTOCOL)
    const lines: unknown[] = []
    readLines(socket, 4_096, (message) => lines.push(message))
    const share32 = Buffer.alloc(32, 1).toString('base64')
    socket.write(
      `${JSON.stringify({ type: 'pair', protocol: REMOTE_PROTOCOL_VERSION, name: 'Stranger', share: share32 })}\n`,
    )
    await closedByHost(socket)
    expect(lines).toEqual([
      { type: 'pair-failed', reason: 'expired', protocol: REMOTE_PROTOCOL_VERSION },
    ])
  })

  it('takes so many connections from one address at once', async () => {
    const host = service('host')
    const { address } = await share(host)
    const [hostName, port] = address.split(':') as [string, string]
    const connect = () =>
      new Promise<net.Socket>((resolve) => {
        const socket = net.connect(Number(port), hostName, () => resolve(socket))
        socket.on('error', () => {})
      })
    const open: net.Socket[] = []
    for (let index = 0; index < MAX_CONNECTIONS_PER_ADDRESS; index++) open.push(await connect())
    const extra = await connect()
    await new Promise((resolve) => extra.once('close', resolve))
    expect(open.filter((socket) => socket.destroyed)).toEqual([])
    for (const socket of open) socket.destroy()
  })

  it('keeps one connection when asked to connect again while connected', async () => {
    const host = service('host')
    const client = service('client')
    await client.start()
    const { address, code } = await share(host)
    await client.addComputer(address, code)
    await until(client, ({ computers }) => computers[0]?.connection === 'connected')
    await until(host, ({ paired }) => paired[0]?.connected === true)
    const id = client.getState().computers[0]!.id

    client.reconnectComputer(id)
    expect(client.getState().computers[0]?.connection).toBe('connected')
    // Removed, the computer leaves no connection behind.
    client.removeComputer(id)
    await until(host, ({ paired }) => paired[0]?.connected === false)
  })

  it('keeps its certificate, readable only by the user', async () => {
    if (process.platform === 'win32') return
    const host = service('host')
    await share(host)
    const file = path.join(folder, 'host', 'remote-identity.json')
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
  })
})

/** What the QR code of a host that shows a code holds. */
function linkOf(host: RemoteService): PairingTarget {
  return readPairingLink(shownLink(host))!
}

const atRelay = (connection: string) => (state: RemoteState) =>
  state.sharing.relay?.connection === connection

/** The server name that asks a relay for the computer kept in the folder `directory`. */
const serverNameOf = (directory: string) =>
  relayServerName(
    computerName(fingerprintOf(certificateDer(identityOf(directory).cert))),
    '127.0.0.1',
  )

/** Says something to a computer as a relay does. */
const say = (socket: tls.TLSSocket, message: RelayMessage | Record<string, unknown>) =>
  socket.write(`${JSON.stringify(message)}\n`)

/** Longer than a computer waits to try a relay again at first, and shorter than it tries for. */
const A_WHILE = 5_000

/** How many connections there are a moment after there were `count`. */
async function settled(connections: net.Socket[], count: number): Promise<number> {
  await expect.poll(() => connections.length).toBe(count)
  await sleep(100)
  return connections.length
}

/** A relay on this computer, on a free port or on `port`, and its address. */
async function openRelay(port?: number): Promise<Relay & { address: string }> {
  const relay = await startRelay({ port: port ?? (await freePort()) })
  cleanups.push(() => relay.close())
  return { ...relay, address: `127.0.0.1:${relay.port}` }
}

/**
 * Something at an address that a computer takes for a relay. It says
 * nothing by itself on `registering`, the connection the computer
 * registers on, and leaves the later ones as they come until it is told to
 * `take` one.
 */
async function fakeRelay() {
  const greeter = tls.createServer({
    ...makeCertificate(),
    minVersion: 'TLSv1.3',
    ALPNProtocols: [RELAY_PROTOCOL],
    requestCert: true,
    rejectUnauthorized: false,
  })
  const take = (connection: net.Socket) =>
    new Promise<tls.TLSSocket>((resolve) => {
      greeter.once('secureConnection', (socket) => {
        socket.on('error', () => {})
        socket.resume()
        resolve(socket)
      })
      greeter.emit('connection', connection)
    })
  const connections: net.Socket[] = []
  const registering = Promise.withResolvers<tls.TLSSocket>()
  const server = net.createServer((connection) => {
    connection.on('error', () => {})
    if (connections.push(connection) === 1) registering.resolve(take(connection))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanups.push(() => {
    server.close()
    for (const connection of connections) connection.destroy()
  })
  const { port } = server.address() as net.AddressInfo
  return {
    address: `127.0.0.1:${port}`,
    connections,
    registering: registering.promise,
    take,
  }
}

/** A host that shows a code, once it is at the relay at `relay`, and what its QR code holds. */
async function shareThrough(relay: string) {
  const host = service('host', { addresses: () => ['192.168.1.20'] })
  const shared = await share(host)
  expect(host.setRelay(relay)).toBe(true)
  await until(host, atRelay('connected'))
  return { host, ...shared, link: linkOf(host) }
}

/** Whether a device that asks the relay at `relay` for the host, with TLS up to `maxVersion`, gets it. */
function reachable(relay: string, maxVersion?: tls.SecureVersion): Promise<boolean> {
  const [host, port] = relay.split(':') as [string, string]
  const socket = tls.connect({
    host,
    port: Number(port),
    servername: serverNameOf('host'),
    ...makeCertificate(),
    maxVersion,
    ALPNProtocols: [SESSION_PROTOCOL],
    rejectUnauthorized: false,
  })
  socket.on('error', () => {})
  return new Promise((resolve) => {
    socket.once('secureConnect', () => {
      resolve(true)
      socket.destroy()
    })
    socket.once('close', () => resolve(false))
  })
}

/** Pairs a device with the host by `code`, through the relay at `relay`. */
async function pairThrough(
  relay: string,
  code: string,
  device = makeCertificate(),
): Promise<ClientPairing> {
  const socket = await stranger(relay, PAIRING_PROTOCOL, device, serverNameOf('host'))
  const paired = await pairAsClient(socket, {
    code,
    name: 'Phone',
    fingerprint: fingerprintOf(certificateDer(device.cert)),
    hostFingerprint: fingerprintOf(socket.getPeerX509Certificate()!.raw),
  })
  socket.destroy()
  return paired
}

/** A paired device's connection to the host through the relay at `relay`, and its welcome. */
async function sessionThrough(relay: string, device: { key: string; cert: string }) {
  const socket = await stranger(relay, SESSION_PROTOCOL, device, serverNameOf('host'))
  cleanups.push(() => socket.destroy())
  const welcome = new Promise((resolve) => readLines(socket, 1_000_000, resolve))
  const hello = { type: 'hello', protocol: REMOTE_PROTOCOL_VERSION, name: 'Phone' }
  socket.write(`${JSON.stringify(hello)}\n`)
  return { socket, welcome: await welcome }
}

describe('RemoteService with a relay', () => {
  it('is reached through the relay, by a device that pairs with the secret in the link', async () => {
    const relay = await openRelay()
    const { host, code, link } = await shareThrough(relay.address)
    expect(link).toMatchObject({
      hosts: ['192.168.1.20'],
      code,
      relay: { host: '127.0.0.1', port: relay.port, secret: expect.stringMatching(/^[\w-]{22}$/) },
    })

    const phone = makeCertificate()
    expect(await pairThrough(relay.address, link.relay!.secret, phone)).toEqual({
      ok: true,
      hostName: 'host',
    })
    await until(host, ({ paired }) => paired[0]?.name === 'Phone')
    // The secret paired one device, as a code does.
    expect(host.getState().sharing.pairing).toBeNull()
    host.startPairing()
    expect(linkOf(host).relay!.secret).not.toBe(link.relay!.secret)

    // It connects, and learns the relay, as one that paired before there was one does.
    const { socket, welcome } = await sessionThrough(relay.address, phone)
    expect(welcome).toMatchObject({ type: 'welcome', name: 'host', relay: relay.address })
    await until(host, ({ paired }) => paired[0]?.connected === true)
    socket.destroy()
    await until(host, ({ paired }) => paired[0]?.connected === false)
  })

  it('pairs no one with the code through the relay, and lets no one there end pairing', async () => {
    const relay = await openRelay()
    const { host, address, code, link } = await shareThrough(relay.address)
    for (let guess = 0; guess <= MAX_PAIRING_GUESSES; guess++) {
      expect(await pairThrough(relay.address, code)).toEqual({ ok: false, error: 'wrong-code' })
    }
    expect(host.getState().paired).toEqual([])

    // Nor with the secret on the network, where a guess is taken for it.
    const client = service('client')
    await client.start()
    expect(await client.addComputer(address, link.relay!.secret)).toMatchObject({
      error: 'wrong-code',
    })
    expect(await client.addComputer(address, code)).toMatchObject({ ok: true })
  })

  it('lets no one at the relay end pairing while the last guess of the network is tried', async () => {
    const relay = await openRelay()
    const { host, address, code } = await shareThrough(relay.address)
    const client = service('client')
    await client.start()
    for (let guess = 1; guess < MAX_PAIRING_GUESSES; guess++) {
      expect(await client.addComputer(address, wrong(code))).toMatchObject({ error: 'wrong-code' })
    }
    const last = await stranger(address, PAIRING_PROTOCOL)
    const answered = new Promise((resolve) => readLines(last, 4_096, resolve))
    const party = cpaceStart(Buffer.from(code), channelBinding(last))
    const pair = {
      type: 'pair',
      protocol: REMOTE_PROTOCOL_VERSION,
      name: 'Last',
      share: party.share.toString('base64'),
    }
    last.write(`${JSON.stringify(pair)}\n`)
    expect(await answered).toMatchObject({ type: 'pair-reply' })

    expect(await pairThrough(relay.address, code)).toMatchObject({ ok: false })
    // Time enough for the host to learn that the device gave up.
    await sleep(100)
    expect(host.getState().sharing.pairing).toMatchObject({ code })
    last.destroy()
    await until(host, ({ sharing }) => sharing.pairing === 'locked')
  })

  it('takes its place again once the relay is back', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const relay = await openRelay()
    const { host } = await shareThrough(relay.address)
    await relay.close()
    await until(host, atRelay('offline'))
    // It has the relay in its link all the same: a device that pairs now uses it later.
    expect(linkOf(host).relay).toMatchObject({ port: relay.port })

    await openRelay(relay.port)
    vi.advanceTimersByTime(A_WHILE)
    await until(host, atRelay('connected'))
    expect(await reachable(relay.address)).toBe(true)
  })

  it('leaves the relay for another, for none, and when it stops sharing', async () => {
    const [relay, other] = [await openRelay(), await openRelay()]
    const { host, link } = await shareThrough(relay.address)
    const phone = makeCertificate()
    await pairThrough(relay.address, link.relay!.secret, phone)
    const { socket } = await sessionThrough(relay.address, phone)
    const ended = new Promise((resolve) => socket.once('end', resolve))

    // Those who came through the relay it left go with it.
    host.setRelay(other.address)
    await ended
    await until(host, atRelay('connected'))
    expect(await reachable(relay.address)).toBe(false)
    expect(await reachable(other.address)).toBe(true)

    await host.setSharing(false)
    expect(host.getState().sharing.relay).toEqual({ address: other.address, connection: 'offline' })
    await expect.poll(() => reachable(other.address)).toBe(false)
    await host.setSharing(true)
    await until(host, atRelay('connected'))
    expect(await reachable(other.address)).toBe(true)

    host.setRelay('')
    expect(host.getState().sharing.relay).toBeNull()
    host.startPairing()
    expect(linkOf(host)).not.toHaveProperty('relay')
    await expect.poll(() => reachable(other.address)).toBe(false)
  })

  it('keeps the relay as typed for the next start, and takes nothing that is no address', async () => {
    const host = service('host')
    expect(host.getState().sharing.relay).toBeNull()
    expect(host.setRelay(' relay.example.com:4678 ')).toBe(true)
    for (const text of [
      'relay example',
      'https://relay.example.com',
      'relay.example.com/x',
      ':1',
    ]) {
      expect(host.setRelay(text)).toBe(false)
    }
    // Without the port, which is a relay's usual one, and offline while it does not share.
    const relay = { address: 'relay.example.com', connection: 'offline' }
    expect(host.getState().sharing.relay).toEqual(relay)
    expect(service('host').getState().sharing.relay).toEqual(relay)
  })

  it('asks for a relay that has a name under that name', async () => {
    const relay = await fakeRelay()
    const host = service('host')
    await share(host)
    host.setRelay(relay.address.replace('127.0.0.1', 'localhost'))
    const socket = await relay.registering
    expect(socket.servername).toBe('relay.localhost')
    say(socket, { type: 'call', call: 'one', address: '203.0.113.7' })
    await expect.poll(() => relay.connections.length).toBe(2)
    expect((await relay.take(relay.connections[1]!)).servername).toBe('relay.localhost')
  })

  it('takes no place at a relay it left before it was there', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const relay = await fakeRelay()
    const host = service('host')
    await share(host)
    host.setRelay(relay.address)
    host.setRelay('')
    // The connection that was on its way ends, and no other comes.
    await expect.poll(() => relay.connections[0]?.closed).toBe(true)
    vi.advanceTimersByTime(A_WHILE)
    expect(await settled(relay.connections, 1)).toBe(1)
  })

  it('answers no call once it left the relay', async () => {
    const relay = await fakeRelay()
    const host = service('host')
    await share(host)
    host.setRelay(relay.address)
    say(await relay.registering, { type: 'call', call: 'one', address: '203.0.113.7' })
    await expect.poll(() => relay.connections.length).toBe(2)
    host.setRelay('')
    // The connection for the answer was on its way, and ends.
    void relay.take(relay.connections[1]!)
    await expect.poll(() => relay.connections[1]?.closed).toBe(true)
  })

  it('leaves its place to a Hoot with the same certificate, as one copied from it has', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const relay = await openRelay()
    const { host } = await shareThrough(relay.address)
    fs.cpSync(path.join(folder, 'host'), path.join(folder, 'copy'), { recursive: true })
    const copy = service('copy')
    await copy.start()
    await until(copy, atRelay('connected'))
    await until(host, atRelay('offline'))
    // It does not take it back, as it would its place at a relay that was gone.
    vi.advanceTimersByTime(A_WHILE)
    await sleep(100)
    expect(host.getState().sharing.relay?.connection).toBe('offline')
    expect(copy.getState().sharing.relay?.connection).toBe('connected')
  })

  it('takes its place anew after sleep, while those who came through it stay', async () => {
    const relay = await openRelay()
    const { host, link } = await shareThrough(relay.address)
    const phone = makeCertificate()
    await pairThrough(relay.address, link.relay!.secret, phone)
    const { socket } = await sessionThrough(relay.address, phone)

    host.reconnectOffline()
    expect(host.getState().sharing.relay?.connection).toBe('connecting')
    await until(host, atRelay('connected'))
    expect(await reachable(relay.address)).toBe(true)
    expect(host.getState().paired).toMatchObject([{ connected: true }])
    expect(socket.readableEnded).toBe(false)
  })

  it('takes so many connections from one address through the relay, apart from the network’s', async () => {
    const relay = await openRelay()
    const { address } = await shareThrough(relay.address)
    // Those whose handshakes fail, as the host takes no such old TLS, leave nothing behind.
    for (let index = 0; index <= MAX_CONNECTIONS_PER_ADDRESS; index++) {
      expect(await reachable(relay.address, 'TLSv1.2')).toBe(false)
    }
    const open: tls.TLSSocket[] = []
    for (let index = 0; index < MAX_CONNECTIONS_PER_ADDRESS; index++) {
      open.push(
        await stranger(relay.address, SESSION_PROTOCOL, makeCertificate(), serverNameOf('host')),
      )
    }
    expect(await reachable(relay.address)).toBe(false)
    const local = await stranger(address, SESSION_PROTOCOL)
    // One that leaves makes room for another.
    open[0]!.destroy()
    await expect.poll(() => reachable(relay.address)).toBe(true)
    for (const socket of [...open, local]) socket.destroy()
  })

  it('leaves a relay that no longer answers, and stays at one that does', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const relay = await openRelay()
    const host = service('host')
    await share(host)
    host.setRelay(relay.address)
    await until(host, atRelay('connected'))
    for (let pings = 0; pings < 3; pings++) {
      vi.advanceTimersByTime(RELAY_PING_INTERVAL_MS)
      // Time enough for the answer.
      expect(await reachable(relay.address)).toBe(true)
    }
    expect(host.getState().sharing.relay?.connection).toBe('connected')

    const silent = await fakeRelay()
    host.setRelay(silent.address)
    say(await silent.registering, { type: 'registered', version: 1 })
    await until(host, atRelay('connected'))
    vi.advanceTimersByTime(RELAY_PING_INTERVAL_MS)
    expect(host.getState().sharing.relay?.connection).toBe('connected')
    vi.advanceTimersByTime(RELAY_PING_INTERVAL_MS)
    await until(host, atRelay('offline'))
    // It says no more on the connections it left.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('passes over what it does not know of a relay, and answers only so many calls at once', async () => {
    const relay = await fakeRelay()
    const host = service('host')
    await share(host)
    host.setRelay(relay.address)
    const socket = await relay.registering
    say(socket, { type: 'news', text: 'Later relays may say more.' })
    say(socket, { type: 'registered', version: 2, region: 'eu' })
    await until(host, atRelay('connected'))
    for (let call = 0; call < 40; call++) {
      say(socket, { type: 'call', call: String(call), address: '203.0.113.7' })
    }
    // The connection it registered on, and those it opened to answer.
    expect(await settled(relay.connections, 17)).toBe(17)
  })

  it('takes so many connections in all through the relay', async () => {
    const relay = await fakeRelay()
    const host = service('host')
    await share(host)
    host.setRelay(relay.address)
    const socket = await relay.registering
    const answers: tls.TLSSocket[] = []
    for (let call = 0; call < MAX_CONNECTIONS + 5; call++) {
      say(socket, { type: 'call', call: String(call), address: `203.0.113.${call}` })
      await expect.poll(() => relay.connections.length, { interval: 1 }).toBe(call + 2)
      answers.push(await relay.take(relay.connections[call + 1]!))
    }
    await expect.poll(() => answers.filter((answer) => answer.closed).length).toBe(5)
    // Those that came first stay.
    expect(answers.slice(0, MAX_CONNECTIONS).some((answer) => answer.closed)).toBe(false)
  })

  it('is offline while no relay answers at the address', async () => {
    const host = service('host')
    await share(host)
    const other = net.createServer((socket) => socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'))
    cleanups.push(() => other.close())
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
    host.setRelay(`127.0.0.1:${(other.address() as net.AddressInfo).port}`)
    expect(host.getState().sharing.relay?.connection).toBe('connecting')
    await until(host, atRelay('offline'))
  })
})
