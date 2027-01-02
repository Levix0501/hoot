import type { AgentFollow, AgentOperationSummary, AgentsState, InstallRoute } from './agents'
import type { AppInfo } from './app-info'
import type { BrowserKey } from './browser'
import type {
  BrowserExtension,
  BrowserTabCommand,
  ExtensionButton,
  PopupRequest,
  TurnExtensionResult,
} from './browser-extensions'
import type { Appearance } from './appearance'
import type { FontSettings, FontSettingsChange } from './fonts'
import type { Builtins, PromptId, SkillText } from './builtins'
import type {
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewChange,
  ChatViewCommand,
  ChatViewEvent,
  ChatViewRetraction,
  ChatViewSendHow,
  ChatViewSendResult,
  ChatViewSteerResult,
  ChatViewSettings,
  ChatViewStatus,
  ChatViewSubagent,
  ChatViewTool,
  ChatViewUsage,
  ThoughtTranslation,
} from './chat-view'
import type { ArchivedSessionInfo, NewSessionOptions, SavedSessionInfo } from './chats'
import type { DroppedPathQuoting } from './dropped-path-quoting'
import type { PrimaryModifier } from './shortcuts'
import type { FilePanelLayout } from './file-panel'
import type {
  AddFileResult,
  AddressChanges,
  CreateEntryResult,
  EntryMove,
  FileVersion,
  FolderListing,
  FoundFile,
  ListFolderResult,
  MoveEntriesResult,
  PanelFolder,
  ReadFileResult,
  RenameEntryResult,
  TrashEntriesResult,
  WriteFileResult,
} from './files'
import type { HookEventReport } from './hoot-cli'
import type { LanguageChoice, LanguageState } from './i18n/languages'
import type { ChatResult } from './issue-chat'
import type { AddIssueMediaResult } from './issue-media'
import type { IssueNames, IssueNaming } from './issue-naming'
import type { Issue, IssueChanges, IssueResult, NewIssue } from './issues'
import type { QueuedIssue, QueueResult } from './work-queue'
import type { SiteIcon } from './links'
import type { LaunchSettings } from './launch-settings'
import type { ChosenFolder, CloneFolder, CreateProjectRequest } from './new-projects'
import type {
  Agent,
  AgentChange,
  ModelCatalogs,
  NewAgent,
  NewProvider,
  Provider,
  ProviderChange,
  ProvidersState,
} from './providers'
import type { ProjectFolderInfo } from './project-folders'
import type { ProjectIcon } from './project-icons'
import type { AddComputerResult, RemoteState } from './remote'
import type {
  DeleteScheduledTaskResult,
  RunScheduledTaskRequest,
  RunScheduledTaskResult,
  ScheduledTask,
  ScheduledTaskChanges,
  ScheduledTaskDraft,
  ScheduledTaskResult,
} from './scheduled-tasks'
import type { SessionHostStatus, SessionSnapshot } from './pty-protocol'
import type { QuitReason, SessionInfo } from './session'
import type { FoundSkills, SkillFolder, SkillPlace, SkillRef, SkillsChange } from './skills'
import type { CodingToolId, ToolId } from './tools'
import type { UpdateStatus } from './updates'
import type { ContextFill, InfoBarReport } from './info-bar'
import type { SystemMemory } from './usage'
import type { WindowControls } from './window-controls'
import type { WindowsPty } from './windows-pty'
import type {
  CreateIssueWorktreeResult,
  CreateWorktreeRequest,
  CreateWorktreeResult,
  DeleteWorktreeResult,
  NewWorktreeOptionsResult,
  RemoveWorktreeResult,
  SendIssueToAgentResult,
  MergeWorktreeResult,
  WorktreeChangesResult,
  WorktreeInfo,
  WorktreeLossesResult,
} from './worktrees'

export interface Project {
  /** Stays the same when the project is removed from the list and added again. */
  id: number
  /**
   * Canonical path of the project's folder: the top-level directory of a Git
   * repository's main worktree, or a folder outside Git.
   */
  root: string
  /** Display name: the one the user gave it, or else the last path segment of `root`. */
  name: string
  /** The icon the user picked for it; `null` for none, when it shows a plain folder. */
  icon: ProjectIcon | null
}

export type CreateProjectResult =
  | { kind: 'created'; project: Project }
  /** The folder makes a project that is in the list already. */
  | { kind: 'duplicate'; project: Project }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string }

export interface ToolAvailability {
  id: ToolId
  available: boolean
  /** Absolute path of the command found in the login shell PATH. */
  path: string | null
  /**
   * The version the command reports, read by each detection; `null` where
   * it is not found or reports none, and for Terminal.
   */
  version: string | null
}

export interface ToolsState {
  detecting: boolean
  tools: ToolAvailability[]
  /** Set when the login shell environment could not be read. */
  error: string | null
}

export interface StartSessionRequest {
  id: string
  /** The project's root. */
  projectRoot: string
  /**
   * The root of one of the project's worktrees to run in, or `null` for the
   * main worktree, the project's own folder.
   */
  worktreePath: string | null
  /**
   * The saved session whose agent the session runs, in the worktree the
   * request names, or with none, in the project's own folder; `null` or left
   * out for every other session.
   */
  savedSessionId?: string | null
  toolId: ToolId
  /**
   * The agent a session that is no saved session's starts with, by its id,
   * such as one sent an issue; a saved session's takes the one it was made
   * with. Left out for a Terminal session.
   */
  agentId?: string | null
  /**
   * The issue the session is started from, a Claude Code session in one of
   * the project's worktrees, which is sent the issue; `null` for every other
   * session.
   */
  issueId: number | null
  /**
   * The first message of a session started from an issue, given by
   * `hoot session start --prompt-file`, instead of the one that points the
   * agent to the issue's file.
   */
  prompt?: string
  cols: number
  rows: number
}

export type StartSessionResult = { ok: true; session: SessionInfo } | { ok: false; message: string }

/** A provider made or changed, or why not. */
export type ProviderResult = { ok: true; provider: Provider } | { ok: false; message: string }

/** An agent made, or why not. */
export type AgentResult = { ok: true; agent: Agent } | { ok: false; message: string }

/** A saved session Hoot made, or why it could not. */
export type CreateSavedSessionResult =
  | { ok: true; session: SavedSessionInfo }
  | { ok: false; message: string }

/** Whether a saved session was deleted, or why not. */
export type DeleteChatResult = { ok: true } | { ok: false; message: string }

/**
 * Whether a saved session was archived, or why not: one whose
 * conversation never got a message goes as its sessions close, and is not.
 */
export type ArchiveChatResult = { ok: true; archived: boolean } | { ok: false; message: string }

/** Whether an archived saved session was brought back, or why not. */
export type UnarchiveChatResult = { ok: true } | { ok: false; message: string }

/**
 * That hoot asked for a session for an issue, with `hoot session start`:
 * the window starts it in the issue's worktree, without showing it, and
 * answers with `answerSessionStart` under the request's id.
 */
export interface SessionStartRequest {
  requestId: string
  issueId: number
  /** The first message, instead of the one that points the agent to the issue's file; `null` for that one. */
  prompt: string | null
}

/** How a session asked for by hoot started: the worktree it runs in, or why it did not start. */
export type SessionStartAnswer = { ok: true; worktreePath: string } | { ok: false; message: string }

/**
 * What hoot's browser commands ask of the window, which answers with
 * `answerBrowserTab` under the request's id, but for `release`:
 *
 * - `find`: the page beside the session, of the browser tabs of its folder
 *   the one shown or opened last.
 * - `open`: opens `url` beside the session, in a tab of the pane right of its
 *   own, else left of it, else in its own, without showing it; the tab of the
 *   folder at that address, when there is one, instead.
 * - `capture`: the page draws while no pane shows it, though no one sees it,
 *   so that a picture can be taken of it, until `release`.
 */
export type BrowserTabRequest =
  | { requestId: string; kind: 'find'; sessionId: string }
  | { requestId: string; kind: 'open'; sessionId: string; url: string }
  | { requestId: string; kind: 'capture'; contentsId: number }
  | { requestId: string; kind: 'release'; contentsId: number }

/**
 * The page a `BrowserTabRequest` asked for: its web contents, and its size
 * in CSS pixels; whether `open` opened its tab, rather than finding it open.
 * Or why there is none.
 */
export type BrowserTabAnswer =
  | { ok: true; contentsId: number; width: number; height: number; opened: boolean }
  | { ok: false; message: string }

/**
 * A Markdown file Hoot was asked to open, as from Finder: the window opens
 * one in a project's own folder or in one of its worktrees in a tab among
 * that folder's sessions, as a click in the folder's tree does, and any other
 * (`null`) in a tab beside what it shows.
 */
export interface FileOpenRequest {
  folder: PanelFolder | null
  /** The file's path from the folder, or its full path without one (see `src/shared/files.ts`). */
  entry: string
}

/** Whether each of the window's panels is on screen, beside the page or out over it. */
export interface ShownPanels {
  sidebar: boolean
  files: boolean
}

export interface WindowState {
  /** Whether the sidebar is expanded, as it was when Hoot last showed or hid it. */
  sidebarOpen: boolean
  /** The sidebar's width in CSS pixels, as it was last resized. */
  sidebarWidth: number
  /**
   * The root of the project the sidebar showed last, another computer's as
   * `remotePath` makes it; `null` until one is chosen.
   */
  sidebarProject: string | null
  /**
   * Which of this computer's sessions had tabs, in the order of the tabs, by
   * their tab keys (see `tabKey`); `null` before Hoot kept them, when every
   * session had its tab.
   */
  sessionTabs: string[] | null
  /** Whether the file panel is shown and how wide its parts are, as they were left. */
  filePanel: FilePanelLayout
  /**
   * How many issues the Tasks page's queue starts by itself to have under
   * way at once, as the user set it; 0 for none (see shared/auto-start.ts).
   */
  autoStartLimit: number
  /** Whether this computer stays awake for its scheduled tasks, as the user set it. */
  keepAwake: boolean
  /** Whether the window is in full screen, where macOS hides the traffic lights. */
  fullScreen: boolean
  /** Whether the window is the system's active window. */
  focused: boolean
}

/**
 * Whether Hoot could open its database when it started. Without it, the
 * window only says why and where the database is.
 */
export type StartupState =
  | { kind: 'ready' }
  | {
      kind: 'database-error'
      /** What went wrong, as SQLite or the file system said. */
      message: string
      /** The database file's full path. */
      path: string
    }

export const IpcChannel = {
  getStartupState: 'app:get-startup-state',
  getAppInfo: 'app:get-info',
  revealDatabase: 'app:reveal-database',
  quit: 'app:quit',
  listProjects: 'projects:list',
  chooseProjectFolder: 'projects:choose-folder',
  chooseCloneParent: 'projects:choose-clone-parent',
  cloneFolder: 'projects:clone-folder',
  createProject: 'projects:create',
  cancelCreateProject: 'projects:cancel-create',
  cloneProgress: 'projects:clone-progress',
  editProject: 'projects:edit',
  removeProject: 'projects:remove',
  reorderProjects: 'projects:reorder',
  projectsChanged: 'projects:changed',
  addProjectRequested: 'projects:add-requested',
  isGitInstalled: 'git:is-installed',
  installGit: 'git:install',
  getTools: 'tools:get',
  toolsChanged: 'tools:changed',
  getAgents: 'agents:get',
  enterAgentsPage: 'agents:enter-page',
  detectAgents: 'agents:detect',
  readAgentModels: 'agents:read-models',
  agentsChanged: 'agents:changed',
  installAgent: 'agents:install',
  updateAgent: 'agents:update',
  updateAllAgents: 'agents:update-all',
  cancelAgentOperation: 'agents:cancel',
  setAgentFollow: 'agents:set-follow',
  restoreAgent: 'agents:restore',
  uninstallAgent: 'agents:uninstall',
  retryAgentOperation: 'agents:retry',
  getLaunchSettings: 'launch-settings:get',
  setYoloMode: 'launch-settings:set-yolo-mode',
  launchSettingsChanged: 'launch-settings:changed',
  getProviders: 'providers:get',
  providersChanged: 'providers:changed',
  getModelCatalogs: 'providers:get-model-catalogs',
  modelCatalogsChanged: 'providers:model-catalogs-changed',
  addProvider: 'providers:add',
  updateProvider: 'providers:update',
  removeProvider: 'providers:remove',
  makeAgent: 'agents:make',
  changeAgent: 'agents:change',
  orderAgents: 'agents:order',
  deleteAgent: 'agents:delete',
  listSessions: 'session:list',
  getSessionSnapshot: 'session:get-snapshot',
  setSessionCustomName: 'session:set-custom-name',
  noteSessionUnread: 'session:note-unread',
  startSession: 'session:start',
  closeSession: 'session:close',
  writeSession: 'session:write',
  resizeSession: 'session:resize',
  leaveSessionView: 'session:leave-view',
  sessionResized: 'session:resized',
  sessionData: 'session:data',
  sessionUpdated: 'session:updated',
  sessionsRestored: 'session:restored',
  sessionsAdded: 'session:added',
  sessionsReconnected: 'session:reconnected',
  sessionClosed: 'session:closed',
  sessionRenamed: 'session:renamed',
  sessionHookEvent: 'session:hook-event',
  sessionCommand: 'session:command',
  getSessionHostStatus: 'session-host:get-status',
  sessionHostStatusChanged: 'session-host:status-changed',
  stopAllSessions: 'session-host:stop-all-sessions',
  restartSessionHost: 'session-host:restart',
  listSavedSessions: 'saved-sessions:list',
  createSavedSession: 'saved-sessions:create',
  renameSavedSession: 'saved-sessions:rename',
  setSavedSessionTitle: 'saved-sessions:set-title',
  deleteSavedSession: 'saved-sessions:delete',
  savedSessionsChanged: 'saved-sessions:changed',
  archiveSession: 'archive:archive',
  unarchiveSession: 'archive:unarchive',
  listArchivedSessions: 'archive:list',
  archivedSessionsChanged: 'archive:changed',
  getWindowState: 'window:get-state',
  minimizeWindow: 'window:minimize',
  toggleMaximizeWindow: 'window:toggle-maximize',
  closeWindow: 'window:close',
  windowMaximizedChanged: 'window:maximized-changed',
  setSidebarOpen: 'window:set-sidebar-open',
  setSidebarWidth: 'window:set-sidebar-width',
  setSidebarProject: 'window:set-sidebar-project',
  setSessionTabs: 'window:set-session-tabs',
  toggleSidebarRequested: 'window:toggle-sidebar-requested',
  setFilePanelOpen: 'window:set-file-panel-open',
  setFileTreeWidth: 'window:set-file-tree-width',
  toggleFilePanelRequested: 'window:toggle-file-panel-requested',
  panelsShown: 'window:panels-shown',
  fullScreenChanged: 'window:full-screen-changed',
  windowFocusChanged: 'window:focus-changed',
  showSettingsRequested: 'settings:show-requested',
  showAboutRequested: 'settings:show-about-requested',
  getAppearance: 'appearance:get',
  setAppearance: 'appearance:set',
  appearanceChanged: 'appearance:changed',
  getLanguage: 'language:get',
  setLanguage: 'language:set',
  languageChanged: 'language:changed',
  getFonts: 'fonts:get',
  setFonts: 'fonts:set',
  fontsChanged: 'fonts:changed',
  getBuiltins: 'builtins:get',
  setPrompt: 'builtins:set-prompt',
  setSkill: 'builtins:set-skill',
  setSkillInstalled: 'builtins:set-skill-installed',
  listSkills: 'skills:list',
  checkSkills: 'skills:check',
  readSkill: 'skills:read',
  revealSkill: 'skills:reveal',
  findSkills: 'skills:find',
  endSkillSearch: 'skills:end-search',
  installSkills: 'skills:install',
  setSkillFolder: 'skills:set-folder',
  updateSkills: 'skills:update',
  removeSkills: 'skills:remove',
  confirmQuit: 'app:confirm-quit',
  quitResponse: 'app:quit-response',
  getUpdateStatus: 'updates:get-status',
  updateStatusChanged: 'updates:status-changed',
  checkForUpdates: 'updates:check',
  installUpdate: 'updates:install',
  setAutomaticUpdates: 'updates:set-automatic',
  updateFailed: 'updates:failed',
  getSystemMemory: 'usage:system-memory',
  getInfoBarReport: 'session:info-bar',
  listChatViews: 'chat-view:list',
  chatViewEvents: 'chat-view:events',
  openChatView: 'chat-view:open',
  closeChatView: 'chat-view:close',
  getChatViewDraft: 'chat-view:draft',
  setChatViewDraft: 'chat-view:set-draft',
  sendChatViewMessage: 'chat-view:send',
  steerChatViewMessage: 'chat-view:steer',
  retractChatViewMessage: 'chat-view:retract',
  addChatViewPicture: 'chat-view:add-picture',
  stopChatView: 'chat-view:stop',
  rewindChatView: 'chat-view:rewind',
  answerChatView: 'chat-view:answer',
  editChatViewPlan: 'chat-view:edit-plan',
  listChatViewCommands: 'chat-view:commands',
  changeChatViewSettings: 'chat-view:change-settings',
  getChatViewUsage: 'chat-view:usage',
  compactChatView: 'chat-view:compact',
  readChatViewSubagent: 'chat-view:subagent',
  translateThought: 'chat-view:translate',
  listWorktrees: 'worktrees:list',
  worktreesChanged: 'worktrees:changed',
  worktreesRemoved: 'worktrees:removed',
  newWorktreeOptions: 'worktrees:new-options',
  worktreeSubmodules: 'worktrees:submodules',
  createWorktree: 'worktrees:create',
  createIssueWorktree: 'worktrees:create-for-issue',
  readWorktrees: 'worktrees:read',
  removeWorktree: 'worktrees:remove',
  mergeWorktree: 'worktrees:merge',
  worktreeLosses: 'worktrees:losses',
  deleteWorktree: 'worktrees:delete',
  readWorktreeChanges: 'worktrees:read-changes',
  revealWorktree: 'worktrees:reveal',
  copyWorktreePath: 'worktrees:copy-path',
  listProjectFolders: 'project-folders:list',
  projectFolderChanged: 'project-folders:changed',
  revealProjectFolder: 'project-folders:reveal',
  copyProjectFolderPath: 'project-folders:copy-path',
  listFolder: 'files:list-folder',
  listFiles: 'files:list',
  findFile: 'files:find',
  readFile: 'files:read',
  writeFile: 'files:write',
  addFile: 'files:add',
  watchFiles: 'files:watch',
  filesChanged: 'files:changed',
  revealFile: 'files:reveal',
  copyFilePath: 'files:copy-path',
  createEntry: 'files:create',
  renameEntry: 'files:rename',
  moveEntries: 'files:move',
  trashEntries: 'files:trash',
  openFiles: 'files:open',
  revealNamedFile: 'files:reveal-named',
  openNamedFile: 'files:open-named',
  openNamedFileInApp: 'files:open-named-in-app',
  findNamedFiles: 'files:find-named',
  fileOpenRequested: 'files:open-requested',
  takeFileOpenRequests: 'files:take-open-requests',
  findMarkdownFile: 'files:find-markdown',
  listIssues: 'issues:list',
  createIssue: 'issues:create',
  updateIssue: 'issues:update',
  deleteIssue: 'issues:delete',
  listScheduledTasks: 'scheduled:list',
  createScheduledTask: 'scheduled:create',
  updateScheduledTask: 'scheduled:update',
  deleteScheduledTask: 'scheduled:delete',
  runScheduledTask: 'scheduled:run',
  scheduledTasksChanged: 'scheduled:changed',
  scheduledRunFailed: 'scheduled:run-failed',
  setKeepAwake: 'scheduled:set-keep-awake',
  warmIssueNaming: 'issue-naming:warm',
  nameIssue: 'issue-naming:name',
  stopNamingIssue: 'issue-naming:stop',
  sendIssueToAgent: 'issues:send-to-agent',
  addIssueMedia: 'issues:add-media',
  tidyIssueMedia: 'issues:tidy-media',
  issuesChanged: 'issues:changed',
  issuesDeleted: 'issues:deleted',
  listQueue: 'work-queue:list',
  enqueueIssue: 'work-queue:enqueue',
  dequeueIssue: 'work-queue:dequeue',
  setQueuedAgent: 'work-queue:set-agent',
  takeKeptQueue: 'work-queue:take-kept',
  setAutoStartLimit: 'work-queue:set-auto-start-limit',
  queueChanged: 'work-queue:changed',
  sessionStartRequested: 'session:start-requested',
  answerSessionStart: 'session:answer-start',
  writeClipboardText: 'clipboard:write-text',
  writeClipboardPicture: 'clipboard:write-picture',
  saveFile: 'files:save',
  openExternalLink: 'links:open-external',
  siteIcon: 'links:site-icon',
  typedFileAddress: 'browser:typed-file-address',
  browserOpenRequested: 'browser:open-requested',
  browserKey: 'browser:key',
  browserTabRequested: 'browser:tab-requested',
  answerBrowserTab: 'browser:answer-tab',
  browserReady: 'browser:ready',
  browserTabCommand: 'browser:tab-command',
  listBrowserExtensions: 'browser-extensions:list',
  turnBrowserExtension: 'browser-extensions:turn',
  extensionButtonsChanged: 'browser-extensions:buttons-changed',
  pressExtensionButton: 'browser-extensions:press-button',
  extensionPopupRequested: 'browser-extensions:popup-requested',
  getRemoteState: 'remote:get-state',
  remoteStateChanged: 'remote:changed',
  setRemoteSharing: 'remote:set-sharing',
  setRelay: 'remote:set-relay',
  startPairing: 'remote:start-pairing',
  stopPairing: 'remote:stop-pairing',
  computerPaired: 'remote:paired',
  removePairedComputer: 'remote:remove-paired',
  addComputer: 'remote:add-computer',
  addComputerByLink: 'remote:add-computer-by-link',
  removeComputer: 'remote:remove-computer',
  reconnectComputer: 'remote:reconnect-computer',
  openLocalNetworkSettings: 'remote:open-local-network-settings',
} as const

/**
 * A session command chosen in the application menu. `back` and `forward` show
 * the page shown before or after the current one: a session, the Tasks page or
 * the settings. The `split` commands act on the panes of the row of tabs
 * shown: splitting the focused one, focusing a neighbor, moving a divider,
 * sharing the room evenly, or zooming the focused one. `toggle-chat` shows the
 * current session as a chat, or its terminal again.
 */
export type SessionCommand =
  | 'new-tab'
  | 'close-current'
  | 'select-next'
  | 'select-previous'
  | 'back'
  | 'forward'
  | 'split-right'
  | 'split-down'
  | 'select-split-left'
  | 'select-split-right'
  | 'select-split-up'
  | 'select-split-down'
  | 'move-divider-left'
  | 'move-divider-right'
  | 'move-divider-up'
  | 'move-divider-down'
  | 'equalize-splits'
  | 'toggle-split-zoom'
  | 'toggle-chat'

/** What a session that can be shown as a chat does, and asks, as a window that starts takes it in. */
export interface ChatViewState {
  tool: ChatViewTool
  status: ChatViewStatus
  since: number | null
  waitingFor: string | null
  turn: string | null
  compacting?: boolean
  asks: ChatViewAsk[]
  settings?: ChatViewSettings | null
  context?: ContextFill | null
}

/** API exposed to the renderer by the preload script as `window.hoot`. */
export interface HootApi {
  testHooks: boolean
  /** The system Hoot runs on, a `process.platform` value, which tells what to call its parts (see `file-manager.ts`). */
  platform: string
  /** The window's own buttons, and the room the page leaves for them in its top row. */
  windowControls: WindowControls
  /**
   * Whether the keys of Windows terminals copy and paste in a session's
   * terminal, Ctrl+C and Ctrl+V among them: on Windows. On macOS ⌘C and ⌘V
   * do, through the Edit menu.
   */
  windowsClipboardKeys: boolean
  /**
   * The primary modifier for composer and issue shortcuts: Command (`meta`) on
   * macOS, Control (`ctrl`) on Windows and Linux.
   */
  primaryModifier: PrimaryModifier
  /**
   * Whether Hoot manages agents here: shows the Agents and the Harnesses page
   * in the settings, and sends to them from the new session menu. On macOS and
   * Windows.
   */
  manageAgents: boolean
  /**
   * The pseudo terminal sessions run in on Windows, which their terminals
   * are set up for; none elsewhere.
   */
  windowsPty: WindowsPty | undefined
  /**
   * How a session's terminal quotes the paths of the files and folders
   * dropped on it: as Windows Terminal does on Windows, as a POSIX shell
   * does elsewhere.
   */
  droppedPathQuoting: DroppedPathQuoting
  /**
   * The path of a file or folder dropped on the window from Finder (File
   * Explorer on Windows) or another app; empty for a file that is not on disk.
   */
  pathForFile(file: File): string
  getStartupState(): Promise<StartupState>
  /** What the About page tells of Hoot and of what it runs on. */
  getAppInfo(): Promise<AppInfo>
  /**
   * Shows the database file, or the nearest folder of it there is, in Finder
   * (File Explorer on Windows).
   */
  revealDatabase(): void
  quit(): void
  listProjects(): Promise<Project[]>
  /** Asks for a folder of this computer's to make a project of. */
  chooseProjectFolder(): Promise<ChosenFolder>
  /** Asks for the folder to clone a repository into a new one of; `null` when none was picked. */
  chooseCloneParent(): Promise<string | null>
  /** Where the repository at an address would be cloned to, in a folder picked for it if any. */
  cloneFolder(address: string, parent: string | null): Promise<CloneFolder>
  /**
   * Adds a project, cloning its repository first if it has one to clone, and
   * making its folder a Git repository unless it is one.
   */
  createProject(request: CreateProjectRequest): Promise<CreateProjectResult>
  /** Cancels the clone of the project being created. */
  cancelCreateProject(): void
  /** How far along the clone of the project being created is, in percent. */
  onCloneProgress(listener: (percent: number) => void): () => void
  /** Gives a project of this computer's a name, its folder's for a blank one, and an icon. */
  editProject(root: string, name: string, icon: ProjectIcon | null): void
  removeProject(root: string): Promise<{ ok: boolean; message?: string }>
  /** Puts the projects in the list in this order, by their ids. */
  reorderProjects(ids: number[]): void
  onProjectsChanged(listener: (projects: Project[]) => void): () => void
  /** The application menu asked to add a project. */
  onAddProjectRequested(listener: () => void): () => void
  isGitInstalled(): Promise<boolean>
  /** Has macOS offer to install Git, or opens the page to download it from on Windows. */
  installGit(): void
  getTools(): Promise<ToolsState>
  onToolsChanged(listener: (state: ToolsState) => void): () => void
  /** The agents of the Harnesses page, as last read, with their operations. */
  getAgents(): Promise<AgentsState>
  /**
   * The Agents or the Harnesses page was opened: detects if it is the first
   * time since Hoot started, or the last detection started 20 hours ago or more.
   */
  enterAgentsPage(): void
  /**
   * Reads the login shell environment again, looks for every agent's
   * installation and version, and reads every agent's latest version.
   */
  detectAgents(): void
  /**
   * The form of an agent shows a harness: reads the models it offers on its
   * own account again where it offers none, as for one signed in since.
   */
  readAgentModels(id: CodingToolId): void
  onAgentsChanged(listener: (state: AgentsState) => void): () => void
  /**
   * Installs an agent, now or after the operations before it: with its
   * official installer, or with npm, which its failure offers.
   */
  installAgent(id: CodingToolId, route?: InstallRoute): void
  /** Updates an agent's installation, now or after the operations before it. */
  updateAgent(id: CodingToolId): void
  /** Updates every agent that can be updated, one after another. */
  updateAllAgents(): void
  /** Cancels an agent's operation while it waits; one that runs goes on to its end. */
  cancelAgentOperation(id: CodingToolId): void
  /**
   * Sets what an agent's installation follows, and installs what that asks
   * for: the version it stays on, or the newer one it follows.
   */
  setAgentFollow(id: CodingToolId, follow: AgentFollow): void
  /** Installs the version an agent stays on again, where another has taken its place. */
  restoreAgent(id: CodingToolId): void
  /** Uninstalls the copy of an agent whose command is at `path`, after its sessions close. */
  uninstallAgent(id: CodingToolId, path: string): void
  /** Runs an agent's operation that failed again. */
  retryAgentOperation(id: CodingToolId): void
  /** The YOLO mode switch. */
  getLaunchSettings(): Promise<LaunchSettings>
  /** Turns YOLO mode on or off for the sessions that start from now on. */
  setYoloMode(on: boolean): void
  onLaunchSettingsChanged(listener: (settings: LaunchSettings) => void): () => void
  /** The user's providers, the agents, and each installed agent's global. */
  getProviders(): Promise<ProvidersState>
  onProvidersChanged(listener: (state: ProvidersState) => void): () => void
  /** The models of the providers Hoot knows, as models.dev lists them. */
  getModelCatalogs(): Promise<ModelCatalogs>
  onModelCatalogsChanged(listener: (catalogs: ModelCatalogs) => void): () => void
  addProvider(provider: NewProvider): Promise<ProviderResult>
  updateProvider(id: string, change: ProviderChange): Promise<ProviderResult>
  /** Deletes a provider. The agents on it stay, without one. */
  removeProvider(id: string): void
  /** Makes an agent of a harness and a provider. */
  makeAgent(agent: NewAgent): Promise<AgentResult>
  /** Changes an agent, for the sessions that start from now on. */
  changeAgent(id: string, change: AgentChange): void
  /** Puts the agents in the order of `ids`, which every list of them has. */
  orderAgents(ids: string[]): void
  deleteAgent(id: string): void
  /** The sessions that have started, oldest first. */
  listSessions(): Promise<SessionInfo[]>
  /**
   * Returns a serialized terminal snapshot (plus restored metadata and any
   * buffered hook events) for an existing session, or `null` if unavailable.
   */
  getSessionSnapshot(id: string): Promise<SessionSnapshot | null>
  /** Persists a user-given name for a session that is no saved session's in the background host. */
  setSessionCustomName(id: string, customName: string | null): void
  /**
   * Notes whether the window has the session's program as having finished
   * something the user has not viewed since, for a window that takes the
   * session over after Hoot restarts.
   */
  noteSessionUnread(id: string, unread: boolean): void
  /**
   * Starts a session's process; a saved session's once any other session of
   * it, as one the window closed, has ended.
   */
  startSession(request: StartSessionRequest): Promise<StartSessionResult>
  /** Ends the session's process if it still runs, then forgets the session. */
  closeSession(id: string): Promise<void>
  writeSession(id: string, data: string, binary?: boolean): void
  /**
   * What a session's terminal has room for in the pane that shows it: the
   * session takes the smallest size of those of the windows showing it,
   * this computer's and the others', which `onSessionResized` tells.
   */
  resizeSession(id: string, cols: number, rows: number): void
  /** No pane shows the session any more. */
  leaveSessionView(id: string): void
  /**
   * The size of a session's terminal, as one of the windows showing it said
   * what it has room for, or no longer shows it.
   */
  onSessionResized(listener: (id: string, cols: number, rows: number) => void): () => void
  onSessionData(listener: (id: string, data: string, seq?: number) => void): () => void
  onSessionUpdated(listener: (session: SessionInfo) => void): () => void
  /**
   * Hoot took in sessions of the background terminal host that the window
   * did not list, as when it attached to the host again after the
   * connection to it failed. The window takes in those it does not have.
   */
  onSessionsRestored(listener: (sessions: SessionInfo[]) => void): () => void
  /**
   * Sessions that another window started: of another computer's connected
   * to this one, in this computer's projects, or on another computer this
   * one is connected to. The window takes in those it does not have,
   * without showing them.
   */
  onSessionsAdded(listener: (sessions: SessionInfo[]) => void): () => void
  /**
   * Sessions on another computer that the window showed while the
   * connection to it was down, as they are now that it is back: their
   * terminals missed what the sessions wrote meanwhile.
   */
  onSessionsReconnected(listener: (sessions: SessionInfo[]) => void): () => void
  /** A session is gone: whichever window closed it, or Hoot did. */
  onSessionClosed(listener: (id: string) => void): () => void
  /** A session was given another name, maybe by another window; `null` for its own again. */
  onSessionRenamed(listener: (id: string, customName: string | null) => void): () => void
  /**
   * A running Claude Code session's hook reported an event, which comes in
   * order with the session's output, as `onSessionData` gives it.
   */
  onSessionHookEvent(listener: (id: string, report: HookEventReport) => void): () => void
  /** The application menu chose a session command. */
  onSessionCommand(listener: (command: SessionCommand) => void): () => void
  /** Status of the detached background session host. */
  getSessionHostStatus(): Promise<SessionHostStatus>
  onSessionHostStatusChanged(listener: (status: SessionHostStatus) => void): () => void
  /** Ends every running session and stops the background session host. */
  stopAllSessions(): Promise<void>
  /** Ends every running session and restarts the background session host. */
  restartSessionHost(): Promise<void>
  /**
   * Every saved session, oldest first; one that is not open shows as a closed
   * tab of its folder.
   */
  listSavedSessions(): Promise<SavedSessionInfo[]>
  /**
   * Makes a saved session of an agent in a worktree of a project, or with
   * `null` for the worktree, in the project's own folder.
   */
  createSavedSession(
    projectRoot: string,
    worktreePath: string | null,
    agentId: string,
    options?: NewSessionOptions,
  ): Promise<CreateSavedSessionResult>
  /** Gives a saved session another name; an empty name gives it its default name again. */
  renameSavedSession(id: string, name: string): void
  /** Notes the terminal title the saved session's agent set, which names the session. */
  setSavedSessionTitle(id: string, title: string): void
  /** Deletes a saved session for good, once its agent has ended; settles once it is deleted. */
  deleteSavedSession(id: string): Promise<DeleteChatResult>
  /**
   * The saved sessions changed: one was made, renamed, removed or deleted, or
   * went on in another conversation.
   */
  onSavedSessionsChanged(listener: (sessions: SavedSessionInfo[]) => void): () => void
  /**
   * Archives a saved session, closing its sessions first: it leaves
   * the sidebar but stays in Hoot, on the settings' Archive page. Settles
   * once it is archived, or gone for having never got a message.
   */
  archiveSession(id: string): Promise<ArchiveChatResult>
  /** Brings an archived saved session back, to the sidebar. */
  unarchiveSession(id: string): Promise<UnarchiveChatResult>
  /** Every archived saved session, last archived first. */
  listArchivedSessions(): Promise<ArchivedSessionInfo[]>
  /** The archived saved sessions changed: one was archived, unarchived or deleted. */
  onArchivedSessionsChanged(listener: (sessions: ArchivedSessionInfo[]) => void): () => void
  getWindowState(): Promise<WindowState>
  /** Minimizes the window, as the window's own minimize button does. */
  minimizeWindow(): void
  /** Maximizes the window, or restores the size it had before, as its own button does. */
  toggleMaximizeWindow(): void
  /**
   * Closes the window, as its own close button does; while sessions run, Hoot
   * asks whether to quit first.
   */
  closeWindow(): void
  /** The window was maximized, or restored to the size it had before. */
  onWindowMaximizedChanged(listener: (maximized: boolean) => void): () => void
  /** Saves whether the sidebar is expanded, so that Hoot opens with it as it was left. */
  setSidebarOpen(open: boolean): void
  /** Saves the sidebar's width, so that Hoot opens with it as wide as it was left. */
  setSidebarWidth(width: number): void
  /** Saves which project the sidebar shows, by its root, so that Hoot opens with it as it was left. */
  setSidebarProject(root: string): void
  /** Saves which sessions have tabs, by their tab keys, so that they have them when Hoot opens again. */
  setSessionTabs(keys: string[]): void
  /** The application menu asked to show or hide the sidebar. */
  onToggleSidebarRequested(listener: () => void): () => void
  /** Saves whether the file panel is shown, so that Hoot opens with it as it was left. */
  setFilePanelOpen(open: boolean): void
  /** Saves the width of the file panel's tree, so that Hoot opens with it as wide as it was left. */
  setFileTreeWidth(width: number): void
  /** The application menu asked to show or hide the file panel. */
  onToggleFilePanelRequested(listener: () => void): () => void
  /** Tells which panels the window shows now, which the application menu offers to hide. */
  tellShownPanels(panels: ShownPanels): void
  onFullScreenChanged(listener: (fullScreen: boolean) => void): () => void
  /** The window became the system's active window, or stopped being it. */
  onWindowFocusChanged(listener: (focused: boolean) => void): () => void
  /** The application menu asked to show the settings. */
  onShowSettingsRequested(listener: () => void): () => void
  /** The application menu asked to show the settings' About page. */
  onShowAboutRequested(listener: () => void): () => void
  /** The appearance picked in the settings, which Hoot shows in. */
  getAppearance(): Promise<Appearance>
  /** Picks an appearance, which applies at once and is saved for the next start. */
  setAppearance(appearance: Appearance): void
  onAppearanceChanged(listener: (appearance: Appearance) => void): () => void
  /** The language picked in the settings, and the one Hoot shows in. */
  getLanguage(): Promise<LanguageState>
  /** Picks a language, which applies at once and is saved for the next start. */
  setLanguage(choice: LanguageChoice): void
  onLanguageChanged(listener: (language: LanguageState) => void): () => void
  /** The font families and sizes picked in the settings. */
  getFonts(): Promise<FontSettings>
  /** Updates the font families or sizes, which apply at once and are saved for the next start. */
  setFonts(change: FontSettingsChange): void
  onFontsChanged(listener: (settings: FontSettings) => void): () => void
  /** The prompts and skills Hoot comes with, as the user has them. */
  getBuiltins(): Promise<Builtins>
  /** Puts a text in a prompt's place, from its next use on (see `withPrompt`). */
  setPrompt(id: PromptId, text: string): void
  /** Puts a text in a skill's place, for the sessions that start from now on (see `withSkill`). */
  setSkill(name: string, text: SkillText): void
  /** Installs a skill in the sessions that start from now on, or uninstalls it from them. */
  setSkillInstalled(name: string, installed: boolean): void
  /** The skills the user has for the agents of this computer, wherever they are now. */
  listSkills(): Promise<SkillPlace[]>
  /** Asks the sources of the skills listed last for newer ones, unless it did a moment ago. */
  checkSkills(): Promise<SkillPlace[]>
  /** What a skill tells agents, in Markdown; `null` where it cannot be read. */
  readSkill(skill: SkillRef): Promise<string | null>
  /** Shows the folder of a skill in Finder (File Explorer on Windows). */
  revealSkill(skill: SkillRef): void
  /**
   * Looks for the skills of a source the user typed or pasted, and keeps
   * what it downloaded for `installSkills`, until the next search or
   * `endSkillSearch`.
   */
  findSkills(source: string): Promise<FoundSkills>
  /** Gives up the search for skills, or lets go of what it found. */
  endSkillSearch(): void
  /**
   * Installs skills the last search found in a place, by their names: for
   * the agents that share a folder and, for `claude`, for Claude Code too.
   */
  installSkills(names: string[], place: string, claude: boolean): Promise<SkillsChange>
  /** Puts a skill in one of the two folders too, or takes it out of it where it is in both. */
  setSkillFolder(skill: SkillRef, folder: SkillFolder, on: boolean): Promise<SkillsChange>
  /** Installs the updates of skills. */
  updateSkills(skills: SkillRef[]): Promise<SkillsChange>
  /** Moves skills to the trash, for every agent. */
  removeSkills(skills: SkillRef[]): Promise<SkillsChange>
  /**
   * Quitting, or restarting into an update, needs confirmation because
   * `runningSessions` sessions are running, or agents are being installed or
   * updated, or waiting to be.
   */
  onConfirmQuit(
    listener: (
      runningSessions: number,
      reason: QuitReason,
      agentOperations: AgentOperationSummary[],
    ) => void,
  ): () => void
  respondToQuit(confirmed: boolean): void
  /** Where Hoot is with a newer version of itself, and with looking for one. */
  getUpdateStatus(): Promise<UpdateStatus>
  onUpdateStatusChanged(listener: (status: UpdateStatus) => void): () => void
  /**
   * Looks for a newer version of Hoot, unless one is being downloaded or
   * installed; a look already in progress serves instead. `onUpdateStatusChanged`
   * says how it goes.
   */
  checkForUpdates(): void
  /** Restarts Hoot into the newest version, once it is looked for and, unless it is already, downloaded. */
  installUpdate(): void
  /** Has newer versions download by themselves, or only once the user asks for them. */
  setAutomaticUpdates(on: boolean): void
  /** The update the user asked for could not be downloaded or installed, for this reason. */
  onUpdateFailed(listener: (message: string) => void): () => void
  /** The computer's memory: all of it, and how much is in use. */
  getSystemMemory(): Promise<SystemMemory>
  /**
   * What the info bar under a Claude Code session shows, as the plugin Hoot
   * gives Claude Code last reported it; `null` before it reported anything,
   * and for any other session.
   */
  getInfoBarReport(sessionId: string): Promise<InfoBarReport | null>
  /**
   * The sessions on this computer that can be shown as a chat now (see
   * `ChatViews`), with what each does; `onChatViewEvents` tells of the next.
   */
  listChatViews(): Promise<Record<string, ChatViewState>>
  /** Follows the chat views; what happened to one at once comes in one go. */
  onChatViewEvents(listener: (sessionId: string, events: ChatViewEvent[]) => void): () => void
  /**
   * Shows a session as a chat, from its last `rows` rows on, at most
   * `MAX_CHAT_VIEW_ROWS`, which `onChatViewEvents` tells, and those that follow.
   */
  openChatView(sessionId: string, rows: number): void
  closeChatView(sessionId: string): void
  /** The text in the input box of the session's agent; `null` where it cannot be read. */
  getChatViewDraft(sessionId: string): Promise<string | null>
  /** Puts a text there in place of what it has, and tells whether the agent took it. */
  setChatViewDraft(sessionId: string, text: string): Promise<boolean>
  sendChatViewMessage(
    sessionId: string,
    text: string,
    how?: ChatViewSendHow,
  ): Promise<ChatViewSendResult>
  /** Takes a queued message and puts it into the turn that is running. */
  steerChatViewMessage(sessionId: string, text: string): Promise<ChatViewSteerResult>
  /** Takes back a message that the session's agent has yet to read, by what it says (see `SessionChats.retract`). */
  retractChatViewMessage(sessionId: string, text: string): Promise<ChatViewRetraction>
  /**
   * Saves a picture of this type that is in no file, as one pasted from the
   * clipboard, where the session's agent can look at it, and gives its path;
   * rejects where it cannot.
   */
  addChatViewPicture(sessionId: string, type: string, bytes: Uint8Array): Promise<string>
  /**
   * Stops the turn the session's agent is in, and gives the messages it had
   * yet to read where it gives them back; an empty text for none.
   */
  stopChatView(sessionId: string): Promise<string>
  /**
   * Takes the conversation of the session's agent back to before a message of
   * the user's, once that is stopped; tells whether it did (see
   * `SessionChats.rewind`).
   */
  rewindChatView(sessionId: string, before: string): Promise<boolean>
  /** Answers what the session's agent asks (see `ChatViewAsk`), by its id. */
  answerChatView(sessionId: string, askId: number, answer: ChatViewAnswer): void
  /** Has the plan the session's agent asks about say this, where the user can edit it (see `AskCard`). */
  editChatViewPlan(sessionId: string, askId: number, plan: string): void
  /** The commands the session's agent takes as messages that start with a slash. */
  listChatViewCommands(sessionId: string): Promise<ChatViewCommand[]>
  /** Has the session's agent go on with another model, effort or mode (see `SessionChats.change`). */
  changeChatViewSettings(sessionId: string, change: ChatViewChange): Promise<boolean>
  /** What the session's agent used so far, as far as its tool tells; `null` where it tells nothing. */
  getChatViewUsage(sessionId: string): Promise<ChatViewUsage | null>
  /** Has the session's agent write the conversation down in short, and tells whether that began. */
  compactChatView(sessionId: string): Promise<boolean>
  /** Reads a subagent's own conversation for a session, where its agent records one. */
  readChatViewSubagent(
    sessionId: string,
    request: { toolUseId: string; agentId?: string },
  ): Promise<ChatViewSubagent | null>
  /**
   * What the session's agent thought in the language of the interface, as an
   * agent like it says that, asked beside the session (see `ThoughtTranslator`).
   */
  translateThought(sessionId: string, text: string): Promise<ChatResult<ThoughtTranslation>>
  /** The worktrees of every project in the list, by project root. */
  listWorktrees(): Promise<Record<string, WorktreeInfo[]>>
  onWorktreesChanged(listener: (projectRoot: string, worktrees: WorktreeInfo[]) => void): () => void
  /**
   * Worktrees of a project that were gone were cleaned up, as their worktrees
   * were read; Hoot no longer keeps anything of them. Sent before
   * `onWorktreesChanged` reports the worktrees without them.
   */
  onWorktreesRemoved(listener: (projectRoot: string, worktreePaths: string[]) => void): () => void
  /**
   * What the new worktree dialog offers, or why it offers nothing: the project
   * is not in the list, or not a Git repository. For a new worktree made
   * `from` one of the project's worktrees, by its root, also the branch each
   * of that worktree's members has checked out, or nothing once it is gone.
   */
  getNewWorktreeOptions(projectRoot: string, from?: string): Promise<NewWorktreeOptionsResult>
  /** The submodules in the base branches' commits of the repositories that would take part. */
  getWorktreeSubmodules(
    projectRoot: string,
    participants: Array<{ relativePath: string; base: string }>,
  ): Promise<string[]>
  createWorktree(request: CreateWorktreeRequest): Promise<CreateWorktreeResult>
  /**
   * Creates the worktree of an issue of the project: a new branch named after
   * the issue, from the branch checked out in the main worktree, with the
   * inner repositories the new worktree dialog includes by default.
   */
  createIssueWorktree(projectRoot: string, issueId: number): Promise<CreateIssueWorktreeResult>
  /**
   * Reads a project's worktrees again, which `onWorktreesChanged` then
   * reports, and returns them; `null` when the project is not in the list.
   */
  readWorktrees(projectRoot: string): Promise<WorktreeInfo[] | null>
  /**
   * Removes a worktree whose folder is missing, or that Git no longer lists:
   * its open sessions close, then its registrations go, and what Hoot keeps
   * of it, such as its saved sessions.
   */
  removeWorktree(projectRoot: string, worktreePath: string): Promise<RemoveWorktreeResult>
  /**
   * Merges a worktree into the project folder (see `MergeWorktreeResult`):
   * its own agent is asked to merge it, in the session of it that ran last,
   * or one of `agentId` made in the worktree when it has none (see
   * `WorktreeMerges`). The worktree stays, with its branches and its
   * sessions, and so does the issue it is for. A merge under way shows its
   * session, whose agent is asked again if it stopped with something left to
   * merge.
   */
  mergeWorktree(
    projectRoot: string,
    worktreePath: string,
    agentId: string | null,
  ): Promise<MergeWorktreeResult>
  /**
   * Whether deleting a worktree, and the branches its members have checked
   * out, would lose work: changes not committed, or commits not merged into
   * what the project folder has checked out.
   */
  worktreeLosses(projectRoot: string, worktreePath: string): Promise<WorktreeLossesResult>
  /**
   * Deletes a worktree and the branches its members have checked out, unless
   * that would lose work and `discard` is not set. Its sessions close, its
   * folder goes at once, and its files are deleted in the background; once
   * it is gone, the issue it is of is done when its work was merged, and no
   * longer in progress otherwise.
   */
  deleteWorktree(
    projectRoot: string,
    worktreePath: string,
    discard: boolean,
  ): Promise<DeleteWorktreeResult>
  /**
   * What a worktree of a project on this computer changed, against what a
   * merge would take it into (see `WorktreeChange`), and whether its work is
   * merged, or why that cannot be told, as once the worktree is gone.
   */
  readWorktreeChanges(projectRoot: string, worktreePath: string): Promise<WorktreeChangesResult>
  revealWorktree(projectRoot: string, worktreePath: string): void
  copyWorktreePath(projectRoot: string, worktreePath: string): void
  /**
   * The own folder of every project in the list, by project root, once Hoot
   * has looked at it: whether it is there, and what is checked out in it.
   */
  listProjectFolders(): Promise<Record<string, ProjectFolderInfo>>
  /**
   * A project's own folder changed: it went or came back, or another branch
   * or commit was checked out in it, however that was done.
   */
  onProjectFolderChanged(
    listener: (projectRoot: string, folder: ProjectFolderInfo) => void,
  ): () => void
  /** Shows a project's own folder in Finder (File Explorer on Windows). */
  revealProjectFolder(projectRoot: string): void
  /** Puts the path of a project's own folder on the clipboard. */
  copyProjectFolderPath(projectRoot: string): void
  /**
   * The entries of a folder in a file panel's folder, by its path from that
   * folder (`''` for the folder itself, else ending with `/`); see
   * `src/shared/files.ts`.
   */
  listFolder(folder: PanelFolder, directory: string): Promise<ListFolderResult>
  /** The files of a file panel's folder that Git does not ignore, and those changed last. */
  listFiles(folder: PanelFolder): Promise<FolderListing>
  /**
   * The file that a path typed or pasted leads to from a file panel's folder,
   * as it was copied (see `findFile` in the main process): one in the folder,
   * or any other on this computer, which the window can open from then on
   * (see `isOutsidePath`); `null` when there is no such file.
   */
  findFile(folder: PanelFolder, text: string): Promise<FoundFile | null>
  /** Reads a file of a file panel's folder as text. */
  readFile(folder: PanelFolder, file: string): Promise<ReadFileResult>
  /**
   * Writes a file of a file panel's folder, unless it changed since it was at
   * `expected`; with a byte order mark before `content` when `bom`.
   */
  writeFile(
    folder: PanelFolder,
    file: string,
    content: string,
    expected: FileVersion,
    bom: boolean,
  ): Promise<WriteFileResult>
  /**
   * Puts a file pasted or dropped into the document `document` of a file
   * panel's folder next to it, under `name` or a numbered name no other file
   * there has; a dropped file already in the folder, at `source` (`''` when
   * it is not on disk), stays where it is. Resolves with the file's path.
   */
  addFileNextTo(
    folder: PanelFolder,
    document: string,
    name: string,
    bytes: Uint8Array,
    source: string,
  ): Promise<AddFileResult>
  /**
   * Follows `entries` of a file panel's folder, its open files and expanded
   * folders, in place of what was followed before; nothing for `null`.
   */
  watchFiles(folder: PanelFolder | null, entries: string[]): void
  /** An entry followed with `watchFiles` changed, appeared or went away; `folder` is its root. */
  onFilesChanged(listener: (folder: string, entry: string) => void): () => void
  /** Shows an entry of a file panel's folder in Finder (File Explorer on Windows). */
  revealFile(folder: PanelFolder, entry: string): void
  /** Puts the full path of an entry of a file panel's folder on the clipboard. */
  copyFilePath(folder: PanelFolder, entry: string): void
  /**
   * Creates an entry of a file panel's folder: an empty file, or an empty
   * folder for a folder path; never over anything that has the name.
   */
  createEntry(folder: PanelFolder, entry: string): Promise<CreateEntryResult>
  /** Renames an entry of a file panel's folder, never over another entry. */
  renameEntry(folder: PanelFolder, from: string, to: string): Promise<RenameEntryResult>
  /**
   * Moves entries of a file panel's folder within it, never over another
   * entry, and changes the folder's Markdown documents so that their links and
   * pictures lead where they did. `earlier` is what an earlier move changed in
   * them, for one that takes it back.
   */
  moveEntries(
    folder: PanelFolder,
    moves: readonly EntryMove[],
    earlier: readonly AddressChanges[],
  ): Promise<MoveEntriesResult>
  /** Moves entries of a file panel's folder to the Trash (the Recycle Bin on Windows). */
  trashEntries(folder: PanelFolder, entries: string[]): Promise<TrashEntriesResult>
  /**
   * Opens Markdown files by their full paths, as dropping them on the window
   * does: each comes back through `onFileOpenRequested`. Paths of anything
   * else are ignored.
   */
  openFiles(paths: string[]): void
  /**
   * Opens a file that a session names, by its full path, as a click on its
   * name does. Resolves with the path the window opens it by in a tab beside
   * the session, whose tab is among those of `folder`: its path from the
   * folder, or its full path when it is outside, which the window can open
   * from then on (see `isOutsidePath`). Resolves with `null` when no such
   * file is there.
   */
  openNamedFile(folder: PanelFolder, file: string): Promise<string | null>
  /** Opens one in the app the system opens such files with; resolves with whether that went. */
  openNamedFileInApp(file: string): Promise<boolean>
  /** Shows a file that a session names, by its full path, in Finder (File Explorer on Windows). */
  revealNamedFile(file: string): void
  /** Hoot was asked to open a Markdown file, which the window opens. */
  onFileOpenRequested(listener: (request: FileOpenRequest) => void): () => void
  /**
   * The files Hoot was asked to open before the window could open them, as
   * when it starts to open one; those asked for afterwards come through
   * `onFileOpenRequested`.
   */
  takeFileOpenRequests(): Promise<FileOpenRequest[]>
  /**
   * The full path of the Markdown file that `text`, as a terminal shows it,
   * names for a session: from the folder the session runs in when it is
   * relative, from the home folder when it starts with `~/`; `null` when no
   * such file is there.
   */
  findMarkdownFile(sessionId: string, text: string): Promise<string | null>
  /**
   * The full path of the file that each of `names`, as a session's agent
   * writes them, names for it, likewise; `null` where no file is there.
   */
  findNamedFiles(sessionId: string, names: readonly string[]): Promise<(string | null)[]>
  /**
   * The issues without a project and those of the projects in the list, in
   * the order they were created, then those of the other computers, which
   * their ids tell from this computer's (see `remoteId`), as are their
   * projects.
   */
  listIssues(): Promise<Issue[]>
  createIssue(issue: NewIssue): Promise<IssueResult>
  /** Changes what `changes` gives of an issue, leaving the rest as it is. */
  updateIssue(id: number, changes: IssueChanges): Promise<IssueResult>
  /** Deletes an issue for good. */
  deleteIssue(id: number): Promise<{ ok: boolean; message?: string }>
  /**
   * This computer's scheduled tasks without a project and those of its listed
   * projects, and the other computers', by their ids in the window (see
   * `remoteId`).
   */
  listScheduledTasks(): Promise<ScheduledTask[]>
  /** Creates a scheduled task. */
  createScheduledTask(draft: ScheduledTaskDraft): Promise<ScheduledTaskResult>
  /** Updates fields of a scheduled task. */
  updateScheduledTask(id: number, changes: ScheduledTaskChanges): Promise<ScheduledTaskResult>
  /**
   * Permanently deletes a scheduled task, and archives the sessions its runs
   * left in the project's own folder, but for those still in use.
   */
  deleteScheduledTask(id: number): Promise<DeleteScheduledTaskResult>
  /**
   * Runs a scheduled task now, in a saved session made for it in its project
   * (local or fresh worktree), which the window then starts.
   */
  runScheduledTask(request: RunScheduledTaskRequest): Promise<RunScheduledTaskResult>
  /**
   * The scheduled tasks changed, this computer's or another's: one was made,
   * changed, run or deleted, or another computer's show or no longer do.
   */
  onScheduledTasksChanged(listener: (tasks: ScheduledTask[]) => void): () => void
  /** One of this computer's could not run as its schedule had it, and why. */
  onScheduledRunFailed(listener: (task: string, message: string) => void): () => void
  /** Saves whether this computer stays awake for its scheduled tasks. */
  setKeepAwake(on: boolean): void
  /** Starts the OpenCode its agents name issues on, so that the first one need not wait for it. */
  warmIssueNaming(): void
  /**
   * Has an agent name an issue the user wrote; resolves with the names it
   * gave, or with `null` once it was stopped (see `stopNamingIssue`).
   */
  nameIssue(naming: IssueNaming): Promise<ChatResult<IssueNames | null>>
  /** Stops the agent naming an issue, by the id of the time it was asked. */
  stopNamingIssue(run: string): void
  /**
   * Creates a new worktree for an issue of a project and makes a saved
   * session of an agent in it, sent the issue as its first message.
   */
  sendIssueToAgent(
    projectRoot: string,
    issueId: number,
    agentId: string,
  ): Promise<SendIssueToAgentResult>
  /**
   * Adds a picture or a video to a description, on the computer of the issue
   * or project with the id `placeId` (`null` for this computer): the file at
   * `source` on this computer, or `bytes` for one that is not on disk
   * (`source` is `''`). A file of this computer's, for this computer, is not
   * copied: the description shows it by its path. Anything else is kept
   * there as a copy. Resolves with what the description shows it from.
   */
  addIssueMedia(
    placeId: number | null,
    type: string,
    bytes: Uint8Array | null,
    source: string,
  ): Promise<AddIssueMediaResult>
  /**
   * Removes the pictures and videos this computer keeps that no description
   * of its issues refers to any more, but those named in `kept`, which the
   * window refers to elsewhere (the New task forms). Once a run, as the
   * window has read what it keeps; later calls do nothing.
   */
  tidyIssueMedia(kept: string[]): void
  /**
   * Issues were created or changed, from the window, by hoot in a session,
   * or on another computer; these are them as they are now. Told before the
   * window's own change is answered.
   */
  onIssuesChanged(listener: (issues: Issue[]) => void): () => void
  /** Issues were deleted, from the window or on another computer, or no longer show. */
  onIssuesDeleted(listener: (ids: number[]) => void): () => void
  /** The Tasks page's queue, in the order its issues were added (see `QueuedIssue`). */
  listQueue(): Promise<QueuedIssue[]>
  /**
   * Adds one of this computer's issues to the queue for one of its agents, at
   * its end, also when it was in it already.
   */
  enqueueIssue(issueId: number, agentId: string): Promise<QueueResult>
  /** Takes an issue out of the queue; it stays an issue. */
  dequeueIssue(issueId: number): Promise<void>
  /** Queues an issue for another agent, in its place. */
  setQueuedAgent(issueId: number, agentId: string): Promise<QueueResult>
  /** Takes in what the window kept of the queue before Hoot kept it. */
  takeKeptQueue(kept: QueuedIssue[]): Promise<void>
  /**
   * Saves how many issues the queue starts by itself to have under way at
   * once, 0 for none, so that it stays as the user set it.
   */
  setAutoStartLimit(limit: number): void
  /**
   * The queue changed: from the window, from a computer connected to this
   * one, or as an agent was started on an issue in it, or the issue deleted.
   */
  onQueueChanged(listener: (queued: QueuedIssue[]) => void): () => void
  /** hoot asked for a session for an issue, which the window starts without showing it. */
  onSessionStartRequested(listener: (request: SessionStartRequest) => void): () => void
  /** Says how a session that hoot asked for started. */
  answerSessionStart(requestId: string, answer: SessionStartAnswer): void
  /**
   * Puts text on the clipboard. Through the main process, which can write it
   * while the window does not have the focus.
   */
  writeClipboardText(text: string): void
  /** Puts a picture, a PNG, on the clipboard likewise; rejects where it cannot. */
  writeClipboardPicture(png: Uint8Array): Promise<void>
  /**
   * Saves a file where the user says, in the system's dialog, which starts
   * with `name`; nothing where they cancel. Rejects where it cannot be saved.
   */
  saveFile(name: string, bytes: Uint8Array): Promise<void>
  /** Opens an http or https address in the default browser; other addresses are ignored. */
  openExternalLink(url: string): void
  /** The icon of a site, by its name (see `siteOf`). */
  siteIcon(site: string): Promise<SiteIcon>
  /**
   * The address of the file that a text typed or pasted in a browser tab's
   * address bar names, `null` when it names none (see `typedFileAddress` in
   * the main process).
   */
  typedFileAddress(text: string): Promise<string | null>
  /**
   * The page of a browser tab, whose web contents are `webContentsId`, opens
   * `url`, as a link with a target or with ⌘ held does: in a tab of its own,
   * shown unless `background`.
   */
  onBrowserOpenRequested(
    listener: (webContentsId: number, url: string, background: boolean) => void,
  ): () => void
  /** A key Hoot takes was pressed in the page of a browser tab (see `BrowserKey`). */
  onBrowserKey(listener: (webContentsId: number, key: BrowserKey) => void): () => void
  /** hoot's browser commands ask about the page beside a session (see `BrowserTabRequest`). */
  onBrowserTabRequested(listener: (request: BrowserTabRequest) => void): () => void
  /** Answers a `BrowserTabRequest`. */
  answerBrowserTab(requestId: string, answer: BrowserTabAnswer): void
  /**
   * Settles once the pages of browser tabs can load, as the extensions that
   * are on run, with the buttons these have.
   */
  browserReady(): Promise<ExtensionButton[]>
  /** An extension shows or closes the browser tab whose page's web contents are `webContentsId`. */
  onBrowserTabCommand(
    listener: (webContentsId: number, command: BrowserTabCommand) => void,
  ): () => void
  /** The extensions browser tabs can run: those the user has in Google Chrome, and those that are on. */
  listBrowserExtensions(): Promise<BrowserExtension[]>
  turnBrowserExtension(id: string, on: boolean): Promise<TurnExtensionResult>
  onExtensionButtonsChanged(listener: (buttons: ExtensionButton[]) => void): () => void
  /**
   * The user pressed an extension's button in the toolbar of the browser tab
   * whose page's web contents are `webContentsId`: gives the address of the
   * page to open from it in a `<webview>`, or `null` when none does.
   */
  pressExtensionButton(id: string, webContentsId: number): Promise<string | null>
  /** The page open from an extension's button, whose web contents are `webContentsId`, asks something. */
  onExtensionPopupRequested(
    listener: (webContentsId: number, request: PopupRequest) => void,
  ): () => void
  /** This computer's sharing, the computers that paired with it, and the ones it connects to. */
  getRemoteState(): Promise<RemoteState>
  onRemoteStateChanged(listener: (state: RemoteState) => void): () => void
  /** Lets other computers connect to this one, or no longer. */
  setRemoteSharing(on: boolean): Promise<void>
  /**
   * Sets the relay this computer is reached through from other networks, by
   * its address as the user typed it; `''` for none. Says whether it is one.
   */
  setRelay(address: string): Promise<boolean>
  /** Shows a code to pair a computer with, a new one each time the last runs out. */
  startPairing(): void
  /** Shows no more codes; the last one ends at once, unless its link was copied: then as it runs out. */
  stopPairing(linkCopied: boolean): void
  /** A computer paired with this one, with the code it showed. */
  onComputerPaired(listener: (name: string) => void): () => void
  /** Forgets a computer that paired with this one, which can no longer connect. */
  removePairedComputer(id: string): void
  /**
   * Pairs with the computer at an address, with the code it shows, and adds
   * it; in the place of the computer with the id `replacing`, when it is
   * given, which paired again.
   */
  addComputer(address: string, code: string, replacing?: string): Promise<AddComputerResult>
  /** Pairs with a computer by the link it gives beside the code, and adds it, as `addComputer` does. */
  addComputerByLink(link: string, replacing?: string): Promise<AddComputerResult>
  removeComputer(id: string): void
  /** Tries again now to connect to a computer. */
  reconnectComputer(id: string): void
  /** Opens the Local Network page of macOS's Privacy & Security settings. */
  openLocalNetworkSettings(): void
}
