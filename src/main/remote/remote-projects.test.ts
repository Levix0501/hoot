import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { BirpcReturn } from 'birpc'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArchivedSessionInfo, ChatInfo, SavedSessionInfo } from '../../shared/chats'
import type { HookEventReport } from '../../shared/hoot-cli'
import type { StartSessionRequest } from '../../shared/ipc'
import type { Issue } from '../../shared/issues'
import type { ProjectFolderInfo } from '../../shared/project-folders'
import type { SessionSnapshot } from '../../shared/pty-protocol'
import {
  REMOTE_ID_SCALE,
  remoteId,
  remotePath,
  type RemoteAgent,
  type RemoteProject,
  type RemoteState,
} from '../../shared/remote'
import type { Routine } from '../../shared/routines'
import type { SessionInfo } from '../../shared/session'
import type { QueuedIssue } from '../../shared/work-queue'
import type { WorktreeInfo } from '../../shared/worktrees'
import { removeTestFolder } from '../test-support'
import type { RemoteComputersEvents } from './remote-computers'
import { listenOnFirstFree, listingParts, type HostApi } from './remote-host'
import {
  hostAgent,
  MAX_REMOTE_ADDED_FILE_BYTES,
  type ClientFunctions,
  type HostFunctions,
  type HostState,
} from './remote-protocol'
import { RemoteService } from './remote-service'

let folder: string
const services: RemoteService[] = []

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-remote-projects-'))
})

afterEach(async () => {
  await Promise.all(services.splice(0).map((running) => running.stop()))
  await removeTestFolder(folder)
})

const ROOT = '/Users/someone/api-server'
const WORKTREE = '/Users/someone/.hoot/worktrees/api-server/fix-login'
const PROJECTS: RemoteProject[] = [{ id: 1, root: ROOT, name: 'api-server' }]

const SESSION: SessionInfo = {
  id: '6f1d2c1e-0000-4000-8000-000000000001',
  projectRoot: ROOT,
  worktreePath: WORKTREE,
  chatId: null,
  savedSessionId: 'saved-1',
  toolId: 'claude',
  providerId: 'anthropic',
  issueId: 7,
  status: 'running',
  exit: null,
  program: null,
}

const TERMINAL: SessionInfo = {
  ...SESSION,
  id: '6f1d2c1e-0000-4000-8000-000000000002',
  worktreePath: null,
  savedSessionId: null,
  toolId: 'shell',
  providerId: null,
  issueId: null,
  program: 'zsh',
}

const SAVED: SavedSessionInfo = {
  id: 'saved-1',
  toolId: 'claude',
  folder: WORKTREE,
  projectRoot: ROOT,
  worktreePath: WORKTREE,
  conversationId: null,
  title: 'Fix the login',
  customName: null,
  hasMessages: true,
  createdAt: 1,
  lastOpenedAt: 2,
  providerId: 'anthropic',
  model: null,
  agentId: 'claude',
}

const CHATS = '/Users/someone/.hoot/chats/claude-code'

const CHAT: ChatInfo = {
  ...SAVED,
  id: 'chat-1',
  folder: CHATS,
  projectRoot: null,
  worktreePath: null,
  title: 'Plan the trip',
}

/** A saved session archived. */
const ARCHIVED: ArchivedSessionInfo = { ...SAVED, id: 'saved-2', archivedAt: 8 }

const WORKTREE_INFO: WorktreeInfo = {
  path: WORKTREE,
  branch: 'fix-login',
  displayName: 'fix-login',
  name: 'Fix login',
  issueId: null,
  createdAt: 3,
  missing: false,
  deleting: false,
  locked: false,
  lockReason: null,
  innerMembers: ['packages/ui'],
}

const FOLDER: ProjectFolderInfo = { missing: false, branch: 'main', displayName: 'main' }

const AGENTS: RemoteAgent[] = [
  {
    id: 'claude',
    harness: 'claude',
    name: 'Claude Code',
    model: 'claude-opus-5-5',
    effort: 'max',
    mark: null,
    isDefault: true,
  },
  {
    id: 'agent-2',
    harness: 'codex',
    name: 'DeepSeek',
    model: 'deepseek-v4.1-flash',
    effort: null,
    mark: 'deepseek',
    isDefault: false,
  },
]

const SNAPSHOT: SessionSnapshot = {
  snapshot: '\u001b[1mhello\u001b[0m',
  tail: '',
  cols: 80,
  rows: 24,
  title: 'Claude Code',
  seq: 12,
  customName: null,
  createdAt: 4,
  hookEvents: [
    {
      event: 'Stop',
      startedAt: 5,
      subagent: false,
      turn: null,
      folder: WORKTREE,
    } as HookEventReport,
  ],
}

/** `value`, half a second from now. */
function later<T>(value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), 500))
}

/** What the host's Hoot does for the computers, which the tests change and look at. */
function fakeApi(
  state: () => HostState,
  issues: () => Issue[] = () => [],
  routines: () => Routine[] = () => [],
) {
  return {
    ready: vi.fn<HostApi['ready']>(async () => {}),
    state: vi.fn<HostApi['state']>(state),
    issues: vi.fn<HostApi['issues']>(issues),
    routines: vi.fn<HostApi['routines']>(routines),
    queue: vi.fn<HostApi['queue']>(() => []),
    getSessionSnapshot: vi.fn<HostApi['getSessionSnapshot']>(async () => SNAPSHOT),
    startSession: vi.fn<HostApi['startSession']>(async () => ({ ok: false, message: 'Not now.' })),
    closeSession: vi.fn<HostApi['closeSession']>(async () => {}),
    writeSession: vi.fn<HostApi['writeSession']>(),
    resizeSession: vi.fn<HostApi['resizeSession']>(),
    leaveSession: vi.fn<HostApi['leaveSession']>(),
    viewerLeft: vi.fn<HostApi['viewerLeft']>(),
    renameSession: vi.fn<HostApi['renameSession']>(),
    createSavedSession: vi.fn<HostApi['createSavedSession']>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    renameSavedSession: vi.fn<HostApi['renameSavedSession']>(),
    setSavedSessionTitle: vi.fn<HostApi['setSavedSessionTitle']>(),
    deleteSavedSession: vi.fn<HostApi['deleteSavedSession']>(async () => ({ ok: true })),
    createChat: vi.fn<HostApi['createChat']>(async () => ({ ok: false, message: 'Not now.' })),
    renameChat: vi.fn<HostApi['renameChat']>(),
    setChatTitle: vi.fn<HostApi['setChatTitle']>(),
    deleteChat: vi.fn<HostApi['deleteChat']>(async () => ({ ok: true })),
    archiveSession: vi.fn<HostApi['archiveSession']>(async () => ({ ok: true, archived: true })),
    unarchiveSession: vi.fn<HostApi['unarchiveSession']>(async () => ({ ok: true })),
    listFolder: vi.fn<HostApi['listFolder']>(async () => ({ kind: 'missing' })),
    listFiles: vi.fn<HostApi['listFiles']>(async () => ({ files: [], changed: [] })),
    findFile: vi.fn<HostApi['findFile']>(async () => null),
    readFile: vi.fn<HostApi['readFile']>(async () => ({ kind: 'missing' })),
    writeFile: vi.fn<HostApi['writeFile']>(async () => ({ kind: 'missing' })),
    addFile: vi.fn<HostApi['addFile']>(async () => ({ kind: 'error', message: 'Not now.' })),
    watchFiles: vi.fn<HostApi['watchFiles']>(),
    entryLocation: vi.fn<HostApi['entryLocation']>(async () => null),
    createEntry: vi.fn<HostApi['createEntry']>(async () => ({ kind: 'exists' })),
    renameEntry: vi.fn<HostApi['renameEntry']>(async () => ({ kind: 'missing' })),
    trashEntries: vi.fn<HostApi['trashEntries']>(async () => ({ kind: 'trashed', failed: [] })),
    newWorktreeOptions: vi.fn<HostApi['newWorktreeOptions']>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    worktreeSubmodules: vi.fn<HostApi['worktreeSubmodules']>(async () => []),
    createWorktree: vi.fn<HostApi['createWorktree']>(async () => ({
      ok: false,
      reason: 'failed',
      message: 'Not now.',
    })),
    removeWorktree: vi.fn<HostApi['removeWorktree']>(async () => ({ ok: true })),
    mergeWorktree: vi.fn<HostApi['mergeWorktree']>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    worktreeLosses: vi.fn<HostApi['worktreeLosses']>(async () => ({
      ok: true,
      losesWork: false,
    })),
    deleteWorktree: vi.fn<HostApi['deleteWorktree']>(async () => ({ ok: true })),
    windowFocused: vi.fn<HostApi['windowFocused']>(),
    createIssue: vi.fn<HostApi['createIssue']>(async () => ({ ok: false, message: 'Not now.' })),
    updateIssue: vi.fn<HostApi['updateIssue']>(async () => ({ ok: false, message: 'Not now.' })),
    deleteIssue: vi.fn<HostApi['deleteIssue']>(async () => ({ ok: true })),
    sendIssueToAgent: vi.fn<HostApi['sendIssueToAgent']>(async () => ({
      ok: false,
      reason: 'failed',
      message: 'Not now.',
    })),
    addIssueMedia: vi.fn<HostApi['addIssueMedia']>(async () => ({
      kind: 'error',
      message: 'Not now.',
    })),
    readIssueMedia: vi.fn<HostApi['readIssueMedia']>(async () => null),
    enqueueIssue: vi.fn<HostApi['enqueueIssue']>(async () => ({ ok: false, message: 'Not now.' })),
    dequeueIssue: vi.fn<HostApi['dequeueIssue']>(async () => ({ ok: true })),
    setQueuedAgent: vi.fn<HostApi['setQueuedAgent']>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    sendIssueChat: vi.fn<HostApi['sendIssueChat']>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    stopIssueChat: vi.fn<HostApi['stopIssueChat']>(),
    forgetIssueChat: vi.fn<HostApi['forgetIssueChat']>(),
    createRoutine: vi.fn<HostApi['createRoutine']>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    updateRoutine: vi.fn<HostApi['updateRoutine']>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    duplicateRoutine: vi.fn<HostApi['duplicateRoutine']>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    deleteRoutine: vi.fn<HostApi['deleteRoutine']>(async () => ({ ok: true })),
    runRoutine: vi.fn<HostApi['runRoutine']>(async () => ({ ok: false, message: 'Not now.' })),
  } satisfies HostApi
}

const STATE: HostState = {
  sessions: [SESSION, TERMINAL],
  savedSessions: [SAVED],
  chats: [CHAT],
  archived: [ARCHIVED],
  worktrees: { [ROOT]: [WORKTREE_INFO] },
  projectFolders: { [ROOT]: FOLDER },
  agents: AGENTS,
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

type Heard = {
  [K in keyof RemoteComputersEvents]: [K, ...RemoteComputersEvents[K]]
}[keyof RemoteComputersEvents]

/** Everything the client's window hears of the host's projects, in order. */
function listen(client: RemoteService): Heard[] {
  const heard: Heard[] = []
  const events = [
    'session-data',
    'session-updated',
    'session-hook-event',
    'sessions-added',
    'sessions-reconnected',
    'session-closed',
    'session-renamed',
    'session-resized',
    'saved-sessions-changed',
    'chats-changed',
    'archived-changed',
    'worktrees-changed',
    'worktrees-removed',
    'project-folder-changed',
    'files-changed',
    'issues-changed',
    'issues-deleted',
    'routines-changed',
  ] as const
  for (const event of events) {
    client.computers.on(event, (...args: unknown[]) => heard.push([event, ...args] as Heard))
  }
  return heard
}

/**
 * A host with the projects and the rest of `state`, sharing, and a client
 * paired and connected to it, which listens to what it hears of them.
 */
async function connect(
  state: () => HostState = () => STATE,
  {
    isLocal,
    callTimeoutMs,
    issues,
    routines,
    projects = () => PROJECTS,
  }: {
    isLocal?: (id: string) => boolean
    callTimeoutMs?: number
    issues?: () => Issue[]
    routines?: () => Routine[]
    projects?: () => RemoteProject[]
  } = {},
) {
  const host = new RemoteService({
    directory: path.join(folder, 'host'),
    listProjects: projects,
    name: 'Mac mini',
    host: { ports: () => [0] },
  })
  const client = new RemoteService({
    directory: path.join(folder, 'client'),
    listProjects: () => [],
    name: 'MacBook',
    isLocal,
    callTimeoutMs,
  })
  services.push(host, client)
  const api = fakeApi(state, issues, routines)
  host.setHostApi(api)
  const heard = listen(client)
  await client.start()
  await host.start()
  await host.setSharing(true)
  host.startPairing()
  const { sharing } = host.getState()
  if (sharing.pairing === null || sharing.pairing === 'locked') throw new Error('No code shown.')
  const settings = JSON.parse(
    fs.readFileSync(path.join(folder, 'host', 'settings.json'), 'utf8'),
  ) as { remotePort: number }
  const result = await client.addComputer(`127.0.0.1:${settings.remotePort}`, sharing.pairing.code)
  if (!result.ok) throw new Error(`Not paired: ${result.error}`)
  const id = result.computer.id
  await until(client, ({ computers }) => computers[0]?.agents !== null)
  return { host, client, api, heard, id, at: (hostPath: string) => remotePath(id, hostPath) }
}

describe('the projects of another computer', () => {
  it('show its sessions, saved sessions, worktrees, folders and agents, under its paths', async () => {
    const { client, heard, at } = await connect()

    expect(client.getState().computers[0]?.agents).toEqual(AGENTS)
    const session = { ...SESSION, projectRoot: at(ROOT), worktreePath: at(WORKTREE), issueId: null }
    const terminal = { ...TERMINAL, projectRoot: at(ROOT) }
    expect(client.computers.sessions()).toEqual([session, terminal])
    const saved = {
      ...SAVED,
      folder: at(WORKTREE),
      projectRoot: at(ROOT),
      worktreePath: at(WORKTREE),
    }
    expect(client.computers.savedSessions()).toEqual([saved])
    expect(client.computers.worktrees()).toEqual({
      [at(ROOT)]: [{ ...WORKTREE_INFO, path: at(WORKTREE) }],
    })
    expect(client.computers.projectFolders()).toEqual({ [at(ROOT)]: FOLDER })
    expect(client.computers.chats()).toEqual([{ ...CHAT, folder: at(CHATS) }])
    expect(client.computers.archived()).toEqual([
      { ...ARCHIVED, folder: at(WORKTREE), projectRoot: at(ROOT), worktreePath: at(WORKTREE) },
    ])
    // The window hears of the saved sessions, chats and worktrees before the sessions below them.
    expect(heard.map(([event]) => event)).toEqual([
      'saved-sessions-changed',
      'chats-changed',
      'archived-changed',
      'worktrees-changed',
      'project-folder-changed',
      'sessions-added',
    ])
    expect(heard.at(-1)).toEqual(['sessions-added', [session, terminal]])
  })

  it("show the issue a worktree was made for by the window's id of it, and none from a computer of an earlier version", async () => {
    const ofIssue = { ...WORKTREE_INFO, path: `${WORKTREE}-2`, issueId: 12 }
    // A worktree as a Hoot that recorded no issue for its worktrees tells of it.
    const earlier = Object.fromEntries(
      Object.entries({ ...WORKTREE_INFO, path: `${WORKTREE}-3` }).filter(
        ([key]) => key !== 'issueId',
      ),
    ) as unknown as WorktreeInfo
    const { client, at } = await connect(() => ({
      ...STATE,
      worktrees: { [ROOT]: [ofIssue, earlier] },
    }))
    expect(client.computers.worktrees()[at(ROOT)]).toEqual([
      { ...ofIssue, path: at(ofIssue.path), issueId: there(12) },
      { ...earlier, path: at(earlier.path), issueId: null },
    ])
  })

  it('show which worktrees are being deleted there, and none as told by a computer of an earlier version', async () => {
    const deleting = { ...WORKTREE_INFO, deleting: true }
    // A worktree as a Hoot that did not list those it deletes tells of it.
    const { deleting: _, ...earlier } = { ...WORKTREE_INFO, path: `${WORKTREE}-2` }
    const { client, at } = await connect(() => ({
      ...STATE,
      worktrees: { [ROOT]: [deleting, earlier as WorktreeInfo] },
    }))
    expect(client.computers.worktrees()[at(ROOT)]).toEqual([
      { ...deleting, path: at(WORKTREE) },
      { ...earlier, path: at(earlier.path), deleting: false },
    ])
  })

  it('pass on what happens there, under its paths', async () => {
    const { host, client, heard, at } = await connect()
    heard.length = 0

    host.broadcast('sessionData', SESSION.id, 'output', 13)
    host.broadcast('sessionData', TERMINAL.id, 'more', null)
    host.broadcast('sessionUpdated', { ...SESSION, status: 'exited', exit: null })
    const report: HookEventReport = { event: 'Stop', startedAt: 6, subagent: false, turn: null }
    host.broadcast('sessionHookEvent', SESSION.id, { ...report, folder: WORKTREE })
    host.broadcast('sessionRenamed', TERMINAL.id, 'Build')
    host.broadcast('sessionResized', SESSION.id, 90, 30)
    // Of a session the window does not know, and of no size a terminal can have.
    host.broadcast('sessionResized', 'gone', 90, 30)
    host.broadcast('sessionResized', SESSION.id, 0, 30)
    host.broadcast('sessionResized', SESSION.id, 90.5, 30)
    host.broadcast('worktreesChanged', ROOT, [])
    host.broadcast('worktreesRemoved', ROOT, [WORKTREE])
    host.broadcast('projectFolderChanged', ROOT, { ...FOLDER, branch: 'dev' })
    host.broadcast('savedSessionsChanged', [])
    host.broadcast('sessionClosed', TERMINAL.id)
    host.broadcast('agentsChanged', AGENTS.slice(1))

    await until(client, ({ computers }) => computers[0]?.agents?.length === 1)
    expect(heard).toEqual([
      ['session-data', SESSION.id, 'output', 13],
      ['session-data', TERMINAL.id, 'more', undefined],
      [
        'session-updated',
        {
          ...SESSION,
          projectRoot: at(ROOT),
          worktreePath: at(WORKTREE),
          issueId: null,
          status: 'exited',
        },
      ],
      // Without the folder on the host, which no window here has.
      ['session-hook-event', SESSION.id, report],
      ['session-renamed', TERMINAL.id, 'Build'],
      ['session-resized', SESSION.id, 90, 30],
      ['worktrees-changed', at(ROOT), []],
      ['worktrees-removed', at(ROOT), [at(WORKTREE)]],
      ['project-folder-changed', at(ROOT), { ...FOLDER, branch: 'dev' }],
      ['saved-sessions-changed'],
      ['session-closed', TERMINAL.id],
    ])
    expect(client.computers.sessions().map((session) => session.id)).toEqual([SESSION.id])
    expect(client.computers.savedSessions()).toEqual([])
    expect(client.computers.worktrees()).toEqual({ [at(ROOT)]: [] })
  })

  it('pass on what the window does with them, with the host’s paths', async () => {
    const { client, api, at } = await connect()
    const computer = client.computers.ofPath(at(ROOT))!
    expect(client.computers.ofSession(SESSION.id)).toBe(computer)
    expect(client.computers.ofSavedSession(SAVED.id)).toBe(computer)

    expect(await computer.sessionSnapshot(SESSION.id)).toEqual({
      ...SNAPSHOT,
      hookEvents: [{ event: 'Stop', startedAt: 5, subagent: false, turn: null }],
    })
    expect(api.getSessionSnapshot).toHaveBeenCalledWith(SESSION.id)
    computer.writeSession(SESSION.id, 'ls\r', false)
    computer.resizeSession(SESSION.id, 100, 30)
    computer.leaveSession(SESSION.id)
    computer.leaveSessions()
    computer.renameSession(SESSION.id, 'Login')
    computer.renameSavedSession(SAVED.id, 'Login')
    computer.setSavedSessionTitle(SAVED.id, 'Fixing the login')
    expect(await computer.deleteSavedSession(SAVED.id)).toEqual({ ok: true })
    await computer.closeSession(TERMINAL.id)

    expect(api.writeSession).toHaveBeenCalledWith(SESSION.id, 'ls\r', false)
    expect(api.resizeSession).toHaveBeenCalledWith(expect.any(String), SESSION.id, 100, 30)
    // As one viewer of the host's sessions.
    const viewer = api.resizeSession.mock.lastCall![0]
    expect(api.leaveSession).toHaveBeenCalledWith(viewer, SESSION.id)
    expect(api.viewerLeft).toHaveBeenCalledWith(viewer)
    expect(api.renameSession).toHaveBeenCalledWith(SESSION.id, 'Login')
    expect(api.renameSavedSession).toHaveBeenCalledWith(SAVED.id, 'Login')
    expect(api.setSavedSessionTitle).toHaveBeenCalledWith(SAVED.id, 'Fixing the login')
    expect(api.deleteSavedSession).toHaveBeenCalledWith(SAVED.id)
    expect(api.closeSession).toHaveBeenCalledWith(TERMINAL.id)

    expect(await computer.createSavedSession(at(ROOT), at(WORKTREE), 'claude')).toEqual({
      ok: false,
      message: 'Not now.',
    })
    expect(api.createSavedSession).toHaveBeenCalledWith(ROOT, WORKTREE, 'claude')

    const request: StartSessionRequest = {
      id: '6f1d2c1e-0000-4000-8000-000000000003',
      projectRoot: at(ROOT),
      worktreePath: at(WORKTREE),
      savedSessionId: SAVED.id,
      toolId: 'claude',
      issueId: null,
      cols: 80,
      rows: 24,
    }
    expect(await computer.startSession(request)).toEqual({ ok: false, message: 'Not now.' })
    expect(api.startSession).toHaveBeenCalledWith({
      ...request,
      projectRoot: ROOT,
      worktreePath: WORKTREE,
      chatId: null,
      agentId: null,
      issueId: null,
    })
    // Not a chat's in a worktree, an issue's, or one in another computer's folder.
    const refused = { ok: false, message: 'Invalid session request.' }
    expect(await computer.startSession({ ...request, chatId: 'chat-1' })).toEqual(refused)
    expect(await computer.startSession({ ...request, issueId: 3 })).toEqual(refused)
    expect(await computer.startSession({ ...request, projectRoot: ROOT })).toEqual(refused)
    expect(
      await computer.startSession({
        ...request,
        worktreePath: remotePath('cd'.repeat(32), WORKTREE),
      }),
    ).toEqual(refused)
    expect(api.startSession).toHaveBeenCalledTimes(1)
  })

  it('show a session the window started there as the host tells of it', async () => {
    let state = STATE
    const { host, client, api, heard, at } = await connect(() => state)
    heard.length = 0
    const started: SessionInfo = { ...TERMINAL, id: '6f1d2c1e-0000-4000-8000-000000000004' }
    api.startSession.mockImplementation(async () => {
      // As the host's Hoot does: it tells every computer, then answers.
      host.broadcast('sessionsAdded', [started])
      host.broadcast('sessionData', started.id, 'prompt', 1)
      host.broadcast('sessionUpdated', { ...started, program: 'vim' })
      state = { ...state, sessions: [...state.sessions, started] }
      return { ok: true as const, session: started } as never
    })
    const computer = client.computers.ofPath(at(ROOT))!

    const result = await computer.startSession({
      id: started.id,
      projectRoot: at(ROOT),
      worktreePath: null,
      toolId: 'shell',
      issueId: null,
      cols: 80,
      rows: 24,
    })
    // What it heard last, which is newer than the answer.
    const shown = { ...started, projectRoot: at(ROOT), program: 'vim' }
    expect(result).toEqual({ ok: true, session: shown })
    // The window has the session it started: it hears what it writes, not that it was added.
    expect(heard).toEqual([
      ['session-data', started.id, 'prompt', 1],
      ['session-updated', shown],
    ])
    expect(client.computers.sessions()).toContainEqual(shown)
  })

  it('leave out what the host sends that is not what it should be', async () => {
    const { host, client, heard, at } = await connect(() => ({
      ...STATE,
      sessions: [
        SESSION,
        // One in a folder that is no path, and one of an agent this Hoot does not know.
        { ...TERMINAL, projectRoot: 'relative/folder' },
        { ...TERMINAL, toolId: 'unknown' as never },
      ],
      chats: [CHAT, { ...CHAT, id: 'chat-2', folder: 'relative/folder' }],
      archived: [ARCHIVED, { ...ARCHIVED, id: 'saved-3', archivedAt: 'yesterday' as never }],
      worktrees: { [ROOT]: [WORKTREE_INFO, { ...WORKTREE_INFO, path: '' }], relative: [] },
      agents: [...AGENTS, { ...AGENTS[0]!, harness: 'unknown' as never }],
    }))
    expect(client.computers.sessions().map((session) => session.id)).toEqual([SESSION.id])
    expect(client.computers.worktrees()).toEqual({
      [at(ROOT)]: [{ ...WORKTREE_INFO, path: at(WORKTREE) }],
    })
    expect(client.computers.chats().map((chat) => chat.id)).toEqual([CHAT.id])
    expect(client.computers.archived().map((entry) => entry.id)).toEqual([ARCHIVED.id])
    expect(client.getState().computers[0]?.agents).toEqual(AGENTS)
    heard.length = 0

    host.broadcast('sessionData', 'unknown', 'output', 1)
    host.broadcast('worktreesChanged', '__proto__', [])
    host.broadcast('projectFolderChanged', ROOT, { missing: 'no' } as never)
    host.broadcast('sessionUpdated', { ...SESSION, toolId: 'unknown' } as never)
    host.broadcast('sessionRenamed', SESSION.id, 'Last')
    await vi.waitFor(() => expect(heard).toHaveLength(1))
    expect(heard).toEqual([['session-renamed', SESSION.id, 'Last']])
    expect(client.computers.projectFolders()).toEqual({ [at(ROOT)]: FOLDER })
  })

  it('never take a session or chat of this computer’s for the host’s', async () => {
    const { client } = await connect(() => STATE, {
      isLocal: (id) => [TERMINAL.id, SAVED.id, CHAT.id, ARCHIVED.id].includes(id),
    })
    expect(client.computers.sessions().map((session) => session.id)).toEqual([SESSION.id])
    expect(client.computers.savedSessions()).toEqual([])
    expect(client.computers.chats()).toEqual([])
    expect(client.computers.archived()).toEqual([])
    expect(client.computers.ofSession(TERMINAL.id)).toBeUndefined()
    expect(client.computers.ofRecord(CHAT.id)).toBeUndefined()
  })

  it('show again the sessions the window kept while the connection was down, as they are', async () => {
    let state = STATE
    const { host, client, heard, id } = await connect(() => state)
    heard.length = 0

    await host.setSharing(false)
    await until(client, ({ computers }) => computers[0]?.connection === 'offline')
    // The window keeps what it showed.
    expect(client.computers.sessions()).toHaveLength(2)
    const added: SessionInfo = { ...TERMINAL, id: '6f1d2c1e-0000-4000-8000-000000000005' }
    state = { ...state, sessions: [{ ...SESSION, status: 'exited' }, added] }
    await host.setSharing(true)
    client.reconnectComputer(id)
    await vi.waitFor(() => expect(heard.map(([event]) => event)).toContain('sessions-reconnected'))

    const events = heard.filter(([event]) => event.startsWith('session'))
    expect(events).toEqual([
      ['session-closed', TERMINAL.id],
      ['sessions-added', [expect.objectContaining({ id: added.id })]],
      ['sessions-reconnected', [expect.objectContaining({ id: SESSION.id, status: 'exited' })]],
    ])
  })

  it('take the paths of a Windows computer as they are, both ways', async () => {
    const root = 'C:\\Users\\someone\\api-server'
    const worktree = 'C:\\Users\\someone\\.hoot\\worktrees\\api-server\\fix-login'
    const session = { ...SESSION, projectRoot: root, worktreePath: worktree, issueId: null }
    const saved = { ...SAVED, folder: worktree, projectRoot: root, worktreePath: worktree }
    const worktreeInfo = { ...WORKTREE_INFO, path: worktree }
    const project = { id: 1, root, name: 'api-server' }
    const { client, api, at } = await connect(
      () => ({
        ...STATE,
        sessions: [session],
        savedSessions: [saved],
        chats: [],
        archived: [],
        worktrees: { [root]: [worktreeInfo] },
        projectFolders: { [root]: FOLDER },
      }),
      { projects: () => [project] },
    )
    await until(client, ({ computers }) => computers[0]?.projects.length === 1)
    expect(client.getState().computers[0]?.projects).toEqual([project])
    expect(client.computers.sessions()).toEqual([
      { ...session, projectRoot: at(root), worktreePath: at(worktree) },
    ])
    expect(client.computers.savedSessions()).toEqual([
      { ...saved, folder: at(worktree), projectRoot: at(root), worktreePath: at(worktree) },
    ])
    expect(client.computers.worktrees()).toEqual({
      [at(root)]: [{ ...worktreeInfo, path: at(worktree) }],
    })

    const computer = client.computers.ofPath(at(root))!
    await computer.listFolder(at(root), at(worktree), 'src/')
    expect(api.listFolder).toHaveBeenCalledWith(root, worktree, 'src/')
    const request: StartSessionRequest = {
      id: '6f1d2c1e-0000-4000-8000-000000000004',
      projectRoot: at(root),
      worktreePath: at(worktree),
      savedSessionId: null,
      toolId: 'shell',
      issueId: null,
      cols: 80,
      rows: 24,
    }
    await computer.startSession(request)
    expect(api.startSession).toHaveBeenCalledWith(
      expect.objectContaining({ projectRoot: root, worktreePath: worktree }),
    )
  })

  it('read and change the files of its folders, under its paths', async () => {
    const { client, api, at } = await connect()
    const computer = client.computers.ofPath(at(ROOT))!
    const version = { mtimeMs: 7, size: 3 }
    api.listFolder.mockResolvedValueOnce({
      kind: 'listed',
      entries: [
        { name: 'src', directory: true },
        // No name a folder's entry can have.
        { name: '../etc', directory: false },
        { name: 'README.md', directory: false },
      ],
    })
    expect(await computer.listFolder(at(ROOT), null, '')).toEqual({
      kind: 'listed',
      entries: [
        { name: 'src', directory: true },
        { name: 'README.md', directory: false },
      ],
    })
    expect(api.listFolder).toHaveBeenCalledWith(ROOT, null, '')
    // A picture's bytes, in base64 on the way.
    api.readFile.mockResolvedValueOnce({ kind: 'image', base64: 'AQID', version })
    expect(await computer.readFile(at(ROOT), at(WORKTREE), 'logo.png')).toEqual({
      kind: 'image',
      bytes: new Uint8Array([1, 2, 3]),
      version,
    })
    expect(api.readFile).toHaveBeenCalledWith(ROOT, WORKTREE, 'logo.png')
    api.addFile.mockResolvedValueOnce({ kind: 'added', file: 'a.png' })
    expect(
      await computer.addFile(at(ROOT), null, 'notes.md', 'a.png', new Uint8Array([1, 2, 3])),
    ).toEqual({ kind: 'added', file: 'a.png' })
    expect(api.addFile).toHaveBeenCalledWith(ROOT, null, 'notes.md', 'a.png', 'AQID')
    await computer.writeFile(at(ROOT), null, 'a.ts', 'x', version, true)
    await computer.createEntry(at(ROOT), null, 'b.ts')
    await computer.renameEntry(at(ROOT), null, 'b.ts', 'c.ts')
    expect(await computer.trashEntries(at(ROOT), null, ['c.ts'])).toEqual({
      kind: 'trashed',
      failed: [],
    })
    expect(api.writeFile).toHaveBeenCalledWith(ROOT, null, 'a.ts', 'x', version, true)
    expect(api.createEntry).toHaveBeenCalledWith(ROOT, null, 'b.ts')
    expect(api.renameEntry).toHaveBeenCalledWith(ROOT, null, 'b.ts', 'c.ts')
    expect(api.trashEntries).toHaveBeenCalledWith(ROOT, null, ['c.ts'])
    api.entryLocation.mockResolvedValueOnce(`${ROOT}/a.ts`)
    expect(await computer.entryLocation(at(ROOT), null, 'a.ts')).toBe(`${ROOT}/a.ts`)

    // Not by this computer's paths, nor in another computer's worktree.
    const refused = { kind: 'error', message: 'Not a folder of the panel.' }
    expect(await computer.listFolder(ROOT, null, '')).toEqual(refused)
    expect(
      await computer.readFile(at(ROOT), remotePath('cd'.repeat(32), WORKTREE), 'a.ts'),
    ).toEqual(refused)
    // Nor what the host answers in a way this Hoot cannot read.
    api.createEntry.mockResolvedValueOnce({ kind: 'made' } as never)
    expect(await computer.createEntry(at(ROOT), null, 'd.ts')).toEqual({
      kind: 'error',
      message: 'Mac mini answered in a way this Hoot cannot read.',
    })
    // A picture too large for a line goes nowhere.
    const large = new Uint8Array(MAX_REMOTE_ADDED_FILE_BYTES + 1)
    expect(await computer.addFile(at(ROOT), null, 'notes.md', 'big.png', large)).toMatchObject({
      kind: 'error',
    })
    expect(api.addFile).toHaveBeenCalledTimes(1)
  })

  it('list the files of its folders and find one by its path, none of them outside the folder', async () => {
    const { client, api, at } = await connect()
    const computer = client.computers.ofPath(at(ROOT))!
    api.listFiles.mockResolvedValueOnce({
      files: ['src/a.ts', '/etc/passwd', '../b.ts', 'docs/', '', 'README.md'],
      changed: ['README.md', '/etc/hosts'],
    })
    expect(await computer.listFiles(at(ROOT), at(WORKTREE))).toEqual({
      files: ['src/a.ts', 'README.md'],
      changed: ['README.md'],
    })
    expect(api.listFiles).toHaveBeenCalledWith(ROOT, WORKTREE)
    const found = { path: 'src/a.ts', folder: 'src' }
    api.findFile.mockResolvedValueOnce(found)
    expect(await computer.findFile(at(ROOT), null, 'src/a.ts:3')).toEqual(found)
    expect(api.findFile).toHaveBeenCalledWith(ROOT, null, 'src/a.ts:3')
    expect(await computer.findFile(at(ROOT), null, 'gone.ts')).toBeNull()
    api.findFile.mockResolvedValueOnce({ path: '/etc/passwd', folder: '/etc' })
    expect(await computer.findFile(at(ROOT), null, '/etc/passwd')).toBeNull()

    // A Hoot from before it could, and a folder that is not its own.
    api.listFiles.mockRejectedValueOnce(new Error('No such function.'))
    api.findFile.mockRejectedValueOnce(new Error('No such function.'))
    const none = { files: [], changed: [] }
    expect(await computer.listFiles(at(ROOT), null)).toEqual(none)
    expect(await computer.findFile(at(ROOT), null, 'a.ts')).toBeNull()
    expect(await computer.listFiles(ROOT, null)).toEqual(none)
    expect(await computer.findFile(ROOT, null, 'a.ts')).toBeNull()
    expect(api.listFiles).toHaveBeenCalledTimes(2)
  })

  it('follow the files the window shows there, also after the connection was down', async () => {
    const { host, client, api, heard, id, at } = await connect()
    const computer = client.computers.ofPath(at(ROOT))!
    heard.length = 0

    computer.watchFiles(at(ROOT), at(WORKTREE), ['src/', 'a.ts'])
    await vi.waitFor(() => expect(api.watchFiles).toHaveBeenCalledTimes(1))
    const [viewer, ...asked] = api.watchFiles.mock.lastCall!
    expect(asked).toEqual([ROOT, WORKTREE, ['src/', 'a.ts']])
    host.tell(viewer, 'filesChanged', WORKTREE, 'a.ts')
    await vi.waitFor(() => expect(heard).toEqual([['files-changed', at(WORKTREE), 'a.ts']]))

    // Back, it follows them again, and looks at them again.
    heard.length = 0
    await host.setSharing(false)
    await until(client, ({ computers }) => computers[0]?.connection === 'offline')
    await host.setSharing(true)
    client.reconnectComputer(id)
    await vi.waitFor(() => expect(api.watchFiles).toHaveBeenCalledTimes(2))
    expect(api.watchFiles.mock.lastCall!.slice(1)).toEqual([ROOT, WORKTREE, ['src/', 'a.ts']])
    expect(api.watchFiles.mock.lastCall![0]).not.toBe(viewer)
    expect(heard.filter(([event]) => event === 'files-changed')).toEqual([
      ['files-changed', at(WORKTREE), ''],
      ['files-changed', at(WORKTREE), 'src/'],
      ['files-changed', at(WORKTREE), 'a.ts'],
    ])

    computer.watchFiles(null, null, [])
    await vi.waitFor(() =>
      expect(api.watchFiles).toHaveBeenLastCalledWith(expect.any(String), null, null, []),
    )
  })

  it('make, merge and delete its worktrees there, under its paths', async () => {
    const { host, client, api, heard, at } = await connect()
    const computer = client.computers.ofPath(at(ROOT))!
    const options = {
      branches: ['main', 'fix-login'],
      current: 'main',
      nested: [
        { relativePath: 'packages/ui', branches: ['main'], current: 'main', hasCommits: true },
      ],
      source: {
        branch: 'fix-login',
        innerMembers: [{ relativePath: 'packages/ui', branch: null }],
      },
    }
    api.newWorktreeOptions.mockResolvedValueOnce({ ok: true, options })
    expect(await computer.newWorktreeOptions(at(ROOT), at(WORKTREE))).toEqual({
      ok: true,
      options,
    })
    expect(api.newWorktreeOptions).toHaveBeenCalledWith(ROOT, WORKTREE)
    // No worktree to make it from goes as `null`.
    await computer.newWorktreeOptions(at(ROOT))
    expect(api.newWorktreeOptions).toHaveBeenLastCalledWith(ROOT, null)
    api.worktreeSubmodules.mockResolvedValueOnce(['vendor/lib'])
    const participants = [{ relativePath: '', base: 'main' }]
    expect(await computer.worktreeSubmodules(at(ROOT), participants)).toEqual(['vendor/lib'])
    expect(api.worktreeSubmodules).toHaveBeenCalledWith(ROOT, participants)

    // As the host's Hoot does: it lists the worktree and the session, then answers.
    const created: WorktreeInfo = { ...WORKTREE_INFO, path: `${ROOT}-new`, name: 'New' }
    const session: SavedSessionInfo = {
      ...SAVED,
      id: 'saved-2',
      folder: created.path,
      worktreePath: created.path,
    }
    api.createWorktree.mockImplementation(async () => {
      host.broadcast('worktreesChanged', ROOT, [WORKTREE_INFO, created])
      host.broadcast('savedSessionsChanged', [SAVED, session])
      return { ok: true, path: created.path, branch: 'new', name: 'New', session, warning: null }
    })
    heard.length = 0
    const request = {
      projectRoot: at(ROOT),
      name: 'New',
      agentId: 'claude',
      base: 'main',
      nested: [],
    }
    const shown = {
      ...session,
      folder: at(created.path),
      projectRoot: at(ROOT),
      worktreePath: at(created.path),
    }
    expect(await computer.createWorktree(request)).toEqual({
      ok: true,
      path: at(created.path),
      branch: 'new',
      name: 'New',
      session: shown,
      warning: null,
    })
    expect(api.createWorktree).toHaveBeenCalledWith({ ...request, projectRoot: ROOT })
    expect(heard.map(([event]) => event)).toEqual(['worktrees-changed', 'saved-sessions-changed'])

    // Delete deletes it there, by its paths there.
    expect(await computer.worktreeLosses(at(ROOT), at(created.path))).toEqual({
      ok: true,
      losesWork: false,
    })
    expect(api.worktreeLosses).toHaveBeenCalledWith(ROOT, created.path)
    expect(await computer.deleteWorktree(at(ROOT), at(created.path), true)).toEqual({ ok: true })
    expect(api.deleteWorktree).toHaveBeenCalledWith(ROOT, created.path, true)
    // Merge is asked there, and what came of it shows by this computer's ids and paths.
    expect(await computer.mergeWorktree(at(ROOT), at(WORKTREE), 'claude')).toEqual({
      ok: false,
      message: 'Not now.',
    })
    expect(api.mergeWorktree).toHaveBeenCalledWith(ROOT, WORKTREE, 'claude')
    api.mergeWorktree.mockResolvedValueOnce({ ok: true, merge: 'sent', sessionId: SESSION.id })
    expect(await computer.mergeWorktree(at(ROOT), at(WORKTREE), null)).toEqual({
      ok: true,
      merge: 'sent',
      sessionId: SESSION.id,
    })
    expect(api.mergeWorktree).toHaveBeenLastCalledWith(ROOT, WORKTREE, null)
    api.mergeWorktree.mockResolvedValueOnce({ ok: true, merge: 'start', session: SAVED })
    expect(await computer.mergeWorktree(at(ROOT), at(WORKTREE), null)).toEqual({
      ok: true,
      merge: 'start',
      session: {
        ...SAVED,
        folder: at(WORKTREE),
        projectRoot: at(ROOT),
        worktreePath: at(WORKTREE),
      },
    })
    expect(await computer.removeWorktree(at(ROOT), at(WORKTREE))).toEqual({ ok: true })
    expect(api.removeWorktree).toHaveBeenCalledWith(ROOT, WORKTREE)

    // Not by this computer's paths, nor another computer's.
    const refused = { ok: false, message: 'Invalid request.' }
    expect(await computer.removeWorktree(ROOT, at(WORKTREE))).toEqual(refused)
    expect(await computer.mergeWorktree(at(ROOT), WORKTREE, 'claude')).toEqual(refused)
    expect(await computer.worktreeLosses(at(ROOT), remotePath('cd'.repeat(32), WORKTREE))).toEqual(
      refused,
    )
    expect(await computer.deleteWorktree(ROOT, at(WORKTREE), false)).toEqual({
      ...refused,
      reason: 'failed',
    })
    expect(await computer.createWorktree({ ...request, projectRoot: ROOT })).toEqual({
      ok: false,
      reason: 'invalid',
      message: 'Invalid request.',
    })
    expect(await computer.newWorktreeOptions(ROOT)).toEqual({
      ok: false,
      message: 'Invalid project.',
    })
    expect(await computer.worktreeSubmodules(ROOT, participants)).toEqual([])
    expect(api.mergeWorktree).toHaveBeenCalledTimes(3)
    expect(api.createWorktree).toHaveBeenCalledTimes(1)
    // Nor a session the host did not list, or options it gave in a way this Hoot cannot read.
    const unlisted: SavedSessionInfo = { ...SAVED, id: 'saved-9' }
    api.mergeWorktree.mockResolvedValueOnce({ ok: true, merge: 'start', session: unlisted })
    const unreadable = 'Mac mini answered in a way this Hoot cannot read.'
    expect(await computer.mergeWorktree(at(ROOT), at(WORKTREE), 'claude')).toEqual({
      ok: false,
      message: unreadable,
    })
    api.mergeWorktree.mockResolvedValueOnce({ ok: true, merge: 'sent', sessionId: 'session-9' })
    expect(await computer.mergeWorktree(at(ROOT), at(WORKTREE), null)).toEqual({
      ok: false,
      message: unreadable,
    })
    api.newWorktreeOptions.mockResolvedValueOnce({
      ok: true,
      options: { ...options, branches: [''] },
    })
    expect(await computer.newWorktreeOptions(at(ROOT))).toEqual({ ok: false, message: unreadable })

    // As the window gets the focus, the host reads its worktrees again: a folder gone there shows.
    client.computers.windowFocused()
    await vi.waitFor(() => expect(api.windowFocused).toHaveBeenCalledTimes(1))
  })

  it('wait for Git there for as long as it takes, and for the rest only so long', async () => {
    const { api, at, client } = await connect(() => STATE, { callTimeoutMs: 200 })
    const computer = client.computers.ofPath(at(ROOT))!
    api.removeWorktree.mockImplementationOnce(() => later({ ok: true }))
    expect(await computer.removeWorktree(at(ROOT), at(WORKTREE))).toEqual({ ok: true })
    api.listFolder.mockImplementationOnce(() => later({ kind: 'missing' }))
    expect(await computer.listFolder(at(ROOT), null, '')).toEqual({
      kind: 'error',
      message: 'The other computer did not answer in time.',
    })
    // The connection stays up, and the answer that came too late is dropped.
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(await computer.listFolder(at(ROOT), null, '')).toEqual({ kind: 'missing' })
  })

  it('go from the window once the computer is removed', async () => {
    const { client, heard, id, at } = await connect()
    heard.length = 0

    client.removeComputer(id)
    expect(heard).toEqual([
      ['session-closed', SESSION.id],
      ['session-closed', TERMINAL.id],
      ['saved-sessions-changed'],
      ['chats-changed'],
      ['archived-changed'],
      ['worktrees-changed', at(ROOT), []],
    ])
    expect(client.computers.sessions()).toEqual([])
    expect(client.computers.savedSessions()).toEqual([])
    expect(client.computers.chats()).toEqual([])
    expect(client.computers.archived()).toEqual([])
    expect(client.computers.ofPath(at(ROOT))).toBeUndefined()
  })
})

const ISSUE: Issue = {
  id: 12,
  projectId: 1,
  title: 'Retry webhooks',
  description: 'With backoff.',
  status: 'in_progress',
  priority: 2,
  createdAt: 10,
  completedAt: null,
  branch: 'fix/retry-webhooks',
}
const LOOSE: Issue = { ...ISSUE, id: 13, projectId: null, title: 'Read the logs', branch: null }
const HOST_ISSUES: Issue[] = [ISSUE, LOOSE]

/** What the window hears of a computer's issues, in order. */
const ofIssues = (heard: Heard[]) => heard.filter(([event]) => event.startsWith('issues-'))

/** An id of the computer's, as the window knows it: it is the first computer added. */
const there = (id: number) => remoteId(1, id)

describe('the issues of another computer', () => {
  it('show by ids of their own in the window', async () => {
    const { client, heard } = await connect(() => STATE, { issues: () => HOST_ISSUES })
    await vi.waitFor(() => expect(client.computers.issues()).toHaveLength(2))

    expect(client.getState().computers[0]?.slot).toBe(1)
    expect(client.computers.issues()).toEqual([
      { ...ISSUE, id: there(12), projectId: there(1) },
      { ...LOOSE, id: there(13) },
    ])
    expect(ofIssues(heard).map(([event]) => event)).toEqual(['issues-changed'])
  })

  it('have no branch from a computer of a version before issues had them', async () => {
    // As a Hoot before issues had branches tells of them.
    const earlier = HOST_ISSUES.map(
      (issue) =>
        Object.fromEntries(
          Object.entries(issue).filter(([key]) => key !== 'branch'),
        ) as unknown as Issue,
    )
    const { client } = await connect(() => STATE, { issues: () => earlier })
    await vi.waitFor(() => expect(client.computers.issues()).toHaveLength(2))
    expect(client.computers.issues().map((issue) => issue.branch)).toEqual([null, null])
  })

  it('come in parts, so that no line is too long', async () => {
    expect(
      listingParts(Array.from({ length: 25_000 }, (_, index) => index)).map((part) => part.length),
    ).toEqual([10_000, 10_000, 5_000])
    const long = 'x'.repeat(5 * 1024 * 1024)
    expect(listingParts([long, long, 'short']).map((part) => part.length)).toEqual([1, 2])

    const many = Array.from({ length: 25_000 }, (_, index) => ({ ...LOOSE, id: index + 1 }))
    const { client } = await connect(() => STATE, { issues: () => many })
    // Megabytes go through TLS and JSON: a slow machine takes more than a second.
    await vi.waitFor(() => expect(client.computers.issues()).toHaveLength(25_000), {
      timeout: 20_000,
    })
  })

  it('pass on what happens to them there, leaving out what is not what it should be', async () => {
    const { host, client, heard } = await connect(() => STATE, { issues: () => HOST_ISSUES })
    await vi.waitFor(() => expect(client.computers.issues()).toHaveLength(2))
    heard.length = 0

    host.broadcast('issuesChanged', [
      { ...ISSUE, title: 'Retry webhooks twice' },
      // An id no window here can take, and a status this Hoot does not know.
      { ...ISSUE, id: REMOTE_ID_SCALE },
      { ...ISSUE, id: 14, status: 'started' as Issue['status'] },
    ])
    host.broadcast('issuesDeleted', [13, 99])

    await vi.waitFor(() => expect(heard.at(-1)?.[0]).toBe('issues-deleted'))
    expect(heard).toEqual([
      [
        'issues-changed',
        [{ ...ISSUE, id: there(12), projectId: there(1), title: 'Retry webhooks twice' }],
      ],
      ['issues-deleted', [there(13)]],
    ])
    expect(client.computers.issues().map((issue) => issue.title)).toEqual(['Retry webhooks twice'])
  })

  it('show again as the host lists them, once it lists other projects', async () => {
    let projects = PROJECTS
    let listing = HOST_ISSUES
    const { host, client, heard, api } = await connect(() => STATE, {
      issues: () => listing,
      projects: () => projects,
    })
    await vi.waitFor(() => expect(client.computers.issues()).toHaveLength(2))
    heard.length = 0

    // The same projects again: the issues are not listed again.
    host.projectsChanged()
    expect(api.issues).toHaveBeenCalledTimes(1)
    projects = []
    listing = [LOOSE]
    host.projectsChanged()
    await vi.waitFor(() => expect(client.computers.issues()).toEqual([{ ...LOOSE, id: there(13) }]))
    expect(api.issues).toHaveBeenCalledTimes(2)
    expect(ofIssues(heard)).toEqual([['issues-deleted', [there(12)]]])
  })

  it('change there as the window changes them, by the host’s ids', async () => {
    const { client, api } = await connect(() => STATE, { issues: () => HOST_ISSUES })
    await vi.waitFor(() => expect(client.computers.issues()).toHaveLength(2))
    const issues = client.computers.ofId(there(12))!.issues
    const draft = { title: 'New', description: '', status: 'todo' as const, priority: 0 as const }

    api.createIssue.mockResolvedValueOnce({ ok: true, issue: { ...ISSUE, id: 14 } })
    expect(await issues.createIssue({ ...draft, projectId: there(1) })).toEqual({
      ok: true,
      issue: { ...ISSUE, id: there(14), projectId: there(1) },
    })
    expect(api.createIssue).toHaveBeenCalledWith({ ...draft, projectId: 1 })
    api.updateIssue.mockResolvedValueOnce({ ok: true, issue: { ...ISSUE, projectId: null } })
    expect(await issues.updateIssue(there(12), { projectId: null })).toEqual({
      ok: true,
      issue: { ...ISSUE, id: there(12), projectId: null },
    })
    expect(api.updateIssue).toHaveBeenCalledWith(12, { projectId: null })
    expect(await issues.deleteIssue(there(13))).toEqual({ ok: true })
    expect(api.deleteIssue).toHaveBeenCalledWith(13)

    // Nothing goes there by the ids of this computer's, or of another computer's.
    const invalid = { ok: false, message: 'Invalid request.' }
    expect(await issues.updateIssue(12, { title: 'T' })).toEqual(invalid)
    expect(await issues.updateIssue(there(12), { projectId: remoteId(2, 1) })).toEqual(invalid)
    expect(await issues.deleteIssue(remoteId(2, 13))).toEqual(invalid)
    expect(await issues.createIssue({ ...draft, projectId: 1 })).toEqual(invalid)
    expect(api.updateIssue).toHaveBeenCalledTimes(1)
    expect(api.deleteIssue).toHaveBeenCalledTimes(1)
    expect(api.createIssue).toHaveBeenCalledTimes(1)

    // Nor is what it answers taken when it is not what it should be.
    api.updateIssue.mockResolvedValueOnce({ ok: true, issue: { ...ISSUE, id: 'x' } } as never)
    expect(await issues.updateIssue(there(12), { title: 'T' })).toEqual({
      ok: false,
      message: 'Mac mini answered in a way this Hoot cannot read.',
    })
  })

  it('go to an agent there, in a worktree there, under its paths', async () => {
    const { host, client, api, at } = await connect(() => STATE, {
      issues: () => HOST_ISSUES,
      callTimeoutMs: 200,
    })
    await vi.waitFor(() => expect(client.computers.issues()).toHaveLength(2))
    const worktree = '/Users/someone/.hoot/worktrees/api-server/issue-12'
    const sent = { ...SAVED, id: 'saved-2', folder: worktree, worktreePath: worktree }
    api.sendIssueToAgent.mockImplementation(async () => {
      // Listed before the answer, as the host's chats tell of it.
      host.broadcast('savedSessionsChanged', [SAVED, sent])
      // Making a worktree takes Git as long as it takes.
      return later({ ok: true, path: worktree, branch: 'issue-12', session: sent, warning: null })
    })
    const computer = client.computers.ofPath(at(ROOT))!
    expect(await computer.sendIssueToAgent(at(ROOT), there(12), 'claude')).toEqual({
      ok: true,
      path: at(worktree),
      branch: 'issue-12',
      session: { ...sent, folder: at(worktree), projectRoot: at(ROOT), worktreePath: at(worktree) },
      warning: null,
    })
    expect(api.sendIssueToAgent).toHaveBeenCalledWith(ROOT, 12, 'claude')
    expect(await computer.sendIssueToAgent(at(ROOT), 12, 'claude')).toEqual({
      ok: false,
      reason: 'invalid',
      message: 'Invalid request.',
    })
  })

  it('go from the window once the computer is removed', async () => {
    const { client, heard, id } = await connect(() => STATE, { issues: () => HOST_ISSUES })
    await vi.waitFor(() => expect(client.computers.issues()).toHaveLength(2))
    heard.length = 0

    client.removeComputer(id)
    expect(ofIssues(heard)).toEqual([['issues-deleted', [there(12), there(13)]]])
    expect(client.computers.issues()).toEqual([])
    expect(client.computers.ofId(there(12))).toBeUndefined()
  })
})

/**
 * The connection to the host as a computer that calls what the window here
 * does not, such as a phone: its functions there, and its own, which a test
 * replaces to hear what the host tells it.
 */
function hostRpc(client: RemoteService, root: string) {
  const computer = client.computers.ofPath(root)
  const rpc = (computer as unknown as { rpc: BirpcReturn<HostFunctions, ClientFunctions> | null })
    ?.rpc
  if (rpc == null) throw new Error('Not connected.')
  return rpc
}

const QUEUED: QueuedIssue = {
  issueId: 12,
  agent: { id: 'claude', name: 'Claude subscription', harness: 'claude', providerId: 'anthropic' },
  queuedAt: 1_000,
}

describe('the queue and the chat of a computer connected to this one', () => {
  it('are told it as it connects, after the issues, and each change to it', async () => {
    const { host, client, api, at } = await connect(() => STATE, { issues: () => HOST_ISSUES })
    api.queue.mockReturnValue([QUEUED])
    await vi.waitFor(() => expect(api.queue).toHaveBeenCalled())
    expect(api.issues.mock.invocationCallOrder[0]).toBeLessThan(
      api.queue.mock.invocationCallOrder[0],
    )
    const rpc = hostRpc(client, at(ROOT))
    const queueChanged = vi.fn<ClientFunctions['queueChanged']>()
    rpc.$functions.queueChanged = queueChanged
    host.broadcast('queueChanged', [])
    await vi.waitFor(() => expect(queueChanged).toHaveBeenCalledWith([]))
  })

  it('change the queue there by the host’s ids', async () => {
    const { client, api, at } = await connect(() => STATE, { issues: () => HOST_ISSUES })
    const rpc = hostRpc(client, at(ROOT))
    api.enqueueIssue.mockResolvedValue({ ok: true })
    expect(await rpc.enqueueIssue(12, 'claude')).toEqual({ ok: true })
    expect(api.enqueueIssue).toHaveBeenCalledWith(12, 'claude')
    expect(await rpc.setQueuedAgent(12, 'pi')).toEqual({ ok: false, message: 'Not now.' })
    expect(api.setQueuedAgent).toHaveBeenCalledWith(12, 'pi')
    expect(await rpc.dequeueIssue(12)).toEqual({ ok: true })
    expect(api.dequeueIssue).toHaveBeenCalledWith(12)
  })

  it('talk with the agent that writes issues there as the computer they are, for as long as it takes', async () => {
    const { host, client, api, at } = await connect(() => STATE, { callTimeoutMs: 200 })
    // The host knows the computer by the fingerprint it paired with.
    const id = host.getState().paired[0]!.id
    const rpc = hostRpc(client, at(ROOT))
    const activity = vi.fn<ClientFunctions['issueChatActivity']>()
    rpc.$functions.issueChatActivity = activity
    api.sendIssueChat.mockImplementation(async (computer) => {
      host.tellComputer(computer as string, 'issueChatActivity', 'talk-1', { kind: 'thinking' })
      // The agent takes as long as it works.
      return later({ ok: true, value: { kind: 'reply', text: 'Which project?' } })
    })
    const turn = {
      conversation: 'talk-1',
      picked: null,
      agentId: 'opencode',
      text: 'The login page is slow',
      draft: null,
      attachments: [],
    }
    expect(await rpc.sendIssueChat(turn)).toEqual({
      ok: true,
      value: { kind: 'reply', text: 'Which project?' },
    })
    expect(api.sendIssueChat).toHaveBeenCalledWith(id, turn)
    expect(activity).toHaveBeenCalledWith('talk-1', { kind: 'thinking' })
    // Another computer hears nothing of it.
    host.tellComputer('someone-else', 'issueChatActivity', 'talk-1', { kind: 'writing' })
    await rpc.stopIssueChat('talk-1')
    await rpc.forgetIssueChat('talk-1')
    await vi.waitFor(() => expect(api.forgetIssueChat).toHaveBeenCalledWith(id, 'talk-1'))
    expect(api.stopIssueChat).toHaveBeenCalledWith(id, 'talk-1')
    expect(activity).toHaveBeenCalledTimes(1)
  })
})

describe('the chats and the archive of another computer', () => {
  it('pass on what happens to them there, under its paths', async () => {
    const { host, client, heard, at } = await connect()
    heard.length = 0

    const renamed = { ...CHAT, customName: 'Trip' }
    host.broadcast('chatsChanged', [renamed, { ...CHAT, id: 'chat-2', toolId: 'unknown' as never }])
    host.broadcast('archivedChanged', [])
    await vi.waitFor(() => expect(heard).toHaveLength(2))
    expect(heard).toEqual([['chats-changed'], ['archived-changed']])
    expect(client.computers.chats()).toEqual([{ ...renamed, folder: at(CHATS) }])
    expect(client.computers.archived()).toEqual([])
  })

  it('start a session of a chat there, in its folder, and only of one it has', async () => {
    const { client, api, at } = await connect()
    const computer = client.computers.ofRecord(CHAT.id)!
    expect(client.computers.ofChat(CHAT.id)).toBe(computer)
    expect(client.computers.ofRecord(ARCHIVED.id)).toBe(computer)
    const started: SessionInfo = {
      ...TERMINAL,
      id: '6f1d2c1e-0000-4000-8000-000000000009',
      projectRoot: CHATS,
      chatId: CHAT.id,
      toolId: 'claude',
    }
    api.startSession.mockResolvedValueOnce({ ok: true, session: started })
    const request: StartSessionRequest = {
      id: started.id,
      projectRoot: at(CHATS),
      worktreePath: null,
      chatId: CHAT.id,
      toolId: 'claude',
      issueId: null,
      cols: 80,
      rows: 24,
    }
    expect(await computer.startSession(request)).toEqual({
      ok: true,
      session: { ...started, projectRoot: at(CHATS), issueId: null },
    })
    expect(api.startSession).toHaveBeenCalledWith({
      ...request,
      projectRoot: CHATS,
      savedSessionId: null,
      agentId: null,
    })
    for (const refused of [
      { ...request, id: 'other-1', chatId: 'chat-2' },
      { ...request, id: 'other-2', worktreePath: at(WORKTREE) },
    ]) {
      expect(await computer.startSession(refused)).toEqual({
        ok: false,
        message: 'Invalid session request.',
      })
    }
    expect(api.startSession).toHaveBeenCalledTimes(1)
  })

  it('pass on what the window does with them, which the host lists before it answers', async () => {
    const { host, client, api, at } = await connect()
    const computer = client.computers.ofChat(CHAT.id)!
    const made = { ...CHAT, id: 'chat-3', folder: '/Users/someone/.hoot/chats/codex-1' }
    api.createChat.mockImplementationOnce(async () => {
      host.broadcast('chatsChanged', [made, CHAT])
      return { ok: true, chat: made }
    })
    expect(await computer.createChat('agent-2')).toEqual({
      ok: true,
      chat: { ...made, folder: at(made.folder) },
    })
    expect(api.createChat).toHaveBeenCalledWith('agent-2')
    // One the host did not list is not taken.
    api.createChat.mockResolvedValueOnce({ ok: true, chat: { ...made, id: 'chat-4' } })
    expect(await computer.createChat('agent-2')).toEqual({
      ok: false,
      message: 'Mac mini answered in a way this Hoot cannot read.',
    })
    computer.renameChat(CHAT.id, 'Trip')
    computer.setChatTitle(CHAT.id, 'Plans')
    await vi.waitFor(() => expect(api.setChatTitle).toHaveBeenCalledWith(CHAT.id, 'Plans'))
    expect(api.renameChat).toHaveBeenCalledWith(CHAT.id, 'Trip')
    expect(await computer.archiveSession(CHAT.id)).toEqual({ ok: true, archived: true })
    expect(api.archiveSession).toHaveBeenCalledWith(CHAT.id)
    expect(await computer.unarchiveSession(ARCHIVED.id)).toEqual({ ok: true })
    expect(api.unarchiveSession).toHaveBeenCalledWith(ARCHIVED.id)
    expect(await computer.deleteChat(CHAT.id)).toEqual({ ok: true })
    expect(api.deleteChat).toHaveBeenCalledWith(CHAT.id)
  })

  it('fail with why while the host is offline, and stay as last listed', async () => {
    const { host, client, id } = await connect()
    await host.setSharing(false)
    await until(client, ({ computers }) => computers[0]?.connection === 'offline')
    expect(client.computers.chats()).toHaveLength(1)
    expect(client.computers.archived()).toHaveLength(1)
    const computer = client.computers.byId(id)!
    const offline = { ok: false, message: 'Mac mini is not connected.' }
    expect(await computer.createChat('claude')).toEqual(offline)
    expect(await computer.archiveSession(CHAT.id)).toEqual(offline)
    expect(await computer.routines.deleteRoutine(there(3))).toEqual(offline)
  })
})

const ROUTINE: Routine = {
  id: 3,
  name: 'Sync upstream mirror',
  prompt: 'Pull upstream/main and push to mirror/main.',
  projectId: 1,
  target: 'worktree',
  agentId: 'agent-2',
  pinned: false,
  lastRunAt: null,
  createdAt: 20,
  updatedAt: 20,
}
/** One of no project, which runs as a chat there. */
const NEWS: Routine = { ...ROUTINE, id: 4, name: 'Read the news', projectId: null, target: 'local' }

describe('the routines of another computer', () => {
  it('show by ids of their own in the window, as the host lists them', async () => {
    let routines = [ROUTINE, NEWS]
    const { host, client, heard } = await connect(() => STATE, { routines: () => routines })
    await vi.waitFor(() => expect(client.computers.routines()).toHaveLength(2))
    expect(client.computers.routines()).toEqual([
      { ...ROUTINE, id: there(3), projectId: there(1) },
      { ...NEWS, id: there(4) },
    ])
    expect(heard.filter(([event]) => event === 'routines-changed')).toHaveLength(1)
    heard.length = 0

    // Listed again as they change there, leaving out one this Hoot cannot read.
    routines = [
      { ...ROUTINE, pinned: true },
      { ...NEWS, target: 'elsewhere' as never },
    ]
    host.routinesChanged()
    await vi.waitFor(() => expect(heard).toEqual([['routines-changed']]))
    expect(client.computers.routines()).toEqual([
      { ...ROUTINE, id: there(3), projectId: there(1), pinned: true },
    ])
    // Not told when nothing changed.
    host.routinesChanged()
    host.broadcast('sessionRenamed', SESSION.id, 'Last')
    await vi.waitFor(() => expect(heard.at(-1)?.[0]).toBe('session-renamed'))
    expect(heard.filter(([event]) => event === 'routines-changed')).toHaveLength(1)
  })

  it('come in parts, so that no line is too long', async () => {
    const long = 'x'.repeat(200_000)
    const many = Array.from({ length: 60 }, (_, index) => ({
      ...ROUTINE,
      id: index + 1,
      prompt: long,
    }))
    const { client } = await connect(() => STATE, { routines: () => many })
    // Megabytes go through TLS and JSON: a slow machine takes more than a second.
    await vi.waitFor(() => expect(client.computers.routines()).toHaveLength(60), {
      timeout: 20_000,
    })
  })

  it('show again as the host lists them, once it lists other projects', async () => {
    let projects = PROJECTS
    let routines = [ROUTINE, NEWS]
    const { host, client, api } = await connect(() => STATE, {
      routines: () => routines,
      projects: () => projects,
    })
    await vi.waitFor(() => expect(client.computers.routines()).toHaveLength(2))
    host.projectsChanged()
    expect(api.routines).toHaveBeenCalledTimes(1)
    projects = []
    routines = [NEWS]
    host.projectsChanged()
    await vi.waitFor(() => expect(client.computers.routines()).toEqual([{ ...NEWS, id: there(4) }]))
  })

  it('change and run there as the window changes and runs them, by the host’s ids', async () => {
    let routines = [ROUTINE, NEWS]
    const { host, client, api, at } = await connect(() => STATE, { routines: () => routines })
    await vi.waitFor(() => expect(client.computers.routines()).toHaveLength(2))
    const mirror = client.computers.ofId(there(3))!.routines
    const draft = {
      name: 'Tidy',
      prompt: 'Remove what is unused.',
      projectId: there(1),
      target: 'local' as const,
      agentId: null,
      pinned: false,
    }
    const made: Routine = { ...ROUTINE, ...draft, id: 5, projectId: 1 }
    api.createRoutine.mockImplementationOnce(async () => {
      routines = [...routines, made]
      host.routinesChanged()
      return { ok: true, routine: made }
    })
    expect(await mirror.createRoutine(draft)).toEqual({
      ok: true,
      routine: { ...made, id: there(5), projectId: there(1) },
    })
    expect(api.createRoutine).toHaveBeenCalledWith({ ...draft, projectId: 1 })
    expect(client.computers.routines()).toHaveLength(3)
    api.updateRoutine.mockResolvedValueOnce({ ok: true, routine: { ...ROUTINE, projectId: null } })
    expect(await mirror.updateRoutine(there(3), { projectId: null })).toEqual({
      ok: true,
      routine: { ...ROUTINE, id: there(3), projectId: null },
    })
    expect(api.updateRoutine).toHaveBeenCalledWith(3, { projectId: null })
    await mirror.updateRoutine(there(3), { projectId: there(1), pinned: true })
    expect(api.updateRoutine).toHaveBeenLastCalledWith(3, { projectId: 1, pinned: true })
    await mirror.duplicateRoutine(there(3))
    expect(api.duplicateRoutine).toHaveBeenCalledWith(3)
    expect(await mirror.deleteRoutine(there(4))).toEqual({ ok: true })
    expect(api.deleteRoutine).toHaveBeenCalledWith(4)

    // Nothing goes there by the ids of this computer's, or of another computer's; one of no
    // project is made here.
    const invalid = { ok: false, message: 'Invalid request.' }
    expect(await mirror.createRoutine({ ...draft, projectId: null })).toEqual(invalid)
    expect(await mirror.createRoutine({ ...draft, projectId: 1 })).toEqual(invalid)
    expect(await mirror.updateRoutine(3, { pinned: true })).toEqual(invalid)
    expect(await mirror.updateRoutine(there(3), { projectId: remoteId(2, 1) })).toEqual(invalid)
    expect(await mirror.runRoutine({ routineId: 3, agentId: 'claude' })).toEqual(invalid)
    expect(api.createRoutine).toHaveBeenCalledTimes(1)
    expect(api.updateRoutine).toHaveBeenCalledTimes(2)
    expect(api.runRoutine).not.toHaveBeenCalled()

    // A run there makes a saved session in a new worktree there, or a chat there, listed
    // before the answer comes; making a worktree takes Git as long as it takes.
    const worktree = '/Users/someone/.hoot/worktrees/api-server/sync-upstream-mirror'
    const sent = { ...SAVED, id: 'saved-5', folder: worktree, worktreePath: worktree }
    const ran = { ...ROUTINE, lastRunAt: 30 }
    api.runRoutine.mockImplementationOnce(async () => {
      host.broadcast('savedSessionsChanged', [SAVED, sent])
      return later({
        ok: true,
        kind: 'saved-session',
        session: sent,
        worktreePath: worktree,
        branch: 'sync-upstream-mirror',
        warning: null,
        routine: ran,
      })
    })
    expect(await mirror.runRoutine({ routineId: there(3), agentId: 'agent-2' })).toEqual({
      ok: true,
      kind: 'saved-session',
      session: { ...sent, folder: at(worktree), projectRoot: at(ROOT), worktreePath: at(worktree) },
      worktreePath: at(worktree),
      branch: 'sync-upstream-mirror',
      warning: null,
      routine: { ...ran, id: there(3), projectId: there(1) },
    })
    expect(api.runRoutine).toHaveBeenCalledWith({ routineId: 3, agentId: 'agent-2' })
    const chat = { ...CHAT, id: 'chat-5', customName: NEWS.name }
    api.runRoutine.mockImplementationOnce(async () => {
      host.broadcast('chatsChanged', [chat, CHAT])
      return { ok: true, kind: 'chat', chat, routine: NEWS }
    })
    expect(await mirror.runRoutine({ routineId: there(4), agentId: 'claude' })).toEqual({
      ok: true,
      kind: 'chat',
      chat: { ...chat, folder: at(CHATS) },
      routine: { ...NEWS, id: there(4) },
    })
  })

  it('go from the window once the computer is removed', async () => {
    const { client, heard, id } = await connect(() => STATE, { routines: () => [ROUTINE] })
    await vi.waitFor(() => expect(client.computers.routines()).toHaveLength(1))
    heard.length = 0
    client.removeComputer(id)
    expect(heard.filter(([event]) => event === 'routines-changed')).toHaveLength(1)
    expect(client.computers.routines()).toEqual([])
  })
})

describe('listenOnFirstFree', () => {
  /** A server that cannot listen on the ports `refused` has, with the error each gives. */
  class Server extends EventEmitter {
    private port: number | null = null

    constructor(private readonly refused: Record<number, string>) {
      super()
    }

    listen(port: number): void {
      const code = this.refused[port]
      queueMicrotask(() => {
        if (code !== undefined) {
          this.emit('error', Object.assign(new Error(`listen ${code}`), { code }))
          return
        }
        this.port = port === 0 ? 50_123 : port
        this.emit('listening')
      })
    }

    address() {
      return { address: '::', family: 'IPv6', port: this.port! }
    }
  }
  const server = (refused: Record<number, string>) => new Server(refused)

  it('passes over the ports in use, and those Windows keeps for itself', async () => {
    const refused = { 4668: 'EADDRINUSE', 4669: 'EACCES' }
    expect(await listenOnFirstFree(server(refused), [4668, 4669, 4670])).toBe(4670)
    expect(await listenOnFirstFree(server(refused), [4668, 4669, 0])).toBe(50_123)
  })

  it('gives up on any other error', async () => {
    await expect(
      listenOnFirstFree(server({ 4668: 'EADDRNOTAVAIL' }), [4668, 4669]),
    ).rejects.toThrow('listen EADDRNOTAVAIL')
  })
})

describe('an agent of a host that does not title it with its model yet', () => {
  it('reads with no model or effort level', () => {
    expect(
      hostAgent.parse({
        id: 'claude',
        harness: 'claude',
        name: 'Claude Code',
        mark: null,
        isDefault: true,
      }),
    ).toEqual({
      id: 'claude',
      harness: 'claude',
      name: 'Claude Code',
      model: null,
      effort: null,
      mark: null,
      isDefault: true,
    })
  })
})
