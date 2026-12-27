import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startRelay, type Relay } from '../../relay/relay'
import type { HostApi } from '../../src/main/remote/remote-host'
import { RemoteService } from '../../src/main/remote/remote-service'
import { freePort, removeTestFolder } from '../../src/main/test-support'
import type { ChatOutcome, ChatResult, ChatTurn } from '../../src/shared/issue-chat'
import type { Issue } from '../../src/shared/issues'
import { readPairingLink } from '../../src/shared/remote'
import type { QueuedIssue, QueueResult } from '../../src/shared/work-queue'
import type { Channel, Whereabouts } from '../src/remote/channel'
import { ComputerLink, type HostRpc, type LinkState } from '../src/remote/computer-link'
import type { ClientFunctions, Welcome } from '../src/remote/host'
import { pairAsClient, pairAt } from '../src/remote/pairing'
import { PAIRING_PROTOCOL } from '../src/remote/protocol'
import { nodeTransport, phoneIdentity, type PhoneIdentity } from './node-transport'

/*
 * The phone against the desktop's own host: it pairs and connects as one
 * more computer, over TLS, with the phone's certificate and protocol code.
 */

let folder: string
const services: RemoteService[] = []
const links: ComputerLink[] = []
const relays: Relay[] = []

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-phone-'))
})

afterEach(async () => {
  for (const link of links.splice(0)) link.stop()
  await Promise.all(services.splice(0).map((running) => running.stop()))
  await Promise.all(relays.splice(0).map((running) => running.close()))
  await removeTestFolder(folder)
})

const PROJECTS = [{ id: 1, root: '/Users/me/api-server', name: 'api-server', icon: null }]

/** The addresses the computer says it has, besides the one the tests reach it at. */
const ADDRESSES = ['192.168.1.20', '100.101.102.103']

/** A computer that shares, named Mac mini, with the code it shows. */
async function computer(api?: Partial<HostApi>) {
  const port = await freePort()
  const service = new RemoteService({
    directory: path.join(folder, 'host'),
    listProjects: () => PROJECTS,
    name: 'Mac mini',
    host: { ports: () => [port], addresses: () => ADDRESSES },
  })
  services.push(service)
  await service.start()
  await service.setSharing(true)
  if (api) service.setHostApi(api as HostApi)
  service.startPairing()
  const { sharing } = service.getState()
  if (sharing.pairing === null || sharing.pairing === 'locked') throw new Error('No code shown.')
  const identity = JSON.parse(
    fs.readFileSync(path.join(folder, 'host', 'remote-identity.json'), 'utf8'),
  ) as { cert: string }
  const { fingerprintOf, certificateDer } = await import('../../src/main/remote/certificate')
  return {
    service,
    port,
    code: sharing.pairing.code,
    fingerprint: fingerprintOf(certificateDer(identity.cert)),
  }
}

/** Pairs the phone with a computer at `port`, with `code`. */
async function pair(phone: PhoneIdentity, port: number, code: string) {
  const opened = await nodeTransport(phone).open({
    host: '127.0.0.1',
    port,
    protocol: PAIRING_PROTOCOL,
  })
  if (!opened.ok) throw new Error(`Could not connect: ${opened.error}`)
  try {
    return {
      outcome: await pairAsClient(opened.channel, {
        code,
        name: 'Levi’s iPhone',
        fingerprint: phone.fingerprint,
        random: (length) => crypto.getRandomValues(new Uint8Array(length)),
      }),
      channel: opened.channel,
    }
  } finally {
    opened.channel.close()
  }
}

/** An address where nothing answers: names under `.invalid` never resolve. */
const NOWHERE = 'nowhere.invalid'

/** Has a computer reached through a relay, on this computer too; gives the relay's address. */
async function throughRelay({ service }: { service: RemoteService }) {
  const relay = await startRelay({ port: await freePort() })
  relays.push(relay)
  expect(service.setRelay(`127.0.0.1:${relay.port}`)).toBe(true)
  await vi.waitFor(() => expect(service.getState().sharing.relay?.connection).toBe('connected'))
  return { host: '127.0.0.1', port: relay.port }
}

/** Pairs by the link in the QR code a computer shows, as if its addresses were `hosts`. */
async function scan(
  phone: PhoneIdentity,
  { service }: { service: RemoteService },
  hosts: string[],
) {
  const { pairing } = service.getState().sharing
  const link = readPairingLink((pairing as { link: string }).link)!
  const outcome = await pairAt(
    nodeTransport(phone),
    { ...link, hosts },
    {
      code: link.code,
      name: 'Levi’s iPhone',
      fingerprint: phone.fingerprint,
      random: (length) => crypto.getRandomValues(new Uint8Array(length)),
    },
  )
  return { link, outcome }
}

/**
 * What the phone hears from a computer it connects to, at the first of
 * `hosts` that answers, or through `relay`; its calls wait `callTimeoutMs`
 * for an answer.
 */
function connect(
  phone: PhoneIdentity,
  computerId: string,
  port: number,
  {
    hosts = ['127.0.0.1'],
    relay,
    callTimeoutMs,
  }: Partial<Whereabouts> & { callTimeoutMs?: number } = {},
) {
  const heard: { event: string; args: unknown[] }[] = []
  const functions = new Proxy({} as ClientFunctions, {
    get: (_target, name) => {
      if (typeof name !== 'string') return undefined
      return (...args: unknown[]) => {
        heard.push({ event: name, args })
      }
    },
    has: () => true,
    getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true, writable: true }),
  })
  const states: LinkState[] = []
  let rpc: HostRpc | null = null
  let welcome: Welcome | null = null
  let reached: string | null = null
  const link = new ComputerLink({
    transport: nodeTransport(phone),
    id: computerId,
    where: () => ({ hosts, port, relay }),
    name: () => 'Levi’s iPhone',
    functions,
    changed: (state) => states.push(state),
    connected: (connected, welcomed, host) => {
      rpc = connected
      welcome = welcomed
      reached = host
    },
    disconnected: () => {
      rpc = null
    },
    callTimeoutMs,
  })
  links.push(link)
  link.start()
  return {
    link,
    heard,
    states,
    rpc: () => rpc,
    welcome: () => welcome,
    reached: () => reached,
  }
}

describe('pairing', () => {
  it('pairs with the code the computer shows, and the computer lists the phone', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    const { outcome, channel } = await pair(phone, host.port, host.code)
    expect(outcome).toEqual({ ok: true, hostName: 'Mac mini' })
    expect((channel as Channel).fingerprint).toBe(host.fingerprint)
    expect(host.service.getState().paired).toEqual([
      { id: phone.fingerprint, name: 'Levi’s iPhone', connected: false },
    ])
    // A code pairs one phone.
    expect(host.service.getState().sharing.pairing).toBeNull()
  })

  it('says the code was wrong, and pairs nothing', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    const wrong = host.code === '000000' ? '000001' : '000000'
    expect((await pair(phone, host.port, wrong)).outcome).toEqual({
      ok: false,
      error: 'wrong-code',
    })
    expect(host.service.getState().paired).toEqual([])
  })

  it('pairs by a QR code’s link, at whichever of the computer’s addresses answers', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    const outcome = await pairAt(
      nodeTransport(phone),
      { hosts: [NOWHERE, '127.0.0.1'], port: host.port, fingerprint: host.fingerprint },
      {
        code: host.code,
        name: 'Levi’s iPhone',
        fingerprint: phone.fingerprint,
        random: (length) => crypto.getRandomValues(new Uint8Array(length)),
      },
    )
    expect(outcome).toEqual({
      ok: true,
      hostName: 'Mac mini',
      fingerprint: host.fingerprint,
      host: '127.0.0.1',
    })
    expect(host.service.getState().paired).toMatchObject([{ id: phone.fingerprint }])
  })

  it('pairs by a link with no other computer, which takes none of its guesses', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    const options = {
      code: host.code,
      name: 'Levi’s iPhone',
      fingerprint: phone.fingerprint,
      random: (length: number) => crypto.getRandomValues(new Uint8Array(length)),
    }
    for (let tried = 0; tried < 8; tried++) {
      expect(
        await pairAt(
          nodeTransport(phone),
          { hosts: ['127.0.0.1'], port: host.port, fingerprint: 'f'.repeat(64) },
          options,
        ),
      ).toEqual({ ok: false, error: 'wrong-computer' })
    }
    expect(host.service.getState().paired).toEqual([])
    expect(host.service.getState().sharing.pairing).toMatchObject({ code: host.code })
    expect(
      await pairAt(nodeTransport(phone), { hosts: ['127.0.0.1'], port: host.port }, options),
    ).toMatchObject({ ok: true })
  })

  it('says no code is shown once pairing was closed', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    host.service.stopPairing()
    expect((await pair(phone, host.port, host.code)).outcome).toEqual({
      ok: false,
      error: 'expired',
    })
  })
})

describe('the connection', () => {
  it('is welcomed once paired, and the computer lists its projects', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    await pair(phone, host.port, host.code)
    const connection = connect(phone, host.fingerprint, host.port)
    await vi.waitFor(() => expect(connection.link.state).toBe('connected'))
    expect(connection.welcome()).toMatchObject({ name: 'Mac mini', platform: process.platform })
    await vi.waitFor(() =>
      expect(connection.heard).toContainEqual({ event: 'projectsChanged', args: [PROJECTS] }),
    )
    expect(host.service.getState().paired).toEqual([
      { id: phone.fingerprint, name: 'Levi’s iPhone', connected: true },
    ])
  })

  it('opens at whichever of the computer’s addresses answers, and hears the addresses it has', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    await pair(phone, host.port, host.code)
    const connection = connect(phone, host.fingerprint, host.port, {
      hosts: [NOWHERE, '127.0.0.1'],
    })
    await vi.waitFor(() => expect(connection.link.state).toBe('connected'))
    expect(connection.reached()).toBe('127.0.0.1')
    expect(connection.welcome()).toMatchObject({ addresses: ADDRESSES })
  })

  it('is offline while none of the computer’s addresses answers', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    await pair(phone, host.port, host.code)
    const connection = connect(phone, host.fingerprint, host.port, { hosts: [NOWHERE] })
    await vi.waitFor(() => expect(connection.link.state).toBe('offline'))
  })

  it('is refused by a computer that never paired with the phone', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    const connection = connect(phone, host.fingerprint, host.port)
    await vi.waitFor(() => expect(connection.link.state).toBe('unpaired'))
  })

  it('takes another computer at the address for one the phone did not pair with', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    await pair(phone, host.port, host.code)
    const connection = connect(phone, 'f'.repeat(64), host.port)
    await vi.waitFor(() => expect(connection.link.state).toBe('unpaired'))
    expect(connection.rpc()).toBeNull()
  })

  it('ends once the computer forgets the phone, which it then refuses', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    await pair(phone, host.port, host.code)
    const connection = connect(phone, host.fingerprint, host.port)
    await vi.waitFor(() => expect(connection.link.state).toBe('connected'))
    host.service.removePaired(phone.fingerprint)
    // Tried again, the computer refuses the phone.
    await vi.waitFor(() => expect(connection.link.state).toBe('unpaired'), { timeout: 5_000 })
  })

  it('calls the computer, which lists what it shows, and takes what the phone sends', async () => {
    const phone = await phoneIdentity()
    const written: unknown[][] = []
    const left: string[] = []
    const snapshot = {
      snapshot: 'hello',
      tail: '',
      cols: 80,
      rows: 24,
      title: '✳ Claude Code',
      seq: 7,
      customName: null,
      createdAt: 1,
    }
    const state = {
      sessions: [],
      savedSessions: [],
      chats: [],
      archived: [],
      worktrees: {},
      projectFolders: {},
      agents: [],
    }
    const host = await computer({
      ready: async () => {},
      state: () => state,
      issues: () => [],
      scheduledTasks: () => [],
      queue: () => [],
      getSessionSnapshot: async () => snapshot,
      writeSession: (...args: unknown[]) => {
        written.push(args)
      },
      viewerLeft: (viewer: string) => {
        left.push(viewer)
      },
    })
    await pair(phone, host.port, host.code)
    const connection = connect(phone, host.fingerprint, host.port)
    await vi.waitFor(() =>
      expect(connection.heard).toContainEqual({ event: 'listed', args: [state] }),
    )
    const rpc = connection.rpc()!
    expect(await rpc.getSessionSnapshot('s1')).toEqual(snapshot)
    await rpc.writeSession('s1', 'yes\r', false)
    await vi.waitFor(() => expect(written).toEqual([['s1', 'yes\r', false]]))
    // In the background the phone closes its connection: the computer counts its window no more.
    connection.link.pause()
    await vi.waitFor(() => expect(left).toHaveLength(1))
    connection.link.resume()
    await vi.waitFor(() => expect(connection.link.state).toBe('connected'))
  })
})

describe('through the computer’s relay', () => {
  it('pairs by a QR code’s link, and connects, while no address of the computer answers', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    await throughRelay(host)
    const { link, outcome } = await scan(phone, host, [NOWHERE])
    expect(outcome).toEqual({
      ok: true,
      hostName: 'Mac mini',
      fingerprint: host.fingerprint,
      host: null,
    })

    const connection = connect(phone, host.fingerprint, host.port, {
      hosts: [NOWHERE],
      relay: link.relay,
    })
    await vi.waitFor(() => expect(connection.link.state).toBe('connected'))
    expect(connection.reached()).toBeNull()
    await vi.waitFor(() =>
      expect(connection.heard).toContainEqual({ event: 'projectsChanged', args: [PROJECTS] }),
    )
  })

  it('pairs by the same link where an address of the computer answers', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    await throughRelay(host)
    const { outcome } = await scan(phone, host, ['127.0.0.1'])
    expect(outcome).toMatchObject({ ok: true, host: '127.0.0.1' })
  })

  it('connects once it heard of the relay at home, and while the computer is there', async () => {
    const phone = await phoneIdentity()
    const host = await computer()
    await pair(phone, host.port, host.code)
    const relay = await throughRelay(host)
    const home = connect(phone, host.fingerprint, host.port)
    await vi.waitFor(() => expect(home.link.state).toBe('connected'))
    expect(home.reached()).toBe('127.0.0.1')
    expect(home.welcome()?.relay).toEqual(relay)

    const away = connect(phone, host.fingerprint, host.port, { hosts: [NOWHERE], relay })
    await vi.waitFor(() => expect(away.link.state).toBe('connected'))
    await host.service.setSharing(false)
    await vi.waitFor(() => expect(away.link.state).toBe('offline'))
    await host.service.setSharing(true)
    await vi.waitFor(() => expect(away.link.state).toBe('connected'), { timeout: 10_000 })

    // Once it has none, it says so.
    host.service.setRelay('')
    home.link.pause()
    home.link.resume()
    await vi.waitFor(() => expect(home.welcome()?.relay).toBeNull(), { timeout: 5_000 })
  })
})

/** `value`, half a second later. */
const later = <T>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 500))

describe('the queue and the agent that writes issues', () => {
  const state = {
    sessions: [],
    savedSessions: [],
    chats: [],
    archived: [],
    worktrees: {},
    projectFolders: {},
    agents: [],
  }
  const issue: Issue = {
    id: 7,
    projectId: 1,
    title: 'Fix the login',
    description: '',
    status: 'todo',
    priority: 2,
    createdAt: 1,
    completedAt: null,
    branch: null,
  }
  const queued: QueuedIssue[] = [
    {
      issueId: 7,
      agent: {
        id: 'a1',
        name: 'Claude Code',
        harness: 'claude',
        providerId: 'claude-subscription',
      },
      queuedAt: 5,
    },
  ]

  it('hears the queue after the issues, and changes it by the computer’s ids', async () => {
    const phone = await phoneIdentity()
    const enqueueIssue = vi.fn<(...args: unknown[]) => Promise<QueueResult>>(async () => ({
      ok: true,
    }))
    const dequeueIssue = vi.fn<(...args: unknown[]) => Promise<QueueResult>>(async () => ({
      ok: true,
    }))
    const setQueuedAgent = vi.fn<(...args: unknown[]) => Promise<QueueResult>>(async () => ({
      ok: false,
      message: 'The agent no longer exists.',
    }))
    const host = await computer({
      ready: async () => {},
      state: () => state,
      issues: () => [issue],
      scheduledTasks: () => [],
      queue: () => queued,
      viewerLeft: () => {},
      enqueueIssue,
      dequeueIssue,
      setQueuedAgent,
    })
    await pair(phone, host.port, host.code)
    const connection = connect(phone, host.fingerprint, host.port)
    await vi.waitFor(() =>
      expect(connection.heard).toContainEqual({ event: 'queueChanged', args: [queued] }),
    )
    const events = connection.heard.map((heard) => heard.event)
    expect(events.indexOf('issuesListed')).toBeLessThan(events.indexOf('queueChanged'))
    const rpc = connection.rpc()!
    expect(await rpc.enqueueIssue(7, 'a1')).toEqual({ ok: true })
    expect(enqueueIssue).toHaveBeenCalledWith(7, 'a1')
    expect(await rpc.dequeueIssue(7)).toEqual({ ok: true })
    expect(dequeueIssue).toHaveBeenCalledWith(7)
    expect(await rpc.setQueuedAgent(7, 'gone')).toEqual({
      ok: false,
      message: 'The agent no longer exists.',
    })
    // The queue changed: every computer connected is told.
    host.service.broadcast('queueChanged', [])
    await vi.waitFor(() =>
      expect(connection.heard).toContainEqual({ event: 'queueChanged', args: [[]] }),
    )
  })

  it('talks to the agent as the phone that paired, for as long as the agent takes', async () => {
    const phone = await phoneIdentity()
    const stopIssueChat = vi.fn<(computer: string, ...args: unknown[]) => void>()
    const forgetIssueChat = vi.fn<(computer: string, ...args: unknown[]) => void>()
    let tell: RemoteService['tellComputer'] | null = null
    const sendIssueChat = vi.fn<
      (computer: string, ...args: unknown[]) => Promise<ChatResult<ChatOutcome>>
    >(async (computerId, value) => {
      const turn = value as ChatTurn
      tell?.(computerId, 'issueChatActivity', turn.conversation, { kind: 'thinking' })
      return later<ChatResult<ChatOutcome>>({
        ok: true,
        value: { kind: 'reply', text: 'Which project?' },
      })
    })
    const host = await computer({
      ready: async () => {},
      state: () => state,
      issues: () => [],
      scheduledTasks: () => [],
      queue: () => [],
      viewerLeft: () => {},
      sendIssueChat,
      stopIssueChat,
      forgetIssueChat,
      dequeueIssue: () => later<QueueResult>({ ok: true }),
    })
    tell = host.service.tellComputer
    await pair(phone, host.port, host.code)
    const connection = connect(phone, host.fingerprint, host.port, { callTimeoutMs: 200 })
    await vi.waitFor(() => expect(connection.link.state).toBe('connected'))
    const rpc = connection.rpc()!
    const turn: ChatTurn = {
      conversation: 'c1',
      picked: 1,
      agentId: 'a1',
      text: 'The login page loses what was typed',
      draft: null,
      attachments: [],
    }
    // Past the time any other call waits for its answer.
    expect(await rpc.sendIssueChat(turn)).toEqual({
      ok: true,
      value: { kind: 'reply', text: 'Which project?' },
    })
    expect(sendIssueChat).toHaveBeenCalledWith(phone.fingerprint, turn)
    expect(connection.heard).toContainEqual({
      event: 'issueChatActivity',
      args: ['c1', { kind: 'thinking' }],
    })
    await expect(rpc.dequeueIssue(7)).rejects.toThrow('The computer did not answer in time.')
    await rpc.stopIssueChat('c1')
    await rpc.forgetIssueChat('c1')
    await vi.waitFor(() => {
      expect(stopIssueChat).toHaveBeenCalledWith(phone.fingerprint, 'c1')
      expect(forgetIssueChat).toHaveBeenCalledWith(phone.fingerprint, 'c1')
    })
  })
})
