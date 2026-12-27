import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import tls from 'node:tls'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  readPairingLink,
  REMOTE_PROTOCOL_VERSION,
  type RemoteProject,
  type RemoteState,
} from '../../shared/remote'
import type { WindowsPty } from '../../shared/windows-pty'
import { freePort, removeTestFolder } from '../test-support'
import { certificateDer, fingerprintOf, makeCertificate } from './certificate'
import { readLines } from './lines'
import { MAX_NAME_LENGTH, PAIRING_PROTOCOL } from './pairing'
import { MAX_CONNECTIONS_PER_ADDRESS, MAX_PAIRING_GUESSES } from './remote-host'
import { SESSION_PROTOCOL } from './remote-protocol'
import { RemoteService } from './remote-service'

let folder: string
/** Free ports for the Hoots that share in a test, which are two at most. */
let ports: number[]
const services: RemoteService[] = []

beforeEach(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-remote-'))
  ports = [await freePort(), await freePort()]
})

afterEach(async () => {
  await Promise.all(services.splice(0).map((running) => running.stop()))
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

/** The certificate and key a Hoot kept in the folder `directory`. */
function identityOf(directory: string): { key: string; cert: string } {
  const file = path.join(folder, directory, 'remote-identity.json')
  return JSON.parse(fs.readFileSync(file, 'utf8')) as { key: string; cert: string }
}

/**
 * A TLS connection of `protocol` to the host at `address`, from a computer
 * that never paired, or from one with `identity`, which keeps its end open
 * until the host closes its own.
 */
async function stranger(
  address: string,
  protocol: string,
  identity: { key: string; cert: string } = makeCertificate(),
): Promise<tls.TLSSocket> {
  const [host, port] = address.split(':') as [string, string]
  const { key, cert } = identity
  const options: tls.ConnectionOptions & { allowHalfOpen: boolean } = {
    host,
    port: Number(port),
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
