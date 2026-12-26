import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { messages } from '../../shared/i18n/messages'
import type { ChatActivity } from '../../shared/issue-chat'
import { effortArguments, modelArguments } from '../../shared/launch-command'
import {
  catalogModelOf,
  namesClaudeModel,
  type ModelCatalogs,
  type ModelMap,
  type Provider,
} from '../../shared/providers'
import { setEnvVariable, type Env } from '../env/env'
import { claudeSessionEnv, claudeSessionModel } from '../providers/claude-config'
import { claudeProviderNote } from '../session/launch'
import {
  agentKeyOf,
  CliIssueWriter,
  lastLine,
  objectOf,
  RunFiles,
  shownAttachments,
  textOf,
  type CliEvent,
  type CliEvents,
  type CliWriterOptions,
  type CliWriterTurn,
  type WriterCli,
} from './cli-writer'
import { readableFolders, toolTarget } from './issue-writer'
import type { ShownAttachment } from './issue-writer-protocol'
import { turnText, type WriterJob } from './turns'

/**
 * The chat's agent where the user picked a Claude Code one to write issues:
 * Claude Code, run as that agent's sessions run it (its provider, model and
 * effort level), asked to turn what the user says into an issue about one of
 * their projects, as the OpenCode one is (see `IssueWriter`). Each turn runs
 * Claude Code once without its terminal interface (see `CliIssueWriter`),
 * which goes on with the conversation of Claude Code's the chat's goes on
 * in. It runs restricted: without the user's own settings, and so without
 * their hooks, plugins, permissions and instructions, without MCP servers,
 * skills and commands, with nothing but its tools that look at files, and in
 * a folder of its own that holds nothing, so that it can look at what is
 * attached alone. One that names an issue or is only asked has no tool at
 * all, and Claude Code keeps nothing of what is only asked.
 */

/**
 * How often Claude Code tries a request again before it gives up and says
 * why, which it otherwise does for minutes; as often as the OpenCode one
 * tries a model it cannot reach.
 */
const REQUEST_TRIES = 3

/** The tools of Claude Code's the agent has to write an issue: those that look at files. */
const LOOKING_TOOLS = 'Read,Grep,Glob'

/** The largest picture shown to the model with a message, as Claude Code reads it in whole. */
const MAX_SHOWN_PICTURE_BYTES = 30 * 1024 * 1024

/** The media types of pictures by their extensions; Claude Code makes any other kind it reads a PNG. */
const PICTURE_TYPES: Readonly<Record<string, string>> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
}

/** The media type a picture is sent with, by its extension. */
export function pictureType(file: string): string {
  const extension = path.extname(file).toLowerCase()
  return PICTURE_TYPES[extension] ?? `image/${extension.slice(1) || 'png'}`
}

/** The agent of Hoot's that writes issues in Claude Code, as its sessions would start it. */
export interface ClaudeWriterAgent {
  provider: Provider
  /** The model it starts with; `null` for its provider's first, or Claude Code's own default. */
  model: string | null
  /** The effort level it starts at; `null` for its model's own. */
  effort: string | null
  /** The models of its provider it maps Claude Code's roles to. */
  modelMap: ModelMap
  /** Whether it leaves to Claude Code each role it does not map (see `leavesRolesToClaude`). */
  leavesRoles: boolean
}

/**
 * Whether the model an agent runs takes pictures: Claude's own do, as on its
 * subscription and through a cloud, and one models.dev says does.
 */
export function claudeTakesPictures(agent: ClaudeWriterAgent, catalogs: ModelCatalogs): boolean {
  const { provider } = agent
  if (provider.own !== null || provider.cloud !== null) return true
  const runs = claudeSessionModel(provider, agent.model, agent.modelMap, agent.leavesRoles)
  // A role left to Claude Code runs a model of Claude's.
  if (runs === null) return agent.leavesRoles
  if (namesClaudeModel(runs)) return true
  return catalogModelOf(catalogs, 'claude', provider, runs)?.input?.includes('image') ?? false
}

/**
 * The settings a run starts with, in place of the user's own: those of a
 * session of the agent's (see `claudeCodeSettings`), its provider's
 * environment, its model and its effort level, without Hoot's hooks.
 */
export function claudeWriterSettings(
  agent: ClaudeWriterAgent,
  catalogs: ModelCatalogs,
  /** The names of the variables of the environment the run starts with. */
  variables: readonly string[],
): Record<string, unknown> {
  const { provider } = agent
  const note = claudeProviderNote(provider, agent, agent.modelMap, agent.leavesRoles, catalogs)
  const env = claudeSessionEnv(
    provider,
    { model: agent.model, modelMap: agent.modelMap, leavesRoles: agent.leavesRoles },
    variables,
    (id) => catalogModelOf(catalogs, 'claude', provider, id),
  )
  return {
    env,
    model: note.model,
    ...(note.effortLevel === null ? {} : { effortLevel: note.effortLevel }),
  }
}

/**
 * The arguments of a run, after those that run Claude Code (see
 * `ClaudeWriterOptions.command`): no terminal interface, a message in and
 * events out as JSON lines, restricted (see the top of this file), the
 * issue writer's instructions in place of Claude Code's own, the settings
 * file, the agent's model and effort level as its sessions take them, the
 * folders it may look in besides its own, and the conversation it starts or
 * goes on with.
 */
export function claudeWriterArguments(run: {
  job: WriterJob
  instructions: string
  agent: Pick<ClaudeWriterAgent, 'model' | 'effort'>
  settingsFile: string
  readable: readonly string[]
  sessionId: string
  resume: boolean
}): string[] {
  const { agent } = run
  return [
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--restricted',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--tools',
    run.job === 'write' ? LOOKING_TOOLS : '',
    ...(run.job === 'ask' ? ['--no-session-persistence'] : []),
    '--permission-mode',
    'dontAsk',
    '--system-prompt',
    run.instructions,
    '--settings',
    run.settingsFile,
    ...(agent.model === null ? [] : modelArguments('claude', agent.model)),
    ...(agent.effort === null ? [] : effortArguments('claude', agent.effort)),
    ...run.readable.flatMap((folder) => ['--add-dir', folder]),
    ...(run.resume ? ['--resume', run.sessionId] : ['--session-id', run.sessionId]),
  ]
}

/**
 * The message of a turn as Claude Code takes it in: the turn's text, and
 * each picture shown with it.
 */
async function turnMessage(
  turn: ClaudeWriterTurn,
  attachments: readonly ShownAttachment[],
  sessionId: string,
): Promise<string> {
  const pictures = await Promise.all(
    attachments
      .filter((attachment) => attachment.shown)
      .map(async (attachment) => ({
        type: 'image',
        source: {
          type: 'base64',
          media_type: pictureType(attachment.path),
          data: (await fs.readFile(attachment.path)).toString('base64'),
        },
      })),
  )
  const content = [{ type: 'text', text: turnText(turn, attachments) }, ...pictures]
  return `${JSON.stringify({
    type: 'user',
    message: { role: 'user', content },
    parent_tool_use_id: null,
    session_id: sessionId,
  })}\n`
}

/** What the agent is doing, as an event of Claude Code's tells; none for an event that tells nothing of it. */
export function eventActivity(
  event: CliEvent,
  attachments: ClaudeWriterTurn['attachments'],
): ChatActivity[] {
  switch (event.type) {
    case 'system':
      if (event.subtype === 'api_retry') return [{ kind: 'retrying', message: '' }]
      if (event.subtype === 'status' && event.status === 'requesting') return [{ kind: 'thinking' }]
      return []
    case 'stream_event': {
      const inner = objectOf(event.event)
      if (inner.type !== 'content_block_start') return []
      const kind = objectOf(inner.content_block).type
      if (kind === 'thinking' || kind === 'redacted_thinking') return [{ kind: 'thinking' }]
      if (kind === 'text') return [{ kind: 'writing' }]
      return []
    }
    case 'assistant': {
      const content = objectOf(event.message).content
      return (Array.isArray(content) ? content : [])
        .map(objectOf)
        .filter((block) => block.type === 'tool_use')
        .map((block) => {
          const tool = textOf(block.name).toLowerCase() || 'tool'
          return { kind: 'tool', tool, target: toolTarget(tool, block.input, attachments) }
        })
    }
    default:
      return []
  }
}

/** Whether a run ended as it could not find the conversation it was to go on with. */
function lostConversation(result: CliEvent | null): boolean {
  const errors = Array.isArray(result?.errors) ? result.errors : []
  return errors.some((error) => /no conversation found/i.test(textOf(error)))
}

/** The words a run that ended without an answer ends with: Claude Code's own where it says any. */
function failure(result: CliEvent | null, stderr: string, code: number | null): Error {
  const said = textOf(result?.result).trim()
  if (said !== '') return new Error(said)
  const errors = (Array.isArray(result?.errors) ? result.errors : [])
    .map(textOf)
    .filter((error) => error !== '' && !error.startsWith('['))
  if (errors.length > 0) return new Error(errors.join('\n'))
  const last = lastLine(stderr)
  if (last !== '') return new Error(last)
  return new Error(messages().tasks.writer.endedWithoutAnswer('Claude Code', code))
}

/** What the events of a run of Claude Code's tell (see `CliEvents`): its `result` tells how it ended. */
function claudeEvents(attachments: ClaudeWriterTurn['attachments']): CliEvents {
  let result: CliEvent | null = null
  let written = ''
  return {
    take(event) {
      if (event.type === 'result') result = event
      if (event.type === 'stream_event') {
        const { type, delta } = objectOf(event.event)
        if (type === 'message_start') written = ''
        else if (type === 'content_block_delta' && objectOf(delta).type === 'text_delta') {
          written += textOf(objectOf(delta).text)
        }
      }
      return eventActivity(event, attachments)
    },
    written: () => written,
    // Hoot picks its id.
    conversation: () => null,
    kept: () => result !== null && !lostConversation(result),
    end(code, stderr) {
      if (lostConversation(result)) return { kind: 'lost' }
      if (result !== null && result.subtype === 'success' && result.is_error !== true) {
        return { kind: 'answered', text: textOf(result.result) }
      }
      return { kind: 'failed', error: failure(result, stderr, code) }
    },
  }
}

export interface ClaudeWriterOptions extends CliWriterOptions {
  /**
   * How Claude Code is run, as its sessions run it: the program and the
   * arguments before Claude Code's own (see `commandProgram`), and the
   * environment, the login shell's. Throws, in words the chat shows, where
   * it cannot run, as where it is not installed.
   */
  command(): Promise<{ file: string; args: string[]; env: Env }>
  /**
   * Where each run's settings go, a file each (see `RunFiles`), as they can
   * hold the provider's key.
   */
  settingsFolder: string
  catalogs(): ModelCatalogs
}

/** A turn, with the agent that takes it in place of its id (see `CliWriterTurn`). */
export type ClaudeWriterTurn = CliWriterTurn<ClaudeWriterAgent>

/** Claude Code's part in writing issues (see `WriterCli`). */
function claudeCli(options: ClaudeWriterOptions, files: RunFiles): WriterCli<ClaudeWriterAgent> {
  return {
    label: 'Claude Code',
    agentKey: agentKeyOf,
    newConversation: () => randomUUID(),
    async plan(turn) {
      const command = await options.command()
      const catalogs = options.catalogs()
      const attachments = await shownAttachments(
        turn.attachments,
        claudeTakesPictures(turn.agent, catalogs),
        MAX_SHOWN_PICTURE_BYTES,
      )
      const readable = await readableFolders(turn)
      const settings = claudeWriterSettings(turn.agent, catalogs, Object.keys(command.env))
      return {
        async prepare(conversation) {
          // Hoot picks the ids of Claude Code's conversations.
          const sessionId = conversation.id ?? randomUUID()
          const input = await turnMessage(turn, attachments, sessionId)
          const settingsFile = await files.write('.json', `${JSON.stringify(settings, null, 2)}\n`)
          const env = { ...command.env }
          setEnvVariable(env, 'CLAUDE_CODE_MAX_RETRIES', String(REQUEST_TRIES))
          // Nor the instructions of a folder attached, which Claude Code reads
          // too where a variable of the user's says so.
          setEnvVariable(env, 'CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD', '0')
          const args = [
            ...command.args,
            ...claudeWriterArguments({
              job: turn.job,
              instructions: options.instructions(turn.job),
              agent: turn.agent,
              settingsFile,
              readable,
              sessionId,
              resume: conversation.resume,
            }),
          ]
          return {
            run: { file: command.file, args, env, input },
            events: claudeEvents(turn.attachments),
            dispose: () => files.remove([settingsFile]),
          }
        },
      }
    },
  }
}

/** The chat's agent in Claude Code (see the top of this file). */
export class ClaudeIssueWriter extends CliIssueWriter<ClaudeWriterAgent> {
  constructor(options: ClaudeWriterOptions) {
    const log = options.log ?? ((message: string) => console.error(message))
    super(
      claudeCli(options, new RunFiles(options.settingsFolder, log, "Claude Code's settings")),
      options,
    )
  }
}
