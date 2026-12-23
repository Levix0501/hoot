import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import {
  app,
  clipboard,
  dialog,
  ipcMain,
  shell,
  webContents,
  type BrowserWindow,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import type { AppInfo } from '../shared/app-info'
import {
  agentsChecking,
  chatAgent,
  usableChatAgents,
  type ArchivedSessionInfo,
  type ChatInfo,
  type SavedSessionInfo,
} from '../shared/chats'
import { APPEARANCES } from '../shared/appearance'
import {
  MAX_PROMPT_TEXT_LENGTH,
  MAX_SKILL_DESCRIPTION_LENGTH,
  MAX_SKILL_INSTRUCTIONS_LENGTH,
  PROMPT_IDS,
  type SkillText,
} from '../shared/builtins'
import {
  IpcChannel,
  type AddProjectConfirmation,
  type AddProjectResult,
  type ArchiveChatResult,
  type CreateChatResult,
  type CreateSavedSessionResult,
  type DeleteChatResult,
  type DocumentFile,
  type SessionStartAnswer,
  type BrowserTabAnswer,
  type StartSessionRequest,
  type StartSessionResult,
  type StartupState,
  type UnarchiveChatResult,
  type WindowState,
} from '../shared/ipc'
import {
  statusOnceStarted,
  type Issue,
  type IssueChanges,
  type IssueResult,
  type NewIssue,
} from '../shared/issues'
import {
  MAX_ADDED_FILE_BYTES,
  MAX_OPENED_FILE_BYTES,
  folderKey,
  isFolderPath,
  isMarkdownPath,
  isOutsidePath,
  type AddFileResult,
  type CreateEntryResult,
  type FileVersion,
  type FolderListing,
  type FoundFile,
  type ListFolderResult,
  type ReadFileResult,
  type RenameEntryResult,
  type TrashEntriesResult,
  type WriteFileResult,
} from '../shared/files'
import { agentTitleParts } from '../shared/agent-models'
import { MAX_PROMPT_LENGTH } from '../shared/hoot-cli'
import {
  MAX_CHAT_MEDIA_BYTES,
  MAX_CHAT_TEXT_LENGTH,
  type ChatActivity,
  type ChatMedia,
  type ChatMediaAttached,
  type ChatMediaPick,
  type ChatMediaSource,
  type ChatOutcome,
  type ChatResult,
  type ChatTurn,
} from '../shared/issue-chat'
import type { InfoBarReport } from '../shared/info-bar'
import { browserLink } from '../shared/links'
import { isBrowserAddress, isLoopbackLink, type RunningPage } from '../shared/browser'
import { isBrowserPageOf, saveBrowserPicture } from './browser/browser-tabs'
import { runningPages } from './browser/running-pages'
import {
  ROUTINE_NAME_MAX_LENGTH,
  ROUTINE_PROMPT_MAX_LENGTH,
  ROUTINE_TARGETS,
  type DeleteRoutineResult,
  type Routine,
  type RoutineChanges,
  type RoutineDraft,
  type RoutineResult,
  type RunRoutineRequest,
  type RunRoutineResult,
} from '../shared/routines'
import {
  isRemotePath,
  parseRemoteId,
  parseRemotePath,
  type AddComputerResult,
  type RemoteAgent,
} from '../shared/remote'
import type { SessionInfo } from '../shared/session'
import { SIDEBAR_TABS } from '../shared/sidebar-tabs'
import {
  agentName,
  canRun,
  CLAUDE_ROLES,
  findProvider,
  leavesRolesToClaude,
  modelMapOn,
  providerMark,
  type KeyHeader,
  type ProviderCloud,
  type WireFormat,
} from '../shared/providers'
import { CODING_TOOL_IDS, TOOL_IDS, type CodingToolId } from '../shared/tools'
import type { QueuedAgent, QueuedIssue, QueueResult } from '../shared/work-queue'
import type { SystemMemory } from '../shared/usage'
import type {
  CreateIssueWorktreeResult,
  CreateWorktreeRequest,
  CreateWorktreeResult,
  DeleteWorktreeResult,
  MergeWorktreeResult,
  NewWorktreeOptionsResult,
  RemoveWorktreeResult,
  SendIssueToAgentResult,
  WorktreeChangesResult,
  WorktreeLossesResult,
} from '../shared/worktrees'
import type { AgentService } from './agents/agent-service'
import { discardIssue } from './issues/worktree-outcomes'
import type { ChatAgent, ChatManager, PreparedChatSession } from './chats/chat-manager'
import {
  documentReads,
  isDocumentFolder,
  type DocumentWindow,
  type DocumentWindows,
} from './files/document-windows'
import type { FileOpener, FileOpenRequests } from './files/file-opener'
import { namedFilePath } from './files/file-places'
import type { FileWatcher } from './files/file-watcher'
import { findFile } from './files/find-file'
import type { FolderAccess } from './files/folder-access'
import {
  addFileNextTo,
  createEntry,
  entryLocation,
  listFolder,
  readFile,
  renameEntry,
  trashEntries,
  writeTextFile,
} from './files/folder-files'
import type { OutsideFiles } from './files/outside-files'
import { attachDialogProperties, type ChatMediaStore } from './issue-chat/chat-media'
import { writerAgent } from './issue-chat/writer-agent'
import type { IssueWriters } from './issue-chat/writers'
import {
  issueBranch,
  issueDescription,
  issuePriority,
  issueStatus,
  issueTitle,
} from './issues/issue-schemas'
import { givenIssueMedia, type IssueMediaStore } from './issues/issue-media'
import {
  ISSUE_MEDIA_SCHEME,
  issueMediaNameOf,
  issueMediaNames,
  issueMediaPaths,
  issueMediaType,
  withMediaRenamed,
  withMediaReplaced,
  type AddIssueMediaResult,
} from '../shared/issue-media'
import type { IssueStore } from './issues/issue-store'
import type { WorkQueue } from './issues/work-queue'
import type { AddProjectInspection } from './projects/add-project'
import type { ProjectFolders } from './projects/project-folders'
import type { ProjectStore } from './projects/project-store'
import type { SessionHostStatus } from '../shared/pty-protocol'
import type { QuitGuard } from './quit-guard'
import { remoteAddRefusal, type ComputerMirror } from './remote/computer-mirror'
import { listingParts } from './remote/remote-host'
import {
  hostAddedFile,
  hostAddedIssueMedia,
  MAX_ISSUE_MEDIA_PART_BYTES,
  type DeleteIssueResult,
} from './remote/remote-protocol'
import type { RemoteService } from './remote/remote-service'
import type { RoutineStore } from './routines/routine-store'
import type { ModelsDev } from './providers/models-dev'
import type { ProviderService } from './providers/provider-service'
import {
  issueAgentFirstMessage,
  plainFirstMessage,
  type AgentLaunch,
  type SentIssue,
} from './session/launch'
import { SessionError, type SessionManager } from './session/session-manager'
import { SessionSizes, type TerminalSize } from './session/session-sizes'
import type { SessionStartRequests } from './session/session-starts'
import type { BrowserPages } from './browser/browser-pages'
import type { AppearanceStore } from './settings/appearance-store'
import type { AutoStartStore } from './settings/auto-start-store'
import type { BuiltinsStore } from './settings/builtins-store'
import type { FilePanelStore } from './settings/file-panel-store'
import type { LaunchSettingsStore } from './settings/launch-settings-store'
import type { SidebarStateStore } from './settings/sidebar-state-store'
import type { ToolService } from './tools/tool-service'
import type { UpdateService } from './updates/update-service'
import { mergeRequest } from './worktrees/merge'
import type { WorktreeMerges } from './worktrees/worktree-merges'
import type { WorktreeService } from './worktrees/worktree-service'

export interface IpcDependencies {
  getWindow(): BrowserWindow | null
  /** What the About page tells of Hoot and of what it runs on. */
  appInfo: AppInfo
  projects: ProjectStore
  issues: IssueStore
  /** The Tasks page's queue, which this window and the computers connected to it share. */
  workQueue: WorkQueue
  /** The pictures and videos of this computer's issues. */
  issueMedia: IssueMediaStore
  routines: RoutineStore
  tools: ToolService
  agents: AgentService
  launchSettings: LaunchSettingsStore
  /** The user's providers, the agents made of them, and each installed agent's global. */
  providers: ProviderService
  /** The models of the providers Hoot knows, as models.dev lists them. */
  models: ModelsDev
  sidebar: SidebarStateStore
  /** This computer as the host of the user's other computers, and the ones it connects to. */
  remote: RemoteService
  /** Whether the file panel is shown, and how wide its parts are. */
  filePanel: FilePanelStore
  /** How many issues the Tasks page's queue starts by itself to have under way at once. */
  autoStart: Pick<AutoStartStore, 'limit' | 'setLimit'>
  /** The prompts and skills Hoot comes with, as the user has them. */
  builtins: BuiltinsStore
  /** Which folders the file panel may read and write files in. */
  folderAccess: FolderAccess
  /** The files the user opened among the tabs of a folder they are not in, by their paths. */
  outsideFiles: OutsideFiles
  /** The entries the file panel follows: its open files and expanded folders. */
  fileWatcher: FileWatcher
  /** One more, for the file panel of a computer connected to this one. */
  newFileWatcher(): FileWatcher
  /** The document windows, each of a Markdown file. */
  documents: DocumentWindows
  /** Opens files by their full paths, in the window or in document windows. */
  fileOpener: FileOpener
  /** The files the window is to open in tabs of their folders. */
  fileOpenRequests: FileOpenRequests
  appearance: AppearanceStore
  sessions: SessionManager
  /** Controls for the detached background terminal host. */
  sessionHost?: {
    /** Resolves once startup reconnection to any existing background host finishes. */
    ready?: Promise<void>
    getStatus(): SessionHostStatus
    stopAllSessions(): Promise<void>
    restart(): Promise<void>
    onStatusChanged(listener: (status: SessionHostStatus) => void): () => void
  }
  /** The chats, which belong to no project. */
  chats: ChatManager
  quitGuard: QuitGuard
  updates: UpdateService
  /** The computer's memory, as it is now. */
  systemMemory(): SystemMemory
  /**
   * What the plugin Hoot gives Claude Code last reported of a session, for
   * its info bar (see `InfoBarReport`); `null` before it reported anything.
   */
  readInfoBar(sessionId: string): Promise<InfoBarReport | null>
  worktrees: WorktreeService
  /** The merges of worktrees by their own agents, which Hoot follows up. */
  worktreeMerges: WorktreeMerges
  /** The projects' own folders: whether each is there, and what is checked out in it. */
  projectFolders: ProjectFolders
  /** The sessions hoot asked for, which the window answers. */
  sessionStarts: SessionStartRequests
  /** The pages beside the sessions, whose requests to the window the window answers. */
  browserPages: Pick<BrowserPages, 'answer'>
  /** The Tasks page's chat: its agent, and the copies of what is attached in it. */
  issueChat: {
    /** The chat's agents, one for each harness. */
    writers: IssueWriters
    media: ChatMediaStore
  }
  /** What adding a folder as a project takes: nothing, or a first commit after a confirmation. */
  inspectProjectFolder(directory: string): Promise<AddProjectInspection>
  /** Runs `git init` in a folder, or makes the first commit of a repository without one. */
  initializeProject(
    folder: string,
    mode: 'init' | 'first-commit',
  ): Promise<{ ok: true; root: string } | { ok: false; message: string }>
}

const sessionId = z.string().min(1).max(100)
const terminalDimension = z.number().int().positive().max(9_999)
const rowId = z.number().int().positive()
/** A place in a file, or a number of its bytes. */
const byteCount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const startSessionRequest = z.object({
  id: sessionId,
  projectRoot: z.string().min(1),
  worktreePath: z.string().min(1).nullable(),
  chatId: z.string().min(1).max(100).nullable().optional(),
  savedSessionId: z.string().min(1).max(100).nullable().optional(),
  toolId: z.enum(TOOL_IDS),
  agentId: z.string().min(1).max(100).nullable().optional(),
  issueId: rowId.nullable(),
  prompt: z.string().max(MAX_PROMPT_LENGTH).optional(),
  cols: terminalDimension,
  rows: terminalDimension,
}) satisfies z.ZodType<StartSessionRequest>
const projectRoot = z.string().min(1)
/** Another computer's id: the SHA-256 fingerprint of its certificate, in hex. */
const computerId = z.string().regex(/^[0-9a-f]{64}$/)
const worktreeArguments = z.tuple([projectRoot, z.string().min(1)])
/** A project, and the root of the worktree a new one is made from, if any. */
const newWorktreeOptionsArguments = z.tuple([projectRoot, z.string().min(1).optional()])
const createWorktreeRequest = z.object({
  projectRoot,
  name: z.string().max(10_000),
  agentId: z.string().min(1).max(100),
  base: z.string().min(1),
  nested: z
    .array(z.object({ relativePath: z.string().min(1), base: z.string().min(1) }))
    .max(1_000),
}) satisfies z.ZodType<CreateWorktreeRequest>
const addProjectConfirmation = z.object({
  folder: z.string().min(1),
  mode: z.enum(['init', 'first-commit']),
}) satisfies z.ZodType<AddProjectConfirmation>
/** An agent, by its id. */
const agentId = z.string().min(1).max(100)
const savedSessionArguments = z.tuple([projectRoot, z.string().min(1).nullable(), agentId])
/**
 * A project, the root of one of its worktrees, and the agent to merge it
 * with when none works in it, if any.
 */
const mergeWorktreeArguments = z.tuple([projectRoot, z.string().min(1), agentId.nullable()])
/** A project, the root of one of its worktrees, and whether deleting it may lose work. */
const deleteWorktreeArguments = z.tuple([projectRoot, z.string().min(1), z.boolean()])
const submoduleArguments = z.tuple([
  projectRoot,
  z.array(z.object({ relativePath: z.string(), base: z.string().min(1) })).max(1_000),
])
const writeArguments = z.tuple([sessionId, z.string(), z.boolean().optional()])
const resizeArguments = z.tuple([sessionId, terminalDimension, terminalDimension])
const newIssue = z.object({
  projectId: rowId.nullable(),
  title: issueTitle,
  description: issueDescription,
  status: issueStatus,
  priority: issuePriority,
  branch: issueBranch.nullable().optional(),
}) satisfies z.ZodType<NewIssue>
const issueChanges = z.strictObject({
  title: issueTitle.optional(),
  description: issueDescription.optional(),
  status: issueStatus.optional(),
  priority: issuePriority.optional(),
  projectId: rowId.nullable().optional(),
}) satisfies z.ZodType<IssueChanges>
const routineName = z.string().max(ROUTINE_NAME_MAX_LENGTH * 4)
const routinePrompt = z.string().max(ROUTINE_PROMPT_MAX_LENGTH)
const routineTarget = z.enum(ROUTINE_TARGETS)
const routineAgentId = agentId.nullable()
const routineDraft = z.strictObject({
  name: routineName,
  prompt: routinePrompt,
  projectId: rowId.nullable(),
  target: routineTarget,
  agentId: routineAgentId,
  pinned: z.boolean(),
}) satisfies z.ZodType<RoutineDraft>
const routineChanges = z.strictObject({
  name: routineName.optional(),
  prompt: routinePrompt.optional(),
  projectId: rowId.nullable().optional(),
  target: routineTarget.optional(),
  agentId: routineAgentId.optional(),
  pinned: z.boolean().optional(),
}) satisfies z.ZodType<RoutineChanges>
const runRoutineRequest = z.strictObject({
  routineId: rowId,
  agentId,
}) satisfies z.ZodType<RunRoutineRequest>
const chatConversation = z.string().min(1).max(100)
const chatMediaKind = z.enum(['image', 'video', 'file', 'folder'])
const chatMediaPick = z.enum(['any', 'files', 'folders']) satisfies z.ZodType<ChatMediaPick>
const chatTurn = z.strictObject({
  conversation: chatConversation,
  picked: rowId.nullable(),
  agentId,
  text: z.string().min(1).max(MAX_CHAT_TEXT_LENGTH),
  draft: z
    .strictObject({
      title: issueTitle,
      projectId: rowId.nullable(),
      priority: issuePriority,
      branch: issueBranch.nullable(),
      description: issueDescription,
    })
    .nullable(),
  attachments: z
    .array(
      z.strictObject({
        name: z.string().max(1_000),
        kind: chatMediaKind,
        path: z.string().min(1),
        fresh: z.boolean(),
      }),
    )
    .max(200),
}) satisfies z.ZodType<ChatTurn>
/**
 * A conversation of a computer connected to this one with the Tasks page's
 * chat, by an id of its own here: each computer names its conversations
 * as it likes, and this window as its own.
 */
const computerConversation = (computer: string, conversation: string): string =>
  `${computer}/${conversation}`
/** The most entries of the queue a window kept, before Hoot kept it, that it takes in. */
const MAX_KEPT_QUEUE = 10_000
const queuedIssue = z.object({
  issueId: rowId,
  agent: z.object({
    id: agentId,
    name: z.string().max(1_000),
    harness: z.enum(CODING_TOOL_IDS),
    providerId: z.string().min(1).max(200),
  }),
  queuedAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
}) satisfies z.ZodType<QueuedIssue>
const chatMediaSource = z.strictObject({
  name: z.string().max(1_000),
  type: z.string().max(200),
  path: z.string(),
  bytes: z.instanceof(Uint8Array).nullable(),
}) satisfies z.ZodType<ChatMediaSource>
const sessionStartAnswer = z.union([
  z.strictObject({ ok: z.literal(true), worktreePath: z.string() }),
  z.strictObject({ ok: z.literal(false), message: z.string().max(100_000) }),
]) satisfies z.ZodType<SessionStartAnswer>
/** How the window answers a request of hoot's browser commands (see `BrowserTabAnswer`). */
const browserTabAnswer = z.union([
  z.strictObject({
    ok: z.literal(true),
    contentsId: z.number().int().positive(),
    width: z.number().finite().min(0).max(100_000),
    height: z.number().finite().min(0).max(100_000),
    opened: z.boolean(),
  }),
  z.strictObject({ ok: z.literal(false), message: z.string().max(10_000) }),
]) satisfies z.ZodType<BrowserTabAnswer>
/** A coding tool, whose program the Agents page installs and updates. */
const toolId = z.enum(CODING_TOOL_IDS)
const installRoute = z.enum(['official', 'npm'])
const agentFollow = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('latest') }),
  z.object({ kind: z.literal('stable') }),
  z.object({ kind: z.literal('stay'), version: z.string().min(1) }),
])
const promptId = z.enum(PROMPT_IDS)
const promptText = z.string().max(MAX_PROMPT_TEXT_LENGTH)
const skillName = z.string().min(1).max(100)
const skillText = z.strictObject({
  description: z.string().max(MAX_SKILL_DESCRIPTION_LENGTH),
  instructions: z.string().max(MAX_SKILL_INSTRUCTIONS_LENGTH),
}) satisfies z.ZodType<SkillText>
const providerText = z.string().max(10_000)
const providerUrls = z.strictObject({
  anthropic: providerText.optional(),
  responses: providerText.optional(),
}) satisfies z.ZodType<Partial<Record<WireFormat, string>>>
const keyHeader = z.enum(['bearer', 'x-api-key']) satisfies z.ZodType<KeyHeader>
const providerModels = z.array(z.string().max(1_000)).max(1_000)
const cloudPlace = z.string().trim().min(1).max(100)
const providerCloud = z
  .discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('bedrock'), region: cloudPlace }),
    z.strictObject({ kind: z.literal('vertex'), region: cloudPlace, project: cloudPlace }),
  ])
  .nullable() satisfies z.ZodType<ProviderCloud | null>
const newProvider = z.strictObject({
  name: providerText,
  presetId: z.string().max(100).nullable(),
  planId: z.string().max(100).nullable(),
  apiKey: providerText,
  keyHeader,
  urls: providerUrls,
  models: providerModels,
  cloud: providerCloud,
})
const providerChange = z.strictObject({
  name: providerText.optional(),
  presetId: z.string().max(100).nullable().optional(),
  planId: z.string().max(100).nullable().optional(),
  apiKey: providerText.optional(),
  keyHeader: keyHeader.optional(),
  urls: providerUrls.optional(),
  models: providerModels.optional(),
  cloud: providerCloud.optional(),
})
const agentModel = z.string().max(1_000).nullable()
/** The models of its provider a Claude Code agent maps Claude Code's roles to, by role. */
const modelMap = z.partialRecord(z.enum(CLAUDE_ROLES), z.string().min(1).max(1_000))
const agentEffort = z.string().min(1).max(100).nullable()
const agentExtraArgs = z.array(z.string().min(1).max(10_000)).max(1_000)
const newAgent = z.strictObject({
  harness: toolId,
  providerId: z.string().min(1).max(100),
  model: agentModel,
  name: z.string().max(1_000).nullable().optional(),
  effort: agentEffort.optional(),
  extraArgs: agentExtraArgs.optional(),
  modelMap: modelMap.optional(),
})
const agentChange = z.strictObject({
  providerId: z.string().min(1).max(100).optional(),
  name: z.string().max(1_000).nullable().optional(),
  enabled: z.boolean().optional(),
  model: agentModel.optional(),
  effort: agentEffort.optional(),
  extraArgs: agentExtraArgs.optional(),
  modelMap: modelMap.optional(),
})
/**
 * Text put on the clipboard: what is selected in a session's terminal, up to
 * its whole scrollback, or what one of its programs puts there, which
 * xterm.js takes in sequences of at most 10 million characters; an issue's
 * identifier or title; or what the About page tells of Hoot.
 */
const clipboardText = z.string().max(10_000_000)
/** A file panel's folder: a project's root, and one of its worktrees or `null` for its own folder. */
const panelFolder = [z.string().min(1), z.string().min(1).nullable()] as const
/** The path of an entry of a file panel's folder (see `src/shared/files.ts`). */
const entryPath = z.string().max(4_096)
/** The version of a file the file panel read or wrote. */
const fileVersion = z.object({ mtimeMs: z.number(), size: z.number() })
/** What the file panel saves to a file: the text of a file it opened, edited. */
const fileContent = z.string().max(2 * MAX_OPENED_FILE_BYTES)
/** What the file panel adds to its folder: a picture pasted or dropped into a document. */
const addedFile = z
  .instanceof(Uint8Array)
  .refine((bytes) => bytes.byteLength <= MAX_ADDED_FILE_BYTES)

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Runs a change to an issue, saying what went wrong instead of throwing;
 * `missing` says why there is no issue when the change returns none.
 */
function changeIssue(change: () => Issue | null, missing: string): IssueResult {
  try {
    const issue = change()
    return issue ? { ok: true, issue } : { ok: false, message: missing }
  } catch (error) {
    return { ok: false, message: errorMessage(error) }
  }
}

/** Runs a change to a routine, returning an error message instead of throwing. */
function changeRoutine(change: () => Routine | null, missing: string): RoutineResult {
  try {
    const routine = change()
    return routine ? { ok: true, routine } : { ok: false, message: missing }
  } catch (error) {
    return { ok: false, message: errorMessage(error) }
  }
}

/**
 * An issue of a project as it is saved now, which a session started for it is
 * sent, and whose worktree is named after it. Or why there is
 * none: the issue is gone, or belongs to another project or to none.
 */
function issueOfProject(
  issues: IssueStore,
  projectId: number,
  issueId: number,
): { ok: true; issue: Issue } | { ok: false; message: string } {
  let issue: Issue | null
  try {
    issue = issues.get(issueId)
  } catch (error) {
    return { ok: false, message: errorMessage(error) }
  }
  if (issue === null) return { ok: false, message: 'The issue no longer exists.' }
  if (issue.projectId !== projectId) {
    return { ok: false, message: 'The issue is no longer in this project.' }
  }
  return { ok: true, issue }
}

/**
 * The issue a worktree is for (see `worktreeIssue`), while it is one of the
 * project's; `null` for none, and for an issue of another project.
 */
function projectIssue(
  issues: IssueStore,
  projectId: number,
  issueId: number | null,
): number | null {
  if (issueId === null) return null
  return issueOfProject(issues, projectId, issueId).ok ? issueId : null
}

/**
 * The saved session whose agent merges a worktree, of those in it (see
 * `mergeWorktree`): of those whose session runs, the one opened last, with
 * that session; else the one opened last, which is to start; `null` for none.
 */
function mergingSession(
  saved: readonly SavedSessionInfo[],
  sessions: readonly SessionInfo[],
): { saved: SavedSessionInfo; running: SessionInfo | null } | null {
  const lastOpenedFirst = saved.toSorted((a, b) => b.lastOpenedAt - a.lastOpenedAt)
  for (const candidate of lastOpenedFirst) {
    const running = sessions.find(
      (session) => session.savedSessionId === candidate.id && session.status === 'running',
    )
    if (running !== undefined) return { saved: candidate, running }
  }
  const last = lastOpenedFirst[0]
  return last === undefined ? null : { saved: last, running: null }
}

/**
 * Registers handlers that accept messages only from the main window, and,
 * for the channels given a handler of their own for them, from document
 * windows (see `DocumentWindows`), which that handler answers.
 */
function trustedIpc(getWindow: () => BrowserWindow | null, documents?: DocumentWindows) {
  const trusted = (event: IpcMainInvokeEvent | IpcMainEvent) => {
    const window = getWindow()
    return window !== null && !window.isDestroyed() && event.sender === window.webContents
  }
  const handle = (
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
    forDocument?: (document: DocumentWindow, ...args: unknown[]) => unknown,
  ) => {
    ipcMain.handle(channel, (event, ...args) => {
      if (trusted(event)) return handler(event, ...args)
      const document = forDocument === undefined ? undefined : documents?.of(event.sender)
      if (document === undefined) throw new Error('Untrusted sender.')
      return forDocument!(document, ...args)
    })
  }
  const on = (
    channel: string,
    listener: (...args: unknown[]) => void,
    forDocument?: (document: DocumentWindow, ...args: unknown[]) => void,
  ) => {
    ipcMain.on(channel, (event, ...args) => {
      if (trusted(event)) {
        listener(...args)
        return
      }
      const document = forDocument === undefined ? undefined : documents?.of(event.sender)
      if (document !== undefined) forDocument!(document, ...args)
    })
  }
  const send = (channel: string, ...args: unknown[]) => {
    const window = getWindow()
    if (window && !window.isDestroyed()) window.webContents.send(channel, ...args)
  }
  return { handle, on, send }
}

/** Maximizes the window, or restores the size it had before, as its own button does. */
function toggleMaximized(window: BrowserWindow | null): void {
  if (!window) return
  if (window.isMaximized()) window.unmaximize()
  else window.maximize()
}

/**
 * Shows a file or folder in Finder (File Explorer on Windows), or the nearest
 * of its folders that can be seen, as once it is gone or when the one it is
 * in cannot be read: the system shows nothing at all for what it cannot find.
 */
async function showInFileManager(location: string): Promise<void> {
  let target = location
  // A symbolic link is there even when it leads nowhere.
  while (
    (await fs.promises.lstat(target).catch(() => null)) === null &&
    path.dirname(target) !== target
  ) {
    target = path.dirname(target)
  }
  shell.showItemInFolder(target)
}

/**
 * The messages the window can send while the database cannot be opened: it
 * learns why, and can show the file in Finder (File Explorer on Windows) or
 * quit.
 */
export function registerDatabaseErrorIpc(options: {
  getWindow(): BrowserWindow | null
  databasePath: string
  message: string
}): void {
  const { handle, on } = trustedIpc(options.getWindow)
  handle(IpcChannel.getStartupState, (): StartupState => ({
    kind: 'database-error',
    message: options.message,
    path: options.databasePath,
  }))
  on(IpcChannel.revealDatabase, () => void showInFileManager(options.databasePath))
  on(IpcChannel.quit, () => app.quit())
  // The window's own buttons, which the page draws on Windows.
  on(IpcChannel.minimizeWindow, () => options.getWindow()?.minimize())
  on(IpcChannel.toggleMaximizeWindow, () => toggleMaximized(options.getWindow()))
  on(IpcChannel.closeWindow, () => options.getWindow()?.close())
}

/** An id, if there is one, as a list of ids. */
function given(id: number | null | undefined): number[] {
  return id === null || id === undefined ? [] : [id]
}

/** Two ids in the order SQLite sorts them in, which the stores sort ties by. */
function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Chats in the order of the Chats tab, as each computer lists its own: last opened first. */
function byLastOpened(a: ChatInfo, b: ChatInfo): number {
  return b.lastOpenedAt - a.lastOpenedAt || b.createdAt - a.createdAt || compareIds(a.id, b.id)
}

/** Archived chats and saved sessions in the order of the Archive page: last archived first. */
function byLastArchived(a: ArchivedSessionInfo, b: ArchivedSessionInfo): number {
  return b.archivedAt - a.archivedAt || b.createdAt - a.createdAt || compareIds(a.id, b.id)
}

/** Opens a web address a page asks to open in the default browser; nothing else. */
function openExternalLink(value: unknown): void {
  const link = typeof value === 'string' ? browserLink(value) : null
  if (link === null) return
  shell.openExternal(link).catch((error: unknown) => {
    console.error(`Could not open ${link}:`, error)
  })
}

/** What a call of the Tasks page's chat came to, or what went wrong, in words. */
async function chatResult<T>(call: () => Promise<T>): Promise<ChatResult<T>> {
  try {
    return { ok: true, value: await call() }
  } catch (error) {
    return { ok: false, message: errorMessage(error) }
  }
}

export function registerIpc(deps: IpcDependencies): void {
  const { handle, on, send } = trustedIpc(deps.getWindow, deps.documents)

  /**
   * The sizes of this computer's sessions' terminals, as the windows showing
   * them have room for: this computer's window, as `WINDOW`, and those of
   * the computers connected to it, each a viewer of its own.
   */
  const sizes = new SessionSizes()
  const WINDOW = 'window'

  /** Tells every window that may show a session the size its terminal has now. */
  const tellSize = (id: string, size: TerminalSize) => {
    send(IpcChannel.sessionResized, id, size.cols, size.rows)
    if (deps.sessions.knows(id)) deps.remote.broadcast('sessionResized', id, size.cols, size.rows)
  }

  /**
   * A viewer shows one of this computer's sessions and has room for `cols`
   * and `rows`: the session's terminal takes the smallest size its viewers
   * have room for, which each of them is told, the one with more room too.
   */
  const viewSession = (id: string, viewer: string, cols: number, rows: number) => {
    sizes.want(id, viewer, { cols, rows })
    const size = sizes.sizeOf(id)
    if (size === undefined) return
    // Also when it stays the same: the process of one that was starting
    // until now did not take it.
    deps.sessions.resize(id, size.cols, size.rows)
    tellSize(id, size)
  }

  /** A viewer no longer shows one of this computer's sessions. */
  const leaveSession = (id: string, viewer: string) => {
    const size = sizes.leave(id, viewer)
    if (size === null) return
    deps.sessions.resize(id, size.cols, size.rows)
    tellSize(id, size)
  }

  /** A viewer shows none of this computer's sessions any more. */
  const viewerLeft = (viewer: string) => {
    for (const [id, size] of sizes.leaveAll(viewer)) {
      deps.sessions.resize(id, size.cols, size.rows)
      tellSize(id, size)
    }
  }

  // A window that loads, as after it reloaded, shows no session yet.
  handle(IpcChannel.getStartupState, (): StartupState => {
    viewerLeft(WINDOW)
    deps.remote.computers.leaveSessions()
    return { kind: 'ready' }
  })

  handle(IpcChannel.listProjects, () => deps.projects.list())

  /** Adds a folder that is ready to be a project: to the list, and its worktrees. */
  const addProjectRoot = (root: string): AddProjectResult => {
    const { added, project } = deps.projects.add(root)
    if (!added) return { kind: 'duplicate', project }
    deps.worktrees.addProject(project.root)
    deps.projectFolders.addProject(project.root)
    send(IpcChannel.projectsChanged, deps.projects.list())
    deps.remote.projectsChanged()
    return { kind: 'added', project }
  }

  /** What adding a folder comes to: added, or what the confirmation must say first. */
  const inspectProjectFolder = async (directory: string): Promise<AddProjectResult> => {
    const inspection = await deps.inspectProjectFolder(directory)
    switch (inspection.kind) {
      case 'ready':
        return addProjectRoot(inspection.root)
      case 'needs-init':
        return {
          kind: 'needs-init',
          folder: inspection.folder,
          fileCount: inspection.fileCount,
          hasGitignore: inspection.hasGitignore,
        }
      case 'needs-first-commit':
        return {
          kind: 'needs-first-commit',
          folder: inspection.folder,
          fileCount: inspection.fileCount,
          hasGitignore: inspection.hasGitignore,
        }
      case 'bare':
        return { kind: 'bare', path: directory }
      case 'unknown-main-worktree':
        return { kind: 'unknown-main-worktree', path: directory }
      case 'error':
        return { kind: 'error', message: inspection.message }
    }
  }

  handle(IpcChannel.addProject, async (): Promise<AddProjectResult> => {
    const window = deps.getWindow()
    const options: Electron.OpenDialogOptions = {
      title: 'Add Project',
      buttonLabel: 'Add Project',
      properties: ['openDirectory', 'createDirectory'],
    }
    const selection = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    const directory = selection.filePaths[0]
    if (selection.canceled || !directory) return { kind: 'cancelled' }
    return inspectProjectFolder(directory)
  })

  handle(IpcChannel.addProjectConfirmed, async (_event, value): Promise<AddProjectResult> => {
    const parsed = addProjectConfirmation.safeParse(value)
    if (!parsed.success) return { kind: 'error', message: 'Invalid request.' }
    const { folder, mode } = parsed.data
    // What was confirmed may have changed since, as by a commit made meanwhile.
    const inspection = await deps.inspectProjectFolder(folder)
    const expected = mode === 'init' ? 'needs-init' : 'needs-first-commit'
    if (inspection.kind !== expected) {
      return {
        kind: 'error',
        message:
          inspection.kind === 'error'
            ? inspection.message
            : 'The folder changed since Hoot asked; add it again.',
      }
    }
    const result = await deps.initializeProject(folder, mode)
    if (!result.ok) return { kind: 'error', message: result.message }
    return addProjectRoot(result.root)
  })

  handle(IpcChannel.removeProject, (_event, value) => {
    const parsed = projectRoot.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid project.' }
    const root = parsed.data
    // Also a session in one of its worktrees.
    if (deps.sessions.isRunningIn(root)) {
      return {
        ok: false,
        message: 'Close the running sessions of this project before removing it.',
      }
    }
    deps.projects.remove(root)
    // Added again, it is expanded in the sidebar.
    deps.sidebar.retainProjects(deps.projects.list().map((project) => project.id))
    // Its worktrees, their files and branches stay as they are, and so does
    // its own folder; its saved sessions stay for when it is added again.
    deps.worktrees.removeProject(root)
    deps.projectFolders.removeProject(root)
    // Removing a project closes its sessions, which have all ended.
    deps.sessions.forgetProject(root)
    send(IpcChannel.projectsChanged, deps.projects.list())
    deps.remote.projectsChanged()
    return { ok: true }
  })

  on(IpcChannel.reorderProjects, (ids) => {
    const parsed = z.array(rowId).safeParse(ids)
    if (!parsed.success) return
    deps.projects.reorder(parsed.data)
    send(IpcChannel.projectsChanged, deps.projects.list())
    deps.remote.projectsChanged()
  })

  handle(IpcChannel.getTools, () => deps.tools.settledState())
  deps.tools.on('changed', (state) => send(IpcChannel.toolsChanged, state))

  handle(IpcChannel.getAgents, () => deps.agents.getState())
  on(IpcChannel.enterAgentsPage, () => deps.agents.openPage())
  on(IpcChannel.detectAgents, () => void deps.agents.detect())
  on(IpcChannel.readAgentModels, (id) => {
    const parsed = toolId.safeParse(id)
    if (parsed.success) deps.agents.readModels(parsed.data)
  })
  deps.agents.on('changed', (state) => send(IpcChannel.agentsChanged, state))
  on(IpcChannel.installAgent, (id, route) => {
    const parsed = z.tuple([toolId, installRoute.optional()]).safeParse([id, route])
    if (parsed.success) deps.agents.install(...parsed.data)
  })
  on(IpcChannel.updateAgent, (id) => {
    const parsed = toolId.safeParse(id)
    if (parsed.success) deps.agents.update(parsed.data)
  })
  on(IpcChannel.updateAllAgents, () => deps.agents.updateAll())
  on(IpcChannel.cancelAgentOperation, (id) => {
    const parsed = toolId.safeParse(id)
    if (parsed.success) deps.agents.cancel(parsed.data)
  })
  on(IpcChannel.setAgentFollow, (id, follow) => {
    const parsed = z.tuple([toolId, agentFollow]).safeParse([id, follow])
    if (parsed.success) deps.agents.setFollow(...parsed.data)
  })
  on(IpcChannel.restoreAgent, (id) => {
    const parsed = toolId.safeParse(id)
    if (parsed.success) deps.agents.restore(parsed.data)
  })
  on(IpcChannel.uninstallAgent, (id, file) => {
    const parsed = z.tuple([toolId, z.string().min(1)]).safeParse([id, file])
    if (parsed.success) deps.agents.uninstall(...parsed.data)
  })
  on(IpcChannel.retryAgentOperation, (id) => {
    const parsed = toolId.safeParse(id)
    if (parsed.success) deps.agents.retry(parsed.data)
  })

  handle(IpcChannel.getLaunchSettings, () => deps.launchSettings.all())
  on(IpcChannel.setDefaultAgent, (id) => {
    const parsed = agentId.nullable().safeParse(id)
    if (parsed.success) deps.launchSettings.setDefaultAgent(parsed.data)
  })
  on(IpcChannel.setYoloMode, (value) => {
    const parsed = z.boolean().safeParse(value)
    if (parsed.success) deps.launchSettings.setYoloMode(parsed.data)
  })
  on(IpcChannel.setHarnessOrder, (order) => {
    const parsed = z.array(toolId).safeParse(order)
    if (parsed.success) deps.launchSettings.setHarnessOrder(parsed.data)
  })
  deps.launchSettings.on('changed', (settings) => send(IpcChannel.launchSettingsChanged, settings))

  handle(IpcChannel.getProviders, () => deps.providers.getState())
  deps.providers.on('changed', (state) => send(IpcChannel.providersChanged, state))
  handle(IpcChannel.getModelCatalogs, () => deps.models.catalogs())
  deps.models.on('changed', (catalogs) => send(IpcChannel.modelCatalogsChanged, catalogs))
  handle(IpcChannel.addProvider, (_event, value) => {
    const parsed = newProvider.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid provider.' }
    return deps.providers.addProvider(parsed.data)
  })
  handle(IpcChannel.updateProvider, (_event, ...args) => {
    const parsed = z.tuple([agentId, providerChange]).safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid provider.' }
    return deps.providers.updateProvider(...parsed.data)
  })
  handle(IpcChannel.removeProvider, (_event, value) => {
    const parsed = agentId.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid provider.' }
    return deps.providers.removeProvider(parsed.data)
  })
  handle(IpcChannel.makeAgent, (_event, value) => {
    const parsed = newAgent.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid agent.' }
    return deps.providers.addAgent(parsed.data)
  })
  on(IpcChannel.changeAgent, (...args) => {
    const parsed = z.tuple([agentId, agentChange]).safeParse(args)
    if (parsed.success) deps.providers.updateAgent(...parsed.data)
  })
  on(IpcChannel.deleteAgent, (value) => {
    const parsed = agentId.safeParse(value)
    if (parsed.success) deps.providers.removeAgent(parsed.data)
  })

  /**
   * What a new chat or saved session of an agent is made with, by the agent's
   * id: its harness, and the provider and model it runs on. `null` for an
   * agent that is gone, or whose provider is gone or cannot run it.
   */
  const chatAgentOf = (id: string): ChatAgent | null => {
    const agent = deps.providers.agent(id)
    if (agent === undefined) return null
    const provider = deps.providers.provider(agent.providerId)
    if (provider === undefined || !canRun(provider, agent.harness)) return null
    return { toolId: agent.harness, providerId: provider.id, model: agent.model, agentId: agent.id }
  }

  /**
   * What the agent of a chat or saved session starts with: the provider it
   * runs on, which it keeps, or with that gone, its agent's own
   * configuration; its model, else its agent's; and its agent's effort
   * level and extra arguments, while that agent is there.
   */
  const preparedAgent = (prepared: PreparedChatSession): AgentLaunch => {
    const agent = prepared.agentId === null ? undefined : deps.providers.agent(prepared.agentId)
    const provider =
      prepared.providerId === null ? null : (deps.providers.provider(prepared.providerId) ?? null)
    const catalogs = deps.models.catalogs()
    const model = prepared.model ?? agent?.model ?? null
    return {
      settings: {
        enabled: true,
        model,
        effort: agent?.effort ?? null,
        extraArgs: agent?.extraArgs ?? [],
      },
      provider,
      // Its agent's, of the models the provider it keeps offers.
      modelMap:
        agent === undefined || provider === null
          ? {}
          : modelMapOn(agent.modelMap, provider, catalogs),
      // By its agent's model, which a pick with `/model` leaves as it is.
      leavesRoles:
        provider !== null &&
        leavesRolesToClaude(provider, agent === undefined ? model : agent.model, catalogs),
    }
  }

  /**
   * What the agent of a session that is no chat's starts with, by the agent's
   * id, which must be of the session's tool; `null` for a Terminal session.
   */
  const requestedAgent = (
    tool: CodingToolId | 'shell',
    id: string | null | undefined,
  ): AgentLaunch | null | 'invalid' => {
    if (tool === 'shell') return null
    const agent = id === null || id === undefined ? undefined : deps.providers.agent(id)
    if (agent === undefined || agent.harness !== tool) return 'invalid'
    const provider = deps.providers.provider(agent.providerId)
    if (provider === undefined || !canRun(provider, tool)) return 'invalid'
    return {
      settings: {
        enabled: true,
        model: agent.model,
        effort: agent.effort,
        extraArgs: agent.extraArgs,
      },
      provider,
      modelMap: agent.modelMap,
      leavesRoles: leavesRolesToClaude(provider, agent.model, deps.models.catalogs()),
    }
  }

  handle(IpcChannel.getWindowState, (): WindowState => ({
    sidebarOpen: deps.sidebar.open,
    sidebarWidth: deps.sidebar.width,
    sidebarTab: deps.sidebar.tab,
    sidebarProject: deps.sidebar.project,
    collapsedProjects: deps.sidebar.collapsedProjects,
    collapsedComputers: deps.sidebar.collapsedComputers,
    filePanel: deps.filePanel.layout,
    autoStartLimit: deps.autoStart.limit,
    fullScreen: deps.getWindow()?.isFullScreen() ?? false,
    focused: deps.getWindow()?.isFocused() ?? false,
  }))
  // The window's own buttons, which the page draws on Windows; a document
  // window's page draws them too.
  on(
    IpcChannel.minimizeWindow,
    () => deps.getWindow()?.minimize(),
    (document) => document.window.minimize(),
  )
  on(
    IpcChannel.toggleMaximizeWindow,
    () => toggleMaximized(deps.getWindow()),
    (document) => toggleMaximized(document.window),
  )
  on(
    IpcChannel.closeWindow,
    () => deps.getWindow()?.close(),
    (document) => document.window.close(),
  )
  on(IpcChannel.setSidebarOpen, (open) => {
    const parsed = z.boolean().safeParse(open)
    if (parsed.success) deps.sidebar.setOpen(parsed.data)
  })
  on(IpcChannel.setSidebarWidth, (width) => {
    const parsed = z.number().safeParse(width)
    if (parsed.success) deps.sidebar.setWidth(parsed.data)
  })
  on(IpcChannel.setSidebarTab, (tab) => {
    const parsed = z.enum(SIDEBAR_TABS).safeParse(tab)
    if (parsed.success) deps.sidebar.setTab(parsed.data)
  })
  on(IpcChannel.setSidebarProject, (root) => {
    const parsed = projectRoot.safeParse(root)
    if (parsed.success) deps.sidebar.setProject(parsed.data)
  })
  on(IpcChannel.setFilePanelOpen, (open) => {
    const parsed = z.boolean().safeParse(open)
    if (parsed.success) deps.filePanel.setOpen(parsed.data)
  })
  on(IpcChannel.setFileTreeWidth, (width) => {
    const parsed = z.number().safeParse(width)
    if (parsed.success) deps.filePanel.setTreeWidth(parsed.data)
  })
  on(IpcChannel.setProjectExpanded, (...args) => {
    const parsed = z.tuple([rowId, z.boolean()]).safeParse(args)
    if (!parsed.success) return
    const [id, expanded] = parsed.data
    // Only a project in the list is kept collapsed.
    if (!expanded && !deps.projects.list().some((project) => project.id === id)) return
    deps.sidebar.setProjectCollapsed(id, !expanded)
  })
  on(IpcChannel.setComputerExpanded, (...args) => {
    const parsed = z.tuple([computerId, z.boolean()]).safeParse(args)
    if (!parsed.success) return
    const [id, expanded] = parsed.data
    // Only a computer that was added is kept collapsed.
    if (!expanded && !deps.remote.getState().computers.some((computer) => computer.id === id)) {
      return
    }
    deps.sidebar.setComputerCollapsed(id, !expanded)
  })

  handle(IpcChannel.getAppearance, () => deps.appearance.appearance)
  on(IpcChannel.setAppearance, (appearance) => {
    const parsed = z.enum(APPEARANCES).safeParse(appearance)
    if (parsed.success) deps.appearance.select(parsed.data)
  })
  deps.appearance.on('changed', (appearance) => send(IpcChannel.appearanceChanged, appearance))

  handle(IpcChannel.getBuiltins, () => deps.builtins.all())
  on(IpcChannel.setPrompt, (...args) => {
    const parsed = z.tuple([promptId, promptText]).safeParse(args)
    if (parsed.success) deps.builtins.setPrompt(...parsed.data)
  })
  on(IpcChannel.setSkill, (...args) => {
    const parsed = z.tuple([skillName, skillText]).safeParse(args)
    if (parsed.success) deps.builtins.setSkill(...parsed.data)
  })
  on(IpcChannel.setSkillInstalled, (...args) => {
    const parsed = z.tuple([skillName, z.boolean()]).safeParse(args)
    if (parsed.success) deps.builtins.setSkillInstalled(...parsed.data)
  })

  /** The other computers this one connects to, and what the window shows of their projects. */
  const { computers } = deps.remote

  /**
   * The other computer whose session the window means, unless it is one of
   * this computer's own: which it is when both would have it.
   */
  const remoteSession = (id: string) =>
    deps.sessions.knows(id) ? undefined : computers.ofSession(id)

  /** The other computer whose saved session the window means, unless it is one of this one's. */
  const remoteSavedSession = (id: string) =>
    deps.chats.get(id) === undefined ? computers.ofSavedSession(id) : undefined

  /** Why a request about another computer's project failed: the computer was removed. */
  const NOT_ADDED = 'The computer is no longer added.'

  handle(IpcChannel.listSessions, async () => {
    await deps.sessionHost?.ready
    return [...deps.sessions.list(), ...computers.sessions()]
  })

  handle(IpcChannel.getSessionSnapshot, async (_event, value) => {
    const parsed = sessionId.safeParse(value)
    if (!parsed.success) return null
    const remote = remoteSession(parsed.data)
    if (remote) return remote.sessionSnapshot(parsed.data)
    await deps.sessionHost?.ready
    return deps.sessions.getSnapshot(parsed.data)
  })

  on(IpcChannel.setSessionCustomName, (...args) => {
    const parsed = z.tuple([sessionId, z.string().max(10_000).nullable()]).safeParse(args)
    if (!parsed.success) return
    const remote = remoteSession(parsed.data[0])
    if (remote) remote.renameSession(...parsed.data)
    else deps.sessions.setCustomName(...parsed.data)
  })

  on(IpcChannel.noteSessionUnread, (...args) => {
    const parsed = z.tuple([sessionId, z.boolean()]).safeParse(args)
    // Another computer's window shows what is new to the user there.
    if (parsed.success) deps.sessions.noteUnread(...parsed.data)
  })

  handle(IpcChannel.getSessionHostStatus, async (): Promise<SessionHostStatus> => {
    await deps.sessionHost?.ready
    return (
      deps.sessionHost?.getStatus() ?? {
        running: false,
        pid: null,
        appVersion: null,
        outdated: false,
        runningSessions: deps.sessions.runningCount(),
        totalSessions: deps.sessions.totalCount(),
      }
    )
  })

  handle(IpcChannel.stopAllSessions, async () => {
    await deps.sessionHost?.ready
    if (deps.sessionHost) await deps.sessionHost.stopAllSessions()
    else await deps.sessions.endAll()
  })

  handle(IpcChannel.restartSessionHost, async () => {
    await deps.sessionHost?.ready
    if (deps.sessionHost) await deps.sessionHost.restart()
    else await deps.sessions.endAll()
  })

  deps.sessionHost?.onStatusChanged((status) => send(IpcChannel.sessionHostStatusChanged, status))

  /** This computer's chats and the other computers', as the Chats tab lists them. */
  const allChats = (own: ChatInfo[] = deps.chats.list()): ChatInfo[] =>
    [...own, ...computers.chats()].toSorted(byLastOpened)

  /** The other computer whose chat the window means, unless it is one of this computer's own. */
  const remoteChat = (id: string) =>
    deps.chats.get(id) === undefined ? computers.ofChat(id) : undefined

  /**
   * The other computer whose chat or saved session the window means, archived
   * or not, unless it is one of this computer's own.
   */
  const remoteRecord = (id: string) =>
    deps.chats.get(id) === undefined ? computers.ofRecord(id) : undefined

  /** Makes a chat of an agent, by its id, as the window or another computer asks. */
  const createChat = async (id: string): Promise<CreateChatResult> => {
    const agent = chatAgentOf(id)
    if (agent === null) return { ok: false, message: 'The agent no longer exists.' }
    try {
      return { ok: true, chat: await deps.chats.create(agent) }
    } catch (error) {
      return { ok: false, message: `Could not make the chat's folder: ${errorMessage(error)}` }
    }
  }

  handle(IpcChannel.listChats, () => allChats())

  handle(IpcChannel.createChat, async (_event, ...args): Promise<CreateChatResult> => {
    const parsed = z.tuple([agentId, computerId.optional()]).safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid agent.' }
    const [id, computer] = parsed.data
    if (computer === undefined) return createChat(id)
    // One of the agents of the other computer, where the chat is made.
    const there = computers.byId(computer)
    return there ? there.createChat(id) : { ok: false, message: NOT_ADDED }
  })

  on(IpcChannel.renameChat, (...args) => {
    const parsed = z.tuple([sessionId, z.string().max(10_000)]).safeParse(args)
    if (!parsed.success) return
    const remote = remoteChat(parsed.data[0])
    if (remote) remote.renameChat(...parsed.data)
    else deps.chats.rename(...parsed.data)
  })

  on(IpcChannel.setChatTitle, (...args) => {
    const parsed = z.tuple([sessionId, z.string().max(10_000)]).safeParse(args)
    if (!parsed.success) return
    const remote = remoteChat(parsed.data[0])
    if (remote) remote.setChatTitle(...parsed.data)
    else deps.chats.setTitle(...parsed.data)
  })

  deps.chats.on('changed', (chats) => send(IpcChannel.chatsChanged, allChats(chats)))
  computers.on('chats-changed', () => send(IpcChannel.chatsChanged, allChats()))

  /**
   * Why a session cannot start in a project's own folder as it is now, which
   * the window then shows: it is gone. `null` when it can.
   */
  const projectFolderProblem = async (root: string): Promise<string | null> => {
    const folder = await deps.projectFolders.current(root)
    if (folder === null) return 'The project is not in the list.'
    return folder.missing ? `The project folder is missing: ${root}` : null
  }

  /**
   * Deletes a chat, or a saved session for `saved`: its sessions close
   * first, also any that started since the window closed those it showed.
   * One that is gone already needs nothing more.
   */
  const deleteChat = async (value: unknown, saved: boolean): Promise<DeleteChatResult> => {
    const parsed = sessionId.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const id = parsed.data
    const found = deps.chats.get(id)
    if (!found) return { ok: true }
    if ((found.projectRoot !== null) !== saved) return { ok: false, message: 'Invalid request.' }
    try {
      await deps.sessions.closeOf(id)
      await deps.chats.delete(id)
      return { ok: true }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  }

  handle(IpcChannel.deleteChat, (_event, value) => {
    const parsed = sessionId.safeParse(value)
    const remote = parsed.success ? remoteRecord(parsed.data) : undefined
    return remote ? remote.deleteChat(parsed.data!) : deleteChat(value, false)
  })

  handle(IpcChannel.listSavedSessions, () => [
    ...deps.chats.listSavedSessions(),
    ...computers.savedSessions(),
  ])

  /**
   * Makes a saved session of an agent, by its id, in a project's own folder,
   * for a worktree of `null`, or in one of its worktrees, as the window or
   * another computer asks.
   */
  const createSavedSession = async (
    root: string,
    worktreePath: string | null,
    id: string,
  ): Promise<CreateSavedSessionResult> => {
    if (!deps.projects.find(root)) return { ok: false, message: 'The project is not in the list.' }
    const agent = chatAgentOf(id)
    if (agent === null) return { ok: false, message: 'The agent no longer exists.' }
    if (worktreePath === null) {
      // As it is now: a project folder gone since its menu showed cannot start a session.
      const problem = await projectFolderProblem(root)
      if (problem !== null) return { ok: false, message: problem }
      return { ok: true, session: deps.chats.createSavedSession(root, null, agent) }
    }
    // As it is now: a worktree deleted or missing since its row showed cannot start a session.
    const worktree = await deps.worktrees.currentWorktree(root, worktreePath)
    if (!worktree) {
      return { ok: false, message: `The worktree no longer exists: ${worktreePath}` }
    }
    if (worktree.missing) {
      return { ok: false, message: `The folder of the worktree is missing: ${worktreePath}` }
    }
    return { ok: true, session: deps.chats.createSavedSession(root, worktreePath, agent) }
  }

  handle(
    IpcChannel.createSavedSession,
    async (_event, ...args): Promise<CreateSavedSessionResult> => {
      const parsed = savedSessionArguments.safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid request.' }
      const [root] = parsed.data
      if (isRemotePath(root)) {
        const computer = computers.ofPath(root)
        return computer
          ? computer.createSavedSession(...parsed.data)
          : { ok: false, message: NOT_ADDED }
      }
      return createSavedSession(...parsed.data)
    },
  )

  on(IpcChannel.renameSavedSession, (...args) => {
    const parsed = z.tuple([sessionId, z.string().max(10_000)]).safeParse(args)
    if (!parsed.success) return
    const remote = remoteSavedSession(parsed.data[0])
    if (remote) remote.renameSavedSession(...parsed.data)
    else deps.chats.rename(...parsed.data)
  })

  on(IpcChannel.setSavedSessionTitle, (...args) => {
    const parsed = z.tuple([sessionId, z.string().max(10_000)]).safeParse(args)
    if (!parsed.success) return
    const remote = remoteSavedSession(parsed.data[0])
    if (remote) remote.setSavedSessionTitle(...parsed.data)
    else deps.chats.setTitle(...parsed.data)
  })

  handle(IpcChannel.deleteSavedSession, (_event, value) => {
    const parsed = sessionId.safeParse(value)
    // Also one archived there.
    const remote = parsed.success ? remoteRecord(parsed.data) : undefined
    return remote ? remote.deleteSavedSession(parsed.data!) : deleteChat(value, true)
  })

  /** This computer's saved sessions, and the other computers', as the window shows them. */
  const sendSavedSessions = (own: SavedSessionInfo[]) =>
    send(IpcChannel.savedSessionsChanged, [...own, ...computers.savedSessions()])
  deps.chats.on('saved-changed', sendSavedSessions)
  computers.on('saved-sessions-changed', () => sendSavedSessions(deps.chats.listSavedSessions()))

  /**
   * Archives a chat or saved session, as the window or another computer
   * asks: its sessions close first, as when it is deleted; one that is
   * archived already needs nothing more, and one that went as they closed,
   * or before, is not archived.
   */
  const archiveChat = async (id: string): Promise<ArchiveChatResult> => {
    try {
      await deps.sessions.closeOf(id)
      return { ok: true, archived: await deps.chats.archive(id) }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  }

  /** Brings an archived chat or saved session back to the sidebar. */
  const unarchiveChat = async (id: string): Promise<UnarchiveChatResult> => {
    try {
      await deps.chats.unarchive(id)
      return { ok: true }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  }

  handle(IpcChannel.archiveSession, async (_event, value): Promise<ArchiveChatResult> => {
    const parsed = sessionId.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const remote = remoteRecord(parsed.data)
    return remote ? remote.archiveSession(parsed.data) : archiveChat(parsed.data)
  })

  handle(IpcChannel.unarchiveSession, async (_event, value): Promise<UnarchiveChatResult> => {
    const parsed = sessionId.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const remote = remoteRecord(parsed.data)
    return remote ? remote.unarchiveSession(parsed.data) : unarchiveChat(parsed.data)
  })

  /** This computer's archived chats and saved sessions and the other computers', as the Archive page shows them. */
  const allArchived = (own: ArchivedSessionInfo[] = deps.chats.listArchived()) =>
    [...own, ...computers.archived()].toSorted(byLastArchived)

  handle(IpcChannel.listArchivedSessions, () => allArchived())

  deps.chats.on('archived-changed', (sessions) =>
    send(IpcChannel.archivedSessionsChanged, allArchived(sessions)),
  )
  computers.on('archived-changed', () => send(IpcChannel.archivedSessionsChanged, allArchived()))

  /** Starts a session as the window or another computer asks, once checked. */
  const startSession = async (request: StartSessionRequest): Promise<StartSessionResult> => {
    // Not before Hoot took in the background host's sessions: a session
    // started meanwhile would start a host of its own beside it.
    if (request.chatId !== undefined && request.chatId !== null) {
      const chat = deps.chats.get(request.chatId)
      if (
        !chat ||
        chat.projectRoot !== null ||
        chat.toolId !== request.toolId ||
        request.worktreePath !== null ||
        request.issueId !== null ||
        (request.savedSessionId !== undefined && request.savedSessionId !== null)
      ) {
        return { ok: false, message: 'Invalid session request.' }
      }
      // A session of it the window closed may still be ending: a chat runs
      // one agent at a time, and the next starts once the last has ended.
      await deps.sessions.closeOf(chat.id)
      let prepared
      try {
        prepared = await deps.chats.prepareSession(chat.id)
      } catch (error) {
        return { ok: false, message: `Could not make the chat's folder: ${errorMessage(error)}` }
      }
      if (!prepared) return { ok: false, message: 'The chat no longer exists.' }
      try {
        const session = await deps.sessions.start(
          { ...request, projectRoot: prepared.folder },
          null,
          prepared.launch,
          preparedAgent(prepared),
        )
        // The chat was opened: it goes to the top of Chats.
        deps.chats.opened(chat.id)
        return { ok: true, session }
      } catch (error) {
        if (error instanceof SessionError) return { ok: false, message: error.message }
        throw error
      }
    }
    if (request.savedSessionId !== undefined && request.savedSessionId !== null) {
      const saved = deps.chats.get(request.savedSessionId)
      if (
        !saved ||
        saved.projectRoot === null ||
        saved.projectRoot !== request.projectRoot ||
        saved.worktreePath !== request.worktreePath ||
        saved.toolId !== request.toolId ||
        request.issueId !== null ||
        (request.chatId !== undefined && request.chatId !== null)
      ) {
        return { ok: false, message: 'Invalid session request.' }
      }
      if (!deps.projects.find(request.projectRoot)) {
        return { ok: false, message: 'The project is not in the list.' }
      }
      if (saved.worktreePath === null) {
        // One whose project folder is gone, as when it was renamed, stays but
        // does not start; Hoot says why, and starts it once it is back.
        const problem = await projectFolderProblem(saved.projectRoot)
        if (problem !== null) return { ok: false, message: problem }
      } else {
        // A session whose worktree is gone, or was deleted outside Hoot, stays
        // but does not start; Hoot says why.
        const worktree = await deps.worktrees.currentWorktree(saved.projectRoot, saved.worktreePath)
        if (!worktree) {
          return { ok: false, message: `The worktree no longer exists: ${saved.worktreePath}` }
        }
        if (worktree.missing) {
          return {
            ok: false,
            message: `The folder of the worktree is missing: ${saved.worktreePath}`,
          }
        }
      }
      // Once a session of it the window closed has ended, as for a chat.
      await deps.sessions.closeOf(saved.id)
      let prepared
      try {
        prepared = await deps.chats.prepareSession(saved.id)
      } catch (error) {
        return { ok: false, message: `Could not open the worktree: ${errorMessage(error)}` }
      }
      if (!prepared) return { ok: false, message: 'The saved session no longer exists.' }
      try {
        const session = await deps.sessions.start(
          request,
          null,
          prepared.launch,
          preparedAgent(prepared),
        )
        // Opening it again does not move its row: saved sessions stay in the
        // order they were made.
        deps.chats.opened(saved.id)
        return { ok: true, session }
      } catch (error) {
        if (error instanceof SessionError) return { ok: false, message: error.message }
        throw error
      }
    }
    const project = deps.projects.find(request.projectRoot)
    if (!project) {
      return { ok: false, message: 'The project is not in the list.' }
    }
    const agent = requestedAgent(request.toolId, request.agentId)
    if (agent === 'invalid') return { ok: false, message: 'The agent no longer exists.' }
    let saved: Issue | null = null
    if (request.issueId !== null) {
      // Only Claude Code is sent issues, in one of the project's worktrees.
      if (request.toolId !== 'claude' || request.worktreePath === null) {
        return { ok: false, message: 'Invalid session request.' }
      }
      const found = issueOfProject(deps.issues, project.id, request.issueId)
      if (!found.ok) return found
      saved = found.issue
    }
    let issue: SentIssue | null = null
    if (request.worktreePath !== null) {
      // As it is now, which the sidebar then shows: it may be gone or missing since it last did.
      const worktree = await deps.worktrees.currentWorktree(
        request.projectRoot,
        request.worktreePath,
      )
      if (!worktree) {
        return { ok: false, message: `The worktree no longer exists: ${request.worktreePath}` }
      }
      if (worktree.missing) {
        return {
          ok: false,
          message: `The folder of the worktree is missing: ${request.worktreePath}`,
        }
      }
      if (saved !== null) {
        // The first message names the branch the worktree has checked out.
        if (worktree.branch === null) {
          return {
            ok: false,
            message: `The worktree has no branch checked out: ${request.worktreePath}`,
          }
        }
        const { prompt } = request
        let description: string
        try {
          description = await givenIssueMedia(
            saved.description,
            request.worktreePath,
            deps.issueMedia,
          )
        } catch (error) {
          return { ok: false, message: errorMessage(error) }
        }
        issue = {
          title: saved.title,
          description,
          branch: worktree.branch,
          firstMessage: prompt === undefined ? plainFirstMessage : () => prompt,
        }
      }
    }
    try {
      const session = await deps.sessions.start(request, issue, null, agent)
      return { ok: true, session }
    } catch (error) {
      if (error instanceof SessionError) return { ok: false, message: error.message }
      throw error
    }
  }

  /** The sessions this window asked to start, as they start: it has them already. */
  const startedByWindow = new Set<string>()
  handle(IpcChannel.startSession, async (_event, value): Promise<StartSessionResult> => {
    const parsed = startSessionRequest.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid session request.' }
    const { id, projectRoot: root } = parsed.data
    if (isRemotePath(root)) {
      const computer = computers.ofPath(root)
      return computer ? computer.startSession(parsed.data) : { ok: false, message: NOT_ADDED }
    }
    // Not of another start of it, which the session manager refuses.
    if (startedByWindow.has(id)) return { ok: false, message: 'The session is starting.' }
    startedByWindow.add(id)
    try {
      return await startSession(parsed.data)
    } finally {
      startedByWindow.delete(id)
    }
  })

  on(IpcChannel.answerSessionStart, (...args) => {
    const parsed = z.tuple([z.string().min(1).max(100), sessionStartAnswer]).safeParse(args)
    if (parsed.success) deps.sessionStarts.answer(...parsed.data)
  })

  on(IpcChannel.answerBrowserTab, (...args) => {
    const parsed = z.tuple([z.string().min(1).max(100), browserTabAnswer]).safeParse(args)
    if (parsed.success) deps.browserPages.answer(...parsed.data)
  })

  handle(IpcChannel.closeSession, async (_event, value) => {
    const parsed = sessionId.safeParse(value)
    if (!parsed.success) return
    const remote = remoteSession(parsed.data)
    if (remote) await remote.closeSession(parsed.data)
    else await deps.sessions.close(parsed.data)
  })

  on(IpcChannel.writeSession, (...args) => {
    const parsed = writeArguments.safeParse(args)
    if (!parsed.success) return
    const [id, data, binary] = parsed.data
    const remote = remoteSession(id)
    if (remote) remote.writeSession(id, data, binary === true)
    else deps.sessions.write(id, data, binary === true)
  })

  on(IpcChannel.resizeSession, (...args) => {
    const parsed = resizeArguments.safeParse(args)
    if (!parsed.success) return
    const [id, cols, rows] = parsed.data
    const remote = remoteSession(id)
    if (remote) remote.resizeSession(id, cols, rows)
    else if (deps.sessions.knows(id)) viewSession(id, WINDOW, cols, rows)
  })

  on(IpcChannel.leaveSessionView, (value) => {
    const parsed = sessionId.safeParse(value)
    if (!parsed.success) return
    const remote = remoteSession(parsed.data)
    if (remote) remote.leaveSession(parsed.data)
    else leaveSession(parsed.data, WINDOW)
  })

  /** The output a session wrote, as the window takes it: with its sequence number, if any. */
  const sendData = (id: string, data: string, seq: number | undefined) => {
    if (seq === undefined) send(IpcChannel.sessionData, id, data)
    else send(IpcChannel.sessionData, id, data, seq)
  }
  deps.sessions.on('data', sendData)
  deps.sessions.on('updated', (session) => send(IpcChannel.sessionUpdated, session))
  deps.sessions.on('restored', (sessions) => send(IpcChannel.sessionsRestored, sessions))
  // One that another computer's window started the window takes in, without
  // showing it. Those it started itself it has, even one it closed while it
  // started.
  deps.sessions.on('started', (session) => {
    if (!startedByWindow.has(session.id)) send(IpcChannel.sessionsAdded, [session])
  })
  deps.sessions.on('closed', (session) => {
    sizes.forget(session.id)
    send(IpcChannel.sessionClosed, session.id)
  })
  deps.sessions.on('renamed', (id, name) => send(IpcChannel.sessionRenamed, id, name))
  // Sent as the session's output is, so that the window gets the two in the order they came.
  deps.sessions.on('hook-event', (id, report) => send(IpcChannel.sessionHookEvent, id, report))

  // The sessions of the other computers' projects, as this computer's are.
  computers.on('session-data', sendData)
  computers.on('session-updated', (session) => send(IpcChannel.sessionUpdated, session))
  computers.on('sessions-added', (sessions) => send(IpcChannel.sessionsAdded, sessions))
  computers.on('sessions-reconnected', (sessions) => send(IpcChannel.sessionsReconnected, sessions))
  computers.on('session-closed', (id) => send(IpcChannel.sessionClosed, id))
  computers.on('session-renamed', (id, name) => send(IpcChannel.sessionRenamed, id, name))
  computers.on('session-resized', (id, cols, rows) =>
    send(IpcChannel.sessionResized, id, cols, rows),
  )
  computers.on('session-hook-event', (id, report) => send(IpcChannel.sessionHookEvent, id, report))

  on(IpcChannel.quitResponse, (confirmed) => {
    void deps.quitGuard.answer(z.literal(true).safeParse(confirmed).success)
  })

  handle(IpcChannel.getAppInfo, () => deps.appInfo)
  handle(IpcChannel.getUpdateStatus, () => deps.updates.status)
  on(IpcChannel.checkForUpdates, () => {
    void deps.updates.check()
    // The window takes the look for begun; this tells it where things stand
    // also when none began, as while a version is downloading.
    send(IpcChannel.updateStatusChanged, deps.updates.status)
  })
  on(IpcChannel.installUpdate, () => void deps.updates.install())
  deps.updates.on('changed', (status) => send(IpcChannel.updateStatusChanged, status))
  deps.updates.on('failed', (message) => send(IpcChannel.updateFailed, message))

  handle(IpcChannel.getSystemMemory, () => deps.systemMemory())
  handle(IpcChannel.getInfoBarReport, async (_event, value) => {
    const parsed = sessionId.safeParse(value)
    // Only a Claude Code session's, whose id names the file its plugin writes.
    if (!parsed.success || !deps.sessions.runningIdsOf('claude').includes(parsed.data)) {
      return null
    }
    return deps.readInfoBar(parsed.data)
  })

  handle(IpcChannel.listWorktrees, async () => ({
    ...(await deps.worktrees.listAll()),
    ...computers.worktrees(),
  }))
  deps.worktrees.on('changed', (root, worktrees) =>
    send(IpcChannel.worktreesChanged, root, worktrees),
  )
  computers.on('worktrees-changed', (root, worktrees) =>
    send(IpcChannel.worktreesChanged, root, worktrees),
  )
  computers.on('worktrees-removed', (root, worktreePaths) =>
    send(IpcChannel.worktreesRemoved, root, worktreePaths),
  )
  // Worktrees that were gone, cleaned up as the worktrees were read: their
  // saved sessions go with them.
  deps.worktrees.on('removed', (root, worktreePaths) => {
    for (const worktreePath of worktreePaths) deps.chats.removeForWorktree(worktreePath)
    send(IpcChannel.worktreesRemoved, root, worktreePaths)
  })

  /**
   * What the window does with the worktrees of this computer's projects, for
   * its own window and for those of the computers connected to it.
   */
  const worktreeActions = {
    createWorktree: async (request: CreateWorktreeRequest): Promise<CreateWorktreeResult> => {
      if (!deps.projects.find(request.projectRoot)) {
        return { ok: false, reason: 'invalid', message: 'The project is not in the list.' }
      }
      const agent = chatAgentOf(request.agentId)
      if (agent === null) {
        return { ok: false, reason: 'invalid', message: 'The agent no longer exists.' }
      }
      const created = await deps.worktrees.createNamed(request)
      if (!created.ok) return { ok: false, reason: created.reason, message: created.message }
      try {
        const session = deps.chats.createSavedSession(request.projectRoot, created.path, agent)
        return {
          ok: true,
          path: created.path,
          branch: created.branch,
          name: created.name,
          session,
          warning: created.warning,
        }
      } catch (error) {
        return { ok: false, reason: 'failed', message: errorMessage(error) }
      }
    },
    removeWorktree: async (root: string, worktreePath: string): Promise<RemoveWorktreeResult> => {
      // Its open sessions close first; the window took them out as the user
      // confirmed.
      const result = await deps.worktrees.removeMissing(root, worktreePath, () =>
        deps.sessions.closeIn(root, worktreePath),
      )
      // Its saved sessions go with it.
      if (result.ok) {
        deps.sessions.forgetWorktree(worktreePath)
        deps.chats.removeForWorktree(worktreePath)
      }
      return result
    },
    mergeWorktree: async (
      root: string,
      worktreePath: string,
      id: string | null,
    ): Promise<MergeWorktreeResult> => {
      const project = deps.projects.find(root)
      if (!project) return { ok: false, message: 'The project is not in the list.' }
      const savedIn = deps.chats
        .listSavedSessions()
        .filter((saved) => saved.projectRoot === root && saved.worktreePath === worktreePath)
      // A merge under way shows its session again, and asks nothing more.
      const underWay = deps.worktreeMerges.underWay(root, worktreePath)
      if (underWay !== null) {
        if (underWay.sessionId !== null) {
          return { ok: true, merge: 'sent', sessionId: underWay.sessionId }
        }
        const saved = savedIn.find((candidate) => candidate.id === underWay.savedSessionId)
        if (saved !== undefined) return { ok: true, merge: 'start', session: saved }
      }
      // Nothing stops the merge but a project folder or worktree that is
      // gone: what to do about anything in the way, or about nothing being
      // left to merge, is the agent's to judge.
      const planned = await deps.worktrees.planMerge(root, worktreePath)
      if (!planned.ok) return planned
      const { plan } = planned
      const issueId = projectIssue(deps.issues, project.id, plan.issueId)
      // Its own agent, in the session the user worked with last, is told what
      // to merge, as the user's merge prompt has it. Hoot follows the merge up
      // (see `WorktreeMerges`): once it is merged, the issue it was for is
      // done, and the worktree stays until the user deletes it.
      const request = mergeRequest(deps.builtins.prompt('merge'), plan)
      const target = mergingSession(savedIn, deps.sessions.list())
      if (target === null) {
        // One of the agent chosen, made in the worktree, has it as its first message.
        if (id === null) return { ok: false, message: 'No agent has worked in the worktree.' }
        const agent = chatAgentOf(id)
        if (agent === null) return { ok: false, message: 'The agent no longer exists.' }
        const session = deps.chats.createSavedSession(root, worktreePath, agent, {
          firstMessage: request,
        })
        deps.worktreeMerges.start({
          projectRoot: root,
          worktreePath,
          issueId,
          savedSessionId: session.id,
          runningSessionId: null,
          request: null,
        })
        return { ok: true, merge: 'start', session }
      }
      deps.worktreeMerges.start({
        projectRoot: root,
        worktreePath,
        issueId,
        savedSessionId: target.saved.id,
        runningSessionId: target.running?.id ?? null,
        request,
      })
      return target.running === null
        ? { ok: true, merge: 'start', session: target.saved }
        : { ok: true, merge: 'sent', sessionId: target.running.id }
    },
    worktreeLosses: async (root: string, worktreePath: string): Promise<WorktreeLossesResult> => {
      if (!deps.projects.find(root))
        return { ok: false, message: 'The project is not in the list.' }
      return deps.worktrees.losses(root, worktreePath)
    },
    deleteWorktree: async (
      root: string,
      worktreePath: string,
      discard: boolean,
    ): Promise<DeleteWorktreeResult> => {
      const project = deps.projects.find(root)
      if (!project) {
        return { ok: false, reason: 'failed', message: 'The project is not in the list.' }
      }
      // Its open sessions close first: Windows does not let go of a folder a
      // program works in. The window takes them out as the worktree shows as
      // being deleted.
      const deleted = await deps.worktrees.delete(root, worktreePath, {
        discard,
        closeSessions: () => deps.sessions.closeIn(root, worktreePath),
      })
      if (!deleted.ok) {
        return deleted.reason === 'busy'
          ? { ok: false, reason: 'failed', message: 'The worktree is being deleted.' }
          : deleted
      }
      // Its work thrown away, the issue it was for is no longer in progress.
      const issueId = projectIssue(deps.issues, project.id, deleted.issueId)
      try {
        if (issueId !== null) discardIssue(deps.issues, issueId)
      } catch (error) {
        console.error('Could not update the issue of the worktree', issueId, error)
      }
      return deleted.warning === undefined ? { ok: true } : { ok: true, warning: deleted.warning }
    },
  }
  /** The other computer a project is of, or `undefined` for one of this computer's. */
  const remoteOf = (root: string) => (isRemotePath(root) ? computers.ofPath(root) : undefined)

  handle(IpcChannel.newWorktreeOptions, (_event, ...args): Promise<NewWorktreeOptionsResult> => {
    const parsed = newWorktreeOptionsArguments.safeParse(args)
    if (!parsed.success) return Promise.resolve({ ok: false, message: 'Invalid project.' })
    const [root, from] = parsed.data
    if (!isRemotePath(root)) return deps.worktrees.newWorktreeOptions(root, from)
    return (
      remoteOf(root)?.newWorktreeOptions(root, from) ??
      Promise.resolve({ ok: false, message: NOT_ADDED })
    )
  })

  handle(IpcChannel.worktreeSubmodules, (_event, ...args) => {
    const parsed = submoduleArguments.safeParse(args)
    if (!parsed.success) return []
    const [root, participants] = parsed.data
    if (!isRemotePath(root)) return deps.worktrees.submodules(root, participants)
    return remoteOf(root)?.worktreeSubmodules(root, participants) ?? []
  })

  handle(IpcChannel.createWorktree, async (_event, value): Promise<CreateWorktreeResult> => {
    const parsed = createWorktreeRequest.safeParse(value)
    if (!parsed.success) return { ok: false, reason: 'invalid', message: 'Invalid request.' }
    const request = parsed.data
    if (!isRemotePath(request.projectRoot)) return worktreeActions.createWorktree(request)
    return (
      (await remoteOf(request.projectRoot)?.createWorktree(request)) ?? {
        ok: false,
        reason: 'invalid',
        message: NOT_ADDED,
      }
    )
  })

  handle(
    IpcChannel.createIssueWorktree,
    async (_event, ...args): Promise<CreateIssueWorktreeResult> => {
      const parsed = z.tuple([projectRoot, rowId]).safeParse(args)
      if (!parsed.success) return { ok: false, reason: 'invalid', message: 'Invalid request.' }
      const [root, issueId] = parsed.data
      const project = deps.projects.find(root)
      if (!project) {
        return { ok: false, reason: 'invalid', message: 'The project is not in the list.' }
      }
      const found = issueOfProject(deps.issues, project.id, issueId)
      if (!found.ok) return { ok: false, reason: 'invalid', message: found.message }
      return deps.worktrees.createForIssue(root, found.issue)
    },
  )

  /**
   * Sends an issue of one of this computer's projects to an agent, for its own
   * window or for that of a computer connected to it.
   */
  const sendIssueToAgent = async (
    root: string,
    issueId: number,
    id: string,
  ): Promise<SendIssueToAgentResult> => {
    const project = deps.projects.find(root)
    if (!project) {
      return { ok: false, reason: 'invalid', message: 'The project is not in the list.' }
    }
    const agent = chatAgentOf(id)
    if (agent === null) {
      return { ok: false, reason: 'invalid', message: 'The agent no longer exists.' }
    }
    const found = issueOfProject(deps.issues, project.id, issueId)
    if (!found.ok) return { ok: false, reason: 'invalid', message: found.message }
    const created = await deps.worktrees.createForIssue(root, found.issue)
    if (!created.ok) return created
    if (!deps.projects.find(root)) {
      return { ok: false, reason: 'invalid', message: 'The project is not in the list.' }
    }
    try {
      const description = await givenIssueMedia(
        found.issue.description,
        created.path,
        deps.issueMedia,
      )
      const firstMessage = await issueAgentFirstMessage(created.path, {
        title: found.issue.title,
        description,
      })
      const session = deps.chats.createSavedSession(root, created.path, agent, { firstMessage })
      await startedOn(root, issueId)
      return {
        ok: true,
        path: created.path,
        branch: created.branch,
        session,
        warning: created.warning,
      }
    } catch (error) {
      return { ok: false, reason: 'failed', message: errorMessage(error) }
    }
  }

  /**
   * What an agent sent an issue makes of it, whoever sent it: out of the
   * queue, once its worktree is read, so that it shows with its worktree as
   * it leaves the queue; and in progress, from To Do.
   */
  const startedOn = async (root: string, issueId: number): Promise<void> => {
    try {
      if (deps.workQueue.has(issueId)) {
        await deps.worktrees.read(root)
        deps.workQueue.dequeue(issueId)
      }
      const issue = deps.issues.get(issueId)
      if (issue === null) return
      const status = statusOnceStarted(issue.status)
      if (status !== issue.status) deps.issues.update(issueId, { status })
    } catch (error) {
      // The agent has the issue either way.
      console.error('Could not take the issue its agent started on out of the queue:', error)
    }
  }

  handle(IpcChannel.sendIssueToAgent, async (_event, ...args): Promise<SendIssueToAgentResult> => {
    const parsed = z.tuple([projectRoot, rowId, agentId]).safeParse(args)
    if (!parsed.success) return { ok: false, reason: 'invalid', message: 'Invalid request.' }
    const [root] = parsed.data
    if (!isRemotePath(root)) return sendIssueToAgent(...parsed.data)
    return (
      (await remoteOf(root)?.sendIssueToAgent(...parsed.data)) ?? {
        ok: false,
        reason: 'invalid',
        message: NOT_ADDED,
      }
    )
  })

  handle(IpcChannel.readWorktrees, (_event, value) => {
    const parsed = projectRoot.safeParse(value)
    return parsed.success ? deps.worktrees.read(parsed.data) : null
  })

  handle(IpcChannel.removeWorktree, async (_event, ...args): Promise<RemoveWorktreeResult> => {
    const parsed = worktreeArguments.safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const [root, worktreePath] = parsed.data
    if (!isRemotePath(root)) return worktreeActions.removeWorktree(root, worktreePath)
    return (
      (await remoteOf(root)?.removeWorktree(root, worktreePath)) ?? {
        ok: false,
        message: NOT_ADDED,
      }
    )
  })

  handle(IpcChannel.mergeWorktree, async (_event, ...args): Promise<MergeWorktreeResult> => {
    const parsed = mergeWorktreeArguments.safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const [root] = parsed.data
    if (!isRemotePath(root)) return worktreeActions.mergeWorktree(...parsed.data)
    return (
      (await remoteOf(root)?.mergeWorktree(...parsed.data)) ?? { ok: false, message: NOT_ADDED }
    )
  })

  handle(IpcChannel.worktreeLosses, async (_event, ...args): Promise<WorktreeLossesResult> => {
    const parsed = worktreeArguments.safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const [root] = parsed.data
    if (!isRemotePath(root)) return worktreeActions.worktreeLosses(...parsed.data)
    return (
      (await remoteOf(root)?.worktreeLosses(...parsed.data)) ?? { ok: false, message: NOT_ADDED }
    )
  })

  handle(IpcChannel.deleteWorktree, async (_event, ...args): Promise<DeleteWorktreeResult> => {
    const parsed = deleteWorktreeArguments.safeParse(args)
    if (!parsed.success) return { ok: false, reason: 'failed', message: 'Invalid request.' }
    const [root] = parsed.data
    if (!isRemotePath(root)) return worktreeActions.deleteWorktree(...parsed.data)
    return (
      (await remoteOf(root)?.deleteWorktree(...parsed.data)) ?? {
        ok: false,
        reason: 'failed',
        message: NOT_ADDED,
      }
    )
  })

  handle(
    IpcChannel.readWorktreeChanges,
    async (_event, ...args): Promise<WorktreeChangesResult> => {
      const parsed = worktreeArguments.safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid request.' }
      const [root, worktreePath] = parsed.data
      // The Tasks page reviews this computer's work only.
      if (isRemotePath(root)) return { ok: false, message: 'Not on this computer.' }
      return deps.worktrees.changes(root, worktreePath)
    },
  )

  on(IpcChannel.revealWorktree, (...args) => {
    const parsed = worktreeArguments.safeParse(args)
    // On another computer, there is nothing to show here.
    if (!parsed.success || isRemotePath(parsed.data[0])) return
    const [root, worktreePath] = parsed.data
    void deps.worktrees.isWorktreeOf(root, worktreePath).then((found) => {
      if (found) shell.showItemInFolder(worktreePath)
    })
  })

  on(IpcChannel.copyWorktreePath, (...args) => {
    const parsed = worktreeArguments.safeParse(args)
    if (!parsed.success) return
    const [root, worktreePath] = parsed.data
    if (isRemotePath(root)) {
      // One that computer listed, by its path there.
      const known = computers.worktrees()[root]?.some((worktree) => worktree.path === worktreePath)
      const there = parseRemotePath(worktreePath)
      if (known && there !== null) clipboard.writeText(there.path)
      return
    }
    void deps.worktrees.isWorktreeOf(root, worktreePath).then((found) => {
      if (found) clipboard.writeText(worktreePath)
    })
  })

  handle(IpcChannel.listProjectFolders, async () => ({
    ...(await deps.projectFolders.list()),
    ...computers.projectFolders(),
  }))
  deps.projectFolders.on('changed', (root, folder) =>
    send(IpcChannel.projectFolderChanged, root, folder),
  )
  computers.on('project-folder-changed', (root, folder) =>
    send(IpcChannel.projectFolderChanged, root, folder),
  )

  on(IpcChannel.revealProjectFolder, (value) => {
    const parsed = projectRoot.safeParse(value)
    if (!parsed.success || !deps.projects.find(parsed.data)) return
    const root = parsed.data
    void deps.projectFolders.current(root).then((folder) => {
      if (folder?.missing === false) shell.showItemInFolder(root)
    })
  })

  on(IpcChannel.copyProjectFolderPath, (value) => {
    const parsed = projectRoot.safeParse(value)
    if (!parsed.success) return
    const root = parsed.data
    if (isRemotePath(root)) {
      // One of that computer's projects, by its path there.
      const there = parseRemotePath(root)
      if (computers.hasProject(root) && there !== null) clipboard.writeText(there.path)
      return
    }
    if (deps.projects.find(root)) clipboard.writeText(root)
  })

  // The file panel reads and writes only in the folder it shows: a project's
  // own folder, or one of the project's worktrees; on another computer, one
  // of that computer's, which checks it as this one does.
  const notShown = { kind: 'error', message: 'This folder is no longer in Hoot.' } as const
  /**
   * What the file panel does in a folder of this computer's, for its window
   * and for those of the computers connected to it.
   */
  const files = {
    listFolder: async (
      root: string,
      worktreePath: string | null,
      directory: string,
    ): Promise<ListFolderResult> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      return folder === null ? notShown : listFolder(folder, directory)
    },
    listFiles: (root: string, worktreePath: string | null): Promise<FolderListing> =>
      deps.worktrees.listing(root, worktreePath).catch((error: unknown) => {
        console.error('Could not list the files of a folder:', error)
        return { files: [], changed: [] }
      }),
    findFile: async (
      root: string,
      worktreePath: string | null,
      text: string,
    ): Promise<FoundFile | null> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      return folder === null ? null : findFile(folder, text, os.homedir())
    },
    readFile: async (
      root: string,
      worktreePath: string | null,
      file: string,
    ): Promise<ReadFileResult> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      return folder === null ? notShown : readFile(folder, file)
    },
    writeFile: async (
      root: string,
      worktreePath: string | null,
      file: string,
      content: string,
      expected: FileVersion,
      bom: boolean,
    ): Promise<WriteFileResult> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      return folder === null ? notShown : writeTextFile(folder, file, content, expected, bom)
    },
    addFile: async (
      root: string,
      worktreePath: string | null,
      document: string,
      name: string,
      bytes: Uint8Array,
      source: string,
    ): Promise<AddFileResult> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      return folder === null ? notShown : addFileNextTo(folder, document, name, bytes, source)
    },
    entryLocation: async (
      root: string,
      worktreePath: string | null,
      entry: string,
    ): Promise<string | null> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      return folder === null ? null : entryLocation(folder, entry)
    },
    createEntry: async (
      root: string,
      worktreePath: string | null,
      entry: string,
    ): Promise<CreateEntryResult> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      return folder === null ? notShown : createEntry(folder, entry)
    },
    renameEntry: async (
      root: string,
      worktreePath: string | null,
      from: string,
      to: string,
    ): Promise<RenameEntryResult> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      return folder === null ? notShown : renameEntry(folder, from, to)
    },
    trashEntries: async (
      root: string,
      worktreePath: string | null,
      entries: string[],
    ): Promise<TrashEntriesResult> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      if (folder === null) return notShown
      return trashEntries(folder, entries, (location) => shell.trashItem(location))
    },
  }
  /**
   * Who does what the file panel does in a folder: this computer, or the
   * other computer it is of; `null` for one of a computer no longer added.
   */
  const filesOf = (root: string) => (isRemotePath(root) ? (computers.ofPath(root) ?? null) : files)
  /**
   * Where what the window names in a folder is, on this computer or the
   * other one: an entry of the folder, or a file outside the folders that
   * the user opened by its path, which only this window can name.
   */
  const locationOf = async (
    root: string,
    worktreePath: string | null,
    entry: string,
  ): Promise<string | null> => {
    if (isOutsidePath(entry)) return deps.outsideFiles.location(entry)
    return (await filesOf(root)?.entryLocation(root, worktreePath, entry)) ?? null
  }

  /** Lets the window open a file among the tabs of a folder it is not in, by its full path. */
  const openOutside = async (file: string): Promise<void> =>
    deps.outsideFiles.open(file, await deps.fileOpener.folderOf(path.normalize(file)))

  const folderArguments = z.tuple([...panelFolder])
  const findFileArguments = z.tuple([...panelFolder, z.string().min(1).max(4_096)])
  const folderEntryArguments = z.tuple([...panelFolder, entryPath])
  const writeFileArguments = z.tuple([
    ...panelFolder,
    entryPath,
    fileContent,
    fileVersion,
    z.boolean(),
  ])
  const renameEntryArguments = z.tuple([...panelFolder, entryPath, entryPath])
  const trashEntriesArguments = z.tuple([...panelFolder, z.array(entryPath).max(10_000)])
  const watchFilesArguments = z.tuple([
    z.string().min(1).nullable(),
    z.string().min(1).nullable(),
    z.array(entryPath).max(10_000),
  ])

  handle(IpcChannel.listFolder, async (_event, ...args): Promise<ListFolderResult> => {
    const parsed = folderEntryArguments.safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not a folder of the panel.' }
    return (await filesOf(parsed.data[0])?.listFolder(...parsed.data)) ?? notShown
  })
  handle(IpcChannel.listFiles, async (_event, ...args): Promise<FolderListing> => {
    const parsed = folderArguments.safeParse(args)
    const listed = parsed.success
      ? await filesOf(parsed.data[0])?.listFiles(...parsed.data)
      : undefined
    return listed ?? { files: [], changed: [] }
  })
  handle(IpcChannel.findFile, async (_event, ...args): Promise<FoundFile | null> => {
    const parsed = findFileArguments.safeParse(args)
    if (!parsed.success) return null
    const [root] = parsed.data
    if (isRemotePath(root)) {
      return (await computers.ofPath(root)?.findFile(...parsed.data)) ?? null
    }
    const found = await files.findFile(...parsed.data)
    if (found !== null && isOutsidePath(found.path)) await openOutside(found.path)
    return found
  })
  // A document window reads only its file and the pictures it shows, and
  // writes only its file and the pictures pasted or dropped into it.
  const notDocument = { kind: 'error', message: 'Not a file of the document.' } as const
  handle(
    IpcChannel.readFile,
    async (_event, ...args): Promise<ReadFileResult> => {
      const parsed = folderEntryArguments.safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not a file of the panel.' }
      const [root, , file] = parsed.data
      if (isOutsidePath(file)) return deps.outsideFiles.readFile(file)
      return (await filesOf(root)?.readFile(...parsed.data)) ?? notShown
    },
    (document, ...args): Promise<ReadFileResult> | ReadFileResult => {
      const parsed = folderEntryArguments.safeParse(args)
      if (!parsed.success) return notDocument
      const [root, worktreePath, file] = parsed.data
      if (!isDocumentFolder(document, root, worktreePath) || !documentReads(document, file)) {
        return notDocument
      }
      return readFile(root, file)
    },
  )
  handle(
    IpcChannel.writeFile,
    async (_event, ...args): Promise<WriteFileResult> => {
      const parsed = writeFileArguments.safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not a file of the panel.' }
      const [root, , file, ...written] = parsed.data
      if (isOutsidePath(file)) return deps.outsideFiles.writeFile(file, ...written)
      return (await filesOf(root)?.writeFile(...parsed.data)) ?? notShown
    },
    (document, ...args): Promise<WriteFileResult> | WriteFileResult => {
      const parsed = writeFileArguments.safeParse(args)
      if (!parsed.success) return notDocument
      const [root, worktreePath, file, content, expected, bom] = parsed.data
      if (!isDocumentFolder(document, root, worktreePath) || file !== document.entry) {
        return notDocument
      }
      return writeTextFile(root, file, content, expected, bom)
    },
  )
  const addFileArguments = z.tuple([
    ...panelFolder,
    entryPath,
    z.string().max(1_024),
    addedFile,
    z.string().max(4_096),
  ])
  handle(
    IpcChannel.addFile,
    async (_event, ...args): Promise<AddFileResult> => {
      const parsed = addFileArguments.safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not a file of the panel.' }
      const [root, worktreePath, document, name, bytes, source] = parsed.data
      if (isOutsidePath(document)) {
        return deps.outsideFiles.addFile(document, name, bytes, source)
      }
      if (!isRemotePath(root)) {
        return files.addFile(root, worktreePath, document, name, bytes, source)
      }
      // Where the picture is on this computer says nothing on another.
      const remote = computers.ofPath(root)
      return (await remote?.addFile(root, worktreePath, document, name, bytes)) ?? notShown
    },
    (document, ...args): Promise<AddFileResult> | AddFileResult => {
      const parsed = addFileArguments.safeParse(args)
      if (!parsed.success) return notDocument
      const [root, worktreePath, file, name, bytes, source] = parsed.data
      if (!isDocumentFolder(document, root, worktreePath) || file !== document.entry) {
        return notDocument
      }
      return addFileNextTo(root, file, name, bytes, source)
    },
  )
  // Only the last request counts, also when the folder of an earlier one is
  // found out about after it.
  let watchRequests = 0
  /** The other computer whose folder the file panel follows, if it follows one of another's. */
  let watchingRemote: ComputerMirror | null = null
  on(
    IpcChannel.watchFiles,
    (...args) => {
      const parsed = watchFilesArguments.safeParse(args)
      if (!parsed.success) return
      const request = ++watchRequests
      const [root, worktreePath, entries] = parsed.data
      const remote = root !== null && isRemotePath(root) ? (computers.ofPath(root) ?? null) : null
      if (watchingRemote !== null && watchingRemote !== remote)
        watchingRemote.watchFiles(null, null, [])
      watchingRemote = remote
      if (root === null || isRemotePath(root)) {
        deps.fileWatcher.watch(null, [])
        remote?.watchFiles(root, worktreePath, entries)
        return
      }
      void deps.folderAccess.folder(root, worktreePath).then((folder) => {
        if (request === watchRequests)
          deps.fileWatcher.watch(folder, folder === null ? [] : entries)
      })
    },
    // A document window follows its file, whose changes go to it alone.
    (document, ...args) => {
      const parsed = watchFilesArguments.safeParse(args)
      if (!parsed.success) return
      const [root, worktreePath, entries] = parsed.data
      if (root === null || !isDocumentFolder(document, root, worktreePath)) {
        document.watcher.watch(null, [])
        return
      }
      document.watcher.watch(
        root,
        entries.filter((entry) => entry === document.entry),
      )
    },
  )
  deps.fileWatcher.on('changed', (folder, entry) => send(IpcChannel.filesChanged, folder, entry))
  computers.on('files-changed', (folder, entry) => send(IpcChannel.filesChanged, folder, entry))
  on(
    IpcChannel.revealFile,
    (...args) => {
      const parsed = folderEntryArguments.safeParse(args)
      // On another computer, there is nothing to show here.
      if (!parsed.success || isRemotePath(parsed.data[0])) return
      void locationOf(...parsed.data).then((location) => {
        if (location !== null) void showInFileManager(location)
      })
    },
    (document, ...args) => {
      const parsed = folderEntryArguments.safeParse(args)
      if (!parsed.success) return
      const [root, worktreePath, entry] = parsed.data
      if (!isDocumentFolder(document, root, worktreePath) || entry !== document.entry) return
      const location = entryLocation(root, entry)
      if (location !== null) void showInFileManager(location)
    },
  )
  // Files dropped on the window or a document window, by their full paths.
  const openFiles = (value: unknown) => {
    const parsed = z.array(z.string().min(1).max(4_096)).max(1_000).safeParse(value)
    if (!parsed.success) return
    for (const file of parsed.data) void deps.fileOpener.open(file, 'markdown')
  }
  on(IpcChannel.openFiles, openFiles, (_document, value) => openFiles(value))
  // One ⌘-clicked in a session's terminal, which opens beside that session.
  handle(IpcChannel.openNamedFile, async (_event, ...args): Promise<string | null> => {
    const parsed = z
      .tuple([
        z.string().min(1).nullable(),
        z.string().min(1).nullable(),
        z.string().min(1).max(4_096),
      ])
      .safeParse(args)
    if (!parsed.success) return null
    const [root, worktreePath, file] = parsed.data
    const folder =
      root !== null && (await deps.folderAccess.folder(root, worktreePath)) !== null
        ? { projectRoot: root, worktreePath }
        : null
    const opened = await deps.fileOpener.openNamed(file, folder)
    if (opened !== null && isOutsidePath(opened)) await openOutside(opened)
    return opened
  })
  // The window opens the files its documents' links lead to in tabs of their own.
  on(
    IpcChannel.openLinkedFile,
    () => undefined,
    (document, ...args) => {
      const parsed = folderEntryArguments.safeParse(args)
      if (!parsed.success) return
      const [root, worktreePath, entry] = parsed.data
      if (!isDocumentFolder(document, root, worktreePath) || entry === '' || isFolderPath(entry)) {
        return
      }
      const location = entryLocation(root, entry)
      if (location === null) return
      void deps.fileOpener.openLinked(location, path.join(root, document.entry))
    },
  )
  handle(IpcChannel.takeFileOpenRequests, () => deps.fileOpenRequests.take())
  handle(IpcChannel.findMarkdownFile, async (_event, ...args): Promise<string | null> => {
    const parsed = z.tuple([sessionId, z.string().min(1).max(4_096)]).safeParse(args)
    if (!parsed.success) return null
    const [id, text] = parsed.data
    const folder = deps.sessions.folderOf(id)
    if (folder === null || isRemotePath(folder)) return null
    const file = namedFilePath(text, folder, os.homedir())
    if (file === null || !isMarkdownPath(path.basename(file))) return null
    const stats = await fs.promises.stat(file).catch(() => null)
    return stats?.isFile() === true ? file : null
  })
  handle(IpcChannel.runningPages, async (_event, ...args): Promise<RunningPage[]> => {
    const parsed = z
      .tuple([...panelFolder, z.array(z.string().max(10_000)).max(50)])
      .safeParse(args)
    if (!parsed.success) return []
    const [root, worktreePath, urls] = parsed.data
    // Another computer's are at its address, this one's at its own.
    if (isRemotePath(root)) {
      const there = urls.filter((url) => isBrowserAddress(url) && !isLoopbackLink(url))
      return runningPages(there, null)
    }
    if ((await deps.folderAccess.folder(root, worktreePath)) === null) return []
    return runningPages(urls.filter(isLoopbackLink), async (directory) => {
      // The folder that a file of the server's working directory would be in.
      const place = await deps.fileOpener.placeOf(path.join(directory, 'server'))
      return place !== null && folderKey(place.folder) !== (worktreePath ?? root)
    })
  })
  handle(IpcChannel.saveBrowserPicture, async (event, ...args): Promise<string | null> => {
    const parsed = z
      .tuple([
        z.number().int().positive(),
        z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
        sessionId,
      ])
      .safeParse(args)
    if (!parsed.success) return null
    const [contentsId, rect, id] = parsed.data
    const page = webContents.fromId(contentsId)
    if (page === undefined || !isBrowserPageOf(page, event.sender)) return null
    const folder = deps.sessions.folderOf(id)
    if (folder === null || isRemotePath(folder)) return null
    return saveBrowserPicture(page, rect, folder).catch((error: unknown) => {
      console.error('Could not save a picture of a page:', error)
      return null
    })
  })
  handle(
    IpcChannel.getDocument,
    () => null,
    (document): DocumentFile => ({ folder: document.folder, entry: document.entry }),
  )
  on(
    IpcChannel.closeDocument,
    () => undefined,
    (document) => {
      if (!document.window.isDestroyed()) deps.documents.close(document.window.webContents)
    },
  )
  on(IpcChannel.copyFilePath, (...args) => {
    const parsed = folderEntryArguments.safeParse(args)
    if (!parsed.success) return
    // On another computer, where it is there.
    void locationOf(...parsed.data).then((location) => {
      if (location !== null) clipboard.writeText(location)
    })
  })
  handle(IpcChannel.createEntry, async (_event, ...args): Promise<CreateEntryResult> => {
    const parsed = folderEntryArguments.safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not an entry of the panel.' }
    return (await filesOf(parsed.data[0])?.createEntry(...parsed.data)) ?? notShown
  })
  handle(IpcChannel.renameEntry, async (_event, ...args): Promise<RenameEntryResult> => {
    const parsed = renameEntryArguments.safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not an entry of the panel.' }
    return (await filesOf(parsed.data[0])?.renameEntry(...parsed.data)) ?? notShown
  })
  handle(IpcChannel.trashEntries, async (_event, ...args): Promise<TrashEntriesResult> => {
    const parsed = trashEntriesArguments.safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not entries of the panel.' }
    return (await filesOf(parsed.data[0])?.trashEntries(...parsed.data)) ?? notShown
  })

  const noIssue = 'The issue no longer exists.'

  /**
   * What the window does with this computer's issues, for its own window and
   * for those of the computers connected to it, as the user: by this
   * computer's ids.
   */
  const issueActions = {
    createIssue: (issue: NewIssue): IssueResult =>
      changeIssue(() => deps.issues.create(issue), 'The project is not in the list.'),
    updateIssue: (id: number, changes: IssueChanges): IssueResult =>
      changeIssue(() => deps.issues.update(id, changes), noIssue),
    deleteIssue: (id: number): DeleteIssueResult => {
      try {
        return deps.issues.delete(id) ? { ok: true } : { ok: false, message: noIssue }
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    },
  }

  /**
   * The other computer an issue or project is of, by its id in the window
   * (see `remoteId`): `null` for one of this computer's, and `undefined` for
   * one of a computer no longer added.
   */
  const computerOfId = (id: number): ComputerMirror | null | undefined =>
    parseRemoteId(id) === null ? null : computers.ofId(id)

  /**
   * The one computer all these ids are of, as `computerOfId` gives it, or
   * why there is none: they are of different computers, or of one no
   * longer added. No id at all is of this computer.
   */
  const computerOfIds = (
    ids: readonly number[],
  ): { ok: true; there: ComputerMirror | null } | { ok: false; message: string } => {
    const places = ids.map(computerOfId)
    if (places.includes(undefined)) return { ok: false, message: NOT_ADDED }
    const there = places[0] ?? null
    if (places.some((place) => place !== there)) {
      return {
        ok: false,
        message: "An issue goes only with its own computer's projects.",
      }
    }
    return { ok: true, there }
  }

  handle(IpcChannel.listIssues, () => [...deps.issues.list(), ...computers.issues()])

  handle(IpcChannel.addIssueMedia, async (_event, ...args): Promise<AddIssueMediaResult> => {
    const parsed = z
      .tuple([rowId.nullable(), z.string().max(255), addedFile.nullable(), z.string().max(4_096)])
      .safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Invalid file.' }
    const [placeId, type, bytes, source] = parsed.data
    const there = placeId === null ? null : computerOfId(placeId)
    if (there === undefined) return { kind: 'error', message: NOT_ADDED }
    if (there === null) {
      // A file here is shown where it is; only what is in no file is kept.
      if (source !== '') return deps.issueMedia.inPlace(source)
      if (bytes === null) return { kind: 'error', message: 'Invalid file.' }
      return deps.issueMedia.add(type, bytes)
    }
    // Where the file is on this computer says nothing on another: its bytes go there.
    if (bytes !== null) return there.addIssueMedia(type, bytes)
    const stats = source === '' ? null : await fs.promises.stat(source).catch(() => null)
    if (stats === null || !stats.isFile()) return { kind: 'error', message: 'Invalid file.' }
    const refusal = remoteAddRefusal(stats.size)
    if (refusal !== null) return { kind: 'error', message: refusal }
    return there.addIssueMedia(type, new Uint8Array(await fs.promises.readFile(source)))
  })

  // Once a run: a window read again keeps what it kept as it was first read.
  let issueMediaTidied = false
  on(IpcChannel.tidyIssueMedia, (value) => {
    const parsed = z.array(z.string().max(255)).max(100_000).safeParse(value)
    if (!parsed.success || issueMediaTidied) return
    issueMediaTidied = true
    const referenced = new Set([
      ...deps.issues.descriptionsWith(`${ISSUE_MEDIA_SCHEME}:`).flatMap(issueMediaNames),
      ...parsed.data,
    ])
    // What no description needs any more: taken out of one, or of an issue deleted.
    void deps.issueMedia
      .removeUnreferenced(referenced, Date.now())
      .catch((error: unknown) => console.error('Could not tidy the pictures of issues:', error))
  })

  // Wherever the change came from: this window, hoot in a session, or
  // another computer's window, which those of the computers connected
  // here then show too.
  deps.issues.on('issues-changed', ({ changed, deleted }) => {
    if (changed.length > 0) {
      send(IpcChannel.issuesChanged, changed)
      for (const part of listingParts(changed)) deps.remote.broadcast('issuesChanged', part)
    }
    if (deleted.length > 0) {
      send(IpcChannel.issuesDeleted, deleted)
      for (const part of listingParts(deleted)) deps.remote.broadcast('issuesDeleted', part)
    }
  })
  computers.on('issues-changed', (issues) => send(IpcChannel.issuesChanged, issues))
  computers.on('issues-deleted', (ids) => send(IpcChannel.issuesDeleted, ids))

  /**
   * A description with the pictures and videos it shows from this computer
   * sent to another computer, which keeps them under names of its own: those
   * this computer keeps, and those it shows by their paths here, which say
   * nothing there; or why they could not be sent. Those that are gone are
   * left as they are.
   */
  const sentIssueMedia = async (
    description: string,
    there: ComputerMirror,
  ): Promise<{ ok: true; description: string } | { ok: false; message: string }> => {
    /** The reference to a file sent there, by its name or path here; `null` for one that is gone. */
    const sent = async (
      file: string,
    ): Promise<{ ok: true; reference: string | null } | { ok: false; message: string }> => {
      const found = await deps.issueMedia.read(file, 0, 0)
      if (found === null) return { ok: true, reference: null }
      const refusal = remoteAddRefusal(found.size)
      if (refusal !== null) return { ok: false, message: refusal }
      const whole = await deps.issueMedia.read(file, 0, found.size)
      if (whole === null) return { ok: true, reference: null }
      const result = await there.addIssueMedia(issueMediaType(file), whole.bytes)
      if (result.kind === 'error') return { ok: false, message: result.message }
      return { ok: true, reference: result.reference }
    }
    const renamed = new Map<string, string>()
    for (const name of issueMediaNames(description)) {
      const result = await sent(name)
      if (!result.ok) return result
      if (result.reference !== null) renamed.set(name, issueMediaNameOf(result.reference)!)
    }
    const moved = new Map<string, string>()
    for (const file of issueMediaPaths(description)) {
      const result = await sent(file)
      if (!result.ok) return result
      if (result.reference !== null) moved.set(file, result.reference)
    }
    return {
      ok: true,
      description: withMediaReplaced(withMediaRenamed(description, renamed), (src) =>
        moved.has(src) ? moved.get(src)! : null,
      ),
    }
  }

  handle(IpcChannel.createIssue, async (_event, value): Promise<IssueResult> => {
    const parsed = newIssue.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid issue.' }
    const issue = parsed.data
    const place = computerOfIds(given(issue.projectId))
    if (!place.ok) return place
    if (place.there === null) return issueActions.createIssue(issue)
    // The window keeps them on this computer, whichever project the issue is for.
    const sent = await sentIssueMedia(issue.description, place.there)
    if (!sent.ok) return sent
    return place.there.issues.createIssue({ ...issue, description: sent.description })
  })

  handle(IpcChannel.updateIssue, async (_event, ...args): Promise<IssueResult> => {
    const parsed = z.tuple([rowId, issueChanges]).safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid issue.' }
    const [id, changes] = parsed.data
    const place = computerOfIds([id, ...given(changes.projectId)])
    if (!place.ok) return place
    return place.there === null
      ? issueActions.updateIssue(id, changes)
      : place.there.issues.updateIssue(id, changes)
  })

  handle(IpcChannel.deleteIssue, async (_event, value): Promise<DeleteIssueResult> => {
    const parsed = rowId.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid issue.' }
    const place = computerOfIds([parsed.data])
    if (!place.ok) return place
    return place.there === null
      ? issueActions.deleteIssue(parsed.data)
      : place.there.issues.deleteIssue(parsed.data)
  })

  /** One of this computer's agents as the queue keeps it, named as it shows now; `null` for one that is gone. */
  const queuedAgentOf = (id: string): QueuedAgent | null => {
    const agent = deps.providers.agent(id)
    if (agent === undefined) return null
    return {
      id: agent.id,
      name: agentName(agent, deps.providers.getState()),
      harness: agent.harness,
      providerId: agent.providerId,
    }
  }

  const noAgent = 'The agent no longer exists.'

  /**
   * What the window does with the Tasks page's queue, for its own window and
   * for those of the computers connected to it: by this computer's ids.
   */
  const queueActions = {
    enqueue: (issueId: number, id: string): QueueResult => {
      const agent = queuedAgentOf(id)
      if (agent === null) return { ok: false, message: noAgent }
      return deps.workQueue.enqueue(issueId, agent) ? { ok: true } : { ok: false, message: noIssue }
    },
    setAgent: (issueId: number, id: string): QueueResult => {
      const agent = queuedAgentOf(id)
      if (agent === null) return { ok: false, message: noAgent }
      return deps.workQueue.setAgent(issueId, agent)
        ? { ok: true }
        : { ok: false, message: 'The issue is no longer in the queue.' }
    },
  }

  handle(IpcChannel.listQueue, () => deps.workQueue.list())
  handle(IpcChannel.enqueueIssue, (_event, ...args): QueueResult => {
    const parsed = z.tuple([rowId, agentId]).safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    return queueActions.enqueue(...parsed.data)
  })
  handle(IpcChannel.dequeueIssue, (_event, value) => {
    const parsed = rowId.safeParse(value)
    if (parsed.success) deps.workQueue.dequeue(parsed.data)
  })
  handle(IpcChannel.setQueuedAgent, (_event, ...args): QueueResult => {
    const parsed = z.tuple([rowId, agentId]).safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    return queueActions.setAgent(...parsed.data)
  })
  on(IpcChannel.setAutoStartLimit, (limit) => {
    const parsed = z.number().safeParse(limit)
    if (parsed.success) deps.autoStart.setLimit(parsed.data)
  })
  // Each entry on its own: one the window kept wrong is left out.
  handle(IpcChannel.takeKeptQueue, (_event, value) => {
    const parsed = z.array(z.unknown()).max(MAX_KEPT_QUEUE).safeParse(value)
    if (!parsed.success) return
    deps.workQueue.takeKept(
      parsed.data.flatMap((entry) => {
        const kept = queuedIssue.safeParse(entry)
        return kept.success ? [kept.data] : []
      }),
    )
  })
  // Wherever the change came from: this window, another computer's, an
  // agent started on an issue in it, or the issue deleted.
  deps.workQueue.on('changed', (queued) => {
    send(IpcChannel.queueChanged, queued)
    deps.remote.broadcast('queueChanged', queued)
  })

  const noRoutine = 'The routine no longer exists.'
  const notListed = 'The project is not in the list.'

  /** This computer's routines and the other computers', as the Routines page shows them. */
  const allRoutines = (): Routine[] => [...deps.routines.list(), ...computers.routines()]

  /** Tells the window, and the computers connected to this one, that this computer's routines changed. */
  const routinesChanged = () => {
    send(IpcChannel.routinesChanged, allRoutines())
    deps.remote.routinesChanged()
  }
  computers.on('routines-changed', () => send(IpcChannel.routinesChanged, allRoutines()))

  /** A result of a change to the routines, once the windows were told of it. */
  const told = <T extends { ok: boolean }>(result: T): T => {
    if (result.ok) routinesChanged()
    return result
  }

  /** What the window or another computer does with this computer's routines, once checked. */
  const routineActions = {
    create: (draft: RoutineDraft): RoutineResult =>
      told(changeRoutine(() => deps.routines.create(draft), notListed)),

    update: (id: number, changes: RoutineChanges): RoutineResult => {
      if (deps.routines.get(id) === null) return { ok: false, message: noRoutine }
      return told(changeRoutine(() => deps.routines.update(id, changes), notListed))
    },

    duplicate: (id: number): RoutineResult =>
      told(changeRoutine(() => deps.routines.duplicate(id), noRoutine)),

    delete: (id: number): DeleteRoutineResult => {
      try {
        return deps.routines.delete(id) ? told({ ok: true }) : { ok: false, message: noRoutine }
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    },

    run: async (request: RunRoutineRequest): Promise<RunRoutineResult> =>
      told(await runRoutine(request)),
  }

  const runRoutine = async (request: RunRoutineRequest): Promise<RunRoutineResult> => {
    const routine = deps.routines.get(request.routineId)
    if (!routine) return { ok: false, message: noRoutine }
    const agent = chatAgentOf(request.agentId)
    if (agent === null) return { ok: false, message: 'The agent no longer exists.' }

    if (routine.projectId === null) {
      try {
        const chat = await deps.chats.create(agent, {
          name: routine.name,
          firstMessage: routine.prompt,
        })
        const updated = deps.routines.recordRun(routine.id) ?? routine
        return { ok: true, kind: 'chat', chat, routine: updated }
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    }

    const project = deps.projects.list().find((candidate) => candidate.id === routine.projectId)
    if (!project) return { ok: false, message: notListed }

    if (routine.target === 'local') {
      const problem = await projectFolderProblem(project.root)
      if (problem !== null) return { ok: false, message: problem }
      try {
        const session = deps.chats.createSavedSession(project.root, null, agent, {
          name: routine.name,
          firstMessage: routine.prompt,
        })
        const updated = deps.routines.recordRun(routine.id) ?? routine
        return {
          ok: true,
          kind: 'saved-session',
          session,
          worktreePath: null,
          branch: null,
          warning: null,
          routine: updated,
        }
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    }

    const created = await deps.worktrees.createForRoutine(project.root, routine.name)
    if (!created.ok) return { ok: false, message: created.message }
    if (!deps.projects.find(project.root)) return { ok: false, message: notListed }
    try {
      const session = deps.chats.createSavedSession(project.root, created.path, agent, {
        name: routine.name,
        firstMessage: routine.prompt,
      })
      const updated = deps.routines.recordRun(routine.id) ?? routine
      return {
        ok: true,
        kind: 'saved-session',
        session,
        worktreePath: created.path,
        branch: created.branch,
        warning: created.warning,
        routine: updated,
      }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  }

  handle(IpcChannel.listRoutines, () => allRoutines())

  // Another computer's goes there: one of its projects, or by its id.
  handle(IpcChannel.createRoutine, async (_event, value): Promise<RoutineResult> => {
    const parsed = routineDraft.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid routine.' }
    const { projectId } = parsed.data
    const there = projectId === null ? null : computerOfId(projectId)
    if (there === undefined) return { ok: false, message: NOT_ADDED }
    return there === null
      ? routineActions.create(parsed.data)
      : there.routines.createRoutine(parsed.data)
  })

  handle(IpcChannel.updateRoutine, async (_event, ...args): Promise<RoutineResult> => {
    const parsed = z.tuple([rowId, routineChanges]).safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid routine.' }
    const [id, changes] = parsed.data
    const there = computerOfId(id)
    if (there === undefined) return { ok: false, message: NOT_ADDED }
    return there === null
      ? routineActions.update(id, changes)
      : there.routines.updateRoutine(id, changes)
  })

  handle(IpcChannel.duplicateRoutine, async (_event, value): Promise<RoutineResult> => {
    const parsed = rowId.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid routine.' }
    const there = computerOfId(parsed.data)
    if (there === undefined) return { ok: false, message: NOT_ADDED }
    return there === null
      ? routineActions.duplicate(parsed.data)
      : there.routines.duplicateRoutine(parsed.data)
  })

  handle(IpcChannel.deleteRoutine, async (_event, value): Promise<DeleteRoutineResult> => {
    const parsed = rowId.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid routine.' }
    const there = computerOfId(parsed.data)
    if (there === undefined) return { ok: false, message: NOT_ADDED }
    return there === null
      ? routineActions.delete(parsed.data)
      : there.routines.deleteRoutine(parsed.data)
  })

  // Another computer's runs there, with one of its agents.
  handle(IpcChannel.runRoutine, async (_event, value): Promise<RunRoutineResult> => {
    const parsed = runRoutineRequest.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const there = computerOfId(parsed.data.routineId)
    if (there === undefined) return { ok: false, message: NOT_ADDED }
    return there === null ? routineActions.run(parsed.data) : there.routines.runRoutine(parsed.data)
  })

  /**
   * A turn of the Tasks page's chat, of this window's or of a computer
   * connected to this one, whose conversations go by ids of their own (see
   * `computerConversation`).
   */
  const issueChatTurn = (
    turn: ChatTurn,
    onActivity: (activity: ChatActivity) => void,
  ): Promise<ChatResult<ChatOutcome>> => {
    const { agentId: writer, ...rest } = turn
    return chatResult(async () => {
      const agent = writerAgent(writer, deps.providers, deps.models.catalogs())
      const projects = deps.projects.list()
      return deps.issueChat.writers.send(agent, { ...rest, projects }, onActivity)
    })
  }
  const stopIssueChat = (conversation: string) => {
    void deps.issueChat.writers.stop(conversation)
  }
  const forgetIssueChat = (conversation: string) => {
    deps.issueChat.writers.forget(conversation)
  }

  on(IpcChannel.warmIssueChat, () => {
    deps.issueChat.writers
      .warm()
      .catch((error: unknown) => console.error("Could not start the chat's OpenCode:", error))
  })
  // About one of this computer's projects.
  handle(IpcChannel.sendIssueChat, async (_event, value): Promise<ChatResult<ChatOutcome>> => {
    const parsed = chatTurn.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const turn = parsed.data
    // What is attached goes by its whole path: a file or a folder picked or
    // dropped where it is, and a pasted file as the chat's own copy.
    if (!turn.attachments.every((attachment) => path.isAbsolute(attachment.path))) {
      return { ok: false, message: 'Invalid request.' }
    }
    return issueChatTurn(turn, (activity) =>
      send(IpcChannel.issueChatActivity, turn.conversation, activity),
    )
  })
  on(IpcChannel.stopIssueChat, (value) => {
    const parsed = chatConversation.safeParse(value)
    if (parsed.success) stopIssueChat(parsed.data)
  })
  on(IpcChannel.forgetIssueChat, (value) => {
    const parsed = chatConversation.safeParse(value)
    if (parsed.success) forgetIssueChat(parsed.data)
  })
  handle(IpcChannel.saveChatMedia, async (_event, value): Promise<ChatResult<ChatMedia>> => {
    const parsed = chatMediaSource.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    if ((parsed.data.bytes?.byteLength ?? 0) > MAX_CHAT_MEDIA_BYTES) {
      return { ok: false, message: 'The file is too large.' }
    }
    return chatResult(() => deps.issueChat.media.save(parsed.data))
  })
  handle(IpcChannel.pickChatMedia, async (_event, value): Promise<ChatMediaAttached> => {
    const parsed = chatMediaPick.safeParse(value)
    if (!parsed.success) return { attached: [], failed: [] }
    const window = deps.getWindow()
    const options: Electron.OpenDialogOptions = {
      title: 'Attach',
      buttonLabel: 'Attach',
      properties: attachDialogProperties(parsed.data, process.platform),
    }
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    if (picked.canceled) return { attached: [], failed: [] }
    return deps.issueChat.media.saveAll(picked.filePaths)
  })
  handle(IpcChannel.readChatMedia, async (_event, value): Promise<Uint8Array | null> => {
    const parsed = z.string().min(1).safeParse(value)
    return parsed.success ? deps.issueChat.media.read(parsed.data) : null
  })
  handle(IpcChannel.chatMediaThumbnail, async (_event, value): Promise<string | null> => {
    const parsed = z.string().min(1).safeParse(value)
    return parsed.success ? deps.issueChat.media.thumbnail(parsed.data) : null
  })
  on(IpcChannel.discardChatMedia, (value) => {
    const parsed = z.array(z.string().min(1)).max(10_000).safeParse(value)
    if (parsed.success) void deps.issueChat.media.discard(parsed.data)
  })

  on(IpcChannel.writeClipboardText, (value) => {
    const parsed = clipboardText.safeParse(value)
    if (!parsed.success) return
    clipboard.writeText(parsed.data).catch((error: unknown) => {
      console.error('Could not put text on the clipboard:', error)
    })
  })

  // Also the links of a document window's file.
  on(IpcChannel.openExternalLink, openExternalLink, (_document, value) => openExternalLink(value))

  handle(IpcChannel.getRemoteState, () => deps.remote.getState())
  deps.remote.on('changed', () => send(IpcChannel.remoteStateChanged, deps.remote.getState()))
  deps.remote.on('paired', (name) => send(IpcChannel.computerPaired, name))
  handle(IpcChannel.setRemoteSharing, async (_event, value) => {
    const parsed = z.boolean().safeParse(value)
    if (parsed.success) await deps.remote.setSharing(parsed.data)
  })
  on(IpcChannel.startPairing, () => deps.remote.startPairing())
  on(IpcChannel.stopPairing, () => deps.remote.stopPairing())
  on(IpcChannel.removePairedComputer, (id) => {
    const parsed = computerId.safeParse(id)
    if (parsed.success) deps.remote.removePaired(parsed.data)
  })
  handle(
    IpcChannel.addComputer,
    (_event, address, code, replacing): Promise<AddComputerResult> | AddComputerResult => {
      const parsedAddress = z.string().max(1_000).safeParse(address)
      if (!parsedAddress.success) return { ok: false, error: 'invalid-address' }
      const parsedCode = z
        .string()
        .regex(/^\d{6}$/)
        .safeParse(code)
      if (!parsedCode.success) return { ok: false, error: 'wrong-code' }
      // Not a computer added before: pairing must not add one beside it instead.
      const parsedReplacing = computerId.optional().safeParse(replacing ?? undefined)
      if (!parsedReplacing.success) throw new Error('Not the id of a computer.')
      return deps.remote.addComputer(parsedAddress.data, parsedCode.data, parsedReplacing.data)
    },
  )
  on(IpcChannel.removeComputer, (id) => {
    const parsed = computerId.safeParse(id)
    if (!parsed.success) return
    deps.remote.removeComputer(parsed.data)
    // Added again, its group is expanded.
    deps.sidebar.retainComputers(deps.remote.getState().computers.map((computer) => computer.id))
  })
  on(IpcChannel.reconnectComputer, (id) => {
    const parsed = computerId.safeParse(id)
    if (parsed.success) deps.remote.reconnectComputer(parsed.data)
  })
  on(IpcChannel.openLocalNetworkSettings, () => {
    if (process.platform !== 'darwin') return
    shell
      .openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork')
      .catch((error: unknown) => console.error('Could not open the Local Network settings:', error))
  })

  /**
   * The agents a session of this computer's projects starts with, as their
   * New Session menus list them; `null` while Hoot is still finding them.
   */
  const remoteAgents = (): RemoteAgent[] | null => {
    const tools = deps.tools.getState()
    const providers = deps.providers.getState()
    if (agentsChecking(tools, providers)) return null
    const launchSettings = deps.launchSettings.all()
    const marked = chatAgent(tools, providers, launchSettings)
    const catalogs = deps.models.catalogs()
    const states = new Map(deps.agents.getState().agents.map((state) => [state.id, state]))
    return usableChatAgents(tools, providers, launchSettings).map((agent) => {
      const provider = findProvider(providers.providers, agent.providerId)
      const title = agentTitleParts(agent, provider, states.get(agent.harness), catalogs)
      return {
        id: agent.id,
        harness: agent.harness,
        name: agentName(agent, providers),
        model: title.model,
        effort: title.effort,
        // As the menus badge the harness's icon.
        mark: provider === undefined || provider.own !== null ? null : providerMark(provider),
        isDefault: marked?.id === agent.id,
      }
    })
  }

  /** A saved session of this computer's, not a chat. */
  const savedSession = (id: string) => (deps.chats.get(id)?.projectRoot ?? null) !== null

  /** A chat of this computer's, not a saved session. */
  const chat = (id: string) => {
    const found = deps.chats.get(id)
    return found !== undefined && found.projectRoot === null
  }

  /**
   * What the file panels of the computers connected to this one follow, by
   * viewer, and how many times each asked, of which the last counts.
   */
  const viewerWatches = new Map<string, { watcher: FileWatcher; requests: number }>()
  /** A viewer shows none of this computer's sessions nor files any more. */
  const viewerGone = (viewer: string) => {
    viewerLeft(viewer)
    viewerWatches.get(viewer)?.watcher.dispose()
    viewerWatches.delete(viewer)
  }

  // What the window of a computer connected to this one does here: with the
  // sessions of this computer's projects and chats, with their saved sessions
  // and chats, archived or not, with the files of their folders, with the
  // issues and with the routines, checked as this window's requests are.
  deps.remote.setHostApi({
    ready: async () => {
      await deps.sessionHost?.ready
      await Promise.all([deps.worktrees.listAll(), deps.projectFolders.list()])
    },
    state: () => ({
      sessions: deps.sessions.list(),
      savedSessions: deps.chats.listSavedSessions(),
      chats: deps.chats.list(),
      archived: deps.chats.listArchived(),
      worktrees: deps.worktrees.known(),
      projectFolders: deps.projectFolders.known(),
      agents: remoteAgents(),
    }),
    getSessionSnapshot: async (value) => {
      const parsed = sessionId.safeParse(value)
      if (!parsed.success || !deps.sessions.knows(parsed.data)) return null
      // What its hooks reported meanwhile stays for this computer's window.
      return deps.sessions.getSnapshot(parsed.data, true)
    },
    startSession: async (value) => {
      const parsed = startSessionRequest.safeParse(value)
      // Of no issue: an issue goes to an agent there as its Send has it, in a worktree of its own.
      if (!parsed.success || parsed.data.issueId !== null) {
        return { ok: false, message: 'Invalid session request.' }
      }
      // Starting it again would end the one that runs, which its window here may show.
      const record = parsed.data.savedSessionId ?? parsed.data.chatId ?? null
      if (record !== null && deps.sessions.runsOf(record)) {
        return { ok: false, message: 'The session is already open.' }
      }
      return startSession(parsed.data)
    },
    closeSession: async (value) => {
      const parsed = sessionId.safeParse(value)
      if (parsed.success && deps.sessions.knows(parsed.data)) await deps.sessions.close(parsed.data)
    },
    writeSession: (...args) => {
      const parsed = writeArguments.safeParse(args)
      if (!parsed.success || !deps.sessions.knows(parsed.data[0])) return
      const [id, data, binary] = parsed.data
      deps.sessions.write(id, data, binary === true)
    },
    resizeSession: (viewer, ...args) => {
      const parsed = resizeArguments.safeParse(args)
      if (!parsed.success) return
      const [id, cols, rows] = parsed.data
      if (deps.sessions.knows(id)) viewSession(id, viewer, cols, rows)
    },
    leaveSession: (viewer, value) => {
      const parsed = sessionId.safeParse(value)
      if (parsed.success) leaveSession(parsed.data, viewer)
    },
    viewerLeft: viewerGone,
    renameSession: (...args) => {
      const parsed = z.tuple([sessionId, z.string().max(10_000).nullable()]).safeParse(args)
      if (parsed.success && deps.sessions.knows(parsed.data[0])) {
        deps.sessions.setCustomName(...parsed.data)
      }
    },
    createSavedSession: async (...args) => {
      const parsed = savedSessionArguments.safeParse(args)
      return parsed.success
        ? createSavedSession(...parsed.data)
        : { ok: false, message: 'Invalid request.' }
    },
    renameSavedSession: (...args) => {
      const parsed = z.tuple([sessionId, z.string().max(10_000)]).safeParse(args)
      if (parsed.success && savedSession(parsed.data[0])) deps.chats.rename(...parsed.data)
    },
    setSavedSessionTitle: (...args) => {
      const parsed = z.tuple([sessionId, z.string().max(10_000)]).safeParse(args)
      if (parsed.success && savedSession(parsed.data[0])) deps.chats.setTitle(...parsed.data)
    },
    deleteSavedSession: (value) => deleteChat(value, true),
    createChat: async (value) => {
      const parsed = agentId.safeParse(value)
      return parsed.success ? createChat(parsed.data) : { ok: false, message: 'Invalid agent.' }
    },
    renameChat: (...args) => {
      const parsed = z.tuple([sessionId, z.string().max(10_000)]).safeParse(args)
      if (parsed.success && chat(parsed.data[0])) deps.chats.rename(...parsed.data)
    },
    setChatTitle: (...args) => {
      const parsed = z.tuple([sessionId, z.string().max(10_000)]).safeParse(args)
      if (parsed.success && chat(parsed.data[0])) deps.chats.setTitle(...parsed.data)
    },
    deleteChat: (value) => deleteChat(value, false),
    archiveSession: async (value) => {
      const parsed = sessionId.safeParse(value)
      return parsed.success ? archiveChat(parsed.data) : { ok: false, message: 'Invalid request.' }
    },
    unarchiveSession: async (value) => {
      const parsed = sessionId.safeParse(value)
      return parsed.success
        ? unarchiveChat(parsed.data)
        : { ok: false, message: 'Invalid request.' }
    },
    listFolder: async (...args) => {
      const parsed = folderEntryArguments.safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not a folder of the panel.' }
      return files.listFolder(...parsed.data)
    },
    listFiles: async (...args) => {
      const parsed = folderArguments.safeParse(args)
      return parsed.success ? files.listFiles(...parsed.data) : { files: [], changed: [] }
    },
    findFile: async (...args) => {
      const parsed = findFileArguments.safeParse(args)
      const found = parsed.success ? await files.findFile(...parsed.data) : null
      // The other computer's window opens only what is in the folders it shows.
      return found === null || isOutsidePath(found.path) ? null : found
    },
    readFile: async (...args) => {
      const parsed = folderEntryArguments.safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not a file of the panel.' }
      const result = await files.readFile(...parsed.data)
      if (result.kind !== 'image') return result
      const base64 = Buffer.from(result.bytes).toString('base64')
      return { kind: 'image', base64, version: result.version }
    },
    writeFile: async (...args) => {
      const parsed = writeFileArguments.safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not a file of the panel.' }
      return files.writeFile(...parsed.data)
    },
    addFile: async (...args) => {
      const parsed = z
        .tuple([...panelFolder, entryPath, z.string().max(1_024), hostAddedFile])
        .safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not a file of the panel.' }
      const [root, worktreePath, document, name, base64] = parsed.data
      // Where the picture was on the other computer says nothing here.
      return files.addFile(root, worktreePath, document, name, Buffer.from(base64, 'base64'), '')
    },
    watchFiles: (viewer, ...args) => {
      const parsed = watchFilesArguments.safeParse(args)
      if (!parsed.success) return
      const [root, worktreePath, entries] = parsed.data
      let watch = viewerWatches.get(viewer)
      if (root === null) {
        watch?.watcher.dispose()
        viewerWatches.delete(viewer)
        return
      }
      if (watch === undefined) {
        const watcher = deps.newFileWatcher()
        // To that window alone, by this computer's path of the folder.
        watcher.on('changed', (folder, entry) =>
          deps.remote.tell(viewer, 'filesChanged', folder, entry),
        )
        watch = { watcher, requests: 0 }
        viewerWatches.set(viewer, watch)
      }
      const current = watch
      const request = ++current.requests
      void deps.folderAccess.folder(root, worktreePath).then((folder) => {
        if (viewerWatches.get(viewer) !== current || current.requests !== request) return
        current.watcher.watch(folder, folder === null ? [] : entries)
      })
    },
    entryLocation: async (...args) => {
      const parsed = folderEntryArguments.safeParse(args)
      return parsed.success ? files.entryLocation(...parsed.data) : null
    },
    createEntry: async (...args) => {
      const parsed = folderEntryArguments.safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not an entry of the panel.' }
      return files.createEntry(...parsed.data)
    },
    renameEntry: async (...args) => {
      const parsed = renameEntryArguments.safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not an entry of the panel.' }
      return files.renameEntry(...parsed.data)
    },
    trashEntries: async (...args) => {
      const parsed = trashEntriesArguments.safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not entries of the panel.' }
      return files.trashEntries(...parsed.data)
    },
    newWorktreeOptions: async (...args) => {
      // No worktree to make it from comes as `null`.
      const parsed = z.tuple([projectRoot, z.string().min(1).nullable()]).safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid project.' }
      const [root, from] = parsed.data
      return deps.worktrees.newWorktreeOptions(root, from ?? undefined)
    },
    worktreeSubmodules: async (...args) => {
      const parsed = submoduleArguments.safeParse(args)
      return parsed.success ? deps.worktrees.submodules(...parsed.data) : []
    },
    createWorktree: async (value) => {
      const parsed = createWorktreeRequest.safeParse(value)
      if (!parsed.success) return { ok: false, reason: 'invalid', message: 'Invalid request.' }
      return worktreeActions.createWorktree(parsed.data)
    },
    removeWorktree: async (...args) => {
      const parsed = worktreeArguments.safeParse(args)
      if (!parsed.success || !deps.projects.find(parsed.data[0])) {
        return { ok: false, message: 'Invalid request.' }
      }
      return worktreeActions.removeWorktree(...parsed.data)
    },
    mergeWorktree: async (...args) => {
      const parsed = mergeWorktreeArguments.safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid request.' }
      return worktreeActions.mergeWorktree(...parsed.data)
    },
    worktreeLosses: async (...args) => {
      const parsed = worktreeArguments.safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid request.' }
      return worktreeActions.worktreeLosses(...parsed.data)
    },
    deleteWorktree: async (...args) => {
      const parsed = deleteWorktreeArguments.safeParse(args)
      if (!parsed.success) return { ok: false, reason: 'failed', message: 'Invalid request.' }
      return worktreeActions.deleteWorktree(...parsed.data)
    },
    windowFocused: () => {
      deps.worktrees.refreshAll()
      deps.projectFolders.refreshAll()
    },
    // Those of this computer alone: an id of another computer's means nothing here.
    issues: () => deps.issues.list(),
    createIssue: async (value) => {
      const parsed = newIssue.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid issue.' }
      return issueActions.createIssue(parsed.data)
    },
    updateIssue: async (...args) => {
      const parsed = z.tuple([rowId, issueChanges]).safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid issue.' }
      return issueActions.updateIssue(...parsed.data)
    },
    deleteIssue: async (value) => {
      const parsed = rowId.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid issue.' }
      return issueActions.deleteIssue(parsed.data)
    },
    sendIssueToAgent: async (...args) => {
      const parsed = z.tuple([projectRoot, rowId, agentId]).safeParse(args)
      if (!parsed.success) return { ok: false, reason: 'invalid', message: 'Invalid request.' }
      return sendIssueToAgent(...parsed.data)
    },
    queue: () => deps.workQueue.list(),
    enqueueIssue: async (...args) => {
      const parsed = z.tuple([rowId, agentId]).safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid request.' }
      return queueActions.enqueue(...parsed.data)
    },
    dequeueIssue: async (value) => {
      const parsed = rowId.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid request.' }
      deps.workQueue.dequeue(parsed.data)
      return { ok: true }
    },
    setQueuedAgent: async (...args) => {
      const parsed = z.tuple([rowId, agentId]).safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid request.' }
      return queueActions.setAgent(...parsed.data)
    },
    // Nothing of the other computer's can be attached: its paths say nothing here.
    sendIssueChat: async (computer, value) => {
      const parsed = chatTurn.safeParse(value)
      if (!parsed.success || parsed.data.attachments.length > 0) {
        return { ok: false, message: 'Invalid request.' }
      }
      const { conversation } = parsed.data
      return issueChatTurn(
        { ...parsed.data, conversation: computerConversation(computer, conversation) },
        (activity) =>
          deps.remote.tellComputer(computer, 'issueChatActivity', conversation, activity),
      )
    },
    stopIssueChat: (computer, value) => {
      const parsed = chatConversation.safeParse(value)
      if (parsed.success) stopIssueChat(computerConversation(computer, parsed.data))
    },
    forgetIssueChat: (computer, value) => {
      const parsed = chatConversation.safeParse(value)
      if (parsed.success) forgetIssueChat(computerConversation(computer, parsed.data))
    },
    addIssueMedia: async (...args) => {
      const parsed = z.tuple([z.string().max(255), hostAddedIssueMedia]).safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Invalid file.' }
      const [type, base64] = parsed.data
      return deps.issueMedia.add(type, Buffer.from(base64, 'base64'))
    },
    // By the name of a file kept, or by the path of a picture or a video on this computer.
    readIssueMedia: async (...args) => {
      const parsed = z.tuple([z.string().max(4_096), byteCount, byteCount]).safeParse(args)
      if (!parsed.success) return null
      const [file, start, length] = parsed.data
      const part = await deps.issueMedia.read(
        file,
        start,
        Math.min(length, MAX_ISSUE_MEDIA_PART_BYTES),
      )
      if (part === null) return null
      return { base64: Buffer.from(part.bytes).toString('base64'), size: part.size }
    },
    // Those of this computer alone, as are the issues.
    routines: () => deps.routines.list(),
    createRoutine: async (value) => {
      const parsed = routineDraft.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid routine.' }
      return routineActions.create(parsed.data)
    },
    updateRoutine: async (...args) => {
      const parsed = z.tuple([rowId, routineChanges]).safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid routine.' }
      return routineActions.update(...parsed.data)
    },
    duplicateRoutine: async (value) => {
      const parsed = rowId.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid routine.' }
      return routineActions.duplicate(parsed.data)
    },
    deleteRoutine: async (value) => {
      const parsed = rowId.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid routine.' }
      return routineActions.delete(parsed.data)
    },
    runRoutine: async (value) => {
      const parsed = runRoutineRequest.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid request.' }
      return routineActions.run(parsed.data)
    },
  })

  // What the computers connected to this one follow of it, as it happens.
  const { broadcast } = deps.remote
  deps.sessions.on('data', (id, data, seq) => broadcast('sessionData', id, data, seq ?? null))
  deps.sessions.on('updated', (session) => broadcast('sessionUpdated', session))
  deps.sessions.on('hook-event', (id, report) => broadcast('sessionHookEvent', id, report))
  deps.sessions.on('started', (session) => broadcast('sessionsAdded', [session]))
  deps.sessions.on('restored', (sessions) => {
    if (sessions.length > 0) broadcast('sessionsAdded', sessions)
  })
  deps.sessions.on('closed', (session) => broadcast('sessionClosed', session.id))
  deps.sessions.on('renamed', (id, name) => broadcast('sessionRenamed', id, name))
  deps.chats.on('saved-changed', (sessions) => broadcast('savedSessionsChanged', sessions))
  deps.chats.on('changed', (chats) => broadcast('chatsChanged', chats))
  deps.chats.on('archived-changed', (sessions) => broadcast('archivedChanged', sessions))
  deps.worktrees.on('changed', (root, worktrees) => broadcast('worktreesChanged', root, worktrees))
  deps.worktrees.on('removed', (root, paths) => broadcast('worktreesRemoved', root, paths))
  deps.projectFolders.on('changed', (root, folder) =>
    broadcast('projectFolderChanged', root, folder),
  )
  /** The agents the computers were told of last, if any were. */
  let agentsSent: string | null = null
  const agentsChanged = () => {
    const agents = remoteAgents()
    const text = JSON.stringify(agents)
    if (text === agentsSent) return
    agentsSent = text
    broadcast('agentsChanged', agents)
  }
  deps.tools.on('changed', agentsChanged)
  deps.providers.on('changed', agentsChanged)
  deps.launchSettings.on('changed', agentsChanged)
  // An agent's own models and the model its configuration starts with are
  // read as it is detected, which its title shows.
  deps.agents.on('changed', agentsChanged)
}
