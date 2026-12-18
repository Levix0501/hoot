import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { Project } from '../../shared/ipc'
import type { ChatActivity, ChatOutcome, ChatTurn } from '../../shared/issue-chat'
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
import { attachedFolders, toolTarget } from './issue-writer'
import {
  ISSUE_WRITER_PROMPT,
  turnOutcome,
  turnText,
  withShown,
  type ShownAttachment,
} from './issue-writer-protocol'

/**
 * The chat's agent where the user picked a Claude Code one to write issues:
 * Claude Code, run as that agent's sessions run it (its provider, model and
 * effort level), asked to turn what the user says into an issue about one of
 * their projects, as the OpenCode one is (see `IssueWriter`). Each turn runs
 * Claude Code once without its terminal interface, which goes on with the
 * conversation of Claude Code's the chat's goes on in. It runs restricted:
 * without the user's own settings, and so without their hooks, plugins,
 * permissions and instructions, without MCP servers, skills and commands,
 * with nothing but its tools that look at files, and in a folder of its own
 * that holds nothing, so that it can look at what is attached alone.
 */

/** How long a run may stay silent before it is given up on. */
const SILENCE_MS = 180_000

/** How long a run that was told to stop may take to end before it is ended. */
const STOP_MS = 5_000

/**
 * How often Claude Code tries a request again before it gives up and says
 * why, which it otherwise does for minutes; as often as the OpenCode one
 * tries a model it cannot reach.
 */
const REQUEST_TRIES = 3

/** The tools of Claude Code's the agent has: those that look at files. */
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
    LOOKING_TOOLS,
    '--permission-mode',
    'dontAsk',
    '--system-prompt',
    ISSUE_WRITER_PROMPT,
    '--settings',
    run.settingsFile,
    ...(agent.model === null ? [] : modelArguments('claude', agent.model)),
    ...(agent.effort === null ? [] : effortArguments('claude', agent.effort)),
    ...run.readable.flatMap((folder) => ['--add-dir', folder]),
    ...(run.resume ? ['--resume', run.sessionId] : ['--session-id', run.sessionId]),
  ]
}

/** What attached the model is shown with the message: pictures it takes, none too large. */
async function shownAttachments(
  turn: ClaudeWriterTurn,
  pictures: boolean,
): Promise<ShownAttachment[]> {
  const attachments = withShown(turn.attachments, pictures ? ['text', 'image'] : ['text'])
  return Promise.all(
    attachments.map(async (attachment) => {
      if (!attachment.shown) return attachment
      const size = await fs
        .stat(attachment.path)
        .then((stats) => (stats.isFile() ? stats.size : null))
        .catch(() => null)
      return size === null || size > MAX_SHOWN_PICTURE_BYTES
        ? { ...attachment, shown: false }
        : attachment
    }),
  )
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

/** An event Claude Code writes, a JSON object a line. */
type ClaudeEvent = Record<string, unknown>

const objectOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** What the agent is doing, as an event of Claude Code's tells; none for an event that tells nothing of it. */
export function eventActivity(
  event: ClaudeEvent,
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
          const tool = text(block.name).toLowerCase() || 'tool'
          return { kind: 'tool', tool, target: toolTarget(tool, block.input, attachments) }
        })
    }
    default:
      return []
  }
}

/** Whether a run ended as it could not find the conversation it was to go on with. */
function lostConversation(result: ClaudeEvent | null): boolean {
  const errors = Array.isArray(result?.errors) ? result.errors : []
  return errors.some((error) => /no conversation found/i.test(text(error)))
}

/** The words a run that ended without an answer ends with: Claude Code's own where it says any. */
function failure(result: ClaudeEvent | null, stderr: string, code: number | null): Error {
  const said = text(result?.result).trim()
  if (said !== '') return new Error(said)
  const errors = (Array.isArray(result?.errors) ? result.errors : [])
    .map(text)
    .filter((error) => error !== '' && !error.startsWith('['))
  if (errors.length > 0) return new Error(errors.join('\n'))
  const lastLine = stderr.trim().split('\n').at(-1)?.trim() ?? ''
  if (lastLine !== '') return new Error(lastLine)
  return new Error(
    code === null ? 'Claude Code ended.' : `Claude Code ended without an answer (${code}).`,
  )
}

export interface ClaudeWriterOptions {
  /**
   * How Claude Code is run, as its sessions run it: the program and the
   * arguments before Claude Code's own (see `commandProgram`), and the
   * environment, the login shell's. Throws, in words the chat shows, where
   * it cannot run, as where it is not installed.
   */
  command(): Promise<{ file: string; args: string[]; env: Env }>
  /** The agent's own folder, which holds nothing, where it works; made when missing. */
  folder: string
  /**
   * Where each run's settings go, a file each, readable by the user alone,
   * as they can hold the provider's key; removed as the run ends, and what a
   * Hoot that did not quit left there before the first run.
   */
  settingsFolder: string
  catalogs(): ModelCatalogs
  log?(message: string): void
  /** How long a run may stay silent before it is given up on. */
  silenceMs?: number
}

/**
 * A turn of the chat's, with the agent that writes in place of its id, and
 * this computer's projects, which the issue is about one of.
 */
export type ClaudeWriterTurn = Omit<ChatTurn, 'agentId'> & {
  agent: ClaudeWriterAgent
  projects: Project[]
}

/** An agent as a conversation of Claude Code's keeps to it: another one starts another conversation. */
const agentKey = (agent: ClaudeWriterAgent): string =>
  `${agent.provider.id}/${agent.model ?? ''}#${agent.effort ?? ''}`

/** A conversation of the chat's, as it goes on in Claude Code. */
interface Conversation {
  sessionId: string
  /** See `agentKey`. */
  agent: string
  /** Whether a run of it ended as Claude Code told how, after which it can be gone on with. */
  started: boolean
}

/** A run under way: how it is stopped, and whether it was. */
interface Run {
  stopped: boolean
  /** Whether Hoot closed it, as it quits or the copy of Claude Code it runs is uninstalled. */
  closed: boolean
  child: ChildProcess | null
}

/**
 * The chat's agent in Claude Code (see the top of this file). A turn after
 * one that failed starts the conversation afresh, as one whose conversation
 * Claude Code no longer has does at once.
 */
export class ClaudeIssueWriter {
  private readonly log: (message: string) => void
  private readonly silenceMs: number
  /** The chat's conversations by their ids, and the conversations of Claude Code's they go on in. */
  private readonly conversations = new Map<string, Conversation>()
  /** The runs under way, by the conversation each is of. */
  private readonly running = new Map<string, Run>()
  /** Settles once what an earlier Hoot left in the settings folder is gone. */
  private cleaned: Promise<void> | null = null

  constructor(private readonly options: ClaudeWriterOptions) {
    this.log = options.log ?? ((message) => console.error(message))
    this.silenceMs = options.silenceMs ?? SILENCE_MS
  }

  /**
   * Says what the user said to the agent and resolves with what it made of
   * it. `onActivity` hears what it does meanwhile.
   */
  async send(
    turn: ClaudeWriterTurn,
    onActivity: (activity: ChatActivity) => void = () => {},
  ): Promise<ChatOutcome> {
    const { conversation } = turn
    if (this.running.has(conversation)) throw new Error('The agent is still at work.')
    // Taken at once, so that a second turn of the same conversation starts none.
    const run: Run = { stopped: false, closed: false, child: null }
    this.running.set(conversation, run)
    try {
      const command = await this.options.command()
      const catalogs = this.options.catalogs()
      const attachments = await shownAttachments(turn, claudeTakesPictures(turn.agent, catalogs))
      const readable = await attachedFolders(turn.attachments)
      const settings = claudeWriterSettings(turn.agent, catalogs, Object.keys(command.env))
      let said = await this.attempt(run, command, turn, attachments, readable, settings, onActivity)
      // Claude Code no longer has the conversation: it starts afresh, once.
      if (said === 'lost') {
        this.conversations.delete(conversation)
        said = await this.attempt(run, command, turn, attachments, readable, settings, onActivity)
      }
      if (said === null) return { kind: 'stopped' }
      // A conversation started afresh is never lost.
      if (said === 'lost') throw new Error('Claude Code could not start the conversation.')
      return turnOutcome(said, turn)
    } catch (error) {
      // What went wrong may have left its conversation unusable: the next turn starts afresh.
      this.conversations.delete(conversation)
      if (run.closed) throw new Error('Claude Code ended.', { cause: error })
      throw error
    } finally {
      this.running.delete(conversation)
    }
  }

  /**
   * One run of Claude Code on a turn, in the conversation the chat's goes on
   * in, made where there is none for it or it is of another agent: the text
   * it ended with, `null` where it was stopped, and `'lost'` where Claude
   * Code no longer has the conversation it was to go on with.
   */
  private async attempt(
    run: Run,
    command: { file: string; args: string[]; env: Env },
    turn: ClaudeWriterTurn,
    attachments: readonly ShownAttachment[],
    readable: readonly string[],
    settings: Record<string, unknown>,
    onActivity: (activity: ChatActivity) => void,
  ): Promise<string | null | 'lost'> {
    const key = agentKey(turn.agent)
    let known = this.conversations.get(turn.conversation)
    if (known === undefined || known.agent !== key) {
      known = { sessionId: randomUUID(), agent: key, started: false }
      this.conversations.set(turn.conversation, known)
    }
    const conversation = known
    const resume = conversation.started
    const message = await turnMessage(turn, attachments, conversation.sessionId)
    if (run.stopped) return null
    const settingsFile = await this.writeSettings(settings)
    try {
      await fs.mkdir(this.options.folder, { recursive: true })
      if (run.stopped) return null
      const env = { ...command.env }
      setEnvVariable(env, 'CLAUDE_CODE_MAX_RETRIES', String(REQUEST_TRIES))
      // Nor the instructions of a folder attached, which Claude Code reads
      // too where a variable of the user's says so.
      setEnvVariable(env, 'CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD', '0')
      const args = [
        ...command.args,
        ...claudeWriterArguments({
          agent: turn.agent,
          settingsFile,
          readable,
          sessionId: conversation.sessionId,
          resume,
        }),
      ]
      const { result, stderr, code } = await this.runClaude(
        run,
        command.file,
        args,
        env,
        message,
        (event) => {
          for (const activity of eventActivity(event, turn.attachments)) onActivity(activity)
        },
      )
      if (result !== null && !lostConversation(result)) conversation.started = true
      if (run.stopped) {
        // Ended before Claude Code told how: what it kept of the conversation is not known.
        if (result === null && !resume) this.conversations.delete(turn.conversation)
        return null
      }
      if (resume && lostConversation(result)) return 'lost'
      if (result !== null && result.subtype === 'success' && result.is_error !== true) {
        return text(result.result)
      }
      throw failure(result, stderr, code)
    } finally {
      await fs.rm(settingsFile, { force: true }).catch(() => {})
    }
  }

  /** Writes a run's settings to a file of its own (see `ClaudeWriterOptions.settingsFolder`). */
  private async writeSettings(settings: Record<string, unknown>): Promise<string> {
    const folder = this.options.settingsFolder
    this.cleaned ??= fs.rm(folder, { recursive: true, force: true }).catch((error: unknown) => {
      this.log(`Could not remove the issue writer's old settings: ${String(error)}`)
    })
    await this.cleaned
    const file = path.join(folder, `${randomUUID()}.json`)
    try {
      await fs.mkdir(folder, { recursive: true, mode: 0o700 })
      await fs.writeFile(file, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
      await fs.chmod(file, 0o600)
    } catch (error) {
      await fs.rm(file, { force: true }).catch(() => {})
      throw new Error(
        `Could not write Claude Code's settings: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      )
    }
    return file
  }

  /**
   * Runs Claude Code with `message` as its input, telling `onEvent` of each
   * event it writes, until it ends: with the event that tells how its turn
   * ended, `null` for none, what it wrote to its error output, and its exit
   * code. A run silent for too long is ended and fails.
   */
  private runClaude(
    run: Run,
    file: string,
    args: string[],
    env: Env,
    message: string,
    onEvent: (event: ClaudeEvent) => void,
  ): Promise<{ result: ClaudeEvent | null; stderr: string; code: number | null }> {
    return new Promise((resolve, reject) => {
      const child = spawn(file, args, {
        cwd: this.options.folder,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
      run.child = child
      // Told to stop as it was starting.
      if (run.stopped) child.kill('SIGINT')
      let result: ClaudeEvent | null = null
      let stderr = ''
      let pending = ''
      let silent = false
      let silence: ReturnType<typeof setTimeout> | undefined
      const hush = () => {
        clearTimeout(silence)
        silence = setTimeout(() => {
          silent = true
          child.kill()
        }, this.silenceMs)
      }
      hush()
      const take = (line: string) => {
        if (line.trim() === '') return
        let event: unknown
        try {
          event = JSON.parse(line)
        } catch {
          return
        }
        if (typeof event !== 'object' || event === null) return
        const given = event as ClaudeEvent
        if (given.type === 'result') result = given
        onEvent(given)
      }
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        hush()
        pending += chunk
        let end = pending.indexOf('\n')
        while (end !== -1) {
          take(pending.slice(0, end))
          pending = pending.slice(end + 1)
          end = pending.indexOf('\n')
        }
      })
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (chunk: string) => {
        // The end of it is what tells why it ended.
        stderr = (stderr + chunk).slice(-4000)
      })
      // It may end before it read everything, as where it cannot start.
      child.stdin.on('error', () => {})
      child.stdin.end(message)
      child.on('error', (error) => {
        clearTimeout(silence)
        run.child = null
        reject(new Error(`Could not start Claude Code: ${error.message}`))
      })
      child.on('close', (code) => {
        clearTimeout(silence)
        run.child = null
        take(pending)
        if (silent && !run.stopped) {
          reject(new Error('The model stopped answering.'))
          return
        }
        resolve({ result, stderr, code })
      })
    })
  }

  /** Stops what the agent does in `conversation`: Claude Code ends its turn, else it is ended. */
  async stop(conversation: string): Promise<void> {
    const run = this.running.get(conversation)
    if (run === undefined) return
    run.stopped = true
    const child = run.child
    if (child === null) return
    child.kill('SIGINT')
    const ended = new Promise<void>((resolve) => child.once('close', () => resolve()))
    const late = setTimeout(() => {
      if (run.child === child) child.kill('SIGKILL')
    }, STOP_MS)
    await ended
    clearTimeout(late)
  }

  /** A conversation that is over: its next message starts afresh. */
  forget(conversation: string): void {
    this.conversations.delete(conversation)
  }

  /** Whether the agent is at work in any conversation. */
  busy(): boolean {
    return this.running.size > 0
  }

  /**
   * Ends every run under way, as Hoot quits or the copy of Claude Code it
   * runs is uninstalled; the next turn starts afresh.
   */
  close(): void {
    for (const run of this.running.values()) {
      run.closed = true
      run.child?.kill()
    }
    this.conversations.clear()
  }
}
