/**
 * What Hoot's program for sessions over the Agent Client Protocol (see
 * src/acp) is given of the session it runs in a terminal, as JSON in its
 * one argument.
 */
export interface AcpSession {
  /** Which agent runs over ACP; absent for sessions started before Antigravity joined `src/acp`. */
  tool?: 'deepseek' | 'antigravity' | 'grok'
  /** The agent's own program, and what it is started with. */
  file: string
  args: string[]
  /** The conversation to go on with, by the agent's id of it; `null` for a new one. */
  conversation: string | null
  /** The provider of the model to run, by the agent's own name of it; `null` for one it has a key or a sign-in for. */
  provider: string | null
  /** How Hoot is told of a model picked of that provider (see `reportedProvider`); `null` for its own name. */
  reportedAs: string | null
  /** The model to run, by the agent's own id of it; `null` to leave the agent's default as is. */
  model: string | null
  /**
   * For Grok Build on a provider of the user's, the model key of its
   * `config.toml` for each model, by Hoot's id of the model (see
   * `grokModelKey`).
   */
  modelMap?: Record<string, string>
  /** How much the model is to think, by the agent's own word; `null` for the agent's default. */
  effort: string | null
  /** Whether YOLO mode is active and permission requests should be auto-approved. */
  skipsPermissions?: boolean
  /** The first message, for the agent to begin with; `null` for none. */
  message: string | null
  words: AcpWords
}

/** The words of Hoot's the program shows, in the user's language. */
export interface AcpWords {
  starting: string
  working: string
  stopped: string
  compacted: string
  allow: string
  deny: string
  approvePlan: string
  keepPlanning: string
  model: string
  effort: string
}
