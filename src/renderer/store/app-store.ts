import { ArchiveIcon } from 'lucide-react'
import { createElement } from 'react'
import { create } from 'zustand'
import {
  type AgentFollow,
  type AgentOperationSummary,
  type AgentsState,
  type InstallRoute,
} from '../../shared/agents'
import type { AppInfo } from '../../shared/app-info'
import { stopsAtRest, type HookEventReport } from '../../shared/hoot-cli'
import type { SessionHostStatus, SessionSnapshot } from '../../shared/pty-protocol'
import { DEFAULT_APPEARANCE, type Appearance } from '../../shared/appearance'
import {
  agentsChecking,
  chatAgent,
  chatName,
  usableChatAgents,
  type ArchivedSessionInfo,
  type SavedSessionInfo,
} from '../../shared/chats'
import type {
  AgentResult,
  ArchiveChatResult,
  CreateProjectResult,
  FileOpenRequest,
  Project,
  ProviderChangeResult,
  ProviderResult,
  SessionCommand,
  SessionStartAnswer,
  ToolsState,
} from '../../shared/ipc'
import {
  isCompleted,
  isIssueOpen,
  issueIdentifier,
  issueTitle,
  statusOnceStarted,
  type Issue,
  type IssueChanges,
  type NewIssue,
} from '../../shared/issues'
import {
  withDefaultAgent,
  withHarnessOrder,
  withYoloMode,
  type LaunchSettings,
} from '../../shared/launch-settings'
import {
  issueAgent,
  withAgentChange,
  type Agent,
  type AgentChange,
  type ModelCatalogs,
  type NewAgent,
  type NewProvider,
  type ProviderChange,
  type ProvidersState,
} from '../../shared/providers'
import {
  isNormalExit,
  sessionName,
  type QuitReason,
  type SessionExit,
  type SessionInfo,
} from '../../shared/session'
import { isLoopbackLink } from '../../shared/browser'
import { CHATS_FOLDER, folderKey, isFolderPath, type PanelFolder } from '../../shared/files'
import { messages } from '../../shared/i18n/messages'
import type { ProjectFolderInfo } from '../../shared/project-folders'
import {
  isRemotePath,
  parseRemoteId,
  parseRemotePath,
  remoteLinkTarget,
  remotePath,
  type RemoteComputer,
} from '../../shared/remote'
import { SIDEBAR_WIDTH, sidebarWidthWithin } from '../../shared/sidebar-width'
import { startBlockerText } from '../../shared/start-blockers'
import { getTool, normalizeHarnessOrder, type CodingToolId, type ToolId } from '../../shared/tools'
import type { UpdateCheck, UpdateState } from '../../shared/updates'
import {
  issueWorktree,
  worktreeIssue,
  worktreeTitle,
  type CreateIssueWorktreeResult,
  type WorktreeInfo,
} from '../../shared/worktrees'
import {
  afterHookEvent,
  afterStarted,
  afterStatusReport,
  afterTitle,
  stampStateSince,
  type Attention,
  type Failure,
} from '../lib/session-state'
import { api } from '../lib/api'
import { computerOfId } from '../lib/issue-projects'
import { focusBeforeOverlays, OPEN_OVERLAY, overlayHasFocus } from '../lib/overlay-focus'
import {
  listedProject,
  projectTabs,
  tabAfterHiding,
  type ProjectTabs,
  type SidebarProject,
} from '../lib/sidebar-project'
import type { SessionShortcut } from '../../shared/session-shortcuts'
import { toast } from '../lib/toast'
import { useRemoteStore } from './remote-store'
import { ProgramStatusRecords, type ProgramState } from '../../shared/program-status'
import {
  createSessionTerminal,
  setTerminalColorScheme,
  setTerminalInputEnabled,
  systemColorScheme,
  type SessionTerminal,
} from '../terminal/session-terminal'
import {
  browserPage,
  canStep,
  changesPage,
  currentEntry,
  emptyHistory,
  filePage,
  forget,
  isProjectPage,
  isSettingsPage,
  newTabPage,
  projectPage,
  samePage,
  sessionPage,
  settingsPage,
  step,
  visit,
  type NewTabPage,
  type Page,
  type PageHistory,
  type ProjectPageKind,
} from './page-history'
import {
  focusEditor,
  focusNextEditor,
  setFileOpener,
  setFileTabsRenamer,
  useFilesStore,
  type FolderFiles,
} from './files-store'
import { browserTabIds, browserTabOf, focusBrowserTab, useBrowserStore } from './browser-store'
import { resetChangesView } from './changes-store'
import {
  activateTab,
  browserTab,
  changesTab,
  dividerToMove,
  equalize,
  fileTab,
  focusedPane,
  focusPane as focusPaneIn,
  isNewTab,
  layoutTabs,
  movedDivider,
  neighborPane,
  newLayout,
  newTabTab,
  nodeAt,
  openTab,
  paneBoxes,
  paneOf,
  placeTab,
  placeTabBeside,
  projectPageTab,
  removeTab,
  renameTabs,
  resizeSplit,
  sessionTab,
  shownTab,
  splitPane,
  tabProject,
  tabShownAfter,
  tabTarget,
  toggleZoom,
  withOpenTabs,
  type Direction,
  type NodePath,
  type PaneLayout,
  type PaneTab,
  type Side,
  type Size,
} from './pane-layout'
import { showScheduledTask } from './scheduled-view-store'
import {
  CHAT_TABS,
  lastShownFirst,
  relativeSession,
  sidebarOrder,
  tabKey,
  tabStrip,
} from './session-order'
import { leaveTaskForm, showBesideTasks } from './tasks-view-store'
import { startWorkQueue } from './work-queue-store'
import { asMade, worktreeRows, type WorktreeRow } from './worktree-rows'

/** The pages of the settings, in the order the settings list them. */
export type SettingsSection =
  | 'appearance'
  | 'computers'
  | 'browser'
  | 'agents'
  | 'providers'
  | 'skills'
  | 'prompts'
  | 'archive'
  | 'about'

/** A session as the window shows it. */
export interface UiSession {
  id: string
  projectRoot: string
  /**
   * The root of the worktree it runs in, or `null` for the project's main
   * worktree, its own folder.
   */
  worktreePath: string | null
  /**
   * The saved session whose agent it runs, in the worktree or the project's
   * own folder; `null` for every other session.
   */
  savedSessionId: string | null
  toolId: ToolId
  /**
   * The agent a session that is no saved session's starts with, by its id,
   * as one sent an issue does; `null` for every other session.
   */
  agentId: string | null
  /**
   * The provider its agent runs on, whose mark its icon carries (see
   * `SessionInfo.providerId`); `null` for a Terminal session, and for an
   * agent on its own configuration.
   */
  providerId: string | null
  /**
   * The issue the session was opened from, which Claude Code is sent when it
   * starts; `null` for any other session.
   */
  issueId: number | null
  /**
   * `starting` covers the time until the process runs. A starting session
   * already counts as running.
   */
  status: 'starting' | 'running' | 'exited'
  exit: SessionExit | null
  /** The terminal title the session's program set last; empty until it sets one. */
  title: string
  /**
   * For a Terminal session, the program in the foreground of its terminal,
   * which names it (see `SessionInfo.program`); `null` until it is known, and
   * for any other session.
   */
  program: string | null
  /**
   * For Claude Code, when the output arrived that last set a working title
   * after one that is not; see `afterHookEvent`.
   */
  workingSince: number | null
  /**
   * For Claude Code, the dialog its hooks last said waits for the user, until
   * it works again; see `sessionState`.
   */
  attention: Attention
  /** For Claude Code, the latest turns its hooks told of; see `afterHookEvent`. */
  turns: readonly string[]
  /**
   * For Claude Code, the turn its hooks said stopped on an API error, until a
   * later one starts; see `sessionState`.
   */
  failure: Failure | null
  /** What the program in its terminal reports of its status; see `sessionState`. */
  programStatus: ProgramState | null
  /**
   * Whether its program stopped working while the session was not being
   * viewed, and the session has not been viewed since; see `sessionState`.
   */
  unread: boolean
  /**
   * Milliseconds since the Unix epoch, since when its light shows where its
   * agent is (see `statePhase`): since it last started or stopped working,
   * waiting for the user or failing, or ended; `null` where the window
   * cannot tell, as for one it took over from a background terminal host
   * that kept no such time, until its light changes.
   */
  stateSince: number | null
  /**
   * Whether its agent was sent a first message as it started and has not
   * gone on to it yet, which the window tells from the news of its start;
   * see `sessionState`.
   */
  firstMessagePending: boolean
  /**
   * Whether it runs on another computer that is not connected now: its light
   * is grey and its terminal takes no input until the computer is back.
   */
  offline: boolean
  /** The name the user gave the session, if any. */
  customName: string | null
  /**
   * Milliseconds since the Unix epoch, when the session was made: its tab
   * comes after those of the sessions made before it, unless the tabs were
   * dragged, as does the row of a session Hoot does not keep. A session that
   * continues a saved session after an unexpected end has the time of the one
   * it replaces, whose tab's place it keeps.
   */
  createdAt: number
}

/** Whether a session's process started, or why it did not. */
export type LaunchResult = { ok: true } | { ok: false; message: string }

/** What the New Worktree dialog was opened for. */
export interface NewWorktreeRequest {
  projectRoot: string
  /**
   * The worktree of the project the new one is made from, by its root, with
   * the name its row shows; `null` for one made from the project.
   */
  from: { path: string; name: string } | null
}

/**
 * The removal of a missing worktree some of whose sessions are open, while
 * Hoot asks whether to close them.
 */
export interface WorktreeRemoval {
  projectRoot: string
  path: string
}

/**
 * How the user asked for a worktree to be deleted: with Delete, with Discard
 * on the Tasks page, or once its work is merged, with Done, which makes its
 * issue done first.
 */
export type DeletionVerb = 'delete' | 'discard' | 'done'

/** A worktree whose deletion would lose work, which the user is asked about. */
export interface WorktreeDeletion {
  projectRoot: string
  path: string
  verb: DeletionVerb
}

export interface AppState {
  initialized: boolean
  projects: Project[]
  /** Each project's worktrees as Git lists them, by project root, once they have been read. */
  worktrees: Record<string, WorktreeInfo[]>
  /** Whether the projects' worktrees have been listed since the window opened. */
  worktreesListed: boolean
  /** The last known state of every worktree listed since Hoot started, by root. */
  knownWorktrees: Record<string, WorktreeInfo>
  /**
   * Each project's own folder, by project root, once Hoot has looked at it:
   * whether it is there, and what is checked out in it, which the project's
   * row shows.
   */
  projectFolders: Record<string, ProjectFolderInfo>
  /** What the open New Worktree dialog was opened for. */
  newWorktree: NewWorktreeRequest | null
  worktreeRemoval: WorktreeRemoval | null
  worktreeDeletion: WorktreeDeletion | null
  /**
   * The worktrees being deleted, by root, from when the user asks for it, or
   * Hoot tells of it, as when it was asked for on another computer, until
   * they are gone, or stay after all; each with its sessions as they were
   * when that began (see `listedSessions`). They show as being deleted, and
   * nothing else is done with them meanwhile.
   */
  deletingWorktrees: Readonly<Record<string, Pick<AppState, 'sessions' | 'savedSessions'>>>
  tools: ToolsState
  /** The agents of the Agents page and their operations; `null` until they are known. */
  agents: AgentsState | null
  /** The default agent and the YOLO mode switch; `null` until they are known. */
  launchSettings: LaunchSettings | null
  /** The user's providers and the agents made of them; `null` until they are known. */
  providers: ProvidersState | null
  /** The models of the providers Hoot knows, as models.dev lists them; none until they are known. */
  modelCatalogs: ModelCatalogs
  /** Every session, in the order they were started. */
  sessions: UiSession[]
  /**
   * Every saved session, oldest first; one that is not open shows as a closed
   * tab of its folder.
   */
  savedSessions: SavedSessionInfo[]
  /**
   * How each row of tabs, by its key (see `tabStrip`), is split into panes,
   * and which tab each pane shows (see `pane-layout.ts`). A row's tabs are
   * those of its sessions that were shown, its open files', its web pages',
   * its new tabs', those of its project's own pages opened there, and in the
   * row of a worktree, that of what the worktree changed; a tab that closes
   * leaves it, so that it comes last when it opens again. A row without tabs
   * has none.
   */
  layouts: Readonly<Record<string, PaneLayout>>
  /**
   * What the dialog that opens a file was opened for: the folder the file is
   * looked for in, and from a new tab, the pane that shows the tab, where the
   * file opens; `null` while it is closed.
   */
  openingFile: { folder: PanelFolder; paneId?: string } | null
  /** Whether a line between panes is being dragged. */
  paneResizing: boolean
  /** Whether the dialog that creates a project is open. */
  creatingProject: boolean
  /** The project the dialog that edits one is open for, by its root. */
  editingProject: string | null
  /**
   * The issues whose send button is creating a worktree for them, until
   * their session opens or creating it fails.
   */
  sendingIssues: readonly number[]
  /**
   * Whether the window has opened on a page, which waits for the projects and
   * for the sessions still open from before.
   */
  opened: boolean
  /** What the window shows; `null` for the empty page, while there is no project. */
  currentPage: Page | null
  /**
   * The session of the issue the Tasks page shows beside its list, which the
   * user views there as on its own page, or in its own tab in another pane;
   * `null` for none.
   */
  taskSessionId: string | null
  /** The pages shown one after another, for going back and forward. */
  history: PageHistory
  /** The issues without a project, and those of the projects in the list. */
  issues: Issue[]
  /** Whether the issues have been read since the window opened. */
  issuesListed: boolean
  /** The session the rename dialog is open for. */
  renamingSessionId: string | null
  /** The saved session the rename dialog is open for. */
  renamingSavedSessionId: string | null
  /** The saved sessions the user archived, last archived first. */
  archivedSessions: ArchivedSessionInfo[]
  /** An archived session the user asked to delete for good, by its id, while Hoot asks for confirmation. */
  sessionDeletion: string | null
  /**
   * While Hoot asks whether to quit, or to restart into an update: how many
   * sessions are running, which agents are being installed or updated or wait
   * to be, and which of the two it asks.
   */
  quitConfirmation: {
    runningSessions: number
    reason: QuitReason
    agentOperations: AgentOperationSummary[]
  } | null
  /**
   * Where Hoot is with a newer version of itself, which the update button at
   * the foot of the sidebar offers.
   */
  update: UpdateState
  /** How Hoot's latest look for a newer version went; `null` until it has been read. */
  updateCheck: UpdateCheck | null
  /** What the About page tells of Hoot and of what it runs on; `null` until it has been read. */
  appInfo: AppInfo | null
  /** Status of the detached background session host; `null` until it has been read. */
  sessionHost: SessionHostStatus | null
  /** Whether the sidebar is expanded, also while the settings are shown in its place. */
  sidebarOpen: boolean
  /**
   * The sidebar's width in CSS pixels, as it was last resized; a window too
   * narrow for it to leave the main area its narrowest width shows it narrower.
   */
  sidebarWidth: number
  /**
   * The root of the project the sidebar shows, another computer's as
   * `remotePath` makes it; `null`, or one no longer listed, for the first one
   * (see `useSidebarProject`).
   */
  sidebarProject: string | null
  /** The roots of the projects whose tabs are hidden, made the same way (see `projectTabs`). */
  hiddenProjects: ReadonlySet<string>
  /**
   * Whether the sidebar's edge is being dragged, and the sidebar's width
   * follows the pointer at once, without sliding.
   */
  sidebarResizing: boolean
  /**
   * Whether the sidebar's edge is held, from the pointer pressing it to the
   * pointer being let go of, which outlasts the resizing above: the pointer
   * shows the resize cursor, and no text is selected, while the sidebar
   * slides out and back in as well.
   */
  sidebarEdgeDragging: boolean
  /** Whether the window is in full screen. */
  fullScreen: boolean
  /** Whether the window is the system's active window. */
  windowFocused: boolean
  /** The appearance picked in the settings. */
  appearance: Appearance
  /**
   * The page of the settings chosen since they were entered; `null` until one
   * is, while they show the first page of their list, and again once they are
   * left. Showing another is not recorded in the history.
   */
  settingsSection: SettingsSection | null

  /**
   * Reads the window's state and the appearance picked, and follows their
   * changes. Called before the first render, so that the sidebar opens as it
   * was left, without sliding.
   */
  initializeWindow(): Promise<void>
  initialize(): Promise<void>
  /**
   * Opens the dialog that creates a project; settles once it has closed, with
   * a project created or without.
   */
  addProject(): Promise<void>
  /**
   * Closes the dialog that creates a project; the project it created, or
   * found in the list already, shows then.
   */
  closeCreateProject(result?: Extract<CreateProjectResult, { project: Project }>): void
  /** Opens the dialog that gives a project of this computer's another name and icon. */
  startEditingProject(root: string): void
  /** Closes that dialog, with what the project is to go by from now on, or `null` to leave it as it is. */
  finishEditingProject(edited: Pick<Project, 'name' | 'icon'> | null): void
  removeProject(root: string): Promise<void>
  /**
   * Moves a project of this computer's to the place in the list of another,
   * by their roots, those between making room, and saves the order.
   */
  moveProject(root: string, place: string): void
  /**
   * Tells Hoot that the Agents page opened: it detects the first time since
   * Hoot started, and once the last detection started 20 hours ago or more.
   */
  enterAgentsPage(): void
  /**
   * Reads the login shell environment again, looks for every agent's
   * installation and version, and reads every agent's latest version.
   */
  detectAgents(): void
  installAgent(id: CodingToolId, route?: InstallRoute): void
  updateAgent(id: CodingToolId): void
  /** Updates every agent that can be updated, one after another. */
  updateAllAgents(): void
  cancelAgentOperation(id: CodingToolId): void
  setAgentFollow(id: CodingToolId, follow: AgentFollow): void
  restoreAgent(id: CodingToolId): void
  uninstallAgent(id: CodingToolId, path: string): void
  retryAgentOperation(id: CodingToolId): void
  /** Makes an agent the default agent, by its id, or none. */
  setDefaultAgent(id: string | null): void
  /** Turns YOLO mode on or off for the sessions that start from now on. */
  setYoloMode(on: boolean): void
  /** Sets the order of the harnesses, for the Agents page and the new session menus. */
  setHarnessOrder(order: CodingToolId[]): void
  addProvider(provider: NewProvider): Promise<ProviderResult>
  updateProvider(id: string, change: ProviderChange): Promise<ProviderResult>
  removeProvider(id: string): Promise<ProviderChangeResult>
  /** Makes an agent of a harness and a provider. */
  makeAgent(agent: NewAgent): Promise<AgentResult>
  /** Changes an agent for the sessions that start from now on. */
  changeAgent(id: string, change: AgentChange): void
  deleteAgent(id: string): void
  /**
   * Opens a saved session's page: when its agent does not run, starts it in
   * the worktree, or in the project's own folder, with the session's agent,
   * continuing its conversation — or, for a worktree or project folder that
   * is gone, says so instead and starts nothing. With `show: false`, the
   * page does not show, and the agent starts once a terminal view shows the
   * session, as the one the Tasks page has with its issue does.
   */
  openSavedSession(id: string, options?: { show?: boolean }): void
  /**
   * Continues a saved session whose agent ended unexpectedly, as its Resume
   * button does, with its page shown unless `show` is false (see `openSavedSession`).
   */
  resumeSavedSession(id: string, options?: { show?: boolean }): void
  /**
   * Makes a saved session in a worktree, or with `null` for the worktree, in
   * the project's own folder, and opens it: of an agent, by its id, or
   * without one, of the default agent while it can be used, else the first
   * agent that can. Without an agent that can be used, opens the Agents page
   * and says that one must be set up. Until the first detection of the agents
   * finishes, nothing happens.
   */
  newWorktreeSession(
    projectRoot: string,
    worktreePath: string | null,
    agentId?: string,
  ): Promise<void>
  /**
   * Starts a Terminal session in a worktree, or with `null` for the worktree,
   * in the project's own folder, and shows it: the user's default shell, with
   * a tab there as an agent's session has. Hoot does not keep it, so it is
   * gone once closed; one that cannot start says why and goes.
   */
  newTerminalSession(projectRoot: string, worktreePath: string | null): void
  /**
   * Opens a saved session the main process just made, as for the New Worktree
   * dialog, showing its page, or with `show: false`, starting its agent alone.
   */
  openCreatedSession(session: SavedSessionInfo, options?: { show?: boolean }): void
  /**
   * Closes a saved session's open session, as its × does. The saved session
   * stays, to continue later.
   */
  closeSavedSession(id: string): void
  startRenamingSavedSession(id: string): void
  /** Ends renaming a saved session; `null` keeps its name as it was. */
  finishRenamingSavedSession(id: string, name: string | null): void
  /**
   * Archives a saved session, as the button on its row does: at once
   * it leaves the sidebar for the Archive page and its sessions the window,
   * as closing them does, with a toast that can undo it; a running agent
   * ends meanwhile. One that never got a message goes as its agent ends, as
   * on closing it, without a toast. Says why when it cannot be archived.
   */
  archiveSession(id: string): Promise<void>
  /**
   * Brings an archived session back to the sidebar, as the toast's Undo and
   * the Archive page do; one being archived, once it is. Settles with
   * whether it did, or says why not.
   */
  unarchiveSession(id: string): Promise<boolean>
  /** Asks for confirmation before an archived session is deleted for good, by its id. */
  requestDeleteArchivedSession(id: string): void
  /**
   * Deletes the archived session asked about, once confirmed: it leaves the
   * Archive page for good. Says why when it cannot be deleted.
   */
  answerDeleteSession(confirmed: boolean): Promise<void>
  /**
   * Starts a session for an issue as hoot asked, without showing it: saves
   * the changes to the issue made so far, then starts Claude Code, as the
   * Agents page has it, in the issue's worktree in the project it belongs to,
   * after creating one when it has none, sent the issue, or `prompt` as its
   * first message when one is given; settles once it has started, or could
   * not.
   */
  startSessionForAgent(issueId: number, prompt: string | null): Promise<SessionStartAnswer>
  /**
   * Creates a new worktree for an issue in its project and opens a new saved
   * session of the chosen agent in it, sent the issue as its first message:
   * shown, or with `show: false` started where it is not seen. Moves an
   * issue to do to In Progress once sent, and takes it out of the Tasks
   * page's queue. Settles with whether the session was made.
   */
  sendIssueToAgent(
    issueId: number,
    agentId: string,
    options?: {
      /** Whether its page shows, or what tells once the session is made. */
      show?: boolean | (() => boolean)
      /**
       * Whether Hoot sends it by itself, as the queue does (see
       * `startAutoStart`), rather than the user: an agent that cannot be used
       * then never takes the user to the Agents page.
       */
      auto?: boolean
    },
  ): Promise<boolean>
  /** Starts a session's process; settles with whether it started, and why not. */
  launchSession(id: string, cols: number, rows: number): Promise<LaunchResult>
  /** Shows a session and puts the keyboard focus in its terminal. */
  selectSession(id: string): void
  /**
   * Shows a tab of a row: its session's page or its file's, in its pane,
   * which is focused; the keyboard focus goes into it unless `focus` is false.
   */
  selectTab(strip: string, tab: PaneTab, focus?: boolean): void
  /** Focuses a pane of a row: the tab it shows becomes the current page. */
  focusPane(strip: string, paneId: string): void
  /**
   * Puts a tab at `index` among the tabs of pane `paneId`, as dropping it in a
   * row of tabs does, or last without one, and shows it there; `index`
   * counts the pane's tabs without it.
   */
  moveTab(strip: string, tab: PaneTab, paneId: string, index?: number): void
  /** Puts a tab in a new pane split off `side` of pane `paneId`, as dropping it at that edge does, and shows it. */
  splitWithTab(strip: string, tab: PaneTab, paneId: string, side: Side): void
  /**
   * Closes a tab: its session goes on without it, and has one again once it
   * is shown; its file closes once its edits are saved; its web page, its
   * worktree's changes or its project's own page with it. A new tab closes
   * where it can (see `newTabCloses`).
   */
  closeTab(strip: string, tab: PaneTab): void
  /**
   * Opens a file of a folder in a tab of its own, beside the focused pane of
   * the folder's row of tabs (see `placeTabBeside`), or shows it in the pane
   * it is open in; its editor takes the keyboard focus with `focus`. With
   * `paneId`, as from the new tab that pane shows, it opens there instead,
   * from another pane too (see `openTab`). For `CHATS_FOLDER`, that row is
   * the one of no folder.
   */
  openFile(folder: PanelFolder, path: string, options: { focus: boolean; paneId?: string }): void
  /**
   * Opens the dialog that opens a file of a folder: in the pane `paneId`,
   * whose new tab it takes the place of, or without one, where a file opens
   * from the folder's tree (see `openFile`).
   */
  startOpeningFile(folder: PanelFolder, paneId?: string): void
  /** Closes that dialog, opening the file at `path` there, or `null` for none. */
  finishOpeningFile(path: string | null): void
  /**
   * Opens a web page in a browser tab of a folder, beside the focused pane of
   * the folder's row of tabs (see `placeTabBeside`), and shows it; the
   * keyboard focus goes into the page unless `focus` is false. For a `url` of
   * `null` the tab is blank, and its address bar takes the focus. While the
   * settings show, they stay, and the tab waits in the row. Gives the browser
   * tab's id.
   */
  openBrowser(folder: PanelFolder, url: string | null, options: { focus: boolean }): string
  /**
   * Shows a web page of a folder, as a link to it clicked in a session there
   * opens it: the folder's browser tab at that address, when there is one, or
   * else a new one beside the focused pane (see `openBrowser`).
   */
  openPage(folder: PanelFolder, url: string): void
  /**
   * Opens a web page beside a session for hoot, without showing it: in a tab
   * of the pane right of the session's, else left of it, else in its own; or
   * finds the browser tab of the session's folder at that address. Either is
   * the page hoot's browser commands work with then (see `lastUsedBrowserTab`).
   * Gives the tab's id, whether it opened it, and the pane it went in;
   * `null` when the window has no such session.
   */
  openBesideSession(
    sessionId: string,
    url: string,
  ): { id: string; opened: boolean; paneId: string | null } | null
  /**
   * Gives the tabs of a folder's files that were renamed, by its key, their
   * new paths, where they are, in the row's layout and in the pages shown and
   * visited: `renames` maps the old paths to the new.
   */
  renameFileTabs(key: string, renames: ReadonlyMap<string, string>): void
  /**
   * Opens a new tab in the row of a folder and shows it, last in pane
   * `paneId`, as its `+` does, or in the focused one: its page offers what
   * can open in the folder, which takes the tab's place (see `openTab`).
   */
  openNewTab(folder: PanelFolder, paneId?: string): void
  /**
   * Splits the focused pane of the row shown: a new pane, on `side` of it,
   * shows a new tab.
   */
  splitFocusedPane(side: 'right' | 'bottom'): void
  /**
   * Runs `start`, which starts a session in the row of pane `paneId`: the
   * session opens in that pane.
   */
  startInPane(strip: string, paneId: string, start: () => Promise<void>): Promise<void>
  /** Shares the room of the split at `path` of a row's panes by `sizes`. */
  resizePanes(strip: string, path: NodePath, sizes: readonly number[]): void
  /** Shares the room of the split at `path` of a row's panes evenly; every split's without `path`. */
  equalizePanes(strip: string, path?: NodePath): void
  setPaneResizing(resizing: boolean): void
  /** Notes the session of the issue the Tasks page shows; `null` once it shows none. */
  setTaskSession(id: string | null): void
  runShortcut(shortcut: SessionShortcut): void
  runMenuCommand(command: SessionCommand): void
  /** Shows the page shown before the current one, if any. */
  goBack(): void
  /** Shows the page shown after the current one, if any. */
  goForward(): void
  /**
   * Shows the settings in place of the sidebar and the main area, at a page
   * of theirs; without one, at the first of their list, or where they are
   * once they show.
   */
  showSettings(section?: SettingsSection): void
  /** Shows another page of the settings, without recording it in the history. */
  selectSettingsSection(section: SettingsSection): void
  /**
   * Leaves the settings as going back does. Without a page before them, shows
   * the empty page instead, and takes the settings out of the history.
   */
  leaveSettings(): void
  /** Picks an appearance, which applies at once and is saved for the next start. */
  setAppearance(appearance: Appearance): void
  /**
   * Shows the tasks of the project the sidebar shows (see `showProjectPage`),
   * with the one shown there last beside their list.
   */
  showTasks(): void
  /** Shows the tasks of that project with the form a new one is written in beside their list. */
  showNewTask(): void
  /** Shows the list of the scheduled tasks of that project (see `showProjectPage`). */
  showScheduled(): void
  /**
   * Shows one of a project's own pages, by the project's root, in the row of
   * tabs the main area shows, or where that is not one of the project's, in
   * the one it goes back to for the project (see `pageOfProject`): in the tab
   * the page has there, or in one that opens last in the focused pane.
   */
  showProjectPage(root: string, kind: ProjectPageKind): void
  /**
   * Shows what a worktree changed, as its Review does, in its row of tabs:
   * in the tab they have there, or in one that opens last in the focused
   * pane.
   */
  showChanges(projectRoot: string, worktreePath: string): void
  /**
   * Creates an issue from what is given, as the Tasks page queues one;
   * settles with it, or with `null` when none was created, which a toast
   * says, or when its project left the list meanwhile.
   */
  addIssue(issue: NewIssue): Promise<Issue | null>
  /**
   * Changes an issue at once and saves the change in the background, one
   * save at a time for each issue, so that the latest change is saved last.
   */
  updateIssue(issueId: number, changes: IssueChanges): void
  /** Settles once the changes made to an issue so far are saved, or failed to be. */
  whenIssueSaved(issueId: number): Promise<void>
  /**
   * Expands or collapses the sidebar, and saves its state; not while the
   * settings are shown in its place.
   */
  setSidebarOpen(open: boolean): void
  /** Sets the sidebar's width, brought within its limits, and saves it. */
  setSidebarWidth(width: number): void
  setSidebarResizing(resizing: boolean): void
  /** Notes that the sidebar's edge is held from now until it is let go of. */
  setSidebarEdgeDragging(dragging: boolean): void
  /**
   * Shows a project in the sidebar, by its root, and saves it, and in the
   * main area: of the tabs open in the project, the one shown last where it
   * can, which takes the keyboard focus, or without any, a new tab (see
   * `pageOfProject`). A project whose tab is hidden has it back, as whenever
   * one shows.
   */
  showSidebarProject(root: string): void
  /**
   * Shows a new tab in the row of a project's own folder, by the project's
   * root: the one open there already, or else another.
   */
  showNewTab(root: string): void
  /**
   * Hides the tab of a project, by its root, and saves it; the project's
   * sessions go on. In place of the project shown, another one shows (see
   * `tabAfterHiding`); the only tab stays.
   */
  hideProject(root: string): void
  /** Hides every project's tab but that of the project `root`, which then shows. */
  hideOtherProjects(root: string): void
  /** Closes a session, as its × does (see `closeSession`). */
  requestCloseSession(id: string): void
  /**
   * Closes a session: it leaves the window at once, its page giving way to
   * another, and its process, if it runs, ends meanwhile; settles once it
   * has.
   */
  closeSession(id: string): Promise<void>
  /** Ends every running session and stops the detached background session host. */
  stopAllSessions(): Promise<void>
  /** Ends every running session and restarts the detached background session host. */
  restartSessionHost(): Promise<void>
  startRenaming(id: string): void
  /** Ends renaming; `null` keeps the name as it was. */
  finishRenaming(id: string, name: string | null): void
  answerQuit(confirmed: boolean): void
  /** Downloads the newer version, unless it is downloaded already, then restarts Hoot into it. */
  installUpdate(): void
  /** Looks for a newer version, unless one is being downloaded or installed. */
  checkForUpdates(): void
  /**
   * Opens the New Worktree dialog for a project, for a new worktree made
   * `from` one of its worktrees if given.
   */
  openNewWorktreeDialog(projectRoot: string, from?: NewWorktreeRequest['from']): void
  closeNewWorktreeDialog(): void
  /**
   * Merges a worktree into what the project's own folder has checked out, as
   * its Merge does: its own agent is asked to merge it, that of the session
   * in it the user opened last, or with none, the agent `agentId`, in a new
   * session in it (see `WorktreeMerges`). The worktree stays, with its
   * branches and its sessions, and so does the issue it is for, until the
   * user is done with it. The agent's session shows, started when it does
   * not run, unless `show` is false: the page stays as it is then. Only a
   * project folder or worktree that is gone stops it, which Hoot says.
   */
  mergeWorktree(
    projectRoot: string,
    worktreePath: string,
    agentId: string | null,
    options?: { show?: boolean },
  ): Promise<void>
  /**
   * Deletes a worktree and the branches it has checked out, as Delete does,
   * Discard on the Tasks page, or Done, which makes the issue it is for done
   * first (`verb`). When that would lose work, changes not committed or not
   * merged into what the project folder has checked out, it asks before
   * either (see `worktreeDeletion`). Until the worktree is gone, it shows as
   * being deleted (see `deletingWorktrees`), and once nothing stops that,
   * what is open in it leaves the window at once; when it cannot be deleted,
   * Hoot says why.
   */
  deleteWorktree(projectRoot: string, worktreePath: string, verb?: DeletionVerb): Promise<void>
  /**
   * Removes a worktree whose folder is missing, or that Git no longer lists:
   * its registrations and what Hoot keeps of it, such as its saved
   * sessions. While some of its sessions are open, asks first whether to
   * close them. Nothing is removed when reading the project's worktrees
   * again shows it no longer missing, nor while it is being removed.
   */
  removeMissingWorktree(projectRoot: string, path: string): Promise<void>
  /**
   * Removes the worktree asked about, once confirmed: its open sessions
   * close, leaving the window at once as closing them does, and it goes once
   * their processes have ended, showing as being deleted until then. Says
   * why when it cannot be removed.
   */
  answerRemoveWorktree(confirmed: boolean): Promise<void>
  /** Deletes the worktree asked about (see `worktreeDeletion`), and its work with it, once confirmed. */
  answerDeleteWorktree(confirmed: boolean): Promise<void>
}

declare global {
  interface Window {
    /** Exposed only when the app runs with test hooks. */
    hootTestHooks?: {
      /** The terminal of the current session. */
      readonly terminal: SessionTerminal['terminal'] | undefined
      terminalOf(sessionId: string): SessionTerminal['terminal'] | undefined
    }
  }
}

/** The terminal of every session, which exists for as long as the session. */
const terminals = new Map<string, SessionTerminal>()

/**
 * Sessions whose terminal is reading what the background terminal host kept
 * of their screen: the answers it gives to the terminal queries in it were
 * given already, so they are not sent to the session.
 */
const hydratingTerminals = new Set<string>()

/** What arrived for a session while it was being restored (see `heldEvents`). */
type HeldEvent =
  | { kind: 'data'; data: string; seq?: number }
  | { kind: 'hook-event'; report: HookEventReport }
  | { kind: 'updated'; info: SessionInfo }

/**
 * The sessions of the background terminal host the window is taking in,
 * which have no terminal yet, or whose terminal has not been given what the
 * host kept of them.
 */
const restoringSessions = new Set<string>()

/**
 * The restoring sessions whose snapshot the window has: the hook events that
 * arrive for one later did not come with it.
 */
const snapshotsRead = new Set<string>()

/** The restoring sessions that were closed while the window read their snapshots. */
const closedWhileRestoring = new Set<string>()

/**
 * What arrived for each restoring session, in the order it arrived, for its
 * terminal once that has been given the session's snapshot: its output after
 * the snapshot, by its sequence number, so that none is missing or twice.
 */
const heldEvents = new Map<string, HeldEvent[]>()

function hold(id: string, event: HeldEvent): void {
  const held = heldEvents.get(id)
  if (held) held.push(event)
  else heldEvents.set(id, [event])
}

/**
 * Reads what the host of each session kept of it, for sessions being
 * restored, whose events are held meanwhile.
 */
async function readSnapshots(
  infos: readonly SessionInfo[],
): Promise<Map<string, SessionSnapshot | null>> {
  return new Map(
    await Promise.all(
      infos.map(async (info) => {
        const snapshot = await api.getSessionSnapshot(info.id).catch(() => null)
        snapshotsRead.add(info.id)
        return [info.id, snapshot] as const
      }),
    ),
  )
}

/** A restoring session's events are no longer held: it is restored, or went. */
function forgetRestoring(id: string): void {
  heldEvents.delete(id)
  snapshotsRead.delete(id)
  restoringSessions.delete(id)
  closedWhileRestoring.delete(id)
}

/**
 * For the terminal of every session, when each piece written to it that it
 * has not read yet arrived, oldest first: what a piece does, such as setting
 * the title, counts from then, however long the terminal takes to read it.
 */
const arrivals = new Map<string, number[]>()

/** Writes to a session's terminal what arrived for it now, and calls `onRead` once it is read. */
function writeArrived(id: string, data: string, onRead?: () => void): void {
  const terminal = terminals.get(id)?.terminal
  const pending = arrivals.get(id)
  if (!terminal || !pending) return
  pending.push(Date.now())
  terminal.write(data, () => {
    pending.shift()
    onRead?.()
  })
}

export function getSessionTerminal(id: string | null): SessionTerminal | undefined {
  return id === null ? undefined : terminals.get(id)
}

/** A terminal's size, in character cells. */
interface TerminalSize {
  cols: number
  rows: number
}

/**
 * The size of each session's terminal as the session's computer gave it
 * last: the smallest that the windows showing the session have room for,
 * this computer's and the others'. A pane showing it gives it no more.
 */
const givenSizes = new Map<string, TerminalSize>()

/** What the terminal of each session a pane shows has room for there, as told last. */
const toldRooms = new Map<string, TerminalSize>()

function resizeTerminal(terminal: SessionTerminal['terminal'], size: TerminalSize): void {
  if (terminal.cols !== size.cols || terminal.rows !== size.rows) {
    terminal.resize(size.cols, size.rows)
  }
}

/**
 * Fits the terminal of a session that a pane shows to the pane, short of
 * the size the session's computer gave it, and tells the computer what it
 * has room for once that changed, or `again`, as after the session started
 * or its computer came back: the computer answers with the size the session
 * takes (see `onSessionResized`).
 */
export function fitShownTerminal(id: string, again = false): void {
  const sessionTerminal = terminals.get(id)
  if (!sessionTerminal?.terminal.element?.isConnected) return
  const { terminal, fit } = sessionTerminal
  const room = fit.proposeDimensions()
  if (room === undefined || !(room.cols > 0 && room.rows > 0)) return
  const given = givenSizes.get(id) ?? room
  resizeTerminal(terminal, {
    cols: Math.min(room.cols, given.cols),
    rows: Math.min(room.rows, given.rows),
  })
  const told = toldRooms.get(id)
  if (!again && told?.cols === room.cols && told.rows === room.rows) return
  toldRooms.set(id, { cols: room.cols, rows: room.rows })
  api.resizeSession(id, room.cols, room.rows)
}

/** No pane shows the session's terminal any more. */
export function leaveShownTerminal(id: string): void {
  toldRooms.delete(id)
  api.leaveSessionView(id)
}

/** Disposes of a session's terminal, once the window no longer shows the session. */
function disposeTerminal(id: string): void {
  terminals.get(id)?.terminal.dispose()
  terminals.delete(id)
  arrivals.delete(id)
  givenSizes.delete(id)
  toldRooms.delete(id)
}

/**
 * The session the main area shows, or `null` when it shows a file, a web
 * page, a worktree's changes, a project's own page, a new tab or the empty
 * page, or when the window shows the settings.
 */
export function currentSessionId(state: Pick<AppState, 'currentPage'>): string | null {
  return state.currentPage?.kind === 'session' ? state.currentPage.sessionId : null
}

/** The row of tabs and the tab of a page: any but the settings. */
export function pageTab(
  state: Pick<AppState, 'sessions'>,
  page: Page | null,
): { strip: string; tab: PaneTab } | null {
  if (page === null || page.kind === 'settings') return null
  if (isProjectPage(page)) {
    return {
      strip: tabStrip(page.folder),
      tab: projectPageTab(page.kind, page.folder.projectRoot),
    }
  }
  if (page.kind === 'file') {
    return { strip: tabStrip(page.folder), tab: fileTab(folderKey(page.folder), page.path) }
  }
  if (page.kind === 'browser') return { strip: page.strip, tab: browserTab(page.id) }
  if (page.kind === 'changes') return { strip: tabStrip(page), tab: changesTab(page.projectRoot) }
  if (page.kind === 'new-tab') {
    return { strip: tabStrip(page.folder), tab: newTabTab(page.id, page.folder.projectRoot) }
  }
  const session = state.sessions.find((candidate) => candidate.id === page.sessionId)
  return session === undefined
    ? null
    : { strip: tabStrip(session), tab: sessionTab(tabKey(session)) }
}

/** The session open in a row of tabs whose tab is `key`. */
function sessionOfTab(
  sessions: readonly UiSession[],
  strip: string,
  key: string,
): UiSession | undefined {
  return sessions.find((session) => tabStrip(session) === strip && tabKey(session) === key)
}

/** The folder of a row of tabs, by the row's key, of the project with the root `projectRoot`. */
export function rowFolder(strip: string, projectRoot: string): PanelFolder {
  return { projectRoot, worktreePath: strip === projectRoot ? null : strip }
}

/**
 * The page of a tab of a row; `null` for a session's tab without an open
 * session, and for a file's of a folder that has no files open.
 */
export function tabPage(
  state: Pick<AppState, 'sessions'>,
  strip: string,
  tab: PaneTab,
): Page | null {
  const target = tabTarget(tab)
  if (target.kind === 'file') {
    const folder = useFilesStore.getState().folders[target.folder]?.folder
    return folder === undefined ? null : filePage(folder, target.path)
  }
  if (target.kind === 'browser') return browserPage(strip, target.id)
  if (target.kind === 'changes') return changesPage(target.projectRoot, strip)
  if (target.kind === 'page') return projectPage(rowFolder(strip, target.projectRoot), target.page)
  if (target.kind === 'new-tab') return newTabPage(rowFolder(strip, target.projectRoot), target.id)
  const session = sessionOfTab(state.sessions, strip, target.key)
  return session === undefined ? null : sessionPage(session.id)
}

/** The tabs of the files open in a row, whose key is its folder's, in the order they opened. */
export function fileTabs(folders: Readonly<Record<string, FolderFiles>>, strip: string): PaneTab[] {
  return (folders[strip]?.tabs ?? []).map((tab) => fileTab(strip, tab.path))
}

/**
 * The tabs of what is open in a row: its sessions, each of which has its tab
 * only once it is shown (see `withOpenTabs`), its files and its web pages;
 * but for those that only the row's layout has (see `tabProject`).
 */
function openTabsOf(sessions: readonly UiSession[], strip: string): PaneTab[] {
  return [
    ...sessions
      .filter((session) => tabStrip(session) === strip)
      .map((session) => sessionTab(tabKey(session))),
    ...fileTabs(useFilesStore.getState().folders, strip),
    ...browserTabIds(useBrowserStore.getState().tabs, strip).map(browserTab),
  ]
}

/**
 * Whether what opens while a tab shows goes in the tab's pane, not beside it:
 * with any but a session's.
 */
function openedBeside(tab: PaneTab): boolean {
  return tabTarget(tab).kind !== 'session'
}

/** The browser tab of a folder at the address `url`, if there is one. */
function openAt(folder: PanelFolder, url: string) {
  return useBrowserStore
    .getState()
    .tabs.find(
      (tab) => folderKey(tab.folder) === folderKey(folder) && (tab.url === url || tab.src === url),
    )
}

/** The folder a session runs in. */
function sessionFolder(session: UiSession): PanelFolder {
  return { projectRoot: session.projectRoot, worktreePath: session.worktreePath }
}

/**
 * The folder a page is of: its session's, its file's, its web page's or its
 * changes', or for a project's own page and a new tab's, that of the row it
 * is in; `null` for a page of none.
 */
export function pageFolder(
  state: Pick<AppState, 'sessions'>,
  page: Page | null,
): PanelFolder | null {
  switch (page?.kind) {
    case 'session': {
      const session = state.sessions.find((candidate) => candidate.id === page.sessionId)
      return session === undefined ? null : sessionFolder(session)
    }
    case 'file':
      return tabStrip(page.folder) === CHAT_TABS ? null : page.folder
    case 'browser':
      return browserTabOf(page.id)?.folder ?? null
    case 'changes':
      return { projectRoot: page.projectRoot, worktreePath: page.worktreePath }
    case 'new-tab':
    case 'tasks':
    case 'scheduled':
      return page.folder
    default:
      return null
  }
}

/** The id of the one pane of a row's layout that the window made up, with no layout kept for it. */
const FIRST_PANE = 'pane-0'

/**
 * The layout of a row as it shows: the one kept for it, holding just the
 * tabs open there (see `withOpenTabs`), or one pane holding them without
 * one; `null` once the row has no tab.
 */
export function shownLayout(
  layout: PaneLayout | undefined,
  open: readonly PaneTab[],
): PaneLayout | null {
  return withOpenTabs(layout ?? newLayout(FIRST_PANE), open)
}

/** A layout's room, which the window's panes take: the main area's, as it was last laid out. */
let workspaceRoom: Size = { width: 0, height: 0 }

/** Notes the room the panes of the row shown take, which moving a divider with the keyboard needs. */
export function setWorkspaceRoom(room: Size): void {
  workspaceRoom = room
}

/** How small a pane can get: room for a few tabs and a few lines of a terminal. */
export const PANE_MIN_SIZE: Size = { width: 240, height: 120 }

/** How far ⌘⌃ and an arrow key move a divider, in CSS pixels. */
const DIVIDER_STEP = 10

let paneCount = 0

/** A new pane's id, which no other pane has. */
function newPaneId(): string {
  paneCount += 1
  return `pane-${paneCount}`
}

/**
 * The layout of a row of `state` with `tab`, whether or not the row holds it
 * already, opened beside its focused pane (see `placeTabBeside`); in a pane
 * of its own when the row holds no other tab.
 */
function withTabBeside(
  state: Pick<AppState, 'layouts' | 'sessions'>,
  strip: string,
  tab: PaneTab,
): PaneLayout {
  const others = openTabsOf(state.sessions, strip).filter((candidate) => candidate !== tab)
  const layout = shownLayout(state.layouts[strip], others)
  if (layout === null) {
    const paneId = newPaneId()
    return placeTab(newLayout(paneId), tab, paneId)
  }
  return placeTabBeside(layout, tab, newPaneId(), openedBeside)
}

/**
 * A row's layout as it shows (see `shownLayout`), with the sessions of
 * `state` and the files open.
 */
export function layoutIn(
  state: Pick<AppState, 'layouts' | 'sessions'>,
  strip: string,
): PaneLayout | null {
  return shownLayout(state.layouts[strip], openTabsOf(state.sessions, strip))
}

/** The layouts with a row's replaced by `layout`; without a layout for the row when `null`. */
function withLayout(
  layouts: AppState['layouts'],
  strip: string,
  layout: PaneLayout | null,
): AppState['layouts'] {
  if (layouts[strip] === layout) return layouts
  const changed = { ...layouts }
  if (layout === null) delete changed[strip]
  else changed[strip] = layout
  return changed
}

/**
 * The layouts with the tabs that `keys` names of the sessions `sessions`, in
 * its order, each last in the focused pane of its row, without being shown
 * for it.
 */
function withSessionTabs(
  layouts: AppState['layouts'],
  sessions: readonly UiSession[],
  keys: readonly string[],
): AppState['layouts'] {
  let changed = layouts
  for (const key of keys) {
    const session = sessions.find((candidate) => tabKey(candidate) === key)
    if (session === undefined) continue
    const strip = tabStrip(session)
    const row = changed[strip] ?? newLayout(newPaneId())
    if (paneOf(row, sessionTab(key)) !== null) continue
    changed = withLayout(
      changed,
      strip,
      placeTab(row, sessionTab(key), focusedPane(row), undefined, false),
    )
  }
  return changed
}

/**
 * The rows of tabs of a project, by their keys: that of its own folder and
 * those of its worktrees, in the sidebar's order.
 */
function projectStrips(
  state: Pick<AppState, 'worktrees' | 'knownWorktrees' | 'sessions'>,
  root: string,
): string[] {
  return [root, ...projectWorktreeRows(state, root).map((row) => row.path)]
}

/**
 * Whether a new tab closes: not that of a project's own folder while no other
 * tab is open in the project, as another one would show in its place (see
 * `pageOfProject`).
 */
export function newTabCloses(
  state: Pick<AppState, 'layouts' | 'sessions' | 'worktrees' | 'knownWorktrees'>,
  { folder: { projectRoot, worktreePath }, id }: NewTabPage,
): boolean {
  if (worktreePath !== null) return true
  const own = newTabTab(id, projectRoot)
  return projectStrips(state, projectRoot).some((strip) => {
    const layout = layoutIn(state, strip)
    return layout !== null && layoutTabs(layout).some((tab) => tab !== own)
  })
}

/**
 * The layouts with the tab of `page`, if it has one, shown in its pane,
 * which is focused. A tab just placed in its row's layout shows there, also
 * before what it stands for is open: a file's tab goes in before its file
 * opens (see `openFile`). A session without a tab and the pages that only
 * their tabs keep (see `tabProject`) have theirs as they are shown, in the
 * focused pane of their row (see `openTab`).
 */
function withPageShown(
  state: Pick<AppState, 'layouts' | 'sessions'>,
  page: Page | null,
): AppState['layouts'] {
  const shown = pageTab(state, page)
  if (shown === null) return state.layouts
  const raw = state.layouts[shown.strip]
  if (raw !== undefined && paneOf(raw, shown.tab) !== null) {
    return withLayout(state.layouts, shown.strip, activateTab(raw, shown.tab))
  }
  const layout = layoutIn(state, shown.strip)
  if (page?.kind === 'session' || tabProject(shown.tab) !== null) {
    const row = layout ?? newLayout(newPaneId())
    return withLayout(state.layouts, shown.strip, openTab(row, shown.tab, focusedPane(row)))
  }
  return withLayout(
    state.layouts,
    shown.strip,
    layout === null ? null : activateTab(layout, shown.tab),
  )
}

/**
 * The window showing the page of a history's current entry in its tab (see
 * `withPageShown`). The history forgets the new tabs whose places other tabs
 * took, so that going back leads to none of them.
 */
function showing(
  state: Pick<AppState, 'layouts' | 'sessions'>,
  history: PageHistory,
): Pick<AppState, 'currentPage' | 'history' | 'layouts'> {
  const currentPage = currentEntry(history)
  const layouts = withPageShown(state, currentPage)
  const isReplaced = (page: Page) => {
    const own = page.kind === 'new-tab' ? pageTab(state, page) : null
    if (own === null) return false
    const layout = layouts[own.strip]
    return layout === undefined || paneOf(layout, own.tab) === null
  }
  return { currentPage, history: forget(history, isReplaced), layouts }
}

/**
 * A file's tab that moved to another pane: the editor its file shows in
 * there takes the keyboard focus once it is on screen, in place of the one
 * it had, which goes. A session's terminal takes it by itself.
 */
function focusMovedEditor(tab: PaneTab): void {
  const target = tabTarget(tab)
  if (target.kind === 'file') focusNextEditor(target.folder, target.path)
}

/** The tab each pane shown in a layout shows, by pane. */
function shownTabs(layout: PaneLayout): Array<[string, PaneTab]> {
  return [...paneBoxes(layout).keys()].flatMap((paneId) => {
    const active = layout.panes[paneId]?.active
    return active === null || active === undefined ? [] : [[paneId, active] as [string, PaneTab]]
  })
}

/** The sessions that the panes of the row shown show in their own tabs. */
function sessionsInPanes(
  state: Pick<AppState, 'currentPage' | 'sessions' | 'layouts'>,
): UiSession[] {
  const shown = pageTab(state, state.currentPage)
  const layout = shown === null ? undefined : state.layouts[shown.strip]
  if (shown === null || layout === undefined) return []
  return shownTabs(layout).flatMap(([, tab]) => {
    const target = tabTarget(tab)
    if (target.kind !== 'session') return []
    return sessionOfTab(state.sessions, shown.strip, target.key) ?? []
  })
}

/** Whether a pane of the row shown shows a session in its own tab. */
export function isInPane(
  state: Pick<AppState, 'currentPage' | 'sessions' | 'layouts'>,
  sessionId: string | null,
): boolean {
  return sessionsInPanes(state).some((session) => session.id === sessionId)
}

/**
 * The sessions the user is viewing, while the window is the system's active
 * window: the one the main area shows, and those the other panes of its row
 * show beside it, the one of the issue the Tasks page shows among them.
 */
export function viewedSessionIds(
  state: Pick<AppState, 'currentPage' | 'windowFocused' | 'sessions' | 'layouts' | 'taskSessionId'>,
): ReadonlySet<string> {
  const viewed = new Set<string>()
  if (!state.windowFocused) return viewed
  const current = currentSessionId(state)
  if (current !== null) viewed.add(current)
  if (state.taskSessionId !== null) viewed.add(state.taskSessionId)
  for (const session of sessionsInPanes(state)) viewed.add(session.id)
  return viewed
}

/** Whether a page shows a session among `sessionIds`. */
function pageIn(page: Page, sessionIds: ReadonlySet<string>): boolean {
  return page.kind === 'session' && sessionIds.has(page.sessionId)
}

/** Whether a page is the page of one of the files `paths` of the folder `folder`, by its key. */
function filePageIn(page: Page, folder: string, paths: ReadonlySet<string>): boolean {
  return page.kind === 'file' && folderKey(page.folder) === folder && paths.has(page.path)
}

/**
 * The issues with one replaced by its new state; unchanged without it, as
 * when its project left the list while it was being changed.
 */
function withIssue(issues: readonly Issue[], issue: Issue): Issue[] {
  return issues.map((entry) => (entry.id === issue.id ? issue : entry))
}

/**
 * Whether the window shows an issue of a project, or of none, that the main
 * process gave it: those without a project, those of a project of this
 * computer's list, and those of another computer's projects, which that
 * computer gives only of the projects it lists.
 */
function showsIssuesOf(projects: readonly Project[], projectId: number | null): boolean {
  return (
    projectId === null ||
    parseRemoteId(projectId) !== null ||
    projects.some((project) => project.id === projectId)
  )
}

/** The other computer an issue or a project is on, by its id; see `computerOfId`. */
function remoteComputerOf(id: number): RemoteComputer | null | undefined {
  return computerOfId(useRemoteStore.getState().remote?.computers ?? [], id)
}

/**
 * The folder of a project by its id, as the window knows it (see
 * `remotePath`): one of this computer's list, or one another computer lists;
 * `null` for none.
 */
function projectRootOf(projects: readonly Project[], projectId: number | null): string | null {
  if (projectId === null) return null
  const remote = parseRemoteId(projectId)
  if (remote === null) return projects.find((project) => project.id === projectId)?.root ?? null
  const computer = remoteComputerOf(projectId)
  const project = computer?.projects.find((candidate) => candidate.id === remote.id)
  return computer && project ? remotePath(computer.id, project.root) : null
}

/**
 * The name a worktree of a project goes by (see `worktreeTitle`), its root
 * as the window knows it: for one of an issue, the issue's title as the
 * window shows it, while the issue is the project's.
 */
export function worktreeTitleOf(
  state: Pick<AppState, 'issues' | 'projects'>,
  projectRoot: string,
  worktree: Pick<WorktreeInfo, 'name' | 'displayName' | 'issueId' | 'branch'>,
): string {
  return worktreeTitle(worktree, (issueId) => {
    const issue = state.issues.find((candidate) => candidate.id === issueId)
    return issue !== undefined && projectRootOf(state.projects, issue.projectId) === projectRoot
      ? issue.title
      : null
  })
}

/** An issue as it is once changes not saved yet are saved, as far as Hoot can tell now. */
function withChanges(issue: Issue, changes: IssueChanges | undefined): Issue {
  if (!changes) return issue
  const status = changes.status ?? issue.status
  let { completedAt } = issue
  if (status !== issue.status) completedAt = isCompleted(status) ? Date.now() : null
  return {
    ...issue,
    projectId: changes.projectId === undefined ? issue.projectId : changes.projectId,
    title: changes.title === undefined ? issue.title : issueTitle(changes.title),
    description: changes.description ?? issue.description,
    priority: changes.priority ?? issue.priority,
    status,
    completedAt,
  }
}

/**
 * Hands what the editors of issues have not passed on yet, such as a
 * description typed a moment ago, to the store.
 */
const issueEditorFlushes = new Set<() => void>()

/** Registers an editor's flush, until the returned function unregisters it. */
export function onFlushIssueEdits(flush: () => void): () => void {
  issueEditorFlushes.add(flush)
  return () => issueEditorFlushes.delete(flush)
}

/** The message of something thrown, such as a failed call to the main process. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** True while a session is starting or running. */
export function isSessionRunning(session: UiSession): boolean {
  return session.status !== 'exited'
}

/**
 * The open sessions of a worktree: those with rows in the sidebar, starting,
 * running, or ended while their pages stay.
 */
export function openSessionsOf(
  state: Pick<AppState, 'sessions'>,
  projectRoot: string,
  worktreePath: string,
): UiSession[] {
  return state.sessions.filter(
    (session) => session.projectRoot === projectRoot && session.worktreePath === worktreePath,
  )
}

/** Whether a worktree is being deleted (see `AppState.deletingWorktrees`). */
export function isBeingDeleted(
  state: Pick<AppState, 'deletingWorktrees'>,
  path: string | null,
): boolean {
  return path !== null && state.deletingWorktrees[path] !== undefined
}

/** What an open session's name is found from. */
type NamesState = Pick<
  AppState,
  'projects' | 'issues' | 'worktrees' | 'knownWorktrees' | 'sessions' | 'savedSessions'
>

/**
 * The name of its own that an open session's worktree has, such as the title
 * of its issue (see `worktreeTitle`), where the session goes by it, as the
 * one made first of those open there does; `null` for a session that goes by
 * its own name.
 */
export function worktreeNameOf(state: NamesState, session: UiSession): string | null {
  const { projectRoot, worktreePath } = session
  if (worktreePath === null) return null
  const worktree = projectWorktreeRows(state, projectRoot).find((row) => row.path === worktreePath)
  if (worktree === undefined) return null
  const title = worktreeTitleOf(state, projectRoot, worktree)
  // Without a name of its own, a worktree goes by its branch.
  if (title === worktree.displayName) return null
  const [first] = asMade(openSessionsOf(state, projectRoot, worktreePath), state.savedSessions)
  return first?.id === session.id ? title : null
}

/**
 * The name an open session shows in the sidebar and on its tab: its
 * worktree's, where it goes by it (see `worktreeNameOf`), or else its own,
 * which is its saved session's, when it has one.
 */
export function shownSessionName(state: NamesState, session: UiSession): string {
  const worktreeName = worktreeNameOf(state, session)
  if (worktreeName !== null) return worktreeName
  const saved = state.savedSessions.find((candidate) => candidate.id === session.savedSessionId)
  return saved === undefined ? sessionName(session) : chatName(saved)
}

/**
 * The computer a folder of another computer's is on; `undefined` for one of
 * this computer's, or of a computer no longer added.
 */
function computerOfFolder(folder: string): RemoteComputer | undefined {
  const remote = parseRemotePath(folder)
  if (remote === null) return undefined
  return useRemoteStore
    .getState()
    .remote?.computers.find((candidate) => candidate.id === remote.computerId)
}

/**
 * Whether a session in a folder runs on another computer that is not
 * connected now (see `UiSession.offline`).
 */
function isOffline(projectRoot: string): boolean {
  return (
    parseRemotePath(projectRoot) !== null &&
    computerOfFolder(projectRoot)?.connection !== 'connected'
  )
}

/**
 * Since when the light of a session that the background terminal host has
 * shows where its agent is (see `UiSession.stateSince`), as far as the
 * host's terminal kept it: since what its program reports last changed what
 * it says of its work, unless the session ended; since the session was made
 * while it runs and its program reports nothing, as before its first report.
 */
function keptStateSince(
  info: SessionInfo,
  programStatus: ProgramState | null,
  snapshot: SessionSnapshot | null | undefined,
): number | null {
  if (info.status === 'exited') return null
  if (programStatus === null) return snapshot?.createdAt ?? Date.now()
  return snapshot?.programStatus?.since ?? null
}

function fromInfo(
  info: SessionInfo,
  record?: SavedSessionInfo,
  snapshot?: SessionSnapshot | null,
): UiSession {
  const { sentFirstMessage, ...session } = info
  // As the background terminal host's terminal kept them, where it does.
  const programStatus = snapshot?.programStatus
    ? ProgramStatusRecords.from(snapshot.programStatus.records).status
    : null
  return {
    ...session,
    agentId: null,
    title: snapshot?.title || record?.title || '',
    workingSince: null,
    attention: null,
    turns: [],
    failure: null,
    programStatus,
    unread: snapshot?.unread ?? false,
    stateSince: keptStateSince(info, programStatus, snapshot),
    firstMessagePending: false,
    ...afterStarted({ programStatus }, sentFirstMessage),
    offline: isOffline(info.projectRoot),
    customName: record?.customName ?? snapshot?.customName ?? null,
    createdAt: snapshot?.createdAt ?? Date.now(),
  }
}

/**
 * The worktree of an issue: among the worktrees of the project it belongs to
 * now, as Hoot last read them, the first on one of its branches whose folder
 * exists, in the sidebar's order; `null` without one, as for an issue
 * without a project.
 */
export function issueWorktreeOf(
  state: Pick<AppState, 'projects' | 'worktrees'>,
  issue: Pick<Issue, 'id' | 'projectId'>,
): WorktreeInfo | null {
  const project = state.projects.find((candidate) => candidate.id === issue.projectId)
  return project ? issueWorktree(state.worktrees[project.root] ?? [], issue.id) : null
}

/** A session that could not be started for an issue, and why. */
function fail(message: string): SessionStartAnswer {
  return { ok: false, message }
}

/** The agent work on an issue starts with (see `issueAgent`); `null` while there is none. */
export function issueAgentOf(
  state: Pick<AppState, 'tools' | 'providers' | 'launchSettings'>,
): Agent | null {
  return issueAgent(
    usableChatAgents(state.tools, state.providers),
    state.launchSettings?.defaultAgent ?? null,
  )
}

/** Says why the worktree of an issue could not be created, with Git's own words in its font. */
function failToCreateIssueWorktree(
  issueId: number,
  { reason, message }: Extract<CreateIssueWorktreeResult, { ok: false }>,
): void {
  toast.error(messages().worktrees.couldNotCreateFor(issueIdentifier(issueId)), {
    description:
      reason === 'failed'
        ? createElement(
            'pre',
            {
              className: 'max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap',
              'data-path': '',
              'data-testid': 'issue-worktree-error',
            },
            message,
          )
        : createElement('span', { 'data-testid': 'issue-worktree-error' }, message),
    duration: 15_000,
  })
}

/** Says that Git created a worktree but reported a problem, with what Git said. */
export function warnAboutWorktree(warning: string): void {
  toast.warning(messages().worktrees.createdWithProblem, {
    description: createElement(
      'pre',
      {
        className: 'max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap',
        'data-path': '',
        'data-testid': 'worktree-warning',
      },
      warning,
    ),
    duration: 15_000,
  })
}

/** Says that a worktree, by its name, could not be deleted as asked, and why. */
function failToDeleteWorktree(name: string, verb: DeletionVerb, message: string): void {
  const { couldNot } = messages().worktrees
  toast.error(verb === 'discard' ? couldNot.discard(name) : couldNot.delete(name), {
    description: message,
  })
}

/** The worktree rows of a project: its worktrees, and those its open sessions are in. */
export function projectWorktreeRows(
  state: Pick<AppState, 'worktrees' | 'knownWorktrees' | 'sessions'>,
  projectRoot: string,
): WorktreeRow[] {
  return worktreeRows(
    state.worktrees[projectRoot],
    sessionWorktrees(state.sessions, projectRoot),
    state.knownWorktrees,
  )
}

/**
 * Whether a folder is missing, as Hoot found when it looked last: a project's
 * own, or a worktree's, which counts as missing also while it has no row.
 */
export function isFolderMissing(
  state: Pick<AppState, 'projectFolders' | 'worktrees' | 'knownWorktrees' | 'sessions'>,
  { projectRoot, worktreePath }: PanelFolder,
): boolean {
  if (worktreePath === null) return state.projectFolders[projectRoot]?.missing === true
  const rows = projectWorktreeRows(state, projectRoot)
  return rows.find((row) => row.path === worktreePath)?.missing ?? true
}

/**
 * The branch of a place of a project, a worktree by its path, or with `path`
 * `null` the project's own folder: the one checked out there, or while HEAD
 * is on none, the abbreviated commit; `null` until it is known, and for a
 * folder that has none.
 */
export function placeBranch(
  state: Pick<AppState, 'projectFolders' | 'worktrees' | 'knownWorktrees' | 'sessions'>,
  projectRoot: string,
  path: string | null,
): string | null {
  const name =
    path === null
      ? state.projectFolders[projectRoot]?.displayName
      : projectWorktreeRows(state, projectRoot).find((row) => row.path === path)?.displayName
  return name === undefined || name === '' ? null : name
}

/**
 * Whether a project has sessions in its own folder, which its row shows:
 * saved ones, whether or not their agents run, or any other session started
 * there.
 */
export function hasLocalSessions(
  state: Pick<AppState, 'savedSessions' | 'sessions'>,
  projectRoot: string,
): boolean {
  return (
    state.savedSessions.some(
      (saved) => saved.projectRoot === projectRoot && saved.worktreePath === null,
    ) ||
    state.sessions.some(
      (session) => session.projectRoot === projectRoot && session.worktreePath === null,
    )
  )
}

/**
 * The saved sessions of a worktree, or with `path` `null` of a project's own
 * folder, that are not open, the one opened last first.
 */
export function closedSessionsOf(
  state: Pick<AppState, 'sessions' | 'savedSessions'>,
  projectRoot: string,
  path: string | null,
): SavedSessionInfo[] {
  return state.savedSessions
    .filter(
      (saved) =>
        saved.projectRoot === projectRoot &&
        saved.worktreePath === path &&
        !state.sessions.some((session) => session.savedSessionId === saved.id),
    )
    .toSorted((a, b) => b.lastOpenedAt - a.lastOpenedAt)
}

/**
 * The saved sessions of a project, in its own folder and in its worktrees,
 * that are not open and can be, the one opened last first: not those of a
 * worktree that is missing or being deleted. Until the project's worktrees
 * have been listed, all of them count as there.
 */
function closedProjectSessions(
  state: Pick<AppState, 'sessions' | 'savedSessions' | 'worktrees' | 'deletingWorktrees'>,
  projectRoot: string,
): SavedSessionInfo[] {
  const worktrees = state.worktrees[projectRoot]
  const isThere = (path: string) =>
    !isBeingDeleted(state, path) &&
    (worktrees === undefined || worktrees.some((entry) => entry.path === path && !entry.missing))
  const open = new Set(state.sessions.map((session) => session.savedSessionId))
  return state.savedSessions
    .filter(
      ({ id, projectRoot: root, worktreePath }) =>
        root === projectRoot && !open.has(id) && (worktreePath === null || isThere(worktreePath)),
    )
    .toSorted((a, b) => b.lastOpenedAt - a.lastOpenedAt)
}

/**
 * The closed sessions of a project that the sidebar lists as rows of their
 * own, the one opened last first: all of them (see `closedProjectSessions`)
 * but, for each worktree without an open session, the one opened last, whose
 * row is the worktree's.
 */
export function closedSessionRows(
  state: Pick<AppState, 'sessions' | 'savedSessions' | 'worktrees' | 'deletingWorktrees'>,
  projectRoot: string,
): SavedSessionInfo[] {
  const shown = new Set(state.sessions.map((session) => session.worktreePath))
  return closedProjectSessions(state, projectRoot).filter(({ worktreePath }) => {
    if (worktreePath === null || shown.has(worktreePath)) return true
    shown.add(worktreePath)
    return false
  })
}

/**
 * The worktrees a project's open sessions are in, without duplicates. Saved
 * sessions alone give no row: those of a worktree that is gone go with it
 * as it is cleaned up, so their row would only show as missing for a moment.
 */
export function sessionWorktrees(sessions: readonly UiSession[], projectRoot: string): string[] {
  return [
    ...new Set(
      sessions
        .filter((session) => session.projectRoot === projectRoot && session.worktreePath !== null)
        .map((session) => session.worktreePath!),
    ),
  ]
}

/**
 * The keys of the tabs of this computer's sessions, those of each row in the
 * order of the tabs (see `layoutTabs`).
 */
function ownSessionTabs(layouts: AppState['layouts']): string[] {
  return Object.entries(layouts).flatMap(([strip, layout]) =>
    isRemotePath(strip)
      ? []
      : layoutTabs(layout).flatMap((tab) => {
          const target = tabTarget(tab)
          return target.kind === 'session' ? [target.key] : []
        }),
  )
}

/** Every session in switch order, which is the order of their rows in the sidebar. */
export function orderedSessions(
  state: Pick<AppState, 'projects' | 'worktrees' | 'knownWorktrees' | 'sessions' | 'savedSessions'>,
): UiSession[] {
  return sidebarOrder(state.projects, asMade(state.sessions, state.savedSessions), (root) =>
    projectWorktreeRows(state, root).map((row) => row.path),
  )
}

/**
 * The tabs of this computer's sessions (see `ownSessionTabs`), as Hoot keeps
 * them for when it starts again and those that still run have theirs back;
 * `null` before it kept any, when every one had its tab.
 */
let keptSessionTabs: readonly string[] | null = null

/**
 * Whether a session runs on this computer, in its background terminal host:
 * one in another computer's project runs there.
 */
function isOwnSession(session: Pick<UiSession, 'projectRoot'>): boolean {
  return !isRemotePath(session.projectRoot)
}

/**
 * The sessions of this computer's background terminal host: not those of the
 * other computers' projects, which run there.
 */
function ownSessionIds(sessions: readonly UiSession[]): string[] {
  return sessions.filter(isOwnSession).map((session) => session.id)
}

/** The projects with a tab, and those whose tabs are hidden (see `projectTabs`). */
function tabsOfProjects(
  state: Pick<AppState, 'projects' | 'sidebarProject' | 'hiddenProjects'>,
): ProjectTabs {
  const computers = useRemoteStore.getState().remote?.computers ?? []
  return projectTabs(state.projects, computers, state.sidebarProject, state.hiddenProjects)
}

/** The project the sidebar shows (see `projectTabs`). */
function shownProject(state: Parameters<typeof tabsOfProjects>[0]): SidebarProject | null {
  return tabsOfProjects(state).shown
}

/** Whether a project is listed, by its root: one of `projects`, or another computer's. */
function isListed(projects: readonly Project[], root: string): boolean {
  const computers = useRemoteStore.getState().remote?.computers ?? []
  return listedProject(projects, computers, root) !== null
}

/**
 * Whether a tab that only its row's layout has (see `tabProject`) is of a
 * project that is not listed any more.
 */
function hasLeft(projects: readonly Project[], tab: PaneTab): boolean {
  const root = tabProject(tab)
  return root !== null && !isListed(projects, root)
}

/** The rows with such tabs, by their keys. */
function rowsLeft(state: Pick<AppState, 'projects' | 'layouts'>): string[] {
  return Object.keys(state.layouts).filter((strip) =>
    layoutTabs(state.layouts[strip]!).some((tab) => hasLeft(state.projects, tab)),
  )
}

/** What the pages below are found from, besides the files and web pages open. */
type PagesState = Pick<
  AppState,
  | 'projects'
  | 'worktrees'
  | 'knownWorktrees'
  | 'sessions'
  | 'layouts'
  | 'sidebarProject'
  | 'hiddenProjects'
>

/**
 * The rows of tabs the main area has shown since Hoot started, by their
 * keys, the one shown last first: a project goes back to the one of its own
 * that was shown last (see `pageOfProject`).
 */
let shownRows: readonly string[] = []

/** The page of a new tab of its own in the row of a folder. */
function anotherNewTab(folder: PanelFolder): NewTabPage {
  return newTabPage(folder, crypto.randomUUID())
}

/**
 * The page the main area shows for a project, by its root: the tab shown in
 * the focused pane of one of its rows of tabs (see `projectStrips`). Of those
 * with a tab, that is the row shown last, or before any was shown, the first
 * one in the sidebar's order. While none has a tab, it is a new one in the
 * project's own folder.
 */
function pageOfProject(state: PagesState, root: string): Page {
  for (const strip of lastShownFirst(projectStrips(state, root), shownRows)) {
    const layout = layoutIn(state, strip)
    const tab = layout === null ? null : shownTab(layout)
    const page = tab === null ? null : tabPage(state, strip, tab)
    if (page !== null) return page
  }
  return anotherNewTab(rowFolder(root, root))
}

/**
 * The page the main area shows for the project the sidebar shows (see
 * `pageOfProject`); `null` without a project.
 */
function pageOfSidebar(state: PagesState): Page | null {
  const project = shownProject(state)
  return project === null ? null : pageOfProject(state, project.root)
}

/**
 * The window showing the page of a history's current entry; without one, as
 * when Hoot starts, the page of the project the sidebar shows, which the
 * history then records.
 */
function showingEntry(
  state: PagesState,
  history: PageHistory,
): Pick<AppState, 'currentPage' | 'history' | 'layouts'> {
  const first = currentEntry(history) === null ? pageOfSidebar(state) : null
  return showing(state, first === null ? history : visit(history, first))
}

/**
 * The window once the tab `tab` of the current page closed, which was in the
 * row of `folder`, laid out as `before`. The tab its pane shows next is shown
 * (see `tabShownAfter`); once the row has none left, what its project shows
 * then (see `pageOfProject`), so that closing what is open in a project never
 * leads to another one; and where the row was of no project, or of one no
 * longer listed, the page shown before. `state` and `history` are without the
 * tab and its page.
 */
function showingAfterClosing(
  state: PagesState,
  history: PageHistory,
  { folder, tab: closed }: { folder: PanelFolder; tab: PaneTab },
  before: PaneLayout | undefined,
): Pick<AppState, 'currentPage' | 'history' | 'layouts'> {
  const strip = tabStrip(folder)
  const { projectRoot } = folder
  const tab = tabShownAfter(before, state.layouts[strip], closed)
  const next =
    (tab === null ? null : tabPage(state, strip, tab)) ??
    (isListed(state.projects, projectRoot) ? pageOfProject(state, projectRoot) : null)
  return showingEntry(state, next === null ? history : visit(history, next))
}

function updateSession(
  sessions: UiSession[],
  id: string,
  changes: Partial<UiSession>,
): UiSession[] {
  return sessions.map((session) => (session.id === id ? { ...session, ...changes } : session))
}

/** The page of a new tab, by the tab's id, while a pane shows it. */
function shownNewTab(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-new-tab="${id}"]`)
}

/** Puts the keyboard focus in the page of a new tab, unless something in it, or an open menu or dialog, has it. */
export function focusNewTab(id: string): void {
  const page = shownNewTab(id)
  if (page === null || page.contains(document.activeElement) || overlayHasFocus()) return
  page.focus({ preventScroll: true })
}

/**
 * Puts the keyboard focus in what the current page shows: its session's
 * terminal, its file's editor, its web page or its new tab's page.
 */
export function focusCurrentTerminal(): void {
  const { currentPage } = useAppStore.getState()
  if (currentPage?.kind === 'file') focusEditor(folderKey(currentPage.folder), currentPage.path)
  else if (currentPage?.kind === 'browser') focusBrowserTab(currentPage.id)
  else if (currentPage?.kind === 'new-tab') focusNewTab(currentPage.id)
  else getSessionTerminal(currentSessionId(useAppStore.getState()))?.terminal.focus()
}

/**
 * Where a menu or dialog moves the keyboard focus when it closes: into the
 * current session's terminal, the current file's editor, the current web page
 * or the page of the current new tab, or when the main area shows none of
 * them, back to what had it before.
 * One closed while another menu or dialog took the focus leaves the focus
 * there: the dialog that one of its items opened, say, or the menu of
 * another row that was right-clicked. (Base UI leaves such focus alone by
 * itself only when it is not told where the focus goes.) One that was over a
 * dialog still open, as a menu in it is, moves it back into that dialog.
 */
export function focusAfterOverlay(): HTMLElement | boolean {
  // Base UI calls this once the closing one has played its exit animation,
  // by when the other one has taken the focus.
  if (overlayHasFocus()) return false
  // By itself, Base UI gives it back to what had it as the closing one opened.
  if (document.querySelector(OPEN_OVERLAY) !== null) return true
  const { currentPage } = useAppStore.getState()
  if (currentPage?.kind === 'file') {
    focusEditor(folderKey(currentPage.folder), currentPage.path)
    return false
  }
  if (currentPage?.kind === 'browser') {
    focusBrowserTab(currentPage.id)
    return false
  }
  if (currentPage?.kind === 'new-tab') {
    const page = shownNewTab(currentPage.id)
    const before = focusBeforeOverlays()
    // The pill that opened it, if one did.
    if (before !== false && before !== page && page?.contains(before)) return before
    // Given the page, Base UI would move the focus to its first pill.
    page?.focus({ preventScroll: true })
    return false
  }
  const id = currentSessionId(useAppStore.getState())
  if (id === null) return focusBeforeOverlays()
  // A terminal that is not on screen yet takes the focus once it is.
  return getSessionTerminal(id)?.terminal.textarea ?? false
}

/**
 * Before the settings take the place of the sidebar and the main area, what
 * has the keyboard focus gives it up as when another page takes it, such as
 * an issue's description being edited, which saves what was typed.
 */
function blurBeforeSettings(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

export const useAppStore = create<AppState>()((set, get) => {
  const findSession = (id: string) => get().sessions.find((session) => session.id === id)
  const findIssue = (id: number) => get().issues.find((issue) => issue.id === id)

  /**
   * Makes a session the one that the focused pane of its row of tabs shows,
   * so that what a link clicked in it leads to opens beside it (see
   * `withTabBeside`): shown on the Tasks page, it may have no tab yet.
   */
  const focusInRow = (id: string) =>
    set((state) => ({ layouts: withPageShown(state, sessionPage(id)) }))

  /**
   * Opens a Markdown file that a session's terminal names, by its full path,
   * beside the session (see `HootApi.openNamedFile`).
   */
  const openNamedFile = async (id: string, file: string) => {
    const session = findSession(id)
    if (session === undefined) return
    const folder = sessionFolder(session)
    const path = await api.openNamedFile(folder, file)
    if (path === null) return
    focusInRow(id)
    get().openFile(folder, path, { focus: true })
  }

  /** Creates a session's terminal, wired to the session's process. */
  const openTerminal = (
    id: string,
    projectRoot: string,
    size?: { cols: number; rows: number },
  ): SessionTerminal => {
    const remote = parseRemotePath(projectRoot) !== null
    // What the session's program reports of its status is what its light
    // shows, from when the report arrived.
    const sessionTerminal = createSessionTerminal(
      systemColorScheme(),
      (status) => {
        const session = findSession(id)
        if (!session) return
        const change = afterStatusReport(session, status, viewedSessionIds(get()).has(id))
        if (Object.keys(change).length === 0) return
        set((state) => ({ sessions: updateSession(state.sessions, id, change) }))
      },
      {
        size,
        // One on another computer runs in that computer's pseudo terminal.
        windowsPty: remote
          ? (computerOfFolder(projectRoot)?.windowsPty ?? null)
          : (api.windowsPty ?? null),
        // At the computer's address when the link is clicked, which may have changed.
        ...(remote && {
          linkTarget: (link: string) => {
            const computer = computerOfFolder(projectRoot)
            return computer === undefined ? link : remoteLinkTarget(link, computer.address)
          },
        }),
        // The Markdown files it names, which open in Hoot: those on this computer.
        ...(!remote && {
          markdownFiles: {
            find: (name: string) => api.findMarkdownFile(id, name),
            open: (file: string) => void openNamedFile(id, file),
          },
        }),
        // A link to a server the session's programs started opens beside it.
        openInHoot: (link: string, address: string) => {
          const session = findSession(id)
          if (session === undefined || !isLoopbackLink(link)) return false
          focusInRow(id)
          get().openPage(sessionFolder(session), address)
          return true
        },
        arrivedAt: () => arrivals.get(id)?.[0] ?? Date.now(),
      },
    )
    const { terminal } = sessionTerminal
    // Also while the session is not shown: programs expect answers to their
    // terminal queries, and the session's name follows its title. A session
    // on another computer has its answers from that computer's Hoot: this
    // window's would reach its programs once more, as if typed.
    terminal.onData((data) => {
      if (hydratingTerminals.has(id)) return
      if (remote && sessionTerminal.parsingOutput()) return
      api.writeSession(id, data)
    })
    terminal.onBinary((data) => {
      if (!hydratingTerminals.has(id)) api.writeSession(id, data, true)
    })
    // What Claude Code is doing follows its title too, from when the output
    // that set it arrived.
    terminal.onTitleChange((title) => {
      const session = findSession(id)
      if (!session || session.title === title) return
      const arrivedAt = arrivals.get(id)?.[0] ?? Date.now()
      const change = afterTitle(session, title, viewedSessionIds(get()).has(id), arrivedAt)
      set((state) => ({
        sessions: updateSession(state.sessions, id, { title, ...change }),
        ...(session.savedSessionId === null || title === ''
          ? {}
          : {
              savedSessions: state.savedSessions.map((saved) =>
                saved.id === session.savedSessionId ? { ...saved, title } : saved,
              ),
            }),
      }))
      // The name of a saved session follows the last title its agent set, as a
      // session's does.
      if (session.savedSessionId !== null && title !== '') {
        api.setSavedSessionTitle(session.savedSessionId, title)
      }
    })
    terminals.set(id, sessionTerminal)
    arrivals.set(id, [])
    return sessionTerminal
  }

  /** Records which projects' tabs are hidden, by their roots, and saves them. */
  const setHiddenProjects = (roots: string[]) => {
    set({ hiddenProjects: new Set(roots) })
    api.setHiddenProjects(roots)
  }

  /** Gives the projects that `comesBack` names by their roots their tabs back, as if never hidden. */
  const unhideProjects = (comesBack: (root: string) => boolean) => {
    const { hiddenProjects } = get()
    const hidden = [...hiddenProjects].filter((root) => !comesBack(root))
    if (hidden.length < hiddenProjects.size) setHiddenProjects(hidden)
  }

  /** Records which project the sidebar shows, by its root, and saves it; its tab shows from now on. */
  const noteSidebarProject = (root: string) => {
    unhideProjects((hidden) => hidden === root)
    if (root === get().sidebarProject) return
    set({ sidebarProject: root })
    api.setSidebarProject(root)
  }

  /** The root of the project the current page is in; `undefined` for a page of no project. */
  const currentPageRoot = (): string | undefined =>
    pageFolder(get(), get().currentPage)?.projectRoot

  /**
   * Has the rest of the window follow the current page, which has just
   * become so, however it did. Its row of tabs is the one shown last from now
   * on (see `shownRows`). The sidebar then shows the project the page is in,
   * also another computer's; a page of no project leaves it as it is. Once
   * left, the settings no longer know which page they showed.
   */
  const followCurrentPage = () => {
    const { currentPage: page, projects, settingsSection } = get()
    if (settingsSection !== null && !isSettingsPage(page)) set({ settingsSection: null })
    const strip = pageTab(get(), page)?.strip
    if (strip !== undefined) shownRows = [strip, ...shownRows.filter((row) => row !== strip)]
    const root = currentPageRoot()
    if (root === undefined || !isListed(projects, root)) return
    noteSidebarProject(root)
  }

  /**
   * Shows a page other than by going back or forward, recording it in the
   * history; a session's, a file's or a web page's in its pane, which is
   * focused. Showing the current page again only puts the keyboard focus in
   * it. Unless `focus` is false, the keyboard focus goes into the page: a
   * session's terminal and a new tab's page take it once they are shown, a
   * file's editor and a web page here.
   */
  const showPage = (page: Page, focus = true) => {
    const { currentPage } = get()
    if (samePage(currentPage, page)) {
      // Also a page shown again becomes current again.
      followCurrentPage()
      if (focus && !isProjectPage(page) && page.kind !== 'changes') focusCurrentTerminal()
      return
    }
    getSessionTerminal(currentSessionId(get()))?.terminal.blur()
    set((state) => showing(state, visit(state.history, page)))
    followCurrentPage()
    if (focus && page.kind === 'file') focusEditor(folderKey(page.folder), page.path)
    if (focus && page.kind === 'browser') focusBrowserTab(page.id)
  }

  /**
   * Hides the tabs of projects, by their roots, and saves it. With the
   * project shown among them, `next` shows in its place: in the sidebar, and
   * in the main area where it shows a page of that project, not one of none,
   * such as a file of no folder. While a menu is open, the page leaves the
   * keyboard focus alone.
   */
  const hideTabs = (roots: readonly string[], next: string) => {
    const shown = shownProject(get())?.root
    if (shown !== undefined && roots.includes(shown)) {
      const follows = currentPageRoot() === shown
      noteSidebarProject(next)
      if (follows) {
        showPage(pageOfProject(get(), next), document.querySelector(OPEN_OVERLAY) === null)
      }
    }
    setHiddenProjects([...get().hiddenProjects, ...roots])
  }

  /**
   * While the window shows no page, as when Hoot has just started or had no
   * project, shows that of the sidebar's project, once there is one (see
   * `pageOfSidebar`).
   */
  const showFirstPage = () => {
    if (!get().opened || get().currentPage !== null) return
    set((state) => showingEntry(state, state.history))
    followCurrentPage()
  }

  /**
   * Takes the pages of closed sessions out of the window, with the sessions,
   * their terminals and tabs, and the issues of removed projects, and the
   * pages that only their tabs keep (see `tabProject`) once their project is
   * no longer listed, with their rows. When the current page is among them,
   * another takes its place (see `showingAfterClosing`), or for one that only
   * its tab keeps, the one shown before it.
   */
  const removePages = (
    ids: ReadonlySet<string>,
    projectIds: ReadonlySet<number> = new Set(),
    projects?: Project[],
  ) => {
    const { currentPage: before } = get()
    const keep = (id: string | null) => (id !== null && ids.has(id) ? null : id)
    set((state) => {
      const listed = projects ?? state.projects
      const gone = (page: Page) => {
        const shownIn = pageTab(state, page)
        return pageIn(page, ids) || (shownIn !== null && hasLeft(listed, shownIn.tab))
      }
      const goneIssues = new Set(
        state.issues
          .filter((issue) => issue.projectId !== null && projectIds.has(issue.projectId))
          .map((issue) => issue.id),
      )
      // The history forgets the pages before it records the one shown instead.
      const history = forget(state.history, gone)
      const closed = state.sessions.filter((session) => ids.has(session.id))
      const sessions = state.sessions.filter((session) => !ids.has(session.id))
      // The rows of the closed sessions lose their tabs.
      let layouts = state.layouts
      for (const strip of new Set(closed.map(tabStrip))) {
        layouts = withLayout(layouts, strip, layoutIn({ ...state, sessions }, strip))
      }
      for (const strip of rowsLeft({ projects: listed, layouts })) {
        layouts = withLayout(layouts, strip, null)
      }
      const { currentPage } = state
      let shown = { currentPage, history, layouts }
      if (currentPage !== null && gone(currentPage)) {
        const after = { ...state, projects: listed, sessions, layouts }
        const session = closed.find(({ id }) => id === currentSessionId(state))
        if (session === undefined) shown = showingEntry(after, history)
        else {
          shown = showingAfterClosing(
            after,
            history,
            { folder: sessionFolder(session), tab: sessionTab(tabKey(session)) },
            layoutIn(state, tabStrip(session)) ?? undefined,
          )
        }
      }
      for (const id of goneIssues) unsavedChanges.delete(id)
      return {
        projects: listed,
        sessions,
        ...shown,
        renamingSessionId: keep(state.renamingSessionId),
        // What was entered for a removed project's issues goes with them.
        issues: state.issues.filter((issue) => !goneIssues.has(issue.id)),
      }
    })
    const { currentPage: now } = get()
    const changed = now !== before
    if (changed) followCurrentPage()
    // Once the window no longer shows them.
    setTimeout(() => {
      for (const id of ids) disposeTerminal(id)
      // A newly shown session's terminal takes the focus by itself. Otherwise
      // give the focus back to the terminal if what had it went away.
      const focused = document.activeElement
      const taken = changed && now?.kind === 'session'
      if (!taken && (focused === null || focused === document.body)) {
        focusCurrentTerminal()
      }
    }, 0)
  }

  /** Closes sessions, whose processes have ended, and takes them out of the window. */
  const removeSessions = (ids: readonly string[]) => removePages(new Set(ids))

  /**
   * The folder a file of no project opens for, as one from Finder: that of
   * the page the main area shows, or while the settings show in its place, of
   * the page the sidebar's project showed last. It opens in the row of no
   * folder while that shows or without a project, and in place of another
   * computer's.
   */
  const folderForLooseFile = (): PanelFolder => {
    const state = get()
    const { currentPage } = state
    const shows = currentPage !== null && !isSettingsPage(currentPage)
    const folder = pageFolder(state, shows ? currentPage : pageOfSidebar(state))
    return folder === null || isRemotePath(folder.projectRoot) ? CHATS_FOLDER : folder
  }

  /** Whether the issues have been read since Hoot started. */
  let issuesRead = false

  /**
   * The saved sessions being archived, by id, with the answer of the main
   * process, from when they leave the sidebar until it answers: they no
   * longer show, also when a list read meanwhile still has them.
   */
  const archiving = new Map<string, Promise<ArchiveChatResult>>()

  /** Says that a saved session was archived, with a button that brings it back. */
  const toastArchived = (id: string) =>
    toast.info(messages().archive.archivedSession, {
      icon: createElement(ArchiveIcon),
      action: {
        label: messages().common.undo,
        onClick: () => void get().unarchiveSession(id),
      },
    })

  /**
   * The archived sessions being deleted for good, by id: they no longer show
   * on the Archive page, also when a list read meanwhile still has them.
   */
  const deletingArchived = new Set<string>()

  /** Shows the saved sessions as they are now, with the names of those running. */
  const applySavedSessions = (listed: SavedSessionInfo[]) => {
    const savedSessions = listed.filter((saved) => !archiving.has(saved.id))
    set((state) => ({
      savedSessions,
      renamingSavedSessionId:
        state.renamingSavedSessionId !== null &&
        !savedSessions.some((saved) => saved.id === state.renamingSavedSessionId)
          ? null
          : state.renamingSavedSessionId,
      sessions: state.sessions.map((session) => {
        if (session.savedSessionId === null) return session
        const saved = savedSessions.find((candidate) => candidate.id === session.savedSessionId)
        return saved === undefined ? session : { ...session, customName: saved.customName }
      }),
    }))
  }

  /**
   * Shows the archived sessions as they are now, last archived first, but
   * those being deleted. Unlike the list of the sidebar, one that is being
   * archived is shown as soon as it is: the change that lists it comes after
   * it is archived.
   */
  const applyArchivedSessions = (listed: ArchivedSessionInfo[]) => {
    const archivedSessions = listed.filter((entry) => !deletingArchived.has(entry.id))
    set((state) => ({
      archivedSessions,
      sessionDeletion:
        state.sessionDeletion !== null &&
        !archivedSessions.some((entry) => entry.id === state.sessionDeletion)
          ? null
          : state.sessionDeletion,
    }))
  }

  /**
   * Shows issues as Hoot has them once they were created or changed,
   * wherever that was: in this window, by hoot in a session, or on another
   * computer. The changes to them not saved yet still show; an issue of a
   * project the window does not show stays out.
   */
  const applyChangedIssues = (changed: readonly Issue[]) => {
    set((state) => {
      let { issues } = state
      for (const issue of changed) {
        const shown = withChanges(issue, unsavedChanges.get(issue.id))
        if (issues.some((entry) => entry.id === issue.id)) issues = withIssue(issues, shown)
        else if (showsIssuesOf(state.projects, issue.projectId)) issues = [...issues, shown]
      }
      return { issues }
    })
  }

  /**
   * Takes issues that were deleted out of the window, wherever that was.
   * What was still to be saved of them would only fail to be.
   */
  const removeIssues = (ids: ReadonlySet<number>) => {
    for (const id of ids) unsavedChanges.delete(id)
    set((state) => ({ issues: state.issues.filter((issue) => !ids.has(issue.id)) }))
  }

  /**
   * Reads the issues again, showing them with the changes to them not saved
   * yet; those of a project that has left the list by then stay out.
   */
  const loadIssues = () => {
    issuesRead = true
    void api.listIssues().then(
      (issues) => {
        set((state) => ({
          issues: issues
            .filter((issue) => showsIssuesOf(state.projects, issue.projectId))
            .map((issue) => withChanges(issue, unsavedChanges.get(issue.id))),
          issuesListed: true,
        }))
      },
      (error: unknown) => console.error('Could not list the issues:', error),
    )
  }

  /**
   * Applies a new project list: the sessions of projects that left it are
   * closed, and their issues go; a project that left it is expanded when it
   * is added again. The issues are read once Hoot knows its
   * projects, and again when a project joins the list, bringing its issues.
   * The other computers' projects are not in it, and stay.
   */
  const applyProjects = (projects: Project[]) => {
    const state = get()
    const ids = new Set(projects.map((project) => project.id))
    const roots = new Set(projects.map((project) => project.root))
    const left = (root: string) => !roots.has(root) && !isRemotePath(root)
    const known = new Set(state.projects.map((project) => project.id))
    const removed = new Set(
      state.projects.filter((project) => !ids.has(project.id)).map((project) => project.id),
    )
    const orphaned = state.sessions
      .filter((session) => left(session.projectRoot))
      .map((session) => session.id)
    // The files of their folders close first, so that none shows in place of
    // a closed session.
    const files = useFilesStore.getState()
    for (const [key, open] of Object.entries(files.folders)) {
      if (key !== CHAT_TABS && left(open.folder.projectRoot)) files.closeFolderFiles(key)
    }
    const browsers = useBrowserStore.getState()
    for (const tab of browsers.tabs) {
      if (left(tab.folder.projectRoot)) browsers.close(tab.id)
    }
    for (const [root, worktrees] of Object.entries(state.worktrees)) {
      if (!left(root)) continue
      // No list tells that one being deleted is gone.
      for (const { path } of worktrees) endDeleting(path)
    }
    // Forgotten, so that one added again has its tab.
    unhideProjects(left)
    // Their processes have all ended: a project cannot be removed while one runs.
    if (orphaned.length > 0 || removed.size > 0) removePages(new Set(orphaned), removed, projects)
    else set({ projects })
    set((current) => ({
      worktrees: Object.fromEntries(
        Object.entries(current.worktrees).filter(([root]) => !left(root)),
      ),
      projectFolders: Object.fromEntries(
        Object.entries(current.projectFolders).filter(([root]) => !left(root)),
      ),
    }))
    showFirstPage()
    if (!issuesRead || projects.some((project) => !known.has(project.id))) loadIssues()
  }

  /** What waits for the dialog that creates a project to close. */
  const creatingProjectEnds: Array<() => void> = []

  /** Shows a worktree as being deleted from now on (see `AppState.deletingWorktrees`). */
  const showDeleting = (path: string) => {
    if (isBeingDeleted(get(), path)) return
    set((state) => {
      const before = {
        sessions: state.sessions.filter((session) => session.worktreePath === path),
        savedSessions: state.savedSessions.filter((saved) => saved.worktreePath === path),
      }
      return { deletingWorktrees: { ...state.deletingWorktrees, [path]: before } }
    })
  }

  /** Shows a worktree that is not being deleted any more as it is. */
  const endDeleting = (path: string) => {
    if (!isBeingDeleted(get(), path)) return
    set((state) => {
      const { [path]: _, ...deletingWorktrees } = state.deletingWorktrees
      return { deletingWorktrees }
    })
  }

  /** Runs what deletes a worktree, or asks whether to, the worktree showing as being deleted meanwhile. */
  const whileDeleting = async <T>(
    projectRoot: string,
    path: string,
    run: () => Promise<T>,
  ): Promise<T> => {
    showDeleting(path)
    try {
      return await run()
    } finally {
      // Listed as being deleted still, it is until the list says otherwise,
      // which is on its way (see `applyWorktrees`).
      const listed = get().worktrees[projectRoot]?.find((worktree) => worktree.path === path)
      if (listed?.deleting !== true) endDeleting(path)
    }
  }

  /**
   * Says that what was asked for in a worktree cannot be done, when the
   * worktree is being deleted; returns whether it is.
   */
  const refusedWhileDeleting = (path: string | null, failure: string): boolean => {
    if (!isBeingDeleted(get(), path)) return false
    toast.error(failure, { description: messages().worktrees.beingDeleted })
    return true
  }

  /** Applies a project's worktrees as Git lists them now. */
  const applyWorktrees = (projectRoot: string, worktrees: WorktreeInfo[]) => {
    const before = get().worktrees[projectRoot] ?? []
    const wereDeleting = new Set(before.filter((entry) => entry.deleting).map(({ path }) => path))
    const areDeleting = new Set(worktrees.filter((entry) => entry.deleting).map(({ path }) => path))
    const listed = new Set(worktrees.map((worktree) => worktree.path))
    const began = [...areDeleting].filter((path) => !wereDeleting.has(path))
    for (const path of began) showDeleting(path)
    // The files, the web pages and the tabs that only their row has, open in
    // the worktrees Git no longer lists, close, leaving their rows of tabs and
    // the history; a missing one's stay while it is listed. Those of one that
    // is being deleted from now on do too, and its sessions with them, whose
    // processes the main process ends before it goes.
    const left = new Set([
      ...began,
      ...before.map(({ path }) => path).filter((path) => !listed.has(path)),
    ])
    for (const path of left) {
      useFilesStore.getState().closeFolderFiles(path)
      useBrowserStore.getState().closeFolder(path)
      closeOwnTabs(path)
    }
    const closing = began.flatMap((path) => openSessionsOf(get(), projectRoot, path))
    if (closing.length > 0) removeSessions(closing.map((session) => session.id))
    for (const path of wereDeleting) if (!areDeleting.has(path)) endDeleting(path)
    set((state) => ({
      worktrees: { ...state.worktrees, [projectRoot]: worktrees },
      knownWorktrees: {
        ...state.knownWorktrees,
        ...Object.fromEntries(worktrees.map((worktree) => [worktree.path, worktree])),
      },
    }))
  }

  /** Applies what Hoot found of a project's own folder as it looked at it last. */
  const applyProjectFolder = (projectRoot: string, folder: ProjectFolderInfo) => {
    set((state) => ({ projectFolders: { ...state.projectFolders, [projectRoot]: folder } }))
  }

  /**
   * The name a worktree's row shows, or its root when it has no row, as the
   * computer it is on has it.
   */
  const worktreeName = (projectRoot: string, path: string) => {
    const worktree = projectWorktreeRows(get(), projectRoot).find((row) => row.path === path)
    return worktree
      ? worktreeTitleOf(get(), projectRoot, worktree)
      : (parseRemotePath(path)?.path ?? path)
  }

  /** The worktrees whose merge is being asked for, by root, until the main process answers. */
  const mergesAsked = new Set<string>()

  /**
   * Has a worktree merged, as its Merge menus do (see `mergeWorktree`).
   * Unless `show` is false, the page of the session of the agent that
   * merges it shows.
   */
  const mergeNow = async (
    projectRoot: string,
    worktreePath: string,
    agentId: string | null,
    show: boolean,
  ) => {
    // As for a new session: an agent turned off since the menu showed starts
    // nothing. Another computer's agents are that computer's to check.
    if (agentId !== null && !isRemotePath(projectRoot)) {
      const { tools, providers } = get()
      if (agentsChecking(tools, providers)) return
      if (!usableChatAgents(tools, providers).some((agent) => agent.id === agentId)) {
        toast.error(messages().common.couldNotStartSession, {
          description: messages().sessions.noAgentToStart,
        })
        get().showSettings('agents')
        return
      }
    }
    // Chosen again while the first choice is being made.
    if (mergesAsked.has(worktreePath)) return
    mergesAsked.add(worktreePath)
    const result = await api
      .mergeWorktree(projectRoot, worktreePath, agentId)
      .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      .finally(() => mergesAsked.delete(worktreePath))
    if (!result.ok) {
      const name = worktreeName(projectRoot, worktreePath)
      toast.error(messages().worktrees.couldNotMerge(name), { description: result.message })
      return
    }
    if (result.merge === 'sent') {
      if (show) get().selectSession(result.sessionId)
      return
    }
    startMerging(result.session, show)
  }

  /**
   * Starts the agent of a saved session that is to merge its worktree, a new
   * one or one whose agent does not run, as opening it does (see
   * `openSavedSession`); unless `show`, without its page showing.
   */
  const startMerging = (saved: SavedSessionInfo, show: boolean) => {
    // The change event may have shown it already.
    set((state) => ({
      savedSessions: state.savedSessions.some((entry) => entry.id === saved.id)
        ? state.savedSessions
        : [...state.savedSessions, saved].toSorted((a, b) => a.createdAt - b.createdAt),
    }))
    get().openSavedSession(saved.id, { show })
    if (show) return
    // Not shown, its terminal view does not start it: it starts with the terminal's size.
    const opened = get().sessions.find(
      (session) => session.savedSessionId === saved.id && session.status === 'starting',
    )
    if (opened === undefined) return
    const terminal = terminals.get(opened.id)?.terminal
    void get().launchSession(opened.id, terminal?.cols ?? 80, terminal?.rows ?? 24)
  }

  /** Closes the ended sessions of a worktree that is gone, as its deletion does. */
  const closeEndedSessionsIn = (path: string) => {
    const ended = get()
      .sessions.filter((session) => session.worktreePath === path && !isSessionRunning(session))
      .map((session) => session.id)
    if (ended.length > 0) removeSessions(ended)
  }

  /** Makes the issue a worktree is for done, if it is still open and one of the worktree's project. */
  const completeIssueOf = (projectRoot: string, path: string) => {
    const worktree = get().worktrees[projectRoot]?.find((entry) => entry.path === path)
    const issueId = worktree === undefined ? null : worktreeIssue(worktree)
    const issue = issueId === null ? undefined : findIssue(issueId)
    if (issue === undefined || !isIssueOpen(issue)) return
    if (projectRootOf(get().projects, issue.projectId) !== projectRoot) return
    get().updateIssue(issue.id, { status: 'done' })
  }

  /**
   * Deletes a worktree, and with it work that would be lost if `discard`;
   * says why when it cannot, and asks when it would lose work after all, as
   * when an agent wrote in it since it was checked. Done with it, the issue
   * it is for is done first.
   */
  const deleteNow = async (deletion: WorktreeDeletion, discard: boolean) => {
    const { projectRoot, path, verb } = deletion
    // Gone from the window as it is deleted.
    const name = worktreeName(projectRoot, path)
    if (verb === 'done') completeIssueOf(projectRoot, path)
    const result = await api.deleteWorktree(projectRoot, path, discard).catch((error: unknown) => ({
      ok: false as const,
      reason: 'failed' as const,
      message: errorMessage(error),
    }))
    if (!result.ok) {
      if (result.reason === 'loses-work') set({ worktreeDeletion: deletion })
      else failToDeleteWorktree(name, verb, result.message)
      return
    }
    if (result.warning !== undefined) {
      toast.warning(messages().worktrees.branchesKept, { description: result.warning })
    }
    closeEndedSessionsIn(path)
  }

  /**
   * Forgets the worktrees of a project that were gone and cleaned up, as the
   * main process did: one made again at one of their roots shows as Git
   * lists it then.
   */
  const forgetWorktrees = (paths: readonly string[]) => {
    const gone = new Set(paths)
    set((state) => ({
      knownWorktrees: Object.fromEntries(
        Object.entries(state.knownWorktrees).filter(([path]) => !gone.has(path)),
      ),
    }))
  }

  /** Removes a worktree whose folder is missing, saying why when it cannot. */
  const removeWorktree = async (projectRoot: string, path: string) => {
    const result = await whileDeleting(projectRoot, path, () =>
      api
        .removeWorktree(projectRoot, path)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) })),
    )
    if (!result.ok) {
      toast.error(messages().worktrees.couldNotRemove, { description: result.message })
      return
    }
    closeEndedSessionsIn(path)
  }

  /**
   * The ids of the sessions the keyboard shortcuts switch between, in order:
   * those of a project whose tab is hidden are passed over, as switching to
   * one would bring the tab back.
   */
  const switchOrder = (): string[] => {
    const hidden = new Set(tabsOfProjects(get()).hidden.map(({ root }) => root))
    return orderedSessions(get())
      .filter((session) => !hidden.has(session.projectRoot))
      .map((session) => session.id)
  }

  const selectAt = (index: number) => {
    const id = switchOrder()[index]
    if (id !== undefined) get().selectSession(id)
  }

  const selectRelative = (offset: 1 | -1) => {
    const id = relativeSession(switchOrder(), currentSessionId(get()), offset)
    if (id !== null) get().selectSession(id)
  }

  /** Goes back (-1) or forward (1) among the pages shown. */
  const stepHistory = (offset: -1 | 1) => {
    const { history } = get()
    const stepped = step(history, offset)
    const page = stepped && currentEntry(stepped)
    if (!stepped || page === null) return
    getSessionTerminal(currentSessionId(get()))?.terminal.blur()
    if (isSettingsPage(page)) blurBeforeSettings()
    // The terminal view of a session takes the focus once it is shown.
    set((state) => showing(state, stepped))
    if (page.kind === 'file') focusEditor(folderKey(page.folder), page.path)
    if (page.kind === 'browser') focusBrowserTab(page.id)
    followCurrentPage()
  }

  /** The pane a session opens in, while it starts (see `startInPane`). */
  let placement: { strip: string; paneId: string } | null = null

  /**
   * Adds a session, which is shown at once unless `show` is false; its
   * terminal view starts the process with the size the terminal has on
   * screen, once it is shown. It opens in the focused pane of its row, or in
   * the pane it is to start in (see `startInPane` and `openTab`); one that is
   * not shown has no tab until it is. A session that continues another, whose
   * tab key it has, takes the place of its tab, and `createdAt` is then the
   * other's. Returns its id.
   */
  const addSession = (
    projectRoot: string,
    toolId: ToolId,
    worktreePath: string | null,
    issueId: number | null = null,
    show = true,
    saved: SavedSessionInfo | null = null,
    createdAt = Date.now(),
    agent: Agent | null = null,
  ): string => {
    const id = crypto.randomUUID()
    openTerminal(id, projectRoot)
    if (show) getSessionTerminal(currentSessionId(get()))?.terminal.blur()
    const target = placement
    let placed = false
    set((state) => {
      const session: UiSession = {
        id,
        projectRoot,
        worktreePath,
        savedSessionId: saved?.id ?? null,
        toolId,
        agentId: agent?.id ?? null,
        providerId: saved?.providerId ?? agent?.providerId ?? null,
        issueId,
        status: 'starting',
        exit: null,
        title: saved?.title ?? '',
        program: null,
        workingSince: null,
        attention: null,
        turns: [],
        failure: null,
        programStatus: null,
        unread: false,
        stateSince: Date.now(),
        firstMessagePending: false,
        offline: isOffline(projectRoot),
        customName: saved?.customName ?? null,
        createdAt,
      }
      const sessions = [...state.sessions, session]
      const strip = tabStrip(session)
      const tab = sessionTab(tabKey(session))
      const raw = state.layouts[strip]
      // The tab of the session it continues keeps its place.
      const continues = raw !== undefined && paneOf(raw, tab) !== null
      if (!show && !continues) return { sessions }
      let layout = layoutIn({ ...state, sessions }, strip) ?? newLayout(newPaneId())
      if (!continues) {
        const paneId =
          target?.strip === strip && layout.panes[target.paneId] !== undefined
            ? target.paneId
            : focusedPane(layout)
        placed = paneId === target?.paneId
        layout = openTab(layout, tab, paneId)
      }
      const layouts = withLayout(state.layouts, strip, layout)
      if (!show) return { sessions, layouts }
      const history = visit(state.history, sessionPage(id))
      return { sessions, ...showing({ sessions, layouts }, history) }
    })
    if (placed && placement === target) placement = null
    // One that is not shown leaves the sidebar at the project it shows.
    if (show) followCurrentPage()
    return id
  }

  /** Closes what ⌘W closes: the tab of the current page (see `closeTab`). */
  const closeCurrent = () => {
    const { quitConfirmation, currentPage } = get()
    // While Hoot asks whether to quit, ⌘W closes nothing.
    if (quitConfirmation !== null) return
    const shown = pageTab(get(), currentPage)
    if (shown !== null) get().closeTab(shown.strip, shown.tab)
  }

  /**
   * Takes the tabs of files or web pages that closed out of their row, that
   * of `folder`, or `tab`, that of a session, which goes on without it, or of
   * a page that only its tab keeps (see `tabProject`), which closes with it;
   * and their pages (`gone`) out of the window, as `removePages` does a
   * closed session's.
   */
  const closeTabs = (
    folder: PanelFolder,
    gone: (page: Page) => boolean,
    tab: PaneTab | null = null,
  ) => {
    const strip = tabStrip(folder)
    let changed = false
    set((state) => {
      const before = state.layouts[strip]
      const without =
        tab === null || before === undefined
          ? state.layouts
          : withLayout(state.layouts, strip, removeTab(before, tab))
      const layouts = withLayout(without, strip, layoutIn({ ...state, layouts: without }, strip))
      const history = forget(state.history, gone)
      const { currentPage } = state
      if (currentPage === null || !gone(currentPage)) return { layouts, history }
      const closed = pageTab(state, currentPage)
      if (closed === null) return { layouts, history }
      changed = true
      return showingAfterClosing(
        { ...state, layouts },
        history,
        { folder, tab: closed.tab },
        before,
      )
    })
    if (!changed) return
    followCurrentPage()
    // A newly shown session's terminal takes the focus by itself; once the
    // window no longer shows what closed, the page shown instead takes it if
    // what had it went away.
    setTimeout(() => {
      const focused = document.activeElement
      if (focused === null || focused === document.body) focusCurrentTerminal()
    }, 0)
  }

  /** Whether the changes of a worktree are open, in a tab of its row. */
  const changesOpen = (projectRoot: string, worktreePath: string): boolean => {
    const row = get().layouts[tabStrip({ projectRoot, worktreePath })]
    return row !== undefined && paneOf(row, changesTab(projectRoot)) !== null
  }

  /** Closes a tab, with the page it shows, but for a file's or a web page's (see `closeTab`). */
  const closePageTab = (strip: string, tab: PaneTab) => {
    const page = tabPage(get(), strip, tab)
    const folder = pageFolder(get(), page)
    if (folder !== null) closeTabs(folder, (candidate) => samePage(candidate, page), tab)
  }

  /**
   * Closes the tabs that only their row has (see `tabProject`), once its
   * worktree leaves the window. A project's own page shown there stays in
   * view, in the row of the project's own folder: the worktree may be going
   * because its task was done with there.
   */
  const closeOwnTabs = (strip: string) => {
    const layout = get().layouts[strip]
    if (layout === undefined) return
    const { currentPage } = get()
    if (currentPage !== null && isProjectPage(currentPage)) {
      const { kind, folder } = currentPage
      if (tabStrip(folder) === strip) {
        showPage(projectPage(rowFolder(folder.projectRoot, folder.projectRoot), kind))
      }
    }
    for (const tab of layoutTabs(layout)) {
      if (tabProject(tab) !== null) closePageTab(strip, tab)
    }
  }

  // A file whose tab closed leaves its row of tabs.
  useFilesStore.subscribe((files, previous) => {
    if (files.folders === previous.folders) return
    for (const [key, before] of Object.entries(previous.folders)) {
      const open = new Set(files.folders[key]?.tabs.map((tab) => tab.path))
      const closed = new Set(
        before.tabs.filter((tab) => !open.has(tab.path)).map((tab) => tab.path),
      )
      if (closed.size > 0) closeTabs(before.folder, (page) => filePageIn(page, key, closed))
    }
  })

  // A web page whose tab closed leaves its row of tabs.
  useBrowserStore.subscribe((browsers, previous) => {
    if (browsers.tabs === previous.tabs) return
    const open = new Set(browsers.tabs.map((tab) => tab.id))
    const closed = previous.tabs.filter((tab) => !open.has(tab.id))
    const ids = new Set(closed.map((tab) => tab.id))
    const folders = new Map(closed.map(({ folder }) => [folderKey(folder), folder]))
    for (const folder of folders.values()) {
      closeTabs(folder, (page) => page.kind === 'browser' && ids.has(page.id))
    }
  })

  /** The row the current page's tab is in, with its layout as it shows. */
  const currentRow = (): { strip: string; layout: PaneLayout } | null => {
    const state = get()
    const shown = pageTab(state, state.currentPage)
    const layout = shown === null ? null : layoutIn(state, shown.strip)
    return shown === null || layout === null ? null : { strip: shown.strip, layout }
  }

  /** Opens a new tab in the focused pane of the row shown; in that of no folder, none. */
  const openNewTabHere = () => {
    const folder = pageFolder(get(), get().currentPage)
    if (folder !== null) get().openNewTab(folder)
  }

  /** Focuses the pane next to the focused one toward `direction`, if there is one. */
  const focusNeighbor = (direction: Direction) => {
    const row = currentRow()
    if (row === null) return
    const neighbor = neighborPane(row.layout, focusedPane(row.layout), direction)
    if (neighbor !== null) get().focusPane(row.strip, neighbor)
  }

  /** Zooms the focused pane of the row shown, or stops its zoom. */
  const toggleZoomShown = () => {
    const row = currentRow()
    if (row === null) return
    set((state) => ({ layouts: withLayout(state.layouts, row.strip, toggleZoom(row.layout)) }))
  }

  /** Shares the room of every split of the row shown evenly. */
  const equalizeShown = () => {
    const row = currentRow()
    if (row !== null) get().equalizePanes(row.strip)
  }

  /** Moves the divider of the focused pane toward `direction` (see `dividerToMove`). */
  const moveDivider = (direction: Direction) => {
    const row = currentRow()
    if (row === null) return
    const divider = dividerToMove(row.layout, focusedPane(row.layout), direction)
    const split = divider === null ? null : nodeAt(row.layout.root, divider.path)
    if (divider === null || split?.kind !== 'split') return
    const delta = direction === 'left' || direction === 'up' ? -DIVIDER_STEP : DIVIDER_STEP
    const sizes = movedDivider(
      row.layout,
      divider.path,
      divider.index,
      split.sizes,
      delta,
      workspaceRoom,
      PANE_MIN_SIZE,
    )
    if (sizes !== null) get().resizePanes(row.strip, divider.path, sizes)
  }

  /** Changes to issues not sent to the main process yet, by issue id. */
  const unsavedChanges = new Map<number, IssueChanges>()
  /** The saving of each issue under way, until all its changes are sent and answered. */
  const savings = new Map<number, Promise<void>>()

  /** Sends an issue's changes, one batch at a time, until none are left. */
  const saveIssue = async (issueId: number) => {
    try {
      for (
        let changes = unsavedChanges.get(issueId);
        changes;
        changes = unsavedChanges.get(issueId)
      ) {
        unsavedChanges.delete(issueId)
        const result = await api
          .updateIssue(issueId, changes)
          .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
        if (result.ok) {
          // Changes made meanwhile still show.
          const saved = withChanges(result.issue, unsavedChanges.get(issueId))
          set((state) => ({ issues: withIssue(state.issues, saved) }))
          continue
        }
        toast.error(messages().issues.couldNotSave, { description: result.message })
        // Show the issue as it is saved.
        loadIssues()
      }
    } finally {
      savings.delete(issueId)
    }
  }

  /** Shows on an issue's send button whether a worktree is being created for it. */
  const setSending = (issueId: number, sending: boolean) => {
    set((state) => {
      if (state.sendingIssues.includes(issueId) === sending) return state
      return {
        sendingIssues: sending
          ? [...state.sendingIssues, issueId]
          : state.sendingIssues.filter((id) => id !== issueId),
      }
    })
  }

  /**
   * Creates an issue and adds it to the issues shown; `null` when it could
   * not be created, which a toast says, or when its project left the list
   * while it was being created.
   */
  const saveNewIssue = async (newIssue: NewIssue): Promise<Issue | null> => {
    const result = await api
      .createIssue(newIssue)
      .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
    if (!result.ok) {
      toast.error(messages().issues.couldNotCreate, { description: result.message })
      return null
    }
    const { issue } = result
    if (!showsIssuesOf(get().projects, issue.projectId)) return null
    set((state) => ({
      // Unless the issues were read again meanwhile, with it.
      issues: state.issues.some((entry) => entry.id === issue.id)
        ? state.issues
        : [...state.issues, issue],
    }))
    return issue
  }

  /** Opens a saved session the main process just made, without showing it, and starts its agent. */
  const startUnseen = (saved: SavedSessionInfo) => {
    // The change event may have shown it already.
    set((state) => ({
      savedSessions: state.savedSessions.some((entry) => entry.id === saved.id)
        ? state.savedSessions
        : [...state.savedSessions, saved].toSorted((a, b) => a.createdAt - b.createdAt),
    }))
    const id = addSession(saved.projectRoot, saved.toolId, saved.worktreePath, null, false, saved)
    // Not shown, its terminal view does not start it: it starts with the terminal's size.
    const terminal = terminals.get(id)?.terminal
    void get().launchSession(id, terminal?.cols ?? 80, terminal?.rows ?? 24)
  }

  /**
   * The sessions hoot asked for, by their ids, until they start: each with
   * its first message, or `null` for the one that points to the issue's file.
   */
  const hootLaunches = new Map<string, string | null>()
  /** The sessions whose process has been asked to start, which is asked only once. */
  const launchesRequested = new Set<string>()
  /**
   * The sessions being opened for each issue, one after another, so that a
   * second one finds the worktree the first created.
   */
  const issueSessionQueues = new Map<number, Promise<void>>()

  /** Runs `task` once the sessions opened for the issue before it have been. */
  const queuedForIssue = <T>(issueId: number, task: () => Promise<T>): Promise<T> => {
    const before = issueSessionQueues.get(issueId) ?? Promise.resolve()
    const run = before.then(task)
    const settled = run.then(
      () => {},
      () => {},
    )
    issueSessionQueues.set(issueId, settled)
    void settled.then(() => {
      if (issueSessionQueues.get(issueId) === settled) issueSessionQueues.delete(issueId)
    })
    return run
  }

  /**
   * Opens a session for an issue as hoot asked (see `startSessionForAgent`):
   * it starts at once, without being shown, and nothing is said in the
   * window of why it could not start.
   */
  const openIssueSession = (
    issueId: number,
    prompt: string | null,
  ): Promise<SessionStartAnswer> => {
    const identifier = issueIdentifier(issueId)
    return queuedForIssue(issueId, async () => {
      // Save pending edits before sending the issue to Claude Code.
      for (const flush of issueEditorFlushes) flush()
      await get().whenIssueSaved(issueId)
      const saved = findIssue(issueId)
      if (!saved) return fail(`${identifier} no longer exists.`)
      const project = get().projects.find((candidate) => candidate.id === saved.projectId)
      if (!project) return fail(`${identifier} has no project, in which its worktree would be.`)
      // As Git lists them now, which the sidebar then shows too.
      let worktrees: WorktreeInfo[] | null
      try {
        worktrees = await api.readWorktrees(project.root)
      } catch (error) {
        return fail(errorMessage(error))
      }
      if (worktrees === null) return fail(`${project.name} is no longer in Hoot's list.`)
      // One being deleted is as good as gone.
      const usable = worktrees.filter((worktree) => !worktree.deleting)
      let worktreePath = issueWorktree(usable, issueId)?.path ?? null
      if (worktreePath === null) {
        const result = await api
          .createIssueWorktree(project.root, issueId)
          .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
        if (!result.ok) {
          return fail(`Could not create a worktree for ${identifier}: ${result.message}`)
        }
        // Unless its project left the list meanwhile.
        if (!get().projects.some((candidate) => candidate.id === project.id)) {
          return fail(`${project.name} is no longer in Hoot's list.`)
        }
        worktreePath = result.path
      }
      // The agent it starts with: it may have gone meanwhile.
      const agent = issueAgentOf(get())
      if (agent === null) return fail(startBlockerText({ kind: 'no-agent' }))
      const id = addSession(
        project.root,
        'claude',
        worktreePath,
        issueId,
        false,
        null,
        Date.now(),
        agent,
      )
      hootLaunches.set(id, prompt)
      // Not shown, its terminal view does not start it: it starts with the terminal's size.
      const terminal = terminals.get(id)?.terminal
      const launched = await get().launchSession(id, terminal?.cols ?? 80, terminal?.rows ?? 24)
      return launched.ok ? { ok: true, worktreePath } : launched
    })
  }

  return {
    initialized: false,
    opened: false,
    projects: [],
    worktrees: {},
    worktreesListed: false,
    knownWorktrees: {},
    projectFolders: {},
    newWorktree: null,
    worktreeRemoval: null,
    worktreeDeletion: null,
    deletingWorktrees: {},
    tools: { detecting: true, tools: [], error: null },
    agents: null,
    launchSettings: null,
    providers: null,
    modelCatalogs: {},
    sessions: [],
    savedSessions: [],
    layouts: {},
    openingFile: null,
    paneResizing: false,
    creatingProject: false,
    editingProject: null,
    sendingIssues: [],
    currentPage: null,
    taskSessionId: null,
    history: emptyHistory,
    issues: [],
    issuesListed: false,
    renamingSessionId: null,
    renamingSavedSessionId: null,
    archivedSessions: [],
    sessionDeletion: null,
    quitConfirmation: null,
    update: { kind: 'none' },
    updateCheck: null,
    appInfo: null,
    sessionHost: null,
    sidebarOpen: true,
    sidebarWidth: SIDEBAR_WIDTH.default,
    sidebarProject: null,
    hiddenProjects: new Set(),
    sidebarResizing: false,
    sidebarEdgeDragging: false,
    fullScreen: false,
    windowFocused: false,
    appearance: DEFAULT_APPEARANCE,
    settingsSection: null,

    async initializeWindow() {
      api.onToggleSidebarRequested(() => get().setSidebarOpen(!get().sidebarOpen))
      api.onToggleFilePanelRequested(() => useFilesStore.getState().togglePanel())
      api.onFullScreenChanged((fullScreen) => set({ fullScreen }))
      api.onWindowFocusChanged((windowFocused) => {
        set({ windowFocused })
        // What changed while the window was in the background shows in the file panel.
        if (windowFocused) useFilesStore.getState().refreshShown()
      })
      api.onAppearanceChanged((appearance) => set({ appearance }))
      const [
        {
          sidebarOpen,
          sidebarWidth,
          sidebarProject,
          hiddenProjects,
          sessionTabs,
          filePanel,
          fullScreen,
          focused,
        },
        appearance,
      ] = await Promise.all([api.getWindowState(), api.getAppearance()])
      useFilesStore.getState().setLayout(filePanel)
      keptSessionTabs = sessionTabs
      set({
        sidebarOpen,
        sidebarWidth,
        sidebarProject,
        hiddenProjects: new Set(hiddenProjects),
        fullScreen,
        windowFocused: focused,
        appearance,
      })
    },

    async initialize() {
      if (get().initialized) return
      set({ initialized: true })

      if (api.testHooks) {
        window.hootTestHooks = {
          get terminal() {
            return getSessionTerminal(currentSessionId(get()))?.terminal
          },
          terminalOf: (id) => terminals.get(id)?.terminal,
        }
      }

      // Every terminal, shown or not, takes the colors of the appearance in
      // effect when it changes: the one picked in the settings, or macOS's.
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        const scheme = systemColorScheme()
        for (const sessionTerminal of terminals.values()) {
          setTerminalColorScheme(sessionTerminal, scheme)
        }
      })
      // Until the window first listed the sessions, what arrives for one it
      // does not know is held too: the list may have it.
      let listing = true
      const holds = (id: string) => restoringSessions.has(id) || (listing && !terminals.has(id))
      api.onSessionData((id, data, seq) => {
        if (holds(id)) hold(id, { kind: 'data', data, seq })
        else writeArrived(id, data)
      })
      // Taken once the terminal has read what the session wrote before it,
      // such as the title Claude Code sets when a dialog opens, or what it
      // reports of its status as a turn ends.
      const takeHookEvent = (id: string, report: HookEventReport) =>
        writeArrived(id, '', () => {
          if (stopsAtRest(report)) terminals.get(id)?.programStatus.agentRested(report.startedAt)
          const session = findSession(id)
          if (!session) return
          const change = afterHookEvent(session, report)
          if (Object.keys(change).length === 0) return
          set((state) => ({ sessions: updateSession(state.sessions, id, change) }))
        })
      api.onSessionHookEvent((id, report) => {
        if (!holds(id)) takeHookEvent(id, report)
        // Those before its snapshot come with it.
        else if (snapshotsRead.has(id)) hold(id, { kind: 'hook-event', report })
      })
      api.onProjectsChanged(applyProjects)
      // Wherever the change came from: this window, hoot in a session, or
      // another computer.
      api.onIssuesChanged(applyChangedIssues)
      api.onIssuesDeleted((ids) => removeIssues(new Set(ids)))
      void startWorkQueue()
      useRemoteStore.subscribe(({ remote }, previous) => {
        if (remote === previous.remote) return
        // Forgotten, so that a computer added again has its projects' tabs.
        const computers = new Set(remote?.computers.map((computer) => computer.id))
        unhideProjects((root) => {
          const computerId = parseRemotePath(root)?.computerId
          return computerId !== undefined && !computers.has(computerId)
        })
        // The pages of the projects a computer no longer lists go, as once it
        // is removed, and the first project listed shows its own.
        if (rowsLeft(get()).length > 0) removePages(new Set())
        showFirstPage()
        // The sessions of a computer that goes offline go grey and take no
        // input until it is back.
        const flipped = get().sessions.filter(
          (session) => session.offline !== isOffline(session.projectRoot),
        )
        if (flipped.length === 0) return
        const ids = new Set(flipped.map((session) => session.id))
        set((state) => ({
          sessions: state.sessions.map((session) =>
            ids.has(session.id) ? { ...session, offline: isOffline(session.projectRoot) } : session,
          ),
        }))
        for (const { id, status } of flipped) {
          const sessionTerminal = getSessionTerminal(id)
          // One that ended takes no input either way.
          if (sessionTerminal === undefined || status === 'exited') continue
          const offline = isOffline(findSession(id)?.projectRoot ?? '')
          setTerminalInputEnabled(sessionTerminal, !offline)
          if (offline) sessionTerminal.terminal.blur()
        }
      })
      // hoot asked for a session for an issue: started without being shown.
      api.onSessionStartRequested(({ requestId, issueId, prompt }) => {
        void get()
          .startSessionForAgent(issueId, prompt)
          .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
          .then((answer) => api.answerSessionStart(requestId, answer))
      })
      api.onToolsChanged((tools) => set({ tools }))
      api.onAgentsChanged((agents) => set({ agents }))
      // Set as soon as it arrives: a change reported after it is newer.
      void api.getAgents().then((agents) => set((state) => ({ agents: state.agents ?? agents })))
      api.onLaunchSettingsChanged((launchSettings) => set({ launchSettings }))
      api.onProvidersChanged((providers) => set({ providers }))
      api.onModelCatalogsChanged((modelCatalogs) => set({ modelCatalogs }))
      void api.getModelCatalogs().then((modelCatalogs) => set({ modelCatalogs }))
      // Set as soon as it arrives: a change reported after it is newer.
      void api
        .getProviders()
        .then((providers) => set((state) => ({ providers: state.providers ?? providers })))
      const takeSessionUpdate = (info: SessionInfo) => {
        const session = findSession(info.id)
        if (!session) return
        // Once the terminal has read what the session wrote before: a program
        // that ended may have reported what it finished last.
        const program = info.program
        if (program !== null && program !== session.program) {
          writeArrived(info.id, '', () =>
            terminals.get(info.id)?.programStatus.foregroundChanged(program),
          )
        }
        set((state) => ({
          sessions: updateSession(state.sessions, info.id, {
            status: info.status,
            exit: info.exit,
            program: info.program,
            ...(info.providerId === null ? {} : { providerId: info.providerId }),
            ...afterStarted(session, info.sentFirstMessage),
          }),
        }))
        if (info.status !== 'exited') return
        const sessionTerminal = terminals.get(info.id)
        if (sessionTerminal) setTerminalInputEnabled(sessionTerminal, false)
        // A normal exit closes the session; any other end keeps it for reading.
        if (info.exit && isNormalExit(info.exit)) void get().closeSession(info.id)
      }
      api.onSessionUpdated((info) => {
        if (holds(info.id)) hold(info.id, { kind: 'updated', info })
        else takeSessionUpdate(info)
      })

      /**
       * Gives a restoring session's terminal what its host kept of its
       * screen, and then what arrived for it since, each once, and calls
       * `onKeptRead` once the terminal has read the first, or at once if the
       * host kept nothing; from then on, its events go to it as they arrive.
       */
      const hydrate = (
        info: SessionInfo,
        snapshot: SessionSnapshot | null,
        onKeptRead?: () => void,
      ) => {
        // Its screen, and the output the host had not put on it yet.
        const kept = snapshot === null ? '' : snapshot.snapshot + snapshot.tail
        if (kept !== '') {
          hydratingTerminals.add(info.id)
          writeArrived(info.id, kept, () => {
            hydratingTerminals.delete(info.id)
            onKeptRead?.()
          })
        }
        // Most likely its shell, which has the foreground between commands,
        // where the host's terminal did not keep which program is.
        if (info.program !== null && !snapshot?.programStatus) {
          terminals.get(info.id)?.programStatus.foregroundChanged(info.program)
        }
        // Those its hooks reported while no window showed it.
        for (const report of snapshot?.hookEvents ?? []) takeHookEvent(info.id, report)
        const held = heldEvents.get(info.id) ?? []
        forgetRestoring(info.id)
        for (const event of held) {
          if (event.kind === 'hook-event') takeHookEvent(info.id, event.report)
          else if (event.kind === 'updated') takeSessionUpdate(event.info)
          else if (snapshot === null || event.seq === undefined || event.seq > snapshot.seq) {
            writeArrived(info.id, event.data)
          }
        }
        if (kept === '') onKeptRead?.()
      }

      /**
       * Takes in sessions of the background terminal host that the window
       * does not have: those that kept running while it was closed or
       * reloaded, and those Hoot took in as it attached to the host again;
       * and those another computer's window started in this computer's
       * projects, and the other computers' sessions this window follows.
       * Each terminal reads what the host kept of its screen, then what
       * arrived for it since, each once. None of them is shown until it is
       * picked, but the one the window opens with (see `pageOfSidebar`); those
       * of this computer that had tabs as Hoot quit have them again.
       */
      const restoreSessions = async (infos: readonly SessionInfo[]) => {
        const fresh = infos.filter(
          (info) =>
            !restoringSessions.has(info.id) &&
            !terminals.has(info.id) &&
            findSession(info.id) === undefined,
        )
        if (fresh.length === 0) return
        for (const info of fresh) restoringSessions.add(info.id)
        const snapshots = await readSnapshots(fresh)
        // Not those that went meanwhile.
        const open = fresh.filter((info) => !closedWhileRestoring.has(info.id))
        for (const info of fresh) {
          if (closedWhileRestoring.has(info.id)) forgetRestoring(info.id)
        }
        if (open.length === 0) return
        for (const info of open) {
          const snapshot = snapshots.get(info.id) ?? null
          const size = snapshot ? { cols: snapshot.cols, rows: snapshot.rows } : undefined
          if (size) givenSizes.set(info.id, size)
          const sessionTerminal = openTerminal(info.id, info.projectRoot, size)
          // What its programs reported up to its snapshot, which the reports after it add to.
          if (snapshot?.programStatus)
            sessionTerminal.programStatus.takeOver(snapshot.programStatus)
          if (info.status === 'exited') setTerminalInputEnabled(sessionTerminal, false)
        }
        set((state) => {
          const taken = open.map((info) =>
            fromInfo(
              info,
              state.savedSessions.find((saved) => saved.id === info.savedSessionId),
              snapshots.get(info.id),
            ),
          )
          const own = asMade(taken.filter(isOwnSession), state.savedSessions)
          return {
            sessions: [...state.sessions, ...taken],
            layouts: withSessionTabs(state.layouts, own, keptSessionTabs ?? own.map(tabKey)),
          }
        })
        for (const info of open) hydrate(info, snapshots.get(info.id) ?? null)
      }

      const takeIn = (infos: readonly SessionInfo[]): Promise<void> =>
        restoreSessions(infos).catch((error: unknown) =>
          console.error('Could not take in the sessions:', error),
        )

      /** Settles once the sessions of this computer's host so far are in the window. */
      let restored: Promise<unknown> = Promise.resolve()
      const restore = (infos: readonly SessionInfo[]) => {
        restored = Promise.all([restored, takeIn(infos)])
      }

      /**
       * Brings up to date the sessions of another computer that the window
       * kept while the connection to it was down, as it is back: each
       * terminal starts again from what that computer kept of its screen,
       * at its size, then takes what arrived since, each once, and then
       * fills its area again, which has the session's program draw itself
       * anew if the sizes differ.
       */
      const resyncSessions = async (infos: readonly SessionInfo[]) => {
        const kept = infos.filter(
          (info) =>
            !restoringSessions.has(info.id) &&
            terminals.has(info.id) &&
            findSession(info.id) !== undefined,
        )
        if (kept.length === 0) return
        for (const info of kept) restoringSessions.add(info.id)
        const snapshots = await readSnapshots(kept)
        for (const info of kept) {
          const sessionTerminal = terminals.get(info.id)
          if (
            closedWhileRestoring.has(info.id) ||
            sessionTerminal === undefined ||
            findSession(info.id) === undefined
          ) {
            forgetRestoring(info.id)
            continue
          }
          const snapshot = snapshots.get(info.id) ?? null
          if (snapshot !== null) {
            const size = { cols: snapshot.cols, rows: snapshot.rows }
            givenSizes.set(info.id, size)
            sessionTerminal.terminal.reset()
            resizeTerminal(sessionTerminal.terminal, size)
            if (snapshot.programStatus) {
              sessionTerminal.programStatus.takeOver(snapshot.programStatus)
            }
          }
          takeSessionUpdate(info)
          // The computer counts this window's again, if a pane shows it.
          hydrate(info, snapshot, () => fitShownTerminal(info.id, true))
        }
      }

      api.onSessionsRestored(restore)
      // Started by another window.
      api.onSessionsAdded((infos) => void takeIn(infos))
      api.onSessionsReconnected((infos) => {
        void resyncSessions(infos).catch((error: unknown) =>
          console.error('Could not bring the sessions up to date:', error),
        )
      })
      // Closed elsewhere: from another computer's window, or by Hoot, as
      // when the agent it ran was uninstalled. Those the window closed are
      // gone from it already.
      api.onSessionClosed((id) => {
        if (restoringSessions.has(id)) closedWhileRestoring.add(id)
        if (findSession(id)) removeSessions([id])
        else givenSizes.delete(id)
      })
      // A pane showing the session gives its terminal no more than this.
      api.onSessionResized((id, cols, rows) => {
        givenSizes.set(id, { cols, rows })
        const sessionTerminal = terminals.get(id)
        if (sessionTerminal?.terminal.element?.isConnected) fitShownTerminal(id)
        else if (sessionTerminal) resizeTerminal(sessionTerminal.terminal, { cols, rows })
      })
      // Renamed elsewhere, or by this window.
      api.onSessionRenamed((id, customName) => {
        const session = findSession(id)
        if (!session || session.customName === customName) return
        set((state) => ({ sessions: updateSession(state.sessions, id, { customName }) }))
      })
      api.onSessionCommand((command) => get().runMenuCommand(command))
      let savedSessionsRead = false
      api.onSavedSessionsChanged((sessions) => {
        savedSessionsRead = true
        applySavedSessions(sessions)
      })
      let archivedSessionsRead = false
      api.onArchivedSessionsChanged((sessions) => {
        archivedSessionsRead = true
        applyArchivedSessions(sessions)
      })
      api.onShowSettingsRequested(() => get().showSettings())
      api.onShowAboutRequested(() => get().showSettings('about'))
      api.onConfirmQuit((runningSessions, reason, agentOperations) =>
        set({ quitConfirmation: { runningSessions, reason, agentOperations } }),
      )
      api.onUpdateStatusChanged(({ state, check }) => set({ update: state, updateCheck: check }))
      api.onUpdateFailed((message) => {
        toast.error(messages().updates.couldNotUpdate, { description: message })
      })
      // Set as soon as it arrives, not with the reads below: a change
      // reported after it is newer, and must not be overwritten by it.
      void api
        .getUpdateStatus()
        .then(({ state, check }) => set({ update: state, updateCheck: check }))
      void api.getAppInfo().then((appInfo) => set({ appInfo }))
      api.onSessionHostStatusChanged((sessionHost) => set({ sessionHost }))
      void api
        .getSessionHostStatus()
        .then((sessionHost) => set((state) => ({ sessionHost: state.sessionHost ?? sessionHost })))
      api.onAddProjectRequested(() => void get().addProject())
      // Changes reported while the list is read are newer than the list.
      const changedWorktrees = new Set<string>()
      api.onWorktreesChanged((root, worktrees) => {
        changedWorktrees.add(root)
        applyWorktrees(root, worktrees)
      })
      // Before the worktrees show without them.
      api.onWorktreesRemoved((_root, paths) => {
        forgetWorktrees(paths)
        // The sessions in them that ended go with them.
        for (const path of paths) closeEndedSessionsIn(path)
      })
      // Changes reported while the list is read are newer than the list.
      const changedFolders = new Set<string>()
      api.onProjectFolderChanged((root, folder) => {
        changedFolders.add(root)
        applyProjectFolder(root, folder)
      })
      void api.listProjectFolders().then(
        (folders) => {
          for (const [root, folder] of Object.entries(folders)) {
            if (!changedFolders.has(root)) applyProjectFolder(root, folder)
          }
        },
        (error: unknown) => console.error("Could not read the projects' folders:", error),
      )
      // Read in the background: listing worktrees waits for Git, the projects do not.
      void api.listWorktrees().then(
        (worktrees) => {
          for (const [root, list] of Object.entries(worktrees)) {
            if (!changedWorktrees.has(root)) applyWorktrees(root, list)
          }
          set({ worktreesListed: true })
        },
        (error: unknown) => console.error('Could not list the worktrees:', error),
      )

      const [projects, sessions, launchSettings, savedSessions, archivedSessions] =
        await Promise.all([
          api.listProjects(),
          api.listSessions(),
          api.getLaunchSettings(),
          api.listSavedSessions(),
          api.listArchivedSessions(),
        ])
      // A setting changed while this was read is reported by the change event, which is newer.
      set((state) => ({ launchSettings: state.launchSettings ?? launchSettings }))
      if (!savedSessionsRead) applySavedSessions(savedSessions)
      if (!archivedSessionsRead) applyArchivedSessions(archivedSessions)
      applyProjects(projects)
      // After a reload or restart: every session still alive in the
      // background terminal host, or that ended while no window showed it.
      restore(sessions.filter(isOwnSession))
      // Those of the other computers, which are never shown by themselves,
      // keep the window from nothing meanwhile.
      void takeIn(sessions.filter((session) => !isOwnSession(session)))
      listing = false
      // What arrived for sessions the list does not have, which are gone.
      for (const id of heldEvents.keys()) if (!restoringSessions.has(id)) heldEvents.delete(id)
      await restored
      set({ opened: true })
      showFirstPage()
      // The Markdown files Hoot is asked to open, as from Finder, each in a
      // tab among the sessions of its folder, or of the row shown: those asked
      // for before the window could open them, then each as it comes.
      const openRequested = ({ folder, entry }: FileOpenRequest) =>
        get().openFile(folder ?? folderForLooseFile(), entry, { focus: true })
      api.onFileOpenRequested(openRequested)
      for (const request of await api.takeFileOpenRequests()) openRequested(request)
      const tools = await api.getTools()
      set({ tools })
    },

    addProject() {
      set({ creatingProject: true })
      return new Promise((resolve) => creatingProjectEnds.push(resolve))
    },

    closeCreateProject(result) {
      if (result !== undefined) {
        const { project } = result
        const { projects, showSidebarProject } = get()
        if (!projects.some(({ id }) => id === project.id)) applyProjects([...projects, project])
        // It shows, also while Chats or Issues was chosen.
        showSidebarProject(project.root)
        if (result.kind === 'duplicate') toast.info(messages().projects.duplicate)
      }
      set({ creatingProject: false })
      for (const resolve of creatingProjectEnds.splice(0)) resolve()
    },

    startEditingProject(root) {
      set({ editingProject: root })
    },

    finishEditingProject(edited) {
      const { editingProject } = get()
      if (editingProject !== null && edited !== null) {
        api.editProject(editingProject, edited.name, edited.icon)
      }
      set({ editingProject: null })
    },

    async removeProject(root) {
      const result = await api.removeProject(root)
      if (!result.ok) {
        toast.error(messages().projects.couldNotRemove, { description: result.message })
        return
      }
      applyProjects(get().projects.filter((project) => project.root !== root))
    },

    moveProject(root, place) {
      const { projects } = get()
      const from = projects.findIndex((project) => project.root === root)
      const to = projects.findIndex((project) => project.root === place)
      const moved = projects[from]
      if (moved === undefined || to === -1 || from === to) return
      // The project shown stays shown, also one that is only for being the first.
      const shown = shownProject(get())
      if (shown !== null) noteSidebarProject(shown.root)
      const reordered = projects.toSpliced(from, 1).toSpliced(to, 0, moved)
      set({ projects: reordered })
      api.reorderProjects(reordered.map((project) => project.id))
    },

    enterAgentsPage() {
      api.enterAgentsPage()
    },

    detectAgents() {
      api.detectAgents()
    },

    installAgent(id, route) {
      api.installAgent(id, route)
    },

    updateAgent(id) {
      api.updateAgent(id)
    },

    updateAllAgents() {
      api.updateAllAgents()
    },

    setAgentFollow(id, follow) {
      api.setAgentFollow(id, follow)
    },

    restoreAgent(id) {
      api.restoreAgent(id)
    },

    uninstallAgent(id, path) {
      api.uninstallAgent(id, path)
    },

    retryAgentOperation(id) {
      api.retryAgentOperation(id)
    },

    cancelAgentOperation(id) {
      api.cancelAgentOperation(id)
    },

    setDefaultAgent(id) {
      const launchSettings = withDefaultAgent(get().launchSettings, id)
      if (launchSettings !== null) set({ launchSettings })
      api.setDefaultAgent(id)
    },

    setYoloMode(on) {
      const launchSettings = withYoloMode(get().launchSettings, on)
      if (launchSettings !== null) set({ launchSettings })
      api.setYoloMode(on)
    },

    setHarnessOrder(order) {
      const next = normalizeHarnessOrder(order)
      const launchSettings = withHarnessOrder(get().launchSettings, next)
      if (launchSettings !== null) set({ launchSettings })
      api.setHarnessOrder(next)
    },

    addProvider(provider) {
      return api
        .addProvider(provider)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
    },

    updateProvider(id, change) {
      return api
        .updateProvider(id, change)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
    },

    removeProvider(id) {
      return api
        .removeProvider(id)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
    },

    makeAgent(agent) {
      return api
        .makeAgent(agent)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
    },

    changeAgent(id, change) {
      // Shown at once; the main process reports the agents as they are kept.
      set((state) =>
        state.providers === null
          ? {}
          : {
              providers: {
                ...state.providers,
                agents: state.providers.agents.map((agent) =>
                  agent.id === id ? withAgentChange(agent, change) : agent,
                ),
              },
            },
      )
      api.changeAgent(id, change)
    },

    deleteAgent(id) {
      set((state) =>
        state.providers === null
          ? {}
          : {
              providers: {
                ...state.providers,
                agents: state.providers.agents.filter((agent) => agent.id !== id),
              },
            },
      )
      api.deleteAgent(id)
    },

    openSavedSession(id, { show = true } = {}) {
      const saved = get().savedSessions.find((candidate) => candidate.id === id)
      if (!saved) return
      const running = get().sessions.find(
        (session) => session.savedSessionId === id && isSessionRunning(session),
      )
      if (running) {
        // A session that is running only shows its page, without another process.
        if (show) showPage(sessionPage(running.id))
        return
      }
      if (refusedWhileDeleting(saved.worktreePath, messages().sessions.couldNotOpen)) return
      // Hoot starts nothing in a worktree or project folder that is gone, and
      // says why; the session stays below its row. One that went since Hoot
      // last looked does not start either: the main process says why then.
      if (saved.worktreePath === null) {
        if (get().projectFolders[saved.projectRoot]?.missing === true) {
          toast.error(messages().sessions.couldNotOpen, {
            description: messages().projects.folderMissing(saved.projectRoot),
          })
          return
        }
      } else {
        const worktree = projectWorktreeRows(get(), saved.projectRoot).find(
          (row) => row.path === saved.worktreePath,
        )
        if (worktree?.missing === true) {
          toast.error(messages().sessions.couldNotOpen, {
            description: messages().worktrees.folderMissingAt(saved.worktreePath),
          })
          return
        }
      }
      // An agent that ended unexpectedly leaves its page with the last output
      // and a Resume button; continuing it starts a new session.
      const ended = get().sessions.find((session) => session.savedSessionId === id)
      if (ended) {
        void api.closeSession(ended.id)
        // Its page goes with it, as a closed session's does, so that going
        // back does not show the page of a session that is no longer there.
        const endedPages = new Set([ended.id])
        set((state) => ({
          sessions: state.sessions.filter((session) => session.id !== ended.id),
          history: forget(state.history, (page) => pageIn(page, endedPages)),
        }))
        setTimeout(() => disposeTerminal(ended.id), 0)
      }
      // Continuing the session, it takes the place of the tab of the one that ended.
      addSession(
        saved.projectRoot,
        saved.toolId,
        saved.worktreePath,
        null,
        show,
        saved,
        ended?.createdAt,
      )
    },

    resumeSavedSession(id, options) {
      get().openSavedSession(id, options)
    },

    async newWorktreeSession(projectRoot, worktreePath, agentId) {
      if (refusedWhileDeleting(worktreePath, messages().common.couldNotStartSession)) return
      let id: string
      if (isRemotePath(projectRoot)) {
        // One of the agents of the other computer, as its menus list them.
        if (agentId === undefined) return
        id = agentId
      } else {
        const { tools, providers, launchSettings } = get()
        if (agentsChecking(tools, get().providers)) return
        const agent = chatAgent(tools, providers, launchSettings, agentId ?? null)
        if (agent === null || (agentId !== undefined && agent.id !== agentId)) {
          toast.error(messages().common.couldNotStartSession, {
            description: messages().common.setUpAgentFirst,
          })
          get().showSettings('agents')
          return
        }
        id = agent.id
      }
      const result = await api
        .createSavedSession(projectRoot, worktreePath, id)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error(messages().common.couldNotStartSession, { description: result.message })
        return
      }
      // The change event may have shown it already.
      set((state) => ({
        savedSessions: state.savedSessions.some((saved) => saved.id === result.session.id)
          ? state.savedSessions
          : [...state.savedSessions, result.session].toSorted((a, b) => a.createdAt - b.createdAt),
      }))
      get().openSavedSession(result.session.id)
    },

    newTerminalSession(projectRoot, worktreePath) {
      if (refusedWhileDeleting(worktreePath, messages().common.couldNotStartSession)) return
      addSession(projectRoot, 'shell', worktreePath)
    },

    async mergeWorktree(projectRoot, worktreePath, agentId, { show = true } = {}) {
      const name = worktreeName(projectRoot, worktreePath)
      if (refusedWhileDeleting(worktreePath, messages().worktrees.couldNotMerge(name))) return
      await mergeNow(projectRoot, worktreePath, agentId, show)
    },

    async deleteWorktree(projectRoot, worktreePath, verb = 'delete') {
      if (get().worktreeDeletion !== null || isBeingDeleted(get(), worktreePath)) return
      await whileDeleting(projectRoot, worktreePath, async () => {
        const losses = await api
          .worktreeLosses(projectRoot, worktreePath)
          .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
        if (!losses.ok) {
          failToDeleteWorktree(worktreeName(projectRoot, worktreePath), verb, losses.message)
          return
        }
        const deletion = { projectRoot, path: worktreePath, verb }
        if (losses.losesWork) set({ worktreeDeletion: deletion })
        else await deleteNow(deletion, false)
      })
    },

    openCreatedSession(session, { show = true } = {}) {
      if (!show) {
        startUnseen(session)
        return
      }
      set((state) => ({
        savedSessions: state.savedSessions.some((saved) => saved.id === session.id)
          ? state.savedSessions
          : [...state.savedSessions, session].toSorted((a, b) => a.createdAt - b.createdAt),
      }))
      get().openSavedSession(session.id)
    },

    closeSavedSession(id) {
      const open = get().sessions.find((session) => session.savedSessionId === id)
      if (open) get().requestCloseSession(open.id)
    },

    startRenamingSavedSession(id) {
      if (get().savedSessions.some((saved) => saved.id === id)) {
        set({ renamingSavedSessionId: id })
      }
    },

    finishRenamingSavedSession(id, name) {
      set((state) => ({
        renamingSavedSessionId:
          state.renamingSavedSessionId === id ? null : state.renamingSavedSessionId,
        savedSessions:
          name === null
            ? state.savedSessions
            : state.savedSessions.map((saved) =>
                saved.id === id ? { ...saved, customName: name === '' ? null : name } : saved,
              ),
        sessions:
          name === null
            ? state.sessions
            : state.sessions.map((session) =>
                session.savedSessionId === id
                  ? { ...session, customName: name === '' ? null : name }
                  : session,
              ),
      }))
      if (name !== null) api.renameSavedSession(id, name)
    },

    async archiveSession(id) {
      const record = get().savedSessions.find((saved) => saved.id === id)
      if (record === undefined || archiving.has(id)) return
      // The main process ends a running agent before it archives it.
      const answer = api
        .archiveSession(id)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      archiving.set(id, answer)
      // Meanwhile it is out of the sidebar, and its sessions out of the
      // window, as closing them takes them out.
      const open = get().sessions.filter((session) => session.savedSessionId === id)
      if (open.length > 0) removeSessions(open.map((session) => session.id))
      set((state) => ({
        savedSessions: state.savedSessions.filter((saved) => saved.id !== id),
      }))
      // One that got a message is archived, which the toast says at once. One
      // that got none may go as its agent ends, as on closing it, with
      // nothing to bring back: the main process tells.
      const shown = record.hasMessages ? toastArchived(id) : null
      const result = await answer
      archiving.delete(id)
      if (result.ok && result.archived) {
        if (shown === null) toastArchived(id)
        return
      }
      if (shown !== null) toast.dismiss(shown)
      if (result.ok) return
      toast.error(messages().archive.couldNotArchive, { description: result.message })
      // It stays as the main process has it.
      void Promise.all([api.listSavedSessions(), api.listArchivedSessions()]).then(
        ([savedSessions, archivedSessions]) => {
          applySavedSessions(savedSessions)
          applyArchivedSessions(archivedSessions)
        },
        (error: unknown) => console.error('Could not list the saved sessions:', error),
      )
    },

    async unarchiveSession(id) {
      // One being archived comes back once it is.
      await archiving.get(id)
      const result = await api
        .unarchiveSession(id)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error(messages().archive.couldNotUnarchive, { description: result.message })
      }
      return result.ok
    },

    requestDeleteArchivedSession(id) {
      const { archivedSessions, sessionDeletion } = get()
      if (sessionDeletion !== null) return
      if (!archivedSessions.some((entry) => entry.id === id)) return
      set({ sessionDeletion: id })
    },

    async answerDeleteSession(confirmed) {
      const id = get().sessionDeletion
      if (id === null) return
      set({ sessionDeletion: null })
      if (!confirmed) return
      if (!get().archivedSessions.some((entry) => entry.id === id)) return
      deletingArchived.add(id)
      set((state) => ({
        archivedSessions: state.archivedSessions.filter((entry) => entry.id !== id),
      }))
      const result = await api
        .deleteSavedSession(id)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      deletingArchived.delete(id)
      if (result.ok) return
      toast.error(messages().archive.couldNotDelete, { description: result.message })
      // It stays as the main process has it.
      void api
        .listArchivedSessions()
        .then(applyArchivedSessions, (error: unknown) =>
          console.error('Could not list the archived sessions:', error),
        )
    },

    startSessionForAgent(issueId, prompt) {
      return openIssueSession(issueId, prompt)
    },

    async sendIssueToAgent(issueId, agentId, { show = true, auto = false } = {}) {
      // Clicking again while a worktree is being created for this issue does nothing.
      if (get().sendingIssues.includes(issueId)) return false
      // Another computer's issue goes to an agent there.
      const computer = remoteComputerOf(issueId)
      if (computer === undefined) return false
      if (computer !== null) {
        if (!computer.agents?.some((agent) => agent.id === agentId)) return false
      } else {
        const { tools, providers } = get()
        if (agentsChecking(tools, providers)) return false
        if (!usableChatAgents(tools, providers).some((agent) => agent.id === agentId)) {
          // Started by itself, it leaves the user where they are.
          if (auto) {
            toast.error(messages().issues.couldNotStart(issueIdentifier(issueId)), {
              description: messages().issues.queuedAgentUnusable,
            })
            return false
          }
          toast.error(messages().common.couldNotStartSession, {
            description: messages().common.setUpAgentFirst,
          })
          get().showSettings('agents')
          return false
        }
      }
      setSending(issueId, true)
      try {
        // Save pending edits before sending the issue.
        for (const flush of issueEditorFlushes) flush()
        await get().whenIssueSaved(issueId)
        const issue = findIssue(issueId)
        if (!issue) return false
        const root = projectRootOf(get().projects, issue.projectId)
        if (root === null) {
          toast.error(messages().issues.couldNotSend(issueIdentifier(issueId)), {
            description: messages().issues.setProjectFirst,
          })
          return false
        }
        const result = await api
          .sendIssueToAgent(root, issueId, agentId)
          .catch((error: unknown) => ({
            ok: false as const,
            reason: 'failed' as const,
            message: errorMessage(error),
          }))
        if (!result.ok) {
          failToCreateIssueWorktree(issueId, result)
          return false
        }
        // Its agent has it now, wherever it was sent from: Hoot took it out
        // of the queue, once its worktree showed, and put it in progress, as
        // the window does where another computer's Hoot left that undone.
        // Unless its project left the list meanwhile.
        if (projectRootOf(get().projects, issue.projectId) !== root) return true
        if (result.warning) warnAboutWorktree(result.warning)
        const latest = findIssue(issueId)
        const status = latest && statusOnceStarted(latest.status)
        if (latest && status && status !== latest.status) {
          get().updateIssue(latest.id, { status })
        }
        if (typeof show === 'function' ? show() : show) get().openCreatedSession(result.session)
        else startUnseen(result.session)
        return true
      } finally {
        setSending(issueId, false)
      }
    },

    async launchSession(id, cols, rows) {
      const session = findSession(id)
      if (!session || session.status !== 'starting') {
        return { ok: false, message: 'The session was closed before it started.' }
      }
      // Once, whether its terminal view or hoot's request starts it.
      if (launchesRequested.has(id)) return { ok: false, message: 'The session is starting.' }
      launchesRequested.add(id)
      const forHoot = hootLaunches.has(id)
      const prompt = hootLaunches.get(id) ?? null
      hootLaunches.delete(id)
      const result = await api.startSession({
        id,
        projectRoot: session.projectRoot,
        worktreePath: session.worktreePath,
        ...(session.savedSessionId === null ? {} : { savedSessionId: session.savedSessionId }),
        toolId: session.toolId,
        ...(session.agentId === null ? {} : { agentId: session.agentId }),
        issueId: session.issueId,
        ...(prompt === null ? {} : { prompt }),
        cols,
        rows,
      })
      // Work on the issue has started: one to do is in progress now.
      if (result.ok && session.issueId !== null) {
        const issue = findIssue(session.issueId)
        const status = issue && statusOnceStarted(issue.status)
        if (issue && status && status !== issue.status) get().updateIssue(issue.id, { status })
      }
      const started = findSession(id)
      // Closed while it was starting. Its process may have started after the
      // main process was told to close it: it ends now.
      if (!started) {
        if (!result.ok) return { ok: false, message: result.message }
        void api.closeSession(id)
        return { ok: true }
      }
      if (result.ok) {
        // Session events may already have moved the session on (it can exit right away).
        if (started.status === 'starting') {
          set((state) => ({
            sessions: updateSession(state.sessions, id, {
              status: result.session.status,
              exit: result.session.exit,
              ...afterStarted(started, result.session.sentFirstMessage),
            }),
          }))
        }
        // Its computer counts the pane showing it from now on: what it was
        // told while the process was starting did not reach the process.
        fitShownTerminal(id, true)
        return { ok: true }
      }
      // hoot, which asked for it, says why.
      if (!forHoot) {
        const { couldNotStart, couldNotStartTerminal } = messages().sessions
        toast.error(
          session.toolId === 'shell'
            ? couldNotStartTerminal
            : couldNotStart(getTool(session.toolId).label),
          { description: result.message },
        )
      }
      removeSessions([id])
      return { ok: false, message: result.message }
    },

    selectSession(id) {
      if (findSession(id)) showPage(sessionPage(id))
    },

    selectTab(strip, tab, focus = true) {
      const page = tabPage(get(), strip, tab)
      if (page !== null) showPage(page, focus)
    },

    focusPane(strip, paneId) {
      const layout = layoutIn(get(), strip)
      const pane = layout?.panes[paneId]
      if (layout === null || pane === undefined) return
      const page = pane.active === null ? null : tabPage(get(), strip, pane.active)
      if (page !== null) showPage(page)
      else
        set((state) => ({ layouts: withLayout(state.layouts, strip, focusPaneIn(layout, paneId)) }))
    },

    moveTab(strip, tab, paneId, index) {
      const layout = layoutIn(get(), strip)
      const from = layout === null ? null : paneOf(layout, tab)
      if (layout === null || from === null) return
      set((state) => ({
        layouts: withLayout(state.layouts, strip, placeTab(layout, tab, paneId, index)),
      }))
      get().selectTab(strip, tab)
      if (from !== paneId) focusMovedEditor(tab)
    },

    splitWithTab(strip, tab, paneId, side) {
      const layout = layoutIn(get(), strip)
      const from = layout === null ? null : paneOf(layout, tab)
      if (layout === null || from === null || layout.panes[paneId] === undefined) return
      // A pane's only tab does not leave it for a pane split off it.
      if (from === paneId && layout.panes[paneId]!.tabs.length === 1) return
      const added = newPaneId()
      const split = placeTab(splitPane(layout, paneId, side, added), tab, added)
      set((state) => ({ layouts: withLayout(state.layouts, strip, split) }))
      get().selectTab(strip, tab)
      focusMovedEditor(tab)
    },

    closeTab(strip, tab) {
      const target = tabTarget(tab)
      if (target.kind === 'file') {
        void useFilesStore.getState().closeTab(target.folder, target.path)
        return
      }
      if (target.kind === 'browser') {
        useBrowserStore.getState().close(target.id)
        return
      }
      const page = tabPage(get(), strip, tab)
      if (page?.kind === 'new-tab' && !newTabCloses(get(), page)) return
      closePageTab(strip, tab)
    },

    renameFileTabs(key, renames) {
      const folder = useFilesStore.getState().folders[key]?.folder
      if (folder === undefined) return
      const strip = tabStrip(folder)
      const renamedTab = (tab: PaneTab): PaneTab => {
        const target = tabTarget(tab)
        const to =
          target.kind === 'file' && target.folder === key ? renames.get(target.path) : undefined
        return to === undefined ? tab : fileTab(key, to)
      }
      const renamedPage = (page: Page): Page => {
        const to =
          page.kind === 'file' && folderKey(page.folder) === key
            ? renames.get(page.path)
            : undefined
        return to === undefined ? page : filePage(folder, to)
      }
      // The window's own first, so that the files' new paths find their tabs.
      set((state) => {
        const layout = state.layouts[strip]
        return {
          layouts:
            layout === undefined
              ? state.layouts
              : withLayout(state.layouts, strip, renameTabs(layout, renamedTab)),
          history: { ...state.history, entries: state.history.entries.map(renamedPage) },
          currentPage: state.currentPage === null ? null : renamedPage(state.currentPage),
        }
      })
      useFilesStore.getState().renameTabs(key, renames)
    },

    openFile(folder, path, { focus, paneId }) {
      if (path === '' || isFolderPath(path)) return
      const strip = tabStrip(folder)
      const key = folderKey(folder)
      const tab = fileTab(key, path)
      const files = useFilesStore.getState().folders[key]
      const isOpen = files?.tabs.some((candidate) => candidate.path === path) === true
      const before = layoutIn(get(), strip)
      const from = isOpen && before !== null ? paneOf(before, tab) : null
      const rowWith = (state: AppState): PaneLayout => {
        const layout = layoutIn(state, strip)
        if (layout !== null && paneId !== undefined && layout.panes[paneId] !== undefined) {
          return openTab(layout, tab, paneId)
        }
        // A file open in a pane shows there.
        if (layout !== null && from !== null) return activateTab(layout, tab)
        return withTabBeside(state, strip, tab)
      }
      set((state) => ({ layouts: withLayout(state.layouts, strip, rowWith(state)) }))
      showPage(filePage(folder, path), focus)
      useFilesStore.getState().openFile(folder, path)
      const layout = layoutIn(get(), strip)
      const moved = from !== null && layout !== null && paneOf(layout, tab) !== from
      if (focus && moved) focusMovedEditor(tab)
    },

    startOpeningFile(folder, paneId) {
      set({ openingFile: { folder, paneId } })
    },

    finishOpeningFile(path) {
      const { openingFile } = get()
      set({ openingFile: null })
      if (openingFile === null || path === null) return
      const { folder, paneId } = openingFile
      get().openFile(folder, path, { focus: true, paneId })
    },

    openPage(folder, url) {
      const open = openAt(folder, url)
      if (open !== undefined) get().selectTab(tabStrip(folder), browserTab(open.id))
      else get().openBrowser(folder, url, { focus: true })
    },

    openBesideSession(sessionId, url) {
      const session = findSession(sessionId)
      if (session === undefined) return null
      const strip = tabStrip(session)
      const browser = useBrowserStore.getState()
      const open = openAt(session, url)
      if (open !== undefined) {
        browser.use(open.id)
        return { id: open.id, opened: false, paneId: null }
      }
      const id = browser.open(sessionFolder(session), url)
      const tab = browserTab(id)
      let paneId: string | null = null
      set((state) => {
        const layout = layoutIn(state, strip)
        if (layout === null) {
          paneId = newPaneId()
          return {
            layouts: withLayout(state.layouts, strip, placeTab(newLayout(paneId), tab, paneId)),
          }
        }
        const own = paneOf(layout, sessionTab(tabKey(session)))
        paneId =
          own === null
            ? focusedPane(layout)
            : (neighborPane(layout, own, 'right') ?? neighborPane(layout, own, 'left') ?? own)
        return {
          layouts: withLayout(
            state.layouts,
            strip,
            placeTab(layout, tab, paneId, undefined, false),
          ),
        }
      })
      return { id, opened: true, paneId }
    },

    openBrowser(folder, url, { focus }) {
      const strip = tabStrip(folder)
      const id = useBrowserStore.getState().open(folder, url)
      // An extension opened it, such as one the user just turned on there.
      if (isSettingsPage(get().currentPage)) return id
      set((state) => ({
        layouts: withLayout(state.layouts, strip, withTabBeside(state, strip, browserTab(id))),
      }))
      showPage(browserPage(strip, id), focus)
      return id
    },

    openNewTab(folder, paneId) {
      const strip = tabStrip(folder)
      const page = anotherNewTab(folder)
      const tab = newTabTab(page.id, folder.projectRoot)
      set((state) => {
        const layout = layoutIn(state, strip) ?? newLayout(newPaneId())
        const isThere = paneId !== undefined && layout.panes[paneId] !== undefined
        const row = openTab(layout, tab, isThere ? paneId : focusedPane(layout))
        return { layouts: withLayout(state.layouts, strip, row) }
      })
      showPage(page)
    },

    splitFocusedPane(side) {
      const row = currentRow()
      const folder = pageFolder(get(), get().currentPage)
      // In the row of no folder, nothing opens but files, from outside.
      if (row === null || folder === null) return
      const { strip, layout } = row
      const paneId = newPaneId()
      const page = anotherNewTab(folder)
      const tab = newTabTab(page.id, folder.projectRoot)
      const split = openTab(splitPane(layout, focusedPane(layout), side, paneId), tab, paneId)
      set((state) => ({ layouts: withLayout(state.layouts, strip, split) }))
      showPage(page)
    },

    async startInPane(strip, paneId, start) {
      const target = { strip, paneId }
      placement = target
      try {
        await start()
      } finally {
        if (placement === target) placement = null
      }
    },

    resizePanes(strip, path, sizes) {
      const layout = layoutIn(get(), strip)
      if (layout === null) return
      set((state) => ({
        layouts: withLayout(state.layouts, strip, resizeSplit(layout, path, sizes)),
      }))
    },

    equalizePanes(strip, path) {
      const layout = layoutIn(get(), strip)
      if (layout === null) return
      set((state) => ({ layouts: withLayout(state.layouts, strip, equalize(layout, path)) }))
    },

    setPaneResizing(resizing) {
      set({ paneResizing: resizing })
    },

    setTaskSession(id) {
      set({ taskSessionId: id })
    },

    runShortcut(shortcut) {
      switch (shortcut.kind) {
        case 'select':
          selectAt(shortcut.index)
          break
        case 'next':
          selectRelative(1)
          break
        case 'previous':
          selectRelative(-1)
          break
        case 'back':
          stepHistory(-1)
          break
        case 'forward':
          stepHistory(1)
          break
        case 'close':
          closeCurrent()
          break
        case 'settings':
          get().showSettings()
          break
        case 'files':
          useFilesStore.getState().togglePanel()
          break
        case 'new-tab':
          openNewTabHere()
          break
        case 'split':
          get().splitFocusedPane(shortcut.side)
          break
        case 'focus-pane':
          focusNeighbor(shortcut.direction)
          break
        case 'move-divider':
          moveDivider(shortcut.direction)
          break
        case 'equalize-panes':
          equalizeShown()
          break
        case 'zoom-pane':
          toggleZoomShown()
          break
      }
    },

    runMenuCommand(command) {
      switch (command) {
        case 'close-current':
          closeCurrent()
          break
        case 'select-next':
          selectRelative(1)
          break
        case 'select-previous':
          selectRelative(-1)
          break
        case 'back':
          stepHistory(-1)
          break
        case 'forward':
          stepHistory(1)
          break
        case 'new-tab':
          openNewTabHere()
          break
        case 'split-right':
          get().splitFocusedPane('right')
          break
        case 'split-down':
          get().splitFocusedPane('bottom')
          break
        case 'select-split-left':
          focusNeighbor('left')
          break
        case 'select-split-right':
          focusNeighbor('right')
          break
        case 'select-split-up':
          focusNeighbor('up')
          break
        case 'select-split-down':
          focusNeighbor('down')
          break
        case 'move-divider-left':
          moveDivider('left')
          break
        case 'move-divider-right':
          moveDivider('right')
          break
        case 'move-divider-up':
          moveDivider('up')
          break
        case 'move-divider-down':
          moveDivider('down')
          break
        case 'equalize-splits':
          equalizeShown()
          break
        case 'toggle-split-zoom':
          toggleZoomShown()
          break
      }
    },

    goBack() {
      stepHistory(-1)
    },

    goForward() {
      stepHistory(1)
    },

    showSettings(section) {
      if (section) set({ settingsSection: section })
      if (isSettingsPage(get().currentPage)) return
      blurBeforeSettings()
      showPage(settingsPage)
    },

    selectSettingsSection(section) {
      set({ settingsSection: section })
    },

    leaveSettings() {
      const { currentPage, history } = get()
      if (!isSettingsPage(currentPage)) return
      if (canStep(history, -1)) {
        stepHistory(-1)
        return
      }
      // Opened before the window showed any other page.
      set((state) => showingEntry(state, forget(state.history, isSettingsPage)))
      followCurrentPage()
    },

    setAppearance(appearance) {
      if (appearance === get().appearance) return
      set({ appearance })
      api.setAppearance(appearance)
    },

    showTasks() {
      const project = shownProject(get())
      if (project === null) return
      leaveTaskForm(project.root)
      get().showProjectPage(project.root, 'tasks')
    },

    showNewTask() {
      const project = shownProject(get())
      if (project === null) return
      showBesideTasks(project.root, 'new')
      get().showProjectPage(project.root, 'tasks')
    },

    showScheduled() {
      const project = shownProject(get())
      if (project === null) return
      showScheduledTask(project.root, undefined)
      get().showProjectPage(project.root, 'scheduled')
    },

    showProjectPage(root, kind) {
      const folder = pageFolder(get(), pageOfProject(get(), root)) ?? rowFolder(root, root)
      showPage(projectPage(folder, kind))
    },

    showChanges(projectRoot, worktreePath) {
      if (!changesOpen(projectRoot, worktreePath)) resetChangesView(worktreePath)
      showPage(changesPage(projectRoot, worktreePath))
    },

    addIssue(issue) {
      return saveNewIssue(issue)
    },

    updateIssue(issueId, changes) {
      const issue = findIssue(issueId)
      if (!issue) return
      set((state) => ({ issues: withIssue(state.issues, withChanges(issue, changes)) }))
      unsavedChanges.set(issueId, { ...unsavedChanges.get(issueId), ...changes })
      if (!savings.has(issueId)) savings.set(issueId, saveIssue(issueId))
    },

    whenIssueSaved(issueId) {
      return savings.get(issueId) ?? Promise.resolve()
    },

    setSidebarOpen(open) {
      const state = get()
      if (open === state.sidebarOpen || isSettingsPage(state.currentPage)) return
      set({ sidebarOpen: open })
      api.setSidebarOpen(open)
    },

    setSidebarWidth(width) {
      const within = sidebarWidthWithin(width)
      if (within === get().sidebarWidth) return
      set({ sidebarWidth: within })
      api.setSidebarWidth(within)
    },

    setSidebarResizing(resizing) {
      set({ sidebarResizing: resizing })
    },

    setSidebarEdgeDragging(dragging) {
      set({ sidebarEdgeDragging: dragging })
    },

    showSidebarProject(root) {
      noteSidebarProject(root)
      showPage(pageOfProject(get(), root))
    },

    showNewTab(root) {
      const layout = layoutIn(get(), root)
      const shown = layout === null ? null : shownTab(layout)
      const open = layout === null ? [] : layoutTabs(layout).filter(isNewTab)
      const tab = open.find((candidate) => candidate === shown) ?? open.at(-1)
      if (tab === undefined) get().openNewTab(rowFolder(root, root))
      else get().selectTab(root, tab)
    },

    hideProject(root) {
      const next = tabAfterHiding(tabsOfProjects(get()).tabs, root)
      if (next !== null) hideTabs([root], next.root)
    },

    hideOtherProjects(root) {
      const others = tabsOfProjects(get()).tabs.filter((tab) => tab.root !== root)
      hideTabs(
        others.map((tab) => tab.root),
        root,
      )
    },

    requestCloseSession(id) {
      void get().closeSession(id)
    },

    async closeSession(id) {
      if (!findSession(id)) return
      // Its page gives way at once, without waiting for its process to end.
      removeSessions([id])
      await api.closeSession(id)
    },

    async stopAllSessions() {
      const ids = ownSessionIds(get().sessions)
      if (ids.length > 0) removeSessions(ids)
      await api.stopAllSessions()
    },

    async restartSessionHost() {
      const ids = ownSessionIds(get().sessions)
      if (ids.length > 0) removeSessions(ids)
      await api.restartSessionHost()
    },

    startRenaming(id) {
      if (findSession(id)) set({ renamingSessionId: id })
    },

    finishRenaming(id, name) {
      const customName = name === '' ? null : name
      set((state) => ({
        renamingSessionId: state.renamingSessionId === id ? null : state.renamingSessionId,
        sessions:
          name === null ? state.sessions : updateSession(state.sessions, id, { customName }),
      }))
      if (name !== null) api.setSessionCustomName(id, customName)
    },

    answerQuit(confirmed) {
      set({ quitConfirmation: null })
      api.respondToQuit(confirmed)
    },

    installUpdate() {
      api.installUpdate()
    },

    checkForUpdates() {
      const { update, updateCheck } = get()
      // The look starts at once, as the page asking for it shows: the main
      // process says so a moment later, or that it did not start one.
      if (
        updateCheck !== null &&
        updateCheck.kind !== 'unsupported' &&
        (update.kind === 'none' || update.kind === 'available')
      ) {
        set({ updateCheck: { kind: 'checking' } })
      }
      api.checkForUpdates()
    },

    openNewWorktreeDialog(projectRoot, from = null) {
      if (refusedWhileDeleting(from?.path ?? null, messages().worktrees.couldNotCreate)) return
      const remote = parseRemotePath(projectRoot)
      if (remote !== null) {
        const computer = useRemoteStore
          .getState()
          .remote?.computers.find((candidate) => candidate.id === remote.computerId)
        if (!computer?.projects.some((project) => project.root === remote.path)) return
        // Until that computer has said which agents it has, nothing happens.
        if (computer.agents === null) return
        if (computer.agents.length === 0) {
          toast.error(messages().worktrees.couldNotCreate, {
            description: messages().sessions.setUpAgentOn(computer.name),
          })
          return
        }
        set({ newWorktree: { projectRoot, from } })
        return
      }
      if (!get().projects.some((project) => project.root === projectRoot)) return
      const { tools, providers } = get()
      // Until the first detection has finished, nothing happens.
      if (agentsChecking(tools, get().providers)) return
      if (usableChatAgents(tools, providers).length === 0) {
        toast.error(messages().worktrees.couldNotCreate, {
          description: messages().common.setUpAgentFirst,
        })
        get().showSettings('agents')
        return
      }
      set({ newWorktree: { projectRoot, from } })
    },

    closeNewWorktreeDialog() {
      set({ newWorktree: null })
    },
    async removeMissingWorktree(projectRoot, path) {
      if (get().worktreeRemoval !== null || isBeingDeleted(get(), path)) return
      // Its open sessions close first, once the user agrees.
      if (openSessionsOf(get(), projectRoot, path).length > 0) {
        set({ worktreeRemoval: { projectRoot, path } })
        return
      }
      await removeWorktree(projectRoot, path)
    },

    async answerRemoveWorktree(confirmed) {
      const removal = get().worktreeRemoval
      if (removal === null) return
      set({ worktreeRemoval: null })
      if (!confirmed || isBeingDeleted(get(), removal.path)) return
      showDeleting(removal.path)
      // Its open sessions leave the window at once, as closing them does: the
      // main process ends their processes before it removes the worktree.
      const open = openSessionsOf(get(), removal.projectRoot, removal.path)
      if (open.length > 0) removeSessions(open.map((session) => session.id))
      await removeWorktree(removal.projectRoot, removal.path)
    },

    async answerDeleteWorktree(confirmed) {
      const deletion = get().worktreeDeletion
      if (deletion === null) return
      set({ worktreeDeletion: null })
      if (!confirmed || isBeingDeleted(get(), deletion.path)) return
      await whileDeleting(deletion.projectRoot, deletion.path, () => deleteNow(deletion, true))
    },
  }
})

// A session whose program finished something while it was not viewed is
// done until the user views it: shown while the window is the active one.
useAppStore.subscribe((state) => {
  const viewed = viewedSessionIds(state)
  const read = state.sessions.filter((session) => session.unread && viewed.has(session.id))
  if (read.length === 0) return
  useAppStore.setState({
    sessions: read.reduce(
      (sessions, session) => updateSession(sessions, session.id, { unread: false }),
      state.sessions,
    ),
  })
})

// A session's light shows where its agent is since the light last changed
// that (see `stampStateSince`).
useAppStore.subscribe((state, previous) => {
  if (state.sessions === previous.sessions) return
  const sessions = stampStateSince(previous.sessions, state.sessions, Date.now())
  if (sessions !== null) useAppStore.setState({ sessions })
})

// The background terminal host keeps whether each session's program finished
// something the user has not viewed, for the window that takes the session
// over when Hoot starts again, as after an update.
useAppStore.subscribe((state, previous) => {
  if (state.sessions === previous.sessions) return
  const before = new Map(previous.sessions.map((session) => [session.id, session.unread]))
  for (const session of state.sessions) {
    if (session.unread !== (before.get(session.id) ?? false)) {
      api.noteSessionUnread(session.id, session.unread)
    }
  }
})

// Which of this computer's sessions have tabs is kept for when Hoot starts
// again, from when the window has those that were kept last.
useAppStore.subscribe((state, previous) => {
  if (!state.opened || (previous.opened && state.layouts === previous.layouts)) return
  const tabs = ownSessionTabs(state.layouts)
  if (JSON.stringify(tabs) === JSON.stringify(keptSessionTabs)) return
  keptSessionTabs = tabs
  api.setSessionTabs(tabs)
})

// The dialog that opens a file is of the new tab it was opened from: another
// page shown in its place closes it. Opened from the file panel, it closes as
// the panel's folder goes, and stays as a file just created there opens.
useAppStore.subscribe((state, previous) => {
  const { openingFile, currentPage } = state
  if (openingFile === null || samePage(currentPage, previous.currentPage)) return
  const folder = pageFolder(state, currentPage)
  const isBesidePanel = openingFile.paneId === undefined && folder !== null
  if (isBesidePanel && folderKey(folder) === folderKey(openingFile.folder)) return
  state.finishOpeningFile(null)
})

// Files open as tabs among the sessions of their folder, or in the row of no folder.
setFileOpener((folder, path, options) => useAppStore.getState().openFile(folder, path, options))
// And keep their places there as they are renamed.
setFileTabsRenamer((key, renames) => useAppStore.getState().renameFileTabs(key, renames))
