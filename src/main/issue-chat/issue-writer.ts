import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { messages } from '../../shared/i18n/messages'
import type { ChatActivity, ChatOutcome, ChatTurnAttachment } from '../../shared/issue-chat'
import { setEnvVariable, type Env } from '../env/env'
import type { OpenCodeServer } from '../providers/opencode-config'
import { withShown } from './issue-writer-protocol'
import {
  turnOutcome,
  turnText,
  type JobTurn,
  type WriterInstructions,
  type WriterJob,
} from './turns'

/**
 * The chat's agent where the user picked an OpenCode one to write issues:
 * OpenCode, on that agent's model, asked to turn what the user says into an
 * issue about one of their projects, in a server of OpenCode's of its own
 * (see `issueWriterEnv`), which it talks to through OpenCode's HTTP API. One
 * conversation of OpenCode's for each of the chat's, in a folder of the
 * agent's own that holds nothing, with an agent that can only look, and
 * only at what is attached: it writes from what it is told and given, and
 * leaves the projects' code to the agent that takes the issue. A Claude Code
 * one writes them the same way in Claude Code (see `ClaudeIssueWriter`). An
 * issue the user wrote is named there as well, by an agent of its own, and
 * what is only asked is answered by another, which can look at nothing, in a
 * conversation that is deleted after it (see `WriterJob`).
 */

/** The name of the agent of each job the chat's server of OpenCode defines (see `issueWriterConfig`). */
const AGENTS: Record<WriterJob, string> = {
  write: 'issue-writer',
  name: 'issue-namer',
  ask: 'asked',
}

/** The user name a server of OpenCode's takes its password with. */
const SERVER_USER = 'opencode'

/** How long a call of OpenCode's API may take. */
const API_TIMEOUT_MS = 30_000

/** How long a run may stay silent before it is given up on. */
const SILENCE_MS = 180_000

/**
 * How often a model that cannot be reached at all is tried before the turn
 * is given up on; OpenCode itself would go on for a minute and a half. A
 * model that answers "later", as a rate limit does, is left to OpenCode.
 */
const UNREACHABLE_TRIES = 3

/** How often OpenCode is asked for its models while it lists none yet, and how far apart. */
const MODEL_LIST_TRIES = 12
const MODEL_LIST_PAUSE_MS = 700

/** How long the event stream waits before it connects again after it broke off. */
const RECONNECT_MS = 500

/**
 * What the agent may do: look, and nothing else. Later rules win, so
 * everything is refused first, and reading, searching and finding files are
 * let through after that, other than reading secrets in `.env` files. Its
 * folder holds nothing, and each conversation lets it look outside that
 * folder only at what is attached (see `readingIn`). Nothing is ever asked,
 * since nobody sits at this OpenCode to answer.
 */
const PERMISSIONS = [
  { action: '*', resource: '*', effect: 'deny' },
  { action: 'read', resource: '*', effect: 'allow' },
  { action: 'read', resource: '*.env', effect: 'deny' },
  { action: 'read', resource: '*.env.*', effect: 'deny' },
  { action: 'read', resource: '*.env.example', effect: 'allow' },
  { action: 'grep', resource: '*', effect: 'allow' },
  { action: 'glob', resource: '*', effect: 'allow' },
]

/**
 * What the agent that is only asked may do: nothing but answer. The tools to
 * look with are still offered to its model, each for one name alone, which
 * nothing in its empty folder has: OpenCode's free models refuse a request
 * that offers no tool, in the words they have for a limit that is reached.
 */
const ASKED_PERMISSIONS = [
  { action: '*', resource: '*', effect: 'deny' },
  { action: 'read', resource: 'nothing', effect: 'allow' },
  { action: 'grep', resource: 'nothing', effect: 'allow' },
  { action: 'glob', resource: 'nothing', effect: 'allow' },
]

/**
 * The folders outside its own the agent may read in for what is attached to
 * a turn: each folder attached, and the folder of each copy, also by its real
 * path, which is the one OpenCode checks. None to name an issue, which it
 * does from what it is told and shown alone.
 */
export async function readableFolders(
  turn: Pick<JobTurn, 'job' | 'attachments'>,
): Promise<string[]> {
  if (turn.job === 'name') return []
  const folders = new Set<string>()
  for (const attachment of turn.attachments) {
    const folder = path.resolve(
      attachment.kind === 'folder' ? attachment.path : path.dirname(attachment.path),
    )
    folders.add(folder)
    const real = await fs.realpath(folder).catch(() => null)
    if (real !== null) folders.add(real)
  }
  return [...folders]
}

/** A conversation's own rules, which come after the agent's: reading in `folders` too. */
const readingIn = (folders: readonly string[]) =>
  folders.map((folder) => ({
    action: 'external_directory',
    resource: path.join(folder, '*'),
    effect: 'allow',
  }))

/**
 * The configuration of the chat's server of OpenCode, with an agent for each
 * job, which is told `instructions` for it.
 */
export function issueWriterConfig(instructions: WriterInstructions): Record<string, unknown> {
  const agent = (job: WriterJob, description: string) => ({
    description,
    mode: 'primary',
    system: instructions(job),
    permissions: job === 'ask' ? ASKED_PERMISSIONS : PERMISSIONS,
  })
  return {
    $schema: 'https://opencode.ai/config.json',
    share: 'disabled',
    update: 'disable',
    // Nothing is edited, so there is nothing to snapshot, format or check.
    snapshots: false,
    lsp: false,
    formatter: false,
    default_agent: AGENTS.write,
    agents: {
      [AGENTS.write]: agent('write', 'Turns what the user says into an issue'),
      [AGENTS.name]: agent('name', 'Names an issue the user wrote'),
      [AGENTS.ask]: agent('ask', 'Answers what it is asked'),
    },
  }
}

/**
 * The environment of the chat's server of OpenCode: the login shell's, with
 * a home of its own, `home`, so that nothing of the user's OpenCode (their
 * configuration, sign-ins, conversations and background service) is read or
 * written, and without the variables that set OpenCode up otherwise. Signed
 * in nowhere, OpenCode offers its free models. It never updates itself.
 */
export function issueWriterEnv(
  login: Env,
  home: string,
  platform: NodeJS.Platform = process.platform,
): Env {
  const env: Env = {}
  for (const [name, value] of Object.entries(login)) {
    if (!name.toUpperCase().startsWith('OPENCODE_')) env[name] = value
  }
  // Windows programs find the home by USERPROFILE, which is left alone, so
  // that what is run in the project, as Git, still finds the user's settings.
  if (platform !== 'win32') setEnvVariable(env, 'HOME', home, platform)
  const join = platform === 'win32' ? path.win32.join : path.posix.join
  setEnvVariable(env, 'XDG_CONFIG_HOME', join(home, '.config'), platform)
  setEnvVariable(env, 'XDG_DATA_HOME', join(home, '.local', 'share'), platform)
  setEnvVariable(env, 'XDG_CACHE_HOME', join(home, '.cache'), platform)
  setEnvVariable(env, 'XDG_STATE_HOME', join(home, '.local', 'state'), platform)
  setEnvVariable(env, 'OPENCODE_DISABLE_AUTOUPDATE', '1', platform)
  return env
}

/**
 * Makes the home of the chat's server of OpenCode (see `issueWriterEnv`),
 * with OpenCode's background service turned off in it: its server is the
 * only one.
 */
export async function prepareIssueWriterHome(home: string): Promise<void> {
  const config = path.join(home, '.config', 'opencode')
  await fs.mkdir(config, { recursive: true })
  await fs.writeFile(path.join(config, 'service.json'), '{"disabled": true}\n')
}

/** An event of OpenCode's server, as its event stream sends it. */
interface ServerEvent {
  type: string
  data?: Record<string, unknown>
}

/** What a run of the agent came to. */
type RunEnd = 'done' | 'stopped'

/** The event stream of one server, kept open for as long as the server answers. */
class EventStream {
  private readonly listeners = new Set<(event: ServerEvent) => void>()
  private readonly abort = new AbortController()
  /** Whether the stream ended for good: closed, or the server no longer answers. */
  ended = false
  /** Settles once the stream is open for the first time, or failed to open. */
  readonly opened: Promise<void>

  constructor(
    readonly server: OpenCodeServer,
    private readonly fetcher: typeof fetch,
    private readonly log: (message: string) => void,
  ) {
    let open!: () => void
    this.opened = new Promise((resolve) => {
      open = resolve
    })
    void this.run(open)
  }

  /** Every event goes to `listener` until the returned function is called. */
  subscribe(listener: (event: ServerEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  close(): void {
    this.ended = true
    this.abort.abort()
  }

  private emit(event: ServerEvent): void {
    for (const listener of this.listeners) listener(event)
  }

  /** Reads the stream, connecting again after it broke off, until the server no longer answers. */
  private async run(open: () => void): Promise<void> {
    while (!this.ended) {
      let response: Response
      try {
        response = await this.fetcher(new URL('/api/event', this.server.url), {
          headers: { authorization: authorization(this.server), accept: 'text/event-stream' },
          signal: this.abort.signal,
        })
        if (!response.ok || response.body === null) {
          throw new Error(`OpenCode answered ${response.status}`)
        }
      } catch (error) {
        if (!this.ended) this.log(`The chat's OpenCode does not answer: ${String(error)}`)
        // Gone: what runs on it cannot end.
        this.ended = true
        open()
        this.emit({ type: 'server.ended' })
        return
      }
      open()
      try {
        const decoder = new TextDecoder()
        let pending = ''
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
          pending += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n')
          let end = pending.indexOf('\n\n')
          while (end !== -1) {
            const block = pending.slice(0, end)
            pending = pending.slice(end + 2)
            const event = parseEventBlock(block)
            if (event !== null) this.emit(event)
            end = pending.indexOf('\n\n')
          }
        }
      } catch (error) {
        if (!this.ended) this.log(`The chat's OpenCode event stream broke off: ${String(error)}`)
      }
      if (!this.ended) await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS))
    }
  }
}

/** An event of the stream's text: the JSON of its `data:` lines; `null` for none. */
export function parseEventBlock(block: string): ServerEvent | null {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n')
  if (data === '') return null
  try {
    const event = JSON.parse(data) as unknown
    if (typeof event !== 'object' || event === null) return null
    const { type, data: payload } = event as { type?: unknown; data?: unknown }
    if (typeof type !== 'string') return null
    return {
      type,
      data:
        typeof payload === 'object' && payload !== null
          ? (payload as Record<string, unknown>)
          : undefined,
    }
  } catch {
    return null
  }
}

function authorization(server: OpenCodeServer): string {
  return `Basic ${Buffer.from(`${SERVER_USER}:${server.password}`).toString('base64')}`
}

/**
 * What a tool call looks at, short enough for one line: a read's file, a
 * search's pattern, as OpenCode and Claude Code name them. A path goes by the
 * name of what is attached, from an attached folder's name on in that
 * folder, and by its last part elsewhere.
 */
export function toolTarget(
  name: string,
  input: unknown,
  attachments: readonly ChatTurnAttachment[],
): string {
  const given = (typeof input === 'object' && input !== null ? input : {}) as Record<
    string,
    unknown
  >
  const value =
    name === 'read'
      ? (given.filePath ?? given.file_path ?? given.path ?? given.file)
      : (given.pattern ??
        given.query ??
        given.filePath ??
        given.file_path ??
        given.path ??
        given.command)
  if (typeof value !== 'string') return ''
  if (!path.isAbsolute(value)) return value
  const target = path.resolve(value)
  for (const attachment of attachments) {
    const attached = path.resolve(attachment.path)
    if (target === attached) return attachment.name
    if (attachment.kind !== 'folder') continue
    const inside = path.relative(attached, target)
    if (!inside.startsWith('..') && !path.isAbsolute(inside)) {
      return path.join(attachment.name, inside)
    }
  }
  return path.basename(target) || target
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export interface IssueWriterOptions {
  /**
   * The server of OpenCode's the agent runs on, with the agent's
   * configuration: the one that runs, else a new one.
   */
  server(): Promise<OpenCodeServer>
  /** The agent's own folder, which holds nothing, where its conversations are; made when missing. */
  folder: string
  fetch?: typeof fetch
  log?(message: string): void
  /** How long a run may stay silent before it is given up on. */
  silenceMs?: number
}

/** The model a turn runs on, as OpenCode names it, with the effort level it runs at as its variant. */
export interface WriterModel {
  providerID: string
  id: string
  variant: string | null
}

/** A turn, with the model its agent runs on in place of the agent. */
export type WriterTurn = JobTurn & { model: WriterModel }

/** A model as a conversation of OpenCode's keeps to it: another one starts another conversation. */
const modelKey = (model: WriterModel): string =>
  `${model.providerID}/${model.id}#${model.variant ?? ''}`

/** How a turn under way is stopped. */
interface RunControl {
  stopped: boolean
  /** Interrupts the agent's run; nothing before the turn has a conversation of OpenCode's. */
  interrupt(): Promise<void>
}

/** A conversation of the chat's, as it goes on in OpenCode. */
interface Conversation {
  sessionId: string
  /** See `modelKey`. */
  model: string
  /** The folders outside its own the agent may read in (see `readableFolders`). */
  readable: string[]
}

/**
 * The chat's agent (see the top of this file). A server that stopped
 * answering is replaced by the next turn, which starts the conversation
 * afresh in it, as does a turn after one that failed.
 */
export class IssueWriter {
  private readonly fetcher: typeof fetch
  private readonly log: (message: string) => void
  private readonly silenceMs: number
  /** The stream of the server in use; `null` before the first turn. */
  private stream: Promise<EventStream> | null = null
  /** The chat's conversations by their ids, and the conversations of OpenCode's they go on in. */
  private readonly conversations = new Map<string, Conversation>()
  /** How to stop the run under way in each conversation. */
  private readonly running = new Map<string, () => Promise<void>>()
  /** What the models the server lists take, by the server and the model (see `takes`). */
  private readonly inputs = new Map<string, string[]>()

  constructor(private readonly options: IssueWriterOptions) {
    this.fetcher = options.fetch ?? fetch
    this.log = options.log ?? ((message) => console.error(message))
    this.silenceMs = options.silenceMs ?? SILENCE_MS
  }

  /** The server in use, with its event stream open: the one that answers, else a new one. */
  private async ready(): Promise<EventStream> {
    if (this.stream !== null) {
      const current = await this.stream.catch(() => null)
      if (current !== null && !current.ended) return current
    }
    this.conversations.clear()
    this.inputs.clear()
    const started = (async () => {
      const server = await this.options.server()
      const stream = new EventStream(server, this.fetcher, this.log)
      await stream.opened
      if (stream.ended) throw new Error(messages().tasks.writer.serverSilent)
      return stream
    })()
    this.stream = started
    return started
  }

  /** One call of OpenCode's API; throws with OpenCode's own words where it refuses. */
  private async call(
    server: OpenCodeServer,
    method: string,
    route: string,
    body?: unknown,
  ): Promise<Record<string, unknown>> {
    const response = await this.fetcher(new URL(route, server.url), {
      method,
      headers: { authorization: authorization(server), 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    })
    const answer = await response.text()
    let json: unknown = null
    try {
      json = answer === '' ? {} : JSON.parse(answer)
    } catch {
      // Not JSON: the text itself says what happened.
    }
    const object =
      typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : null
    if (!response.ok) {
      const message = typeof object?.message === 'string' ? object.message : answer.slice(0, 300)
      throw new Error(
        message === '' ? messages().tasks.writer.serverAnswered(response.status) : message,
      )
    }
    return object ?? {}
  }

  /** Starts the server, so that the first turn need not wait for it. */
  async warm(): Promise<void> {
    await this.ready()
  }

  /**
   * What a model takes, as OpenCode lists it once it has read its catalog,
   * which takes a moment after its server starts; text alone for a model it
   * does not list.
   */
  private async takes(server: OpenCodeServer, model: WriterModel): Promise<string[]> {
    const key = `${server.url} ${model.providerID}/${model.id}`
    const known = this.inputs.get(key)
    if (known !== undefined) return known
    for (let attempt = 0; attempt < MODEL_LIST_TRIES; attempt += 1) {
      const answer = await this.call(server, 'GET', '/api/model')
      const listed = Array.isArray(answer.data) ? (answer.data as Record<string, unknown>[]) : []
      if (listed.length > 0) {
        const found = listed.find(
          (entry) => entry.providerID === model.providerID && entry.id === model.id,
        )
        if (found === undefined) return ['text']
        const capabilities = (found.capabilities ?? {}) as Record<string, unknown>
        const input = Array.isArray(capabilities.input)
          ? capabilities.input.filter((kind): kind is string => typeof kind === 'string')
          : ['text']
        this.inputs.set(key, input)
        return input
      }
      await new Promise((resolve) => setTimeout(resolve, MODEL_LIST_PAUSE_MS))
    }
    return ['text']
  }

  /**
   * The conversation of OpenCode's the turn's goes on in, made with the
   * agent of its job where there is none for it, in which the agent may also
   * read in `readable`.
   */
  private async sessionFor(
    server: OpenCodeServer,
    { job, conversation, model }: Pick<WriterTurn, 'job' | 'conversation' | 'model'>,
    readable: readonly string[],
  ): Promise<string> {
    const known = this.conversations.get(conversation)
    if (known !== undefined && known.model === modelKey(model)) {
      const more = readable.filter((one) => !known.readable.includes(one))
      if (more.length > 0) {
        const all = [...known.readable, ...more]
        await this.call(server, 'PATCH', `/api/session/${known.sessionId}`, {
          permissions: readingIn(all),
        })
        known.readable = all
      }
      return known.sessionId
    }
    await fs.mkdir(this.options.folder, { recursive: true })
    const created = await this.call(server, 'POST', '/api/session', {
      agent: AGENTS[job],
      model: {
        providerID: model.providerID,
        id: model.id,
        ...(model.variant === null ? {} : { variant: model.variant }),
      },
      location: { directory: this.options.folder },
      // Else OpenCode has a model make one up.
      title: job === 'ask' ? 'Question' : 'Issue',
      ...(readable.length > 0 ? { permissions: readingIn(readable) } : {}),
    })
    const data = (created.data ?? {}) as Record<string, unknown>
    if (typeof data.id !== 'string') throw new Error(messages().tasks.writer.noConversation)
    this.conversations.set(conversation, {
      sessionId: data.id,
      model: modelKey(model),
      readable: [...readable],
    })
    return data.id
  }

  /**
   * Says what the user said to the agent and resolves with what it made of
   * it. `onActivity` hears what it does meanwhile, and `onText` what it has
   * written of its reply so far.
   */
  async send(
    turn: WriterTurn,
    onActivity: (activity: ChatActivity) => void = () => {},
    onText: (written: string) => void = () => {},
  ): Promise<ChatOutcome> {
    const { conversation } = turn
    if (this.running.has(conversation)) throw new Error(messages().tasks.writer.stillAtWork)
    // Taken at once, so that a second turn of the same conversation starts none.
    const control: RunControl = { stopped: false, interrupt: async () => {} }
    this.running.set(conversation, async () => {
      control.stopped = true
      await control.interrupt()
    })
    /** Deletes the conversation of OpenCode's of one that was only asked, in which nothing goes on. */
    let discard: (() => Promise<unknown>) | undefined
    try {
      const stream = await this.ready()
      const { server } = stream
      const sees = await this.takes(server, turn.model)
      const readable = await readableFolders(turn)
      const sessionId = await this.sessionFor(server, turn, readable)
      if (turn.job === 'ask') {
        discard = () => this.call(server, 'DELETE', `/api/session/${sessionId}`)
      }
      if (control.stopped) return { kind: 'stopped' }
      control.interrupt = () =>
        this.call(server, 'POST', `/api/session/${sessionId}/interrupt`).then(
          () => {},
          () => {},
        )
      const said = await this.run(stream, sessionId, turn, sees, onActivity, onText, control)
      if (said === null) return { kind: 'stopped' }
      return turnOutcome(said, turn)
    } catch (error) {
      // What went wrong may have left its conversation unusable: the next turn starts afresh.
      this.conversations.delete(conversation)
      throw error
    } finally {
      this.running.delete(conversation)
      discard?.().catch((error: unknown) =>
        this.log(`Could not delete a conversation: ${String(error)}`),
      )
    }
  }

  /**
   * One run of the agent on a turn: the text it ended with, or `null` where
   * it was stopped.
   */
  private async run(
    stream: EventStream,
    sessionId: string,
    turn: WriterTurn,
    sees: readonly string[],
    onActivity: (activity: ChatActivity) => void,
    onText: (written: string) => void,
    control: RunControl,
  ): Promise<string | null> {
    const { server } = stream
    const interrupt = () => control.interrupt()
    const attachments = withShown(turn.attachments, sees)
    const files = attachments
      .filter((attachment) => attachment.shown)
      .map((attachment) => ({ uri: pathToFileURL(attachment.path).href, name: attachment.name }))
    /** The texts of each message of the agent's, in the order they were written. */
    const texts = new Map<string, string[]>()
    const tools = new Map<string, string>()
    let lastMessage: string | null = null
    /** The text it writes now, and which it is, by its message and its place in it. */
    let writing = { key: '', text: '' }
    let silence: ReturnType<typeof setTimeout> | undefined
    let unsubscribe: (() => void) | undefined
    try {
      const end = await new Promise<RunEnd>((resolve, reject) => {
        const hush = () => {
          clearTimeout(silence)
          silence = setTimeout(() => {
            void interrupt()
            reject(new Error(messages().tasks.writer.stoppedAnswering))
          }, this.silenceMs)
        }
        hush()
        unsubscribe = stream.subscribe((event) => {
          if (event.type === 'server.ended') {
            reject(new Error(messages().tasks.writer.ended('OpenCode')))
            return
          }
          const data = event.data ?? {}
          if (data.sessionID !== sessionId) return
          hush()
          switch (event.type) {
            case 'session.step.started':
            case 'session.reasoning.started':
              onActivity({ kind: 'thinking' })
              break
            case 'session.tool.input.started':
              tools.set(text(data.id), text(data.name))
              break
            case 'session.tool.called': {
              const name = tools.get(text(data.id)) || 'tool'
              onActivity({
                kind: 'tool',
                tool: name,
                target: toolTarget(name, data.input, turn.attachments),
              })
              break
            }
            case 'session.text.started':
              onActivity({ kind: 'writing' })
              break
            case 'session.text.delta': {
              const key = `${text(data.assistantMessageID)} ${String(data.ordinal)}`
              const before = writing.key === key ? writing.text : ''
              writing = { key, text: before + text(data.delta) }
              onText(writing.text)
              break
            }
            case 'session.text.ended': {
              const message = text(data.assistantMessageID)
              const parts = texts.get(message) ?? []
              const ordinal = typeof data.ordinal === 'number' ? data.ordinal : parts.length
              parts[ordinal] = text(data.text)
              texts.set(message, parts)
              lastMessage = message
              break
            }
            case 'session.retry.scheduled': {
              const error = (data.error ?? {}) as Record<string, unknown>
              const attempt = typeof data.attempt === 'number' ? data.attempt : 0
              if (error.type === 'provider.transport' && attempt > UNREACHABLE_TRIES) {
                void interrupt()
                reject(new Error(text(error.message) || messages().tasks.writer.unreachable))
                break
              }
              onActivity({ kind: 'retrying', message: text(error.message) })
              break
            }
            case 'session.execution.succeeded':
              resolve('done')
              break
            case 'session.execution.interrupted':
              resolve('stopped')
              break
            case 'session.execution.failed': {
              const error = (data.error ?? {}) as Record<string, unknown>
              reject(new Error(text(error.message) || messages().tasks.writer.couldNotAnswer))
              break
            }
            default:
          }
        })
        this.call(server, 'POST', `/api/session/${sessionId}/prompt`, {
          text: turnText(turn, attachments),
          ...(files.length > 0 ? { files } : {}),
        }).then(
          // Stopped while it was being sent: it stops once it runs.
          () => {
            if (control.stopped) void interrupt()
          },
          reject,
        )
      })
      if (end === 'stopped') return null
    } finally {
      clearTimeout(silence)
      unsubscribe?.()
    }
    const written =
      lastMessage === null ? '' : (texts.get(lastMessage) ?? []).filter(Boolean).join('\n')
    return written.trim() === '' ? this.lastReply(server, sessionId) : written
  }

  /** The text of the conversation's last message of the agent's, read from OpenCode. */
  private async lastReply(server: OpenCodeServer, sessionId: string): Promise<string> {
    const answer = await this.call(
      server,
      'GET',
      `/api/session/${sessionId}/message?order=desc&limit=5&type=assistant`,
    )
    const replies = Array.isArray(answer.data) ? (answer.data as Record<string, unknown>[]) : []
    for (const message of replies) {
      const content = Array.isArray(message.content)
        ? (message.content as Record<string, unknown>[])
        : []
      const said = content
        .filter((part) => part.type === 'text')
        .map((part) => text(part.text))
        .join('\n')
      if (said.trim() !== '') return said
    }
    return ''
  }

  /** Stops what the agent does in `conversation`. */
  async stop(conversation: string): Promise<void> {
    await this.running.get(conversation)?.()
  }

  /** A conversation that is over: its next message would start afresh. */
  forget(conversation: string): void {
    this.conversations.delete(conversation)
  }

  /** Whether the agent is at work in any conversation. */
  busy(): boolean {
    return this.running.size > 0
  }

  /** Stops listening to the server, which is stopped by whoever started it. */
  close(): void {
    void this.stream?.then(
      (stream) => stream.close(),
      () => {},
    )
    this.stream = null
    this.conversations.clear()
  }
}
