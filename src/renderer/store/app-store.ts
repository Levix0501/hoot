import { ArchiveIcon } from 'lucide-react'
import { createElement, type ReactNode } from 'react'
import { create } from 'zustand'
import {
  type AgentFollow,
  type AgentOperationSummary,
  type AgentsState,
  type InstallRoute,
} from '../../shared/agents'
import type { AppInfo } from '../../shared/app-info'
import type { HookEventReport } from '../../shared/hoot-cli'
import type { SessionHostStatus, SessionSnapshot } from '../../shared/pty-protocol'
import { DEFAULT_APPEARANCE, type Appearance } from '../../shared/appearance'
import { ISSUE_WORKFLOW } from '../../shared/built-in-workflow'
import {
  agentsChecking,
  chatAgent,
  chatName,
  usableChatAgents,
  type ArchivedSessionInfo,
  type ChatInfo,
  type SavedSessionInfo,
} from '../../shared/chats'
import {
  blockedByIdsOf,
  blockingIdsOf,
  waitCounts,
  waitedOnIds,
  type Dependencies,
  type Dependency,
  type WaitCounts,
} from '../../shared/dependencies'
import type {
  AddProjectConfirmation,
  AddProjectResult,
  AgentResult,
  ArchiveChatResult,
  LabelChangeRequest,
  NewLabelRequest,
  Project,
  ProviderChangeResult,
  ProviderResult,
  SessionCommand,
  SessionStartAnswer,
  ToolsState,
} from '../../shared/ipc'
import { issueWorktree } from '../../shared/issue-worktrees'
import { ISSUES_GROUP_HEIGHT, issuesGroupHeightWithin } from '../../shared/issues-group-height'
import {
  isCompleted,
  isIssueOpen,
  issueIdentifier,
  issueTitle,
  statusOnceStarted,
  type Issue,
  type IssueChanges,
  type IssuePriority,
  type IssueStatus,
  type IssueView,
  type NewIssue,
} from '../../shared/issues'
import {
  labelsOfIssue,
  type LabelActor,
  type LabelEvent,
  type Labels,
  type NamedLabel,
} from '../../shared/labels'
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
import { folderKey, isFolderPath, type PanelFolder } from '../../shared/files'
import type { ProjectFolderInfo } from '../../shared/project-folders'
import {
  isRemotePath,
  parseRemoteId,
  parseRemotePath,
  remoteLinkTarget,
  remotePath,
  type RemoteComputer,
} from '../../shared/remote'
import type { SidebarGroupId } from '../../shared/sidebar-groups'
import { SIDEBAR_WIDTH, sidebarWidthWithin } from '../../shared/sidebar-width'
import { startBlockers, startBlockerText, type StartBlocker } from '../../shared/start-blockers'
import { parentOf, subIssueIdsOf, type ParentChange, type SubIssues } from '../../shared/sub-issues'
import { getTool, normalizeHarnessOrder, type CodingToolId, type ToolId } from '../../shared/tools'
import type { UpdateCheck, UpdateState } from '../../shared/updates'
import {
  workflowProgress,
  type WorkflowDefinition,
  type WorkflowProgress,
} from '../../shared/workflows'
import type { CreateIssueWorktreeResult, WorktreeInfo } from '../../shared/worktrees'
import { afterHookEvent, afterTitle, type Attention, type Failure } from '../lib/session-state'
import { api } from '../lib/api'
import { computerOfId } from '../lib/issue-projects'
import { isOnList, type ProjectChoice } from '../lib/project-choices'
import type { SessionShortcut } from '../lib/session-shortcuts'
import { toast } from '../lib/toast'
import { useRemoteStore } from './remote-store'
import {
  afterProgramStatus,
  ProgramStatusRecords,
  type ProgramState,
} from '../../shared/program-status'
import {
  createSessionTerminal,
  setTerminalColorScheme,
  setTerminalInputEnabled,
  systemColorScheme,
  type SessionTerminal,
} from '../terminal/session-terminal'
import {
  canStep,
  currentEntry,
  emptyHistory,
  filePage,
  forget,
  issueListPage,
  issuePage,
  issueTabPage,
  isSettingsPage,
  routinesPage,
  samePage,
  sessionPage,
  settingsPage,
  step,
  visit,
  type Page,
  type PageHistory,
} from './page-history'
import {
  focusEditor,
  focusNextEditor,
  setFileOpener,
  setFileTabsRenamer,
  useFilesStore,
  type FolderFiles,
} from './files-store'
import {
  activateTab,
  dividerToMove,
  equalize,
  fileTab,
  focusedPane,
  focusPane as focusPaneIn,
  issueTab,
  layoutTabs,
  movedDivider,
  neighborPane,
  newLayout,
  nodeAt,
  paneBoxes,
  paneOf,
  placeTab,
  placeTabBeside,
  removePane,
  renameTabs,
  resizeSplit,
  sessionTab,
  splitPane,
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
import {
  CHAT_TABS,
  currentAfterClosing,
  inTabOrder,
  relativeSession,
  sidebarOrder,
  tabKey,
  tabStrip,
} from './session-order'
import { worktreeRows, type WorktreeRow } from './worktree-rows'

/** The pages of the settings, in the order the settings list them. */
export type SettingsSection =
  | 'agents'
  | 'providers'
  | 'computers'
  | 'appearance'
  | 'labels'
  | 'archive'
  | 'about'

/**
 * How the issue list's Label filter matches the labels checked in it: issues
 * with any of them, or with all of them.
 */
export type LabelMatch = 'any' | 'all'

/** A session as the window shows it. */
export interface UiSession {
  id: string
  projectRoot: string
  /**
   * The root of the worktree it runs in, or `null` for the project's main
   * worktree, its own folder, and for a chat.
   */
  worktreePath: string | null
  /** The chat whose agent it runs, which belongs to no project; `null` for a session. */
  chatId: string | null
  /**
   * For a chat's session, the folder whose row of tabs it is open in, beside
   * the folder's own sessions, as a chat opened while that row shows is (see
   * `tabStrip`); `null` for one in the chats' row, and for every other
   * session.
   */
  openIn: PanelFolder | null
  /**
   * The saved session whose agent it runs, in the worktree or the project's
   * own folder; `null` for every other session.
   */
  savedSessionId: string | null
  toolId: ToolId
  /**
   * The agent a session that is no chat's or saved session's starts with, by
   * its id, as one sent an issue does; `null` for every other session.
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
   * continues a saved session or a chat after an unexpected end has the time
   * of the one it replaces, whose tab's place it keeps.
   */
  createdAt: number
}

/** Whether a session's process started, or why it did not. */
export type LaunchResult = { ok: true } | { ok: false; message: string }

/**
 * An issue open in a tab, in the row of tabs of a folder, as an issue opened
 * while that row shows is.
 */
export interface OpenIssue {
  issueId: number
  folder: PanelFolder
}

/** What is entered in the new issue dialog, before the issue is created. */
export interface NewIssueDraft {
  title: string
  /** Markdown. */
  description: string
  status: IssueStatus
  priority: IssuePriority
  /** The project the issue is to belong to, or `null` for none. */
  projectId: ProjectChoice
}

/**
 * What the new issue dialog starts with: an issue in the backlog, without a
 * priority or a project.
 */
export const emptyNewIssueDraft: NewIssueDraft = {
  title: '',
  description: '',
  status: 'backlog',
  priority: 0,
  projectId: null,
}

/** What is entered in the card for a new sub-issue, before the issue is created. */
export type SubIssueDraft = NewIssueDraft

/**
 * The picker of issues open for an issue: of its parent, for Sub-issue of…;
 * of issues to become its sub-issues, for Parent of…; of an issue it is to be
 * blocked by, for Blocked by…; or of an issue to be blocked by it, for
 * Blocking….
 */
export interface IssuePicker {
  kind: 'parent' | 'sub-issues' | 'blocked-by' | 'blocking'
  issueId: number
}

/**
 * The dialog for a new issue with a dependency on an issue, open from its
 * Blocked by… picker, for a new issue that blocks it (`blocked-by`), or from
 * its Blocking… picker, for one blocked by it (`blocking`); with the title
 * typed in the picker's search field.
 */
export interface DependentIssueDialog {
  kind: 'blocked-by' | 'blocking'
  issueId: number
  title: string
}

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

export interface AppState {
  initialized: boolean
  projects: Project[]
  /** Each project's worktrees as Git lists them, by project root, once they have been read. */
  worktrees: Record<string, WorktreeInfo[]>
  /** The last known state of every worktree listed since Hoot started, by root. */
  knownWorktrees: Record<string, WorktreeInfo>
  /**
   * Each project's own folder, by project root, once Hoot has looked at it:
   * whether it is there, and what is checked out in it, which its Local row
   * shows.
   */
  projectFolders: Record<string, ProjectFolderInfo>
  /** What the open New Worktree dialog was opened for. */
  newWorktree: NewWorktreeRequest | null
  worktreeRemoval: WorktreeRemoval | null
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
  /** Every chat, in the order of the sidebar's Chats group. */
  chats: ChatInfo[]
  /**
   * Every saved session, oldest first, as they show below their worktrees and
   * their projects' Local rows.
   */
  savedSessions: SavedSessionInfo[]
  /**
   * How each row of tabs, by its key (see `tabStrip`), is split into panes,
   * and which tab each pane shows (see `pane-layout.ts`). A row's tabs are
   * its sessions' and, for a folder, its open files' and issues'; a tab that
   * closes leaves it, so that it comes last when it opens again. A row
   * without tabs has none.
   */
  layouts: Readonly<Record<string, PaneLayout>>
  /**
   * The issues open in tabs, in the order they opened, each in the row of
   * one folder: an issue is open in one row at most.
   */
  openIssues: readonly OpenIssue[]
  /**
   * The pane a split just added, by its row and id, while it waits for a
   * session to start in it from the menu it opens with: it goes once the
   * menu closes without one (`starting` false), or once what was picked
   * started nothing there.
   */
  pendingPane: { strip: string; paneId: string; starting: boolean } | null
  /** Whether a line between panes is being dragged. */
  paneResizing: boolean
  /**
   * A folder the user picked to add as a project, while Hoot asks whether to
   * run `git init` there or make its first commit.
   */
  addProjectConfirmation:
    | (AddProjectConfirmation & {
        fileCount: number
        hasGitignore: boolean
      })
    | null
  /**
   * The issues whose start button is creating a worktree for them, until
   * their session shows or creating it fails.
   */
  startingIssues: readonly number[]
  /**
   * The issues whose send button is creating a worktree for them, until
   * their session opens or creating it fails.
   */
  sendingIssues: readonly number[]
  /**
   * The issues whose start button or Start new session was clicked to start
   * a session for them, from the click until their session shows in the
   * sidebar, or the start ends without one: one entry for each start.
   */
  issueStarts: readonly number[]
  /** What the window shows; `null` for the empty page. */
  currentPage: Page | null
  /** The pages shown one after another, for going back and forward. */
  history: PageHistory
  /** The issues without a project, and those of the projects in the list. */
  issues: Issue[]
  /**
   * Every label and group, and the labels of every issue, those of removed
   * projects included; the version is -1 until they have been read.
   */
  labels: Labels
  /**
   * The activity of the labels of the issues Hoot shows, by issue id, in the
   * order it happened.
   */
  labelEvents: Record<number, LabelEvent[]>
  /**
   * The parent of every issue that has one, those of removed projects
   * included; the version is -1 until they have been read.
   */
  subIssues: SubIssues
  /**
   * Every dependency, those of the issues of removed projects included; the
   * version is -1 until they have been read.
   */
  dependencies: Dependencies
  /** The picker of issues open for an issue, from Sub-issue of…, Parent of…, Blocked by… or Blocking…. */
  issuePicker: IssuePicker | null
  /** The dialog for a new issue with a dependency, open from a picker's last item. */
  dependentIssueDialog: DependentIssueDialog | null
  /**
   * What is checked in the issue list's Project filter: projects of the list,
   * and `null` for No project. The list shows every issue while nothing is
   * checked, as when Hoot starts.
   */
  checkedProjects: ProjectChoice[]
  /**
   * The labels checked in the issue list's Label filter, by id. The list
   * shows every issue while none is checked, as when Hoot starts.
   */
  checkedLabels: number[]
  /** Whether the Label filter shows the issues with any of its labels, or with all of them. */
  labelMatch: LabelMatch
  /** The view the issue list shows: all issues when Hoot starts. */
  issueView: IssueView
  /** The status groups the issue list has collapsed: none when Hoot starts. */
  collapsedIssueGroups: IssueStatus[]
  /** Whether the new issue dialog is open. It closes when the page shown changes. */
  newIssueDialogOpen: boolean
  /**
   * What is entered in the new issue dialog, wherever it is opened, until the
   * issue is created or Hoot quits.
   */
  newIssueDraft: NewIssueDraft
  /** An issue the user asked to delete, while Hoot asks for confirmation. */
  issueDeletion: number | null
  /** The session the rename dialog is open for. */
  renamingSessionId: string | null
  /** The chat the rename dialog is open for. */
  renamingChatId: string | null
  /** The saved session the rename dialog is open for. */
  renamingSavedSessionId: string | null
  /** The chats and saved sessions the user archived, last archived first. */
  archivedSessions: ArchivedSessionInfo[]
  /** An archived chat or saved session the user asked to delete for good, by its id, while Hoot asks for confirmation. */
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
  /** Where Hoot is with a newer version of itself, which an Update button beside Settings offers. */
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
   * The height of the sidebar's Issues group in CSS pixels, as it was last
   * resized; a sidebar too low for it to leave the rows above it their room
   * shows it lower.
   */
  issuesGroupHeight: number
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
  /** The groups collapsed in the sidebar; every other group is expanded. */
  collapsedGroups: ReadonlySet<SidebarGroupId>
  /** The projects collapsed in the sidebar, by id; every other project is expanded. */
  collapsedProjects: ReadonlySet<number>
  /** The worktrees collapsed in the sidebar, by root; every other worktree is expanded. */
  collapsedWorktrees: ReadonlySet<string>
  /**
   * The projects whose Local row is collapsed in the sidebar, by root; every
   * other project's Local row is expanded.
   */
  collapsedLocal: ReadonlySet<string>
  /** Whether the window is in full screen. */
  fullScreen: boolean
  /** Whether the window is the system's active window. */
  windowFocused: boolean
  /** The appearance picked in the settings. */
  appearance: Appearance
  /**
   * The page of the settings shown last since Hoot started, which they show
   * again when they are shown; `null` until one is chosen, while they show
   * the first page of their list. Showing another is not recorded in the
   * history.
   */
  settingsSection: SettingsSection | null

  /**
   * Reads the window's state and the appearance picked, and follows their
   * changes. Called before the first render, so that the sidebar opens as it
   * was left, without sliding.
   */
  initializeWindow(): Promise<void>
  initialize(): Promise<void>
  addProject(): Promise<void>
  removeProject(root: string): Promise<void>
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
   * Opens a new chat with an agent, by its id, or with the default agent
   * while it can be used, else the first agent that can: a chat of the agent,
   * shown in the main area, and its agent's process started. Without an
   * agent that can be used, opens the Agents page and says that one must be
   * set up. Until the first detection of the agents finishes, nothing happens.
   * With another computer's id, the chat is that computer's, with one of its
   * agents, as its menus list them, and runs there.
   */
  newChat(agentId?: string, computerId?: string): Promise<void>
  /**
   * Shows a chat's page and, when no process of it runs, starts its agent in
   * the chat's folder, continuing its conversation; a chat that ended
   * unexpectedly continues in a new session. While the main area shows the
   * row of tabs of a folder, the chat opens there, beside the focused pane
   * (see `placeTabBeside`), leaving the row it was open in; otherwise it
   * shows where it is open, or in the chats' row.
   */
  openChat(chatId: string): void
  /**
   * Opens a saved session's page: when its agent does not run, starts it in
   * the worktree, or in the project's own folder, with the session's agent,
   * continuing its conversation — or, for a worktree or project folder that
   * is gone, says so instead and starts nothing.
   */
  openSavedSession(id: string): void
  /** Continues a saved session whose agent ended unexpectedly, as its Resume button does. */
  resumeSavedSession(id: string): void
  /**
   * Makes a saved session in a worktree, or with `null` for the worktree, in
   * the project's own folder, and opens it: of an agent, by its id, or
   * without one, of the agent a new chat would start with. Without an agent
   * that can be used, opens the Agents page and says that one must be set
   * up. Until the first detection of the agents finishes, nothing happens.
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
  /** Opens a chat created outside `newChat` (such as by a routine), showing its page. */
  openCreatedChat(chat: ChatInfo): void
  /** Opens a saved session the New Worktree dialog made, showing its page. */
  openCreatedSession(session: SavedSessionInfo): void
  /**
   * Closes a saved session's open session, as its × does. The saved session
   * stays, to continue later.
   */
  closeSavedSession(id: string): void
  startRenamingSavedSession(id: string): void
  /** Ends renaming a saved session; `null` keeps its name as it was. */
  finishRenamingSavedSession(id: string, name: string | null): void
  /** Confirms or cancels adding a folder that needs `git init` or its first commit. */
  answerAddProject(confirmed: boolean): Promise<void>
  /** Continues a chat whose agent ended unexpectedly, as its Resume button does. */
  resumeChat(chatId: string): void
  /**
   * Closes a chat's open session, as its × does. The chat stays, to continue
   * later.
   */
  closeChat(chatId: string): void
  /**
   * Archives a chat or saved session, as the button on its row does: at once
   * it leaves the sidebar for the Archive page and its sessions the window,
   * as closing them does, with a toast that can undo it; a running agent
   * ends meanwhile. One that never got a message goes as its agent ends, as
   * on closing it, without a toast. Says why when it cannot be archived.
   */
  archiveSession(id: string): Promise<void>
  /**
   * Brings an archived chat or saved session back to the sidebar, as the
   * toast's Undo and the Archive page do; one being archived, once it is.
   */
  unarchiveSession(id: string): Promise<void>
  /**
   * Asks for confirmation before an archived chat or saved session is deleted
   * for good, by its id.
   */
  requestDeleteArchivedSession(id: string): void
  /**
   * Deletes the archived chat or saved session asked about, once confirmed:
   * it leaves the Archive page for good, and a chat's own folder goes to the
   * Trash. Says why when it cannot be deleted.
   */
  answerDeleteSession(confirmed: boolean): Promise<void>
  startRenamingChat(chatId: string): void
  /** Ends renaming a chat; `null` keeps its name as it was. */
  finishRenamingChat(chatId: string, name: string | null): void
  /**
   * Starts work on an open issue, as its start button does. While a session
   * opened from the issue is in the sidebar, shows the one opened last,
   * whatever project the issue belongs to since. Otherwise, unless work on
   * it cannot be started now, opens a session for it as `startNewSession`
   * does.
   */
  startIssue(issueId: number): Promise<void>
  /**
   * Opens another session for an issue, as its Start new session does,
   * unless work on it cannot be started now, when it says why: saves the
   * changes to the issue made so far, then starts Claude Code, as the Agents
   * page has it, in the issue's worktree in the project it belongs to, after
   * creating one when it has none; the session is shown once it is added,
   * whatever page is shown by then, and is sent the issue.
   */
  startNewSession(issueId: number): Promise<void>
  /**
   * Starts a session for an issue as hoot asked, as `startNewSession` does,
   * without showing it, with `prompt` as its first message when one is
   * given; settles once it has started, or could not.
   */
  startSessionForAgent(issueId: number, prompt: string | null): Promise<SessionStartAnswer>
  /**
   * Creates a new worktree for an issue in its project and opens a new saved
   * session of the chosen agent in it, sent the issue as its first message.
   * Moves an issue in the backlog or to do to In Progress once sent.
   */
  sendIssueToAgent(issueId: number, agentId: string): Promise<void>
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
   * Closes a tab: its session, as closing the session does, its file once its
   * edits are saved, or its issue.
   */
  closeTab(strip: string, tab: PaneTab): void
  /**
   * Opens a file of a folder in a tab of its own, beside the focused pane of
   * the folder's row of tabs (see `placeTabBeside`), or shows it in the pane
   * it is open in; its editor takes the keyboard focus with `focus`.
   */
  openFile(folder: PanelFolder, path: string, options: { focus: boolean }): void
  /**
   * Gives the tabs of a folder's files that were renamed their new paths,
   * where they are, in the row's layout and in the pages shown and visited:
   * `renames` maps the old paths to the new.
   */
  renameFileTabs(strip: string, renames: ReadonlyMap<string, string>): void
  /**
   * Splits the focused pane of the row shown: a new pane, on `side` of it,
   * opens with the menu of what can start there (see `pendingPane`).
   */
  splitFocusedPane(side: 'right' | 'bottom'): void
  /**
   * Takes away the pane `paneId` a split just added, once its menu closed
   * without starting anything there.
   */
  dropPendingPane(paneId: string): void
  /**
   * Runs `start`, which starts a session in the row of pane `paneId`: the
   * session's tab goes to that pane. The pane a split just added goes when
   * `start` leaves it without a tab, as when it failed.
   */
  startInPane(strip: string, paneId: string, start: () => unknown): void
  /** Shares the room of the split at `path` of a row's panes by `sizes`. */
  resizePanes(strip: string, path: NodePath, sizes: readonly number[]): void
  /** Shares the room of the split at `path` of a row's panes evenly; every split's without `path`. */
  equalizePanes(strip: string, path?: NodePath): void
  setPaneResizing(resizing: boolean): void
  runShortcut(shortcut: SessionShortcut): void
  runMenuCommand(command: SessionCommand): void
  /** Shows the page shown before the current one, if any. */
  goBack(): void
  /** Shows the page shown after the current one, if any. */
  goForward(): void
  /**
   * Shows the settings in place of the sidebar and the main area, at a page
   * of theirs; without one, at the page they showed last, the first of their
   * list to begin with.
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
   * Shows the issue list, with what is checked in its Project filter as it
   * is. The list is one page in the history, whatever is checked.
   */
  showIssueList(): void
  /** Shows the Routines page. */
  showRoutines(): void
  /** Shows the issue list with only a project checked in its Project filter. */
  showProjectIssues(projectId: number): void
  /** Checks these in the issue list's Project filter, and nothing else. */
  setCheckedProjects(checked: readonly ProjectChoice[]): void
  /** Checks these labels in the issue list's Label filter, and no other. */
  setCheckedLabels(checked: readonly number[]): void
  setLabelMatch(match: LabelMatch): void
  /** Shows another view of the issue list; not recorded in the history. */
  setIssueView(view: IssueView): void
  /** Expands or collapses a status group of the issue list. */
  setIssueGroupOpen(status: IssueStatus, open: boolean): void
  /**
   * Shows an issue: while the main area shows the row of tabs of a folder,
   * in a tab there, beside the focused pane (see `placeTabBeside`), leaving
   * the row it was open in; otherwise its page.
   */
  showIssue(issueId: number): void
  /**
   * Opens the new issue dialog, with what was entered in it before. While its
   * title and description are empty, the issue is to belong to `projectId`,
   * or to no project for `null`; `preset` sets the status or the priority to
   * start from.
   */
  openNewIssue(
    projectId: ProjectChoice,
    preset?: Partial<Pick<NewIssueDraft, 'status' | 'priority'>>,
  ): void
  /** Closes the new issue dialog, keeping what is entered in it. */
  closeNewIssue(): void
  updateNewIssueDraft(changes: Partial<NewIssueDraft>): void
  /**
   * Creates an issue from what is entered in the new issue dialog and closes
   * the dialog; with `open`, it shows the new issue. Settles with the new
   * issue, or `null` when none was created.
   */
  createIssue(options?: { open?: boolean }): Promise<Issue | null>
  /**
   * Changes an issue at once and saves the change in the background, one
   * save at a time for each issue, so that the latest change is saved last.
   */
  updateIssue(issueId: number, changes: IssueChanges): void
  /** Settles once the changes made to an issue so far are saved, or failed to be. */
  whenIssueSaved(issueId: number): Promise<void>
  /** Asks for confirmation before deleting an issue, which cannot be undone. */
  requestDeleteIssue(issueId: number): void
  answerDeleteIssue(confirmed: boolean): void
  /** Deletes an issue for good; its page, if shown, gives way to the issue list. */
  deleteIssue(issueId: number): Promise<void>
  /**
   * Creates an issue as the last sub-issue of a parent, from what is entered
   * in the card for it; says why when it cannot. Settles with the new issue,
   * or `null` when none was created.
   */
  createSubIssue(parentId: number, draft: SubIssueDraft): Promise<Issue | null>
  /**
   * Gives issues other parents, or none, all together; says why, under
   * `failure`, when it cannot. Settles with whether they were given.
   */
  setIssueParents(changes: ParentChange[], failure: string): Promise<boolean>
  /**
   * Opens the picker of a parent (Sub-issue of…), of sub-issues (Parent of…),
   * of an issue it is blocked by (Blocked by…) or of one it blocks
   * (Blocking…) for an issue.
   */
  openIssuePicker(kind: IssuePicker['kind'], issueId: number): void
  closeIssuePicker(): void
  /**
   * Makes and removes dependencies; says why, under `failure`, when they
   * cannot be. Settles with whether they were.
   */
  changeDependencies(
    change: { add?: Dependency[]; remove?: Dependency[] },
    failure: string,
  ): Promise<boolean>
  /**
   * Closes the picker, and opens the dialog for a new issue that blocks the
   * picker's issue (`blocked-by`) or is blocked by it (`blocking`), with a title.
   */
  openDependentIssue(kind: DependentIssueDialog['kind'], issueId: number, title: string): void
  closeDependentIssue(): void
  /**
   * Creates an issue from what is entered in the dialog for a new issue with a
   * dependency, with that dependency, or says why it cannot. Settles with the
   * new issue, or `null` when none was created.
   */
  createDependentIssue(draft: NewIssueDraft): Promise<Issue | null>
  /** Puts an issue's identifier, such as "#12", on the clipboard. */
  copyIssueIdentifier(issueId: number): void
  copyIssueTitle(issueId: number): void
  /**
   * Gives an issue labels and takes others off it, as the user does; says
   * why when it cannot. Settles with whether it did.
   */
  changeIssueLabels(
    issueId: number,
    change: { add?: number[]; remove?: number[] },
  ): Promise<boolean>
  /**
   * Creates a label from what is entered, and says why when it cannot;
   * gives it to the issue the request names, if any. Settles with whether it
   * did.
   */
  createLabel(label: NewLabelRequest): Promise<boolean>
  /** Changes a label; says why when it cannot. Settles with whether it did. */
  editLabel(id: number, changes: LabelChangeRequest): Promise<boolean>
  /** Deletes a label, which every issue carrying it no longer does; says why when it cannot. */
  deleteLabel(id: number): Promise<boolean>
  /** Creates a group of labels; says why when it cannot. Settles with whether it did. */
  createLabelGroup(name: string): Promise<boolean>
  /** Deletes a group, whose labels stay without one; says why when it cannot. */
  deleteLabelGroup(id: number): Promise<boolean>
  /**
   * Expands or collapses the sidebar, and saves its state; not while the
   * settings are shown in its place.
   */
  setSidebarOpen(open: boolean): void
  /** Sets the sidebar's width, brought within its limits, and saves it. */
  setSidebarWidth(width: number): void
  /** Sets the height of the sidebar's Issues group, brought within its limits, and saves it. */
  setIssuesGroupHeight(height: number): void
  setSidebarResizing(resizing: boolean): void
  /** Notes that the sidebar's edge is held from now until it is let go of. */
  setSidebarEdgeDragging(dragging: boolean): void
  /** Expands or collapses a group in the sidebar, and saves its state. */
  setGroupExpanded(group: SidebarGroupId, expanded: boolean): void
  /** Expands or collapses a project in the sidebar, and saves its state. */
  setProjectExpanded(projectId: number, expanded: boolean): void
  /** Expands or collapses a worktree in the sidebar, and saves its state. */
  setWorktreeExpanded(projectRoot: string, path: string, expanded: boolean): void
  /** Expands or collapses a project's Local row in the sidebar, and saves its state. */
  setLocalExpanded(projectRoot: string, expanded: boolean): void
  /**
   * Expands what holds a project's row in the sidebar, and the project: the
   * Projects group, or for another computer's project, that computer's group.
   */
  expandProject(projectRoot: string): void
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
   * Merges a worktree into the project's own folder with an agent, as its
   * Merge menu does. While the merge session it last opened for the worktree
   * has its agent running, as it has since it started, that session shows,
   * and nothing else happens. Otherwise it opens a new Local session of the
   * agent, named after the worktree, which is told what to merge and judges
   * the rest itself, with nothing checked first. Only a project folder or
   * worktree that is gone stops it, which Hoot says.
   */
  mergeWorktree(projectRoot: string, worktreePath: string, agentId: string): Promise<void>
  /**
   * Deletes a worktree and its branch with an agent, as its Delete menu
   * does. While the deletion session it last opened for the worktree has its
   * agent running, as it has since it started, that session shows, and
   * nothing else happens. Otherwise it opens a new Local session of the
   * agent, named after the worktree, which is told what to delete and judges
   * the rest itself, with nothing checked first. Only a project folder or
   * worktree that is gone stops it, which Hoot says. The worktree's row goes
   * once Git no longer lists it.
   */
  deleteWorktree(projectRoot: string, worktreePath: string, agentId: string): Promise<void>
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
   * their processes have ended. Says why when it cannot be removed.
   */
  answerRemoveWorktree(confirmed: boolean): Promise<void>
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
 * The session the main area shows, or `null` when it shows an Issues page or
 * the empty page, or when the window shows the settings.
 */
export function currentSessionId(state: Pick<AppState, 'currentPage'>): string | null {
  return state.currentPage?.kind === 'session' ? state.currentPage.sessionId : null
}

/**
 * The row of tabs and the tab of a page that shows one: a session's page, an
 * open file's or an open issue's.
 */
export function pageTab(
  state: Pick<AppState, 'sessions' | 'openIssues'>,
  page: Page | null,
): { strip: string; tab: PaneTab } | null {
  if (page?.kind === 'file') return { strip: page.folder, tab: fileTab(page.path) }
  if (page?.kind === 'issue-tab') {
    const open = state.openIssues.find((entry) => entry.issueId === page.issueId)
    return open === undefined
      ? null
      : { strip: folderKey(open.folder), tab: issueTab(page.issueId) }
  }
  if (page?.kind !== 'session') return null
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

/** The page of a tab of a row; `null` for a session's tab without an open session. */
export function tabPage(
  state: Pick<AppState, 'sessions'>,
  strip: string,
  tab: PaneTab,
): Page | null {
  const target = tabTarget(tab)
  if (target.kind === 'file') return filePage(strip, target.path)
  if (target.kind === 'issue') return issueTabPage(target.issueId)
  const session = sessionOfTab(state.sessions, strip, target.key)
  return session === undefined ? null : sessionPage(session.id)
}

/**
 * The tabs open in a row: its sessions', in the order they started, then for
 * a folder its open files' and its open issues', in the order they opened.
 */
export function openTabsOf(
  sessions: readonly UiSession[],
  files: FolderFiles | undefined,
  openIssues: readonly OpenIssue[],
  strip: string,
): PaneTab[] {
  return [
    ...sessions
      .filter((session) => tabStrip(session) === strip)
      .map((session) => sessionTab(tabKey(session))),
    ...(strip === CHAT_TABS ? [] : (files?.tabs ?? []).map((tab) => fileTab(tab.path))),
    ...openIssues
      .filter((open) => folderKey(open.folder) === strip)
      .map((open) => issueTab(open.issueId)),
  ]
}

/**
 * Whether a tab of a row was opened beside the folder's own sessions: a
 * file's, an issue's, or a chat's session's.
 */
function openedBeside(state: Pick<AppState, 'sessions'>, strip: string, tab: PaneTab): boolean {
  const target = tabTarget(tab)
  if (target.kind !== 'session') return true
  return (sessionOfTab(state.sessions, strip, target.key)?.chatId ?? null) !== null
}

/**
 * The folder whose row of tabs the main area shows: the one of the session,
 * the file or the issue shown, unless that is the chats' row; `null` when
 * it shows no folder's row. `files` are the open files of each folder.
 */
export function shownFolder(
  state: Pick<AppState, 'currentPage' | 'sessions' | 'openIssues'>,
  files: Readonly<Record<string, FolderFiles>>,
): PanelFolder | null {
  const page = state.currentPage
  switch (page?.kind) {
    case 'session': {
      const session = state.sessions.find((candidate) => candidate.id === page.sessionId)
      if (session === undefined) return null
      if (session.chatId !== null) return session.openIn
      return { projectRoot: session.projectRoot, worktreePath: session.worktreePath }
    }
    case 'file':
      return files[page.folder]?.folder ?? null
    case 'issue-tab':
      return state.openIssues.find((open) => open.issueId === page.issueId)?.folder ?? null
    default:
      return null
  }
}

/** The id of the one pane of a row's layout that the window made up, with no layout kept for it. */
const FIRST_PANE = 'pane-0'

/**
 * The layout of a row as it shows: the one kept for it, holding just the
 * tabs open there (see `withOpenTabs`), or one pane holding them without one;
 * `null` once the row has no tab, and no pane a split just added (`keep`).
 */
export function shownLayout(
  layout: PaneLayout | undefined,
  open: readonly PaneTab[],
  keep: string | null,
): PaneLayout | null {
  return withOpenTabs(layout ?? newLayout(FIRST_PANE), open, keep)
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

/** The pane a split just added in a row, which stays without tabs until a session starts in it. */
function keptPane(state: Pick<AppState, 'pendingPane'>, strip: string): string | null {
  return state.pendingPane?.strip === strip ? state.pendingPane.paneId : null
}

/**
 * The layout of a row of `state` with `tab`, whether or not the row holds it
 * already, opened beside its focused pane (see `placeTabBeside`); in a pane
 * of its own when the row holds no other tab.
 */
function withTabBeside(
  state: Pick<AppState, 'layouts' | 'sessions' | 'pendingPane' | 'openIssues'>,
  strip: string,
  tab: PaneTab,
): PaneLayout {
  const others = openTabsOf(
    state.sessions,
    useFilesStore.getState().folders[strip],
    state.openIssues,
    strip,
  ).filter((candidate) => candidate !== tab)
  const layout = shownLayout(state.layouts[strip], others, keptPane(state, strip))
  if (layout === null) {
    const paneId = newPaneId()
    return placeTab(newLayout(paneId), tab, paneId)
  }
  return placeTabBeside(layout, tab, newPaneId(), (shown) => openedBeside(state, strip, shown))
}

/**
 * A row's layout as it shows (see `shownLayout`), with the sessions and the
 * issues of `state` and the files open.
 */
export function layoutIn(
  state: Pick<AppState, 'layouts' | 'sessions' | 'pendingPane' | 'openIssues'>,
  strip: string,
): PaneLayout | null {
  return shownLayout(
    state.layouts[strip],
    openTabsOf(state.sessions, useFilesStore.getState().folders[strip], state.openIssues, strip),
    keptPane(state, strip),
  )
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
 * The layouts with the tab of `page`, if it has one, shown in its pane,
 * which is focused. A tab just placed in its row's layout shows there, also
 * before what it stands for is open: a file's tab goes in before its file
 * opens (see `openFile`).
 */
function withPageShown(
  state: Pick<AppState, 'layouts' | 'sessions' | 'pendingPane' | 'openIssues'>,
  page: Page | null,
): AppState['layouts'] {
  const shown = pageTab(state, page)
  if (shown === null) return state.layouts
  const raw = state.layouts[shown.strip]
  if (raw !== undefined && paneOf(raw, shown.tab) !== null) {
    return withLayout(state.layouts, shown.strip, activateTab(raw, shown.tab))
  }
  const layout = layoutIn(state, shown.strip)
  return withLayout(
    state.layouts,
    shown.strip,
    layout === null ? null : activateTab(layout, shown.tab),
  )
}

/**
 * A file's tab that moved to another pane: the editor its file shows in
 * there takes the keyboard focus once it is on screen, in place of the one
 * it had, which goes. A session's terminal takes it by itself.
 */
function focusMovedEditor(strip: string, tab: PaneTab): void {
  const target = tabTarget(tab)
  if (target.kind === 'file') focusNextEditor(strip, target.path)
}

/** The tab each pane shown in a layout shows, by pane. */
function shownTabs(layout: PaneLayout): Array<[string, PaneTab]> {
  return [...paneBoxes(layout).keys()].flatMap((paneId) => {
    const active = layout.panes[paneId]?.active
    return active === null || active === undefined ? [] : [[paneId, active] as [string, PaneTab]]
  })
}

/**
 * The sessions the user is viewing, while the window is the system's active
 * window: the one the main area shows, and those the other panes of its row
 * show beside it.
 */
export function viewedSessionIds(
  state: Pick<AppState, 'currentPage' | 'windowFocused' | 'sessions' | 'layouts' | 'openIssues'>,
): ReadonlySet<string> {
  const viewed = new Set<string>()
  if (!state.windowFocused) return viewed
  const current = currentSessionId(state)
  if (current !== null) viewed.add(current)
  const shown = pageTab(state, state.currentPage)
  const layout = shown === null ? undefined : state.layouts[shown.strip]
  if (shown === null || layout === undefined) return viewed
  for (const [, tab] of shownTabs(layout)) {
    const target = tabTarget(tab)
    if (target.kind !== 'session') continue
    const session = sessionOfTab(state.sessions, shown.strip, target.key)
    if (session !== undefined) viewed.add(session.id)
  }
  return viewed
}

/**
 * Whether a page shows a session among `sessionIds`, or the page of an issue
 * among `issueIds`. The issue list and the settings are never among them.
 */
function pageIn(
  page: Page,
  sessionIds: ReadonlySet<string>,
  issueIds: ReadonlySet<number>,
): boolean {
  if (page.kind === 'session') return sessionIds.has(page.sessionId)
  return page.kind === 'issue' && issueIds.has(page.issueId)
}

/** Whether a page is the page of one of the files `paths` of the folder `folder`. */
function filePageIn(page: Page, folder: string, paths: ReadonlySet<string>): boolean {
  return page.kind === 'file' && page.folder === folder && paths.has(page.path)
}

/** What is checked in the issue list's Project filter, without the projects that left the list. */
function withoutProjects(
  checked: ProjectChoice[],
  projectIds: ReadonlySet<number>,
): ProjectChoice[] {
  const kept = checked.filter((choice) => choice === null || !projectIds.has(choice))
  return kept.length === checked.length ? checked : kept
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

/** The other computer an issue, a label or a project is on, by its id; see `computerOfId`. */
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

/** Text from the user shown in a message; marked so it is not mistaken for interface text. */
function userText(text: string): ReactNode {
  return createElement('span', { 'data-user-text': '' }, text)
}

/** Puts text on the clipboard, and says so. */
function copyText(text: string): void {
  api.writeClipboardText(text)
  toast.success('Copied to the clipboard.', { description: userText(text) })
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

/** A file path shown in a message; marked so it is not mistaken for interface text. */
function pathText(path: string): ReactNode {
  return createElement('span', { 'data-path': '' }, path)
}

/** The message of something thrown, such as a failed call to the main process. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** What an agent is asked to do with a worktree in a session of the project's own folder. */
type WorktreeJob = 'merge' | 'delete'

/** What Hoot keeps the merge or the deletion of a worktree of a project by. */
function worktreeJobKey(job: WorktreeJob, projectRoot: string, worktreePath: string): string {
  return JSON.stringify([job, projectRoot, worktreePath])
}

/** True while a session is starting or running. */
export function isSessionRunning(session: UiSession): boolean {
  return session.status !== 'exited'
}

/**
 * The open sessions of a worktree: those listed below its row and shown in
 * its tabs, starting, running, or ended while their pages stay.
 */
export function openSessionsOf(
  state: Pick<AppState, 'sessions'>,
  projectRoot: string,
  worktreePath: string,
): UiSession[] {
  return state.sessions.filter(
    (session) =>
      session.chatId === null &&
      session.projectRoot === projectRoot &&
      session.worktreePath === worktreePath,
  )
}

/**
 * The name a session shows in the sidebar and on its tab: its saved
 * session's or its chat's, when it has one.
 */
export function shownSessionName(
  state: Pick<AppState, 'savedSessions' | 'chats'>,
  session: UiSession,
): string {
  const record =
    session.savedSessionId !== null
      ? state.savedSessions.find((candidate) => candidate.id === session.savedSessionId)
      : session.chatId !== null
        ? state.chats.find((candidate) => candidate.id === session.chatId)
        : undefined
  return record === undefined ? sessionName(session) : chatName(record)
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

function fromInfo(
  info: SessionInfo,
  record?: ChatInfo,
  snapshot?: SessionSnapshot | null,
): UiSession {
  return {
    ...info,
    openIn: null,
    agentId: null,
    title: snapshot?.title || record?.title || '',
    workingSince: null,
    attention: null,
    turns: [],
    failure: null,
    // As the background terminal host's terminal kept them, where it does.
    programStatus: snapshot?.programStatus
      ? ProgramStatusRecords.from(snapshot.programStatus.records).status
      : null,
    unread: snapshot?.unread ?? false,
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

/** The session opened last from an issue that is in the sidebar, if any. */
export function latestIssueSession(
  state: Pick<AppState, 'sessions'>,
  issueId: number,
): UiSession | undefined {
  return state.sessions.findLast((session) => session.issueId === issueId)
}

/** An issue's parent, unless it has none or Hoot does not show it, as of a removed project. */
export function shownParentOf(
  state: Pick<AppState, 'issues' | 'subIssues'>,
  issueId: number,
): Issue | undefined {
  const parentId = parentOf(state.subIssues.links, issueId)
  return parentId === null ? undefined : state.issues.find((issue) => issue.id === parentId)
}

/**
 * An issue's sub-issues that Hoot shows, without those of removed projects,
 * in the order they last became its sub-issues.
 */
export function shownSubIssuesOf(
  state: Pick<AppState, 'issues' | 'subIssues'>,
  issueId: number,
): Issue[] {
  const byId = new Map(state.issues.map((issue) => [issue.id, issue]))
  return subIssueIdsOf(state.subIssues.links, issueId).flatMap((id) => byId.get(id) ?? [])
}

/**
 * The issues Hoot shows that an issue is blocked by, done and canceled ones
 * too, in the order it became blocked by them.
 */
export function shownBlockedByOf(
  state: Pick<AppState, 'issues' | 'dependencies'>,
  issueId: number,
): Issue[] {
  const byId = new Map(state.issues.map((issue) => [issue.id, issue]))
  return blockedByIdsOf(state.dependencies.links, issueId).flatMap((id) => byId.get(id) ?? [])
}

/**
 * The issues Hoot shows that are blocked by an issue, done and canceled ones
 * too, in the order they became blocked by it.
 */
export function shownBlockingOf(
  state: Pick<AppState, 'issues' | 'dependencies'>,
  issueId: number,
): Issue[] {
  const byId = new Map(state.issues.map((issue) => [issue.id, issue]))
  return blockingIdsOf(state.dependencies.links, issueId).flatMap((id) => byId.get(id) ?? [])
}

const NO_WAITING: WaitCounts = { waitedOn: 0, waiting: 0 }

/** The wait counts of every issue, worked out once for the issues and dependencies they are of. */
let waitCountCache: {
  issues: readonly Issue[]
  links: readonly Dependency[]
  counts: Map<number, WaitCounts>
} | null = null

/**
 * How many issues an issue waits on, and how many wait on it: an issue waits
 * on an issue it is blocked by while Hoot shows both and neither is done nor
 * canceled.
 */
export function waitCountsOf(
  state: Pick<AppState, 'issues' | 'dependencies'>,
  issueId: number,
): WaitCounts {
  const { issues } = state
  const { links } = state.dependencies
  if (waitCountCache?.issues !== issues || waitCountCache.links !== links) {
    const shown = new Map(issues.map((issue) => [issue.id, issue]))
    waitCountCache = { issues, links, counts: waitCounts(shown, links) }
  }
  return waitCountCache.counts.get(issueId) ?? NO_WAITING
}

/** The labels of every issue, worked out once for the labels they are of. */
let issueLabelCache: { labels: Labels; byIssue: Map<number, NamedLabel[]> } | null = null

const NO_LABELS: NamedLabel[] = []

/**
 * The labels an issue carries, with their groups' names, in the order Hoot
 * lists labels; the same array for as long as they stay the same.
 */
export function issueLabelsOf(state: Pick<AppState, 'labels'>, issueId: number): NamedLabel[] {
  if (issueLabelCache?.labels !== state.labels) {
    issueLabelCache = { labels: state.labels, byIssue: new Map() }
  }
  const cached = issueLabelCache.byIssue.get(issueId)
  if (cached) return cached
  const found = labelsOfIssue(state.labels, issueId)
  const labels = found.length === 0 ? NO_LABELS : found
  issueLabelCache.byIssue.set(issueId, labels)
  return labels
}

/** The id of the group of a workflow, once the labels have been read. */
function workflowGroupId(labels: Labels, workflow: WorkflowDefinition): number | undefined {
  return labels.groups.find((group) => group.workflow === workflow.name)?.id
}

/** Where every issue is while no workflow runs. */
const NOT_STARTED: WorkflowProgress = { kind: 'not-started' }

/** The progress of every issue, worked out once for the labels it is of. */
let progressCache: { labels: Labels; byIssue: Map<number, WorkflowProgress> } | null = null

/**
 * Where an issue is in its workflow: by the label of the workflow's group it
 * carries; the same object for as long as its labels stay the same.
 */
export function issueProgressOf(
  state: Pick<AppState, 'labels'>,
  issueId: number,
): WorkflowProgress {
  if (ISSUE_WORKFLOW === null) return NOT_STARTED
  if (progressCache?.labels !== state.labels) {
    progressCache = { labels: state.labels, byIssue: new Map() }
  }
  const cached = progressCache.byIssue.get(issueId)
  if (cached) return cached
  const groupId = workflowGroupId(state.labels, ISSUE_WORKFLOW)
  const progress = workflowProgress(
    ISSUE_WORKFLOW,
    issueLabelsOf(state, issueId)
      .filter((label) => groupId !== undefined && label.groupId === groupId)
      .map((label) => label.name),
  )
  progressCache.byIssue.set(issueId, progress)
  return progress
}

/** The activity of an issue's labels, in the order it happened. */
const NO_EVENTS: LabelEvent[] = []
export function labelEventsOf(state: Pick<AppState, 'labelEvents'>, issueId: number): LabelEvent[] {
  return state.labelEvents[issueId] ?? NO_EVENTS
}

/**
 * Whether the issue list shows an issue for what is checked in its Project
 * and Label filters: of a project checked, or any while none is; and with
 * any or all of the labels checked, as the filter matches them, or any
 * while none is.
 */
export function isListed(
  state: Pick<AppState, 'checkedProjects' | 'checkedLabels' | 'labelMatch' | 'labels'>,
  issue: Pick<Issue, 'id' | 'projectId'>,
): boolean {
  if (!isOnList(issue, state.checkedProjects)) return false
  if (state.checkedLabels.length === 0) return true
  const carried = new Set(issueLabelsOf(state, issue.id).map((label) => label.id))
  return state.labelMatch === 'all'
    ? state.checkedLabels.every((id) => carried.has(id))
    : state.checkedLabels.some((id) => carried.has(id))
}

/** The issues Hoot shows by id, worked out once for the issues they are of. */
let shownIssueCache: { issues: readonly Issue[]; shown: Map<number, Issue> } | null = null

/**
 * Every reason work on an issue cannot be started now: Claude Code is being
 * checked for or is not installed, it has no project, it waits on issues, or
 * its workflow is finished. None when it can be.
 */
export function startBlockersOf(
  state: Pick<
    AppState,
    'tools' | 'issues' | 'dependencies' | 'labels' | 'providers' | 'launchSettings'
  >,
  issue: Pick<Issue, 'id' | 'projectId'>,
): StartBlocker[] {
  if (shownIssueCache?.issues !== state.issues) {
    shownIssueCache = {
      issues: state.issues,
      shown: new Map(state.issues.map((entry) => [entry.id, entry])),
    }
  }
  const { shown } = shownIssueCache
  return startBlockers(
    state.tools,
    issue,
    waitedOnIds(shown, state.dependencies.links, issue.id),
    issueProgressOf(state, issue.id),
    issueAgentOf(state) !== null,
  )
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
  toast.error(`Could not create a worktree for ${issueIdentifier(issueId)}.`, {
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
  toast.warning('The worktree was created, but Git reported a problem.', {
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
 * Whether a project has sessions in its own folder, which its Local row
 * lists: saved ones, whether or not their agents run, or any other session
 * started there.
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
      (session) =>
        session.chatId === null &&
        session.projectRoot === projectRoot &&
        session.worktreePath === null,
    )
  )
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

/** The keys of the sessions' tabs in layouts, in the order of their tabs (see `layoutTabs`). */
function sessionKeys(layouts: readonly PaneLayout[]): string[] {
  return layouts.flatMap((layout) =>
    layoutTabs(layout).flatMap((tab) => {
      const target = tabTarget(tab)
      return target.kind === 'session' ? [target.key] : []
    }),
  )
}

/**
 * Every session in switch order, which is the order of the tabs: the
 * sessions of the projects in sidebar order, those of a worktree in the order
 * of its tabs, pane by pane, then the chats' sessions in the order of their
 * tabs, as chats come after the projects in the sidebar.
 */
export function orderedSessions(
  state: Pick<AppState, 'projects' | 'worktrees' | 'knownWorktrees' | 'sessions' | 'layouts'>,
): UiSession[] {
  const { [CHAT_TABS]: chatLayout, ...folderLayouts } = state.layouts
  const sessions = sidebarOrder(
    state.projects,
    // No two rows have a tab with the same key, as the keys are ids.
    inTabOrder(
      state.sessions.filter((session) => session.chatId === null),
      tabKey,
      sessionKeys(Object.values(folderLayouts)),
    ),
    (root) => projectWorktreeRows(state, root).map((row) => row.path),
  )
  const chats = inTabOrder(
    state.sessions.filter((session) => session.chatId !== null),
    tabKey,
    sessionKeys(chatLayout === undefined ? [] : [chatLayout]),
  )
  return [...sessions, ...chats]
}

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

function updateSession(
  sessions: UiSession[],
  id: string,
  changes: Partial<UiSession>,
): UiSession[] {
  return sessions.map((session) => (session.id === id ? { ...session, ...changes } : session))
}

/** Puts the keyboard focus in what the current page shows: its session's terminal, or its file's editor. */
export function focusCurrentTerminal(): void {
  const { currentPage } = useAppStore.getState()
  if (currentPage?.kind === 'file') focusEditor(currentPage.folder, currentPage.path)
  else getSessionTerminal(currentSessionId(useAppStore.getState()))?.terminal.focus()
}

/** A menu or dialog that is open, as Base UI marks its popup. */
const OPEN_OVERLAY = ':is([role="menu"], [role="dialog"], [role="alertdialog"])[data-open]'

/**
 * Where a menu or dialog moves the keyboard focus when it closes: into the
 * current session's terminal or the current file's editor, or where it would
 * go anyway when the main area shows neither. A menu that opened the picker of issues leaves the focus
 * where the picker put it, and so does one closed while another menu or
 * dialog took the focus: the dialog that one of its items opened, say, or the
 * menu of another row that was right-clicked. (Base UI leaves such focus
 * alone by itself only when it is not told where the focus goes.)
 */
export function focusAfterOverlay(): HTMLElement | boolean {
  const { issuePicker, dependentIssueDialog } = useAppStore.getState()
  if (issuePicker !== null || dependentIssueDialog !== null) return false
  // Base UI calls this once the closing one has played its exit animation,
  // by when the other one has taken the focus.
  if (document.activeElement?.closest(OPEN_OVERLAY)) return false
  const { currentPage } = useAppStore.getState()
  if (currentPage?.kind === 'file') {
    focusEditor(currentPage.folder, currentPage.path)
    return false
  }
  const id = currentSessionId(useAppStore.getState())
  if (id === null) return true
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
        const change = afterProgramStatus(session, status, viewedSessionIds(get()).has(id))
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
        ...(session.chatId === null || title === ''
          ? {}
          : {
              chats: state.chats.map((chat) =>
                chat.id === session.chatId ? { ...chat, title } : chat,
              ),
            }),
        ...(session.savedSessionId === null || title === ''
          ? {}
          : {
              savedSessions: state.savedSessions.map((saved) =>
                saved.id === session.savedSessionId ? { ...saved, title } : saved,
              ),
            }),
      }))
      // The name of a chat or saved session follows the last title its agent
      // set, as a session's does.
      if (session.chatId !== null && title !== '') api.setChatTitle(session.chatId, title)
      if (session.savedSessionId !== null && title !== '') {
        api.setSavedSessionTitle(session.savedSessionId, title)
      }
    })
    terminals.set(id, sessionTerminal)
    arrivals.set(id, [])
    return sessionTerminal
  }

  /**
   * Expands what holds the row of a session that has just become the current
   * one, however it became current, so that its row shows in the sidebar: the
   * Chats group for a chat; otherwise the Projects group, and in it the
   * session's project and its worktree, or its Local row.
   */
  const expandParentsOf = (page: Page | null) => {
    if (page?.kind !== 'session') return
    const { sessions, projects, setGroupExpanded, setWorktreeExpanded, setLocalExpanded } = get()
    const session = sessions.find((candidate) => candidate.id === page.sessionId)
    if (!session) return
    if (session.chatId !== null) {
      setGroupExpanded('chats', true)
      return
    }
    const root = session.projectRoot
    if (!isRemotePath(root) && !projects.some((candidate) => candidate.root === root)) return
    get().expandProject(root)
    if (session.worktreePath !== null) setWorktreeExpanded(root, session.worktreePath, true)
    else setLocalExpanded(root, true)
  }

  /**
   * Shows a page other than by going back or forward, recording it in the
   * history; a session's or a file's in its pane, which is focused. Showing
   * the current page again only puts the keyboard focus in it. Unless
   * `focus` is false, the keyboard focus goes into the page: a session's
   * terminal takes it once it is shown, a file's editor here.
   */
  const showPage = (page: Page, focus = true) => {
    const { currentPage } = get()
    // Also a session shown again becomes current again.
    expandParentsOf(page)
    if (samePage(currentPage, page)) {
      if (focus && (page.kind === 'session' || page.kind === 'file')) focusCurrentTerminal()
      return
    }
    getSessionTerminal(currentSessionId(get()))?.terminal.blur()
    set((state) => ({
      currentPage: page,
      history: visit(state.history, page),
      layouts: withPageShown(state, page),
      newIssueDialogOpen: false,
    }))
    if (focus && page.kind === 'file') focusEditor(page.folder, page.path)
  }

  /**
   * Takes the pages of closed sessions, and of the issues of removed
   * projects, out of the window, and the closed sessions with their
   * terminals and tabs; the issue list stays. When the current page is among
   * them, a closed session gives way to the tab its pane shows next (see
   * `tabShownAfter`), and once its row has none left, to the next of this
   * computer's sessions in switch order (or the previous one), which is
   * recorded in the history (see `currentAfterClosing`): another computer's
   * is shown only once opened, as showing it fits its terminal there to this
   * window too. Without another session, and for the page of a removed
   * project's issue, the page of the history's current entry is shown, or
   * the empty page without one.
   */
  const removePages = (
    ids: ReadonlySet<string>,
    projectIds: ReadonlySet<number> = new Set(),
    projects?: Project[],
  ) => {
    let sessionShown = false
    const keep = (id: string | null) => (id !== null && ids.has(id) ? null : id)
    set((state) => {
      const goneIssues = new Set(
        state.issues
          .filter((issue) => issue.projectId !== null && projectIds.has(issue.projectId))
          .map((issue) => issue.id),
      )
      const gone = (page: Page) => pageIn(page, ids, goneIssues)
      // The history forgets the pages before it records the one shown instead.
      let history = forget(state.history, gone)
      const closed = state.sessions.filter((session) => ids.has(session.id))
      const sessions = state.sessions.filter((session) => !ids.has(session.id))
      // The rows of the closed sessions lose their tabs.
      let layouts = state.layouts
      for (const strip of new Set(closed.map(tabStrip))) {
        layouts = withLayout(layouts, strip, layoutIn({ ...state, sessions }, strip))
      }
      let currentPage = state.currentPage
      if (currentPage !== null && gone(currentPage)) {
        const current = currentPage
        const session = closed.find(
          (candidate) => current.kind === 'session' && candidate.id === current.sessionId,
        )
        let next: Page | null = null
        if (session !== undefined) {
          const strip = tabStrip(session)
          const tab = tabShownAfter(
            layoutIn(state, strip) ?? undefined,
            layouts[strip],
            sessionTab(tabKey(session)),
          )
          next = tab === null ? null : tabPage({ sessions }, strip, tab)
          if (next === null) {
            const id = currentAfterClosing(
              orderedSessions(state),
              session.id,
              ids,
              tabStrip,
              isOwnSession,
            )
            next = id === null ? null : sessionPage(id)
          }
        }
        if (next !== null) {
          currentPage = next
          history = visit(history, currentPage)
          sessionShown = next.kind === 'session'
        } else {
          currentPage = currentEntry(history)
          sessionShown = currentPage?.kind === 'session'
        }
        layouts = withPageShown({ ...state, sessions, layouts }, currentPage)
      }
      for (const id of goneIssues) unsavedChanges.delete(id)
      const draft = state.newIssueDraft
      return {
        projects: projects ?? state.projects,
        sessions,
        layouts,
        currentPage,
        history,
        renamingSessionId: keep(state.renamingSessionId),
        // What was entered for a removed project's issues goes with them.
        issues: state.issues.filter((issue) => !goneIssues.has(issue.id)),
        checkedProjects: withoutProjects(state.checkedProjects, projectIds),
        // A draft for a removed project is for no project, and keeps the rest.
        newIssueDraft:
          draft.projectId !== null && projectIds.has(draft.projectId)
            ? { ...draft, projectId: null }
            : draft,
        newIssueDialogOpen: state.newIssueDialogOpen && currentPage === state.currentPage,
        issueDeletion:
          state.issueDeletion !== null && goneIssues.has(state.issueDeletion)
            ? null
            : state.issueDeletion,
        issuePicker:
          state.issuePicker !== null && goneIssues.has(state.issuePicker.issueId)
            ? null
            : state.issuePicker,
        dependentIssueDialog:
          state.dependentIssueDialog !== null && goneIssues.has(state.dependentIssueDialog.issueId)
            ? null
            : state.dependentIssueDialog,
      }
    })
    if (sessionShown) expandParentsOf(get().currentPage)
    // Once the window no longer shows them.
    setTimeout(() => {
      for (const id of ids) disposeTerminal(id)
      // A newly shown session's terminal takes the focus by itself. Otherwise
      // give the focus back to the terminal if what had it went away.
      const focused = document.activeElement
      if (!sessionShown && (focused === null || focused === document.body)) {
        focusCurrentTerminal()
      }
    }, 0)
  }

  /** Closes sessions, whose processes have ended, and takes them out of the window. */
  const removeSessions = (ids: readonly string[]) => removePages(new Set(ids))

  /**
   * Replaces Issues pages that are gone, and the history's entries of them,
   * with another page, recorded as any page shown is.
   */
  const replacePages = (gone: (page: Page) => boolean, page: Page) => {
    getSessionTerminal(currentSessionId(get()))?.terminal.blur()
    set((state) => {
      const history = forget(state.history, gone)
      return { currentPage: page, history: visit(history, page), newIssueDialogOpen: false }
    })
  }

  /**
   * The folder whose row of tabs a chat or an issue opened now opens in: the
   * one the main area shows (see `shownFolder`); `null` while it shows the
   * chats' row or a page of no row.
   */
  const besideFolder = (): PanelFolder | null =>
    shownFolder(get(), useFilesStore.getState().folders)

  /**
   * Moves the open session of a chat to the row of tabs of `folder`, beside
   * its focused pane, out of the row it was in, and shows it there.
   */
  const moveChatTo = (session: UiSession, folder: PanelFolder) => {
    const strip = folderKey(folder)
    const page = sessionPage(session.id)
    getSessionTerminal(currentSessionId(get()))?.terminal.blur()
    set((state) => {
      const from = tabStrip(session)
      const sessions = updateSession(state.sessions, session.id, { openIn: folder })
      const moved = { ...state, sessions }
      const layouts = withLayout(state.layouts, from, layoutIn(moved, from))
      return {
        sessions,
        layouts: withLayout(
          layouts,
          strip,
          withTabBeside({ ...moved, layouts }, strip, sessionTab(tabKey(session))),
        ),
        currentPage: page,
        history: visit(state.history, page),
        newIssueDialogOpen: false,
      }
    })
    expandParentsOf(page)
  }

  /**
   * Opens an issue in a tab of the row of `folder`, beside its focused pane,
   * out of the row it was open in, and shows it; open there already, it only
   * shows.
   */
  const openIssueIn = (issueId: number, folder: PanelFolder) => {
    const strip = folderKey(folder)
    const page = issueTabPage(issueId)
    const was = get().openIssues.find((open) => open.issueId === issueId)
    if (was !== undefined && folderKey(was.folder) === strip) {
      showPage(page)
      return
    }
    getSessionTerminal(currentSessionId(get()))?.terminal.blur()
    set((state) => {
      const openIssues = [
        ...state.openIssues.filter((open) => open.issueId !== issueId),
        { issueId, folder },
      ]
      const moved = { ...state, openIssues }
      let { layouts } = state
      if (was !== undefined) {
        const from = folderKey(was.folder)
        layouts = withLayout(layouts, from, layoutIn(moved, from))
      }
      return {
        openIssues,
        layouts: withLayout(
          layouts,
          strip,
          withTabBeside({ ...moved, layouts }, strip, issueTab(issueId)),
        ),
        currentPage: page,
        history: visit(state.history, page),
        newIssueDialogOpen: false,
      }
    })
  }

  /**
   * Closes the tabs of issues, which leave their rows of tabs, and their
   * pages the window, as closed files' do (see `closeFileTabs`).
   */
  const closeIssueTabs = (ids: ReadonlySet<number>) => {
    let changed = false
    const gone = (page: Page) => page.kind === 'issue-tab' && ids.has(page.issueId)
    set((state) => {
      const closing = state.openIssues.filter((open) => ids.has(open.issueId))
      if (closing.length === 0) return {}
      const openIssues = state.openIssues.filter((open) => !ids.has(open.issueId))
      const after = { ...state, openIssues }
      let history = forget(state.history, gone)
      let { layouts } = state
      for (const strip of new Set(closing.map((open) => folderKey(open.folder)))) {
        layouts = withLayout(layouts, strip, layoutIn({ ...after, layouts }, strip))
      }
      let { currentPage } = state
      const shown = currentPage !== null && gone(currentPage) ? pageTab(state, currentPage) : null
      if (shown !== null) {
        const tab = tabShownAfter(
          layoutIn(state, shown.strip) ?? undefined,
          layouts[shown.strip],
          shown.tab,
        )
        const next = tab === null ? null : tabPage(after, shown.strip, tab)
        if (next !== null) {
          currentPage = next
          history = visit(history, next)
        } else currentPage = currentEntry(history)
        layouts = withPageShown({ ...after, layouts }, currentPage)
        changed = true
      }
      return { openIssues, layouts, history, currentPage }
    })
    if (!changed) return
    expandParentsOf(get().currentPage)
    // A newly shown session's terminal takes the focus by itself; otherwise
    // the page shown takes it if what had it went with the issue.
    setTimeout(() => {
      const focused = document.activeElement
      if (focused === null || focused === document.body) focusCurrentTerminal()
    }, 0)
  }

  /**
   * Takes what was opened in the rows of tabs of folders that went (`gone`)
   * out of them: their chats go back to the chats' row, and their issues
   * close.
   */
  const leaveFolders = (gone: (folder: PanelFolder) => boolean) => {
    closeIssueTabs(
      new Set(
        get()
          .openIssues.filter((open) => gone(open.folder))
          .map((open) => open.issueId),
      ),
    )
    const leaving = get().sessions.filter(
      (session) => session.openIn !== null && gone(session.openIn),
    )
    if (leaving.length === 0) return
    set((state) => {
      const ids = new Set(leaving.map((session) => session.id))
      const sessions = state.sessions.map((session) =>
        ids.has(session.id) ? { ...session, openIn: null } : session,
      )
      const after = { ...state, sessions }
      let { layouts } = state
      for (const strip of new Set([...leaving.map(tabStrip), CHAT_TABS])) {
        layouts = withLayout(layouts, strip, layoutIn({ ...after, layouts }, strip))
      }
      return { sessions, layouts: withPageShown({ ...after, layouts }, state.currentPage) }
    })
  }

  /** Whether the issues have been read since Hoot started. */
  let issuesRead = false

  /**
   * The chats and saved sessions being archived, by id, with the answer of
   * the main process, from when they leave the sidebar until it answers:
   * they no longer show, also when a list read meanwhile still has them.
   */
  const archiving = new Map<string, Promise<ArchiveChatResult>>()

  /** Says that a chat or saved session was archived, with a button that brings it back. */
  const toastArchived = (record: ChatInfo) =>
    toast.info(record.projectRoot === null ? 'Archived chat' : 'Archived session', {
      icon: createElement(ArchiveIcon),
      action: { label: 'Undo', onClick: () => void get().unarchiveSession(record.id) },
    })

  /**
   * The archived chats and saved sessions being deleted for good, by id: they
   * no longer show on the Archive page, also when a list read meanwhile still
   * has them.
   */
  const deletingArchived = new Set<string>()

  /** Shows the chats as they are now, in the order the sidebar lists them. */
  const applyChats = (listed: ChatInfo[]) => {
    const chats = listed.filter((chat) => !archiving.has(chat.id))
    set((state) => ({
      chats,
      renamingChatId:
        state.renamingChatId !== null && !chats.some((chat) => chat.id === state.renamingChatId)
          ? null
          : state.renamingChatId,
    }))
  }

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
   * Shows the archived chats and saved sessions as they are now, last
   * archived first, but those being deleted. Unlike the lists of the sidebar,
   * one that is being archived is shown as soon as it is: the change that
   * lists it comes after it is archived.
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
   * Shows the labels as they are now, unless newer ones are shown already;
   * the Label filter forgets the labels deleted.
   */
  const applyLabels = (labels: Labels) => {
    if (labels.version < get().labels.version) return
    const ids = new Set(labels.labels.map((label) => label.id))
    set((state) => {
      const checked = state.checkedLabels.filter((id) => ids.has(id))
      return {
        labels,
        checkedLabels:
          checked.length === state.checkedLabels.length ? state.checkedLabels : checked,
      }
    })
  }

  /** Adds entries to the activity of the labels of their issues, each once. */
  const addLabelEvents = (events: readonly LabelEvent[]) => {
    if (events.length === 0) return
    set((state) => {
      const labelEvents = { ...state.labelEvents }
      for (const event of events) {
        const known = labelEvents[event.issueId] ?? []
        if (known.some((entry) => entry.id === event.id)) continue
        labelEvents[event.issueId] = [...known, event].toSorted((a, b) => a.id - b.id)
      }
      return { labelEvents }
    })
  }

  /** Reads the labels and the activity of the issues' labels again. */
  const loadLabels = () => {
    void api
      .listLabels()
      .then(applyLabels, (error: unknown) => console.error('Could not read the labels:', error))
    void api
      .listLabelEvents()
      .then(addLabelEvents, (error: unknown) =>
        console.error("Could not read the activity of the issues' labels:", error),
      )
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
   * Takes issues that were deleted out of the window, wherever that was:
   * their tabs close, their pages give way to the issue list, and what was
   * open for them closes. What was still to be saved of them would only fail
   * to be.
   */
  const removeIssues = (ids: ReadonlySet<number>) => {
    for (const id of ids) unsavedChanges.delete(id)
    closeIssueTabs(ids)
    set((state) => ({
      issues: state.issues.filter((issue) => !ids.has(issue.id)),
      // Their activity went with them.
      labelEvents: Object.fromEntries(
        Object.entries(state.labelEvents).filter(([issueId]) => !ids.has(Number(issueId))),
      ),
      issuePicker:
        state.issuePicker !== null && ids.has(state.issuePicker.issueId) ? null : state.issuePicker,
      dependentIssueDialog:
        state.dependentIssueDialog !== null && ids.has(state.dependentIssueDialog.issueId)
          ? null
          : state.dependentIssueDialog,
      issueDeletion:
        state.issueDeletion !== null && ids.has(state.issueDeletion) ? null : state.issueDeletion,
    }))
    const gone = (page: Page) => page.kind === 'issue' && ids.has(page.issueId)
    const { currentPage } = get()
    if (currentPage !== null && gone(currentPage)) {
      replacePages(gone, issueListPage)
    } else {
      set((state) => ({ history: forget(state.history, gone) }))
    }
  }

  /** Shows the parents of issues as they are now, unless newer ones are shown already. */
  const applySubIssues = (subIssues: SubIssues) => {
    if (subIssues.version >= get().subIssues.version) set({ subIssues })
  }

  /** Shows the dependencies as they are now, unless newer ones are shown already. */
  const applyDependencies = (dependencies: Dependencies) => {
    if (dependencies.version >= get().dependencies.version) set({ dependencies })
  }

  /**
   * Reads the issues again, showing them with the changes to them not saved
   * yet; those of a project that has left the list by then stay out.
   */
  const loadIssues = () => {
    issuesRead = true
    loadLabels()
    void api
      .listSubIssues()
      .then(applySubIssues, (error: unknown) =>
        console.error('Could not read the parents of the issues:', error),
      )
    void api
      .listDependencies()
      .then(applyDependencies, (error: unknown) =>
        console.error('Could not read the dependencies of the issues:', error),
      )
    void api.listIssues().then(
      (issues) => {
        set((state) => ({
          issues: issues
            .filter((issue) => showsIssuesOf(state.projects, issue.projectId))
            .map((issue) => withChanges(issue, unsavedChanges.get(issue.id))),
        }))
        // The tabs of issues that are no longer there close.
        const shown = new Set(get().issues.map((issue) => issue.id))
        closeIssueTabs(
          new Set(
            get()
              .openIssues.filter((open) => !shown.has(open.issueId))
              .map((open) => open.issueId),
          ),
        )
      },
      (error: unknown) => console.error('Could not list the issues:', error),
    )
  }

  /**
   * Applies a new project list: the sessions of projects that left it are
   * closed, and the pages of their issues go; a project that left it is
   * expanded when it is added again. The issues are read once Hoot knows its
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
      .filter((session) => session.chatId === null && left(session.projectRoot))
      .map((session) => session.id)
    // The files of their folders close first, so that none shows in place of
    // a closed session; so do the issues open in their folders and those of
    // the projects, wherever they are open, and the chats open in their
    // folders go back to the chats' row.
    const files = useFilesStore.getState()
    for (const [key, open] of Object.entries(files.folders)) {
      if (left(open.folder.projectRoot)) files.closeFolderFiles(key)
    }
    leaveFolders((folder) => left(folder.projectRoot))
    closeIssueTabs(
      new Set(
        state.issues
          .filter((issue) => issue.projectId !== null && removed.has(issue.projectId))
          .map((issue) => issue.id),
      ),
    )
    // Their processes have all ended: a project cannot be removed while one runs.
    if (orphaned.length > 0 || removed.size > 0) removePages(new Set(orphaned), removed, projects)
    else set({ projects })
    set((current) => {
      // Forgotten as the main process forgets them.
      const collapsed = [...current.collapsedProjects].filter((id) => ids.has(id))
      return {
        worktrees: Object.fromEntries(
          Object.entries(current.worktrees).filter(([root]) => !left(root)),
        ),
        projectFolders: Object.fromEntries(
          Object.entries(current.projectFolders).filter(([root]) => !left(root)),
        ),
        collapsedProjects:
          collapsed.length === current.collapsedProjects.size
            ? current.collapsedProjects
            : new Set(collapsed),
      }
    })
    if (!issuesRead || projects.some((project) => !known.has(project.id))) loadIssues()
  }

  /** Says what adding a folder as a project came to, or asks before Hoot makes its first commit. */
  const applyAddProjectResult = (result: AddProjectResult) => {
    switch (result.kind) {
      case 'added': {
        const { projects, setGroupExpanded } = get()
        if (!projects.some((project) => project.id === result.project.id)) {
          applyProjects([...projects, result.project])
        }
        // Its row shows, also when the projects were collapsed.
        setGroupExpanded('projects', true)
        toast.success('Project added.', { description: pathText(result.project.root) })
        break
      }
      case 'duplicate':
        toast.info('This project is already in the list.', {
          description: pathText(result.project.root),
        })
        break
      case 'bare':
        toast.error('Bare repositories are not supported yet.', {
          description: pathText(result.path),
        })
        break
      case 'unknown-main-worktree':
        toast.error(
          'The main worktree of this repository cannot be determined, so it is not supported yet.',
          { description: pathText(result.path) },
        )
        break
      case 'error':
        toast.error('Could not add the project.', { description: result.message })
        break
      case 'cancelled':
        break
      case 'needs-init':
        set({
          addProjectConfirmation: {
            folder: result.folder,
            mode: 'init',
            fileCount: result.fileCount,
            hasGitignore: result.hasGitignore,
          },
        })
        break
      case 'needs-first-commit':
        set({
          addProjectConfirmation: {
            folder: result.folder,
            mode: 'first-commit',
            fileCount: result.fileCount,
            hasGitignore: result.hasGitignore,
          },
        })
        break
    }
  }

  /** Applies a project's worktrees as Git lists them now. */
  const applyWorktrees = (projectRoot: string, worktrees: WorktreeInfo[]) => {
    // The files and issues open in the worktrees Git no longer lists close,
    // leaving their rows of tabs and the history, and the chats open there go
    // back to the chats' row; a missing one's stay while it is listed.
    const listed = new Set(worktrees.map((worktree) => worktree.path))
    const unlisted = new Set(
      (get().worktrees[projectRoot] ?? [])
        .map((worktree) => worktree.path)
        .filter((path) => !listed.has(path)),
    )
    for (const path of unlisted) useFilesStore.getState().closeFolderFiles(path)
    if (unlisted.size > 0) {
      leaveFolders((folder) => folder.worktreePath !== null && unlisted.has(folder.worktreePath))
    }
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
      ? (worktree.name ?? worktree.displayName)
      : (parseRemotePath(path)?.path ?? path)
  }

  /** The worktrees whose merge or deletion session is being made, by `worktreeJobKey`. */
  const jobsStarting = new Set<string>()
  /**
   * The session of the merge or deletion session Hoot last opened for each
   * worktree, by `worktreeJobKey`, which shows again while its agent runs, as
   * it has since it started.
   */
  const jobSessions = new Map<string, string>()

  /**
   * Has an agent merge or delete a worktree in a new Local session, as its
   * Merge and Delete menus do (see `mergeWorktree` and `deleteWorktree`).
   */
  const startWorktreeJob = async (
    job: WorktreeJob,
    projectRoot: string,
    worktreePath: string,
    agentId: string,
  ) => {
    const key = worktreeJobKey(job, projectRoot, worktreePath)
    const shown = jobSessions.get(key)
    const running = get().sessions.find(
      (session) => session.id === shown && isSessionRunning(session),
    )
    if (running) {
      get().selectSession(running.id)
      return
    }
    jobSessions.delete(key)
    // As for a new session: an agent turned off since the menu showed starts
    // nothing. Another computer's agents are that computer's to check.
    const { tools, providers } = get()
    if (!isRemotePath(projectRoot)) {
      if (agentsChecking(tools, get().providers)) return
      if (!usableChatAgents(tools, providers).some((agent) => agent.id === agentId)) {
        toast.error('Could not start a session.', {
          description: 'Install an agent or turn one on in the Agents page first.',
        })
        get().showSettings('agents')
        return
      }
    }
    // Chosen again while the first choice is being made.
    if (jobsStarting.has(key)) return
    jobsStarting.add(key)
    const result = await (
      job === 'merge'
        ? api.startMerge(projectRoot, worktreePath, agentId)
        : api.startDeletion(projectRoot, worktreePath, agentId)
    )
      .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      .finally(() => jobsStarting.delete(key))
    if (!result.ok) {
      toast.error(`Could not ${job} ${worktreeName(projectRoot, worktreePath)}.`, {
        description: result.message,
      })
      return
    }
    // The change event may have shown it already.
    set((state) => ({
      savedSessions: state.savedSessions.some((saved) => saved.id === result.session.id)
        ? state.savedSessions
        : [...state.savedSessions, result.session].toSorted((a, b) => a.createdAt - b.createdAt),
    }))
    get().openSavedSession(result.session.id)
    const opened = get().sessions.find(
      (session) => session.savedSessionId === result.session.id && isSessionRunning(session),
    )
    if (opened) jobSessions.set(key, opened.id)
  }

  /** Closes the ended sessions of a worktree that is gone, as its deletion does. */
  const closeEndedSessionsIn = (path: string) => {
    const ended = get()
      .sessions.filter((session) => session.worktreePath === path && !isSessionRunning(session))
      .map((session) => session.id)
    if (ended.length > 0) removeSessions(ended)
  }

  /**
   * Forgets the worktrees of a project that were gone and cleaned up, as the
   * main process did: one made again at one of their roots is expanded, and
   * shows as Git lists it then.
   */
  const forgetWorktrees = (paths: readonly string[]) => {
    const gone = new Set(paths)
    set((state) => ({
      collapsedWorktrees: [...state.collapsedWorktrees].some((path) => gone.has(path))
        ? new Set([...state.collapsedWorktrees].filter((path) => !gone.has(path)))
        : state.collapsedWorktrees,
      knownWorktrees: Object.fromEntries(
        Object.entries(state.knownWorktrees).filter(([path]) => !gone.has(path)),
      ),
    }))
  }

  /**
   * Forgets that a worktree that is gone was collapsed, as the main process
   * does: one made again at its root is expanded.
   */
  const forgetCollapsedWorktree = (path: string) => {
    const { collapsedWorktrees } = get()
    if (!collapsedWorktrees.has(path)) return
    const collapsed = new Set(collapsedWorktrees)
    collapsed.delete(path)
    set({ collapsedWorktrees: collapsed })
  }

  /** The missing worktrees being removed, by root, until the main process answers. */
  const removingWorktrees = new Set<string>()

  /** Removes a worktree whose folder is missing, saying why when it cannot. */
  const removeWorktree = async (projectRoot: string, path: string) => {
    if (removingWorktrees.has(path)) return
    removingWorktrees.add(path)
    const result = await api
      .removeWorktree(projectRoot, path)
      .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      .finally(() => removingWorktrees.delete(path))
    if (!result.ok) {
      toast.error('Could not remove the worktree.', { description: result.message })
      return
    }
    closeEndedSessionsIn(path)
    forgetCollapsedWorktree(path)
  }

  const selectAt = (index: number) => {
    const session = orderedSessions(get())[index]
    if (session) get().selectSession(session.id)
  }

  const selectRelative = (offset: 1 | -1) => {
    const order = orderedSessions(get()).map((session) => session.id)
    const id = relativeSession(order, currentSessionId(get()), offset)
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
    set((state) => ({
      history: stepped,
      currentPage: page,
      layouts: withPageShown(state, page),
      newIssueDialogOpen: false,
    }))
    if (page.kind === 'file') focusEditor(page.folder, page.path)
    expandParentsOf(page)
  }

  /** The pane a session started from a pane's `+` goes to, while it starts (see `startInPane`). */
  let placement: { strip: string; paneId: string } | null = null

  /**
   * Adds a session, which is shown at once unless `show` is false; its
   * terminal view starts the process with the size the terminal has on
   * screen, once it is shown. Its tab goes last in the focused pane of its
   * row, or in the pane it was started from (see `startInPane`); a chat's,
   * opened in the row of the folder `openIn`, goes beside the focused pane
   * there (see `placeTabBeside`). A session that continues another, whose
   * tab key it has, takes the place of its tab, and `createdAt` is then the
   * other's. Returns its id.
   */
  const addSession = (
    projectRoot: string,
    toolId: ToolId,
    worktreePath: string | null,
    issueId: number | null = null,
    show = true,
    chat: ChatInfo | null = null,
    saved: SavedSessionInfo | null = null,
    createdAt = Date.now(),
    agent: Agent | null = null,
    openIn: PanelFolder | null = null,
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
        chatId: chat?.id ?? null,
        openIn: chat === null ? null : openIn,
        savedSessionId: saved?.id ?? null,
        toolId,
        agentId: agent?.id ?? null,
        providerId: saved?.providerId ?? chat?.providerId ?? agent?.providerId ?? null,
        issueId,
        status: 'starting',
        exit: null,
        title: saved?.title ?? chat?.title ?? '',
        program: null,
        workingSince: null,
        attention: null,
        turns: [],
        failure: null,
        programStatus: null,
        unread: false,
        offline: isOffline(projectRoot),
        customName: saved?.customName ?? chat?.customName ?? null,
        createdAt,
      }
      const sessions = [...state.sessions, session]
      const strip = tabStrip(session)
      const tab = sessionTab(tabKey(session))
      const raw = state.layouts[strip]
      // The tab of the session it continues keeps its place.
      const continues = raw !== undefined && paneOf(raw, tab) !== null
      const open = openTabsOf(
        sessions,
        useFilesStore.getState().folders[strip],
        state.openIssues,
        strip,
      )
      let layout =
        shownLayout(
          raw,
          continues ? open : open.filter((candidate) => candidate !== tab),
          keptPane(state, strip),
        ) ?? newLayout(newPaneId())
      let { pendingPane } = state
      const targetPane =
        target?.strip === strip && layout.panes[target.paneId] !== undefined ? target.paneId : null
      if (continues) {
        if (show) layout = activateTab(layout, tab)
      } else if (session.openIn !== null && show && targetPane === null) {
        // A chat opened in a folder's row goes beside the focused pane.
        layout = withTabBeside({ ...state, sessions }, strip, tab)
      } else {
        const paneId = targetPane ?? focusedPane(layout)
        placed = paneId === target?.paneId
        layout = placeTab(layout, tab, paneId, undefined, show)
        if (pendingPane?.strip === strip && pendingPane.paneId === paneId) pendingPane = null
      }
      return {
        sessions,
        layouts: withLayout(state.layouts, strip, layout),
        pendingPane,
        ...(show
          ? {
              currentPage: sessionPage(id),
              history: visit(state.history, sessionPage(id)),
              newIssueDialogOpen: false,
            }
          : {}),
      }
    })
    if (placed && placement === target) placement = null
    // Its row shows in the sidebar, also when its project or its worktree was collapsed.
    expandParentsOf(sessionPage(id))
    return id
  }

  /**
   * Closes what ⌘W closes: the pane a split just added, while it waits for
   * a session, or else the current page's file, issue tab or session.
   */
  const closeCurrent = () => {
    const { quitConfirmation, currentPage, pendingPane } = get()
    // While Hoot asks whether to quit, ⌘W closes nothing.
    if (quitConfirmation !== null) return
    if (pendingPane !== null && !pendingPane.starting) {
      get().dropPendingPane(pendingPane.paneId)
      return
    }
    if (currentPage?.kind === 'file') {
      void useFilesStore.getState().closeTab(currentPage.folder, currentPage.path)
      return
    }
    if (currentPage?.kind === 'issue-tab') {
      closeIssueTabs(new Set([currentPage.issueId]))
      return
    }
    // Without a session shown, it closes nothing.
    const id = currentSessionId(get())
    if (id !== null) get().requestCloseSession(id)
  }

  /**
   * Takes the tabs of files that closed out of their row, and their pages out
   * of the window, as `removePages` does a closed session's: when the
   * current page is among them, the tab its pane shows next is shown, or
   * once the row has none left, the page of the history's current entry.
   */
  const closeFileTabs = (strip: string, paths: ReadonlySet<string>) => {
    let changed = false
    set((state) => {
      const gone = (page: Page) => filePageIn(page, strip, paths)
      const before = state.layouts[strip]
      const after = layoutIn(state, strip)
      let history = forget(state.history, gone)
      let currentPage = state.currentPage
      let layouts = withLayout(state.layouts, strip, after)
      if (currentPage?.kind === 'file' && gone(currentPage)) {
        const tab = tabShownAfter(before, after, fileTab(currentPage.path))
        const next = tab === null ? null : tabPage(state, strip, tab)
        if (next !== null) {
          currentPage = next
          history = visit(history, next)
        } else currentPage = currentEntry(history)
        layouts = withPageShown({ ...state, layouts }, currentPage)
        changed = true
      }
      return { layouts, history, currentPage }
    })
    if (!changed) return
    expandParentsOf(get().currentPage)
    // A newly shown session's terminal takes the focus by itself; once the
    // window no longer shows the files, the page shown instead takes it if
    // what had it went away.
    setTimeout(() => {
      const focused = document.activeElement
      if (focused === null || focused === document.body) focusCurrentTerminal()
    }, 0)
  }

  // A file whose tab closed leaves its row of tabs.
  useFilesStore.subscribe((files, previous) => {
    if (files.folders === previous.folders) return
    for (const [key, before] of Object.entries(previous.folders)) {
      const open = new Set(files.folders[key]?.tabs.map((tab) => tab.path))
      const closed = new Set(
        before.tabs.filter((tab) => !open.has(tab.path)).map((tab) => tab.path),
      )
      if (closed.size > 0) closeFileTabs(key, closed)
    }
  })

  /** The row the current page's tab is in, with its layout as it shows. */
  const currentRow = (): { strip: string; layout: PaneLayout } | null => {
    const state = get()
    const shown = pageTab(state, state.currentPage)
    const layout = shown === null ? null : layoutIn(state, shown.strip)
    return shown === null || layout === null ? null : { strip: shown.strip, layout }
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
        toast.error('Could not save the issue.', { description: result.message })
        // Show the issue as it is saved.
        loadIssues()
      }
    } finally {
      savings.delete(issueId)
    }
  }

  /**
   * Marks the start of an issue's session as under way, or no longer: a
   * second click meanwhile does not start another.
   */
  const setIssueStart = (issueId: number, underWay: boolean) => {
    set((state) => ({
      issueStarts: underWay
        ? [...state.issueStarts, issueId]
        : state.issueStarts.filter((id) => id !== issueId),
    }))
  }

  /** Shows on an issue's start button whether a worktree is being created for it. */
  const setStarting = (issueId: number, starting: boolean) => {
    set((state) => {
      if (state.startingIssues.includes(issueId) === starting) return state
      return {
        startingIssues: starting
          ? [...state.startingIssues, issueId]
          : state.startingIssues.filter((id) => id !== issueId),
      }
    })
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

  /** Changes to issues under way, so that a second click does not repeat one. */
  const issueRequests = new Set<string>()
  const once = async (key: string, request: () => Promise<void>) => {
    if (issueRequests.has(key)) return
    issueRequests.add(key)
    try {
      await request()
    } finally {
      issueRequests.delete(key)
    }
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
      toast.error('Could not create the issue.', { description: result.message })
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

  /** How each session opened from an issue is to start, by its id, until it starts. */
  const launchOptions = new Map<string, { by: LabelActor; prompt: string | null }>()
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
   * Opens a session for an issue: saves the changes to the issue made so
   * far, then starts Claude Code, as the Agents page has it, in the issue's
   * worktree in the project it belongs to, after creating one when it has
   * none. A session for the user is shown once it is added and started by
   * its terminal view; one for an agent is started at once, without being
   * shown, and nothing is said in the window of why it could not start.
   */
  const openIssueSession = (
    issueId: number,
    { show, by, prompt }: { show: boolean; by: LabelActor; prompt: string | null },
  ): Promise<SessionStartAnswer> => {
    const quiet = by === 'agent'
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
        if (!quiet) {
          toast.error(`Could not start work on ${identifier}.`, {
            description: errorMessage(error),
          })
        }
        return fail(errorMessage(error))
      }
      if (worktrees === null) return fail(`${project.name} is no longer in Hoot's list.`)
      let worktreePath = issueWorktree(worktrees, issueId)?.path ?? null
      if (worktreePath === null) {
        // Creating a worktree takes a while, which the start button shows.
        setStarting(issueId, true)
        try {
          const result = await api
            .createIssueWorktree(project.root, issueId)
            .catch((error: unknown) => ({
              ok: false as const,
              reason: 'failed' as const,
              message: errorMessage(error),
            }))
          if (!result.ok) {
            if (!quiet) failToCreateIssueWorktree(issueId, result)
            return fail(`Could not create a worktree for ${identifier}: ${result.message}`)
          }
          // Unless its project left the list meanwhile.
          if (!get().projects.some((candidate) => candidate.id === project.id)) {
            return fail(`${project.name} is no longer in Hoot's list.`)
          }
          if (result.warning && !quiet) warnAboutWorktree(result.warning)
          worktreePath = result.path
        } finally {
          setStarting(issueId, false)
        }
      }
      // The agent it starts with, as its start button showed it: it may have gone meanwhile.
      const agent = issueAgentOf(get())
      if (agent === null) {
        if (!quiet) {
          toast.error(`Could not start work on ${identifier}.`, {
            description: startBlockerText({ kind: 'no-agent' }),
          })
        }
        return fail(startBlockerText({ kind: 'no-agent' }))
      }
      const id = addSession(
        project.root,
        'claude',
        worktreePath,
        issueId,
        show,
        null,
        null,
        Date.now(),
        agent,
      )
      launchOptions.set(id, { by, prompt })
      if (show) return { ok: true, worktreePath }
      // Not shown, its terminal view does not start it: it starts with the terminal's size.
      const terminal = terminals.get(id)?.terminal
      const launched = await get().launchSession(id, terminal?.cols ?? 80, terminal?.rows ?? 24)
      return launched.ok ? { ok: true, worktreePath } : launched
    })
  }

  return {
    initialized: false,
    projects: [],
    worktrees: {},
    knownWorktrees: {},
    projectFolders: {},
    newWorktree: null,
    worktreeRemoval: null,
    tools: { detecting: true, tools: [], error: null },
    agents: null,
    launchSettings: null,
    providers: null,
    modelCatalogs: {},
    sessions: [],
    chats: [],
    savedSessions: [],
    layouts: {},
    openIssues: [],
    pendingPane: null,
    paneResizing: false,
    addProjectConfirmation: null,
    startingIssues: [],
    sendingIssues: [],
    issueStarts: [],
    currentPage: null,
    history: emptyHistory,
    issues: [],
    labels: { version: -1, groups: [], labels: [], issueLabels: [] },
    labelEvents: {},
    subIssues: { version: -1, links: [] },
    dependencies: { version: -1, links: [] },
    issuePicker: null,
    dependentIssueDialog: null,
    checkedProjects: [],
    checkedLabels: [],
    labelMatch: 'any',
    issueView: 'all',
    collapsedIssueGroups: [],
    newIssueDialogOpen: false,
    newIssueDraft: emptyNewIssueDraft,
    issueDeletion: null,
    renamingSessionId: null,
    renamingChatId: null,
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
    issuesGroupHeight: ISSUES_GROUP_HEIGHT.default,
    sidebarResizing: false,
    sidebarEdgeDragging: false,
    collapsedGroups: new Set(),
    collapsedProjects: new Set(),
    collapsedWorktrees: new Set(),
    collapsedLocal: new Set(),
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
          issuesGroupHeight,
          collapsedGroups,
          collapsedProjects,
          collapsedWorktrees,
          collapsedLocal,
          filePanel,
          fullScreen,
          focused,
        },
        appearance,
      ] = await Promise.all([api.getWindowState(), api.getAppearance()])
      useFilesStore.getState().setLayout(filePanel)
      set({
        sidebarOpen,
        sidebarWidth,
        issuesGroupHeight,
        collapsedGroups: new Set(collapsedGroups),
        collapsedProjects: new Set(collapsedProjects),
        collapsedWorktrees: new Set(collapsedWorktrees),
        collapsedLocal: new Set(collapsedLocal),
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
      // such as the title Claude Code sets when a dialog opens.
      const takeHookEvent = (id: string, report: HookEventReport) =>
        writeArrived(id, '', () => {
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
      // Wherever the change came from: hoot in a session, or this window.
      api.onLabelsChanged(applyLabels)
      api.onLabelEventsAdded(addLabelEvents)
      // Wherever the change came from: this window, hoot in a session, or
      // another computer; as when Hoot completed an issue once its
      // sub-issues were.
      api.onIssuesChanged(applyChangedIssues)
      api.onIssuesDeleted((ids) => removeIssues(new Set(ids)))
      // The Project filter forgets the projects another computer no longer
      // lists, as those of a computer removed.
      useRemoteStore.subscribe(({ remote }, previous) => {
        if (remote === previous.remote) return
        const { checkedProjects, projects } = get()
        const kept = checkedProjects.filter(
          (choice) => choice === null || projectRootOf(projects, choice) !== null,
        )
        if (kept.length !== checkedProjects.length) set({ checkedProjects: kept })
      })
      // The sessions of a computer that goes offline go grey and take no
      // input until it is back.
      useRemoteStore.subscribe(({ remote }, previous) => {
        if (remote === previous.remote) return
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
      // Wherever the change came from: hoot in a session, or this window.
      api.onSubIssuesChanged(applySubIssues)
      // Wherever the change came from: hoot in a session, or this window.
      api.onDependenciesChanged(applyDependencies)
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
       * arrived for it since, each once. Unless `show` is false, the window
       * shows the first of this computer's sessions if it showed nothing:
       * another computer's is shown only once opened, as showing it fits
       * its terminal there to this window too.
       */
      const restoreSessions = async (infos: readonly SessionInfo[], show = true) => {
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
        const shown = get().currentPage
        set((state) => {
          const all = [
            ...state.sessions,
            ...open.map((info) =>
              fromInfo(
                info,
                info.chatId !== null
                  ? state.chats.find((chat) => chat.id === info.chatId)
                  : info.savedSessionId !== null
                    ? state.savedSessions.find((saved) => saved.id === info.savedSessionId)
                    : undefined,
                snapshots.get(info.id),
              ),
            ),
          ]
          const first = show
            ? orderedSessions({ ...state, sessions: all }).find(isOwnSession)
            : undefined
          const currentPage =
            state.currentPage ?? (first === undefined ? null : sessionPage(first.id))
          return {
            sessions: all,
            currentPage,
            history:
              currentPage === null || state.currentPage !== null
                ? state.history
                : visit(state.history, currentPage),
          }
        })
        for (const info of open) hydrate(info, snapshots.get(info.id) ?? null)
        if (shown === null) expandParentsOf(get().currentPage)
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

      api.onSessionsRestored((infos) => {
        void restoreSessions(infos).catch((error: unknown) =>
          console.error('Could not restore the sessions:', error),
        )
      })
      // Started by another window: a row in the sidebar, until it is opened.
      api.onSessionsAdded((infos) => {
        void restoreSessions(infos, false).catch((error: unknown) =>
          console.error('Could not take in the sessions:', error),
        )
      })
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
      let chatsRead = false
      api.onChatsChanged((chats) => {
        chatsRead = true
        applyChats(chats)
      })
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
        toast.error('Could not update Hoot.', { description: message })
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
      api.onWorktreesRemoved((_root, paths) => forgetWorktrees(paths))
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
        },
        (error: unknown) => console.error('Could not list the worktrees:', error),
      )

      const [projects, sessions, launchSettings, chats, savedSessions, archivedSessions] =
        await Promise.all([
          api.listProjects(),
          api.listSessions(),
          api.getLaunchSettings(),
          api.listChats(),
          api.listSavedSessions(),
          api.listArchivedSessions(),
        ])
      // A setting changed while this was read is reported by the change event, which is newer.
      set((state) => ({ launchSettings: state.launchSettings ?? launchSettings }))
      if (!chatsRead) applyChats(chats)
      if (!savedSessionsRead) applySavedSessions(savedSessions)
      if (!archivedSessionsRead) applyArchivedSessions(archivedSessions)
      applyProjects(projects)
      // After a reload or restart: every session still alive in the
      // background terminal host, or that ended while no window showed it.
      const restored = restoreSessions(sessions)
      listing = false
      // What arrived for sessions the list does not have, which are gone.
      for (const id of heldEvents.keys()) if (!restoringSessions.has(id)) heldEvents.delete(id)
      await restored
      const tools = await api.getTools()
      set({ tools })
    },

    async addProject() {
      applyAddProjectResult(await api.addProject())
    },

    async answerAddProject(confirmed) {
      const confirmation = get().addProjectConfirmation
      if (confirmation === null) return
      set({ addProjectConfirmation: null })
      if (!confirmed) return
      const result = await api
        .addProjectConfirmed({ folder: confirmation.folder, mode: confirmation.mode })
        .catch((error: unknown) => ({ kind: 'error' as const, message: errorMessage(error) }))
      applyAddProjectResult(result)
    },

    async removeProject(root) {
      const result = await api.removeProject(root)
      if (!result.ok) {
        toast.error('Could not remove the project.', { description: result.message })
        return
      }
      applyProjects(get().projects.filter((project) => project.root !== root))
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

    async newChat(agentId, computerId) {
      let id: string
      if (computerId !== undefined) {
        // One of the agents of the other computer, which checks it there.
        if (agentId === undefined) return
        id = agentId
      } else {
        const { tools, providers, launchSettings } = get()
        // The first detection of the agents says which can start a chat;
        // until it has finished, a click does nothing. A later detection
        // leaves the last one's agents usable meanwhile.
        if (agentsChecking(tools, get().providers)) return
        const agent = chatAgent(tools, providers, launchSettings, agentId ?? null)
        if (agent === null) {
          toast.error('Could not start a chat.', {
            description: 'Set up an agent in the Agents page first.',
          })
          get().showSettings('agents')
          return
        }
        id = agent.id
      }
      const result = await api
        .createChat(id, computerId)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error('Could not start a chat.', { description: result.message })
        return
      }
      set((state) => ({
        chats: [result.chat, ...state.chats.filter((chat) => chat.id !== result.chat.id)],
      }))
      get().openChat(result.chat.id)
    },

    openChat(chatId) {
      const chat = get().chats.find((candidate) => candidate.id === chatId)
      if (!chat) return
      const beside = besideFolder()
      const running = get().sessions.find(
        (session) => session.chatId === chatId && isSessionRunning(session),
      )
      if (running) {
        // A chat that is running only shows its page, without another process:
        // in the row of the folder shown, if one is, which it moves to.
        if (beside !== null && tabStrip(running) !== folderKey(beside)) {
          moveChatTo(running, beside)
        } else showPage(sessionPage(running.id))
        return
      }
      // An agent that ended unexpectedly leaves its page with the last output
      // and a Resume button; continuing it starts a new session, in the row of
      // the folder shown, if one is, or else where it was.
      const ended = get().sessions.find((session) => session.chatId === chatId)
      const openIn = beside ?? ended?.openIn ?? null
      if (ended) {
        void api.closeSession(ended.id)
        // Its page goes with it, as a closed session's does, so that going
        // back does not show the page of a session that is no longer there.
        const endedPages = new Set([ended.id])
        set((state) => {
          const sessions = state.sessions.filter((session) => session.id !== ended.id)
          const from = tabStrip(ended)
          return {
            sessions,
            // Its tab leaves the row it was in, unless it continues there.
            layouts:
              from === tabStrip({ ...ended, openIn })
                ? state.layouts
                : withLayout(state.layouts, from, layoutIn({ ...state, sessions }, from)),
            history: forget(state.history, (page) => pageIn(page, endedPages, new Set<number>())),
          }
        })
        // Its terminal goes once the new page is in place.
        setTimeout(() => disposeTerminal(ended.id), 0)
      }
      // Continuing the chat, it takes the place of the tab of the one that ended.
      addSession(
        chat.folder,
        chat.toolId,
        null,
        null,
        true,
        chat,
        null,
        ended?.createdAt,
        null,
        openIn,
      )
    },

    resumeChat(chatId) {
      get().openChat(chatId)
    },

    openSavedSession(id) {
      const saved = get().savedSessions.find((candidate) => candidate.id === id)
      if (!saved) return
      const running = get().sessions.find(
        (session) => session.savedSessionId === id && isSessionRunning(session),
      )
      if (running) {
        // A session that is running only shows its page, without another process.
        showPage(sessionPage(running.id))
        return
      }
      // Hoot starts nothing in a worktree or project folder that is gone, and
      // says why; the session stays below its row. One that went since Hoot
      // last looked does not start either: the main process says why then.
      if (saved.worktreePath === null) {
        if (get().projectFolders[saved.projectRoot]?.missing === true) {
          toast.error('Could not open the session.', {
            description: `The project folder is missing: ${saved.projectRoot}`,
          })
          return
        }
      } else {
        const worktree = projectWorktreeRows(get(), saved.projectRoot).find(
          (row) => row.path === saved.worktreePath,
        )
        if (worktree?.missing === true) {
          toast.error('Could not open the session.', {
            description: `The folder of the worktree is missing: ${saved.worktreePath}`,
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
          history: forget(state.history, (page) => pageIn(page, endedPages, new Set<number>())),
        }))
        setTimeout(() => disposeTerminal(ended.id), 0)
      }
      // Continuing the session, it takes the place of the tab of the one that ended.
      addSession(
        saved.projectRoot,
        saved.toolId,
        saved.worktreePath,
        null,
        true,
        null,
        saved,
        ended?.createdAt,
      )
    },

    resumeSavedSession(id) {
      get().openSavedSession(id)
    },

    async newWorktreeSession(projectRoot, worktreePath, agentId) {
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
          toast.error('Could not start a session.', {
            description: 'Set up an agent in the Agents page first.',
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
        toast.error('Could not start a session.', { description: result.message })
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
      addSession(projectRoot, 'shell', worktreePath)
    },

    mergeWorktree(projectRoot, worktreePath, agentId) {
      return startWorktreeJob('merge', projectRoot, worktreePath, agentId)
    },

    deleteWorktree(projectRoot, worktreePath, agentId) {
      return startWorktreeJob('delete', projectRoot, worktreePath, agentId)
    },

    openCreatedChat(chat) {
      set((state) => ({
        chats: [chat, ...state.chats.filter((existing) => existing.id !== chat.id)],
      }))
      get().openChat(chat.id)
    },

    openCreatedSession(session) {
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

    closeChat(chatId) {
      const open = get().sessions.find((session) => session.chatId === chatId)
      if (open) get().requestCloseSession(open.id)
    },

    async archiveSession(id) {
      const record =
        get().chats.find((chat) => chat.id === id) ??
        get().savedSessions.find((saved) => saved.id === id)
      if (record === undefined || archiving.has(id)) return
      // The main process ends a running agent before it archives it.
      const answer = api
        .archiveSession(id)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      archiving.set(id, answer)
      // Meanwhile it is out of the sidebar, and its sessions out of the
      // window, as closing them takes them out.
      const open = get().sessions.filter(
        (session) => session.chatId === id || session.savedSessionId === id,
      )
      if (open.length > 0) removeSessions(open.map((session) => session.id))
      set((state) => ({
        chats: state.chats.filter((chat) => chat.id !== id),
        savedSessions: state.savedSessions.filter((saved) => saved.id !== id),
      }))
      // One that got a message is archived, which the toast says at once. One
      // that got none may go as its agent ends, as on closing it, with
      // nothing to bring back: the main process tells.
      const shown = record.hasMessages ? toastArchived(record) : null
      const result = await answer
      archiving.delete(id)
      if (result.ok && result.archived) {
        if (shown === null) toastArchived(record)
        return
      }
      if (shown !== null) toast.dismiss(shown)
      if (result.ok) return
      toast.error('Could not archive the session.', { description: result.message })
      // It stays as the main process has it.
      void Promise.all([api.listChats(), api.listSavedSessions(), api.listArchivedSessions()]).then(
        ([chats, savedSessions, archivedSessions]) => {
          applyChats(chats)
          applySavedSessions(savedSessions)
          applyArchivedSessions(archivedSessions)
        },
        (error: unknown) => console.error('Could not list the chats:', error),
      )
    },

    async unarchiveSession(id) {
      // One being archived comes back once it is.
      await archiving.get(id)
      const result = await api
        .unarchiveSession(id)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error('Could not unarchive the session.', { description: result.message })
      }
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
      const record = get().archivedSessions.find((entry) => entry.id === id)
      if (record === undefined) return
      deletingArchived.add(id)
      set((state) => ({
        archivedSessions: state.archivedSessions.filter((entry) => entry.id !== id),
      }))
      const result = await (
        record.projectRoot === null ? api.deleteChat(id) : api.deleteSavedSession(id)
      ).catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      deletingArchived.delete(id)
      if (result.ok) return
      toast.error('Could not delete the session.', { description: result.message })
      // It stays as the main process has it.
      void api
        .listArchivedSessions()
        .then(applyArchivedSessions, (error: unknown) =>
          console.error('Could not list the archived sessions:', error),
        )
    },

    startRenamingChat(chatId) {
      if (get().chats.some((chat) => chat.id === chatId)) set({ renamingChatId: chatId })
    },

    finishRenamingChat(chatId, name) {
      set((state) => ({
        renamingChatId: state.renamingChatId === chatId ? null : state.renamingChatId,
        chats:
          name === null
            ? state.chats
            : state.chats.map((chat) =>
                chat.id === chatId ? { ...chat, customName: name === '' ? null : name } : chat,
              ),
        sessions:
          name === null
            ? state.sessions
            : state.sessions.map((session) =>
                session.chatId === chatId
                  ? { ...session, customName: name === '' ? null : name }
                  : session,
              ),
      }))
      if (name !== null) api.renameChat(chatId, name)
    },

    async startIssue(issueId) {
      const latest = latestIssueSession(get(), issueId)
      if (latest) {
        get().selectSession(latest.id)
        return
      }
      // Clicking again while the issue's session is being started does nothing.
      if (get().issueStarts.includes(issueId)) return
      const issue = findIssue(issueId)
      if (!issue || !isIssueOpen(issue)) return
      if (startBlockersOf(get(), issue).length > 0) return
      await get().startNewSession(issueId)
    },

    async startNewSession(issueId) {
      const issue = findIssue(issueId)
      if (!issue) return
      const blockers = startBlockersOf(get(), issue)
      if (blockers.length > 0) {
        toast.error(`Could not start a session for ${issueIdentifier(issueId)}.`, {
          description: blockers.map(startBlockerText).join(' '),
        })
        return
      }
      // Under way until its session shows, or until the start ends without one.
      setIssueStart(issueId, true)
      try {
        await openIssueSession(issueId, { show: true, by: 'user', prompt: null })
      } finally {
        setIssueStart(issueId, false)
      }
    },

    startSessionForAgent(issueId, prompt) {
      return openIssueSession(issueId, { show: false, by: 'agent', prompt })
    },

    async sendIssueToAgent(issueId, agentId) {
      // Clicking again while a worktree is being created for this issue does nothing.
      if (get().sendingIssues.includes(issueId)) return
      // Another computer's issue goes to an agent there.
      const computer = remoteComputerOf(issueId)
      if (computer === undefined) return
      if (computer !== null) {
        if (!computer.agents?.some((agent) => agent.id === agentId)) return
      } else {
        const { tools, providers } = get()
        if (agentsChecking(tools, providers)) return
        if (!usableChatAgents(tools, providers).some((agent) => agent.id === agentId)) {
          toast.error('Could not start a session.', {
            description: 'Set up an agent in the Agents page first.',
          })
          get().showSettings('agents')
          return
        }
      }
      setSending(issueId, true)
      try {
        // Save pending edits before sending the issue.
        for (const flush of issueEditorFlushes) flush()
        await get().whenIssueSaved(issueId)
        const issue = findIssue(issueId)
        if (!issue) return
        const root = projectRootOf(get().projects, issue.projectId)
        if (root === null) {
          toast.error(`Could not send ${issueIdentifier(issueId)}.`, {
            description:
              "Set a Project for this issue first: its worktree is created in the issue's project.",
          })
          return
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
          return
        }
        // Unless its project left the list meanwhile.
        if (projectRootOf(get().projects, issue.projectId) !== root) return
        if (result.warning) warnAboutWorktree(result.warning)
        const latest = findIssue(issueId)
        const status = latest && statusOnceStarted(latest.status)
        if (latest && status && status !== latest.status) {
          get().updateIssue(latest.id, { status })
        }
        get().expandProject(root)
        get().setWorktreeExpanded(root, result.path, true)
        get().openCreatedSession(result.session)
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
      const options = launchOptions.get(id)
      launchOptions.delete(id)
      const result = await api.startSession({
        id,
        projectRoot: session.projectRoot,
        worktreePath: session.worktreePath,
        ...(session.chatId === null ? {} : { chatId: session.chatId }),
        ...(session.savedSessionId === null ? {} : { savedSessionId: session.savedSessionId }),
        toolId: session.toolId,
        ...(session.agentId === null ? {} : { agentId: session.agentId }),
        issueId: session.issueId,
        ...(options === undefined ? {} : { startedBy: options.by }),
        ...(options === undefined || options.prompt === null ? {} : { prompt: options.prompt }),
        cols,
        rows,
      })
      // Work on the issue has started: one in the backlog or to do is in progress now.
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
            }),
          }))
        }
        // Its computer counts the pane showing it from now on: what it was
        // told while the process was starting did not reach the process.
        fitShownTerminal(id, true)
        return { ok: true }
      }
      // hoot, which asked for it, says why.
      if (options?.by !== 'agent') {
        toast.error(`Could not start ${getTool(session.toolId).label}.`, {
          description: result.message,
        })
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
      if (from !== paneId) focusMovedEditor(strip, tab)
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
      focusMovedEditor(strip, tab)
    },

    closeTab(strip, tab) {
      const target = tabTarget(tab)
      if (target.kind === 'file') {
        void useFilesStore.getState().closeTab(strip, target.path)
        return
      }
      if (target.kind === 'issue') {
        closeIssueTabs(new Set([target.issueId]))
        return
      }
      const page = tabPage(get(), strip, tab)
      if (page?.kind === 'session') get().requestCloseSession(page.sessionId)
    },

    renameFileTabs(strip, renames) {
      const renamedTab = (tab: PaneTab): PaneTab => {
        const target = tabTarget(tab)
        const to = target.kind === 'file' ? renames.get(target.path) : undefined
        return to === undefined ? tab : fileTab(to)
      }
      const renamedPage = (page: Page): Page => {
        const to =
          page.kind === 'file' && page.folder === strip ? renames.get(page.path) : undefined
        return to === undefined ? page : filePage(strip, to)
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
      useFilesStore.getState().renameTabs(strip, renames)
    },

    openFile(folder, path, { focus }) {
      if (path === '' || isFolderPath(path)) return
      const strip = folderKey(folder)
      const tab = fileTab(path)
      const files = useFilesStore.getState().folders[strip]
      const isOpen = files?.tabs.some((candidate) => candidate.path === path) === true
      set((state) => {
        const layout = layoutIn(state, strip)
        if (isOpen && layout !== null && paneOf(layout, tab) !== null) {
          // A file open in a pane shows there.
          return { layouts: withLayout(state.layouts, strip, activateTab(layout, tab)) }
        }
        return { layouts: withLayout(state.layouts, strip, withTabBeside(state, strip, tab)) }
      })
      showPage(filePage(strip, path), focus)
      useFilesStore.getState().openFile(folder, path)
    },

    splitFocusedPane(side) {
      const row = currentRow()
      if (row === null || get().pendingPane !== null) return
      const paneId = newPaneId()
      set((state) => ({
        layouts: withLayout(
          state.layouts,
          row.strip,
          splitPane(row.layout, focusedPane(row.layout), side, paneId),
        ),
        pendingPane: { strip: row.strip, paneId, starting: false },
      }))
    },

    dropPendingPane(paneId) {
      const pending = get().pendingPane
      if (pending === null || pending.paneId !== paneId || pending.starting) return
      set((state) => {
        const layout = state.layouts[pending.strip]
        const pane = layout?.panes[paneId]
        return {
          pendingPane: null,
          layouts:
            layout === undefined || pane === undefined || pane.tabs.length > 0
              ? state.layouts
              : withLayout(state.layouts, pending.strip, removePane(layout, paneId)),
        }
      })
      // The keyboard focus goes back to the page shown.
      setTimeout(focusCurrentTerminal, 0)
    },

    startInPane(strip, paneId, start) {
      const pending = get().pendingPane
      if (pending?.paneId === paneId) set({ pendingPane: { ...pending, starting: true } })
      const target = { strip, paneId }
      placement = target
      void (async () => {
        try {
          await start()
        } finally {
          if (placement === target) placement = null
          // The pane a split added goes when nothing started in it.
          if (get().pendingPane?.paneId === paneId) {
            set({ pendingPane: { strip, paneId, starting: false } })
            get().dropPendingPane(paneId)
          }
        }
      })()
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
        case 'new-chat':
          void get().newChat()
          break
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
      set((state) => ({ currentPage: null, history: forget(state.history, isSettingsPage) }))
    },

    setAppearance(appearance) {
      if (appearance === get().appearance) return
      set({ appearance })
      api.setAppearance(appearance)
    },

    showIssueList() {
      showPage(issueListPage)
    },

    showRoutines() {
      showPage(routinesPage)
    },

    showProjectIssues(projectId) {
      if (projectRootOf(get().projects, projectId) === null) return
      set({ checkedProjects: [projectId] })
      showPage(issueListPage)
    },

    setCheckedProjects(checked) {
      const { projects } = get()
      set({
        checkedProjects: checked.filter(
          (choice) => choice === null || projectRootOf(projects, choice) !== null,
        ),
      })
    },

    setCheckedLabels(checked) {
      const ids = new Set(get().labels.labels.map((label) => label.id))
      set({ checkedLabels: checked.filter((id) => ids.has(id)) })
    },

    setLabelMatch(match) {
      set({ labelMatch: match })
    },

    setIssueView(view) {
      set({ issueView: view })
    },

    setIssueGroupOpen(status, open) {
      set((state) => {
        const collapsed = state.collapsedIssueGroups.filter((entry) => entry !== status)
        return { collapsedIssueGroups: open ? collapsed : [...collapsed, status] }
      })
    },

    showIssue(issueId) {
      if (!findIssue(issueId)) return
      const beside = besideFolder()
      if (beside === null) showPage(issuePage(issueId))
      else openIssueIn(issueId, beside)
    },

    openNewIssue(projectId, preset = {}) {
      set((state) => {
        const draft = state.newIssueDraft
        // Once something is entered, the draft keeps the project it has.
        const started = draft.title !== '' || draft.description !== ''
        const listed = projectRootOf(state.projects, projectId) !== null
        return {
          newIssueDialogOpen: true,
          newIssueDraft: {
            ...draft,
            projectId: started ? draft.projectId : listed ? projectId : null,
            ...preset,
          },
        }
      })
    },

    closeNewIssue() {
      set({ newIssueDialogOpen: false })
    },

    updateNewIssueDraft(changes) {
      set((state) => ({ newIssueDraft: { ...state.newIssueDraft, ...changes } }))
    },

    async createIssue({ open = false } = {}) {
      let created: Issue | null = null
      await once('create', async () => {
        const issue = await saveNewIssue(get().newIssueDraft)
        if (issue === null) return
        created = issue
        set({ newIssueDraft: emptyNewIssueDraft, newIssueDialogOpen: false })
        if (open) get().showIssue(issue.id)
      })
      return created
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

    requestDeleteIssue(issueId) {
      if (findIssue(issueId) && get().issueDeletion === null) set({ issueDeletion: issueId })
    },

    answerDeleteIssue(confirmed) {
      const issueId = get().issueDeletion
      if (issueId === null) return
      set({ issueDeletion: null })
      if (confirmed) void get().deleteIssue(issueId)
    },

    async deleteIssue(issueId) {
      await once(`delete:${issueId}`, async () => {
        const issue = findIssue(issueId)
        if (!issue) return
        // What is still to be saved would only fail to be.
        unsavedChanges.delete(issueId)
        await get().whenIssueSaved(issueId)
        const result = await api
          .deleteIssue(issueId)
          .catch((error: unknown) => ({ ok: false, message: errorMessage(error) }))
        if (!result.ok) {
          toast.error('Could not delete the issue.', { description: result.message })
          return
        }
        // Unless Hoot said it was deleted already.
        if (findIssue(issueId)) removeIssues(new Set([issueId]))
      })
    },

    async createSubIssue(parentId, draft) {
      const result = await api
        .createSubIssue(parentId, draft)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error('Could not create the sub-issue.', { description: result.message })
        return null
      }
      const { issue } = result
      // Unless its project left the list while the issue was being created.
      if (!showsIssuesOf(get().projects, issue.projectId)) return null
      set((state) => ({
        // Unless the issues were read again meanwhile, with it.
        issues: state.issues.some((entry) => entry.id === issue.id)
          ? state.issues
          : [...state.issues, issue],
      }))
      return issue
    },

    async setIssueParents(changes, failure) {
      const result = await api
        .setIssueParents(changes)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) toast.error(failure, { description: result.message })
      return result.ok
    },

    openIssuePicker(kind, issueId) {
      if (findIssue(issueId)) set({ issuePicker: { kind, issueId } })
    },

    closeIssuePicker() {
      set({ issuePicker: null })
    },

    async changeDependencies({ add = [], remove = [] }, failure) {
      const result = await api
        .changeDependencies({ add, remove })
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) toast.error(failure, { description: result.message })
      return result.ok
    },

    openDependentIssue(kind, issueId, title) {
      if (!findIssue(issueId)) return
      set({ issuePicker: null, dependentIssueDialog: { kind, issueId, title } })
    },

    closeDependentIssue() {
      set({ dependentIssueDialog: null })
    },

    async createDependentIssue(draft) {
      const dialog = get().dependentIssueDialog
      if (dialog === null) return null
      let created: Issue | null = null
      await once('create-dependent', async () => {
        const result = await api
          .createDependentIssue(
            draft,
            // From Blocked by…, the new issue blocks the dialog's issue.
            dialog.kind === 'blocked-by'
              ? { blocking: dialog.issueId }
              : { blockedBy: dialog.issueId },
          )
          .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
        if (!result.ok) {
          toast.error('Could not create the issue.', { description: result.message })
          return
        }
        const { issue } = result
        set((state) => ({
          // Unless the issues were read again meanwhile, with it, or its project left the list.
          issues:
            state.issues.some((entry) => entry.id === issue.id) ||
            !showsIssuesOf(state.projects, issue.projectId)
              ? state.issues
              : [...state.issues, issue],
          dependentIssueDialog:
            state.dependentIssueDialog === dialog ? null : state.dependentIssueDialog,
        }))
        created = issue
      })
      return created
    },

    copyIssueIdentifier(issueId) {
      if (findIssue(issueId)) copyText(issueIdentifier(issueId))
    },

    copyIssueTitle(issueId) {
      const issue = findIssue(issueId)
      if (issue) copyText(issue.title)
    },

    async changeIssueLabels(issueId, { add = [], remove = [] }) {
      const result = await api
        .changeIssueLabels(issueId, { add, remove })
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error(`Could not change the labels of ${issueIdentifier(issueId)}.`, {
          description: result.message,
        })
      }
      return result.ok
    },

    async createLabel(label) {
      const result = await api
        .createLabel(label)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) toast.error('Could not create the label.', { description: result.message })
      return result.ok
    },

    async editLabel(id, changes) {
      const result = await api
        .editLabel(id, changes)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) toast.error('Could not change the label.', { description: result.message })
      return result.ok
    },

    async deleteLabel(id) {
      const result = await api
        .deleteLabel(id)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) toast.error('Could not delete the label.', { description: result.message })
      return result.ok
    },

    async createLabelGroup(name) {
      const result = await api
        .createLabelGroup(name)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) toast.error('Could not create the group.', { description: result.message })
      return result.ok
    },

    async deleteLabelGroup(id) {
      const result = await api
        .deleteLabelGroup(id)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) toast.error('Could not delete the group.', { description: result.message })
      return result.ok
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

    setIssuesGroupHeight(height) {
      const within = issuesGroupHeightWithin(height)
      if (within === get().issuesGroupHeight) return
      set({ issuesGroupHeight: within })
      api.setIssuesGroupHeight(within)
    },

    setSidebarResizing(resizing) {
      set({ sidebarResizing: resizing })
    },

    setSidebarEdgeDragging(dragging) {
      set({ sidebarEdgeDragging: dragging })
    },

    setGroupExpanded(group, expanded) {
      const { collapsedGroups } = get()
      if (collapsedGroups.has(group) === !expanded) return
      const collapsed = new Set(collapsedGroups)
      if (expanded) collapsed.delete(group)
      else collapsed.add(group)
      set({ collapsedGroups: collapsed })
      api.setGroupExpanded(group, expanded)
    },

    setProjectExpanded(projectId, expanded) {
      const { collapsedProjects } = get()
      if (collapsedProjects.has(projectId) === !expanded) return
      const collapsed = new Set(collapsedProjects)
      if (expanded) collapsed.delete(projectId)
      else collapsed.add(projectId)
      set({ collapsedProjects: collapsed })
      api.setProjectExpanded(projectId, expanded)
    },

    setWorktreeExpanded(projectRoot, path, expanded) {
      const { collapsedWorktrees } = get()
      if (collapsedWorktrees.has(path) === !expanded) return
      const collapsed = new Set(collapsedWorktrees)
      if (expanded) collapsed.delete(path)
      else collapsed.add(path)
      set({ collapsedWorktrees: collapsed })
      api.setWorktreeExpanded(projectRoot, path, expanded)
    },

    expandProject(projectRoot) {
      const remote = parseRemotePath(projectRoot)
      if (remote !== null) {
        // Another computer's group, and in it the project.
        const { setComputerExpanded, setRemoteProjectExpanded } = useRemoteStore.getState()
        setComputerExpanded(remote.computerId, true)
        setRemoteProjectExpanded(projectRoot, true)
        return
      }
      const project = get().projects.find((candidate) => candidate.root === projectRoot)
      if (!project) return
      get().setGroupExpanded('projects', true)
      get().setProjectExpanded(project.id, true)
    },

    setLocalExpanded(projectRoot, expanded) {
      const { collapsedLocal } = get()
      if (collapsedLocal.has(projectRoot) === !expanded) return
      const collapsed = new Set(collapsedLocal)
      if (expanded) collapsed.delete(projectRoot)
      else collapsed.add(projectRoot)
      set({ collapsedLocal: collapsed })
      api.setLocalExpanded(projectRoot, expanded)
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
      const remote = parseRemotePath(projectRoot)
      if (remote !== null) {
        const computer = useRemoteStore
          .getState()
          .remote?.computers.find((candidate) => candidate.id === remote.computerId)
        if (!computer?.projects.some((project) => project.root === remote.path)) return
        // Until that computer has said which agents it has, nothing happens.
        if (computer.agents === null) return
        if (computer.agents.length === 0) {
          toast.error('Could not create a worktree.', {
            description: `Set up an agent on ${computer.name} first.`,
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
        toast.error('Could not create a worktree.', {
          description: 'Set up an agent in the Agents page first.',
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
      if (get().worktreeRemoval !== null || removingWorktrees.has(path)) return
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
      if (!confirmed) return
      // Its open sessions leave the window at once, as closing them does: the
      // main process ends their processes before it removes the worktree.
      const open = openSessionsOf(get(), removal.projectRoot, removal.path)
      if (open.length > 0) removeSessions(open.map((session) => session.id))
      await removeWorktree(removal.projectRoot, removal.path)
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

// Files open as tabs among the sessions of their folder.
setFileOpener((folder, path, options) => useAppStore.getState().openFile(folder, path, options))
// And keep their places there as they are renamed.
setFileTabsRenamer((strip, renames) => useAppStore.getState().renameFileTabs(strip, renames))
