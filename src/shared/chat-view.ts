/**
 * The chat view of a session: a page Hoot lays over the session's terminal,
 * which shows the same conversation and sends what the user writes there,
 * while the agent goes on in the terminal as ever. Claude Code has one by a
 * plugin of Hoot's (see
 * resources/claude-code-chat-plugin/hooks/chat-view.ts, which keeps its own
 * copy of the types it shares with these, as Claude Code loads it alone), Pi
 * by Hoot's extension (see resources/pi-extension/chat-view.ts), Antigravity
 * CLI and DeepSeek Harness by the program Hoot runs them with (see src/acp),
 * and Codex and OpenCode by a server that their terminal and Hoot both
 * connect to (see `CodexChats` and `OpenCodeChats` in the main process).
 */

import type { ContextFill } from './info-bar'
import type { CodingToolId } from './tools'

/** The tools whose sessions can have a chat view. */
export type ChatViewTool = CodingToolId

/** How many rows of the conversation a chat view starts with, and how many more each time earlier ones are asked for. */
export const CHAT_VIEW_ROWS = 400
/** The most rows a chat view can be asked for. */
export const MAX_CHAT_VIEW_ROWS = 4_000

/** A tool call the agent made; one told again, by its id, takes the place of what was told of it. */
export interface ChatViewToolUse {
  id: string
  name: string
  input: unknown
  /** When it began, in milliseconds since the Unix epoch, where that is known. */
  began?: number
  /** When it was done, likewise, for a tool whose results are told with the calls, or a call from before the session went on with the conversation. */
  ended?: number
}

/** What came of a tool call. */
export interface ChatViewToolResult {
  id: string
  text: string
  isError: boolean
  /** What the tool recorded of the call, where it told. */
  result?: unknown
  /** How many pictures it gave back, if any (see `ToolCall`). */
  pictures?: number
  /**
   * When the call began, and when it was done (see `ChatViewToolUse`). One the
   * user was asked something in began once they had answered: how long that
   * took is not how long the call did.
   */
  began?: number
  ended?: number
  /** What the agent may do without asking from then on, by Claude Code's name for that, as only that tells. */
  mode?: string
}

/** What the agent's tool warns the user of, or says went wrong, in its own words. */
export interface ChatViewNotice {
  level: 'warning' | 'error'
  text: string
  /** What it says of it besides, such as what to do, with the space or line break before that; empty for nothing. */
  detail: string
}

/** A row of the conversation, as the agent keeps it. */
export interface ChatViewRow {
  id: string
  /**
   * Whose it is, or what. A thought is what the agent thought before it went
   * on, as far as it tells; a notice is the agent tool's own word to the user,
   * as that there is no such command, and output what a command of the user's
   * printed; the last three are where the user stopped the agent, where it
   * wrote what came before down in short, and where it was done, which the
   * window notes by itself.
   */
  role: 'user' | 'assistant' | 'thought' | 'notice' | 'output' | 'stopped' | 'compacted' | 'ended'
  text: string
  /** Of a message of the user's: when it was sent, in milliseconds since the Unix epoch, where that is known. */
  at?: number
  /** Set for such a message that the conversation can go back to before (see `SessionChats.rewind`). */
  rewinds?: boolean
  /** Of a thought: when it began, and when it was done, as for a call (see `ChatViewToolUse`). */
  began?: number
  ended?: number
  /** Of a notice that warns of something, or says what went wrong; one without it only tells something. */
  level?: ChatViewNotice['level']
  /** What such a notice says besides (see `ChatViewNotice`). */
  detail?: string
  /** Of where the agent was done: how long it had worked (see `ChatViewContent.worked`). */
  took?: number
  /** What the agent asked the user where it does not keep that itself, which the window notes too. */
  asked?: AnsweredQuestions
  uses?: ChatViewToolUse[]
  results?: ChatViewToolResult[]
}

/**
 * Something the agent asks the user in its terminal, which the chat view can
 * answer as well: to approve a tool call or a plan, or a question.
 */
export interface ChatViewAsk {
  id: number
  /** The tool the agent asks for. */
  tool: string
  input: Record<string, unknown>
  /** The subagent that asks, by its type; `null` for the session's own agent. */
  agent: string | null
  /** What the agent suggests to allow from now on, where it does. */
  suggestions: unknown[]
  /** Whether the session was started so that its agent may do anything without asking. */
  skips?: boolean
  /** The plan it asks about, as the user has it now that they edited it. */
  edited?: string
}

/**
 * What an agent may do without asking as it goes by its plan, by Claude
 * Code's names for that: read, edit files too, whatever a check of its own
 * finds safe, or anything.
 */
export const PLAN_MODES = ['default', 'acceptEdits', 'auto', 'bypassPermissions'] as const

export type PlanMode = (typeof PLAN_MODES)[number]

export function isPlanMode(name: unknown): name is PlanMode {
  return PLAN_MODES.some((mode) => mode === name)
}

/**
 * What a session's agent goes on with, by the names its tool has for that, as
 * far as the tool tells.
 */
export interface ChatViewSettings {
  /** The model, with the provider it runs at where the tool knows several; `null` before it says. */
  model: { provider: string | null; id: string } | null
  /** How hard it thinks; `null` for a model's own way, and where the tool does not say. */
  effort: string | null
  /**
   * What it may do without asking, by Claude Code's names for that, with
   * `plan` for an agent that only plans, or, in OpenCode, the agent it is;
   * `null` where the tool has nothing of that kind, or something else.
   */
  mode: string | null
  /** Those there are to pick from, in the order its terminal goes through them; empty where none can be picked. */
  modes: string[]
}

/**
 * What a session's agent is to go on with from now on, one of those: a model
 * by Hoot's names, of the provider of that id, `null` for the one that has by
 * default.
 */
export type ChatViewChange =
  | { model: string | null; providerId: string }
  | { effort: string }
  | { mode: string }

/** A part of what fills a context window. */
export interface ChatViewUsagePart {
  kind: 'messages' | 'system' | 'tools' | 'memory' | 'skills'
  tokens: number
}

/** A limit of what the account of a session's agent may use. */
export interface ChatViewLimit {
  /** How long it counts for, in minutes; `null` for one of what is spent. */
  minutes: number | null
  /** How much of it is used, in percent. */
  percent: number
  /** When it starts anew, in milliseconds since the Unix epoch; `null` where that is not told. */
  resets: number | null
}

/** What a session's agent used, as far as its tool tells. */
export interface ChatViewUsage {
  parts: ChatViewUsagePart[]
  limits: ChatViewLimit[]
  /** What the conversation cost, in US dollars; `null` where that is not told. */
  cost: number | null
}

export const NO_USAGE: ChatViewUsage = { parts: [], limits: [], cost: null }

/** What the user answers. */
export type ChatViewAnswer =
  | { allow: false }
  | {
      allow: true
      /** Whether to allow what was suggested too, so that the agent does not ask again. */
      always?: boolean
      /** The answers to its questions, by their texts. */
      answers?: Record<string, string>
      /** What it may do without asking as it goes by the plan, of what there is to pick from. */
      mode?: PlanMode
    }

/** How long an agent works at least for the conversation to say so once it is done. */
export const SHORT_TURN_MS = 1_000

/** What an agent does: it works, waits for the user, or neither. */
export type ChatViewStatus = 'busy' | 'waiting' | 'idle'

/** What a session's chat view is told, in the order it happens. */
export type ChatViewEvent =
  /**
   * The tool of the session, while it can be shown as a chat, else `null`;
   * what it was told before counts no more.
   */
  | { type: 'available'; tool: ChatViewTool | null }
  /**
   * What the agent does, since when, in milliseconds since the Unix epoch,
   * `null` where that is not known, what it waits for, by its own word for
   * it, the turn that runs, by its id, unless it is one of a subagent alone,
   * and whether it is writing what came before down in short, to go on from.
   */
  | {
      type: 'state'
      status: ChatViewStatus
      since: number | null
      waitingFor: string | null
      turn: string | null
      compacting?: boolean
    }
  /**
   * The conversation's next rows; with `reset`, all of it anew, which has
   * `earlier` ones too or not. What is being written, and what waits to be
   * read, is told anew after them.
   */
  | { type: 'rows'; rows: ChatViewRow[]; reset: boolean; earlier: boolean }
  /**
   * What the agent is thinking, from `from` on, under the id its row is to
   * have, or was, where it `ended`, with how many tokens the model wrote in
   * the turn `before`, where its tool knows that; `null` once it is among the
   * rows, or came to nothing.
   */
  | {
      type: 'thought'
      id: string | null
      from: number
      text: string
      began?: number
      ended?: number
      before?: number
    }
  /** The answer being written, from `from` on; `null` once it is among the rows. */
  | { type: 'answer'; id: number | null; from: number; text: string }
  /**
   * All the tool calls being written, each with what it was given so far,
   * unless it is among the rows.
   */
  | { type: 'calls'; uses: ChatViewToolUse[] }
  /**
   * The messages sent during the turn that the agent has not read yet, and
   * how many of them, the last ones, can still be taken back from it.
   */
  | { type: 'queued'; texts: string[]; retractable?: number }
  /** What the agent asks now, the first first. */
  | { type: 'asks'; asks: ChatViewAsk[] }
  /**
   * What the agent's tool warns of beside the conversation: as it `began`,
   * which comes before that, and what holds `now`.
   */
  | { type: 'notices'; began: ChatViewNotice[]; now: ChatViewNotice[] }
  /** What it warned of in the conversation just now, as a row that the agent does not keep. */
  | { type: 'warned'; row: ChatViewRow }
  /** How many tokens the model wrote so far in the turn, at least, where the agent's tool says that. */
  | { type: 'written'; tokens: number }
  /** The modes its terminal offers now to go by its plan in (see `ChatViewContent.offered`). */
  | { type: 'offered'; modes: PlanMode[] }
  /** What the agent goes on with; never told by a tool that takes no change of that. */
  | { type: 'settings'; settings: ChatViewSettings }
  /** How full its context window is; `null` before the conversation's first answer. */
  | { type: 'context'; context: ContextFill | null }

/** What came of taking back a message that the agent had yet to read. */
export interface ChatViewRetraction {
  /** Whether it was taken back; not one the agent has read by then. */
  isBack: boolean
  /** Those that waited with it and could not be given to the agent again, as one text; empty for none. */
  rest: string
}

/** What came of a message sent from the chat view. */
export type ChatViewSendResult =
  | 'sent'
  /** The agent takes no text now, as while it asks something in its terminal. */
  | 'refused'
  /** The text is in the agent's input box, which did not send it. */
  | 'unsent'

/** How a send from the chat view is delivered while a turn runs. Omitted is `now`. */
export type ChatViewSendHow = 'now' | 'queue' | 'steer'

/** Whether a value is a send mode the chat view takes. */
export function isChatViewSendHow(value: unknown): value is ChatViewSendHow {
  return value === 'now' || value === 'queue' || value === 'steer'
}

/** What came of putting a queued message into the turn that is running. */
export type ChatViewSteerResult =
  /** The agent has the message, or will read it in this turn. */
  | 'sent'
  /** It is still waiting: the turn refused it, or the command must wait. */
  | 'queued'
  /** The session cannot take it. */
  | 'refused'

/** A command the agent takes as a message that starts with a slash. */
export interface ChatViewCommand {
  name: string
  description: string
}

/**
 * The commands a name begun with `typed` can become, in the order they are
 * listed: the one of that name, those that start with it, then, if `anywhere`,
 * those that have it elsewhere, as a plugin's do, whose names start with the
 * plugin's.
 */
export function matchingCommands(
  commands: readonly ChatViewCommand[],
  typed: string,
  anywhere: boolean,
): ChatViewCommand[] {
  const wanted = typed.toLowerCase()
  const names = commands.map((command) => ({ command, name: command.name.toLowerCase() }))
  return [
    ...names.filter(({ name }) => name === wanted),
    ...names.filter(({ name }) => name !== wanted && name.startsWith(wanted)),
    ...names.filter(({ name }) => anywhere && !name.startsWith(wanted) && name.includes(wanted)),
  ].map(({ command }) => command)
}

/** What a chat view knows of its session. */
export interface ChatViewContent {
  /** `null` before the conversation came. */
  rows: readonly ChatViewRow[] | null
  earlier: boolean
  /** What the agent is thinking, or was just now, writing, and calling, which comes after the rows, in this order. */
  thought: { id: string; text: string; began?: number; ended?: number } | null
  answer: { id: number; text: string } | null
  calls: readonly ChatViewToolUse[]
  queued: readonly string[]
  /** How many of those, the last ones, can still be taken back from it. */
  retractable: number
  status: ChatViewStatus
  /** Since when, in milliseconds since the Unix epoch; `null` where that is not known. */
  since: number | null
  /**
   * How long it had worked by then, in milliseconds, since it was idle last:
   * not how long the user took to answer it; `null` where that is not known.
   */
  worked: number | null
  waitingFor: string | null
  /** The turn that runs, by its id; `null` for none. */
  turn: string | null
  /** Whether one ran since the agent was idle last. */
  hadTurn: boolean
  /** Whether the agent is writing what came before down in short, to go on from. */
  compacting: boolean
  asks: readonly ChatViewAsk[]
  /**
   * What the agent may do without asking as it goes by its plan, of what its
   * terminal has the user pick from now, in the order of that; empty where it
   * does not, or that cannot be read.
   */
  offered: readonly PlanMode[]
  /** What its tool warned of as it began. */
  began: readonly ChatViewNotice[]
  /** What its tool warns of now, for as long as that holds. */
  now: readonly ChatViewNotice[]
  /** How many tokens the model wrote so far in the turn, at least; 0 where its tool does not say that. */
  written: number
  /** How many of them came before its last thought in the turn, with the id of that; `null` before the first. Several in a row in one step count as one. */
  beforeThought: { id: string; written: number } | null
  /** What the agent goes on with; `null` where the user can change none of that from here. */
  settings: ChatViewSettings | null
  /** How full its context window is; `null` where its tool does not tell that here. */
  context: ContextFill | null
}

/** What a chat view knows beside the rows it is told, before it is told more. */
export const ROWS_ALONE = {
  thought: null,
  answer: null,
  calls: [],
  queued: [],
  retractable: 0,
} satisfies Partial<ChatViewContent>

export const EMPTY_CHAT_VIEW: ChatViewContent = {
  rows: null,
  earlier: false,
  ...ROWS_ALONE,
  status: 'idle',
  since: null,
  worked: 0,
  waitingFor: null,
  turn: null,
  hadTurn: false,
  compacting: false,
  asks: [],
  offered: [],
  began: [],
  now: [],
  written: 0,
  beforeThought: null,
  settings: null,
  context: null,
}

/** How long an agent has worked once it does `next` (see `ChatViewContent.worked`). */
function workedBy(
  { status, since, worked }: ChatViewContent,
  next: Pick<ChatViewContent, 'status' | 'since'>,
): number | null {
  if (status === 'idle') return 0
  if (status === 'waiting' || worked === null) return worked
  // It is only now known since when it does that.
  if (since === null && next.status === 'busy') return worked
  return since === null || next.since === null ? null : worked + next.since - since
}

/** What a chat view knows once it is told `event`. */
export function withChatViewEvent(content: ChatViewContent, event: ChatViewEvent): ChatViewContent {
  switch (event.type) {
    case 'available':
      return EMPTY_CHAT_VIEW
    case 'state':
      return {
        ...content,
        status: event.status,
        since: event.since,
        worked: workedBy(content, event),
        waitingFor: event.waitingFor,
        turn: event.turn,
        hadTurn: event.status !== 'idle' && (event.turn !== null || content.hadTurn),
        compacting: event.compacting ?? false,
        ...(event.turn !== content.turn && { written: 0, beforeThought: null }),
      }
    case 'rows':
      return event.reset
        ? { ...content, ...ROWS_ALONE, rows: event.rows, earlier: event.earlier }
        : { ...content, rows: [...(content.rows ?? []), ...event.rows] }
    case 'thought': {
      const { type: _type, id, from, text, before, ...times } = event
      if (id === null) return { ...content, thought: null }
      const told = content.thought?.id === id ? content.thought.text : ''
      const { written, beforeThought } = content
      return {
        ...content,
        thought: { id, text: told.slice(0, from) + text, ...times },
        // What its tool said last may be behind, or more than it was.
        beforeThought:
          beforeThought?.id === id ? beforeThought : { id, written: before ?? written },
      }
    }
    case 'answer': {
      if (event.id === null) return { ...content, answer: null }
      const before = content.answer?.id === event.id ? content.answer.text : ''
      return {
        ...content,
        answer: { id: event.id, text: before.slice(0, event.from) + event.text },
      }
    }
    case 'calls':
      return { ...content, calls: event.uses }
    case 'queued':
      return { ...content, queued: event.texts, retractable: event.retractable ?? 0 }
    case 'asks':
      return { ...content, asks: event.asks }
    case 'notices':
      return { ...content, began: event.began, now: event.now }
    case 'offered':
      return { ...content, offered: event.modes }
    case 'warned':
      return { ...content, rows: [...(content.rows ?? []), event.row] }
    case 'written':
      return { ...content, written: event.tokens }
    case 'settings':
      return { ...content, settings: event.settings }
    case 'context':
      return { ...content, context: event.context }
  }
}

/** The words of a text, however it is broken into lines. */
const wordsOf = (text: string) => text.replace(/\s+/g, '')

/**
 * Those of `notices` that `rows` does not say already: all of it, or, of what
 * a turn failed of, only what went wrong.
 */
export function unsaidNotices(
  notices: readonly ChatViewNotice[],
  rows: readonly ChatViewRow[],
): readonly ChatViewNotice[] {
  if (notices.length === 0) return notices
  const said = rows.map(({ role, text, detail = '' }) => ({ role, words: wordsOf(text + detail) }))
  return notices.filter(({ text, detail }) => {
    const all = wordsOf(text + detail)
    const why = wordsOf(detail) || all
    return !said.some(({ role, words }) => words.includes(role === 'notice' ? why : all))
  })
}

/** One of the things an agent means to do. */
export interface Todo {
  text: string
  /** Whether it is yet to be done, being done, done, or no longer to be. */
  status: 'open' | 'now' | 'done' | 'dropped'
}

/** A page that a search found. */
export interface FoundPage {
  title: string
  address: string
  /** Some of what it says; empty where that is not told. */
  excerpt: string
}

/** What a tool was given, or gave, as the chat view shows it once a call is opened. */
export type ToolPart =
  /** A command, for the shell of its language, and what the agent says it is for, where it says that. */
  | { kind: 'command'; text: string; language: 'sh' | 'ps1'; purpose?: string }
  /** A file's text or the like, with the name of a file that holds such code, which tells its language. */
  | { kind: 'code'; text: string; name: string }
  /** What a tool was given, by its own names for that. */
  | { kind: 'input'; input: Readonly<Record<string, unknown>> }
  /** A text of a file that takes the place of another, wherever in the file that is. */
  | { kind: 'edit'; name: string; before: string; after: string }
  /** What an edit did, as a unified patch of the file. */
  | { kind: 'patch'; patch: string }
  /**
   * What the tool printed or answered; of a command, with the sequences that
   * color it, and what it ended with, where that says it failed.
   */
  | { kind: 'output'; text: string; failed: boolean; exit?: number }
  /** Markdown, such as a plan, or what a subagent was asked and answered. */
  | { kind: 'prose'; text: string }
  /** All that the agent means to do, as it was after the call. */
  | { kind: 'todos'; todos: Todo[] }
  /** The pages that a search found. */
  | { kind: 'pages'; pages: FoundPage[] }

/** Extra details of a subagent call, where the agent's tool tells them. */
export interface SubagentInfo {
  /** The subagent's own id, used to read its conversation where the tool keeps one. */
  id?: string
  /** Its role or type, such as `Explore` or `fork`. */
  type?: string
  /** The model it ran on, as reported by the tool. */
  model?: string
  /** Whether it was launched in the background. */
  background?: boolean
  /** How many tool calls it made, where reported. */
  toolCalls?: number
  /** How many tokens it used, where reported. */
  tokens?: number
  /** Whether it was stopped before finishing. */
  stopped?: boolean
}

/** What Hoot reads of a subagent's own conversation: its rows, model, role and counts. */
export interface ChatViewSubagent {
  rows: ChatViewRow[]
  model?: string
  type?: string
  running: boolean
  toolCalls: number
  began?: number
  ended?: number
}

/** A tool call, as the chat view shows it. */
export interface ToolCall {
  id: string
  /** The tool, by the agent's name for it. */
  name: string
  /** What it was called for on one line, such as a command or a file. */
  subject: string
  /** The file it is about, by its whole path, where there is one. */
  file: string | null
  /** How many lines it added to the file and removed, once that is known. */
  lines: { added: number; removed: number } | null
  status: 'running' | 'done' | 'failed'
  /** Whether the agent is still writing what it is given, so that not all of that is known. */
  writing?: boolean
  /** What there is to see of it, given and got. */
  parts: ToolPart[]
  /**
   * What it does to each file, where it changes several at once: a call of
   * that alone, about the file, with its lines and parts (see `perFile`).
   */
  changes?: ToolCall[]
  /**
   * How many pictures it gave back, if any. The window is told no more of
   * them: it asks for each as it comes into sight (see `toolPictureUrl`).
   */
  pictures?: number
  /** Extra details of a subagent call, where known. */
  subagent?: SubagentInfo
  /** When it began, and when it was done, in milliseconds since the Unix epoch, as far as that is known. */
  began?: number
  ended?: number
}

/** What the agent thought before it went on, as the chat view shows it. */
export interface Thought {
  id: string
  /** What it tells of it, in Markdown. */
  text: string
  status: 'running' | 'done'
  /** When it began, and when it was done, as for a call. */
  began?: number
  ended?: number
}

/** What an agent thought, in the language of the interface. */
export interface ThoughtTranslation {
  text: string
  /** The model that says so; `null` for the default of its provider. */
  model: string | null
}

/** Something of the conversation, as the chat view shows it. */
export type ChatViewItem =
  /** A message of the user's, with when it was sent, and whether the conversation can go back to before it, by the id of its row. */
  | { kind: 'message'; id: string; text: string; at?: number; rewinds?: boolean }
  /** What the agent wrote, in Markdown. */
  | { kind: 'prose'; id: string; text: string }
  | ({ kind: 'thought' } & Thought)
  /** The tool calls the agent made one after the other. */
  | { kind: 'calls'; id: string; calls: ToolCall[] }
  /** What the agent means to do, in Markdown, which the user is to approve before it begins. */
  | {
      kind: 'plan'
      id: string
      text: string
      approved: boolean
      /** Whether the agent still writes it. */
      writing?: boolean
      /** What it went on to do without asking, once the user approved it, where that is known. */
      mode?: PlanMode
    }
  /** What the agent asked the user. */
  | ({ kind: 'questions'; id: string } & AnsweredQuestions)
  /** What a command of the agent's own, or of the user's, printed. */
  | { kind: 'output'; id: string; text: string }
  /** Something the agent was told, or its tool tells the user. */
  | { kind: 'note'; id: string; text: string }
  /** The agent heard of something in the background: that it is over, or what it told, which goes on. */
  | {
      kind: 'background'
      id: string
      state: 'done' | 'failed' | 'stopped' | 'running'
      /** What began it, where that is known. */
      call: ToolCall | null
      /** What it told, such as a line a command printed; empty once it is over. */
      text: string
    }
  /** Something its tool warns the user of, or says went wrong. */
  | ({ kind: 'notice'; id: string } & ChatViewNotice)
  /** The agent was done, after it had worked for so long, in milliseconds. */
  | { kind: 'ended'; id: string; took: number }
  /** The user stopped the agent, likewise, where that is known. */
  | { kind: 'stopped'; id: string; took?: number }
  /** The agent wrote what came before down in short, to go on from; the summary is empty where it does not show it. */
  | { kind: 'compacted'; id: string; summary: string }

/** A question of the agent's, with the answers it offers. */
export interface AskedQuestion {
  question: string
  /** What it is about, in a word or two. */
  header: string
  options: { label: string; description: string; preview: string | null }[]
  /** Whether it takes several of them. */
  several: boolean
  /** The one of them that holds now, for a question that is to change it. */
  current?: string
  /** Whether the user may give words of their own; where the agent does not say, they may. */
  takesWords?: boolean
}

/** Questions of the agent's, with what the user answered. */
export interface AnsweredQuestions {
  questions: readonly AskedQuestion[]
  /** The answer to each, empty where they gave none; `null` before they have. */
  answers: readonly string[] | null
}

/** Something the agent asks, as the chat view shows it. */
export type AskCard =
  | {
      kind: 'approval'
      /** What the agent is to do: a call, or one for each file it is to change at once. */
      calls: ToolCall[]
      /** What allowing it from now on takes in, where the agent suggests it. */
      always: AlwaysAllowed | null
    }
  | {
      kind: 'questions'
      questions: AskedQuestion[]
      /** Whether nothing of them is to stay in the conversation: the answers come as a message of the user's, or are of no account to it. */
      passes?: boolean
    }
  | {
      kind: 'plan'
      /** The plan the agent is to go by; `null` for one that is in the conversation already. */
      plan: string | null
      /**
       * What it may do then without asking, for the user to pick from, with
       * what is usual first; empty where there is nothing to pick.
       */
      modes: readonly PlanMode[]
      /** What the plan says since the user edited it. */
      edited?: string
      /** Whether they can. */
      edits?: boolean
      /** Whether saying no ends the turn, rather than having the agent go on planning. */
      stops?: boolean
      /** Whether the user can say something as they approve it. */
      takesWords?: boolean
    }

/** What the agent no longer asks about once the user allows it from now on. */
export type AlwaysAllowed =
  /** Every edit, in this session. */
  | { kind: 'edits' }
  /** Changes to these files, in this session. */
  | { kind: 'files'; files: string[] }
  /** Calls that fit a rule, such as `npm test:*`, or what is in a folder; only in this session, or in later ones too. */
  | { kind: 'these'; these: string[]; session: boolean }
