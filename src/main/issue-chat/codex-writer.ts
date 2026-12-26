import fs from 'node:fs/promises'
import path from 'node:path'
import { messages } from '../../shared/i18n/messages'
import type { ChatActivity, ChatTurnAttachment } from '../../shared/issue-chat'
import { effortArguments, modelArguments } from '../../shared/launch-command'
import { agentModels, canRun, catalogModelOf, type ModelCatalogs } from '../../shared/providers'
import { removeEnvVariable, setEnvVariable, type Env } from '../env/env'
import { codexSessionCatalog, type CodexCatalogSupport } from '../providers/codex-catalog'
import { CODEX_KEY_VARIABLE, codexProviderLaunch, tomlString } from '../providers/codex-config'
import {
  agentKeyOf,
  CliIssueWriter,
  objectOf,
  OwnFolder,
  RunFiles,
  shownAttachments,
  textOf,
  type CliEnd,
  type CliEvent,
  type CliEvents,
  type CliWriterOptions,
  type CliWriterTurn,
  type WriterCli,
} from './cli-writer'
import { readableFolders } from './issue-writer'
import { turnText, type WriterJob } from './turns'
import type { SessionWriterAgent } from './writer-agent'

/**
 * The chat's agent where the user picked a Codex one to write issues: Codex,
 * run as that agent's sessions run it (its provider, model and effort
 * level), asked to turn what the user says into an issue about one of their
 * projects, as the OpenCode one is (see `IssueWriter`). Each turn runs
 * `codex exec` once (see `CliIssueWriter`), which goes on with the
 * conversation of Codex's the chat's goes on in, which Codex names. It runs
 * without the user's configuration, rules, hooks, plugins, skills and the
 * instructions of the folders it reads, without subagents, goals, web
 * search and questions to the user, with the issue writer's instructions in
 * place of Codex's own. Codex has no tool that reads a file but its shell,
 * which a permission profile of the writer's own keeps to reading the folder
 * it works in, which holds nothing, the folders of what is attached and the
 * system's own, without writing anywhere or reaching the network, and which
 * sees none of the run's environment but the plainest variables, so not the
 * provider's key. On a provider of the user's, its conversations go into a
 * folder of Codex's own, the writer's (see `CodexWriterOptions.homeFolder`);
 * on Codex's own sign-in, into the user's, where that sign-in is, so that
 * the instructions the user gave Codex in that folder's AGENTS.md, which
 * nothing else keeps out, come with each message. One that names an issue or
 * is only asked has no tool at all, and Codex keeps nothing of what is only
 * asked.
 */

/** The largest picture shown to the model with a message, as Codex reads it in whole. */
const MAX_SHOWN_PICTURE_BYTES = 30 * 1024 * 1024

/**
 * How long a run may stay silent before it is given up on: Codex tells
 * nothing while the model thinks, which can take minutes, and nothing gives
 * up on a request whose answer never starts.
 */
const SILENCE_MS = 600_000

/**
 * How often a run tries a request of a provider of the user's again, and a
 * stream that broke off, before it fails: Codex itself tries more.
 */
const PROVIDER_LIMITS = { request_max_retries: 2, stream_max_retries: 2 }

/** The name of the permission profile the shell of a run keeps to. */
const PROFILE = 'writer'

/** Codex's features a run goes without. */
const FEATURES_OFF = [
  'plugins',
  'hooks',
  'multi_agent',
  'goals',
  // Else a provider that cannot be reached is tried again without end.
  'unbounded_connection_retries',
  // Else Codex runs the user's login shell outside its sandbox as it starts.
  'shell_snapshot',
]

/** What one that writes no issue goes without: those, and Codex's tools. */
const TOOLS_OFF_TOO = [...FEATURES_OFF, 'shell_tool', 'view_image']

/** The settings of a run, beside its provider, model and profile. */
const SETTINGS = [
  'check_for_update_on_startup=false',
  'analytics.enabled=false',
  // Without the instructions of the folders it reads.
  'project_doc_max_bytes=0',
  'skills.include_instructions=false',
  'skills.bundled.enabled=false',
  'approval_policy="never"',
  'web_search="disabled"',
  'tools.experimental_request_user_input.enabled=false',
  'agents.enabled=false',
  'allow_login_shell=false',
  // Its shell sees the plainest variables alone: not the provider's key.
  'shell_environment_policy.inherit="core"',
]

/** What a run that failed for `error` came to. */
const failed = (error: Error): CliEnd => ({ kind: 'failed', error })

/**
 * What the shell of a run may read, the folder it works in and those of
 * what is attached among it, as Codex's permission profile takes it, and
 * write nothing: on macOS, where the plainest profile lets it read and write
 * the temporary folders all users share, not those.
 */
export function codexWriterFilesystem(platform: NodeJS.Platform): string {
  const entries = [
    ['":minimal"', 'read'],
    ['":workspace_roots"', 'read'],
    ...(platform === 'darwin'
      ? [
          ['"/private/tmp"', 'deny'],
          ['"/private/var/tmp"', 'deny'],
        ]
      : []),
  ]
  return `{${entries.map(([name, access]) => `${name}="${access}"`).join(', ')}}`
}

/**
 * The arguments of a run, after those that run Codex (see
 * `CodexWriterOptions.command`): `codex exec` with JSON lines out, its
 * provider, catalog, model and effort level as its sessions take them, the
 * writer's restrictions (see the top of this file), its instructions, the
 * folders of what is attached as folders it reads in, the conversation it
 * goes on with, where it does, and the pictures shown with the message.
 */
export function codexWriterArguments(run: {
  job: WriterJob
  /** The arguments that run the provider (see `codexProviderLaunch`). */
  provider: readonly string[]
  /** The file of the catalog of the provider's models; `null` for none. */
  catalog: string | null
  model: string | null
  effort: string | null
  /** The file of the writer's instructions. */
  instructions: string
  /** Where the user's Codex keeps its sign-in; `null` for Codex's default. */
  credentialsStore: string | null
  folders: readonly string[]
  /** The conversation it goes on with; `null` for a new one. */
  thread: string | null
  pictures: readonly string[]
  platform: NodeJS.Platform
}): string[] {
  return [
    'exec',
    '--json',
    '--skip-git-repo-check',
    ...run.provider,
    ...(run.catalog === null ? [] : ['-c', `model_catalog_json=${tomlString(run.catalog)}`]),
    ...(run.model === null ? [] : modelArguments('codex', run.model)),
    ...(run.effort === null ? [] : effortArguments('codex', run.effort)),
    '--ignore-user-config',
    '--ignore-rules',
    ...(run.job === 'ask' ? ['--ephemeral'] : []),
    ...(run.job === 'write' ? FEATURES_OFF : TOOLS_OFF_TOO).flatMap((feature) => [
      '--disable',
      feature,
    ]),
    ...SETTINGS.flatMap((setting) => ['-c', setting]),
    '-c',
    `model_instructions_file=${tomlString(run.instructions)}`,
    '-c',
    `default_permissions="${PROFILE}"`,
    '-c',
    `permissions.${PROFILE}.filesystem=${codexWriterFilesystem(run.platform)}`,
    ...(run.credentialsStore === null
      ? []
      : ['-c', `cli_auth_credentials_store=${tomlString(run.credentialsStore)}`]),
    ...run.folders.flatMap((folder) => ['--add-dir', folder]),
    // Everything above goes before it, as Codex takes none of it after it.
    ...(run.thread === null ? [] : ['resume', run.thread]),
    ...run.pictures.flatMap((file) => ['-i', file]),
  ]
}

/**
 * How a run of an agent runs its provider: as the agent's sessions run it
 * (see `codexProviderLaunch`), on a provider of the user's with fewer tries
 * of a request (see `PROVIDER_LIMITS`); with whether the model is shown
 * pictures: Codex's own models are, another where models.dev says it takes
 * them. Throws, in words the chat shows, where Codex cannot run the provider.
 */
export function codexWriterLaunch(
  agent: SessionWriterAgent,
  catalogs: ModelCatalogs,
): ReturnType<typeof codexProviderLaunch> & { pictures: boolean } {
  const { provider } = agent
  if (!canRun(provider, 'codex')) {
    throw new Error(messages().agents.cannotRunProvider('Codex', provider.name))
  }
  if (provider.own !== null) {
    return {
      ...codexProviderLaunch(provider, agent.model, agent.effort, catalogs),
      pictures: true,
    }
  }
  const launch = codexProviderLaunch(provider, agent.model, agent.effort, catalogs, PROVIDER_LIMITS)
  const listed =
    launch.model === null ? null : catalogModelOf(catalogs, 'codex', provider, launch.model)
  return { ...launch, pictures: listed?.input?.includes('image') ?? false }
}

/** Whether a file with these first bytes is a picture Codex shows the model: a PNG, a JPEG, a GIF or a WebP. */
export function codexPicture(bytes: Buffer): boolean {
  const text = (start: number, end: number) => bytes.toString('latin1', start, end)
  return (
    text(0, 8) === '\x89PNG\r\n\x1a\n' ||
    (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    text(0, 6) === 'GIF87a' ||
    text(0, 6) === 'GIF89a' ||
    (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP')
  )
}

/** Whether Codex shows the model a file attached as a picture (see `codexPicture`); not one it cannot read. */
async function codexTakesPicture(file: string): Promise<boolean> {
  const handle = await fs.open(file, 'r').catch(() => null)
  if (handle === null) return false
  try {
    const bytes = Buffer.alloc(12)
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)
    return codexPicture(bytes.subarray(0, bytesRead))
  } catch {
    return false
  } finally {
    await handle.close().catch(() => {})
  }
}

/**
 * A command the shell of a run runs, as the chat shows it: without the
 * shell that runs it, and with what is attached by its name.
 */
export function codexCommandTarget(
  command: string,
  attachments: readonly ChatTurnAttachment[],
): string {
  const wrapped = /^\S*\/(?:ba|z)?sh -l?c '([\s\S]*)'$/.exec(command)
  let shown = wrapped === null ? command : wrapped[1].replaceAll(`'\\''`, `'`)
  const named = attachments
    .map((attachment) => ({ path: path.resolve(attachment.path), name: attachment.name }))
    .toSorted((a, b) => b.path.length - a.path.length)
  for (const attachment of named) shown = shown.replaceAll(attachment.path, attachment.name)
  return shown.replace(/\s+/g, ' ').trim()
}

/** What the agent is doing, as an event of Codex's tells; none for an event that tells nothing of it. */
export function codexEventActivity(
  event: CliEvent,
  attachments: readonly ChatTurnAttachment[],
): ChatActivity[] {
  const item = objectOf(event.item)
  switch (event.type) {
    case 'turn.started':
      return [{ kind: 'thinking' }]
    case 'item.started':
      return item.type === 'command_execution'
        ? [
            {
              kind: 'tool',
              tool: 'run',
              target: codexCommandTarget(textOf(item.command), attachments),
            },
          ]
        : []
    case 'item.completed':
      if (item.type === 'agent_message') return [{ kind: 'writing' }]
      return item.type === 'reasoning' || item.type === 'command_execution'
        ? [{ kind: 'thinking' }]
        : []
    case 'error': {
      // Codex says so as it tries again, why in brackets.
      const message = textOf(event.message)
      if (!message.startsWith('Reconnecting')) return []
      return [{ kind: 'retrying', message: /\((.*)\)\s*$/s.exec(message)?.[1] ?? '' }]
    }
    default:
      return []
  }
}

/** Why a run ended without an answer, as Codex's error output says. */
function stderrFailure(stderr: string, code: number | null): Error {
  const said = stderr
    .split('\n')
    .map((line) => line.trim())
    .find((line) => /^error: /i.test(line))
  if (said !== undefined) return new Error(said.replace(/^error: /i, ''))
  return new Error(messages().tasks.writer.endedWithoutAnswer('Codex', code))
}

/**
 * What the events of a run of Codex's tell (see `CliEvents`): the
 * conversation it names as it starts, what it does, and how its turn ended;
 * its answer is its last message.
 */
function codexEvents(attachments: readonly ChatTurnAttachment[]): CliEvents {
  let thread: string | null = null
  let answer = ''
  let completed = false
  /** Why the turn failed, as Codex says. */
  let turnFailed: string | null = null
  /** The last error Codex told of other than its tries again, which comes before its turn fails. */
  let lastError: string | null = null
  return {
    take(event) {
      const item = objectOf(event.item)
      const message = textOf(event.message)
      if (event.type === 'thread.started' && textOf(event.thread_id) !== '') {
        thread = textOf(event.thread_id)
      } else if (event.type === 'item.completed' && item.type === 'agent_message') {
        answer = textOf(item.text)
      } else if (event.type === 'turn.completed') {
        completed = true
      } else if (event.type === 'turn.failed') {
        turnFailed =
          textOf(objectOf(event.error).message) ||
          lastError ||
          messages().tasks.writer.couldNotAnswer
      } else if (event.type === 'error' && message !== '' && !message.startsWith('Reconnecting')) {
        lastError = message
      }
      return codexEventActivity(event, attachments)
    },
    conversation: () => thread,
    kept: () => thread !== null,
    end(code, stderr) {
      if (turnFailed !== null) return failed(new Error(turnFailed))
      if (completed && code === 0) return { kind: 'answered', text: answer }
      if (stderr.includes('no rollout found for thread id')) return { kind: 'lost' }
      if (lastError !== null) return failed(new Error(lastError))
      return failed(stderrFailure(stderr, code))
    },
  }
}

/**
 * What of the user's configuration of Codex a run on Codex's own sign-in
 * takes, as its sessions do: the model and effort level, for an agent that
 * names none, and where Codex keeps its sign-in
 * (`cli_auth_credentials_store`); `null` for Codex's default.
 */
export interface CodexUserConfig {
  model: string | null
  reasoningEffort: string | null
  credentialsStore: string | null
}

export interface CodexWriterOptions extends CliWriterOptions {
  /**
   * How Codex is run, as its sessions run it: the program and the arguments
   * before Codex's own (see `commandProgram`), the environment, the login
   * shell's, and the agent's command, as `catalogSupport` takes it. Throws,
   * in words the chat shows, where it cannot run, as where it is not
   * installed.
   */
  command(): Promise<{ file: string; args: string[]; env: Env; command: string }>
  /**
   * What Hoot read of the Codex a command runs for the catalogs of its
   * sessions (see `readCodexCatalogSupport`); `null` where it has none.
   */
  catalogSupport(command: string, env: Env): Promise<CodexCatalogSupport | null>
  /**
   * What the user's configuration of Codex, for the environment `env`, says
   * that runs on Codex's own sign-in, which go without that configuration,
   * take from it (see `CodexUserConfig`).
   */
  userConfig(env: Env): Promise<CodexUserConfig>
  /**
   * Where each run's catalog and instructions go, a file each (see
   * `RunFiles`), removed as it ends.
   */
  settingsFolder: string
  /**
   * The folder of Codex's own (its `CODEX_HOME`) of the runs on a provider
   * of the user's, which holds their conversations, which a Hoot that
   * started afresh goes on with none of: emptied before its first run.
   */
  homeFolder: string
  catalogs(): ModelCatalogs
  /** The system it runs on, which decides the folders its shell is kept out of; this one's by default. */
  platform?: NodeJS.Platform
}

/** A turn of the chat's, with the agent that writes in place of its id (see `CliWriterTurn`). */
export type CodexWriterTurn = CliWriterTurn<SessionWriterAgent>

/** Codex's part in writing issues (see `WriterCli`). */
function codexCli(options: CodexWriterOptions, files: RunFiles): WriterCli<SessionWriterAgent> {
  const log = options.log ?? ((message: string) => console.error(message))
  const homeFolder = new OwnFolder(options.homeFolder, log, "Codex's conversations")
  const platform = options.platform ?? process.platform
  return {
    label: 'Codex',
    agentKey: agentKeyOf,
    // Codex names its conversations.
    newConversation: () => null,
    async plan(turn) {
      const { provider } = turn.agent
      const catalogs = options.catalogs()
      const launch = codexWriterLaunch(turn.agent, catalogs)
      const command = await options.command()
      const own = provider.own !== null
      // As its sessions do: a catalog of the provider's models, where Codex takes one.
      const support = own ? null : await options.catalogSupport(command.command, command.env)
      const catalog =
        support === null
          ? null
          : JSON.stringify(
              codexSessionCatalog({
                models: agentModels('codex', provider, catalogs),
                model: launch.model,
                catalogModel: (id) => catalogModelOf(catalogs, 'codex', provider, id),
                own: support.own,
              }),
            )
      const home = own ? null : await homeFolder.ready()
      const config = own ? await options.userConfig(command.env) : null
      const model = launch.model ?? config?.model ?? null
      const effort = launch.effort ?? config?.reasoningEffort ?? null
      const attachments = await Promise.all(
        (await shownAttachments(turn.attachments, launch.pictures, MAX_SHOWN_PICTURE_BYTES)).map(
          async (attachment) =>
            attachment.shown && !(await codexTakesPicture(attachment.path))
              ? { ...attachment, shown: false }
              : attachment,
        ),
      )
      const folders = await readableFolders(turn)
      const input = turnText(turn, attachments)
      const env = { ...command.env }
      removeEnvVariable(env, CODEX_KEY_VARIABLE)
      if (home !== null) setEnvVariable(env, 'CODEX_HOME', home)
      for (const [name, value] of Object.entries(launch.env)) setEnvVariable(env, name, value)
      return {
        async prepare(conversation) {
          const instructions = await files.write('.md', options.instructions(turn.job))
          const written = [instructions]
          let catalogFile: string | null = null
          try {
            if (catalog !== null) catalogFile = await files.write('.codex-models.json', catalog)
          } catch (error) {
            await files.remove(written)
            throw error
          }
          if (catalogFile !== null) written.push(catalogFile)
          const args = [
            ...command.args,
            ...codexWriterArguments({
              job: turn.job,
              provider: launch.args,
              catalog: catalogFile,
              model,
              effort,
              instructions,
              credentialsStore: config?.credentialsStore ?? null,
              folders,
              thread: conversation.resume ? conversation.id : null,
              pictures: attachments
                .filter((attachment) => attachment.shown)
                .map((attachment) => attachment.path),
              platform,
            }),
          ]
          return {
            run: { file: command.file, args, env, input },
            events: codexEvents(turn.attachments),
            dispose: () => files.remove(written),
          }
        },
      }
    },
  }
}

/** The chat's agent in Codex (see the top of this file). */
export class CodexIssueWriter extends CliIssueWriter<SessionWriterAgent> {
  constructor(options: CodexWriterOptions) {
    const log = options.log ?? ((message: string) => console.error(message))
    super(codexCli(options, new RunFiles(options.settingsFolder, log, "Codex's settings")), {
      ...options,
      silenceMs: options.silenceMs ?? SILENCE_MS,
    })
  }
}
