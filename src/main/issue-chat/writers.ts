import { randomUUID } from 'node:crypto'
import type { ChatActivity, ChatOutcome } from '../../shared/issue-chat'
import { WRITER_TOOL_IDS, writesIssues, type CodingToolId } from '../../shared/tools'
import type { ClaudeWriterAgent } from './claude-writer'
import type { CliIssueWriter } from './cli-writer'
import type { IssueWriter } from './issue-writer'
import { askingTurn, type JobTurn } from './turns'
import type { SessionWriterAgent, WriterAgent } from './writer-agent'

/** The chat's agent for each harness whose agents write issues (see `WriterAgent`). */
export interface HarnessWriters {
  opencode: IssueWriter
  claude: CliIssueWriter<ClaudeWriterAgent>
  codex: CliIssueWriter<SessionWriterAgent>
  pi: CliIssueWriter<SessionWriterAgent>
  antigravity: CliIssueWriter<SessionWriterAgent>
}

/**
 * The chat's agents, one for each harness, of which the agent the user
 * picked writes each turn, names an issue the user wrote, or answers what it
 * is asked (see `WriterJob`).
 */
export class IssueWriters {
  constructor(private readonly writers: HarnessWriters) {}

  /**
   * Puts a turn to `agent` and resolves with what it made of it. A
   * conversation goes on in the harness of the agent that writes now; back
   * in another one, it starts afresh there. `onText` hears what the agent has
   * written of its reply so far, which Codex alone does not tell.
   */
  send(
    agent: WriterAgent,
    turn: JobTurn,
    onActivity: (activity: ChatActivity) => void = () => {},
    onText: (written: string) => void = () => {},
  ): Promise<ChatOutcome> {
    for (const harness of WRITER_TOOL_IDS) {
      if (harness !== agent.harness) this.writers[harness].forget(turn.conversation)
    }
    switch (agent.harness) {
      case 'opencode':
        return this.writers.opencode.send({ ...turn, model: agent.model }, onActivity, onText)
      case 'claude':
        return this.writers.claude.send({ ...turn, agent: agent.agent }, onActivity, onText)
      case 'codex':
      case 'pi':
      case 'antigravity':
        return this.writers[agent.harness].send({ ...turn, agent: agent.agent }, onActivity, onText)
    }
  }

  /**
   * Asks `agent` what `text` says, in a conversation of its own, and gives
   * what it answers, unless `signal` stops it. `onText` hears what it has
   * written so far.
   */
  async ask(
    agent: WriterAgent,
    text: string,
    signal: AbortSignal,
    onText?: (written: string) => void,
  ): Promise<string> {
    const conversation = randomUUID()
    const stop = () => void this.stop(conversation)
    signal.addEventListener('abort', stop)
    try {
      const outcome = await this.send(agent, askingTurn(conversation, text), undefined, onText)
      if (outcome.kind !== 'reply') throw new Error('The question was stopped.')
      return outcome.text
    } finally {
      signal.removeEventListener('abort', stop)
      this.forget(conversation)
    }
  }

  /** Starts OpenCode's server for its agent, so that its first turn need not wait for it. */
  warm(): Promise<void> {
    return this.writers.opencode.warm()
  }

  /** Stops what the agent does in `conversation`. */
  async stop(conversation: string): Promise<void> {
    await Promise.all(WRITER_TOOL_IDS.map((harness) => this.writers[harness].stop(conversation)))
  }

  /** A conversation that is over: its next message starts afresh. */
  forget(conversation: string): void {
    for (const harness of WRITER_TOOL_IDS) this.writers[harness].forget(conversation)
  }

  /** Whether the agent of `harness` is at work in any conversation. */
  busy(harness: CodingToolId): boolean {
    return writesIssues(harness) && this.writers[harness].busy()
  }

  /**
   * Ends what the agent of `harness` runs, as the copy of the harness it runs
   * is replaced, or of every harness, as Hoot quits.
   */
  close(harness?: CodingToolId): void {
    for (const each of WRITER_TOOL_IDS) {
      if (harness === undefined || each === harness) this.writers[each].close()
    }
  }
}
