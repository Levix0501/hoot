import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { DatabaseSync } from 'node:sqlite'
import {
  app,
  autoUpdater as nativeUpdater,
  BrowserWindow,
  Menu,
  nativeTheme,
  net,
  powerMonitor,
  powerSaveBlocker,
  protocol,
  screen,
  shell as desktop,
} from 'electron'
import { autoUpdater } from 'electron-updater'
import { hootModelOf, lowestEffortOf } from '../shared/agent-models'
import { agentsMayBrowse } from '../shared/browser'
import type { ChatViewChange, ChatViewEvent } from '../shared/chat-view'
import { toolPictureOf } from '../shared/chat-view-pictures'
import { usableChatAgents } from '../shared/chats'
import { IpcChannel, type SessionCommand, type ShownPanels, type ToolsState } from '../shared/ipc'
import { defaultAgentLaunchSettings } from '../shared/launch-settings'
import { MODEL_EVENT, MODEL_SWITCH_EVENT, stopsAtRest } from '../shared/hoot-cli'
import { ALL_MESSAGES } from '../shared/i18n/all-messages'
import type { LanguageState } from '../shared/i18n/languages'
import { messages, onLanguageChanged, showMessages } from '../shared/i18n/messages'
import { ISSUE_MEDIA_SCHEME } from '../shared/issue-media'
import { ProgramStatusRecords } from '../shared/program-status'
import {
  agentName,
  bareModel,
  canRun,
  catalogModelOf,
  DEEPSEEK_DEFAULT_MODEL,
  deepSeekModelOf,
  deepSeekRoute,
  issueAgent,
  openCodeSessionEffort,
  OWN_PROVIDER_IDS,
  providerFirstModel,
  providerFormat,
  reportedProvider,
} from '../shared/providers'
import { scheduledTaskStatus } from '../shared/scheduled-tasks'
import { startBlockers } from '../shared/start-blockers'
import { toolStatus } from '../shared/tool-status'
import {
  CODING_TOOL_IDS,
  getCodingTool,
  getTool,
  writesIssues,
  type CodingToolId,
} from '../shared/tools'
import {
  WINDOWS_LAYOUT_SWITCH,
  windowControlsArgument,
  windowControlsFor,
} from '../shared/window-controls'
import { systemFolders } from './agents/agent-command'
import { AgentService } from './agents/agent-service'
import { claudeManagedSettingsPath, readClaudeLaunchOptions } from './agents/claude-options'
import { readCodexConfig, readCodexLaunchOptions, readCodexTrust } from './agents/codex-options'
import { readAntigravityLaunchOptions } from './agents/antigravity'
import { readDeepSeekLaunchOptions } from './agents/deepseek'
import { readGrokLaunchOptions } from './agents/grok'
import { readPiLaunchOptions } from './agents/pi'
import { fetchAgentRelease } from './agents/latest-version'
import { fetchReleases } from './agents/releases'
import { readAgentVersion } from './agents/version'
import { readAppInfo } from './app-info'
import { buildAppMenu, buildDatabaseErrorMenu } from './app-menu'
import { browserTabsSession, setUpBrowserTabs } from './browser/browser-tabs'
import { FILE_PAGE_PRIVILEGES, FilePages } from './browser/file-pages'
import { BrowserExtensions } from './browser/extensions/browser-extensions'
import { chromeFolder } from './browser/extensions/chrome-library'
import type { AgentsToAsk } from './browser/extensions/extension-agents'
import { ChatManager } from './chats/chat-manager'
import { claudeTranscriptFile, localChatConversations } from './chats/conversations'
import { FileOpener, FileOpenRequests } from './files/file-opener'
import { markdownArguments } from './files/file-places'
import { FileWatcher } from './files/file-watcher'
import { FolderAccess } from './files/folder-access'
import { OutsideFiles } from './files/outside-files'
import { databaseFile, openDatabase } from './database/database'
import { captureBaseEnv, setEnvVariable, type Env } from './env/env'
import { fallbackUtf8Locale, type TerminalEnvOptions } from './env/session-env'
import { findGit } from './git/find-git'
import { gitEnvironment } from './git/git'
import { ChatBridge, chatBridgeFilePath } from './hoot-cli/chat-bridge'
import { HootServer } from './hoot-cli/hoot-server'
import { hootCliSetup } from './hoot-cli/setup'
import { registerDatabaseErrorIpc, registerIpc } from './ipc'
import {
  givenIssueMedia,
  issueMediaFolder,
  IssueMediaStore,
  writtenIssueMedia,
} from './issues/issue-media'
import { ISSUE_MEDIA_PRIVILEGES, issueMediaResponse, readable } from './issues/issue-media-protocol'
import { IssueStore } from './issues/issue-store'
import { WorkQueue } from './issues/work-queue'
import { NewProjects } from './projects/new-projects'
import { ProjectFolders } from './projects/project-folders'
import { ProjectStore } from './projects/project-store'
import { RemoteService } from './remote/remote-service'
import {
  claudeConfigDirectory,
  claudeModel,
  claudeSessionModel,
  claudeSettingsFile,
  claudeUserPicksThoughts,
  claudeUserVariables,
} from './providers/claude-config'
import { readCodexCatalogSupport, type CodexCatalogSupport } from './providers/codex-catalog'
import {
  createOpenCodeSession,
  hootOpenCodeConfig,
  openCodeModelRef,
  readOpenCodeLaunchOptions,
  removeHootProviders,
  type OpenCodeServer,
} from './providers/opencode-config'
import { OpenCodeServers } from './providers/opencode-server'
import { AntigravityIssueWriter } from './issue-chat/antigravity-writer'
import { ClaudeIssueWriter } from './issue-chat/claude-writer'
import { CodexIssueWriter } from './issue-chat/codex-writer'
import {
  IssueWriter,
  issueWriterConfig,
  issueWriterEnv,
  prepareIssueWriterHome,
} from './issue-chat/issue-writer'
import { ISSUE_NAMER_PROMPT, issueNamerInstructions } from './issue-chat/issue-namer-protocol'
import { ISSUE_WRITER_PROMPT, issueWriterInstructions } from './issue-chat/issue-writer-protocol'
import { PiIssueWriter } from './issue-chat/pi-writer'
import { ASKED_INSTRUCTIONS, type WriterInstructions } from './issue-chat/turns'
import { writerAgent } from './issue-chat/writer-agent'
import { IssueWriters } from './issue-chat/writers'
import { ModelsDev } from './providers/models-dev'
import { ProviderService } from './providers/provider-service'
import { ProviderStore } from './providers/provider-store'
import { otherProtocolHostRuns, ptyHostSocketPath, ptyHostStatePath } from './pty/address'
import {
  ACP_PROGRAM,
  daemonRuntimeKey,
  prepareDaemonRuntime,
  pruneStaleDaemonRuntimes,
  unpackedDistPath,
  type DaemonRuntime,
} from './pty/daemon-runtime'
import { PtyHostClient } from './pty/pty-host-client'
import { QuitGuard } from './quit-guard'
import { ScheduledTaskStore } from './scheduled/scheduled-task-store'
import { KeepAwake } from './scheduled/keep-awake'
import { Scheduler } from './scheduled/scheduler'
import {
  agentCommandOf,
  noSelfUpdateEnv,
  resolveLaunch,
  type AgentLaunch,
  type ChatLaunch,
} from './session/launch'
import { agentSkillsFolder, antigravityHooksFolder } from './session/antigravity-hooks'
import { ChatViews, type ResolvedPluginModel } from './session/chat-views'
import { ChatViewHub } from './session/chat-view-hub'
import { CodexChats } from './session/codex-chats'
import { connectToCodex } from './session/codex-client'
import {
  ClaudeCodePlugin,
  claudeCodeChatPluginFolder,
  claudeCodePluginCopies,
  claudeCodePluginFolder,
  infoBarFilePath,
  readInfoBarReport,
  runForOutput,
} from './session/claude-code-plugin'
import { OpenCodeChats } from './session/opencode-chats'
import { connectToOpenCode } from './session/opencode-client'
import {
  openCodePluginFolder,
  openCodeShownFilePath,
  readOpenCodeShown,
} from './session/opencode-plugin'
import { deepSeekModelsPatch, deepSeekPluginFolder } from './session/deepseek-session'
import { piExtensionFile, piSessionProvider } from './session/pi-extension'
import { allChats, pictureResponse } from './session/session-chats'
import { SessionError, SessionManager } from './session/session-manager'
import { builtInSkills, SessionSkills } from './session/session-skills'
import { SessionStartRequests } from './session/session-starts'
import { ThoughtTranslator } from './session/thought-translator'
import { BrowserPages } from './browser/browser-pages'
import { AgentFollowStore } from './settings/agent-follow-store'
import { AppearanceStore } from './settings/appearance-store'
import { BackgroundNoticeStore } from './settings/background-notice-store'
import { AutoStartStore } from './settings/auto-start-store'
import { AutomaticUpdatesStore } from './settings/automatic-updates-store'
import { BuiltinsStore } from './settings/builtins-store'
import { FilePanelStore } from './settings/file-panel-store'
import { FontStore } from './settings/font-store'
import { LanguageStore } from './settings/language-store'
import { LaunchSettingsStore } from './settings/launch-settings-store'
import { SidebarStateStore } from './settings/sidebar-state-store'
import { SiteIcons } from './site-icons'
import { SkillsService } from './skills/skills-service'
import { commandProgram } from './tools/command-program'
import { defaultShell } from './tools/default-shell'
import { ToolService } from './tools/tool-service'
import { UpdateService } from './updates/update-service'
import { releaseUpdater } from './updates/updater'
import { systemMemory } from './usage/system-memory'
import { windowBackground } from './window-colors'
import { windowSize } from './window-size'
import { deleteFolderApart } from './worktrees/deleter-process'
import { WorktreeLayout } from './worktrees/layout'
import { MERGE_PROMPT } from './worktrees/merge'
import { followProgramStatus, WorktreeMerges } from './worktrees/worktree-merges'
import { WorktreeService } from './worktrees/worktree-service'
import { WorktreeStore } from './worktrees/worktree-store'

// Captured before anything else can change it: sessions inherit this environment.
const baseEnv = captureBaseEnv()

const SHUTDOWN_TIMEOUT_MS = 4_000

const devServerUrl = process.env.VITE_DEV_SERVER_URL
app.setName('Hoot')
const userDataOverride = app.commandLine.getSwitchValue('user-data-dir')
if (userDataOverride) app.setPath('userData', path.resolve(userDataOverride))
// Runs from the repository keep their own data, apart from an installed Hoot,
// so that both can run at the same time.
else if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'Hoot-dev'))
// Before the app is ready, as Electron asks: the pictures and videos of
// issues, and the files browser tabs show.
protocol.registerSchemesAsPrivileged([ISSUE_MEDIA_PRIVILEGES, FILE_PAGE_PRIVILEGES])
const daemonSocket = ptyHostSocketPath(app.getPath('userData'))
const daemonState = ptyHostStatePath(app.getPath('userData'))
const daemonRuntimeOptions = {
  userData: app.getPath('userData'),
  packaged: app.isPackaged,
  appVersion: app.getVersion(),
  executable: process.execPath,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
  mainDirectory: import.meta.dirname,
}
// On packaged Windows builds, the detached pty host and what the sessions run
// of Hoot's are staged outside the install folder, so that an update can
// replace it while they run (see `prepareDaemonRuntime`). The key names the
// staged copy; `null` where nothing is staged.
const runtimeKey = daemonRuntimeKey(daemonRuntimeOptions)
let preparedRuntime: Promise<DaemonRuntime> | null = null
/** Stages the runtime, once; it is the install folder's when staging fails. */
function daemonRuntime(): Promise<DaemonRuntime> {
  return (preparedRuntime ??= prepareDaemonRuntime(daemonRuntimeOptions))
}
// What every session needs to run hoot, Hoot's command line program.
const baseHootCli = hootCliSetup({
  userData: app.getPath('userData'),
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
  executable: process.execPath,
  mainDirectory: import.meta.dirname,
  daemonSocket,
})
// The plugin Hoot gives OpenCode, which OpenCode loads from its folder.
const baseOpenCodePlugin = openCodePluginFolder({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
})
// The folder of the hooks Hoot gives Antigravity CLI, which it adds to the workspace.
const baseAntigravityHooks = antigravityHooksFolder({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
})
// The extension Hoot gives Pi, which Pi loads from its file.
const basePiExtension = piExtensionFile({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
})
// What Hoot gives DeepSeek Harness, which loads it from its folder, and the
// program of Hoot's that runs it in a session.
const baseDeepSeekPlugin = deepSeekPluginFolder({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
})
const baseAcpProgram = unpackedDistPath(import.meta.dirname, ACP_PROGRAM, app.isPackaged)

/** What of Hoot's a session runs, and the key of the staged runtime it is in, if any. */
interface SessionResources {
  key: string | null
  hootCli: typeof baseHootCli
  openCodePlugin: string
  piExtension: string
  deepSeekPlugin: string
  /** Hoot's program for agents without a terminal of their own (see src/acp). */
  acpProgram: string
  antigravityHooks: string
  /** The folder of each skill the session gets (see `SessionSkills`). */
  skills: string[]
}

/**
 * What of Hoot's the next session runs: the staged copies where there are
 * (see `daemonRuntime`), which an update leaves in place while the session
 * runs on; else those in the install folder or the repository. The skills
 * are as the user has them now, in the folder of Antigravity CLI's hooks.
 */
async function sessionResources(): Promise<SessionResources> {
  const runtime = await daemonRuntime()
  const staged = runtime.stagedResources
  const { hooksFolder, skills } = await sessionSkills.given(
    staged?.antigravityHooks ?? baseAntigravityHooks,
  )
  if (!staged) {
    return {
      key: null,
      hootCli: baseHootCli,
      openCodePlugin: baseOpenCodePlugin,
      piExtension: basePiExtension,
      deepSeekPlugin: baseDeepSeekPlugin,
      acpProgram: baseAcpProgram,
      antigravityHooks: hooksFolder,
      skills,
    }
  }
  return {
    key: runtime.runtimeKey,
    hootCli: {
      ...baseHootCli,
      binDirectory: staged.binDirectory,
      node: staged.node,
      script: staged.cliScript,
    },
    openCodePlugin: staged.openCodePlugin,
    piExtension: staged.piExtension,
    deepSeekPlugin: staged.deepSeekPlugin,
    acpProgram: staged.acpProgram,
    antigravityHooks: hooksFolder,
    skills,
  }
}
const testHooks = app.commandLine.hasSwitch('test-hooks')
// For unattended runs: keep the window off screen until the user asks for it,
// so that Hoot never covers or takes focus from other apps.
const openInBackground = app.commandLine.hasSwitch('background')
// The window's own buttons: macOS's traffic lights, or those the page draws on
// Windows. With --windows-layout, macOS also leaves the room of the latter
// empty.
const windowControls = windowControlsFor(
  process.platform,
  app.commandLine.hasSwitch(WINDOWS_LAYOUT_SWITCH),
)

const shell = defaultShell(baseEnv)
const launchSettings = new LaunchSettingsStore(app.getPath('userData'))
const agentFollows = new AgentFollowStore(app.getPath('userData'))
const sidebar = new SidebarStateStore(app.getPath('userData'))
const filePanel = new FilePanelStore(app.getPath('userData'))
const autoStart = new AutoStartStore(app.getPath('userData'))
const automaticUpdates = new AutomaticUpdatesStore(app.getPath('userData'))
/** The prompts and skills Hoot comes with, as the user has them. */
const builtins = new BuiltinsStore(app.getPath('userData'), {
  prompts: {
    'issue-namer': ISSUE_NAMER_PROMPT,
    'issue-writer': ISSUE_WRITER_PROMPT,
    merge: MERGE_PROMPT,
  },
  skills: builtInSkills(agentSkillsFolder(baseAntigravityHooks)),
})
/** The files the user opened among the tabs of a folder they are not in, by their paths. */
const outsideFiles = new OutsideFiles()
/** The icons of the sites that agents link to. */
const siteIcons = new SiteIcons({
  folder: path.join(app.getPath('userData'), 'site-icons'),
  fetch: (url, init) => net.fetch(url, init),
})
/** The open files and expanded folders of the file panel, which it follows. */
const fileWatcher = new FileWatcher({
  locate: (folder, entry) => outsideFiles.locate(folder, entry),
})

/** The files the window is to open in tabs, once the database is open. */
let fileOpenRequests: FileOpenRequests | null = null
/** The files Hoot was asked to open before it could open them, as when Finder starts it to. */
const filesToOpen: string[] = []
/** Opens a Markdown file Hoot is asked to open, once it can (see `startWithDatabase`). */
let openMarkdownFile: ((file: string) => void) | null = null

/** Opens a Markdown file Hoot is asked to open by its full path, now or once it can. */
function requestOpen(file: string): void {
  if (openMarkdownFile !== null) openMarkdownFile(file)
  else filesToOpen.push(file)
}

// macOS hands Hoot the files it is asked to open (from Finder, the Dock, or
// `open`), also as it starts Hoot to open one, which is why this listens
// before the app is ready.
app.on('open-file', (event, file) => {
  event.preventDefault()
  requestOpen(file)
})
// Windows passes them as arguments, as other systems may, and so do those
// who start Hoot with a file.
for (const file of markdownArguments(process.argv.slice(1), process.cwd())) requestOpen(file)
const appearance = new AppearanceStore(app.getPath('userData'))
// The appearance picked in the settings, macOS's until one is picked. Applied
// before the window opens, so that its background and its first paint have
// it already, as have the menus and dialogs macOS draws for Hoot.
nativeTheme.themeSource = appearance.appearance
appearance.on('changed', (picked) => {
  nativeTheme.themeSource = picked
})
const language = new LanguageStore(app.getPath('userData'), () => app.getPreferredSystemLanguages())
const fonts = new FontStore(app.getPath('userData'))
// What this process says, such as the menus and what went wrong, is in the
// language picked from here on.
const speak = (state: LanguageState) => showMessages(state.language, ALL_MESSAGES[state.language])
speak(language.state)
language.on('changed', speak)
const tools = new ToolService({
  shell: shell.file,
  baseEnv,
  cwd: os.homedir(),
  home: os.homedir(),
})
const ptyHost = new PtyHostClient({
  socketPath: daemonSocket,
  statePath: daemonState,
  appVersion: app.getVersion(),
  runtimeKey,
  resolveRuntime: daemonRuntime,
  cwd: app.getPath('userData'),
})

let terminalOptions: TerminalEnvOptions | null = null
/**
 * Where the settings of each Claude Code session and the catalog of each
 * Codex session go, a file each, which go with their sessions; those a Hoot
 * that did not quit left behind go as Hoot starts.
 */
const sessionSettingsFolder = path.join(app.getPath('userData'), 'session-settings')
/**
 * Where the plugin of a Claude Code session finds Hoot's chat bridge, over
 * loopback http, on Windows, where Claude Code's mods reach no named pipe;
 * `null` elsewhere, where the plugin uses hoot's socket.
 */
const chatBridgeFile =
  process.platform === 'win32' ? chatBridgeFilePath(app.getPath('userData')) : null
/** The copies of Hoot's skills, once the user changed them, are there too. */
const sessionSkillsFolder = path.join(sessionSettingsFolder, 'skills')
const sessionSkills = new SessionSkills({
  folder: sessionSkillsFolder,
  skills: () => builtins.all().skills,
})
/** The user's name, as macOS names the folder of their own managed preferences. */
function username(): string {
  try {
    return os.userInfo().username
  } catch {
    return ''
  }
}
/**
 * The plugin Hoot gives Claude Code, which reports what the info bar under
 * each of its sessions shows; they load a copy of it, in the folder of the
 * sessions' files.
 */
const claudeCodePlugin = new ClaudeCodePlugin({
  source: claudeCodePluginFolder({
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
  }),
  chatSource: claudeCodeChatPluginFolder({
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
  }),
  folder: sessionSettingsFolder,
  managedSettings: (env) => ({
    platform: process.platform,
    managedSettingsFile: claudeManagedSettingsPath(),
    configDirectory: claudeConfigDirectory(os.homedir(), env),
    managedPreferences: '/Library/Managed Preferences',
    username: username(),
    systemRoot: process.env.SystemRoot ?? 'C:\\Windows',
    run: runForOutput,
  }),
})
/**
 * The models of the providers Hoot knows, as models.dev lists them, read
 * through Electron's network stack, which takes the system's proxy settings.
 */
const modelsDev = new ModelsDev({
  file: path.join(app.getPath('userData'), 'models-dev.json'),
  fetch: (url, init) => net.fetch(url, init),
})
/**
 * The servers of OpenCode's Hoot runs for its OpenCode sessions on providers,
 * which take the user's providers from Hoot's file, beside the user's own
 * configuration, which Hoot leaves alone, and the skills Hoot gives agents,
 * beside the user's own (see `agentSkillsFolder`). Those are the copies the
 * sessions run (see `sessionResources`): a server watches their folder for
 * as long as it runs, after Hoot quits too, which on Windows would keep an
 * update from replacing that folder in the install folder. All sessions of a
 * server share them, so that a change the user makes reaches those that run.
 */
const openCodeServers = new OpenCodeServers({
  configFile: path.join(app.getPath('userData'), 'opencode', 'opencode.json'),
  config: async () => {
    const { antigravityHooks, skills } = await sessionResources()
    return {
      ...hootOpenCodeConfig(providerService?.getState().providers ?? [], modelsDev.catalogs()),
      // The folder that holds them all, which is not there without any.
      skills: skills.length === 0 ? [] : [agentSkillsFolder(antigravityHooks)],
    }
  },
  stateFile: path.join(app.getPath('userData'), 'opencode-servers.json'),
  cwd: os.homedir(),
  launcher: async () => (await daemonRuntime()).stagedResources?.node ?? process.execPath,
})
/**
 * Where the agents that write and name issues keep what is their own: the
 * home of their server of OpenCode's, the folders they work in, the files
 * the runs of other harnesses start with, Pi's conversations, and Codex's on
 * providers of the user's.
 */
const issueChatFolder = path.join(app.getPath('userData'), 'issue-chat')
const issueChatHome = path.join(issueChatFolder, 'home')
/** What the agent of a job is told, whichever harness runs it, as the user has it now. */
const writerInstructions: WriterInstructions = (job) => {
  switch (job) {
    case 'write':
      return issueWriterInstructions(builtins.prompt('issue-writer'))
    case 'name':
      return issueNamerInstructions(builtins.prompt('issue-namer'))
    case 'ask':
      return ASKED_INSTRUCTIONS
  }
}
/**
 * The server of OpenCode's that issues are written and named on with an
 * OpenCode agent, with a home of its own (see `issueWriterEnv`), its agents'
 * configuration and the user's providers, as Hoot's own servers take them.
 */
const issueChatServers = new OpenCodeServers({
  configFile: path.join(issueChatFolder, 'opencode.json'),
  config: () => ({
    ...issueWriterConfig(writerInstructions),
    ...hootOpenCodeConfig(providerService?.getState().providers ?? [], modelsDev.catalogs()),
  }),
  stateFile: path.join(issueChatFolder, 'servers.json'),
  cwd: issueChatHome,
  launcher: async () => (await daemonRuntime()).stagedResources?.node ?? process.execPath,
})
/**
 * What writes and names issues with an OpenCode agent, on the OpenCode its
 * sessions run (see `agentCommandOf`), found again whenever its server is
 * started.
 */
const issueWriter = new IssueWriter({
  server: async () => {
    // Not while OpenCode's files are being replaced, as an update does.
    await agents.ready('opencode')
    const login = await tools.getLoginEnvironment()
    const readVersion = launchVersions()
    const command = await agentCommandOf(
      getCodingTool('opencode'),
      login.env,
      os.homedir(),
      (found) => readVersion('opencode', found, login.env),
    )
    await prepareIssueWriterHome(issueChatHome)
    return issueChatServers.ensure(command, issueWriterEnv(login.env, issueChatHome))
  },
  folder: path.join(issueChatFolder, 'work'),
})
/**
 * How a run that writes or names an issue with an agent of another harness
 * runs that harness: the copy its sessions run (see `agentCommandOf`), found
 * again for each turn, once no update replaces its files, as the program
 * that runs it (see `commandProgram`), with the login shell's environment,
 * its own updater off where Hoot keeps it up to date, as in its sessions
 * (see `noSelfUpdateEnv`); with the command itself, as Codex's catalog
 * support is read for it (see `codexCatalogSupport`).
 */
async function issueWriterCommand(
  id: CodingToolId,
): Promise<{ file: string; args: string[]; env: Env; command: string }> {
  // Not while its files are being replaced, as an update does.
  await agents.ready(id)
  const login = await tools.getLoginEnvironment()
  const readVersion = launchVersions()
  const found = await agentCommandOf(getCodingTool(id), login.env, os.homedir(), (command) =>
    readVersion(id, command, login.env),
  )
  const program = await commandProgram(found, login.env)
  const env = { ...login.env }
  if (!agents.updatesItself(id)) {
    for (const [name, value] of Object.entries(noSelfUpdateEnv(id)))
      setEnvVariable(env, name, value)
  }
  return { file: program.file, args: program.args, env, command: found }
}
/**
 * What writes and names issues with an agent of another harness, each run
 * as its sessions run it (see `issueWriterCommand`): Claude Code's, Codex's
 * and Pi's in the same folder as OpenCode's, Antigravity CLI's in one of its
 * own, which holds the files of its agents.
 */
const claudeIssueWriter = new ClaudeIssueWriter({
  command: () => issueWriterCommand('claude'),
  instructions: writerInstructions,
  folder: path.join(issueChatFolder, 'work'),
  settingsFolder: path.join(issueChatFolder, 'claude-settings'),
  catalogs: () => modelsDev.catalogs(),
})
const codexIssueWriter = new CodexIssueWriter({
  command: () => issueWriterCommand('codex'),
  instructions: writerInstructions,
  catalogSupport: codexCatalogSupport,
  userConfig: (env) => readCodexConfig(env, os.homedir()),
  folder: path.join(issueChatFolder, 'work'),
  settingsFolder: path.join(issueChatFolder, 'codex-settings'),
  homeFolder: path.join(issueChatFolder, 'codex-home'),
  catalogs: () => modelsDev.catalogs(),
})
const piIssueWriter = new PiIssueWriter({
  command: () => issueWriterCommand('pi'),
  instructions: writerInstructions,
  extension: async () => (await sessionResources()).piExtension,
  folder: path.join(issueChatFolder, 'work'),
  settingsFolder: path.join(issueChatFolder, 'pi-settings'),
  sessionsFolder: path.join(issueChatFolder, 'pi-sessions'),
  catalogs: () => modelsDev.catalogs(),
})
const antigravityIssueWriter = new AntigravityIssueWriter({
  command: () => issueWriterCommand('antigravity'),
  instructions: writerInstructions,
  folder: path.join(issueChatFolder, 'antigravity'),
  home: os.homedir(),
  tempFolder: path.join(issueChatFolder, 'antigravity-temp'),
})
/** What writes and names issues with an agent of each harness, of which the user picks one. */
const issueWriters = new IssueWriters({
  opencode: issueWriter,
  claude: claudeIssueWriter,
  codex: codexIssueWriter,
  pi: piIssueWriter,
  antigravity: antigravityIssueWriter,
})

/** Stops the agents of issues on OpenCode and their server, as Hoot quits or OpenCode is replaced. */
async function stopIssueChat(): Promise<void> {
  issueWriter.close()
  await issueChatServers.stopAll()
}

/** Writes Hoot's configuration of OpenCode again, for the servers that run (see `OpenCodeServers`). */
function writeOpenCodeConfig(): void {
  for (const servers of [openCodeServers, issueChatServers]) {
    servers
      .configChanged()
      .catch((error: unknown) =>
        console.error("Could not write Hoot's OpenCode configuration:", error),
      )
  }
}
const sessions: SessionManager = new SessionManager({
  host: ptyHost,
  resolveLaunch: async (toolId, cwd, issue, givenChat, agent, sessionId, projectRoot) => {
    // Not while the agent's files are being replaced, as an update does.
    if (toolId !== 'shell') await agents.ready(toolId)
    const agentVersion = launchVersions()
    const resources = await sessionResources()
    const { chat, server } =
      toolId === 'opencode'
        ? await openCodeLaunch(cwd, givenChat, agent, sessionId, agentVersion)
        : { chat: givenChat, server: null }
    return resolveLaunch(
      {
        projectRoot,
        shell,
        baseEnv,
        home: os.homedir(),
        updatesItself: (tool) => agents.updatesItself(tool),
        terminal: () =>
          (terminalOptions ??= {
            appVersion: app.getVersion(),
            fallbackLang: fallbackUtf8Locale(),
          }),
        getLoginEnvironment: () => tools.getLoginEnvironment(),
        agentVersion,
        launchSettings: () => ({
          yoloMode: launchSettings.all().yoloMode,
          agent: agent?.settings ?? defaultAgentLaunchSettings(),
        }),
        provider: agent?.provider ?? null,
        modelMap: agent?.modelMap ?? {},
        leavesRoles: agent?.leavesRoles ?? false,
        claudeUserVariables: async (folder) =>
          claudeUserVariables(os.homedir(), (await tools.getLoginEnvironment()).env, folder),
        claudeUserPicksThoughts: async (folder) =>
          claudeUserPicksThoughts(os.homedir(), (await tools.getLoginEnvironment()).env, folder),
        catalogs: () => modelsDev.catalogs(),
        codexCatalogSupport,
        codexNamesCatalog: async (env) => (await readCodexConfig(env, os.homedir())).hasCatalog,
        codexTrust: (env, folders) => readCodexTrust(env, os.homedir(), folders),
        settingsFolder: sessionSettingsFolder,
        hoot: { ...resources.hootCli, sessionId },
        chatBridgeFile,
        claudeCodePlugin: (env) => claudeCodePlugin.folderFor(env, resources.skills),
        claudeCodeChatPlugin: (env) => claudeCodePlugin.chatFolderFor(env),
        openCodePlugin: resources.openCodePlugin,
        piExtension: resources.piExtension,
        deepSeekPlugin: resources.deepSeekPlugin,
        acpProgram: resources.acpProgram,
        antigravityHooks: resources.antigravityHooks,
        skills: resources.skills,
        openCodeServer: server,
      },
      toolId,
      cwd,
      issue,
      chat,
    ).then((launch) => ({ ...launch, resourcesKey: resources.key }))
  },
})
/** The computer's memory, as it is now. */
const readSystemMemory = () => systemMemory(process.getSystemMemoryInfo(), process.platform)

/** How long Hoot waits for an agent to say its version before its session starts. */
const LAUNCH_VERSION_TIMEOUT_MS = 10_000

/** What reads the version an agent's command reports, as a session starts. */
type AgentVersionReader = (tool: CodingToolId, command: string, env: Env) => Promise<string | null>

/**
 * What reads the versions of the agents' commands for one session as it
 * starts (see `readAgentVersion`), once for each command: read again for
 * each session, as an agent may change while Hoot runs, as by its own
 * updater, also where its command is a file that stays the same, as a
 * version manager's.
 */
function launchVersions(): AgentVersionReader {
  const read = new Map<string, Promise<string | null>>()
  return (tool, command, env) => {
    let version = read.get(command)
    if (version === undefined) {
      version = readAgentVersion(
        tool,
        command,
        env,
        os.homedir(),
        process.platform,
        LAUNCH_VERSION_TIMEOUT_MS,
      ).then((reading) => reading.version)
      read.set(command, version)
    }
    return version
  }
}

/**
 * What Hoot read of each Codex its sessions ran for their catalogs, by the
 * command and the file it leads to, which an update replaces.
 */
const codexCatalogSupports = new Map<string, Promise<CodexCatalogSupport | null>>()

/**
 * What Hoot read of the Codex at `command` for the catalogs of its sessions
 * (see `readCodexCatalogSupport`), once for each Codex: one it could not
 * read is read again for the next session.
 */
async function codexCatalogSupport(command: string, env: Env): Promise<CodexCatalogSupport | null> {
  const file = await fs.promises.stat(command).catch(() => null)
  const key = `${command}\n${file?.mtimeMs ?? ''}\n${file?.size ?? ''}`
  let support = codexCatalogSupports.get(key)
  if (support === undefined) {
    support = readCodexCatalogSupport(command, env).then((read) => {
      if (read === null) codexCatalogSupports.delete(key)
      return read
    })
    codexCatalogSupports.set(key, support)
  }
  return support
}

/**
 * Takes out of OpenCode's own configuration the providers an earlier Hoot
 * wrote into it (see `removeHootProviders`), once a run of Hoot's, before its
 * first server of OpenCode starts, which takes that configuration too.
 */
let openCodeConfigCleaned: Promise<void> | null = null
function cleanOpenCodeConfig(env: Env): Promise<void> {
  openCodeConfigCleaned ??= removeHootProviders(env, os.homedir()).then(
    () => {},
    (error: unknown) => console.error("Could not tidy OpenCode's configuration:", error),
  )
  return openCodeConfigCleaned
}

/**
 * What an OpenCode session opens, and where: on a provider, Hoot's server of
 * OpenCode (see `OpenCodeServers`), with the conversation its chat goes on
 * with, or a new one, which Hoot makes first on that server on the provider
 * and model, with the effort level as the variant (see
 * `openCodeSessionEffort`), and records as its chat's; OpenCode then opens it
 * with `-s`, as one it continues. A chat made before providers opens its
 * conversation with OpenCode's background service, as before. Where Hoot
 * cannot start its server or make the conversation, an agent on OpenCode's
 * free models opens a new conversation of OpenCode's with that service, as
 * before Hoot had providers; one on a provider of the user's does not start,
 * nor any where OpenCode is not installed or is older than Hoot works with
 * (see `agentCommandOf`), which starts no server.
 */
async function openCodeLaunch(
  cwd: string,
  chat: ChatLaunch | null,
  agent: AgentLaunch | null,
  sessionId: string,
  agentVersion: AgentVersionReader,
): Promise<{ chat: ChatLaunch | null; server: OpenCodeServer | null }> {
  const provider = agent?.provider ?? null
  if (provider === null || agent === null) return { chat, server: null }
  const login = await tools.getLoginEnvironment()
  const command = await agentCommandOf(
    getCodingTool('opencode'),
    login.env,
    os.homedir(),
    (found) => agentVersion('opencode', found, login.env),
  )
  let server: OpenCodeServer
  try {
    await cleanOpenCodeConfig(login.env)
    // Its own updater is off where OpenCode does not update itself (see `updatesItself`).
    server = await openCodeServers.ensure(
      command,
      agents.updatesItself('opencode')
        ? login.env
        : { ...login.env, OPENCODE_DISABLE_AUTOUPDATE: '1' },
    )
  } catch (error) {
    if (provider.own !== null) {
      console.error("Could not start Hoot's server of OpenCode; it uses its own:", error)
      return { chat, server: null }
    }
    throw new SessionError(
      messages().sessions.couldNotStartBecause(
        'OpenCode',
        error instanceof Error ? error.message : String(error),
      ),
    )
  }
  if (chat?.resume === true) return { chat, server }
  const catalogs = modelsDev.catalogs()
  const model = openCodeModelRef(provider, agent.settings.model, catalogs)
  const format = providerFormat(provider, 'opencode')
  const variant =
    provider.own !== null || format === null
      ? agent.settings.effort
      : openCodeSessionEffort(
          agent.settings.effort,
          catalogModelOf(catalogs, 'opencode', provider, model.slice(model.indexOf('/') + 1)),
          format,
        )
  let conversationId: string
  try {
    conversationId = await createOpenCodeSession(command, login.env, server, cwd, model, variant)
  } catch (error) {
    if (provider.own !== null) {
      console.error("Could not make OpenCode's conversation; it makes its own:", error)
      return { chat, server }
    }
    throw new SessionError(
      messages().sessions.couldNotStartOpenCodeChat(
        error instanceof Error ? error.message : String(error),
      ),
    )
  }
  const chatId = sessions.savedSessionIdOf(sessionId)
  if (chatId !== null) chatManager?.giveConversation(chatId, conversationId)
  return { chat: { ...chat, conversationId, resume: true }, server }
}

const agents = new AgentService({
  detectTools: () => tools.detectWithEnvironment(),
  getLoginEnvironment: () => tools.getLoginEnvironment(),
  home: os.homedir(),
  // Through Electron's network stack, which takes the system's proxy settings.
  latestRelease: (tool) => fetchAgentRelease(tool, (url, init) => net.fetch(url, init)),
  releases: (tool, npmPackage, command) =>
    fetchReleases(tool, npmPackage, command, (url, init) => net.fetch(url, init)),
  follows: agentFollows,
  systemFolders: systemFolders(),
  runningSessions: (id) => sessions.runningIdsOf(id),
  // Hoot's servers of OpenCode run its program too, as does the chat's.
  closeSessions: async (id) => {
    await sessions.closeAllOf(id)
    if (id === 'opencode') {
      await openCodeServers.stopAll()
      await stopIssueChat()
    } else {
      // The chat's runs of the other harnesses run their programs too.
      issueWriters.close(id)
    }
  },
  // Windows keeps a running program's files from being replaced.
  holdUpdates:
    process.platform === 'win32'
      ? (id) =>
          sessions.runningIdsOf(id).length > 0 ||
          (id === 'opencode' && (openCodeServers.runsAny() || issueChatServers.runsAny())) ||
          issueWriters.busy(id)
      : undefined,
  launchOptions: async (tool, detection) => {
    const { env } = detection.login
    if (tool === 'opencode') {
      // One older than Hoot works with is not asked: it starts no session.
      const command = detection.state.tools.find((entry) => entry.id === 'opencode')?.path
      return command && toolStatus(detection.state, getTool('opencode')) === 'available'
        ? readOpenCodeLaunchOptions(command, env, os.homedir())
        : null
    }
    if (tool === 'claude') {
      return readClaudeLaunchOptions({ home: os.homedir(), env })
    }
    const command = detection.state.tools.find((entry) => entry.id === tool)?.path
    if (!command) {
      return {
        models: [],
        defaultEfforts: [],
        defaultModel: null,
        defaultEffort: null,
        signedOut: false,
      }
    }
    if (tool === 'antigravity') {
      return readAntigravityLaunchOptions({ command, env, home: os.homedir() })
    }
    if (tool === 'pi') {
      return readPiLaunchOptions({ command, env, home: os.homedir() })
    }
    if (tool === 'deepseek') {
      const patch = deepSeekModelsPatch(baseDeepSeekPlugin)
      return readDeepSeekLaunchOptions({ command, env, home: os.homedir(), patch })
    }
    if (tool === 'grok') {
      return readGrokLaunchOptions({ command, env, home: os.homedir() })
    }
    return readCodexLaunchOptions({ command, env, home: os.homedir() })
  },
})

let mainWindow: BrowserWindow | null = null
const getWindow = () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null)

/** Answers hoot in the sessions, once the database is open. */
let hootServer: HootServer | null = null

/** Answers the chat view's plugin over loopback http on Windows, once the database is open. */
let chatBridge: ChatBridge | null = null

/** The chats, once the database is open. */
let chatManager: ChatManager | null = null

/** The providers and agents, once the database is open. */
let providerService: ProviderService | null = null

/** Hoot on the user's other computers, once the database is open. */
let remoteService: RemoteService | null = null

/**
 * Brings the window forward so the user can answer a question in it. In the
 * background the window is left as it is; the question waits inside it.
 */
function presentWindow(window: BrowserWindow): void {
  if (openInBackground) return
  window.show()
  window.focus()
}

/** Shows the main window, opening a new one if it was closed, when the user asks for Hoot. */
function showMainWindow(): void {
  const window = getWindow()
  if (!window) {
    mainWindow = createMainWindow({ reveal: true })
    return
  }
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

/** Whether the current quit was explicitly asked to end all background sessions. */
let endSessionsOnQuit = false

/** Ends every running session, stops OpenCode servers, and stops the background host. */
async function stopAllSessionsAndHost(): Promise<void> {
  await sessions.endAll()
  await openCodeServers.stopAll()
  await ptyHost.stop()
  await pruneDaemonRuntimes()
}

/**
 * Removes the staged runtimes that neither this Hoot, nor the daemon, nor a
 * session uses any more (see `pruneStaleDaemonRuntimes`). None while a
 * daemon of another protocol runs, whose sessions Hoot does not know.
 */
async function pruneDaemonRuntimes(): Promise<void> {
  const userData = app.getPath('userData')
  if (otherProtocolHostRuns(userData)) return
  await pruneStaleDaemonRuntimes(userData, [
    runtimeKey,
    ptyHost.activeRuntimeKey,
    ...sessions.resourcesKeys(),
  ])
}

/**
 * Removes orphaned per-session files in `folder`, leaving alone any file
 * still referenced by a session re-adopted from the background host.
 */
function cleanStaleSessionSettings(folder: string, keepPaths: ReadonlySet<string>): void {
  if (!fs.existsSync(folder)) return
  const kept = new Set<string>()
  for (const target of keepPaths) {
    const resolved = path.resolve(target)
    kept.add(process.platform === 'win32' ? resolved.toLowerCase() : resolved)
  }
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true })
  } catch {
    return
  }
  let remaining = 0
  for (const entry of entries) {
    const full = path.resolve(folder, entry.name)
    const key = process.platform === 'win32' ? full.toLowerCase() : full
    if (kept.has(key)) {
      remaining += 1
      continue
    }
    try {
      fs.rmSync(full, { recursive: true, force: true })
    } catch {
      remaining += 1
    }
  }
  if (remaining === 0) fs.rmSync(folder, { recursive: true, force: true })
}

const backgroundNotice = new BackgroundNoticeStore(app.getPath('userData'))
const quitGuard = new QuitGuard({
  getWindow,
  presentWindow,
  runningSessionCount: () => sessions.runningCount(),
  endSessions: async () => {
    endSessionsOnQuit = true
    await stopAllSessionsAndHost()
  },
  agentOperations: () => agents.pendingOperations(),
  stopAgentOperations: () => agents.stopAll(),
  resumeAgentOperations: () => agents.resume(),
  // Keeping a running session or agent operation must not leave Hoot without a window.
  onCancel: () => {
    if (!getWindow()) mainWindow = createMainWindow({ reveal: !openInBackground })
  },
  backgroundNoticeShown: () => backgroundNotice.shown,
  markBackgroundNoticeShown: () => backgroundNotice.markShown(),
})

// Only a Hoot installed from a release updates itself: electron-builder puts
// the file that says where the releases are only in the apps its installers
// hold, not in the one `pnpm app:package` builds.
const updates = new UpdateService({
  updater:
    app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))
      ? releaseUpdater(autoUpdater, process.platform === 'darwin' ? nativeUpdater : null)
      : null,
  automatic: automaticUpdates,
  restart: (install) => quitGuard.restartToUpdate(install),
})
// Should restarting into the update fail, Hoot keeps running, and installs
// and updates of agents, stopped for the restart, can run again.
updates.on('failed', () => quitGuard.updateFailed())

/**
 * Where git is, by the PATH of the login shell, then the one Hoot itself has
 * (see `findGit`); `null` when it is not installed.
 */
async function gitExecutable(): Promise<string | null> {
  return findGit({ envs: [(await tools.getLoginEnvironment()).env, baseEnv] })
}

/**
 * Has macOS offer to install Apple's developer tools, which have Git, or
 * opens the page Git for Windows is downloaded from.
 */
function installGit(): void {
  if (process.platform === 'darwin') {
    // It fails when they are being offered already.
    execFile('/usr/bin/xcode-select', ['--install'], () => {})
    return
  }
  void desktop.openExternal('https://git-scm.com/downloads/win').catch(() => undefined)
}

/** The folders the system gives the user for all of their files: none becomes a repository. */
function personalFolders(): string[] {
  const names = ['desktop', 'documents', 'downloads', 'music', 'pictures', 'videos'] as const
  const inHome = names.flatMap((name) => {
    try {
      return app.getPath(name)
    } catch {
      // The system has no such folder.
      return []
    }
  })
  return [os.homedir(), ...inHome]
}

/** The worktrees of the projects in the list; started with the database, which keeps their names. */
let worktrees: WorktreeService | null = null

/** The own folders of the projects in the list, followed once the database is open. */
let projectFolders: ProjectFolders | null = null

/** The folders of the projects the user creates, once the database is open. */
let newProjects: NewProjects | null = null

/** The skills the user has for the agents of this computer, once the database is open. */
let skillsService: SkillsService | null = null

/** What runs the scheduled tasks as they come due, once the database is open. */
let taskScheduler: Scheduler | null = null

/** How to run git for the projects: where it is, and the login shell environment it gets. */
async function projectGit(): Promise<{ git: string; env: ReturnType<typeof gitEnvironment> }> {
  const git = await gitExecutable()
  if (git === null) throw new Error(messages().git.notFound)
  return { git, env: gitEnvironment((await tools.getLoginEnvironment()).env) }
}

/**
 * The user's agents, as the extensions that come with Hoot ask them: those a
 * new session can start with that answer (see `writesIssues`).
 */
const agentsToAsk: AgentsToAsk = {
  list: async () => {
    const found = await tools.settledState()
    const state = providerService?.getState()
    if (state === undefined) return []
    const usable = usableChatAgents(found, state).filter(({ harness }) => writesIssues(harness))
    return usable.map((agent, index) => ({
      id: agent.id,
      name: agentName(agent, state),
      harness: getCodingTool(agent.harness).label,
      isDefault: index === 0,
    }))
  },
  ask: async (agentId, text, signal, onText) => {
    if (providerService === null) throw new Error('Hoot has not started yet.')
    const catalogs = modelsDev.catalogs()
    const states = agents.getState().agents
    // Somebody waits for the answer.
    const agent = writerAgent(agentId, providerService, catalogs, (own, provider) =>
      lowestEffortOf(
        own,
        provider,
        states.find(({ id }) => id === own.harness),
        catalogs,
      ),
    )
    return issueWriters.ask(agent, text, signal, onText)
  },
}

/** What says what the agents of the sessions thought in the language of the interface. */
const thoughtTranslator = new ThoughtTranslator({
  ask: (agent, text, signal) => issueWriters.ask(agent, text, signal),
  catalogs: () => modelsDev.catalogs(),
  stateOf: (harness) => agents.getState().agents.find(({ id }) => id === harness),
  language: () => language.state.language,
})

/** The project's folder or the worktree a file is in, once Hoot knows its projects (see `startWithDatabase`). */
let folderOfFile: FileOpener['folderOf'] = async () => null

/** The files browser tabs show. */
const filePages = new FilePages({
  home: os.homedir(),
  folderOf: (file) => folderOfFile(file),
  read: (address, part) => net.fetch(address, part === null ? {} : { headers: { Range: part } }),
})

/** The extensions the browser tabs run, once one of those opened. */
let extensions: BrowserExtensions | null = null

/** The extensions the browser tabs run, which start as the first tab opens. */
function browserExtensions(): BrowserExtensions {
  const send = (channel: string, ...args: unknown[]) =>
    getWindow()?.webContents.send(channel, ...args)
  extensions ??= new BrowserExtensions({
    session: browserTabsSession(filePages),
    folder: path.join(app.getPath('userData'), 'browser-extensions'),
    // Chromium reads none in app.asar, nor does Hoot copy any from it.
    ownFolder: unpackedDistPath(import.meta.dirname, '../extensions', app.isPackaged),
    chromeFolder: chromeFolder(process.platform, os.homedir(), process.env.LOCALAPPDATA),
    preload: path.join(import.meta.dirname, '../extension-preload/index.cjs'),
    chromeVersion: process.versions.chrome,
    language: () => language.state.language,
    agents: agentsToAsk,
    tabs: {
      window: getWindow,
      open: (beside, url, background) =>
        send(IpcChannel.browserOpenRequested, beside.id, url, background),
      show: (page) => send(IpcChannel.browserTabCommand, page.id, 'show'),
      close: (page) => send(IpcChannel.browserTabCommand, page.id, 'close'),
    },
    buttonsChanged: (buttons) => send(IpcChannel.extensionButtonsChanged, buttons),
  })
  return extensions
}

language.on('changed', () => void extensions?.languageChanged())

/** Opens the main window; `reveal` shows it once its first paint is ready. */
function createMainWindow(options: { reveal: boolean }): BrowserWindow {
  const window = new BrowserWindow({
    ...windowSize(process.platform, screen.getPrimaryDisplay().workArea),
    title: 'Hoot',
    // No title bar: the page takes the whole window. The traffic lights
    // (x 15–75, y 13–27) sit in the middle of the page's 40px top row, which
    // leaves them room. On Windows, the page draws the minimize, maximize and
    // close buttons at the right end of the row, and a window without a title
    // bar has no menu bar either.
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 15, y: 13 },
    show: false,
    backgroundColor: windowBackground(nativeTheme.shouldUseDarkColors),
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      // The browser tabs' pages (see `setUpBrowserTabs`).
      webviewTag: true,
      additionalArguments: [
        ...(testHooks ? ['--hoot-test-hooks'] : []),
        windowControlsArgument(windowControls),
      ],
    },
  })
  setUpBrowserTabs(
    window,
    path.join(import.meta.dirname, '../browser-preload/index.cjs'),
    browserExtensions,
  )
  // A window that is never shown still renders, so unattended runs can use it.
  if (options.reveal) window.once('ready-to-show', () => window.show())
  window.on('close', (event) => quitGuard.intercept(event))
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
    fileOpenRequests?.reset()
    // The page that looked for skills went with it.
    skillsService?.endSearch()
  })
  // Files to open wait while its page loads, and go to the page once it asks for them.
  window.webContents.on('did-start-loading', () => fileOpenRequests?.reset())
  // The worktrees are not watched: a worktree added or removed outside Hoot
  // shows within a second, while other changes, such as a worktree's folder
  // deleted, show when the window gets the focus. The projects' own folders
  // are looked at all the time, and again then. So are those of the other
  // computers' projects, which those computers read again.
  window.on('focus', () => {
    worktrees?.refreshAll()
    projectFolders?.refreshAll()
    remoteService?.computers.windowFocused()
  })
  // A session shown while the window is the active one counts as seen.
  window.on('focus', () => window.webContents.send(IpcChannel.windowFocusChanged, true))
  window.on('blur', () => window.webContents.send(IpcChannel.windowFocusChanged, false))
  window.on('focus', () => extensions?.windowFocused(true))
  window.on('blur', () => extensions?.windowFocused(false))
  // In full screen macOS hides the traffic lights, and the page moves its
  // navigation into their place.
  window.on('enter-full-screen', () => window.webContents.send(IpcChannel.fullScreenChanged, true))
  window.on('leave-full-screen', () => window.webContents.send(IpcChannel.fullScreenChanged, false))
  // The page draws the window's buttons on Windows, and shows the maximize or
  // the restore one as the window is.
  window.on('maximize', () => window.webContents.send(IpcChannel.windowMaximizedChanged, true))
  window.on('unmaximize', () => window.webContents.send(IpcChannel.windowMaximizedChanged, false))
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())

  if (devServerUrl) void window.loadURL(devServerUrl)
  else void window.loadFile(path.join(import.meta.dirname, '../../dist/index.html'))
  return window
}

// The window's colors follow the appearance in effect, also when macOS
// changes its appearance while Hoot follows it: its background.
nativeTheme.on('updated', () => {
  const window = getWindow()
  if (!window) return
  window.setBackgroundColor(windowBackground(nativeTheme.shouldUseDarkColors))
})

/**
 * Opens the database, which holds the projects and their issues; or says why
 * it cannot, leaving its file as it was.
 */
function tryOpenDatabase(
  file: string,
): { kind: 'opened'; database: DatabaseSync } | { kind: 'failed'; message: string } {
  try {
    return { kind: 'opened', database: openDatabase(file) }
  } catch (error) {
    return { kind: 'failed', message: error instanceof Error ? error.message : String(error) }
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // The chat's server that a Hoot that did not quit left running serves
  // nobody now; this Hoot's first waits for it to be stopped.
  void issueChatServers.stopLeftOver()

  // Starting Hoot again shows the window, unless that start is unattended too;
  // started to open files, as Windows starts it, it opens them in the window.
  app.on('second-instance', (_event, argv, workingDirectory) => {
    const files = markdownArguments(argv.slice(1), workingDirectory)
    for (const file of files) requestOpen(file)
    if (files.length === 0 && !argv.includes('--background')) showMainWindow()
  })

  app.on('before-quit', (event) => quitGuard.intercept(event))
  app.on('window-all-closed', () => app.quit())

  // Normal quit and update restarts detach from the background pty host so
  // running sessions continue uninterrupted. Only an explicit "End All
  // Sessions and Quit" ends sessions and shuts down the host.
  let shutDown = false
  app.on('will-quit', (event) => {
    if (shutDown) return
    event.preventDefault()
    taskScheduler?.stop()
    worktrees?.dispose()
    projectFolders?.dispose()
    fileWatcher.dispose()
    const shutdown = (async () => {
      // Also when Hoot quits without asking, as on SIGTERM.
      await agents.stopAll()
      await newProjects?.cancel()
      // A skill the user removed a moment ago still goes.
      await skillsService?.settled()
      // Its conversation is the window's, which goes on with a new server.
      await stopIssueChat()
      issueWriters.close()
      // hoot then says that Hoot is not running (hook events fall back to the daemon).
      await hootServer?.stop()
      await chatBridge?.stop()
      // The other computers then see this one go offline.
      await remoteService?.stop()
      if (endSessionsOnQuit) {
        await sessions.endAll()
        // Once its sessions ended, as their windows connect to it.
        await openCodeServers.stopAll()
        await chatManager?.flush()
        await ptyHost.stop()
      } else {
        if (sessions.runningIdsOf('opencode').length > 0) openCodeServers.detach()
        else await openCodeServers.stopAll()
        await chatManager?.flush()
        await ptyHost.detach()
      }
    })()
    void Promise.race([shutdown, delay(SHUTDOWN_TIMEOUT_MS)]).finally(() => {
      shutDown = true
      // Quit from a new task: quitting again while Electron is still handling
      // this event would be ignored.
      setTimeout(() => app.quit(), 0)
    })
  })

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      quitGuard.allow()
      app.quit()
    })
  }

  // The panel macOS shows for About Hoot while the database cannot be opened
  // and there is no About page to show.
  app.setAboutPanelOptions({ applicationName: 'Hoot', applicationVersion: app.getVersion() })

  const databasePath = databaseFile(app.getPath('userData'))
  const opened = tryOpenDatabase(databasePath)
  if (opened.kind === 'opened') startWithDatabase(opened.database)
  else startWithoutDatabase(databasePath, opened.message)
}

/** Restores Claude Code's settings file `model` and `modelSettings` keys written by `/model` or `/effort`. */
async function preserveClaudeSettings<T>(_id: string, run: () => Promise<T>): Promise<T> {
  const file = claudeSettingsFile(os.homedir(), baseEnv)
  let existed = false
  let before: Record<string, unknown> | null = null
  try {
    const parsed: unknown = JSON.parse(await fs.promises.readFile(file, 'utf8'))
    existed = true
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      before = parsed as Record<string, unknown>
    }
  } catch {
    // File missing or unreadable.
  }
  try {
    return await run()
  } finally {
    try {
      const parsed: unknown = JSON.parse(await fs.promises.readFile(file, 'utf8'))
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const next = { ...(parsed as Record<string, unknown>) }
        if (!existed) {
          delete next.model
          delete next.modelSettings
          if (Object.keys(next).length === 0) {
            await fs.promises.rm(file, { force: true })
          } else {
            await fs.promises.writeFile(file, `${JSON.stringify(next, null, 2)}\n`)
          }
        } else if (before !== null) {
          if ('model' in before) next.model = before.model
          else delete next.model
          if ('modelSettings' in before) next.modelSettings = before.modelSettings
          else delete next.modelSettings
          await fs.promises.writeFile(file, `${JSON.stringify(next, null, 2)}\n`)
        }
      }
    } catch {
      // Leave settings alone if removed or unreadable.
    }
  }
}

/** Starts Hoot with its projects, sessions and issues. */
function startWithDatabase(database: DatabaseSync): void {
  const projects = new ProjectStore(database)
  const issues = new IssueStore(database)
  const workQueue = new WorkQueue(database, issues)
  // Tidied once the window has read what it keeps besides issues (see `tidyIssueMedia`).
  const issueMedia = new IssueMediaStore(issueMediaFolder(app.getPath('userData')))
  const scheduledTasks = new ScheduledTaskStore(database)
  const providers = new ProviderService({ store: new ProviderStore(database) })
  providerService = providers
  // Electron's network stack works once the app is ready.
  void app.whenReady().then(() => modelsDev.start())
  const chats = new ChatManager({
    db: database,
    conversations: localChatConversations({
      home: os.homedir(),
      getLoginEnvironment: () => tools.getLoginEnvironment(),
    }),
  })
  chatManager = chats
  // The agents have an order of their own since version 26 of the database.
  const earlierOrder = launchSettings.earlierOrder()
  if (earlierOrder !== null) {
    providers.takeEarlierOrder(earlierOrder)
    launchSettings.dropEarlierOrder()
  }
  // Each harness a detection finds installed gets an agent of its name; the
  // user makes every other agent.
  const makeAgents = (state: ToolsState) => {
    if (state.detecting) return
    const found = (id: CodingToolId) => state.tools.some((tool) => tool.id === id && tool.available)
    providers.ensureAgents(
      CODING_TOOL_IDS.filter(found),
      // Without the login shell's PATH, one not found may be there all the same.
      state.error === null ? CODING_TOOL_IDS.filter((id) => !found(id)) : [],
    )
  }
  tools.on('changed', makeAgents)
  makeAgents(tools.getState())
  // OpenCode's own configuration loses the providers an earlier Hoot wrote
  // into it, once OpenCode is found installed.
  const tidyOpenCode = (state: ToolsState) => {
    if (state.detecting || !state.tools.some((tool) => tool.id === 'opencode' && tool.available)) {
      return
    }
    void tools.getLoginEnvironment().then(({ env }) => cleanOpenCodeConfig(env))
  }
  tools.on('changed', tidyOpenCode)
  tidyOpenCode(tools.getState())
  // Hoot's servers of OpenCode take the user's providers as they are, each
  // window picking among them with `/models`, with what models.dev tells of
  // their models.
  providers.on('changed', writeOpenCodeConfig)
  modelsDev.on('changed', writeOpenCodeConfig)
  // So do they take the user's skills, and the chat's server its agents' prompts.
  builtins.on('changed', writeOpenCodeConfig)
  const folderMaker = new NewProjects({
    gitContext: projectGit,
    home: os.homedir(),
    personalFolders,
    projectRoots: () => projects.list().map((project) => project.root),
  })
  newProjects = folderMaker
  // Worktrees live in the home directory, not in the user data directory, so
  // that an installed Hoot and one run from its repository share them; their
  // names come from the database, and those of issues' worktrees from the
  // issues' titles.
  const worktreeService = new WorktreeService({
    layout: new WorktreeLayout(path.join(os.homedir(), '.hoot', 'worktrees'), os.homedir()),
    records: new WorktreeStore(database),
    gitContext: projectGit,
    issueTitle: (root, issueId) => {
      const project = projects.find(root)
      if (project === undefined) return null
      try {
        const issue = issues.get(issueId)
        return issue?.projectId === project.id ? issue.title : null
      } catch {
        return null
      }
    },
    keeping: {
      // Those in the project's own folder belong to no worktree.
      savedSessionPaths: (root) =>
        chats
          .listSavedSessions()
          .flatMap((saved) =>
            saved.projectRoot === root && saved.worktreePath !== null ? [saved.worktreePath] : [],
          ),
      hasOpenSessions: (root, worktreePath) => sessions.hasOpenIn(root, worktreePath),
    },
    prepare: (root) => folderMaker.prepare(root),
    deleteFolder: (folder) =>
      deleteFolderApart(path.join(import.meta.dirname, '../deleter/index.js'), folder),
  })
  worktrees = worktreeService
  const folders = new ProjectFolders({ gitContext: projectGit })
  projectFolders = folders
  const skills = new SkillsService({
    script: path.join(import.meta.dirname, '../skills/index.js'),
    home: os.homedir(),
    env: async () => (await tools.getLoginEnvironment()).env,
    gitContext: () => projectGit().catch(() => null),
    projects: () =>
      Promise.all(
        projects.list().map(async (project) => ({
          ...project,
          repositories: await worktreeService.repositories(project.root),
        })),
      ),
    own: builtins.all().skills.map(({ name }) => name),
    trash: (folder) => desktop.trashItem(folder),
  })
  skillsService = skills
  // A worktree that is gone is cleaned up once the last of its open sessions closes.
  sessions.on('closed', (session) => {
    if (session.worktreePath !== null) {
      worktreeService.sessionClosed(session.projectRoot, session.worktreePath)
    }
    if (sessions.totalCount() === 0) {
      void ptyHost.retireIfOutdatedAndIdle().then((retired) => {
        if (retired) void pruneDaemonRuntimes()
      })
    }
  })
  // The merges of worktrees by their own agents, followed up: the agent is
  // sent the request once it is at rest, and each time it comes to rest
  // after that, the worktree is checked, until nothing of it is left
  // unmerged. The worktree stays, and so does the issue it is for.
  const worktreeMerges = new WorktreeMerges({
    savedSessionIdOf: (id) => sessions.savedSessionIdOf(id),
    snapshot: (id) => sessions.getSnapshot(id, true),
    write: (id, data) => sessions.write(id, data, false),
    followStatus: followProgramStatus,
    merged: async (root, worktreePath) => {
      const losses = await worktreeService.losses(root, worktreePath)
      return losses.ok && !losses.losesWork
    },
  })
  worktreeService.on('changed', (root, list) => worktreeMerges.worktreesChanged(root, list))
  worktreeService.on('removed', (root, paths) => worktreeMerges.worktreesRemoved(root, paths))
  sessions.on('data', (id, data, seq) => worktreeMerges.sessionData(id, data, seq))
  sessions.on('updated', (session) => {
    if (session.status === 'exited') worktreeMerges.sessionGone(session.id)
  })
  sessions.on('closed', (session) => worktreeMerges.sessionGone(session.id))
  sessions.on('hook-event', (id, report) => {
    if (stopsAtRest(report)) worktreeMerges.agentRested(id, report.startedAt)
  })
  // The sessions hoot asks for, which the window starts in their issues' worktrees.
  const sessionStarts = new SessionStartRequests((request) => {
    const window = getWindow()
    if (!window) return false
    window.webContents.send(IpcChannel.sessionStartRequested, request)
    return true
  })
  // The pages beside the sessions, which hoot's browser commands work with.
  const browserPages = new BrowserPages({
    send: (request) => {
      const window = getWindow()
      if (!window) return false
      window.webContents.send(IpcChannel.browserTabRequested, request)
      return true
    },
    folderOf: (sessionId) => sessions.folderOf(sessionId),
  })

  // The chats follow the events of their agents' sessions: the conversation
  // each sends a message in, and what an ended process left in the agent's
  // records. Before the sessions of the
  // background pty host are taken in (see `sessionsReady`), so that the
  // events it kept while Hoot was not running reach them too.
  sessions.on('hook-event', (id, report) => {
    const chatId = sessions.savedSessionIdOf(id)
    if (chatId !== null) chats.noteHookEvent(chatId, report)
    // A model picked with `/model` in a Claude Code session: its chat goes on
    // with it when it is opened again. Claude Code also saves it in the
    // user's settings, which Hoot leaves as they are: its other sessions
    // each name their own model.
    if (report.event === MODEL_SWITCH_EVENT) {
      const chat = chatId === null ? undefined : chats.get(chatId)
      if (chat !== undefined && chat.providerId !== null && typeof report.model === 'string') {
        chats.setProvider(chat.id, chat.providerId, report.model)
      }
      return
    }
    // The model a message in a Codex session went to, when another than the
    // one its chat runs, as `/model` may have switched to: the chat goes on
    // with it when it is opened again. As with Claude Code, Codex also saves
    // a model picked with `/model` in the user's own configuration, which
    // Hoot leaves as it is.
    if (report.event === 'UserPromptSubmit' && !report.subagent) {
      const chat = chatId === null ? undefined : chats.get(chatId)
      if (
        chat !== undefined &&
        chat.toolId === 'codex' &&
        chat.providerId !== null &&
        typeof report.model === 'string'
      ) {
        const agent = chat.agentId === null ? undefined : providers.agent(chat.agentId)
        const agentModel =
          agent?.harness === chat.toolId && agent.providerId === chat.providerId
            ? agent.model
            : null
        const runs = chat.model ?? agentModel
        if (runs === null || bareModel(runs) !== report.model) {
          chats.setProvider(chat.id, chat.providerId, report.model)
        }
      }
    }
    // A model picked in an OpenCode, Pi or DeepSeek Harness session, as with
    // `/models` or `/model`: the session and its chat go on with its
    // provider, when it is one of Hoot's.
    if (report.event === MODEL_EVENT && typeof report.provider === 'string') {
      const toolId = sessions.toolIdOf(id)
      if (toolId === null || toolId === 'shell') return
      const { providerId, model } = hootModelOf(
        toolId,
        { provider: report.provider, id: report.model ?? '' },
        sessions.providerIdOf(id),
      )
      if (providerId === null || providers.provider(providerId) === undefined) return
      sessions.setProvider(id, providerId)
      if (chatId !== null) chats.setProvider(chatId, providerId, report.model ? model : null)
    }
  })
  // The commands that leave a conversation for another, such as `/new`, for
  // the name a chat shows once its agent reports the next one.
  sessions.on('input', (id, data) => {
    const chatId = sessions.savedSessionIdOf(id)
    if (chatId !== null) chats.typed(chatId, id, data)
  })
  sessions.on('updated', (session) => chats.sessionEnded(session))
  // The sessions shown as a chat: Claude Code's and Pi's by the plugin in each,
  // Antigravity CLI's and DeepSeek Harness's by Hoot's ACP program that runs
  // them, Codex's by the server each has, and OpenCode's by the server they
  // share.
  /** The hub that shares the chat views of a session between the window and the computers connected. */
  let chatViewHub: ChatViewHub | null = null
  const tellChatView = (id: string, events: ChatViewEvent[]) => chatViewHub?.take(id, events)
  const recordChatChange = (id: string, change: ChatViewChange) => {
    const chatId = sessions.savedSessionIdOf(id)
    if ('model' in change) {
      sessions.setProvider(id, change.providerId)
      if (chatId !== null) chats.setProvider(chatId, change.providerId, change.model)
    } else if ('effort' in change && chatId !== null) {
      chats.setEffort(chatId, change.effort)
    }
  }
  const resolvePluginModel = (
    id: string,
    providerId: string,
    model: string | null,
  ): ResolvedPluginModel | null => {
    const tool = sessions.toolIdOf(id)
    const catalogs = modelsDev.catalogs()
    const provider = providers.provider(providerId)
    if (provider === undefined || tool === null || tool === 'shell' || !canRun(provider, tool)) {
      return null
    }
    if (tool === 'claude') {
      const sessionProvider = sessions.providerIdOf(id) ?? OWN_PROVIDER_IDS.claude
      if (providerId !== sessionProvider) return null
      if (provider.own !== null) return { tool: 'claude', model: model ?? 'default' }
      const picked = claudeSessionModel(provider, model, {}, false) ?? model
      if (picked === null) return null
      const listed = catalogModelOf(catalogs, 'claude', provider, picked)
      return { tool: 'claude', model: claudeModel(picked, listed?.context ?? null) }
    }
    if (tool === 'pi') {
      if (provider.own !== null) {
        if (model === null) return null
        const slash = model.indexOf('/')
        if (slash <= 0) return null
        return { tool: 'pi', provider: model.slice(0, slash), model: model.slice(slash + 1) }
      }
      const picked = bareModel(model ?? providerFirstModel('pi', provider, catalogs) ?? '')
      if (picked === '') return null
      const register = piSessionProvider(provider, catalogs, picked)
      if (register === null) return null
      return { tool: 'pi', provider: register.name, model: picked, register }
    }
    if (tool === 'deepseek') {
      const sessionProvider = sessions.providerIdOf(id) ?? OWN_PROVIDER_IDS.deepseek
      if (providerId !== OWN_PROVIDER_IDS.deepseek && providerId !== sessionProvider) return null
      if (provider.own !== null) {
        const parsed = deepSeekModelOf(model ?? DEEPSEEK_DEFAULT_MODEL)
        return { tool: 'deepseek', provider: parsed.route, model: bareModel(parsed.id) }
      }
      const picked = bareModel(model ?? providerFirstModel('deepseek', provider, catalogs) ?? '')
      if (picked === '') return null
      return { tool: 'deepseek', provider: deepSeekRoute(provider), model: picked }
    }
    if (tool === 'grok') {
      const sessionProvider = sessions.providerIdOf(id) ?? OWN_PROVIDER_IDS.grok
      if (providerId !== sessionProvider) return null
      if (provider.own !== null) {
        if (model === null) return null
        return { tool: 'grok', provider: null, model: bareModel(model) }
      }
      const picked = bareModel(model ?? providerFirstModel('grok', provider, catalogs) ?? '')
      if (picked === '') return null
      return { tool: 'grok', provider: reportedProvider(provider), model: picked }
    }
    return null
  }
  const resolveCodexModel = (
    id: string,
    providerId: string,
    model: string | null,
  ): string | null => {
    const sessionProvider = sessions.providerIdOf(id) ?? OWN_PROVIDER_IDS.codex
    if (providerId !== sessionProvider) return null
    const provider = providers.provider(providerId)
    if (provider === undefined || !canRun(provider, 'codex')) return null
    const picked =
      model ??
      (provider.own === null ? providerFirstModel('codex', provider, modelsDev.catalogs()) : null)
    return picked === null ? null : bareModel(picked)
  }
  const resolveOpenCodeModel = (
    _id: string,
    providerId: string,
    model: string | null,
  ): { providerID: string; id: string } | null => {
    const provider = providers.provider(providerId)
    if (provider === undefined || !canRun(provider, 'opencode')) return null
    const ref = openCodeModelRef(provider, model, modelsDev.catalogs())
    const slash = ref.indexOf('/')
    return slash <= 0 ? null : { providerID: ref.slice(0, slash), id: ref.slice(slash + 1) }
  }
  const pluginChats = new ChatViews({
    write: (id, data) => sessions.write(id, data, false),
    typed: (id, text) => {
      const chatId = sessions.savedSessionIdOf(id)
      if (chatId !== null) chats.typed(chatId, id, text)
    },
    tell: tellChatView,
    transcriptOf: (id) => {
      const folder = sessions.folderOf(id)
      const conversation = chats.get(sessions.savedSessionIdOf(id) ?? '')?.conversationId ?? null
      return folder === null || conversation === null
        ? null
        : claudeTranscriptFile(os.homedir(), folder, conversation)
    },
    resolveModel: resolvePluginModel,
    onChanged: recordChatChange,
    preserveClaudeSettings,
  })
  const terminals = {
    write: (id: string, data: string) => sessions.write(id, data, false),
    programState: async (id: string) => {
      const kept = (await sessions.getSnapshot(id, true))?.programStatus
      return kept === undefined ? null : ProgramStatusRecords.from(kept.records).status
    },
  }
  const codexChats = new CodexChats({
    connect: (socket, listener) => connectToCodex(socket, listener, app.getVersion()),
    ...terminals,
    tell: tellChatView,
    resolveModel: resolveCodexModel,
    onChanged: recordChatChange,
  })
  const openCodeChats = new OpenCodeChats({
    connect: connectToOpenCode,
    shown: (id) => readOpenCodeShown(openCodeShownFilePath(sessionSettingsFolder, id)),
    ...terminals,
    tell: tellChatView,
    resolveModel: resolveOpenCodeModel,
    onChanged: recordChatChange,
  })
  const chatViews = allChats(pluginChats, [codexChats, openCodeChats])
  const followChat = (id: string, found: boolean) => {
    const codexServer = sessions.codexServerOf(id)
    if (codexServer !== null) codexChats.follow(id, codexServer, found)
    const openCodeServer = sessions.openCodeServerOf(id)
    const folder = sessions.folderOf(id)
    if (openCodeServer !== null && folder !== null) {
      openCodeChats.follow(id, openCodeServer, folder)
    }
  }
  sessions.on('started', (session) => followChat(session.id, false))
  sessions.on('restored', (restored) => {
    for (const { id, status } of restored) if (status === 'running') followChat(id, true)
  })
  sessions.on('data', (id, data) => codexChats.terminalWrote(id, data))
  sessions.on('hook-event', (id, { event, subagent, conversationId }) => {
    if (event !== 'UserPromptSubmit' || subagent || !conversationId) return
    codexChats.conversationReported(id, conversationId)
    openCodeChats.conversationReported(id, conversationId)
  })
  const forgetChat = (id: string) => {
    pluginChats.forget(id)
    codexChats.forget(id)
    openCodeChats.forget(id)
    chatViewHub?.forget(id)
  }
  sessions.on('updated', (session) => {
    if (session.status === 'exited') forgetChat(session.id)
  })
  sessions.on('closed', (session) => forgetChat(session.id))

  const currentHostStatus = () => ptyHost.getStatus(sessions.runningCount(), sessions.totalCount())
  const hostStatusListeners = new Set<(status: ReturnType<typeof currentHostStatus>) => void>()
  const emitHostStatus = () => {
    const status = currentHostStatus()
    for (const listener of hostStatusListeners) listener(status)
  }
  ptyHost.on('status-changed', emitHostStatus)
  sessions.on('updated', emitHostStatus)
  sessions.on('closed', emitHostStatus)

  // Each time Hoot attaches to the background pty host: as it starts, to
  // the one that kept its sessions while it was not running, and again
  // after the connection to it failed. The chats of sessions new to Hoot
  // take in their runs before their sessions report how they went.
  ptyHost.on('attached', (records) => {
    for (const record of records) {
      if (record.meta === null || sessions.knows(record.id)) continue
      const chatId = record.meta.savedSessionId
      if (chatId !== null) chats.adoptRun(chatId, record.meta.createdAt)
    }
    sessions.restore(records)
    emitHostStatus()
  })

  const sessionsReady = (async () => {
    try {
      await ptyHost.connectExisting()
    } catch (error) {
      console.error('Could not reconnect to the background terminal host:', error)
    }
    const keptSettings = new Set(sessions.activeCleanupPaths())
    // The copies of Claude Code's plugin and of the skills, which the sessions taken in may use.
    if (sessions.totalCount() > 0) {
      keptSettings.add(claudeCodePluginCopies(sessionSettingsFolder))
      keptSettings.add(sessionSkillsFolder)
    }
    cleanStaleSessionSettings(sessionSettingsFolder, keptSettings)
    if (sessions.runningIdsOf('opencode').length > 0) {
      void openCodeServers.adoptLeftOver()
    } else {
      void openCodeServers.stopLeftOver()
    }
    emitHostStatus()
    // What happened while Hoot was not running: conversations it has not seen
    // yet, and chats whose conversation never got a message (live adopted
    // chats are skipped automatically).
    void chats.reconcileAll()
  })()
  // Stages the runtime ahead of the first session, which would otherwise
  // wait for the copy, then removes those of earlier versions.
  void sessionsReady
    .then(() => daemonRuntime())
    .then(() => pruneDaemonRuntimes())
    .catch((error: unknown) => console.error('Could not prepare the terminal host:', error))

  const keepAwake = new KeepAwake(app.getPath('userData'), {
    power: powerSaveBlocker,
    needed: () => scheduledTasks.list().some((task) => scheduledTaskStatus(task) === 'active'),
  })
  // The scheduled tasks run once the sessions that kept running are taken in,
  // of which one may be a task's, and the agents there are have been found.
  const scheduler = new Scheduler({
    tasks: scheduledTasks,
    ready: Promise.all([sessionsReady, app.whenReady()]).then(() => tools.settledState()),
    looked: () => keepAwake.update(),
  })
  taskScheduler = scheduler

  const remote = new RemoteService({
    directory: app.getPath('userData'),
    listProjects: () =>
      projects.list().map(({ id, root, name, icon }) => ({ id, root, name, icon })),
    isLocal: (id) => sessions.knows(id) || chats.get(id) !== undefined,
  })
  remoteService = remote
  const hub = new ChatViewHub(chatViews, {
    tellLocal: (id, events) => getWindow()?.webContents.send(IpcChannel.chatViewEvents, id, events),
    tellViewer: (viewer, id, events) => remote.tell(viewer, 'chatViewEvents', id, events),
    broadcast: (id, events) => remote.broadcast('chatViewEvents', id, events),
    broadcastExcept: (excluded, id, events) =>
      remote.broadcastExcept(excluded, 'chatViewEvents', id, events),
  })
  chatViewHub = hub
  // Markdown files Hoot is asked to open, each in a tab of the window.
  const requests = new FileOpenRequests((request) => {
    const window = getWindow()
    if (!window || window.webContents.isLoading()) return false
    window.webContents.send(IpcChannel.fileOpenRequested, request)
    return true
  })
  fileOpenRequests = requests
  const fileOpener = new FileOpener({
    // Those of the worktrees once they have been read, as Hoot starts to open a file.
    folders: async () => {
      const listed = await worktreeService.listAll()
      return [
        ...projects.list().map((project) => ({ projectRoot: project.root, worktreePath: null })),
        ...Object.entries(listed).flatMap(([projectRoot, list]) =>
          list
            .filter((worktree) => !worktree.missing && !worktree.deleting)
            .map((worktree) => ({ projectRoot, worktreePath: worktree.path })),
        ),
      ]
    },
    openInWindow: (request) => {
      if (request.folder === null) outsideFiles.open(request.entry)
      requests.request(request)
      showMainWindow()
    },
  })
  folderOfFile = (file) => fileOpener.folderOf(file)
  /** The panels the window shows; those left open until it says so itself. */
  let shownPanels: ShownPanels = { sidebar: sidebar.open, files: false }
  registerIpc({
    getWindow,
    fileOpener,
    fileOpenRequests: requests,
    issueMedia,
    appInfo: readAppInfo({
      version: app.getVersion(),
      platform: process.platform,
      systemVersion: process.getSystemVersion(),
      arch: process.arch,
      versions: process.versions,
    }),
    projects,
    issues,
    workQueue,
    scheduledTasks,
    scheduler,
    keepAwake,
    tools,
    agents,
    launchSettings,
    providers,
    models: modelsDev,
    sidebar,
    remote,
    filePanel,
    panelsShown: (panels) => {
      shownPanels = panels
      updateApplicationMenu()
    },
    autoStart,
    builtins,
    skills,
    folderAccess: new FolderAccess({
      isProject: (root) => projects.find(root) !== undefined,
      isWorktreeOf: (root, worktreePath) => worktreeService.isWorktreeOf(root, worktreePath),
    }),
    outsideFiles,
    siteIcons,
    fileWatcher,
    newFileWatcher: () => new FileWatcher(),
    appearance,
    language,
    fonts,
    sessions,
    sessionHost: {
      ready: sessionsReady,
      getStatus: currentHostStatus,
      stopAllSessions: stopAllSessionsAndHost,
      restart: async () => {
        await sessions.endAll()
        await openCodeServers.stopAll()
        await ptyHost.restart()
        await pruneDaemonRuntimes()
      },
      onStatusChanged: (listener) => {
        hostStatusListeners.add(listener)
        return () => hostStatusListeners.delete(listener)
      },
    },
    chats,
    quitGuard,
    updates,
    systemMemory: readSystemMemory,
    readInfoBar: (id) => readInfoBarReport(infoBarFilePath(sessionSettingsFolder, id)),
    chatViews: hub,
    thoughtTranslator,
    worktrees: worktreeService,
    worktreeMerges,
    projectFolders: folders,
    sessionStarts,
    browserPages,
    browserExtensions,
    issueWriters,
    newProjects: folderMaker,
    isGitInstalled: async () => (await gitExecutable()) !== null,
    installGit,
  })

  hootServer = new HootServer({
    address: baseHootCli.socket,
    // A session Hoot adopts as it starts is known once it is taken in.
    ready: sessionsReady,
    hasSession: (sessionId) => sessions.projectRootOf(sessionId) !== null,
    sessionProject: (sessionId) => {
      const root = sessions.projectRootOf(sessionId)
      if (root === null) {
        return {
          ok: false,
          message:
            'This session is not open in Hoot: it has been closed, or Hoot has started again since.',
        }
      }
      const project = projects.find(root)
      return project
        ? { ok: true, project }
        : { ok: false, message: "The session's project is no longer in Hoot's list." }
    },
    issues,
    media: {
      given: async (sessionId, description) => {
        const folder = sessions.folderOf(sessionId)
        return folder === null ? description : givenIssueMedia(description, folder, issueMedia)
      },
      written: (description) => writtenIssueMedia(description, issueMedia),
    },
    startBlockers: (issue) =>
      startBlockers(
        tools.getState(),
        issue,
        issueAgent(usableChatAgents(tools.getState(), providers.getState())) !== null,
      ),
    startSession: (issueId, prompt) => sessionStarts.request(issueId, prompt),
    hookEvent: (sessionId, report) => sessions.reportHookEvent(sessionId, report),
    browser: browserPages,
    agentsMayBrowse: () => agentsMayBrowse(builtins.all()),
    chatViews: pluginChats,
  })
  hootServer.start().catch((error: unknown) => {
    console.error(`Could not listen for hoot on ${baseHootCli.socket}:`, error)
  })
  if (chatBridgeFile !== null) {
    chatBridge = new ChatBridge({
      file: chatBridgeFile,
      ready: sessionsReady,
      hasSession: (sessionId) => sessions.projectRootOf(sessionId) !== null,
      chatViews: pluginChats,
    })
    chatBridge.start().catch((error: unknown) => {
      console.error("Could not start the chat bridge for the sessions' chat views:", error)
    })
  }

  const sendSessionCommand = (command: SessionCommand) =>
    getWindow()?.webContents.send(IpcChannel.sessionCommand, command)

  const showAbout = () => getWindow()?.webContents.send(IpcChannel.showAboutRequested)

  /**
   * Sets the menu bar, again whenever the window shows or hides the sidebar or
   * the file panel: their items' labels say which.
   */
  const updateApplicationMenu = () =>
    Menu.setApplicationMenu(
      buildAppMenu({
        includeDeveloperItems: Boolean(devServerUrl),
        showAbout,
        ...(updates.status.check.kind === 'unsupported'
          ? {}
          : {
              // The About page says how it goes.
              checkForUpdates: () => {
                showAbout()
                void updates.check()
              },
            }),
        showSettings: () => getWindow()?.webContents.send(IpcChannel.showSettingsRequested),
        addProject: () => getWindow()?.webContents.send(IpcChannel.addProjectRequested),
        newTab: () => sendSessionCommand('new-tab'),
        closeSession: () => sendSessionCommand('close-current'),
        selectNextSession: () => sendSessionCommand('select-next'),
        selectPreviousSession: () => sendSessionCommand('select-previous'),
        goBack: () => sendSessionCommand('back'),
        goForward: () => sendSessionCommand('forward'),
        splitCommand: (command) => sendSessionCommand(command),
        toggleChat: () => sendSessionCommand('toggle-chat'),
        sidebarOpen: shownPanels.sidebar,
        toggleSidebar: () => getWindow()?.webContents.send(IpcChannel.toggleSidebarRequested),
        filePanelOpen: shownPanels.files,
        toggleFilePanel: () => getWindow()?.webContents.send(IpcChannel.toggleFilePanelRequested),
        quitAndEndSessions: () => quitGuard.quitAndEndSessions(),
      }),
    )

  void app.whenReady().then(() => {
    // This computer's pictures and videos of issues, and those of the computers it connects to;
    // and the pictures that tools of agents gave back, for their chats.
    protocol.handle(ISSUE_MEDIA_SCHEME, async (request) => {
      const picture = toolPictureOf(request.url)
      if (picture !== null) {
        const { sessionId, call, index } = picture
        return readable(pictureResponse(await chatViews.picture(sessionId, call, index)))
      }
      const media = await issueMediaResponse(request, (slot) => {
        if (slot === null) return (...args) => issueMedia.read(...args)
        const there = remote.computers.ofSlot(slot)
        return there === undefined ? null : (...args) => there.readIssueMedia(...args)
      })
      return readable(media)
    })
    updateApplicationMenu()
    onLanguageChanged(updateApplicationMenu)
    mainWindow = createMainWindow({ reveal: !openInBackground })
    // Clicking the Dock icon shows the window, also after a background start.
    app.on('activate', showMainWindow)
    // The files Hoot was asked to open as it started open now.
    openMarkdownFile = (file) => void fileOpener.open(file)
    for (const file of filesToOpen.splice(0)) openMarkdownFile(file)
    void tools.detect()
    worktreeService.setProjects(projects.list().map((project) => project.root))
    folders.setProjects(projects.list().map((project) => project.root))
    updates.start()
    // Only a packaged Hoot, the one the user runs: a development run beside
    // it would update the same agents, maybe at the same time.
    if (app.isPackaged) agents.startUpdateChecks()
    void remote.start().catch((error: unknown) => {
      console.error('Could not start working with other computers:', error)
    })
    // The network is back after sleep: no need to wait for the next try.
    powerMonitor.on('resume', () => remote.reconnectOffline())
  })
}

/**
 * Starts Hoot without its database, which could not be opened: the window
 * only says why and where the file is, and offers to show it in Finder (File
 * Explorer on Windows) or to quit. Nothing else starts, and the file is left as it is. It shows in the
 * appearance and the language picked in the settings, which cannot be
 * changed until Hoot starts with its database.
 */
function startWithoutDatabase(databasePath: string, error: string): void {
  console.error(`Could not open the database ${databasePath}: ${error}`)
  registerDatabaseErrorIpc({ getWindow, databasePath, message: error, language })
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(buildDatabaseErrorMenu())
    mainWindow = createMainWindow({ reveal: !openInBackground })
    app.on('activate', showMainWindow)
  })
}
