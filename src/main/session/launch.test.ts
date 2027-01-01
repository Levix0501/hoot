import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { quote } from 'shell-quote'
import { parse as parseToml } from 'smol-toml'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AcpSession } from '../../shared/acp-session'
import type { AgentLaunchSettings } from '../../shared/launch-settings'
import type { CodingToolId } from '../../shared/tools'
import {
  ownProvider,
  type CatalogModel,
  type ModelCatalogs,
  type Provider,
} from '../../shared/providers'
import { samePath } from '../agents/agent-paths'
import type { CodexTrust } from '../agents/codex-options'
import { readAgentVersion } from '../agents/version'
import type { CodexCatalogSupport } from '../providers/codex-catalog'
import { removeTestFolder } from '../test-support'
import { nodeCommandProgram, onPath, writeNodeCommand } from '../tools/test-support'
import type { LoginEnvironment } from '../tools/tool-service'
import { git } from '../worktrees/test-support'
import {
  CODEX_HOOK_SETTING,
  MAX_INLINE_ISSUE_MESSAGE_LENGTH,
  claudeCodeSettings,
  claudeSettingsFilePath,
  claudeStartEffort,
  codexCatalogFilePath,
  firstMessageArguments,
  issueAgentFirstMessage,
  issueFileText,
  plainFirstMessage,
  resolveLaunch,
  sentIssueArgs,
  type ChatLaunch,
  type LaunchContext,
  type SentIssue,
} from './launch'
import { deepSeekPatchFilePath, deepSeekProviderRows, deepSeekSkillRows } from './deepseek-session'
import { openCodeShownFilePath } from './opencode-plugin'
import { infoBarFilePath } from './claude-code-plugin'
import { codexSocketPath } from './codex-server'
import { piProviderFilePath } from './pi-extension'
import { SessionError } from './session-manager'

let root: string
let project: string
let bin: string
/** The agents that do not update themselves in the test; the others do. */
const notUpdatingThemselves = new Set<CodingToolId>()

beforeAll(async () => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-launch-')))
  project = path.join(root, 'project')
  bin = path.join(root, 'bin')
  fs.mkdirSync(project)
  for (const command of ['claude', 'codex']) await writeNodeCommand(path.join(bin, command), '')
})

afterAll(() => removeTestFolder(root))

/**
 * What a session runs for the stand-in command of a folder, and the arguments
 * that go before the tool's own.
 */
const program = (folder: string, command: string) => nodeCommandProgram(path.join(folder, command))

/** The folder in a session's working directory that holds the folders of sessions' issues. */
function temporaryFolder(cwd: string): string {
  return path.join(cwd, '.hoot', 'tmp')
}

/** The folders of sessions' issues in a working directory, without the `.gitignore` beside them. */
function issueFolders(cwd: string): string[] {
  const folder = temporaryFolder(cwd)
  if (!fs.existsSync(folder)) return []
  return fs
    .readdirSync(folder)
    .filter((name) => name !== '.gitignore')
    .map((name) => path.join(folder, name))
}

/** An issue sent to a session without a first message of its own. */
function sentIssue(title: string, description: string, branch: string): SentIssue {
  return { title, description, branch, firstMessage: plainFirstMessage }
}

/** An agent's launch settings, with what the test changes. */
function settings(overrides: Partial<AgentLaunchSettings> = {}): AgentLaunchSettings {
  return { enabled: true, model: null, effort: null, extraArgs: [], ...overrides }
}

/** The folder of the plugin Hoot gives OpenCode, as a packaged Hoot has it. */
const openCodePlugin = path.join(
  path.sep,
  'Applications',
  'Hoot.app',
  'Contents',
  'Resources',
  'opencode-plugin',
)

/** The folder Claude Code sessions load the plugin Hoot gives Claude Code from. */
function claudeCodePlugin(): string {
  return path.join(settingsFolder(), 'claude-code-plugin')
}

/** The folder those new enough for a chat view load its plugin from. */
function claudeCodeChatPlugin(): string {
  return path.join(settingsFolder(), 'claude-code-plugin', 'chat')
}

/** The folder of the hooks Hoot gives Antigravity CLI, as a packaged Hoot has it. */
const antigravityHooks = path.join(
  path.sep,
  'Applications',
  'Hoot.app',
  'Contents',
  'Resources',
  'antigravity-hooks',
)

/** The skill that tells agents of hoot's browser commands, in that folder. */
const browserSkill = path.join(antigravityHooks, '.agents', 'skills', 'hoot-browser')

/** The extension Hoot gives Pi, as a packaged Hoot has it. */
const piExtension = path.join(
  path.sep,
  'Applications',
  'Hoot.app',
  'Contents',
  'Resources',
  'pi-extension',
  'hoot.ts',
)

/** The folder of what Hoot gives DeepSeek Harness, and Hoot's program that runs it, as a packaged Hoot has them. */
const deepSeekPlugin = path.join(
  path.sep,
  'Applications',
  'Hoot.app',
  'Contents',
  'Resources',
  'deepseek-plugin',
)
const acpProgram = '/Applications/Hoot.app/Contents/Resources/app.asar.unpacked/acp/index.mjs'

const hoot = {
  binDirectory: '/Applications/Hoot.app/Contents/Resources/bin',
  node: '/Applications/Hoot.app/Contents/MacOS/Hoot',
  script: '/Applications/Hoot.app/Contents/Resources/app.asar/dist-electron/cli/index.js',
  socket: '/Users/me/Library/Application Support/Hoot/hoot.sock',
  sessionId: 'session-1',
}

function context(
  loginEnv: Record<string, string>,
  agents: Partial<Record<CodingToolId, Partial<AgentLaunchSettings>>> = {},
  yoloMode = true,
): LaunchContext {
  return {
    projectRoot: project,
    shell: { file: '/bin/zsh', args: ['-l'] },
    baseEnv: { HOME: '/home/me', PATH: onPath('/usr/bin', '/bin'), SHELL: '/bin/zsh' },
    home: path.join(root, 'home'),
    updatesItself: (tool) => !notUpdatingThemselves.has(tool),
    terminal: () => ({ appVersion: '0.1.0', fallbackLang: 'C.UTF-8' }),
    getLoginEnvironment: async () => ({ env: loginEnv, error: null }),
    agentVersion: async (tool, command, env) =>
      (await readAgentVersion(tool, command, env, root)).version,
    launchSettings: (tool) => ({ yoloMode, agent: settings(agents[tool]) }),
    provider: null,
    modelMap: {},
    leavesRoles: false,
    claudeUserVariables: async () => [],
    claudeUserPicksThoughts: async () => false,
    catalogs: () => ({}),
    codexCatalogSupport: async () => null,
    codexNamesCatalog: async () => false,
    codexTrust: async () => null,
    settingsFolder: settingsFolder(),
    hoot,
    claudeCodePlugin: async () => claudeCodePlugin(),
    claudeCodeChatPlugin: async () => claudeCodeChatPlugin(),
    openCodePlugin,
    piExtension,
    deepSeekPlugin,
    acpProgram,
    antigravityHooks,
    skills: [browserSkill],
    openCodeServer: null,
  }
}

/** Where the test's Claude Code sessions get their settings files. */
function settingsFolder(): string {
  return path.join(root, 'session-settings')
}

/** The settings file of the test's Claude Code session, as it was written. */
function writtenSettings(): Record<string, unknown> {
  const file = claudeSettingsFilePath(settingsFolder(), hoot.sessionId)
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
}

const hootVariables = {
  HOOT_SOCKET: hoot.socket,
  HOOT_SESSION_ID: 'session-1',
  HOOT_NODE: hoot.node,
  HOOT_CLI: hoot.script,
}

/**
 * The arguments that give Claude Code its settings file, with the hooks that
 * report what it is doing to Hoot, and the plugin Hoot gives it.
 */
const hookSettings = () => [
  '--settings',
  claudeSettingsFilePath(settingsFolder(), hoot.sessionId),
  '--plugin-dir',
  claudeCodePlugin(),
]

/** The file the plugin of the test's Claude Code session writes what its info bar shows to. */
const infoBarFile = () => infoBarFilePath(settingsFolder(), hoot.sessionId)

/** What every Codex session starts with before its own arguments: no shared background server. */
const codexLeading = ['--no-daemon']

/** The hook Hoot gives every Codex session, after its own arguments. */
const codexHooks = ['-c', CODEX_HOOK_SETTING]

describe('resolveLaunch', () => {
  it('runs the default shell as a login shell from the base environment', async () => {
    const launch = await resolveLaunch(context({ PATH: onPath(bin, '/usr/bin') }), 'shell', project)
    expect(launch.file).toBe('/bin/zsh')
    expect(launch.args).toEqual(['-l'])
    expect(launch.env).toMatchObject({
      HOME: '/home/me',
      PATH: onPath(hoot.binDirectory, '/usr/bin', '/bin'),
      PWD: project,
      ...hootVariables,
    })
    expect(launch.env.TERM).toBe('xterm-256color')
  })

  it('runs a tool command with the YOLO arguments in the login shell environment', async () => {
    const loginEnv = {
      PATH: onPath(bin, '/usr/bin'),
      FROM_RC: 'yes',
      SHLVL: '1',
      _: '/usr/bin/env',
    }
    const launch = await resolveLaunch(context(loginEnv), 'codex', project)
    const codex = program(bin, 'codex')
    expect(launch.file).toBe(codex.file)
    expect(launch.args).toEqual([
      ...codex.args,
      ...codexLeading,
      '--dangerously-bypass-approvals-and-sandbox',
      ...codexHooks,
    ])
    expect(launch.env).toMatchObject({
      PATH: onPath(hoot.binDirectory, bin, '/usr/bin'),
      FROM_RC: 'yes',
      PWD: project,
      ...hootVariables,
    })
    expect(launch.env).not.toHaveProperty('SHLVL')
    expect(launch.env).not.toHaveProperty('_')
  })

  it('runs Claude Code with the YOLO arguments and its hooks, and OpenCode with --auto', async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    expect((await resolveLaunch(context(loginEnv), 'claude', project)).args).toEqual([
      ...program(bin, 'claude').args,
      '--dangerously-skip-permissions',
      ...hookSettings(),
    ])
    await writeNodeCommand(path.join(bin, 'opencode'), '')
    expect((await resolveLaunch(context(loginEnv), 'opencode', project)).args).toEqual([
      ...program(bin, 'opencode').args,
      '--auto',
    ])
    expect((await resolveLaunch(context(loginEnv), 'shell', project)).args).toEqual(['-l'])
  })

  it('adds no permission arguments while YOLO mode is off', async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    expect((await resolveLaunch(context(loginEnv, {}, false), 'claude', project)).args).toEqual([
      ...program(bin, 'claude').args,
      ...hookSettings(),
    ])
    expect((await resolveLaunch(context(loginEnv, {}, false), 'codex', project)).args).toEqual([
      ...program(bin, 'codex').args,
      ...codexLeading,
      ...codexHooks,
    ])
    await writeNodeCommand(path.join(bin, 'opencode'), '')
    expect((await resolveLaunch(context(loginEnv, {}, false), 'opencode', project)).args).toEqual([
      ...program(bin, 'opencode').args,
    ])
  })

  it('adds the model, the effort and the extra arguments, in that order, before the hooks', async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const claude = await resolveLaunch(
      context(loginEnv, {
        claude: { model: 'opus', effort: 'max', extraArgs: ['--verbose'] },
      }),
      'claude',
      project,
    )
    expect(claude.args).toEqual([
      ...program(bin, 'claude').args,
      '--dangerously-skip-permissions',
      '--model',
      'opus',
      '--effort',
      'max',
      '--verbose',
      ...hookSettings(),
    ])
    const codex = await resolveLaunch(
      context(loginEnv, {
        codex: { model: 'deepseek-v4-pro', effort: 'high', extraArgs: ['--foo'] },
      }),
      'codex',
      project,
    )
    expect(codex.args).toEqual([
      ...program(bin, 'codex').args,
      ...codexLeading,
      '--dangerously-bypass-approvals-and-sandbox',
      '--model',
      'deepseek-v4-pro',
      '-c',
      'model_reasoning_effort=high',
      '--foo',
      ...codexHooks,
    ])
  })

  it('leaves out an argument that the extra arguments already decide', async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const claude = await resolveLaunch(
      context(loginEnv, {
        claude: {
          model: 'opus',
          effort: 'max',
          extraArgs: ['--permission-mode', 'plan', '--model', 'sonnet', '--effort', 'low'],
        },
      }),
      'claude',
      project,
    )
    expect(claude.args).toEqual([
      ...program(bin, 'claude').args,
      '--permission-mode',
      'plan',
      '--model',
      'sonnet',
      '--effort',
      'low',
      ...hookSettings(),
    ])
    const codex = await resolveLaunch(
      context(loginEnv, {
        codex: {
          model: 'gpt-5.5',
          effort: 'max',
          extraArgs: ['-c', 'model_reasoning_effort=low', '-m', 'gpt-6'],
        },
      }),
      'codex',
      project,
    )
    expect(codex.args).toEqual([
      ...program(bin, 'codex').args,
      ...codexLeading,
      '--dangerously-bypass-approvals-and-sandbox',
      '-c',
      'model_reasoning_effort=low',
      '-m',
      'gpt-6',
      ...codexHooks,
    ])
    // Another agent's extra arguments do not change this one's permission.
    expect(
      (
        await resolveLaunch(
          context(loginEnv, { claude: { extraArgs: ['--auto'] } }),
          'codex',
          project,
        )
      ).args,
    ).toEqual([
      ...program(bin, 'codex').args,
      ...codexLeading,
      '--dangerously-bypass-approvals-and-sandbox',
      ...codexHooks,
    ])
  })

  it('keeps the settings the session started with while the login environment is read', async () => {
    let selected = settings({ model: 'opus' })
    let detecting = false
    const detection = Promise.withResolvers<LoginEnvironment>()
    const launching = resolveLaunch(
      {
        ...context({}),
        getLoginEnvironment: () => {
          detecting = true
          return detection.promise
        },
        launchSettings: (tool) => ({
          yoloMode: tool === 'claude',
          agent: selected,
        }),
      },
      'claude',
      project,
    )
    await expect.poll(() => detecting).toBe(true)
    selected = settings({ model: 'sonnet' })
    detection.resolve({ env: { PATH: bin }, error: null })
    expect((await launching).args).toEqual([
      ...program(bin, 'claude').args,
      '--dangerously-skip-permissions',
      '--model',
      'opus',
      ...hookSettings(),
    ])
  })

  it('continues a chat’s conversation, or starts a new one whose id the agent picks', async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    // A new Claude Code conversation gets the id Claude Code picks.
    const claudeNew = await resolveLaunch(context(loginEnv), 'claude', project, null, {
      conversationId: null,
      resume: false,
    })
    expect(claudeNew.args).toEqual([
      ...program(bin, 'claude').args,
      '--dangerously-skip-permissions',
      ...hookSettings(),
    ])
    const claudeAgain = await resolveLaunch(context(loginEnv), 'claude', project, null, {
      conversationId: 'claude-id',
      resume: true,
    })
    expect(claudeAgain.args).toEqual([
      ...program(bin, 'claude').args,
      '--dangerously-skip-permissions',
      ...hookSettings(),
      '--resume',
      'claude-id',
    ])

    const codexAgain = await resolveLaunch(context(loginEnv), 'codex', project, null, {
      conversationId: 'thread-id',
      resume: true,
    })
    expect(codexAgain.args).toEqual([
      ...program(bin, 'codex').args,
      'resume',
      'thread-id',
      ...codexLeading,
      '--dangerously-bypass-approvals-and-sandbox',
      ...codexHooks,
    ])
    // A new Codex conversation has no id yet, and starts as any session does.
    const codexNew = await resolveLaunch(context(loginEnv), 'codex', project, null, {
      conversationId: null,
      resume: false,
    })
    expect(codexNew.args).toEqual([
      ...program(bin, 'codex').args,
      ...codexLeading,
      '--dangerously-bypass-approvals-and-sandbox',
      ...codexHooks,
    ])

    await writeNodeCommand(path.join(bin, 'opencode'), '')
    const opencode = await resolveLaunch(context(loginEnv), 'opencode', project, null, {
      conversationId: 'ses_one',
      resume: true,
    })
    expect(opencode.args).toEqual([...program(bin, 'opencode').args, '--auto', '-s', 'ses_one'])
    // OpenCode picks the id of a new one too: it takes `-s` for a
    // conversation to continue alone.
    const opencodeNew = await resolveLaunch(context(loginEnv), 'opencode', project, null, {
      conversationId: null,
      resume: false,
    })
    expect(opencodeNew.args).toEqual([...program(bin, 'opencode').args, '--auto'])
    // Nor is one that never got a message continued, as one an earlier
    // version of Hoot gave OpenCode the id of.
    const opencodeUnused = await resolveLaunch(context(loginEnv), 'opencode', project, null, {
      conversationId: 'ses_unused',
      resume: false,
    })
    expect(opencodeUnused.args).toEqual([...program(bin, 'opencode').args, '--auto'])
  })

  it("connects OpenCode to Hoot's server where it is given one, its password in its environment", async () => {
    const loginEnv = {
      PATH: onPath(bin, '/usr/bin'),
      OPENCODE_PASSWORD: 'the-users-own',
      // As where Hoot itself was started from such a session.
      HOOT_OPENCODE_SHOWN: '/elsewhere/other.json',
    }
    await writeNodeCommand(path.join(bin, 'opencode'), '')
    const server = { url: 'http://127.0.0.1:4321', password: 'hoots' }
    const opencode = await resolveLaunch(
      { ...context(loginEnv), openCodeServer: server },
      'opencode',
      project,
      null,
      { conversationId: 'ses_one', resume: true },
    )
    expect(opencode.args).toEqual([
      ...program(bin, 'opencode').args,
      '--server',
      'http://127.0.0.1:4321',
      '--auto',
      '-s',
      'ses_one',
    ])
    expect(opencode.env.OPENCODE_PASSWORD).toBe('hoots')
    // Hoot's chat view goes by that server, and by what its plugin writes.
    expect(opencode.openCodeServer).toEqual({ ...server, conversation: 'ses_one' })
    const shown = opencode.env.HOOT_OPENCODE_SHOWN!
    expect(shown).toBe(openCodeShownFilePath(settingsFolder(), 'session-1'))
    expect(opencode.cleanupPaths).toEqual([shown])
    fs.writeFileSync(shown, '{}')
    opencode.cleanup!()
    expect(fs.existsSync(shown)).toBe(false)
    // Extra arguments that pick a server of their own keep it.
    for (const extraArgs of [['--standalone'], ['--server', 'http://elsewhere'], ['--server=x']]) {
      const own = await resolveLaunch(
        { ...context(loginEnv, { opencode: { extraArgs } }), openCodeServer: server },
        'opencode',
        project,
      )
      expect(own.args).not.toContain('http://127.0.0.1:4321')
      expect(own.env.OPENCODE_PASSWORD).toBe('the-users-own')
      expect(own.openCodeServer).toBeUndefined()
      expect(own.env).not.toHaveProperty('HOOT_OPENCODE_SHOWN')
    }
    // Only OpenCode connects to it.
    await writeNodeCommand(path.join(bin, 'claude'), '')
    const claude = await resolveLaunch(
      { ...context(loginEnv), openCodeServer: server },
      'claude',
      project,
    )
    expect(claude.args).not.toContain('--server')
    expect(claude.env.OPENCODE_PASSWORD).toBe('the-users-own')
  })

  it('sends the first message of a conversation it starts after every other argument', async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    await writeNodeCommand(path.join(bin, 'opencode'), '')
    const message = 'Merge the worktree feature-x.\n\n- Do not push.'
    const yolo = context(loginEnv, {
      claude: { extraArgs: ['--add-dir', '/extra'] },
      codex: { extraArgs: ['-c', 'model=x'] },
    })
    const claude = await resolveLaunch(yolo, 'claude', project, null, {
      conversationId: null,
      resume: false,
      firstMessage: message,
    })
    expect(claude.args).toEqual([
      ...program(bin, 'claude').args,
      '--dangerously-skip-permissions',
      '--add-dir',
      '/extra',
      ...hookSettings(),
      '--',
      message,
    ])
    const codex = await resolveLaunch(yolo, 'codex', project, null, {
      conversationId: null,
      resume: false,
      firstMessage: message,
    })
    expect(codex.args).toEqual([
      ...program(bin, 'codex').args,
      ...codexLeading,
      '--dangerously-bypass-approvals-and-sandbox',
      '-c',
      'model=x',
      ...codexHooks,
      '--',
      message,
    ])
    const opencode = await resolveLaunch(context(loginEnv, {}, false), 'opencode', project, null, {
      conversationId: null,
      resume: false,
      firstMessage: message,
    })
    expect(opencode.args).toEqual([...program(bin, 'opencode').args, `--prompt=${message}`])
    // Without one, nothing is sent.
    const plain = await resolveLaunch(yolo, 'claude', project, null, {
      conversationId: null,
      resume: false,
    })
    expect(plain.args).not.toContain('--')
  })

  it("tells whether the agent is sent a first message that gives it work, a chat's or an issue's", async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const chat = (firstMessage?: string) =>
      resolveLaunch(context(loginEnv), 'claude', project, null, {
        conversationId: null,
        resume: false,
        ...(firstMessage === undefined ? {} : { firstMessage }),
      })
    expect((await chat('Fix the bug.')).sendsFirstMessage).toBe(true)
    // As a scheduled task without a prompt would send.
    for (const blank of [undefined, '', ' \n\t', '\0']) {
      expect((await chat(blank)).sendsFirstMessage).toBeUndefined()
    }
    expect((await resolveLaunch(context(loginEnv), 'claude', project)).sendsFirstMessage).toBe(
      undefined,
    )
    const issue = sentIssue('Fix the bug', '', 'iss-1-fix')
    const sent = await resolveLaunch(context(loginEnv), 'claude', project, issue)
    expect(sent.sendsFirstMessage).toBe(true)
    sent.cleanup?.()
    const blank = await resolveLaunch(context(loginEnv), 'claude', project, {
      ...issue,
      firstMessage: () => ' ',
    })
    expect(blank.sendsFirstMessage).toBeUndefined()
    blank.cleanup?.()
  })

  it('runs Antigravity CLI over ACP with Hoot’s hooks folder, chat view, model and effort', async () => {
    const node = path.dirname(process.execPath)
    const loginEnv = { PATH: onPath(node, bin, '/usr/bin') }
    await writeNodeCommand(path.join(bin, 'agy'), '')
    const agy = program(bin, 'agy')
    const hooks = ['--add-dir', antigravityHooks]
    const sessionOf = ({ file, args }: { file: string; args: string[] }) => {
      expect(samePath(file, path.join(node, path.basename(process.execPath)))).toBe(true)
      expect(args).toEqual([acpProgram, expect.any(String)])
      return JSON.parse(args[1]!) as AcpSession
    }
    const plain = await resolveLaunch(
      context(loginEnv, { antigravity: { model: 'gemini-4-neon', effort: 'high' } }),
      'antigravity',
      project,
    )
    expect(plain.chatView).toBe(true)
    expect(sessionOf(plain)).toMatchObject({
      tool: 'antigravity',
      file: agy.file,
      args: [...agy.args, 'acp', '--dangerously-skip-permissions', ...hooks],
      conversation: null,
      provider: null,
      reportedAs: null,
      model: 'gemini-4-neon',
      effort: 'high',
      skipsPermissions: true,
      message: null,
    })
    // It updates itself, as where Hoot does not keep it up to date.
    expect(plain.env).not.toHaveProperty('AGY_CLI_DISABLE_AUTO_UPDATE')

    const started = await resolveLaunch(context(loginEnv), 'antigravity', project, null, {
      conversationId: null,
      resume: false,
      firstMessage: '-a\0b',
    })
    expect(started.sendsFirstMessage).toBe(true)
    expect(sessionOf(started)).toMatchObject({
      tool: 'antigravity',
      args: [...agy.args, 'acp', '--dangerously-skip-permissions', ...hooks],
      conversation: null,
      model: null,
      effort: null,
      skipsPermissions: true,
      message: '-ab',
    })

    const resumed = await resolveLaunch(
      context(loginEnv, { antigravity: { extraArgs: ['--sandbox'] } }, false),
      'antigravity',
      project,
      null,
      { conversationId: 'e7ee69e1-321a-4054-978a-8aa5edf7eb48', resume: true },
    )
    expect(sessionOf(resumed)).toMatchObject({
      tool: 'antigravity',
      args: [...agy.args, 'acp', '--sandbox', ...hooks],
      conversation: 'e7ee69e1-321a-4054-978a-8aa5edf7eb48',
      skipsPermissions: false,
      message: null,
    })
  })

  it("gives Pi Hoot's extension, and no file of a provider on its own ones, and continues a chat's conversation by its id", async () => {
    const loginEnv = {
      PATH: onPath(bin, '/usr/bin'),
      // As a Hoot started from a Pi session of Hoot's on a provider of the user's has it.
      HOOT_PI_PROVIDER: path.join(root, 'elsewhere.pi-provider.json'),
    }
    await writeNodeCommand(path.join(bin, 'pi'), '')
    const pi = program(bin, 'pi')
    const extension = ['-e', piExtension, '--skill', browserSkill]
    // YOLO mode adds nothing: Pi asks about nothing it runs.
    const plain = await resolveLaunch(
      {
        ...context(loginEnv, { pi: { model: 'anthropic/claude-opus-4-5', effort: 'high' } }),
        provider: ownProvider('pi'),
      },
      'pi',
      project,
    )
    expect(plain.args).toEqual([
      ...pi.args,
      '--model',
      'anthropic/claude-opus-4-5',
      '--thinking',
      'high',
      ...extension,
    ])
    expect(plain.env).not.toHaveProperty('HOOT_PI_PROVIDER')
    expect(plain.cleanup).toBeUndefined()
    // The extension can show it as a chat.
    expect(plain.chatView).toBe(true)
    // It says when a newer version is out, as where Hoot does not keep it up to date.
    expect(plain.env).not.toHaveProperty('PI_SKIP_VERSION_CHECK')

    // Without a skill of Hoot's once the user uninstalled them all.
    const uninstalled = await resolveLaunch(
      { ...context(loginEnv), provider: ownProvider('pi'), skills: [] },
      'pi',
      project,
    )
    expect(uninstalled.args).toEqual([...pi.args, '-e', piExtension])

    const resumed = await resolveLaunch(context(loginEnv, {}, false), 'pi', project, null, {
      conversationId: '019b0f6e-3c1a-7d2e-9f4b-5a6c7d8e9f01',
      resume: true,
    })
    expect(resumed.args).toEqual([
      ...pi.args,
      ...extension,
      '--session',
      '019b0f6e-3c1a-7d2e-9f4b-5a6c7d8e9f01',
    ])
    // A new one gets the id Pi picks, and its first message last.
    const started = await resolveLaunch(context(loginEnv), 'pi', project, null, {
      conversationId: null,
      resume: false,
      firstMessage: '@notes.md says what to do.',
    })
    expect(started.args).toEqual([...pi.args, ...extension, '--', ' @notes.md says what to do.'])
  })

  it('gives a resumed chat the agent’s extra arguments too', async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const launch = await resolveLaunch(
      context(loginEnv, { claude: { extraArgs: ['--verbose'] } }),
      'claude',
      project,
      null,
      { conversationId: 'claude-id', resume: true },
    )
    expect(launch.args).toContain('--verbose')
    expect(launch.args).toContain('--resume')
    expect(launch.args).toContain('claude-id')
  })

  it("gives OpenCode, and only OpenCode, Hoot's plugin in its environment, with its tab strip off, and no argument for it", async () => {
    const configFolder = path.join(root, 'opencode-settings')
    fs.mkdirSync(configFolder, { recursive: true })
    fs.writeFileSync(path.join(configFolder, 'cli.json'), '{ "plugins": ["/plugins/u", "-hoot"] }')
    const loginEnv = { PATH: onPath(bin, '/usr/bin'), OPENCODE_CONFIG_DIR: configFolder }
    await writeNodeCommand(path.join(bin, 'opencode'), '')
    const opencode = await resolveLaunch(context(loginEnv), 'opencode', project)
    expect(opencode.args).toEqual([...program(bin, 'opencode').args, '--auto'])
    expect(JSON.parse(opencode.env.OPENCODE_CLI_CONFIG_CONTENT!)).toEqual({
      tabs: { mode: 'off', enabled: false },
      plugins: [openCodePlugin, '/plugins/u', '-hoot'],
    })
    expect(opencode.env).toMatchObject({ HOOT_OPENCODE_PLUGIN: '1', ...hootVariables })
    // Over the user's own settings in that variable.
    const own = await resolveLaunch(
      context({ ...loginEnv, OPENCODE_CLI_CONFIG_CONTENT: '{ "theme": { "name": "nord" } }' }),
      'opencode',
      project,
    )
    expect(JSON.parse(own.env.OPENCODE_CLI_CONFIG_CONTENT!)).toEqual({
      theme: { name: 'nord' },
      tabs: { mode: 'off', enabled: false },
      plugins: [openCodePlugin, '/plugins/u', '-hoot'],
    })
    for (const tool of ['claude', 'codex', 'shell'] as const) {
      const launch = await resolveLaunch(context(loginEnv), tool, project)
      expect(launch.env).not.toHaveProperty('OPENCODE_CLI_CONFIG_CONTENT')
      expect(launch.env).not.toHaveProperty('HOOT_OPENCODE_PLUGIN')
    }
  })

  it("gives Claude Code, and only Claude Code, hooks that report its turns and dialogs through Hoot's hoot", async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const claude = await resolveLaunch(context(loginEnv), 'claude', project)
    // In a file of the session's own, which only the user can read.
    const file = claude.args[claude.args.indexOf('--settings') + 1]!
    expect(file).toBe(claudeSettingsFilePath(settingsFolder(), hoot.sessionId))
    const hook = {
      type: 'command',
      // hoot's path, quoted for the shell that runs the hook.
      command: `${quote([path.join(hoot.binDirectory, 'hoot')])} hook`,
      async: true,
    }
    expect(writtenSettings()).toEqual({
      hooks: {
        SessionStart: [{ hooks: [hook] }],
        SessionEnd: [{ hooks: [hook] }],
        PermissionRequest: [{ hooks: [hook] }],
        Elicitation: [{ hooks: [hook] }],
        UserPromptSubmit: [{ hooks: [hook] }],
        Stop: [{ hooks: [hook] }],
        StopFailure: [{ hooks: [hook] }],
        PostModelSwitch: [{ hooks: [hook] }],
      },
    })
    for (const toolId of ['codex', 'shell'] as const) {
      expect((await resolveLaunch(context(loginEnv), toolId, project)).args).not.toContain(
        '--settings',
      )
    }
    // A folder with a space in its path is still one word of the command.
    expect(claudeCodeSettings('/Users/me/My Apps/Hoot/bin/hoot')).toMatchObject({
      hooks: { Stop: [{ hooks: [{ command: "'/Users/me/My Apps/Hoot/bin/hoot' hook" }] }] },
    })
    claude.cleanup?.()
    expect(fs.existsSync(file)).toBe(false)
  })

  it.skipIf(process.platform === 'win32')(
    "writes a Claude Code session's settings readable by the user alone",
    async () => {
      const launch = await resolveLaunch(
        context({ PATH: onPath(bin, '/usr/bin') }),
        'claude',
        project,
      )
      const file = claudeSettingsFilePath(settingsFolder(), hoot.sessionId)
      expect(fs.statSync(file).mode & 0o777).toBe(0o600)
      launch.cleanup?.()
    },
  )

  it('gives Claude Code alone the plugin Hoot gives it, and the file it writes, which the cleanup removes', async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const launch = await resolveLaunch(context(loginEnv), 'claude', project)
    expect(launch.args.slice(-2)).toEqual(['--plugin-dir', claudeCodePlugin()])
    expect(launch.env.HOOT_INFO_BAR_FILE).toBe(infoBarFile())
    // Also for the pty host, which removes it where the session ends while Hoot is not running.
    expect(launch.cleanupPaths).toContain(infoBarFile())
    fs.writeFileSync(infoBarFile(), '{}')
    launch.cleanup?.()
    expect(fs.existsSync(infoBarFile())).toBe(false)
    for (const toolId of ['codex', 'shell'] as const) {
      const other = await resolveLaunch(context(loginEnv), toolId, project)
      expect(other.args).not.toContain('--plugin-dir')
      expect(other.env.HOOT_INFO_BAR_FILE).toBeUndefined()
      other.cleanup?.()
    }
  })

  it("gives a Claude Code new enough the chat view's plugin, a hook that waits for the answers given there, and what the model thinks", async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const start = async (
      version: string | null,
      yoloMode: boolean,
      more: Partial<LaunchContext> = {},
    ) => {
      const launch = await resolveLaunch(
        { ...context(loginEnv, {}, yoloMode), agentVersion: async () => version, ...more },
        'claude',
        project,
      )
      const written = writtenSettings() as {
        hooks: Record<string, [{ hooks: unknown[] }]>
        showThinkingSummaries?: boolean
      }
      launch.cleanup?.()
      return { args: launch.args, ...written }
    }
    // hoot's path, quoted for the shell that runs the hook.
    const hootCli = path.join(hoot.binDirectory, 'hoot')
    const report = { type: 'command', command: quote([hootCli, 'hook']), async: true }

    const yolo = await start('2.1.339', true)
    expect(yolo.args.slice(-4)).toEqual([
      '--plugin-dir',
      claudeCodePlugin(),
      '--plugin-dir',
      claudeCodeChatPlugin(),
    ])
    expect(yolo.hooks.PermissionRequest).toEqual([
      {
        hooks: [
          report,
          { type: 'command', command: quote([hootCli, 'ask', '--skips']), timeout: 86_400 },
        ],
      },
    ])
    expect(yolo.hooks.Stop).toEqual([{ hooks: [report] }])
    expect(yolo.showThinkingSummaries).toBe(true)
    // The user said whether to show that.
    const picked = await start('2.1.339', true, { claudeUserPicksThoughts: async () => true })
    expect(picked).not.toHaveProperty('showThinkingSummaries')
    const asking = await start('2.1.400', false)
    expect(asking.hooks.PermissionRequest![0].hooks).toContainEqual({
      type: 'command',
      command: quote([hootCli, 'ask']),
      timeout: 86_400,
    })

    // An older one says in the session what the plugin has that it lacks.
    for (const without of [
      await start('2.1.338', true),
      await start(null, true),
      await start('2.1.339', true, { claudeCodePlugin: async () => null }),
    ]) {
      expect(without.args).not.toContain(claudeCodeChatPlugin())
      expect(without.hooks.PermissionRequest).toEqual([{ hooks: [report] }])
      expect(without).not.toHaveProperty('showThinkingSummaries')
    }
  })

  it('starts Claude Code without the plugin where it may load none, with no file named', async () => {
    // As in a Hoot run from another Hoot's Claude Code session.
    const loginEnv = {
      PATH: onPath(bin, '/usr/bin'),
      HOOT_INFO_BAR_FILE: '/elsewhere/a.json',
      HOOT_INFO_BAR_EFFORT: 'low',
      HOOT_CHAT_BRIDGE: '/elsewhere/bridge.json',
    }
    const launch = await resolveLaunch(
      { ...context(loginEnv, { claude: { effort: 'max' } }), claudeCodePlugin: async () => null },
      'claude',
      project,
    )
    expect(launch.args).not.toContain('--plugin-dir')
    expect(launch.args.slice(-2)).toEqual([
      '--settings',
      claudeSettingsFilePath(settingsFolder(), hoot.sessionId),
    ])
    expect(launch.env.HOOT_INFO_BAR_FILE).toBeUndefined()
    expect(launch.env.HOOT_INFO_BAR_EFFORT).toBeUndefined()
    expect(launch.env.HOOT_CHAT_BRIDGE).toBeUndefined()
    launch.cleanup?.()
  })

  it("tells the plugin of the chat view where Hoot's chat bridge is, and no other", async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin'), HOOT_CHAT_BRIDGE: '/elsewhere/bridge.json' }
    const bridgeFile = '/data/chat-view-bridge.json'
    const bridgeOf = async (more: Partial<LaunchContext>) => {
      const launch = await resolveLaunch(
        { ...context(loginEnv), agentVersion: async () => '2.1.339', ...more },
        'claude',
        project,
      )
      launch.cleanup?.()
      return launch.env.HOOT_CHAT_BRIDGE
    }
    expect(await bridgeOf({ chatBridgeFile: bridgeFile })).toBe(bridgeFile)
    // Only with the chat view's plugin, which it is for.
    expect(
      await bridgeOf({ chatBridgeFile: bridgeFile, agentVersion: async () => '2.1.338' }),
    ).toBeUndefined()
    expect(
      await bridgeOf({ chatBridgeFile: bridgeFile, claudeCodePlugin: async () => null }),
    ).toBeUndefined()
    // Not one inherited from another session's.
    expect(await bridgeOf({})).toBeUndefined()
  })

  it('tells the plugin the effort level Claude Code starts at, where Hoot picks one, and else none', async () => {
    // As in a Hoot run from another Hoot's Claude Code session.
    const loginEnv = { PATH: onPath(bin, '/usr/bin'), HOOT_INFO_BAR_EFFORT: 'low' }
    const effortOf = async (agent: Partial<AgentLaunchSettings>) => {
      const launch = await resolveLaunch(context(loginEnv, { claude: agent }), 'claude', project)
      launch.cleanup?.()
      return launch.env.HOOT_INFO_BAR_EFFORT
    }
    expect(await effortOf({ effort: 'max' })).toBe('max')
    expect(await effortOf({ effort: 'max', extraArgs: ['--effort', 'medium'] })).toBe('medium')
    expect(await effortOf({})).toBeUndefined()
  })

  it("runs Codex on its session's provider by its arguments, the key in its environment", async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const kimi: Provider = {
      id: 'p-kimi',
      name: 'Kimi',
      presetId: 'kimi',
      planId: null,
      apiKey: 'sk-kimi',
      keyHeader: 'bearer',
      urls: { responses: 'https://api.moonshot.cn/v1' },
      models: ['kimi-k3'],
      cloud: null,
      own: null,
    }
    const codex = await resolveLaunch(
      { ...context(loginEnv), provider: kimi },
      'codex',
      project,
      null,
      { conversationId: 'thread-1', resume: true },
    )
    expect(codex.args).toEqual([
      ...program(bin, 'codex').args,
      'resume',
      'thread-1',
      ...codexLeading,
      '-c',
      'model_provider="hoot"',
      '-c',
      'model_providers.hoot={name="Kimi",base_url="https://api.moonshot.cn/v1",env_key="HOOT_CODEX_API_KEY",wire_api="responses"}',
      '--dangerously-bypass-approvals-and-sandbox',
      '--model',
      'kimi-k3',
      '-c',
      'model_reasoning_effort=high',
      ...codexHooks,
    ])
    expect(codex.env.HOOT_CODEX_API_KEY).toBe('sk-kimi')
    // On its subscription, OpenAI's provider, whatever the user's configuration names.
    const own = await resolveLaunch(
      { ...context(loginEnv), provider: ownProvider('codex') },
      'codex',
      project,
    )
    expect(own.args).toEqual([
      ...program(bin, 'codex').args,
      ...codexLeading,
      '-c',
      'model_provider="openai"',
      '--dangerously-bypass-approvals-and-sandbox',
      ...codexHooks,
    ])
    expect(own.env).not.toHaveProperty('HOOT_CODEX_API_KEY')
  })

  it("runs Pi on its session's provider from a file only its owner reads, which the cleanup removes", async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    await writeNodeCommand(path.join(bin, 'pi'), '')
    const bailian: Provider = {
      id: 'p-bailian',
      name: 'Bailian Plan',
      presetId: 'bailian-plan',
      planId: null,
      apiKey: '!sk-$HOME',
      keyHeader: 'bearer',
      urls: {
        anthropic: 'https://token-plan.cn-beijing.maas.aliyuncs.com/apps/anthropic/',
        responses: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
      },
      models: ['deepseek-v4.1-flash-1017', 'qwen3.8-max'],
      cloud: null,
      own: null,
    }
    const models: ModelCatalogs = {
      'alibaba-token-plan-cn': [
        {
          id: 'deepseek-v4.1-flash-1017',
          context: 1_000_000,
          output: 384_000,
          efforts: ['low', 'high', 'max'],
        },
      ],
    }
    const onBailian = (agent: Partial<AgentLaunchSettings>, provider = bailian) =>
      resolveLaunch(
        { ...context(loginEnv, { pi: agent }), provider, catalogs: () => models },
        'pi',
        project,
      )
    const file = piProviderFilePath(settingsFolder(), hoot.sessionId)

    // On the provider's first model, picked by the name Pi has the provider under, after its name.
    const launch = await onBailian({ effort: 'high' })
    expect(launch.args).toEqual([
      ...program(bin, 'pi').args,
      '--model',
      'hoot-bailian-plan/deepseek-v4.1-flash-1017',
      '--thinking',
      'high',
      '-e',
      piExtension,
      '--skill',
      browserSkill,
    ])
    expect(launch.env.HOOT_PI_PROVIDER).toBe(file)
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({
      name: 'hoot-bailian-plan',
      reportedAs: 'hoot-p-bailian',
      config: {
        name: 'Bailian Plan',
        baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/apps/anthropic',
        // As Pi takes it literally, not as a command or a variable.
        apiKey: '$!sk-$$HOME',
        api: 'anthropic-messages',
        authHeader: true,
        models: [
          {
            id: 'deepseek-v4.1-flash-1017',
            name: 'deepseek-v4.1-flash-1017',
            reasoning: true,
            input: ['text'],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 1_000_000,
            maxTokens: 384_000,
            thinkingLevelMap: {
              minimal: null,
              low: 'low',
              medium: null,
              high: 'high',
              xhigh: null,
              max: 'max',
            },
          },
          // One models.dev does not list, with what Pi takes for such a model.
          {
            id: 'qwen3.8-max',
            name: 'qwen3.8-max',
            reasoning: false,
            input: ['text'],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 128_000,
            maxTokens: 16_384,
          },
        ],
      },
    })
    expect(fs.statSync(file).mode & 0o777).toBe(process.platform === 'win32' ? 0o666 : 0o600)
    launch.cleanup?.()
    expect(fs.existsSync(file)).toBe(false)

    // At a Responses address alone, with the key as the provider takes it.
    const responses = await onBailian(
      { model: 'qwen3.8-max' },
      { ...bailian, apiKey: 'sk-plain', urls: { responses: bailian.urls.responses } },
    )
    expect(responses.args).toEqual(
      expect.arrayContaining(['--model', 'hoot-bailian-plan/qwen3.8-max']),
    )
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      config: {
        baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
        apiKey: 'sk-plain',
        api: 'openai-responses',
      },
    })
    responses.cleanup?.()

    // Nor one at no address Pi takes.
    await expect(onBailian({}, { ...bailian, urls: {} })).rejects.toThrow(
      new SessionError('Pi cannot run Bailian Plan.'),
    )
    expect(fs.existsSync(file)).toBe(false)
  })

  it("runs Claude Code on its session's provider, over the user's own, in its settings file", async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const kimi: Provider = {
      id: 'p-kimi',
      name: 'Kimi',
      presetId: 'kimi',
      planId: null,
      apiKey: 'sk-kimi',
      keyHeader: 'bearer',
      urls: { anthropic: 'https://api.moonshot.cn/anthropic' },
      models: ['kimi-k3.1-pro', 'kimi-k3'],
      cloud: null,
      own: null,
    }
    // The user's settings name another provider, with a variable this one does not set.
    const userVariables = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_CUSTOM_HEADERS']
    const folders: string[] = []
    const onKimi = await resolveLaunch(
      {
        ...context(loginEnv, { claude: { model: 'kimi-k3' } }),
        provider: kimi,
        claudeUserVariables: async (folder) => {
          folders.push(folder)
          return userVariables
        },
      },
      'claude',
      project,
    )
    // Those of the settings for the session's own folder.
    expect(folders).toEqual([project])
    expect(onKimi.args).toContain('kimi-k3')
    // The model it runs, over any the user's settings save, and the effort level it starts at.
    expect(writtenSettings().model).toBe('kimi-k3')
    expect(writtenSettings().effortLevel).toBe('high')
    expect(writtenSettings().env).toEqual({
      ANTHROPIC_BASE_URL: 'https://api.moonshot.cn/anthropic',
      ANTHROPIC_AUTH_TOKEN: 'sk-kimi',
      ANTHROPIC_API_KEY: '',
      ANTHROPIC_MODEL: '',
      ANTHROPIC_SMALL_FAST_MODEL: '',
      ANTHROPIC_CUSTOM_HEADERS: '',
      ANTHROPIC_DEFAULT_FABLE_MODEL: 'kimi-k3',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'kimi-k3',
      ANTHROPIC_DEFAULT_SONNET_MODEL: 'kimi-k3',
      ANTHROPIC_DEFAULT_HAIKU_MODEL: 'kimi-k3',
      CLAUDE_CODE_SUBAGENT_MODEL: 'kimi-k3',
      // Unset where models.dev does not tell them.
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: '',
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: '',
      CLAUDE_CODE_ATTRIBUTION_HEADER: '0',
    })
    onKimi.cleanup?.()
    // Its default model is the provider's first; a key in Anthropic's own header goes as its API key.
    await resolveLaunch(
      { ...context(loginEnv), provider: { ...kimi, keyHeader: 'x-api-key' } },
      'claude',
      project,
    )
    expect(writtenSettings().env).toMatchObject({
      ANTHROPIC_API_KEY: 'sk-kimi',
      ANTHROPIC_AUTH_TOKEN: '',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'kimi-k3.1-pro',
    })
    expect(writtenSettings().model).toBe('kimi-k3.1-pro')
    // On its subscription, every provider variable is unset, and none is set.
    await resolveLaunch(
      {
        ...context(loginEnv),
        provider: ownProvider('claude'),
        claudeUserVariables: async () => userVariables,
      },
      'claude',
      project,
    )
    const own = writtenSettings().env as Record<string, string>
    expect(Object.values(own).every((value) => value === '')).toBe(true)
    expect(own).toHaveProperty('ANTHROPIC_CUSTOM_HEADERS', '')
    expect(writtenSettings().model).toBe('')
    expect(writtenSettings()).not.toHaveProperty('effortLevel')
    // An agent on its own configuration, as a chat from before providers, gets none of it.
    await resolveLaunch(context(loginEnv), 'claude', project)
    expect(writtenSettings()).not.toHaveProperty('env')
    expect(writtenSettings()).not.toHaveProperty('model')
  })

  it("tells Claude Code its provider's model, its limits, effort levels and roles, as models.dev lists them", async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const bailian: Provider = {
      id: 'p-bailian',
      name: 'Bailian Plan',
      presetId: 'bailian-plan',
      planId: null,
      apiKey: 'sk-bailian',
      keyHeader: 'bearer',
      // At its plan's addresses, which tell its plan, and so the models.dev provider of its models.
      urls: {
        anthropic: 'https://token-plan.cn-beijing.maas.aliyuncs.com/apps/anthropic',
        responses: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
      },
      models: ['deepseek-v4.1-flash-1017', 'qwen3.8-max'],
      cloud: null,
      own: null,
    }
    // The models.dev provider of the plan the provider is on.
    const models: ModelCatalogs = {
      'alibaba-token-plan-cn': [
        {
          id: 'deepseek-v4.1-flash-1017',
          context: 1_000_000,
          output: 384_000,
          efforts: ['low', 'high', 'max'],
        },
        {
          id: 'qwen3.8-max',
          context: 983_616,
          output: 65_536,
          efforts: ['low', 'medium', 'xhigh'],
        },
      ],
    }
    const onBailian = (agent: Partial<AgentLaunchSettings>, modelMap = {}) =>
      resolveLaunch(
        {
          ...context(loginEnv, { claude: agent }),
          provider: bailian,
          modelMap,
          catalogs: () => models,
        },
        'claude',
        project,
      )

    const picked = await onBailian({ model: 'deepseek-v4.1-flash-1017' })
    expect(picked.args).toEqual(expect.arrayContaining(['--model', 'deepseek-v4.1-flash-1017']))
    // The level its settings start it at is the one its info bar starts with.
    expect(picked.env.HOOT_INFO_BAR_EFFORT).toBe('high')
    expect(writtenSettings()).toMatchObject({
      model: 'deepseek-v4.1-flash-1017',
      effortLevel: 'high',
      env: {
        CLAUDE_CODE_MAX_CONTEXT_TOKENS: '1000000',
        CLAUDE_CODE_MAX_OUTPUT_TOKENS: '384000',
        ANTHROPIC_DEFAULT_OPUS_MODEL: 'deepseek-v4.1-flash-1017[1m]',
      },
    })
    // Default runs the provider's first, named; one without `high` starts at the highest below it.
    await onBailian({}, { haiku: 'qwen3.8-max', subagent: 'qwen3.8-max' })
    expect(writtenSettings()).toMatchObject({
      model: 'deepseek-v4.1-flash-1017',
      env: {
        ANTHROPIC_DEFAULT_SONNET_MODEL: 'deepseek-v4.1-flash-1017[1m]',
        ANTHROPIC_DEFAULT_HAIKU_MODEL: 'qwen3.8-max',
        CLAUDE_CODE_SUBAGENT_MODEL: 'qwen3.8-max',
      },
    })
    await onBailian({ model: 'qwen3.8-max' })
    expect(writtenSettings()).toMatchObject({
      model: 'qwen3.8-max',
      effortLevel: 'medium',
      env: { CLAUDE_CODE_MAX_CONTEXT_TOKENS: '983616', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '65536' },
    })
    // An effort level of the agent's goes in its command, and none in its settings.
    const effort = await onBailian({ model: 'deepseek-v4.1-flash-1017', effort: 'max' })
    expect(effort.args).toEqual(expect.arrayContaining(['--effort', 'max']))
    expect(writtenSettings()).not.toHaveProperty('effortLevel')
  })

  it('leaves Claude Code its own roles and levels on Claude’s models at a Custom address', async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    // A relay of Claude's models, with none of its own.
    const relay: Provider = {
      id: 'p-relay',
      name: 'Relay',
      presetId: null,
      planId: null,
      apiKey: 'sk-relay',
      keyHeader: 'bearer',
      urls: { anthropic: 'https://relay.example.com' },
      models: [],
      cloud: null,
      own: null,
    }
    const onRelay = (agent: Partial<AgentLaunchSettings>, modelMap = {}) =>
      resolveLaunch(
        {
          ...context(loginEnv, { claude: agent }),
          provider: relay,
          modelMap,
          leavesRoles: true,
          // Claude's models, which a Custom provider's Claude Code agents offer.
          catalogs: () => ({
            anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-4-5'].map(
              (id): CatalogModel => ({
                id,
                context: 1_000_000,
                output: 128_000,
                efforts: ['low', 'high'],
              }),
            ),
          }),
        },
        'claude',
        project,
      )
    const picked = await onRelay({ model: 'claude-opus-5-5' }, { haiku: 'claude-haiku-4-5' })
    expect(picked.args).toEqual(expect.arrayContaining(['--model', 'claude-opus-5-5']))
    expect(writtenSettings()).toMatchObject({
      model: 'claude-opus-5-5',
      env: {
        ANTHROPIC_BASE_URL: 'https://relay.example.com',
        ANTHROPIC_DEFAULT_OPUS_MODEL: '',
        ANTHROPIC_DEFAULT_HAIKU_MODEL: 'claude-haiku-4-5[1m]',
        CLAUDE_CODE_SUBAGENT_MODEL: '',
      },
    })
    // Claude Code knows the levels of Claude's models, and of its own for a role.
    expect(writtenSettings()).not.toHaveProperty('effortLevel')
    // A session that picked an alias with /model runs Claude Code's own model of it.
    const resumed = await onRelay({ model: 'sonnet' })
    expect(resumed.args).toEqual(expect.arrayContaining(['--model', 'sonnet']))
    expect(writtenSettings()).toMatchObject({
      model: '',
      env: { ANTHROPIC_DEFAULT_SONNET_MODEL: '' },
    })
    expect(writtenSettings()).not.toHaveProperty('effortLevel')
  })

  it('runs every Codex session without its shared background server, with the hook that reports its conversations', async () => {
    const folder = path.join(root, 'codex-sessions')
    const loginEnv = { PATH: onPath(folder, '/usr/bin') }
    const codex = program(folder, 'codex')
    await writeNodeCommand(
      path.join(folder, 'codex'),
      `if (process.argv.includes('--version')) console.log('codex-cli 0.172.0')\n`,
    )
    const hookArguments = ['-c', CODEX_HOOK_SETTING]
    const agents = { codex: { effort: 'high', extraArgs: ['--search'] } }
    const message = 'Merge the worktree feature-x.'

    // The hook's setting keeps it from that server anyway.
    expect((await resolveLaunch(context(loginEnv, agents), 'codex', project)).args).toEqual([
      ...codex.args,
      '--no-daemon',
      '--dangerously-bypass-approvals-and-sandbox',
      '-c',
      'model_reasoning_effort=high',
      '--search',
      ...hookArguments,
    ])
    const resumed = await resolveLaunch(context(loginEnv), 'codex', project, null, {
      conversationId: 'thread-id',
      resume: true,
    })
    expect(resumed.args).toEqual([
      ...codex.args,
      'resume',
      'thread-id',
      '--no-daemon',
      '--dangerously-bypass-approvals-and-sandbox',
      ...hookArguments,
    ])
    const merging = await resolveLaunch(context(loginEnv, {}, false), 'codex', project, null, {
      conversationId: null,
      resume: false,
      firstMessage: message,
    })
    expect(merging.args).toEqual([...codex.args, '--no-daemon', ...hookArguments, '--', message])
    // Not twice, where the agent's own arguments have it.
    const ownDaemon = { codex: { extraArgs: ['--no-daemon'] } }
    expect((await resolveLaunch(context(loginEnv, ownDaemon), 'codex', project)).args).toEqual([
      ...codex.args,
      '--dangerously-bypass-approvals-and-sandbox',
      '--no-daemon',
      ...hookArguments,
    ])
  })

  it.skipIf(process.platform === 'win32')(
    'runs a Codex new enough for a chat view with a server of its own, whose socket the cleanup removes',
    async () => {
      const loginEnv = { PATH: onPath(bin, '/usr/bin') }
      const start = (
        version: string | null,
        chat: ChatLaunch | null = null,
        extraArgs: string[] = [],
      ) =>
        resolveLaunch(
          {
            ...context(loginEnv, { codex: { model: 'gpt-6', extraArgs } }),
            agentVersion: async () => version,
          },
          'codex',
          project,
          null,
          chat,
        )
      const codex = program(bin, 'codex')
      const socket = codexSocketPath(settingsFolder(), hoot.sessionId)
      const skips = '--dangerously-bypass-approvals-and-sandbox'

      const message = 'Merge the worktree feature-x.'
      const started = await start('0.178.0', {
        conversationId: null,
        resume: false,
        firstMessage: message,
      })
      expect(started.file).toBe('/bin/sh')
      expect(started.args.slice(3)).toEqual([
        skips,
        '--model',
        'gpt-6',
        ...codexHooks,
        '--',
        message,
      ])
      expect(started.codexServer).toEqual({ socket, skipsPermissions: false })
      expect(started.sendsFirstMessage).toBe(true)
      // Also for the pty host, which removes it where the session ends while Hoot is not running.
      expect(started.cleanupPaths).toEqual([socket])
      fs.writeFileSync(socket, '')
      started.cleanup?.()
      expect(fs.existsSync(socket)).toBe(false)

      // The terminal cannot say so of a conversation that is there already.
      const conversation = { conversationId: 'thread-id', resume: true }
      const resumed = await start('0.180.0', conversation)
      expect(resumed.codexServer).toEqual({ socket, skipsPermissions: true })
      expect(resumed.args.slice(3)).toEqual(['--model', 'gpt-6', ...codexHooks])
      expect(resumed.args[1]).toContain("'resume' 'thread-id' '--remote'")

      // An older one, one of an unknown version, and one with an argument
      // that a terminal beside a server does not take, run by themselves.
      for (const without of [
        await start('0.177.0'),
        await start(null),
        await start('0.178.0', null, ['--profile', 'mine']),
      ]) {
        expect(without.file).toBe(codex.file)
        expect(without.args.slice(0, codex.args.length + 2)).toEqual([
          ...codex.args,
          ...codexLeading,
          skips,
        ])
        expect(without.codexServer).toBeUndefined()
        expect(without.cleanupPaths).toBeUndefined()
      }
    },
  )

  it.skipIf(process.platform === 'win32')(
    "gives a Codex session's server what Codex knows of the repository, so that it does not ask in each worktree",
    async () => {
      const worktree = path.join(root, 'codex-worktree')
      fs.mkdirSync(worktree, { recursive: true })
      const start = async (cwd: string, trust: CodexTrust | null) => {
        const asked: (readonly string[])[] = []
        const launch = await resolveLaunch(
          {
            ...context({ PATH: onPath(bin, '/usr/bin') }),
            agentVersion: async () => '0.180.0',
            codexTrust: async (_env, folders) => {
              asked.push(folders)
              return trust
            },
          },
          'codex',
          cwd,
        )
        expect(asked).toEqual([[cwd, project]])
        return launch
      }
      for (const trust of ['trusted', 'untrusted'] as const) {
        const { codexServer, args } = await start(worktree, trust)
        expect(codexServer).toBeDefined()
        expect(args[1]).toContain(
          `'-c' 'projects={${JSON.stringify(worktree)}={trust_level="${trust}"}}' '--listen'`,
        )
      }
      // Where it knows nothing it asks, and notes the answer for the
      // repository, which it does in a worktree only without a server.
      const unknown = await start(project, null)
      expect(unknown.codexServer).toBeDefined()
      expect(unknown.args[1]).not.toContain('projects=')
      const alone = await start(worktree, null)
      expect(alone.codexServer).toBeUndefined()
      expect(alone.file).toBe(program(bin, 'codex').file)
      expect(alone.cleanupPaths).toBeUndefined()
    },
  )

  it('starts no session of an agent older than the oldest version Hoot works with', async () => {
    const folder = path.join(root, 'agent-versions')
    const loginEnv = { PATH: onPath(folder, path.dirname(process.execPath), '/usr/bin') }
    /** Makes the stand-in of a command say `text` when asked its version. */
    const says = (command: string, text: string) =>
      writeNodeCommand(
        path.join(folder, command),
        `if (process.argv.includes('--version')) console.log(${JSON.stringify(text)})\n`,
      )
    const agents = [
      ['claude', 'claude', '2.1.294 (Claude Code)', '2.1.295 (Claude Code)', 'Claude Code 2.1.295'],
      ['codex', 'codex', 'codex-cli 0.162.1', 'codex-cli 0.163.0', 'Codex 0.163.0'],
      ['opencode', 'opencode', 'opencode v2.0.32', 'opencode v2.1.0', 'OpenCode 2.1.0'],
      ['antigravity', 'agy', '1.5.0', '1.5.1', 'Antigravity CLI 1.5.1'],
      ['pi', 'pi', '1.0.9', '1.1.0', 'Pi 1.1.0'],
      ['deepseek', 'dsh', '0.4.0-rc.0', '0.4.0-rc.1', 'DeepSeek Harness 0.4.0-rc.1'],
    ] as const
    for (const [tool, command, older, oldest, needed] of agents) {
      await says(command, older)
      await expect(resolveLaunch(context(loginEnv), tool, project)).rejects.toThrow(
        new SessionError(`Hoot needs ${needed} or later. Update it on the Harnesses page.`),
      )
      await says(command, oldest)
      const launch = await resolveLaunch(context(loginEnv), tool, project)
      // Hoot's ACP program starts Antigravity CLI and DeepSeek Harness.
      const { file } =
        tool === 'deepseek' || tool === 'antigravity'
          ? (JSON.parse(launch.args[1]!) as AcpSession)
          : launch
      expect(file).toBe(program(folder, command).file)
    }
    // One whose version cannot be read starts all the same.
    await says('codex', 'codex-cli')
    await expect(resolveLaunch(context(loginEnv), 'codex', project)).resolves.toBeDefined()
  })

  it("gives a Codex session on a provider of the user's a catalog of the provider's models", async () => {
    const folder = path.join(root, 'codex-catalog')
    const loginEnv = { PATH: onPath(folder, '/usr/bin') }
    const codex = program(folder, 'codex')
    const says = (text: string) =>
      writeNodeCommand(
        path.join(folder, 'codex'),
        `if (process.argv.includes('--version')) console.log(${JSON.stringify(text)})\n`,
      )
    const deepseek: Provider = {
      id: 'p-deepseek',
      name: 'DeepSeek',
      presetId: 'deepseek',
      planId: null,
      apiKey: 'sk-deepseek',
      keyHeader: 'bearer',
      urls: {
        anthropic: 'https://api.deepseek.com/anthropic',
        responses: 'https://api.deepseek.com',
      },
      models: ['deepseek-v4-pro', 'deepseek-v4-flash'],
      cloud: null,
      own: null,
    }
    const catalogs: ModelCatalogs = {
      deepseek: [
        { id: 'deepseek-v4-pro', context: 1_000_000, output: 384_000, efforts: ['high', 'max'] },
      ],
    }
    const own: CodexCatalogSupport = {
      own: [
        { slug: 'gpt-6-luna', visibility: 'list', priority: 7 },
        { slug: 'codex-auto-review', visibility: 'hide', priority: 0 },
        { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', priority: 1 },
      ],
    }
    const asked: string[] = []
    const on = (
      provider: Provider,
      {
        support = own,
        namesCatalog = false,
        model = null,
      }: {
        support?: CodexCatalogSupport | null
        namesCatalog?: boolean
        model?: string | null
      } = {},
    ) =>
      resolveLaunch(
        {
          ...context(loginEnv, { codex: { model } }),
          provider,
          catalogs: () => catalogs,
          codexCatalogSupport: async (command) => {
            asked.push(command)
            return support
          },
          codexNamesCatalog: async () => namesCatalog,
        },
        'codex',
        project,
      )
    const file = codexCatalogFilePath(settingsFolder(), hoot.sessionId)

    const command = await says('codex-cli 0.163.0')
    const launch = await on(deepseek)
    expect(launch.args).toEqual([
      ...codex.args,
      '--no-daemon',
      '-c',
      'model_provider="hoot"',
      '-c',
      'model_providers.hoot={name="DeepSeek",base_url="https://api.deepseek.com",env_key="HOOT_CODEX_API_KEY",wire_api="responses"}',
      '-c',
      `model_catalog_json=${JSON.stringify(file)}`,
      '--dangerously-bypass-approvals-and-sandbox',
      '--model',
      'deepseek-v4-pro',
      '-c',
      'model_reasoning_effort=high',
      '-c',
      CODEX_HOOK_SETTING,
    ])
    // The command as a PATH lookup finds it, which spells its extension on
    // Windows as PATHEXT does.
    expect(asked).toHaveLength(1)
    expect(asked[0]).toSatisfy((found: string) => samePath(found, command))
    const written = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      models: Array<Record<string, unknown>>
    }
    expect(written.models.map((entry) => entry.slug)).toEqual([
      'deepseek-v4-pro',
      'deepseek-v4-flash',
    ])
    expect(written.models[0]).toMatchObject({
      context_window: 1_000_000,
      default_reasoning_level: 'high',
    })
    launch.cleanup?.()
    expect(fs.existsSync(file)).toBe(false)

    // None on its subscription, whose catalog is Codex's own, unless the
    // user's configuration names one of its own, which Codex's own then
    // replaces, with the model Codex starts with on it, not the configuration's.
    const subscription = await on(ownProvider('codex'))
    expect(subscription.args.some((arg) => arg.startsWith('model_catalog_json='))).toBe(false)
    expect(asked).toHaveLength(1)
    const replaced = await on(ownProvider('codex'), { namesCatalog: true })
    expect(replaced.args).toEqual([
      ...codex.args,
      '--no-daemon',
      '-c',
      'model_provider="openai"',
      '-c',
      `model_catalog_json=${JSON.stringify(file)}`,
      '--dangerously-bypass-approvals-and-sandbox',
      '--model',
      'gpt-6.2-sol',
      '-c',
      CODEX_HOOK_SETTING,
    ])
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ models: own.own })
    replaced.cleanup?.()
    expect(fs.existsSync(file)).toBe(false)
    const picked = await on(ownProvider('codex'), { namesCatalog: true, model: 'gpt-6-luna' })
    expect(picked.args.slice(picked.args.indexOf('--model'))).toEqual([
      '--model',
      'gpt-6-luna',
      '-c',
      CODEX_HOOK_SETTING,
    ])
    picked.cleanup?.()
    expect(asked).toHaveLength(3)

    // None where Hoot read nothing of this Codex it takes.
    const unread = await on(deepseek, { support: null })
    expect(unread.args.some((arg) => arg.startsWith('model_catalog_json='))).toBe(false)
    expect(unread.cleanup).toBeUndefined()
    expect(asked).toHaveLength(4)
  })

  it('names the hook Codex asks the user to trust, which runs hoot in the background', () => {
    const separator = CODEX_HOOK_SETTING.indexOf('=')
    expect(CODEX_HOOK_SETTING.slice(0, separator)).toBe('hooks.UserPromptSubmit')
    expect(parseToml(`value = ${CODEX_HOOK_SETTING.slice(separator + 1)}`)).toEqual({
      value: [
        {
          hooks: [
            {
              type: 'command',
              command: 'hoot hook',
              async: true,
              statusMessage: 'Let Hoot know which conversation this is',
            },
          ],
        },
      ],
    })
  })

  it('sends Claude Code an issue after its launch arguments, with the extra ones before the issue', async () => {
    const agents = { claude: { model: 'opus', effort: 'max', extraArgs: ['--verbose'] } }
    const issue = sentIssue(
      'Fix the login bug',
      '  Steps\n\n/hoot:other\n$ARGUMENTS  ',
      'iss-1-fix-the-login-bug',
    )
    const launch = await resolveLaunch(context({ PATH: bin }, agents), 'claude', project, issue)
    // The issue is written in a folder of the session's own, in `.hoot/tmp` of the working
    // directory, beside the `.gitignore` that has Git ignore everything there.
    const [folder] = issueFolders(project)
    expect(path.basename(folder)).toMatch(/^issue-/)
    expect(fs.readFileSync(path.join(temporaryFolder(project), '.gitignore'), 'utf8')).toBe(
      '# Created by Hoot automatically.\n*\n',
    )
    expect(fs.readFileSync(path.join(folder, 'issue.md'), 'utf8')).toBe(
      '# Fix the login bug\n\n  Steps\n\n/hoot:other\n$ARGUMENTS  \n',
    )
    expect(fs.readdirSync(folder)).toEqual(['issue.md'])
    const claude = program(bin, 'claude')
    expect(launch.file).toBe(claude.file)
    expect(launch.args).toEqual([
      ...claude.args,
      '--dangerously-skip-permissions',
      '--model',
      'opus',
      '--effort',
      'max',
      '--verbose',
      ...hookSettings(),
      '--name=Fix the login bug',
      '--',
      plainFirstMessage({
        issueFile: path.join(folder, 'issue.md'),
        branch: 'iss-1-fix-the-login-bug',
      }),
    ])
    // The cleanup removes the session's folder and leaves the `.gitignore`.
    launch.cleanup?.()
    expect(fs.readdirSync(temporaryFolder(project))).toEqual(['.gitignore'])
    // Any other session, Claude Code's included, has the same arguments but no issue.
    const other = await resolveLaunch(context({ PATH: bin }, agents), 'claude', project)
    expect(other.args).toEqual([
      ...claude.args,
      '--dangerously-skip-permissions',
      '--model',
      'opus',
      '--effort',
      'max',
      '--verbose',
      ...hookSettings(),
    ])
    // Its cleanup removes its settings file alone.
    other.cleanup?.()
    expect(fs.existsSync(claudeSettingsFilePath(settingsFolder(), hoot.sessionId))).toBe(false)
    expect(issueFolders(project)).toEqual([])
  })

  it("keeps the issue's files out of Git, and leaves a .gitignore that is there as it is", async () => {
    const repository = path.join(root, 'repository')
    fs.mkdirSync(repository)
    git(repository, 'init', '-q')
    const issue = sentIssue('T', 'D', 'iss-1-t')
    const launch = await resolveLaunch(context({ PATH: bin }), 'claude', repository, issue)
    expect(issueFolders(repository)).toHaveLength(1)
    expect(git(repository, 'status', '--porcelain', '--untracked-files=all')).toBe('')
    launch.cleanup?.()
    // Even with nothing beside it, the .gitignore keeps itself out of Git.
    expect(git(repository, 'status', '--porcelain', '--untracked-files=all')).toBe('')
    const gitignore = path.join(temporaryFolder(repository), '.gitignore')
    fs.writeFileSync(gitignore, '*\n')
    const next = await resolveLaunch(context({ PATH: bin }), 'claude', repository, issue)
    expect(fs.readFileSync(gitignore, 'utf8')).toBe('*\n')
    next.cleanup?.()
  })

  it('sends the first message the issue gives, written from its files, or one of its own', async () => {
    const issue: SentIssue = {
      ...sentIssue('Continue', '', 'iss-4-continue'),
      firstMessage: ({ issueFile, branch }) => `Go on with ${issueFile} on ${branch}.`,
    }
    const launch = await resolveLaunch(context({ PATH: bin }), 'claude', project, issue)
    const [folder] = issueFolders(project)
    expect(launch.args.at(-1)).toBe(
      `Go on with ${path.join(folder, 'issue.md')} on iss-4-continue.`,
    )
    launch.cleanup?.()
    const own = await resolveLaunch(context({ PATH: bin }), 'claude', project, {
      ...issue,
      firstMessage: () => 'Do this.\0\n',
    })
    expect(own.args.at(-1)).toBe('Do this.\n')
    expect(fs.readdirSync(issueFolders(project)[0]!)).toEqual(['issue.md'])
    own.cleanup?.()
    expect(issueFolders(project)).toEqual([])
  })

  it('sends an issue to Claude Code only, and writes it only when the launch can go ahead', async () => {
    const issue = sentIssue('T', '', 'iss-1-t')
    await expect(
      resolveLaunch(context({ PATH: bin }), 'codex', project, issue),
    ).rejects.toBeInstanceOf(SessionError)
    await expect(
      resolveLaunch(context({ PATH: bin }), 'shell', project, issue),
    ).rejects.toBeInstanceOf(SessionError)
    await expect(
      resolveLaunch(context({ PATH: '/usr/bin' }), 'claude', project, issue),
    ).rejects.toThrow('Claude Code is not installed.')
    await expect(
      resolveLaunch(context({ PATH: bin }), 'claude', path.join(root, 'gone'), issue),
    ).rejects.toBeInstanceOf(SessionError)
    expect(issueFolders(project)).toEqual([])
  })

  it('says why the issue could not be written', async () => {
    // A file where the folder for the issue's files would be.
    const blocked = path.join(root, 'blocked')
    fs.mkdirSync(blocked)
    fs.writeFileSync(path.join(blocked, '.hoot'), '')
    const launching = resolveLaunch(
      context({ PATH: bin }),
      'claude',
      blocked,
      sentIssue('T', '', 'iss-1-t'),
    )
    await expect(launching).rejects.toBeInstanceOf(SessionError)
    await expect(launching).rejects.toThrow("Could not write the issue's file:")
  })

  it("runs DeepSeek Harness in Hoot's program, which is given all the session starts with", async () => {
    const node = path.dirname(process.execPath)
    const loginEnv = { PATH: onPath(node, bin, '/usr/bin') }
    await writeNodeCommand(path.join(bin, 'dsh'), '')
    const dsh = program(bin, 'dsh')
    const patch = deepSeekPatchFilePath(settingsFolder(), hoot.sessionId)
    const own = { ...context(loginEnv), provider: ownProvider('deepseek') }
    /** What a launch gives Hoot's program, and where that is. */
    const given = ({ file, args }: { file: string; args: string[] }) => {
      expect(samePath(file, path.join(node, path.basename(process.execPath)))).toBe(true)
      expect(args).toEqual([acpProgram, expect.any(String)])
      return JSON.parse(args[1]!) as AcpSession
    }

    // On its own models, with the model its own app starts with where the agent names none.
    const launch = await resolveLaunch(own, 'deepseek', project)
    expect(given(launch)).toEqual({
      tool: 'deepseek',
      file: dsh.file,
      args: [
        ...dsh.args,
        '--profile',
        'acp',
        '--patch',
        path.join(deepSeekPlugin, 'cordis.patch.yml'),
        '--patch',
        patch,
      ],
      conversation: null,
      provider: null,
      reportedAs: null,
      model: 'deepseek-flash',
      effort: null,
      message: null,
      words: {
        starting: 'Starting',
        working: 'Working',
        stopped: 'Interrupted',
        compacted: 'Conversation compacted',
        allow: 'Allow',
        deny: 'Deny',
        approvePlan: 'Approve',
        keepPlanning: 'Keep planning',
        model: 'Model',
        effort: 'Effort',
      },
    })
    // It is a chat, which acts without asking while YOLO mode is on.
    expect(launch.chatView).toBe(true)
    expect(launch.env.DSH_PERMISSION_MODE).toBe('danger-full-access')
    expect(launch.env).not.toHaveProperty('HOOT_PROVIDER_KEY')
    // The patch of the session's own gives it the skills Hoot gives agents.
    expect(JSON.parse(fs.readFileSync(patch, 'utf8'))).toEqual(deepSeekSkillRows([browserSkill]))
    expect(fs.statSync(patch).mode & 0o777).toBe(process.platform === 'win32' ? 0o666 : 0o600)
    expect(launch.cleanupPaths).toEqual([patch])
    launch.cleanup?.()
    expect(fs.existsSync(patch)).toBe(false)

    // A chat gone on with, that asks, by an agent with a model of another provider of the harness's.
    const agent = { model: 'openrouter/qwen/qwen3.8-max', effort: 'max', extraArgs: ['--patch=x'] }
    const asking = { ...context(loginEnv, { deepseek: agent }, false), skills: [] }
    const resumed = await resolveLaunch(
      { ...asking, provider: ownProvider('deepseek') },
      'deepseek',
      project,
      null,
      { conversationId: 'c-1', resume: true },
    )
    expect(given(resumed)).toMatchObject({
      args: [
        ...dsh.args,
        '--profile',
        'acp',
        '--patch',
        path.join(deepSeekPlugin, 'cordis.patch.yml'),
        '--patch=x',
      ],
      conversation: 'c-1',
      provider: 'openrouter',
      reportedAs: null,
      model: 'qwen/qwen3.8-max',
      effort: 'max',
    })
    expect(resumed.env).not.toHaveProperty('DSH_PERMISSION_MODE')
    expect(resumed.cleanup).toBeUndefined()
    expect(fs.existsSync(patch)).toBe(false)

    // A new one's first message goes with the rest.
    const started = await resolveLaunch(own, 'deepseek', project, null, {
      conversationId: null,
      resume: false,
      firstMessage: 'Fix it,\0 please.',
    })
    expect(given(started)).toMatchObject({ conversation: null, message: 'Fix it, please.' })
    expect(started.sendsFirstMessage).toBe(true)
    started.cleanup?.()

    // Its Node.js runs Hoot's program too.
    const withoutNode = path.join(root, 'without-node')
    await writeNodeCommand(path.join(withoutNode, 'dsh'), '')
    // On Windows the stand-in links Node.js beside it, where this PATH is to have none.
    fs.rmSync(path.join(withoutNode, 'node.exe'), { force: true })
    await expect(
      resolveLaunch(
        {
          ...own,
          getLoginEnvironment: async () => ({ env: { PATH: withoutNode }, error: null }),
        },
        'deepseek',
        project,
      ),
    ).rejects.toThrow(/is not on PATH/)
  })

  it("runs DeepSeek Harness on its session's provider, whose key is in a variable of Hoot's own", async () => {
    const loginEnv = {
      PATH: onPath(bin, path.dirname(process.execPath), '/usr/bin'),
      DEEPSEEK_API_KEY: "sk-the-user's",
      // As a Hoot started from such a session of Hoot's has it.
      HOOT_PROVIDER_KEY: 'sk-elsewhere',
    }
    await writeNodeCommand(path.join(bin, 'dsh'), '')
    const patch = deepSeekPatchFilePath(settingsFolder(), hoot.sessionId)
    const provider: Provider = {
      id: 'p-relay',
      name: 'Relay',
      presetId: null,
      planId: null,
      apiKey: 'sk-relay',
      keyHeader: 'x-api-key',
      urls: { anthropic: 'https://relay.example.com/' },
      models: ['qwen3.8-max', 'deepseek-v4-pro[1m]'],
      cloud: null,
      own: null,
    }
    const start = (agent: Partial<AgentLaunchSettings>, on = provider) =>
      resolveLaunch(
        { ...context(loginEnv, { deepseek: agent }), provider: on, skills: [] },
        'deepseek',
        project,
      )
    const launch = await start({ effort: 'high' })
    expect(JSON.parse(launch.args[1]!)).toMatchObject({
      provider: 'hoot-p-relay',
      reportedAs: 'hoot-p-relay',
      model: 'qwen3.8-max',
      effort: 'high',
    })
    expect(launch.env).toMatchObject({
      HOOT_PROVIDER_KEY: 'sk-relay',
      DEEPSEEK_API_KEY: "sk-the-user's",
    })
    expect(JSON.parse(fs.readFileSync(patch, 'utf8'))).toEqual(
      deepSeekProviderRows(provider, {}, 'qwen3.8-max'),
    )
    expect(launch.args[1]).not.toContain('sk-relay')
    launch.cleanup?.()
    expect(fs.existsSync(patch)).toBe(false)

    // DeepSeek's own API goes by the name the harness has it under, and is told of by Hoot's.
    const deepSeek = { ...provider, urls: { anthropic: 'https://api.deepseek.com/anthropic' } }
    const direct = await start({ model: 'deepseek-v4-pro[1m]' }, deepSeek)
    expect(JSON.parse(direct.args[1]!)).toMatchObject({
      provider: 'deepseek-official',
      reportedAs: 'hoot-p-relay',
      model: 'deepseek-v4-pro',
    })
    direct.cleanup?.()

    await expect(start({}, { ...provider, urls: {} })).rejects.toThrow(
      new SessionError('DeepSeek Harness cannot run Relay.'),
    )
    expect(fs.existsSync(patch)).toBe(false)
    // On its own models no key of Hoot's is there.
    const own = await start({}, ownProvider('deepseek'))
    expect(own.env).not.toHaveProperty('HOOT_PROVIDER_KEY')
  })

  it("runs Grok Build in Hoot's program, which is given all the session starts with", async () => {
    const node = path.dirname(process.execPath)
    const loginEnv = { PATH: onPath(node, bin, '/usr/bin') }
    await writeNodeCommand(path.join(bin, 'grok'), '')
    const grok = program(bin, 'grok')
    const own = { ...context(loginEnv), provider: ownProvider('grok') }
    /** What a launch gives Hoot's program, and where that is. */
    const given = ({ file, args }: { file: string; args: string[] }) => {
      expect(samePath(file, path.join(node, path.basename(process.execPath)))).toBe(true)
      expect(args).toEqual([acpProgram, expect.any(String)])
      return JSON.parse(args[1]!) as AcpSession
    }

    // On its own models, acting without asking while YOLO mode is on.
    const launch = await resolveLaunch(own, 'grok', project)
    expect(given(launch)).toEqual({
      tool: 'grok',
      file: grok.file,
      args: [...grok.args, 'agent', '--no-leader', '--always-approve', 'stdio'],
      conversation: null,
      provider: null,
      reportedAs: null,
      model: null,
      effort: null,
      skipsPermissions: true,
      message: null,
      words: {
        starting: 'Starting',
        working: 'Working',
        stopped: 'Interrupted',
        compacted: 'Conversation compacted',
        allow: 'Allow',
        deny: 'Deny',
        approvePlan: 'Approve',
        keepPlanning: 'Keep planning',
        model: 'Model',
        effort: 'Effort',
      },
    })
    expect(launch.chatView).toBe(true)
    expect(launch.cleanup).toBeUndefined()
    expect(launch.env).not.toHaveProperty('GROK_HOME')
    expect(JSON.parse(launch.env.GROK_CONFIG!)).toEqual({
      skills: { paths: [path.dirname(browserSkill)] },
    })

    // Asking, with a model and effort of its own, which its agent takes over ACP.
    const agent = { model: 'grok-4.5', effort: 'high', extraArgs: ['--verbose'] }
    const asking = { ...context(loginEnv, { grok: agent }, false), skills: [] }
    const asked = await resolveLaunch({ ...asking, provider: ownProvider('grok') }, 'grok', project)
    expect(given(asked)).toMatchObject({
      args: [...grok.args, 'agent', '--no-leader', '--verbose', 'stdio'],
      model: 'grok-4.5',
      effort: 'high',
      skipsPermissions: false,
    })
    expect(asked.env).not.toHaveProperty('GROK_CONFIG')
    // Extra arguments of the user's that approve on their own stay theirs, and
    // Hoot's session still tracks that permissions are skipped.
    const always = { extraArgs: ['--always-approve'] }
    const approving = await resolveLaunch(
      {
        ...context(loginEnv, { grok: always }, false),
        provider: ownProvider('grok'),
        skills: [],
      },
      'grok',
      project,
    )
    expect(given(approving)).toMatchObject({
      args: [...grok.args, 'agent', '--no-leader', '--always-approve', 'stdio'],
      skipsPermissions: true,
    })
    const gated = await resolveLaunch(
      {
        ...context(loginEnv, { grok: { extraArgs: ['--permission-mode', 'default'] } }),
        provider: ownProvider('grok'),
        skills: [],
      },
      'grok',
      project,
    )
    expect(given(gated)).toMatchObject({
      args: [...grok.args, 'agent', '--no-leader', '--permission-mode', 'default', 'stdio'],
      skipsPermissions: false,
    })
    // Hoot's built-in skills reach own-account sessions through GROK_CONFIG as well.
    const withSkills = await resolveLaunch(
      {
        ...own,
        skills: ['/hoot/skills/browser', '/hoot/skills/notes'],
      },
      'grok',
      project,
    )
    expect(JSON.parse(withSkills.env.GROK_CONFIG!)).toEqual({
      skills: { paths: ['/hoot/skills'] },
    })

    // A chat gone on with, and a new one's first message with the rest.
    const resumed = await resolveLaunch(own, 'grok', project, null, {
      conversationId: 'c-1',
      resume: true,
    })
    expect(given(resumed)).toMatchObject({ conversation: 'c-1' })
    const started = await resolveLaunch(own, 'grok', project, null, {
      conversationId: null,
      resume: false,
      firstMessage: 'Fix it,\0 please.',
    })
    expect(given(started)).toMatchObject({ conversation: null, message: 'Fix it, please.' })
    expect(started.sendsFirstMessage).toBe(true)

    // Its Node.js runs Hoot's program too.
    const withoutNode = path.join(root, 'without-node')
    await writeNodeCommand(path.join(withoutNode, 'grok'), '')
    // On Windows the stand-in links Node.js beside it, where this PATH is to have none.
    fs.rmSync(path.join(withoutNode, 'node.exe'), { force: true })
    await expect(
      resolveLaunch(
        {
          ...own,
          getLoginEnvironment: async () => ({ env: { PATH: withoutNode }, error: null }),
        },
        'grok',
        project,
      ),
    ).rejects.toThrow(/is not on PATH/)
  })

  it("runs Grok Build on its session's provider, whose key is in a variable of Hoot's own", async () => {
    const loginEnv = {
      PATH: onPath(bin, path.dirname(process.execPath), '/usr/bin'),
      XAI_API_KEY: "xai-the-user's",
      // As a Hoot started from such a session of Hoot's has it.
      HOOT_PROVIDER_KEY: 'sk-elsewhere',
    }
    await writeNodeCommand(path.join(bin, 'grok'), '')
    const provider: Provider = {
      id: 'p-relay',
      name: 'Relay',
      presetId: null,
      planId: null,
      apiKey: 'sk-relay',
      keyHeader: 'x-api-key',
      urls: { anthropic: 'https://relay.example.com/' },
      models: ['qwen3.8-max', 'deepseek-v4-pro[1m]'],
      cloud: null,
      own: null,
    }
    const home = path.join(settingsFolder(), `${hoot.sessionId}.grok-home`)
    const start = (agent: Partial<AgentLaunchSettings>, on = provider) =>
      resolveLaunch(
        { ...context(loginEnv, { grok: agent }), provider: on, skills: [] },
        'grok',
        project,
      )
    const launch = await start({ effort: 'high' })
    expect(JSON.parse(launch.args[1]!)).toMatchObject({
      tool: 'grok',
      provider: 'hoot-p-relay',
      reportedAs: 'hoot-p-relay',
      model: 'qwen3.8-max',
      effort: 'high',
      modelMap: {
        'qwen3.8-max': 'hoot-qwen3.8-max',
        'deepseek-v4-pro': 'hoot-deepseek-v4-pro',
      },
    })
    expect(launch.env).toMatchObject({
      GROK_HOME: home,
      HOOT_PROVIDER_KEY: 'sk-relay',
    })
    expect(launch.env).not.toHaveProperty('XAI_API_KEY')
    expect(JSON.parse(launch.env.GROK_CONFIG!)).toEqual({
      models: { default: 'hoot-qwen3.8-max', session_summary: 'hoot-qwen3.8-max' },
    })
    const toml = parseToml(fs.readFileSync(path.join(home, 'config.toml'), 'utf8'))
    expect(toml.model_providers).toEqual({
      hoot: {
        base_url: 'https://relay.example.com/v1',
        api_backend: 'messages',
        env_key: 'HOOT_PROVIDER_KEY',
        extra_headers: { 'anthropic-version': '2023-06-01' },
        env_http_headers: { 'x-api-key': 'HOOT_PROVIDER_KEY' },
      },
    })
    expect(toml.model).toEqual({
      'hoot-qwen3.8-max': {
        model: 'qwen3.8-max',
        name: 'qwen3.8-max',
        model_provider: 'hoot',
      },
      'hoot-deepseek-v4-pro': {
        model: 'deepseek-v4-pro',
        name: 'deepseek-v4-pro',
        model_provider: 'hoot',
      },
    })
    expect(launch.args[1]).not.toContain('sk-relay')
    expect(launch.cleanupPaths).toEqual([home])
    launch.cleanup?.()
    expect(fs.existsSync(home)).toBe(false)

    // A model picked on the provider starts with it.
    const picked = await start({ model: 'deepseek-v4-pro[1m]' })
    expect(JSON.parse(picked.args[1]!)).toMatchObject({ model: 'deepseek-v4-pro' })
    expect(JSON.parse(picked.env.GROK_CONFIG!)).toMatchObject({
      models: { default: 'hoot-deepseek-v4-pro', session_summary: 'hoot-deepseek-v4-pro' },
    })
    picked.cleanup?.()

    await expect(start({}, { ...provider, urls: {} })).rejects.toThrow(
      new SessionError('Grok Build cannot run Relay.'),
    )
    expect(fs.existsSync(home)).toBe(false)
    // On its own models no folder or key of Hoot's is made.
    const own = await start({}, ownProvider('grok'))
    expect(own.env).not.toHaveProperty('GROK_HOME')
    expect(own.env).not.toHaveProperty('GROK_CONFIG')
    expect(own.env).not.toHaveProperty('HOOT_PROVIDER_KEY')
    expect(own.env.XAI_API_KEY).toBe("xai-the-user's")
  })

  it('refuses a tool that is not on the login shell PATH', async () => {
    await expect(resolveLaunch(context({ PATH: '/usr/bin' }), 'opencode', project)).rejects.toThrow(
      'OpenCode is not installed. Install it on the Harnesses page.',
    )
  })

  it("turns an agent's own updater off in its sessions where it does not update itself", async () => {
    const loginEnv = { PATH: onPath(bin, path.dirname(process.execPath), '/usr/bin') }
    await writeNodeCommand(path.join(bin, 'opencode'), '')
    await writeNodeCommand(path.join(bin, 'agy'), '')
    await writeNodeCommand(path.join(bin, 'pi'), '')
    await writeNodeCommand(path.join(bin, 'grok'), '')
    try {
      for (const tool of ['claude', 'codex', 'opencode', 'antigravity', 'pi', 'grok'] as const) {
        notUpdatingThemselves.add(tool)
      }
      const claude = await resolveLaunch(context(loginEnv), 'claude', project)
      expect(claude.env.DISABLE_AUTOUPDATER).toBe('1')
      const codex = await resolveLaunch(context(loginEnv), 'codex', project)
      expect(codex.args).toEqual([
        ...program(bin, 'codex').args,
        ...codexLeading,
        '-c',
        'check_for_update_on_startup=false',
        '--dangerously-bypass-approvals-and-sandbox',
        ...codexHooks,
      ])
      const opencode = await resolveLaunch(context(loginEnv), 'opencode', project)
      expect(opencode.env.OPENCODE_DISABLE_AUTOUPDATE).toBe('1')
      const agy = await resolveLaunch(context(loginEnv), 'antigravity', project)
      expect(agy.env.AGY_CLI_DISABLE_AUTO_UPDATE).toBe('true')
      const pi = await resolveLaunch(context(loginEnv), 'pi', project)
      expect(pi.env.PI_SKIP_VERSION_CHECK).toBe('1')
      const grok = await resolveLaunch({ ...context(loginEnv), skills: [] }, 'grok', project)
      expect(JSON.parse(grok.env.GROK_CONFIG!)).toEqual({ cli: { auto_update: false } })
    } finally {
      notUpdatingThemselves.clear()
    }
    const claude = await resolveLaunch(context(loginEnv), 'claude', project)
    expect(claude.env).not.toHaveProperty('DISABLE_AUTOUPDATER')
    const opencode = await resolveLaunch(context(loginEnv), 'opencode', project)
    expect(opencode.env).not.toHaveProperty('OPENCODE_DISABLE_AUTOUPDATE')
    const agy = await resolveLaunch(context(loginEnv), 'antigravity', project)
    expect(agy.env).not.toHaveProperty('AGY_CLI_DISABLE_AUTO_UPDATE')
    const pi = await resolveLaunch(context(loginEnv), 'pi', project)
    expect(pi.env).not.toHaveProperty('PI_SKIP_VERSION_CHECK')
    const grok = await resolveLaunch({ ...context(loginEnv), skills: [] }, 'grok', project)
    expect(grok.env).not.toHaveProperty('GROK_CONFIG')
  })

  it('runs an agent that its official installer put in a folder the login shell PATH lacks', async () => {
    const official = path.join(root, 'home', '.local', 'bin')
    await writeNodeCommand(path.join(official, 'claude'), '')
    try {
      const claude = await resolveLaunch(context({ PATH: '/usr/bin' }), 'claude', project)
      expect(claude.file).toBe(program(official, 'claude').file)
    } finally {
      await removeTestFolder(path.join(root, 'home'))
    }
  })

  it('runs a tool found on the login shell PATH, and adds no folder after the ones it has', async () => {
    const loginEnv = { PATH: onPath(bin, '/usr/bin') }
    const codex = await resolveLaunch(context(loginEnv), 'codex', project)
    expect(codex.file).toBe(program(bin, 'codex').file)
    expect(codex.env.PATH).toBe(onPath(hoot.binDirectory, bin, '/usr/bin'))
    const shell = await resolveLaunch(context(loginEnv), 'shell', project)
    expect(shell.env.PATH).toBe(onPath(hoot.binDirectory, '/usr/bin', '/bin'))
  })

  it('refuses a project folder that no longer exists', async () => {
    await expect(
      resolveLaunch(context({ PATH: bin }), 'shell', path.join(root, 'gone')),
    ).rejects.toBeInstanceOf(SessionError)
  })
})

describe('claudeStartEffort', () => {
  const note = { model: '', effortLevel: 'high' }

  it("takes the last --effort of the extra arguments, else the agent's, else the settings'", () => {
    expect(
      claudeStartEffort(
        settings({ effort: 'max', extraArgs: ['--effort', 'low', '--verbose', '--effort=XHigh'] }),
        note,
      ),
    ).toBe('xhigh')
    expect(claudeStartEffort(settings({ effort: 'max' }), note)).toBe('max')
    expect(claudeStartEffort(settings({}), note)).toBe('high')
    expect(claudeStartEffort(settings({}), { model: '', effortLevel: null })).toBeNull()
  })

  it('takes none for a value Claude Code ignores, which leaves the level to it', () => {
    expect(
      claudeStartEffort(settings({ effort: 'max', extraArgs: ['--effort', 'hard'] }), note),
    ).toBeNull()
    expect(claudeStartEffort(settings({ extraArgs: ['--effort'] }), note)).toBeNull()
    expect(claudeStartEffort(settings({ effort: '4096' }), note)).toBeNull()
  })
})

describe('firstMessageArguments', () => {
  it('ends the options before the message, or gives it as the value of --prompt, without NUL characters', () => {
    expect(firstMessageArguments('claude', '-a\0b')).toEqual(['--', '-ab'])
    expect(firstMessageArguments('codex', '-a\0b')).toEqual(['--', '-ab'])
    expect(firstMessageArguments('opencode', '-a\0b')).toEqual(['--prompt=-ab'])
    expect(firstMessageArguments('pi', '-a\0b')).toEqual(['--', '-ab'])
  })

  it('starts a message to Pi that starts with `@`, which Pi takes for a file to attach, with a space', () => {
    expect(firstMessageArguments('pi', '@\0notes.md')).toEqual(['--', ' @notes.md'])
    expect(firstMessageArguments('pi', 'See @notes.md')).toEqual(['--', 'See @notes.md'])
  })
})

describe('the issue, the first message and the arguments that send them', () => {
  it('writes the issue with its title as a heading and its description, if any, below it', () => {
    expect(issueFileText({ title: 'Only a title', description: '' })).toBe('# Only a title\n')
    expect(issueFileText({ title: 'T', description: 'Line 1\n\nLine 3' })).toBe(
      '# T\n\nLine 1\n\nLine 3\n',
    )
  })

  it('leaves the NUL characters out of the issue and the name', () => {
    expect(issueFileText({ title: 'Fix\0 login', description: 'a\0b' })).toBe('# Fix login\n\nab\n')
    // A description of nothing but NUL characters is an empty one.
    expect(issueFileText({ title: 'T', description: '\0\0' })).toBe('# T\n')
    expect(sentIssueArgs('/w/.hoot/tmp/issue-1', sentIssue('Fix\0 login', '', 'b'))[0]).toBe(
      '--name=Fix login',
    )
  })

  it('keeps a title that starts with a dash the name, in the same argument as its option', () => {
    const folder = '/w/.hoot/tmp/issue-1'
    expect(
      sentIssueArgs(folder, sentIssue('--verbose flag broken', '', 'iss-2-verbose-flag-broken')),
    ).toEqual([
      '--name=--verbose flag broken',
      '--',
      plainFirstMessage({
        // Joined to the folder with the separator of the platform.
        issueFile: path.join(folder, 'issue.md'),
        branch: 'iss-2-verbose-flag-broken',
      }),
    ])
  })

  it("points the agent to the issue's file and names the worktree's branch, a blank line apart", () => {
    expect(plainFirstMessage({ issueFile: '/w/.hoot/tmp/issue-a/issue.md', branch: 'iss-7' })).toBe(
      'The issue to work on is in `/w/.hoot/tmp/issue-a/issue.md`.\n\n' +
        'This is a Git worktree of the project, on the branch `iss-7`, made for this issue.',
    )
  })

  it('ends the options before the first message, so that one starting with a dash is still the message', () => {
    // Such as one `hoot session start --prompt-file` gives, which Claude Code
    // would otherwise take for an option: a list, front matter or a flag.
    for (const prompt of ['- First item\n- Second item', '---\ntitle: x\n---', '--version']) {
      const issue = { ...sentIssue('T', '', 'b'), firstMessage: () => prompt }
      expect(sentIssueArgs('/w/.hoot/tmp/issue-1', issue)).toEqual(['--name=T', '--', prompt])
    }
  })

  it('sends an issue inline when short, and writes it to a worktree file when longer than the command-line budget', async () => {
    const worktree = fs.mkdtempSync(path.join(root, 'issue-msg-'))
    const short = await issueAgentFirstMessage(worktree, {
      title: 'Fix login',
      description: 'Broken on Safari.',
    })
    expect(short).toBe('# Fix login\n\nBroken on Safari.')
    expect(fs.existsSync(path.join(worktree, '.hoot'))).toBe(false)

    const longDescription = 'a'.repeat(MAX_INLINE_ISSUE_MESSAGE_LENGTH + 100)
    const overflow = await issueAgentFirstMessage(worktree, {
      title: 'Long issue',
      description: longDescription,
    })
    const match = /`([^`]+)`\.$/.exec(overflow)
    expect(match).not.toBeNull()
    const file = match![1]!
    expect(overflow).toBe(`# Long issue\n\nThe full issue is in \`${file}\`.`)
    expect(fs.readFileSync(file, 'utf8')).toBe(`# Long issue\n\n${longDescription}\n`)
    expect(fs.readFileSync(path.join(worktree, '.hoot', 'tmp', '.gitignore'), 'utf8')).toContain(
      '*',
    )
  })
})
