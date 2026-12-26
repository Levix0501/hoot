import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { messages } from '../../shared/i18n/messages'
import type { ChatActivity, ChatOutcome, ChatTurnAttachment } from '../../shared/issue-chat'
import type { Env } from '../env/env'
import { withShown, type ShownAttachment } from './issue-writer-protocol'
import { turnOutcome, type JobTurn, type WriterInstructions } from './turns'

/**
 * What the chat's agents have in common where the user picked one whose
 * command line Hoot runs once for each turn, without its terminal
 * interface, as for Claude Code, Codex, Pi and Antigravity CLI: each run
 * goes on with the conversation of the agent's own that the chat's goes on
 * in, in a folder of the agent's own that holds nothing, and writes what it
 * does as JSON lines, one an event, which tell the chat what the agent does
 * and how its turn ended. A turn after one that failed starts the
 * conversation afresh, as one whose conversation the agent no longer has
 * does at once.
 */

/** How long a run may stay silent before it is given up on. */
const SILENCE_MS = 180_000

/** How long a run that was told to stop may take to end before it is ended. */
const STOP_MS = 5_000

/** An event a run writes, a JSON object a line. */
export type CliEvent = Record<string, unknown>

/** A run of an agent's command line, as it starts. */
export interface CliRun {
  file: string
  args: string[]
  env: Env
  /** What it is given to read, all at once, after which what it reads ends. */
  input: string
}

/** What a run came to. */
export type CliEnd =
  | { kind: 'answered'; text: string }
  /** The agent no longer has the conversation the run was to go on with. */
  | { kind: 'lost' }
  | { kind: 'failed'; error: Error }

/** What the events of a run tell, as they come, and once it ended. */
export interface CliEvents {
  /**
   * Takes an event the run wrote; what the agent does, as it tells. Throws,
   * in words the chat shows, where the run is to be given up on, as one that
   * goes on failing without end: the run is ended, and the turn fails.
   */
  take(event: CliEvent): ChatActivity[]
  /** What the agent has written of its reply so far, where it tells that as it writes. */
  written?(): string
  /**
   * The conversation the run went on with or started, as the agent named it,
   * where it did; `null` where it named none.
   */
  conversation(): string | null
  /** Whether the agent kept the conversation, so that the next turn can go on with it. */
  kept(): boolean
  /** What the run came to, once it ended with `code`, with what it wrote to its error output last. */
  end(code: number | null, stderr: string): CliEnd
}

/** A run of a turn, ready to start. */
export interface PreparedRun {
  run: CliRun
  events: CliEvents
  /** Removes what was made for the run alone, as files that hold the provider's key. */
  dispose(): Promise<void>
}

/** The conversation of the agent's a run goes on with, or starts. */
export interface RunConversation {
  /** Its id, where Hoot picked it or the agent named it; `null` for a new one the agent names. */
  id: string | null
  /** Whether the run goes on with it, rather than starting it. */
  resume: boolean
}

/** A turn, ready to run as often as it takes: again, where the agent lost its conversation. */
export interface TurnPlan {
  prepare(conversation: RunConversation): Promise<PreparedRun>
}

/** A turn, with the agent that takes it in place of its id. */
export type CliWriterTurn<A> = JobTurn & { agent: A }

/** What of writing issues is an agent's own: how it is run, and how its events read. */
export interface WriterCli<A> {
  /** The agent's harness, as the chat names it, such as `Claude Code`. */
  label: string
  /** An agent as a conversation of the harness's keeps to it: another one starts another conversation. */
  agentKey(agent: A): string
  /** The id of a new conversation, where Hoot picks it; `null` where the agent names it. */
  newConversation(): string | null
  /**
   * Gets a turn ready to run: throws, in words the chat shows, where it
   * cannot run, as where the agent is not installed.
   */
  plan(turn: CliWriterTurn<A>): Promise<TurnPlan>
}

export interface CliWriterOptions {
  /** The agent's own folder, which holds nothing, where it works; made when missing. */
  folder: string
  instructions: WriterInstructions
  log?(message: string): void
  /** How long a run may stay silent before it is given up on. */
  silenceMs?: number
}

/** A conversation of the chat's, as it goes on in the agent's. */
interface Conversation {
  /** See `RunConversation`. */
  id: string | null
  /** See `WriterCli.agentKey`. */
  agent: string
  /** Whether a run of it ended as the agent kept it, after which it can be gone on with. */
  started: boolean
}

/** A run under way: how it is stopped, and whether it was. */
interface Run {
  stopped: boolean
  /** Whether Hoot closed it, as it quits or the copy of the agent it runs is uninstalled. */
  closed: boolean
  child: ChildProcess | null
}

/** The chat's agent where its command line writes the issues (see the top of this file). */
export class CliIssueWriter<A> {
  protected readonly log: (message: string) => void
  private readonly silenceMs: number
  /** The chat's conversations by their ids, and the conversations of the agent's they go on in. */
  private readonly conversations = new Map<string, Conversation>()
  /** The runs under way, by the conversation each is of. */
  private readonly running = new Map<string, Run>()

  constructor(
    private readonly cli: WriterCli<A>,
    private readonly options: CliWriterOptions,
  ) {
    this.log = options.log ?? ((message) => console.error(message))
    this.silenceMs = options.silenceMs ?? SILENCE_MS
  }

  /**
   * Says what the user said to the agent and resolves with what it made of
   * it. `onActivity` hears what it does meanwhile, and `onText` what it has
   * written of its reply so far.
   */
  async send(
    turn: CliWriterTurn<A>,
    onActivity: (activity: ChatActivity) => void = () => {},
    onText: (written: string) => void = () => {},
  ): Promise<ChatOutcome> {
    const { conversation } = turn
    const { label } = this.cli
    if (this.running.has(conversation)) throw new Error(messages().tasks.writer.stillAtWork)
    // Taken at once, so that a second turn of the same conversation starts none.
    const run: Run = { stopped: false, closed: false, child: null }
    this.running.set(conversation, run)
    try {
      const plan = await this.cli.plan(turn)
      let said = await this.attempt(run, plan, turn, onActivity, onText)
      // The agent no longer has the conversation: it starts afresh, once.
      if (said === 'lost') {
        this.conversations.delete(conversation)
        said = await this.attempt(run, plan, turn, onActivity, onText)
      }
      if (said === null) return { kind: 'stopped' }
      // A conversation started afresh is never lost.
      if (said === 'lost') throw new Error(messages().tasks.writer.couldNotStartConversation(label))
      return turnOutcome(said, turn)
    } catch (error) {
      // What went wrong may have left its conversation unusable: the next turn starts afresh.
      this.conversations.delete(conversation)
      if (run.closed) throw new Error(messages().tasks.writer.ended(label), { cause: error })
      throw error
    } finally {
      this.running.delete(conversation)
    }
  }

  /**
   * One run of the agent on a turn, in the conversation the chat's goes on
   * in, made where there is none for it or it is of another agent: the text
   * it ended with, `null` where it was stopped, and `'lost'` where the agent
   * no longer has the conversation it was to go on with.
   */
  private async attempt(
    run: Run,
    plan: TurnPlan,
    turn: CliWriterTurn<A>,
    onActivity: (activity: ChatActivity) => void,
    onText: (written: string) => void,
  ): Promise<string | null | 'lost'> {
    const key = this.cli.agentKey(turn.agent)
    let known = this.conversations.get(turn.conversation)
    if (known === undefined || known.agent !== key) {
      known = { id: this.cli.newConversation(), agent: key, started: false }
      this.conversations.set(turn.conversation, known)
    }
    const conversation = known
    const resume = conversation.started
    if (run.stopped) return null
    const prepared = await plan.prepare({ id: conversation.id, resume })
    try {
      if (run.stopped) return null
      await fs.mkdir(this.options.folder, { recursive: true })
      if (run.stopped) return null
      const { events } = prepared
      let told = ''
      const { code, stderr } = await this.runCli(run, prepared.run, (event) => {
        for (const activity of events.take(event)) onActivity(activity)
        const written = events.written?.() ?? ''
        if (written === '' || written === told) return
        told = written
        onText(written)
      })
      const named = events.conversation()
      if (named !== null) conversation.id = named
      const kept = events.kept()
      if (kept) conversation.started = true
      if (run.stopped) {
        // Ended before the agent kept it: what it has of the conversation is not known.
        if (!kept && !resume) this.conversations.delete(turn.conversation)
        return null
      }
      const end = events.end(code, stderr)
      if (end.kind === 'answered') return end.text
      if (end.kind === 'failed') throw end.error
      if (resume) return 'lost'
      throw new Error(messages().tasks.writer.couldNotStartConversation(this.cli.label))
    } finally {
      await prepared.dispose()
    }
  }

  /**
   * Runs the agent's command line, telling `onEvent` of each event it
   * writes, until it ends: with its exit code and what it wrote to its error
   * output last. A run silent for too long is ended and fails.
   */
  private runCli(
    run: Run,
    given: CliRun,
    onEvent: (event: CliEvent) => void,
  ): Promise<{ code: number | null; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(given.file, given.args, {
        cwd: this.options.folder,
        env: given.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
      run.child = child
      // Told to stop as it was starting.
      if (run.stopped) child.kill('SIGINT')
      let stderr = ''
      let pending = ''
      let silent = false
      /** Why the run was given up on (see `CliEvents.take`). */
      let givenUp: unknown = null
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
        if (typeof event !== 'object' || event === null || Array.isArray(event)) return
        if (givenUp !== null) return
        try {
          onEvent(event as CliEvent)
        } catch (error) {
          givenUp = error
          child.kill()
        }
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
      child.stdin.end(given.input)
      child.on('error', (error) => {
        clearTimeout(silence)
        run.child = null
        reject(new Error(messages().sessions.couldNotStartBecause(this.cli.label, error.message)))
      })
      child.on('close', (code) => {
        clearTimeout(silence)
        run.child = null
        take(pending)
        if (run.stopped) {
          resolve({ code, stderr })
          return
        }
        if (givenUp !== null) {
          reject(givenUp instanceof Error ? givenUp : new Error(String(givenUp)))
          return
        }
        if (silent) {
          reject(new Error(messages().tasks.writer.stoppedAnswering))
          return
        }
        resolve({ code, stderr })
      })
    })
  }

  /** Stops what the agent does in `conversation`: the agent ends its turn, else it is ended. */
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
   * Ends every run under way, as Hoot quits or the copy of the agent it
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

/**
 * A folder of a writer's own, which holds what its runs leave there for its
 * conversations: what a Hoot that did not quit left there is removed before
 * it is first used, readable by the user alone.
 */
export class OwnFolder {
  /** Settles once what an earlier Hoot left in the folder is gone. */
  private cleaned: Promise<void> | null = null

  constructor(
    private readonly folder: string,
    private readonly log: (message: string) => void,
    /** What it holds, as a failure to remove it says: `Pi's conversations`. */
    private readonly what: string,
  ) {}

  /** The folder, made where missing, once what an earlier Hoot left there is gone. */
  async ready(): Promise<string> {
    this.cleaned ??= fs
      .rm(this.folder, { recursive: true, force: true })
      .catch((error: unknown) => {
        this.log(`Could not remove ${this.what} of earlier runs: ${String(error)}`)
      })
    await this.cleaned
    await fs.mkdir(this.folder, { recursive: true, mode: 0o700 })
    return this.folder
  }
}

/**
 * The files of a writer's runs, each a run's own, in a folder of the
 * writer's own (see `OwnFolder`), readable by the user alone, as they can
 * hold a provider's key: removed as its run ends.
 */
export class RunFiles {
  private readonly folder: OwnFolder

  constructor(
    folder: string,
    log: (message: string) => void,
    /** What the files are, as a failure to remove them says: `Claude Code's settings`. */
    what: string,
  ) {
    this.folder = new OwnFolder(folder, log, what)
  }

  /** Writes a file of a run's, named with `suffix` after a name of its own, and returns where it is. */
  async write(suffix: string, content: string): Promise<string> {
    const folder = await this.folder.ready()
    const file = path.join(folder, `${randomUUID()}${suffix}`)
    try {
      await fs.writeFile(file, content, { mode: 0o600 })
      await fs.chmod(file, 0o600)
    } catch (error) {
      await fs.rm(file, { force: true }).catch(() => {})
      throw new Error(
        messages().tasks.writer.couldNotWriteSettings(
          error instanceof Error ? error.message : String(error),
        ),
        { cause: error },
      )
    }
    return file
  }

  /** Removes the files of a run's. */
  async remove(files: readonly string[]): Promise<void> {
    await Promise.all(files.map((file) => fs.rm(file, { force: true }).catch(() => {})))
  }
}

/**
 * An agent of a harness that runs as its sessions start, as a conversation
 * of the harness's keeps to it (see `WriterCli.agentKey`): its provider,
 * model and effort level.
 */
export const agentKeyOf = (agent: {
  provider: { id: string }
  model: string | null
  effort: string | null
}): string => `${agent.provider.id}/${agent.model ?? ''}#${agent.effort ?? ''}`

/**
 * What attached the model is shown with the message: pictures that came
 * with it, where the model takes them, none larger than `maxBytes`, as the
 * agent reads each in whole.
 */
export async function shownAttachments(
  attachments: readonly ChatTurnAttachment[],
  pictures: boolean,
  maxBytes: number,
): Promise<ShownAttachment[]> {
  const marked = withShown(attachments, pictures ? ['text', 'image'] : ['text'])
  return Promise.all(
    marked.map(async (attachment) => {
      if (!attachment.shown) return attachment
      const size = await fs
        .stat(attachment.path)
        .then((stats) => (stats.isFile() ? stats.size : null))
        .catch(() => null)
      return size === null || size > maxBytes ? { ...attachment, shown: false } : attachment
    }),
  )
}

/** A value as an object, `{}` for anything else. */
export const objectOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

/** A value as text, `''` for anything else. */
export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')

/** The last line of what a run wrote to its error output, `''` for none. */
export const lastLine = (stderr: string): string => stderr.trim().split('\n').at(-1)?.trim() ?? ''
