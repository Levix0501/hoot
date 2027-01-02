import type {
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewCommand,
  ChatViewSendHow,
  ChatViewSteerResult,
} from '../shared/chat-view'

/** A picture a tool gave back, in base64. */
export interface Picture {
  type: string
  data: string
}

/** A session with an agent, as its terminal and Hoot's chat view work with it. */
export interface Session {
  /** Gives the agent a message, or a command to run, with any attached picture paths; tells whether it took it. `how` omitted is `now`. */
  send(text: string, pictures?: readonly string[], how?: ChatViewSendHow): Promise<boolean>
  /** Puts a queued message into the turn that is running. */
  steer?(text: string, pictures?: readonly string[]): Promise<ChatViewSteerResult>
  /** Takes back a message the agent has yet to read, by what it says: the last of those that say the same. Tells whether it did. */
  retract(text: string): Promise<boolean>
  /** Stops the turn that runs, and gives the messages the agent had yet to read. */
  stop(): Promise<string[]>
  /** Gives the agent the user's answer to what it asks. */
  answer(ask: ChatViewAsk, answer: ChatViewAnswer): void
  /** Has the agent go on with the plan it asks about, by the user's words on it. */
  changePlan(ask: ChatViewAsk, words: string): void
  /** The commands it takes as messages that start with a slash. */
  commands(): Promise<ChatViewCommand[]>
  /** The picture at `index` of those a call of a tool gave back; `null` where it cannot be had. */
  picture(call: string, index: number): Promise<Picture | null>
  /** Has the conversation, at rest, go on from before a message of the user's; tells whether it does. */
  rewind?(before: string): Promise<boolean>
  /** Switches the session's model from the chat view. */
  setModel?(provider: string | null, model: string): Promise<boolean>
  /** Switches the session's effort level from the chat view. */
  setEffort?(effort: string): Promise<boolean>
  /** Switches the session's permission preset or plan mode from the chat view. */
  setMode?(mode: string): Promise<boolean>
  /** Starts context compaction from the chat view. */
  compact?(): Promise<boolean>
  /** Ends the agent, and the session with it. */
  quit(): void
}
