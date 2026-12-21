import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { IPty } from 'node-pty'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HootClient } from '../cli/client'
import { ptyHostSocketPath, readPtyHostState } from '../main/pty/address'
import { PtyHostClient } from '../main/pty/pty-host-client'
import { removeTestFolder } from '../main/test-support'
import type { HookEventReport } from '../shared/hoot-cli'
import {
  PTY_PROTOCOL_VERSION,
  type PtySessionMetadata,
  type PtySessionRecord,
} from '../shared/pty-protocol'
import { PtyHostDaemon, type PtyFactory, type PtyHostDaemonOptions } from './daemon'
import { readNdjson, writeNdjson } from './ndjson-stream'
import { deserializeRpcMessage } from './rpc-errors'
import { TerminalScreen } from './terminal-screen'

class FakePty {
  pid: number
  process = 'zsh'
  written: string[] = []
  resized: Array<[number, number]> = []
  killedSignals: string[] = []
  private readonly dataListeners = new Set<(data: string) => void>()
  private readonly exitListeners = new Set<(event: { exitCode: number; signal?: number }) => void>()

  constructor(pid: number) {
    this.pid = pid
  }

  onData(listener: (data: string) => void) {
    this.dataListeners.add(listener)
    return { dispose: () => this.dataListeners.delete(listener) }
  }

  onExit(listener: (event: { exitCode: number; signal?: number }) => void) {
    this.exitListeners.add(listener)
    return { dispose: () => this.exitListeners.delete(listener) }
  }

  write(data: string): void {
    this.written.push(data)
  }

  resize(cols: number, rows: number): void {
    this.resized.push([cols, rows])
  }

  /** Ends, as a program does that the signal ends. */
  kill(signal?: string): void {
    this.killedSignals.push(signal ?? 'SIGTERM')
    setTimeout(() => this.emitExit(0, 1))
  }

  emitData(data: string): void {
    for (const listener of this.dataListeners) listener(data)
  }

  emitExit(exitCode: number, signal = 0): void {
    for (const listener of this.exitListeners) listener({ exitCode, signal })
  }
}

function makeFakePtyFactory() {
  let nextPid = 4_000
  const spawned: Array<{
    file: string
    args: string[]
    env: Record<string, string | undefined>
    pty: FakePty
  }> = []
  const factory: PtyFactory = {
    spawn(file, args, options) {
      const pty = new FakePty(nextPid++)
      spawned.push({ file, args, env: options.env, pty })
      return pty as unknown as IPty
    },
  }
  return { factory, spawned }
}

function sampleMeta(overrides: Partial<PtySessionMetadata> = {}): PtySessionMetadata {
  return {
    projectRoot: '/work/project',
    worktreePath: null,
    chatId: null,
    savedSessionId: null,
    toolId: 'claude',
    providerId: null,
    issueId: null,
    customName: null,
    createdAt: 123_456,
    resourcesKey: null,
    ...overrides,
  }
}

/** The secret of the daemons the tests start themselves. */
const TOKEN = 'test-secret'

/** The daemon `pnpm build` makes, which the test of a real daemon process runs. */
const builtDaemon = path.resolve(import.meta.dirname, '../../dist-electron/pty-host/index.js')

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

let tempDir: string
let socketPath: string
let statePath: string
let daemons: PtyHostDaemon[]
let clients: PtyHostClient[]

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-pty-daemon-'))
  socketPath = ptyHostSocketPath(path.join(tempDir, randomUUID()))
  statePath = path.join(tempDir, 'pty-host.json')
  daemons = []
  clients = []
})

afterEach(async () => {
  for (const client of clients) {
    await client.detach().catch(() => {})
  }
  for (const daemon of daemons) {
    await daemon.stop(true).catch(() => {})
  }
  await removeTestFolder(tempDir)
})

/** A daemon in the test's folder, with fake sessions, which the test starts. */
function makeDaemon(
  options: Partial<PtyHostDaemonOptions> & Pick<PtyHostDaemonOptions, 'pty'>,
): PtyHostDaemon {
  const daemon = new PtyHostDaemon({
    socketPath,
    statePath,
    appVersion: '1.0.0',
    token: TOKEN,
    idleExitMs: 60_000,
    // Its sessions' pids are made up: they must reach no real process.
    endProcess: (child, signal) => child.kill(signal),
    ...options,
  })
  daemons.push(daemon)
  return daemon
}

function makeClient(appVersion = '1.0.0', runtimeKey: string | null = null): PtyHostClient {
  const client = new PtyHostClient({
    socketPath,
    statePath,
    appVersion,
    runtimeKey,
    resolveRuntime: async () => ({
      executable: process.execPath,
      modulePath: builtDaemon,
      runAsNode: false,
      runtimeKey,
    }),
    cwd: tempDir,
    reconnectMs: 300,
  })
  clients.push(client)
  return client
}

/**
 * Attaches `client` to the daemon that listens, and gives the sessions it
 * holds; `null` when none was adopted.
 */
async function attach(client: PtyHostClient): Promise<PtySessionRecord[] | null> {
  let records: PtySessionRecord[] | null = null
  const take = (attached: PtySessionRecord[]) => {
    records = attached
  }
  client.on('attached', take)
  try {
    return (await client.connectExisting()) ? records : null
  } finally {
    client.off('attached', take)
  }
}

/** A connection to the daemon as a program other than Hoot may open it, and what it is sent. */
async function rawConnection() {
  const socket = net.createConnection(socketPath)
  socket.on('error', () => {})
  await once(socket, 'connect')
  const received: unknown[] = []
  readNdjson(socket, (message) => received.push(message))
  const closed = once(socket, 'close').then(() => true)
  return { socket, received, closed }
}

const helloCall = { t: 'q', i: 'call-1', m: 'hello', a: [] }

const spawnRequest = (id: string, meta: PtySessionMetadata = sampleMeta()) => ({
  id,
  file: 'claude',
  args: [],
  cwd: '/work/project',
  env: {},
  cols: 80,
  rows: 24,
  reportProgram: false,
  meta,
})

/** The Stop of a turn after which a command runs on in the background, as hoot reports it. */
const atRest = (startedAt: number): HookEventReport => ({
  event: 'Stop',
  startedAt,
  subagent: false,
  turn: 'turn-1',
  backgroundTasks: ['shell'],
})

describe('TerminalScreen', () => {
  it('serializes styled output, scrollback, title, and monotonic sequence numbers', async () => {
    const screen = new TerminalScreen({ cols: 80, rows: 24 })
    try {
      const seq1 = screen.write('\x1b]0;Working on auth\x07\x1b[32mhello\x1b[0m\r\n')
      const seq2 = screen.write('second line')
      expect(seq1).toBe(1)
      expect(seq2).toBe(2)

      const snap = await screen.snapshot()
      expect(snap.seq).toBe(2)
      expect(snap.cols).toBe(80)
      expect(snap.rows).toBe(24)
      expect(snap.title).toBe('Working on auth')
      expect(snap.snapshot).toContain('hello')
      expect(snap.snapshot).toContain('second line')
      expect(snap.tail).toBe('')
    } finally {
      screen.dispose()
    }
  })

  it('gives the output it has not parsed yet as the tail of its snapshot', async () => {
    const screen = new TerminalScreen({ cols: 80, rows: 24 })
    try {
      screen.write('parsed\r\n')
      await screen.snapshot()
      const seq = screen.write('\x1b]0;Later\x07not parsed yet')
      const snap = await screen.snapshot(0)
      // Together they hold every chunk up to its sequence number, each once.
      expect(snap.seq).toBe(seq)
      expect(snap.snapshot).toContain('parsed')
      expect(snap.snapshot).not.toContain('not parsed yet')
      expect(snap.tail).toBe('\x1b]0;Later\x07not parsed yet')

      const later = await screen.snapshot()
      expect(later.tail).toBe('')
      expect(later.snapshot).toContain('not parsed yet')
      expect(later.title).toBe('Later')
    } finally {
      screen.dispose()
    }
  })

  it('keeps what the programs report of their status, and what they finished while no window had the session', async () => {
    let windowHasIt = true
    const screen = new TerminalScreen({ cols: 80, rows: 24, windowHasIt: () => windowHasIt })
    try {
      screen.write('\x1b]7501;state=working:app=claude-code\x1b\\')
      expect(await screen.snapshot()).toMatchObject({
        programStatus: { records: [{ id: null, state: 'working' }], shell: null },
        unread: false,
      })
      // A window that has the session says whether the user saw it finish.
      screen.write('\x1b]7501;state=done:app=claude-code\x1b\\')
      expect((await screen.snapshot()).unread).toBe(false)
      screen.noteUnread(true)
      expect((await screen.snapshot()).unread).toBe(true)
      screen.noteUnread(false)

      // Without one, no one sees it work and finish again.
      windowHasIt = false
      screen.write('\x1b]7501;state=working:app=claude-code\x1b\\')
      screen.write('\x1b]7501;state=done:app=claude-code\x1b\\')
      expect(await screen.snapshot()).toMatchObject({
        programStatus: { records: [{ id: null, state: 'done' }] },
        unread: true,
      })
    } finally {
      screen.dispose()
    }
  })

  it("takes in that the program's agent is at rest after what it wrote before, which a snapshot waits for", async () => {
    const screen = new TerminalScreen({ cols: 80, rows: 24, windowHasIt: () => false })
    try {
      const stoppedAt = Date.now()
      // As Claude Code ends a turn after which a command runs on in the background.
      screen.write('\x1b]7501;state=working:app=claude-code\x1b\\')
      screen.write('\x1b]7501;state=working:app=claude-code:id=bybgoe2wu\x1b\\')
      screen.write('\x1b]7501;state=working:app=claude-code\x1b\\')
      screen.agentRested(stoppedAt)
      expect(await screen.snapshot()).toMatchObject({
        programStatus: {
          records: [
            { id: 'bybgoe2wu', state: 'working' },
            { id: null, state: 'done' },
          ],
        },
        unread: true,
      })
      // Once it works again, news of a stop from long before changes nothing.
      screen.write('\x1b]7501;state=working:app=claude-code\x1b\\')
      screen.agentRested(stoppedAt - 60_000)
      expect((await screen.snapshot()).programStatus?.records).toContainEqual({
        id: null,
        state: 'working',
      })
    } finally {
      screen.dispose()
    }
  })

  it('drops what a program was doing once the shell has the foreground back, after what it wrote before', async () => {
    const screen = new TerminalScreen({ cols: 80, rows: 24 })
    try {
      screen.foregroundChanged('zsh')
      screen.foregroundChanged('codex')
      screen.write('\x1b]7501;state=working:app=codex\x1b\\')
      screen.foregroundChanged('zsh')
      expect((await screen.snapshot()).programStatus).toEqual({
        records: [],
        shell: 'zsh',
        since: expect.any(Number),
      })
    } finally {
      screen.dispose()
    }
  })

  it('emits VT query replies through onQueryReply when requested', async () => {
    const replies: string[] = []
    const screen = new TerminalScreen({
      cols: 80,
      rows: 24,
      onQueryReply: (data) => replies.push(data),
    })
    try {
      screen.write('\x1b[6n')
      await screen.snapshot()
      expect(replies.some((reply) => reply.startsWith('\x1b['))).toBe(true)
    } finally {
      screen.dispose()
    }
  })
})

describe('PtyHostDaemon & PtyHostClient', () => {
  it('keeps sessions running across client detach and restores snapshots, metadata, and live output on reconnect', async () => {
    const { factory, spawned } = makeFakePtyFactory()
    expect(await makeDaemon({ pty: factory }).start()).toBe(true)

    const first = makeClient('1.0.0')
    const pid = await first.spawn({
      ...spawnRequest('s1', sampleMeta({ toolId: 'claude', customName: 'Auth refactor' })),
      env: { PATH: '/usr/bin', ELECTRON_RUN_AS_NODE: '1' },
      cols: 100,
      rows: 30,
    })
    expect(pid).toBe(4_000)
    // ELECTRON_RUN_AS_NODE is stripped before spawning user sessions.
    expect(spawned[0]!.env.ELECTRON_RUN_AS_NODE).toBeUndefined()

    const firstChunks: string[] = []
    first.on('data', (_id, data) => firstChunks.push(data))
    spawned[0]!.pty.emitData('before close\r\n')
    await delay(30)
    expect(firstChunks).toEqual(['before close\r\n'])

    // First Hoot window closes / quits normally: detach without killing session.
    await first.detach()

    // Output and terminal queries arriving while Hoot is closed are still captured.
    spawned[0]!.pty.emitData('\x1b]0;◐ Building\x07while closed\r\n')
    spawned[0]!.pty.emitData('\x1b[6n')
    await delay(30)
    expect(spawned[0]!.pty.written.some((entry) => entry.startsWith('\x1b['))).toBe(true)

    // Updated Hoot opens and reconnects to the existing daemon.
    const second = makeClient('1.1.0')
    const adopted = await attach(second)
    expect(adopted).toHaveLength(1)
    expect(adopted![0]).toMatchObject({
      id: 's1',
      pid: 4_000,
      status: 'running',
      title: '◐ Building',
      cols: 100,
      rows: 30,
      meta: expect.objectContaining({ customName: 'Auth refactor', toolId: 'claude' }),
    })
    expect(second.getStatus(1, 1)).toEqual({
      running: true,
      pid: process.pid,
      appVersion: '1.0.0',
      outdated: true,
      runningSessions: 1,
      totalSessions: 1,
    })
    expect(second.supports('snapshot')).toBe(true)

    const snap = await second.snapshot('s1')
    expect(snap).not.toBeNull()
    expect(snap!.snapshot + snap!.tail).toContain('before close')
    expect(snap!.snapshot + snap!.tail).toContain('while closed')
    expect(snap!.title).toBe('◐ Building')

    // Live output resumes on the newly attached client.
    const secondChunks: Array<[string, number | undefined]> = []
    second.on('data', (_id, data, seq) => secondChunks.push([data, seq]))
    spawned[0]!.pty.emitData('after reopen\r\n')
    await delay(30)
    expect(secondChunks).toHaveLength(1)
    expect(secondChunks[0]![0]).toBe('after reopen\r\n')
    expect(secondChunks[0]![1]).toBeGreaterThan(snap!.seq)
  })

  it('gives a window that takes a session over what its program reported, and whether it finished something unseen', async () => {
    const { factory, spawned } = makeFakePtyFactory()
    expect(await makeDaemon({ pty: factory }).start()).toBe(true)

    const first = makeClient('1.0.0')
    await first.spawn(spawnRequest('working'))
    await first.spawn(spawnRequest('finishing'))
    for (const session of spawned)
      session.pty.emitData('\x1b]7501;state=working:app=claude-code\x1b\\')
    await delay(30)
    expect(first.supports('noteUnread')).toBe(true)

    // Hoot quits to update while both work; one finishes before Hoot is back.
    await first.detach()
    spawned[1]!.pty.emitData('\x1b]7501;state=done:app=claude-code\x1b\\')
    await delay(30)

    const second = makeClient('1.1.0')
    expect(await attach(second)).toHaveLength(2)
    expect(await second.snapshot('working')).toMatchObject({
      programStatus: { records: [{ id: null, state: 'working' }], shell: null },
      unread: false,
    })
    expect(await second.snapshot('finishing')).toMatchObject({
      programStatus: { records: [{ id: null, state: 'done' }], shell: null },
      unread: true,
    })

    // The window that has them now says what the user has seen.
    second.noteUnread('finishing', false)
    spawned[0]!.pty.emitData('\x1b]7501;state=done:app=claude-code\x1b\\')
    await delay(30)
    expect((await second.snapshot('finishing'))!.unread).toBe(false)
    expect((await second.snapshot('working'))!.unread).toBe(false)
  })

  // Windows tells no foreground program.
  it.skipIf(process.platform === 'win32')(
    'follows the program in the foreground by the name the windows have of it, so that the shell ends what a program reported',
    async () => {
      const { factory, spawned } = makeFakePtyFactory()
      const named: PtyFactory = {
        spawn(file, args, options) {
          const pty = factory.spawn(file, args, options)
          // As node-pty names it until the shell runs.
          ;(pty as unknown as FakePty).process = file
          return pty
        },
      }
      expect(await makeDaemon({ pty: named }).start()).toBe(true)
      const client = makeClient()
      const programs: string[] = []
      client.on('program', (_id, name) => programs.push(name))
      await client.spawn({
        ...spawnRequest('shell', sampleMeta({ toolId: 'shell' })),
        file: '/bin/zsh',
        reportProgram: true,
      })
      const { pty } = spawned[0]!
      await expect.poll(() => programs).toEqual(['/bin/zsh'])
      pty.process = 'zsh'
      await expect.poll(() => programs).toEqual(['/bin/zsh', 'zsh'])

      // A program reports that it works, and ends without saying more.
      pty.process = 'codex'
      await expect.poll(() => programs).toHaveLength(3)
      pty.emitData('\x1b]7501;state=working:app=codex\x1b\\')
      pty.process = 'zsh'
      await expect.poll(() => programs).toHaveLength(4)
      expect((await client.snapshot('shell'))!.programStatus).toEqual({
        records: [],
        shell: 'zsh',
        since: expect.any(Number),
      })
    },
  )

  it('answers only a client that sends the secret it noted, and takes hook events from any', async () => {
    const { factory } = makeFakePtyFactory()
    await makeDaemon({ pty: factory }).start()
    expect(readPtyHostState(statePath)).toEqual({
      pid: process.pid,
      protocolVersion: PTY_PROTOCOL_VERSION,
      runtimeKey: null,
      token: TOKEN,
    })

    // Without the secret, or with another, it hangs up at once.
    for (const first of [helloCall, { type: 'hoot-auth', token: 'guessed' }]) {
      const { socket, received, closed } = await rawConnection()
      writeNdjson(socket, first)
      writeNdjson(socket, helloCall)
      expect(await closed).toBe(true)
      expect(received).toEqual([])
    }

    const { socket, received } = await rawConnection()
    writeNdjson(socket, { type: 'hoot-auth', token: TOKEN })
    writeNdjson(socket, helloCall)
    await expect.poll(() => received).toHaveLength(1)
    expect(received[0]).toMatchObject({
      t: 's',
      i: 'call-1',
      r: { protocolVersion: PTY_PROTOCOL_VERSION, functions: expect.arrayContaining(['attach']) },
    })
    socket.destroy()

    // A session's hook needs no secret, and can do nothing else.
    const hook = await rawConnection()
    writeNdjson(hook.socket, {
      type: 'hoot-hook',
      sessionId: 'unknown',
      report: { event: 'Stop', startedAt: 1, subagent: false, turn: 't' },
    })
    expect(await hook.closed).toBe(true)
    expect(hook.received).toEqual([{ ok: false, message: 'No such session.' }])
  })

  // Windows has no such modes.
  it.skipIf(process.platform === 'win32')(
    'notes its secret in a file only the user can read',
    async () => {
      const { factory } = makeFakePtyFactory()
      await makeDaemon({ pty: factory }).start()
      expect(fs.statSync(statePath).mode & 0o777).toBe(0o600)
    },
  )

  it('buffers hook events from hoot CLI fallback while Hoot is closed and drains them on attach', async () => {
    const { factory } = makeFakePtyFactory()
    await makeDaemon({ pty: factory }).start()

    const first = makeClient('1.0.0')
    await first.spawn(spawnRequest('s-hook'))
    await first.detach()

    // Main HootServer socket is missing (app is closed), so HootClient falls back to daemonSocket.
    const deadMainSocket = ptyHostSocketPath(path.join(tempDir, 'dead-main'))
    const cli = new HootClient(deadMainSocket, 's-hook', socketPath)
    const report: HookEventReport = {
      event: 'PermissionRequest',
      startedAt: 5_000,
      subagent: false,
      turn: 'turn-1',
      conversationId: 'conv-42',
    }
    expect(await cli.reportHookEvent(report)).toEqual({ ok: true })

    // Reconnecting drains the buffered hook event cleanly.
    const second = makeClient('1.0.0')
    const adopted = await attach(second)
    expect(adopted?.[0]?.bufferedHookEvents).toEqual([report])
    await second.detach()

    // Subsequent attach sees an empty buffer (drained once).
    const third = makeClient('1.0.0')
    const again = await attach(third)
    expect(again?.[0]?.bufferedHookEvents).toEqual([])
  })

  it("keeps that a session's agent is at rest, as its hook tells while Hoot is closed or Hoot passes on", async () => {
    const { factory, spawned } = makeFakePtyFactory()
    await makeDaemon({ pty: factory }).start()
    const first = makeClient('1.0.0')
    await first.spawn(spawnRequest('closed'))
    await first.spawn(spawnRequest('open'))
    const working = '\x1b]7501;state=working:app=claude-code\x1b\\'

    // While Hoot is open, Hoot passes it on.
    spawned[1]!.pty.emitData(working)
    await delay(30)
    expect(first.supports('agentRested')).toBe(true)
    first.agentRested('open', Date.now())
    expect((await first.snapshot('open'))!.programStatus?.records).toEqual([
      { id: null, state: 'done' },
    ])

    // While it is closed, the daemon takes it from the hook itself.
    await first.detach()
    spawned[0]!.pty.emitData(working)
    await delay(30)
    const deadMainSocket = ptyHostSocketPath(path.join(tempDir, 'dead-main'))
    const cli = new HootClient(deadMainSocket, 'closed', socketPath)
    expect(await cli.reportHookEvent(atRest(Date.now()))).toEqual({ ok: true })

    const second = makeClient('1.0.0')
    expect(await attach(second)).toHaveLength(2)
    expect(await second.snapshot('closed')).toMatchObject({
      programStatus: { records: [{ id: null, state: 'done' }] },
      unread: true,
    })
  })

  it('cleans up session temporary files on exit even while no Hoot window is attached', async () => {
    const { factory, spawned } = makeFakePtyFactory()
    await makeDaemon({ pty: factory }).start()

    const settingsFile = path.join(tempDir, 'claude-settings.json')
    fs.writeFileSync(settingsFile, '{}')

    const client = makeClient('1.0.0')
    await client.spawn({ ...spawnRequest('s-clean'), cwd: tempDir, cleanupPaths: [settingsFile] })
    await client.detach()

    expect(fs.existsSync(settingsFile)).toBe(true)
    spawned[0]!.pty.emitExit(0, 0)
    expect(fs.existsSync(settingsFile)).toBe(false)
  })

  it('retires an outdated idle daemon on connectExisting instead of adopting it', async () => {
    const { factory } = makeFakePtyFactory()
    let stopped = false
    await makeDaemon({
      pty: factory,
      onStopped: () => {
        stopped = true
      },
    }).start()

    const newer = makeClient('2.0.0')
    expect(await attach(newer)).toBeNull()
    expect(newer.getStatus(0, 0).running).toBe(false)
    await expect.poll(() => stopped).toBe(true)
  })

  it('exits a while after the last session ended without a Hoot to show it, not while one runs', async () => {
    const { factory, spawned } = makeFakePtyFactory()
    let stopped = false
    await makeDaemon({
      pty: factory,
      orphanExitMs: 50,
      onStopped: () => {
        stopped = true
      },
    }).start()
    const client = makeClient()
    await client.spawn(spawnRequest('s1'))
    await client.detach()

    await delay(150)
    expect(stopped).toBe(false)
    spawned[0]!.pty.emitExit(1, 0)
    await expect.poll(() => stopped).toBe(true)
  })

  it('attaches again when the connection fails while the daemon runs on', async () => {
    const { factory } = makeFakePtyFactory()
    await makeDaemon({ pty: factory }).start()
    const client = makeClient()
    await client.spawn(spawnRequest('s1'))
    const exits: Array<[number, boolean]> = []
    client.on('host-exit', (code, expected) => exits.push([code, expected]))
    const reattached = new Promise<PtySessionRecord[]>((resolve) =>
      client.once('attached', resolve),
    )

    // Another client takes its place, which the daemon allows one of, then goes.
    const { socket, received } = await rawConnection()
    writeNdjson(socket, { type: 'hoot-auth', token: TOKEN })
    writeNdjson(socket, { t: 'q', i: 'call-1', m: 'attach', a: [] })
    await expect.poll(() => received).toHaveLength(1)
    socket.destroy()

    expect((await reattached).map((record) => record.id)).toEqual(['s1'])
    expect(client.getStatus(1, 1).running).toBe(true)
    expect(exits).toEqual([])
  })

  it('takes the daemon for gone once it cannot be reached again', async () => {
    const { factory } = makeFakePtyFactory()
    const daemon = makeDaemon({ pty: factory })
    await daemon.start()
    const client = makeClient()
    await client.spawn(spawnRequest('s1'))
    const exited = new Promise<[number, boolean]>((resolve) =>
      client.once('host-exit', (code, expected) => resolve([code, expected])),
    )
    await daemon.stop(true)
    expect(await exited).toEqual([1, false])
    expect(client.getStatus(0, 0).running).toBe(false)
  })

  it('gives Hoot the reason a session could not start', async () => {
    const factory: PtyFactory = {
      spawn() {
        throw new Error('posix_spawn failed: No such file or directory')
      },
    }
    await makeDaemon({ pty: factory }).start()
    const failed = makeClient().spawn(spawnRequest('s1'))
    await expect(failed).rejects.toBeInstanceOf(Error)
    await expect(failed).rejects.toThrow('posix_spawn failed: No such file or directory')
  })

  it('says so when a daemon of an earlier Hoot gives no reason', () => {
    // How that daemon answered a call that failed.
    const reply = deserializeRpcMessage({ t: 's', i: 'call-1', e: {} }) as { e: unknown }
    expect(reply.e).toEqual(new Error('The terminal host did not say what went wrong.'))
  })

  it.skipIf(!fs.existsSync(builtDaemon))(
    'spawns a real detached pty-host process that survives client detach and reconnects',
    async () => {
      const first = makeClient('1.0.0')
      // Simulate xterm.js answering ConPTY's initial DA1 query (\x1b[c) on Windows.
      first.on('data', (id, data) => {
        if (data.includes('\x1b[c')) first.write(id, '\x1b[?1;2c', false)
      })
      const second = makeClient('1.0.0')
      try {
        await first.spawn({
          ...spawnRequest('real-1', sampleMeta({ toolId: 'shell' })),
          file: process.execPath,
          args: ['-e', "console.log('DETACHED_OK'); setInterval(() => {}, 1000)"],
          cwd: tempDir,
          env: { ...process.env } as Record<string, string>,
        })

        // Wait for initial output to be written to the headless screen.
        await expect
          .poll(async () => {
            const snap = await first.snapshot('real-1')
            return (snap?.snapshot ?? '') + (snap?.tail ?? '')
          })
          .toContain('DETACHED_OK')

        const daemonPid = first.pid
        expect(daemonPid).toBeGreaterThan(0)
        expect(readPtyHostState(statePath)?.pid).toBe(daemonPid)

        // Detach first client and reconnect with a brand new client.
        await first.detach()
        const restored = await attach(second)
        expect(restored).toHaveLength(1)
        expect(restored![0]!.id).toBe('real-1')
        expect(restored![0]!.status).toBe('running')
        expect(second.pid).toBe(daemonPid)

        const snap = await second.snapshot('real-1')
        expect(snap!.snapshot + snap!.tail).toContain('DETACHED_OK')
      } finally {
        await second.stop().catch(() => {})
        await first.stop().catch(() => {})
      }
      expect(second.getStatus(0, 0).running).toBe(false)
    },
    30_000,
  )
})

/** Hoot's server for hoot, which answers hook events as `answer` does. */
async function mainServer(answer: (response: http.ServerResponse) => void) {
  const address = ptyHostSocketPath(path.join(tempDir, randomUUID()))
  const requests: string[] = []
  const server = http.createServer((request, response) => {
    requests.push(request.url ?? '')
    request.resume()
    answer(response)
  })
  await new Promise<void>((resolve) => server.listen(address, resolve))
  return {
    address,
    requests,
    close: () => {
      server.closeAllConnections()
      return new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

/** A daemon that holds `s1`, detached from Hoot, which keeps the events of its hooks. */
async function daemonWithSession() {
  const { factory } = makeFakePtyFactory()
  await makeDaemon({ pty: factory }).start()
  const client = makeClient()
  await client.spawn(spawnRequest('s1'))
  await client.detach()
  const kept = async () => {
    const again = makeClient()
    const records = await attach(again)
    await again.detach()
    return records?.[0]?.bufferedHookEvents
  }
  return { kept }
}

describe('HootClient hook events', () => {
  const report: HookEventReport = { event: 'Stop', startedAt: 1, subagent: false, turn: 't' }

  it('gives the event to the daemon when Hoot does not know the session', async () => {
    const { kept } = await daemonWithSession()
    const main = await mainServer((response) => {
      response.statusCode = 404
      response.end(JSON.stringify({ ok: false, message: 'No such session.' }))
    })
    try {
      const cli = new HootClient(main.address, 's1', socketPath)
      expect(await cli.reportHookEvent(report)).toEqual({ ok: true })
      expect(main.requests).toEqual(['/hook-events'])
      expect(await kept()).toEqual([report])
    } finally {
      await main.close()
    }
  })

  it('keeps Hoot’s answer when the daemon does not know the session either', async () => {
    const main = await mainServer((response) => {
      response.statusCode = 404
      response.end(JSON.stringify({ ok: false, message: 'No such session.' }))
    })
    try {
      const cli = new HootClient(main.address, 's1', socketPath)
      expect(await cli.reportHookEvent(report)).toEqual({ ok: false, message: 'No such session.' })
    } finally {
      await main.close()
    }
  })

  it('does not give the event to the daemon too when Hoot was only slow to answer', async () => {
    const { kept } = await daemonWithSession()
    // Answers only once the client gave up.
    const main = await mainServer(() => {})
    try {
      const cli = new HootClient(main.address, 's1', socketPath)
      await expect(cli.reportHookEvent(report)).rejects.toThrow('Hoot did not answer in time.')
      expect(await kept()).toEqual([])
    } finally {
      await main.close()
    }
  }, 15_000)
})
