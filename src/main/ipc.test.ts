import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ZodError } from 'zod'
import type { AgentsState } from '../shared/agents'
import type { AppInfo } from '../shared/app-info'
import type { ExtensionButton, TurnExtensionResult } from '../shared/browser-extensions'
import { MAX_PROMPT_TEXT_LENGTH, MAX_SKILL_DESCRIPTION_LENGTH } from '../shared/builtins'
import type { ChatViewRetraction, ThoughtTranslation } from '../shared/chat-view'
import { CHATS_FOLDER, type FolderListing, type PanelFolder } from '../shared/files'
import { DEFAULT_FONT_SETTINGS, type FontSettings, type FontSettingsChange } from '../shared/fonts'
import type { LanguageChoice, LanguageState } from '../shared/i18n/languages'
import type { InfoBarReport } from '../shared/info-bar'
import {
  IpcChannel,
  type ShownPanels,
  type StartSessionRequest,
  type ToolsState,
} from '../shared/ipc'
import type { ChatActivity, ChatOutcome, ChatTurn } from '../shared/issue-chat'
import type { IssueNaming } from '../shared/issue-naming'
import type { Issue, NewIssue } from '../shared/issues'
import type { SiteIcon } from '../shared/links'
import type { ChosenFolder, CloneFolder, ProjectSource } from '../shared/new-projects'
import type { QueuedAgent, QueuedIssue } from '../shared/work-queue'
import type { ArchivedSessionInfo, SavedSessionInfo } from '../shared/chats'
import type { ProgramState } from '../shared/program-status'
import type { ProjectFolderInfo } from '../shared/project-folders'
import type { ProjectIcon } from '../shared/project-icons'
import { remoteId, remotePath, type AddComputerResult, type RemoteState } from '../shared/remote'
import {
  agentName,
  findProvider,
  OWN_PROVIDER_IDS,
  ownProvider,
  type Agent,
  type Provider,
  type ProvidersState,
} from '../shared/providers'
import type {
  ScheduledRun,
  ScheduledTask,
  ScheduledTaskChanges,
  ScheduledTaskDraft,
} from '../shared/scheduled-tasks'
import type { SessionInfo } from '../shared/session'
import { MAX_SKILL_SOURCE_LENGTH } from '../shared/skills'
import type { UpdateStatus } from '../shared/updates'
import type { SystemMemory } from '../shared/usage'
import type { SessionSnapshot } from '../shared/pty-protocol'
import { OutsideFiles } from './files/outside-files'
import type { WriterAgent } from './issue-chat/writer-agent'
import type { MadeFolder } from './projects/new-projects'
import type { HostApi } from './remote/remote-host'
import type { SessionRun } from './session/thought-translator'
import { removeTestFolder } from './test-support'
import { MERGE_PROMPT, mergeRequest } from './worktrees/merge'
import type { WorktreeMerge } from './worktrees/worktree-merges'

type Listener = (event: { sender: unknown }, ...args: unknown[]) => unknown

const electron = vi.hoisted(() => {
  const handlers = new Map<string, Listener>()
  const listeners = new Map<string, Listener>()
  return {
    handlers,
    listeners,
    ipcMain: {
      handle: (channel: string, handler: Listener) => handlers.set(channel, handler),
      on: (channel: string, listener: Listener) => listeners.set(channel, listener),
    },
    clipboard: { writeText: vi.fn<(text: string) => Promise<void>>(async () => {}) },
    app: {},
    dialog: {
      showOpenDialog: vi.fn<
        (...args: unknown[]) => Promise<{ canceled: boolean; filePaths: string[] }>
      >(async () => ({ canceled: true, filePaths: [] })),
    },
    shell: {
      showItemInFolder: vi.fn<(path: string) => void>(),
      trashItem: vi.fn<(path: string) => Promise<void>>(async () => {}),
      openPath: vi.fn<(path: string) => Promise<string>>(async () => ''),
    },
  }
})
vi.mock('electron', () => electron)

const { registerIpc } = await import('./ipc')

const webContents = { send: vi.fn<(channel: string, ...args: unknown[]) => void>() }
const windowCalls = {
  minimize: vi.fn<() => void>(),
  isMaximized: vi.fn<() => boolean>(() => false),
  maximize: vi.fn<() => void>(),
  unmaximize: vi.fn<() => void>(),
  close: vi.fn<() => void>(),
  isFullScreen: vi.fn<() => boolean>(() => false),
  isFocused: vi.fn<() => boolean>(() => true),
}
const window = { isDestroyed: () => false, webContents, ...windowCalls } as unknown as BrowserWindow
const trusted = { sender: webContents }

const browserExtensions = {
  ready: vi.fn<() => Promise<void>>(async () => {}),
  shownButtons: vi.fn<() => ExtensionButton[]>(() => []),
  turn: vi.fn<(id: string, on: boolean) => Promise<TurnExtensionResult>>(async () => ({
    ok: true,
  })),
  press: vi.fn<(id: string, contentsId: number) => string | null>(() => null),
}

const fileOpener = {
  open: vi.fn<(file: string) => Promise<void>>(async () => {}),
  openNamed: vi.fn<(file: string, folder: PanelFolder | null) => Promise<string | null>>(
    async () => null,
  ),
  folderOf: vi.fn<(file: string) => Promise<string | null>>(async () => null),
}
const fileOpenRequests = { take: vi.fn<() => unknown[]>(() => []) }
const siteIcons = {
  icon: vi.fn<(site: string) => Promise<SiteIcon>>(async () => ({ kind: 'none' })),
}

const emitter = () => new EventEmitter()
const agentsState: AgentsState = {
  agents: [],
  installTarget: null,
  detecting: false,
  detectedAt: null,
}
const agents = Object.assign(new EventEmitter(), {
  getState: vi.fn<() => AgentsState>(() => agentsState),
  detect: vi.fn<() => Promise<void>>(async () => {}),
  openPage: vi.fn<() => void>(),
  readModels: vi.fn<(id: string) => void>(),
  install: vi.fn<(id: string, route?: string) => void>(),
  update: vi.fn<(id: string) => void>(),
  updateAll: vi.fn<() => void>(),
  cancel: vi.fn<(id: string) => void>(),
  setFollow: vi.fn<(id: string, follow: unknown) => void>(),
  restore: vi.fn<(id: string) => void>(),
  uninstall: vi.fn<(id: string, path: string) => void>(),
  retry: vi.fn<(id: string) => void>(),
})

const appInfo: AppInfo = {
  version: '0.1.0-alpha.2',
  system: 'macOS',
  systemVersion: '26.3.1',
  arch: 'arm64',
  electron: '44.7.0',
  chromium: '152.0.7977.130',
  node: '24.21.0',
}
const updateStatus: UpdateStatus = {
  state: { kind: 'none' },
  check: { kind: 'finished' },
  asked: false,
  automatic: true,
}
const updates = Object.assign(new EventEmitter(), {
  status: updateStatus,
  check: vi.fn<() => Promise<void>>(async () => {}),
  install: vi.fn<() => Promise<void>>(async () => {}),
  setAutomatic: vi.fn<(on: boolean) => Promise<void>>(async () => {}),
})

const created: Issue = {
  id: 4,
  projectId: null,
  title: 'Child',
  description: '',
  status: 'todo',
  priority: 2,
  createdAt: 0,
  completedAt: null,
  branch: null,
}
const issues = Object.assign(new EventEmitter(), {
  list: vi.fn<() => Issue[]>(() => [created]),
  update: vi.fn<(id: number, changes: unknown) => Issue | null>(() => created),
  delete: vi.fn<(id: number) => boolean>(() => true),
  create: vi.fn<(issue: NewIssue) => Issue | null>(() => created),
  get: vi.fn<(id: number) => Issue | null>((id) => (id === 3 ? created : null)),
  descriptionsWith: vi.fn<(text: string) => string[]>(() => []),
})

/** The queue, which holds nothing unless a test says otherwise. */
const workQueue = Object.assign(new EventEmitter(), {
  list: vi.fn<() => QueuedIssue[]>(() => []),
  has: vi.fn<(issueId: number) => boolean>(() => false),
  enqueue: vi.fn<(issueId: number, agent: QueuedAgent) => boolean>(() => true),
  dequeue: vi.fn<(issueId: number) => void>(),
  setAgent: vi.fn<(issueId: number, agent: QueuedAgent) => boolean>(() => true),
  takeKept: vi.fn<(kept: QueuedIssue[]) => void>(),
})

const taskRecord: ScheduledTask = {
  id: 7,
  name: 'Sync upstream mirror',
  prompt: 'Pull upstream/main and push to mirror/main.',
  projectId: 1,
  target: 'local',
  agentId: null,
  schedule: '0 9 * * *',
  paused: false,
  nextRunAt: 90_000,
  pinned: false,
  runs: [],
  lastRunAt: null,
  createdAt: 1_000,
  updatedAt: 1_000,
}
const scheduledTasks = {
  list: vi.fn<() => ScheduledTask[]>(() => [taskRecord]),
  get: vi.fn<(id: number) => ScheduledTask | null>((id) =>
    id === taskRecord.id ? taskRecord : null,
  ),
  create: vi.fn<(draft: ScheduledTaskDraft) => ScheduledTask | null>(() => taskRecord),
  update: vi.fn<(id: number, changes: ScheduledTaskChanges) => ScheduledTask | null>(
    () => taskRecord,
  ),
  duplicate: vi.fn<(id: number) => ScheduledTask | null>(() => ({
    ...taskRecord,
    id: 8,
    name: `${taskRecord.name} copy`,
  })),
  recordRun: vi.fn<(id: number, run: Omit<ScheduledRun, 'id' | 'at'>) => ScheduledTask | null>(
    (id) => (id === taskRecord.id ? { ...taskRecord, lastRunAt: 9_000 } : null),
  ),
  unsettledRuns: vi.fn<(id: number) => string[]>(() => []),
  settleRun: vi.fn<(sessionId: string) => void>(),
  delete: vi.fn<(id: number) => boolean>((id) => id === taskRecord.id),
}
const scheduler = { start: vi.fn<(run: (task: ScheduledTask) => Promise<void>) => void>() }
const keepAwake = { on: true, turn: vi.fn<(on: boolean) => void>() }

const launchSettingsState = { yoloMode: true }
const launchSettings = Object.assign(new EventEmitter(), {
  all: vi.fn<() => unknown>(() => launchSettingsState),
  setYoloMode: vi.fn<(on: boolean) => void>(),
})

const sessionStarts = { answer: vi.fn<(requestId: string, answer: unknown) => void>() }
const saved: SavedSessionInfo = {
  id: 'saved-1',
  toolId: 'claude',
  folder: '/work/project/fix-login-bug',
  projectRoot: '/work/project',
  worktreePath: '/work/project/fix-login-bug',
  conversationId: 'conversation-2',
  title: '',
  customName: null,
  hasMessages: true,
  createdAt: 2_000,
  lastOpenedAt: 2_000,
  providerId: OWN_PROVIDER_IDS.claude,
  model: null,
  effort: null,
  agentId: 'claude',
}
/** A saved session in the project's own folder. */
const local: SavedSessionInfo = {
  id: 'local-1',
  toolId: 'claude',
  folder: '/work/project',
  projectRoot: '/work/project',
  worktreePath: null,
  conversationId: 'conversation-3',
  title: '',
  customName: null,
  hasMessages: true,
  createdAt: 3_000,
  lastOpenedAt: 3_000,
  providerId: OWN_PROVIDER_IDS.claude,
  model: null,
  effort: null,
  agentId: 'claude',
}
const chats = Object.assign(emitter(), {
  listSavedSessions: vi.fn<() => SavedSessionInfo[]>(() => [saved, local]),
  createSavedSession: vi.fn<
    (root: string, worktreePath: string | null, agent: unknown) => SavedSessionInfo
  >((_root, worktreePath) => (worktreePath === null ? local : saved)),
  removeForWorktree: vi.fn<(path: string) => void>(),
  get: vi.fn<(id: string) => SavedSessionInfo | undefined>((id) =>
    [saved, local].find((session) => session.id === id),
  ),
  prepareSession: vi.fn<
    (id: string) => Promise<{
      folder: string
      launch: { conversationId: string | null; resume: boolean }
      providerId: string | null
      model: string | null
      agentId: string | null
    }>
  >(async (id: string) => {
    const record = id === saved.id ? saved : local
    return {
      folder: record.folder,
      launch: { conversationId: record.conversationId, resume: record.hasMessages },
      providerId: record.providerId,
      model: record.model,
      agentId: record.agentId,
    }
  }),
  opened: vi.fn<(id: string) => void>(),
  setProvider: vi.fn<(id: string, providerId: string, model: string | null) => void>(),
  rename: vi.fn<(id: string, name: string) => boolean>(() => true),
  setTitle: vi.fn<(id: string, title: string) => void>(),
  delete: vi.fn<(id: string) => Promise<void>>(async () => {}),
  archive: vi.fn<(id: string) => Promise<boolean>>(async () => true),
  unarchive: vi.fn<(id: string) => Promise<void>>(async () => {}),
  listArchived: vi.fn<() => unknown[]>(() => []),
})
const project = { id: 1, root: '/work/project', name: 'project' }
const projects = {
  list: vi.fn<() => (typeof project)[]>(() => [project]),
  find: vi.fn<(root: string) => typeof project | undefined>((root) =>
    root === project.root ? project : undefined,
  ),
  reorder: vi.fn<(ids: number[]) => void>(),
  add: vi.fn<
    (
      root: string,
      typed: string,
      icon: ProjectIcon | null,
    ) => { added: boolean; project: typeof project }
  >((root, name) => ({ added: true, project: { id: 2, root, name } })),
  edit: vi.fn<(root: string, typed: string, icon: ProjectIcon | null) => void>(),
}
/** Makes the folders of new projects as asked, each its own root. */
const newProjects = {
  chosen: vi.fn<(folder: string) => Promise<ChosenFolder>>(async (folder) => ({
    kind: 'chosen',
    path: folder,
    shownParent: '/work/',
    name: 'new',
  })),
  cloneFolder: vi.fn<(address: string, parent: string | null) => Promise<CloneFolder>>(
    async (_address, parent) => ({ parent: parent ?? '/work', shownParent: '/work/', name: 'new' }),
  ),
  make: vi.fn<
    (source: ProjectSource, onProgress: (percent: number) => void) => Promise<MadeFolder>
  >(async () => ({ ok: true, root: '/work/new' })),
  cancel: vi.fn<() => Promise<void>>(async () => {}),
}
const isGitInstalled = vi.fn<() => Promise<boolean>>(async () => true)
const installGit = vi.fn<() => void>()
const worktreeAt = {
  path: saved.worktreePath,
  branch: 'fix-login-bug',
  displayName: 'fix-login-bug',
  name: 'Fix login bug',
  createdAt: 2_000,
  missing: false,
  deleting: false,
  locked: false,
  lockReason: null,
  innerMembers: [],
}
const worktreeMerges = {
  start: vi.fn<(merge: WorktreeMerge) => void>(),
  underWay: vi.fn<
    (
      root: string,
      worktreePath: string,
    ) => { savedSessionId: string; sessionId: string | null } | null
  >(() => null),
  askAgain: vi.fn<(root: string, worktreePath: string, request: string) => void>(),
}
const worktrees = Object.assign(emitter(), {
  known: vi.fn<() => Record<string, unknown[]>>(() => ({ [project.root]: [worktreeAt] })),
  addProject: vi.fn<(root: string) => void>(),
  currentWorktree: vi.fn<() => Promise<typeof worktreeAt | null>>(async () => worktreeAt),
  newWorktreeOptions: vi.fn<(root: string, from?: string) => Promise<unknown>>(async () => ({
    ok: false,
    message: 'No.',
  })),
  createNamed: vi.fn<(request: unknown) => Promise<unknown>>(),
  createForIssue: vi.fn<(root: string, issue: Pick<Issue, 'id' | 'branch'>) => Promise<unknown>>(),
  createForScheduledTask: vi.fn<(root: string, name: string) => Promise<unknown>>(),
  removeMissing: vi.fn<
    (root: string, worktreePath: string, closeSessions: () => Promise<void>) => Promise<unknown>
  >(async () => ({ ok: true })),
  planMerge: vi.fn<(root: string, worktreePath: string) => Promise<unknown>>(async () => ({
    ok: false,
    message: 'The worktree no longer exists.',
  })),
  losses: vi.fn<(root: string, worktreePath: string) => Promise<unknown>>(async () => ({
    ok: true,
    losesWork: false,
  })),
  delete: vi.fn<
    (
      root: string,
      worktreePath: string,
      options: { discard: boolean; closeSessions: () => Promise<void> },
    ) => Promise<unknown>
  >(async () => ({ ok: true, issueId: null, merged: false })),
  submodules: vi.fn<(root: string, participants: unknown[]) => Promise<string[]>>(async () => []),
  isWorktreeOf: vi.fn<(root: string, worktreePath: string) => Promise<boolean>>(async () => true),
  refreshAll: vi.fn<() => void>(),
  read: vi.fn<(root: string) => Promise<unknown[] | null>>(async () => [worktreeAt]),
  listing: vi.fn<(root: string, worktreePath: string | null) => Promise<FolderListing>>(
    async () => ({ files: ['src/a.ts', 'README.md'], changed: ['README.md'] }),
  ),
})
const sidebar = {
  setTab: vi.fn<(tab: string) => void>(),
  setProject: vi.fn<(root: string) => void>(),
  setSessionTabs: vi.fn<(keys: string[]) => void>(),
}
const panelsShown = vi.fn<(panels: ShownPanels) => void>()
/** The id of the one other computer added. */
const computerId = 'ab'.repeat(32)
const remoteState: RemoteState = {
  sharing: { on: false, status: 'off', error: null, addresses: [], relay: null, pairing: null },
  paired: [],
  computers: [
    {
      id: computerId,
      slot: 1,
      name: 'Mac mini',
      address: '192.168.1.20',
      connection: 'connected',
      projects: [],
      agents: null,
      platform: 'darwin',
      windowsPty: null,
    },
  ],
}
const remote = Object.assign(emitter(), {
  getState: vi.fn<() => RemoteState>(() => remoteState),
  setSharing: vi.fn<(on: boolean) => Promise<void>>(async () => {}),
  setRelay: vi.fn<(address: string) => boolean>(() => true),
  startPairing: vi.fn<() => void>(),
  stopPairing: vi.fn<(linkCopied?: boolean) => void>(),
  removePaired: vi.fn<(id: string) => void>(),
  addComputer: vi.fn<
    (address: string, code: string, replacing?: string) => Promise<AddComputerResult>
  >(async () => ({ ok: false, error: 'unreachable' })),
  addComputerByLink: vi.fn<(link: string, replacing?: string) => Promise<AddComputerResult>>(
    async () => ({ ok: false, error: 'unreachable' }),
  ),
  removeComputer: vi.fn<(id: string) => void>(),
  reconnectComputer: vi.fn<(id: string) => void>(),
  projectsChanged: vi.fn<() => void>(),
  scheduledTasksChanged: vi.fn<() => void>(),
  setHostApi: vi.fn<(api: HostApi) => void>(),
  broadcast: vi.fn<(event: string, ...args: unknown[]) => void>(),
  tell: vi.fn<(viewer: string, event: string, ...args: unknown[]) => void>(),
  tellComputer: vi.fn<(computer: string, event: string, ...args: unknown[]) => void>(),
  /** No other computer's projects show, unless a test adds them. */
  computers: Object.assign(emitter(), {
    sessions: vi.fn<() => SessionInfo[]>(() => []),
    savedSessions: vi.fn<() => SavedSessionInfo[]>(() => []),
    archived: vi.fn<() => ArchivedSessionInfo[]>(() => []),
    scheduledTasks: vi.fn<() => ScheduledTask[]>(() => []),
    worktrees: vi.fn<() => Record<string, (typeof worktreeAt)[]>>(() => ({})),
    projectFolders: () => ({}),
    ofSession: vi.fn<(id: string) => typeof mirror | undefined>(() => undefined),
    ofSavedSession: vi.fn<(id: string) => typeof mirror | undefined>(() => undefined),
    ofRecord: vi.fn<(id: string) => typeof mirror | undefined>(() => undefined),
    byId: vi.fn<(id: string) => typeof mirror | undefined>(() => undefined),
    ofPath: vi.fn<(path: string) => typeof mirror | undefined>(() => undefined),
    hasProject: vi.fn<(root: string) => boolean>(() => false),
    leaveSessions: vi.fn<() => void>(),
    issues: vi.fn<() => Issue[]>(() => []),
    ofId: vi.fn<(id: number) => typeof mirror | undefined>(() => undefined),
  }),
})
/** A session of a project of the computer added. */
const otherSession: SessionInfo = {
  id: 'remote-1',
  projectRoot: remotePath(computerId, '/Users/me/app'),
  worktreePath: null,
  savedSessionId: null,
  toolId: 'shell',
  providerId: null,
  issueId: null,
  status: 'running',
  exit: null,
  program: null,
}
/** A session as sent to other computers, of which an older one counts on a chat's id or `null`. */
const sent = (session: SessionInfo) => ({ ...session, chatId: null })
/** What another computer's window does here, as this computer's Hoot set it. */
const hostApi = () => remote.setHostApi.mock.lastCall![0]
/** The sizes the window was told its sessions' terminals take. */
const toldWindow = () =>
  webContents.send.mock.calls.filter(([channel]) => channel === IpcChannel.sessionResized)
/** What the window asks of the computer added goes there. */
/** A picture another computer keeps. */
const THEIR_PICTURE = 'fedcba9876543210fedcba98.png'
const mirror = {
  startSession: vi.fn<(request: StartSessionRequest) => Promise<unknown>>(async () => ({
    ok: true,
    session: otherSession,
  })),
  sessionSnapshot: vi.fn<(id: string) => Promise<SessionSnapshot | null>>(async () => null),
  closeSession: vi.fn<(id: string) => Promise<void>>(async () => {}),
  writeSession: vi.fn<(id: string, data: string, binary: boolean) => void>(),
  resizeSession: vi.fn<(id: string, cols: number, rows: number) => void>(),
  leaveSession: vi.fn<(id: string) => void>(),
  renameSession: vi.fn<(id: string, customName: string | null) => void>(),
  createSavedSession: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    ok: false,
    message: 'Not now.',
  })),
  renameSavedSession: vi.fn<(id: string, name: string) => void>(),
  setSavedSessionTitle: vi.fn<(id: string, title: string) => void>(),
  deleteSavedSession: vi.fn<(id: string) => Promise<unknown>>(async () => ({ ok: true })),
  listFolder: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    kind: 'listed',
    entries: [],
  })),
  listFiles: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    files: ['b.ts'],
    changed: [],
  })),
  findFile: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    path: 'b.ts',
    folder: '',
  })),
  readFile: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ kind: 'missing' })),
  writeFile: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ kind: 'missing' })),
  addFile: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    kind: 'added',
    file: 'a.png',
  })),
  watchFiles:
    vi.fn<(root: string | null, worktreePath: string | null, entries: string[]) => void>(),
  entryLocation: vi.fn<(...args: unknown[]) => Promise<string | null>>(
    async () => '/Users/me/app/a.ts',
  ),
  createEntry: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ kind: 'created' })),
  renameEntry: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ kind: 'renamed' })),
  moveEntries: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    kind: 'moved',
    failed: [],
    changed: [],
    unchanged: [],
  })),
  trashEntries: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    kind: 'trashed',
    failed: [],
  })),
  newWorktreeOptions: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    ok: false,
    message: 'Not now.',
  })),
  worktreeSubmodules: vi.fn<(...args: unknown[]) => Promise<string[]>>(async () => []),
  createWorktree: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    ok: false,
    reason: 'failed',
    message: 'Not now.',
  })),
  removeWorktree: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ ok: true })),
  mergeWorktree: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    ok: false,
    message: 'Not now.',
  })),
  worktreeLosses: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    ok: true,
    losesWork: true,
  })),
  deleteWorktree: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    ok: false,
    reason: 'loses-work',
  })),
  sendIssueToAgent: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    ok: false,
    reason: 'failed',
    message: 'Not now.',
  })),
  addIssueMedia: vi.fn<(type: string, bytes: Uint8Array) => Promise<unknown>>(async () => ({
    kind: 'added',
    reference: `hoot-media:${THEIR_PICTURE}`,
  })),
  archiveSession: vi.fn<(id: string) => Promise<unknown>>(async () => ({
    ok: true,
    archived: true,
  })),
  unarchiveSession: vi.fn<(id: string) => Promise<unknown>>(async () => ({ ok: true })),
  /** What the window does with the scheduled tasks there. */
  scheduledTasks: {
    create: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    update: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    delete: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ ok: true })),
    run: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
  },
  /** What the window does with the issues there. */
  issues: {
    createIssue: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    updateIssue: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
      ok: false,
      message: 'Not now.',
    })),
    deleteIssue: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ ok: true })),
  },
}
const filePanel = {
  setOpen: vi.fn<(open: boolean) => void>(),
  setTreeWidth: vi.fn<(width: number) => void>(),
}
const autoStart = {
  limit: 2,
  setLimit: vi.fn<(limit: number) => void>(),
}
const builtins = {
  all: () => ({ prompts: [], skills: [] }),
  prompt: vi.fn<(id: string) => string>(() => MERGE_PROMPT),
  setPrompt: vi.fn<(id: string, text: string) => void>(),
  setSkill: vi.fn<(name: string, text: unknown) => void>(),
  setSkillInstalled: vi.fn<(name: string, installed: boolean) => void>(),
}
const skills = {
  read: vi.fn<(...args: unknown[]) => Promise<string>>(async () => 'Do it.'),
  find: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ skills: [], asked: [] })),
  install: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ problem: null })),
  setFolder: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ problem: null })),
  remove: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ problem: null })),
  folderOf: vi.fn<(skill: { name: string }) => string | null>(({ name }) =>
    name === 'one' ? os.tmpdir() : null,
  ),
}
/** The file panel may show the project's own folder only. */
const folderAccess = {
  folder: vi.fn<(root: string, worktreePath: string | null) => Promise<string | null>>(
    async (root, worktreePath) => (root === project.root && worktreePath === null ? root : null),
  ),
}
const fileWatcher = Object.assign(emitter(), {
  watch: vi.fn<(folder: string | null, entries: readonly string[]) => void>(),
})
/** A file watcher, as one made for another computer's window. */
const fakeWatcher = () =>
  Object.assign(emitter(), {
    watch: vi.fn<(folder: string | null, entries: readonly string[]) => void>(),
    dispose: vi.fn<() => void>(),
  })
/** Those made for other computers' windows, in order. */
const madeWatchers: ReturnType<typeof fakeWatcher>[] = []
const newFileWatcher = vi.fn<() => ReturnType<typeof fakeWatcher>>(() => {
  const watcher = fakeWatcher()
  madeWatchers.push(watcher)
  return watcher
})
const folderThere: ProjectFolderInfo = { missing: false, branch: 'main', displayName: 'main' }
const projectFolders = Object.assign(emitter(), {
  known: vi.fn<() => Record<string, ProjectFolderInfo>>(() => ({ [project.root]: folderThere })),
  list: vi.fn<() => Promise<Record<string, ProjectFolderInfo>>>(async () => ({
    [project.root]: folderThere,
  })),
  current: vi.fn<(root: string) => Promise<ProjectFolderInfo | null>>(async (root) =>
    root === project.root ? folderThere : null,
  ),
  addProject: vi.fn<(root: string) => void>(),
  removeProject: vi.fn<(root: string) => void>(),
  refreshAll: vi.fn<() => void>(),
})
/** What the plugin of a Claude Code session reported, as Hoot read it. */
const infoBarReport: InfoBarReport = {
  model: 'claude-opus-5-5',
  modelLabel: 'Opus 5.5',
  effort: 'high',
  context: { percent: 26, tokens: 104_000, window: 400_000 },
}
const readInfoBar = vi.fn<(sessionId: string) => Promise<InfoBarReport | null>>(
  async () => infoBarReport,
)
const GB = 1_024 ** 3
/** The computer's memory, as Hoot reads it. */
const systemMemory = vi.fn<() => SystemMemory>(() => ({ total: 24 * GB, used: 20.6 * GB }))
/** A picture this computer keeps. */
const OUR_PICTURE = '0123456789abcdef01234567.png'
/** The pictures and videos of this computer's issues. */
const issueMedia = {
  add: vi.fn<(type: string, bytes: Uint8Array) => Promise<unknown>>(async () => ({
    kind: 'added',
    reference: `hoot-media:${OUR_PICTURE}`,
  })),
  inPlace: vi.fn<(file: string) => Promise<unknown>>(async (file) => ({
    kind: 'added',
    reference: file,
  })),
  size: vi.fn<(name: string) => Promise<number | null>>(async () => null),
  copy: vi.fn<(name: string, destination: string) => Promise<void>>(async () => {}),
  location: vi.fn<(name: string) => string | null>((name) => `/user-data/data/issue-media/${name}`),
  read: vi.fn<
    (
      name: string,
      start: number,
      length: number,
    ) => Promise<{ bytes: Uint8Array; size: number } | null>
  >(async () => null),
  removeUnreferenced: vi.fn<(referenced: ReadonlySet<string>, now: number) => Promise<number>>(
    async () => 0,
  ),
}

/** The sessions the session manager has, by id. */
const ownSessions = new Map<string, SessionInfo>()
const sessionManager = Object.assign(emitter(), {
  knows: vi.fn<(id: string) => boolean>((id) => ownSessions.has(id)),
  folderOf: vi.fn<(id: string) => string | null>((id) => {
    const session = ownSessions.get(id)
    return session === undefined ? null : (session.worktreePath ?? session.projectRoot)
  }),
  list: vi.fn<() => SessionInfo[]>(() => [...ownSessions.values()]),
  savedSessionIdOf: vi.fn<(id: string) => string | null>(
    (id) => ownSessions.get(id)?.savedSessionId ?? null,
  ),
  getSnapshot: vi.fn<(id: string, keep?: boolean) => Promise<SessionSnapshot | null>>(
    async () => null,
  ),
  close: vi.fn<(id: string) => Promise<void>>(async () => {}),
  write: vi.fn<(id: string, data: string, binary: boolean) => void>(),
  resize: vi.fn<(id: string, cols: number, rows: number) => void>(),
  setCustomName: vi.fn<(id: string, customName: string | null) => void>(),
  runsOf: vi.fn<(savedSessionId: string) => boolean>(() => false),
  runningIdsOf: vi.fn<(toolId: string) => string[]>(() => []),
  closeOf: vi.fn<(savedSessionId: string) => Promise<void>>(async () => {}),
  closeIn: vi.fn<(root: string, worktreePath: string) => Promise<void>>(async () => {}),
  forgetWorktree: vi.fn<(worktreePath: string) => void>(),
  start: vi.fn<(request: StartSessionRequest) => Promise<SessionInfo>>(async (request) => ({
    id: request.id,
    projectRoot: request.projectRoot,
    worktreePath: request.worktreePath,
    savedSessionId: request.savedSessionId ?? null,
    toolId: request.toolId,
    providerId: null,
    issueId: request.issueId,
    status: 'running' as const,
    exit: null,
    program: null,
  })),
})

/** An agent of a harness on its own models, by the harness's id. */
function ownAgent(harness: Agent['harness']): Agent {
  return {
    id: harness,
    harness,
    providerId: OWN_PROVIDER_IDS[harness],
    name: null,
    enabled: true,
    model: null,
    effort: 'high',
    extraArgs: ['--verbose'],
    modelMap: {},
    createdAt: 1,
  }
}
const madeAgents = [ownAgent('claude'), ownAgent('codex')]
const providersState: ProvidersState = {
  providers: [],
  agents: madeAgents,
}
/** The coding tools there are: none, unless a test says otherwise. */
const toolsState = vi.fn<() => ToolsState>(() => ({ detecting: false, tools: [], error: null }))
const catalogs = {
  deepseek: [{ id: 'deepseek-flash', context: 1_000_000, output: null, efforts: [] }],
}
const models = Object.assign(emitter(), {
  catalogs: vi.fn<() => typeof catalogs>(() => catalogs),
})
const providers = Object.assign(emitter(), {
  getState: vi.fn<() => ProvidersState>(() => providersState),
  agent: vi.fn<(id: string) => Agent | undefined>((id) => madeAgents.find((a) => a.id === id)),
  provider: vi.fn<(id: string) => Provider | undefined>((id) => findProvider([], id)),
  addProvider: vi.fn<(input: unknown) => unknown>(() => ({ ok: true })),
  updateProvider: vi.fn<(id: string, change: unknown) => unknown>(() => ({ ok: true })),
  removeProvider: vi.fn<(id: string) => void>(),
  addAgent: vi.fn<(input: unknown) => unknown>(() => ({ ok: true })),
  updateAgent: vi.fn<(id: string, change: unknown) => void>(),
  orderAgents: vi.fn<(ids: string[]) => void>(),
  removeAgent: vi.fn<(id: string) => void>(),
})
/** What a chat or saved session of Claude Code's own agent is made with. */
const claudeChatAgent = {
  toolId: 'claude',
  providerId: OWN_PROVIDER_IDS.claude,
  model: null,
  agentId: 'claude',
}
/** What a session of Claude Code's own agent starts with. */
const claudeLaunch = {
  settings: { enabled: true, model: null, effort: 'high', extraArgs: ['--verbose'] },
  provider: ownProvider('claude'),
  modelMap: {},
  leavesRoles: false,
}
/** The sessions shown as a chat. */
const chatViews = {
  list: vi.fn<() => unknown>(() => ({ s1: {} })),
  open: vi.fn<(viewer: string, id: string, rows: number) => void>(),
  close: vi.fn<(viewer: string, id: string) => void>(),
  viewerLeft: vi.fn<(viewer: string) => void>(),
  forget: vi.fn<(id: string) => void>(),
  draft: vi.fn<(id: string) => Promise<string | null>>(async () => 'half'),
  setDraft: vi.fn<(id: string, text: string) => Promise<boolean>>(async () => true),
  send: vi.fn<(id: string, text: string, how?: string) => Promise<string>>(async () => 'sent'),
  steer: vi.fn<(id: string, text: string) => Promise<string>>(async () => 'sent'),
  retract: vi.fn<(id: string, text: string) => Promise<ChatViewRetraction>>(async () => ({
    isBack: true,
    rest: '',
  })),
  stop: vi.fn<(id: string) => Promise<string>>(async () => 'unread'),
  answer: vi.fn<(id: string, askId: number, answer: unknown) => void>(),
  commands: vi.fn<(id: string) => Promise<unknown[]>>(async () => [{ name: 'compact' }]),
}
/** What says what an agent thought in the language of the interface. */
const thoughtTranslator = {
  translate: vi.fn<(session: SessionRun, text: string) => Promise<ThoughtTranslation>>(
    async (_session, text) => ({ text: `In English: ${text}`, model: 'haiku' }),
  ),
}
/** The agents that write and name issues, answering a turn with a reply that names the harness of the agent. */
const issueWriters = {
  send: vi.fn<
    (
      agent: WriterAgent,
      turn: unknown,
      onActivity?: (activity: ChatActivity) => void,
    ) => Promise<ChatOutcome>
  >(async (agent) => ({
    kind: 'reply',
    text: `From ${agent.harness}`,
  })),
  stop: vi.fn<(conversation: string) => Promise<void>>(async () => {}),
  forget: vi.fn<(conversation: string) => void>(),
  warm: vi.fn<() => Promise<void>>(async () => {}),
}

const language = Object.assign(emitter(), {
  state: { choice: 'system', language: 'en' } satisfies LanguageState,
  select: vi.fn<(choice: LanguageChoice) => void>(),
})

const fonts = Object.assign(emitter(), {
  settings: { ...DEFAULT_FONT_SETTINGS } satisfies FontSettings,
  update: vi.fn<(change: FontSettingsChange) => void>(),
})

beforeEach(() => {
  electron.handlers.clear()
  electron.listeners.clear()
  vi.clearAllMocks()
  language.removeAllListeners()
  fonts.removeAllListeners()
  agents.removeAllListeners()
  launchSettings.removeAllListeners()
  providers.removeAllListeners()
  models.removeAllListeners()
  updates.removeAllListeners()
  issues.removeAllListeners()
  workQueue.removeAllListeners()
  chats.removeAllListeners()
  worktrees.removeAllListeners()
  sessionManager.removeAllListeners()
  worktrees.currentWorktree.mockReset()
  worktrees.currentWorktree.mockImplementation(async () => worktreeAt)
  projectFolders.removeAllListeners()
  fileWatcher.removeAllListeners()
  remote.removeAllListeners()
  remote.computers.removeAllListeners()
  ownSessions.clear()
  madeWatchers.length = 0
  projectFolders.current.mockReset()
  projectFolders.current.mockImplementation(async (root) =>
    root === project.root ? folderThere : null,
  )
  registerIpc({
    issues,
    workQueue,
    scheduledTasks,
    scheduler,
    projects,
    getWindow: () => window,
    appInfo,
    tools: Object.assign(emitter(), { getState: toolsState }),
    agents,
    launchSettings,
    providers,
    models,
    appearance: emitter(),
    language,
    fonts,
    sessions: sessionManager,
    chats,
    updates,
    worktrees,
    worktreeMerges,
    projectFolders,
    sessionStarts,
    sidebar,
    remote,
    filePanel,
    panelsShown,
    autoStart,
    keepAwake,
    builtins,
    skills,
    folderAccess,
    outsideFiles: new OutsideFiles(),
    siteIcons,
    fileWatcher,
    newFileWatcher,
    readInfoBar,
    chatViews,
    thoughtTranslator,
    systemMemory,
    issueMedia,
    fileOpener,
    fileOpenRequests,
    browserExtensions: () => browserExtensions,
    issueWriters,
    newProjects,
    isGitInstalled,
    installGit,
  } as unknown as Parameters<typeof registerIpc>[0])
})

const invoke = (channel: string, ...args: unknown[]) =>
  electron.handlers.get(channel)?.(trusted, ...args)

/** Sends the main process a message, which it does not answer. */
const say = (channel: string, ...args: unknown[]) =>
  electron.listeners.get(channel)!(trusted, ...args)

/** A turn of a phone's chat, with Claude Code's own agent unless changed. */
const chatTurn = (changes: Partial<ChatTurn> = {}): ChatTurn => ({
  conversation: 'c1',
  picked: null,
  agentId: 'claude',
  text: 'The total is wrong',
  draft: null,
  attachments: [],
  ...changes,
})

describe('the messages that get an answer', () => {
  it("answer no page but the main window's", () => {
    expect(electron.handlers.size).toBeGreaterThan(0)
    for (const handler of electron.handlers.values()) {
      expect(() => handler({ sender: {} })).toThrow('Untrusted sender.')
    }
  })
})

/** An icon picked for a project. */
const rocket: ProjectIcon = { kind: 'emoji', emoji: '🚀' }

describe('creating a project', () => {
  const folder: ProjectSource = { kind: 'folder', path: '/work/new' }
  const repository: ProjectSource = { kind: 'repository', address: 'owner/new', parent: null }
  const { showOpenDialog } = electron.dialog

  it("has the user pick its folder, or the one to clone it into, in the system's dialog", async () => {
    expect(await invoke(IpcChannel.chooseProjectFolder)).toEqual({ kind: 'cancelled' })
    expect(await invoke(IpcChannel.chooseCloneParent)).toBeNull()
    expect(newProjects.chosen).not.toHaveBeenCalled()

    const picked = { canceled: false, filePaths: ['/work/new'] }
    showOpenDialog.mockResolvedValueOnce(picked).mockResolvedValueOnce(picked)
    expect(await invoke(IpcChannel.chooseProjectFolder)).toEqual({
      kind: 'chosen',
      path: '/work/new',
      shownParent: '/work/',
      name: 'new',
    })
    expect(await invoke(IpcChannel.chooseCloneParent)).toBe('/work/new')
    expect(newProjects.chosen.mock.calls).toEqual([['/work/new']])
  })

  it('tells where a repository would be cloned to', async () => {
    expect(await invoke(IpcChannel.cloneFolder, 'owner/new', '/other')).toMatchObject({
      parent: '/other',
      name: 'new',
    })
    expect(() => invoke(IpcChannel.cloneFolder, 'owner/new')).toThrow(ZodError)
    expect(() => invoke(IpcChannel.cloneFolder, 'x'.repeat(10_001), null)).toThrow(ZodError)
    expect(newProjects.cloneFolder.mock.calls).toEqual([['owner/new', '/other']])
  })

  it('adds the folder made for it by the name typed, for all that follows the projects', async () => {
    const request = { name: 'Mine', icon: rocket, source: folder }
    expect(await invoke(IpcChannel.createProject, request)).toEqual({
      kind: 'created',
      project: { id: 2, root: '/work/new', name: 'Mine' },
    })
    expect(newProjects.make.mock.calls).toEqual([[folder, expect.any(Function)]])
    expect(projects.add.mock.calls).toEqual([['/work/new', 'Mine', rocket]])
    expect(worktrees.addProject.mock.calls).toEqual([['/work/new']])
    expect(projectFolders.addProject.mock.calls).toEqual([['/work/new']])
    expect(webContents.send.mock.calls).toEqual([[IpcChannel.projectsChanged, [project]]])
    expect(remote.projectsChanged).toHaveBeenCalledTimes(1)
  })

  it('finds the one in the list already, whose name may have changed', async () => {
    projects.add.mockReturnValueOnce({ added: false, project })
    const request = { name: 'Mine', icon: null, source: folder }
    expect(await invoke(IpcChannel.createProject, request)).toEqual({ kind: 'duplicate', project })
    expect(worktrees.addProject).not.toHaveBeenCalled()
    expect(webContents.send.mock.calls).toEqual([[IpcChannel.projectsChanged, [project]]])
  })

  it('says how far along a clone is, and why there is no project', async () => {
    newProjects.make.mockImplementationOnce(async (_source, onProgress) => {
      onProgress(40)
      return { ok: false, message: 'No access.' }
    })
    const request = { name: '', icon: null, source: repository }
    expect(await invoke(IpcChannel.createProject, request)).toEqual({
      kind: 'error',
      message: 'No access.',
    })
    expect(webContents.send.mock.calls).toEqual([[IpcChannel.cloneProgress, 40]])

    say(IpcChannel.cancelCreateProject)
    expect(newProjects.cancel).toHaveBeenCalledTimes(1)
    newProjects.make.mockResolvedValueOnce({ ok: false, message: null })
    expect(await invoke(IpcChannel.createProject, request)).toEqual({ kind: 'cancelled' })

    const wrong = [
      folder,
      { name: '', icon: null },
      { ...request, source: { kind: 'folder' } },
      { ...request, icon: { kind: 'emoji', emoji: 'Hoot' } },
      { ...request, icon: { kind: 'icon', name: 'book', color: '#f00' } },
    ]
    for (const value of wrong) {
      expect(await invoke(IpcChannel.createProject, value)).toMatchObject({ kind: 'error' })
    }
    expect(newProjects.make).toHaveBeenCalledTimes(2)
    expect(projects.add).not.toHaveBeenCalled()
  })

  it('says whether Git is installed, and has it installed', async () => {
    isGitInstalled.mockResolvedValueOnce(false)
    expect(await invoke(IpcChannel.isGitInstalled)).toBe(false)
    expect(await invoke(IpcChannel.isGitInstalled)).toBe(true)
    say(IpcChannel.installGit)
    expect(installGit).toHaveBeenCalledTimes(1)
  })
})

describe('the prompts and skills Hoot comes with', () => {
  it('gives the window those the user has', async () => {
    expect(await invoke(IpcChannel.getBuiltins)).toEqual({ prompts: [], skills: [] })
  })

  it('takes a change of the user’s, and none that is not one', () => {
    const text = { description: 'Mine', instructions: 'Do it my way.' }
    say(IpcChannel.setPrompt, 'merge', 'Merge it.')
    say(IpcChannel.setPrompt, 'unknown', 'Merge it.')
    say(IpcChannel.setPrompt, 'merge', 'x'.repeat(MAX_PROMPT_TEXT_LENGTH + 1))
    say(IpcChannel.setPrompt, 'merge')
    expect(builtins.setPrompt.mock.calls).toEqual([['merge', 'Merge it.']])

    say(IpcChannel.setSkill, 'hoot-browser', text)
    say(IpcChannel.setSkill, 'hoot-browser', { ...text, name: 'other' })
    say(IpcChannel.setSkill, 'hoot-browser', { description: 'Mine' })
    say(IpcChannel.setSkill, 'hoot-browser', {
      ...text,
      description: 'x'.repeat(MAX_SKILL_DESCRIPTION_LENGTH + 1),
    })
    expect(builtins.setSkill.mock.calls).toEqual([['hoot-browser', text]])

    say(IpcChannel.setSkillInstalled, 'hoot-browser', false)
    say(IpcChannel.setSkillInstalled, 'hoot-browser', 'no')
    expect(builtins.setSkillInstalled.mock.calls).toEqual([['hoot-browser', false]])
  })
})

describe("the browser tabs' extensions", () => {
  const reader = 'abcdefghijklmnopabcdefghijklmnop'

  it('run before the window has their buttons, and its pages load', async () => {
    const running = Promise.withResolvers<void>()
    browserExtensions.ready.mockReturnValueOnce(running.promise)
    const ready = Promise.resolve(invoke(IpcChannel.browserReady))
    await Promise.resolve()
    expect(browserExtensions.shownButtons).not.toHaveBeenCalled()
    running.resolve()
    expect(await ready).toEqual([])
  })

  it('are turned on and off, and their buttons pressed, by an id as Chrome has them', async () => {
    expect(await invoke(IpcChannel.turnBrowserExtension, reader, true)).toEqual({ ok: true })
    for (const id of ['../../other', 'x'.repeat(32), '', null]) {
      expect(() => invoke(IpcChannel.turnBrowserExtension, id, true)).toThrow(ZodError)
      expect(invoke(IpcChannel.pressExtensionButton, id, 3)).toBeNull()
    }
    expect(browserExtensions.turn.mock.calls).toEqual([[reader, true]])
    invoke(IpcChannel.pressExtensionButton, reader, 3)
    expect(browserExtensions.press.mock.calls).toEqual([[reader, 3]])
  })
})

describe('the address bar of the browser tabs', () => {
  it('asks for the address of a file named in it', async () => {
    const file = path.join(os.homedir(), 'none', 'My Page.html')
    const address = pathToFileURL(file).href
    expect(await invoke(IpcChannel.typedFileAddress, '~/none/My Page.html')).toBe(address)
    expect(await invoke(IpcChannel.typedFileAddress, file)).toBe(address)
    for (const other of ['two words', '', null, 'x'.repeat(5_000)]) {
      expect(await invoke(IpcChannel.typedFileAddress, other)).toBeNull()
    }
  })
})

describe('the language of the interface', () => {
  it('is told to the window, as it asks and as another is picked', async () => {
    expect(await invoke(IpcChannel.getLanguage)).toEqual(language.state)

    const picked: LanguageState = { choice: 'zh-CN', language: 'zh-CN' }
    language.emit('changed', picked)
    expect(webContents.send.mock.calls).toEqual([[IpcChannel.languageChanged, picked]])
  })

  it('is picked in the window, among those Hoot comes in', () => {
    say(IpcChannel.setLanguage, 'zh-CN')
    say(IpcChannel.setLanguage, 'tlh')
    expect(language.select.mock.calls).toEqual([['zh-CN']])
  })
})

describe('the fonts of the interface, content, code and terminals', () => {
  it('are told to the window, as it asks and as they change', async () => {
    expect(await invoke(IpcChannel.getFonts)).toEqual(fonts.settings)

    const changed: FontSettings = {
      uiFont: 'Inter',
      uiFontSize: 16,
      contentFont: 'Georgia',
      contentFontSize: 18,
      codeFont: 'Menlo',
      codeFontSize: 15,
      terminalFont: 'Monaco',
      terminalFontSize: 13,
    }
    fonts.emit('changed', changed)
    expect(webContents.send.mock.calls).toEqual([[IpcChannel.fontsChanged, changed]])
  })

  it('are updated from the window, ignoring malformed payloads', () => {
    say(IpcChannel.setFonts, { uiFont: 'Inter', uiFontSize: 16 })
    say(IpcChannel.setFonts, { contentFont: 'Georgia', contentFontSize: 18 })
    say(IpcChannel.setFonts, { terminalFont: 'Monaco', terminalFontSize: 13 })
    say(IpcChannel.setFonts, { uiFontSize: Number.NaN })
    say(IpcChannel.setFonts, 'bad')
    expect(fonts.update.mock.calls).toEqual([
      [{ uiFont: 'Inter', uiFontSize: 16 }],
      [{ contentFont: 'Georgia', contentFontSize: 18 }],
      [{ terminalFont: 'Monaco', terminalFontSize: 13 }],
    ])
  })
})

describe('the skills the user has', () => {
  const one = { place: 'global', name: 'one' }

  it('takes what the window asks for, and nothing that is not it', async () => {
    expect(await invoke(IpcChannel.readSkill, one)).toBe('Do it.')
    await invoke(IpcChannel.findSkills, 'owner/repo')
    await invoke(IpcChannel.installSkills, ['one', 'two'], 'global', true)
    await invoke(IpcChannel.setSkillFolder, one, 'claude', true)
    await invoke(IpcChannel.removeSkills, [one])

    expect(() => invoke(IpcChannel.readSkill, { ...one, name: '' })).toThrow(ZodError)
    expect(() => invoke(IpcChannel.readSkill, { ...one, path: '/etc' })).toThrow(ZodError)
    expect(() => invoke(IpcChannel.findSkills, 'x'.repeat(MAX_SKILL_SOURCE_LENGTH + 1))).toThrow(
      ZodError,
    )
    expect(() => invoke(IpcChannel.installSkills, 'one', 'global', true)).toThrow(ZodError)
    expect(() => invoke(IpcChannel.installSkills, ['one', ''], 'global', true)).toThrow(ZodError)
    expect(() => invoke(IpcChannel.installSkills, ['one'], 'global')).toThrow(ZodError)
    expect(() => invoke(IpcChannel.setSkillFolder, one, 'codex', true)).toThrow(ZodError)
    expect(() => invoke(IpcChannel.setSkillFolder, one, 'claude')).toThrow(ZodError)
    expect(() => invoke(IpcChannel.removeSkills, one)).toThrow(ZodError)
    expect(() => invoke(IpcChannel.removeSkills, [one, { ...one, path: '/etc' }])).toThrow(ZodError)

    expect(skills.read.mock.calls).toEqual([[one]])
    expect(skills.find.mock.calls).toEqual([['owner/repo']])
    expect(skills.install.mock.calls).toEqual([[['one', 'two'], 'global', true]])
    expect(skills.setFolder.mock.calls).toEqual([[one, 'claude', true]])
    expect(skills.remove.mock.calls).toEqual([[[one]]])
  })

  it('shows the folder of one that is there', async () => {
    const { showItemInFolder } = electron.shell
    showItemInFolder.mockClear()
    say(IpcChannel.revealSkill, 'one')
    say(IpcChannel.revealSkill, { ...one, name: 'gone' })
    say(IpcChannel.revealSkill, one)
    await vi.waitFor(() => expect(showItemInFolder).toHaveBeenCalled())
    expect(showItemInFolder.mock.calls).toEqual([[os.tmpdir()]])
  })
})

describe('naming an issue the user wrote', () => {
  /** What the window asks, with Claude Code's own agent unless changed. */
  const naming = (changes: Partial<IssueNaming> = {}): IssueNaming => ({
    run: 'n1',
    agentId: 'claude',
    projectId: project.id,
    title: '',
    description: 'The coupon field is too narrow.',
    ...changes,
  })
  const named: ChatOutcome = {
    kind: 'issue',
    issue: {
      title: 'Widen the coupon field',
      projectId: project.id,
      priority: 3,
      branch: 'fix/coupon-field',
      description: '',
    },
  }

  it('asks the agent for its names, in a conversation of its own that is over then', async () => {
    issueWriters.send.mockResolvedValueOnce(named)
    expect(await invoke(IpcChannel.nameIssue, naming())).toEqual({
      ok: true,
      value: { title: 'Widen the coupon field', priority: 3, branch: 'fix/coupon-field' },
    })
    expect(issueWriters.send).toHaveBeenCalledWith(
      expect.objectContaining({
        harness: 'claude',
        agent: expect.objectContaining({ effort: 'high' }),
      }),
      {
        job: 'name',
        conversation: 'n1',
        picked: null,
        text: '',
        draft: {
          title: '',
          projectId: project.id,
          priority: 0,
          branch: null,
          description: 'The coupon field is too narrow.',
        },
        attachments: [],
        projects: [project],
      },
    )
    expect(issueWriters.forget.mock.calls).toEqual([['n1']])
  })

  it('takes an agent of any harness, as its sessions start, and an issue of no project', async () => {
    issueWriters.send.mockResolvedValueOnce(named)
    await invoke(IpcChannel.nameIssue, naming({ agentId: 'codex', projectId: null }))
    expect(issueWriters.send).toHaveBeenCalledWith(
      { harness: 'codex', agent: { provider: ownProvider('codex'), model: null, effort: 'high' } },
      expect.objectContaining({ draft: expect.objectContaining({ projectId: null }) }),
    )
  })

  it('gives the pictures and videos this computer keeps where they are', async () => {
    issueMedia.size.mockResolvedValueOnce(3)
    issueWriters.send.mockResolvedValueOnce(named)
    await invoke(
      IpcChannel.nameIssue,
      naming({ description: `See ![](hoot-media:${OUR_PICTURE})` }),
    )
    expect(issueMedia.copy).not.toHaveBeenCalled()
    expect(issueWriters.send).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        draft: expect.objectContaining({
          description: `See ![](/user-data/data/issue-media/${OUR_PICTURE})`,
        }),
      }),
    )
  })

  it('says why there are no names, in the words of the agent where it gave any', async () => {
    expect(await invoke(IpcChannel.nameIssue, naming())).toEqual({
      ok: false,
      message: 'From claude',
    })
    issueWriters.send.mockRejectedValueOnce(new Error('API Error: 401'))
    expect(await invoke(IpcChannel.nameIssue, naming({ run: 'n2' }))).toEqual({
      ok: false,
      message: 'API Error: 401',
    })
    expect(await invoke(IpcChannel.nameIssue, naming({ agentId: 'gone' }))).toEqual({
      ok: false,
      message: 'The agent that writes issues is gone. Pick another.',
    })
    expect(await invoke(IpcChannel.nameIssue, { ...naming(), branch: 'fix/x' })).toEqual({
      ok: false,
      message: 'Invalid request.',
    })
    expect(issueWriters.send).toHaveBeenCalledTimes(2)
    expect(issueWriters.forget.mock.calls).toEqual([['n1'], ['n2']])
  })

  it('shows the start alone of what an agent goes on about instead', async () => {
    issueWriters.send.mockResolvedValueOnce({ kind: 'reply', text: 'Well, '.repeat(500) })
    expect(await invoke(IpcChannel.nameIssue, naming())).toEqual({
      ok: false,
      message: `${'Well, '.repeat(49)}Well,…`,
    })
  })

  it('gives no names once it is stopped, by the id it was asked with', async () => {
    issueWriters.send.mockResolvedValueOnce({ kind: 'stopped' })
    const asked = invoke(IpcChannel.nameIssue, naming())
    say(IpcChannel.stopNamingIssue, 'n1')
    expect(await asked).toEqual({ ok: true, value: null })
    expect(issueWriters.stop.mock.calls).toEqual([['n1']])
    say(IpcChannel.stopNamingIssue, { run: 'n1' })
    expect(issueWriters.stop).toHaveBeenCalledTimes(1)
  })

  it('starts OpenCode ahead of the first time', () => {
    say(IpcChannel.warmIssueNaming)
    expect(issueWriters.warm).toHaveBeenCalledTimes(1)
  })
})

describe("the phone's chat", () => {
  it("sends a turn to the picked agent's writer, in a conversation of its computer's own", async () => {
    const api = hostApi()
    expect(await api.sendIssueChat('phone-1', chatTurn())).toEqual({
      ok: true,
      value: { kind: 'reply', text: 'From claude' },
    })
    expect(issueWriters.send).toHaveBeenCalledWith(
      expect.objectContaining({
        harness: 'claude',
        agent: expect.objectContaining({ effort: 'high' }),
      }),
      expect.objectContaining({ job: 'write', conversation: 'phone-1/c1', projects: [project] }),
      expect.any(Function),
    )
    expect(issueWriters.send.mock.calls[0]?.[1]).not.toHaveProperty('agentId')
  })

  it('sends a turn to an agent of any harness, as its sessions start', async () => {
    expect(await hostApi().sendIssueChat('phone-1', chatTurn({ agentId: 'codex' }))).toEqual({
      ok: true,
      value: { kind: 'reply', text: 'From codex' },
    })
    expect(issueWriters.send).toHaveBeenCalledWith(
      { harness: 'codex', agent: { provider: ownProvider('codex'), model: null, effort: 'high' } },
      expect.objectContaining({ conversation: 'phone-1/c1' }),
      expect.any(Function),
    )
  })

  it('refuses anything attached, as its paths say nothing here, and an agent that is gone', async () => {
    const api = hostApi()
    const shot = { name: 'shot.png', kind: 'image' as const, path: '/tmp/shot.png', fresh: true }
    expect(await api.sendIssueChat('phone-1', chatTurn({ attachments: [shot] }))).toEqual({
      ok: false,
      message: 'Invalid request.',
    })
    expect(await api.sendIssueChat('phone-1', chatTurn({ agentId: 'gone' }))).toEqual({
      ok: false,
      message: 'The agent that writes issues is gone. Pick another.',
    })
    expect(issueWriters.send).not.toHaveBeenCalled()
  })

  it('tells the computer alone what the agent does, and stops and forgets its conversations', async () => {
    const api = hostApi()
    issueWriters.send.mockImplementationOnce(async (_agent, _turn, onActivity) => {
      onActivity?.({ kind: 'thinking' })
      return { kind: 'reply', text: 'From Claude Code' }
    })
    await api.sendIssueChat('phone-1', chatTurn())
    expect(remote.tellComputer).toHaveBeenCalledWith('phone-1', 'issueChatActivity', 'c1', {
      kind: 'thinking',
    })
    expect(webContents.send).not.toHaveBeenCalled()
    api.stopIssueChat('phone-1', 'c1')
    api.forgetIssueChat('phone-1', 'c1')
    expect(issueWriters.stop).toHaveBeenCalledWith('phone-1/c1')
    expect(issueWriters.forget).toHaveBeenCalledWith('phone-1/c1')
  })
})

describe('the queue', () => {
  const claude: QueuedAgent = {
    id: 'claude',
    name: agentName(madeAgents[0]!, providersState),
    harness: 'claude',
    providerId: OWN_PROVIDER_IDS.claude,
  }
  const kept: QueuedIssue = { issueId: 3, agent: claude, queuedAt: 5 }

  it('takes issues for agents named as they show now, and moves and drops them', async () => {
    expect(await invoke(IpcChannel.enqueueIssue, 3, 'claude')).toEqual({ ok: true })
    expect(workQueue.enqueue).toHaveBeenCalledWith(3, claude)
    expect(await invoke(IpcChannel.enqueueIssue, 3, 'gone')).toEqual({
      ok: false,
      message: 'The agent no longer exists.',
    })
    workQueue.enqueue.mockReturnValueOnce(false)
    expect(await invoke(IpcChannel.enqueueIssue, 999, 'claude')).toEqual({
      ok: false,
      message: 'The issue no longer exists.',
    })
    expect(await invoke(IpcChannel.enqueueIssue, '3', 'claude')).toEqual({
      ok: false,
      message: 'Invalid request.',
    })
    expect(await invoke(IpcChannel.setQueuedAgent, 3, 'codex')).toEqual({ ok: true })
    expect(workQueue.setAgent).toHaveBeenCalledWith(
      3,
      expect.objectContaining({ id: 'codex', harness: 'codex' }),
    )
    workQueue.setAgent.mockReturnValueOnce(false)
    expect(await invoke(IpcChannel.setQueuedAgent, 3, 'codex')).toEqual({
      ok: false,
      message: 'The issue is no longer in the queue.',
    })
    await invoke(IpcChannel.dequeueIssue, 3)
    expect(workQueue.dequeue).toHaveBeenCalledWith(3)
  })

  it('tells the window how many issues it starts by itself, and saves another number', async () => {
    expect(await invoke(IpcChannel.getWindowState)).toMatchObject({ autoStartLimit: 2 })
    electron.listeners.get(IpcChannel.setAutoStartLimit)!(trusted, 3)
    electron.listeners.get(IpcChannel.setAutoStartLimit)!(trusted, 'all')
    expect(autoStart.setLimit).toHaveBeenCalledTimes(1)
    expect(autoStart.setLimit).toHaveBeenCalledWith(3)
  })

  it('takes in what the window kept, leaving out what it kept wrong', async () => {
    const wrong = { ...kept, agent: { ...claude, harness: 'unknown' } }
    await invoke(IpcChannel.takeKeptQueue, [kept, { issueId: 'x' }, wrong])
    expect(workQueue.takeKept).toHaveBeenCalledWith([kept])
  })

  it('tells the window and the computers connected to this one of each change', () => {
    workQueue.emit('changed', [kept])
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.queueChanged, [kept])
    expect(remote.broadcast).toHaveBeenCalledWith('queueChanged', [kept])
  })

  it('does for the computers connected to this one what it does for the window', async () => {
    workQueue.list.mockReturnValueOnce([kept])
    const api = hostApi()
    expect(api.queue()).toEqual([kept])
    expect(await api.enqueueIssue(3, 'claude')).toEqual({ ok: true })
    expect(workQueue.enqueue).toHaveBeenCalledWith(3, claude)
    expect(await api.setQueuedAgent(3, 'gone')).toEqual({
      ok: false,
      message: 'The agent no longer exists.',
    })
    expect(await api.dequeueIssue(3)).toEqual({ ok: true })
    expect(workQueue.dequeue).toHaveBeenCalledWith(3)
    expect(await api.dequeueIssue('3')).toEqual({ ok: false, message: 'Invalid request.' })
  })
})

describe("a Claude Code session's info bar", () => {
  it('reads the report of a Claude Code session that runs, and of no other', async () => {
    sessionManager.runningIdsOf.mockImplementation((toolId) =>
      toolId === 'claude' ? ['claude-1'] : ['codex-1'],
    )
    expect(await invoke(IpcChannel.getInfoBarReport, 'claude-1')).toEqual(infoBarReport)
    expect(readInfoBar).toHaveBeenCalledWith('claude-1')
    for (const id of ['codex-1', 'gone', 7, '']) {
      expect(await invoke(IpcChannel.getInfoBarReport, id)).toBeNull()
    }
    expect(readInfoBar).toHaveBeenCalledTimes(1)
    sessionManager.runningIdsOf.mockReset()
    sessionManager.runningIdsOf.mockReturnValue([])
  })

  it("reads the computer's memory as it is at each look", async () => {
    expect(await invoke(IpcChannel.getSystemMemory)).toEqual({ total: 24 * GB, used: 20.6 * GB })
    systemMemory.mockReturnValueOnce({ total: 24 * GB, used: 21 * GB })
    expect(await invoke(IpcChannel.getSystemMemory)).toEqual({ total: 24 * GB, used: 21 * GB })
  })
})

describe('the sessions shown as a chat', () => {
  it('are shown, written to and answered by their ids', async () => {
    expect(await invoke(IpcChannel.listChatViews)).toEqual({ s1: {} })
    say(IpcChannel.openChatView, 's1', 400)
    say(IpcChannel.closeChatView, 's1')
    expect(await invoke(IpcChannel.getChatViewDraft, 's1')).toBe('half')
    expect(await invoke(IpcChannel.setChatViewDraft, 's1', 'more')).toBe(true)
    expect(await invoke(IpcChannel.sendChatViewMessage, 's1', 'Hello')).toBe('sent')
    expect(await invoke(IpcChannel.retractChatViewMessage, 's1', 'Later')).toEqual({
      isBack: true,
      rest: '',
    })
    expect(await invoke(IpcChannel.stopChatView, 's1')).toBe('unread')
    say(IpcChannel.answerChatView, 's1', 3, { allow: true, answers: { 'Which?': 'This' } })
    expect(await invoke(IpcChannel.listChatViewCommands, 's1')).toEqual([{ name: 'compact' }])
    expect(chatViews.open).toHaveBeenCalledExactlyOnceWith('window', 's1', 400)
    expect(chatViews.close).toHaveBeenCalledExactlyOnceWith('window', 's1')
    expect(chatViews.setDraft).toHaveBeenCalledExactlyOnceWith('s1', 'more')
    expect(chatViews.send).toHaveBeenCalledExactlyOnceWith('s1', 'Hello')
    expect(await invoke(IpcChannel.sendChatViewMessage, 's1', 'Queued', 'queue')).toBe('sent')
    expect(chatViews.send).toHaveBeenLastCalledWith('s1', 'Queued', 'queue')
    expect(await invoke(IpcChannel.sendChatViewMessage, 's1', 'Now', 'later')).toBe('sent')
    expect(chatViews.send).toHaveBeenLastCalledWith('s1', 'Now')
    expect(await invoke(IpcChannel.steerChatViewMessage, 's1', 'Queued')).toBe('sent')
    expect(chatViews.steer).toHaveBeenCalledExactlyOnceWith('s1', 'Queued')
    expect(chatViews.retract).toHaveBeenCalledExactlyOnceWith('s1', 'Later')
    expect(chatViews.stop).toHaveBeenCalledExactlyOnceWith('s1')
    expect(chatViews.answer).toHaveBeenCalledExactlyOnceWith('s1', 3, {
      allow: true,
      answers: { 'Which?': 'This' },
    })
  })

  it('take nothing else', async () => {
    say(IpcChannel.openChatView, 's1', 1_000_000)
    say(IpcChannel.answerChatView, 's1', 3, { allow: true, rule: 'Bash' })
    expect(await invoke(IpcChannel.getChatViewDraft, 7)).toBeNull()
    expect(() => invoke(IpcChannel.sendChatViewMessage, 's1', 7)).toThrow('expected string')
    expect(() => invoke(IpcChannel.sendChatViewMessage, 7, 'Hello')).toThrow('expected string')
    expect(() => invoke(IpcChannel.steerChatViewMessage, 7, 'Hello')).toThrow('expected string')
    expect(chatViews.open).not.toHaveBeenCalled()
    expect(chatViews.answer).not.toHaveBeenCalled()
    expect(chatViews.send).not.toHaveBeenCalled()
    expect(chatViews.steer).not.toHaveBeenCalled()
  })

  it('have what their agents thought translated by what they run', async () => {
    const session: SessionInfo = {
      id: 's1',
      projectRoot: '/work/project',
      worktreePath: null,
      savedSessionId: saved.id,
      toolId: 'claude',
      providerId: OWN_PROVIDER_IDS.claude,
      issueId: null,
      status: 'running',
      exit: null,
      program: null,
    }
    ownSessions.set('s1', session)
    ownSessions.set('alone', { ...session, id: 'alone', savedSessionId: null, providerId: null })
    const other: SessionInfo = { ...session, savedSessionId: null }
    ownSessions.set('deepseek', { ...other, id: 'deepseek', toolId: 'deepseek' })
    ownSessions.set('shell', { ...other, id: 'shell', toolId: 'shell' })
    const run = { harness: 'claude', model: null, modelMap: {}, leavesRoles: false }
    const provider = ownProvider('claude')
    expect(await invoke(IpcChannel.translateThought, 's1', '先看看')).toEqual({
      ok: true,
      value: { text: 'In English: 先看看', model: 'haiku' },
    })
    thoughtTranslator.translate.mockRejectedValueOnce(new Error('No such model.'))
    expect(await invoke(IpcChannel.translateThought, 'alone', '先看看')).toEqual({
      ok: false,
      message: 'No such model.',
    })
    expect(thoughtTranslator.translate.mock.calls).toEqual([
      [{ run: { ...run, effort: 'high' }, provider }, '先看看'],
      [{ run: { ...run, effort: null }, provider }, '先看看'],
    ])
    // Not of a session that is gone, or whose agent answers nothing beside it.
    for (const id of ['gone', 'deepseek', 'shell']) {
      expect(await invoke(IpcChannel.translateThought, id, '先看看')).toMatchObject({ ok: false })
    }
    expect(await invoke(IpcChannel.translateThought, 's1', '')).toMatchObject({ ok: false })
    expect(thoughtTranslator.translate).toHaveBeenCalledTimes(2)
  })

  it('are given a pasted picture as a file in their folder, which Git ignores', async () => {
    const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-ipc-')))
    try {
      sessionManager.folderOf.mockReturnValueOnce(folder)
      const bytes = new Uint8Array([1, 2, 3])
      const file = await invoke(IpcChannel.addChatViewPicture, 's1', 'image/png', bytes)
      expect(path.dirname(String(file))).toBe(path.join(folder, '.hoot', 'tmp', 'media'))
      expect(path.basename(String(file))).toMatch(/^pasted-\d+-[0-9a-f]{6}\.png$/)
      expect(fs.readFileSync(String(file))).toEqual(Buffer.from(bytes))
      expect(fs.existsSync(path.join(folder, '.hoot', 'tmp', '.gitignore'))).toBe(true)
      // Of a type no agent looks at, and for a session that is gone.
      sessionManager.folderOf.mockReturnValueOnce(folder)
      await expect(invoke(IpcChannel.addChatViewPicture, 's1', 'text/html', bytes)).rejects.toThrow(
        'Invalid picture.',
      )
      await expect(
        invoke(IpcChannel.addChatViewPicture, 'gone', 'image/png', bytes),
      ).rejects.toThrow('Invalid picture.')
    } finally {
      await removeTestFolder(folder)
    }
  })
})

describe("the window's own buttons", () => {
  it('minimize, maximize or restore, and close the window', () => {
    electron.listeners.get(IpcChannel.minimizeWindow)!(trusted)
    expect(windowCalls.minimize).toHaveBeenCalledTimes(1)
    windowCalls.isMaximized.mockReturnValue(true)
    electron.listeners.get(IpcChannel.toggleMaximizeWindow)!(trusted)
    expect(windowCalls.unmaximize).toHaveBeenCalledTimes(1)
    windowCalls.isMaximized.mockReturnValue(false)
    electron.listeners.get(IpcChannel.toggleMaximizeWindow)!(trusted)
    expect(windowCalls.maximize).toHaveBeenCalledTimes(1)
    electron.listeners.get(IpcChannel.closeWindow)!(trusted)
    expect(windowCalls.close).toHaveBeenCalledTimes(1)
  })

  it('answer only the window itself', () => {
    const stranger = { sender: {} }
    electron.listeners.get(IpcChannel.minimizeWindow)!(stranger)
    electron.listeners.get(IpcChannel.toggleMaximizeWindow)!(stranger)
    electron.listeners.get(IpcChannel.closeWindow)!(stranger)
    expect(windowCalls.minimize).not.toHaveBeenCalled()
    expect(windowCalls.maximize).not.toHaveBeenCalled()
    expect(windowCalls.unmaximize).not.toHaveBeenCalled()
    expect(windowCalls.close).not.toHaveBeenCalled()
  })
})

describe("the file panel's messages", () => {
  it('read and write only in a folder the panel may show', async () => {
    const refused = { kind: 'error', message: 'This folder is no longer in Hoot.' }
    expect(await invoke(IpcChannel.listFolder, '/elsewhere', null, '')).toEqual(refused)
    expect(await invoke(IpcChannel.readFile, project.root, '/work/other', 'a.ts')).toEqual(refused)
    expect(
      await invoke(
        IpcChannel.writeFile,
        '/elsewhere',
        null,
        'a.ts',
        'x',
        { mtimeMs: 1, size: 1 },
        false,
      ),
    ).toEqual(refused)
    expect(await invoke(IpcChannel.listFolder, project.root, null, 7)).toEqual({
      kind: 'error',
      message: 'Not a folder of the panel.',
    })
    const picture = new Uint8Array([1])
    expect(
      await invoke(IpcChannel.addFile, '/elsewhere', null, 'a.md', 'a.png', picture, ''),
    ).toEqual(refused)
    expect(
      await invoke(IpcChannel.addFile, project.root, null, 'a.md', 'a.png', 'not bytes', ''),
    ).toEqual({ kind: 'error', message: 'Not a file of the panel.' })
  })

  it('create, rename, move and delete only in a folder the panel may show', async () => {
    const refused = { kind: 'error', message: 'This folder is no longer in Hoot.' }
    expect(await invoke(IpcChannel.createEntry, '/elsewhere', null, 'a.ts')).toEqual(refused)
    expect(await invoke(IpcChannel.renameEntry, '/elsewhere', null, 'a.ts', 'b.ts')).toEqual(
      refused,
    )
    const moves = [{ from: 'a.ts', to: 'src/a.ts' }]
    expect(await invoke(IpcChannel.moveEntries, project.root, '/work/other', moves, [])).toEqual(
      refused,
    )
    expect(await invoke(IpcChannel.moveEntries, project.root, null, ['a.ts'], [])).toEqual({
      kind: 'error',
      message: 'Not entries of the panel.',
    })
    expect(await invoke(IpcChannel.trashEntries, project.root, '/work/other', ['a.ts'])).toEqual(
      refused,
    )
    expect(await invoke(IpcChannel.renameEntry, project.root, null, 'a.ts', 7)).toEqual({
      kind: 'error',
      message: 'Not an entry of the panel.',
    })
    expect(await invoke(IpcChannel.trashEntries, project.root, null, 'a.ts')).toEqual({
      kind: 'error',
      message: 'Not entries of the panel.',
    })
    expect(electron.shell.trashItem).not.toHaveBeenCalled()
  })

  it('move entries one after another, with the links that lead to them', async () => {
    const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-ipc-')))
    const read = (entry: string) => fs.readFileSync(path.join(folder, entry), 'utf8')
    try {
      for (const directory of ['docs', '2026']) fs.mkdirSync(path.join(folder, directory))
      for (const [name, text] of [
        ['a.md', '[b](b.md)'],
        ['b.md', '[a](a.md)'],
        ['top.md', '[a](a.md) [b](b.md)'],
      ] as const) {
        fs.writeFileSync(path.join(folder, name), text)
      }
      const root = saved.projectRoot
      folderAccess.folder.mockImplementation(async (asked) => (asked === root ? folder : null))
      worktrees.listing
        .mockResolvedValueOnce({ files: ['a.md', 'b.md', 'top.md'], changed: [] })
        .mockResolvedValueOnce({ files: ['docs/a.md', 'b.md', 'top.md'], changed: [] })
      const move = (from: string, to: string) =>
        invoke(IpcChannel.moveEntries, root, null, [{ from, to }], [])
      const results = await Promise.all([move('a.md', 'docs/a.md'), move('b.md', '2026/b.md')])
      expect(results).toMatchObject([
        { kind: 'moved', failed: [], unchanged: [] },
        { kind: 'moved', failed: [], unchanged: [] },
      ])
      expect(read('docs/a.md')).toBe('[b](../2026/b.md)')
      expect(read('2026/b.md')).toBe('[a](../docs/a.md)')
      expect(read('top.md')).toBe('[a](docs/a.md) [b](2026/b.md)')
      // One that fails holds up none after it.
      folderAccess.folder.mockRejectedValueOnce(new Error('The disk is gone.'))
      const failing = move('docs/a.md', 'a.md')
      const next = move('2026/b.md', 'b.md')
      await expect(failing).rejects.toThrow('The disk is gone.')
      expect(await next).toMatchObject({ kind: 'moved', failed: [] })
      expect(fs.existsSync(path.join(folder, 'b.md'))).toBe(true)
    } finally {
      await removeTestFolder(folder)
    }
  })

  it('move entries to the Trash as the system does', async () => {
    const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-ipc-')))
    try {
      fs.writeFileSync(path.join(folder, 'a.ts'), '')
      folderAccess.folder.mockResolvedValueOnce(folder)
      expect(
        await invoke(IpcChannel.trashEntries, project.root, null, ['a.ts', 'gone.ts']),
      ).toEqual({ kind: 'trashed', failed: [] })
      expect(electron.shell.trashItem).toHaveBeenCalledExactlyOnceWith(path.join(folder, 'a.ts'))
    } finally {
      await removeTestFolder(folder)
    }
  })

  it('show an entry in the file manager, or the nearest folder left once it is gone', async () => {
    const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-ipc-')))
    const docs = path.join(folder, 'docs')
    const shown = async (entry: string) => {
      const { showItemInFolder } = electron.shell
      showItemInFolder.mockClear()
      folderAccess.folder.mockResolvedValueOnce(folder)
      electron.listeners.get(IpcChannel.revealFile)!(trusted, project.root, null, entry)
      await vi.waitFor(() => expect(showItemInFolder).toHaveBeenCalledOnce())
      return showItemInFolder.mock.calls[0]![0]
    }
    try {
      fs.mkdirSync(docs)
      fs.writeFileSync(path.join(docs, 'plan.md'), '')
      fs.symlinkSync(path.join(folder, 'nowhere'), path.join(docs, 'link'))
      expect(await shown('docs/plan.md')).toBe(path.join(docs, 'plan.md'))
      expect(await shown('docs/link')).toBe(path.join(docs, 'link'))
      fs.rmSync(path.join(docs, 'plan.md'))
      expect(await shown('docs/plan.md')).toBe(docs)
      fs.rmSync(docs, { recursive: true })
      expect(await shown('docs/plan.md')).toBe(folder)
    } finally {
      await removeTestFolder(folder)
    }
  })

  it('follow the entries asked for, and pass on their changes to the window', async () => {
    const follows = (folder: string | null, entries: string[]) =>
      vi.waitFor(() => expect(fileWatcher.watch).toHaveBeenLastCalledWith(folder, entries))
    const watchFiles = electron.listeners.get(IpcChannel.watchFiles)!
    watchFiles(trusted, project.root, null, ['src/', 'a.ts'])
    await follows(project.root, ['src/', 'a.ts'])
    watchFiles(trusted, '/elsewhere', null, ['a.ts'])
    await follows('/elsewhere', [])
    // The files of the row of no folder.
    const looseRow = CHATS_FOLDER.projectRoot
    watchFiles(trusted, looseRow, null, ['/notes/a.md', 'a.ts'])
    await follows(looseRow, ['/notes/a.md'])
    watchFiles(trusted, null, null, [])
    await follows(null, [])
    fileWatcher.emit('changed', project.root, 'a.ts')
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.filesChanged, project.root, 'a.ts')
  })

  it("list a folder's files, and none when they cannot be read", async () => {
    const listing = { files: ['src/a.ts', 'README.md'], changed: ['README.md'] }
    expect(await invoke(IpcChannel.listFiles, project.root, saved.worktreePath)).toEqual(listing)
    expect(worktrees.listing).toHaveBeenCalledExactlyOnceWith(project.root, saved.worktreePath)
    const none = { files: [], changed: [] }
    expect(await invoke(IpcChannel.listFiles, project.root, 7)).toEqual(none)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    worktrees.listing.mockRejectedValueOnce(new Error('Git is gone.'))
    expect(await invoke(IpcChannel.listFiles, project.root, null)).toEqual(none)
    expect(logged).toHaveBeenCalledOnce()
    logged.mockRestore()
  })

  it('open a file elsewhere once its path was typed, and no other', async () => {
    const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-ipc-')))
    try {
      const folder = path.join(root, 'project')
      fs.mkdirSync(folder)
      fs.writeFileSync(path.join(folder, 'a.ts'), 'here')
      fs.writeFileSync(path.join(root, 'notes.txt'), 'one')
      fs.writeFileSync(path.join(root, 'other.txt'), 'secret')
      folderAccess.folder.mockImplementation(async (asked) =>
        asked === project.root ? folder : null,
      )
      const find = (text: string) => invoke(IpcChannel.findFile, project.root, null, text)
      expect(await find('a.ts:3')).toEqual({ path: 'a.ts', folder: '' })
      expect(await find('gone.ts')).toBeNull()
      expect(await invoke(IpcChannel.findFile, '/elsewhere', null, 'a.ts')).toBeNull()

      const notes = path.join(root, 'notes.txt').split(path.sep).join('/')
      const other = notes.replace('notes.txt', 'other.txt')
      const refused = { kind: 'error', message: 'This file was not opened in Hoot.' }
      const read = (file: string) => invoke(IpcChannel.readFile, project.root, null, file)
      expect(await read(notes)).toEqual(refused)
      // Another computer's window opens none, nor does it let this one's.
      const api = hostApi()
      expect(await api.findFile(project.root, null, notes)).toBeNull()
      expect(await api.findFile(project.root, null, 'a.ts')).toEqual({ path: 'a.ts', folder: '' })
      expect(await read(notes)).toEqual(refused)
      expect(await find(notes)).toEqual({ path: notes, folder: expect.any(String) })
      const opened = (await read(notes)) as { kind: string; version: unknown }
      expect(opened).toMatchObject({ kind: 'text', content: 'one' })
      expect(await read(other)).toEqual(refused)
      expect(await api.readFile(project.root, null, notes)).toMatchObject({ kind: 'error' })
      // In the chats' row, which is of no folder, only by its full path.
      const chatsRow = CHATS_FOLDER.projectRoot
      expect(await invoke(IpcChannel.findFile, chatsRow, null, notes)).toMatchObject({
        path: notes,
      })
      expect(await invoke(IpcChannel.findFile, chatsRow, null, 'notes.txt')).toBeNull()

      const written = [project.root, null, notes, 'two', opened.version, false]
      expect(await api.writeFile(...(written as Parameters<HostApi['writeFile']>))).toMatchObject({
        kind: 'error',
      })
      expect(await invoke(IpcChannel.writeFile, ...written)).toMatchObject({ kind: 'saved' })
      expect(fs.readFileSync(path.join(root, 'notes.txt'), 'utf8')).toBe('two')

      electron.listeners.get(IpcChannel.revealFile)!(trusted, project.root, null, other)
      electron.listeners.get(IpcChannel.revealFile)!(trusted, project.root, null, notes)
      await vi.waitFor(() =>
        expect(electron.shell.showItemInFolder).toHaveBeenCalledExactlyOnceWith(
          path.join(root, 'notes.txt'),
        ),
      )
      // It stays as it is where only a folder's entries change.
      expect(
        await invoke(IpcChannel.renameEntry, project.root, null, notes, 'b.txt'),
      ).toMatchObject({ kind: 'error' })
      await invoke(IpcChannel.trashEntries, project.root, null, [notes])
      expect(electron.shell.trashItem).not.toHaveBeenCalled()
    } finally {
      folderAccess.folder.mockReset()
      await removeTestFolder(root)
    }
  })

  it('save whether the panel shows and how wide its tree is', () => {
    electron.listeners.get(IpcChannel.setFilePanelOpen)!(trusted, true)
    electron.listeners.get(IpcChannel.setFileTreeWidth)!(trusted, 300)
    electron.listeners.get(IpcChannel.setFileTreeWidth)!(trusted, 'wide')
    expect(filePanel.setOpen).toHaveBeenCalledWith(true)
    expect(filePanel.setTreeWidth).toHaveBeenCalledTimes(1)
    expect(filePanel.setTreeWidth).toHaveBeenCalledWith(300)
  })

  it('pass on which panels the window shows, and only that', () => {
    send(IpcChannel.panelsShown, { sidebar: false, files: true })
    for (const panels of [undefined, null, true, { sidebar: true }, { sidebar: 1, files: true }]) {
      send(IpcChannel.panelsShown, panels)
    }
    expect(panelsShown.mock.calls).toEqual([[{ sidebar: false, files: true }]])
  })
})

describe('the answers to the sessions hoot asks for', () => {
  it('pass on what the window says, and only that', () => {
    const answer = electron.listeners.get(IpcChannel.answerSessionStart)!
    answer(trusted, 'r1', { ok: true, worktreePath: '/w' })
    answer(trusted, 'r2', { ok: false, message: 'No.' })
    answer(trusted, 'r3', { ok: true })
    answer({ sender: {} }, 'r4', { ok: true, worktreePath: '/w' })
    expect(sessionStarts.answer.mock.calls).toEqual([
      ['r1', { ok: true, worktreePath: '/w' }],
      ['r2', { ok: false, message: 'No.' }],
    ])
  })
})

describe('the messages of saved sessions', () => {
  it('starts one once a session of it the window closed has ended', async () => {
    const { promise: closed, resolve: close } = Promise.withResolvers<void>()
    sessionManager.closeOf.mockImplementationOnce(() => closed)
    const started = startLocal()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sessionManager.closeOf).toHaveBeenCalledWith(local.id)
    expect(chats.prepareSession).not.toHaveBeenCalled()
    close()
    expect(await started).toMatchObject({ ok: true })
    expect(chats.prepareSession).toHaveBeenCalledWith(local.id)
  })

  it('leaves Claude Code its own roles by the model of its agent on Claude’s models at a Custom address', async () => {
    const relay: Provider = {
      id: 'p-relay',
      name: 'Relay',
      presetId: null,
      planId: null,
      apiKey: 'sk-relay',
      keyHeader: 'bearer',
      urls: { anthropic: 'https://relay.example.com' },
      models: ['glm-5'],
      cloud: null,
      own: null,
    }
    const onRelay: Agent = {
      ...ownAgent('claude'),
      id: 'agent-relay',
      providerId: relay.id,
      model: 'claude-opus-5-5',
      modelMap: { haiku: 'claude-haiku-4-5', opus: 'gone' },
    }
    const claudeModels = {
      anthropic: ['claude-opus-5-5', 'claude-haiku-4-5'].map((id) => ({
        id,
        context: 200_000,
        output: null,
        efforts: [],
      })),
    }
    providers.provider.mockImplementation((id) => (id === relay.id ? relay : undefined))
    providers.agent.mockImplementation((id) => (id === onRelay.id ? onRelay : undefined))
    models.catalogs.mockImplementation(() => claudeModels as unknown as typeof catalogs)
    /** Starts the session as one on the relay with a model, and expects its agent to start so. */
    const startsWith = async (model: string, agentId: string | null, launch: object) => {
      chats.prepareSession.mockResolvedValueOnce({
        folder: local.folder,
        launch: { conversationId: local.conversationId, resume: true },
        providerId: relay.id,
        model,
        agentId,
      })
      await startLocal()
      expect(sessionManager.start).toHaveBeenLastCalledWith(
        expect.anything(),
        null,
        expect.anything(),
        launch,
      )
    }
    try {
      // One that picked Sonnet with /model goes on leaving the roles to Claude Code.
      await startsWith('sonnet', onRelay.id, {
        settings: { enabled: true, model: 'sonnet', effort: 'high', extraArgs: ['--verbose'] },
        provider: relay,
        modelMap: { haiku: 'claude-haiku-4-5' },
        leavesRoles: true,
      })
      // With its agent gone, by the session's own model.
      await startsWith('claude-opus-5-5', null, expect.objectContaining({ leavesRoles: true }))
      await startsWith('glm-5', null, expect.objectContaining({ leavesRoles: false, modelMap: {} }))
    } finally {
      providers.provider.mockImplementation((id) => findProvider([], id))
      providers.agent.mockImplementation((id) => madeAgents.find((a) => a.id === id))
      models.catalogs.mockImplementation(() => catalogs)
    }
  })

  it('takes what its agent starts with as far as that fits the harness and the provider it keeps', async () => {
    const agent = { ...ownAgent('claude'), model: 'opus', effort: 'max' }
    /** What the session starts with once its agent has changed. */
    const startedAs = async (change: Partial<Agent>) => {
      providers.agent.mockImplementation(() => ({ ...agent, ...change }))
      await startLocal()
      return (sessionManager.start.mock.lastCall as unknown[] | undefined)?.[3]
    }
    const provider = ownProvider('claude')
    try {
      expect(await startedAs({})).toMatchObject({
        settings: { model: 'opus', effort: 'max', extraArgs: ['--verbose'] },
        provider,
      })
      expect(await startedAs({ providerId: 'p-kimi', model: 'kimi-k3' })).toMatchObject({
        settings: { model: null, effort: 'max', extraArgs: ['--verbose'] },
        provider,
      })
      expect(
        await startedAs({ harness: 'codex', providerId: OWN_PROVIDER_IDS.codex, model: 'gpt-5' }),
      ).toMatchObject({
        settings: { model: null, effort: null, extraArgs: [] },
        provider,
      })
    } finally {
      providers.agent.mockImplementation((id) => madeAgents.find((a) => a.id === id))
    }
  })

  it('goes on where its agent starts now once its provider is deleted', async () => {
    const kimi: Provider = {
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
    }
    /** What a session of the deleted provider starts with, its agent being on another by now, or `null`. */
    const startedWith = async (on: { providerId: string; model: string } | null) => {
      const agent = { ...ownAgent('claude'), effort: 'max', ...on }
      providers.agent.mockImplementation(() => (on === null ? undefined : agent))
      chats.prepareSession.mockResolvedValueOnce({
        folder: local.folder,
        launch: { conversationId: local.conversationId, resume: true },
        providerId: 'p-gone',
        model: 'gone-1',
        agentId: 'claude',
      })
      expect(await startLocal()).toMatchObject({ ok: true })
      return (sessionManager.start.mock.lastCall as unknown[] | undefined)?.[3]
    }
    providers.provider.mockImplementation((id) => findProvider([kimi], id))
    try {
      expect(await startedWith({ providerId: kimi.id, model: 'kimi-k3.1-pro' })).toMatchObject({
        settings: { model: 'kimi-k3.1-pro', effort: 'max' },
        provider: kimi,
      })
      // It is that one's from now on.
      expect(chats.setProvider.mock.calls).toEqual([[local.id, kimi.id, 'kimi-k3.1-pro']])
      // Its agent is on the deleted one still, or gone too: without a model of that one's.
      expect(await startedWith({ providerId: 'p-gone', model: 'gone-2' })).toMatchObject({
        settings: { model: null, effort: 'max' },
        provider: null,
      })
      expect(await startedWith(null)).toMatchObject({
        settings: { model: null, effort: null },
        provider: null,
      })
      expect(chats.setProvider).toHaveBeenCalledTimes(1)
    } finally {
      providers.provider.mockImplementation((id) => findProvider([], id))
      providers.agent.mockImplementation((id) => madeAgents.find((a) => a.id === id))
    }
  })

  it('gives the saved sessions, makes one in a worktree, and passes on every change of them', async () => {
    expect(await invoke(IpcChannel.listSavedSessions)).toEqual([saved, local])
    expect(
      await invoke(IpcChannel.createSavedSession, project.root, saved.worktreePath, 'claude'),
    ).toEqual({
      ok: true,
      session: saved,
    })
    expect(chats.createSavedSession).toHaveBeenCalledWith(
      project.root,
      saved.worktreePath,
      claudeChatAgent,
    )
    electron.listeners.get(IpcChannel.renameSavedSession)!(trusted, saved.id, 'Login')
    electron.listeners.get(IpcChannel.setSavedSessionTitle)!(trusted, saved.id, '✳ Fix the login')
    expect(chats.rename.mock.calls).toEqual([[saved.id, 'Login']])
    expect(chats.setTitle.mock.calls).toEqual([[saved.id, '✳ Fix the login']])
    const changed = [{ ...saved, title: 'Fix the login' }]
    chats.emit('saved-changed', changed)
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.savedSessionsChanged, changed)
  })

  it('delete one once its sessions have closed', async () => {
    const order: string[] = []
    sessionManager.closeOf.mockImplementation(async (id) => {
      order.push(`close ${id}`)
    })
    chats.delete.mockImplementation(async (id) => {
      order.push(`delete ${id}`)
    })
    expect(await invoke(IpcChannel.deleteSavedSession, saved.id)).toEqual({ ok: true })
    expect(order).toEqual([`close ${saved.id}`, `delete ${saved.id}`])

    // One that is gone needs nothing more.
    vi.clearAllMocks()
    expect(await invoke(IpcChannel.deleteSavedSession, 'gone')).toEqual({ ok: true })
    expect(await invoke(IpcChannel.deleteSavedSession, 7)).toEqual({
      ok: false,
      message: 'Invalid request.',
    })
    expect(sessionManager.closeOf).not.toHaveBeenCalled()
    expect(chats.delete).not.toHaveBeenCalled()

    chats.delete.mockRejectedValueOnce(new Error('database is locked'))
    expect(await invoke(IpcChannel.deleteSavedSession, saved.id)).toEqual({
      ok: false,
      message: 'database is locked',
    })
    sessionManager.closeOf.mockImplementation(async () => {})
    chats.delete.mockImplementation(async () => {})
  })

  it('archive one once its sessions have closed, and bring it back', async () => {
    const order: string[] = []
    sessionManager.closeOf.mockImplementation(async (id) => {
      order.push(`close ${id}`)
    })
    chats.archive.mockImplementation(async (id) => {
      order.push(`archive ${id}`)
      return true
    })
    expect(await invoke(IpcChannel.archiveSession, saved.id)).toEqual({
      ok: true,
      archived: true,
    })
    expect(order).toEqual([`close ${saved.id}`, `archive ${saved.id}`])

    expect(await invoke(IpcChannel.unarchiveSession, saved.id)).toEqual({ ok: true })
    expect(chats.unarchive.mock.calls).toEqual([[saved.id]])
    expect(await invoke(IpcChannel.archiveSession, 7)).toEqual({
      ok: false,
      message: 'Invalid request.',
    })

    // One that went as its sessions closed, never having got a message, is not archived.
    chats.archive.mockResolvedValueOnce(false)
    expect(await invoke(IpcChannel.archiveSession, saved.id)).toEqual({
      ok: true,
      archived: false,
    })

    chats.archive.mockRejectedValueOnce(new Error('database is locked'))
    expect(await invoke(IpcChannel.archiveSession, saved.id)).toEqual({
      ok: false,
      message: 'database is locked',
    })
    sessionManager.closeOf.mockImplementation(async () => {})
    chats.archive.mockImplementation(async () => true)
  })

  it('gives the archived sessions, and passes on every change of them', async () => {
    expect(await invoke(IpcChannel.listArchivedSessions)).toEqual([])
    const changed = [{ ...saved, archivedAt: 4_000 }]
    chats.emit('archived-changed', changed)
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.archivedSessionsChanged, changed)
    expect(chats.listArchived).toHaveBeenCalled()
  })

  it('creates a named worktree and the session it opens', async () => {
    worktrees.createNamed.mockResolvedValue({
      ok: true,
      path: saved.worktreePath,
      branch: 'fix-login-bug',
      name: 'Fix login bug',
      warning: null,
    })
    const request = {
      projectRoot: project.root,
      name: 'Fix login bug',
      agentId: 'claude',
      base: 'main',
      nested: [],
    }
    expect(await invoke(IpcChannel.createWorktree, request)).toEqual({
      ok: true,
      path: saved.worktreePath,
      branch: 'fix-login-bug',
      name: 'Fix login bug',
      session: saved,
      warning: null,
    })
    expect(worktrees.createNamed).toHaveBeenCalledWith(request)
    expect(chats.createSavedSession).toHaveBeenCalledWith(
      project.root,
      saved.worktreePath,
      claudeChatAgent,
    )
  })

  it('sends an issue to an agent by creating a new worktree and a saved session with the issue as its first message', async () => {
    const projectIssue: Issue = {
      ...created,
      id: 12,
      projectId: project.id,
      title: 'Fix login',
      description: 'Broken on Safari.',
      branch: 'fix/login-safari',
    }
    issues.get.mockImplementation((id) =>
      id === projectIssue.id ? projectIssue : id === 3 ? created : null,
    )
    const worktreePath = '/work/project/fix-login-safari'
    const issueSession: SavedSessionInfo = {
      ...saved,
      id: 'saved-issue-12',
      toolId: 'codex',
      folder: worktreePath,
      worktreePath,
      providerId: OWN_PROVIDER_IDS.codex,
      agentId: 'codex',
    }
    worktrees.createForIssue.mockResolvedValueOnce({
      ok: true,
      path: worktreePath,
      branch: 'fix/login-safari',
      warning: 'post-checkout failed',
    })
    chats.createSavedSession.mockReturnValueOnce(issueSession)
    try {
      expect(await invoke(IpcChannel.sendIssueToAgent, project.root, 12, 'codex')).toEqual({
        ok: true,
        path: worktreePath,
        branch: 'fix/login-safari',
        session: issueSession,
        warning: 'post-checkout failed',
      })
      // Made on the issue's branch.
      expect(worktrees.createForIssue).toHaveBeenCalledWith(project.root, projectIssue)
      expect(chats.createSavedSession).toHaveBeenCalledWith(
        project.root,
        worktreePath,
        {
          toolId: 'codex',
          providerId: OWN_PROVIDER_IDS.codex,
          model: null,
          agentId: 'codex',
        },
        { firstMessage: '# Fix login\n\nBroken on Safari.' },
      )
      // In progress from To Do; out of no queue, as it was in none.
      expect(issues.update).toHaveBeenCalledWith(12, { status: 'in_progress' })
      expect(workQueue.dequeue).not.toHaveBeenCalled()

      // One in the queue leaves it once its worktree is read, whoever sent it.
      const api = hostApi()
      vi.clearAllMocks()
      workQueue.has.mockReturnValueOnce(true)
      worktrees.createForIssue.mockResolvedValueOnce({
        ok: true,
        path: worktreePath,
        branch: 'fix/login-safari',
        warning: null,
      })
      chats.createSavedSession.mockReturnValueOnce(issueSession)
      expect(await api.sendIssueToAgent(project.root, 12, 'codex')).toMatchObject({
        ok: true,
      })
      expect(worktrees.read).toHaveBeenCalledWith(project.root)
      expect(workQueue.dequeue).toHaveBeenCalledWith(12)
      expect(worktrees.read.mock.invocationCallOrder[0]).toBeLessThan(
        workQueue.dequeue.mock.invocationCallOrder[0]!,
      )

      // Worktree creation failure stops before making a saved session.
      vi.clearAllMocks()
      worktrees.createForIssue.mockResolvedValueOnce({
        ok: false,
        reason: 'no-base',
        message: 'Detached HEAD.',
      })
      expect(await invoke(IpcChannel.sendIssueToAgent, project.root, 12, 'claude')).toEqual({
        ok: false,
        reason: 'no-base',
        message: 'Detached HEAD.',
      })
      expect(chats.createSavedSession).not.toHaveBeenCalled()

      // Invalid requests, unknown projects/agents, and issues outside the project are refused before creating a worktree.
      vi.clearAllMocks()
      expect(await invoke(IpcChannel.sendIssueToAgent, '/work/other', 12, 'claude')).toEqual({
        ok: false,
        reason: 'invalid',
        message: 'The project is not in the list.',
      })
      expect(await invoke(IpcChannel.sendIssueToAgent, project.root, 12, 'gone')).toEqual({
        ok: false,
        reason: 'invalid',
        message: 'The agent no longer exists.',
      })
      expect(await invoke(IpcChannel.sendIssueToAgent, project.root, 3, 'claude')).toEqual({
        ok: false,
        reason: 'invalid',
        message: 'The issue is no longer in this project.',
      })
      expect(await invoke(IpcChannel.sendIssueToAgent, project.root, 999, 'claude')).toEqual({
        ok: false,
        reason: 'invalid',
        message: 'The issue no longer exists.',
      })
      expect(await invoke(IpcChannel.sendIssueToAgent, project.root, '12', 'claude')).toEqual({
        ok: false,
        reason: 'invalid',
        message: 'Invalid request.',
      })
      expect(worktrees.createForIssue).not.toHaveBeenCalled()
      expect(chats.createSavedSession).not.toHaveBeenCalled()
      expect(workQueue.dequeue).not.toHaveBeenCalled()
      expect(issues.update).not.toHaveBeenCalled()
    } finally {
      issues.get.mockImplementation((id) => (id === 3 ? created : null))
    }
  })

  it('starts a saved session in its worktree, continuing its conversation', async () => {
    const result = await invoke(IpcChannel.startSession, {
      id: 's1',
      projectRoot: saved.projectRoot,
      worktreePath: saved.worktreePath,
      savedSessionId: saved.id,
      toolId: 'claude',
      issueId: null,
      cols: 80,
      rows: 24,
    })
    expect(result).toMatchObject({ ok: true, session: { savedSessionId: saved.id } })
    expect(chats.prepareSession).toHaveBeenCalledWith(saved.id)
    expect(sessionManager.start).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 's1',
        projectRoot: saved.projectRoot,
        worktreePath: saved.worktreePath,
        savedSessionId: saved.id,
      }),
      null,
      { conversationId: saved.conversationId, resume: true },
      claudeLaunch,
    )
    expect(chats.opened).toHaveBeenCalledWith(saved.id)
  })

  it('starts nothing for a saved session whose worktree is gone', async () => {
    worktrees.currentWorktree.mockResolvedValue(null)
    expect(
      await invoke(IpcChannel.startSession, {
        id: 's1',
        projectRoot: saved.projectRoot,
        worktreePath: saved.worktreePath,
        savedSessionId: saved.id,
        toolId: 'claude',
        issueId: null,
        cols: 80,
        rows: 24,
      }),
    ).toEqual({ ok: false, message: `The worktree no longer exists: ${saved.worktreePath}` })
    worktrees.currentWorktree.mockResolvedValue({ ...worktreeAt, missing: true })
    expect(
      await invoke(IpcChannel.startSession, {
        id: 's1',
        projectRoot: saved.projectRoot,
        worktreePath: saved.worktreePath,
        savedSessionId: saved.id,
        toolId: 'claude',
        issueId: null,
        cols: 80,
        rows: 24,
      }),
    ).toEqual({
      ok: false,
      message: `The folder of the worktree is missing: ${saved.worktreePath}`,
    })
    expect(sessionManager.start).not.toHaveBeenCalled()
  })

  it('refuses a saved session request for another agent', async () => {
    expect(
      await invoke(IpcChannel.startSession, {
        id: 's1',
        projectRoot: saved.projectRoot,
        worktreePath: saved.worktreePath,
        savedSessionId: saved.id,
        toolId: 'codex',
        issueId: null,
        cols: 80,
        rows: 24,
      }),
    ).toEqual({ ok: false, message: 'Invalid session request.' })
    expect(sessionManager.start).not.toHaveBeenCalled()
  })
})

/** Starts the saved session in the project's own folder, as its row would. */
const startLocal = (overrides: Partial<StartSessionRequest> = {}) =>
  invoke(IpcChannel.startSession, {
    id: 's1',
    projectRoot: project.root,
    worktreePath: null,
    savedSessionId: local.id,
    toolId: 'claude',
    issueId: null,
    cols: 80,
    rows: 24,
    ...overrides,
  })

describe("the messages of a project's own folder", () => {
  it('make a saved session in the folder, without asking for a worktree', async () => {
    expect(await invoke(IpcChannel.createSavedSession, project.root, null, 'codex')).toEqual({
      ok: true,
      session: local,
    })
    expect(chats.createSavedSession).toHaveBeenCalledWith(project.root, null, {
      toolId: 'codex',
      providerId: OWN_PROVIDER_IDS.codex,
      model: null,
      agentId: 'codex',
    })
    expect(projectFolders.current).toHaveBeenCalledWith(project.root)
    expect(worktrees.currentWorktree).not.toHaveBeenCalled()
  })

  it('make none while the folder is missing, or for a project not in the list, and say why', async () => {
    projectFolders.current.mockResolvedValue({ ...folderThere, missing: true })
    expect(await invoke(IpcChannel.createSavedSession, project.root, null, 'claude')).toEqual({
      ok: false,
      message: `The project folder is missing: ${project.root}`,
    })
    expect(await invoke(IpcChannel.createSavedSession, '/work/other', null, 'claude')).toEqual({
      ok: false,
      message: 'The project is not in the list.',
    })
    expect(chats.createSavedSession).not.toHaveBeenCalled()
  })

  it('start a saved session of the folder there, continuing its conversation', async () => {
    expect(await startLocal()).toMatchObject({ ok: true, session: { savedSessionId: local.id } })
    expect(chats.prepareSession).toHaveBeenCalledWith(local.id)
    expect(sessionManager.start).toHaveBeenCalledWith(
      expect.objectContaining({ projectRoot: project.root, worktreePath: null }),
      null,
      { conversationId: local.conversationId, resume: true },
      claudeLaunch,
    )
    expect(chats.opened).toHaveBeenCalledWith(local.id)
    expect(worktrees.currentWorktree).not.toHaveBeenCalled()
  })

  it('start nothing while the folder is missing, keeping the session, and say why', async () => {
    projectFolders.current.mockResolvedValue({ ...folderThere, missing: true })
    expect(await startLocal()).toEqual({
      ok: false,
      message: `The project folder is missing: ${project.root}`,
    })
    expect(chats.prepareSession).not.toHaveBeenCalled()
    expect(sessionManager.start).not.toHaveBeenCalled()
    expect(chats.delete).not.toHaveBeenCalled()

    // Back at its path, it starts again.
    projectFolders.current.mockResolvedValue(folderThere)
    expect(await startLocal()).toMatchObject({ ok: true })
  })

  it('refuse a request that puts a saved session of the folder in a worktree', async () => {
    expect(await startLocal({ worktreePath: saved.worktreePath })).toEqual({
      ok: false,
      message: 'Invalid session request.',
    })
    expect(sessionManager.start).not.toHaveBeenCalled()
  })

  it('delete a saved session of the folder', async () => {
    expect(await invoke(IpcChannel.deleteSavedSession, local.id)).toEqual({ ok: true })
    expect(chats.delete).toHaveBeenCalledWith(local.id)
  })

  it('give what Hoot found of the folders, and pass on every change of them', async () => {
    expect(await invoke(IpcChannel.listProjectFolders)).toEqual({ [project.root]: folderThere })
    const changed: ProjectFolderInfo = { missing: false, branch: 'dev', displayName: 'dev' }
    projectFolders.emit('changed', project.root, changed)
    expect(webContents.send).toHaveBeenCalledWith(
      IpcChannel.projectFolderChanged,
      project.root,
      changed,
    )
  })

  it('show the folder in the file manager while it is there, and copy its path', async () => {
    electron.listeners.get(IpcChannel.revealProjectFolder)!(trusted, project.root)
    await vi.waitFor(() =>
      expect(electron.shell.showItemInFolder).toHaveBeenCalledWith(project.root),
    )
    electron.listeners.get(IpcChannel.copyProjectFolderPath)!(trusted, project.root)
    expect(electron.clipboard.writeText).toHaveBeenCalledWith(project.root)

    vi.clearAllMocks()
    projectFolders.current.mockResolvedValue({ ...folderThere, missing: true })
    electron.listeners.get(IpcChannel.revealProjectFolder)!(trusted, project.root)
    // Not for a project not in the list.
    electron.listeners.get(IpcChannel.revealProjectFolder)!(trusted, '/work/other')
    electron.listeners.get(IpcChannel.copyProjectFolderPath)!(trusted, '/work/other')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(electron.shell.showItemInFolder).not.toHaveBeenCalled()
    expect(electron.clipboard.writeText).not.toHaveBeenCalled()
  })
})

describe('the messages of worktrees', () => {
  it('forget what Hoot kept of the worktrees cleaned up, and tell the window which', () => {
    const gone = ['/w/project/a', '/w/project/b']
    worktrees.emit('removed', project.root, gone)
    expect(chats.removeForWorktree.mock.calls).toEqual([[gone[0]], [gone[1]]])
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.worktreesRemoved, project.root, gone)
  })

  it('give what the New Worktree dialog offers, also for a new worktree made from another', async () => {
    const at = saved.worktreePath!
    await invoke(IpcChannel.newWorktreeOptions, project.root, undefined)
    await invoke(IpcChannel.newWorktreeOptions, project.root, at)
    expect(worktrees.newWorktreeOptions.mock.calls).toEqual([
      [project.root, undefined],
      [project.root, at],
    ])
    expect(await invoke(IpcChannel.newWorktreeOptions, project.root, '')).toEqual({
      ok: false,
      message: 'Invalid project.',
    })
    expect(await invoke(IpcChannel.newWorktreeOptions, '')).toEqual({
      ok: false,
      message: 'Invalid project.',
    })
    expect(worktrees.newWorktreeOptions).toHaveBeenCalledTimes(2)
  })

  describe('ask the agent of a worktree to merge it', () => {
    const at = saved.worktreePath!
    const plan = {
      worktreeName: 'Fix login bug',
      worktreePath: at,
      repositories: [
        { path: project.root, branch: 'fix-login-bug', into: 'main' },
        { path: `${project.root}/inner`, branch: null, into: 'main' },
      ],
    }
    /** Another saved session in the worktree, opened after `saved`. */
    const later: SavedSessionInfo = { ...saved, id: 'saved-2', lastOpenedAt: 5_000 }
    /** A session of a saved session. */
    const sessionOf = (savedSessionId: string, id: string, status: SessionInfo['status']) => {
      const session: SessionInfo = {
        id,
        projectRoot: project.root,
        worktreePath: at,
        savedSessionId,
        toolId: 'claude',
        providerId: null,
        issueId: null,
        status,
        exit: null,
        program: null,
      }
      ownSessions.set(id, session)
    }

    beforeEach(() => {
      worktrees.planMerge.mockResolvedValue({ ok: true, plan })
      chats.listSavedSessions.mockReturnValue([saved, later, local])
    })

    afterEach(() => {
      worktrees.planMerge.mockReset()
      worktrees.planMerge.mockResolvedValue({
        ok: false,
        message: 'The worktree no longer exists.',
      })
      chats.listSavedSessions.mockReset()
      chats.listSavedSessions.mockReturnValue([saved, local])
      worktreeMerges.underWay.mockReset()
      worktreeMerges.underWay.mockReturnValue(null)
    })

    it("the agent of the worktree's session that runs, opened last, sent the request at once", async () => {
      sessionOf(saved.id, 'session-1', 'running')
      sessionOf(later.id, 'session-2', 'exited')
      expect(await invoke(IpcChannel.mergeWorktree, project.root, at, null)).toEqual({
        ok: true,
        merge: 'sent',
        sessionId: 'session-1',
      })
      expect(worktrees.planMerge).toHaveBeenCalledWith(project.root, at)
      expect(worktreeMerges.start).toHaveBeenCalledWith({
        projectRoot: project.root,
        worktreePath: at,
        savedSessionId: saved.id,
        runningSessionId: 'session-1',
        request: mergeRequest(MERGE_PROMPT, plan),
      })
      // Also with nothing left to merge, as here: Hoot checks nothing
      // first, and deletes or closes nothing.
      expect(worktrees.losses).not.toHaveBeenCalled()
      expect(worktrees.delete).not.toHaveBeenCalled()
      expect(sessionManager.closeIn).not.toHaveBeenCalled()
      expect(issues.update).not.toHaveBeenCalled()
      expect(chats.createSavedSession).not.toHaveBeenCalled()

      // Of two that run, the one opened last.
      sessionOf(later.id, 'session-2', 'running')
      expect(await invoke(IpcChannel.mergeWorktree, project.root, at, 'codex')).toEqual({
        ok: true,
        merge: 'sent',
        sessionId: 'session-2',
      })
      expect(worktreeMerges.start).toHaveBeenLastCalledWith(
        expect.objectContaining({ savedSessionId: later.id, runningSessionId: 'session-2' }),
      )
    })

    it("in the words of the user's own merge prompt", async () => {
      builtins.prompt.mockReturnValueOnce('Rebase, then merge {{branches}}.')
      sessionOf(saved.id, 'session-1', 'running')
      await invoke(IpcChannel.mergeWorktree, project.root, at, null)
      expect(builtins.prompt).toHaveBeenCalledWith('merge')
      expect(worktreeMerges.start).toHaveBeenCalledWith(
        expect.objectContaining({
          request: mergeRequest('Rebase, then merge {{branches}}.', plan),
        }),
      )
    })

    it('else that of the one opened last, which is to start, sent the request once it is ready', async () => {
      sessionOf(saved.id, 'session-1', 'exited')
      expect(await invoke(IpcChannel.mergeWorktree, project.root, at, null)).toEqual({
        ok: true,
        merge: 'start',
        session: later,
      })
      expect(worktreeMerges.start).toHaveBeenCalledWith({
        projectRoot: project.root,
        worktreePath: at,
        savedSessionId: later.id,
        runningSessionId: null,
        request: mergeRequest(MERGE_PROMPT, plan),
      })
      expect(chats.createSavedSession).not.toHaveBeenCalled()
    })

    it('else one of the agent chosen, made in the worktree, which has it as its first message', async () => {
      chats.listSavedSessions.mockReturnValue([local])
      expect(await invoke(IpcChannel.mergeWorktree, project.root, at, 'codex')).toEqual({
        ok: true,
        merge: 'start',
        session: saved,
      })
      expect(chats.createSavedSession).toHaveBeenCalledWith(
        project.root,
        at,
        {
          toolId: 'codex',
          providerId: OWN_PROVIDER_IDS.codex,
          model: null,
          agentId: 'codex',
        },
        { firstMessage: mergeRequest(MERGE_PROMPT, plan) },
      )
      expect(worktreeMerges.start).toHaveBeenCalledWith({
        projectRoot: project.root,
        worktreePath: at,
        savedSessionId: saved.id,
        runningSessionId: null,
        request: null,
      })

      // None chosen, or one that is gone.
      vi.clearAllMocks()
      expect(await invoke(IpcChannel.mergeWorktree, project.root, at, null)).toEqual({
        ok: false,
        message: 'No agent has worked in the worktree.',
      })
      expect(await invoke(IpcChannel.mergeWorktree, project.root, at, 'shell')).toEqual({
        ok: false,
        message: 'The agent no longer exists.',
      })
      expect(chats.createSavedSession).not.toHaveBeenCalled()
      expect(worktreeMerges.start).not.toHaveBeenCalled()
    })

    it('again, for a merge under way, in the session it is in', async () => {
      // Not the one opened last, which a merge would start in.
      sessionOf(later.id, 'session-2', 'running')
      worktreeMerges.underWay.mockReturnValueOnce({
        savedSessionId: saved.id,
        sessionId: 'session-1',
      })
      builtins.prompt.mockReturnValueOnce('Rebase, then merge {{branches}}.')
      expect(await invoke(IpcChannel.mergeWorktree, project.root, at, null)).toEqual({
        ok: true,
        merge: 'sent',
        sessionId: 'session-1',
      })
      expect(worktreeMerges.askAgain).toHaveBeenCalledExactlyOnceWith(
        project.root,
        at,
        mergeRequest('Rebase, then merge {{branches}}.', plan),
      )

      // In one still to start, it is asked as that starts.
      worktreeMerges.underWay.mockReturnValueOnce({ savedSessionId: saved.id, sessionId: null })
      expect(await invoke(IpcChannel.mergeWorktree, project.root, at, null)).toEqual({
        ok: true,
        merge: 'start',
        session: saved,
      })
      expect(worktreeMerges.underWay).toHaveBeenCalledWith(project.root, at)
      expect(worktreeMerges.askAgain).toHaveBeenCalledTimes(1)
      expect(worktreeMerges.start).not.toHaveBeenCalled()
    })

    it('unless the worktree is gone, or the project is not in the list', async () => {
      worktrees.planMerge.mockResolvedValueOnce({
        ok: false,
        message: 'The worktree no longer exists.',
      })
      expect(await invoke(IpcChannel.mergeWorktree, project.root, at, null)).toEqual({
        ok: false,
        message: 'The worktree no longer exists.',
      })
      expect(worktreeMerges.start).not.toHaveBeenCalled()

      vi.clearAllMocks()
      expect(await invoke(IpcChannel.mergeWorktree, '/work/other', at, 'codex')).toEqual({
        ok: false,
        message: 'The project is not in the list.',
      })
      expect(await invoke(IpcChannel.mergeWorktree, project.root, at, '')).toEqual({
        ok: false,
        message: 'Invalid request.',
      })
      expect(worktrees.planMerge).not.toHaveBeenCalled()
      expect(worktreeMerges.start).not.toHaveBeenCalled()
    })
  })

  it('tell whether deleting a worktree loses work, for a project in the list', async () => {
    const at = saved.worktreePath!
    worktrees.losses.mockResolvedValueOnce({ ok: true, losesWork: true })
    expect(await invoke(IpcChannel.worktreeLosses, project.root, at)).toEqual({
      ok: true,
      losesWork: true,
    })
    expect(worktrees.losses).toHaveBeenCalledWith(project.root, at)

    vi.clearAllMocks()
    expect(await invoke(IpcChannel.worktreeLosses, '/work/other', at)).toEqual({
      ok: false,
      message: 'The project is not in the list.',
    })
    expect(await invoke(IpcChannel.worktreeLosses, project.root, '')).toEqual({
      ok: false,
      message: 'Invalid request.',
    })
    expect(worktrees.losses).not.toHaveBeenCalled()
  })

  it('delete a worktree after closing its sessions, and take the issue it was for back to To Do, or make it done once merged', async () => {
    const at = saved.worktreePath!
    expect(await invoke(IpcChannel.deleteWorktree, project.root, at, false)).toEqual({ ok: true })
    expect(worktrees.delete).toHaveBeenCalledWith(project.root, at, {
      discard: false,
      closeSessions: expect.any(Function),
    })
    // Its sessions close as it asks, once nothing stops the deletion.
    expect(sessionManager.closeIn).not.toHaveBeenCalled()
    await worktrees.delete.mock.calls[0][2].closeSessions()
    expect(sessionManager.closeIn).toHaveBeenCalledWith(project.root, at)
    // For no issue, none changes.
    expect(issues.update).not.toHaveBeenCalled()

    // The issue it was for, while it is the project's, is no longer in progress.
    const ours = { ...created, id: 12, projectId: project.id, status: 'in_progress' as const }
    issues.get.mockReturnValueOnce(ours).mockReturnValueOnce(ours)
    worktrees.delete.mockResolvedValueOnce({
      ok: true,
      issueId: 12,
      merged: false,
      warning: 'A branch stayed.',
    })
    expect(await invoke(IpcChannel.deleteWorktree, project.root, at, true)).toEqual({
      ok: true,
      warning: 'A branch stayed.',
    })
    expect(worktrees.delete).toHaveBeenLastCalledWith(project.root, at, {
      discard: true,
      closeSessions: expect.any(Function),
    })
    expect(issues.update).toHaveBeenCalledWith(12, { status: 'todo' })
    // Its work merged, it is done, unless it was completed already.
    issues.update.mockClear()
    for (const status of ['in_progress', 'done', 'canceled'] as const) {
      const issue = { ...ours, status }
      issues.get.mockReturnValueOnce(issue).mockReturnValueOnce(issue)
      worktrees.delete.mockResolvedValueOnce({ ok: true, issueId: 12, merged: true })
      expect(await invoke(IpcChannel.deleteWorktree, project.root, at, false)).toEqual({ ok: true })
    }
    expect(issues.update).toHaveBeenCalledExactlyOnceWith(12, { status: 'done' })
    // Not one of another project's.
    issues.update.mockClear()
    for (const merged of [false, true]) {
      issues.get.mockReturnValueOnce({ ...ours, projectId: 2 })
      worktrees.delete.mockResolvedValueOnce({ ok: true, issueId: 12, merged })
      expect(await invoke(IpcChannel.deleteWorktree, project.root, at, false)).toEqual({ ok: true })
    }
    expect(issues.update).not.toHaveBeenCalled()

    // What stopped it is said, and no issue changes.
    worktrees.delete.mockResolvedValueOnce({ ok: false, reason: 'loses-work' })
    expect(await invoke(IpcChannel.deleteWorktree, project.root, at, false)).toEqual({
      ok: false,
      reason: 'loses-work',
    })
    worktrees.delete.mockResolvedValueOnce({ ok: false, reason: 'failed', message: 'No.' })
    expect(await invoke(IpcChannel.deleteWorktree, project.root, at, false)).toEqual({
      ok: false,
      reason: 'failed',
      message: 'No.',
    })
    expect(issues.update).not.toHaveBeenCalled()

    vi.clearAllMocks()
    expect(await invoke(IpcChannel.deleteWorktree, '/work/other', at, false)).toEqual({
      ok: false,
      reason: 'failed',
      message: 'The project is not in the list.',
    })
    expect(await invoke(IpcChannel.deleteWorktree, project.root, at, 'yes')).toEqual({
      ok: false,
      reason: 'failed',
      message: 'Invalid request.',
    })
    expect(worktrees.delete).not.toHaveBeenCalled()
  })

  it('close the open sessions of a missing worktree before removing it, and forget it once removed', async () => {
    const at = saved.worktreePath
    expect(await invoke(IpcChannel.removeWorktree, project.root, at)).toEqual({ ok: true })
    const closeSessions = worktrees.removeMissing.mock.calls[0]![2]
    expect(sessionManager.closeIn).not.toHaveBeenCalled()
    await closeSessions()
    expect(sessionManager.closeIn).toHaveBeenCalledWith(project.root, at)
    expect(sessionManager.forgetWorktree).toHaveBeenCalledWith(at)
    expect(chats.removeForWorktree).toHaveBeenCalledWith(at)

    vi.clearAllMocks()
    worktrees.removeMissing.mockResolvedValueOnce({ ok: false, message: 'No.' })
    expect(await invoke(IpcChannel.removeWorktree, project.root, at)).toEqual({
      ok: false,
      message: 'No.',
    })
    expect(chats.removeForWorktree).not.toHaveBeenCalled()
  })
})

/** An id of the computer added, as the window knows it. */
const there = (id: number) => remoteId(1, id)

describe('the issues of another computer', () => {
  const theirs: Issue = { ...created, id: there(12), projectId: there(1) }
  const draft = { title: 'New', description: '', status: 'todo', priority: 0 }
  const added = () =>
    remote.computers.ofId.mockImplementation((id) =>
      id >= there(0) && id < remoteId(2, 0) ? mirror : undefined,
    )

  it("show among this computer's, and their changes reach the window", async () => {
    remote.computers.issues.mockReturnValue([theirs])
    expect(await invoke(IpcChannel.listIssues)).toEqual([created, theirs])
    remote.computers.emit('issues-changed', [theirs])
    remote.computers.emit('issues-deleted', [there(13)])
    expect(webContents.send.mock.calls.map(([channel, value]) => [channel, value])).toEqual([
      [IpcChannel.issuesChanged, [theirs]],
      [IpcChannel.issuesDeleted, [there(13)]],
    ])
    // Theirs are not told to the computers connected here.
    expect(remote.broadcast).not.toHaveBeenCalled()
  })

  it("this computer's changes reach the window and the computers connected", () => {
    issues.emit('issues-changed', { changed: [created], deleted: [5] })
    expect(webContents.send.mock.calls).toEqual([
      [IpcChannel.issuesChanged, [created]],
      [IpcChannel.issuesDeleted, [5]],
    ])
    expect(remote.broadcast.mock.calls).toEqual([
      ['issuesChanged', [created]],
      ['issuesDeleted', [5]],
    ])
  })

  it('go there, by their ids in the window', async () => {
    added()
    await invoke(IpcChannel.createIssue, { ...draft, projectId: there(1) })
    await invoke(IpcChannel.updateIssue, there(12), { title: 'T', projectId: there(2) })
    await invoke(IpcChannel.deleteIssue, there(12))
    await invoke(
      IpcChannel.sendIssueToAgent,
      remotePath(computerId, '/Users/me/app'),
      there(12),
      'claude',
    )
    expect(mirror.issues.createIssue).toHaveBeenCalledWith({ ...draft, projectId: there(1) })
    expect(mirror.issues.updateIssue).toHaveBeenCalledWith(there(12), {
      title: 'T',
      projectId: there(2),
    })
    expect(mirror.issues.deleteIssue).toHaveBeenCalledWith(there(12))
    expect(mirror.sendIssueToAgent).not.toHaveBeenCalled()
    // Nothing of this computer's changed.
    expect(issues.create).not.toHaveBeenCalled()
    expect(issues.update).not.toHaveBeenCalled()
    expect(issues.delete).not.toHaveBeenCalled()
  })

  it("send an issue there to an agent of that computer's", async () => {
    remote.computers.ofPath.mockReturnValue(mirror)
    const root = remotePath(computerId, '/Users/me/app')
    expect(await invoke(IpcChannel.sendIssueToAgent, root, there(12), 'claude')).toEqual({
      ok: false,
      reason: 'failed',
      message: 'Not now.',
    })
    expect(mirror.sendIssueToAgent).toHaveBeenCalledWith(root, there(12), 'claude')
    remote.computers.ofPath.mockReturnValue(undefined)
    expect(await invoke(IpcChannel.sendIssueToAgent, root, there(12), 'claude')).toEqual({
      ok: false,
      reason: 'invalid',
      message: 'The computer is no longer added.',
    })
  })

  it("say why an issue cannot go with another computer's, nor one of a computer removed", async () => {
    added()
    const across = { ok: false, message: "An issue goes only with its own computer's projects." }
    const gone = { ok: false, message: 'The computer is no longer added.' }
    expect(await invoke(IpcChannel.updateIssue, there(12), { projectId: 1 })).toEqual(across)
    expect(await invoke(IpcChannel.updateIssue, 3, { projectId: there(1) })).toEqual(across)
    const removed = remoteId(2, 12)
    expect(await invoke(IpcChannel.updateIssue, removed, { title: 'T' })).toEqual(gone)
    expect(await invoke(IpcChannel.deleteIssue, removed)).toEqual(gone)
    expect(await invoke(IpcChannel.createIssue, { ...draft, projectId: remoteId(2, 1) })).toEqual(
      gone,
    )
    for (const call of Object.values(mirror.issues)) expect(call).not.toHaveBeenCalled()
    expect(issues.update).not.toHaveBeenCalled()
  })

  it("do this computer's for the computers connected here, and never another's", async () => {
    added()
    const api = hostApi()
    expect(api.issues()).toEqual([created])
    expect(await api.createIssue({ ...draft, projectId: there(1) })).toEqual({
      ok: true,
      issue: created,
    })
    expect(issues.create).toHaveBeenCalledWith({ ...draft, projectId: there(1) })
    expect(await api.updateIssue(there(12), { title: 'T' })).toEqual({ ok: true, issue: created })
    expect(issues.update).toHaveBeenCalledWith(there(12), { title: 'T' })
    expect(await api.deleteIssue(3)).toEqual({ ok: true })
    expect(issues.delete).toHaveBeenCalledWith(3)
    expect(await api.createIssue({ title: 'x' })).toEqual({ ok: false, message: 'Invalid issue.' })
    expect(await api.deleteIssue('#1')).toEqual({ ok: false, message: 'Invalid issue.' })
    for (const call of Object.values(mirror.issues)) expect(call).not.toHaveBeenCalled()
  })
})

const send = (channel: string, ...args: unknown[]) =>
  electron.listeners.get(channel)?.(trusted, ...args)

describe('the messages of the Harnesses page', () => {
  it('give the agents, look for them when the page opens, and again when asked', async () => {
    expect(await electron.handlers.get(IpcChannel.getAgents)?.(trusted)).toBe(agentsState)
    send(IpcChannel.enterAgentsPage)
    expect(agents.openPage).toHaveBeenCalledOnce()
    send(IpcChannel.detectAgents)
    expect(agents.detect).toHaveBeenCalledOnce()
  })

  it("read the models of the agent named again as its agent's panel opens, and only an agent", () => {
    send(IpcChannel.readAgentModels, 'antigravity')
    for (const id of ['shell', '', 3, null]) send(IpcChannel.readAgentModels, id)
    expect(agents.readModels.mock.calls).toEqual([['antigravity']])
  })

  it('install, update and cancel the agent named, update all, and only an agent', () => {
    send(IpcChannel.installAgent, 'opencode')
    send(IpcChannel.updateAgent, 'claude')
    send(IpcChannel.updateAllAgents)
    send(IpcChannel.cancelAgentOperation, 'codex')
    expect(agents.install.mock.calls).toEqual([['opencode', undefined]])
    expect(agents.update.mock.calls).toEqual([['claude']])
    expect(agents.updateAll).toHaveBeenCalledOnce()
    expect(agents.cancel.mock.calls).toEqual([['codex']])
    for (const id of ['shell', 'npm', '', 3, null]) {
      send(IpcChannel.installAgent, id)
      send(IpcChannel.updateAgent, id)
      send(IpcChannel.cancelAgentOperation, id)
    }
    expect(agents.install).toHaveBeenCalledOnce()
    expect(agents.update).toHaveBeenCalledOnce()
    expect(agents.cancel).toHaveBeenCalledOnce()
  })

  it('install with npm, set what an agent follows, go back, uninstall a copy and try again', () => {
    send(IpcChannel.installAgent, 'codex', 'npm')
    send(IpcChannel.installAgent, 'codex', 'pip')
    send(IpcChannel.setAgentFollow, 'claude', { kind: 'stay', version: '2.1.330' })
    send(IpcChannel.setAgentFollow, 'claude', { kind: 'stable' })
    send(IpcChannel.setAgentFollow, 'claude', { kind: 'stay' })
    send(IpcChannel.setAgentFollow, 'claude', { kind: 'nightly' })
    send(IpcChannel.restoreAgent, 'opencode')
    send(IpcChannel.uninstallAgent, 'claude', '/usr/local/bin/claude')
    send(IpcChannel.uninstallAgent, 'claude', '')
    send(IpcChannel.retryAgentOperation, 'codex')
    send(IpcChannel.retryAgentOperation, 'shell')
    expect(agents.install.mock.calls).toEqual([['codex', 'npm']])
    expect(agents.setFollow.mock.calls).toEqual([
      ['claude', { kind: 'stay', version: '2.1.330' }],
      ['claude', { kind: 'stable' }],
    ])
    expect(agents.restore.mock.calls).toEqual([['opencode']])
    expect(agents.uninstall.mock.calls).toEqual([['claude', '/usr/local/bin/claude']])
    expect(agents.retry.mock.calls).toEqual([['codex']])
  })

  it('come only from the window', () => {
    electron.listeners.get(IpcChannel.installAgent)?.({ sender: {} }, 'claude')
    send(IpcChannel.enterAgentsPage)
    electron.listeners.get(IpcChannel.enterAgentsPage)?.({ sender: {} })
    expect(agents.install).not.toHaveBeenCalled()
    expect(agents.openPage).toHaveBeenCalledOnce()
  })

  it('give and change the launch settings, and pass on their changes', async () => {
    expect(await electron.handlers.get(IpcChannel.getLaunchSettings)?.(trusted)).toBe(
      launchSettingsState,
    )
    send(IpcChannel.setYoloMode, false)
    send(IpcChannel.setYoloMode, 'yes')
    expect(launchSettings.setYoloMode.mock.calls).toEqual([[false]])

    launchSettings.emit('changed', launchSettingsState)
    expect(webContents.send).toHaveBeenCalledWith(
      IpcChannel.launchSettingsChanged,
      launchSettingsState,
    )
  })

  it('pass providers and agents on to the provider service, as far as they are valid', async () => {
    expect(await invoke(IpcChannel.getProviders)).toBe(providersState)
    expect(await invoke(IpcChannel.getModelCatalogs)).toBe(catalogs)
    models.emit('changed', catalogs)
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.modelCatalogsChanged, catalogs)
    const kimi = {
      name: 'Kimi',
      presetId: 'kimi',
      planId: null,
      apiKey: 'sk-kimi',
      keyHeader: 'bearer',
      urls: { anthropic: 'https://api.moonshot.cn/anthropic' },
      models: ['kimi-k3.1-pro'],
      cloud: null,
    }
    expect(await invoke(IpcChannel.addProvider, kimi)).toEqual({ ok: true })
    expect(await invoke(IpcChannel.addProvider, { ...kimi, keyHeader: 'cookie' })).toEqual({
      ok: false,
      message: 'Invalid provider.',
    })
    const vertex = {
      ...kimi,
      name: 'Vertex AI',
      presetId: 'vertex',
      planId: null,
      urls: {},
      cloud: { kind: 'vertex', region: 'global', project: 'my-project' },
    }
    expect(await invoke(IpcChannel.addProvider, vertex)).toEqual({ ok: true })
    for (const cloud of [
      { kind: 'vertex', region: 'global' },
      { kind: 'bedrock', region: ' ' },
      { kind: 'azure', region: 'eastus' },
    ]) {
      expect(await invoke(IpcChannel.addProvider, { ...vertex, cloud })).toEqual({
        ok: false,
        message: 'Invalid provider.',
      })
    }
    expect(providers.addProvider.mock.calls).toEqual([[kimi], [vertex]])
    await invoke(IpcChannel.updateProvider, 'p-kimi', { apiKey: 'sk-new' })
    expect(providers.updateProvider).toHaveBeenCalledWith('p-kimi', { apiKey: 'sk-new' })
    send(IpcChannel.removeProvider, 'p-kimi')
    send(IpcChannel.removeProvider, 7)
    expect(providers.removeProvider.mock.calls).toEqual([['p-kimi']])

    const agent = { harness: 'claude', providerId: 'p-kimi', model: 'kimi-k3.1-pro' }
    const mapped = { ...agent, modelMap: { haiku: 'kimi-k3', subagent: 'kimi-k3' } }
    const tuned = { ...agent, effort: 'max', extraArgs: ['--verbose'] }
    await invoke(IpcChannel.makeAgent, agent)
    await invoke(IpcChannel.makeAgent, mapped)
    await invoke(IpcChannel.makeAgent, tuned)
    await invoke(IpcChannel.makeAgent, { ...agent, harness: 'shell' })
    // A role Claude Code does not have, or a blank model, is no model map.
    await invoke(IpcChannel.makeAgent, { ...agent, modelMap: { gpt: 'kimi-k3' } })
    await invoke(IpcChannel.makeAgent, { ...agent, modelMap: { haiku: '' } })
    await invoke(IpcChannel.makeAgent, { ...agent, effort: '' })
    await invoke(IpcChannel.makeAgent, { ...agent, extraArgs: [''] })
    expect(providers.addAgent.mock.calls).toEqual([[agent], [mapped], [tuned]])
    send(IpcChannel.changeAgent, 'agent-1', { enabled: false, extraArgs: ['--verbose'] })
    send(IpcChannel.changeAgent, 'agent-1', { extraArgs: [3] })
    send(IpcChannel.changeAgent, 'agent-1', { modelMap: { opus: 'kimi-k3.1-pro' } })
    send(IpcChannel.changeAgent, 'agent-1', { modelMap: { opus: 3 } })
    send(IpcChannel.changeAgent, 'agent-1', { harness: 'pi', providerId: 'p-kimi' })
    send(IpcChannel.changeAgent, 'agent-1', { harness: 'shell' })
    expect(providers.updateAgent.mock.calls).toEqual([
      ['agent-1', { enabled: false, extraArgs: ['--verbose'] }],
      ['agent-1', { modelMap: { opus: 'kimi-k3.1-pro' } }],
      ['agent-1', { harness: 'pi', providerId: 'p-kimi' }],
    ])
    send(IpcChannel.orderAgents, ['agent-2', 'agent-1'])
    send(IpcChannel.orderAgents, ['agent-2', 1])
    send(IpcChannel.orderAgents, 'agent-2')
    expect(providers.orderAgents.mock.calls).toEqual([[['agent-2', 'agent-1']]])
    send(IpcChannel.deleteAgent, 'agent-1')
    expect(providers.removeAgent).toHaveBeenCalledWith('agent-1')

    providers.emit('changed', providersState)
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.providersChanged, providersState)
  })

  it('pass on every change of the agents to the window', () => {
    agents.emit('changed', agentsState)
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.agentsChanged, agentsState)
  })

  it('put the text the window copies on the clipboard', () => {
    send(IpcChannel.writeClipboardText, '#1')
    expect(electron.clipboard.writeText).toHaveBeenCalledWith('#1')
  })
})

describe("the messages of a session's terminal", () => {
  it('put what is selected in it on the clipboard, longer than any issue title', () => {
    const selection = 'a line of output\r\n'.repeat(100_000)
    send(IpcChannel.writeClipboardText, selection)
    expect(electron.clipboard.writeText).toHaveBeenCalledWith(selection)
  })

  it('put only text there, at most 10 million characters long', () => {
    send(IpcChannel.writeClipboardText, 42)
    send(IpcChannel.writeClipboardText, 'x'.repeat(10_000_001))
    expect(electron.clipboard.writeText).not.toHaveBeenCalled()
  })

  it('log a write the clipboard refuses', async () => {
    const refused = new Error('The clipboard is in use.')
    electron.clipboard.writeText.mockRejectedValueOnce(refused)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    send(IpcChannel.writeClipboardText, 'a line of output')
    await vi.waitFor(() =>
      expect(logged).toHaveBeenCalledWith('Could not put text on the clipboard:', refused),
    )
    logged.mockRestore()
  })
})

describe('the messages of the About page', () => {
  it('give what it tells of Hoot and of what it runs on', async () => {
    expect(await electron.handlers.get(IpcChannel.getAppInfo)?.(trusted)).toBe(appInfo)
  })

  it('give where Hoot is with updates, and pass on every change', async () => {
    expect(await electron.handlers.get(IpcChannel.getUpdateStatus)?.(trusted)).toBe(updateStatus)
    const changed: UpdateStatus = {
      ...updateStatus,
      state: { kind: 'available', version: '0.1.0-alpha.3' },
      check: { kind: 'checking' },
    }
    updates.emit('changed', changed)
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.updateStatusChanged, changed)
  })

  it('look for a newer version when asked, and restart into it only when asked to', () => {
    send(IpcChannel.checkForUpdates)
    expect(updates.check).toHaveBeenCalledOnce()
    expect(updates.install).not.toHaveBeenCalled()
    send(IpcChannel.installUpdate)
    expect(updates.install).toHaveBeenCalledOnce()
    expect(updates.check).toHaveBeenCalledOnce()
  })

  it('have newer versions download by themselves, or not, and take nothing else for either', () => {
    send(IpcChannel.setAutomaticUpdates, false)
    send(IpcChannel.setAutomaticUpdates, true)
    send(IpcChannel.setAutomaticUpdates, 'false')
    expect(updates.setAutomatic.mock.calls).toEqual([[false], [true]])
  })

  it('answer a request for a look with where updates stand, whether or not it began one', () => {
    send(IpcChannel.checkForUpdates)
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.updateStatusChanged, updateStatus)
  })

  it('come only from the window', () => {
    electron.listeners.get(IpcChannel.checkForUpdates)?.({ sender: {} })
    expect(updates.check).not.toHaveBeenCalled()
    expect(webContents.send).not.toHaveBeenCalled()
  })

  it('pass on why downloading or installing failed', () => {
    updates.emit('failed', 'sha512 checksum mismatch')
    expect(webContents.send).toHaveBeenCalledWith(
      IpcChannel.updateFailed,
      'sha512 checksum mismatch',
    )
  })
})

describe('the messages of the sidebar', () => {
  it('keep which project is shown, by a root, and nothing else', () => {
    send(IpcChannel.setSidebarProject, '/Users/dev/storefront')
    send(IpcChannel.setSidebarProject, '')
    send(IpcChannel.setSidebarProject, 3)
    send(IpcChannel.setSidebarProject, null)
    expect(sidebar.setProject.mock.calls).toEqual([['/Users/dev/storefront']])
  })

  it('keep which sessions have tabs, by the keys of the tabs, and nothing else', () => {
    send(IpcChannel.setSessionTabs, ['s2', 's1'])
    send(IpcChannel.setSessionTabs, [])
    for (const keys of [undefined, null, 's1', [''], [3], ['s1', null]]) {
      send(IpcChannel.setSessionTabs, keys)
    }
    expect(sidebar.setSessionTabs.mock.calls).toEqual([[['s2', 's1']], [[]]])
  })

  it('give a project another name and icon, and tell everyone who shows it', () => {
    send(IpcChannel.editProject, project.root, 'Mine', rocket)
    send(IpcChannel.editProject, project.root, '', null)
    expect(projects.edit.mock.calls).toEqual([
      [project.root, 'Mine', rocket],
      [project.root, '', null],
    ])
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.projectsChanged, [project])
    expect(remote.projectsChanged).toHaveBeenCalledTimes(2)

    for (const wrong of [
      [],
      [project.root],
      [project.root, 'Mine'],
      [project.root, 'Mine', '🚀'],
    ]) {
      send(IpcChannel.editProject, ...wrong)
    }
    expect(projects.edit).toHaveBeenCalledTimes(2)
  })

  it('put the projects in another order, by their ids, and tell everyone who shows them', () => {
    const reordered = [{ id: 2, root: '/work/other', name: 'other' }, project]
    projects.list.mockReturnValueOnce(reordered)
    send(IpcChannel.reorderProjects, [2, 1])
    expect(projects.reorder.mock.calls).toEqual([[[2, 1]]])
    expect(webContents.send.mock.calls).toEqual([[IpcChannel.projectsChanged, reordered]])
    expect(remote.projectsChanged).toHaveBeenCalledOnce()

    for (const ids of [undefined, 1, [0], [1.5], ['1'], [1, null]]) {
      send(IpcChannel.reorderProjects, ids)
    }
    expect(projects.reorder).toHaveBeenCalledOnce()
    expect(remote.projectsChanged).toHaveBeenCalledOnce()
  })
})

describe('the messages of other computers', () => {
  it('pass on what the window asks, refusing what is not an id', async () => {
    expect(await invoke(IpcChannel.getRemoteState)).toEqual(remoteState)
    await invoke(IpcChannel.setRemoteSharing, true)
    await invoke(IpcChannel.setRemoteSharing, 'yes')
    expect(remote.setSharing.mock.calls).toEqual([[true]])
    expect(await invoke(IpcChannel.setRelay, 'relay.example.com')).toBe(true)
    expect(await invoke(IpcChannel.setRelay, 4678)).toBe(false)
    expect(remote.setRelay.mock.calls).toEqual([['relay.example.com']])
    send(IpcChannel.startPairing)
    for (const linkCopied of [false, true, undefined, 'yes']) {
      send(IpcChannel.stopPairing, linkCopied)
    }
    expect(remote.startPairing).toHaveBeenCalledTimes(1)
    expect(remote.stopPairing.mock.calls).toEqual([[false], [true], [false], [false]])
    for (const id of [computerId, 'ABC', 7]) {
      send(IpcChannel.removePairedComputer, id)
      send(IpcChannel.reconnectComputer, id)
      send(IpcChannel.removeComputer, id)
    }
    expect(remote.removePaired.mock.calls).toEqual([[computerId]])
    expect(remote.reconnectComputer.mock.calls).toEqual([[computerId]])
    expect(remote.removeComputer.mock.calls).toEqual([[computerId]])
  })

  it('add a computer with an address and a code of six digits', async () => {
    expect(await invoke(IpcChannel.addComputer, '192.168.1.20', '482913')).toEqual({
      ok: false,
      error: 'unreachable',
    })
    await invoke(IpcChannel.addComputer, '192.168.1.20', '482913', computerId)
    expect(remote.addComputer.mock.calls).toEqual([
      ['192.168.1.20', '482913', undefined],
      ['192.168.1.20', '482913', computerId],
    ])
    expect(await invoke(IpcChannel.addComputer, '192.168.1.20', '4829')).toEqual({
      ok: false,
      error: 'wrong-code',
    })
    expect(await invoke(IpcChannel.addComputer, 42, '482913')).toEqual({
      ok: false,
      error: 'invalid-address',
    })
    // Pairing again a computer that is not one does not add one.
    await expect(async () =>
      invoke(IpcChannel.addComputer, '192.168.1.20', '482913', 'ABC'),
    ).rejects.toThrow('Not the id of a computer.')
    expect(remote.addComputer).toHaveBeenCalledTimes(2)
  })

  it('add a computer by the link it gives', async () => {
    expect(await invoke(IpcChannel.addComputerByLink, 'hoot://pair?h=10.0.0.2')).toEqual({
      ok: false,
      error: 'unreachable',
    })
    await invoke(IpcChannel.addComputerByLink, 'hoot://pair?h=10.0.0.2', computerId)
    expect(remote.addComputerByLink.mock.calls).toEqual([
      ['hoot://pair?h=10.0.0.2', undefined],
      ['hoot://pair?h=10.0.0.2', computerId],
    ])
    for (const link of [42, 'h'.repeat(10_000)]) {
      expect(await invoke(IpcChannel.addComputerByLink, link)).toEqual({
        ok: false,
        error: 'invalid-link',
      })
    }
    await expect(async () =>
      invoke(IpcChannel.addComputerByLink, 'hoot://pair?h=10.0.0.2', 'ABC'),
    ).rejects.toThrow('Not the id of a computer.')
    expect(remote.addComputerByLink).toHaveBeenCalledTimes(2)
  })

  it('tell the window when the state changes, or a computer paired', () => {
    remote.emit('changed')
    remote.emit('paired', 'MacBook Pro')
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.remoteStateChanged, remoteState)
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.computerPaired, 'MacBook Pro')
  })
})

describe("the sessions of other computers' projects", () => {
  /** A session of this computer's project, and one of a saved session of it. */
  const own = { ...otherSession, id: 'own-1', projectRoot: project.root }
  const ofSaved: SessionInfo = {
    ...own,
    id: 'saved-session-1',
    savedSessionId: local.id,
    toolId: 'claude',
  }

  afterEach(() => {
    // As they were made.
    sessionManager.start.mockReset()
    remote.computers.ofPath.mockReset()
    remote.computers.ofSession.mockReset()
    remote.computers.ofSavedSession.mockReset()
    remote.computers.ofRecord.mockReset()
  })

  it('send what the window does with one of them to its computer, but not with one of its own', async () => {
    remote.computers.ofPath.mockImplementation((value) =>
      value === otherSession.projectRoot ? mirror : undefined,
    )
    remote.computers.ofSession.mockReturnValue(mirror)
    const request = {
      id: 'remote-2',
      projectRoot: otherSession.projectRoot,
      worktreePath: null,
      toolId: 'shell',
      issueId: null,
      cols: 80,
      rows: 24,
    }
    expect(await invoke(IpcChannel.startSession, request)).toEqual({
      ok: true,
      session: otherSession,
    })
    expect(mirror.startSession).toHaveBeenCalledWith(request)
    // One the computer removed meanwhile no longer starts.
    expect(
      await invoke(IpcChannel.startSession, {
        ...request,
        projectRoot: remotePath('cd'.repeat(32), '/Users/me/app'),
      }),
    ).toEqual({ ok: false, message: 'The computer is no longer added.' })
    await invoke(IpcChannel.closeSession, otherSession.id)
    send(IpcChannel.writeSession, otherSession.id, 'ls\r')
    send(IpcChannel.resizeSession, otherSession.id, 100, 30)
    send(IpcChannel.setSessionCustomName, otherSession.id, 'Build')
    expect(mirror.closeSession).toHaveBeenCalledWith(otherSession.id)
    expect(mirror.writeSession).toHaveBeenCalledWith(otherSession.id, 'ls\r', false)
    expect(mirror.resizeSession).toHaveBeenCalledWith(otherSession.id, 100, 30)
    expect(mirror.renameSession).toHaveBeenCalledWith(otherSession.id, 'Build')
    // Of a session of this computer's, this computer's wins.
    ownSessions.set(own.id, own)
    await invoke(IpcChannel.closeSession, own.id)
    send(IpcChannel.writeSession, own.id, 'ls\r')
    expect(sessionManager.close).toHaveBeenCalledWith(own.id)
    expect(sessionManager.write).toHaveBeenCalledWith(own.id, 'ls\r', false)
    expect(mirror.closeSession).toHaveBeenCalledTimes(1)
    expect(mirror.writeSession).toHaveBeenCalledTimes(1)
    // And so of a saved session of this computer's.
    remote.computers.ofSavedSession.mockReturnValue(mirror)
    send(IpcChannel.renameSavedSession, saved.id, 'Login')
    send(IpcChannel.renameSavedSession, 'remote-saved-1', 'Login')
    expect(chats.rename).toHaveBeenCalledWith(saved.id, 'Login')
    expect(mirror.renameSavedSession.mock.calls).toEqual([['remote-saved-1', 'Login']])
    // Archived there, as its archive button does there.
    remote.computers.ofRecord.mockReturnValue(mirror)
    expect(await invoke(IpcChannel.archiveSession, 'remote-saved-1')).toEqual({
      ok: true,
      archived: true,
    })
    expect(mirror.archiveSession).toHaveBeenCalledWith('remote-saved-1')
    expect(chats.archive).not.toHaveBeenCalled()
  })

  it("show the window those another computer's window started here, not those it started", async () => {
    sessionManager.start.mockImplementation(async (asked) => {
      const info = { ...own, id: asked.id }
      sessionManager.emit('started', info)
      return info
    })
    const request = {
      projectRoot: project.root,
      worktreePath: null,
      toolId: 'shell',
      issueId: null,
      cols: 80,
      rows: 24,
    }
    await invoke(IpcChannel.startSession, { ...request, id: 'window-1' })
    await hostApi().startSession({ ...request, id: 'other-window-1' })
    expect(
      webContents.send.mock.calls.filter(([channel]) => channel === IpcChannel.sessionsAdded),
    ).toEqual([[IpcChannel.sessionsAdded, [{ ...own, id: 'other-window-1' }]]])
    sessionManager.emit('closed', own)
    sessionManager.emit('renamed', own.id, 'Build')
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.sessionClosed, own.id)
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.sessionRenamed, own.id, 'Build')
  })

  it("let another computer's window do with this computer's sessions", async () => {
    ownSessions.set(own.id, own)
    ownSessions.set(ofSaved.id, ofSaved)
    const api = hostApi()
    expect(api.state().sessions).toEqual([sent(own), sent(ofSaved)])
    expect(api.state().savedSessions).toEqual([saved, local])
    // An older Hoot counts on a list of chats, which were removed.
    expect(api.state().chats).toEqual([])
    const request = {
      id: 'other-window-1',
      projectRoot: project.root,
      worktreePath: null,
      toolId: 'claude',
      issueId: null,
      cols: 80,
      rows: 24,
    }
    for (const refused of [
      { ...request, issueId: 7 },
      { ...request, projectRoot: otherSession.projectRoot },
      // As an older Hoot starts a chat, in the chat's own folder.
      { ...request, projectRoot: '/chats/claude-code', chatId: 'chat-1' },
    ]) {
      expect(await api.startSession(refused)).toMatchObject({ ok: false })
    }
    expect(sessionManager.start).not.toHaveBeenCalled()
    // Nor once more a saved session that runs, which its window here may show.
    sessionManager.runsOf.mockReturnValueOnce(true)
    expect(await api.startSession({ ...request, savedSessionId: local.id })).toEqual({
      ok: false,
      message: 'The session is already open.',
    })
    expect(sessionManager.runsOf).toHaveBeenLastCalledWith(local.id)
    expect(sessionManager.start).not.toHaveBeenCalled()
    // One that does not run starts.
    sessionManager.start.mockImplementationOnce(async (asked) => ({ ...ofSaved, id: asked.id }))
    expect(await api.startSession({ ...request, savedSessionId: local.id })).toEqual({
      ok: true,
      session: sent({ ...ofSaved, id: request.id }),
    })
    expect(chats.opened).toHaveBeenCalledWith(local.id)
    expect(await api.getSessionSnapshot('gone')).toBeNull()
    await api.closeSession('gone')
    api.writeSession('gone', 'ls\r', false)
    api.resizeSession('viewer', 'gone', 100, 30)
    api.renameSession('gone', 'Build')
    expect(sessionManager.getSnapshot).not.toHaveBeenCalled()
    expect(sessionManager.close).not.toHaveBeenCalled()
    expect(sessionManager.write).not.toHaveBeenCalled()
    expect(sessionManager.resize).not.toHaveBeenCalled()
    expect(sessionManager.setCustomName).not.toHaveBeenCalled()
    for (const session of [own, ofSaved]) {
      await api.getSessionSnapshot(session.id)
      api.writeSession(session.id, 'ls\r', false)
      // What its hooks reported meanwhile stays for this computer's window.
      expect(sessionManager.getSnapshot).toHaveBeenCalledWith(session.id, true)
      expect(sessionManager.write).toHaveBeenCalledWith(session.id, 'ls\r', false)
    }
    api.renameSavedSession(saved.id, 'Login')
    api.setSavedSessionTitle(saved.id, '✳ Fix the login')
    expect(chats.rename.mock.calls).toEqual([[saved.id, 'Login']])
    expect(chats.setTitle.mock.calls).toEqual([[saved.id, '✳ Fix the login']])
    expect(await api.deleteSavedSession(saved.id)).toEqual({ ok: true })
    expect(chats.delete).toHaveBeenCalledWith(saved.id)
  })

  it('tell other computers what happens to the sessions of this computer', () => {
    ownSessions.set(own.id, own)
    ownSessions.set(ofSaved.id, ofSaved)
    for (const session of [ofSaved, own]) {
      sessionManager.emit('started', session)
      sessionManager.emit('data', session.id, 'ls\r', 4)
      sessionManager.emit('data', session.id, 'ls\r')
      sessionManager.emit('updated', session)
      sessionManager.emit('renamed', session.id, 'Build')
      sessionManager.emit('closed', session)
    }
    sessionManager.emit('restored', [ofSaved, own])
    sessionManager.emit('restored', [])
    expect(remote.broadcast.mock.calls).toEqual([
      ...[ofSaved, own].flatMap((session) => [
        ['sessionsAdded', [sent(session)]],
        ['sessionData', session.id, 'ls\r', 4],
        ['sessionData', session.id, 'ls\r', null],
        ['sessionUpdated', sent(session)],
        ['sessionRenamed', session.id, 'Build'],
        ['sessionClosed', session.id],
      ]),
      ['sessionsAdded', [sent(ofSaved), sent(own)]],
    ])
  })
})

describe("the size of a session's terminal, which windows of several computers may show", () => {
  const own = { ...otherSession, id: 'own-1', projectRoot: project.root }

  afterEach(() => {
    remote.computers.ofSession.mockReset()
  })

  it("is the window's alone while it is the only one showing the session", () => {
    ownSessions.set(own.id, own)
    send(IpcChannel.resizeSession, own.id, 120, 40)
    expect(sessionManager.resize.mock.calls).toEqual([[own.id, 120, 40]])
    expect(toldWindow()).toEqual([[IpcChannel.sessionResized, own.id, 120, 40]])
    expect(remote.broadcast).toHaveBeenCalledWith('sessionResized', own.id, 120, 40)
    // Of one this computer does not have.
    send(IpcChannel.resizeSession, 'gone', 100, 30)
    send(IpcChannel.resizeSession, own.id, 0, 30)
    expect(sessionManager.resize).toHaveBeenCalledTimes(1)
  })

  it('is the smallest that the windows showing the session have room for, until they no longer show it', () => {
    ownSessions.set(own.id, own)
    const api = hostApi()
    send(IpcChannel.resizeSession, own.id, 120, 40)
    api.resizeSession('macbook:1', own.id, 90, 50)
    expect(sessionManager.resize).toHaveBeenLastCalledWith(own.id, 90, 40)
    // The window with more room is told the size the terminal takes.
    send(IpcChannel.resizeSession, own.id, 200, 60)
    expect(sessionManager.resize).toHaveBeenLastCalledWith(own.id, 90, 50)
    expect(toldWindow().at(-1)).toEqual([IpcChannel.sessionResized, own.id, 90, 50])
    expect(remote.broadcast).toHaveBeenLastCalledWith('sessionResized', own.id, 90, 50)
    // The other computer's window no longer shows it.
    api.leaveSession('macbook:1', own.id)
    expect(sessionManager.resize).toHaveBeenLastCalledWith(own.id, 200, 60)
    expect(toldWindow().at(-1)).toEqual([IpcChannel.sessionResized, own.id, 200, 60])
    // Nor one whose connection closed.
    api.resizeSession('macbook:2', own.id, 80, 24)
    api.viewerLeft('macbook:2')
    expect(sessionManager.resize).toHaveBeenLastCalledWith(own.id, 200, 60)
    // Once no window shows it, it keeps its size.
    api.resizeSession('macbook:3', own.id, 100, 30)
    send(IpcChannel.leaveSessionView, own.id)
    api.leaveSession('macbook:3', own.id)
    expect(sessionManager.resize).toHaveBeenLastCalledWith(own.id, 100, 30)
    expect(toldWindow().at(-1)).toEqual([IpcChannel.sessionResized, own.id, 100, 30])
  })

  it('counts no window that loaded again, nor any of a session that closed', async () => {
    ownSessions.set(own.id, own)
    send(IpcChannel.resizeSession, own.id, 80, 24)
    hostApi().resizeSession('macbook:1', own.id, 120, 40)
    expect(sessionManager.resize).toHaveBeenLastCalledWith(own.id, 80, 24)
    // The window shows no session yet, of this computer's or of the others'.
    await invoke(IpcChannel.getStartupState)
    expect(sessionManager.resize).toHaveBeenLastCalledWith(own.id, 120, 40)
    expect(remote.computers.leaveSessions).toHaveBeenCalledTimes(1)
    send(IpcChannel.resizeSession, own.id, 80, 24)
    sessionManager.emit('closed', own)
    // As if new: the window's size no longer counts.
    hostApi().resizeSession('macbook:1', own.id, 120, 40)
    expect(sessionManager.resize).toHaveBeenLastCalledWith(own.id, 120, 40)
  })

  it("is another computer's to give to its own sessions", () => {
    remote.computers.ofSession.mockReturnValue(mirror)
    send(IpcChannel.resizeSession, otherSession.id, 100, 30)
    send(IpcChannel.leaveSessionView, otherSession.id)
    expect(mirror.resizeSession).toHaveBeenCalledWith(otherSession.id, 100, 30)
    expect(mirror.leaveSession).toHaveBeenCalledWith(otherSession.id)
    remote.computers.emit('session-resized', otherSession.id, 90, 30)
    expect(toldWindow()).toEqual([[IpcChannel.sessionResized, otherSession.id, 90, 30]])
    expect(sessionManager.resize).not.toHaveBeenCalled()
  })
})

describe("the worktrees of other computers' projects", () => {
  const root = otherSession.projectRoot
  const worktreePath = remotePath(computerId, '/Users/me/.hoot/worktrees/app/fix')
  const notAdded = 'The computer is no longer added.'

  afterEach(() => {
    remote.computers.ofPath.mockReset()
    remote.computers.hasProject.mockReset()
    remote.computers.worktrees.mockReset()
  })

  it('are made, merged and deleted on the computer the project is on', async () => {
    remote.computers.ofPath.mockImplementation((value) => (value === root ? mirror : undefined))
    await invoke(IpcChannel.newWorktreeOptions, root, worktreePath)
    expect(mirror.newWorktreeOptions).toHaveBeenCalledWith(root, worktreePath)
    const participants = [{ relativePath: '', base: 'main' }]
    await invoke(IpcChannel.worktreeSubmodules, root, participants)
    expect(mirror.worktreeSubmodules).toHaveBeenCalledWith(root, participants)
    const request = { projectRoot: root, name: 'Fix', agentId: 'agent-2', base: 'main', nested: [] }
    expect(await invoke(IpcChannel.createWorktree, request)).toEqual({
      ok: false,
      reason: 'failed',
      message: 'Not now.',
    })
    expect(mirror.createWorktree).toHaveBeenCalledWith(request)
    expect(await invoke(IpcChannel.removeWorktree, root, worktreePath)).toEqual({ ok: true })
    expect(mirror.removeWorktree).toHaveBeenCalledWith(root, worktreePath)
    await invoke(IpcChannel.mergeWorktree, root, worktreePath, 'agent-2')
    // By that computer's agents, which this one does not know, and followed up there.
    expect(mirror.mergeWorktree).toHaveBeenCalledWith(root, worktreePath, 'agent-2')
    expect(worktreeMerges.start).not.toHaveBeenCalled()
    expect(await invoke(IpcChannel.worktreeLosses, root, worktreePath)).toEqual({
      ok: true,
      losesWork: true,
    })
    expect(mirror.worktreeLosses).toHaveBeenCalledWith(root, worktreePath)
    expect(await invoke(IpcChannel.deleteWorktree, root, worktreePath, false)).toEqual({
      ok: false,
      reason: 'loses-work',
    })
    expect(mirror.deleteWorktree).toHaveBeenCalledWith(root, worktreePath, false)
    expect(worktrees.losses).not.toHaveBeenCalled()
    expect(worktrees.delete).not.toHaveBeenCalled()
    expect(worktrees.newWorktreeOptions).not.toHaveBeenCalled()
    expect(worktrees.createNamed).not.toHaveBeenCalled()
    expect(worktrees.removeMissing).not.toHaveBeenCalled()
    expect(chats.createSavedSession).not.toHaveBeenCalled()

    // Those of a computer no longer added.
    const gone = remotePath('cd'.repeat(32), '/Users/me/app')
    expect(await invoke(IpcChannel.newWorktreeOptions, gone)).toEqual({
      ok: false,
      message: notAdded,
    })
    expect(await invoke(IpcChannel.worktreeSubmodules, gone, participants)).toEqual([])
    expect(await invoke(IpcChannel.createWorktree, { ...request, projectRoot: gone })).toEqual({
      ok: false,
      reason: 'invalid',
      message: notAdded,
    })
    const refused = { ok: false, message: notAdded }
    expect(await invoke(IpcChannel.removeWorktree, gone, worktreePath)).toEqual(refused)
    expect(await invoke(IpcChannel.mergeWorktree, gone, worktreePath, 'agent-2')).toEqual(refused)
    expect(await invoke(IpcChannel.worktreeLosses, gone, worktreePath)).toEqual(refused)
    expect(await invoke(IpcChannel.deleteWorktree, gone, worktreePath, true)).toEqual({
      ...refused,
      reason: 'failed',
    })
  })

  it('give their paths there, and show nothing here', async () => {
    remote.computers.hasProject.mockImplementation((value) => value === root)
    remote.computers.worktrees.mockReturnValue({
      [root]: [{ ...worktreeAt, path: worktreePath }],
    })
    send(IpcChannel.copyWorktreePath, root, worktreePath)
    expect(electron.clipboard.writeText).toHaveBeenLastCalledWith(
      '/Users/me/.hoot/worktrees/app/fix',
    )
    send(IpcChannel.copyProjectFolderPath, root)
    expect(electron.clipboard.writeText).toHaveBeenLastCalledWith('/Users/me/app')
    // Not of a worktree or project that computer did not list.
    electron.clipboard.writeText.mockClear()
    send(IpcChannel.copyWorktreePath, root, remotePath(computerId, '/etc'))
    send(IpcChannel.copyProjectFolderPath, remotePath(computerId, '/etc'))
    send(IpcChannel.revealWorktree, root, worktreePath)
    await Promise.resolve()
    expect(electron.clipboard.writeText).not.toHaveBeenCalled()
    expect(worktrees.isWorktreeOf).not.toHaveBeenCalled()
    expect(electron.shell.showItemInFolder).not.toHaveBeenCalled()
  })

  it("let another computer's window make, merge and delete this computer's projects' worktrees", async () => {
    const api = hostApi()
    await api.newWorktreeOptions(project.root, null)
    expect(worktrees.newWorktreeOptions).toHaveBeenLastCalledWith(project.root, undefined)
    await api.newWorktreeOptions(project.root, saved.worktreePath)
    expect(worktrees.newWorktreeOptions).toHaveBeenLastCalledWith(project.root, saved.worktreePath)
    const participants = [{ relativePath: '', base: 'main' }]
    await api.worktreeSubmodules(project.root, participants)
    expect(worktrees.submodules).toHaveBeenCalledWith(project.root, participants)

    // As this computer's window makes one: with a saved session of the agent picked.
    worktrees.createNamed.mockResolvedValueOnce({
      ok: true,
      path: saved.worktreePath,
      branch: 'fix-login-bug',
      name: 'Fix login bug',
      warning: null,
    })
    const request = {
      projectRoot: project.root,
      name: 'Fix login bug',
      agentId: 'claude',
      base: 'main',
      nested: [],
    }
    expect(await api.createWorktree(request)).toEqual({
      ok: true,
      path: saved.worktreePath,
      branch: 'fix-login-bug',
      name: 'Fix login bug',
      session: saved,
      warning: null,
    })
    expect(chats.createSavedSession).toHaveBeenCalledWith(
      project.root,
      saved.worktreePath,
      claudeChatAgent,
    )
    expect(await api.worktreeLosses(project.root, saved.worktreePath)).toEqual({
      ok: true,
      losesWork: false,
    })
    expect(await api.deleteWorktree(project.root, saved.worktreePath, true)).toEqual({ ok: true })
    expect(worktrees.delete).toHaveBeenCalledWith(project.root, saved.worktreePath, {
      discard: true,
      closeSessions: expect.any(Function),
    })
    // Merge asks the agent of its saved session there, which that window starts.
    const plan = {
      worktreeName: 'Fix login bug',
      worktreePath: saved.worktreePath!,
      repositories: [{ path: project.root, branch: 'fix-login-bug', into: 'main' }],
    }
    worktrees.planMerge.mockResolvedValueOnce({ ok: true, plan })
    expect(await api.mergeWorktree(project.root, saved.worktreePath, 'codex')).toEqual({
      ok: true,
      merge: 'start',
      session: saved,
    })
    expect(worktreeMerges.start).toHaveBeenCalledWith(
      expect.objectContaining({
        savedSessionId: saved.id,
        request: mergeRequest(MERGE_PROMPT, plan),
      }),
    )
    expect(worktrees.delete).toHaveBeenCalledTimes(1)
    expect(await api.removeWorktree(project.root, saved.worktreePath)).toEqual({ ok: true })
    expect(worktrees.removeMissing).toHaveBeenCalledWith(
      project.root,
      saved.worktreePath,
      expect.any(Function),
    )

    // Only of this computer's projects, and as asked.
    vi.clearAllMocks()
    expect(await api.removeWorktree('/etc', '/etc/x')).toEqual({
      ok: false,
      message: 'Invalid request.',
    })
    expect(await api.createWorktree({ ...request, projectRoot: '/etc' })).toMatchObject({
      ok: false,
      message: 'The project is not in the list.',
    })
    expect(await api.createWorktree({ projectRoot: 5 })).toMatchObject({
      ok: false,
      message: 'Invalid request.',
    })
    expect(await api.mergeWorktree('/etc', saved.worktreePath, null)).toMatchObject({
      ok: false,
      message: 'The project is not in the list.',
    })
    expect(await api.worktreeLosses('/etc', saved.worktreePath)).toEqual({
      ok: false,
      message: 'The project is not in the list.',
    })
    expect(await api.deleteWorktree(project.root, saved.worktreePath, 'yes')).toEqual({
      ok: false,
      reason: 'failed',
      message: 'Invalid request.',
    })
    expect(await api.newWorktreeOptions(project.root, 5)).toEqual({
      ok: false,
      message: 'Invalid project.',
    })
    expect(worktrees.removeMissing).not.toHaveBeenCalled()
    expect(worktrees.createNamed).not.toHaveBeenCalled()
    expect(worktrees.newWorktreeOptions).not.toHaveBeenCalled()

    // As the other computer's window gets the focus, as this one's does.
    api.windowFocused()
    expect(worktrees.refreshAll).toHaveBeenCalledTimes(1)
    expect(projectFolders.refreshAll).toHaveBeenCalledTimes(1)
  })
})

describe("the files of the folders of other computers' projects", () => {
  const root = otherSession.projectRoot
  const refused = { kind: 'error', message: 'This folder is no longer in Hoot.' }

  afterEach(() => {
    remote.computers.ofPath.mockReset()
    folderAccess.folder.mockReset()
  })

  it('go to the computer the folder is on, and fail once it is no longer added', async () => {
    remote.computers.ofPath.mockImplementation((value) => (value === root ? mirror : undefined))
    const version = { mtimeMs: 1, size: 1 }
    expect(await invoke(IpcChannel.listFolder, root, null, 'src/')).toEqual({
      kind: 'listed',
      entries: [],
    })
    await invoke(IpcChannel.readFile, root, null, 'a.ts')
    await invoke(IpcChannel.writeFile, root, null, 'a.ts', 'x', version, false)
    await invoke(IpcChannel.createEntry, root, null, 'b.ts')
    await invoke(IpcChannel.renameEntry, root, null, 'b.ts', 'c.ts')
    const moves = [{ from: 'c.ts', to: 'src/c.ts' }]
    const earlier = [{ document: 'a.md', addresses: [{ from: 'c.ts', to: 'src/c.ts' }] }]
    await invoke(IpcChannel.moveEntries, root, null, moves, earlier)
    await invoke(IpcChannel.trashEntries, root, null, ['c.ts'])
    const picture = new Uint8Array([1])
    await invoke(IpcChannel.addFile, root, null, 'a.md', 'a.png', picture, '/Users/here/a.png')
    expect(mirror.listFolder).toHaveBeenCalledWith(root, null, 'src/')
    expect(mirror.readFile).toHaveBeenCalledWith(root, null, 'a.ts')
    expect(mirror.writeFile).toHaveBeenCalledWith(root, null, 'a.ts', 'x', version, false)
    expect(mirror.createEntry).toHaveBeenCalledWith(root, null, 'b.ts')
    expect(mirror.renameEntry).toHaveBeenCalledWith(root, null, 'b.ts', 'c.ts')
    expect(mirror.moveEntries).toHaveBeenCalledWith(root, null, moves, earlier)
    expect(mirror.trashEntries).toHaveBeenCalledWith(root, null, ['c.ts'])
    expect(await invoke(IpcChannel.listFiles, root, null)).toEqual({ files: ['b.ts'], changed: [] })
    const found = { path: 'b.ts', folder: '' }
    expect(await invoke(IpcChannel.findFile, root, null, 'b.ts:3')).toEqual(found)
    expect(mirror.listFiles).toHaveBeenCalledWith(root, null)
    expect(mirror.findFile).toHaveBeenCalledWith(root, null, 'b.ts:3')
    // Where the picture is here says nothing there.
    expect(mirror.addFile).toHaveBeenCalledWith(root, null, 'a.md', 'a.png', picture)
    expect(folderAccess.folder).not.toHaveBeenCalled()
    expect(electron.shell.trashItem).not.toHaveBeenCalled()
    // Copy Path gives the path there; Reveal has nothing to show here.
    send(IpcChannel.copyFilePath, root, null, 'a.ts')
    await vi.waitFor(() =>
      expect(electron.clipboard.writeText).toHaveBeenCalledWith('/Users/me/app/a.ts'),
    )
    send(IpcChannel.revealFile, root, null, 'a.ts')
    await Promise.resolve()
    expect(mirror.entryLocation).toHaveBeenCalledTimes(1)
    expect(electron.shell.showItemInFolder).not.toHaveBeenCalled()
    // One of a computer no longer added.
    const gone = remotePath('cd'.repeat(32), '/Users/me/app')
    expect(await invoke(IpcChannel.listFolder, gone, null, '')).toEqual(refused)
    expect(await invoke(IpcChannel.addFile, gone, null, 'a.md', 'a.png', picture, '')).toEqual(
      refused,
    )
  })

  it("follow a folder's files on its computer, and this computer's here", async () => {
    remote.computers.ofPath.mockImplementation((value) => (value === root ? mirror : undefined))
    send(IpcChannel.watchFiles, root, null, ['src/', 'a.ts'])
    expect(mirror.watchFiles).toHaveBeenLastCalledWith(root, null, ['src/', 'a.ts'])
    expect(fileWatcher.watch).toHaveBeenLastCalledWith(null, [])
    remote.computers.emit('files-changed', root, 'a.ts')
    expect(webContents.send).toHaveBeenCalledWith(IpcChannel.filesChanged, root, 'a.ts')
    // Another folder here: that computer follows nothing any more.
    send(IpcChannel.watchFiles, project.root, null, ['a.ts'])
    expect(mirror.watchFiles).toHaveBeenLastCalledWith(null, null, [])
    await vi.waitFor(() =>
      expect(fileWatcher.watch).toHaveBeenLastCalledWith(project.root, ['a.ts']),
    )
  })

  it("let another computer's window use the files of this computer's projects' folders", async () => {
    const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-ipc-')))
    try {
      fs.writeFileSync(path.join(folder, 'a.md'), '# A\n')
      fs.writeFileSync(path.join(folder, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
      folderAccess.folder.mockImplementation(async (asked, worktreePath) =>
        asked === project.root && worktreePath === null ? folder : null,
      )
      const api = hostApi()
      expect(await api.listFolder(project.root, null, '')).toMatchObject({
        kind: 'listed',
        entries: expect.arrayContaining([{ name: 'a.md', directory: false }]),
      })
      // A picture's bytes in base64.
      expect(await api.readFile(project.root, null, 'logo.png')).toMatchObject({
        kind: 'image',
        base64: 'iVBORw==',
      })
      expect(await api.readFile(project.root, null, 'a.md')).toMatchObject({
        kind: 'text',
        content: '# A\n',
      })
      const added = Buffer.from([1, 2, 3]).toString('base64')
      expect(await api.addFile(project.root, null, 'a.md', 'b.png', added)).toEqual({
        kind: 'added',
        file: 'b.png',
      })
      expect(fs.readFileSync(path.join(folder, 'b.png'))).toEqual(Buffer.from([1, 2, 3]))
      expect(await api.entryLocation(project.root, null, 'a.md')).toBe(path.join(folder, 'a.md'))
      expect(await api.trashEntries(project.root, null, ['b.png'])).toEqual({
        kind: 'trashed',
        failed: [],
      })
      expect(electron.shell.trashItem).toHaveBeenCalledWith(path.join(folder, 'b.png'))
      // Not in any other folder, of this computer's or of a third's.
      expect(await api.listFolder('/elsewhere', null, '')).toEqual(refused)
      expect(await api.readFile(root, null, 'a.md')).toEqual(refused)
      expect(await api.entryLocation('/elsewhere', null, 'a.md')).toBeNull()
      expect(await api.addFile(project.root, null, 'a.md', 'c.png', 7)).toEqual({
        kind: 'error',
        message: 'Not a file of the panel.',
      })
    } finally {
      await removeTestFolder(folder)
    }
  })

  it("follow the files another computer's window asks for, and tell that window alone", async () => {
    const api = hostApi()
    api.watchFiles('macbook:1', project.root, null, ['a.ts'])
    api.watchFiles('mini:2', '/elsewhere', null, ['a.ts'])
    await vi.waitFor(() => {
      expect(madeWatchers[0]?.watch).toHaveBeenLastCalledWith(project.root, ['a.ts'])
      expect(madeWatchers[1]?.watch).toHaveBeenLastCalledWith(null, [])
    })
    madeWatchers[0]!.emit('changed', project.root, 'a.ts')
    expect(remote.tell.mock.calls).toEqual([['macbook:1', 'filesChanged', project.root, 'a.ts']])
    // This window's follows on.
    expect(fileWatcher.watch).not.toHaveBeenCalled()
    api.watchFiles('macbook:1', null, null, [])
    expect(madeWatchers[0]!.dispose).toHaveBeenCalled()
    api.viewerLeft('mini:2')
    expect(madeWatchers[1]!.dispose).toHaveBeenCalled()
    // Asked for again, a new one.
    api.watchFiles('macbook:1', project.root, null, [])
    expect(madeWatchers).toHaveLength(3)
  })
})

describe('the archived sessions of other computers', () => {
  const root = remotePath(computerId, '/Users/me/app')
  const theirs: SavedSessionInfo = {
    ...local,
    id: 'remote-saved-1',
    projectRoot: root,
    folder: root,
  }
  const archivedThere: ArchivedSessionInfo = {
    ...theirs,
    id: 'remote-saved-2',
    archivedAt: 3_000,
  }
  const archivedHere: ArchivedSessionInfo = { ...saved, id: 'saved-2', archivedAt: 4_000 }

  afterEach(() => {
    remote.computers.archived.mockReset()
    remote.computers.archived.mockReturnValue([])
    remote.computers.ofRecord.mockReset()
    chats.listArchived.mockReset()
    chats.listArchived.mockReturnValue([])
  })

  it('are archived, unarchived and deleted there, and show in the Archive page with this computer’s', async () => {
    remote.computers.ofRecord.mockImplementation((id) =>
      id === theirs.id || id === archivedThere.id ? mirror : undefined,
    )
    expect(await invoke(IpcChannel.archiveSession, theirs.id)).toEqual({ ok: true, archived: true })
    expect(mirror.archiveSession).toHaveBeenCalledWith(theirs.id)
    expect(sessionManager.closeOf).not.toHaveBeenCalled()
    expect(await invoke(IpcChannel.unarchiveSession, archivedThere.id)).toEqual({ ok: true })
    expect(mirror.unarchiveSession).toHaveBeenCalledWith(archivedThere.id)
    expect(chats.unarchive).not.toHaveBeenCalled()
    expect(await invoke(IpcChannel.deleteSavedSession, archivedThere.id)).toEqual({ ok: true })
    expect(mirror.deleteSavedSession).toHaveBeenCalledWith(archivedThere.id)
    remote.computers.archived.mockReturnValue([archivedThere])
    chats.listArchived.mockReturnValue([archivedHere])
    expect(await invoke(IpcChannel.listArchivedSessions)).toEqual([archivedHere, archivedThere])
    remote.computers.emit('archived-changed')
    expect(webContents.send).toHaveBeenLastCalledWith(IpcChannel.archivedSessionsChanged, [
      archivedHere,
      archivedThere,
    ])
  })

  it("let another computer's window do so with this computer's", async () => {
    const api = hostApi()
    chats.listArchived.mockReturnValue([archivedHere])
    expect(api.state().archived).toEqual([archivedHere])
    expect(await api.archiveSession(saved.id)).toEqual({ ok: true, archived: true })
    expect(sessionManager.closeOf).toHaveBeenCalledWith(saved.id)
    expect(chats.archive).toHaveBeenCalledWith(saved.id)
    expect(await api.unarchiveSession(saved.id)).toEqual({ ok: true })
    expect(chats.unarchive).toHaveBeenCalledWith(saved.id)
    expect(await api.archiveSession({})).toEqual({ ok: false, message: 'Invalid request.' })
    // Told as they change.
    chats.emit('archived-changed', [archivedHere])
    expect(remote.broadcast).toHaveBeenCalledWith('archivedChanged', [archivedHere])
  })
})

describe('the pictures and videos of issues', () => {
  let folder: string

  beforeEach(() => {
    folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-ipc-media-')))
  })

  afterEach(async () => {
    remote.computers.ofId.mockReset()
    await removeTestFolder(folder)
  })

  it("are shown from a file's path on this computer, and kept from the bytes pasted", async () => {
    expect(
      await invoke(IpcChannel.addIssueMedia, null, 'image/png', null, '/Users/me/a.png'),
    ).toEqual({ kind: 'added', reference: '/Users/me/a.png' })
    expect(issueMedia.inPlace).toHaveBeenLastCalledWith('/Users/me/a.png')
    expect(issueMedia.add).not.toHaveBeenCalled()
    const bytes = new Uint8Array([1, 2])
    expect(await invoke(IpcChannel.addIssueMedia, 3, 'image/png', bytes, '')).toEqual({
      kind: 'added',
      reference: `hoot-media:${OUR_PICTURE}`,
    })
    expect(issueMedia.add).toHaveBeenLastCalledWith('image/png', bytes)
    const invalid = { kind: 'error', message: 'Invalid file.' }
    expect(await invoke(IpcChannel.addIssueMedia, null, 'image/png', null, '')).toEqual(invalid)
    expect(await invoke(IpcChannel.addIssueMedia, 'x', 'image/png', bytes, '')).toEqual(invalid)
    expect(await invoke(IpcChannel.addIssueMedia, null, 7, bytes, '')).toEqual(invalid)
    expect(issueMedia.add).toHaveBeenCalledTimes(1)
    expect(issueMedia.inPlace).toHaveBeenCalledTimes(1)
  })

  it('that no description needs go, once the window has said which it keeps besides', () => {
    const tidy = electron.listeners.get(IpcChannel.tidyIssueMedia)!
    const kept = 'fedcba9876543210fedcba98.png'
    issues.descriptionsWith.mockReturnValueOnce([`![a](hoot-media:${OUR_PICTURE})`])
    tidy(trusted, 'not a list')
    expect(issueMedia.removeUnreferenced).not.toHaveBeenCalled()
    tidy(trusted, [kept])
    expect(issues.descriptionsWith).toHaveBeenCalledWith('hoot-media:')
    expect(issueMedia.removeUnreferenced).toHaveBeenCalledWith(
      new Set([OUR_PICTURE, kept]),
      expect.any(Number),
    )
    // Once a run: a window read again does not tidy them again.
    tidy(trusted, [])
    expect(issueMedia.removeUnreferenced).toHaveBeenCalledTimes(1)
  })

  it('are kept on the computer of the issue or the project, from the bytes of the file', async () => {
    remote.computers.ofId.mockReturnValue(mirror)
    const source = path.join(folder, 'clip.mov')
    fs.writeFileSync(source, 'moving')
    expect(
      await invoke(IpcChannel.addIssueMedia, remoteId(1, 5), 'video/quicktime', null, source),
    ).toEqual({ kind: 'added', reference: `hoot-media:${THEIR_PICTURE}` })
    expect(mirror.addIssueMedia).toHaveBeenLastCalledWith(
      'video/quicktime',
      new Uint8Array(Buffer.from('moving')),
    )
    // Up to what a computer takes in one message.
    const large = path.join(folder, 'large.mov')
    fs.writeFileSync(large, '')
    fs.truncateSync(large, 33 * 1024 * 1024)
    expect(
      await invoke(IpcChannel.addIssueMedia, remoteId(1, 5), 'video/quicktime', null, large),
    ).toEqual({
      kind: 'error',
      message: 'Files larger than 32 MB cannot be added on another computer.',
    })
    expect(mirror.addIssueMedia).toHaveBeenCalledTimes(1)
    remote.computers.ofId.mockReturnValue(undefined)
    expect(
      await invoke(IpcChannel.addIssueMedia, remoteId(1, 5), 'video/quicktime', null, source),
    ).toEqual({ kind: 'error', message: 'The computer is no longer added.' })
    expect(issueMedia.add).not.toHaveBeenCalled()
  })

  it('go with a new issue to the computer of its project, which keeps them under its own names', async () => {
    remote.computers.ofId.mockReturnValue(mirror)
    // One kept here, one kept there already, and one shown by its path here.
    const elsewhere = '76543210fedcba9876543210.png'
    const dropped = '/Users/me/Desktop/clip 1.mov'
    const empty = new Uint8Array()
    issueMedia.read
      .mockResolvedValueOnce({ bytes: empty, size: 2 })
      .mockResolvedValueOnce({ bytes: new Uint8Array([7, 8]), size: 2 })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ bytes: empty, size: 1 })
      .mockResolvedValueOnce({ bytes: new Uint8Array([9]), size: 1 })
    mirror.addIssueMedia
      .mockResolvedValueOnce({ kind: 'added', reference: `hoot-media:${THEIR_PICTURE}` })
      .mockResolvedValueOnce({
        kind: 'added',
        reference: 'hoot-media:aaaaaaaaaaaaaaaaaaaaaaaa.mov',
      })
    const draft = {
      title: 'Shot',
      description: [
        `![a](hoot-media:${OUR_PICTURE}) ![b](hoot-media:${elsewhere})`,
        `<video src="${dropped}" controls></video>`,
      ].join('\n\n'),
      status: 'todo',
      priority: 0,
      projectId: remoteId(1, 2),
    }
    await invoke(IpcChannel.createIssue, draft)
    expect(issueMedia.read).toHaveBeenCalledWith(OUR_PICTURE, 0, 2)
    expect(issueMedia.read).toHaveBeenCalledWith(dropped, 0, 1)
    expect(mirror.addIssueMedia).toHaveBeenCalledWith('image/png', new Uint8Array([7, 8]))
    expect(mirror.addIssueMedia).toHaveBeenCalledWith('video/quicktime', new Uint8Array([9]))
    expect(mirror.issues.createIssue).toHaveBeenLastCalledWith({
      ...draft,
      description: [
        `![a](hoot-media:${THEIR_PICTURE}) ![b](hoot-media:${elsewhere})`,
        '<video src="hoot-media:aaaaaaaaaaaaaaaaaaaaaaaa.mov" controls></video>',
      ].join('\n\n'),
    })
    // Nothing is created when one cannot go.
    issueMedia.read.mockResolvedValueOnce({ bytes: empty, size: 40 * 1024 * 1024 })
    expect(await invoke(IpcChannel.createIssue, draft)).toEqual({
      ok: false,
      message: 'Files larger than 32 MB cannot be added on another computer.',
    })
    expect(mirror.issues.createIssue).toHaveBeenCalledTimes(1)
  })

  it("are kept and read here for another computer's window", async () => {
    const api = hostApi()
    expect(await api.addIssueMedia('image/png', Buffer.from([1, 2, 3]).toString('base64'))).toEqual(
      {
        kind: 'added',
        reference: `hoot-media:${OUR_PICTURE}`,
      },
    )
    expect(issueMedia.add).toHaveBeenLastCalledWith('image/png', Buffer.from([1, 2, 3]))
    expect(await api.addIssueMedia('image/png', 7 as unknown as string)).toEqual({
      kind: 'error',
      message: 'Invalid file.',
    })
    issueMedia.read.mockResolvedValueOnce({ bytes: new Uint8Array([4, 5]), size: 9 })
    expect(await api.readIssueMedia(OUR_PICTURE, 2, 10 * 1024 * 1024)).toEqual({
      base64: Buffer.from([4, 5]).toString('base64'),
      size: 9,
    })
    // A part at most as large as a message takes.
    expect(issueMedia.read).toHaveBeenLastCalledWith(OUR_PICTURE, 2, 4 * 1024 * 1024)
    expect(await api.readIssueMedia(OUR_PICTURE, -1, 2)).toBeNull()
    // By its path here, as a description here shows it.
    await api.readIssueMedia('/Users/me/Desktop/shot 1.png', 0, 10)
    expect(issueMedia.read).toHaveBeenLastCalledWith('/Users/me/Desktop/shot 1.png', 0, 10)
    expect(await api.readIssueMedia(`/${'a'.repeat(4_096)}.png`, 0, 10)).toBeNull()
  })
})

describe('the scheduled tasks of other computers', () => {
  const theirs: ScheduledTask = { ...taskRecord, id: remoteId(1, 3), projectId: remoteId(1, 2) }

  afterEach(() => {
    remote.computers.ofId.mockReset()
    remote.computers.scheduledTasks.mockReset()
    remote.computers.scheduledTasks.mockReturnValue([])
  })

  it('show among this computer’s, as they change there', async () => {
    remote.computers.scheduledTasks.mockReturnValue([theirs])
    expect(await invoke(IpcChannel.listScheduledTasks)).toEqual([taskRecord, theirs])
    remote.computers.emit('scheduled-tasks-changed')
    expect(webContents.send).toHaveBeenLastCalledWith(IpcChannel.scheduledTasksChanged, [
      taskRecord,
      theirs,
    ])
    expect(remote.scheduledTasksChanged).not.toHaveBeenCalled()
  })

  it('are made, changed, deleted and run there, by their ids or their projects’', async () => {
    remote.computers.ofId.mockReturnValue(mirror)
    const draft = {
      name: theirs.name,
      prompt: theirs.prompt,
      projectId: theirs.projectId,
      target: 'worktree',
      agentId: null,
      schedule: '0 9 * * *',
    }
    await invoke(IpcChannel.createScheduledTask, draft)
    expect(mirror.scheduledTasks.create).toHaveBeenCalledWith(draft)
    await invoke(IpcChannel.updateScheduledTask, theirs.id, { paused: true })
    expect(mirror.scheduledTasks.update).toHaveBeenCalledWith(theirs.id, { paused: true })
    await invoke(IpcChannel.deleteScheduledTask, theirs.id)
    expect(mirror.scheduledTasks.delete).toHaveBeenCalledWith(theirs.id)
    await invoke(IpcChannel.runScheduledTask, { taskId: theirs.id, agentId: 'agent-2' })
    expect(mirror.scheduledTasks.run).toHaveBeenCalledWith({
      taskId: theirs.id,
      agentId: 'agent-2',
    })
    expect(scheduledTasks.create).not.toHaveBeenCalled()
    expect(scheduledTasks.update).not.toHaveBeenCalled()
    expect(scheduledTasks.delete).not.toHaveBeenCalled()
    expect(remote.scheduledTasksChanged).not.toHaveBeenCalled()
    // Of a computer no longer added.
    remote.computers.ofId.mockReturnValue(undefined)
    expect(await invoke(IpcChannel.deleteScheduledTask, theirs.id)).toEqual({
      ok: false,
      message: 'The computer is no longer added.',
    })
  })
})

/** How many times the window and the computers connected were told the scheduled tasks changed. */
const toldOfTasks = () => ({
  window: webContents.send.mock.calls.filter(
    ([channel]) => channel === IpcChannel.scheduledTasksChanged,
  ).length,
  computers: remote.scheduledTasksChanged.mock.calls.length,
})

/** A run of a task whose session started. */
const startedRun = (sessionId: string, message: string | null = null) =>
  ({ outcome: 'started', sessionId, message }) as const

describe('the messages of scheduled tasks', () => {
  const draft = {
    name: taskRecord.name,
    prompt: taskRecord.prompt,
    projectId: 1,
    target: 'local',
    agentId: null,
    schedule: '0 9 * * *',
  }

  it('lists, creates, updates, and deletes them', async () => {
    expect(await invoke(IpcChannel.listScheduledTasks)).toEqual([taskRecord])
    expect(await invoke(IpcChannel.createScheduledTask, draft)).toEqual({
      ok: true,
      task: taskRecord,
    })
    expect(scheduledTasks.create).toHaveBeenLastCalledWith(draft)
    expect(await invoke(IpcChannel.updateScheduledTask, 7, { paused: true })).toEqual({
      ok: true,
      task: taskRecord,
    })
    expect(scheduledTasks.update).toHaveBeenLastCalledWith(7, { paused: true })
    expect(await invoke(IpcChannel.updateScheduledTask, 999, { name: 'Sync' })).toEqual({
      ok: false,
      message: 'The scheduled task no longer exists.',
    })
    expect(await invoke(IpcChannel.deleteScheduledTask, 7)).toEqual({ ok: true })
    expect(await invoke(IpcChannel.deleteScheduledTask, 999)).toEqual({
      ok: false,
      message: 'The scheduled task no longer exists.',
    })
    // Of each change made, not of those refused.
    expect(toldOfTasks()).toEqual({ window: 3, computers: 3 })
    expect(webContents.send).toHaveBeenLastCalledWith(IpcChannel.scheduledTasksChanged, [
      taskRecord,
    ])
  })

  it('refuses what is none, and says what is wrong with one that cannot be kept', async () => {
    const refused = { ok: false, message: 'Invalid task.' }
    const { schedule: _schedule, ...withoutSchedule } = draft
    for (const value of [withoutSchedule, { ...draft, target: 'elsewhere' }, { ...draft, id: 1 }]) {
      expect(await invoke(IpcChannel.createScheduledTask, value)).toEqual(refused)
    }
    expect(await invoke(IpcChannel.updateScheduledTask, 7, { runs: [] })).toEqual(refused)
    expect(scheduledTasks.create).not.toHaveBeenCalled()

    scheduledTasks.create.mockImplementationOnce(() => {
      throw new Error('This is not a cron expression.')
    })
    expect(await invoke(IpcChannel.createScheduledTask, { ...draft, schedule: 'daily' })).toEqual({
      ok: false,
      message: 'This is not a cron expression.',
    })
    expect(toldOfTasks()).toEqual({ window: 0, computers: 0 })
  })

  it('tells the window and the computers connected of a run, which is recorded', async () => {
    await invoke(IpcChannel.runScheduledTask, { taskId: 7, agentId: 'claude' })
    await invoke(IpcChannel.runScheduledTask, { taskId: 999, agentId: 'claude' })
    expect(scheduledTasks.recordRun.mock.calls).toEqual([[7, startedRun(local.id)]])
    expect(toldOfTasks()).toEqual({ window: 1, computers: 1 })
  })

  it("lets another computer's window do with them as this one's does, by this computer's ids", async () => {
    const api = hostApi()
    expect(api.scheduledTasks()).toEqual([taskRecord])
    expect(await api.createRoutine(draft)).toEqual({ ok: true, routine: taskRecord })
    expect(await api.createRoutine({ ...draft, target: 'elsewhere' } as never)).toEqual({
      ok: false,
      message: 'Invalid task.',
    })
    // From a Hoot whose tasks have no schedule, which pins and duplicates them.
    const { schedule: _schedule, ...withoutSchedule } = { ...draft, pinned: true }
    await api.createRoutine(withoutSchedule)
    expect(scheduledTasks.create).toHaveBeenLastCalledWith({
      ...draft,
      schedule: null,
      pinned: true,
    })
    expect(await api.updateRoutine(7, { pinned: false })).toEqual({ ok: true, routine: taskRecord })
    expect(scheduledTasks.update).toHaveBeenLastCalledWith(7, { pinned: false })
    expect(await api.duplicateRoutine(7)).toMatchObject({ ok: true, routine: { id: 8 } })
    expect(await api.deleteRoutine(999)).toEqual({
      ok: false,
      message: 'The scheduled task no longer exists.',
    })
    expect(await api.runRoutine({ routineId: 7, agentId: 'claude' })).toEqual({
      ok: true,
      kind: 'saved-session',
      session: local,
      worktreePath: null,
      branch: null,
      warning: null,
      routine: { ...taskRecord, lastRunAt: 9_000 },
    })
    expect(await api.runRoutine({ routineId: 7 } as never)).toEqual({
      ok: false,
      message: 'Invalid request.',
    })
    expect(toldOfTasks()).toEqual({ window: 5, computers: 5 })
  })

  it('runs none that has no project, for the window or for another computer', async () => {
    const refused = { ok: false, message: 'A scheduled task needs a project.' }
    scheduledTasks.get.mockReturnValueOnce({ ...taskRecord, projectId: null })
    expect(await invoke(IpcChannel.runScheduledTask, { taskId: 7, agentId: 'claude' })).toEqual(
      refused,
    )
    scheduledTasks.get.mockReturnValueOnce({ ...taskRecord, projectId: null })
    expect(await hostApi().runRoutine({ routineId: 7, agentId: 'claude' })).toEqual(refused)
    expect(chats.createSavedSession).not.toHaveBeenCalled()
    expect(scheduledTasks.recordRun).not.toHaveBeenCalled()
    expect(toldOfTasks()).toEqual({ window: 0, computers: 0 })
  })

  it('runs one in a saved session of the project’s folder, which the window starts', async () => {
    const result = await invoke(IpcChannel.runScheduledTask, { taskId: 7, agentId: 'claude' })
    expect(chats.createSavedSession).toHaveBeenCalledWith(project.root, null, claudeChatAgent, {
      name: taskRecord.name,
      firstMessage: taskRecord.prompt,
    })
    expect(result).toEqual({
      ok: true,
      session: local,
      worktreePath: null,
      branch: null,
      warning: null,
      task: { ...taskRecord, lastRunAt: 9_000 },
    })
    expect(sessionManager.start).not.toHaveBeenCalled()
  })

  it('runs one in a saved session of a worktree made for it, named as the task is', async () => {
    const task: ScheduledTask = { ...taskRecord, target: 'worktree' }
    scheduledTasks.get.mockReturnValueOnce(task)
    scheduledTasks.recordRun.mockReturnValueOnce({ ...task, lastRunAt: 9_000 })
    worktrees.createForScheduledTask.mockResolvedValueOnce({
      ok: true,
      path: saved.worktreePath,
      branch: 'sync-upstream-mirror',
      name: task.name,
      warning: 'No upstream.',
    })

    const result = await invoke(IpcChannel.runScheduledTask, { taskId: 7, agentId: 'claude' })
    expect(worktrees.createForScheduledTask).toHaveBeenCalledWith(project.root, task.name)
    expect(chats.createSavedSession).toHaveBeenCalledWith(
      project.root,
      saved.worktreePath,
      claudeChatAgent,
      { name: task.name, firstMessage: task.prompt },
    )
    expect(scheduledTasks.recordRun).toHaveBeenCalledWith(7, startedRun(saved.id, 'No upstream.'))
    expect(result).toEqual({
      ok: true,
      session: saved,
      worktreePath: saved.worktreePath,
      branch: 'sync-upstream-mirror',
      warning: 'No upstream.',
      task: { ...task, lastRunAt: 9_000 },
    })
  })
})

/** Has a task run as its schedule does. */
const runOnSchedule = (task: ScheduledTask = taskRecord) => scheduler.start.mock.lastCall![0](task)

/** The runs of scheduled tasks recorded, and what the window was told of those that failed. */
const recordedRuns = () => scheduledTasks.recordRun.mock.calls.map(([, run]) => run)
const failuresTold = () =>
  webContents.send.mock.calls.filter(([channel]) => channel === IpcChannel.scheduledRunFailed)

/** A run of a task that could not start. */
const failedRun = (message: string) => ({ outcome: 'failed', sessionId: null, message })

describe('the runs of scheduled tasks', () => {
  /** Has the agent of a saved session run, which reports `state`, or nothing for `null`. */
  const running = (record: SavedSessionInfo, state: ProgramState | null) => {
    const id = `of-${record.id}`
    ownSessions.set(id, {
      ...otherSession,
      id,
      projectRoot: project.root,
      worktreePath: record.worktreePath,
      savedSessionId: record.id,
      toolId: 'claude',
    })
    const records = state === null ? [] : [{ id: null, state }]
    snapshots.set(id, { ...emptySnapshot, programStatus: { records, shell: null } })
  }
  const snapshots = new Map<string, SessionSnapshot>()
  const emptySnapshot: SessionSnapshot = {
    snapshot: '',
    tail: '',
    seq: 0,
    cols: 80,
    rows: 24,
    title: '',
    customName: null,
    createdAt: 0,
  }

  beforeEach(() => {
    toolsState.mockReturnValue({
      detecting: false,
      tools: [{ id: 'claude', available: true, path: '/bin/claude', version: '2.2.40' }],
      error: null,
    })
    snapshots.clear()
    sessionManager.getSnapshot.mockImplementation(async (id) => snapshots.get(id) ?? null)
    sessionManager.runsOf.mockImplementation((id) =>
      [...ownSessions.values()].some((session) => session.savedSessionId === id),
    )
  })

  afterEach(() => {
    toolsState.mockReset()
    toolsState.mockReturnValue({ detecting: false, tools: [], error: null })
    sessionManager.getSnapshot.mockReset()
    sessionManager.getSnapshot.mockResolvedValue(null)
    sessionManager.runsOf.mockReset()
    sessionManager.runsOf.mockReturnValue(false)
    chats.get.mockReset()
    chats.get.mockImplementation((id) => [saved, local].find((session) => session.id === id))
  })

  it('start their session at once, whether or not a window shows it', async () => {
    await runOnSchedule()
    expect(chats.createSavedSession).toHaveBeenCalledWith(project.root, null, claudeChatAgent, {
      name: taskRecord.name,
      firstMessage: taskRecord.prompt,
    })
    expect(sessionManager.start).toHaveBeenCalledTimes(1)
    expect(sessionManager.start.mock.calls[0]?.[0]).toMatchObject({
      projectRoot: project.root,
      worktreePath: null,
      savedSessionId: local.id,
      toolId: 'claude',
      issueId: null,
    })
    expect(recordedRuns()).toEqual([startedRun(local.id)])
    expect(toldOfTasks()).toEqual({ window: 1, computers: 1 })
    expect(failuresTold()).toEqual([])
  })

  it('go on in a worktree of their own', async () => {
    worktrees.createForScheduledTask.mockResolvedValueOnce({
      ok: true,
      path: saved.worktreePath,
      branch: 'sync-upstream-mirror',
      name: taskRecord.name,
      warning: null,
    })
    await runOnSchedule({ ...taskRecord, target: 'worktree' })
    expect(sessionManager.start.mock.calls[0]?.[0]).toMatchObject({
      worktreePath: saved.worktreePath,
      savedSessionId: saved.id,
    })
    expect(recordedRuns()).toEqual([startedRun(saved.id)])
  })

  it.each(['working', 'blocked'] as const)(
    'are left out while the agent of an earlier one is %s',
    async (state) => {
      running(local, state)
      const runs = [
        { id: 3, at: 3, outcome: 'skipped', sessionId: null, message: null },
        { id: 2, at: 2, ...startedRun('gone') },
        { id: 1, at: 1, ...startedRun(local.id) },
      ] satisfies ScheduledRun[]
      scheduledTasks.unsettledRuns.mockReturnValueOnce([local.id])
      await runOnSchedule({ ...taskRecord, runs })
      expect(recordedRuns()).toEqual([{ outcome: 'skipped', sessionId: null, message: null }])
      expect(toldOfTasks()).toEqual({ window: 1, computers: 1 })
      expect(chats.createSavedSession).not.toHaveBeenCalled()
      expect(chats.archive).not.toHaveBeenCalled()
      expect(failuresTold()).toEqual([])
    },
  )

  it.each(['done', 'idle', 'error', null] as const)(
    'start while the agent of the one before reports %s',
    async (state) => {
      running(local, state)
      await runOnSchedule({ ...taskRecord, runs: [{ id: 1, at: 1, ...startedRun(local.id) }] })
      expect(recordedRuns()).toEqual([startedRun(local.id)])
    },
  )

  it('that could not start tell why', async () => {
    const noAgent = 'Set up an agent first.'
    toolsState.mockReturnValueOnce({ detecting: false, tools: [], error: null })
    await runOnSchedule()
    expect(recordedRuns()).toEqual([failedRun(noAgent)])
    expect(failuresTold()).toEqual([[IpcChannel.scheduledRunFailed, taskRecord.name, noAgent]])

    // Not with another agent in its place.
    await runOnSchedule({ ...taskRecord, agentId: 'gone' })
    expect(recordedRuns().at(-1)).toMatchObject({ outcome: 'failed' })
    expect(recordedRuns().at(-1)?.message).toMatch(/^The selected agent is unavailable/)

    await runOnSchedule({ ...taskRecord, projectId: null })
    expect(recordedRuns().at(-1)).toEqual(failedRun('A scheduled task needs a project.'))

    projectFolders.current.mockResolvedValueOnce({ ...folderThere, missing: true })
    await runOnSchedule()
    expect(recordedRuns().at(-1)).toMatchObject({ outcome: 'failed' })
    expect(chats.createSavedSession).not.toHaveBeenCalled()

    // Nor does what did not start leave a session behind.
    sessionManager.start.mockRejectedValueOnce(new Error('No terminal.'))
    await runOnSchedule()
    expect(recordedRuns().at(-1)).toEqual(failedRun('No terminal.'))
    expect(chats.delete.mock.calls).toEqual([[local.id]])
    expect(failuresTold()).toHaveLength(5)
  })

  it('put away the sessions earlier ones left that no window showed', async () => {
    // One in the project's folder, and one in a worktree of its own.
    scheduledTasks.unsettledRuns.mockReturnValueOnce([local.id, saved.id, 'deleted'])
    running(local, 'done')
    running(saved, 'idle')
    await runOnSchedule()
    expect(recordedRuns()).toEqual([startedRun(local.id)])
    expect(chats.archive.mock.calls).toEqual([[local.id]])
    expect(sessionManager.closeOf).toHaveBeenCalledWith(saved.id)
    expect(scheduledTasks.settleRun.mock.calls).toEqual([[local.id], [saved.id], ['deleted']])
  })

  it('leave those at work, that wait for the user, or that do not say', async () => {
    const other: SavedSessionInfo = { ...local, id: 'local-2' }
    const third: SavedSessionInfo = { ...local, id: 'local-3' }
    chats.get.mockImplementation((id) =>
      [saved, local, other, third].find((session) => session.id === id),
    )
    scheduledTasks.unsettledRuns.mockReturnValueOnce([other.id, third.id, saved.id])
    running(other, 'working')
    running(third, 'blocked')
    running(saved, null)
    await runOnSchedule()
    expect(recordedRuns()).toEqual([startedRun(local.id)])
    expect(chats.archive).not.toHaveBeenCalled()
    expect(scheduledTasks.settleRun).not.toHaveBeenCalled()
  })

  it('leave every session as it is when they do not start', async () => {
    scheduledTasks.unsettledRuns.mockReturnValueOnce([local.id])
    await runOnSchedule({ ...taskRecord, projectId: null })
    expect(chats.archive).not.toHaveBeenCalled()
    expect(scheduledTasks.settleRun).not.toHaveBeenCalled()
  })

  it('leave a session that a window showed, of this computer or of another', () => {
    running(local, 'done')
    running(saved, 'done')
    send(IpcChannel.resizeSession, `of-${local.id}`, 120, 40)
    expect(scheduledTasks.settleRun.mock.calls).toEqual([[local.id]])
    hostApi().resizeSession('phone:1', `of-${saved.id}`, 60, 30)
    expect(scheduledTasks.settleRun.mock.calls).toEqual([[local.id], [saved.id]])
    // Once is enough.
    send(IpcChannel.resizeSession, `of-${local.id}`, 130, 40)
    hostApi().resizeSession('phone:1', `of-${local.id}`, 60, 30)
    expect(scheduledTasks.settleRun).toHaveBeenCalledTimes(2)
  })

  it('leave sessions that go to the archive with their task, but for those in use or in worktrees', async () => {
    const [closed, shown, atWork, quiet] = ['closed', 'shown', 'at-work', 'quiet'].map((id) => ({
      ...local,
      id,
    })) as [SavedSessionInfo, SavedSessionInfo, SavedSessionInfo, SavedSessionInfo]
    const known = [saved, local, closed, shown, atWork, quiet]
    chats.get.mockImplementation((id) => known.find((session) => session.id === id))
    running(local, 'done')
    running(saved, 'done')
    running(shown, 'done')
    running(atWork, 'working')
    running(quiet, null)
    // Another session shown is none of theirs.
    send(IpcChannel.resizeSession, `of-${shown.id}`, 120, 40)
    send(IpcChannel.resizeSession, `of-${local.id}`, 120, 40)
    send(IpcChannel.leaveSessionView, `of-${local.id}`)
    const runs = [...known, { id: 'gone' }].map(({ id }, index) => ({
      id: index + 1,
      at: index + 1,
      ...startedRun(id),
    }))
    const skipped = { id: 9, at: 9, outcome: 'skipped', sessionId: null, message: null } as const
    scheduledTasks.get.mockReturnValueOnce({ ...taskRecord, runs: [...runs, skipped] })
    expect(await invoke(IpcChannel.deleteScheduledTask, 7)).toEqual({ ok: true })
    await vi.waitFor(() => expect(chats.archive).toHaveBeenCalledTimes(2))
    await new Promise((resolve) => setTimeout(resolve))
    expect(chats.archive.mock.calls).toEqual([[local.id], [closed.id]])

    // Nor is any for a task that is not deleted.
    scheduledTasks.get.mockReturnValueOnce({ ...taskRecord, id: 999, runs })
    expect(await invoke(IpcChannel.deleteScheduledTask, 999)).toMatchObject({ ok: false })
    await new Promise((resolve) => setTimeout(resolve))
    expect(chats.archive).toHaveBeenCalledTimes(2)
  })
})

describe('keeping this computer awake for its scheduled tasks', () => {
  it('is told to the window, and turned on and off there', async () => {
    expect(await invoke(IpcChannel.getWindowState)).toMatchObject({ keepAwake: true })
    send(IpcChannel.setKeepAwake, false)
    send(IpcChannel.setKeepAwake, 'yes')
    expect(keepAwake.turn.mock.calls).toEqual([[false]])
  })
})

describe('opening files by their paths', () => {
  it('opens the Markdown files dropped on the window', () => {
    electron.listeners.get(IpcChannel.openFiles)!(trusted, ['/notes/a.md', '/notes/b.md'])
    expect(fileOpener.open.mock.calls).toEqual([['/notes/a.md'], ['/notes/b.md']])
    fileOpener.open.mockClear()
    electron.listeners.get(IpcChannel.openFiles)!(trusted, '/notes/a.md')
    electron.listeners.get(IpcChannel.openFiles)!(trusted, [7])
    electron.listeners.get(IpcChannel.openFiles)!({ sender: {} }, ['/notes/a.md'])
    expect(fileOpener.open).not.toHaveBeenCalled()
  })

  it('gives the window the files it was asked to open before it could', async () => {
    const requests = [{ folder: { projectRoot: project.root, worktreePath: null }, entry: 'a.md' }]
    fileOpenRequests.take.mockReturnValueOnce(requests)
    expect(await invoke(IpcChannel.takeFileOpenRequests)).toEqual(requests)
  })

  it('opens a file a session named beside it, and lets the window read it elsewhere', async () => {
    const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-ipc-named-')))
    try {
      for (const folder of ['docs', 'images']) fs.mkdirSync(path.join(root, folder))
      fs.writeFileSync(path.join(root, 'docs', 'plan.md'), '![](../images/a.png)\n')
      fs.writeFileSync(path.join(root, 'images', 'a.png'), 'png')
      fs.writeFileSync(path.join(root, 'notes.txt'), 'secret')
      const plan = path.join(root, 'docs', 'plan.md')
      // As the window names files outside the folder it shows.
      const outside = root.split(path.sep).join('/')
      const read = (file: string) =>
        invoke(IpcChannel.readFile, project.root, null, `${outside}/${file}`)
      const open = (...args: unknown[]) => invoke(IpcChannel.openNamedFile, ...args)
      const refused = { kind: 'error', message: 'This file was not opened in Hoot.' }

      const folder = { projectRoot: project.root, worktreePath: null }
      fileOpener.openNamed.mockResolvedValueOnce('docs/plan.md')
      expect(await open(project.root, null, plan)).toBe('docs/plan.md')
      expect(fileOpener.openNamed).toHaveBeenLastCalledWith(plan, folder)
      expect(await read('docs/plan.md')).toEqual(refused)

      // One of another project's folder, with the pictures of that folder.
      fileOpener.openNamed.mockResolvedValueOnce(`${outside}/docs/plan.md`)
      fileOpener.folderOf.mockResolvedValueOnce(root)
      expect(await open(project.root, null, plan)).toBe(`${outside}/docs/plan.md`)
      expect(fileOpener.folderOf).toHaveBeenLastCalledWith(plan)
      expect(await read('docs/plan.md')).toMatchObject({ kind: 'text' })
      expect(await read('images/a.png')).toMatchObject({ kind: 'image' })
      expect(await read('notes.txt')).toEqual(refused)

      // Without a folder the window may show, as of a project removed meanwhile.
      expect(await open('/elsewhere', null, plan)).toBeNull()
      expect(fileOpener.openNamed).toHaveBeenLastCalledWith(plan, null)
      fs.writeFileSync(path.join(root, 'notes.md'), '# Notes\n')
      const inNoFolder = (file: string) =>
        invoke(IpcChannel.readFile, CHATS_FOLDER.projectRoot, null, `${outside}/${file}`)
      expect(await inNoFolder('notes.md')).toEqual(refused)
      fileOpener.openNamed.mockResolvedValueOnce(`${outside}/notes.md`)
      expect(await open('/elsewhere', null, path.join(root, 'notes.md'))).toBe(
        `${outside}/notes.md`,
      )
      expect(await inNoFolder('notes.md')).toMatchObject({ kind: 'text', content: '# Notes\n' })
      fileOpener.openNamed.mockClear()
      expect(await open(null, null, plan)).toBeNull()
      expect(await open(project.root, null, 7)).toBeNull()
      expect(await open(project.root, 7, plan)).toBeNull()
      expect(fileOpener.openNamed).not.toHaveBeenCalled()
    } finally {
      await removeTestFolder(root)
    }
  })

  it('opens a file a session named in its app, and says when that failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const file = path.resolve('report.pdf')
    expect(await invoke(IpcChannel.openNamedFileInApp, file)).toBe(true)
    expect(electron.shell.openPath).toHaveBeenLastCalledWith(file)
    electron.shell.openPath.mockResolvedValueOnce('No application knows how to open it.')
    expect(await invoke(IpcChannel.openNamedFileInApp, file)).toBe(false)
    electron.shell.openPath.mockClear()
    expect(await invoke(IpcChannel.openNamedFileInApp, 'report.pdf')).toBe(false)
    expect(electron.shell.openPath).not.toHaveBeenCalled()
  })

  it('asks for the icon of a site by its name, and by nothing else of an address', async () => {
    const icon: SiteIcon = { kind: 'icon', url: 'data:image/png;base64,AAAA' }
    siteIcons.icon.mockResolvedValueOnce(icon)
    expect(await invoke(IpcChannel.siteIcon, 'github.com')).toEqual(icon)
    for (const name of ['docs.github.com', 'github.com/a?b=c', 'localhost', 'a b', '']) {
      expect(await invoke(IpcChannel.siteIcon, name)).toEqual({ kind: 'none' })
    }
    expect(siteIcons.icon.mock.calls).toEqual([['github.com']])
  })

  it("finds the Markdown files a session's terminal names", async () => {
    const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-ipc-named-')))
    try {
      fs.mkdirSync(path.join(root, 'docs'))
      fs.writeFileSync(path.join(root, 'docs', 'plan.md'), '# Plan\n')
      fs.writeFileSync(path.join(root, 'notes.txt'), 'notes\n')
      fs.mkdirSync(path.join(root, 'folder.md'))
      ownSessions.set('s1', {
        id: 's1',
        projectRoot: root,
        worktreePath: null,
        savedSessionId: null,
        toolId: 'shell',
        providerId: null,
        issueId: null,
        status: 'running',
        exit: null,
        program: null,
      })
      const plan = path.join(root, 'docs', 'plan.md')
      expect(await invoke(IpcChannel.findMarkdownFile, 's1', 'docs/plan.md')).toBe(plan)
      expect(await invoke(IpcChannel.findMarkdownFile, 's1', './docs/plan.md')).toBe(plan)
      expect(await invoke(IpcChannel.findMarkdownFile, 's1', plan)).toBe(plan)
      for (const name of ['notes.txt', 'missing.md', 'folder.md']) {
        expect(await invoke(IpcChannel.findMarkdownFile, 's1', name)).toBeNull()
      }
      expect(await invoke(IpcChannel.findMarkdownFile, 'gone', 'docs/plan.md')).toBeNull()

      // Those its agent names in a chat, whatever they are.
      const names = ['notes.txt', 'docs', 'docs/plan.md']
      const found = [path.join(root, 'notes.txt'), null, plan]
      expect(await invoke(IpcChannel.findNamedFiles, 's1', names)).toEqual(found)
      expect(await invoke(IpcChannel.findNamedFiles, 'gone', names)).toEqual([null, null, null])
      expect(await invoke(IpcChannel.findNamedFiles, 's1', [7])).toEqual([])
    } finally {
      await removeTestFolder(root)
    }
  })
})
