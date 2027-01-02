// What Hoot's extension for Pi (see hoot.ts) does for the chat view of a
// session: the page Hoot can lay over the session's terminal, which shows the
// same conversation and sends what the user writes there. It asks Hoot over
// and over what to do, through the socket HOOT_SOCKET names, and Hoot answers
// once there is something: which view to feed, or something to do in Pi. While
// the view is open it tells Hoot of the conversation as it goes on, as Pi
// keeps it; while it is not, only of what Pi does. By itself it shows nothing
// and changes nothing in Pi. Pi waits for each handler of an event, and shows
// what one throws, so that all of these only take in what happened.
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { resolve as resolvePath } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
// Types alone, which are gone once Pi has compiled the extension.
import type {
  ChatViewNextAnswer,
  ChatViewNextRequest,
  ChatViewReport,
} from '../../src/main/session/chat-views'
import type {
  ChatViewRow,
  ChatViewStatus,
  ChatViewToolResult,
  ChatViewToolUse,
} from '../../src/shared/chat-view'

type ViewEvent = ChatViewReport['events'][number]
type Command = NonNullable<ChatViewNextAnswer['command']>

/** A piece of a message of Pi's: a text, what the model thought, a picture, or a call of a tool. */
interface PiPiece {
  readonly type: string
  readonly text?: string
  /** What the model thought, or, where that is `redacted`, that its provider does not tell it. */
  readonly thinking?: string
  readonly redacted?: boolean
  /** A picture's, in base64. */
  readonly data?: string
  readonly mimeType?: string
  readonly id?: string
  readonly name?: string
  readonly arguments?: unknown
}

/** What a tool gave back. */
interface PiToolResult {
  readonly content?: string | readonly PiPiece[]
  /** What the tool recorded of the call. */
  readonly details?: unknown
  /** The calls of other tools it made itself, as a script does. */
  readonly nestedCalls?: { readonly calls?: unknown }
}

/** What the extension reads of a message, as Pi keeps it. */
export interface PiMessage extends PiToolResult {
  readonly role: string
  /** When it was made, in milliseconds since the Unix epoch. */
  readonly timestamp?: number
  /** How the model ended a message of its own, and what went wrong. */
  readonly stopReason?: string
  readonly errorMessage?: string
  /** The call a tool's result is of. */
  readonly toolCallId?: string
  readonly isError?: boolean
  /** A command the user ran themselves, and what came of it. */
  readonly command?: string
  readonly output?: string
  readonly exitCode?: number
  readonly cancelled?: boolean
  readonly excludeFromContext?: boolean
}

/**
 * An entry of a conversation of Pi's, which goes on from the one `parentId`
 * names: it can go on from any of them again, and then has branches.
 */
export interface PiEntry {
  readonly type: string
  readonly id: string
  readonly parentId: string | null
  readonly message?: PiMessage
  /** What an extension put in the conversation, and whether it is to be seen. */
  readonly content?: PiMessage['content']
  readonly display?: boolean
  /** What came before in short, or on the branch it comes back from. */
  readonly summary?: string
}

/** What the extension uses of the context Pi gives its events. */
export interface PiChatContext {
  /** How Pi runs: `tui` in a terminal. */
  readonly mode: string
  readonly cwd: string
  readonly model: { readonly provider?: string; readonly id?: string } | undefined
  readonly modelRegistry: {
    hasConfiguredAuth(model: object): boolean
    find?(provider: string, id: string): object | undefined
  }
  readonly sessionManager: {
    /** The last entry of the branch the conversation is on; `null` before the first. */
    getLeafId(): string | null
    getEntry(id: string): PiEntry | undefined
  }
  readonly ui: {
    getEditorText(): string
    setEditorText(text: string): void
    /** Shows a text in the footer, by a key; none for `undefined`. */
    setStatus(key: string, text: string | undefined): void
  }
  /** Whether Pi does nothing: neither its agent runs, nor does it sum a conversation up. */
  isIdle(): boolean
  /** Whether messages wait to be read. */
  hasPendingMessages(): boolean
  abort(): void
  compact(options: { customInstructions?: string }): void
  getContextUsage?():
    | { tokens: number | null; contextWindow: number; percent: number | null }
    | undefined
}

/** What the extension uses of the context Pi gives commands alone. */
interface PiCommandContext {
  /** Has the conversation go on from an entry, or from before it, where that is a message of the user's. */
  navigateTree(entry: string): Promise<unknown>
}

/** What the extension reads of Pi's events, by their names. */
interface PiChatEvents {
  session_start: unknown
  session_shutdown: unknown
  agent_start: unknown
  agent_settled: unknown
  message_start: { readonly message: PiMessage }
  message_update: { readonly message: PiMessage }
  message_end: { readonly message: PiMessage }
  /** Before the call does anything: Pi waits for it to be told. */
  tool_execution_start: {
    readonly toolCallId: string
    readonly toolName: string
    readonly args: unknown
  }
  tool_execution_end: {
    readonly toolCallId: string
    readonly result: PiToolResult
    readonly isError: boolean
    /** Set for a call another tool made, as a script does. */
    readonly parentToolCallId?: string
  }
  input: { readonly text: string; readonly streamingBehavior?: string }
  ui_prompt_start: { readonly kind: string; readonly title?: string }
  ui_prompt_end: unknown
  session_before_compact: unknown
  session_compact: unknown
  session_compact_failed: { readonly errorMessage?: string }
  session_tree: unknown
  model_select: unknown
  thinking_level_select: unknown
}

/** A picture as Pi takes it. */
interface PiPicture {
  type: 'image'
  data: string
  mimeType: string
}

/** What the extension uses of what Pi gives it. */
export interface PiChatApi {
  on<Name extends keyof PiChatEvents>(
    event: Name,
    handler: (event: PiChatEvents[Name], context: PiChatContext) => void,
  ): void
  /** The commands of extensions, the user's prompt templates and their skills, by the names they are called by. */
  getCommands(): readonly {
    readonly name: string
    readonly description?: string
    readonly source: string
  }[]
  registerCommand(
    name: string,
    options: { handler(args: string, context: PiCommandContext): Promise<void> },
  ): void
  sendUserMessage(
    content: string | ({ type: 'text'; text: string } | PiPicture)[],
    options: { deliverAs: 'steer'; expandPromptTemplates: true },
  ): void
  setModel?(model: object): Promise<boolean>
  getThinkingLevel?(): string
  setThinkingLevel?(level: string): void
  registerProvider?(name: string, config: Record<string, unknown>): void
}

/** The longest message told, in UTF-16 code units; a longer one is cut. */
const MAX_MESSAGE = 200_000
/** The longest text told of a tool's input or output. */
const MAX_TEXT = 20_000
/** The most entries told of a list in a tool's input. */
const MAX_ITEMS = 1_000
/** The longest input or record of a tool call told, as JSON. */
const MAX_VALUE = 200_000
/** About how much JSON one request holds. */
const MAX_BATCH = 1_000_000
/** The longest picture given to Hoot, in base64: its server takes no more than 8 MB at once. */
const MAX_PICTURE = 7_000_000
/** How long to wait between two pieces of what is being written. */
const WRITTEN_PAUSE_MS = 40
/** What tells of that alone. */
const WRITTEN = new Set(['thought', 'answer', 'calls'])
/** How often to look at what Pi tells its extensions nothing of, such as the end of a compaction. */
const LOOK_MS = 250
/** How long the result of a call may take into the conversation, where it comes once all the calls made with it are done. */
const RESULT_MS = 150
/** How long a message may take from one place of Pi's to the next: to those that wait to be read, and from there into the conversation. */
const PASSING_MS = 300
/** How long Pi may take to begin with a message. */
const BEGIN_MS = 3_000
/**
 * A command that does nothing, but is given what takes a conversation back
 * (see `goBack`). It is only there from the first time on, after Pi listed
 * the commands its input box offers.
 */
const GO_BACK = 'hoot-go-back'
/** What Pi before 1.5.1 says went wrong where the user stopped it between a call and what the model writes next. */
const STOPPED = /^Th(?:is|e) operation was aborted\.?$/

function fieldsOf(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

/** A text cut to `most`. */
function cut(text: string, most: number): string {
  return text.length <= most ? text : `${text.slice(0, most)}\n…`
}

/** What a tool printed: its start and its end, where it is long. */
function shortened(text: string): string {
  const half = MAX_TEXT / 2
  return text.length <= MAX_TEXT ? text : `${text.slice(0, half)}\n…\n${text.slice(-half)}`
}

/** A tool's input, with its long texts and lists cut. */
function cutValue(value: unknown): unknown {
  if (typeof value === 'string') return cut(value, MAX_TEXT)
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map(cutValue)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, cutValue(entry)]))
}

/** `value` cut, or `undefined` where even so it is too long. */
function shortValue(value: unknown): unknown {
  const short = cutValue(value)
  return (JSON.stringify(short) ?? '').length <= MAX_VALUE ? short : undefined
}

/** The pieces of a message, or of what a tool gave back. */
function piecesOf({ content }: Pick<PiMessage, 'content'>): readonly PiPiece[] {
  return typeof content === 'string' ? [{ type: 'text', text: content }] : (content ?? [])
}

/** The texts of a message, or of what a tool gave back. */
function textsOf(message: Pick<PiMessage, 'content'>): string[] {
  return piecesOf(message).flatMap(({ type, text }) => (type === 'text' ? [text ?? ''] : []))
}

/** Texts one under the other, as Pi's terminal shows them. */
function joined(texts: readonly string[]): string {
  const all = texts.map((text) => text.trim()).filter(Boolean)
  return cut(all.join('\n\n'), MAX_MESSAGE)
}

/** What the model wrote in a message, or an extension. */
function writtenIn(message: Pick<PiMessage, 'content'>): string {
  return joined(textsOf(message))
}

/** What the model thought in a message, as far as it tells that. */
function thoughtIn(message: PiMessage): string {
  const thoughts = piecesOf(message).filter(({ redacted }) => redacted !== true)
  return joined(thoughts.map(({ thinking = '' }) => thinking))
}

/**
 * The calls the model writes in a message, each with what of it is written:
 * Pi has what the model writes just now as far as it is.
 */
function usesWrittenIn(message: PiMessage): ChatViewToolUse[] {
  const pieces = piecesOf(message)
  return pieces.flatMap(({ type, id = '', name = '', arguments: given }, index) => {
    if (type !== 'toolCall' || id === '') return []
    const fields = Object.entries(fieldsOf(given))
    if (index === pieces.length - 1) fields.pop()
    return [{ id, name, input: shortValue(Object.fromEntries(fields)) ?? {} }]
  })
}

/** The pictures of a message, or among what a tool gave back. */
function picturesOf(message: Pick<PiMessage, 'content'>): PiPiece[] {
  return piecesOf(message).filter(({ type }) => type === 'image')
}

/** What came of a tool call, with what the chat shows of what the tool recorded: how a file changed, and the calls it made itself. */
function resultOf(
  id: string,
  { content, details, nestedCalls }: PiToolResult,
  isError: boolean,
): ChatViewToolResult {
  const { patch } = fieldsOf(details)
  const calls = nestedCalls === undefined ? undefined : shortValue(nestedCalls.calls)
  const pictures = picturesOf({ content }).length
  return {
    id,
    text: shortened(textsOf({ content }).join('\n')),
    isError,
    ...(pictures > 0 && { pictures }),
    result: {
      ...(typeof patch === 'string' && patch.length <= MAX_VALUE && { patch }),
      ...(calls !== undefined && { calls }),
    },
  }
}

/** The rows of a message the model wrote: what it thought, its text, the tools it called, and how it ended, if not well. */
function answerRows(id: string, message: PiMessage): ChatViewRow[] {
  const { errorMessage = '' } = message
  const stopReason = STOPPED.test(errorMessage) ? 'aborted' : message.stopReason
  const thought = thoughtIn(message)
  const text = writtenIn(message)
  // Pi runs none of the calls of a message that did not end well.
  const runs = stopReason !== 'aborted' && stopReason !== 'error'
  const uses = piecesOf(message)
    .filter(({ type }) => runs && type === 'toolCall')
    .map((call) => ({
      id: call.id ?? '',
      name: call.name ?? '',
      input: shortValue(call.arguments) ?? {},
    }))
  const rows: ChatViewRow[] = []
  if (thought !== '') rows.push({ id: `${id}/thought`, role: 'thought', text: thought })
  if (text !== '' || uses.length > 0) {
    rows.push({ id, role: 'assistant', text, ...(uses.length > 0 && { uses }) })
  }
  if (stopReason === 'aborted') rows.push({ id: `${id}/end`, role: 'stopped', text: '' })
  const wrong = {
    error: cut(errorMessage || 'Error', MAX_TEXT),
    length: 'Response was truncated before completion.',
  }
  if (stopReason === 'error' || stopReason === 'length') {
    rows.push({ id: `${id}/end`, role: 'notice', level: 'error', text: wrong[stopReason] })
  }
  return rows
}

/** The rows of a command the user ran themselves, with `!` or, for the model not to know of it, `!!`. */
function commandRows(id: string, message: PiMessage): ChatViewRow[] {
  const { command = '', output = '', exitCode, cancelled, excludeFromContext } = message
  const { timestamp: at } = message
  const end = cancelled ? '(cancelled)' : exitCode ? `(exit ${exitCode})` : ''
  const text = [shortened(output.trimEnd()), end].filter(Boolean).join('\n')
  return [
    { id, role: 'user', text: `${excludeFromContext ? '!!' : '!'} ${command}`, at },
    ...(text === '' ? [] : [{ id: `${id}/output`, role: 'output' as const, text }]),
  ]
}

function messageRows(id: string, message: PiMessage): ChatViewRow[] {
  switch (message.role) {
    case 'user': {
      const text = cut(textsOf(message).join(''), MAX_MESSAGE)
      return [{ id, role: 'user', text, at: message.timestamp, rewinds: true }]
    }
    case 'assistant':
      return answerRows(id, message)
    case 'toolResult': {
      const { toolCallId = '', isError = false } = message
      return [{ id, role: 'user', text: '', results: [resultOf(toolCallId, message, isError)] }]
    }
    case 'bashExecution':
      return commandRows(id, message)
    default:
      return []
  }
}

/** What an entry of the conversation shows as, if anything: many are Pi's own notes, as of the model picked. */
export function rowsOf(entry: PiEntry): ChatViewRow[] {
  const { id, type, message, content, display, summary = '' } = entry
  switch (type) {
    case 'message':
      return message === undefined ? [] : messageRows(id, message)
    case 'custom_message':
      return display ? [{ id, role: 'assistant', text: writtenIn({ content }) }] : []
    case 'compaction':
      return [{ id, role: 'compacted', text: cut(summary, MAX_MESSAGE) }]
    case 'branch_summary':
      return [
        { id, role: 'notice', text: 'Branch summary' },
        { id: `${id}/summary`, role: 'assistant', text: cut(summary, MAX_MESSAGE) },
      ]
    default:
      return []
  }
}

/** `rows` in parts of about `MAX_BATCH` of JSON each; one part, without rows, for none. */
export function inBatches(rows: readonly ChatViewRow[]): ChatViewRow[][] {
  const batches: ChatViewRow[][] = [[]]
  let size = 0
  for (const row of rows) {
    const length = JSON.stringify(row).length
    if (size > 0 && size + length > MAX_BATCH) {
      batches.push([])
      size = 0
    }
    batches.at(-1)!.push(row)
    size += length
  }
  return batches
}

/** How many of its first characters two texts have in common. */
function commonStart(one: string, other: string): number {
  if (other.startsWith(one)) return one.length
  let at = 0
  while (at < one.length && one[at] === other[at]) at += 1
  return at
}

/** What a view was told of the conversation. */
interface Feed {
  view: number
  /** How many rows it starts with. */
  rows: number
  /** The last entry of the conversation told; `null` for one without any, and `undefined` before it was told. */
  last: string | null | undefined
  /** The calls whose results it was told before they were in the conversation. */
  results: Set<string>
  thought: (Thought & { text: string }) | null
  answer: { id: number; text: string } | null
  calls: string
  queued: string
}

/** What is known of what the model thought in a message, from when it was seen to do that. */
interface Thought {
  /** The id its row has. */
  id: string
  /** When the model began to think, and when it was done; both in milliseconds since the Unix epoch. */
  began: number
  ended?: number
}

/** What a view was told of what comes after the rows of a conversation, before it was told anything of that. */
const NOTHING_WRITTEN = { thought: null, answer: null, calls: '[]', queued: '[[],0]' }

/** What a connection to Hoot was told of the session itself. */
interface Connection {
  id: number
  state: string
  settings: string
  context: string
}

/** A message as Pi is given it. */
interface Message {
  readonly text: string
  readonly pictures: PiPicture[]
}

/** A message that is not in the conversation yet. */
interface Unread extends Message {
  /**
   * How far it is: one of the chat's that Pi is yet to be given, one the
   * agent begins with, one of those that wait for the agent, or one it has
   * read, which is about to be in the conversation.
   */
  stage: 'held' | 'begins' | 'waits' | 'read'
  /** When it got there. */
  at: number
  /** Whether the chat shows it as one that waits, as it does from then on until it is in the conversation. */
  shows: boolean
  /** Whether it is one of the chat's that Pi has yet to tell of. */
  untold: boolean
  /** What the agent read of it. */
  message: PiMessage | null
  /** Whether a queue send holds it until the turn ends. */
  waitsForTurn?: boolean
}

/** The type of a picture, by how its file starts; `null` for one Pi does not take as it is, or no picture. */
function pictureType(file: Buffer): string | null {
  const start = file.toString('latin1', 0, 12)
  if (start.startsWith('\x89PNG')) return 'image/png'
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (start.startsWith('GIF8')) return 'image/gif'
  return /^RIFF[^]{4}WEBP$/.test(start) ? 'image/webp' : null
}

/**
 * A message with the pictures at `paths`, each named before its text, as Pi
 * names those its command line is given; `null` where one is no picture.
 */
async function messageOf(text: string, paths: readonly string[]): Promise<Message | null> {
  const names = paths.map((path) => `<file name="${path}"></file>\n`)
  const pictures: PiPicture[] = []
  for (const path of paths) {
    const file = await readFile(path)
    const mimeType = pictureType(file)
    if (mimeType === null) return null
    pictures.push({ type: 'image', data: file.toString('base64'), mimeType })
  }
  return { text: names.join('') + text, pictures }
}

/** Puts a text in Pi's input box in place of what it has. */
function setEditorText({ ui }: PiChatContext, text: string): void {
  ui.setEditorText(text)
  // Before 1.6.1 Pi does not draw it until something else changes.
  ui.setStatus('hoot', undefined)
}

/** Whether a message has had the time to get from one place of Pi's to the next. */
function hasPassed({ at }: Unread): boolean {
  return Date.now() - at >= PASSING_MS
}

/** How long to wait before Hoot is asked or told again, once it did not answer so many times. */
function pauseAfter(failures: number): number {
  return failures < 10 ? 500 : 5_000
}

/** The chat view's part in a conversation of Pi's, for as long as the session is in it. */
class PiChat {
  private readonly pi: PiChatApi
  private readonly context: PiChatContext
  private readonly socket: string
  private readonly session: string
  private readonly providers: Map<string, string>
  private readonly closed = new AbortController()
  private connection: Connection | null = null
  private feed: Feed | null = null
  /** Whether there may be something Hoot was not told of since `tell` looked. */
  private untold = false
  /** Has `tell` look, where it waits. */
  private wake = () => {}
  /** Whether Pi's agent runs. */
  private running = false
  /** Goes on with what waits for Pi to begin with a message. */
  private begun = () => {}
  /** What Pi does until it is idle again, by a number of its own. */
  private turn: string | null = null
  private turns = 0
  /** What an extension asks the user in the terminal. */
  private asking: string | null = null
  /** Whether Pi began to sum the conversation up, and has not gone on since. */
  private compacting = false
  /** What Pi was found to do last, in which turn, and since when, in milliseconds since the Unix epoch. */
  private does: { status: ChatViewStatus; turn: string | null; since: number } = {
    status: 'idle',
    turn: null,
    since: Date.now(),
  }
  /** The message the model writes, or wrote last, until it is in the conversation. */
  private writing: { id: number; message: PiMessage; thought: Thought | null } | null = null
  private answers = 0
  /** What the model was seen to think, by the messages that have it. */
  private readonly thoughts = new WeakMap<PiMessage, Thought>()
  /** The calls that are done, whose results are not in the conversation yet. */
  private readonly done = new Map<string, { result: PiToolResult; isError: boolean; at: number }>()
  /** When the model began to write the calls, and when they were done; those that ran while the user was asked something began once they had answered. */
  private readonly calls = new Map<string, { began: number; ended?: number }>()
  /** The calls that wrote a file which was not there before. */
  private readonly newFiles = new Set<string>()
  /** The message that ended last, which the conversation may not have yet. */
  private ended: PiMessage | null = null
  /** What Pi's terminal said that no conversation has. */
  private notices: ChatViewRow[] = []
  private noticed = 0
  /** The messages that are not in the conversation yet, the first first. */
  private unread: Unread[] = []
  private releasing = false

  constructor(
    pi: PiChatApi,
    context: PiChatContext,
    socket: string,
    session: string,
    providers: Map<string, string>,
  ) {
    this.pi = pi
    this.context = context
    this.socket = socket
    this.session = session
    this.providers = providers
    // Pi takes back what it gave as it leaves the conversation, which ends them too.
    this.run().catch(() => {})
    this.tell().catch(() => {})
  }

  close(): void {
    this.closed.abort()
    this.wake()
  }

  /** Hoot may not have been told of something. */
  look(): void {
    this.untold = true
    this.wake()
  }

  runBegan(): void {
    this.running = true
    this.compacting = false
    this.begun()
  }

  /** Pi sums the conversation up; with a message it was given it goes on after that. */
  summingUp(): void {
    this.compacting = true
    this.begun()
  }

  summedUp(): void {
    this.compacting = false
  }

  runEnded(): void {
    this.running = false
    this.turn = null
    this.writing = null
    this.done.clear()
  }

  asked(what: string | null): void {
    this.asking = what
    if (what !== null) return
    // How long the user took to answer is not how long a call does.
    for (const times of this.calls.values()) {
      if (times.ended === undefined) times.began = Date.now()
    }
  }

  /** The model begins to write, or a message of the user's is read, or what came of a call. */
  messageBegan(message: PiMessage): void {
    const isAnswer = message.role === 'assistant'
    this.writing = isAnswer ? { id: (this.answers += 1), message, thought: null } : null
    if (message.role !== 'user') return
    const given = this.unread.filter(({ stage }) => stage === 'begins' || stage === 'waits')
    // Pi adds to it how a picture was made smaller, and has the text of a template or a skill in place of its name.
    const text = textsOf(message).join('')
    const read = given.find((sent) => text.startsWith(sent.text)) ?? given[0]
    if (read !== undefined) Object.assign(read, { stage: 'read', at: Date.now(), message })
  }

  messageWritten(message: PiMessage): void {
    if (message.role !== 'assistant') return
    const now = Date.now()
    const pieces = piecesOf(message)
    for (const { type, id = '' } of pieces) {
      if (type === 'toolCall' && !this.calls.has(id)) this.calls.set(id, { began: now })
    }
    const { writing } = this
    if (writing === null) return
    writing.message = message
    if (!pieces.some(({ type }) => type === 'thinking')) return
    const { began = now, ended = now } = writing.thought ?? {}
    const goesOn = pieces.at(-1)?.type === 'thinking'
    writing.thought = { id: `thought:${writing.id}`, began, ...(!goesOn && { ended }) }
  }

  /** A message is about to be in the conversation. */
  messageEnded(message: PiMessage): void {
    this.messageWritten(message)
    this.ended = message
    if (message.toolCallId !== undefined) this.done.delete(message.toolCallId)
    const thought = message.role === 'assistant' ? this.writing?.thought : null
    if (thought != null) this.thoughts.set(message, { ended: Date.now(), ...thought })
  }

  /** A call is about to do what it is for: one that writes a file makes that anew where there is none. */
  callBegan(call: string, tool: string, args: unknown): void {
    const { path: file } = fieldsOf(args)
    // Pi has names of its own for places, as of the user's home.
    if (tool !== 'write' || typeof file !== 'string' || /^(?:[~@]|file:)/.test(file)) return
    if (!existsSync(resolvePath(this.context.cwd, file))) this.newFiles.add(call)
  }

  /** A call is done, which the conversation has only once all that the model made with it are. */
  callEnded(call: string, result: PiToolResult, isError: boolean): void {
    this.done.set(call, { result, isError, at: Date.now() })
    const times = this.calls.get(call)
    if (times !== undefined) times.ended = Date.now()
  }

  /** Calls with when each began, where that is known. */
  private timedUses(uses: readonly ChatViewToolUse[]): ChatViewToolUse[] {
    return uses.map((use) => ({ ...use, began: this.calls.get(use.id)?.began }))
  }

  /** A row with when the calls it tells of began, or were done, and which of them wrote a new file, where that is known. */
  private timed(row: ChatViewRow): ChatViewRow {
    const { uses, results } = row
    const { calls, newFiles } = this
    return {
      ...row,
      ...(uses && { uses: this.timedUses(uses) }),
      ...(results && {
        results: results.map((result) => {
          const { id } = result
          // The calls a script made have its id before their own.
          const made = [...newFiles].filter((call) => call === id || call.startsWith(`${id}/`))
          return {
            ...result,
            ...calls.get(id),
            ...(made.length > 0 && { result: { ...fieldsOf(result.result), newFiles: made } }),
          }
        }),
      }),
    }
  }

  /** Pi takes a message in, for the agent to begin with, or to read as it runs: one of the chat's, or from elsewhere. */
  messageTaken(text: string, waits: boolean): void {
    const isOwn = (sent: Unread) => sent.untold && sent.stage !== 'held' && sent.text === text
    let taken = this.unread.find(isOwn)
    if (taken === undefined) {
      taken = {
        text,
        pictures: [],
        stage: 'held',
        at: 0,
        shows: false,
        untold: true,
        message: null,
      }
      this.unread.push(taken)
    }
    taken.untold = false
    this.passOn(taken, waits)
  }

  /** A message is given to Pi, whose agent begins with it, or has it wait. */
  private passOn(sent: Unread, waits: boolean): void {
    sent.stage = waits ? 'waits' : 'begins'
    sent.at = Date.now()
    sent.shows ||= waits
  }

  noticeGiven(text: string): void {
    if (this.feed === null) return
    this.notices.push({ id: `notice:${(this.noticed += 1)}`, role: 'notice', text })
  }

  private async pause(ms: number): Promise<void> {
    await sleep(ms, undefined, { signal: this.closed.signal }).catch(() => {})
  }

  /** Asks Hoot, and gives what it answers; rejects where it does not. */
  private ask(path: string, body: unknown, timeout: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const request = http.request(
        {
          socketPath: this.socket,
          path: `/chat-view/${path}`,
          method: 'POST',
          headers: { 'content-type': 'application/json', 'hoot-session-id': this.session },
          agent: false,
          signal: this.closed.signal,
        },
        (response) => {
          const chunks: Buffer[] = []
          response.on('data', (chunk: Buffer) => chunks.push(chunk))
          response.on('error', reject)
          response.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8')
            if (response.statusCode === 200) resolve(JSON.parse(text))
            else reject(new Error(text))
          })
        },
      )
      request.setTimeout(timeout, () => request.destroy(new Error('Hoot does not answer.')))
      request.on('error', reject)
      request.end(JSON.stringify(body))
    })
  }

  /** The rows `to` was not told of yet, and whether they take the place of those it was. */
  private newRows(to: Feed): { rows: ChatViewRow[]; reset: boolean; earlier: boolean } {
    const { sessionManager } = this.context
    const last = sessionManager.getLeafId()
    /** The entries it was not told of, the last first. */
    const entries: PiEntry[] = []
    let id = last
    while (id !== null && id !== to.last) {
      const entry = sessionManager.getEntry(id)
      if (entry === undefined) break
      entries.push(entry)
      id = entry.parentId
    }
    // The last it was told of is on another branch, as after `/tree`.
    const reset = id !== to.last
    to.last = last
    const messages = new Set(entries.map(({ message }) => message))
    if (messages.has(this.writing?.message)) this.writing = null
    this.unread = this.unread.filter(({ message }) => message === null || !messages.has(message))
    const made: ChatViewRow[][] = []
    let count = 0
    for (const entry of entries) {
      const thought = entry.message && this.thoughts.get(entry.message)
      const rows = rowsOf(entry).map((row) =>
        row.role === 'thought' ? { ...row, ...thought } : row,
      )
      made.push(rows)
      count += rows.length
      if (reset && count > to.rows) break
    }
    const earlier = reset && count > to.rows
    const rows = made.toReversed().flat()
    if (earlier) rows.splice(0, count - to.rows)
    if (reset) to.results = new Set()
    for (const [call, { result, isError, at }] of this.done) {
      if (to.results.has(call) || Date.now() - at < RESULT_MS) continue
      to.results.add(call)
      const results = [resultOf(call, result, isError)]
      rows.push({ id: `${call}/result`, role: 'user', text: '', results })
    }
    rows.push(...this.notices.splice(0))
    return { rows: rows.map((row) => this.timed(row)), reset, earlier }
  }

  /** What `view` was not told of the conversation yet, in requests to send one after the other. */
  private newsOf(view: Feed): ViewEvent[][] {
    const { rows, reset, earlier } = this.newRows(view)
    if (reset) Object.assign(view, NOTHING_WRITTEN)
    const requests: ViewEvent[][] =
      reset || rows.length > 0
        ? inBatches(rows).map((batch, index) => {
            const first = index === 0
            return [{ type: 'rows', rows: batch, reset: reset && first, earlier: earlier && first }]
          })
        : [[]]
    // What is not a long run of rows goes with the last of them.
    const events = requests.at(-1)!
    const { id, message, thought } = this.writing ?? { id: 0, message: null, thought: null }
    if (message === null || thought === null) {
      if (view.thought !== null) events.push({ type: 'thought', id: null, from: 0, text: '' })
      view.thought = null
    } else {
      const text = thoughtIn(message)
      const told = view.thought?.id === thought.id ? view.thought : null
      if (told?.text !== text || told.ended !== thought.ended) {
        const from = commonStart(told?.text ?? '', text)
        events.push({ type: 'thought', ...thought, from, text: text.slice(from) })
      }
      view.thought = { ...thought, text }
    }
    const written = message === null ? '' : writtenIn(message)
    if (written === '') {
      if (view.answer !== null) events.push({ type: 'answer', id: null, from: 0, text: '' })
      view.answer = null
    } else if (view.answer?.id !== id || view.answer.text !== written) {
      const from = view.answer?.id === id ? commonStart(view.answer.text, written) : 0
      events.push({ type: 'answer', id, from, text: written.slice(from) })
      view.answer = { id, text: written }
    }
    const uses = message === null ? [] : this.timedUses(usesWrittenIn(message))
    const calls = JSON.stringify(uses)
    if (view.calls !== calls) events.push({ type: 'calls', uses })
    view.calls = calls
    const waiting = this.unread.filter(({ shows }) => shows)
    const texts = waiting.map(({ text }) => cut(text, MAX_MESSAGE))
    // Those Pi was given it gives back only as it is stopped, all at once.
    const retractable = waiting.length - 1 - waiting.findLastIndex(({ stage }) => stage !== 'held')
    const queued = JSON.stringify([texts, retractable])
    if (view.queued !== queued) events.push({ type: 'queued', texts, retractable })
    view.queued = queued
    return requests
  }

  private state(): Extract<ViewEvent, { type: 'state' }> {
    const idle = this.context.isIdle()
    if (idle) {
      this.turn = null
      this.compacting = false
    } else this.turn ??= String((this.turns += 1))
    const status = this.asking !== null ? 'waiting' : idle ? 'idle' : 'busy'
    const { turn } = this
    if (status !== this.does.status || turn !== this.does.turn) {
      this.does = { status, turn, since: Date.now() }
    }
    return {
      type: 'state',
      ...this.does,
      waitingFor: this.asking,
      compacting: this.compacting,
    }
  }

  /** Forgets the messages that are in the conversation by now, or gone: the user took them back in the terminal, or an extension took them for itself. */
  private forgetGone(): void {
    const isThere = ({ stage }: Unread) =>
      stage === 'held' ||
      (stage === 'waits' && this.context.hasPendingMessages()) ||
      (stage === 'begins' && this.sumsUp())
    this.unread = this.unread.filter((sent) => !hasPassed(sent) || isThere(sent))
    // Pi sums the conversation up before the agent begins with it.
    for (const sent of this.unread)
      if (sent.stage === 'begins' && hasPassed(sent)) sent.shows = true
  }

  private settingsNow(): Extract<ViewEvent, { type: 'settings' }> {
    const model = this.context.model
    const provider = model?.provider
    const reported = provider === undefined ? null : (this.providers.get(provider) ?? provider)
    const hasModel =
      Boolean(model?.id) && !(model?.id === 'unknown' && model?.provider === 'unknown')
    const effort = this.pi.getThinkingLevel?.() ?? null
    return {
      type: 'settings',
      settings: {
        model: hasModel ? { provider: reported, id: model!.id! } : null,
        effort: effort || null,
        mode: null,
        modes: [],
      },
    }
  }

  private contextNow(): Extract<ViewEvent, { type: 'context' }> {
    const usage = this.context.getContextUsage?.()
    if (usage === undefined || usage.tokens === null || usage.contextWindow <= 0) {
      return { type: 'context', context: null }
    }
    const percent = usage.percent ?? Math.min(100, (usage.tokens / usage.contextWindow) * 100)
    return {
      type: 'context',
      context: { percent, tokens: usage.tokens, window: usage.contextWindow },
    }
  }

  /** What Hoot was not told of yet; nothing in it waits, so that it all is from one moment. */
  private news(to: Connection, view: Feed | null): ViewEvent[][] {
    this.forgetGone()
    const requests = view === null ? [[]] : this.newsOf(view)
    const events = requests.at(-1)!
    const state = this.state()
    const told = JSON.stringify(state)
    if (to.state !== told) events.push(state)
    to.state = told
    const settings = this.settingsNow()
    const settingsJson = JSON.stringify(settings)
    if (to.settings !== settingsJson) events.push(settings)
    to.settings = settingsJson
    const context = this.contextNow()
    const contextJson = JSON.stringify(context)
    if (to.context !== contextJson) events.push(context)
    to.context = contextJson
    return requests.filter((batch) => batch.length > 0)
  }

  /** Waits until something happens, and for a moment only where Pi may do something it tells nothing of. */
  private async happens(): Promise<void> {
    const looks = this.connection !== null && (this.feed !== null || !this.context.isIdle())
    await new Promise<void>((resolve) => {
      const timer = looks ? setTimeout(() => this.look(), LOOK_MS) : undefined
      this.wake = () => {
        clearTimeout(timer)
        resolve()
      }
    })
  }

  /** Tells Hoot what it was not told yet: one request after the other, so that what happens during one goes with the next. */
  private async tell(): Promise<void> {
    let failures = 0
    while (!this.closed.signal.aborted) {
      const to = this.connection
      if (to === null || !this.untold) {
        await this.happens()
        continue
      }
      this.untold = false
      void this.release()
      const view = this.feed
      try {
        const requests = this.news(to, view)
        for (const events of requests) {
          const report: ChatViewReport = { connection: to.id, view: view?.view ?? null, events }
          await this.ask('events', report, 30_000)
        }
        if (requests.at(-1)?.every(({ type }) => WRITTEN.has(type)) === true) {
          await this.pause(WRITTEN_PAUSE_MS)
        }
        failures = 0
      } catch {
        // All of it anew, unless Hoot has quit (see `run`).
        Object.assign(to, { state: '', settings: '', context: '' })
        if (view !== null) view.last = undefined
        this.untold = true
        failures += 1
        await this.pause(pauseAfter(failures))
      }
    }
  }

  /** Asks Hoot what to do, over and over. */
  private async run(): Promise<void> {
    let reached = false
    let failures = 0
    let reply: ChatViewNextRequest['reply']
    while (!this.closed.signal.aborted) {
      let next: ChatViewNextAnswer
      try {
        const request: ChatViewNextRequest = {
          tool: 'pi',
          connection: this.connection?.id ?? null,
          view: this.feed?.view ?? null,
          ...(reply !== undefined && { reply }),
        }
        next = (await this.ask('next', request, 60_000)) as ChatViewNextAnswer
      } catch {
        // Hoot has quit or starts again, and knows nothing of the view then. One
        // that never answers cannot be reached from here.
        this.connection = null
        this.feed = null
        reply = undefined
        failures += 1
        if (!reached && failures >= 20) return
        await this.pause(pauseAfter(failures))
        continue
      }
      reached = true
      failures = 0
      reply = undefined
      // Another took its place, as where Pi went on to another conversation.
      if (next.stop === true) {
        this.close()
        return
      }
      if (this.connection?.id !== next.connection) {
        this.connection = { id: next.connection, state: '', settings: '', context: '' }
      }
      if ((next.view?.id ?? null) !== (this.feed?.view ?? null)) {
        this.notices = []
        this.feed =
          next.view === null
            ? null
            : {
                view: next.view.id,
                rows: next.view.rows,
                last: undefined,
                results: new Set(),
                ...NOTHING_WRITTEN,
              }
      }
      this.look()
      if (next.command !== undefined) {
        const value = await this.act(next.command).catch(() => null)
        reply = { id: next.command.id, value: value ?? null }
      }
    }
  }

  /** Does what Hoot asked for, and gives what came of it; `null` where it could not be done. */
  private async act(command: Command): Promise<unknown> {
    const { ui } = this.context
    switch (command.do) {
      case 'send':
        return this.send(command.text, command.pictures, command.how)
      case 'steer':
        return this.steer(command.text)
      case 'retract':
        return this.retract(command.text)
      case 'stop':
        return this.stop(command.turn)
      // What an extension asks can take the place of Pi's input box, which has its text again after that.
      case 'read':
        return this.asking === null ? { text: ui.getEditorText() } : null
      case 'fill':
        if (this.asking !== null) return null
        setEditorText(this.context, command.text)
        return { isFilled: true, text: command.text }
      case 'commands':
        return [
          { name: 'compact', description: 'Manually compact the session context' },
          ...this.pi
            .getCommands()
            .filter(({ name }) => name !== GO_BACK)
            .map(({ name, description = '' }) => ({ name, description })),
        ]
      case 'picture':
        return this.pictureOf(command.call, command.index)
      case 'rewind':
        return this.goBack(command.before)
      case 'pickModel':
        return this.pickModel(command.provider, command.model, command.register)
      case 'pickEffort':
        if (this.pi.setThinkingLevel === undefined) return false
        this.pi.setThinkingLevel(command.effort)
        this.look()
        return true
      case 'compact':
        this.context.compact({})
        return true
      default:
        return null
    }
  }

  private async pickModel(
    provider: string | null,
    model: string,
    register?: { name: string; reportedAs: string; config: Record<string, unknown> },
  ): Promise<boolean> {
    if (this.pi.setModel === undefined || this.context.modelRegistry.find === undefined) {
      return false
    }
    if (register !== undefined && this.pi.registerProvider !== undefined) {
      this.pi.registerProvider(register.name, register.config)
      this.providers.set(register.name, register.reportedAs)
    }
    if (provider === null) return false
    const found = this.context.modelRegistry.find(provider, model)
    if (found === undefined) return false
    const ok = await this.pi.setModel(found)
    if (ok) this.look()
    return ok
  }

  /** The entries of the conversation, the last first. */
  private *entries(): Generator<PiEntry> {
    const { sessionManager } = this.context
    let id = sessionManager.getLeafId()
    while (id !== null) {
      const entry = sessionManager.getEntry(id)
      if (entry === undefined) return
      yield entry
      id = entry.parentId
    }
  }

  /** The entry of the conversation that `is` the one looked for, the last of them. */
  private find(is: (entry: PiEntry) => boolean): PiEntry | undefined {
    for (const entry of this.entries()) if (is(entry)) return entry
    return undefined
  }

  /** The picture at `index` of those a call gave back; `null` where the conversation does not have it, or it is too long. */
  private pictureOf(call: string, index: number): { type: string; data: string } | null {
    const result: PiToolResult | undefined =
      this.ended?.toolCallId === call
        ? this.ended
        : (this.done.get(call)?.result ??
          this.find(({ message }) => message?.toolCallId === call)?.message)
    const { mimeType: type, data } = picturesOf(result ?? {})[index] ?? {}
    if (type === undefined || data === undefined || data.length > MAX_PICTURE) return null
    return { type, data }
  }

  /** Has Pi give what it gives commands alone, by one of Hoot's own; `undefined` where it does not. */
  private async commandContext(): Promise<PiCommandContext | undefined> {
    const given = new Promise<PiCommandContext>((resolve) => {
      this.pi.registerCommand(GO_BACK, { handler: async (_args, context) => resolve(context) })
      this.pi.sendUserMessage(`/${GO_BACK}`, { deliverAs: 'steer', expandPromptTemplates: true })
    })
    return (await Promise.race([given, this.pause(BEGIN_MS)])) ?? undefined
  }

  /**
   * Has the conversation go on from before a message of the user's, as `/tree`
   * does, and tells whether it does. Pi puts the message into its input box,
   * which has what it had before after this: the chat has it in its own.
   */
  private async goBack(before: string): Promise<boolean> {
    const has = () => this.find(({ id }) => id === before)
    if (this.asking !== null || has() === undefined) return false
    const context = await this.commandContext()
    if (context === undefined) return false
    const { ui } = this.context
    const text = ui.getEditorText()
    await context.navigateTree(before)
    // Pi before 1.8.0 stays where it is with the last entry.
    const parent = has()?.parentId ?? null
    if (parent !== null && this.context.sessionManager.getLeafId() === before) {
      await context.navigateTree(parent)
    }
    if (ui.getEditorText() !== text) setEditorText(this.context, text)
    return has() === undefined
  }

  /**
   * Whether Pi sums the conversation up, or a branch of it, while its agent
   * does not run: as the user asked, and it takes no message until that is
   * done, or by itself, before its agent begins with one.
   */
  private sumsUp(): boolean {
    return !this.running && !this.context.isIdle()
  }

  /**
   * Gives Pi a message of the chat's, and tells whether it took it: not one
   * that only its terminal knows what to do with, as most of Pi's own
   * commands, and those for the shell, which start with an exclamation mark.
   */
  private async send(
    written: string,
    paths: readonly string[],
    how?: 'queue' | 'steer',
  ): Promise<boolean> {
    if (this.asking !== null || this.context.model === undefined) return false
    const text = written.trim()
    const name = /^\/([a-z][\w:.-]*)(?!\S)/i.exec(text)?.[1]
    const waitsForTurn = how === 'queue' && !this.context.isIdle()
    if (name === 'compact') {
      if (waitsForTurn || (how === 'steer' && !this.context.isIdle())) {
        return this.hold(text, paths)
      }
      const customInstructions = text.slice('/compact'.length).trim()
      this.context.compact(customInstructions === '' ? {} : { customInstructions })
      return true
    }
    const command = this.pi.getCommands().find((known) => known.name === name)
    if (name !== undefined && command === undefined) return false
    if (text.startsWith('!') && !/^!{1,2}$/.test(text)) return false
    const message = await messageOf(text, paths)
    if (message === null) return false
    // An extension's runs at once, whatever Pi does.
    if (command?.source === 'extension') {
      this.give(message)
      return true
    }
    const holds =
      waitsForTurn ||
      this.sumsUp() ||
      (how !== 'steer' && this.unread.some(({ stage }) => stage === 'held'))
    const sent: Unread = {
      ...message,
      stage: 'held',
      at: 0,
      shows: holds,
      untold: true,
      message: null,
      waitsForTurn,
    }
    this.unread.push(sent)
    if (!holds) return this.deliver(sent)
    this.look()
    return true
  }

  /** Holds a message until the turn ends, as a queued send does. */
  private async hold(text: string, paths: readonly string[]): Promise<boolean> {
    const message = await messageOf(text, paths)
    if (message === null) return false
    this.unread.push({
      ...message,
      stage: 'held',
      at: 0,
      shows: true,
      untold: true,
      message: null,
      waitsForTurn: true,
    })
    this.look()
    return true
  }

  /** Puts a held message into the turn that is running, or sends it if that turn is over. */
  private async steer(text: string): Promise<'sent' | 'queued' | 'refused'> {
    const sent = this.unread.findLast((each) => each.stage === 'held' && each.text === text)
    if (sent === undefined) return 'refused'
    const name = /^\/([a-z][\w:.-]*)(?!\S)/i.exec(text)?.[1]
    if (name === 'compact' && !this.context.isIdle()) return 'queued'
    this.unread = this.unread.filter((other) => other !== sent)
    if (this.context.isIdle()) {
      this.unread.push(sent)
      return (await this.deliver(sent)) ? 'sent' : 'refused'
    }
    return (await this.deliver(sent)) ? 'sent' : 'refused'
  }

  /** Takes back a message Pi was not given yet, by what it says, and tells whether it did. */
  private retract(text: string): boolean {
    const sent = this.unread.findLast((each) => each.stage === 'held' && each.text === text)
    if (sent === undefined) return false
    this.unread = this.unread.filter((other) => other !== sent)
    this.look()
    return true
  }

  private give({ text, pictures }: Message): void {
    this.pi.sendUserMessage(pictures.length === 0 ? text : [{ type: 'text', text }, ...pictures], {
      deliverAs: 'steer',
      expandPromptTemplates: true,
    })
  }

  /**
   * Gives Pi a message, and tells whether it took it. While its agent runs,
   * that reads it in a moment; else the message has it run. What keeps Pi
   * from that, as that it has no key for the model, it says in its terminal
   * alone. That the agent does not run tells as much, unless another
   * extension took the message for itself.
   */
  private async deliver(sent: Unread): Promise<boolean> {
    const { model, modelRegistry } = this.context
    const waits = !this.context.isIdle()
    const begun = new Promise<boolean>((resolve) => {
      this.begun = () => resolve(true)
    })
    this.passOn(sent, waits)
    this.look()
    this.give(sent)
    if (waits || (await Promise.race([begun, this.pause(BEGIN_MS)])) === true) return true
    return model !== undefined && modelRegistry.hasConfiguredAuth(model)
  }

  /** Gives Pi the messages that had to wait, once it takes them, the first first. */
  private async release(): Promise<void> {
    if (this.releasing) return
    this.releasing = true
    try {
      const next = () =>
        this.unread.find(
          (sent) => sent.stage === 'held' && (this.context.isIdle() || sent.waitsForTurn !== true),
        )
      for (let sent = next(); sent !== undefined && !this.sumsUp(); sent = next()) {
        await this.deliver(sent)
      }
    } catch {
      // Pi leaves the conversation.
    }
    this.releasing = false
  }

  /**
   * Stops what Pi does, as Escape does in its terminal, and gives the
   * messages it had yet to read; `null` where it does something else by now.
   * Pi puts those messages into its input box, before what the user was
   * writing there, which it has again after this.
   */
  private stop(turn: string): string | null {
    if (this.state().turn !== turn) return null
    const { ui } = this.context
    const before = ui.getEditorText()
    this.context.abort()
    const after = ui.getEditorText()
    let given = ''
    if (after !== before) {
      setEditorText(this.context, before)
      const had = before.trim() !== '' && after.endsWith(before) ? before.length : 0
      given = after.slice(0, after.length - had).trimEnd()
    }
    const held = this.unread.filter(({ stage }) => stage === 'held').map(({ text }) => text)
    this.unread = this.unread.filter(({ stage }) => stage === 'begins' || stage === 'read')
    this.look()
    return [given, ...held].filter((text) => text !== '').join('\n\n')
  }
}

/**
 * Has a session's chat view follow each conversation the session is in, for
 * the Hoot at `socket`, which knows the session by the id `session`.
 */
export function followChat(
  pi: PiChatApi,
  socket: string,
  session: string,
  providers: Map<string, string> = new Map(),
): void {
  let current: PiChat | null = null
  const on = <Name extends keyof PiChatEvents>(
    name: Name,
    take?: (chat: PiChat, event: PiChatEvents[Name]) => void,
  ) => {
    pi.on(name, (event) => {
      if (current === null) return
      try {
        take?.(current, event)
        current.look()
      } catch {
        // The conversation has it, or it is told anew.
      }
    })
  }
  pi.on('session_start', (_event, context) => {
    current?.close()
    // Only a terminal has a page laid over it.
    current = context.mode === 'tui' ? new PiChat(pi, context, socket, session, providers) : null
  })
  pi.on('session_shutdown', () => {
    current?.close()
    current = null
  })
  on('agent_start', (chat) => chat.runBegan())
  on('agent_settled', (chat) => chat.runEnded())
  on('message_start', (chat, { message }) => chat.messageBegan(message))
  on('message_update', (chat, { message }) => chat.messageWritten(message))
  on('message_end', (chat, { message }) => {
    chat.messageEnded(message)
    // Pi puts it in the conversation once it has told its extensions.
    setImmediate(() => chat.look())
  })
  on('tool_execution_start', (chat, { toolCallId, toolName, args }) => {
    chat.callBegan(toolCallId, toolName, args)
  })
  on('tool_execution_end', (chat, { toolCallId, result, isError, parentToolCallId }) => {
    if (parentToolCallId === undefined) chat.callEnded(toolCallId, result, isError)
  })
  on('input', (chat, { text, streamingBehavior }) => {
    chat.messageTaken(text, streamingBehavior !== undefined)
  })
  on('ui_prompt_start', (chat, { kind, title }) => chat.asked(title ?? kind))
  on('ui_prompt_end', (chat) => chat.asked(null))
  on('session_before_compact', (chat) => chat.summingUp())
  on('session_compact', (chat) => chat.summedUp())
  on('session_compact_failed', (chat, { errorMessage }) => {
    chat.summedUp()
    if (errorMessage !== undefined) chat.noticeGiven(errorMessage)
  })
  on('session_tree')
  on('model_select')
  on('thinking_level_select')
}
