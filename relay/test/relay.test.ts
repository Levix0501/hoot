import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import { once } from 'node:events'
import net, { type Socket } from 'node:net'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import tls, { type ConnectionOptions, type TLSSocket } from 'node:tls'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  type Certificate,
  certificateDer,
  fingerprintOf,
  makeCertificate,
} from '../../src/main/remote/certificate.ts'
import {
  type ComputerMessage,
  computerName,
  MAX_RELAY_LINE,
  RELAY_NAME,
  RELAY_PROTOCOL,
  type RelayMessage,
  relayServerName,
} from '../../src/shared/relay.ts'
import { freePort } from '../../src/main/test-support.ts'
import { type RelayOptions, sourceOf, startRelay } from '../relay.ts'
import { clientHello } from './support.ts'

const cleanups: (() => unknown)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

async function openRelay(options: Omit<RelayOptions, 'port'> = {}): Promise<number> {
  const relay = await startRelay({ port: await freePort(), ...options })
  cleanups.push(() => relay.close())
  return relay.port
}

function tracked<T extends Socket>(socket: T): T {
  socket.on('error', () => {})
  cleanups.push(() => socket.destroy())
  return socket
}

/** A connection to the relay as it is below TLS. */
function toPort(port: number): Socket {
  return tracked(net.connect(port, '127.0.0.1'))
}

/** Resolves when a connection is over, however it ends. */
function closed(socket: Socket): Promise<void> {
  return new Promise((resolve) => {
    if (socket.closed) resolve()
    socket.once('close', () => resolve())
    socket.once('end', () => socket.end())
    socket.resume()
  })
}

interface Identity extends Certificate {
  fingerprint: string
}

function identity(): Identity {
  const certificate = makeCertificate()
  return { ...certificate, fingerprint: fingerprintOf(certificateDer(certificate.cert)) }
}

function fingerprintAt(socket: TLSSocket): string {
  return fingerprintOf(socket.getPeerX509Certificate()!.raw)
}

/** A computer's connection to the relay itself. */
async function toRelay(
  port: number,
  computer: Identity,
  options?: ConnectionOptions,
): Promise<TLSSocket> {
  const socket = tracked(
    tls.connect({
      host: '127.0.0.1',
      port,
      servername: relayServerName(RELAY_NAME, '127.0.0.1'),
      ALPNProtocols: [RELAY_PROTOCOL],
      key: computer.key,
      cert: computer.cert,
      rejectUnauthorized: false,
      ...options,
    }),
  )
  await once(socket, 'secureConnect')
  return socket
}

function say(socket: TLSSocket, message: ComputerMessage): void {
  socket.write(`${JSON.stringify(message)}\n`)
}

/** A connection on which a computer registered, and what the relay said on it. */
async function register(port: number, computer: Identity, options?: ConnectionOptions) {
  const socket = await toRelay(port, computer, options)
  const messages: RelayMessage[] = []
  let waiting = ''
  socket.on('data', (chunk: Buffer) => {
    const lines = (waiting + chunk.toString()).split('\n')
    waiting = lines.pop()!
    for (const line of lines) {
      const message = JSON.parse(line) as RelayMessage
      messages.push(message)
      socket.emit(message.type, message)
    }
  })
  say(socket, { type: 'register', version: 1 })
  await once(socket, 'registered')
  return { socket, messages }
}

type CallMessage = Extract<RelayMessage, { type: 'call' }>

async function nextCall(registration: { socket: TLSSocket }): Promise<CallMessage> {
  const [message] = (await once(registration.socket, 'call')) as [CallMessage]
  return message
}

async function answer(
  port: number,
  computer: Identity,
  call: string,
  options?: ConnectionOptions,
): Promise<TLSSocket> {
  const socket = await toRelay(port, computer, options)
  // As the one for the caller is: each may be done sending while the other is not.
  socket.allowHalfOpen = true
  say(socket, { type: 'answer', call })
  return socket
}

/** A computer that answers every call as a Hoot does, and gives what comes to `onDevice`. */
async function openHost(
  port: number,
  computer: Identity,
  onDevice: (device: TLSSocket) => void = () => {},
  options?: ConnectionOptions,
) {
  const server = tls.createServer(
    {
      key: computer.key,
      cert: computer.cert,
      minVersion: 'TLSv1.3',
      requestCert: true,
      rejectUnauthorized: false,
      ALPNProtocols: ['hoot'],
    },
    (device) => onDevice(tracked(device)),
  )
  const registration = await register(port, computer, options)
  registration.socket.on('call', ({ call }: CallMessage) => {
    void answer(port, computer, call, options).then((socket) => server.emit('connection', socket))
  })
  return registration
}

/** A device's connection to a computer, by way of the relay. */
function toComputer(port: number, computer: Identity, options?: ConnectionOptions): TLSSocket {
  const socket = tracked(
    tls.connect({
      host: '127.0.0.1',
      port,
      servername: relayServerName(computerName(computer.fingerprint), '127.0.0.1'),
      ALPNProtocols: ['hoot'],
      rejectUnauthorized: false,
      ...options,
    }),
  )
  socket.allowHalfOpen = true
  return socket
}

/** The code of the error that keeps a connection from being made. */
async function failure(socket: Socket): Promise<string | undefined> {
  const [error] = (await once(socket, 'error')) as [NodeJS.ErrnoException]
  return error.code
}

/** Sends a byte now and then, as one that wants to keep a connection from timing out. */
function drip<T extends Socket>(socket: T, bytes: Buffer): T {
  let at = 0
  const timer = setInterval(() => {
    if (at < bytes.length && socket.writable) socket.write(bytes.subarray(at, ++at))
  }, 50)
  cleanups.push(() => clearInterval(timer))
  return socket
}

async function received(socket: Socket): Promise<Buffer> {
  const chunks: Buffer[] = []
  socket.on('data', (chunk: Buffer) => chunks.push(chunk))
  await once(socket, 'end')
  return Buffer.concat(chunks)
}

const NOT_HERE = 'ERR_SSL_TLSV1_UNRECOGNIZED_NAME'

describe('a call', () => {
  it('joins a device to the computer it asks for, end to end', async () => {
    const port = await openRelay()
    const [computer, other, phone] = [identity(), identity(), identity()]
    const devices: string[] = []
    const host = await openHost(port, computer, (device) => {
      devices.push(fingerprintAt(device))
      device.pipe(device)
    })
    await openHost(port, other)

    const device = toComputer(port, computer, phone)
    await once(device, 'secureConnect')
    // Each has the other at the far end of TLS, with the relay in between.
    expect(fingerprintAt(device)).toBe(computer.fingerprint)
    expect(device.alpnProtocol).toBe('hoot')
    device.end('hello')
    expect((await received(device)).toString()).toBe('hello')
    expect(devices).toEqual([phone.fingerprint])
    expect(host.messages).toEqual([
      { type: 'registered', version: 1 },
      { type: 'call', call: expect.any(String), address: '127.0.0.1' },
    ])
  })

  it('reaches the computer whatever name each of the two has for the relay', async () => {
    const port = await openRelay()
    const computer = identity()
    await openHost(port, computer, (device) => device.end('hello'), {
      servername: relayServerName(RELAY_NAME, 'relay.example.com'),
    })
    const name = computerName(computer.fingerprint)
    for (const host of ['relay.example.com', 'nas', '127.0.0.1']) {
      const device = toComputer(port, computer, { servername: relayServerName(name, host) })
      expect((await received(device)).toString()).toBe('hello')
    }
  })

  it('passes on much at once, both ways', async () => {
    const port = await openRelay()
    const computer = identity()
    const [there, back] = [crypto.randomBytes(12_000_000), crypto.randomBytes(12_000_000)]
    let atComputer: Promise<Buffer> | undefined
    await openHost(port, computer, (device) => {
      atComputer = received(device)
      device.end(back)
    })
    const device = toComputer(port, computer)
    device.end(there)
    expect(back.equals(await received(device))).toBe(true)
    expect(there.equals((await atComputer)!)).toBe(true)
  })

  it('still passes on what one side has to say when the other is done', async () => {
    const port = await openRelay()
    const computer = identity()
    const last = crypto.randomBytes(3_000_000)
    await openHost(port, computer, (device) => {
      void received(device).then((question) => {
        expect(question.toString()).toBe('all of it?')
        device.end(last)
      })
    })
    const device = toComputer(port, computer)
    device.end('all of it?')
    expect(last.equals(await received(device))).toBe(true)
  })

  it('ends for both when it ends for one', async () => {
    // Too few connections for those of the calls that are over to stay open.
    const port = await openRelay({ limits: { connectionsPerAddress: 6 } })
    const computer = identity()
    const atComputer: TLSSocket[] = []
    await openHost(port, computer, (device) => atComputer.push(device))
    for (const leaver of ['device', 'computer', 'device', 'computer']) {
      const device = toComputer(port, computer)
      await once(device, 'secureConnect')
      await vi.waitFor(() => expect(atComputer).toHaveLength(1), 10_000)
      const host = atComputer.pop()!
      const [first, second] = leaver === 'device' ? [device, host] : [host, device]
      first.destroy()
      await closed(second)
    }
  })

  it('ends for one when the connection of the other breaks', async () => {
    const port = await openRelay()
    const computer = identity()
    const registration = await register(port, computer)
    for (const broken of ['device', 'computer']) {
      const [ofDevice, ofComputer] = [toPort(port), toPort(port)]
      const device = toComputer(port, computer, { socket: ofDevice })
      const { call } = await nextCall(registration)
      const answered = await answer(port, computer, call, { socket: ofComputer })
      await once(answered, 'data')
      const [first, second] = broken === 'device' ? [ofDevice, answered] : [ofComputer, device]
      first.resetAndDestroy()
      await closed(second)
      expect(second.destroyed).toBe(true)
    }
  })

  it('does not wait long for one side to leave when the other is gone', async () => {
    const port = await openRelay({ limits: { connectionsPerAddress: 3 }, times: { closing: 300 } })
    const computer = identity()
    const registration = await register(port, computer)
    const ofDevice = toPort(port)
    toComputer(port, computer, { socket: ofDevice })
    const { call } = await nextCall(registration)
    const answered = await answer(port, computer, call)
    await once(answered, 'data')
    ofDevice.resetAndDestroy()
    await once(answered, 'end')
    // One can take the device's place at once, and another the computer's, which stays.
    await register(port, identity())
    const { messages } = await vi.waitFor(() => register(port, identity()), 10_000)
    expect(messages).toHaveLength(1)
  })

  it('lasts for as long as something passes through it', async () => {
    // Longer than it may take to call and to answer.
    const port = await openRelay({ times: { greeting: 1_000, answer: 1_000, idle: 2_000 } })
    const computer = identity()
    await openHost(port, computer, (device) => device.pipe(device))
    const [used, unused] = [toComputer(port, computer), toComputer(port, computer)]
    await Promise.all([once(used, 'secureConnect'), once(unused, 'secureConnect')])
    const use = setInterval(() => used.write('x'), 100)
    cleanups.push(() => clearInterval(use))
    const started = Date.now()
    await closed(unused)
    expect(Date.now() - started).toBeGreaterThan(1_500)
    await sleep(500)
    expect(used.destroyed).toBe(false)
  })

  it('is refused when the computer is not there', async () => {
    const port = await openRelay()
    const computer = identity()
    expect(await failure(toComputer(port, computer))).toBe(NOT_HERE)

    const { socket } = await openHost(port, computer)
    await once(toComputer(port, computer), 'secureConnect')
    socket.end()
    await closed(socket)
    expect(await failure(toComputer(port, computer))).toBe(NOT_HERE)
  })

  it('is refused when the computer does not answer, who is then too late', async () => {
    const port = await openRelay({ times: { answer: 300 } })
    const computer = identity()
    const registration = await register(port, computer)
    const device = toComputer(port, computer)
    const { call } = await nextCall(registration)
    expect(await failure(device)).toBe(NOT_HERE)
    await closed(await answer(port, computer, call))
  })

  it('is answered by no other computer', async () => {
    const port = await openRelay()
    const [computer, other] = [identity(), identity()]
    const registration = await register(port, computer)
    const device = toComputer(port, computer)
    const { call } = await nextCall(registration)
    await closed(await answer(port, other, call))
    await closed(await answer(port, computer, 'another call'))

    const answered = await answer(port, computer, call)
    const [hello] = (await once(answered, 'data')) as [Buffer]
    expect(hello[0]).toBe(22)
    // And by the computer only once.
    await closed(await answer(port, computer, call))
    expect(device.destroyed).toBe(false)
  })

  it.each([
    { calls: 1, callsPerAddress: 2 },
    { calls: 2, callsPerAddress: 1 },
  ])('does not come through while the computer has as many as it may: %o', async (limits) => {
    const port = await openRelay({ limits })
    const [computer, other] = [identity(), identity()]
    await openHost(port, computer, (device) => device.once('end', () => device.end()))
    await openHost(port, other)
    const first = toComputer(port, computer)
    await once(first, 'secureConnect')
    expect(await failure(toComputer(port, computer))).toBe('ECONNRESET')
    await once(toComputer(port, other), 'secureConnect')

    first.end()
    await closed(first)
    await vi.waitFor(async () => {
      const again = toComputer(port, computer)
      await once(again, 'secureConnect')
    }, 10_000)
  })
})

describe('a computer', () => {
  it('is told of calls where it registered last', async () => {
    const port = await openRelay()
    const computer = identity()
    const earlier = await register(port, computer)
    const later = await register(port, computer)
    await closed(earlier.socket)
    expect(earlier.messages.map(({ type }) => type)).toEqual(['registered', 'replaced'])

    toComputer(port, computer)
    await nextCall(later)
    expect(earlier.messages).toHaveLength(2)
  })

  it('stays registered for as long as it is heard', async () => {
    // Longer than it may take to register.
    const port = await openRelay({ times: { greeting: 1_000, silence: 2_000 } })
    const [computer, silent] = [identity(), identity()]
    const { socket, messages } = await register(port, computer)
    const pings = setInterval(() => say(socket, { type: 'ping' }), 100)
    cleanups.push(() => clearInterval(pings))
    const started = Date.now()
    await closed((await register(port, silent)).socket)
    expect(Date.now() - started).toBeGreaterThan(1_500)
    await sleep(500)
    expect(socket.destroyed).toBe(false)
    expect(messages.at(-1)).toEqual({ type: 'pong' })
  })

  it('may say what the relay does not know', async () => {
    const port = await openRelay()
    const { socket, messages } = await register(port, identity())
    socket.write('{"type":"dance"}\n{"type":"ping","how":"softly"}\n')
    await once(socket, 'pong')
    expect(messages).toHaveLength(2)
  })
})

describe('a connection', () => {
  it('is closed at once when it is for nothing here', async () => {
    const port = await openRelay()
    const computer = identity()
    const started = Date.now()

    const web = toPort(port)
    web.write('GET / HTTP/1.1\r\n\r\n')
    await closed(web)
    const endless = toPort(port)
    // A ClientHello of 16 MB.
    endless.write(Buffer.concat([Buffer.from([22, 3, 1, 255, 255, 1, 255, 255, 255])]))
    endless.write(Buffer.alloc(20_000))
    await closed(endless)
    await closed(tracked(tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false })))

    // To the relay itself, but without saying who it is, or in what protocol.
    await closed(await toRelay(port, computer, { key: undefined, cert: undefined }))
    await closed(await toRelay(port, computer, { ALPNProtocols: undefined }))
    for (const line of ['{"type":"ping"}\n', 'null\n', '"register"\n', 'hello\n']) {
      const socket = await toRelay(port, computer)
      socket.write(line)
      await closed(socket)
    }
    const long = await toRelay(port, computer)
    long.write('x'.repeat(MAX_RELAY_LINE + 1))
    await closed(long)

    expect(Date.now() - started).toBeLessThan(9_000)
  })

  it('has only so long to say what it is for', async () => {
    const port = await openRelay({ times: { greeting: 500 } })
    const toItself = await clientHello(relayServerName(RELAY_NAME, '127.0.0.1'))
    const greeted = toPort(port)
    greeted.write(toItself)
    const started = Date.now()
    await Promise.all([
      closed(toPort(port)),
      closed(drip(toPort(port), toItself)),
      // An encrypted record that is never complete.
      closed(drip(greeted, Buffer.concat([Buffer.from([23, 3, 3, 16, 0]), Buffer.alloc(4_096)]))),
      toRelay(port, identity()).then(closed),
      toRelay(port, identity()).then((socket) => closed(drip(socket, Buffer.alloc(4_096, ' ')))),
    ])
    expect(Date.now() - started).toBeLessThan(9_000)
  })

  it.each([
    { connections: 2, connectionsPerAddress: 3 },
    { connections: 3, connectionsPerAddress: 2 },
  ])('is closed at once when there are as many as there may be: %o', async (limits) => {
    const port = await openRelay({ limits })
    const [computer, other] = [identity(), identity()]
    const { socket } = await register(port, computer)
    await register(port, other)
    await closed(toPort(port))

    socket.end()
    await closed(socket)
    const { messages } = await vi.waitFor(() => register(port, computer), 10_000)
    expect(messages).toHaveLength(1)
  })

  it('counts as its address, or as its network for IPv6', () => {
    expect(sourceOf('192.0.2.7')).toBe('192.0.2.7')
    expect(sourceOf('::ffff:192.0.2.7')).toBe('192.0.2.7')
    expect(sourceOf('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2')
    expect(sourceOf('2001:db8:1:2::9')).toBe('2001:db8:1:2')
    expect(sourceOf('2001:db8::9')).toBe('2001:db8:0:0')
    expect(sourceOf('::1')).toBe(sourceOf('::2'))
    expect(sourceOf(undefined)).toBe('')
  })
})

describe('the relay', () => {
  it('ends every connection when it closes', async () => {
    const relay = await startRelay({ port: await freePort() })
    const computer = identity()
    const { socket } = await openHost(relay.port, computer)
    const device = toComputer(relay.port, computer)
    await once(device, 'secureConnect')
    await Promise.all([relay.close(), closed(socket), closed(device)])
    expect(await failure(toPort(relay.port))).toBe('ECONNREFUSED')
  })

  it('is started by Node as it is', async () => {
    const port = await freePort()
    const main = path.join(import.meta.dirname, '../main.ts')
    const relay = spawn(process.execPath, [main, String(port)], {
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    cleanups.push(() => relay.kill())
    const [output] = (await once(relay.stdout, 'data')) as [Buffer]
    expect(output.toString()).toContain(`on port ${port}`)
    expect((await register(port, identity())).messages).toHaveLength(1)
    relay.kill()
    await once(relay, 'exit')
  })
})
