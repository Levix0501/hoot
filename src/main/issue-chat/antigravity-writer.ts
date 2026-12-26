import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { messages } from '../../shared/i18n/messages'
import type { ChatActivity, ChatOutcome, ChatTurnAttachment } from '../../shared/issue-chat'
import { effortArguments, modelArguments } from '../../shared/launch-command'
import { setEnvVariable, type Env } from '../env/env'
import {
  agentKeyOf,
  CliIssueWriter,
  objectOf,
  OwnFolder,
  textOf,
  type CliEnd,
  type CliEvents,
  type CliWriterOptions,
  type CliWriterTurn,
  type WriterCli,
} from './cli-writer'
import { toolTarget } from './issue-writer'
import { withShown } from './issue-writer-protocol'
import { turnText, type WriterJob } from './turns'
import type { SessionWriterAgent } from './writer-agent'

/**
 * The chat's agent where the user picked an Antigravity CLI one to write
 * issues: Antigravity CLI, run as that agent's sessions run it (its model
 * and effort level), on the user's account, asked to turn what the user says
 * into an issue about one of their projects, as the OpenCode one is (see
 * `IssueWriter`). Each turn runs it once without its terminal interface (see
 * `CliIssueWriter`), which goes on with the conversation of its own the
 * chat's goes on in, which it names. It runs an agent of Hoot's, which a
 * file in the folder it works in defines: with the issue writer's
 * instructions alone, none of the user's instructions, rules, skills and
 * agents, and no tool but the one that reads a file. Its settings for the
 * run keep that tool to what is attached, the folder it works in, which
 * holds nothing but that file, and a temporary folder of its own, and out
 * of Antigravity CLI's own data. It reads the paths of pictures alone, so
 * it is shown none. The user's own hooks still run, and their MCP servers
 * still start, though the agent gets none of their tools: nothing keeps them
 * out but moving Antigravity CLI's data, with the user's sign-in. One that is
 * only asked has the same tool, with nothing to read, and its conversation is
 * deleted after it (see `deleteConversation`). One that names an issue runs
 * at the lowest effort level, whatever the agent's own (see `NAMING_EFFORT`).
 */

/** The agent of Hoot's for each job in Antigravity CLI: its name, and what it does. */
export const ANTIGRAVITY_WRITER_AGENTS: Record<WriterJob, { name: string; description: string }> = {
  write: { name: 'hoot-issue-writer', description: "Writes issues for Hoot's Tasks chat." },
  name: { name: 'hoot-issue-namer', description: 'Names the issues the user writes in Hoot.' },
  ask: { name: 'hoot-asked', description: 'Answers what Hoot asks.' },
}

/**
 * The effort level an issue is named at, whatever the agent's own, as the
 * user waits for the names: at its highest one Gemini thinks five to eight
 * times as much before it writes them, and they are no better for it.
 */
const NAMING_EFFORT = 'low'

/**
 * How Antigravity CLI says that a model does not come in the effort level it
 * was given, as an orchestrator, which comes in none: at once, before it asks
 * the model anything.
 */
const NOT_IN_THAT_EFFORT = /^invalid model selection /

/**
 * How often in a row a run may try the model again, with nothing to show for
 * it, before it is given up on: Antigravity CLI goes on without end where
 * the model answers with nothing.
 */
const MAX_FAILED_TRIES = 20

/** How long deleting a conversation may take. */
const DELETE_TIMEOUT_MS = 10_000

/**
 * The file that defines the agent of a job, a Markdown file Antigravity CLI
 * finds in the folder it works in: what the agent is told, its headings one
 * level down, as Antigravity CLI tags each top heading's section, and the
 * tool that reads a file alone. A conversation keeps the instructions it
 * started with.
 */
export function antigravityAgentFile(job: WriterJob, instructions: string): string {
  const { name, description } = ANTIGRAVITY_WRITER_AGENTS[job]
  return [
    '---',
    `name: ${name}`,
    `description: ${description}`,
    'tools:',
    '  - read_file',
    'excludeDefaultComponents: true',
    'inheritMcp: false',
    'mainAgent: true',
    'subagent: false',
    '---',
    '# Instructions',
    '',
    instructions.replace(/^# /gm, '## '),
    '',
  ].join('\n')
}

/** Where the file that defines the agent of a job is, in the folder Antigravity CLI works in. */
export function antigravityAgentFilePath(folder: string, job: WriterJob): string {
  return path.join(folder, '.agents', 'agents', `${ANTIGRAVITY_WRITER_AGENTS[job].name}.md`)
}

/**
 * The settings of a run, in place of the user's own where they say otherwise:
 * the mode that asks before it reads outside the folders it works in, which
 * it cannot ask about without its terminal interface, so that it reads
 * nothing else; leave to read what is attached, whatever it holds; and none
 * to read Antigravity CLI's own data, which it may read otherwise.
 */
export function antigravityWriterSettings(
  readable: readonly string[],
  home: string,
): Record<string, unknown> {
  return {
    agentMode: '',
    toolPermission: 'request-review',
    allowNonWorkspaceAccess: false,
    permissions: {
      allow: [...new Set(readable)].map((target) => `read_file(${target})`),
      ask: [],
      deny: [`read_file(${path.join(home, '.gemini')})`],
    },
  }
}

/**
 * The arguments of a run, after those that run Antigravity CLI (see
 * `AntigravityWriterOptions.command`): a message in and events out as JSON
 * lines, the agent of Hoot's for the job, slash commands taken as text, the
 * run's settings, the agent's model and effort level as its sessions take
 * them, and the conversation it goes on with, where it does.
 */
export function antigravityWriterArguments(run: {
  job: WriterJob
  model: string | null
  effort: string | null
  settings: Record<string, unknown>
  conversation: string | null
}): string[] {
  return [
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--agent',
    ANTIGRAVITY_WRITER_AGENTS[run.job].name,
    '--disable-slash-commands',
    '--settings',
    JSON.stringify(run.settings),
    ...(run.model === null ? [] : modelArguments('antigravity', run.model)),
    ...(run.effort === null ? [] : effortArguments('antigravity', run.effort)),
    ...(run.conversation === null ? [] : [`--conversation=${run.conversation}`]),
  ]
}

/** What a run that failed for `error` came to. */
const failed = (error: Error): CliEnd => ({ kind: 'failed', error })

/** Why a run ended without an answer, as Antigravity CLI's error output says. */
function stderrFailure(stderr: string, code: number | null): Error {
  const said = stderr
    .split('\n')
    .map((line) => line.trim())
    .find((line) => /^error: /i.test(line))
  if (said !== undefined) return new Error(said.replace(/^error: /i, ''))
  return new Error(messages().tasks.writer.endedWithoutAnswer('Antigravity CLI', code))
}

/**
 * What the events of a run of Antigravity CLI's tell (see `CliEvents`): the
 * conversation it names first, what it does step by step, and its result.
 * Its reply is the text it wrote after it last read a file.
 */
export function antigravityEvents(attachments: readonly ChatTurnAttachment[]): CliEvents {
  let conversation: string | null = null
  let result: Record<string, unknown> | null = null
  let reply = ''
  let writing = false
  /** The file of the last read it was not let do. */
  let denied = ''
  /** How often in a row it tried the model again, with nothing to show for it. */
  let failedTries = 0
  return {
    take(event): ChatActivity[] {
      if (event.event === 'init') {
        const id = textOf(event.conversation_id)
        if (id !== '') conversation = id
        return [{ kind: 'thinking' }]
      }
      if (event.event === 'result') {
        result = objectOf(event.result)
        return []
      }
      if (event.event !== 'step_update') return []
      const step = objectOf(event.step_update)
      switch (step.step_type) {
        case 'agent_response': {
          const text = textOf(step.text_delta)
          if (text === '') return []
          failedTries = 0
          reply += text
          if (writing) return []
          writing = true
          return [{ kind: 'writing' }]
        }
        case 'tool': {
          writing = false
          const info = objectOf(step.tool_info)
          const target = textOf(objectOf(info.parameters).Path)
          if (step.state === 'ACTIVE') {
            failedTries = 0
            // What it wrote before it read is not its reply.
            reply = ''
            const name = textOf(step.tool_name) || textOf(info.name)
            const tool = name === 'read_file' ? 'read' : name || 'tool'
            return [{ kind: 'tool', tool, target: toolTarget(tool, { path: target }, attachments) }]
          }
          if (
            step.state === 'ERROR' &&
            /denied permission/.test(textOf(objectOf(info.error).message))
          ) {
            denied = target
          }
          return [{ kind: 'thinking' }]
        }
        case 'error_message':
          writing = false
          failedTries += 1
          if (failedTries > MAX_FAILED_TRIES) {
            throw new Error(messages().tasks.writer.answersNothing)
          }
          return [{ kind: 'retrying', message: '' }]
        case 'user_input':
        case 'system_message':
          return step.state === 'DONE' ? [{ kind: 'thinking' }] : []
        default:
          return []
      }
    },
    written: () => reply,
    conversation: () => conversation,
    kept: () => conversation !== null,
    end(code, stderr) {
      const error = textOf(result?.error)
      if (/^conversation ".*" not found$/.test(error)) return { kind: 'lost' }
      if (code === 0 && result?.status === 'SUCCESS') {
        const deniedActions = Array.isArray(result.denied_actions) ? result.denied_actions : []
        if (deniedActions.length > 0) {
          return failed(
            new Error(
              denied === ''
                ? messages().tasks.writer.notAllowed
                : messages().tasks.writer.notAllowedToRead(denied),
            ),
          )
        }
        return { kind: 'answered', text: reply.trim() === '' ? textOf(result.response) : reply }
      }
      if (error !== '') return failed(new Error(error))
      return failed(stderrFailure(stderr, code))
    },
  }
}

export interface AntigravityWriterOptions extends CliWriterOptions {
  /**
   * How Antigravity CLI is run, as its sessions run it: the program and the
   * arguments before its own (see `commandProgram`), and the environment,
   * the login shell's, with its own updater off where Hoot keeps it up to
   * date. Throws, in words the chat shows, where it cannot run, as where it
   * is not installed.
   */
  command(): Promise<{ file: string; args: string[]; env: Env }>
  /** The user's home folder, where Antigravity CLI keeps its data, in `.gemini`. */
  home: string
  /**
   * A folder of the writer's own (see `OwnFolder`), the temporary folder of
   * its runs, as Antigravity CLI lets it read the temporary folder.
   */
  tempFolder: string
}

/** A turn, with the agent that takes it in place of its id (see `CliWriterTurn`). */
export type AntigravityWriterTurn = CliWriterTurn<SessionWriterAgent>

/**
 * Writes the file that defines the agent of a job (see `antigravityAgentFile`)
 * whole, in place of the one there, which a run that starts meanwhile reads.
 */
async function writeAgentFile(folder: string, job: WriterJob, instructions: string): Promise<void> {
  const file = antigravityAgentFilePath(folder, job)
  await fs.mkdir(path.dirname(file), { recursive: true })
  const written = `${file}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(written, antigravityAgentFile(job, instructions))
    await fs.rename(written, file)
  } catch (error) {
    await fs.rm(written, { force: true }).catch(() => {})
    throw new Error(
      messages().tasks.writer.couldNotWriteFile(
        error instanceof Error ? error.message : String(error),
      ),
      { cause: error },
    )
  }
}

/**
 * Deletes a conversation of Antigravity CLI's, which would list it among the
 * user's own: from its version 1.5.19 on, as earlier ones cannot.
 */
function deleteConversation(
  id: string,
  command: { file: string; args: readonly string[]; env: Env },
  log: (message: string) => void,
): void {
  const child = execFile(
    command.file,
    [...command.args, 'conversations', 'clean', '--yes', id],
    { env: command.env, timeout: DELETE_TIMEOUT_MS, windowsHide: true },
    (error) => {
      if (error !== null) log(`Could not delete a conversation: ${error.message}`)
    },
  )
  // Nothing to read: one that waits for more would wait for good.
  child.stdin?.end()
}

/** Antigravity CLI's part in writing issues (see `WriterCli`). */
function antigravityCli(options: AntigravityWriterOptions): WriterCli<SessionWriterAgent> {
  const log = options.log ?? ((message: string) => console.error(message))
  const tempFolder = new OwnFolder(options.tempFolder, log, "Antigravity CLI's temporary files")
  return {
    label: 'Antigravity CLI',
    agentKey: agentKeyOf,
    // Antigravity CLI names its conversations.
    newConversation: () => null,
    async plan(turn) {
      const command = await options.command()
      await writeAgentFile(options.folder, turn.job, options.instructions(turn.job))
      const temp = await tempFolder.ready()
      const input = `${JSON.stringify({
        event: 'user',
        message: { content: turnText(turn, withShown(turn.attachments, ['text'])) },
      })}\n`
      const settings = antigravityWriterSettings(
        // An issue is named from what is told of it alone.
        turn.job === 'name'
          ? []
          : turn.attachments.map((attachment) => path.resolve(attachment.path)),
        options.home,
      )
      const env = { ...command.env }
      for (const name of process.platform === 'win32' ? ['TMP', 'TEMP'] : ['TMPDIR']) {
        setEnvVariable(env, name, temp)
      }
      return {
        async prepare(conversation) {
          const args = [
            ...command.args,
            ...antigravityWriterArguments({
              job: turn.job,
              model: turn.agent.model,
              effort: turn.agent.effort,
              settings,
              conversation: conversation.resume ? conversation.id : null,
            }),
          ]
          const events = antigravityEvents(turn.attachments)
          return {
            run: { file: command.file, args, env, input },
            events,
            dispose: async () => {
              const id = events.conversation()
              if (turn.job === 'ask' && id !== null) {
                deleteConversation(id, { ...command, env }, log)
              }
            },
          }
        },
      }
    },
  }
}

/** The chat's agent in Antigravity CLI (see the top of this file). */
export class AntigravityIssueWriter extends CliIssueWriter<SessionWriterAgent> {
  constructor(options: AntigravityWriterOptions) {
    super(antigravityCli(options), options)
  }

  /**
   * Puts a turn to the agent (see `CliIssueWriter.send`): one that names an
   * issue at `NAMING_EFFORT`, and again at the agent's own level where its
   * model does not come in that one. Which levels it comes in is not known
   * before, as an agent without a model runs the one picked in Antigravity
   * CLI.
   */
  override async send(
    turn: AntigravityWriterTurn,
    onActivity?: (activity: ChatActivity) => void,
    onText?: (written: string) => void,
  ): Promise<ChatOutcome> {
    if (turn.job !== 'name') return super.send(turn, onActivity, onText)
    const agent = { ...turn.agent, effort: NAMING_EFFORT }
    try {
      return await super.send({ ...turn, agent }, onActivity, onText)
    } catch (error) {
      if (!(error instanceof Error) || !NOT_IN_THAT_EFFORT.test(error.message)) throw error
      return super.send(turn, onActivity, onText)
    }
  }
}
