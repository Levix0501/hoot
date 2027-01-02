// Hoot's plugin for the chat view of a Claude Code session: the page Hoot can
// lay over the session's terminal, which shows the same conversation and
// sends what the user writes there. Hoot gives it to each Claude Code session
// it starts that is new enough (see `CHAT_VIEW_CLAUDE_VERSION`), with
// --plugin-dir, and Claude Code runs it in the session's own process, as a
// mod. It asks Hoot over and over what to do, through the socket HOOT_SOCKET
// names, and Hoot answers once there is something: which view to feed, or
// something to do with the input box. On Windows, where Claude Code's mods
// reach no named pipe, it goes over Hoot's loopback chat bridge instead, whose
// address and token the file HOOT_CHAT_BRIDGE names holds (see `ChatBridge`).
// While the view is open it tells Hoot of the conversation as it goes on;
// while it is not, only of what the session waits for. It shows nothing and
// changes nothing in Claude Code by itself,
// and in a Claude Code Hoot did not start it does nothing at all. It hooks no
// tool call: Claude Code turns off some of what it does for the tools a mod
// watches.

/** What the plugin asks Hoot, each time it is done with what Hoot said last. */
export interface NextRequest {
  /** The number Hoot gave the plugin as it connected; `null` as it connects. */
  connection: number | null
  /** The view the plugin feeds; `null` while it feeds none. */
  view: number | null
  /** What came of the command Hoot gave last. */
  reply?: { id: number; value: unknown }
}

/** Something Hoot has the plugin do, whose outcome comes with the next request. */
export type ViewCommand = { id: number } & (
  | { do: 'fill'; text: string; cursor?: number }
  | { do: 'read' }
  | { do: 'abort'; turn: string }
  | { do: 'commands' }
  | { do: 'picture'; call: string; index: number }
  | { do: 'rewind'; before: string }
  /** Runs /model or /effort, which wait for the end of a turn: Hoot asks for it between turns alone. */
  | { do: 'pick'; what: 'model' | 'effort'; value: string }
  | { do: 'compact' }
  | { do: 'usage' }
  /** Puts a message into the turn that is running. */
  | { do: 'steer'; text: string }
)

/** What Hoot answers. */
export interface NextAnswer {
  connection: number
  /** The view to feed, with how many of the conversation's last rows it starts with; `null` for none. */
  view: { id: number; rows: number } | null
  command?: ViewCommand
  /** Set for a plugin another took the place of, as when Claude Code loaded it again. */
  stop?: true
}

/** A tool call the model asked for. */
export interface ToolUse {
  id: string
  name: string
  input: unknown
  /** When it began, in milliseconds since the Unix epoch, where the plugin was there. */
  began?: number
}

/** What came of a tool call. */
export interface ToolResult {
  id: string
  text: string
  isError: boolean
  /** What the tool recorded of the call, where it is not too long. */
  result?: unknown
  /** How many pictures it gave back, if any, each of which Hoot asks for by the call. */
  pictures?: number
  /** When the call began, and when it was done; one the user was asked something in began once they had answered. */
  began?: number
  ended?: number
  /** The permission mode the session was in by then. */
  mode?: string
}

/** A picture a tool gave back, in base64. */
export interface Picture {
  type: string
  data: string
}

/** A row of the conversation, as Claude Code keeps it. */
export interface Row {
  id: string
  /** A thought is what the model thought before it went on; a notice is Claude Code's own word to the user, as that there is no such command. */
  role: 'user' | 'assistant' | 'thought' | 'notice'
  text: string
  /** When a message of the user's was sent, where the plugin was there. */
  at?: number
  /** Set for one that the conversation can go back to before. */
  rewinds?: true
  /** When a thought began, where the plugin was there, and when it was done. */
  began?: number
  ended?: number
  uses?: ToolUse[]
  results?: ToolResult[]
}

/** What the plugin tells Hoot of the session. */
export type ViewEvent =
  /**
   * What it does, since when, what it waits for, the turn of its own agent,
   * rather than of a subagent, that runs, and whether it is writing what came
   * before down in short, to go on from.
   */
  | {
      type: 'state'
      status: string
      since: number
      waitingFor: string | null
      turn: string | null
      compacting: boolean
    }
  /** The rows since the last told; with `reset`, in place of all told before: the answer and the messages that wait are told anew too. */
  | { type: 'rows'; rows: Row[]; reset: boolean; earlier: boolean }
  /**
   * What the model thinks, from `from` on, by the id of the row it becomes,
   * with how many tokens it wrote in the turn `before`, where that is known;
   * `null` once that was told.
   */
  | {
      type: 'thought'
      id: string | null
      from: number
      text: string
      began?: number
      before?: number
    }
  /** The answer being written, from `from` on, and `null` once its row was told. */
  | { type: 'answer'; id: number | null; from: number; text: string }
  /** The tool calls being written, each with what it was given so far, until its row was told. */
  | { type: 'calls'; uses: ToolUse[] }
  /** The messages sent during the turn that it has not read yet. */
  | { type: 'queued'; texts: string[] }
  /** What it goes on with (see `ChatViewSettings` in Hoot). */
  | {
      type: 'settings'
      settings: {
        model: { provider: null; id: string } | null
        effort: string | null
        mode: string | null
        modes: string[]
      }
    }
  /** What Hoot has it do asks, in its terminal, whether to go on, which Enter says. */
  | { type: 'confirm' }

/** The longest message told, in UTF-16 code units; a longer one is cut. */
const MAX_MESSAGE = 200_000
/** The longest text told of a tool's input, output or record. */
const MAX_TEXT = 20_000
/** The most entries told of a list in a tool's input or record. */
const MAX_ITEMS = 1_000
/** The longest input or record of a tool call told, as JSON. */
const MAX_VALUE = 200_000
/** About how much JSON one request holds. */
const MAX_BATCH = 1_000_000
/** The longest picture given to Hoot, in base64: its server takes no more than 8 MB at once. */
const MAX_PICTURE = 7_000_000
/** The most rows of a conversation that Claude Code lists. */
const MAX_LISTED = 4_096
/** How long to wait between two pieces of what the model writes. */
const WRITING_PAUSE_MS = 40
/** What tells of that alone. */
const WRITING = ['thought', 'answer', 'calls']
/** How long what the model seems to think may be a note to the user, which it is done with at once: of 4,610, all but 13 took less. */
const NOTE_MS = 250
/** How long to wait before a row that joined the conversation is looked for again: Claude Code lists it some 5 to 30 ms later. */
const ROW_PAUSE_MS = 10
/** How many times to look for one, which may be listed nowhere. */
const ROW_LOOKS = 20
/** How often to look whether a command of Hoot's asks something, and how long to give that to close once it was confirmed. */
const ASKS_PAUSE_MS = 80
const CONFIRMED_MS = 600
/** The permission modes of a session, in the order Shift+Tab goes through them; not every account has the last. */
const MODES = ['default', 'acceptEdits', 'plan', 'auto']

/** What Claude Code lists of a row of the conversation. */
interface SessionMessage {
  uuid?: string
  /** The same where the rows of a session are asked for by its id. */
  handle?: string
  role: 'user' | 'assistant'
  text: string
  toolUses?: ReadonlyArray<{ tool_use_id: string; tool: string; input?: unknown }>
  toolResults?: ReadonlyArray<{
    tool_use_id: string
    text?: string
    isError?: boolean
    result?: unknown
  }>
}

/** A piece of what a tool of an MCP server's gave back. */
interface McpBlock {
  type?: string
  source?: { media_type?: string; data?: string }
}

/** The record of a call that gave a picture back: of a file read, or of a command. */
interface PictureRecord {
  type?: string
  file?: { type?: string; base64?: string }
  isImage?: boolean
  stdout?: string
}

/** The part of Claude Code's mods API the plugin calls. */
interface Api {
  env: { get(name: string): Promise<string | undefined> | string | undefined }
  fs: { read(path: string): Promise<string> }
  clock: { sleep(ms: number): Promise<unknown> }
  http: {
    fetch(
      url: string,
      init: {
        method: string
        headers: Record<string, string>
        body: string
        socketPath?: string
        timeoutMs?: number
      },
    ): Promise<{ ok: boolean; text: string }>
  }
  session: {
    id(): Promise<string>
    messages(
      args: { last: number } | { after: string } | { id: string },
    ): Promise<readonly SessionMessage[] | { deny: string }>
    /** Has the session go on with these rows of it alone, or, without its id, with a new conversation. */
    load(args: { id?: string; messages: readonly SessionMessage[] }): Promise<{ id?: string }>
    /** The model it runs, by its id. */
    model(): Promise<string>
    usage(args: { breakdown: 'summary' }): Promise<unknown>
    compact(): Promise<unknown>
  }
  state: { get(value: { plugin: 'engine'; key: 'mode' }): Promise<{ value?: unknown } | undefined> }
  prompt: {
    read(): Promise<object>
    fill(args: {
      text: string
      mode: 'replace' | 'append'
      cursor?: number
    }): Promise<{ isFilled?: boolean }>
    /** Puts a message into the turn that runs; an older Claude Code has none, and calling it throws. */
    submit(args: { text: string; wait?: boolean; asUser?: boolean }): Promise<unknown>
  }
  turn: { abort(args: { turnId: string }): Promise<unknown> }
  command: {
    list(): Promise<unknown>
    run(args: { command: string; args: string }): Promise<unknown>
  }
}

type Next<E, R> = (event: E) => R
type Hook<E> = ($: Api, event: E, next: Next<E, Promise<unknown>>) => Promise<unknown>

interface StateEvent {
  status: string
  waitingFor?: string
}

interface ModeEvent {
  value?: unknown
}

interface AppendEvent {
  uuid: string
  /** Where the row is from. */
  door: string
  message: { type: string; name?: string; isMeta?: boolean; content?: unknown }
  /** Set for a row of a subagent's conversation. */
  agentId?: string
}

/** A part of a row, as far as the plugin reads it: a text, a thought, a tool call, or what came of one. */
interface Block {
  type?: string
  text?: string
  thinking?: string
  /** What signs a thought, in base64. */
  signature?: string
  id?: string
  tool_use_id?: string
}

interface SubmitEvent {
  text: string
  /** The turn that ran as the message was sent. */
  turnId?: string
  origin?: { kind?: string }
}

interface TurnEvent {
  turnId: string
  agentId?: string
}

interface StepEvent extends TurnEvent {
  model: string
  /** Left out for a model that takes none. */
  effort?: string | number
}

interface CompactEvent {
  /** Set for the conversation of a subagent. */
  agentId?: string
}

/** A piece of the model's response, as far as the plugin reads it: of a text or a thought, of a tool call, with the JSON of its input, or its end, with how many tokens it had. */
interface Chunk {
  kind: string
  /** The part of the response it is of. */
  index?: number
  text?: string
  id?: string
  name?: string
  json?: string
  usage?: { output_tokens?: number }
}

/** What the model writes in a step of its turn, each until its row was told. */
interface Written {
  /** The part of the response it is at. */
  index?: number
  /**
   * When it was asked, or was done with the part before. What it thinks next
   * begins there, as in the terminal: of that, Claude Code tells nothing
   * before its words, which can come all at once as it is over.
   */
  doneAt: number
  /** How many tokens it wrote in the turn before what it thinks; not known once it wrote something else in the step. */
  before: number | undefined
  /** With the row each became. */
  thought: {
    id: string
    text: string
    /** When the first of it came. */
    seen: number
    began: number
    before: number | undefined
    row: string | null
  } | null
  answer: { id: number; text: string; row: string | null } | null
  calls: Array<{ id: string; name: string; json: string }>
}

interface CommandRunEvent {
  command: string
  args: string
  origin?: { kind?: string }
}

interface On {
  (event: 'session.start', hook: Hook<unknown>): void
  (event: 'session.state', hook: Hook<StateEvent>): void
  (event: 'session.append', hook: Hook<AppendEvent>): void
  (event: 'prompt.submit', hook: Hook<SubmitEvent>): void
  (event: 'command.run', hook: Hook<CommandRunEvent>): void
  (event: 'turn.start', hook: Hook<TurnEvent>): void
  (event: 'turn.complete', hook: Hook<TurnEvent>): void
  (event: 'session.compact', hook: Hook<CompactEvent>): void
  (event: 'state.set', value: { plugin: 'engine'; key: 'mode' }, hook: Hook<ModeEvent>): void
  (
    event: 'turn.step',
    hook: (
      $: Api,
      event: StepEvent,
      next: Next<StepEvent, AsyncIterable<unknown>>,
    ) => AsyncGenerator<unknown, unknown, unknown>,
  ): void
}

/** What a view was told of the conversation. */
interface Feed {
  view: number
  /** How many rows it starts with. */
  rows: number
  /** The last row told; `null` before any. */
  last: string | null
  /** Whether there may be rows it was not told of. */
  behind: boolean
  /** How many more times to look for the last row that joined the conversation. */
  looks: number
  /** The rows told that Claude Code lists nowhere. */
  unlisted: Set<string>
  /** The thought and the answer told, and how much of them. */
  thought: { id: string; length: number } | null
  answer: { id: number; length: number } | null
  calls: string
  queued: string
}

/** What a view was told beside the rows, before it is told more. */
const ROWS_ALONE = { thought: null, answer: null, calls: '[]', queued: '[]' } as const

/** What a connection to Hoot was told of the session itself. */
interface Connection {
  id: number
  state: string
  settings: string
}

// What the plugin knows of the session it runs in. Claude Code takes `$` only
// in a hook, or in a function declared at the top of the file that a hook
// passes it to, so these are the module's own. What is asked for with the `$`
// of a turn's hook is called off as the user stops that turn, so all that is
// sent goes by the one of the session's start (see `run` and `tell`).
let socket = ''
/** The file that names Hoot's loopback chat bridge, on Windows; empty where the plugin goes over the socket. */
let bridgeFile = ''
/** What the bridge file said last; `null` before it was read, or once a request over it failed. */
let bridge: { url: string; token: string } | null = null
let session = ''
let running = false
let connection: Connection | null = null
let feed: Feed | null = null
/** Whether there may be something Hoot was not told of since `tell` looked. */
let untold = false
/** Has `tell` look again, where it waits. */
let wake = () => {}
let state: StateEvent = { status: 'idle' }
/** Since when it does that, in milliseconds since the Unix epoch. */
let since = Date.now()
/** When the tool calls began, and were done; those that ran while the user was asked something began once they had answered. */
const calls = new Map<string, { began: number; ended?: number; mode?: string }>()
/** The turn of the session's own agent that runs. */
let turn: string | null = null
/** How many tokens the model wrote in that, in the steps that are over. */
let spent = 0
/** Whether the conversation is being written down in short, which the agent waits for. */
let compacting = false
/** The permission mode it is in, once that is known, and whether it was in the one that skips permissions, which only a session begun so has. */
let mode: string | undefined
let skips = false
/** The model it runs, and how hard that thinks; `null` before that is known, and for one that does not say. */
let model: string | null = null
let effort: string | null = null
/** Set while a command of Hoot's own runs, with the rows that left: the user did not write them. */
let picking: { rows: string[] } | null = null
/** The rows of the conversation that are told to nobody. */
const hidden = new Set<string>()
/** The last row of the conversation Claude Code lists. */
let lastListed: string | null = null
/** What the model writes now. */
let written: Written | null = null
/** How many texts and thoughts it wrote so far, by whose numbers they go. */
let texts = 0
/** When the messages of the user's were sent, by their rows. */
const sentAt = new Map<string, number>()
/** What it thought, and its notes to the user, by the rows Claude Code keeps those in, which it lists without a word of them. */
const thoughts = new Map<string, Row>()
/** How many messages were sent from the input box; its commands are not told of. */
let submitted = 0
/** The messages sent during the turn, until it reads them, with when they were, and whether the queue has them. */
let queued: Array<{ text: string; at: number; kept: boolean }> = []
/**
 * The rows Claude Code shows in the conversation but does not list, each with
 * the listed one it came after: the messages a turn read as it ran, what
 * commands printed, and notices.
 */
let unlisted: Array<{ row: Row; after: string | null }> = []

/** A text cut to `most`. */
function cut(text: string, most: number): string {
  return text.length <= most ? text : `${text.slice(0, most)}\n…`
}

/** A tool's input or record, with its long texts and lists cut, and without the file an edit was made to. */
function cutValue(value: unknown): unknown {
  if (typeof value === 'string') return cut(value, MAX_TEXT)
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map(cutValue)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'originalFile')
      .map(([key, entry]) => [key, cutValue(entry)]),
  )
}

/** `value` cut, or `undefined` where even so it is too long. */
function shortValue(value: unknown): unknown {
  const short = cutValue(value)
  return (JSON.stringify(short) ?? '').length <= MAX_VALUE ? short : undefined
}

/** The picture of this type with this data, where there is one. */
function picture(type = '', data = ''): Picture[] {
  return type === '' || data === '' ? [] : [{ type, data }]
}

/**
 * The pictures a tool gave back, by its record of the call: the one it read,
 * the one a command printed, as a `data:` address, or those of an MCP
 * server's tool.
 */
export function picturesIn(record: unknown): Picture[] {
  if (Array.isArray(record)) {
    return record.flatMap((block: McpBlock | null) =>
      block?.type === 'image' ? picture(block.source?.media_type, block.source?.data) : [],
    )
  }
  const { type, file, isImage, stdout = '' } = (record ?? {}) as PictureRecord
  if (type === 'image') return picture(file?.type, file?.base64)
  if (isImage !== true) return []
  const [start = '', kind] = /^\s*data:(image\/[^;,]+)(?:;[^,]*)?;base64,/i.exec(stdout) ?? []
  return picture(kind, stdout.slice(start.length).trim())
}

/** What came of a tool call, as it is told. */
function resultOf(result: NonNullable<SessionMessage['toolResults']>[number]): ToolResult {
  const pictures = picturesIn(result.result).length
  // An error's record is its text again, and one of pictures has them in it.
  const isTold = typeof result.result !== 'string' && pictures === 0
  return {
    id: result.tool_use_id,
    text: cut(result.text ?? '', MAX_TEXT),
    isError: result.isError === true,
    result: isTold ? shortValue(result.result) : undefined,
    ...(pictures === 0 ? {} : { pictures }),
    ...calls.get(result.tool_use_id),
  }
}

/** What a row says beside its text, if it is a message of the user's: not one that only gives what came of a call. */
function sentAs({ uuid = '', role, text }: SessionMessage): Pick<Row, 'at' | 'rewinds'> {
  if (role !== 'user' || text === '') return {}
  // One that starts with an exclamation mark is a command for the shell, which is run from the input box alone.
  return { at: sentAt.get(uuid), ...(!text.startsWith('<bash-input>') && { rewinds: true }) }
}

/** A row Claude Code lists, as it is told. */
export function rowOf(message: SessionMessage): Row {
  const uses = message.toolUses ?? []
  const results = message.toolResults ?? []
  return {
    id: message.uuid ?? '',
    role: message.role,
    text: cut(message.text, MAX_MESSAGE),
    ...sentAs(message),
    ...(uses.length === 0
      ? {}
      : {
          uses: uses.map((use) => ({
            id: use.tool_use_id,
            name: use.tool,
            input: shortValue(use.input) ?? {},
            began: calls.get(use.tool_use_id)?.began,
          })),
        }),
    ...(results.length === 0 ? {} : { results: results.map(resultOf) }),
  }
}

/** `rows` in parts of about `MAX_BATCH` of JSON each; one part, without rows, for none. */
export function inBatches(rows: readonly Row[]): Row[][] {
  const batches: Row[][] = [[]]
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

/** A text or a name in JSON, and a field with its value: a text, or something without parts of its own. */
const TEXT = '"[^"\\\\]*(?:\\\\.[^"\\\\]*)*"'
const FIELD = new RegExp(
  `\\s*[{,]\\s*(${TEXT})\\s*:\\s*(?:(${TEXT})|[^\\s"{[,}][^,}]*(?=[,}]))`,
  'gy',
)

/** The texts that are whole in what is written of a tool's input, as JSON, up to the first list or object in it. */
export function writtenInput(json: string): Record<string, string> {
  const input: Record<string, string> = {}
  try {
    for (const [, name = '', text] of json.matchAll(FIELD)) {
      if (text !== undefined) input[JSON.parse(name)] = cut(JSON.parse(text), MAX_TEXT)
    }
  } catch {
    // The model wrote what is no JSON.
  }
  return input
}

/** Takes in when the calls a row being appended has began, unless the model was seen writing them, or were done. */
function timeCalls(content: readonly Block[]): void {
  for (const block of content) {
    if (block.type === 'tool_use' && block.id && !calls.has(block.id)) {
      calls.set(block.id, { began: Date.now() })
    }
    const call = calls.get(block.tool_use_id ?? '')
    if (call === undefined) continue
    call.ended = Date.now()
    call.mode = mode
    // What the user turns down has a result before the session goes on.
    if (state.status === 'waiting') call.began = call.ended
  }
}

/** Takes in the permission mode the session is in from now on. */
function enter(name: unknown): void {
  if (typeof name !== 'string') return
  mode = name
  if (mode === 'bypassPermissions') skips = true
  look()
}

/** What the session goes on with, as it is told. */
function settingsNow(): ViewEvent {
  return {
    type: 'settings',
    settings: {
      model: model === null ? null : { provider: null, id: model },
      effort,
      mode: mode ?? null,
      modes: skips ? [...MODES, 'bypassPermissions'] : MODES,
    },
  }
}

/** The parts of a row being appended. */
function blocksOf({ message: { content } }: AppendEvent): readonly Block[] {
  if (typeof content === 'string') return [{ type: 'text', text: content }]
  return Array.isArray(content) ? content : []
}

/**
 * Whether a thought is a note to the user, on what the model found and does
 * next, which it writes between its calls. Only what signs it says so, by
 * which Claude Code's terminal, too, shows it as an answer.
 */
function isNote({ signature = '' }: Block): boolean {
  try {
    return atob(signature.slice(0, 64)).includes('narration')
  } catch {
    // Not every provider signs thoughts, or in this way.
    return false
  }
}

/** Whether what the model seems to think may be such a note, which its row tells once it is done. */
function mayBeNote(): boolean {
  const thought = written?.thought ?? null
  return thought !== null && thought.row === null && Date.now() - thought.seen < NOTE_MS
}

/** Keeps what a row being appended says the model thought, or a note to the user, if that is all it says. */
function keepThought(uuid: string, content: readonly Block[]): void {
  const said = content.map(({ type, thinking = '' }) => (type === 'thinking' ? thinking : null))
  // Where Claude Code does not ask for them, thoughts come without a text.
  if (said.includes(null) || said.join('') === '') return
  const text = cut(said.join('\n\n'), MAX_TEXT)
  const thought = written?.thought ?? null
  if (content.every(isNote)) {
    if (written !== null) written.thought = null
    thoughts.set(uuid, { id: uuid, role: 'assistant', text })
  } else {
    if (thought !== null) thought.row = uuid
    thoughts.set(uuid, {
      id: thought?.id ?? uuid,
      role: 'thought',
      text,
      began: thought?.began,
      ended: Date.now(),
    })
  }
  // Those of the rows Claude Code lists no more.
  for (const old of thoughts.keys()) if (thoughts.size > MAX_LISTED) thoughts.delete(old)
}

/** Takes in a piece of what the model writes. */
function write(
  to: Written,
  { kind, index, id = '', name = '', text = '', json = '', usage }: Chunk,
): void {
  if (kind === 'stop') spent += usage?.output_tokens ?? 0
  if (!['thinking', 'text', 'tool', 'input'].includes(kind)) return
  const begins = to.index !== index
  to.index = index
  // One without a row by now gets none, and the next takes on how long it took.
  if (begins && to.thought?.row === null) {
    to.doneAt = to.thought.began
    to.thought = null
  }
  if (kind !== 'thinking') to.before = undefined
  if (kind === 'thinking') {
    if (begins || to.thought === null) {
      to.thought = {
        id: `thought:${(texts += 1)}`,
        text: '',
        seen: Date.now(),
        began: to.doneAt,
        before: to.before,
        row: null,
      }
    }
    to.thought.text += text
  } else if (kind === 'text') {
    if (begins || to.answer === null) to.answer = { id: (texts += 1), text: '', row: null }
    to.answer.text += text
  } else if (kind === 'tool') {
    calls.set(id, { began: Date.now() })
    to.calls.push({ id, name, json: '' })
  } else {
    const call = to.calls.at(-1)
    if (call !== undefined) call.json += json
  }
  to.doneAt = Date.now()
  look()
}

/** Forgets what the model wrote that is among `rows`, which were told. */
function forgetWritten(rows: readonly Row[]): void {
  if (written === null) return
  const { thought, answer, calls: made } = written
  const told = new Set(rows.flatMap(({ id, uses = [] }) => [id, ...uses.map((use) => use.id)]))
  if (thought !== null && told.has(thought.id)) written.thought = null
  if (answer?.row && told.has(answer.row)) written.answer = null
  written.calls = made.filter(({ id }) => !told.has(id))
}

/** The next piece to tell of a text that grows, of which `told` was; `null` where there is none. */
function pieceOf<Id>(
  told: { id: Id; length: number } | null,
  now: { id: Id; text: string } | null,
): { id: Id | null; from: number; text: string } | null {
  if (now === null) return told === null ? null : { id: null, from: 0, text: '' }
  if (told?.id !== now.id) return { id: now.id, from: 0, text: now.text }
  const from = told.length
  return from === now.text.length ? null : { id: now.id, from, text: now.text.slice(from) }
}

/** How much of a text that grows was told, once all of it was. */
function allOf<Id>(now: { id: Id; text: string } | null): { id: Id; length: number } | null {
  return now && { id: now.id, length: now.text.length }
}

/** The header that carries the token of Hoot's chat bridge (see `CHAT_BRIDGE_HEADER` in hoot's hoot-cli). */
const CHAT_BRIDGE_TOKEN_HEADER = 'hoot-chat-token'

/** The address and token Hoot's chat bridge wrote last, read again once a request over it failed. */
async function bridgeOf($: Api): Promise<{ url: string; token: string }> {
  if (bridge !== null) return bridge
  const value = JSON.parse(await $.fs.read(bridgeFile)) as unknown
  const found =
    typeof value === 'object' && value !== null ? (value as { url?: unknown; token?: unknown }) : {}
  if (
    typeof found.url !== 'string' ||
    found.url === '' ||
    typeof found.token !== 'string' ||
    found.token === ''
  ) {
    throw new Error('The chat bridge file names no address and token.')
  }
  bridge = { url: found.url, token: found.token }
  return bridge
}

/** Asks Hoot, and gives what it answers; rejects where it does not. */
async function ask($: Api, path: string, body: unknown, timeoutMs: number): Promise<unknown> {
  const headers = {
    'content-type': 'application/json',
    'hoot-session-id': session,
  }
  if (bridgeFile !== '') {
    const current = await bridgeOf($)
    try {
      const response = await $.http.fetch(`${current.url}/chat-view/${path}`, {
        method: 'POST',
        headers: { ...headers, [CHAT_BRIDGE_TOKEN_HEADER]: current.token },
        body: JSON.stringify(body),
        timeoutMs,
      })
      if (!response.ok) throw new Error(response.text)
      return JSON.parse(response.text)
    } catch (error) {
      // Hoot can have started again since, at another address and with another token.
      if (bridge === current) bridge = null
      throw error
    }
  }
  const response = await $.http.fetch(`http://hoot/chat-view/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    socketPath: socket,
    timeoutMs,
  })
  if (!response.ok) throw new Error(response.text)
  return JSON.parse(response.text)
}

/** The rows `to` was not told of yet, and whether they take the place of those it was. */
async function newRows(
  $: Api,
  to: Feed,
): Promise<{ rows: Row[]; reset: boolean; earlier: boolean }> {
  let listed: readonly SessionMessage[] | { deny: string } | null = null
  if (to.last !== null) listed = await $.session.messages({ after: to.last })
  // The last row told is gone, as after /clear, a rewind or a compaction.
  const reset = !Array.isArray(listed)
  if (reset) listed = await $.session.messages({ last: to.rows + 1 })
  const found = Array.isArray(listed) ? (listed as readonly SessionMessage[]) : []
  const earlier = reset && found.length > to.rows
  const rows: Row[] = []
  if (reset) to.unlisted = new Set()
  const add = (after: string | null) => {
    for (const { row, after: before } of unlisted) {
      if (before !== after || to.unlisted.has(row.id)) continue
      to.unlisted.add(row.id)
      rows.push(row)
    }
  }
  if (!reset) add(to.last)
  else if (!earlier) add(null)
  for (const message of earlier ? found.slice(1) : found) {
    const { uuid = '' } = message
    if (!hidden.has(uuid)) rows.push(thoughts.get(uuid) ?? rowOf(message))
    add(message.uuid ?? null)
  }
  to.last = found.at(-1)?.uuid ?? (reset ? null : to.last)
  if (lastListed !== null && found.some(({ uuid }) => uuid === lastListed)) to.looks = 0
  return { rows, reset, earlier }
}

/** Waits a moment for the last row that joined the conversation; false once it is listed, or was looked for often enough. */
async function awaitsRow($: Api, view: Feed): Promise<boolean> {
  if (lastListed === null || lastListed === view.last || view.looks === 0) return false
  view.looks -= 1
  await $.clock.sleep(ROW_PAUSE_MS)
  return true
}

/** What Hoot was not told of yet, in requests to send one after the other. */
async function news($: Api, to: Connection, view: Feed | null): Promise<ViewEvent[][]> {
  const requests: ViewEvent[][] = []
  const events: ViewEvent[] = []
  if (view !== null) {
    // Again where a row came meanwhile, so that an answer goes as its row comes.
    while (view.behind || (await awaitsRow($, view))) {
      view.behind = false
      const { rows, reset, earlier } = await newRows($, view)
      if (!reset && rows.length === 0) continue
      if (reset) Object.assign(view, ROWS_ALONE)
      inBatches(rows).forEach((batch, index) => {
        const first = index === 0
        requests.push([
          { type: 'rows', rows: batch, reset: reset && first, earlier: earlier && first },
        ])
      })
      forgetWritten(rows)
    }
    // Nothing from here on waits, so that it all is from one moment.
    const { answer = null, calls: writes = [] } = written ?? {}
    const thought = mayBeNote() ? null : (written?.thought ?? null)
    const thinks = pieceOf(view.thought, thought)
    if (thinks !== null) {
      const { began, before } = thought ?? {}
      events.push({ type: 'thought', ...thinks, began, before })
    }
    const says = pieceOf(view.answer, answer)
    if (says !== null) events.push({ type: 'answer', ...says })
    const uses = writes.map(({ id, name, json }) => ({
      id,
      name,
      input: writtenInput(json),
      began: calls.get(id)?.began,
    }))
    if (view.calls !== JSON.stringify(uses)) events.push({ type: 'calls', uses })
    const unread = queued.map((message) => cut(message.text, MAX_MESSAGE))
    if (view.queued !== JSON.stringify(unread)) events.push({ type: 'queued', texts: unread })
    Object.assign(view, {
      thought: allOf(thought),
      answer: allOf(answer),
      calls: JSON.stringify(uses),
      queued: JSON.stringify(unread),
    })
  }
  const now: ViewEvent = {
    type: 'state',
    status: state.status,
    since,
    waitingFor: state.waitingFor ?? null,
    turn,
    compacting,
  }
  if (to.state !== JSON.stringify(now)) events.push(now)
  to.state = JSON.stringify(now)
  const settings = settingsNow()
  if (to.settings !== JSON.stringify(settings)) events.push(settings)
  to.settings = JSON.stringify(settings)
  // What is not a long run of rows goes with the last of them.
  if (events.length > 0) {
    const last = requests.at(-1)
    if (last === undefined) requests.push(events)
    else last.push(...events)
  }
  return requests
}

/** How long to wait before Hoot is asked or told again, once it did not answer so many times. */
function pauseAfter(failures: number): number {
  return failures < 10 ? 500 : 5_000
}

/** Hoot may not have been told of something. */
function look(): void {
  untold = true
  wake()
}

/**
 * Tells Hoot what it was not told yet, for as long as the session runs: one
 * request after the other, so that what happens during one goes with the
 * next.
 */
async function tell($: Api): Promise<void> {
  let failures = 0
  for (;;) {
    const to = connection
    if (to === null || !untold) {
      await new Promise<void>((resolve) => {
        wake = resolve
      })
      continue
    }
    untold = false
    const view = feed
    try {
      const requests = await news($, to, view)
      for (const events of requests) {
        await ask($, 'events', { connection: to.id, view: view?.view ?? null, events }, 30_000)
      }
      if (requests.at(-1)?.every((event) => WRITING.includes(event.type)) === true) {
        await $.clock.sleep(WRITING_PAUSE_MS)
      }
      if (view !== null && mayBeNote()) void $.clock.sleep(NOTE_MS).then(look)
      failures = 0
    } catch {
      // All of it anew, unless Hoot has quit (see `run`).
      Object.assign(to, { state: '', settings: '' })
      if (view !== null) Object.assign(view, { last: null, behind: true })
      untold = true
      failures += 1
      await $.clock.sleep(pauseAfter(failures))
    }
  }
}

/** The picture at `index` of those a call gave back; `null` where it is gone from the conversation, or too long. */
async function pictureOf($: Api, call: string, index: number): Promise<Picture | null> {
  const listed = await $.session.messages({ last: MAX_LISTED })
  if (!Array.isArray(listed)) return null
  const results = (listed as readonly SessionMessage[]).flatMap((row) => row.toolResults ?? [])
  const result = results.find((each) => each.tool_use_id === call)
  const found = picturesIn(result?.result)[index]
  return found === undefined || found.data.length > MAX_PICTURE ? null : found
}

/** What came before is gone from the conversation. */
function startOver(): void {
  unlisted = []
  thoughts.clear()
}

/**
 * Takes the conversation back to before one of its rows, a message of the
 * user's, as /rewind does with the conversation alone; false where it has no
 * such row. One of which nothing is left is another, as after /clear.
 */
async function rewind($: Api, before: string): Promise<boolean> {
  const id = await $.session.id()
  const listed = await $.session.messages({ id })
  const rows = Array.isArray(listed) ? (listed as readonly SessionMessage[]) : []
  const at = rows.findIndex((row) => row.handle === before)
  if (at === -1) return false
  const kept = rows.slice(0, at)
  const now = await $.session.load(at === 0 ? { messages: [] } : { id, messages: kept })
  // A hook of another plugin's may keep it as it is.
  if (now.id === undefined) return false
  const left = new Set(kept.map((row) => row.handle))
  if (at === 0) startOver()
  else unlisted = unlisted.filter(({ after }) => after === null || left.has(after))
  lastListed = kept.at(-1)?.handle ?? null
  changed()
  return true
}

/** Takes in the model the session runs now; an older Claude Code does not tell it. */
async function readModel($: Api): Promise<void> {
  try {
    const now = await $.session.model()
    if (typeof now === 'string') model = now
  } catch {
    // The model stays what it was.
  }
  look()
}

/** Whether something in the terminal holds its keys, so that the input box takes none. */
async function isAsking($: Api): Promise<boolean> {
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type
  return (await $.prompt.fill({ text: '', mode: 'append' })).isFilled === false
}

/** Has Hoot confirm what a command of its own asks before it goes on, for as long as it does. */
async function confirm($: Api): Promise<void> {
  for (;;) {
    if (picking === null) return
    await $.clock.sleep(ASKS_PAUSE_MS)
    const to = connection
    if (picking === null) return
    if (to === null || !(await isAsking($)) || picking === null) continue
    const events: ViewEvent[] = [{ type: 'confirm' }]
    await ask($, 'events', { connection: to.id, view: null, events }, 5_000)
    await $.clock.sleep(CONFIRMED_MS)
  }
}

/**
 * Has the session go on with another model, or effort level, as /model and
 * /effort do, and tells whether it does. What these say of it is left out of
 * the conversation, unless that is why it does not.
 */
async function pick($: Api, what: 'model' | 'effort', value: string): Promise<boolean> {
  const before = model
  const own = { rows: [] as string[] }
  picking = own
  void confirm($).catch(() => {})
  try {
    await $.command.run({ command: what, args: value })
  } finally {
    picking = null
  }
  await readModel($)
  const alias = value.replace(/\[[^\]]*\]$/, '').toLowerCase()
  const isPicked =
    what === 'effort' ||
    model !== before ||
    (model !== null && (model.startsWith(value) || model.toLowerCase().includes(alias)))
  if (isPicked) for (const row of own.rows) hidden.add(row)
  if (isPicked && what === 'effort') effort = value
  changed()
  return isPicked
}

/** Does what Hoot asked for, and gives what came of it; `null` where it could not be done. */
async function act($: Api, command: ViewCommand): Promise<unknown> {
  try {
    switch (command.do) {
      case 'fill':
        return {
          ...(await $.prompt.fill(
            command.cursor === undefined
              ? { text: command.text, mode: 'replace' }
              : { text: command.text, mode: 'replace', cursor: command.cursor },
          )),
          submitted,
        }
      case 'read':
        return { ...(await $.prompt.read()), submitted }
      case 'abort':
        // Another can have begun meanwhile, as of a message that waited for this one's end.
        return turn === command.turn ? await $.turn.abort({ turnId: turn }) : null
      case 'commands':
        return await $.command.list()
      case 'picture':
        return await pictureOf($, command.call, command.index)
      case 'rewind':
        return await rewind($, command.before)
      case 'pick':
        return await pick($, command.what, command.value)
      case 'compact':
        // It takes as long as an answer.
        void $.session.compact().catch(() => {})
        return true
      case 'usage':
        return await $.session.usage({ breakdown: 'summary' })
      case 'steer': {
        // Claude Code's hooks compiler rejects an event of `$` read as a value
        // rather than called, so an older Claude Code that has no `submit` is
        // not asked for it first: the call throws and `act` gives `null`.
        const result = await $.prompt.submit({ text: command.text, wait: false, asUser: true })
        return result == null || (typeof result === 'object' && !('drop' in result))
      }
    }
  } catch {
    return null
  }
}

/** Asks Hoot what to do, over and over, for as long as the session runs. */
async function run($: Api): Promise<void> {
  let reached = false
  let failures = 0
  let reply: NextRequest['reply']
  for (;;) {
    let next: NextAnswer
    try {
      const request: NextRequest = {
        connection: connection?.id ?? null,
        view: feed?.view ?? null,
        ...(reply === undefined ? {} : { reply }),
      }
      next = (await ask($, 'next', request, 60_000)) as NextAnswer
    } catch {
      // Hoot has quit or starts again, and knows nothing of the view then. One
      // that never answers cannot be reached from here.
      connection = null
      feed = null
      reply = undefined
      failures += 1
      if (!reached && failures >= 20) return
      await $.clock.sleep(pauseAfter(failures))
      continue
    }
    reached = true
    failures = 0
    reply = undefined
    if (next.stop === true) {
      connection = null
      return
    }
    if (connection?.id !== next.connection) {
      connection = { id: next.connection, state: '', settings: '' }
    }
    if ((next.view?.id ?? null) !== (feed?.view ?? null)) {
      feed =
        next.view === null
          ? null
          : {
              view: next.view.id,
              rows: next.view.rows,
              last: null,
              behind: true,
              looks: ROW_LOOKS,
              unlisted: new Set(),
              ...ROWS_ALONE,
            }
    }
    look()
    if (next.command !== undefined) {
      reply = { id: next.command.id, value: (await act($, next.command)) ?? null }
    }
  }
}

/** The socket or bridge, and the session Hoot started this Claude Code with; false for one it did not. */
async function startedByHoot($: Api): Promise<boolean> {
  socket = (await $.env.get('HOOT_SOCKET')) ?? ''
  bridgeFile = (await $.env.get('HOOT_CHAT_BRIDGE')) ?? ''
  session = (await $.env.get('HOOT_SESSION_ID')) ?? ''
  return session !== '' && (socket !== '' || bridgeFile !== '')
}

/** What Claude Code says of this plugin where it took the conversation back (see `rewind`), which the user did. */
const TAKEN_BACK = /^hoot-chat: (?:rewound|cleared) the conversation$/

/** What tells the model that something ended which went on in the background, and what that came to. */
const TASK_ENDED = '<task-notification>'

/** A row Claude Code shows but does not list, as it is told; `null` for one it does not show, or that says nothing. */
function unlistedRow({ door, uuid, message }: AppendEvent, text: string): Row | null {
  if (door === 'delivery' && message.name === 'queued_command') {
    const { text: words, at } = queued.find((entry) => text.includes(entry.text)) ?? {}
    // It is no message of the user's that may have a word in common with it.
    const isTask = text.includes(TASK_ENDED) && words?.includes(TASK_ENDED) !== true
    const said = isTask ? text : words
    return said === undefined ? null : { id: uuid, role: 'user', text: cut(said, MAX_MESSAGE), at }
  }
  if (text === '' || TAKEN_BACK.test(text.trim())) return null
  if (message.name === 'local_command') {
    return { id: uuid, role: 'user', text: cut(text, MAX_TEXT), at: Date.now() }
  }
  // Of the others some are for Claude Code itself.
  if (message.name === 'informational') {
    return { id: uuid, role: 'notice', text: cut(text, MAX_TEXT) }
  }
  return null
}

/** A row is about to join the conversation. */
function appending(event: AppendEvent): void {
  if (event.agentId !== undefined) return
  const { door, uuid, message } = event
  const content = blocksOf(event)
  const text = content.map((block) => (block.type === 'text' ? block.text : '')).join('')
  if (door === 'queue') {
    // The queue says the text of a message as it takes it, and again as it lets go of it.
    const same = queued.filter((entry) => entry.text === text)
    const taken = same.find(({ kept }) => !kept)
    if (taken !== undefined) taken.kept = true
    else queued = queued.filter((entry) => entry !== same[0])
    return
  }
  if (door === 'response') {
    if (text !== '' && written?.answer) written.answer.row = uuid
    keepThought(uuid, content)
  }
  if (['user', 'assistant'].includes(message.type)) {
    if (message.isMeta === true) return
    timeCalls(content)
    lastListed = uuid
    if (message.type === 'user' && text !== '') sentAt.set(uuid, Date.now())
    if (text.startsWith('<command-name>/clear<')) startOver()
    if (door === 'command') picking?.rows.push(uuid)
    return
  }
  const row = unlistedRow(event, text)
  if (row !== null) unlisted.push({ row, after: lastListed })
}

/** The conversation may have rows Hoot was not told of. */
function changed(): void {
  if (feed !== null) Object.assign(feed, { behind: true, looks: ROW_LOOKS })
  look()
}

export function register(on: On): void {
  on('session.start', async ($, event, next) => {
    const done = await next(event)
    if (!running && (await startedByHoot($))) {
      running = true
      enter((await $.state.get({ plugin: 'engine', key: 'mode' }))?.value)
      const initialEffort =
        (await $.env.get('CLAUDE_CODE_EFFORT_LEVEL')) || (await $.env.get('HOOT_INFO_BAR_EFFORT'))
      if (initialEffort !== undefined && initialEffort.trim() !== '') {
        effort = initialEffort.trim().toLowerCase()
      }
      await readModel($)
      void run($)
      void tell($)
    }
    return done
  })

  on('command.run', async ($, event, next) => {
    const done = await next(event)
    if (event.origin?.kind === 'composer') {
      if (event.command === 'effort') {
        const picked = event.args.trim().toLowerCase()
        if (picked !== '') {
          effort = picked
          look()
        }
      } else if (event.command === 'model') {
        void readModel($)
      }
    }
    return done
  })

  on('session.state', async (_$, event, next) => {
    if (event.status !== state.status) {
      since = Date.now()
      if (state.status === 'waiting') {
        // How long the user took to answer is not how long a call does.
        for (const call of calls.values()) if (call.ended === undefined) call.began = since
      }
    }
    state = { status: event.status, waitingFor: event.waitingFor }
    if (event.status === 'idle') {
      // Nothing waits for a turn that is not there.
      queued = []
      turn = null
    }
    look()
    return next(event)
  })

  on('session.append', async (_$, event, next) => {
    appending(event)
    const done = await next(event)
    if (event.agentId === undefined) changed()
    return done
  })

  on('prompt.submit', async (_$, event, next) => {
    if (event.origin?.kind === 'composer') {
      submitted += 1
      if (event.turnId !== undefined) {
        queued.push({ text: event.text, at: Date.now(), kept: false })
        look()
      }
    }
    return next(event)
  })

  on('state.set', { plugin: 'engine', key: 'mode' }, async (_$, event, next) => {
    enter(event.value)
    return next(event)
  })

  on('turn.start', async (_$, event, next) => {
    if (event.agentId === undefined) {
      turn = event.turnId
      spent = 0
      look()
    }
    return next(event)
  })

  on('turn.complete', async (_$, event, next) => {
    if (event.agentId === undefined && turn === event.turnId) {
      turn = null
      look()
    }
    return next(event)
  })

  on('session.compact', async (_$, event, next) => {
    if (event.agentId !== undefined) return next(event)
    compacting = true
    look()
    try {
      const done = await next(event)
      // Compaction can keep recent rows after its summary, so `after: last`
      // still finds the end of the conversation and misses the summary before it.
      if (feed !== null) feed.last = null
      changed()
      return done
    } finally {
      compacting = false
      look()
    }
  })

  on('turn.step', async function* (_$, event, next) {
    const step = next(event) as AsyncGenerator<unknown, unknown>
    if (event.agentId !== undefined) return yield* step
    if (typeof event.model === 'string' && event.model !== '') model = event.model
    if (event.effort !== undefined) effort = String(event.effort)
    // The agent goes on meanwhile, where that is done ahead.
    compacting = false
    let result: unknown
    const pieces = (async function* () {
      result = yield* step
    })()
    const own: Written = {
      doneAt: Date.now(),
      before: spent,
      thought: null,
      answer: null,
      calls: [],
    }
    written = own
    try {
      for await (const piece of pieces) {
        write(own, piece as Chunk)
        yield piece
      }
      return result
    } finally {
      // Its rows were told, or follow; what has none, as of a request that failed, is gone.
      if (written === own) written = null
      changed()
    }
  })
}
