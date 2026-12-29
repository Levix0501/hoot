import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import type { HookEvent, HookEventReport } from '../../shared/hoot-cli'
import type { PtySessionMetadata, PtySessionRecord } from '../../shared/pty-protocol'
import type { SessionInfo } from '../../shared/session'
import type { AgentLaunch, ChatLaunch, SentIssue } from './launch'
import {
  SessionError,
  SessionManager,
  signalName,
  type PtyHost,
  type SessionLaunch,
} from './session-manager'

class FakeHost extends EventEmitter implements PtyHost {
  spawned: Array<Parameters<PtyHost['spawn']>[0]> = []
  written: Array<[string, string, boolean]> = []
  resized: Array<[string, number, number]> = []
  killed: Array<[string, string]> = []
  nextPid = 100
  failSpawn: Error | null = null
  /** Exit the process as soon as it receives this signal. */
  exitOn: string | null = 'SIGHUP'

  async spawn(request: Parameters<PtyHost['spawn']>[0]): Promise<number> {
    if (this.failSpawn) throw this.failSpawn
    this.spawned.push(request)
    return this.nextPid++
  }
  write(id: string, data: string, binary: boolean): void {
    this.written.push([id, data, binary])
  }
  resize(id: string, cols: number, rows: number): void {
    this.resized.push([id, cols, rows])
  }
  kill(id: string, signal: string): void {
    this.killed.push([id, signal])
    if (signal === this.exitOn || signal === 'SIGKILL') {
      setTimeout(() => this.emit('exit', id, 0, signal === 'SIGKILL' ? 9 : 1), 1)
    }
  }
  remove?: (id: string) => void
  updateMeta?: PtyHost['updateMeta']
  noteUnread?: PtyHost['noteUnread']
  agentRested?: PtyHost['agentRested']
  snapshot?: PtyHost['snapshot']
}

function setup(
  options: {
    killTimeoutMs?: number
    resolveLaunch?: (
      toolId: string,
      cwd: string,
      issue: SentIssue | null,
      chat: ChatLaunch | null,
      agent: AgentLaunch | null,
      sessionId: string,
      projectRoot: string,
    ) => Promise<SessionLaunch>
  } = {},
) {
  const host = new FakeHost()
  const signals: Array<[number, string]> = []
  const manager = new SessionManager({
    host,
    resolveLaunch:
      options.resolveLaunch ??
      (async (toolId) => ({
        file: toolId === 'shell' ? '/bin/zsh' : toolId,
        args: toolId === 'shell' ? ['-l'] : [],
        env: { PATH: '/bin' },
      })),
    signalProcessGroup: (pid, signal) => signals.push([pid, signal]),
    killTimeoutMs: options.killTimeoutMs ?? 50,
  })
  const updates: SessionInfo[] = []
  manager.on('updated', (session) => updates.push(session))
  return { host, manager, updates, signals }
}

const request = (
  id: string,
  toolId: 'shell' | 'claude' | 'codex' | 'opencode' | 'pi' = 'shell',
  projectRoot = '/work/project',
  worktreePath: string | null = null,
  issueId: number | null = null,
) => ({
  id,
  projectRoot,
  worktreePath,
  toolId,
  issueId,
  cols: 80,
  rows: 24,
})

/** A launch that resolves only when `release` is called. */
function pendingLaunch() {
  const { promise: launched, resolve: release } = Promise.withResolvers<void>()
  return {
    release,
    resolveLaunch: async (toolId: string): Promise<SessionLaunch> => {
      await launched
      return { file: toolId, args: [], env: {} }
    },
  }
}

/**
 * Launches for the sessions s1, s2 and s3, started in that order, whose
 * cleanup counts its runs per session. They can be held back, and their
 * cleanup can fail.
 */
function cleanedLaunches(options: { held?: Promise<void>; failing?: boolean } = {}) {
  const runs = new Map<string, number>()
  let next = 0
  const ids = ['s1', 's2', 's3']
  return {
    runs,
    resolveLaunch: async (toolId: string): Promise<SessionLaunch> => {
      const id = ids[next++]
      await options.held
      return {
        file: toolId,
        args: [],
        env: {},
        cleanup: () => {
          runs.set(id, (runs.get(id) ?? 0) + 1)
          if (options.failing) throw new Error('EACCES')
        },
      }
    },
  }
}

/** A report of an event of a hook of a session's Claude Code. */
const report = (event: HookEvent, subagent = false): HookEventReport => ({
  event,
  startedAt: 1_000,
  subagent,
  turn: 't1',
})

/** A session the background pty host holds as Hoot attaches to it. */
const daemonSession = (
  id: string,
  change: Partial<Omit<PtySessionRecord, 'meta'>> & { meta?: Partial<PtySessionMetadata> } = {},
): PtySessionRecord => ({
  id,
  pid: 500,
  status: 'running',
  exit: null,
  program: null,
  title: '',
  cols: 80,
  rows: 24,
  bufferedHookEvents: [],
  cleanupPaths: [],
  ...change,
  meta: {
    projectRoot: '/work/project',
    worktreePath: null,
    chatId: null,
    savedSessionId: null,
    toolId: 'claude',
    providerId: null,
    issueId: null,
    customName: null,
    createdAt: 10_000,
    resourcesKey: null,
    ...change.meta,
  },
})

describe('SessionManager', () => {
  it('starts a session in the project root with the launch command', async () => {
    const { host, manager } = setup()
    const session = await manager.start(request('s1', 'claude'))
    expect(session).toEqual({
      id: 's1',
      projectRoot: '/work/project',
      worktreePath: null,
      savedSessionId: null,
      toolId: 'claude',
      providerId: null,
      issueId: null,
      status: 'running',
      exit: null,
      program: null,
    })
    expect(host.spawned[0]).toMatchObject({
      file: 'claude',
      args: [],
      cwd: '/work/project',
      cols: 80,
      rows: 24,
      reportProgram: false,
      // A Hoot that still has chats, back in place of this one, counts on the chat's id.
      meta: { projectRoot: '/work/project', worktreePath: null, chatId: null },
    })
    expect(manager.hasRunningSession()).toBe(true)
    expect(manager.isRunningIn('/work/project')).toBe(true)
    expect(manager.isRunningIn('/work/other')).toBe(false)
  })

  it('records the provider its agent runs on, and the one it goes on with', async () => {
    const seen: Array<AgentLaunch | null> = []
    const { manager, updates } = setup({
      resolveLaunch: async (toolId, _cwd, _issue, _chat, agent) => {
        seen.push(agent)
        return { file: toolId, args: [], env: { PATH: '/bin' } }
      },
    })
    const agent: AgentLaunch = {
      settings: { enabled: true, model: 'kimi-k3.1-pro', effort: null, extraArgs: [] },
      provider: {
        id: 'p-kimi',
        name: 'Kimi',
        presetId: 'kimi',
        planId: null,
        apiKey: 'sk-kimi',
        keyHeader: 'bearer',
        urls: { anthropic: 'https://api.moonshot.cn/anthropic' },
        models: ['kimi-k3.1-pro'],
        cloud: null,
        own: null,
      },
    }
    const session = await manager.start(request('s1', 'opencode'), null, null, agent)
    expect(seen).toEqual([agent])
    expect(session.providerId).toBe('p-kimi')
    manager.setProvider('s1', 'opencode-free')
    manager.setProvider('s1', 'opencode-free')
    expect(updates.map((update) => update.providerId)).toEqual(['p-kimi', 'opencode-free'])
    expect(manager.list()[0]?.providerId).toBe('opencode-free')
  })

  it('knows the server of Hoot’s an OpenCode session is attached to, and has the host keep it', async () => {
    const openCodeServer = { url: 'http://127.0.0.1:4321', password: 'p', conversation: 'ses_one' }
    const { host, manager } = setup({
      resolveLaunch: async (toolId) => ({ file: toolId, args: [], env: {}, openCodeServer }),
    })
    const started = await manager.start(request('s1', 'opencode'))
    expect(started).toMatchObject({ chatView: true })
    // The window has no use for its password.
    expect(JSON.stringify([started, manager.list()])).not.toContain('4321')
    expect(manager.openCodeServerOf('s1')).toEqual(openCodeServer)
    expect(host.spawned[0]?.meta).toMatchObject({ openCodeServer })

    const next = setup().manager
    const { added } = next.restore([
      daemonSession('s1', { meta: { toolId: 'opencode', openCodeServer } }),
      daemonSession('s2', { meta: { toolId: 'opencode' } }),
    ])
    expect(added.map(({ chatView }) => chatView)).toEqual([true, undefined])
    expect(next.openCodeServerOf('s1')).toEqual(openCodeServer)
    expect(next.openCodeServerOf('s2')).toBeNull()
  })

  it('knows the server of a Codex session that has one, and has the host keep it', async () => {
    const codexServer = { socket: '/tmp/s1.sock', skipsPermissions: true }
    const { host, manager, updates } = setup({
      resolveLaunch: async (toolId) => ({
        file: toolId,
        args: [],
        env: {},
        ...(toolId === 'codex' && { codexServer }),
      }),
    })
    expect(await manager.start(request('s1', 'codex'))).toMatchObject({ chatView: true })
    expect(updates.at(-1)).toMatchObject({ id: 's1', chatView: true })
    expect(manager.codexServerOf('s1')).toEqual(codexServer)
    expect(host.spawned[0]?.meta).toMatchObject({ codexServer })
    expect(await manager.start(request('s2', 'claude'))).not.toHaveProperty('chatView')
    expect(host.spawned[1]?.meta).not.toHaveProperty('codexServer')
    expect([manager.codexServerOf('s2'), manager.codexServerOf('s3')]).toEqual([null, null])

    // As Hoot starts again and attaches to the host.
    const next = setup().manager
    const { added } = next.restore([
      daemonSession('s1', { meta: { toolId: 'codex', codexServer } }),
      daemonSession('s4', { meta: { toolId: 'codex' } }),
    ])
    expect(added.map(({ chatView }) => chatView)).toEqual([true, undefined])
    expect(next.codexServerOf('s1')).toEqual(codexServer)
    expect(next.codexServerOf('s4')).toBeNull()
  })

  it('knows that a Pi session can be shown as a chat, and has the host keep it', async () => {
    const { host, manager } = setup({
      resolveLaunch: async (toolId) => ({ file: toolId, args: [], env: {}, chatView: true }),
    })
    expect(await manager.start(request('s1', 'pi'))).toMatchObject({ chatView: true })
    expect(host.spawned[0]?.meta).toMatchObject({ chatView: true })

    // Not one an earlier Hoot started.
    const { added } = setup().manager.restore([
      daemonSession('s1', { meta: { toolId: 'pi', chatView: true } }),
      daemonSession('s2', { meta: { toolId: 'pi' } }),
    ])
    expect(added.map(({ chatView }) => chatView)).toEqual([true, undefined])
  })

  it('runs any number of sessions at once, in the same project and in others', async () => {
    const { host, manager } = setup()
    for (let index = 1; index <= 12; index++) await manager.start(request(`g${index}`))
    await manager.start(request('h1', 'claude', '/work/other'))
    expect(host.spawned).toHaveLength(13)
    expect(manager.runningCount()).toBe(13)
    expect(manager.list().map((session) => session.id)).toEqual([
      ...Array.from({ length: 12 }, (_, index) => `g${index + 1}`),
      'h1',
    ])
    expect(manager.isRunningIn('/work/other')).toBe(true)
    await expect(manager.start(request('h1'))).rejects.toBeInstanceOf(SessionError)
  })

  it("tells a tool's sessions that are still running", async () => {
    const { host, manager } = setup()
    await manager.start(request('c1', 'claude'))
    await manager.start(request('c2', 'claude'))
    await manager.start(request('s1'))
    expect(manager.runningIdsOf('claude')).toEqual(['c1', 'c2'])
    host.emit('exit', 'c1', 0, 0)
    expect(manager.runningIdsOf('claude')).toEqual(['c2'])
    expect(manager.runningIdsOf('shell')).toEqual(['s1'])
    expect(manager.runningIdsOf('codex')).toEqual([])
  })

  it('tracks a session pid reported asynchronously after spawn returns 0 on Windows', async () => {
    const { host, manager, signals } = setup()
    host.spawn = async (spawnRequest) => {
      host.spawned.push(spawnRequest)
      return 0
    }
    await manager.start(request('w1'))
    await manager.start(request('w2'))
    host.emit('pid', 'w1', 4242)
    host.emit('host-exit', 9, false)
    // 0 is never signalled (on Windows PID 0 is System Idle Process).
    expect(signals).toEqual([[4242, 'SIGHUP']])
  })

  it('records the exit code or the terminating signal of each session', async () => {
    const { manager, host, updates } = setup()
    await manager.start(request('s1'))
    await manager.start(request('s2'))
    host.emit('exit', 's1', 3, 0)
    host.emit('exit', 's2', 0, 15)
    expect(manager.list()).toMatchObject([
      { id: 's1', status: 'exited', exit: { code: 3, signal: null, abnormal: false } },
      { id: 's2', status: 'exited', exit: { code: null, signal: 'SIGTERM', abnormal: false } },
    ])
    expect(updates.map((update) => [update.id, update.status])).toEqual([
      ['s1', 'running'],
      ['s2', 'running'],
      ['s1', 'exited'],
      ['s2', 'exited'],
    ])
    expect(manager.hasRunningSession()).toBe(false)
  })

  it("names a running Terminal session after the program in its terminal's foreground, and no other session", async () => {
    const { manager, host, updates } = setup()
    await manager.start(request('s1'))
    await manager.start(request('c1', 'claude'))
    expect(host.spawned.map((spawned) => [spawned.id, spawned.reportProgram])).toEqual([
      ['s1', true],
      ['c1', false],
    ])
    updates.length = 0
    host.emit('program', 's1', '/bin/zsh')
    host.emit('program', 's1', 'vim')
    // The same name again, or none, changes nothing.
    host.emit('program', 's1', 'vim')
    host.emit('program', 's1', '')
    host.emit('program', 'c1', 'node')
    host.emit('program', 'other', 'zsh')
    expect(updates.map((update) => [update.id, update.program])).toEqual([
      ['s1', 'zsh'],
      ['s1', 'vim'],
    ])
    expect(manager.list().map((session) => [session.id, session.program])).toEqual([
      ['s1', 'vim'],
      ['c1', null],
    ])
    // An ended session keeps the name it had.
    host.emit('exit', 's1', 1, 0)
    host.emit('program', 's1', 'zsh')
    expect(manager.list()[0]).toMatchObject({ status: 'exited', program: 'vim' })
  })

  it('reports the program of a Terminal session that is still starting once the start completes', async () => {
    const { manager, host, updates } = setup()
    let answer!: () => void
    host.spawn = async (spawnRequest) => {
      host.spawned.push(spawnRequest)
      // The report comes before the spawn's answer.
      host.emit('program', spawnRequest.id, 'zsh')
      await new Promise<void>((resolve) => (answer = resolve))
      return 100
    }
    const started = manager.start(request('s1'))
    await expect.poll(() => host.spawned.length).toBe(1)
    expect(updates).toEqual([])
    answer()
    expect(await started).toMatchObject({ id: 's1', program: 'zsh' })
    expect(updates.map((update) => [update.id, update.program])).toEqual([['s1', 'zsh']])
  })

  it('routes input, resizes and output to each running session', async () => {
    const { manager, host } = setup()
    const output: Array<[string, string]> = []
    manager.on('data', (id, data) => output.push([id, data]))
    await manager.start(request('s1'))
    await manager.start(request('s2'))
    manager.write('s1', 'ls\r', false)
    manager.write('s2', 'pwd\r', false)
    manager.write('other', 'x', false)
    manager.resize('s2', 100, 30)
    host.emit('data', 's1', 'one')
    host.emit('data', 's2', 'two')
    host.emit('data', 'other', 'ignored')
    host.emit('exit', 's1', 0, 0)
    manager.write('s1', 'after exit', false)
    expect(host.written).toEqual([
      ['s1', 'ls\r', false],
      ['s2', 'pwd\r', false],
    ])
    expect(host.resized).toEqual([['s2', 100, 30]])
    expect(output).toEqual([
      ['s1', 'one'],
      ['s2', 'two'],
    ])
  })

  it('passes on what is typed in a saved session, to split the conversation it starts anew', async () => {
    const { manager, host } = setup()
    const inputs: Array<[string, string]> = []
    manager.on('input', (id, data) => inputs.push([id, data]))
    await manager.start({ ...request('c1', 'claude'), savedSessionId: 'saved-1' })
    await manager.start(request('c2', 'claude'))
    manager.write('c1', 'hello\r', false)
    manager.write('c1', 'pasted', true)
    manager.write('c2', 'not a saved session', false)
    manager.write('c3', 'not a session', false)
    host.emit('exit', 'c1', 0, 0)
    manager.write('c1', 'after exit', false)
    expect(inputs).toEqual([['c1', 'hello\r']])
  })

  it('passes on the events of the hooks of a running Claude Code or Codex session, or of the plugin of an OpenCode one, in order with its output', async () => {
    const { promise: launched, resolve: release } = Promise.withResolvers<void>()
    const { manager, host } = setup({
      resolveLaunch: async (toolId, _cwd, _issue, _chat, _agent, sessionId) => {
        if (sessionId === 'c3') await launched
        return { file: toolId, args: [], env: {} }
      },
    })
    const reported: Array<[string, string | HookEventReport]> = []
    manager.on('data', (id, data) => reported.push([id, data]))
    manager.on('hook-event', (id, hook) => reported.push([id, hook]))
    await manager.start(request('c1', 'claude'))
    await manager.start(request('c2', 'claude'))
    await manager.start(request('x1', 'codex'))
    await manager.start(request('o1', 'opencode'))
    await manager.start(request('s1'))
    const starting = manager.start(request('c3', 'claude'))
    host.emit('data', 'c1', '\x1b]0;\u2733 Fix\x07')
    manager.reportHookEvent('c1', report('PermissionRequest', true))
    manager.reportHookEvent('c2', report('Stop'))
    manager.reportHookEvent('x1', report('UserPromptSubmit'))
    manager.reportHookEvent('o1', report('UserPromptSubmit'))
    // A Terminal session has none, as its OpenCode is not Hoot's, and only a
    // running session reports them.
    manager.reportHookEvent('s1', report('UserPromptSubmit'))
    manager.reportHookEvent('s1', report('Stop'))
    manager.reportHookEvent('c3', report('Stop'))
    manager.reportHookEvent('unknown', report('Stop'))
    host.emit('exit', 'c2', 1, 0)
    manager.reportHookEvent('c2', report('StopFailure'))
    expect(reported).toEqual([
      ['c1', '\x1b]0;\u2733 Fix\x07'],
      ['c1', report('PermissionRequest', true)],
      ['c2', report('Stop')],
      ['x1', report('UserPromptSubmit')],
      ['o1', report('UserPromptSubmit')],
    ])
    release()
    await starting
  })

  it("tells the host that a running session's agent ended a turn at rest, as it passes the event on", async () => {
    const { manager, host } = setup()
    const rested: Array<[string, number]> = []
    host.agentRested = (id, stoppedAt) => rested.push([id, stoppedAt])
    const passed: string[] = []
    manager.on('hook-event', (id) => passed.push(id))
    await manager.start(request('c1', 'claude'))
    await manager.start(request('s1'))
    const atRest = { ...report('Stop'), backgroundTasks: ['shell'] }
    manager.reportHookEvent('c1', atRest)
    manager.reportHookEvent('c1', report('Stop'))
    manager.reportHookEvent('c1', { ...report('Stop'), backgroundTasks: ['subagent'] })
    manager.reportHookEvent('s1', atRest)
    manager.reportHookEvent('unknown', atRest)
    expect(rested).toEqual([['c1', 1_000]])
    expect(passed).toEqual(['c1', 'c1', 'c1'])
  })

  it('closes a running session by ending its process, then forgets it', async () => {
    const { manager, host } = setup()
    await manager.start(request('s1'))
    await manager.start(request('s2'))
    await manager.close('s1')
    expect(host.killed).toEqual([['s1', 'SIGHUP']])
    expect(manager.list().map((session) => session.id)).toEqual(['s2'])
    expect(manager.runningCount()).toBe(1)
  })

  it('does not count a session being closed as running, while its process ends', async () => {
    const { manager, host } = setup()
    host.exitOn = null
    await manager.start(request('s1'))
    await manager.start(request('s2'))
    const closed = manager.close('s1')
    expect(manager.runningCount()).toBe(1)
    expect(manager.list().map((session) => session.id)).toEqual(['s1', 's2'])
    await closed
    expect(manager.runningCount()).toBe(1)
    expect(manager.list().map((session) => session.id)).toEqual(['s2'])
  })

  it('uses SIGKILL when the process ignores SIGHUP', async () => {
    const { manager, host, signals } = setup()
    host.exitOn = null
    await manager.start(request('s1'))
    await manager.close('s1')
    expect(host.killed).toEqual([
      ['s1', 'SIGHUP'],
      ['s1', 'SIGKILL'],
    ])
    expect(signals).toEqual([[100, 'SIGKILL']])
    expect(manager.list()).toEqual([])
  })

  it('closes an ended session without signalling anything', async () => {
    const { manager, host } = setup()
    await manager.start(request('s1'))
    host.emit('exit', 's1', 3, 0)
    await manager.close('s1')
    await manager.close('s1')
    expect(host.killed).toEqual([])
    expect(manager.list()).toEqual([])
  })

  it('does not start a session that is closed while it is starting', async () => {
    const launch = pendingLaunch()
    const { manager, host } = setup({ resolveLaunch: launch.resolveLaunch })
    const started = manager.start(request('s1', 'claude'))
    expect(manager.runningCount()).toBe(1)
    expect(manager.isRunningIn('/work/project')).toBe(true)
    const closed = manager.close('s1')
    launch.release()
    await expect(started).rejects.toBeInstanceOf(SessionError)
    await closed
    expect(host.spawned).toEqual([])
    expect(manager.runningCount()).toBe(0)
  })

  it('ends a process that starts after its session was closed', async () => {
    const { manager, host } = setup()
    const { promise: spawning, resolve: spawned } = Promise.withResolvers<void>()
    const spawn = host.spawn.bind(host)
    host.spawn = async (spawnRequest) => {
      await spawning
      return spawn(spawnRequest)
    }
    const started = manager.start(request('s1'))
    // Let the launch resolve so that the spawn is in progress.
    await new Promise((resolve) => setTimeout(resolve, 5))
    const closed = manager.close('s1')
    spawned()
    await started
    await closed
    expect(host.killed).toEqual([['s1', 'SIGHUP']])
    expect(manager.list()).toEqual([])
  })

  it('launches a session started from an issue with the issue, and records which issue it was', async () => {
    const launched: Array<[string, string, SentIssue | null]> = []
    const { manager, updates } = setup({
      resolveLaunch: async (toolId, cwd, issue) => {
        launched.push([toolId, cwd, issue])
        return { file: toolId, args: [], env: {} }
      },
    })
    const issue: SentIssue = {
      title: 'Fix the login bug',
      description: 'Steps',
      branch: 'iss-7-fix',
      firstMessage: () => 'Start.',
    }
    const worktree = '/home/.hoot/worktrees/project/iss-7-fix'
    const sent = await manager.start(request('c1', 'claude', '/work/project', worktree, 7), issue)
    const other = await manager.start(request('c2', 'claude'))
    expect(launched).toEqual([
      ['claude', worktree, issue],
      ['claude', '/work/project', null],
    ])
    expect([sent.issueId, other.issueId]).toEqual([7, null])
    expect(manager.list().map((session) => session.issueId)).toEqual([7, null])
    expect(updates.map((update) => update.issueId)).toEqual([7, null])
  })

  it('tells as a session starts, and then no more, that its agent was sent a first message', async () => {
    const { manager, host, updates } = setup({
      resolveLaunch: async (toolId, _cwd, _issue, chat) => ({
        file: toolId,
        args: [],
        env: {},
        ...(chat?.firstMessage !== undefined && { sendsFirstMessage: true }),
      }),
    })
    const started: SessionInfo[] = []
    manager.on('started', (session) => started.push(session))
    const chat: ChatLaunch = { conversationId: null, resume: false, firstMessage: 'Fix the bug.' }
    const sent = await manager.start(request('s1', 'claude'), null, chat)
    const plain = await manager.start(request('s2', 'claude'))
    expect(sent.sentFirstMessage).toBe(true)
    expect(plain).not.toHaveProperty('sentFirstMessage')
    expect(started.map((session) => session.sentFirstMessage)).toEqual([true, undefined])
    expect(updates.map((session) => session.sentFirstMessage)).toEqual([true, undefined])
    host.emit('exit', 's1', 1, 0)
    expect(updates.at(-1)).toMatchObject({ id: 's1', status: 'exited' })
    expect(updates.at(-1)).not.toHaveProperty('sentFirstMessage')
    for (const session of manager.list()) expect(session).not.toHaveProperty('sentFirstMessage')
  })

  it("launches each session with its id, and knows its project's root until it is closed", async () => {
    const launched: string[] = []
    const launch = pendingLaunch()
    const { manager, host } = setup({
      resolveLaunch: async (toolId, _cwd, _issue, _chat, _agent, sessionId) => {
        launched.push(sessionId)
        return launch.resolveLaunch(toolId)
      },
    })
    const starting = manager.start(request('s1', 'shell', '/work/project', '/wt/feat'))
    // Also while it starts: its process may run hoot before Hoot learns that it runs.
    await expect.poll(() => launched).toEqual(['s1'])
    expect(manager.projectRootOf('s1')).toBe('/work/project')
    launch.release()
    await starting
    await manager.start(request('s2', 'claude', '/work/other'))
    expect(launched).toEqual(['s1', 's2'])
    expect(manager.projectRootOf('s2')).toBe('/work/other')
    // Until the session is closed, also once its process has ended.
    host.emit('exit', 's1', 3, 0)
    expect(manager.projectRootOf('s1')).toBe('/work/project')
    await manager.close('s1')
    expect(manager.projectRootOf('s1')).toBeNull()
    expect(manager.projectRootOf('unknown')).toBeNull()
  })

  it('runs a session in a worktree in its root, as a session of its project', async () => {
    const launched: string[][] = []
    const { host, manager } = setup({
      resolveLaunch: async (toolId, cwd, _issue, _chat, _agent, _sessionId, projectRoot) => {
        launched.push([cwd, projectRoot])
        return { file: toolId, args: [], env: {} }
      },
    })
    const session = await manager.start(request('w1', 'shell', '/work/project', '/wt/feat'))
    expect(session).toMatchObject({ projectRoot: '/work/project', worktreePath: '/wt/feat' })
    expect(launched).toEqual([['/wt/feat', '/work/project']])
    expect(host.spawned[0]).toMatchObject({ id: 'w1', cwd: '/wt/feat' })
    // A session in a worktree belongs to its project.
    expect(manager.isRunningIn('/work/project')).toBe(true)
  })

  it('forgets the ended sessions of a removed worktree only', async () => {
    const { manager, host } = setup()
    await manager.start(request('m1'))
    await manager.start(request('w1', 'shell', '/work/project', '/wt/feat'))
    await manager.start(request('w2', 'shell', '/work/project', '/wt/feat'))
    await manager.start(request('o1', 'shell', '/work/project', '/wt/other'))
    for (const id of ['m1', 'w1', 'o1']) host.emit('exit', id, 3, 0)
    // Running sessions stay, and so do ended ones elsewhere.
    manager.forgetWorktree('/wt/feat')
    expect(manager.list().map((session) => session.id)).toEqual(['m1', 'w2', 'o1'])
  })

  it("tells whether a worktree's sessions are open, until they are closed, and closes them", async () => {
    const { manager, host } = setup()
    const closed: string[] = []
    manager.on('closed', (session) => closed.push(session.id))
    await manager.start(request('w1', 'shell', '/work/project', '/wt/feat'))
    await manager.start(request('w2', 'shell', '/work/project', '/wt/feat'))
    await manager.start(request('c1', 'claude'))
    await manager.start(request('o1', 'shell', '/work/other', '/wt/feat'))
    host.emit('exit', 'w2', 3, 0)
    // An ended session is open while its tab stays.
    expect(manager.hasOpenIn('/work/project', '/wt/feat')).toBe(true)
    expect(manager.hasOpenIn('/work/project', '/wt/other')).toBe(false)

    await manager.close('w1')
    expect(closed).toEqual(['w1'])
    expect(manager.hasOpenIn('/work/project', '/wt/feat')).toBe(true)
    await manager.closeIn('/work/project', '/wt/feat')
    expect(closed).toEqual(['w1', 'w2'])
    expect(manager.hasOpenIn('/work/project', '/wt/feat')).toBe(false)
    expect(manager.list().map((session) => session.id)).toEqual(['c1', 'o1'])

    // Forgetting a session reports it gone too.
    host.emit('exit', 'o1', 3, 0)
    manager.forgetProject('/work/other')
    expect(closed).toEqual(['w1', 'w2', 'o1'])
  })

  it('closes the sessions of a saved session, running or ended, and no others', async () => {
    const { manager, host } = setup()
    const closed: string[] = []
    manager.on('closed', (session) => closed.push(session.id))
    await manager.start(request('c1', 'claude', '/work/project', '/wt/feat'))
    await manager.start({
      ...request('c2', 'claude', '/work/project', '/wt/feat'),
      savedSessionId: 'other',
    })
    await manager.start({
      ...request('s1', 'claude', '/work/project', '/wt/feat'),
      savedSessionId: 'saved',
    })
    await manager.start({
      ...request('s2', 'claude', '/work/project', '/wt/feat'),
      savedSessionId: 'saved',
    })
    host.emit('exit', 's1', 1, 0)

    await manager.closeOf('saved')
    expect(closed).toEqual(['s1', 's2'])
    expect(host.killed).toEqual([['s2', 'SIGHUP']])
    expect(manager.list().map((session) => session.id)).toEqual(['c1', 'c2'])
  })

  it('forgets the ended sessions of a removed project', async () => {
    const { manager, host } = setup()
    await manager.start(request('s1'))
    await manager.start(request('s2'))
    await manager.start(request('h1', 'shell', '/work/other'))
    host.emit('exit', 's1', 3, 0)
    host.emit('exit', 's2', 1, 0)
    host.emit('exit', 'h1', 2, 0)
    manager.forgetProject('/work/project')
    expect(manager.list().map((session) => session.id)).toEqual(['h1'])
  })

  it('ends every running session, for quitting', async () => {
    const { manager, host } = setup()
    await manager.start(request('s1'))
    await manager.start(request('s2'))
    await manager.start(request('s3'))
    host.emit('exit', 's3', 3, 0)
    await manager.endAll()
    expect(host.killed).toEqual([
      ['s1', 'SIGHUP'],
      ['s2', 'SIGHUP'],
    ])
    expect(manager.hasRunningSession()).toBe(false)
  })

  it('marks every running session as ended abnormally when the pty host stops', async () => {
    vi.useFakeTimers()
    try {
      const { manager, host, signals } = setup()
      await manager.start(request('s1'))
      await manager.start(request('s2'))
      await manager.start(request('s3'))
      host.emit('exit', 's3', 3, 0)
      host.emit('host-exit', 9, false)
      expect(manager.list()).toMatchObject([
        { id: 's1', status: 'exited', exit: { abnormal: true, code: null, signal: null } },
        { id: 's2', status: 'exited', exit: { abnormal: true, code: null, signal: null } },
        { id: 's3', status: 'exited', exit: { abnormal: false, code: 3 } },
      ])
      expect(signals).toEqual([
        [100, 'SIGHUP'],
        [101, 'SIGHUP'],
      ])
      vi.advanceTimersByTime(100)
      expect(signals).toEqual([
        [100, 'SIGHUP'],
        [101, 'SIGHUP'],
        [100, 'SIGKILL'],
        [101, 'SIGKILL'],
      ])
      expect(manager.hasRunningSession()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not keep a session whose process could not start', async () => {
    const { manager, host } = setup()
    host.failSpawn = new Error('posix_spawnp failed')
    await expect(manager.start(request('s1'))).rejects.toThrow(/posix_spawnp failed/)
    expect(manager.list()).toEqual([])
    expect(manager.hasRunningSession()).toBe(false)
  })
})

describe("the cleanup of a session's launch", () => {
  it('runs once, when the process ends, and not again when the session is closed', async () => {
    const launches = cleanedLaunches()
    const { manager, host } = setup({ resolveLaunch: launches.resolveLaunch })
    await manager.start(request('s1', 'claude'))
    expect(launches.runs.get('s1')).toBeUndefined()
    host.emit('exit', 's1', 0, 0)
    expect(launches.runs.get('s1')).toBe(1)
    await manager.close('s1')
    expect(launches.runs.get('s1')).toBe(1)
  })

  it('runs when a running session is closed, and when Hoot quits', async () => {
    const launches = cleanedLaunches()
    const { manager } = setup({ resolveLaunch: launches.resolveLaunch })
    await manager.start(request('s1', 'claude'))
    await manager.start(request('s2', 'claude'))
    await manager.close('s1')
    expect([...launches.runs]).toEqual([['s1', 1]])
    await manager.endAll()
    expect([...launches.runs]).toEqual([
      ['s1', 1],
      ['s2', 1],
    ])
  })

  it('runs when the process does not report its exit, once its session is closed', async () => {
    const launches = cleanedLaunches()
    const { manager, host } = setup({ resolveLaunch: launches.resolveLaunch })
    host.kill = (id, signal) => host.killed.push([id, signal])
    await manager.start(request('s1', 'claude'))
    await manager.close('s1')
    expect(launches.runs.get('s1')).toBe(1)
    expect(manager.list()).toEqual([])
  })

  it('runs when the process cannot start, or its session is closed before it starts', async () => {
    const failed = cleanedLaunches()
    const first = setup({ resolveLaunch: failed.resolveLaunch })
    first.host.failSpawn = new Error('posix_spawnp failed')
    await expect(first.manager.start(request('s1', 'claude'))).rejects.toThrow(
      /posix_spawnp failed/,
    )
    expect(failed.runs.get('s1')).toBe(1)

    const { promise: held, resolve: release } = Promise.withResolvers<void>()
    const closedEarly = cleanedLaunches({ held })
    const second = setup({ resolveLaunch: closedEarly.resolveLaunch })
    const started = second.manager.start(request('s1', 'claude'))
    const closed = second.manager.close('s1')
    release()
    await expect(started).rejects.toBeInstanceOf(SessionError)
    await closed
    expect(closedEarly.runs.get('s1')).toBe(1)
    expect(second.host.spawned).toEqual([])
  })

  it('leaves the session as it is when the cleanup fails', async () => {
    const launches = cleanedLaunches({ failing: true })
    const { manager, host, updates } = setup({ resolveLaunch: launches.resolveLaunch })
    await manager.start(request('s1', 'claude'))
    host.emit('exit', 's1', 3, 0)
    expect(launches.runs.get('s1')).toBe(1)
    expect(manager.list()).toMatchObject([{ id: 's1', status: 'exited', exit: { code: 3 } }])
    expect(updates.at(-1)).toMatchObject({ id: 's1', status: 'exited' })
    await manager.close('s1')
    expect(manager.list()).toEqual([])
  })

  it('notes in the host whether a session it has finished something unseen', () => {
    const { manager, host } = setup()
    const noted: Array<[string, boolean]> = []
    host.noteUnread = (id, unread) => noted.push([id, unread])
    manager.restore([daemonSession('live-1')])
    manager.noteUnread('live-1', true)
    manager.noteUnread('unknown', true)
    expect(noted).toEqual([['live-1', true]])
  })

  it('restores live and abnormally exited daemon sessions, reconciles normal exits, and replays buffered hooks', async () => {
    const { manager, host, updates } = setup()
    const removed: string[] = []
    const updatedMeta: Array<[string, unknown]> = []
    host.remove = (id: string) => removed.push(id)
    host.updateMeta = (id: string, patch) => updatedMeta.push([id, patch])
    host.snapshot = async (id: string) => ({
      snapshot: `snap-${id}`,
      tail: 'not parsed yet',
      cols: 120,
      rows: 40,
      title: `Title ${id}`,
      seq: 7,
    })

    const hookEvents: Array<[string, HookEventReport]> = []
    manager.on('hook-event', (id, event) => hookEvents.push([id, event]))
    const restoredEvents: string[][] = []
    manager.on('restored', (sessions) => restoredEvents.push(sessions.map((entry) => entry.id)))

    const runningHook = report('PermissionRequest')
    const finishedHook = report('Stop')
    const restored = manager.restore([
      daemonSession('live-1', {
        title: 'Working',
        cols: 120,
        rows: 40,
        meta: { savedSessionId: 'saved-1', customName: 'Keep me', resourcesKey: 'v1-key' },
        bufferedHookEvents: [runningHook],
        cleanupPaths: ['/tmp/s1.json'],
      }),
      daemonSession('crashed-1', {
        pid: 501,
        status: 'exited',
        exit: { exitCode: 1, signal: 0 },
        meta: { toolId: 'codex', createdAt: 11_000, resourcesKey: 'v0-key' },
        cleanupPaths: ['/tmp/crashed.json'],
      }),
      daemonSession('done-1', {
        pid: 502,
        status: 'exited',
        exit: { exitCode: 0, signal: 0 },
        meta: { savedSessionId: 'saved-done', createdAt: 12_000 },
        bufferedHookEvents: [finishedHook],
      }),
    ])

    expect(restored.added.map((session) => session.id)).toEqual(['live-1', 'crashed-1'])
    expect(restoredEvents).toEqual([['live-1', 'crashed-1']])
    expect(manager.knows('live-1')).toBe(true)
    expect(manager.knows('done-1')).toBe(false)
    // Those of the sessions that run: the files to keep, and the staged runtimes in use.
    expect([...manager.activeCleanupPaths()]).toEqual(['/tmp/s1.json'])
    expect([...manager.resourcesKeys()]).toEqual(['v1-key'])
    // Normally exited session was reconciled and removed from the daemon.
    expect(removed).toEqual(['done-1'])
    // Both that ended while Hoot was away: a saved session reads what its run did.
    expect(updates).toContainEqual(expect.objectContaining({ id: 'crashed-1', status: 'exited' }))
    expect(updates).toContainEqual(expect.objectContaining({ id: 'done-1', status: 'exited' }))
    expect(hookEvents).toEqual([
      ['live-1', runningHook],
      ['done-1', finishedHook],
    ])
    expect(manager.list().map((session) => [session.id, session.status])).toEqual([
      ['live-1', 'running'],
      ['crashed-1', 'exited'],
    ])

    const snapshot = await manager.getSnapshot('live-1')
    expect(snapshot).toEqual({
      snapshot: 'snap-live-1',
      tail: 'not parsed yet',
      cols: 120,
      rows: 40,
      title: 'Title live-1',
      seq: 7,
      customName: 'Keep me',
      createdAt: 10_000,
      hookEvents: [runningHook],
    })
    // Buffered UI hook events are drained on the first snapshot read.
    const secondSnapshot = await manager.getSnapshot('live-1')
    expect(secondSnapshot?.hookEvents).toBeUndefined()

    manager.setCustomName('live-1', 'Renamed')
    expect(updatedMeta).toEqual([['live-1', { customName: 'Renamed' }]])
  })

  it('ends the sessions an earlier version of Hoot started for chats, and lists none of them', async () => {
    const { manager, host, updates } = setup({ killTimeoutMs: 20 })
    const removed: string[] = []
    host.remove = (id: string) => removed.push(id)
    const restoredEvents: string[][] = []
    manager.on('restored', (sessions) => restoredEvents.push(sessions.map((entry) => entry.id)))
    const hookEvents: string[] = []
    manager.on('hook-event', (id) => hookEvents.push(id))
    const meta = { projectRoot: '/chats/claude-code', chatId: 'chat-1', resourcesKey: 'v0-key' }

    const { added } = manager.restore([
      daemonSession('chat-live', {
        meta,
        bufferedHookEvents: [report('Stop')],
        cleanupPaths: ['/tmp/chat.json'],
      }),
      daemonSession('chat-ended', { meta, status: 'exited', exit: { exitCode: 0, signal: 0 } }),
      daemonSession('kept'),
    ])

    expect(added.map((session) => session.id)).toEqual(['kept'])
    expect(restoredEvents).toEqual([['kept']])
    expect(manager.list().map((session) => session.id)).toEqual(['kept'])
    expect(manager.knows('chat-live')).toBe(false)
    expect(manager.runningCount()).toBe(1)
    expect([...manager.activeCleanupPaths()]).toEqual([])
    expect([...manager.resourcesKeys()]).toEqual([])
    expect(hookEvents).toEqual([])
    expect(updates).toEqual([])
    expect(host.killed).toEqual([
      ['chat-live', 'SIGHUP'],
      ['chat-ended', 'SIGHUP'],
    ])
    // Killed if it is still there, and only then forgotten.
    expect(removed).toEqual([])
    await vi.waitFor(() => expect(removed).toEqual(['chat-live', 'chat-ended']))
    expect(host.killed.slice(2)).toEqual([
      ['chat-live', 'SIGKILL'],
      ['chat-ended', 'SIGKILL'],
    ])
    expect(manager.list().map((session) => session.id)).toEqual(['kept'])
  })

  it('brings the sessions it knows up to date as it attaches to the daemon again', async () => {
    const { manager, host, updates, signals } = setup()
    host.remove = () => {}
    manager.restore([
      daemonSession('kept'),
      daemonSession('gone'),
      daemonSession('ended'),
      daemonSession('crashed'),
    ])
    await manager.start(request('started', 'claude'))
    const hookEvents: Array<[string, HookEventReport]> = []
    manager.on('hook-event', (id, event) => hookEvents.push([id, event]))
    const restoredEvents: string[][] = []
    manager.on('restored', (sessions) => restoredEvents.push(sessions.map((entry) => entry.id)))
    updates.length = 0

    // The connection failed; the daemon kept some, and one started meanwhile.
    const kept = report('PermissionRequest')
    const { added } = manager.restore([
      daemonSession('kept', { pid: 600, bufferedHookEvents: [kept] }),
      daemonSession('ended', { status: 'exited', exit: { exitCode: 0, signal: 0 } }),
      daemonSession('crashed', { status: 'exited', exit: { exitCode: 2, signal: 0 } }),
      daemonSession('started'),
      daemonSession('late'),
    ])

    expect(added.map((session) => session.id)).toEqual(['late'])
    expect(restoredEvents).toEqual([['late']])
    expect(hookEvents).toEqual([['kept', kept]])
    // One the daemon no longer has ended in a way Hoot never saw.
    expect(updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'gone',
          status: 'exited',
          exit: expect.objectContaining({ abnormal: true }),
        }),
        expect.objectContaining({
          id: 'ended',
          status: 'exited',
          exit: expect.objectContaining({ code: 0, abnormal: false }),
        }),
        expect.objectContaining({
          id: 'crashed',
          status: 'exited',
          exit: expect.objectContaining({ code: 2 }),
        }),
      ]),
    )
    // Listed until the window closes them, as it does those that ended normally.
    expect(manager.list().map((session) => [session.id, session.status])).toEqual([
      ['kept', 'running'],
      ['gone', 'exited'],
      ['ended', 'exited'],
      ['crashed', 'exited'],
      ['started', 'running'],
      ['late', 'running'],
    ])
    // By the process the daemon now tells for it.
    host.emit('host-exit', 9, false)
    expect(signals).toContainEqual([600, 'SIGHUP'])
  })
})

describe('signalName', () => {
  it('names signals', () => {
    expect(signalName(1)).toBe('SIGHUP')
    expect(signalName(9)).toBe('SIGKILL')
    expect(signalName(999)).toBe('signal 999')
  })
})
