import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { DatabaseSync } from 'node:sqlite'
import {
  app,
  BrowserWindow,
  Menu,
  nativeImage,
  nativeTheme,
  net,
  powerMonitor,
  protocol,
  screen,
  shell as desktop,
} from 'electron'
import { autoUpdater } from 'electron-updater'
import { usableChatAgents } from '../shared/chats'
import { IpcChannel, type SessionCommand, type ToolsState } from '../shared/ipc'
import { defaultAgentLaunchSettings } from '../shared/launch-settings'
import { MODEL_EVENT, MODEL_SWITCH_EVENT, stopsAtRest } from '../shared/hoot-cli'
import { ISSUE_MEDIA_SCHEME } from '../shared/issue-media'
import {
  bareModel,
  catalogModelOf,
  issueAgent,
  openCodeSessionEffort,
  OWN_PROVIDER_IDS,
  providerFormat,
  providerOfOpenCodeId,
  providerOfPiReport,
} from '../shared/providers'
import { startBlockers } from '../shared/start-blockers'
import { toolStatus } from '../shared/tool-status'
import { CODING_TOOL_IDS, getCodingTool, getTool, type CodingToolId } from '../shared/tools'
import {
  WINDOWS_LAYOUT_SWITCH,
  windowControlsArgument,
  windowControlsFor,
} from '../shared/window-controls'
import { systemFolders } from './agents/agent-command'
import { AgentService } from './agents/agent-service'
import { claudeManagedSettingsPath, readClaudeLaunchOptions } from './agents/claude-options'
import { readCodexConfig, readCodexLaunchOptions } from './agents/codex-options'
import { readAntigravityLaunchOptions } from './agents/antigravity'
import { readPiLaunchOptions } from './agents/pi'
import { fetchAgentRelease } from './agents/latest-version'
import { fetchReleases } from './agents/releases'
import { readAgentVersion } from './agents/version'
import { readAppInfo } from './app-info'
import { buildAppMenu, buildDatabaseErrorMenu } from './app-menu'
import { setUpBrowserTabs } from './browser/browser-tabs'
import { ChatManager } from './chats/chat-manager'
import { localChatConversations } from './chats/conversations'
import { DocumentWindows } from './files/document-windows'
import { FileOpener, FileOpenRequests } from './files/file-opener'
import { markdownArguments } from './files/file-places'
import { FileWatcher } from './files/file-watcher'
import { FolderAccess } from './files/folder-access'
import { OutsideFiles } from './files/outside-files'
import { databaseFile, openDatabase } from './database/database'
import { captureBaseEnv, setEnvVariable, type Env } from './env/env'
import { fallbackUtf8Locale, type TerminalEnvOptions } from './env/session-env'
import { gitEnvironment } from './git/git'
import { HootServer } from './hoot-cli/hoot-server'
import { hootCliSetup } from './hoot-cli/setup'
import { registerDatabaseErrorIpc, registerIpc } from './ipc'
import {
  givenIssueMedia,
  issueMediaFolder,
  IssueMediaStore,
  writtenIssueMedia,
} from './issues/issue-media'
import { ISSUE_MEDIA_PRIVILEGES, issueMediaResponse } from './issues/issue-media-protocol'
import { IssueStore } from './issues/issue-store'
import { WorkQueue } from './issues/work-queue'
import { completeIssue } from './issues/worktree-outcomes'
import { addProjectWithFirstCommit, inspectAddProject } from './projects/add-project'
import { ProjectFolders } from './projects/project-folders'
import { ProjectStore } from './projects/project-store'
import { RemoteService } from './remote/remote-service'
import { claudeConfigDirectory, claudeUserVariables } from './providers/claude-config'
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
import { ChatMediaStore } from './issue-chat/chat-media'
import { AntigravityIssueWriter } from './issue-chat/antigravity-writer'
import { ClaudeIssueWriter } from './issue-chat/claude-writer'
import { CodexIssueWriter } from './issue-chat/codex-writer'
import {
  IssueWriter,
  issueWriterConfig,
  issueWriterEnv,
  prepareIssueWriterHome,
} from './issue-chat/issue-writer'
import { ISSUE_WRITER_PROMPT, issueWriterInstructions } from './issue-chat/issue-writer-protocol'
import { PiIssueWriter } from './issue-chat/pi-writer'
import { IssueWriters } from './issue-chat/writers'
import { ModelsDev } from './providers/models-dev'
import { ProviderService } from './providers/provider-service'
import { ProviderStore } from './providers/provider-store'
import { otherProtocolHostRuns, ptyHostSocketPath, ptyHostStatePath } from './pty/address'
import {
  daemonRuntimeKey,
  prepareDaemonRuntime,
  pruneStaleDaemonRuntimes,
  type DaemonRuntime,
} from './pty/daemon-runtime'
import { PtyHostClient } from './pty/pty-host-client'
import { QuitGuard } from './quit-guard'
import { RoutineStore } from './routines/routine-store'
import {
  agentCommandOf,
  noSelfUpdateEnv,
  resolveLaunch,
  type AgentLaunch,
  type ChatLaunch,
} from './session/launch'
import { agentSkillsFolder, antigravityHooksFolder } from './session/antigravity-hooks'
import {
  ClaudeCodePlugin,
  claudeCodePluginCopies,
  claudeCodePluginFolder,
  infoBarFilePath,
  readInfoBarReport,
  runForOutput,
} from './session/claude-code-plugin'
import { openCodePluginFolder } from './session/opencode-plugin'
import { piExtensionFile } from './session/pi-extension'
import { SessionError, SessionManager } from './session/session-manager'
import { builtInSkills, SessionSkills } from './session/session-skills'
import { SessionStartRequests } from './session/session-starts'
import { BrowserPages } from './browser/browser-pages'
import { AgentFollowStore } from './settings/agent-follow-store'
import { AppearanceStore } from './settings/appearance-store'
import { BackgroundNoticeStore } from './settings/background-notice-store'
import { AutoStartStore } from './settings/auto-start-store'
import { BuiltinsStore } from './settings/builtins-store'
import { FilePanelStore } from './settings/file-panel-store'
import { LaunchSettingsStore } from './settings/launch-settings-store'
import { SidebarStateStore } from './settings/sidebar-state-store'
import { commandProgram } from './tools/command-program'
import { defaultShell } from './tools/default-shell'
import { findCommand } from './tools/find-command'
import { ToolService } from './tools/tool-service'
import { UpdateService } from './updates/update-service'
import { systemMemory } from './usage/system-memory'
import { windowBackground } from './window-colors'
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
// Before the app is ready, as Electron asks: the pictures and videos of issues.
protocol.registerSchemesAsPrivileged([ISSUE_MEDIA_PRIVILEGES])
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

/** What of Hoot's a session runs, and the key of the staged runtime it is in, if any. */
interface SessionResources {
  key: string | null
  hootCli: typeof baseHootCli
  openCodePlugin: string
  piExtension: string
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
/** The prompts and skills Hoot comes with, as the user has them. */
const builtins = new BuiltinsStore(app.getPath('userData'), {
  prompts: { 'issue-writer': ISSUE_WRITER_PROMPT, merge: MERGE_PROMPT },
  skills: builtInSkills(agentSkillsFolder(baseAntigravityHooks)),
})
/** The files outside the projects' folders that the user opened by their paths. */
const outsideFiles = new OutsideFiles()
/** The open files and expanded folders of the file panel, which it follows. */
const fileWatcher = new FileWatcher({
  locate: (folder, entry) => outsideFiles.locate(folder, entry),
})

/** The windows of Markdown files outside the projects' folders, once the database is open. */
let documentWindows: DocumentWindows | null = null
/** The files the window is to open in tabs of their folders, once the database is open. */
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
 * Where the Tasks page's chat keeps what is its own: its server of
 * OpenCode's home, the folders its agents work in, the files its runs of
 * other harnesses start with, Pi's conversations, Codex's on providers of
 * the user's, and its copies.
 */
const issueChatFolder = path.join(app.getPath('userData'), 'issue-chat')
const issueChatHome = path.join(issueChatFolder, 'home')
/** What the chat's agent is told, whichever harness runs it, as the user has it now. */
const writerInstructions = () => issueWriterInstructions(builtins.prompt('issue-writer'))
/**
 * The server of OpenCode's the Tasks page's chat runs its agent on, with
 * a home of its own (see `issueWriterEnv`), the agent's configuration and
 * the user's providers, as Hoot's own servers take them.
 */
const issueChatServers = new OpenCodeServers({
  configFile: path.join(issueChatFolder, 'opencode.json'),
  config: () => ({
    ...issueWriterConfig(writerInstructions()),
    ...hootOpenCodeConfig(providerService?.getState().providers ?? [], modelsDev.catalogs()),
  }),
  stateFile: path.join(issueChatFolder, 'servers.json'),
  cwd: issueChatHome,
  launcher: async () => (await daemonRuntime()).stagedResources?.node ?? process.execPath,
})
/**
 * The chat's agent, on the OpenCode its sessions run (see `agentCommandOf`),
 * found again whenever its server is started.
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
 * How the chat's runs of an agent other than OpenCode's run its harness: the
 * copy its sessions run (see `agentCommandOf`), found again for each turn,
 * once no update replaces its files, as the program that runs it (see
 * `commandProgram`), with the login shell's environment, its own updater
 * off where Hoot keeps it up to date, as in its sessions (see
 * `noSelfUpdateEnv`); with the command itself, as Codex's catalog support
 * is read for it (see `codexCatalogSupport`).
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
 * The chat's agents where one of another harness writes the issues, each
 * run as its sessions run it (see `issueWriterCommand`): Claude Code's,
 * Codex's and Pi's in the same folder as OpenCode's, Antigravity CLI's in
 * one of its own, which holds the file of its agent.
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
/** The chat's agent of each harness, of which the one the user picked writes each turn. */
const issueWriters = new IssueWriters({
  opencode: issueWriter,
  claude: claudeIssueWriter,
  codex: codexIssueWriter,
  pi: piIssueWriter,
  antigravity: antigravityIssueWriter,
})
/** A thumbnail of a file as Finder shows one, which Quick Look makes (see `ChatMediaStore.thumbnail`). */
async function quickLookThumbnail(file: string): Promise<string | null> {
  const image = await nativeImage.createThumbnailFromPath(file, { width: 352, height: 352 })
  return image.isEmpty() ? null : image.toDataURL()
}
// Elsewhere, attached files show their kinds' icons.
const chatMedia = new ChatMediaStore(
  path.join(issueChatFolder, 'media'),
  process.platform === 'darwin' ? quickLookThumbnail : null,
)

/** Stops the chat's agent and its server of OpenCode, as Hoot quits or OpenCode is replaced. */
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
  resolveLaunch: async (toolId, cwd, issue, givenChat, agent, sessionId) => {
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
        catalogs: () => modelsDev.catalogs(),
        codexCatalogSupport,
        codexNamesCatalog: async (env) => (await readCodexConfig(env, os.homedir())).hasCatalog,
        settingsFolder: sessionSettingsFolder,
        hoot: { ...resources.hootCli, sessionId },
        claudeCodePlugin: (env) => claudeCodePlugin.folderFor(env, resources.skills),
        openCodePlugin: resources.openCodePlugin,
        piExtension: resources.piExtension,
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
      `Could not start OpenCode: ${error instanceof Error ? error.message : String(error)}`,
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
      `Could not start OpenCode's conversation: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  const chatId = sessions.chatIdOf(sessionId) ?? sessions.savedSessionIdOf(sessionId)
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
    return readCodexLaunchOptions({ command, env, home: os.homedir() })
  },
})

let mainWindow: BrowserWindow | null = null
const getWindow = () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null)

/** Answers hoot in the sessions, once the database is open. */
let hootServer: HootServer | null = null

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
      ? autoUpdater
      : null,
  restart: (install) => quitGuard.restartToUpdate(install),
})
// Should restarting into the update fail, Hoot keeps running, and installs
// and updates of agents, stopped for the restart, can run again.
updates.on('failed', () => quitGuard.updateFailed())

// Only said on Windows, where PATH is what it was when Hoot started: there is
// no login shell to read it from again, so a git installed since is found
// once Hoot starts again.
const GIT_NOT_FOUND =
  'Git was not found on PATH. Install it from https://git-scm.com, then restart Hoot.'

/**
 * Where git is: on PATH, as the login shell or Hoot itself has it, or else
 * /usr/bin/git, which macOS always has. Windows has no such place: `null`
 * when it is not on PATH there.
 */
async function gitExecutable(): Promise<string | null> {
  const login = await tools.getLoginEnvironment()
  return (
    (await findCommand('git', login.env)) ??
    (await findCommand('git', baseEnv)) ??
    (process.platform === 'win32' ? null : '/usr/bin/git')
  )
}

/** The worktrees of the projects in the list; started with the database, which keeps their names. */
let worktrees: WorktreeService | null = null

/** The own folders of the projects in the list, followed once the database is open. */
let projectFolders: ProjectFolders | null = null

/** How to run git for the projects: where it is, and the login shell environment it gets. */
async function projectGit(): Promise<{ git: string; env: ReturnType<typeof gitEnvironment> }> {
  const git = await gitExecutable()
  if (git === null) throw new Error(GIT_NOT_FOUND)
  return { git, env: gitEnvironment((await tools.getLoginEnvironment()).env) }
}

/** Opens the main window; `reveal` shows it once its first paint is ready. */
function createMainWindow(options: { reveal: boolean }): BrowserWindow {
  const window = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 720,
    minHeight: 480,
    title: 'Hoot',
    // No title bar: the page takes the whole window. The traffic lights
    // (x 15–75, y 16–30) sit in the middle of the page's 46px top row, which
    // leaves them room. On Windows, the page draws the minimize, maximize and
    // close buttons at the right end of the row, and a window without a title
    // bar has no menu bar either.
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 15, y: 16 },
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
  setUpBrowserTabs(window, path.join(import.meta.dirname, '../browser-preload/index.cjs'))
  // A window that is never shown still renders, so unattended runs can use it.
  if (options.reveal) window.once('ready-to-show', () => window.show())
  window.on('close', (event) => {
    quitGuard.intercept(event)
    // Hoot keeps running, and its document windows ask before they close.
    if (event.defaultPrevented) documentWindows?.setQuitting(false)
  })
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
    fileOpenRequests?.reset()
    // Closing it quits Hoot, as when it is the only window.
    if (documentWindows?.any) app.quit()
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

// The windows' colors follow the appearance in effect, also when macOS
// changes its appearance while Hoot follows it: their backgrounds.
nativeTheme.on('updated', () => {
  const background = windowBackground(nativeTheme.shouldUseDarkColors)
  getWindow()?.setBackgroundColor(background)
  for (const window of documentWindows?.windows() ?? []) window.setBackgroundColor(background)
})

/** How far a document window opens from the one before it, right and down, as macOS cascades. */
const DOCUMENT_WINDOW_CASCADE = 22

/**
 * Opens the window of a Markdown file outside the projects' folders and
 * worktrees, `file` being its full path; it shows once its first paint is
 * ready, cascading from `near`, the document window opened before it. Like
 * the main window, it has no title bar: its page shows the file's name and
 * the button that shows the file's source or its preview in its top row,
 * where the traffic lights sit (on Windows, the page draws the window's
 * buttons at the row's right end).
 */
function createDocumentWindow(file: string, near: BrowserWindow | null): BrowserWindow {
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const bounds = near?.getBounds()
  const window = new BrowserWindow({
    width: Math.min(880, area.width),
    height: Math.min(900, area.height),
    ...(bounds && {
      x: bounds.x + DOCUMENT_WINDOW_CASCADE,
      y: bounds.y + DOCUMENT_WINDOW_CASCADE,
    }),
    minWidth: 400,
    minHeight: 300,
    title: path.basename(file),
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 15, y: 16 },
    show: false,
    backgroundColor: windowBackground(nativeTheme.shouldUseDarkColors),
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      additionalArguments: [
        ...(testHooks ? ['--hoot-test-hooks'] : []),
        windowControlsArgument(windowControls),
      ],
    },
  })
  // macOS knows the file the window shows, as it knows a document window's.
  if (process.platform === 'darwin') window.setRepresentedFilename(file)
  if (!openInBackground) window.once('ready-to-show', () => window.show())
  window.on('focus', () => window.webContents.send(IpcChannel.windowFocusChanged, true))
  window.on('blur', () => window.webContents.send(IpcChannel.windowFocusChanged, false))
  window.on('enter-full-screen', () => window.webContents.send(IpcChannel.fullScreenChanged, true))
  window.on('leave-full-screen', () => window.webContents.send(IpcChannel.fullScreenChanged, false))
  window.on('maximize', () => window.webContents.send(IpcChannel.windowMaximizedChanged, true))
  window.on('unmaximize', () => window.webContents.send(IpcChannel.windowMaximizedChanged, false))
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  if (devServerUrl) void window.loadURL(new URL('document.html', devServerUrl).href)
  else void window.loadFile(path.join(import.meta.dirname, '../../dist/document.html'))
  return window
}

/**
 * What tells two paths of one file apart from two files, for its document
 * window: its real path, in lowercase on Windows, whose file names are the
 * same whatever their case.
 */
function documentKey(file: string): string {
  let real: string
  try {
    real = fs.realpathSync.native(file)
  } catch {
    real = path.resolve(file)
  }
  return process.platform === 'win32' ? real.toLowerCase() : real
}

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
  // started to open files, as Windows starts it, it opens them instead, each
  // where it goes.
  app.on('second-instance', (_event, argv, workingDirectory) => {
    const files = markdownArguments(argv.slice(1), workingDirectory)
    for (const file of files) requestOpen(file)
    if (files.length === 0 && !argv.includes('--background')) showMainWindow()
  })

  app.on('before-quit', (event) => quitGuard.intercept(event))
  // Unless Hoot keeps running, its document windows close without waiting
  // for their pages, which save what they hold as they go.
  app.on('before-quit', (event) => documentWindows?.setQuitting(!event.defaultPrevented))
  app.on('window-all-closed', () => app.quit())

  // Normal quit and update restarts detach from the background pty host so
  // running sessions continue uninterrupted. Only an explicit "End All
  // Sessions and Quit" ends sessions and shuts down the host.
  let shutDown = false
  app.on('will-quit', (event) => {
    if (shutDown) return
    event.preventDefault()
    worktrees?.dispose()
    projectFolders?.dispose()
    fileWatcher.dispose()
    documentWindows?.dispose()
    const shutdown = (async () => {
      // Also when Hoot quits without asking, as on SIGTERM.
      await agents.stopAll()
      // Its conversation is the window's, which goes on with a new server.
      await stopIssueChat()
      issueWriters.close()
      // hoot then says that Hoot is not running (hook events fall back to the daemon).
      await hootServer?.stop()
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

/** Starts Hoot with its projects, sessions and issues. */
function startWithDatabase(database: DatabaseSync): void {
  const projects = new ProjectStore(database)
  const issues = new IssueStore(database)
  const workQueue = new WorkQueue(database, issues)
  // Tidied once the window has read what it keeps besides issues (see `tidyIssueMedia`).
  const issueMedia = new IssueMediaStore(issueMediaFolder(app.getPath('userData')))
  const routines = new RoutineStore(database)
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
    // The folder of a deleted chat goes where the user can still find it.
    trash: (folder) => desktop.trashItem(folder),
  })
  chatManager = chats
  // What an earlier Hoot kept for its coding tools, before agents, goes.
  launchSettings.dropLegacy()
  // Each harness a detection finds installed gets the agent of its own
  // models, which Hoot makes turned off; the user makes every other agent.
  const makeOwnAgents = (state: ToolsState) => {
    if (state.detecting) return
    providers.ensureOwnAgents(
      CODING_TOOL_IDS.filter((id) => state.tools.some((tool) => tool.id === id && tool.available)),
    )
  }
  tools.on('changed', makeOwnAgents)
  makeOwnAgents(tools.getState())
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
  // So do they take the user's skills, and the chat's server its agent's prompt.
  builtins.on('changed', writeOpenCodeConfig)
  // A deleted default agent leaves none: the first usable agent stands in.
  providers.on('removed', (id) => {
    if (launchSettings.all().defaultAgent === id) launchSettings.setDefaultAgent(null)
  })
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
    deleteFolder: (folder) =>
      deleteFolderApart(path.join(import.meta.dirname, '../deleter/index.js'), folder),
  })
  worktrees = worktreeService
  const folders = new ProjectFolders({ gitContext: projectGit })
  projectFolders = folders
  // A worktree that is gone is cleaned up once the last of its open sessions closes.
  sessions.on('closed', (session) => {
    if (session.chatId === null && session.worktreePath !== null) {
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
  // after that, the worktree is checked, and once nothing of it is left
  // unmerged, the issue it was for is done. The worktree stays.
  const worktreeMerges = new WorktreeMerges({
    savedSessionIdOf: (id) => sessions.savedSessionIdOf(id),
    snapshot: (id) => sessions.getSnapshot(id, true),
    write: (id, data) => sessions.write(id, data, false),
    followStatus: followProgramStatus,
    merged: async (root, worktreePath) => {
      const losses = await worktreeService.losses(root, worktreePath)
      return losses.ok && !losses.losesWork
    },
    completeIssue: (issueId) => completeIssue(issues, issueId),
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
  // Claude Code, Codex, OpenCode or Pi sends a message in, and what an ended
  // process left in the agent's records. Before the sessions of the
  // background pty host are taken in (see `sessionsReady`), so that the
  // events it kept while Hoot was not running reach them too.
  sessions.on('hook-event', (id, report) => {
    const chatId = sessions.chatIdOf(id) ?? sessions.savedSessionIdOf(id)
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
        const runs = chat.model ?? agent?.model ?? null
        if (runs === null || bareModel(runs) !== report.model) {
          chats.setProvider(chat.id, chat.providerId, report.model)
        }
      }
    }
    // A model picked in an OpenCode or Pi session, as with `/models` or
    // `/model`: the session and its chat go on with its provider, when it is
    // one of Hoot's. Pi names a model of its own providers with its provider,
    // as its `--model` takes it.
    if (report.event === MODEL_EVENT && typeof report.provider === 'string') {
      const pi = sessions.toolIdOf(id) === 'pi'
      const providerId = pi
        ? providerOfPiReport(report.provider)
        : providerOfOpenCodeId(report.provider)
      if (providerId === null || providers.provider(providerId) === undefined) return
      const model =
        pi && providerId === OWN_PROVIDER_IDS.pi && typeof report.model === 'string'
          ? `${report.provider}/${report.model}`
          : (report.model ?? null)
      sessions.setProvider(id, providerId)
      if (chatId !== null) chats.setProvider(chatId, providerId, model)
    }
  })
  // The commands that leave a conversation for another, such as `/new`, for
  // the name a chat shows once its agent reports the next one.
  sessions.on('input', (id, data) => {
    const chatId = sessions.chatIdOf(id) ?? sessions.savedSessionIdOf(id)
    if (chatId !== null) chats.typed(chatId, id, data)
  })
  sessions.on('updated', (session) => chats.sessionEnded(session))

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
      const chatId = record.meta.chatId ?? record.meta.savedSessionId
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

  // Only projects in the list are kept collapsed, so that a project added later is expanded.
  sidebar.retainProjects(projects.list().map((project) => project.id))
  const remote = new RemoteService({
    directory: app.getPath('userData'),
    listProjects: () =>
      projects
        .list()
        .map((project) => ({ id: project.id, root: project.root, name: project.name })),
    isLocal: (id) => sessions.knows(id) || chats.get(id) !== undefined,
  })
  remoteService = remote
  // And so are other computers' groups.
  sidebar.retainComputers(remote.getState().computers.map((computer) => computer.id))
  // Files Hoot is asked to open: one of a project's folder or worktree in a
  // tab of the window, a Markdown file elsewhere in a window of its own.
  const requests = new FileOpenRequests((request) => {
    const window = getWindow()
    if (!window || window.webContents.isLoading()) return false
    window.webContents.send(IpcChannel.fileOpenRequested, request)
    return true
  })
  fileOpenRequests = requests
  const documents = new DocumentWindows({
    createWindow: createDocumentWindow,
    fileKey: documentKey,
    present: (window) => {
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    },
  })
  documentWindows = documents
  const fileOpener = new FileOpener({
    // Those of the worktrees once they have been read, as Hoot starts to open a file.
    folders: async () => {
      const listed = await worktreeService.listAll()
      return [
        ...projects.list().map((project) => ({ projectRoot: project.root, worktreePath: null })),
        ...Object.entries(listed).flatMap(([projectRoot, list]) =>
          list
            .filter((worktree) => !worktree.missing)
            .map((worktree) => ({ projectRoot, worktreePath: worktree.path })),
        ),
      ]
    },
    openInWindow: (request) => {
      requests.request(request)
      showMainWindow()
    },
    openDocument: (file) => documents.show(file),
    reveal: (file) => desktop.showItemInFolder(file),
  })
  registerIpc({
    getWindow,
    documents,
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
    routines,
    tools,
    agents,
    launchSettings,
    providers,
    models: modelsDev,
    sidebar,
    remote,
    filePanel,
    autoStart,
    builtins,
    folderAccess: new FolderAccess({
      isProject: (root) => projects.find(root) !== undefined,
      isWorktreeOf: (root, worktreePath) => worktreeService.isWorktreeOf(root, worktreePath),
    }),
    outsideFiles,
    fileWatcher,
    newFileWatcher: () => new FileWatcher(),
    appearance,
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
    worktrees: worktreeService,
    worktreeMerges,
    projectFolders: folders,
    sessionStarts,
    browserPages,
    issueChat: { writers: issueWriters, media: chatMedia },
    inspectProjectFolder: async (directory) => {
      try {
        return await inspectAddProject(directory, await projectGit())
      } catch (error) {
        return {
          kind: 'error',
          message: error instanceof Error ? error.message : String(error),
        }
      }
    },
    initializeProject: async (folder, mode) => {
      try {
        return await addProjectWithFirstCommit(folder, mode, await projectGit())
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        }
      }
    },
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
        issueAgent(
          usableChatAgents(tools.getState(), providers.getState()),
          launchSettings.all().defaultAgent,
        ) !== null,
      ),
    startSession: (issueId, prompt) => sessionStarts.request(issueId, prompt),
    hookEvent: (sessionId, report) => sessions.reportHookEvent(sessionId, report),
    browser: browserPages,
  })
  hootServer.start().catch((error: unknown) => {
    console.error(`Could not listen for hoot on ${baseHootCli.socket}:`, error)
  })

  const sendSessionCommand = (command: SessionCommand) =>
    getWindow()?.webContents.send(IpcChannel.sessionCommand, command)

  /** The document window that has the keyboard focus, if one has it. */
  const documentInFocus = (): BrowserWindow | null => {
    const focused = BrowserWindow.getFocusedWindow()
    return focused !== null && documents.of(focused.webContents) !== undefined ? focused : null
  }
  /**
   * A command of the main window's from the menu bar: while a document
   * window has the focus, one that shows something of the main window's
   * (`shows`) brings the main window forward first, and any other does
   * nothing, as a document has no sessions, panes or sidebar.
   */
  const ofMainWindow =
    (command: () => void, shows = false) =>
    () => {
      if (documentInFocus() !== null) {
        if (!shows) return
        showMainWindow()
      }
      command()
    }

  /**
   * Sets the menu bar, again whenever the sidebar or the file panel is shown
   * or hidden: their items' labels say which.
   */
  const updateApplicationMenu = () =>
    Menu.setApplicationMenu(
      buildAppMenu({
        includeDeveloperItems: Boolean(devServerUrl),
        showAbout: ofMainWindow(
          () => getWindow()?.webContents.send(IpcChannel.showAboutRequested),
          true,
        ),
        showSettings: ofMainWindow(
          () => getWindow()?.webContents.send(IpcChannel.showSettingsRequested),
          true,
        ),
        addProject: ofMainWindow(
          () => getWindow()?.webContents.send(IpcChannel.addProjectRequested),
          true,
        ),
        newChat: ofMainWindow(() => sendSessionCommand('new-chat'), true),
        // A document window closes, once its edits are saved.
        closeSession: () => {
          const document = documentInFocus()
          if (document !== null) documents.requestClose(document.webContents)
          else sendSessionCommand('close-current')
        },
        selectNextSession: ofMainWindow(() => sendSessionCommand('select-next')),
        selectPreviousSession: ofMainWindow(() => sendSessionCommand('select-previous')),
        goBack: ofMainWindow(() => sendSessionCommand('back')),
        goForward: ofMainWindow(() => sendSessionCommand('forward')),
        splitCommand: (command) => ofMainWindow(() => sendSessionCommand(command))(),
        sidebarOpen: sidebar.open,
        toggleSidebar: ofMainWindow(() =>
          getWindow()?.webContents.send(IpcChannel.toggleSidebarRequested),
        ),
        filePanelOpen: filePanel.layout.open,
        toggleFilePanel: ofMainWindow(() =>
          getWindow()?.webContents.send(IpcChannel.toggleFilePanelRequested),
        ),
        quitAndEndSessions: () => quitGuard.quitAndEndSessions(),
      }),
    )

  void app.whenReady().then(() => {
    // This computer's pictures and videos of issues, and those of the computers it connects to.
    protocol.handle(ISSUE_MEDIA_SCHEME, (request) =>
      issueMediaResponse(request, (slot) => {
        if (slot === null) return (...args) => issueMedia.read(...args)
        const there = remote.computers.ofSlot(slot)
        return there === undefined ? null : (...args) => there.readIssueMedia(...args)
      }),
    )
    updateApplicationMenu()
    sidebar.on('changed', updateApplicationMenu)
    filePanel.on('changed', updateApplicationMenu)
    mainWindow = createMainWindow({ reveal: !openInBackground })
    // Clicking the Dock icon shows the window, also after a background start.
    app.on('activate', showMainWindow)
    // The files Hoot was asked to open as it started open now, each where it goes.
    openMarkdownFile = (file) => void fileOpener.open(file, 'markdown')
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
 * appearance picked in the settings, which cannot be changed until Hoot
 * starts with its database.
 */
function startWithoutDatabase(databasePath: string, error: string): void {
  console.error(`Could not open the database ${databasePath}: ${error}`)
  registerDatabaseErrorIpc({ getWindow, databasePath, message: error })
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(buildDatabaseErrorMenu())
    mainWindow = createMainWindow({ reveal: !openInBackground })
    app.on('activate', showMainWindow)
  })
}
