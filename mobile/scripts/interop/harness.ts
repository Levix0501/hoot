/**
 * The desktop side of the cross-language interop test: a real `RemoteService`
 * with a real `ChatViewHub` over fake session chats, and a real relay. Driven
 * by `tests/interop_cli.rs` over JSON lines on stdin and stdout.
 *
 * Run from the desktop folder:
 *   node_modules/.bin/jiti mobile/scripts/interop/harness.ts
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { startRelay, type Relay } from '../../../relay/relay'
import type { HostApi } from '../../../src/main/remote/remote-host'
import { RemoteService } from '../../../src/main/remote/remote-service'
import { freePort, removeTestFolder } from '../../../src/main/test-support'
import { ChatViewHub } from '../../../src/main/session/chat-view-hub'
import type { SessionChats } from '../../../src/main/session/session-chats'
import { cpaceKey, cpaceStart } from '../../../src/main/remote/cpace'
import { fingerprintOf } from '../../../src/main/remote/certificate'
import type { ChatViewAnswer, ChatViewChange, ChatViewEvent } from '../../../src/shared/chat-view'

type Json = Record<string, unknown>

const PROJECTS = [{ id: 1, root: '/Users/me/api-server', name: 'api-server', icon: null }]
const ADDRESSES = ['192.168.1.20', '100.101.102.103']

interface Recording {
  open: [string, number][]
  close: [string][]
  send: [string, string][]
  retract: [string, string][]
  stop: [string][]
  answer: [string, number, unknown][]
  commands: [string][]
  change: [string, unknown][]
  compact: [string][]
  chatOpen: [string, number][]
  chatClose: [string][]
}

interface HostRecord {
  service: RemoteService
  hub: ChatViewHub
  calls: Recording
  folder: string
  relay: Relay | null
  port: number
  fingerprint: string
  code: string
  pairedLeft: string[]
  focused: number
}

const hosts = new Map<string, HostRecord>()
const parties = new Map<string, { secretWith(other: Uint8Array): Buffer; share: Buffer }>()
let nextHost = 0
let nextParty = 0

function recording(): Recording {
  return {
    open: [],
    close: [],
    send: [],
    retract: [],
    stop: [],
    answer: [],
    commands: [],
    change: [],
    compact: [],
    chatOpen: [],
    chatClose: [],
  }
}

/** What a session's chat view does underneath its hub, in place of a real plugin or agent. */
function fakeChats(calls: Recording) {
  return {
    list: () => ({
      s1: { tool: 'claude', status: 'idle', since: null, waitingFor: null, turn: null, asks: [] },
    }),
    open: (sessionId: string, rows: number) => {
      calls.chatOpen.push([sessionId, rows])
    },
    close: (sessionId: string) => {
      calls.chatClose.push([sessionId])
    },
    send: async (sessionId: string, text: string) => {
      calls.send.push([sessionId, text])
      return 'sent' as const
    },
    retract: async (sessionId: string, text: string) => {
      calls.retract.push([sessionId, text])
      return { isBack: true, rest: '' }
    },
    stop: async (sessionId: string) => {
      calls.stop.push([sessionId])
      return 'unread line'
    },
    answer: (sessionId: string, askId: number, answer: unknown) => {
      calls.answer.push([sessionId, askId, answer])
    },
    commands: async (sessionId: string) => {
      calls.commands.push([sessionId])
      return [{ name: 'compact', description: 'Compact the chat' }]
    },
    change: async (sessionId: string, change: unknown) => {
      calls.change.push([sessionId, change])
      return true
    },
    compact: async (sessionId: string) => {
      calls.compact.push([sessionId])
      return true
    },
    draft: async () => null,
    setDraft: async () => true,
    picture: async () => null,
  } as unknown as SessionChats
}

async function startHost(params: Json): Promise<Json> {
  const id = `h${++nextHost}`
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-interop-'))
  const port = await freePort()
  const calls = recording()
  const record: HostRecord = {
    service: null as unknown as RemoteService,
    hub: null as unknown as ChatViewHub,
    calls,
    folder,
    relay: null,
    port,
    fingerprint: '',
    code: '',
    pairedLeft: [],
    focused: 0,
  }
  const chats = fakeChats(calls)
  const local: unknown[] = []
  let service: RemoteService | null = null
  const hub = new ChatViewHub(chats, {
    tellLocal: (sessionId, events) => local.push([sessionId, events]),
    tellViewer: (viewer, sessionId, events) => {
      service?.tell(viewer, 'chatViewEvents', sessionId, events)
    },
    broadcast: (sessionId, events) => {
      service?.broadcast('chatViewEvents', sessionId, events)
    },
    broadcastExcept: (excluded, sessionId, events) => {
      service?.broadcastExcept(excluded, 'chatViewEvents', sessionId, events)
    },
  })
  const state = {
    sessions: [
      {
        id: 's1',
        projectRoot: '/Users/me/api-server',
        worktreePath: null,
        savedSessionId: null,
        toolId: 'claude',
        providerId: null,
        issueId: null,
        status: 'running',
        exit: null,
        program: null,
      },
    ],
    savedSessions: [],
    chats: [],
    archived: [],
    worktrees: {},
    projectFolders: {},
    agents: [],
  }
  const api = {
    ready: async () => {},
    state: () => state,
    issues: () => [],
    scheduledTasks: () => [],
    queue: () => [],
    windowFocused: () => {
      record.focused += 1
    },
    viewerLeft: (viewer: string) => {
      record.pairedLeft.push(viewer)
      hub.viewerLeft(viewer)
    },
    listChatViews: async () => hub.list(),
    openChatView: (viewer: string, ...args: unknown[]) => {
      calls.open.push([args[0] as string, args[1] as number])
      hub.open(viewer, ...(args as [string, number]))
    },
    closeChatView: (viewer: string, ...args: unknown[]) => {
      calls.close.push([args[0] as string])
      hub.close(viewer, ...(args as [string]))
    },
    sendChatViewMessage: async (...args: unknown[]) =>
      chats.send(...(args as [string, string, ('now' | 'queue' | 'steer')?])),
    steerChatViewMessage: async (...args: unknown[]) => chats.steer(...(args as [string, string])),
    retractChatViewMessage: async (...args: unknown[]) =>
      chats.retract(...(args as [string, string])),
    stopChatView: async (value: unknown) => chats.stop(value as string),
    answerChatView: (...args: unknown[]) =>
      hub.answer(...(args as [string, number, ChatViewAnswer])),
    listChatViewCommands: async (value: unknown) => hub.commands(value as string),
    changeChatViewSettings: async (...args: unknown[]) => {
      calls.change.push([args[0] as string, args[1] as ChatViewChange])
      await hub.change(...(args as [string, ChatViewChange]))
      return true
    },
    compactChatView: async (value: unknown) => {
      calls.compact.push([value as string])
      return (await hub.compact(value as string)) === true
    },
  } as unknown as HostApi
  const running = new RemoteService({
    directory: path.join(folder, 'host'),
    listProjects: () => PROJECTS,
    name: (params.name as string | undefined) ?? 'Mac mini',
    host: { ports: () => [port], addresses: () => ADDRESSES },
  })
  record.service = running
  service = running
  record.hub = hub
  await running.start()
  await running.setSharing(true)
  running.setHostApi(api)
  running.startPairing()
  const { sharing } = running.getState()
  if (sharing.pairing === null || sharing.pairing === 'locked') {
    throw new Error('No pairing code shown.')
  }
  record.code = sharing.pairing.code
  const identity = JSON.parse(
    fs.readFileSync(path.join(folder, 'host', 'remote-identity.json'), 'utf8'),
  ) as { cert: string }
  const { certificateDer } = await import('../../../src/main/remote/certificate')
  record.fingerprint = fingerprintOf(certificateDer(identity.cert))
  hosts.set(id, record)
  return {
    id,
    port,
    code: record.code,
    fingerprint: record.fingerprint,
    name: 'Mac mini',
    addresses: ADDRESSES,
  }
}

function hostOf(params: Json): HostRecord {
  const record = hosts.get(params.host as string)
  if (record === undefined) throw new Error('unknown host')
  return record
}

async function handle(cmd: string, params: Json): Promise<Json> {
  switch (cmd) {
    case 'constants': {
      const remote = await import('../../../src/main/remote/remote-protocol')
      const pairing = await import('../../../src/main/remote/pairing')
      const sharedRemote = await import('../../../src/shared/remote')
      const relay = await import('../../../src/shared/relay')
      const chatView = await import('../../../src/shared/chat-view')
      return {
        PROTOCOL_VERSION: sharedRemote.REMOTE_PROTOCOL_VERSION,
        SESSION_PROTOCOL: remote.SESSION_PROTOCOL,
        PAIRING_PROTOCOL: pairing.PAIRING_PROTOCOL,
        MAX_SESSION_LINE: remote.MAX_SESSION_LINE,
        MAX_GREETING_LINE: remote.MAX_GREETING_LINE,
        GREETING_TIMEOUT_MS: remote.GREETING_TIMEOUT_MS,
        CALL_TIMEOUT_MS: remote.CALL_TIMEOUT_MS,
        PING_INTERVAL_MS: remote.PING_INTERVAL_MS,
        IDLE_TIMEOUT_MS: remote.IDLE_TIMEOUT_MS,
        MAX_NAME_LENGTH: pairing.MAX_NAME_LENGTH,
        MAX_LISTED: remote.MAX_LISTED,
        DEFAULT_REMOTE_PORT: sharedRemote.DEFAULT_REMOTE_PORT,
        DEFAULT_RELAY_PORT: relay.DEFAULT_RELAY_PORT,
        CHAT_VIEW_ROWS: chatView.CHAT_VIEW_ROWS,
        MAX_CHAT_VIEW_ROWS: chatView.MAX_CHAT_VIEW_ROWS,
        SHORT_TURN_MS: chatView.SHORT_TURN_MS,
        HOST_EVENTS: [...remote.HOST_EVENTS],
        UNTIMED_HOST_CALLS: [...remote.UNTIMED_HOST_CALLS],
        PLAN_MODES: [...chatView.PLAN_MODES],
      }
    }
    case 'host.start':
      return startHost(params)
    case 'host.state': {
      const record = hostOf(params)
      const state = record.service.getState()
      return JSON.parse(
        JSON.stringify({
          paired: state.paired,
          sharing: {
            on: state.sharing.on,
            status: state.sharing.status,
            pairing: state.sharing.pairing,
            relay: state.sharing.relay,
          },
          focused: record.focused,
          left: record.pairedLeft,
        }),
      )
    }
    case 'host.stop_pairing': {
      hostOf(params).service.stopPairing()
      return {}
    }
    case 'host.remove_paired': {
      hostOf(params).service.removePaired(params.id as string)
      return {}
    }
    case 'host.relay_on': {
      const record = hostOf(params)
      const relay = await startRelay({ port: await freePort() })
      record.relay = relay
      const ok = record.service.setRelay(`127.0.0.1:${relay.port}`)
      const deadline = Date.now() + 5_000
      while (record.service.getState().sharing.relay?.connection !== 'connected') {
        if (Date.now() > deadline) throw new Error('relay did not connect')
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      return { host: '127.0.0.1', port: relay.port, ok }
    }
    case 'host.pairing_link': {
      const record = hostOf(params)
      const { pairing } = record.service.getState().sharing
      if (pairing === null || pairing === 'locked') throw new Error('no pairing')
      return { link: pairing.link, code: pairing.code }
    }
    case 'host.take': {
      hostOf(params).hub.take(params.sessionId as string, params.events as ChatViewEvent[])
      return {}
    }
    case 'host.calls': {
      const record = hostOf(params)
      return JSON.parse(
        JSON.stringify({ ...record.calls, focused: record.focused, left: record.pairedLeft }),
      )
    }
    case 'host.verify_cert': {
      const der = Buffer.from(params.derBase64 as string, 'base64')
      const x509 = new crypto.X509Certificate(der)
      return {
        subject: x509.subject,
        validTo: x509.validTo,
        selfSigned: x509.verify(x509.publicKey),
        fingerprint: crypto.createHash('sha256').update(der).digest('hex'),
      }
    }
    case 'cpace.start': {
      const party = cpaceStart(
        Buffer.from(params.prsBase64 as string, 'base64'),
        Buffer.from(params.ciBase64 as string, 'base64'),
        Buffer.from(params.sidBase64 as string, 'base64'),
      )
      const id = `p${++nextParty}`
      parties.set(id, party)
      return { id, shareBase64: party.share.toString('base64') }
    }
    case 'cpace.finish': {
      const party = parties.get(params.id as string)
      if (party === undefined) throw new Error('unknown party')
      const secret = party.secretWith(Buffer.from(params.otherShareBase64 as string, 'base64'))
      const key = cpaceKey(
        secret,
        {
          share: Buffer.from(params.initiatorShareBase64 as string, 'base64'),
          ad: Buffer.from(params.initiatorAdBase64 as string, 'base64'),
        },
        {
          share: Buffer.from(params.responderShareBase64 as string, 'base64'),
          ad: Buffer.from(params.responderAdBase64 as string, 'base64'),
        },
        Buffer.from(params.sidBase64 as string, 'base64'),
      )
      return {
        secretBase64: secret.toString('base64'),
        keyBase64: key.toString('base64'),
      }
    }
    case 'host.shutdown': {
      const record = hostOf(params)
      await record.service.stop()
      if (record.relay !== null) await record.relay.close()
      await removeTestFolder(record.folder)
      hosts.delete(params.host as string)
      return {}
    }
    case 'shutdown_all': {
      for (const [id, record] of hosts) {
        await record.service.stop()
        if (record.relay !== null) await record.relay.close()
        await removeTestFolder(record.folder)
        hosts.delete(id)
      }
      return {}
    }
    default:
      throw new Error(`unknown command ${cmd}`)
  }
}

const rl = readline.createInterface({ input: process.stdin })
rl.on('line', (line) => {
  if (line.trim() === '') return
  let message: { id: number; cmd: string; params?: Json }
  try {
    message = JSON.parse(line) as { id: number; cmd: string; params?: Json }
  } catch {
    return
  }
  void handle(message.cmd, message.params ?? {})
    .then((result) => {
      process.stdout.write(`${JSON.stringify({ id: message.id, ok: true, result })}\n`)
    })
    .catch((error: unknown) => {
      process.stdout.write(
        `${JSON.stringify({ id: message.id, ok: false, error: String(error instanceof Error ? error.message : error) })}\n`,
      )
    })
})
rl.on('close', () => {
  void handle('shutdown_all', {}).finally(() => process.exit(0))
})
