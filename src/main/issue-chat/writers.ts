import type { ChatActivity, ChatOutcome } from '../../shared/issue-chat'
import { CODING_TOOL_IDS, type CodingToolId } from '../../shared/tools'
import type { ClaudeWriterAgent } from './claude-writer'
import type { CliIssueWriter } from './cli-writer'
import type { IssueWriter } from './issue-writer'
import type { JobTurn } from './turns'
import type { SessionWriterAgent, WriterAgent } from './writer-agent'

/** The chat's agent for each harness (see `WriterAgent`). */
export interface HarnessWriters {
  opencode: IssueWriter
  claude: CliIssueWriter<ClaudeWriterAgent>
  codex: CliIssueWriter<SessionWriterAgent>
  pi: CliIssueWriter<SessionWriterAgent>
  antigravity: CliIssueWriter<SessionWriterAgent>
}

/**
 * The chat's agents, one for each harness, of which the agent the user
 * picked writes each turn, or names an issue the user wrote (see
 * `WriterJob`).
 */
export class IssueWriters {
  constructor(private readonly writers: HarnessWriters) {}

  /**
   * Puts a turn to `agent` and resolves with what it made of it. A
   * conversation goes on in the harness of the agent that writes now; back
   * in another one, it starts afresh there.
   */
  send(
    agent: WriterAgent,
    turn: JobTurn,
    onActivity: (activity: ChatActivity) => void = () => {},
  ): Promise<ChatOutcome> {
    for (const harness of CODING_TOOL_IDS) {
      if (harness !== agent.harness) this.writers[harness].forget(turn.conversation)
    }
    switch (agent.harness) {
      case 'opencode':
        return this.writers.opencode.send({ ...turn, model: agent.model }, onActivity)
      case 'claude':
        return this.writers.claude.send({ ...turn, agent: agent.agent }, onActivity)
      case 'codex':
      case 'pi':
      case 'antigravity':
        return this.writers[agent.harness].send({ ...turn, agent: agent.agent }, onActivity)
    }
  }

  /** Starts OpenCode's server for its agent, so that its first turn need not wait for it. */
  warm(): Promise<void> {
    return this.writers.opencode.warm()
  }

  /** Stops what the agent does in `conversation`. */
  async stop(conversation: string): Promise<void> {
    await Promise.all(CODING_TOOL_IDS.map((harness) => this.writers[harness].stop(conversation)))
  }

  /** A conversation that is over: its next message starts afresh. */
  forget(conversation: string): void {
    for (const harness of CODING_TOOL_IDS) this.writers[harness].forget(conversation)
  }

  /** Whether the agent of `harness` is at work in any conversation. */
  busy(harness: CodingToolId): boolean {
    return this.writers[harness].busy()
  }

  /**
   * Ends what the agent of `harness` runs, as the copy of the harness it runs
   * is replaced, or of every harness, as Hoot quits.
   */
  close(harness?: CodingToolId): void {
    for (const each of CODING_TOOL_IDS) {
      if (harness === undefined || each === harness) this.writers[each].close()
    }
  }
}
