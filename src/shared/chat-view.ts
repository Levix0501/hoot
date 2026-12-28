/**
 * The chat view of a session: a page Hoot lays over the session's terminal,
 * which shows the same conversation and sends what the user writes there,
 * while the agent goes on in the terminal as ever. Today Claude Code has
 * one, by a plugin of Hoot's (see
 * resources/claude-code-chat-plugin/hooks/chat-view.ts, which keeps its own
 * copy of the types it shares with these, as Claude Code loads it alone).
 */

import { lt, valid } from 'semver'

/**
 * The oldest Claude Code Hoot gives the plugin of the chat view, as one that
 * lacks an event the plugin hooks says so in the session. Sessions of an
 * older one have no chat view.
 */
const CHAT_VIEW_CLAUDE_VERSION = '2.1.339'

/** Whether a Claude Code of this version has a chat view; not one whose version could not be read. */
export function claudeHasChatView(version: string | null): boolean {
  return version !== null && valid(version) !== null && !lt(version, CHAT_VIEW_CLAUDE_VERSION)
}

/** How many rows of the conversation a chat view starts with, and how many more each time earlier ones are asked for. */
export const CHAT_VIEW_ROWS = 400
/** The most rows a chat view can be asked for. */
export const MAX_CHAT_VIEW_ROWS = 4_000

/** A tool call the agent made. */
export interface ChatViewToolUse {
  id: string
  name: string
  input: unknown
}

/** What came of a tool call. */
export interface ChatViewToolResult {
  id: string
  text: string
  isError: boolean
  /** What the tool recorded of the call, where it told. */
  result?: unknown
}

/** A row of the conversation, as the agent keeps it. */
export interface ChatViewRow {
  id: string
  /** A notice is the agent tool's own word to the user, as that there is no such command. */
  role: 'user' | 'assistant' | 'notice'
  text: string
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
}

/** What the user answers. */
export type ChatViewAnswer =
  | { allow: false }
  | {
      allow: true
      /** Whether to allow what was suggested too, so that the agent does not ask again. */
      always?: boolean
      /** The answers to its questions, by their texts. */
      answers?: Record<string, string>
    }

/** What an agent does: it works, waits for the user, or neither. */
export type ChatViewStatus = 'busy' | 'waiting' | 'idle'

/** What a session's chat view is told, in the order it happens. */
export type ChatViewEvent =
  /** Whether the session can be shown as a chat now; what it was told before counts no more. */
  | { type: 'available'; available: boolean }
  /**
   * What the agent does, what it waits for, by its own word for it, and the
   * turn that runs, by its id, unless it is one of a subagent alone.
   */
  | { type: 'state'; status: ChatViewStatus; waitingFor: string | null; turn: string | null }
  /**
   * The conversation's next rows; with `reset`, all of it anew, which has
   * `earlier` ones too or not. What is being written, and what waits to be
   * read, is told anew after them.
   */
  | { type: 'rows'; rows: ChatViewRow[]; reset: boolean; earlier: boolean }
  /** The answer being written, from `from` on; `null` once it is among the rows. */
  | { type: 'answer'; id: number | null; from: number; text: string }
  /** The messages sent during the turn that the agent has not read yet. */
  | { type: 'queued'; texts: string[] }
  /** What the agent asks now, the first first. */
  | { type: 'asks'; asks: ChatViewAsk[] }

/** What came of a message sent from the chat view. */
export type ChatViewSendResult =
  | 'sent'
  /** The agent takes no text now, as while it asks something in its terminal. */
  | 'refused'
  /** The text is in the agent's input box, which did not send it. */
  | 'unsent'

/** A command the agent takes as a message that starts with a slash. */
export interface ChatViewCommand {
  name: string
  description: string
}

/**
 * The commands a name begun with `typed` can become, in the order they are
 * listed: the one of that name, those that start with it, then those that
 * have it elsewhere, as a plugin's do, whose names start with the plugin's.
 */
export function matchingCommands(
  commands: readonly ChatViewCommand[],
  typed: string,
): ChatViewCommand[] {
  const wanted = typed.toLowerCase()
  const names = commands.map((command) => ({ command, name: command.name.toLowerCase() }))
  return [
    ...names.filter(({ name }) => name === wanted),
    ...names.filter(({ name }) => name !== wanted && name.startsWith(wanted)),
    ...names.filter(({ name }) => !name.startsWith(wanted) && name.includes(wanted)),
  ].map(({ command }) => command)
}

/** What a chat view knows of its session. */
export interface ChatViewContent {
  /** `null` before the conversation came. */
  rows: readonly ChatViewRow[] | null
  earlier: boolean
  answer: { id: number; text: string } | null
  queued: readonly string[]
  status: ChatViewStatus
  waitingFor: string | null
  /** The turn that runs, by its id; `null` for none. */
  turn: string | null
  asks: readonly ChatViewAsk[]
}

export const EMPTY_CHAT_VIEW: ChatViewContent = {
  rows: null,
  earlier: false,
  answer: null,
  queued: [],
  status: 'idle',
  waitingFor: null,
  turn: null,
  asks: [],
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
        waitingFor: event.waitingFor,
        turn: event.turn,
      }
    case 'rows':
      return event.reset
        ? { ...content, rows: event.rows, earlier: event.earlier, answer: null, queued: [] }
        : { ...content, rows: [...(content.rows ?? []), ...event.rows] }
    case 'answer': {
      if (event.id === null) return { ...content, answer: null }
      const before = content.answer?.id === event.id ? content.answer.text : ''
      return {
        ...content,
        answer: { id: event.id, text: before.slice(0, event.from) + event.text },
      }
    }
    case 'queued':
      return { ...content, queued: event.texts }
    case 'asks':
      return { ...content, asks: event.asks }
  }
}

/** What a tool was given, or gave, as the chat view shows it once a call is opened. */
export type ToolPart =
  /** A command, a file's text or the like, with the name of a file that holds such code, which tells its language. */
  | { kind: 'code'; text: string; name: string }
  /** A text of a file that takes the place of another, wherever in the file that is. */
  | { kind: 'edit'; name: string; before: string; after: string }
  /** What an edit did, as a unified patch of the file. */
  | { kind: 'patch'; patch: string }
  /** What the tool printed or answered. */
  | { kind: 'output'; text: string; failed: boolean }
  /** Markdown, such as a plan, or what a subagent was asked and answered. */
  | { kind: 'prose'; text: string }
  /** Questions, each with its answer. */
  | { kind: 'answers'; answers: { question: string; answer: string }[] }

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
  /** What there is to see of it, given and got. */
  parts: ToolPart[]
}

/** Something of the conversation, as the chat view shows it. */
export type ChatViewItem =
  /** A message of the user's. */
  | { kind: 'message'; id: string; text: string }
  /** What the agent wrote, in Markdown. */
  | { kind: 'prose'; id: string; text: string }
  /** The tool calls the agent made one after the other. */
  | { kind: 'calls'; id: string; calls: ToolCall[] }
  /** What a command of the agent's own, or of the user's, printed. */
  | { kind: 'output'; id: string; text: string }
  /** Something the agent was told, such as that a background task ended, or its tool tells the user. */
  | { kind: 'note'; id: string; text: string }
  /** The user stopped the agent. */
  | { kind: 'stopped'; id: string }
  /** The agent wrote what came before down in short, to go on from. */
  | { kind: 'compacted'; id: string; summary: string }

/** A question of the agent's, with the answers it offers. */
export interface AskedQuestion {
  question: string
  /** What it is about, in a word or two. */
  header: string
  options: { label: string; description: string; preview: string | null }[]
  /** Whether it takes several of them. */
  several: boolean
}

/** Something the agent asks, as the chat view shows it. */
export type AskCard =
  | {
      kind: 'approval'
      call: ToolCall
      /** What allowing it from now on takes in, where the agent suggests it. */
      always: AlwaysAllowed | null
    }
  | { kind: 'questions'; questions: AskedQuestion[] }
  | { kind: 'plan'; plan: string }

/** What the agent no longer asks about once the user allows it from now on. */
export type AlwaysAllowed =
  /** Every edit, in this session. */
  | { kind: 'edits' }
  /** Calls that fit a rule, such as `npm test:*`, or what is in a folder; only in this session, or in later ones too. */
  | { kind: 'these'; these: string[]; session: boolean }
