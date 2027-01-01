import { rmSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { quote } from 'shell-quote'
import type { AcpSession, AcpWords } from '../../shared/acp-session'
import { claudeHasChatView, codexHasChatView } from '../../shared/chat-view-versions'
import {
  agentLaunchArguments,
  ANTIGRAVITY_SERVER_ARGUMENTS,
  DEEPSEEK_SERVER_ARGUMENTS,
  extraArgumentKinds,
  GROK_SERVER_ARGUMENTS,
  skipsPermissions,
  YOLO_ARGUMENTS,
} from '../../shared/launch-command'
import type { AgentLaunchSettings } from '../../shared/launch-settings'
import { HOOK_EVENTS, HOOT_ENV, MODEL_SWITCH_EVENT } from '../../shared/hoot-cli'
import { issueFirstMessage, type Issue } from '../../shared/issues'
import {
  agentModels,
  bareModel,
  catalogModelOf,
  CLAUDE_EFFORTS,
  claudeDefaultEffort,
  claudeEffortsOf,
  DEEPSEEK_DEFAULT_MODEL,
  deepSeekModelOf,
  deepSeekRoute,
  namesClaudeModel,
  providerFirstModel,
  reportedProvider,
  type ModelCatalogs,
  type ModelMap,
  type Provider,
} from '../../shared/providers'
import type { OpenCodeAttachment } from '../../shared/pty-protocol'
import {
  getTool,
  type CodingToolDefinition,
  type CodingToolId,
  type ToolId,
} from '../../shared/tools'
import { belowMinimumVersion, minimumVersionText } from '../../shared/agents'
import { messages } from '../../shared/i18n/messages'
import { findAgentCommand } from '../agents/agent-command'
import type { CodexTrust } from '../agents/codex-options'
import { removeEnvVariable, setEnvVariable, type Env } from '../env/env'
import {
  buildSessionEnv,
  type HootCliEnvOptions,
  type TerminalEnvOptions,
} from '../env/session-env'
import { commandProgram, type CommandProgram } from '../tools/command-program'
import { temporaryFolderOf } from './temporary-folder'
import type { SessionShell } from '../tools/default-shell'
import { findCommand } from '../tools/find-command'
import { claudeSessionEnv, claudeSessionModel } from '../providers/claude-config'
import {
  codexDefaultModel,
  codexSessionCatalog,
  type CodexCatalog,
  type CodexCatalogSupport,
} from '../providers/codex-catalog'
import { codexProviderLaunch, tomlString } from '../providers/codex-config'
import type { LoginEnvironment } from '../tools/tool-service'
import { OPENCODE_PASSWORD, type OpenCodeServer } from '../providers/opencode-config'
import { infoBarFilePath } from './claude-code-plugin'
import { codexServerLaunch, codexSocketPath } from './codex-server'
import {
  DEEPSEEK_KEY_ENV,
  DEEPSEEK_YOLO_ENV,
  deepSeekPatch,
  deepSeekPatchFilePath,
  deepSeekProviderRows,
  deepSeekSkillRows,
  type DeepSeekPatchRow,
} from './deepseek-session'
import { OPENCODE_CLI_CONFIG, openCodeCliConfig, openCodeShownFilePath } from './opencode-plugin'
import { buildGrokConfigEnv, GROK_KEY_ENV, prepareGrokHome, type GrokHome } from './grok-session'
import { piProviderFilePath, piSessionProvider, type PiSessionProvider } from './pi-extension'
import { SessionError, type SessionLaunch } from './session-manager'

export interface LaunchContext {
  /** The root of the session's project, where it runs unless it has a worktree. */
  projectRoot: string
  /** The shell that Terminal sessions run, and its arguments (see `defaultShell`). */
  shell: SessionShell
  /** The graphical login session environment Hoot started with. */
  baseEnv: Env
  /** The home folder, where agents' official installers put their commands (see `findAgentCommand`). */
  home: string
  /**
   * Whether the session's agent updates itself: one that does not, as one
   * that stays on a version or that Hoot keeps up to date, starts with its
   * own updater off.
   */
  updatesItself(tool: CodingToolId): boolean
  terminal(): TerminalEnvOptions
  getLoginEnvironment(): Promise<LoginEnvironment>
  /**
   * The version the command of an agent at `command` reports (see
   * `readAgentVersion`), with the environment `env`; `null` where it
   * reports none.
   */
  agentVersion(tool: CodingToolId, command: string, env: Env): Promise<string | null>
  /** How the session's agent starts, as the Agents page has it. */
  launchSettings(tool: CodingToolId): {
    yoloMode: boolean
    agent: AgentLaunchSettings
  }
  /**
   * The provider the session's agent runs on; `null` for the agent's own
   * configuration, as for a chat made before providers.
   */
  provider: Provider | null
  /** The models of its provider the session's agent maps Claude Code's roles to. */
  modelMap: ModelMap
  /**
   * Whether the session's agent leaves to Claude Code each of its roles it
   * does not map (see `leavesRolesToClaude`).
   */
  leavesRoles: boolean
  /**
   * The variables of Claude Code's environment that say which provider it
   * runs on, as its settings for a session in `cwd` and the login shell's
   * environment set them, which a session on another provider unsets (see
   * `claudeSessionEnv`).
   */
  claudeUserVariables(cwd: string): Promise<string[]>
  /** Whether the user's settings of Claude Code for a session in `cwd` say if it shows what the model thinks. */
  claudeUserPicksThoughts(cwd: string): Promise<boolean>
  /** The models of the providers Hoot knows, as models.dev lists them. */
  catalogs(): ModelCatalogs
  /**
   * What Hoot read of the Codex a command runs for the catalogs of its
   * sessions (see `readCodexCatalogSupport`); `null` for a Codex whose
   * sessions get none.
   */
  codexCatalogSupport(command: string, env: Env): Promise<CodexCatalogSupport | null>
  /**
   * Whether the user's configuration of Codex, for the environment `env`,
   * names a catalog of its own (`model_catalog_json`), as a tool that runs
   * Codex on other providers does, which a session on Codex's own sign-in
   * then takes in place of Codex's own.
   */
  codexNamesCatalog(env: Env): Promise<boolean>
  /**
   * Whether the user trusts the first of `folders` that their configuration
   * of Codex, for the environment `env`, says it of (see `readCodexTrust`).
   */
  codexTrust(env: Env, folders: readonly string[]): Promise<CodexTrust | null>
  /**
   * The folder Hoot writes the settings of its Claude Code sessions and the
   * catalogs of its Codex sessions in, a file each.
   */
  settingsFolder: string
  /** What the session's process needs to run hoot, Hoot's command line program. */
  hoot: HootCliEnvOptions
  /**
   * The folder a Claude Code session with the environment `env` loads the
   * plugin Hoot gives Claude Code from (see `claudeCodePluginCopies`);
   * `null` for one that starts without it, as where the organization's
   * managed settings forbid it (see `forbidsPluginFolders`).
   */
  claudeCodePlugin(env: Env): Promise<string | null>
  /** The folder it loads the plugin of the chat view from, as above. */
  claudeCodeChatPlugin(env: Env): Promise<string | null>
  /**
   * The file that names Hoot's chat bridge, over loopback http, for the
   * plugin of the chat view where Claude Code's mods reach no named pipe, as
   * on Windows (see `ChatBridge`); `null` or absent where it uses hoot's
   * socket.
   */
  chatBridgeFile?: string | null
  /** The folder of the plugin Hoot gives OpenCode (see `openCodePluginFolder`). */
  openCodePlugin: string
  /** The file of the extension Hoot gives Pi (see `piExtensionFile`). */
  piExtension: string
  /** The folder of what Hoot gives DeepSeek Harness (see `deepSeekPluginFolder`). */
  deepSeekPlugin: string
  /** Hoot's program for agents that have no terminal of their own (see src/acp), a file for Node.js. */
  acpProgram: string
  /**
   * The folder of the hooks Hoot gives Antigravity CLI, which its sessions
   * take as a folder of their workspace (see `antigravityHooksFolder`).
   */
  antigravityHooks: string
  /**
   * The folder of each skill Hoot gives the session (see `SessionSkills`),
   * for Pi and DeepSeek Harness, which take them by those.
   */
  skills: readonly string[]
  /**
   * The server of Hoot's an OpenCode session connects to (see
   * `OpenCodeServers`), which has the user's providers; `null` for the
   * background service of the user's own OpenCode, as for a chat made before
   * providers.
   */
  openCodeServer: OpenCodeServer | null
}

/**
 * What an agent's session starts with: the agent's launch settings, and the
 * provider it runs on, `null` for the agent's own configuration, as a chat
 * made before providers runs.
 */
export interface AgentLaunch {
  settings: AgentLaunchSettings
  provider: Provider | null
  /** For Claude Code, the models of the provider its agent maps Claude Code's roles to. */
  modelMap?: ModelMap
  /**
   * For Claude Code, whether its agent leaves to Claude Code each role it
   * does not map, by the model the agent runs (see `leavesRolesToClaude`).
   */
  leavesRoles?: boolean
}

/**
 * The conversation a chat's session continues: the id its agent knows it by,
 * and whether it has a conversation to continue, rather than one to start.
 * The id is `null` for a new conversation, whose id the agent picks and Hoot
 * learns later. A conversation to start can have a first message, which the
 * agent is sent as it starts.
 */
export interface ChatLaunch {
  conversationId: string | null
  resume: boolean
  firstMessage?: string
}

/** The file of a session started from an issue, and the branch of its worktree. */
export interface SessionFiles {
  /** The absolute path of the issue's file. */
  issueFile: string
  branch: string
}

/**
 * What a session started from an issue sends Claude Code: the issue's title
 * and description, and the first message, given the issue's file once it is
 * written and the branch of the worktree the session runs in.
 */
export interface SentIssue extends Pick<Issue, 'title' | 'description'> {
  branch: string
  firstMessage(files: SessionFiles): string
}

/**
 * The first message of a session started from an issue, without one of its
 * own: where the issue's file is, and the branch of the worktree made for the
 * issue, in which the agent works on it.
 */
export function plainFirstMessage({ issueFile, branch }: SessionFiles): string {
  return [
    `The issue to work on is in \`${issueFile}\`.`,
    `This is a Git worktree of the project, on the branch \`${branch}\`, made for this issue.`,
  ].join('\n\n')
}

/** The name of the file that holds an issue sent to a session, in the session's own folder. */
const ISSUE_FILE_NAME = 'issue.md'

/**
 * The longest issue message, in UTF-16 code units, sent inline on an agent's
 * command line: well below Windows' command-line limit and Linux's
 * per-argument limit. Longer issues are written to a file in `.hoot/tmp`
 * inside the worktree (see `temporaryFolderOf`) and referenced by path instead.
 */
export const MAX_INLINE_ISSUE_MESSAGE_LENGTH = 16_000

/**
 * Text without its NUL characters: a program's arguments end at the first
 * one, which would silently drop the rest, and a file with one is taken for
 * binary data by many tools.
 */
function withoutNul(text: string): string {
  return text.replaceAll('\0', '')
}

/** Whether a first message gives an agent work: any text but white space, without its NUL characters. */
function givesWork(message: string): boolean {
  return /\S/.test(withoutNul(message))
}

/**
 * What the settings of a Claude Code session on a provider name besides its
 * environment: the model it starts with, and the effort level it starts at
 * while its command picks none.
 */
export interface ClaudeSessionNote {
  /** `''` for the account's default. */
  model: string
  effortLevel: string | null
}

/** How long the user may take to answer in the chat view, in seconds: a day. */
const ASK_TIMEOUT_S = 24 * 60 * 60

/**
 * The settings Hoot adds to every Claude Code session it starts, with
 * `--settings`, on top of the user's own: a hook for each of `HOOK_EVENTS`,
 * which runs hoot's `hook` command, here the command `hoot`, with the hook's
 * input, so that the session's hoot reports the event to Hoot. Each runs in
 * the background, so that it neither delays nor shows anything in Claude
 * Code; it prints nothing and always succeeds, so that it decides nothing.
 * The user's own hooks run as well, and a user who turned off all hooks
 * turns off these too. One for `/model` too (see `MODEL_SWITCH_EVENT`). With
 * an environment, that of the provider the session runs on (see
 * `claudeSessionEnv`), which takes precedence over the user's and the
 * project's settings, and the model and effort level it starts with (see
 * `ClaudeSessionNote`), in place of any those settings save: a model or an
 * effort level the session's command picks takes precedence over these. In a
 * session with a chat view (`chat`), also a hook that waits for the user's
 * answer there to what Claude Code asks, while the terminal asks it too, and,
 * for that to have them, what the model thinks, unless the user said whether
 * to show it: the terminal shows no more of it for that.
 */
export function claudeCodeSettings(
  hoot: string,
  env: Record<string, string> | null = null,
  note: ClaudeSessionNote = { model: '', effortLevel: null },
  chat: { skips: boolean; thoughts: boolean } | null = null,
): Record<string, unknown> {
  const hook = { type: 'command', command: quote([hoot, 'hook']), async: true }
  const asks =
    chat === null
      ? []
      : [
          {
            type: 'command',
            command: quote([hoot, 'ask', ...(chat.skips ? ['--skips'] : [])]),
            timeout: ASK_TIMEOUT_S,
          },
        ]
  return {
    hooks: {
      ...Object.fromEntries(
        [...HOOK_EVENTS, MODEL_SWITCH_EVENT].map((event) => [
          event,
          [{ hooks: event === 'PermissionRequest' ? [hook, ...asks] : [hook] }],
        ]),
      ),
      ...(chat === null
        ? {}
        : {
            PreModelSwitch: [
              {
                hooks: [
                  {
                    type: 'command',
                    command: quote([hoot, 'hook', '--allow', 'PreModelSwitch']),
                    timeout: 30,
                  },
                ],
              },
            ],
          }),
    },
    ...(chat?.thoughts === true && { showThinkingSummaries: true }),
    ...(env === null
      ? {}
      : {
          env,
          model: note.model,
          ...(note.effortLevel === null ? {} : { effortLevel: note.effortLevel }),
        }),
  }
}

/**
 * The file of a Claude Code session's settings (see `claudeCodeSettings`),
 * named after the session in `folder`. Readable by the user alone, as it can
 * hold the provider's key; its launch's cleanup removes it.
 */
export function claudeSettingsFilePath(folder: string, sessionId: string): string {
  return path.join(folder, `${sessionId}.json`)
}

/**
 * The model and effort level the settings of a Claude Code session on a
 * provider name (see `ClaudeSessionNote`): on a provider of the user's, the
 * model it runs, named, as Claude Code otherwise takes its default for one
 * of Claude's and so for a million tokens of context, and while its agent
 * picks no effort level, the one it starts at (see `claudeDefaultEffort`),
 * unless the model is one of Claude's, whose levels Claude Code knows, as it
 * does those of its own model of a role the agent leaves to it; on its
 * subscription, the account's default.
 */
export function claudeProviderNote(
  provider: Provider | null,
  agent: Pick<AgentLaunchSettings, 'model' | 'effort'>,
  modelMap: ModelMap,
  leavesRoles: boolean,
  catalogs: ModelCatalogs,
): ClaudeSessionNote {
  if (provider === null || provider.own !== null) return { model: '', effortLevel: null }
  const runs = claudeSessionModel(provider, agent.model, modelMap, leavesRoles)
  const model = runs ?? ''
  const claudes = runs === null ? leavesRoles : namesClaudeModel(runs)
  if (agent.effort !== null || claudes) return { model, effortLevel: null }
  const levels =
    runs === null ? [] : claudeEffortsOf(catalogModelOf(catalogs, 'claude', provider, runs))
  return { model, effortLevel: claudeDefaultEffort(levels) }
}

/** The model and effort level the settings of a session name (see `claudeProviderNote`). */
function claudeSessionNote(context: LaunchContext, agent: AgentLaunchSettings): ClaudeSessionNote {
  return claudeProviderNote(
    context.provider,
    agent,
    context.modelMap,
    context.leavesRoles,
    context.catalogs(),
  )
}

/**
 * The effort level a Claude Code session starts at where Hoot picks it: the
 * one the last `--effort` of its extra arguments gives, else its agent's,
 * else the one its settings name (see `ClaudeSessionNote`). `null` where
 * Claude Code picks it, and for a value that is none of its levels, which
 * Claude Code ignores.
 */
export function claudeStartEffort(
  agent: AgentLaunchSettings,
  note: ClaudeSessionNote,
): string | null {
  let given: string | undefined
  const args = agent.extraArgs
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index] ?? ''
    if (argument === '--effort') {
      index += 1
      given = args[index] ?? ''
    } else if (argument.startsWith('--effort=')) {
      given = argument.slice('--effort='.length)
    }
  }
  const effort = (given ?? agent.effort ?? note.effortLevel)?.trim().toLowerCase()
  return CLAUDE_EFFORTS.find((level) => level === effort) ?? null
}

/** Writes the settings of a Claude Code session in `cwd` into its file, and returns where that is. */
async function writeClaudeSettings(
  context: LaunchContext,
  cwd: string,
  agent: AgentLaunchSettings,
  note: ClaudeSessionNote,
  chat: { skips: boolean; thoughts: boolean } | null,
): Promise<string> {
  const provider = context.provider
  const env =
    provider === null
      ? null
      : claudeSessionEnv(
          provider,
          { model: agent.model, modelMap: context.modelMap, leavesRoles: context.leavesRoles },
          await context.claudeUserVariables(cwd),
          (id) => catalogModelOf(context.catalogs(), 'claude', provider, id),
        )
  const settings = claudeCodeSettings(path.join(context.hoot.binDirectory, 'hoot'), env, note, chat)
  const file = claudeSettingsFilePath(context.settingsFolder, context.hoot.sessionId)
  try {
    await fs.mkdir(context.settingsFolder, { recursive: true, mode: 0o700 })
    await fs.writeFile(file, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
    await fs.chmod(file, 0o600)
  } catch (error) {
    await fs.rm(file, { force: true }).catch(() => {})
    throw new SessionError(
      messages().sessions.couldNotWriteSettings(
        error instanceof Error ? error.message : String(error),
      ),
    )
  }
  return file
}

/**
 * What turns an agent's own updater off in a session of an agent that does
 * not update itself (see `LaunchContext.updatesItself`): Claude Code's
 * variable, which leaves `claude update` working; OpenCode's; Antigravity
 * CLI's, which takes nothing but `true`; Pi's, which keeps it from saying a
 * newer version is out, as it updates only when told. Codex takes an argument
 * instead (see `CODEX_NO_UPDATE_CHECK`).
 */
const NO_SELF_UPDATE_ENV: Partial<Record<CodingToolId, Record<string, string>>> = {
  claude: { DISABLE_AUTOUPDATER: '1' },
  opencode: { OPENCODE_DISABLE_AUTOUPDATE: '1' },
  antigravity: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
  pi: { PI_SKIP_VERSION_CHECK: '1' },
}

/**
 * The environment, beside the login shell's, in which an agent that does not
 * update itself (see `LaunchContext.updatesItself`) leaves its own updater
 * off, as in its sessions (see `NO_SELF_UPDATE_ENV`): none for Codex, which
 * takes an argument.
 */
export function noSelfUpdateEnv(tool: CodingToolId): Readonly<Record<string, string>> {
  return NO_SELF_UPDATE_ENV[tool] ?? {}
}

/** The arguments that keep Codex from offering to update itself when a session starts. */
const CODEX_NO_UPDATE_CHECK = ['-c', 'check_for_update_on_startup=false']

/**
 * The setting Hoot adds to every Codex session it starts, with `-c`, on top
 * of the user's own: a hook on each message the user submits, which runs
 * hoot's `hook` command, as the command `hoot` the session's PATH finds
 * first, with the hook's input, so that the session's hoot reports the
 * conversation the message went to, and the model it went to. It runs in the
 * background, so that it neither delays nor shows anything in Codex; it
 * prints nothing and always succeeds, so that it decides nothing. Codex runs
 * it once the user trusted it, which Codex asks about the first time, naming
 * it by its status message: a change to any of it, that message included,
 * makes Codex ask again. The user's own hooks run as well, and a user who
 * turned off Codex's hooks turns off this one too.
 */
export const CODEX_HOOK_SETTING =
  'hooks.UserPromptSubmit=[{hooks=[{type="command",command="hoot hook",async=true,' +
  'statusMessage="Let Hoot know which conversation this is"}]}]'

/**
 * The file of a Codex session's catalog, named after the session in
 * `folder`; its launch's cleanup removes it.
 */
export function codexCatalogFilePath(folder: string, sessionId: string): string {
  return path.join(folder, `${sessionId}.codex-models.json`)
}

/**
 * Writes the catalog of a Codex session into its file, and returns where
 * that is. `null` where it cannot be written, as the session runs without
 * one then.
 */
async function writeCodexCatalog(
  context: LaunchContext,
  catalog: CodexCatalog,
): Promise<string | null> {
  const file = codexCatalogFilePath(context.settingsFolder, context.hoot.sessionId)
  try {
    await fs.mkdir(context.settingsFolder, { recursive: true, mode: 0o700 })
    await fs.writeFile(file, JSON.stringify(catalog), { mode: 0o600 })
    return file
  } catch (error) {
    console.error("Could not write the Codex session's catalog:", error)
    await fs.rm(file, { force: true }).catch(() => {})
    return null
  }
}

/**
 * The app server a Codex session gets of its own, for its chat view (see
 * `codexServerLaunch`): its socket, in the settings' folder, as that is the
 * user's alone, and whether the user trusts the session's folder. `null` for
 * a session without one: of a Codex too old for that; on Windows, where
 * Node.js cannot connect to a socket such as Codex listens on; and in a
 * worktree of a repository Codex does not know whether to trust. It asks
 * that then, and attached to a server would note the answer for the worktree
 * alone, so that it asks in the next one again.
 */
async function codexServerOf(
  context: LaunchContext,
  version: string | null,
  cwd: string,
  env: Env,
): Promise<{ socket: string; trust: CodexTrust | null } | null> {
  if (process.platform === 'win32' || !codexHasChatView(version)) return null
  const trust = await context.codexTrust(env, [cwd, context.projectRoot])
  if (trust === null && cwd !== context.projectRoot) return null
  try {
    await fs.mkdir(context.settingsFolder, { recursive: true, mode: 0o700 })
  } catch (error) {
    console.error("Could not make the folder of the Codex session's server:", error)
    return null
  }
  return { socket: codexSocketPath(context.settingsFolder, context.hoot.sessionId), trust }
}

/**
 * Writes the provider a Pi session runs on into its file, readable by its
 * owner alone, as it holds the provider's key, and returns where that is.
 */
async function writePiProvider(context: LaunchContext, given: PiSessionProvider): Promise<string> {
  const file = piProviderFilePath(context.settingsFolder, context.hoot.sessionId)
  try {
    await fs.mkdir(context.settingsFolder, { recursive: true, mode: 0o700 })
    await fs.writeFile(file, JSON.stringify(given), { mode: 0o600 })
    await fs.chmod(file, 0o600)
    return file
  } catch (error) {
    await fs.rm(file, { force: true }).catch(() => {})
    throw new SessionError(
      messages().sessions.couldNotWriteProvider(
        error instanceof Error ? error.message : String(error),
      ),
    )
  }
}

/**
 * Writes the patch of a DeepSeek Harness session's own into its file,
 * readable by its owner alone, as it can hold the provider's key, and returns
 * where that is.
 */
async function writeDeepSeekPatch(
  context: LaunchContext,
  rows: readonly DeepSeekPatchRow[],
): Promise<string> {
  const file = deepSeekPatchFilePath(context.settingsFolder, context.hoot.sessionId)
  try {
    await fs.mkdir(context.settingsFolder, { recursive: true, mode: 0o700 })
    await fs.writeFile(file, JSON.stringify(rows), { mode: 0o600 })
    await fs.chmod(file, 0o600)
    return file
  } catch (error) {
    await fs.rm(file, { force: true }).catch(() => {})
    throw new SessionError(
      messages().sessions.couldNotWriteProvider(
        error instanceof Error ? error.message : String(error),
      ),
    )
  }
}

/** The localized words Hoot's ACP session program shows in its terminal and pickers. */
function acpWords(): AcpWords {
  const { states } = messages().sessions
  const { stopped, compacted, allow, deny, approvePlan, keepPlanning } = messages().chatView
  const { model, effort } = messages().settings.agent
  return {
    starting: states.starting,
    working: states.working,
    stopped,
    compacted,
    allow,
    deny,
    approvePlan,
    keepPlanning,
    model,
    effort,
  }
}

/**
 * What an Antigravity CLI session runs: Hoot's ACP program (see src/acp),
 * which starts `agy acp` over stdio and shows it in the chat view and fallback
 * terminal, by the user's Node.js. It keeps `--add-dir` for Hoot's hooks and
 * skills folder, passes `--dangerously-skip-permissions` while YOLO mode is
 * on, and configures model and thinking level over ACP.
 */
async function antigravityLaunch(
  context: LaunchContext,
  program: CommandProgram,
  env: Env,
  { yoloMode, agent }: { yoloMode: boolean; agent: AgentLaunchSettings },
  chat: ChatLaunch | null,
): Promise<SessionLaunch> {
  const node = await findCommand(process.platform === 'win32' ? 'node.exe' : 'node', env)
  if (node === null) {
    throw new SessionError(messages().agents.programs.nodeNotOnPath(program.file))
  }
  const hookArguments = antigravityArguments(context.antigravityHooks)
  const launchArgs = agentLaunchArguments({
    tool: 'antigravity',
    yoloMode,
    settings: agent,
    hookArguments,
  })
  const session: AcpSession = {
    tool: 'antigravity',
    file: program.file,
    args: [...program.args, ...ANTIGRAVITY_SERVER_ARGUMENTS, ...launchArgs],
    conversation: chat?.resume === true ? chat.conversationId : null,
    provider: null,
    reportedAs: null,
    model: agent.model,
    effort: agent.effort,
    skipsPermissions: skipsPermissions(launchArgs),
    message: chat?.firstMessage === undefined ? null : withoutNul(chat.firstMessage),
    words: acpWords(),
  }
  return {
    file: node,
    args: [context.acpProgram, JSON.stringify(session)],
    env,
    chatView: true,
    ...(chat?.firstMessage !== undefined &&
      givesWork(chat.firstMessage) && { sendsFirstMessage: true }),
  }
}

/**
 * What a Grok Build session runs: Hoot's ACP program (see src/acp), which
 * starts `grok agent --no-leader stdio` and shows it in the chat view and
 * fallback terminal, by the user's Node.js. `agent` options go between
 * `--no-leader` and `stdio`: `--always-approve` while YOLO mode is on, and
 * the user's extra arguments. Model and effort go over ACP, and the session's
 * own updater is off through `GROK_CONFIG` where Hoot keeps it up to date.
 * On a provider of the user's, the session runs with a mirror of the user's
 * Grok Build folder of its own (see `prepareGrokHome`), which its cleanup
 * removes, and with the provider's configuration and key.
 */
/** Whether extra arguments of Grok Build enable always-approve (YOLO) mode on their own. */
function skipsGrokPermissions(args: readonly string[]): boolean {
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index] ?? ''
    if (argument === '--always-approve' || argument === '--yolo') return true
    if (argument === '--permission-mode') {
      if (args[index + 1] === 'bypassPermissions') return true
      index += 1
    } else if (argument === '--permission-mode=bypassPermissions') {
      return true
    }
  }
  return false
}

async function grokLaunch(
  context: LaunchContext,
  program: CommandProgram,
  env: Env,
  { yoloMode, agent }: { yoloMode: boolean; agent: AgentLaunchSettings },
  chat: ChatLaunch | null,
): Promise<SessionLaunch> {
  const node = await findCommand(process.platform === 'win32' ? 'node.exe' : 'node', env)
  if (node === null) {
    throw new SessionError(messages().agents.programs.nodeNotOnPath(program.file))
  }
  removeEnvVariable(env, GROK_KEY_ENV)
  const { provider } = context
  const kinds = extraArgumentKinds('grok', agent.extraArgs)
  const addYolo = yoloMode && !kinds.permission
  const skips = addYolo || skipsGrokPermissions(agent.extraArgs)
  const disableAutoUpdate = !context.updatesItself('grok')
  const args = [
    ...program.args,
    ...GROK_SERVER_ARGUMENTS.slice(0, 2),
    ...(addYolo ? YOLO_ARGUMENTS.grok : []),
    ...agent.extraArgs,
    ...GROK_SERVER_ARGUMENTS.slice(2),
  ]
  let custom: GrokHome | null = null
  let reported: string | null = null
  let model: string | null = agent.model
  if (provider !== null && provider.own === null) {
    const catalogs = context.catalogs()
    const listed = agentModels('grok', provider, catalogs).map(bareModel)
    const wanted = bareModel(agent.model ?? providerFirstModel('grok', provider, catalogs) ?? '')
    const models = [...new Set([...listed, ...(wanted === '' ? [] : [wanted])])]
    const given =
      models.length === 0
        ? null
        : await prepareGrokHome({
            home: context.home,
            env,
            folder: context.settingsFolder,
            sessionId: context.hoot.sessionId,
            provider,
            models,
            model: wanted === '' ? null : wanted,
            catalogs,
            skills: context.skills,
            disableAutoUpdate,
          })
    if (given === null) {
      const { label } = getTool('grok')
      throw new SessionError(messages().agents.cannotRunProvider(label, provider.name))
    }
    custom = given
    reported = reportedProvider(provider)
    model = wanted === '' ? null : wanted
  }
  const session: AcpSession = {
    tool: 'grok',
    file: program.file,
    args,
    conversation: chat?.resume === true ? chat.conversationId : null,
    provider: reported,
    reportedAs: reported,
    model,
    effort: agent.effort,
    skipsPermissions: skips,
    ...(custom !== null && { modelMap: custom.keyByModelId }),
    message: chat?.firstMessage === undefined ? null : withoutNul(chat.firstMessage),
    words: acpWords(),
  }
  let launchEnv = env
  if (custom !== null) {
    launchEnv = custom.env
  } else {
    const skillDirs = [...new Set(context.skills.map((skill) => path.dirname(skill)))]
    if (disableAutoUpdate || skillDirs.length > 0) {
      const config = buildGrokConfigEnv({
        defaultModelKey: null,
        disableAutoUpdate,
        skillDirs,
        existing: env,
      })
      launchEnv = { ...env }
      setEnvVariable(launchEnv, 'GROK_CONFIG', config.GROK_CONFIG)
    }
  }
  return {
    file: node,
    args: [context.acpProgram, JSON.stringify(session)],
    env: launchEnv,
    chatView: true,
    ...(custom !== null && {
      cleanup: () => rmSync(custom.cleanupDir, { recursive: true, force: true }),
      cleanupPaths: [custom.cleanupDir],
    }),
    ...(chat?.firstMessage !== undefined &&
      givesWork(chat.firstMessage) && { sendsFirstMessage: true }),
  }
}

/**
 * What a DeepSeek Harness session runs: Hoot's own program (see src/acp),
 * which starts the harness as a server for the Agent Client Protocol and
 * shows it in the terminal and the chat view, by the user's Node.js, which
 * runs the harness too. The program is given all the session starts with (see
 * `AcpSession`), and the harness Hoot's patch of it (see `deepSeekPatch`),
 * and one of the session's own, with the skills Hoot gives agents and the
 * provider of the user's it runs on (see `deepSeekProviderRows`), which the
 * launch's cleanup removes. While YOLO mode is on, a variable tells the
 * harness (see `DEEPSEEK_YOLO_ENV`).
 */
async function deepSeekLaunch(
  context: LaunchContext,
  program: CommandProgram,
  env: Env,
  { yoloMode, agent }: { yoloMode: boolean; agent: AgentLaunchSettings },
  chat: ChatLaunch | null,
): Promise<SessionLaunch> {
  const node = await findCommand(process.platform === 'win32' ? 'node.exe' : 'node', env)
  if (node === null) {
    throw new SessionError(messages().agents.programs.nodeNotOnPath(program.file))
  }
  const { provider } = context
  const rows = deepSeekSkillRows(context.skills)
  delete env[DEEPSEEK_KEY_ENV]
  let model = deepSeekModelOf(agent.model ?? DEEPSEEK_DEFAULT_MODEL)
  let reportedAs: string | null = null
  if (provider !== null && provider.own === null) {
    const catalogs = context.catalogs()
    const picked = agent.model ?? providerFirstModel('deepseek', provider, catalogs)
    const given = picked === null ? null : deepSeekProviderRows(provider, catalogs, picked)
    if (picked === null || given === null) {
      const { label } = getTool('deepseek')
      throw new SessionError(messages().agents.cannotRunProvider(label, provider.name))
    }
    rows.push(...given)
    env[DEEPSEEK_KEY_ENV] = provider.apiKey
    model = { route: deepSeekRoute(provider), id: bareModel(picked) }
    reportedAs = reportedProvider(provider)
  }
  if (yoloMode) {
    for (const [name, value] of Object.entries(DEEPSEEK_YOLO_ENV)) setEnvVariable(env, name, value)
  }
  const patch = rows.length === 0 ? null : await writeDeepSeekPatch(context, rows)
  const patches = [deepSeekPatch(context.deepSeekPlugin), ...(patch === null ? [] : [patch])]
  const session: AcpSession = {
    tool: 'deepseek',
    file: program.file,
    args: [
      ...program.args,
      ...DEEPSEEK_SERVER_ARGUMENTS,
      ...patches.flatMap((file) => ['--patch', file]),
      ...agentLaunchArguments({ tool: 'deepseek', yoloMode, settings: agent, hookArguments: [] }),
    ],
    conversation: chat?.resume === true ? chat.conversationId : null,
    provider: model.route,
    reportedAs,
    model: model.id,
    effort: agent.effort,
    message: chat?.firstMessage === undefined ? null : withoutNul(chat.firstMessage),
    words: acpWords(),
  }
  return {
    file: node,
    args: [context.acpProgram, JSON.stringify(session)],
    env,
    chatView: true,
    ...(patch !== null && {
      cleanup: () => rmSync(patch, { force: true }),
      cleanupPaths: [patch],
    }),
    ...(chat?.firstMessage !== undefined &&
      givesWork(chat.firstMessage) && { sendsFirstMessage: true }),
  }
}

/**
 * The file of an issue sent to a session: its title as a Markdown heading,
 * and its description, if any, below it.
 */
export function issueFileText(issue: Pick<Issue, 'title' | 'description'>): string {
  const heading = `# ${withoutNul(issue.title)}`
  const description = withoutNul(issue.description)
  return description === '' ? `${heading}\n` : `${heading}\n\n${description}\n`
}

/**
 * The arguments that send an issue to Claude Code, after its own: the issue's
 * title as the session's name, and the first message, which points to the
 * issue's file, without its NUL characters. The folder of the file is in the
 * session's working directory, where Claude Code reads it at any permission
 * level without asking. Each option and its value are one
 * argument, so that a title starting with `-` is still the name, and `--` ends
 * the options, so that a first message starting with `-`, such as one from
 * `hoot session start --prompt-file` that starts with a list, is still the
 * first message and no option.
 */
export function sentIssueArgs(issueFolder: string, issue: SentIssue): string[] {
  return [
    `--name=${withoutNul(issue.title)}`,
    '--',
    withoutNul(
      issue.firstMessage({
        issueFile: path.join(issueFolder, ISSUE_FILE_NAME),
        branch: issue.branch,
      }),
    ),
  ]
}

/**
 * Writes the file of an issue sent to a session in a new folder of the
 * session's own in `.hoot/tmp` of its working directory (see
 * `temporaryFolderOf`), and returns that folder.
 */
async function writeIssueFolder(cwd: string, issue: SentIssue): Promise<string> {
  let folder: string | null = null
  try {
    folder = await fs.mkdtemp(path.join(await temporaryFolderOf(cwd), 'issue-'))
    await fs.writeFile(path.join(folder, ISSUE_FILE_NAME), issueFileText(issue))
    return folder
  } catch (error) {
    if (folder !== null) await fs.rm(folder, { recursive: true, force: true }).catch(() => {})
    throw new SessionError(
      messages().sessions.couldNotWriteIssue(
        error instanceof Error ? error.message : String(error),
      ),
    )
  }
}

/**
 * The first message sent to an agent when an issue is handed to it in a new
 * worktree: its title as a Markdown heading and its description directly when
 * they fit on the command line, or a short message pointing to the issue's
 * file written inside the worktree when they do not.
 */
export async function issueAgentFirstMessage(
  cwd: string,
  issue: Pick<Issue, 'title' | 'description'>,
): Promise<string> {
  const inline = issueFirstMessage(issue)
  if (inline.length <= MAX_INLINE_ISSUE_MESSAGE_LENGTH) return inline
  const folder = await writeIssueFolder(cwd, {
    title: issue.title,
    description: issue.description,
    branch: '',
    firstMessage: () => '',
  })
  const file = path.join(folder, ISSUE_FILE_NAME)
  return `# ${issue.title}\n\nThe full issue is in \`${file}\`.`
}

async function checkFolder(cwd: string): Promise<void> {
  const stats = await fs.stat(cwd).catch(() => null)
  if (!stats?.isDirectory()) {
    throw new SessionError(messages().sessions.folderGone(cwd))
  }
}

/** Whether OpenCode's extra arguments pick the server it runs with: another, or one of its own. */
function picksServer(extraArgs: readonly string[]): boolean {
  return extraArgs.some(
    (argument) =>
      argument === '--server' || argument.startsWith('--server=') || argument === '--standalone',
  )
}

/** The tools whose own command their sessions run: all but Antigravity CLI, DeepSeek Harness and Grok Build (see `antigravityLaunch`, `deepSeekLaunch` and `grokLaunch`). */
type CommandToolId = Exclude<CodingToolId, 'deepseek' | 'antigravity' | 'grok'>

/**
 * The arguments that continue a chat's conversation: Claude Code's
 * `--resume`, OpenCode's `-s`, Codex's `resume` subcommand, and Pi's
 * `--session`. A new conversation starts as any other session does, with an
 * id the agent picks.
 */
export function chatLaunchArguments(
  tool: CommandToolId,
  chat: ChatLaunch | null,
): { before: string[]; after: string[] } {
  if (chat === null || chat.conversationId === null || !chat.resume) {
    return { before: [], after: [] }
  }
  const id = chat.conversationId
  switch (tool) {
    case 'claude':
      return { before: [], after: ['--resume', id] }
    case 'opencode':
      return { before: [], after: ['-s', id] }
    case 'codex':
      return { before: ['resume', id], after: [] }
    case 'pi':
      return { before: [], after: ['--session', id] }
  }
}

/**
 * The arguments that send an agent the first message of a conversation it
 * starts, after all its others, without its NUL characters: for Claude Code,
 * Codex and Pi the message after `--`, which ends the options, so that one
 * starting with `-` is still the message, and for OpenCode the value of its
 * `--prompt`, given with `=`, as one argument. Pi reads an argument starting
 * with `@` as a file to attach, after `--` too, so such a message starts with
 * a space. Each agent sends it as soon as it is ready, without the user typing
 * anything.
 */
export function firstMessageArguments(tool: CommandToolId, message: string): string[] {
  const text = withoutNul(message)
  switch (tool) {
    case 'claude':
    case 'codex':
      return ['--', text]
    case 'opencode':
      return [`--prompt=${text}`]
    case 'pi':
      return ['--', text.startsWith('@') ? ` ${text}` : text]
  }
}

/**
 * The arguments Hoot adds to every Antigravity CLI session: the folder of
 * its hooks, as a folder of the session's workspace, whose hooks Antigravity
 * CLI runs as it runs those of its own folders, without asking whether to
 * trust it.
 */
export function antigravityArguments(hooks: string): string[] {
  return ['--add-dir', hooks]
}

/**
 * The command a session of a coding tool runs: the one found on the login
 * shell PATH, or in a folder its official installer puts it in (see
 * `findAgentCommand`), the installation the Harnesses page shows, once the
 * version it reports, as `version` reads it, is one Hoot works with (see
 * `minimumVersion`); one whose version cannot be read is taken to be. One
 * that is not installed, or is older, fails as a `SessionError` that says to
 * install or update it on the Harnesses page.
 */
export async function agentCommandOf(
  tool: CodingToolDefinition,
  env: Env,
  home: string,
  version: (command: string) => Promise<string | null>,
): Promise<string> {
  const found = await findAgentCommand(tool.id, tool.command, env, home)
  if (!found) {
    throw new SessionError(messages().sessions.notInstalled(tool.label))
  }
  const reported = await version(found)
  if (reported !== null && belowMinimumVersion(tool.id, reported)) {
    throw new SessionError(messages().sessions.tooOld(minimumVersionText(tool.id)))
  }
  return found
}

/**
 * Decides what a session runs in its working directory (the project root, or
 * the root of one of the project's worktrees). A Terminal session runs the
 * default shell with its arguments, as a login shell outside Windows,
 * starting from the same environment a terminal opened from the Dock or the
 * Start menu would give it. A coding tool runs its command directly (see
 * `agentCommandOf`), the installation the Harnesses page shows, once it is new
 * enough for Hoot. On Windows, where the command that npm or pnpm makes is a
 * batch file, the tool runs what that points to instead (see
 * `commandProgram`). It runs with the login shell environment and with the
 * arguments the Agents page shows: the YOLO arguments while YOLO mode is on,
 * the chosen model and effort, and the extra arguments; then the hooks Hoot
 * adds, to Claude Code and to Codex, and, when Claude Code is sent an issue,
 * the arguments that send it, once the issue's files are written; the
 * launch's cleanup removes their folder. Claude Code also gets the plugin
 * Hoot gives it, where it may load one (see `LaunchContext.claudeCodePlugin`),
 * which writes what the session's info bar shows to a file its environment
 * names, as it does the effort level the session starts at where Hoot picks
 * one (see `claudeStartEffort`); the cleanup removes that file too; and one
 * that is new enough, the plugin of the chat view (see `claudeHasChatView`).
 * Codex also runs without its shared background server, but one that is new
 * enough with a server of its own, for the chat view (see
 * `codexServerOf`), and on a provider of the user's, with a catalog of
 * the provider's models (see `codexSessionCatalog`).
 * Antigravity CLI gets the folder of Hoot's hooks (see `antigravityArguments`).
 * Pi gets Hoot's extension, and on a provider of the user's the file of that
 * provider, which the cleanup removes (see `PiSessionProvider`). DeepSeek
 * Harness is run by a program of Hoot's own (see `deepSeekLaunch`). OpenCode gets
 * Hoot's plugin instead, in its environment (see `openCodeCliConfig`), with no
 * argument for it, and connects to Hoot's server of OpenCode where it is given
 * one, with its password in its environment, unless its extra arguments pick a
 * server of their own; else to its background service. On Hoot's server, it
 * also has a chat view (see `OpenCodeChats`). A chat's session also
 * gets the arguments that continue its conversation, and those that send the
 * first message of one it starts with one. The launch tells whether the agent
 * is sent a first message that gives it work, an issue's or a scheduled task's.
 * Either environment also has what hoot needs to run in the session.
 */
export async function resolveLaunch(
  context: LaunchContext,
  toolId: ToolId,
  cwd: string,
  issue: SentIssue | null = null,
  chat: ChatLaunch | null = null,
): Promise<SessionLaunch> {
  const tool = getTool(toolId)
  if (issue !== null && tool.id !== 'claude') {
    throw new SessionError(messages().sessions.noIssueTo(tool.label))
  }
  if (tool.command === null) {
    await checkFolder(cwd)
    return {
      file: context.shell.file,
      args: [...context.shell.args],
      env: buildSessionEnv(context.baseEnv, {
        ...context.terminal(),
        cwd,
        hoot: context.hoot,
      }),
    }
  }

  // Read when the session starts: changing a setting later does not change
  // this session, even while it waits for the login shell environment.
  const launch = context.launchSettings(tool.id)
  await checkFolder(cwd)
  const login = await context.getLoginEnvironment()
  const found = await agentCommandOf(tool, login.env, context.home, (command) =>
    context.agentVersion(tool.id, command, login.env),
  )
  const program = await commandProgram(found, login.env).catch((error: unknown) => {
    throw new SessionError(
      messages().sessions.couldNotStartBecause(
        tool.label,
        error instanceof Error ? error.message : String(error),
      ),
    )
  })
  const env = buildSessionEnv(login.env, {
    ...context.terminal(),
    cwd,
    hoot: context.hoot,
  })
  const ownUpdates = context.updatesItself(tool.id)
  for (const [name, value] of Object.entries(
    ownUpdates ? {} : (NO_SELF_UPDATE_ENV[tool.id] ?? {}),
  )) {
    setEnvVariable(env, name, value)
  }
  if (tool.id === 'deepseek') return deepSeekLaunch(context, program, env, launch, chat)
  if (tool.id === 'antigravity') return antigravityLaunch(context, program, env, launch, chat)
  if (tool.id === 'grok') return grokLaunch(context, program, env, launch, chat)
  if (tool.id === 'opencode') {
    const settings = await openCodeCliConfig({
      env: login.env,
      cwd,
      plugin: context.openCodePlugin,
    })
    setEnvVariable(env, OPENCODE_CLI_CONFIG, settings)
    env[HOOT_ENV.openCodePlugin] = '1'
    delete env[HOOT_ENV.openCodeShown]
  }
  const chatArguments = chatLaunchArguments(tool.id, chat)
  let agent = launch.agent
  /** The agent's arguments that go before all others: Codex's `--no-daemon`, OpenCode's `--server`. */
  let leadingArguments: string[] = []
  /** The server of Hoot's an OpenCode session is attached to, and the file its plugin writes for the chat view. */
  let openCodeServer: OpenCodeAttachment | null = null
  let shownFile: string | null = null
  const server = tool.id === 'opencode' ? context.openCodeServer : null
  if (server !== null && !picksServer(agent.extraArgs)) {
    leadingArguments = ['--server', server.url]
    setEnvVariable(env, OPENCODE_PASSWORD, server.password)
    openCodeServer = { ...server, conversation: chat?.conversationId ?? null }
    shownFile = openCodeShownFilePath(context.settingsFolder, context.hoot.sessionId)
    env[HOOT_ENV.openCodeShown] = shownFile
    await fs
      .mkdir(context.settingsFolder, { recursive: true, mode: 0o700 })
      .catch((error: unknown) =>
        console.error("Could not make the folder of the OpenCode session's chat view:", error),
      )
  }
  /** The arguments that run Codex on the session's provider. */
  let providerArguments: string[] = []
  let hookArguments: string[] = []
  /**
   * The file of a Claude Code session's settings, or of a Codex session's
   * catalog, which its cleanup removes.
   */
  let settingsFile: string | null = null
  /** The file Hoot's plugin writes what a Claude Code session's info bar shows to. */
  let infoBarFile: string | null = null
  /** The app server a Codex session gets of its own. */
  let codexServer: Awaited<ReturnType<typeof codexServerOf>> = null
  if (tool.id === 'claude') {
    const plugin = await context.claudeCodePlugin(login.env)
    const chatPlugin =
      plugin !== null && claudeHasChatView(await context.agentVersion(tool.id, found, login.env))
        ? await context.claudeCodeChatPlugin(login.env)
        : null
    const own = agentLaunchArguments({
      tool: tool.id,
      yoloMode: launch.yoloMode,
      settings: agent,
      hookArguments: [],
    })
    const note = claudeSessionNote(context, agent)
    settingsFile = await writeClaudeSettings(
      context,
      cwd,
      agent,
      note,
      chatPlugin === null
        ? null
        : {
            skips: skipsPermissions(own),
            thoughts: !(await context.claudeUserPicksThoughts(cwd)),
          },
    )
    hookArguments = ['--settings', settingsFile]
    // Not ones inherited from another session's, as by a Hoot run from it.
    delete env[HOOT_ENV.infoBarFile]
    delete env[HOOT_ENV.infoBarEffort]
    delete env[HOOT_ENV.chatBridge]
    if (plugin !== null) {
      infoBarFile = infoBarFilePath(context.settingsFolder, context.hoot.sessionId)
      hookArguments = [...hookArguments, '--plugin-dir', plugin]
      if (chatPlugin !== null) hookArguments = [...hookArguments, '--plugin-dir', chatPlugin]
      if (chatPlugin !== null && context.chatBridgeFile != null) {
        env[HOOT_ENV.chatBridge] = context.chatBridgeFile
      }
      env[HOOT_ENV.infoBarFile] = infoBarFile
      const effort = claudeStartEffort(agent, note)
      if (effort !== null) env[HOOT_ENV.infoBarEffort] = effort
    }
  } else if (tool.id === 'codex') {
    // Codex runs on the session's provider by its own arguments and a
    // variable that holds the key, with a model and an effort level too.
    // On a provider of the user's, with a catalog of its models; on Codex's
    // own sign-in, where the user's configuration names a catalog of its
    // own, with Codex's own in its place, and while the agent names no
    // model, with the one Codex starts with on it, not the configuration's.
    const provider = context.provider
    if (provider !== null) {
      const catalogs = context.catalogs()
      const codex = codexProviderLaunch(provider, agent.model, agent.effort, catalogs)
      agent = { ...agent, model: codex.model, effort: codex.effort }
      providerArguments = codex.args
      for (const [name, value] of Object.entries(codex.env)) setEnvVariable(env, name, value)
      const replaces = provider.own === null || (await context.codexNamesCatalog(login.env))
      const support = replaces ? await context.codexCatalogSupport(found, login.env) : null
      if (support !== null) {
        if (provider.own === null) {
          const catalog = codexSessionCatalog({
            models: agentModels('codex', provider, catalogs),
            model: codex.model,
            catalogModel: (id) => catalogModelOf(catalogs, 'codex', provider, id),
            own: support.own,
          })
          settingsFile = await writeCodexCatalog(context, catalog)
        } else {
          settingsFile = await writeCodexCatalog(context, { models: support.own })
          agent = { ...agent, model: agent.model ?? codexDefaultModel(support.own) }
        }
        if (settingsFile !== null) {
          providerArguments = [
            ...providerArguments,
            '-c',
            `model_catalog_json=${tomlString(settingsFile)}`,
          ]
        }
      }
    }
    // Without its shared background server, which the settings Hoot gives it
    // with `-c` keep it from anyway: it then does not warn of them as each
    // session starts.
    if (!agent.extraArgs.includes('--no-daemon')) leadingArguments = ['--no-daemon']
    hookArguments = ['-c', CODEX_HOOK_SETTING]
    if (!ownUpdates) providerArguments = [...providerArguments, ...CODEX_NO_UPDATE_CHECK]
    const version = await context.agentVersion(tool.id, found, login.env)
    codexServer = await codexServerOf(context, version, cwd, login.env)
  } else if (tool.id === 'pi') {
    // Pi runs a provider of the user's by Hoot's extension, which registers
    // it from a file the session's environment names, under the name the
    // session's model is picked by; on its own providers, with no file. It
    // is given the skills Hoot gives agents, beside the user's own.
    hookArguments = [
      '-e',
      context.piExtension,
      ...context.skills.flatMap((skill) => ['--skill', skill]),
    ]
    delete env[HOOT_ENV.piProvider]
    const provider = context.provider
    if (provider !== null && provider.own === null) {
      const model = agent.model ?? providerFirstModel('pi', provider, context.catalogs())
      const given = model === null ? null : piSessionProvider(provider, context.catalogs(), model)
      if (model === null || given === null) {
        throw new SessionError(messages().agents.cannotRunProvider(tool.label, provider.name))
      }
      settingsFile = await writePiProvider(context, given)
      env[HOOT_ENV.piProvider] = settingsFile
      agent = { ...agent, model: `${given.name}/${bareModel(model)}` }
    }
  }
  const options = [
    ...providerArguments,
    ...agentLaunchArguments({
      tool: tool.id,
      yoloMode: launch.yoloMode,
      settings: agent,
      hookArguments,
    }),
  ]
  const message =
    chat?.firstMessage === undefined ? [] : firstMessageArguments(tool.id, chat.firstMessage)
  const args = [
    ...program.args,
    ...chatArguments.before,
    ...leadingArguments,
    ...options,
    ...chatArguments.after,
    ...message,
  ]
  const codex =
    codexServer === null
      ? null
      : codexServerLaunch(
          {
            program,
            resume: chatArguments.before,
            options,
            message,
            cwd,
            trust: codexServer.trust,
          },
          codexServer.socket,
        )
  /** What the launch's cleanup removes, which the pty host removes too where Hoot is not running. */
  const settingsPaths = [settingsFile, infoBarFile, shownFile, codex?.server.socket ?? null].filter(
    (target) => target !== null,
  )
  const removeSettings = () => {
    for (const target of settingsPaths) rmSync(target, { force: true })
  }
  if (issue === null) {
    return {
      file: codex?.file ?? program.file,
      args: codex?.args ?? args,
      env,
      ...(codex !== null && { codexServer: codex.server }),
      ...(openCodeServer !== null && { openCodeServer }),
      ...(tool.id === 'pi' && { chatView: true }),
      ...(settingsPaths.length === 0
        ? {}
        : { cleanup: removeSettings, cleanupPaths: settingsPaths }),
      ...(chat?.firstMessage !== undefined &&
        givesWork(chat.firstMessage) && { sendsFirstMessage: true }),
    }
  }
  // Written last, so that a launch that fails leaves no folder of its own behind.
  let issueFolder: string
  try {
    issueFolder = await writeIssueFolder(cwd, issue)
  } catch (error) {
    removeSettings()
    throw error
  }
  const sent = sentIssueArgs(issueFolder, issue)
  return {
    file: program.file,
    args: [...args, ...sent],
    env,
    cleanupPaths: [...settingsPaths, issueFolder],
    cleanup: () => {
      removeSettings()
      rmSync(issueFolder, { recursive: true, force: true })
    },
    // The first message comes last (see `sentIssueArgs`).
    ...(givesWork(sent.at(-1) ?? '') && { sendsFirstMessage: true }),
  }
}
