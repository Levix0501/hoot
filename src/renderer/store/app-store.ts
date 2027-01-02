import { ArchiveIcon } from '@hugeicons/core-free-icons'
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
  type NewSessionOptions,
  type SavedSessionInfo,
} from '../../shared/chats'
import type {
  AgentResult,
  ArchiveChatResult,
  CreateProjectResult,
  FileOpenRequest,
  Project,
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
import { withYoloMode, type LaunchSettings } from '../../shared/launch-settings'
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
import type { FilePanelLayout } from '../../shared/file-panel'
import { CHATS_FOLDER, folderKey, isFolderPath, type PanelFolder } from '../../shared/files'
import { terminalFontOf } from '../../shared/fonts'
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
import { toolStatus } from '../../shared/tool-status'
import { CODING_TOOLS, getTool, type CodingToolId, type ToolId } from '../../shared/tools'
import type { UpdateStatus } from '../../shared/updates'
import {
  issueWorktree,
  worktreeIssue,
  worktreeTitle,
  type CreateIssueWorktreeResult,
  type WorktreeInfo,
} from '../../shared/worktrees'
import { Icon } from '../components/icon'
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
import { focusBeforeOverlays, focusUnderOverlay, overlayHasFocus } from '../lib/overlay-focus'
import { listedProject, projectShown, type SidebarProject } from '../lib/sidebar-project'
import type { SessionShortcut } from '../../shared/session-shortcuts'
import { toast } from '../lib/toast'
import {
  canStartAsChat,
  chatField,
  forgetChat,
  seedStartingChat,
  toggleChat,
  watchTerminal,
} from './chat-view-store'
import { useRemoteStore } from './remote-store'
import { ProgramStatusRecords, type ProgramState } from '../../shared/program-status'
import {
  createSessionTerminal,
  setTerminalColorScheme,
  setTerminalFont,
  setTerminalInputEnabled,
  systemColorScheme,
  type SessionTerminal,
} from '../terminal/session-terminal'
import { codeFontFamily, loadTerminalFont } from '../terminal/terminal-font'
import { useFontStore } from './font-store'
import {
  browserPage,
  changesPage,
  currentEntry,
  emptyHistory,
  filePage,
  forget,
  isProjectPage,
  newTabPage,
  projectPage,
  samePage,
  sessionPage,
  startPage,
  step,
  visit,
  type NewTabPage,
  type Page,
  type PageHistory,
  type ProjectPageKind,
  type StartPage,
} from './page-history'
import {
  focusEditor,
  focusNextEditor,
  setFileOpener,
  setFileTabsRenamer,
  useFilesStore,
  type FolderFiles,
  type OpenFileOptions,
} from './files-store'
import { browserTabIds, browserTabOf, focusBrowserTab, useBrowserStore } from './browser-store'
import { focusChangesFile, resetChangesView } from './changes-store'
import {
  activateTab,
  browserTab,
  changesTab,
  dividerToMove,
  equalize,
  fileTab,
  focusedPane,
  focusPane as focusPaneIn,
  hasOpenedTabs,
  isNewTab,
  layoutTabs,
  leastWidth,
  movedDivider,
  neighborPane,
  newLayout,
  newTabTab,
  nodeAt,
  openTab,
  paneBoxes,
  paneColumns,
  paneOf,
  placeTab,
  removeTab,
  renameTabs,
  resizeSplit,
  sessionTab,
  shownTab,
  showsFile,
  splitPane,
  stopZoom,
  tabProject,
  tabShownAfter,
  tabsInRange,
  tabTarget,
  toggleZoom,
  treePanes,
  withOpenTabs,
  withTreePane,
  type Direction,
  type NodePath,
  type PaneLayout,
  type PaneTab,
  type Side,
  type Size,
  type TabRange,
} from './pane-layout'
import { moveRightEdge, setRightShare, useRightSideStore } from './right-side-store'
import {
  leastWithTree,
  PANES_MIN_WIDTH,
  PANES_SHARE,
  panesWidths,
  shownSides,
  treeDocks,
  treePlace,
  widthWithin,
  withSides,
  type RowSides,
  type ShownSides,
  type TreePlace,
} from './row-sides'
import { showScheduledTask } from './scheduled-view-store'
import { CHAT_TABS, lastShownFirst, relativeSession, tabKey, tabStrip } from './session-order'
import { leaveTaskForm, showBesideTasks } from './tasks-view-store'
import { sidebarDocks, windowColumns, type Floating } from './window-columns'
import { startWorkQueue } from './work-queue-store'
import {
  asMade,
  sessionsAsMade,
  sidebarOrder,
  worktreeRows,
  type WorktreeRow,
} from './worktree-rows'

/** The pages of the settings, in the order the settings list them. */
export type SettingsSection =
  | 'general'
  | 'appearance'
  | 'computers'
  | 'browser'
  | 'agents'
  | 'harnesses'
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
  /** See `SessionInfo.chatView`. */
  chatView?: true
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
  /** The harnesses of the Harnesses page and their operations; `null` until they are known. */
  agents: AgentsState | null
  /** The YOLO mode switch; `null` until it is known. */
  launchSettings: LaunchSettings | null
  /** The user's providers and the agents; `null` until they are known. */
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
   * How each row of tabs, by its key (see `tabStrip`), is split into the panes
   * of the main area's right side, and which tab each pane shows (see
   * `pane-layout.ts`). A row's tabs are those of its Terminal sessions that
   * were shown, its open files', its web pages', its new tabs', and in the
   * row of a worktree, that of what the worktree changed; a tab that closes
   * leaves it, so that it comes last when it opens again. A row without tabs
   * has none.
   */
  layouts: Readonly<Record<string, PaneLayout>>
  /**
   * What is kept of the main area's two sides for each row, by its key: which
   * session is on the left, and whether the right side shows (see
   * `row-sides.ts`).
   */
  rowSides: Readonly<Record<string, RowSides>>
  /** How many columns the window has room for (see `window-columns.ts`). */
  columns: number
  /**
   * What is out over the page for now, as there is no room for it beside that,
   * until something is picked in it or it is put away; `null` for nothing.
   */
  floating: Floating | null
  /**
   * What the dialog that opens a file was opened for: the folder the file is
   * looked for in, and from a new tab, the pane that shows the tab, where the
   * file opens; `null` while it is closed.
   */
  openingFile: { folder: PanelFolder; paneId?: string } | null
  /** Whether a handle between two cards of the main area is held. */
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
  /**
   * What the window shows and the user is in, which has the keyboard; `null`
   * for the empty page, while there is no project.
   */
  currentPage: Page | null
  /**
   * The session of the issue the Tasks page shows beside its list, which the
   * user views there as on its own page; `null` for none.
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
   * the foot of the sidebar offers, and with looking for one; `null` until it
   * has been read.
   */
  updates: UpdateStatus | null
  /** What the About page tells of Hoot and of what it runs on; `null` until it has been read. */
  appInfo: AppInfo | null
  /** Status of the detached background session host; `null` until it has been read. */
  sessionHost: SessionHostStatus | null
  /**
   * Whether the user has the sidebar expanded, also while the settings are
   * shown in its place, or the window has no column for it (see `sidebarDocked`).
   */
  sidebarOpen: boolean
  /**
   * The sidebar's width in CSS pixels, as it was last resized; a window too
   * narrow for it to leave the other columns their narrowest widths shows it
   * narrower.
   */
  sidebarWidth: number
  /**
   * The root of the project the sidebar shows, another computer's as
   * `remotePath` makes it; `null`, or one no longer listed, for the first one
   * (see `useSidebarProject`).
   */
  sidebarProject: string | null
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
  /** Whether the settings dialog is open. */
  settingsOpen: boolean
  /**
   * The page of the settings shown in the dialog; `null` until one is picked,
   * while the dialog shows the first page of their list. Kept while closing so
   * the page does not jump during the exit transition, and reset on the next
   * open without a section.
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
   * the project it created, or found in the list already, or with `null`.
   */
  addProject(): Promise<Project | null>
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
   * Tells Hoot that the Agents or the Harnesses page opened: it detects the
   * first time since Hoot started, and once the last detection started 20
   * hours ago or more.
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
  /** Turns YOLO mode on or off for the sessions that start from now on. */
  setYoloMode(on: boolean): void
  addProvider(provider: NewProvider): Promise<ProviderResult>
  updateProvider(id: string, change: ProviderChange): Promise<ProviderResult>
  /** Deletes a provider. The agents on it stay, for the user to give another model. */
  removeProvider(id: string): void
  /** Makes an agent of a harness and a provider. */
  makeAgent(agent: NewAgent): Promise<AgentResult>
  /** Changes an agent for the sessions that start from now on. */
  changeAgent(id: string, change: AgentChange): void
  /** Moves an agent to the place in the list of another, by their ids, those between making room. */
  moveAgent(id: string, place: string): void
  deleteAgent(id: string): void
  /**
   * Opens a saved session's page: when its agent does not run, starts it in
   * the worktree, or in the project's own folder, with the session's agent,
   * continuing its conversation — or, for a worktree or project folder that
   * is gone, says so instead and starts nothing. With `show: false`, the
   * page does not show, and the agent starts once a terminal view shows the
   * session, as the one the Tasks page has with its issue does.
   */
  openSavedSession(id: string, options?: { show?: boolean }): string | null
  /**
   * Continues a saved session whose agent ended unexpectedly, as its Resume
   * button does, with its page shown unless `show` is false (see `openSavedSession`).
   */
  resumeSavedSession(id: string, options?: { show?: boolean }): void
  /**
   * Makes a saved session in a worktree, or with `null` for the worktree, in
   * the project's own folder, and opens it: of an agent, by its id, or
   * without one, of the default agent, the first that can be used. Without
   * an agent that can be used, says that one must be set up, and shows where
   * (see `showAgentSetup`). Until the first detection of the agents finishes,
   * nothing happens.
   */
  newWorktreeSession(
    projectRoot: string,
    worktreePath: string | null,
    agentId?: string,
    options?: NewSessionOptions & { railSentAt?: number },
  ): Promise<string | null>
  /**
   * Starts a Terminal session in a worktree, or with `null` for the worktree,
   * in the project's own folder, and shows it: the user's default shell, in a
   * tab there on the right. Hoot does not keep it, so it is gone once closed;
   * one that cannot start says why and goes.
   */
  newTerminalSession(projectRoot: string, worktreePath: string | null): void
  /** Does the same in the folder of a session, beside it. Gives the new one's id, or `null` where none can start there. */
  newTerminalBeside(sessionId: string): string | null
  /**
   * Opens a saved session the main process just made, as for the New Worktree
   * dialog, showing its page, or with `show: false`, starting its agent alone.
   */
  openCreatedSession(
    session: SavedSessionInfo,
    options?: { show?: boolean; firstMessage?: string; railSentAt?: number },
  ): string | null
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
       * then never takes the user to the settings.
       */
      auto?: boolean
    },
  ): Promise<boolean>
  /** Starts a session's process; settles with whether it started, and why not. */
  launchSession(id: string, cols: number, rows: number): Promise<LaunchResult>
  /**
   * Shows a session, an agent's on the left and a Terminal's in its tab on the
   * right, and puts the keyboard focus in its terminal.
   */
  selectSession(id: string): void
  /**
   * Shows a session in its place beside the current page, which stays so and
   * keeps the keyboard, where the main area shows the session's row.
   */
  showBeside(id: string): void
  /**
   * Makes what the left side shows the current page; the keyboard focus goes
   * into it unless `focus` is false.
   */
  focusLeft(focus?: boolean): void
  /**
   * Closes the right side of the row shown, with its file tree, or shows it
   * again as it was; with nothing in it, with a new tab. Where the two sides
   * take turns, as in full view, it shows the other one.
   */
  toggleRightSide(): void
  /**
   * Puts the row shown in full view, where the side the user is on has the
   * other's room too, or ends that, with the zoom of a pane; they stay on
   * their side then. A user who is on the left goes to the tab shown as it
   * begins, unless the edge between the two sides is still `held`, as it is
   * dragged there.
   */
  setFullView(full: boolean, held?: boolean): void
  /**
   * Shows the file tree of the row shown next to a file shown there, or hides
   * it where it shows: in the pane `paneId`, or without one, in the focused
   * pane if that shows a file, and else where it was. It is in one pane at a
   * time. Where a pane has no room for it, it is out over the file instead,
   * and stays open or closed as the user had it.
   */
  toggleFileTree(paneId?: string): void
  /** Puts away what is out over the page (see `floating`). */
  closeFloating(): void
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
   * is shown; its file closes once its edits are saved; its web page or its
   * worktree's changes with it.
   */
  closeTab(strip: string, tab: PaneTab): void
  /**
   * Closes the tabs that `range` names in the pane of `tab` (see
   * `tabsInRange`), each as `closeTab` does.
   */
  closeTabRange(strip: string, tab: PaneTab, range: TabRange): void
  /**
   * Opens a file of a folder in a tab of its own, in the focused pane of the
   * folder's row of tabs (see `openTab`), or shows it in the pane it is open
   * in; its editor takes the keyboard focus with `focus`. With `fromTree`, it
   * opens in the pane the folder's tree is in instead of the focused one. With
   * `paneId`, as from the new tab that pane shows, it opens there, from another
   * pane too. For `CHATS_FOLDER`, that row is the one of no folder. A text
   * file shows from the line numbered `line`, where one is given.
   */
  openFile(
    folder: PanelFolder,
    path: string,
    options: OpenFileOptions & { paneId?: string; line?: number },
  ): void
  /**
   * Opens a file that a session names, by its full path, on the right of the
   * session's row, at `line` where one is given (see
   * `HootApi.openNamedFile`). Says so where it is no longer there.
   */
  openNamedFile(sessionId: string, file: string, line?: number): Promise<void>
  /**
   * Opens the dialog that opens a file of a folder: in the pane `paneId`,
   * whose new tab it takes the place of, or without one, where a file opens
   * from the folder's tree (see `openFile`).
   */
  startOpeningFile(folder: PanelFolder, paneId?: string): void
  /** Closes that dialog, opening the file at `path` there, or `null` for none. */
  finishOpeningFile(path: string | null): void
  /**
   * Opens a web page in a browser tab of a folder, in the focused pane of the
   * folder's row of tabs, and shows it; the keyboard focus goes into the page
   * unless `focus` is false. For a `url` of `null` the tab is blank, and its
   * address bar takes the focus. While the settings show, they stay, and the
   * tab waits in the row. Gives the browser tab's id.
   */
  openBrowser(folder: PanelFolder, url: string | null, options: { focus: boolean }): string
  /**
   * Shows a web page of a folder, as a link to it clicked in a session there
   * opens it: the folder's browser tab at that address, when there is one, or
   * else a new one (see `openBrowser`).
   */
  openPage(folder: PanelFolder, url: string): void
  /** Opens a page that a session links to on the right of the session's row (see `openPage`). */
  openLinkedPage(sessionId: string, url: string): void
  /**
   * Opens a web page beside a session for hoot, in a tab of the focused pane
   * of the session's row; or finds the browser tab of the session's folder at
   * that address. What the user looks at stays: the page shows where nothing
   * was open there, unless the user closed the right side. Either is the page
   * hoot's browser commands work with then (see `lastUsedBrowserTab`). Gives
   * the tab's id, whether it opened it, and the pane it went in; `null` when
   * the window has no such session.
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
   * shows a new tab. Where the right side does not show, it does then instead
   * (see `toggleRightSide`).
   */
  splitFocusedPane(side: 'right' | 'bottom'): void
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
   * Opens the settings dialog at a page of theirs; without one, at the first
   * of their list, or where it is while it is already open.
   */
  showSettings(section?: SettingsSection): void
  /**
   * Shows the settings where an agent is set up, while none can be used: the
   * Agents page, or while no harness can be used, the Harnesses page.
   */
  showAgentSetup(): void
  /** Shows another page of the settings in the dialog. */
  selectSettingsSection(section: SettingsSection): void
  /** Closes the settings dialog. */
  leaveSettings(): void
  /** Picks an appearance, which applies at once and is saved for the next start. */
  setAppearance(appearance: Appearance): void
  /**
   * Shows the Tasks page of the project the sidebar shows (see
   * `showProjectPage`), with the task shown there last beside its list.
   */
  showTasks(): void
  /** Shows that page with the form a new task is written in beside its list. */
  showNewTask(): void
  /** Shows the Scheduled page of that project, with the list of the scheduled tasks. */
  showScheduled(): void
  /**
   * Shows one of a project's own pages, by the project's root, in place of
   * both sides of the main area. The row that was there stays as it is, for
   * when one of its pages shows again.
   */
  showProjectPage(root: string, kind: ProjectPageKind): void
  /**
   * Shows what a worktree changed, as its Review does, in its row of tabs:
   * in the tab they have there, or in one that opens last in the focused
   * pane. When `filePath` is given, unfolds and scrolls directly to that file.
   */
  showChanges(projectRoot: string, worktreePath: string, filePath?: string): void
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
   * settings dialog is open. In a window without a column for it, the sidebar
   * comes out over the page instead, or is put away, and its state stays as
   * it was.
   */
  setSidebarOpen(open: boolean): void
  /** Sets the sidebar's width, brought within its limits, and saves it. */
  setSidebarWidth(width: number): void
  setSidebarResizing(resizing: boolean): void
  /** Notes that the sidebar's edge is held from now until it is let go of. */
  setSidebarEdgeDragging(dragging: boolean): void
  /**
   * Shows a project in the sidebar, by its root, and saves it, and in the
   * main area: the row of the project shown last, as it was left, whose page
   * takes the keyboard focus, or without any, the page a session is started
   * from (see `pageOfProject`).
   */
  showSidebarProject(root: string): void
  /** Shows the page a session is started from in a folder, on the left of the folder's row. */
  showStart(folder: PanelFolder): void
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
  /** Restarts Hoot into the newest version, once it is looked for and, unless it is already, downloaded. */
  installUpdate(): void
  /** Looks for a newer version, unless one is being downloaded or installed. */
  checkForUpdates(): void
  /** Has newer versions download by themselves, or only once the user asks for them. */
  setAutomaticUpdates(on: boolean): void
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

/** Disposes of a session's terminal, and its chat, once the window no longer shows the session. */
function disposeTerminal(id: string): void {
  terminals.get(id)?.terminal.dispose()
  terminals.delete(id)
  forgetChat(id)
  arrivals.delete(id)
  givenSizes.delete(id)
  toldRooms.delete(id)
}

/**
 * The session the user is in, or `null` when they are in a file, a web page, a
 * worktree's changes, a project's own page, a new tab, the page a session is
 * started from or the empty page.
 */
export function currentSessionId(state: Pick<AppState, 'currentPage'>): string | null {
  return state.currentPage?.kind === 'session' ? state.currentPage.sessionId : null
}

/**
 * Whether a session is a Terminal's, which has a tab on the right of its row;
 * an agent's shows on the left.
 */
function isTerminal(session: Pick<UiSession, 'toolId'>): boolean {
  return session.toolId === 'shell'
}

/** The row of tabs of a page, by its key; `null` for a project's own page, which is in none. */
function pageStrip(state: Pick<AppState, 'sessions'>, page: Page | null): string | null {
  if (page === null) return null
  switch (page.kind) {
    case 'tasks':
    case 'scheduled':
      return null
    case 'browser':
      return page.strip
    case 'changes':
      return tabStrip(page)
    case 'session': {
      const session = state.sessions.find((candidate) => candidate.id === page.sessionId)
      return session === undefined ? null : tabStrip(session)
    }
    default:
      return tabStrip(page.folder)
  }
}

/**
 * The tab of a page on the right of its row; `null` for one on the left, an
 * agent's session or the page one is started from, and for one of no row.
 */
export function pageTab(
  state: Pick<AppState, 'sessions'>,
  page: Page | null,
): { strip: string; tab: PaneTab } | null {
  const strip = pageStrip(state, page)
  const tab = strip === null || page === null ? null : tabOf(state, page)
  return strip === null || tab === null ? null : { strip, tab }
}

/** The tab a page has, whose row is open; `null` for one without. */
function tabOf(state: Pick<AppState, 'sessions'>, page: Page): PaneTab | null {
  switch (page.kind) {
    case 'start':
    case 'tasks':
    case 'scheduled':
      return null
    case 'file':
      return fileTab(folderKey(page.folder), page.path)
    case 'browser':
      return browserTab(page.id)
    case 'changes':
      return changesTab(page.projectRoot)
    case 'new-tab':
      return newTabTab(page.id, page.folder.projectRoot)
    case 'session': {
      const session = state.sessions.find((candidate) => candidate.id === page.sessionId)
      return session === undefined || !isTerminal(session) ? null : sessionTab(tabKey(session))
    }
  }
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
  if (target.kind === 'new-tab') return newTabPage(rowFolder(strip, target.projectRoot), target.id)
  const session = sessionOfTab(state.sessions, strip, target.key)
  return session === undefined ? null : sessionPage(session.id)
}

/** The tabs of the files open in a row, whose key is its folder's, in the order they opened. */
export function fileTabs(folders: Readonly<Record<string, FolderFiles>>, strip: string): PaneTab[] {
  return (folders[strip]?.tabs ?? []).map((tab) => fileTab(strip, tab.path))
}

/** The tabs of the Terminal sessions open in a row. */
export function terminalTabs(sessions: readonly UiSession[], strip: string): PaneTab[] {
  return sessions
    .filter((session) => isTerminal(session) && tabStrip(session) === strip)
    .map((session) => sessionTab(tabKey(session)))
}

/**
 * The tabs of what is open in a row: its Terminal sessions, each of which has
 * its tab only once it is shown (see `withOpenTabs`), its files and its web
 * pages; but for those that only the row's layout has (see `tabProject`).
 */
function openTabsOf(sessions: readonly UiSession[], strip: string): PaneTab[] {
  return [
    ...terminalTabs(sessions, strip),
    ...fileTabs(useFilesStore.getState().folders, strip),
    ...browserTabIds(useBrowserStore.getState().tabs, strip).map(browserTab),
  ]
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
 * changes', or for a new tab's and the one a session is started from, that of
 * the row it is in; `null` for a page of none, as a project's own is.
 */
function pageFolder(state: Pick<AppState, 'sessions'>, page: Page | null): PanelFolder | null {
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
    case 'start':
    case 'new-tab':
      return page.folder
    default:
      return null
  }
}

/** The agents' sessions open in a row, in the order they were started. */
function agentSessions(sessions: readonly UiSession[], strip: string): UiSession[] {
  return sessions.filter((session) => !isTerminal(session) && tabStrip(session) === strip)
}

/**
 * The agent's session on the left of a row: the one picked last, or while none
 * was, the first one open there; `null` without one, and while the page that
 * one is started from is there.
 */
export function leftSession(
  state: Pick<AppState, 'sessions' | 'rowSides'>,
  strip: string,
): UiSession | null {
  const key = state.rowSides[strip]?.left
  if (key === null) return null
  const open = agentSessions(state.sessions, strip)
  return open.find((session) => tabKey(session) === key) ?? open[0] ?? null
}

/** The page on the left of the row of a folder: its session's, or the one that is started from. */
function leftPage(state: Pick<AppState, 'sessions' | 'rowSides'>, folder: PanelFolder): Page {
  const session = leftSession(state, tabStrip(folder))
  return session === null ? startPage(folder) : sessionPage(session.id)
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

/**
 * How small a pane can get, half the gaps beside it included: room for a few
 * tabs and a few lines of a terminal.
 */
export const PANE_MIN_SIZE: Size = { width: 240, height: 160 }

/**
 * How narrow the panes of a layout can get together, beside the left side, in
 * CSS pixels, in a main area `mainWidth` wide, and with the file tree as `tree`
 * has it; `null` in a row without one.
 */
export function panesLeast(
  layout: PaneLayout,
  tree: FilePanelLayout | null,
  mainWidth: number,
): number {
  return Math.max(
    PANES_MIN_WIDTH,
    leastWidth(layout, PANE_MIN_SIZE),
    tree?.open === true ? leastWithTree(layout, tree.treeWidth, mainWidth) : 0,
  )
}

/** How far ⌘⌃ and an arrow key move a divider, in CSS pixels. */
const DIVIDER_STEP = 10

let paneCount = 0

/** A new pane's id, which no other pane has. */
function newPaneId(): string {
  paneCount += 1
  return `pane-${paneCount}`
}

/**
 * The layout of a row of `state` with `tab`, whether or not what it stands for
 * is open already, opened in its focused pane (see `openTab`); in a pane of
 * its own when the row holds no other tab.
 */
function withTabOpen(
  state: Pick<AppState, 'layouts' | 'sessions'>,
  strip: string,
  tab: PaneTab,
): PaneLayout {
  const others = openTabsOf(state.sessions, strip).filter((candidate) => candidate !== tab)
  const layout = shownLayout(state.layouts[strip], others) ?? newLayout(newPaneId())
  return openTab(layout, tab, focusedPane(layout))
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

/**
 * The layouts with a row's replaced by `layout`, which keeps the pane its file
 * tree is in (see `withTreePane`); without a layout for the row when `null`.
 */
function withLayout(
  layouts: AppState['layouts'],
  strip: string,
  layout: PaneLayout | null,
): AppState['layouts'] {
  const kept = layout === null ? null : withTreePane(layout)
  if (layouts[strip] === kept) return layouts
  const changed = { ...layouts }
  if (kept === null) delete changed[strip]
  else changed[strip] = kept
  return changed
}

/**
 * The rows with the sessions that `keys` names of `sessions`, in its order: an
 * agent's on the left of its row, where none was picked, and a Terminal's in a
 * tab, last in the focused pane of its row, without being shown for it.
 */
function withSessionsIn(
  { layouts, rowSides }: Pick<AppState, 'layouts' | 'rowSides'>,
  sessions: readonly UiSession[],
  keys: readonly string[],
): Pick<AppState, 'layouts' | 'rowSides'> {
  for (const key of keys) {
    const session = sessions.find((candidate) => tabKey(candidate) === key)
    if (session === undefined) continue
    const strip = tabStrip(session)
    if (!isTerminal(session)) {
      if (rowSides[strip]?.left === undefined) rowSides = withSides(rowSides, strip, { left: key })
      continue
    }
    const row = layouts[strip] ?? newLayout(newPaneId())
    if (paneOf(row, sessionTab(key)) !== null) continue
    layouts = withLayout(
      layouts,
      strip,
      placeTab(row, sessionTab(key), focusedPane(row), undefined, false),
    )
  }
  return { layouts, rowSides }
}

/** Whether the sidebar is in a column of the window, which the main area is then right of. */
export function sidebarDocked({
  columns,
  sidebarOpen,
}: Pick<AppState, 'columns' | 'sidebarOpen'>): boolean {
  return sidebarOpen && sidebarDocks(columns)
}

/** Whether the sidebar is on screen, docked beside the main area or floating over it. */
export function sidebarShown(
  state: Pick<AppState, 'columns' | 'sidebarOpen' | 'floating'>,
): boolean {
  return sidebarDocks(state.columns) ? state.sidebarOpen : state.floating === 'sidebar'
}

/** How many of the window's columns the main area has. */
export function mainColumns(state: Pick<AppState, 'columns' | 'sidebarOpen'>): number {
  return state.columns - (sidebarDocked(state) ? 1 : 0)
}

/** What of a row's right side tells which of its two sides are on screen, as `shownSides` takes it. */
export function rightSideOf(layout: PaneLayout | null): { panes: number; zoomed: boolean } {
  if (layout === null) return { panes: 0, zoomed: false }
  return { panes: paneColumns(stopZoom(layout)), zoomed: layout.zoomed !== null }
}

/** What tells which of a row's sides are on screen. */
type SidesState = Pick<AppState, 'layouts' | 'sessions' | 'rowSides' | 'columns' | 'sidebarOpen'>

/** Which of a row's two sides are on screen while the main area shows the row (see `shownSides`). */
function sidesOf(state: SidesState, strip: string): ShownSides {
  const row = { folder: strip !== CHAT_TABS, ...rightSideOf(layoutIn(state, strip)) }
  return shownSides(state.rowSides[strip], row, mainColumns(state))
}

/** How narrow the panes of a row can get now beside its left side (see `panesLeast`). */
function leastOf(strip: string, layout: PaneLayout): number {
  const tree = strip === CHAT_TABS ? null : useFilesStore.getState().layout
  return panesLeast(layout, tree, useRightSideStore.getState().mainWidth)
}

/** Where the file tree of the row shown is on screen (see `treePlace`); `null` while it is not. */
export function shownTree(state: AppState): TreePlace | null {
  const row = shownRow(state)
  if (row === null || row.folder === null) return null
  const { mainWidth, room } = useRightSideStore.getState()
  return treePlace(
    layoutIn(state, row.strip),
    sidesOf(state, row.strip),
    { open: useFilesStore.getState().layout.open, floating: state.floating === 'files' },
    { main: mainWidth, panes: room.width },
  )
}

/**
 * The row the main area shows, that of the current page, and its folder, which
 * is `null` for the row of none; `null` while it shows no row, as on a
 * project's own page.
 */
export function shownRow(
  state: Pick<AppState, 'currentPage' | 'sessions'>,
): { strip: string; folder: PanelFolder | null } | null {
  const strip = pageStrip(state, state.currentPage)
  const folder = pageFolder(state, state.currentPage)
  return strip === null || (folder === null && strip !== CHAT_TABS) ? null : { strip, folder }
}

/**
 * The rows of tabs of a project, by their keys: that of its own folder and
 * those of its worktrees, newest first.
 */
function projectStrips(
  state: Pick<AppState, 'worktrees' | 'knownWorktrees' | 'sessions'>,
  root: string,
): string[] {
  return [root, ...projectWorktreeRows(state, root).map((row) => row.path)]
}

/** The rows of tabs of the main area, with what is on the two sides of each. */
type Rows = Pick<AppState, 'layouts' | 'rowSides'>

/**
 * The layouts with a tab shown in its pane, which is focused. A tab just
 * placed in its row's layout shows there, also before what it stands for is
 * open: a file's tab goes in before its file opens (see `openFile`). A session
 * without a tab and the pages that only their tabs keep (see `tabProject`)
 * have theirs as they are shown, in the focused pane of their row (see
 * `openTab`).
 */
function withTabShown(
  state: Pick<AppState, 'layouts' | 'sessions'>,
  { strip, tab }: { strip: string; tab: PaneTab },
): AppState['layouts'] {
  const raw = state.layouts[strip]
  if (raw !== undefined && paneOf(raw, tab) !== null) {
    return withLayout(state.layouts, strip, activateTab(raw, tab))
  }
  const layout = layoutIn(state, strip)
  if (tabTarget(tab).kind === 'session' || tabProject(tab) !== null) {
    const row = layout ?? newLayout(newPaneId())
    return withLayout(state.layouts, strip, openTab(row, tab, focusedPane(row)))
  }
  return withLayout(state.layouts, strip, layout === null ? null : activateTab(layout, tab))
}

/**
 * The rows with `page` shown on its side of its row, where the user is then:
 * on the right in its tab (see `withTabShown`), on the left in the place of
 * what was there. In full view, its side takes the other's place, and full
 * view goes on. The first time a folder's row shows without tabs, its right
 * side starts with a single new tab.
 */
function withPageShown(
  state: Pick<AppState, 'layouts' | 'rowSides' | 'sessions'>,
  page: Page | null,
): Rows {
  const { layouts, rowSides } = state
  const strip = pageStrip(state, page)
  if (page === null || strip === null) return { layouts, rowSides }
  const shown = pageTab(state, page)
  if (shown !== null) {
    return {
      layouts: withTabShown(state, shown),
      rowSides: withSides(rowSides, strip, { closed: false, onRight: true }),
    }
  }
  const session = state.sessions.find(({ id }) => page.kind === 'session' && id === page.sessionId)
  const folder = pageFolder(state, page)
  const firstShow = folder !== null && rowSides[strip]?.closed === undefined
  let nextLayouts = layouts
  if (firstShow && layoutIn(state, strip) === null) {
    const tab = newTabTab(crypto.randomUUID(), folder.projectRoot)
    const pane = newPaneId()
    nextLayouts = withLayout(layouts, strip, openTab(newLayout(pane), tab, pane))
  }
  return {
    layouts: nextLayouts,
    rowSides: withSides(rowSides, strip, {
      left: session === undefined ? null : tabKey(session),
      onRight: false,
      ...(firstShow ? { closed: false } : {}),
    }),
  }
}

/** What the window shows: the page the user is in, what they saw before, and the rows. */
type Shown = Pick<AppState, 'currentPage' | 'history'> & Rows

/**
 * The window showing the page of a history's current entry on its side (see
 * `withPageShown`). The history forgets the new tabs whose places other tabs
 * took, so that going back leads to none of them.
 */
function showing(
  state: Pick<AppState, 'layouts' | 'rowSides' | 'sessions'>,
  history: PageHistory,
): Shown {
  const currentPage = currentEntry(history)
  const { layouts, rowSides } = withPageShown(state, currentPage)
  const isReplaced = (page: Page) => {
    const own = page.kind === 'new-tab' ? pageTab(state, page) : null
    if (own === null) return false
    const layout = layouts[own.strip]
    return layout === undefined || paneOf(layout, own.tab) === null
  }
  return { currentPage, history: forget(history, isReplaced), layouts, rowSides }
}

/** Whether a page is on screen, whichever is the current one. */
function isOnScreen(state: SidesState & Pick<AppState, 'currentPage'>, page: Page): boolean {
  const row = shownRow(state)
  if (row === null || pageStrip(state, page) !== row.strip) return false
  const sides = sidesOf(state, row.strip)
  const own = pageTab(state, page)
  if (own === null) {
    return sides.left && row.folder !== null && samePage(leftPage(state, row.folder), page)
  }
  const layout = layoutIn(state, row.strip)
  return sides.right && layout !== null && shownTabs(layout).some(([, tab]) => tab === own.tab)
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

/**
 * The sessions that the main area shows in their own places: on the left of
 * the row shown, and in the panes on its right.
 */
function sessionsShown(state: SidesState & Pick<AppState, 'currentPage'>): UiSession[] {
  const strip = pageStrip(state, state.currentPage)
  if (strip === null) return []
  const sides = sidesOf(state, strip)
  const left = sides.left ? leftSession(state, strip) : null
  const layout = sides.right ? state.layouts[strip] : undefined
  const tabs = layout === undefined ? [] : shownTabs(layout)
  return [
    ...(left === null ? [] : [left]),
    ...tabs.flatMap(([, tab]) => {
      const target = tabTarget(tab)
      if (target.kind !== 'session') return []
      return sessionOfTab(state.sessions, strip, target.key) ?? []
    }),
  ]
}

/**
 * The sessions the user is viewing, while the window is the system's active
 * window: those the main area shows, and the one of the issue the Tasks page
 * shows.
 */
export function viewedSessionIds(
  state: SidesState & Pick<AppState, 'currentPage' | 'windowFocused' | 'taskSessionId'>,
): ReadonlySet<string> {
  const viewed = new Set<string>()
  if (!state.windowFocused) return viewed
  const current = currentSessionId(state)
  if (current !== null) viewed.add(current)
  if (state.taskSessionId !== null) viewed.add(state.taskSessionId)
  for (const session of sessionsShown(state)) viewed.add(session.id)
  return viewed
}

/**
 * The sessions the user has open: the one they are in, the one on the left
 * while it shows, and that of the task shown on the Tasks page.
 */
export function openSessionIds(
  state: SidesState & Pick<AppState, 'currentPage' | 'taskSessionId'>,
): ReadonlySet<string> {
  const strip = pageStrip(state, state.currentPage)
  const left =
    strip === null || !sidesOf(state, strip).left ? null : (leftSession(state, strip)?.id ?? null)
  const ids = [currentSessionId(state), left, state.taskSessionId]
  return new Set(ids.filter((id) => id !== null))
}

/**
 * The session whose row in the sidebar tells where the user is: the one they
 * are in, or on any other page of a row, the one on the row's left; `null`
 * without one there, and on a project's own page, which has a row itself.
 */
export function markedSessionId(
  state: Pick<AppState, 'currentPage' | 'sessions' | 'rowSides'>,
): string | null {
  if (state.currentPage?.kind === 'session') return state.currentPage.sessionId
  const strip = pageStrip(state, state.currentPage)
  return strip === null ? null : (leftSession(state, strip)?.id ?? null)
}

/**
 * The row of tabs, by its key, whose left side has the page a session is
 * started from, while the user is there or on the right beside it; `null` for
 * any other.
 */
export function markedStart(
  state: Pick<AppState, 'currentPage' | 'sessions' | 'rowSides'>,
): string | null {
  const { currentPage: page } = state
  if (page === null || page.kind === 'session') return null
  const strip = pageStrip(state, page)
  return strip === null || leftSession(state, strip) !== null ? null : strip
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
 * one made first of those there does, open or closed, whose row in the
 * sidebar is the first under the worktree's branch (see `projectBranches`);
 * `null` for a session that goes by its own name.
 */
export function worktreeNameOf(state: NamesState, session: UiSession): string | null {
  const { projectRoot, worktreePath } = session
  if (worktreePath === null) return null
  const worktree = projectWorktreeRows(state, projectRoot).find((row) => row.path === worktreePath)
  if (worktree === undefined) return null
  const title = worktreeTitleOf(state, projectRoot, worktree)
  // Without a name of its own, a worktree goes by its branch.
  if (title === worktree.displayName) return null
  const isHere = (entry: PanelFolder) =>
    entry.projectRoot === projectRoot && entry.worktreePath === worktreePath
  const [first] = sessionsAsMade(state.sessions.filter(isHere), state.savedSessions.filter(isHere))
  return first?.open?.id === session.id ? title : null
}

/** An open session's own name, which is its saved session's, when it has one. */
export function ownSessionName(state: Pick<AppState, 'savedSessions'>, session: UiSession): string {
  const saved = state.savedSessions.find((candidate) => candidate.id === session.savedSessionId)
  return saved === undefined ? sessionName(session) : chatName(saved)
}

/**
 * The name an open session shows in the sidebar and on its tab: its
 * worktree's, where it goes by it (see `worktreeNameOf`), or else its own.
 */
export function shownSessionName(state: NamesState, session: UiSession): string {
  return worktreeNameOf(state, session) ?? ownSessionName(state, session)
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
 * now, as Hoot last read them, the newest on one of its branches whose folder
 * exists; `null` without one, as for an issue without a project.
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
export function issueAgentOf(state: Pick<AppState, 'tools' | 'providers'>): Agent | null {
  return issueAgent(usableChatAgents(state.tools, state.providers))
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
 * The worktrees a project's open sessions are in, without duplicates. Saved
 * sessions alone give no row: those of a worktree that is gone go with it
 * as it is cleaned up, so their row would only show as missing for a moment.
 */
function sessionWorktrees(sessions: readonly UiSession[], projectRoot: string): string[] {
  return [
    ...new Set(
      sessions
        .filter((session) => session.projectRoot === projectRoot && session.worktreePath !== null)
        .map((session) => session.worktreePath!),
    ),
  ]
}

/** Whether a row, given with its key, is of a folder on this computer. */
function isOwnRow([strip]: readonly [string, unknown]): boolean {
  return !isRemotePath(strip)
}

/**
 * The keys of the tabs of this computer's sessions (see `tabKey`): of those on
 * the left of their rows, then of the Terminal ones with a tab on the right,
 * those of each row in the order of the tabs (see `layoutTabs`).
 */
function ownSessionTabs({ layouts, rowSides }: Rows): string[] {
  return [
    ...Object.entries(rowSides)
      .filter(isOwnRow)
      .flatMap(([, { left }]) => left ?? []),
    ...Object.entries(layouts)
      .filter(isOwnRow)
      .flatMap(([, layout]) =>
        layoutTabs(layout).flatMap((tab) => {
          const target = tabTarget(tab)
          return target.kind === 'session' ? [target.key] : []
        }),
      ),
  ]
}

/** Every open session in switch order, which is that of their rows in the sidebar. */
export function orderedSessions(
  state: Pick<AppState, 'projects' | 'sessions' | 'savedSessions' | 'worktrees' | 'knownWorktrees'>,
): UiSession[] {
  return sidebarOrder(state.projects, state, state.worktrees, state.knownWorktrees)
}

/**
 * The tabs of this computer's sessions (see `ownSessionTabs`), as Hoot keeps
 * them for when it starts again and those that still run are where they were;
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

/** The project the sidebar shows (see `projectShown`). */
function shownProject(state: Pick<AppState, 'projects' | 'sidebarProject'>): SidebarProject | null {
  const computers = useRemoteStore.getState().remote?.computers ?? []
  return projectShown(state.projects, computers, state.sidebarProject)
}

/** Whether a project is listed, by its root: one of `projects`, or another computer's. */
function isListed(projects: readonly Project[], root: string): boolean {
  const computers = useRemoteStore.getState().remote?.computers ?? []
  return listedProject(projects, computers, root) !== null
}

/**
 * The root of the project that a page names, which only those do that the
 * window alone has: the page a session is started from, a project's own
 * pages, and those that only their tabs keep (see `tabProject`). `null` for
 * the others.
 */
function pageProject(page: Page): string | null {
  switch (page.kind) {
    case 'changes':
    case 'tasks':
    case 'scheduled':
      return page.projectRoot
    case 'start':
    case 'new-tab':
      return page.folder.projectRoot
    default:
      return null
  }
}

/** Whether a page or a tab names the project `root`, which is not listed any more. */
function hasLeft(projects: readonly Project[], root: string | null): boolean {
  return root !== null && !isListed(projects, root)
}

/** The rows with tabs of projects that are not listed any more, by their keys. */
function rowsLeft(state: Pick<AppState, 'projects' | 'layouts'>): string[] {
  return Object.keys(state.layouts).filter((strip) =>
    layoutTabs(state.layouts[strip]!).some((tab) => hasLeft(state.projects, tabProject(tab))),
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
  | 'rowSides'
  | 'sidebarProject'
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
 * The page the user was in as they left the row of a folder: that of the tab
 * its focused pane shows, or of its left side. `null` for a row in which
 * nothing was picked for the left and no tab beyond a single default new tab
 * is open.
 */
function pageOfRow(state: PagesState, folder: PanelFolder): Page | null {
  const strip = tabStrip(folder)
  const sides = state.rowSides[strip]
  const layout = layoutIn(state, strip)
  if (sides?.left === undefined && !hasOpenedTabs(layout)) return null
  const tab = layout === null || !sides?.onRight || sides.closed ? null : shownTab(layout)
  return (tab === null ? null : tabPage(state, strip, tab)) ?? leftPage(state, folder)
}

/**
 * The page the main area shows for a project, by its root: the one the user
 * was in in one of its rows (see `pageOfRow`), the row shown last, or before
 * any was shown, the first of those with one. While none has any, it is the
 * page a session is started from, in the project's own folder.
 */
function pageOfProject(state: PagesState, root: string): Page {
  for (const strip of lastShownFirst(projectStrips(state, root), shownRows)) {
    const page = pageOfRow(state, rowFolder(strip, root))
    if (page !== null) return page
  }
  return startPage(rowFolder(root, root))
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
function showingEntry(state: PagesState, history: PageHistory): Shown {
  const first = currentEntry(history) === null ? pageOfSidebar(state) : null
  return showing(state, first === null ? history : visit(history, first))
}

/**
 * The window once the tab `tab` of the current page closed, which was in the
 * row of `folder`, laid out as `before`. The tab its pane shows next is shown
 * (see `tabShownAfter`), or once the row has none left, what is on its left;
 * where the row was of no project, or of one no longer listed, the page shown
 * before. `state` and `history` are without the tab and its page.
 */
function showingAfterClosing(
  state: PagesState,
  history: PageHistory,
  { folder, tab: closed }: { folder: PanelFolder; tab: PaneTab },
  before: PaneLayout | undefined,
): Shown {
  const strip = tabStrip(folder)
  const tab = tabShownAfter(before, state.layouts[strip], closed)
  const next =
    (tab === null ? null : tabPage(state, strip, tab)) ??
    (isListed(state.projects, folder.projectRoot) ? leftPage(state, folder) : null)
  return showingEntry(state, next === null ? history : visit(history, next))
}

/**
 * The window once the agent's session of the current page, in the row of
 * `folder`, closed. Another one open there takes its place on the left, or
 * while tabs are open on the right, the page one is started from; once the
 * row has nothing left, what its project shows then is shown (see
 * `pageOfProject`), so that closing what is open in a project never leads to
 * another one. `state` and `history` are without the session and its page.
 */
function showingAfterLeft(state: PagesState, history: PageHistory, folder: PanelFolder): Shown {
  const strip = tabStrip(folder)
  const isUsed = leftSession(state, strip) !== null || hasOpenedTabs(layoutIn(state, strip))
  const next = isUsed ? leftPage(state, folder) : pageOfProject(state, folder.projectRoot)
  return showingEntry(
    state,
    isListed(state.projects, folder.projectRoot) ? visit(history, next) : history,
  )
}

/**
 * The rows once the sessions `closed` are no longer among `sessions`: where
 * one of them was picked for the left of its row, the one of the row shown
 * last that is still open is, by `history`, or none.
 */
function withoutLeft(
  rowSides: AppState['rowSides'],
  closed: readonly UiSession[],
  sessions: readonly UiSession[],
  history: PageHistory,
): AppState['rowSides'] {
  let changed = rowSides
  for (const session of closed) {
    const strip = tabStrip(session)
    if (changed[strip]?.left !== tabKey(session)) continue
    const open = agentSessions(sessions, strip)
    const last = history.entries
      .slice(0, history.index + 1)
      .flatMap(
        (page) => open.find(({ id }) => page.kind === 'session' && id === page.sessionId) ?? [],
      )
      .at(-1)
    changed = withSides(changed, strip, { left: last === undefined ? undefined : tabKey(last) })
  }
  return changed
}

/** The rows once tabs of the rows `strips` closed: full view ends as a row has none left in `layouts`. */
function withoutFullView(
  rowSides: AppState['rowSides'],
  strips: Iterable<string>,
  layouts: AppState['layouts'],
): AppState['rowSides'] {
  let changed = rowSides
  for (const strip of strips) {
    if (layouts[strip] === undefined && changed[strip]?.full === true) {
      changed = withSides(changed, strip, { full: false })
    }
  }
  return changed
}

function updateSession(
  sessions: UiSession[],
  id: string,
  changes: Partial<UiSession>,
): UiSession[] {
  return sessions.map((session) => (session.id === id ? { ...session, ...changes } : session))
}

/**
 * What takes the keyboard of a session: the field of its chat (see
 * `chatField`) while that shows over its terminal, or the terminal's.
 */
function sessionField(id: string | null): HTMLElement | null {
  const chat = id === null ? null : chatField(id)
  return chat ?? getSessionTerminal(id)?.terminal.textarea ?? null
}

/**
 * What a page of offers goes by in the window's document: a new tab's page by
 * the tab's id, and the one a session is started from by its row.
 */
export function offersId(page: NewTabPage | StartPage): string {
  return page.kind === 'new-tab' ? page.id : `start:${tabStrip(page.folder)}`
}

/** The page of offers that goes by `id` (see `offersId`), while it is shown. */
function shownOffers(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-offers="${CSS.escape(id)}"]`)
}

/** Puts the keyboard focus in such a page, unless something in it, or an open menu or dialog, has it. */
export function focusOffers(id: string): void {
  const shown = shownOffers(id)
  if (shown === null || shown.contains(document.activeElement) || overlayHasFocus()) return
  const target = shown.querySelector<HTMLElement>('[data-chat-field]') ?? shown
  target.focus({ preventScroll: true })
}

/** What can be out over the page: the sidebar, or the list of the settings' pages, and the file tree. */
export const FLOATING = '[data-slot="sidebar-container"], [data-file-tree]'

/** Puts a part of the window away, given by its selector: the keyboard focus goes back into the page, if it was in there. */
function putAway(part: string, change: () => void): void {
  const hadFocus = document.activeElement?.closest(part) != null
  change()
  if (hadFocus) focusCurrentTerminal()
}

/** Whether a page offers what can open: a new tab's, or the one a session is started from. */
function hasOffers(page: Page | null): page is NewTabPage | StartPage {
  return page?.kind === 'new-tab' || page?.kind === 'start'
}

/**
 * Puts the keyboard focus in what the current page shows: its session's
 * terminal or chat, its file's editor, its web page or what it offers.
 */
export function focusCurrentTerminal(): void {
  const { currentPage } = useAppStore.getState()
  if (currentPage?.kind === 'file') focusEditor(folderKey(currentPage.folder), currentPage.path)
  else if (currentPage?.kind === 'browser') focusBrowserTab(currentPage.id)
  else if (hasOffers(currentPage)) focusOffers(offersId(currentPage))
  else sessionField(currentSessionId(useAppStore.getState()))?.focus({ preventScroll: true })
}

/**
 * Where a menu or dialog moves the keyboard focus when it closes: into the
 * current session's terminal or chat, the current file's editor, the current
 * web page or the current page of offers, or when the user is in none of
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
  const under = focusUnderOverlay()
  if (under !== null) return under
  const { currentPage } = useAppStore.getState()
  if (currentPage?.kind === 'file') {
    focusEditor(folderKey(currentPage.folder), currentPage.path)
    return false
  }
  if (currentPage?.kind === 'browser') {
    focusBrowserTab(currentPage.id)
    return false
  }
  if (hasOffers(currentPage)) {
    const page = shownOffers(offersId(currentPage))
    const before = focusBeforeOverlays()
    // The pill that opened it, if one did.
    if (before !== false && before !== page && page?.contains(before)) return before
    // Focus the message box if the page has one, otherwise the page itself.
    const target = page?.querySelector<HTMLElement>('[data-chat-field]') ?? page
    target?.focus({ preventScroll: true })
    return false
  }
  const id = currentSessionId(useAppStore.getState())
  if (id === null) return focusBeforeOverlays()
  // A terminal that is not on screen yet takes the focus once it is.
  return sessionField(id) ?? false
}

/**
 * Before the settings dialog opens, what has the keyboard focus gives it up so
 * pending edits, such as an issue's description, save what was typed.
 */
function blurBeforeSettings(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

/**
 * Before another page is shown, what has the keyboard focus on the left, in a
 * pane or on a project's own page gives it up: a file's editor, say, goes on
 * showing when that page is elsewhere, and an issue's description being edited
 * saves what was typed.
 */
function blurPanes(): void {
  const focused = document.activeElement
  // A web page is shown over its pane, not in it.
  if (
    focused instanceof HTMLElement &&
    focused.closest('[data-left-side], [data-pane-id], [data-project-page], webview') !== null
  ) {
    focused.blur()
  }
}

export const useAppStore = create<AppState>()((set, get) => {
  const findSession = (id: string) => get().sessions.find((session) => session.id === id)
  const findIssue = (id: number) => get().issues.find((issue) => issue.id === id)

  /**
   * Puts a session in its place in its row, so that what a link clicked in it
   * leads to opens beside it: shown on the Tasks page, it may have none yet.
   */
  const placeInRow = (id: string) => set((state) => withPageShown(state, sessionPage(id)))

  /** Creates a session's terminal, wired to the session's process. */
  const openTerminal = (
    id: string,
    projectRoot: string,
    size?: { cols: number; rows: number },
  ): SessionTerminal => {
    const remote = parseRemotePath(projectRoot) !== null
    const fonts = useFontStore.getState().settings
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
        fontFamily: codeFontFamily(terminalFontOf(fonts)),
        fontSize: fonts.terminalFontSize,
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
            open: (file: string) => void get().openNamedFile(id, file),
          },
        }),
        // A link to a server the session's programs started opens beside it.
        openInHoot: (link: string, address: string) => {
          if (findSession(id) === undefined || !isLoopbackLink(link)) return false
          get().openLinkedPage(id, address)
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
    watchTerminal(id, terminal)
    terminals.set(id, sessionTerminal)
    arrivals.set(id, [])
    return sessionTerminal
  }

  /** Records which project the sidebar shows, by its root, and saves it. */
  const noteSidebarProject = (root: string) => {
    if (root === get().sidebarProject) return
    set({ sidebarProject: root })
    api.setSidebarProject(root)
  }

  /** The root of the project the current page is in; `undefined` for a page of no project. */
  const currentPageRoot = (): string | undefined => {
    const { currentPage } = get()
    if (currentPage !== null && isProjectPage(currentPage)) return currentPage.projectRoot
    return pageFolder(get(), currentPage)?.projectRoot
  }

  /**
   * Has the rest of the window follow the current page, which has just
   * become so, however it did. Its row of tabs is the one shown last from now
   * on (see `shownRows`). The sidebar then shows the project the page is in,
   * also another computer's; a page of no project leaves it as it is.
   */
  const followCurrentPage = () => {
    const { currentPage: page, projects } = get()
    const strip = pageStrip(get(), page)
    if (strip !== null) shownRows = [strip, ...shownRows.filter((row) => row !== strip)]
    const root = currentPageRoot()
    if (root === undefined || !isListed(projects, root)) return
    noteSidebarProject(root)
  }

  /**
   * Shows a page other than by going back or forward, a page of a row on its
   * side of it (see `withPageShown`), recording it in the history. Showing the
   * current page again only puts the keyboard focus in it. Unless `focus` is
   * false, the keyboard focus goes into the page: a session's terminal and a
   * page of offers take it once they are shown, a file's editor and a web page
   * here; the rest of the main area gives it up even when the page takes none,
   * as a picture does. What is out over the main area gives way to it, the
   * page shown already as well, as it was picked there.
   */
  const showPage = (page: Page, focus = true) => {
    const { currentPage, floating } = get()
    if (samePage(currentPage, page)) {
      if (floating !== null) set({ floating: null })
      // Also a page shown again becomes current again.
      followCurrentPage()
      if (focus && !isProjectPage(page) && page.kind !== 'changes') focusCurrentTerminal()
      return
    }
    if (focus) blurPanes()
    else sessionField(currentSessionId(get()))?.blur()
    set((state) => ({ ...showing(state, visit(state.history, page)), floating: null }))
    followCurrentPage()
    if (focus && page.kind === 'file') focusEditor(folderKey(page.folder), page.path)
    if (focus && page.kind === 'browser') focusBrowserTab(page.id)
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
   * pages that only the window has (see `pageProject`) once their project is
   * no longer listed, with their rows. When the current page is among them,
   * another takes its place (see `showingAfterLeft` and
   * `showingAfterClosing`), or for one that only the window has, the one shown
   * before it.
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
      const gone = (page: Page) => pageIn(page, ids) || hasLeft(listed, pageProject(page))
      const goneIssues = new Set(
        state.issues
          .filter((issue) => issue.projectId !== null && projectIds.has(issue.projectId))
          .map((issue) => issue.id),
      )
      // The history forgets the pages before it records the one shown instead.
      const history = forget(state.history, gone)
      const closed = state.sessions.filter((session) => ids.has(session.id))
      const sessions = state.sessions.filter((session) => !ids.has(session.id))
      // The rows of the closed sessions lose them.
      const strips = new Set(closed.map(tabStrip))
      let layouts = state.layouts
      for (const strip of strips) {
        layouts = withLayout(layouts, strip, layoutIn({ ...state, sessions }, strip))
      }
      for (const strip of rowsLeft({ projects: listed, layouts })) {
        layouts = withLayout(layouts, strip, null)
      }
      const rowSides = withoutFullView(
        withoutLeft(state.rowSides, closed, sessions, history),
        strips,
        layouts,
      )
      const { currentPage } = state
      let shown: Shown = { currentPage, history, layouts, rowSides }
      if (currentPage !== null && gone(currentPage)) {
        const after = { ...state, projects: listed, sessions, layouts, rowSides }
        const session = closed.find(({ id }) => id === currentSessionId(state))
        if (session === undefined) shown = showingEntry(after, history)
        else if (!isTerminal(session)) {
          shown = showingAfterLeft(after, history, sessionFolder(session))
        } else {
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
   * the row the main area shows, or while a project's own page or the settings
   * show in its place, of the page the sidebar's project showed last. It opens
   * in the row of no folder while that shows or without a project, and in
   * place of another computer's.
   */
  const folderForLooseFile = (): PanelFolder => {
    const state = get()
    const { currentPage } = state
    const inRow = pageStrip(state, currentPage) !== null
    const folder = pageFolder(state, inRow ? currentPage : pageOfSidebar(state))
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
      icon: createElement(Icon, { icon: ArchiveIcon }),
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
  const creatingProjectEnds: Array<(project: Project | null) => void> = []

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
    // processes the main process ends before it goes. With nothing open in
    // it, the row goes.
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
    for (const path of left) {
      if (openSessionsOf(get(), projectRoot, path).length === 0) leaveRow(projectRoot, path)
    }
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
          description: messages().common.setUpAgentFirst,
        })
        get().showAgentSetup()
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

  /** The ids of the sessions the keyboard shortcuts switch between, in order. */
  const switchOrder = (): string[] => orderedSessions(get()).map((session) => session.id)

  const selectAt = (index: number) => {
    const id = switchOrder()[index]
    if (id !== undefined) get().selectSession(id)
  }

  const selectRelative = (offset: 1 | -1) => {
    const id = relativeSession(switchOrder(), markedSessionId(get()), offset)
    if (id !== null) get().selectSession(id)
  }

  /**
   * Goes back (-1) or forward (1) among the pages shown: to the nearest one
   * that way that is not on screen beside the current one, or where all of
   * them are, to the nearest one.
   */
  const stepHistory = (offset: -1 | 1) => {
    const { history } = get()
    const stepped =
      step(history, offset, (page) => isOnScreen(get(), page)) ?? step(history, offset)
    const page = stepped && currentEntry(stepped)
    if (!stepped || page === null) return
    blurPanes()
    // The terminal view of a session takes the focus once it is shown.
    set((state) => ({ ...showing(state, stepped), floating: null }))
    if (page.kind === 'file') focusEditor(folderKey(page.folder), page.path)
    if (page.kind === 'browser') focusBrowserTab(page.id)
    followCurrentPage()
  }

  /**
   * Adds a session, which is shown at once unless `show` is false; its
   * terminal view starts the process with the size the terminal has on
   * screen, once it is shown. An agent's shows on the left of its row, a
   * Terminal's in a tab of the row's focused pane (see `openTab`). One that
   * continues another, whose tab key it has, is where that was, and
   * `createdAt` is then the other's. Returns its id.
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
    if (show) blurPanes()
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
      if (!show) return { sessions }
      const history = visit(state.history, sessionPage(id))
      return { sessions, ...showing({ ...state, sessions }, history), floating: null }
    })
    // One that is not shown leaves the sidebar at the project it shows.
    if (show) followCurrentPage()
    return id
  }

  /** Closes what ⌘W closes: the tab of the current page (see `closeTab`), which one on the left has not. */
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
      const rowSides = withoutFullView(state.rowSides, [strip], layouts)
      const history = forget(state.history, gone)
      const { currentPage } = state
      if (currentPage === null || !gone(currentPage)) return { layouts, rowSides, history }
      const closed = pageTab(state, currentPage)
      if (closed === null) return { layouts, rowSides, history }
      changed = true
      return showingAfterClosing(
        { ...state, layouts, rowSides },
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

  /** Closes the tabs that only their row has (see `tabProject`), once its worktree leaves the window. */
  const closeOwnTabs = (strip: string) => {
    const layout = get().layouts[strip]
    if (layout === undefined) return
    for (const tab of layoutTabs(layout)) {
      if (tabProject(tab) !== null) closePageTab(strip, tab)
    }
  }

  /**
   * Takes the row of a worktree that left the window, with nothing open in it,
   * out of the window too, with the page a session is started from there: the
   * project's own shows in its place (see `pageOfProject`).
   */
  const leaveRow = (projectRoot: string, strip: string) => {
    const gone = (page: Page) => page.kind === 'start' && tabStrip(page.folder) === strip
    let changed = false
    set((state) => {
      const rowSides = withSides(state.rowSides, strip, null)
      const history = forget(state.history, gone)
      const { currentPage } = state
      if (currentPage === null || !gone(currentPage)) return { rowSides, history }
      changed = true
      const after = { ...state, rowSides }
      return showing(after, visit(history, pageOfProject(after, projectRoot)))
    })
    if (changed) followCurrentPage()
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

  /**
   * The row shown, with the layout its right side shows, `null` while that
   * shows none, and whether the user is on that side.
   */
  const currentRow = (): {
    strip: string
    folder: PanelFolder | null
    layout: PaneLayout | null
    onRight: boolean
  } | null => {
    const state = get()
    const row = shownRow(state)
    if (row === null) return null
    return {
      ...row,
      layout: sidesOf(state, row.strip).right ? layoutIn(state, row.strip) : null,
      onRight: pageTab(state, state.currentPage) !== null,
    }
  }

  /** Changes what is kept of the two sides of a row. */
  const setSides = (strip: string, changes: RowSides) =>
    set((state) => ({ rowSides: withSides(state.rowSides, strip, changes) }))

  /**
   * Shows the right side of the row shown again, as it was. Beside the left
   * one, the user stays where they are; where it does not fit there, they go
   * to it.
   */
  const openRightSide = (strip: string) => {
    setSides(strip, { closed: false })
    if (!sidesOf(get(), strip).right) setSides(strip, { onRight: true })
    if (sidesOf(get(), strip).left) return
    const layout = layoutIn(get(), strip)
    const tab = layout === null ? null : shownTab(layout)
    if (tab !== null) get().selectTab(strip, tab)
  }

  /** Opens a new tab in the focused pane of the row shown; in that of no folder, none. */
  const openNewTabHere = () => {
    const folder = pageFolder(get(), get().currentPage)
    if (folder !== null) get().openNewTab(folder)
  }

  /**
   * Focuses the pane next to the focused one toward `direction`, if there is
   * one; left of the panes is the left side, whose neighbor is the pane
   * focused last. Where one of the two sides shows alone, the other does then
   * instead, unless the user closed it.
   */
  const focusNeighbor = (direction: Direction) => {
    const row = shownRow(get())
    const layout = row === null ? null : layoutIn(get(), row.strip)
    if (row === null || layout === null) return
    const { strip } = row
    if (pageTab(get(), get().currentPage) === null) {
      const isClosed = get().rowSides[strip]?.closed === true
      if (direction === 'right' && !isClosed) get().focusPane(strip, focusedPane(layout))
      return
    }
    const neighbor = neighborPane(layout, focusedPane(layout), direction)
    if (neighbor !== null) get().focusPane(strip, neighbor)
    else if (direction === 'left') get().focusLeft()
  }

  /** Shows the session on the left as a chat, or its terminal again (see `toggleChat`). */
  const toggleShownChat = () => {
    const strip = pageStrip(get(), get().currentPage)
    const session = strip === null ? null : leftSession(get(), strip)
    if (strip !== null && session !== null && sidesOf(get(), strip).left) toggleChat(session.id)
  }

  /**
   * Zooms the focused pane of the row shown, or stops its zoom; the only pane
   * goes in or out of full view instead, which looks the same. On the left,
   * ends full view, or else closes the right side, or shows it again.
   */
  const toggleZoomShown = () => {
    const row = currentRow()
    if (row === null) return
    const { strip, layout } = row
    if (!row.onRight && sidesOf(get(), strip).full) get().setFullView(false)
    else if (!row.onRight || layout === null) get().toggleRightSide()
    else if (Object.keys(layout.panes).length === 1) {
      get().setFullView(get().rowSides[strip]?.full !== true && layout.zoomed === null)
    } else set((state) => ({ layouts: withLayout(state.layouts, strip, toggleZoom(layout)) }))
  }

  /** Shares the room of every split of the row shown evenly, its two sides as they are at first. */
  const equalizeShown = () => {
    const row = currentRow()
    if (row === null) return
    get().equalizePanes(row.strip)
    setRightShare(PANES_SHARE)
  }

  /**
   * Moves the divider of the focused pane toward `direction` (see
   * `dividerToMove`), or where there is none that way, and on the left, the
   * edge between the two sides, where both show.
   */
  const moveDivider = (direction: Direction) => {
    const row = currentRow()
    if (row === null || row.layout === null) return
    const { strip, layout } = row
    const delta = direction === 'left' || direction === 'up' ? -DIVIDER_STEP : DIVIDER_STEP
    const divider = row.onRight ? dividerToMove(layout, focusedPane(layout), direction) : null
    const split = divider === null ? null : nodeAt(layout.root, divider.path)
    if (divider === null || split?.kind !== 'split') {
      const across = direction === 'left' || direction === 'right'
      if (across && sidesOf(get(), strip).left) moveRightEdge(delta, leastOf(strip, layout))
      return
    }
    const sizes = movedDivider(
      layout,
      divider.path,
      divider.index,
      split.sizes,
      delta,
      useRightSideStore.getState().room,
      PANE_MIN_SIZE,
    )
    if (sizes !== null) get().resizePanes(strip, divider.path, sizes)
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
    rowSides: {},
    columns: 1,
    floating: null,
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
    updates: null,
    appInfo: null,
    sessionHost: null,
    sidebarOpen: true,
    sidebarWidth: SIDEBAR_WIDTH.default,
    sidebarProject: null,
    sidebarResizing: false,
    sidebarEdgeDragging: false,
    fullScreen: false,
    windowFocused: false,
    appearance: DEFAULT_APPEARANCE,
    settingsOpen: false,
    settingsSection: null,

    async initializeWindow() {
      const fitColumns = () => {
        const columns = windowColumns(window.innerWidth)
        // What was out for want of a column has one now, or is asked for again.
        if (columns !== get().columns) set({ columns, floating: null })
      }
      fitColumns()
      window.addEventListener('resize', fitColumns)
      api.onToggleSidebarRequested(() => get().setSidebarOpen(!sidebarShown(get())))
      api.onToggleFilePanelRequested(() => get().toggleFileTree())
      api.onFullScreenChanged((fullScreen) => set({ fullScreen }))
      api.onWindowFocusChanged((windowFocused) => {
        set({ windowFocused })
        // What changed while the window was in the background shows in the file panel.
        if (windowFocused) useFilesStore.getState().refreshShown()
      })
      api.onAppearanceChanged((appearance) => set({ appearance }))
      const [
        { sidebarOpen, sidebarWidth, sidebarProject, sessionTabs, filePanel, fullScreen, focused },
        appearance,
      ] = await Promise.all([api.getWindowState(), api.getAppearance()])
      useFilesStore.getState().setLayout(filePanel)
      keptSessionTabs = sessionTabs
      set({
        sidebarOpen,
        sidebarWidth,
        sidebarProject,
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

      // Every terminal follows the font and size picked for them in the settings,
      // refitting any terminal currently on screen once its cell size changes.
      let fontChangeId = 0
      useFontStore.subscribe((state, previous) => {
        const font = terminalFontOf(state.settings)
        const fontSize = state.settings.terminalFontSize
        const isOtherFont = font !== terminalFontOf(previous.settings)
        if (!isOtherFont && fontSize === previous.settings.terminalFontSize) return
        const changeId = ++fontChangeId
        const fontFamily = codeFontFamily(font)
        const applyToTerminals = () => {
          for (const [id, sessionTerminal] of terminals.entries()) {
            setTerminalFont(sessionTerminal, fontFamily, fontSize)
            if (sessionTerminal.terminal.element?.isConnected) fitShownTerminal(id)
          }
        }
        applyToTerminals()
        if (isOtherFont && font !== null) {
          void loadTerminalFont(font).then(() => {
            if (changeId !== fontChangeId) return
            for (const [id, sessionTerminal] of terminals.entries()) {
              sessionTerminal.terminal.clearTextureAtlas()
              if (sessionTerminal.terminal.element?.isConnected) fitShownTerminal(id)
            }
          })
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
        // The pages of the projects a computer no longer lists go, as once it
        // is removed, and the first project listed shows its own.
        const { projects, history } = get()
        const isLeft = (page: Page) => hasLeft(projects, pageProject(page))
        if (rowsLeft(get()).length > 0 || history.entries.some(isLeft)) removePages(new Set())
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
            ...(info.chatView && { chatView: info.chatView }),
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
       * of this computer that were in their rows as Hoot quit are there again.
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
            ...withSessionsIn(state, own, keptSessionTabs ?? own.map(tabKey)),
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
      api.onUpdateStatusChanged((updates) => set({ updates }))
      api.onUpdateFailed((message) => {
        toast.error(messages().updates.couldNotUpdate, { description: message })
      })
      // Set as soon as it arrives, not with the reads below: a change
      // reported after it is newer, and must not be overwritten by it.
      void api.getUpdateStatus().then((updates) => set({ updates }))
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
      for (const resolve of creatingProjectEnds.splice(0)) resolve(result?.project ?? null)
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

    setYoloMode(on) {
      const launchSettings = withYoloMode(get().launchSettings, on)
      if (launchSettings !== null) set({ launchSettings })
      api.setYoloMode(on)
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
      set((state) =>
        state.providers === null
          ? {}
          : {
              providers: {
                ...state.providers,
                providers: state.providers.providers.filter((provider) => provider.id !== id),
              },
            },
      )
      api.removeProvider(id)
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

    moveAgent(id, place) {
      const { providers } = get()
      if (providers === null) return
      const { agents } = providers
      const from = agents.findIndex((agent) => agent.id === id)
      const to = agents.findIndex((agent) => agent.id === place)
      const moved = agents[from]
      if (moved === undefined || to === -1 || from === to) return
      const reordered = agents.toSpliced(from, 1).toSpliced(to, 0, moved)
      set({ providers: { ...providers, agents: reordered } })
      api.orderAgents(reordered.map((agent) => agent.id))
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
      if (!saved) return null
      const running = get().sessions.find(
        (session) => session.savedSessionId === id && isSessionRunning(session),
      )
      if (running) {
        // A session that is running only shows its page, without another process.
        if (show) showPage(sessionPage(running.id))
        return running.id
      }
      if (refusedWhileDeleting(saved.worktreePath, messages().sessions.couldNotOpen)) return null
      // Hoot starts nothing in a worktree or project folder that is gone, and
      // says why; the session stays below its row. One that went since Hoot
      // last looked does not start either: the main process says why then.
      if (saved.worktreePath === null) {
        if (get().projectFolders[saved.projectRoot]?.missing === true) {
          toast.error(messages().sessions.couldNotOpen, {
            description: messages().projects.folderMissing(saved.projectRoot),
          })
          return null
        }
      } else {
        const worktree = projectWorktreeRows(get(), saved.projectRoot).find(
          (row) => row.path === saved.worktreePath,
        )
        if (worktree?.missing === true) {
          toast.error(messages().sessions.couldNotOpen, {
            description: messages().worktrees.folderMissingAt(saved.worktreePath),
          })
          return null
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
      return addSession(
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

    async newWorktreeSession(projectRoot, worktreePath, agentId, options) {
      if (refusedWhileDeleting(worktreePath, messages().common.couldNotStartSession)) return null
      let id: string
      if (isRemotePath(projectRoot)) {
        // One of the agents of the other computer, as its menus list them.
        if (agentId === undefined) return null
        id = agentId
      } else {
        const { tools, providers } = get()
        if (agentsChecking(tools, providers)) return null
        const agent = chatAgent(tools, providers, agentId ?? null)
        if (agent === null || (agentId !== undefined && agent.id !== agentId)) {
          toast.error(messages().common.couldNotStartSession, {
            description: messages().common.setUpAgentFirst,
          })
          get().showAgentSetup()
          return null
        }
        id = agent.id
      }
      const { railSentAt, ...sessionOptions } = options ?? {}
      const hasOptions = Object.keys(sessionOptions).length > 0
      const result = await api
        .createSavedSession(projectRoot, worktreePath, id, hasOptions ? sessionOptions : undefined)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error(messages().common.couldNotStartSession, { description: result.message })
        return null
      }
      return get().openCreatedSession(result.session, {
        firstMessage: sessionOptions.firstMessage,
        railSentAt,
      })
    },

    newTerminalSession(projectRoot, worktreePath) {
      if (refusedWhileDeleting(worktreePath, messages().common.couldNotStartSession)) return
      addSession(projectRoot, 'shell', worktreePath)
    },

    newTerminalBeside(sessionId) {
      const session = findSession(sessionId)
      if (session === undefined) return null
      const { projectRoot, worktreePath } = session
      if (refusedWhileDeleting(worktreePath, messages().common.couldNotStartSession)) return null
      placeInRow(sessionId)
      return addSession(projectRoot, 'shell', worktreePath)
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

    openCreatedSession(session, { show = true, firstMessage, railSentAt } = {}) {
      if (!show) {
        startUnseen(session)
        return null
      }
      set((state) => ({
        savedSessions: state.savedSessions.some((saved) => saved.id === session.id)
          ? state.savedSessions
          : [...state.savedSessions, session].toSorted((a, b) => a.createdAt - b.createdAt),
      }))
      const sessionId = get().openSavedSession(session.id)
      if (
        sessionId !== null &&
        firstMessage !== undefined &&
        firstMessage !== '' &&
        !isRemotePath(session.projectRoot) &&
        canStartAsChat(session.toolId, get().agents)
      ) {
        seedStartingChat(sessionId, session.toolId, firstMessage, railSentAt ?? Date.now())
      }
      return sessionId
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
          get().showAgentSetup()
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
              ...(result.session.chatView && { chatView: result.session.chatView }),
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

    showBeside(id) {
      const session = findSession(id)
      const row = shownRow(get())
      if (session === undefined || row?.strip !== tabStrip(session)) return
      if (isTerminal(session)) {
        set((state) => ({
          layouts: withTabShown(state, { strip: row.strip, tab: sessionTab(tabKey(session)) }),
        }))
      } else setSides(row.strip, { left: tabKey(session) })
    },

    focusLeft(focus = true) {
      const folder = shownRow(get())?.folder
      if (folder != null) showPage(leftPage(get(), folder), focus)
    },

    toggleRightSide() {
      const row = shownRow(get())
      if (row === null || row.folder === null) return
      const { strip, folder } = row
      if (sidesOf(get(), strip).right) {
        if (pageTab(get(), get().currentPage) !== null) get().focusLeft()
        setSides(strip, { onRight: false })
        // Where the two take turns, it is gone now, and back once there is room for both.
        if (sidesOf(get(), strip).right) setSides(strip, { closed: true })
        return
      }
      if (layoutIn(get(), strip) === null) get().openNewTab(folder)
      else openRightSide(strip)
    },

    setFullView(full, held = false) {
      const row = shownRow(get())
      const layout = row === null || row.folder === null ? null : layoutIn(get(), row.strip)
      if (row === null || layout === null) return
      const { strip } = row
      const onRight = pageTab(get(), get().currentPage) !== null
      set((state) => ({
        layouts: full ? state.layouts : withLayout(state.layouts, strip, stopZoom(layout)),
        // It begins on the right, also while the edge is held with the user on the left.
        rowSides: withSides(state.rowSides, strip, { full, onRight: full || onRight }),
      }))
      if (full && !held && !onRight) openRightSide(strip)
    },

    toggleFileTree(paneId) {
      if (get().settingsOpen) return
      const row = shownRow(get())
      const before = row === null || row.folder === null ? null : layoutIn(get(), row.strip)
      if (row === null || before === null) return
      const { strip } = row
      const files = useFilesStore.getState()
      const shown = shownTree(get())
      if (shown !== null && (paneId === undefined || paneId === shown.paneId)) {
        if (!shown.docked) get().closeFloating()
        else putAway('[data-file-tree]', () => files.setPanelOpen(false))
        return
      }
      const focused = focusedPane(before)
      const pane = paneId ?? (showsFile(before.panes[focused]) ? focused : treePanes(before)[0])
      if (pane === undefined) return
      if (!sidesOf(get(), strip).right) openRightSide(strip)
      const layout = { ...(layoutIn(get(), strip) ?? before), tree: pane }
      set((state) => ({ layouts: withLayout(state.layouts, strip, layout) }))
      const { mainWidth: main, share } = useRightSideStore.getState()
      const panes = widthWithin(share * main, panesWidths(main, leastOf(strip, layout)))
      if (treeDocks(layout, pane, sidesOf(get(), strip).left, { main, panes })) {
        files.setPanelOpen(true)
      } else set({ floating: 'files' })
    },

    closeFloating() {
      if (get().floating !== null) putAway(FLOATING, () => set({ floating: null }))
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
      closePageTab(strip, tab)
    },

    closeTabRange(strip, tab, range) {
      const layout = layoutIn(get(), strip)
      if (layout === null) return
      for (const closing of tabsInRange(layout, tab, range)) get().closeTab(strip, closing)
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

    openFile(folder, path, { focus, fromTree, paneId, line }) {
      if (path === '' || isFolderPath(path)) return
      const strip = tabStrip(folder)
      const key = folderKey(folder)
      const tab = fileTab(key, path)
      const files = useFilesStore.getState().folders[key]
      const isOpen = files?.tabs.some((candidate) => candidate.path === path) === true
      const before = layoutIn(get(), strip)
      const from = isOpen && before !== null ? paneOf(before, tab) : null
      const treePane = fromTree === true ? shownTree(get())?.paneId : undefined
      const rowWith = (state: AppState): PaneLayout => {
        const layout = layoutIn(state, strip)
        const pane = paneId ?? (from === null ? treePane : undefined)
        if (layout !== null && pane !== undefined && layout.panes[pane] !== undefined) {
          return openTab(layout, tab, pane)
        }
        // A file open in a pane shows there.
        if (layout !== null && from !== null) return activateTab(layout, tab)
        return withTabOpen(state, strip, tab)
      }
      set((state) => ({ layouts: withLayout(state.layouts, strip, rowWith(state)) }))
      showPage(filePage(folder, path), focus)
      useFilesStore.getState().openFile(folder, path)
      const layout = layoutIn(get(), strip)
      const moved = from !== null && layout !== null && paneOf(layout, tab) !== from
      if (focus && moved) focusMovedEditor(tab)
      if (focus && line !== undefined) focusEditor(key, path, line)
    },

    async openNamedFile(sessionId, file, line) {
      const session = findSession(sessionId)
      if (session === undefined) return
      const folder = sessionFolder(session)
      const path = await api.openNamedFile(folder, file)
      if (path === null) {
        toast.error(messages().files.missing)
        return
      }
      placeInRow(sessionId)
      get().openFile(folder, path, { focus: true, line })
    },

    startOpeningFile(folder, paneId) {
      set({ openingFile: { folder, paneId } })
    },

    finishOpeningFile(path) {
      const { openingFile } = get()
      set({ openingFile: null })
      if (openingFile === null || path === null) return
      const { folder, paneId } = openingFile
      get().openFile(folder, path, { focus: true, fromTree: paneId === undefined, paneId })
    },

    openPage(folder, url) {
      const open = openAt(folder, url)
      if (open !== undefined) get().selectTab(tabStrip(folder), browserTab(open.id))
      else get().openBrowser(folder, url, { focus: true })
    },

    openLinkedPage(sessionId, url) {
      const session = findSession(sessionId)
      if (session === undefined) return
      placeInRow(sessionId)
      get().openPage(sessionFolder(session), url)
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
      const row = layoutIn(get(), strip) ?? newLayout(newPaneId())
      const paneId = focusedPane(row)
      const active = row.panes[paneId]?.active ?? null
      const replaced = active !== null && isNewTab(active) ? tabPage(get(), strip, active) : null
      const layout =
        active !== null && isNewTab(active)
          ? openTab(row, browserTab(id), paneId)
          : placeTab(row, browserTab(id), paneId, undefined, false)
      set((state) => ({
        layouts: withLayout(state.layouts, strip, layout),
        ...(replaced === null
          ? {}
          : { history: forget(state.history, (page) => samePage(page, replaced)) }),
      }))
      return { id, opened: true, paneId }
    },

    openBrowser(folder, url, { focus }) {
      const strip = tabStrip(folder)
      const id = useBrowserStore.getState().open(folder, url)
      // An extension opened it, such as one the user just turned on there.
      if (get().settingsOpen) return id
      set((state) => ({
        layouts: withLayout(state.layouts, strip, withTabOpen(state, strip, browserTab(id))),
      }))
      showPage(browserPage(strip, id), focus)
      return id
    },

    openNewTab(folder, paneId) {
      const strip = tabStrip(folder)
      if (paneId === undefined && !sidesOf(get(), strip).right) {
        const existing = layoutIn(get(), strip)
        const active = existing === null ? null : shownTab(existing)
        if (active !== null && !hasOpenedTabs(existing)) {
          get().selectTab(strip, active)
          return
        }
      }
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
      // In the row of no folder, nothing opens but files, from outside.
      if (row === null || row.folder === null) return
      const { strip, folder, layout } = row
      if (layout === null) {
        if (layoutIn(get(), strip) === null) get().openNewTab(folder)
        else openRightSide(strip)
        return
      }
      const paneId = newPaneId()
      const page = anotherNewTab(folder)
      const tab = newTabTab(page.id, folder.projectRoot)
      const split = openTab(splitPane(layout, focusedPane(layout), side, paneId), tab, paneId)
      set((state) => ({ layouts: withLayout(state.layouts, strip, split) }))
      showPage(page)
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
      if (get().settingsOpen) {
        if (shortcut.kind === 'settings') get().showSettings()
        return
      }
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
          get().toggleFileTree()
          break
        case 'chat':
          toggleShownChat()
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
      if (get().settingsOpen) return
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
        case 'toggle-chat':
          toggleShownChat()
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
      if (get().settingsOpen) {
        if (section) set({ settingsSection: section })
        return
      }
      blurBeforeSettings()
      set({ settingsOpen: true, settingsSection: section ?? null, floating: null })
    },

    showAgentSetup() {
      const { tools } = get()
      const usable = CODING_TOOLS.some((tool) => toolStatus(tools, tool) === 'available')
      get().showSettings(usable ? 'agents' : 'harnesses')
    },

    selectSettingsSection(section) {
      set({ settingsSection: section })
    },

    leaveSettings() {
      if (!get().settingsOpen) return
      set({ settingsOpen: false })
    },

    setAppearance(appearance) {
      if (appearance === get().appearance) return
      set({ appearance })
      api.setAppearance(appearance)
    },

    showTasks() {
      const project = shownProject(get())
      if (project === null) return
      leaveTaskForm()
      get().showProjectPage(project.root, 'tasks')
    },

    showNewTask() {
      const project = shownProject(get())
      if (project === null) return
      showBesideTasks('new')
      get().showProjectPage(project.root, 'tasks')
    },

    showScheduled() {
      const project = shownProject(get())
      if (project === null) return
      showScheduledTask(undefined)
      get().showProjectPage(project.root, 'scheduled')
    },

    showProjectPage(root, kind) {
      showPage(projectPage(root, kind))
    },

    showChanges(projectRoot, worktreePath, filePath) {
      if (!changesOpen(projectRoot, worktreePath)) resetChangesView(worktreePath)
      if (filePath !== undefined) focusChangesFile(worktreePath, filePath)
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
      if (state.settingsOpen) return
      if (!sidebarDocks(state.columns)) {
        if (open) set({ floating: 'sidebar' })
        else state.closeFloating()
        return
      }
      if (open === state.sidebarOpen) return
      // The main area gets a column with it, or loses one.
      set({ sidebarOpen: open, floating: null })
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
      const { floating } = get()
      noteSidebarProject(root)
      showPage(pageOfProject(get(), root))
      // Picked in a sidebar that is out over the page, the project lists its sessions there.
      if (floating !== null) set({ floating })
    },

    showStart(folder) {
      showPage(startPage(folder))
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
      const { updates } = get()
      // The look starts at once, as the page asking for it shows: the main
      // process says so a moment later, or that it did not start one.
      if (updates !== null && updates.check.kind !== 'unsupported') {
        set({ updates: { ...updates, check: { kind: 'checking' } } })
      }
      api.checkForUpdates()
    },

    setAutomaticUpdates(on) {
      api.setAutomaticUpdates(on)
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
        get().showAgentSetup()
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

// Which of this computer's sessions are in their rows is kept for when Hoot
// starts again, from when the window has those that were kept last.
useAppStore.subscribe((state, previous) => {
  const isSame = state.layouts === previous.layouts && state.rowSides === previous.rowSides
  if (!state.opened || (previous.opened && isSame)) return
  const tabs = ownSessionTabs(state)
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
