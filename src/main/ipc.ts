import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import {
  app,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  shell,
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
  type NewSessionOptions,
  type SavedSessionInfo,
} from '../shared/chats'
import { APPEARANCES } from '../shared/appearance'
import type { ExtensionButton, TurnExtensionResult } from '../shared/browser-extensions'
import {
  MAX_CHAT_VIEW_ROWS,
  PLAN_MODES,
  type ChatViewAnswer,
  type ChatViewChange,
  type ChatViewCommand,
  type ChatViewRetraction,
  type ChatViewSendResult,
  type ChatViewSteerResult,
  type ChatViewSubagent,
  type ChatViewUsage,
  type ThoughtTranslation,
} from '../shared/chat-view'
import {
  MAX_PROMPT_TEXT_LENGTH,
  MAX_SKILL_DESCRIPTION_LENGTH,
  MAX_SKILL_INSTRUCTIONS_LENGTH,
  PROMPT_IDS,
  type SkillText,
} from '../shared/builtins'
import {
  IpcChannel,
  type ArchiveChatResult,
  type CreateProjectResult,
  type CreateSavedSessionResult,
  type DeleteChatResult,
  type SessionStartAnswer,
  type ShownPanels,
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
  CHATS_FOLDER,
  MAX_ADDED_FILE_BYTES,
  MAX_OPENED_FILE_BYTES,
  isMarkdownPath,
  isOutsidePath,
  type AddFileResult,
  type AddressChanges,
  type CreateEntryResult,
  type EntryMove,
  type FileVersion,
  type FolderListing,
  type FoundFile,
  type ListFolderResult,
  type MoveEntriesResult,
  type ReadFileResult,
  type RenameEntryResult,
  type TrashEntriesResult,
  type WriteFileResult,
} from '../shared/files'
import { agentTitleParts } from '../shared/agent-models'
import { MAX_PROMPT_LENGTH } from '../shared/hoot-cli'
import { LANGUAGE_CHOICES } from '../shared/i18n/languages'
import {
  MAX_CHAT_TEXT_LENGTH,
  type ChatActivity,
  type ChatOutcome,
  type ChatResult,
  type ChatTurn,
} from '../shared/issue-chat'
import type { IssueNames, IssueNaming } from '../shared/issue-naming'
import type { InfoBarReport } from '../shared/info-bar'
import { browserLink, siteOf, type SiteIcon } from '../shared/links'
import type { ChosenFolder, CreateProjectRequest } from '../shared/new-projects'
import { messages } from '../shared/i18n/messages'
import { ProgramStatusRecords, type ProgramState } from '../shared/program-status'
import {
  isRemotePath,
  parseRemoteId,
  parseRemotePath,
  type AddComputerResult,
  type RemoteAgent,
} from '../shared/remote'
import {
  SCHEDULED_TASK_NAME_MAX_LENGTH,
  SCHEDULED_TASK_PROMPT_MAX_LENGTH,
  SCHEDULED_TASK_TARGETS,
  type DeleteScheduledTaskResult,
  type RunScheduledTaskRequest,
  type RunScheduledTaskResult,
  type ScheduledRun,
  type ScheduledTask,
  type ScheduledTaskChanges,
  type ScheduledTaskDraft,
  type ScheduledTaskResult,
} from '../shared/scheduled-tasks'
import type { SessionInfo } from '../shared/session'
import { MAX_SKILL_SOURCE_LENGTH, type SkillFolder, type SkillRef } from '../shared/skills'
import {
  agentName,
  canRun,
  CLAUDE_ROLES,
  findProvider,
  leavesRolesToClaude,
  modelMapOn,
  ownProvider,
  providerMark,
  type KeyHeader,
  type ProviderCloud,
  type WireFormat,
} from '../shared/providers'
import { CODING_TOOL_IDS, TOOL_IDS, writesIssues, type CodingToolId } from '../shared/tools'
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
import { completeIssue, discardIssue } from './issues/worktree-outcomes'
import type { ChatAgent, ChatManager, PreparedChatSession } from './chats/chat-manager'
import type { FileOpener, FileOpenRequests } from './files/file-opener'
import type { FileWatcher } from './files/file-watcher'
import { findFile, typedFileAddress } from './files/find-file'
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
import { moveEntries } from './files/move-entries'
import { findNamedFile } from './files/named-files'
import type { OutsideFiles } from './files/outside-files'
import { namingTurn } from './issue-chat/turns'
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
  issueMediaExtension,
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
import type { NewProjects } from './projects/new-projects'
import type { ProjectFolders } from './projects/project-folders'
import { projectIcon } from './projects/project-icon'
import type { ProjectStore } from './projects/project-store'
import type { SessionHostStatus } from '../shared/pty-protocol'
import type { QuitGuard } from './quit-guard'
import { remoteAddRefusal, type ComputerMirror } from './remote/computer-mirror'
import { listingParts } from './remote/remote-host'
import {
  addressChanges,
  hostAddedFile,
  hostAddedIssueMedia,
  MAX_ISSUE_MEDIA_PART_BYTES,
  sentRunResult,
  sentSession,
  sentTaskResult,
  type DeleteIssueResult,
  type SentRunRequest,
  type SentTaskDraft,
} from './remote/remote-protocol'
import type { RemoteService } from './remote/remote-service'
import type { ScheduledTaskStore } from './scheduled/scheduled-task-store'
import type { KeepAwake } from './scheduled/keep-awake'
import type { Scheduler } from './scheduled/scheduler'
import type { ModelsDev } from './providers/models-dev'
import type { ProviderService } from './providers/provider-service'
import {
  issueAgentFirstMessage,
  plainFirstMessage,
  type AgentLaunch,
  type SentIssue,
} from './session/launch'
import { WINDOW, type SessionChatViews } from './session/chat-view-hub'
import { NOT_BACK } from './session/session-chats'
import { saveGivenPicture } from './session/given-picture'
import { SessionError, type SessionManager } from './session/session-manager'
import { SessionSizes, type TerminalSize } from './session/session-sizes'
import type { SessionStartRequests } from './session/session-starts'
import type { SessionRun, ThoughtTranslator } from './session/thought-translator'
import type { BrowserPages } from './browser/browser-pages'
import type { BrowserExtensions } from './browser/extensions/browser-extensions'
import type { AppearanceStore } from './settings/appearance-store'
import type { AutoStartStore } from './settings/auto-start-store'
import type { BuiltinsStore } from './settings/builtins-store'
import type { FilePanelStore } from './settings/file-panel-store'
import type { FontStore } from './settings/font-store'
import type { LanguageStore } from './settings/language-store'
import type { LaunchSettingsStore } from './settings/launch-settings-store'
import type { SidebarStateStore } from './settings/sidebar-state-store'
import type { SiteIcons } from './site-icons'
import type { SkillsService } from './skills/skills-service'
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
  scheduledTasks: ScheduledTaskStore
  /** Runs the scheduled tasks as they come due. */
  scheduler: Pick<Scheduler, 'start'>
  /** Whether this computer stays awake for them. */
  keepAwake: Pick<KeepAwake, 'on' | 'turn'>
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
  /** The window shows these panels now, and none of the others. */
  panelsShown(panels: ShownPanels): void
  /** How many issues the Tasks page's queue starts by itself to have under way at once. */
  autoStart: Pick<AutoStartStore, 'limit' | 'setLimit'>
  /** The prompts and skills Hoot comes with, as the user has them. */
  builtins: BuiltinsStore
  /** The skills the user has for the agents of this computer. */
  skills: SkillsService
  /** Which folders the file panel may read and write files in. */
  folderAccess: FolderAccess
  /** The files the user opened among the tabs of a folder they are not in, by their paths. */
  outsideFiles: OutsideFiles
  /** The icons of the sites that agents link to. */
  siteIcons: SiteIcons
  /** The entries the file panel follows: its open files and expanded folders. */
  fileWatcher: FileWatcher
  /** One more, for the file panel of a computer connected to this one. */
  newFileWatcher(): FileWatcher
  /** Opens Markdown files by their full paths, in tabs of the window. */
  fileOpener: FileOpener
  /** The files the window is to open in tabs. */
  fileOpenRequests: FileOpenRequests
  appearance: AppearanceStore
  language: LanguageStore
  fonts: FontStore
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
  /** The saved sessions. */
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
  /** The chat views of this computer's sessions. */
  chatViews: SessionChatViews
  /** Says what their agents thought in the language of the interface. */
  thoughtTranslator: Pick<ThoughtTranslator, 'translate'>
  worktrees: WorktreeService
  /** The merges of worktrees by their own agents, which Hoot follows up. */
  worktreeMerges: WorktreeMerges
  /** The projects' own folders: whether each is there, and what is checked out in it. */
  projectFolders: ProjectFolders
  /** The sessions hoot asked for, which the window answers. */
  sessionStarts: SessionStartRequests
  /** The pages beside the sessions, whose requests to the window the window answers. */
  browserPages: Pick<BrowserPages, 'answer'>
  /** Runs the extensions that are on as it is called first. */
  browserExtensions(): BrowserExtensions
  /** The agents that write issues in the phone's chat, and name those written in the New task form. */
  issueWriters: IssueWriters
  /** The folders of the projects the user creates. */
  newProjects: Pick<NewProjects, 'chosen' | 'cloneFolder' | 'make' | 'cancel'>
  isGitInstalled(): Promise<boolean>
  /** Has macOS offer to install Git, or opens the page to download it from. */
  installGit(): void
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
const newSessionOptions = z.strictObject({
  firstMessage: z.string().max(MAX_PROMPT_LENGTH).optional(),
  providerId: z.string().min(1).max(100).optional(),
  model: z.string().max(1_000).nullable().optional(),
  effort: z.string().min(1).max(100).nullable().optional(),
}) satisfies z.ZodType<NewSessionOptions>
const createWorktreeRequest = z.object({
  projectRoot,
  name: z.string().max(10_000),
  agentId: z.string().min(1).max(100),
  base: z.string().min(1),
  nested: z
    .array(z.object({ relativePath: z.string().min(1), base: z.string().min(1) }))
    .max(1_000),
  session: newSessionOptions.optional(),
}) satisfies z.ZodType<CreateWorktreeRequest>
const repositoryAddress = z.string().max(10_000)
/** A folder picked to clone a repository into; `null` for the one Hoot takes. */
const cloneParent = z.string().min(1).nullable()
const projectName = z.string().max(1_000)
const createProjectRequest = z.object({
  name: projectName,
  icon: projectIcon.nullable(),
  source: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('folder'), path: z.string().min(1) }),
    z.object({
      kind: z.literal('repository'),
      address: repositoryAddress,
      parent: cloneParent,
    }),
  ]),
}) satisfies z.ZodType<CreateProjectRequest>
const editProjectArguments = z.tuple([projectRoot, projectName, projectIcon.nullable()])
/** An agent, by its id. */
const agentId = z.string().min(1).max(100)
const savedSessionArguments = z.union([
  z.tuple([projectRoot, z.string().min(1).nullable(), agentId]),
  z.tuple([projectRoot, z.string().min(1).nullable(), agentId, newSessionOptions]),
])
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
const chatViewText = z.tuple([sessionId, z.string().max(MAX_PROMPT_LENGTH)])
const chatViewSendHow = z.enum(['now', 'queue', 'steer'])

/** The session, text, and send mode of a chat send; an unknown mode is `now`. */
function chatViewSendOf(args: unknown[]): [string, string, 'now' | 'queue' | 'steer'] | null {
  const parsed = z
    .tuple([sessionId, z.string().max(MAX_PROMPT_LENGTH), z.unknown().optional()])
    .safeParse(args)
  if (!parsed.success) return null
  const how = chatViewSendHow.safeParse(parsed.data[2])
  return [parsed.data[0], parsed.data[1], how.success ? how.data : 'now']
}
const thoughtText = z.tuple([sessionId, z.string().min(1).max(MAX_CHAT_TEXT_LENGTH)])
const chatViewAnswer = z.union([
  z.strictObject({ allow: z.literal(false) }),
  z.strictObject({
    allow: z.literal(true),
    always: z.boolean().optional(),
    answers: z.record(z.string(), z.string()).optional(),
    mode: z.enum(PLAN_MODES).optional(),
  }),
]) satisfies z.ZodType<ChatViewAnswer>
const chatViewChange = z.union([
  z.strictObject({
    model: z.string().max(1_000).nullable(),
    providerId: z.string().min(1).max(100),
  }),
  z.strictObject({ effort: z.string().min(1).max(100) }),
  z.strictObject({ mode: z.string().min(1).max(100) }),
]) satisfies z.ZodType<ChatViewChange>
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
const scheduledTaskDraft = z.strictObject({
  name: z.string().max(SCHEDULED_TASK_NAME_MAX_LENGTH * 4),
  prompt: z.string().max(SCHEDULED_TASK_PROMPT_MAX_LENGTH),
  projectId: rowId.nullable(),
  target: z.enum(SCHEDULED_TASK_TARGETS),
  agentId: agentId.nullable(),
  // Whether it is one, the store tells.
  schedule: z.string().max(1_000).nullable(),
  // Only a Hoot from before says so.
  pinned: z.boolean().optional(),
}) satisfies z.ZodType<ScheduledTaskDraft>
/** One from another computer's Hoot, which leaves the schedule out if it is from before tasks had one. */
const sentScheduledTaskDraft = scheduledTaskDraft.extend({
  schedule: scheduledTaskDraft.shape.schedule.default(null),
}) satisfies z.ZodType<ScheduledTaskDraft, SentTaskDraft>
const scheduledTaskChanges = scheduledTaskDraft
  .extend({ paused: z.boolean() })
  .partial() satisfies z.ZodType<ScheduledTaskChanges>
const runScheduledTaskRequest = z.strictObject({
  taskId: rowId,
  agentId,
}) satisfies z.ZodType<RunScheduledTaskRequest>
const sentRunRequest = z.strictObject({
  routineId: rowId,
  agentId,
}) satisfies z.ZodType<SentRunRequest>
const chatConversation = z.string().min(1).max(100)
const chatMediaKind = z.enum(['image', 'video', 'file', 'folder'])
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
 * A conversation of a phone or a computer connected to this one with the
 * agent that writes issues, by an id of its own here: each names its
 * conversations as it likes, as the window does the times it has one named.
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
/** An issue the window asks an agent to name; a run goes by an id of the window's, as a conversation does. */
const issueNaming = z.strictObject({
  run: chatConversation,
  agentId,
  projectId: rowId.nullable(),
  title: issueTitle,
  description: issueDescription,
}) satisfies z.ZodType<IssueNaming>
/** How much of what an agent says in place of an issue's names is shown, in a toast. */
const SHOWN_REPLY_LENGTH = 300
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
/** A browser extension's id, as Chrome gives them. */
const extensionId = z.string().regex(/^[a-p]{32}$/)
/** A coding tool, whose program the Harnesses page installs and updates. */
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
const skillRef = z.strictObject({
  place: z.string().min(1).max(10_000),
  name: z.string().min(1).max(1_000),
}) satisfies z.ZodType<SkillRef>
const skillRefs = z.array(skillRef).max(10_000)
/** The names of the skills to install, their place, and whether Claude Code gets them. */
const skillInstallation = z.tuple([
  z.array(skillRef.shape.name).max(10_000),
  skillRef.shape.place,
  z.boolean(),
])
const skillFolder = z.enum(['claude', 'shared']) satisfies z.ZodType<SkillFolder>
const skillSource = z.string().max(MAX_SKILL_SOURCE_LENGTH)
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
  harness: toolId.optional(),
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
/** What the file panel adds to its folder: a picture pasted or dropped into a document; or a picture a chat shows. */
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

/** Whether an agent that reports `status` still has its turn: it works, or waits for the user. */
function hasItsTurn(status: ProgramState | null): boolean {
  return status === 'working' || status === 'blocked'
}

/** How a run of a scheduled task went that could not start. */
function failedRun(message: string): Omit<ScheduledRun, 'id' | 'at'> {
  return { outcome: 'failed', sessionId: null, message }
}

/** Runs a change to a scheduled task, returning an error message instead of throwing. */
function changeScheduledTask(
  change: () => ScheduledTask | null,
  missing: string,
): ScheduledTaskResult {
  try {
    const task = change()
    return task ? { ok: true, task } : { ok: false, message: missing }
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
  if (issue === null) return { ok: false, message: messages().issues.gone }
  if (issue.projectId !== projectId) {
    return { ok: false, message: messages().issues.notInProject }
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

/** Registers handlers that accept messages only from the main window. */
function trustedIpc(getWindow: () => BrowserWindow | null) {
  const trusted = (event: IpcMainInvokeEvent | IpcMainEvent) => {
    const window = getWindow()
    return window !== null && !window.isDestroyed() && event.sender === window.webContents
  }
  const handle = (
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
  ) => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event)) throw new Error('Untrusted sender.')
      return handler(event, ...args)
    })
  }
  const on = (channel: string, listener: (...args: unknown[]) => void) => {
    ipcMain.on(channel, (event, ...args) => {
      if (trusted(event)) listener(...args)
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
 * learns why, in the language picked in the settings, and can show the file
 * in Finder (File Explorer on Windows) or quit.
 */
export function registerDatabaseErrorIpc(options: {
  getWindow(): BrowserWindow | null
  databasePath: string
  message: string
  language: LanguageStore
}): void {
  const { handle, on } = trustedIpc(options.getWindow)
  handle(IpcChannel.getStartupState, (): StartupState => ({
    kind: 'database-error',
    message: options.message,
    path: options.databasePath,
  }))
  handle(IpcChannel.getLanguage, () => options.language.state)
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

/** Archived saved sessions in the order of the Archive page: last archived first. */
function byLastArchived(a: ArchivedSessionInfo, b: ArchivedSessionInfo): number {
  return b.archivedAt - a.archivedAt || b.createdAt - a.createdAt || compareIds(a.id, b.id)
}

/** What asking an agent to write or name an issue came to, or what went wrong, in words. */
async function chatResult<T>(call: () => Promise<T>): Promise<ChatResult<T>> {
  try {
    return { ok: true, value: await call() }
  } catch (error) {
    return { ok: false, message: errorMessage(error) }
  }
}

// Why a request failed whose computer, folder or the like has gone since.
const notAdded = () => messages().computers.gone
const noAgent = () => messages().agents.gone
const notListed = () => messages().projects.notListed
const notShown = () => ({ kind: 'error', message: messages().files.folderNotInHoot }) as const
const noIssue = () => messages().issues.gone
const noScheduledTask = () => messages().scheduled.gone

export function registerIpc(deps: IpcDependencies): void {
  const { handle, on, send } = trustedIpc(deps.getWindow)

  /**
   * The sizes of this computer's sessions' terminals, as the windows showing
   * them have room for: this computer's window, as `WINDOW`, and those of
   * the computers connected to it, each a viewer of its own.
   */
  const sizes = new SessionSizes()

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
    // Shown for the first time: if a scheduled task left it, it stays (see `putAwayRuns`).
    const savedSessionId =
      sizes.sizeOf(id) === undefined ? deps.sessions.savedSessionIdOf(id) : null
    if (savedSessionId !== null) deps.scheduledTasks.settleRun(savedSessionId)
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
    deps.chatViews.viewerLeft(viewer)
  }

  // A window that loads, as after it reloaded, shows no session yet.
  handle(IpcChannel.getStartupState, (): StartupState => {
    viewerLeft(WINDOW)
    deps.remote.computers.leaveSessions()
    return { kind: 'ready' }
  })

  handle(IpcChannel.listProjects, () => deps.projects.list())

  /** Has the user pick a folder in the system's dialog; `null` when none was picked. */
  const pickFolder = async (): Promise<string | null> => {
    const window = deps.getWindow()
    const options: Electron.OpenDialogOptions = {
      properties: ['openDirectory', 'createDirectory'],
    }
    const selection = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    return selection.canceled ? null : (selection.filePaths[0] ?? null)
  }

  handle(IpcChannel.chooseProjectFolder, async (): Promise<ChosenFolder> => {
    const folder = await pickFolder()
    return folder === null ? { kind: 'cancelled' } : deps.newProjects.chosen(folder)
  })

  handle(IpcChannel.chooseCloneParent, pickFolder)

  handle(IpcChannel.cloneFolder, (_event, ...args) =>
    deps.newProjects.cloneFolder(...z.tuple([repositoryAddress, cloneParent]).parse(args)),
  )

  handle(IpcChannel.createProject, async (_event, value): Promise<CreateProjectResult> => {
    const parsed = createProjectRequest.safeParse(value)
    if (!parsed.success) return { kind: 'error', message: 'Invalid request.' }
    const { name, icon, source } = parsed.data
    const made = await deps.newProjects.make(source, (percent) =>
      send(IpcChannel.cloneProgress, percent),
    )
    if (!made.ok) {
      const { message } = made
      return message === null ? { kind: 'cancelled' } : { kind: 'error', message }
    }
    const { added, project } = deps.projects.add(made.root, name, icon)
    if (added) {
      deps.worktrees.addProject(project.root)
      deps.projectFolders.addProject(project.root)
    }
    // Also when only its name or icon changed.
    send(IpcChannel.projectsChanged, deps.projects.list())
    deps.remote.projectsChanged()
    return { kind: added ? 'created' : 'duplicate', project }
  })

  on(IpcChannel.cancelCreateProject, () => void deps.newProjects.cancel())

  handle(IpcChannel.isGitInstalled, () => deps.isGitInstalled())
  on(IpcChannel.installGit, () => deps.installGit())

  on(IpcChannel.editProject, (...args) => {
    const parsed = editProjectArguments.safeParse(args)
    if (!parsed.success) return
    deps.projects.edit(...parsed.data)
    send(IpcChannel.projectsChanged, deps.projects.list())
    deps.remote.projectsChanged()
  })

  handle(IpcChannel.removeProject, (_event, value) => {
    const parsed = projectRoot.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid project.' }
    const root = parsed.data
    // Also a session in one of its worktrees.
    if (deps.sessions.isRunningIn(root)) {
      return {
        ok: false,
        message: messages().projects.closeSessionsFirst,
      }
    }
    deps.projects.remove(root)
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
  on(IpcChannel.setYoloMode, (value) => {
    const parsed = z.boolean().safeParse(value)
    if (parsed.success) deps.launchSettings.setYoloMode(parsed.data)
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
  on(IpcChannel.removeProvider, (value) => {
    const parsed = agentId.safeParse(value)
    if (parsed.success) deps.providers.removeProvider(parsed.data)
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
  on(IpcChannel.orderAgents, (value) => {
    const parsed = z.array(agentId).safeParse(value)
    if (parsed.success) deps.providers.orderAgents(parsed.data)
  })
  on(IpcChannel.deleteAgent, (value) => {
    const parsed = agentId.safeParse(value)
    if (parsed.success) deps.providers.removeAgent(parsed.data)
  })

  /**
   * What a new saved session of an agent is made with, by the agent's id: its
   * harness, and the provider and model it runs on. `null` for an agent that
   * is gone, or whose provider is gone or cannot run it.
   */
  const chatAgentOf = (id: string, overrides?: NewSessionOptions): ChatAgent | null => {
    const agent = deps.providers.agent(id)
    if (agent === undefined) return null
    const targetProviderId = overrides?.providerId ?? agent.providerId
    const provider = deps.providers.provider(targetProviderId)
    if (provider === undefined || !canRun(provider, agent.harness)) return null
    return {
      toolId: agent.harness,
      providerId: provider.id,
      model: overrides && 'model' in overrides ? (overrides.model ?? null) : agent.model,
      ...(overrides && 'effort' in overrides ? { effort: overrides.effort ?? null } : {}),
      agentId: agent.id,
    }
  }

  /**
   * What the agent of a saved session of a harness starts with: the provider
   * it runs on, which it keeps; its model and effort level, else its agent's;
   * and its agent's extra arguments, while that agent is there and runs that
   * harness. With its provider gone, and its model with it, it goes on where
   * its agent starts now, or else on the harness's own configuration.
   */
  const preparedAgent = (
    harness: CodingToolId,
    prepared: Pick<PreparedChatSession, 'agentId' | 'model' | 'effort' | 'providerId'>,
  ): AgentLaunch => {
    const made = prepared.agentId === null ? undefined : deps.providers.agent(prepared.agentId)
    const agent = made?.harness === harness ? made : undefined
    const kept =
      prepared.providerId === null ? null : (deps.providers.provider(prepared.providerId) ?? null)
    const gone = prepared.providerId !== null && kept === null
    const now = gone && agent !== undefined ? deps.providers.provider(agent.providerId) : undefined
    const provider = now !== undefined && canRun(now, harness) ? now : kept
    // On another provider since, its model is none of the session's.
    const ownModel =
      provider !== null && agent?.providerId === provider.id ? agent.model : undefined
    const catalogs = deps.models.catalogs()
    const model = (gone ? null : prepared.model) ?? ownModel ?? null
    const effort = (gone ? null : prepared.effort) ?? agent?.effort ?? null
    return {
      settings: {
        enabled: true,
        model,
        effort,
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
        leavesRolesToClaude(provider, ownModel === undefined ? model : ownModel, catalogs),
    }
  }

  /** What a session of this computer's runs, where its agent answers what it is asked beside it; `null` for any other. */
  const sessionRun = (id: string): SessionRun | null => {
    const session = deps.sessions.list().find((one) => one.id === id)
    if (session === undefined || session.toolId === 'shell') return null
    const { toolId: harness, savedSessionId, providerId } = session
    if (!writesIssues(harness)) return null
    const saved = savedSessionId === null ? undefined : deps.chats.get(savedSessionId)
    const launch = preparedAgent(
      harness,
      saved ?? { agentId: null, model: null, effort: null, providerId },
    )
    const { model, effort } = launch.settings
    return {
      run: {
        harness,
        model,
        effort,
        modelMap: launch.modelMap ?? {},
        leavesRoles: launch.leavesRoles ?? false,
      },
      provider: launch.provider ?? ownProvider(harness),
    }
  }

  /**
   * What the agent of a session that is no saved session's starts with, by
   * the agent's id, which must be of the session's tool; `null` for a Terminal
   * session.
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
    sidebarProject: deps.sidebar.project,
    sessionTabs: deps.sidebar.sessionTabs,
    filePanel: deps.filePanel.layout,
    autoStartLimit: deps.autoStart.limit,
    keepAwake: deps.keepAwake.on,
    fullScreen: deps.getWindow()?.isFullScreen() ?? false,
    focused: deps.getWindow()?.isFocused() ?? false,
  }))
  // The window's own buttons, which the page draws on Windows.
  on(IpcChannel.minimizeWindow, () => deps.getWindow()?.minimize())
  on(IpcChannel.toggleMaximizeWindow, () => toggleMaximized(deps.getWindow()))
  on(IpcChannel.closeWindow, () => deps.getWindow()?.close())
  on(IpcChannel.setSidebarOpen, (open) => {
    const parsed = z.boolean().safeParse(open)
    if (parsed.success) deps.sidebar.setOpen(parsed.data)
  })
  on(IpcChannel.setSidebarWidth, (width) => {
    const parsed = z.number().safeParse(width)
    if (parsed.success) deps.sidebar.setWidth(parsed.data)
  })
  on(IpcChannel.setSidebarProject, (root) => {
    const parsed = projectRoot.safeParse(root)
    if (parsed.success) deps.sidebar.setProject(parsed.data)
  })
  on(IpcChannel.setSessionTabs, (keys) => {
    const parsed = z.array(z.string().min(1)).safeParse(keys)
    if (parsed.success) deps.sidebar.setSessionTabs(parsed.data)
  })
  on(IpcChannel.setFilePanelOpen, (open) => {
    const parsed = z.boolean().safeParse(open)
    if (parsed.success) deps.filePanel.setOpen(parsed.data)
  })
  on(IpcChannel.setFileTreeWidth, (width) => {
    const parsed = z.number().safeParse(width)
    if (parsed.success) deps.filePanel.setTreeWidth(parsed.data)
  })
  on(IpcChannel.panelsShown, (panels) => {
    const parsed = z.object({ sidebar: z.boolean(), files: z.boolean() }).safeParse(panels)
    if (parsed.success) deps.panelsShown(parsed.data)
  })

  handle(IpcChannel.getAppearance, () => deps.appearance.appearance)
  on(IpcChannel.setAppearance, (appearance) => {
    const parsed = z.enum(APPEARANCES).safeParse(appearance)
    if (parsed.success) deps.appearance.select(parsed.data)
  })
  deps.appearance.on('changed', (appearance) => send(IpcChannel.appearanceChanged, appearance))

  handle(IpcChannel.getLanguage, () => deps.language.state)
  on(IpcChannel.setLanguage, (choice) => {
    const parsed = z.enum(LANGUAGE_CHOICES).safeParse(choice)
    if (parsed.success) deps.language.select(parsed.data)
  })
  deps.language.on('changed', (state) => send(IpcChannel.languageChanged, state))

  const fontSettingsChange = z.object({
    uiFont: z.string().nullable().optional(),
    uiFontSize: z.number().finite().optional(),
    contentFont: z.string().nullable().optional(),
    contentFontSize: z.number().finite().optional(),
    codeFont: z.string().nullable().optional(),
    codeFontSize: z.number().finite().optional(),
    terminalFont: z.string().nullable().optional(),
    terminalFontSize: z.number().finite().optional(),
  })
  handle(IpcChannel.getFonts, () => deps.fonts.settings)
  on(IpcChannel.setFonts, (change) => {
    const parsed = fontSettingsChange.safeParse(change)
    if (parsed.success) deps.fonts.update(parsed.data)
  })
  deps.fonts.on('changed', (settings) => send(IpcChannel.fontsChanged, settings))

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

  handle(IpcChannel.listSkills, () => deps.skills.list())
  handle(IpcChannel.checkSkills, () => deps.skills.check())
  handle(IpcChannel.readSkill, (_event, skill) => deps.skills.read(skillRef.parse(skill)))
  on(IpcChannel.revealSkill, (skill) => {
    const parsed = skillRef.safeParse(skill)
    const folder = parsed.success ? deps.skills.folderOf(parsed.data) : null
    if (folder !== null) void showInFileManager(folder)
  })
  handle(IpcChannel.findSkills, (_event, source) => deps.skills.find(skillSource.parse(source)))
  on(IpcChannel.endSkillSearch, () => deps.skills.endSearch())
  handle(IpcChannel.installSkills, (_event, ...args) =>
    deps.skills.install(...skillInstallation.parse(args)),
  )
  handle(IpcChannel.setSkillFolder, (_event, ...args) =>
    deps.skills.setFolder(...z.tuple([skillRef, skillFolder, z.boolean()]).parse(args)),
  )
  handle(IpcChannel.updateSkills, (_event, skills) => deps.skills.update(skillRefs.parse(skills)))
  handle(IpcChannel.removeSkills, (_event, skills) => deps.skills.remove(skillRefs.parse(skills)))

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

  /**
   * The other computer whose saved session the window means, archived or not,
   * unless it is one of this computer's own.
   */
  const remoteRecord = (id: string) =>
    deps.chats.get(id) === undefined ? computers.ofRecord(id) : undefined

  /**
   * Why a session cannot start in a project's own folder as it is now, which
   * the window then shows: it is gone. `null` when it can.
   */
  const projectFolderProblem = async (root: string): Promise<string | null> => {
    const folder = await deps.projectFolders.current(root)
    if (folder === null) return messages().projects.notListed
    return folder.missing ? messages().projects.folderMissing(root) : null
  }

  /**
   * Deletes a saved session: its sessions close first, also any that started
   * since the window closed those it showed. One that is gone already needs
   * nothing more.
   */
  const deleteChat = async (value: unknown): Promise<DeleteChatResult> => {
    const parsed = sessionId.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const id = parsed.data
    if (deps.chats.get(id) === undefined) return { ok: true }
    try {
      await deps.sessions.closeOf(id)
      await deps.chats.delete(id)
      return { ok: true }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  }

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
    options?: NewSessionOptions,
  ): Promise<CreateSavedSessionResult> => {
    if (!deps.projects.find(root)) return { ok: false, message: messages().projects.notListed }
    const agent = chatAgentOf(id, options)
    if (agent === null) return { ok: false, message: messages().agents.gone }
    const savedOptions =
      options?.firstMessage !== undefined && options.firstMessage !== ''
        ? { firstMessage: options.firstMessage }
        : undefined
    if (worktreePath === null) {
      // As it is now: a project folder gone since its menu showed cannot start a session.
      const problem = await projectFolderProblem(root)
      if (problem !== null) return { ok: false, message: problem }
      return {
        ok: true,
        session:
          savedOptions === undefined
            ? deps.chats.createSavedSession(root, null, agent)
            : deps.chats.createSavedSession(root, null, agent, savedOptions),
      }
    }
    // As it is now: a worktree deleted or missing since its row showed cannot start a session.
    const worktree = await deps.worktrees.currentWorktree(root, worktreePath)
    if (!worktree) {
      return { ok: false, message: messages().worktrees.goneAt(worktreePath) }
    }
    if (worktree.missing) {
      return { ok: false, message: messages().worktrees.folderMissingAt(worktreePath) }
    }
    return {
      ok: true,
      session:
        savedOptions === undefined
          ? deps.chats.createSavedSession(root, worktreePath, agent)
          : deps.chats.createSavedSession(root, worktreePath, agent, savedOptions),
    }
  }

  handle(
    IpcChannel.createSavedSession,
    async (_event, ...args): Promise<CreateSavedSessionResult> => {
      const parsed = savedSessionArguments.safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid request.' }
      const [root, worktreePath, id, options] = parsed.data
      if (isRemotePath(root)) {
        const computer = computers.ofPath(root)
        return computer
          ? computer.createSavedSession(root, worktreePath, id, options)
          : { ok: false, message: notAdded() }
      }
      return createSavedSession(root, worktreePath, id, options)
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
    return remote ? remote.deleteSavedSession(parsed.data!) : deleteChat(value)
  })

  /** This computer's saved sessions, and the other computers', as the window shows them. */
  const sendSavedSessions = (own: SavedSessionInfo[]) =>
    send(IpcChannel.savedSessionsChanged, [...own, ...computers.savedSessions()])
  deps.chats.on('saved-changed', sendSavedSessions)
  computers.on('saved-sessions-changed', () => sendSavedSessions(deps.chats.listSavedSessions()))

  /**
   * Archives a saved session, as the window or another computer asks: its
   * sessions close first, as when it is deleted; one that is archived already
   * needs nothing more, and one that went as they closed, or before, is not
   * archived.
   */
  const archiveChat = async (id: string): Promise<ArchiveChatResult> => {
    try {
      await deps.sessions.closeOf(id)
      return { ok: true, archived: await deps.chats.archive(id) }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  }

  /** Brings an archived saved session back to the sidebar. */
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

  /** This computer's archived saved sessions and the other computers', as the Archive page shows them. */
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
    if (request.savedSessionId !== undefined && request.savedSessionId !== null) {
      const saved = deps.chats.get(request.savedSessionId)
      if (
        !saved ||
        saved.projectRoot !== request.projectRoot ||
        saved.worktreePath !== request.worktreePath ||
        saved.toolId !== request.toolId ||
        request.issueId !== null
      ) {
        return { ok: false, message: 'Invalid session request.' }
      }
      if (!deps.projects.find(request.projectRoot)) {
        return { ok: false, message: messages().projects.notListed }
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
          return { ok: false, message: messages().worktrees.goneAt(saved.worktreePath) }
        }
        if (worktree.missing) {
          return {
            ok: false,
            message: messages().worktrees.folderMissingAt(saved.worktreePath),
          }
        }
      }
      // A session of it the window closed may still be ending: it runs one
      // agent at a time, and the next starts once the last has ended.
      await deps.sessions.closeOf(saved.id)
      let prepared
      try {
        prepared = await deps.chats.prepareSession(saved.id)
      } catch (error) {
        return { ok: false, message: messages().worktrees.couldNotOpen(errorMessage(error)) }
      }
      if (!prepared) return { ok: false, message: messages().sessions.savedSessionGone }
      try {
        const launch = preparedAgent(saved.toolId, prepared)
        const session = await deps.sessions.start(request, null, prepared.launch, launch)
        const { provider, settings } = launch
        // With the provider it kept gone, it keeps the one it goes on with.
        if (provider !== null && provider.id !== prepared.providerId) {
          deps.chats.setProvider(saved.id, provider.id, settings.model)
        }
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
      return { ok: false, message: messages().projects.notListed }
    }
    const agent = requestedAgent(request.toolId, request.agentId)
    if (agent === 'invalid') return { ok: false, message: messages().agents.gone }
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
        return { ok: false, message: messages().worktrees.goneAt(request.worktreePath) }
      }
      if (worktree.missing) {
        return {
          ok: false,
          message: messages().worktrees.folderMissingAt(request.worktreePath),
        }
      }
      if (saved !== null) {
        // The first message names the branch the worktree has checked out.
        if (worktree.branch === null) {
          return {
            ok: false,
            message: messages().worktrees.noBranchAt(request.worktreePath),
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
      return computer ? computer.startSession(parsed.data) : { ok: false, message: notAdded() }
    }
    // Not of another start of it, which the session manager refuses.
    if (startedByWindow.has(id)) return { ok: false, message: messages().sessions.isStarting }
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

  handle(IpcChannel.typedFileAddress, async (_event, value): Promise<string | null> => {
    const parsed = z.string().max(4_096).safeParse(value)
    return parsed.success ? typedFileAddress(parsed.data, os.homedir()) : null
  })
  on(IpcChannel.answerBrowserTab, (...args) => {
    const parsed = z.tuple([z.string().min(1).max(100), browserTabAnswer]).safeParse(args)
    if (parsed.success) deps.browserPages.answer(...parsed.data)
  })

  handle(IpcChannel.browserReady, async (): Promise<ExtensionButton[]> => {
    const extensions = deps.browserExtensions()
    await extensions.ready()
    return extensions.shownButtons()
  })
  handle(IpcChannel.listBrowserExtensions, () => deps.browserExtensions().list())
  handle(IpcChannel.turnBrowserExtension, (_event, ...args): Promise<TurnExtensionResult> => {
    const [id, turnedOn] = z.tuple([extensionId, z.boolean()]).parse(args)
    return deps.browserExtensions().turn(id, turnedOn)
  })
  handle(IpcChannel.pressExtensionButton, (_event, ...args): string | null => {
    const parsed = z.tuple([extensionId, z.number().int()]).safeParse(args)
    return parsed.success ? deps.browserExtensions().press(...parsed.data) : null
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
  on(IpcChannel.setAutomaticUpdates, (value) => {
    const parsed = z.boolean().safeParse(value)
    if (parsed.success) void deps.updates.setAutomatic(parsed.data)
  })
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

  handle(IpcChannel.listChatViews, () => deps.chatViews.list())
  on(IpcChannel.openChatView, (...args) => {
    const parsed = z
      .tuple([sessionId, z.number().int().positive().max(MAX_CHAT_VIEW_ROWS)])
      .safeParse(args)
    if (parsed.success) deps.chatViews.open(WINDOW, ...parsed.data)
  })
  on(IpcChannel.closeChatView, (value) => {
    const parsed = sessionId.safeParse(value)
    if (parsed.success) deps.chatViews.close(WINDOW, parsed.data)
  })
  handle(IpcChannel.getChatViewDraft, async (_event, value): Promise<string | null> => {
    const parsed = sessionId.safeParse(value)
    return parsed.success ? deps.chatViews.draft(parsed.data) : null
  })
  handle(IpcChannel.setChatViewDraft, (_event, ...args): Promise<boolean> =>
    deps.chatViews.setDraft(...chatViewText.parse(args)),
  )
  handle(IpcChannel.sendChatViewMessage, (_event, ...args): Promise<ChatViewSendResult> => {
    const parsed = chatViewSendOf(args)
    if (parsed === null) {
      chatViewText.parse(args)
      throw new Error('Invalid send.')
    }
    const [id, text, how] = parsed
    return how === 'now' ? deps.chatViews.send(id, text) : deps.chatViews.send(id, text, how)
  })
  handle(IpcChannel.steerChatViewMessage, (_event, ...args): Promise<ChatViewSteerResult> =>
    deps.chatViews.steer(...chatViewText.parse(args)),
  )
  handle(IpcChannel.retractChatViewMessage, (_event, ...args): Promise<ChatViewRetraction> =>
    deps.chatViews.retract(...chatViewText.parse(args)),
  )
  handle(IpcChannel.addChatViewPicture, async (_event, ...args): Promise<string> => {
    const [id, type, bytes] = z.tuple([sessionId, z.string().max(255), addedFile]).parse(args)
    const folder = deps.sessions.folderOf(id)
    const extension = issueMediaExtension(type)
    if (folder === null || extension === null) throw new Error('Invalid picture.')
    return saveGivenPicture(folder, 'pasted', extension, bytes)
  })
  handle(IpcChannel.stopChatView, async (_event, value): Promise<string> => {
    const parsed = sessionId.safeParse(value)
    return parsed.success ? deps.chatViews.stop(parsed.data) : ''
  })
  handle(IpcChannel.rewindChatView, async (_event, ...args): Promise<boolean> => {
    const parsed = z.tuple([sessionId, z.string().min(1).max(500)]).safeParse(args)
    return parsed.success && (await deps.chatViews.rewind?.(...parsed.data)) === true
  })
  on(IpcChannel.answerChatView, (...args) => {
    const parsed = z.tuple([sessionId, z.number().int(), chatViewAnswer]).safeParse(args)
    if (parsed.success) deps.chatViews.answer(...parsed.data)
  })
  on(IpcChannel.editChatViewPlan, (...args) => {
    const parsed = z
      .tuple([sessionId, z.number().int(), z.string().min(1).max(MAX_PROMPT_LENGTH)])
      .safeParse(args)
    if (parsed.success) deps.chatViews.editPlan?.(...parsed.data)
  })
  handle(IpcChannel.listChatViewCommands, async (_event, value): Promise<ChatViewCommand[]> => {
    const parsed = sessionId.safeParse(value)
    return parsed.success ? deps.chatViews.commands(parsed.data) : []
  })
  handle(IpcChannel.changeChatViewSettings, async (_event, ...args): Promise<boolean> => {
    const parsed = z.tuple([sessionId, chatViewChange]).safeParse(args)
    return parsed.success && (await deps.chatViews.change?.(...parsed.data)) === true
  })
  handle(IpcChannel.getChatViewUsage, async (_event, value): Promise<ChatViewUsage | null> => {
    const parsed = sessionId.safeParse(value)
    return parsed.success ? ((await deps.chatViews.usage?.(parsed.data)) ?? null) : null
  })
  handle(IpcChannel.compactChatView, async (_event, value): Promise<boolean> => {
    const parsed = sessionId.safeParse(value)
    return parsed.success && (await deps.chatViews.compact?.(parsed.data)) === true
  })
  handle(
    IpcChannel.readChatViewSubagent,
    async (_event, ...args): Promise<ChatViewSubagent | null> => {
      const parsed = z
        .tuple([
          sessionId,
          z.object({ toolUseId: z.string().min(1), agentId: z.string().min(1).optional() }),
        ])
        .safeParse(args)
      return parsed.success ? ((await deps.chatViews.readSubagent?.(...parsed.data)) ?? null) : null
    },
  )
  handle(
    IpcChannel.translateThought,
    async (_event, ...args): Promise<ChatResult<ThoughtTranslation>> => {
      const parsed = thoughtText.safeParse(args)
      const session = parsed.success ? sessionRun(parsed.data[0]) : null
      if (session === null) return { ok: false, message: 'Invalid thought.' }
      return chatResult(() => deps.thoughtTranslator.translate(session, parsed.data![1]))
    },
  )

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
        return { ok: false, reason: 'invalid', message: messages().projects.notListed }
      }
      const agent = chatAgentOf(request.agentId, request.session)
      if (agent === null) {
        return { ok: false, reason: 'invalid', message: messages().agents.gone }
      }
      const created = await deps.worktrees.createNamed(request)
      if (!created.ok) return { ok: false, reason: created.reason, message: created.message }
      try {
        const firstMessage = request.session?.firstMessage
        const session =
          firstMessage !== undefined && firstMessage !== ''
            ? deps.chats.createSavedSession(request.projectRoot, created.path, agent, {
                firstMessage,
              })
            : deps.chats.createSavedSession(request.projectRoot, created.path, agent)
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
      if (!deps.projects.find(root)) return { ok: false, message: messages().projects.notListed }
      // Nothing stops the merge but a project folder or worktree that is
      // gone: what to do about anything in the way, or about nothing being
      // left to merge, is the agent's to judge.
      const planned = await deps.worktrees.planMerge(root, worktreePath)
      if (!planned.ok) return planned
      const { plan } = planned
      // What to merge, as the user's merge prompt has it.
      const request = mergeRequest(deps.builtins.prompt('merge'), plan)
      const savedIn = deps.chats
        .listSavedSessions()
        .filter((saved) => saved.projectRoot === root && saved.worktreePath === worktreePath)
      // A merge under way shows its session again, whose agent is asked again
      // if it stopped with something left to merge.
      const underWay = deps.worktreeMerges.underWay(root, worktreePath)
      if (underWay !== null) {
        if (underWay.sessionId !== null) {
          deps.worktreeMerges.askAgain(root, worktreePath, request)
          return { ok: true, merge: 'sent', sessionId: underWay.sessionId }
        }
        const saved = savedIn.find((candidate) => candidate.id === underWay.savedSessionId)
        if (saved !== undefined) return { ok: true, merge: 'start', session: saved }
      }
      // Its own agent, in the session the user worked with last, is told what
      // to merge. Hoot follows the merge up (see `WorktreeMerges`); the
      // worktree stays, and so does the issue it is for, until the user is
      // done with it.
      const target = mergingSession(savedIn, deps.sessions.list())
      if (target === null) {
        // One of the agent chosen, made in the worktree, has it as its first message.
        if (id === null) return { ok: false, message: messages().worktrees.noAgentWorked }
        const agent = chatAgentOf(id)
        if (agent === null) return { ok: false, message: messages().agents.gone }
        const session = deps.chats.createSavedSession(root, worktreePath, agent, {
          firstMessage: request,
        })
        deps.worktreeMerges.start({
          projectRoot: root,
          worktreePath,
          savedSessionId: session.id,
          runningSessionId: null,
          request: null,
        })
        return { ok: true, merge: 'start', session }
      }
      deps.worktreeMerges.start({
        projectRoot: root,
        worktreePath,
        savedSessionId: target.saved.id,
        runningSessionId: target.running?.id ?? null,
        request,
      })
      return target.running === null
        ? { ok: true, merge: 'start', session: target.saved }
        : { ok: true, merge: 'sent', sessionId: target.running.id }
    },
    worktreeLosses: async (root: string, worktreePath: string): Promise<WorktreeLossesResult> => {
      if (!deps.projects.find(root)) return { ok: false, message: messages().projects.notListed }
      return deps.worktrees.losses(root, worktreePath)
    },
    deleteWorktree: async (
      root: string,
      worktreePath: string,
      discard: boolean,
    ): Promise<DeleteWorktreeResult> => {
      const project = deps.projects.find(root)
      if (!project) {
        return { ok: false, reason: 'failed', message: messages().projects.notListed }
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
          ? { ok: false, reason: 'failed', message: messages().worktrees.beingDeleted }
          : deleted
      }
      // The issue it was for is done when its work was merged; its work
      // thrown away, it is no longer in progress.
      const issueId = projectIssue(deps.issues, project.id, deleted.issueId)
      try {
        if (issueId !== null) {
          if (deleted.merged) completeIssue(deps.issues, issueId)
          else discardIssue(deps.issues, issueId)
        }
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
      Promise.resolve({ ok: false, message: notAdded() })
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
        message: notAdded(),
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
        return { ok: false, reason: 'invalid', message: messages().projects.notListed }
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
      return { ok: false, reason: 'invalid', message: messages().projects.notListed }
    }
    const agent = chatAgentOf(id)
    if (agent === null) {
      return { ok: false, reason: 'invalid', message: messages().agents.gone }
    }
    const found = issueOfProject(deps.issues, project.id, issueId)
    if (!found.ok) return { ok: false, reason: 'invalid', message: found.message }
    const created = await deps.worktrees.createForIssue(root, found.issue)
    if (!created.ok) return created
    if (!deps.projects.find(root)) {
      return { ok: false, reason: 'invalid', message: messages().projects.notListed }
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
        message: notAdded(),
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
        message: notAdded(),
      }
    )
  })

  handle(IpcChannel.mergeWorktree, async (_event, ...args): Promise<MergeWorktreeResult> => {
    const parsed = mergeWorktreeArguments.safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const [root] = parsed.data
    if (!isRemotePath(root)) return worktreeActions.mergeWorktree(...parsed.data)
    return (
      (await remoteOf(root)?.mergeWorktree(...parsed.data)) ?? { ok: false, message: notAdded() }
    )
  })

  handle(IpcChannel.worktreeLosses, async (_event, ...args): Promise<WorktreeLossesResult> => {
    const parsed = worktreeArguments.safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const [root] = parsed.data
    if (!isRemotePath(root)) return worktreeActions.worktreeLosses(...parsed.data)
    return (
      (await remoteOf(root)?.worktreeLosses(...parsed.data)) ?? { ok: false, message: notAdded() }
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
        message: notAdded(),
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
      if (isRemotePath(root)) return { ok: false, message: messages().tasks.notOnThisComputer }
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
  /** The last move of entries: they go one after another, as two may change the same document. */
  let entriesMoved: Promise<unknown> = Promise.resolve()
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
      return folder === null ? notShown() : listFolder(folder, directory)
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
      return folder === null ? notShown() : readFile(folder, file)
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
      return folder === null ? notShown() : writeTextFile(folder, file, content, expected, bom)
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
      return folder === null ? notShown() : addFileNextTo(folder, document, name, bytes, source)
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
      return folder === null ? notShown() : createEntry(folder, entry)
    },
    renameEntry: async (
      root: string,
      worktreePath: string | null,
      from: string,
      to: string,
    ): Promise<RenameEntryResult> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      return folder === null ? notShown() : renameEntry(folder, from, to)
    },
    moveEntries: (
      root: string,
      worktreePath: string | null,
      moves: readonly EntryMove[],
      earlier: readonly AddressChanges[],
    ): Promise<MoveEntriesResult> => {
      const move = entriesMoved.then(async () => {
        const folder = await deps.folderAccess.folder(root, worktreePath)
        if (folder === null) return notShown()
        const { files: listed } = await files.listFiles(root, worktreePath)
        return moveEntries(folder, moves, listed, earlier)
      })
      entriesMoved = move.catch(() => undefined)
      return move
    },
    trashEntries: async (
      root: string,
      worktreePath: string | null,
      entries: string[],
    ): Promise<TrashEntriesResult> => {
      const folder = await deps.folderAccess.folder(root, worktreePath)
      if (folder === null) return notShown()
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
  const moveEntriesArguments = z.tuple([
    ...panelFolder,
    z.array(z.object({ from: entryPath, to: entryPath })).max(10_000),
    z.array(addressChanges).max(100_000),
  ])
  const trashEntriesArguments = z.tuple([...panelFolder, z.array(entryPath).max(10_000)])
  const watchFilesArguments = z.tuple([
    z.string().min(1).nullable(),
    z.string().min(1).nullable(),
    z.array(entryPath).max(10_000),
  ])

  handle(IpcChannel.listFolder, async (_event, ...args): Promise<ListFolderResult> => {
    const parsed = folderEntryArguments.safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not a folder of the panel.' }
    return (await filesOf(parsed.data[0])?.listFolder(...parsed.data)) ?? notShown()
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
    const [root, , text] = parsed.data
    if (isRemotePath(root)) {
      return (await computers.ofPath(root)?.findFile(...parsed.data)) ?? null
    }
    const found =
      root === CHATS_FOLDER.projectRoot
        ? await findFile(null, text, os.homedir())
        : await files.findFile(...parsed.data)
    if (found !== null && isOutsidePath(found.path)) await openOutside(found.path)
    return found
  })
  handle(IpcChannel.readFile, async (_event, ...args): Promise<ReadFileResult> => {
    const parsed = folderEntryArguments.safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not a file of the panel.' }
    const [root, , file] = parsed.data
    if (isOutsidePath(file)) return deps.outsideFiles.readFile(file)
    return (await filesOf(root)?.readFile(...parsed.data)) ?? notShown()
  })
  handle(IpcChannel.writeFile, async (_event, ...args): Promise<WriteFileResult> => {
    const parsed = writeFileArguments.safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not a file of the panel.' }
    const [root, , file, ...written] = parsed.data
    if (isOutsidePath(file)) return deps.outsideFiles.writeFile(file, ...written)
    return (await filesOf(root)?.writeFile(...parsed.data)) ?? notShown()
  })
  handle(IpcChannel.addFile, async (_event, ...args): Promise<AddFileResult> => {
    const parsed = z
      .tuple([...panelFolder, entryPath, z.string().max(1_024), addedFile, z.string().max(4_096)])
      .safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not a file of the panel.' }
    const [root, worktreePath, document, name, bytes, source] = parsed.data
    if (isOutsidePath(document)) return deps.outsideFiles.addFile(document, name, bytes, source)
    if (!isRemotePath(root)) return files.addFile(root, worktreePath, document, name, bytes, source)
    // Where the picture is on this computer says nothing on another.
    const remote = computers.ofPath(root)
    return (await remote?.addFile(root, worktreePath, document, name, bytes)) ?? notShown()
  })
  // Only the last request counts, also when the folder of an earlier one is
  // found out about after it.
  let watchRequests = 0
  /** The other computer whose folder the file panel follows, if it follows one of another's. */
  let watchingRemote: ComputerMirror | null = null
  on(IpcChannel.watchFiles, (...args) => {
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
      if (request !== watchRequests) return
      // Files outside the folder also when there is none, as in the row of none.
      const followed = folder === null ? entries.filter(isOutsidePath) : entries
      deps.fileWatcher.watch(worktreePath ?? root, followed)
    })
  })
  deps.fileWatcher.on('changed', (folder, entry) => send(IpcChannel.filesChanged, folder, entry))
  computers.on('files-changed', (folder, entry) => send(IpcChannel.filesChanged, folder, entry))
  on(IpcChannel.revealFile, (...args) => {
    const parsed = folderEntryArguments.safeParse(args)
    // On another computer, there is nothing to show here.
    if (!parsed.success || isRemotePath(parsed.data[0])) return
    void locationOf(...parsed.data).then((location) => {
      if (location !== null) void showInFileManager(location)
    })
  })
  // Files dropped on the window, by their full paths.
  on(IpcChannel.openFiles, (value) => {
    const parsed = z.array(z.string().min(1).max(4_096)).max(1_000).safeParse(value)
    if (!parsed.success) return
    for (const file of parsed.data) void deps.fileOpener.open(file)
  })
  // One ⌘-clicked in a session's terminal, which opens beside that session.
  handle(IpcChannel.openNamedFile, async (_event, ...args): Promise<string | null> => {
    const parsed = z.tuple([...panelFolder, z.string().min(1).max(4_096)]).safeParse(args)
    if (!parsed.success) return null
    const [root, worktreePath, file] = parsed.data
    const folder =
      (await deps.folderAccess.folder(root, worktreePath)) !== null
        ? { projectRoot: root, worktreePath }
        : null
    const opened = await deps.fileOpener.openNamed(file, folder)
    if (opened !== null && isOutsidePath(opened)) await openOutside(opened)
    return opened
  })
  /** The full path of a file that a session names. */
  const namedPath = z.string().max(4_096).refine(path.isAbsolute)
  handle(IpcChannel.openNamedFileInApp, async (_event, value): Promise<boolean> => {
    const parsed = namedPath.safeParse(value)
    if (!parsed.success) return false
    const problem = await shell.openPath(parsed.data)
    if (problem !== '') console.error(`Could not open ${parsed.data}: ${problem}`)
    return problem === ''
  })
  on(IpcChannel.revealNamedFile, (value) => {
    const parsed = namedPath.safeParse(value)
    if (parsed.success) void showInFileManager(parsed.data)
  })
  handle(IpcChannel.takeFileOpenRequests, () => deps.fileOpenRequests.take())
  handle(IpcChannel.findMarkdownFile, async (_event, ...args): Promise<string | null> => {
    const parsed = z.tuple([sessionId, z.string().min(1).max(4_096)]).safeParse(args)
    if (!parsed.success) return null
    const [id, text] = parsed.data
    const folder = deps.sessions.folderOf(id)
    if (folder === null || isRemotePath(folder)) return null
    const file = await findNamedFile(text, folder, os.homedir())
    return file !== null && isMarkdownPath(path.basename(file)) ? file : null
  })
  handle(IpcChannel.findNamedFiles, async (_event, ...args): Promise<(string | null)[]> => {
    const parsed = z
      .tuple([sessionId, z.array(z.string().min(1).max(4_096)).max(1_000)])
      .safeParse(args)
    if (!parsed.success) return []
    const [id, names] = parsed.data
    const folder = deps.sessions.folderOf(id)
    if (folder === null || isRemotePath(folder)) return names.map(() => null)
    return Promise.all(names.map((name) => findNamedFile(name, folder, os.homedir())))
  })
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
    return (await filesOf(parsed.data[0])?.createEntry(...parsed.data)) ?? notShown()
  })
  handle(IpcChannel.renameEntry, async (_event, ...args): Promise<RenameEntryResult> => {
    const parsed = renameEntryArguments.safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not an entry of the panel.' }
    return (await filesOf(parsed.data[0])?.renameEntry(...parsed.data)) ?? notShown()
  })
  handle(IpcChannel.moveEntries, async (_event, ...args): Promise<MoveEntriesResult> => {
    const parsed = moveEntriesArguments.safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not entries of the panel.' }
    return (await filesOf(parsed.data[0])?.moveEntries(...parsed.data)) ?? notShown()
  })
  handle(IpcChannel.trashEntries, async (_event, ...args): Promise<TrashEntriesResult> => {
    const parsed = trashEntriesArguments.safeParse(args)
    if (!parsed.success) return { kind: 'error', message: 'Not entries of the panel.' }
    return (await filesOf(parsed.data[0])?.trashEntries(...parsed.data)) ?? notShown()
  })

  /**
   * What the window does with this computer's issues, for its own window and
   * for those of the computers connected to it, as the user: by this
   * computer's ids.
   */
  const issueActions = {
    createIssue: (issue: NewIssue): IssueResult =>
      changeIssue(() => deps.issues.create(issue), messages().projects.notListed),
    updateIssue: (id: number, changes: IssueChanges): IssueResult =>
      changeIssue(() => deps.issues.update(id, changes), noIssue()),
    deleteIssue: (id: number): DeleteIssueResult => {
      try {
        return deps.issues.delete(id) ? { ok: true } : { ok: false, message: noIssue() }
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
    if (places.includes(undefined)) return { ok: false, message: notAdded() }
    const there = places[0] ?? null
    if (places.some((place) => place !== there)) {
      return {
        ok: false,
        message: messages().issues.otherComputersProject,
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
    if (there === undefined) return { kind: 'error', message: notAdded() }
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

  /**
   * What the window does with the Tasks page's queue, for its own window and
   * for those of the computers connected to it: by this computer's ids.
   */
  const queueActions = {
    enqueue: (issueId: number, id: string): QueueResult => {
      const agent = queuedAgentOf(id)
      if (agent === null) return { ok: false, message: noAgent() }
      return deps.workQueue.enqueue(issueId, agent)
        ? { ok: true }
        : { ok: false, message: noIssue() }
    },
    setAgent: (issueId: number, id: string): QueueResult => {
      const agent = queuedAgentOf(id)
      if (agent === null) return { ok: false, message: noAgent() }
      return deps.workQueue.setAgent(issueId, agent)
        ? { ok: true }
        : { ok: false, message: messages().tasks.notInQueue }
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

  /** This computer's scheduled tasks and the other computers', as the Scheduled page shows them. */
  const allScheduledTasks = (): ScheduledTask[] => [
    ...deps.scheduledTasks.list(),
    ...computers.scheduledTasks(),
  ]

  /** Tells the window, and the computers connected to this one, that this computer's scheduled tasks changed. */
  const scheduledTasksChanged = () => {
    send(IpcChannel.scheduledTasksChanged, allScheduledTasks())
    deps.remote.scheduledTasksChanged()
  }
  computers.on('scheduled-tasks-changed', () =>
    send(IpcChannel.scheduledTasksChanged, allScheduledTasks()),
  )

  /** A result of a change to the scheduled tasks, once the windows were told of it. */
  const told = <T extends { ok: boolean }>(result: T): T => {
    if (result.ok) scheduledTasksChanged()
    return result
  }

  /**
   * What the window or another computer does with this computer's scheduled
   * tasks, once checked. Only a Hoot from before has one duplicated.
   */
  const scheduledTaskActions = {
    create: (draft: ScheduledTaskDraft): ScheduledTaskResult =>
      told(changeScheduledTask(() => deps.scheduledTasks.create(draft), notListed())),

    update: (id: number, changes: ScheduledTaskChanges): ScheduledTaskResult => {
      if (deps.scheduledTasks.get(id) === null) return { ok: false, message: noScheduledTask() }
      return told(changeScheduledTask(() => deps.scheduledTasks.update(id, changes), notListed()))
    },

    duplicate: (id: number): ScheduledTaskResult =>
      told(changeScheduledTask(() => deps.scheduledTasks.duplicate(id), noScheduledTask())),

    delete: (id: number): DeleteScheduledTaskResult => {
      try {
        const task = deps.scheduledTasks.get(id)
        if (task === null || !deps.scheduledTasks.delete(id)) {
          return { ok: false, message: noScheduledTask() }
        }
        archiveRuns(task.runs).catch((error: unknown) =>
          console.error('Could not archive the sessions of a deleted task:', error),
        )
        return told({ ok: true })
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    },

    /** Runs a task now: in a saved session, which the window that asked starts. */
    run: async (request: RunScheduledTaskRequest): Promise<RunScheduledTaskResult> => {
      const task = deps.scheduledTasks.get(request.taskId)
      if (!task) return { ok: false, message: noScheduledTask() }
      const agent = chatAgentOf(request.agentId)
      if (agent === null) return { ok: false, message: messages().agents.gone }
      const made = await makeRunSession(task, agent)
      if (!made.ok) return made
      const updated = deps.scheduledTasks.recordRun(task.id, startedRun(made))
      return told({ ...made, task: updated ?? task })
    },
  }

  /** The session made for a run of a scheduled task, and the worktree it is in, if it has one of its own. */
  type RunSession = Omit<Extract<RunScheduledTaskResult, { ok: true }>, 'task'>

  /** How a run went whose session started. */
  const startedRun = ({ session, warning }: RunSession): Omit<ScheduledRun, 'id' | 'at'> => ({
    outcome: 'started',
    sessionId: session.id,
    message: warning,
  })

  /**
   * Makes the saved session a run of a scheduled task goes on in, with the
   * task's instructions as its first message: in the project's own folder, or
   * in a worktree made for it.
   */
  const makeRunSession = async (
    task: ScheduledTask,
    agent: ChatAgent,
  ): Promise<RunSession | { ok: false; message: string }> => {
    if (task.projectId === null) return { ok: false, message: messages().scheduled.needsProject }
    const project = deps.projects.list().find((candidate) => candidate.id === task.projectId)
    if (!project) return { ok: false, message: notListed() }
    const { root } = project
    let place: Pick<RunSession, 'worktreePath' | 'branch' | 'warning'> = {
      worktreePath: null,
      branch: null,
      warning: null,
    }
    if (task.target === 'local') {
      const problem = await projectFolderProblem(root)
      if (problem !== null) return { ok: false, message: problem }
    } else {
      const created = await deps.worktrees.createForScheduledTask(root, task.name)
      if (!created.ok) return { ok: false, message: created.message }
      if (!deps.projects.find(root)) return { ok: false, message: notListed() }
      place = { worktreePath: created.path, branch: created.branch, warning: created.warning }
    }
    try {
      const session = deps.chats.createSavedSession(root, place.worktreePath, agent, {
        name: task.name,
        firstMessage: task.prompt,
      })
      return { ok: true, session, ...place }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  }

  /**
   * What the agent of a saved session does, as it reports; `null` while it
   * does not say, or is not running.
   */
  const agentStatus = async (savedSessionId: string): Promise<ProgramState | null> => {
    const session = deps.sessions
      .list()
      .find((entry) => entry.savedSessionId === savedSessionId && entry.status === 'running')
    if (session === undefined) return null
    // What its hooks reported meanwhile stays for the window.
    const snapshot = await deps.sessions.getSnapshot(session.id, true)
    return ProgramStatusRecords.from(snapshot?.programStatus?.records ?? []).status
  }

  /**
   * Starts a run of a scheduled task as its schedule has it, without showing
   * it, and says how that went. It is left out while the agent of an earlier
   * one still has its turn.
   */
  const startOnSchedule = async (task: ScheduledTask): Promise<Omit<ScheduledRun, 'id' | 'at'>> => {
    for (const { sessionId: earlier } of task.runs) {
      if (earlier !== null && hasItsTurn(await agentStatus(earlier))) {
        return { outcome: 'skipped', sessionId: null, message: null }
      }
    }
    const picked = chatAgent(deps.tools.getState(), deps.providers.getState(), task.agentId)
    if (picked === null) return failedRun(messages().common.setUpAgentFirst)
    const agent = chatAgentOf(picked.id)
    if (agent === null || (task.agentId !== null && picked.id !== task.agentId)) {
      return failedRun(messages().scheduled.agentUnavailable)
    }
    const made = await makeRunSession(task, agent)
    if (!made.ok) return failedRun(made.message)
    const { session } = made
    const started = await startSession({
      id: randomUUID(),
      projectRoot: session.projectRoot,
      worktreePath: session.worktreePath,
      savedSessionId: session.id,
      toolId: session.toolId,
      issueId: null,
      // Until a window shows it, and has room for more.
      cols: 80,
      rows: 24,
    }).catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
    if (started.ok) return startedRun(made)
    await deps.chats.delete(session.id)
    return failedRun(started.message)
  }

  /**
   * Whether a session that a run of a scheduled task left is still in use: a
   * window shows it, or its agent has its turn, or may have, where it does
   * not say.
   */
  const isRunInUse = async (savedSessionId: string): Promise<boolean> => {
    if (!deps.sessions.runsOf(savedSessionId)) return false
    const isShown = deps.sessions
      .list()
      .some((entry) => entry.savedSessionId === savedSessionId && sizes.isShown(entry.id))
    if (isShown) return true
    const status = await agentStatus(savedSessionId)
    return status === null || hasItsTurn(status)
  }

  /**
   * Archives the sessions that the runs of a scheduled task left in the
   * project's own folder, as the task is deleted, but for those still in use.
   * One in a worktree of its own stays with that, whose work is still to take
   * over.
   */
  const archiveRuns = async (runs: readonly ScheduledRun[]) => {
    for (const { sessionId: id } of runs) {
      if (id === null || deps.chats.get(id)?.worktreePath !== null) continue
      if (!(await isRunInUse(id))) await archiveChat(id)
    }
  }

  /**
   * Puts away the sessions that runs of a scheduled task left, now that it
   * ran again: those no window ever showed, once their agent is at rest, so
   * that a task that runs often does not leave one after another behind. One
   * in the project's own folder is archived; one in a worktree of its own
   * ends, and stays with the worktree, whose work is still to take over.
   */
  const putAwayRuns = async (savedSessionIds: readonly string[]) => {
    for (const id of savedSessionIds) {
      const saved = deps.chats.get(id)
      if (saved !== undefined && (await isRunInUse(id))) continue
      if (saved?.worktreePath === null) await archiveChat(id)
      else await deps.sessions.closeOf(id)
      deps.scheduledTasks.settleRun(id)
    }
  }

  deps.scheduler.start(async (task) => {
    const earlier = deps.scheduledTasks.unsettledRuns(task.id)
    const run = await startOnSchedule(task)
    deps.scheduledTasks.recordRun(task.id, run)
    scheduledTasksChanged()
    if (run.outcome === 'failed') send(IpcChannel.scheduledRunFailed, task.name, run.message)
    if (run.outcome === 'started') await putAwayRuns(earlier)
  })

  handle(IpcChannel.listScheduledTasks, () => allScheduledTasks())
  on(IpcChannel.setKeepAwake, (value) => {
    const parsed = z.boolean().safeParse(value)
    if (parsed.success) deps.keepAwake.turn(parsed.data)
  })

  // Another computer's goes there: one of its projects, or by its id.
  handle(IpcChannel.createScheduledTask, async (_event, value): Promise<ScheduledTaskResult> => {
    const parsed = scheduledTaskDraft.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid task.' }
    const { projectId } = parsed.data
    const there = projectId === null ? null : computerOfId(projectId)
    if (there === undefined) return { ok: false, message: notAdded() }
    return there === null
      ? scheduledTaskActions.create(parsed.data)
      : there.scheduledTasks.create(parsed.data)
  })

  handle(IpcChannel.updateScheduledTask, async (_event, ...args): Promise<ScheduledTaskResult> => {
    const parsed = z.tuple([rowId, scheduledTaskChanges]).safeParse(args)
    if (!parsed.success) return { ok: false, message: 'Invalid task.' }
    const [id, changes] = parsed.data
    const there = computerOfId(id)
    if (there === undefined) return { ok: false, message: notAdded() }
    return there === null
      ? scheduledTaskActions.update(id, changes)
      : there.scheduledTasks.update(id, changes)
  })

  handle(
    IpcChannel.deleteScheduledTask,
    async (_event, value): Promise<DeleteScheduledTaskResult> => {
      const parsed = rowId.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid task.' }
      const there = computerOfId(parsed.data)
      if (there === undefined) return { ok: false, message: notAdded() }
      return there === null
        ? scheduledTaskActions.delete(parsed.data)
        : there.scheduledTasks.delete(parsed.data)
    },
  )

  // Another computer's runs there, with one of its agents.
  handle(IpcChannel.runScheduledTask, async (_event, value): Promise<RunScheduledTaskResult> => {
    const parsed = runScheduledTaskRequest.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const there = computerOfId(parsed.data.taskId)
    if (there === undefined) return { ok: false, message: notAdded() }
    return there === null
      ? scheduledTaskActions.run(parsed.data)
      : there.scheduledTasks.run(parsed.data)
  })

  /** A turn of the chat of a phone or a computer connected to this one. */
  const issueChatTurn = (
    turn: ChatTurn,
    onActivity: (activity: ChatActivity) => void,
  ): Promise<ChatResult<ChatOutcome>> => {
    const { agentId: writer, ...rest } = turn
    return chatResult(async () => {
      const agent = writerAgent(writer, deps.providers, deps.models.catalogs())
      const projects = deps.projects.list()
      return deps.issueWriters.send(agent, { ...rest, job: 'write', projects }, onActivity)
    })
  }

  on(IpcChannel.warmIssueNaming, () => {
    deps.issueWriters
      .warm()
      .catch((error: unknown) => console.error('Could not start the OpenCode of issues:', error))
  })
  handle(IpcChannel.nameIssue, async (_event, value): Promise<ChatResult<IssueNames | null>> => {
    const parsed = issueNaming.safeParse(value)
    if (!parsed.success) return { ok: false, message: 'Invalid request.' }
    const { agentId: namer, ...naming } = parsed.data
    return chatResult(async () => {
      const agent = writerAgent(namer, deps.providers, deps.models.catalogs())
      try {
        // This computer's pictures and videos are given where they are, copied to no folder.
        const description = await givenIssueMedia(naming.description, '', deps.issueMedia)
        const turn = await namingTurn({ ...naming, description }, deps.projects.list())
        const outcome = await deps.issueWriters.send(agent, turn)
        if (outcome.kind === 'stopped') return null
        // What it says instead tells why there are none.
        if (outcome.kind === 'reply') {
          const { text } = outcome
          throw new Error(
            text.length > SHOWN_REPLY_LENGTH ? `${text.slice(0, SHOWN_REPLY_LENGTH - 1)}…` : text,
          )
        }
        const { title, priority, branch } = outcome.issue
        return { title, priority, branch }
      } finally {
        // Each time it is asked is a conversation of its own.
        deps.issueWriters.forget(naming.run)
      }
    })
  })
  on(IpcChannel.stopNamingIssue, (value) => {
    const parsed = chatConversation.safeParse(value)
    if (parsed.success) void deps.issueWriters.stop(parsed.data)
  })

  on(IpcChannel.writeClipboardText, (value) => {
    const parsed = clipboardText.safeParse(value)
    if (!parsed.success) return
    clipboard.writeText(parsed.data).catch((error: unknown) => {
      console.error('Could not put text on the clipboard:', error)
    })
  })

  handle(IpcChannel.writeClipboardPicture, async (_event, value) => {
    const png = new Blob([Uint8Array.from(addedFile.parse(value))], { type: 'image/png' })
    await clipboard.write([new ClipboardItem({ [png.type]: png })])
  })

  handle(IpcChannel.saveFile, async (_event, ...args) => {
    const [name, bytes] = z.tuple([z.string().min(1).max(255), addedFile]).parse(args)
    const window = deps.getWindow()
    const options: Electron.SaveDialogOptions = { defaultPath: name }
    const { canceled, filePath } = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options)
    if (!canceled) await fs.promises.writeFile(filePath, bytes)
  })

  on(IpcChannel.openExternalLink, (value) => {
    const link = typeof value === 'string' ? browserLink(value) : null
    if (link === null) return
    shell.openExternal(link).catch((error: unknown) => {
      console.error(`Could not open ${link}:`, error)
    })
  })

  handle(IpcChannel.siteIcon, async (_event, value): Promise<SiteIcon> => {
    const site = z.string().max(255).parse(value)
    const address = `https://${site}/`
    // The name of a site, and nothing else of an address.
    const isSite = URL.canParse(address) && siteOf(address) === site
    return isSite ? deps.siteIcons.icon(site) : { kind: 'none' }
  })

  handle(IpcChannel.getRemoteState, () => deps.remote.getState())
  deps.remote.on('changed', () => send(IpcChannel.remoteStateChanged, deps.remote.getState()))
  deps.remote.on('paired', (name) => send(IpcChannel.computerPaired, name))
  handle(IpcChannel.setRemoteSharing, async (_event, value) => {
    const parsed = z.boolean().safeParse(value)
    if (parsed.success) await deps.remote.setSharing(parsed.data)
  })
  handle(IpcChannel.setRelay, (_event, address): boolean => {
    const parsed = z.string().max(1_000).safeParse(address)
    return parsed.success && deps.remote.setRelay(parsed.data)
  })
  on(IpcChannel.startPairing, () => deps.remote.startPairing())
  on(IpcChannel.stopPairing, (linkCopied) => deps.remote.stopPairing(linkCopied === true))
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
  handle(
    IpcChannel.addComputerByLink,
    (_event, link, replacing): Promise<AddComputerResult> | AddComputerResult => {
      const parsedLink = z.string().max(4_000).safeParse(link)
      if (!parsedLink.success) return { ok: false, error: 'invalid-link' }
      const parsedReplacing = computerId.optional().safeParse(replacing ?? undefined)
      if (!parsedReplacing.success) throw new Error('Not the id of a computer.')
      return deps.remote.addComputerByLink(parsedLink.data, parsedReplacing.data)
    },
  )
  on(IpcChannel.removeComputer, (id) => {
    const parsed = computerId.safeParse(id)
    if (parsed.success) deps.remote.removeComputer(parsed.data)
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
    const catalogs = deps.models.catalogs()
    const states = new Map(deps.agents.getState().agents.map((state) => [state.id, state]))
    return usableChatAgents(tools, providers).map((agent, index) => {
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
        isDefault: index === 0,
      }
    })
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
  // sessions of this computer's projects, with their saved sessions, archived
  // or not, with the files of their folders, with the issues and with the
  // scheduled tasks, checked as this window's requests are.
  deps.remote.setHostApi({
    ready: async () => {
      await deps.sessionHost?.ready
      await Promise.all([deps.worktrees.listAll(), deps.projectFolders.list()])
    },
    state: () => ({
      sessions: deps.sessions.list().map(sentSession),
      savedSessions: deps.chats.listSavedSessions(),
      chats: [],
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
      const record = parsed.data.savedSessionId ?? null
      if (record !== null && deps.sessions.runsOf(record)) {
        return { ok: false, message: messages().sessions.alreadyOpen }
      }
      const started = await startSession(parsed.data)
      return started.ok ? { ok: true, session: sentSession(started.session) } : started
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
        ? createSavedSession(parsed.data[0], parsed.data[1], parsed.data[2], parsed.data[3])
        : { ok: false, message: 'Invalid request.' }
    },
    renameSavedSession: (...args) => {
      const parsed = z.tuple([sessionId, z.string().max(10_000)]).safeParse(args)
      if (parsed.success) deps.chats.rename(...parsed.data)
    },
    setSavedSessionTitle: (...args) => {
      const parsed = z.tuple([sessionId, z.string().max(10_000)]).safeParse(args)
      if (parsed.success) deps.chats.setTitle(...parsed.data)
    },
    deleteSavedSession: deleteChat,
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
    moveEntries: async (...args) => {
      const parsed = moveEntriesArguments.safeParse(args)
      if (!parsed.success) return { kind: 'error', message: 'Not entries of the panel.' }
      return files.moveEntries(...parsed.data)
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
    listChatViews: async () => deps.chatViews.list(),
    openChatView: (viewer, ...args) => {
      const parsed = z
        .tuple([sessionId, z.number().int().positive().max(MAX_CHAT_VIEW_ROWS)])
        .safeParse(args)
      if (parsed.success) deps.chatViews.open(viewer, ...parsed.data)
    },
    closeChatView: (viewer, value) => {
      const parsed = sessionId.safeParse(value)
      if (parsed.success) deps.chatViews.close(viewer, parsed.data)
    },
    sendChatViewMessage: async (...args) => {
      const parsed = chatViewSendOf(args)
      if (parsed === null) return 'refused'
      const [id, text, how] = parsed
      return how === 'now' ? deps.chatViews.send(id, text) : deps.chatViews.send(id, text, how)
    },
    steerChatViewMessage: async (...args) => {
      const parsed = chatViewText.safeParse(args)
      return parsed.success ? deps.chatViews.steer(...parsed.data) : 'refused'
    },
    retractChatViewMessage: async (...args) => {
      const parsed = chatViewText.safeParse(args)
      return parsed.success ? deps.chatViews.retract(...parsed.data) : NOT_BACK
    },
    stopChatView: async (value) => {
      const parsed = sessionId.safeParse(value)
      return parsed.success ? deps.chatViews.stop(parsed.data) : ''
    },
    answerChatView: (...args) => {
      const parsed = z.tuple([sessionId, z.number().int(), chatViewAnswer]).safeParse(args)
      if (parsed.success) deps.chatViews.answer(...parsed.data)
    },
    listChatViewCommands: async (value) => {
      const parsed = sessionId.safeParse(value)
      return parsed.success ? deps.chatViews.commands(parsed.data) : []
    },
    changeChatViewSettings: async (...args) => {
      const parsed = z.tuple([sessionId, chatViewChange]).safeParse(args)
      return parsed.success && (await deps.chatViews.change?.(...parsed.data)) === true
    },
    compactChatView: async (value) => {
      const parsed = sessionId.safeParse(value)
      return parsed.success && (await deps.chatViews.compact?.(parsed.data)) === true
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
      if (parsed.success) void deps.issueWriters.stop(computerConversation(computer, parsed.data))
    },
    forgetIssueChat: (computer, value) => {
      const parsed = chatConversation.safeParse(value)
      if (parsed.success) deps.issueWriters.forget(computerConversation(computer, parsed.data))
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
    // Those of this computer alone, as are the issues. They go by the names the protocol has for them.
    scheduledTasks: () => deps.scheduledTasks.list(),
    createRoutine: async (value) => {
      const parsed = sentScheduledTaskDraft.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid task.' }
      return sentTaskResult(scheduledTaskActions.create(parsed.data))
    },
    updateRoutine: async (...args) => {
      const parsed = z.tuple([rowId, scheduledTaskChanges]).safeParse(args)
      if (!parsed.success) return { ok: false, message: 'Invalid task.' }
      return sentTaskResult(scheduledTaskActions.update(...parsed.data))
    },
    duplicateRoutine: async (value) => {
      const parsed = rowId.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid task.' }
      return sentTaskResult(scheduledTaskActions.duplicate(parsed.data))
    },
    deleteRoutine: async (value) => {
      const parsed = rowId.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid task.' }
      return scheduledTaskActions.delete(parsed.data)
    },
    runRoutine: async (value) => {
      const parsed = sentRunRequest.safeParse(value)
      if (!parsed.success) return { ok: false, message: 'Invalid request.' }
      const { routineId: taskId, agentId: picked } = parsed.data
      return sentRunResult(await scheduledTaskActions.run({ taskId, agentId: picked }))
    },
  })

  // What the computers connected to this one follow of it, as it happens.
  const { broadcast } = deps.remote
  deps.sessions.on('data', (id, data, seq) => broadcast('sessionData', id, data, seq ?? null))
  deps.sessions.on('updated', (session) => broadcast('sessionUpdated', sentSession(session)))
  deps.sessions.on('hook-event', (id, report) => broadcast('sessionHookEvent', id, report))
  deps.sessions.on('started', (session) => broadcast('sessionsAdded', [sentSession(session)]))
  deps.sessions.on('restored', (sessions) => {
    if (sessions.length > 0) broadcast('sessionsAdded', sessions.map(sentSession))
  })
  deps.sessions.on('closed', (session) => broadcast('sessionClosed', session.id))
  deps.sessions.on('renamed', (id, name) => broadcast('sessionRenamed', id, name))
  deps.chats.on('saved-changed', (sessions) => broadcast('savedSessionsChanged', sessions))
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
