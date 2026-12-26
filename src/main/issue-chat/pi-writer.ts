import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { HOOT_ENV } from '../../shared/hoot-cli'
import { messages } from '../../shared/i18n/messages'
import type { ChatActivity, ChatTurnAttachment } from '../../shared/issue-chat'
import { effortArguments, modelArguments } from '../../shared/launch-command'
import {
  bareModel,
  catalogModelOf,
  providerFirstModel,
  type ModelCatalogs,
} from '../../shared/providers'
import { removeEnvVariable, setEnvVariable, type Env } from '../env/env'
import { piSessionProvider, type PiSessionProvider } from '../session/pi-extension'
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
import { readableFolders, toolTarget } from './issue-writer'
import { turnText, type WriterJob } from './turns'
import type { SessionWriterAgent } from './writer-agent'

/**
 * The chat's agent where the user picked a Pi one to write issues: Pi, run
 * as that agent's sessions run it (its provider, model and thinking level),
 * asked to turn what the user says into an issue about one of their
 * projects, as the OpenCode one is (see `IssueWriter`). Each turn runs Pi
 * once in its JSON mode (see `CliIssueWriter`), which goes on with the
 * conversation of Pi's the chat's goes on in, kept in a folder of the
 * writer's own. It runs offline, without the user's extensions, skills,
 * prompt templates, themes, instructions and the settings of the folder it
 * works in, with nothing but its tools that look at files, which the
 * extension Hoot gives Pi keeps to the folder it works in, which holds
 * nothing, and the folders of what is attached (see `toolBlock`). One that
 * names an issue or is only asked has no tool at all, and Pi keeps nothing
 * of what is only asked.
 */

/** The tools of Pi's the agent has to write an issue: those that look at files. */
const LOOKING_TOOLS = 'read,grep,find,ls'

/** The largest picture shown to the model with a message, as Pi reads it in whole. */
const MAX_SHOWN_PICTURE_BYTES = 30 * 1024 * 1024

/** The tools of Pi's as the chat names what they do (see `ChatActivity`). */
const TOOL_NAMES: Readonly<Record<string, string>> = {
  read: 'read',
  grep: 'grep',
  find: 'glob',
  ls: 'list',
}

/** How much of a file Pi reads to tell whether it is a picture. */
const SNIFF_BYTES = 4100

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** What a run that failed for `error` came to. */
const failed = (error: Error): CliEnd => ({ kind: 'failed', error })

/** Whether `bytes` hold `text` at `at`. */
const holds = (bytes: Buffer, at: number, text: string): boolean =>
  bytes.length >= at + text.length && bytes.toString('latin1', at, at + text.length) === text

/**
 * Whether the start of a PNG is that of one that does not move, as Pi tells:
 * one whose image data comes before any animation control.
 */
function stillPng(bytes: Buffer): boolean {
  if (bytes.length < 16 || bytes.readUInt32BE(8) !== 13 || !holds(bytes, 12, 'IHDR')) return false
  let offset = PNG_SIGNATURE.length
  while (offset + 8 <= bytes.length) {
    if (holds(bytes, offset + 4, 'acTL')) return false
    if (holds(bytes, offset + 4, 'IDAT')) return true
    const next = offset + 12 + bytes.readUInt32BE(offset)
    if (next <= offset || next > bytes.length) return true
    offset = next
  }
  return true
}

/**
 * Whether Pi takes a file with these first bytes as a picture where it is
 * attached with `@`: a JPEG, a PNG that does not move, a GIF or a WebP. It
 * reads any other file as text, into the message.
 */
export function piPicture(bytes: Buffer): boolean {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return bytes[3] !== 0xf7
  }
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return stillPng(bytes)
  if (holds(bytes, 0, 'GIF87a') || holds(bytes, 0, 'GIF89a')) return true
  return holds(bytes, 0, 'RIFF') && holds(bytes, 8, 'WEBP')
}

/** Whether Pi takes a file attached with `@` as a picture (see `piPicture`); not one it cannot read. */
async function piTakesPicture(file: string): Promise<boolean> {
  const handle = await fs.open(file, 'r').catch(() => null)
  if (handle === null) return false
  try {
    const bytes = Buffer.alloc(SNIFF_BYTES)
    const { bytesRead } = await handle.read(bytes, 0, SNIFF_BYTES, 0)
    return piPicture(bytes.subarray(0, bytesRead))
  } catch {
    return false
  } finally {
    await handle.close().catch(() => {})
  }
}

/**
 * How a run of an agent picks its model: as the agent's sessions pick it
 * (see `launchCodingTool`), on one of Pi's own providers as Pi names it, or
 * Pi's default, and on a provider of the user's, the agent's model, else
 * the provider's first, by the name Pi has the provider under, which Hoot's
 * extension gives Pi; with whether the model is shown pictures. Pi says, in
 * place of a picture, that a model of its own providers does not take it.
 * Throws, in words the chat shows, where Pi cannot run the provider.
 */
export function piWriterModel(
  agent: SessionWriterAgent,
  catalogs: ModelCatalogs,
): { model: string | null; provider: PiSessionProvider | null; pictures: boolean } {
  const { provider } = agent
  if (provider.own !== null) return { model: agent.model, provider: null, pictures: true }
  const model = agent.model ?? providerFirstModel('pi', provider, catalogs)
  const given = model === null ? null : piSessionProvider(provider, catalogs, model)
  if (model === null || given === null) {
    throw new Error(messages().agents.cannotRunProvider('Pi', provider.name))
  }
  const listed = catalogModelOf(catalogs, 'pi', provider, bareModel(model))
  return {
    model: `${given.name}/${bareModel(model)}`,
    provider: given,
    pictures: listed?.input?.includes('image') ?? false,
  }
}

/**
 * The arguments of a run, after those that run Pi (see
 * `PiWriterOptions.command`): JSON mode, Hoot's extension, which keeps the
 * tools to the folders the run's environment names (see `toolBlock`), and
 * none of the user's, restricted (see the top of this file), the issue
 * writer's instructions in place of Pi's own, the folder of the writer's
 * conversations, the conversation it starts or goes on with, the agent's
 * model and thinking level as its sessions take them, and the pictures
 * shown with the message, each attached with `@`.
 */
export function piWriterArguments(run: {
  job: WriterJob
  instructions: string
  extension: string
  model: string | null
  effort: string | null
  sessionsFolder: string
  sessionId: string
  resume: boolean
  pictures: readonly string[]
}): string[] {
  return [
    '--mode',
    'json',
    '-e',
    run.extension,
    '--no-extensions',
    '--no-skills',
    '--no-prompt-templates',
    '--no-themes',
    '--no-context-files',
    '--no-approve',
    ...(run.job === 'write' ? ['--tools', LOOKING_TOOLS] : ['--no-tools']),
    '--system-prompt',
    run.instructions,
    // Without the user's own addition to Pi's instructions.
    '--append-system-prompt',
    '',
    ...(run.job === 'ask'
      ? ['--no-session']
      : [
          '--session-dir',
          run.sessionsFolder,
          ...(run.resume ? ['--session', run.sessionId] : ['--session-id', run.sessionId]),
        ]),
    ...(run.model === null ? [] : modelArguments('pi', run.model)),
    ...(run.effort === null ? [] : effortArguments('pi', run.effort)),
    ...(run.pictures.length === 0 ? [] : ['--', ...run.pictures.map((file) => `@${file}`)]),
  ]
}

/** What the agent is doing, as an event of Pi's tells; none for an event that tells nothing of it. */
export function piEventActivity(
  event: CliEvent,
  attachments: readonly ChatTurnAttachment[],
): ChatActivity[] {
  switch (event.type) {
    case 'turn_start':
      return [{ kind: 'thinking' }]
    case 'message_update': {
      const kind = objectOf(event.assistantMessageEvent).type
      if (kind === 'thinking_start') return [{ kind: 'thinking' }]
      if (kind === 'text_start') return [{ kind: 'writing' }]
      return []
    }
    case 'tool_execution_start': {
      const name = textOf(event.toolName)
      const tool = TOOL_NAMES[name] ?? (name || 'tool')
      return [{ kind: 'tool', tool, target: toolTarget(tool, event.args, attachments) }]
    }
    case 'auto_retry_start':
      return [{ kind: 'retrying', message: '' }]
    default:
      return []
  }
}

/** A line of Pi's error output without the colors it may give it. */
// oxlint-disable-next-line no-control-regex
const plainLine = (line: string): string => line.replace(/\x1b\[[0-9;]*m/g, '').trim()

/**
 * Why a run of Pi's ended without starting, as its error output says: the
 * error it names, else its first line that is no warning.
 */
function piFailure(stderr: string, code: number | null): Error {
  const lines = stderr
    .split('\n')
    .map(plainLine)
    .filter((line) => line !== '' && !/^warning:/i.test(line))
  const said = lines.find((line) => /^\w*Error: /.test(line)) ?? lines[0]
  if (said !== undefined) return new Error(said.replace(/^Error: /, ''))
  return new Error(messages().tasks.writer.endedWithoutAnswer('Pi', code))
}

/**
 * What the events of a run of Pi's tell (see `CliEvents`): it keeps the
 * conversation once the user's message is in it, and its last reply, once
 * it settled, tells how it ended.
 */
function piEvents(attachments: readonly ChatTurnAttachment[]): CliEvents {
  let kept = false
  let settled = false
  let last: Record<string, unknown> | null = null
  let written = ''
  return {
    take(event) {
      if (event.type === 'turn_start') written = ''
      if (event.type === 'message_update') {
        const { type, delta } = objectOf(event.assistantMessageEvent)
        if (type === 'text_delta') written += textOf(delta)
      }
      if (event.type === 'message_end') {
        const message = objectOf(event.message)
        if (message.role === 'user') kept = true
        if (message.role === 'assistant') last = message
      }
      if (event.type === 'agent_settled') settled = true
      return piEventActivity(event, attachments)
    },
    written: () => written,
    // Hoot picks its id.
    conversation: () => null,
    kept: () => kept,
    end(code, stderr) {
      if (code !== 0 && stderr.includes('No session found matching')) return { kind: 'lost' }
      if (!settled || last === null) return failed(piFailure(stderr, code))
      if (last.stopReason === 'stop') {
        const content = Array.isArray(last.content) ? last.content : []
        const text = content
          .map(objectOf)
          .filter((part) => part.type === 'text')
          .map((part) => textOf(part.text))
          .join('\n')
        return { kind: 'answered', text }
      }
      if (last.stopReason === 'length') return failed(new Error(messages().tasks.writer.cutOff))
      const said = textOf(last.errorMessage).trim()
      return failed(said === '' ? piFailure(stderr, code) : new Error(said))
    },
  }
}

export interface PiWriterOptions extends CliWriterOptions {
  /**
   * How Pi is run, as its sessions run it: the program and the arguments
   * before Pi's own (see `commandProgram`), and the environment, the login
   * shell's. Throws, in words the chat shows, where it cannot run, as where
   * it is not installed.
   */
  command(): Promise<{ file: string; args: string[]; env: Env }>
  /** The file of the extension Hoot gives Pi (see `piExtensionFile`). */
  extension(): Promise<string>
  /**
   * Where each run's provider of the user's goes, a file each (see
   * `RunFiles`), as it holds the provider's key.
   */
  settingsFolder: string
  /**
   * Where Pi keeps the chat's conversations, which a Hoot that started
   * afresh goes on with none of: emptied before its first run.
   */
  sessionsFolder: string
  catalogs(): ModelCatalogs
}

/** A turn of the chat's, with the agent that writes in place of its id (see `CliWriterTurn`). */
export type PiWriterTurn = CliWriterTurn<SessionWriterAgent>

/** Pi's part in writing issues (see `WriterCli`). */
function piCli(options: PiWriterOptions, files: RunFiles): WriterCli<SessionWriterAgent> {
  const log = options.log ?? ((message: string) => console.error(message))
  const sessionsFolder = new OwnFolder(options.sessionsFolder, log, "Pi's conversations")
  return {
    label: 'Pi',
    agentKey: agentKeyOf,
    newConversation: () => randomUUID(),
    async plan(turn) {
      const { model, provider, pictures } = piWriterModel(turn.agent, options.catalogs())
      const command = await options.command()
      const extension = await options.extension()
      const sessions = await sessionsFolder.ready()
      const attachments = await Promise.all(
        (await shownAttachments(turn.attachments, pictures, MAX_SHOWN_PICTURE_BYTES)).map(
          async (attachment) =>
            attachment.shown && !(await piTakesPicture(attachment.path))
              ? { ...attachment, shown: false }
              : attachment,
        ),
      )
      const readable = [options.folder, ...(await readableFolders(turn))]
      const input = turnText(turn, attachments)
      return {
        async prepare(conversation) {
          // Hoot picks the ids of Pi's conversations.
          const sessionId = conversation.id ?? randomUUID()
          const env = { ...command.env }
          // Not a session of Hoot's, which the extension would report.
          for (const name of [
            HOOT_ENV.node,
            HOOT_ENV.script,
            HOOT_ENV.socket,
            HOOT_ENV.sessionId,
            HOOT_ENV.piProvider,
          ]) {
            removeEnvVariable(env, name)
          }
          // Nor does it install or update anything, or look for a newer Pi.
          setEnvVariable(env, 'PI_OFFLINE', '1')
          setEnvVariable(env, 'PI_SKIP_VERSION_CHECK', '1')
          setEnvVariable(env, HOOT_ENV.piReadable, JSON.stringify(readable))
          const providerFile =
            provider === null ? null : await files.write('.json', JSON.stringify(provider))
          if (providerFile !== null) setEnvVariable(env, HOOT_ENV.piProvider, providerFile)
          const args = [
            ...command.args,
            ...piWriterArguments({
              job: turn.job,
              instructions: options.instructions(turn.job),
              extension,
              model,
              effort: turn.agent.effort,
              sessionsFolder: sessions,
              sessionId,
              resume: conversation.resume,
              pictures: attachments
                .filter((attachment) => attachment.shown)
                .map((attachment) => attachment.path),
            }),
          ]
          return {
            run: { file: command.file, args, env, input },
            events: piEvents(turn.attachments),
            dispose: () => files.remove(providerFile === null ? [] : [providerFile]),
          }
        },
      }
    },
  }
}

/** The chat's agent in Pi (see the top of this file). */
export class PiIssueWriter extends CliIssueWriter<SessionWriterAgent> {
  constructor(options: PiWriterOptions) {
    const log = options.log ?? ((message: string) => console.error(message))
    super(piCli(options, new RunFiles(options.settingsFolder, log, "Pi's provider")), options)
  }
}
