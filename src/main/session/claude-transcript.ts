import fs from 'node:fs/promises'
import { SHORT_TURN_MS, type ChatViewRow } from '../../shared/chat-view'

// What Claude Code keeps of a conversation in its transcript, but does not
// list for a plugin. Hoot's (see
// resources/claude-code-chat-plugin/hooks/chat-view.ts) sees all of it as it
// happens, and so knows none of what was before its session went on with the
// conversation.

/** How much of a transcript is read at once, and at most: it can have hundreds of megabytes. */
const PART_BYTES = 4 * 1024 * 1024
const MOST_BYTES = 128 * 1024 * 1024

/** A part of what a row says, as far as it is read here. */
interface Block {
  type?: string
  text?: string
  thinking?: string
  signature?: string
  id?: string
  tool_use_id?: string
}

/** A line of a transcript, likewise. */
interface Line {
  type?: string
  subtype?: string
  uuid?: string
  timestamp?: string
  /** Of what is for Claude Code itself, and of what a subagent does. */
  isMeta?: boolean
  isSidechain?: boolean
  /** Set on the user row that summarizes what came before a compaction. */
  isCompactSummary?: boolean
  compactMetadata?: {
    preservedSegment?: { anchorUuid?: string }
    preservedMessages?: { anchorUuid?: string }
  }
  message?: { content?: string | Block[] }
  /** How long the model wrote what it gave a call. */
  toolInputStreamMs?: number
  /** Who allowed a call: `config` where nobody had to be asked. */
  permissionDecision?: { source?: string }
  /** The call that begins to run. */
  toolUseId?: string
  /** How long a turn took. */
  durationMs?: number
  content?: string
  attachment?: { type?: string; commandMode?: string; prompt?: string | Block[] }
  /** What the model is told of an attachment. */
  rendered?: { content?: string }[]
}

/** The lines of a file, from the last on, as far as Hoot reads it. */
async function* linesFromEnd(file: string): AsyncGenerator<Buffer> {
  const handle = await fs.open(file, 'r')
  try {
    let { size: from } = await handle.stat()
    const least = Math.max(0, from - MOST_BYTES)
    let rest: Buffer = Buffer.alloc(0)
    while (from > least) {
      const part = Buffer.alloc(Math.min(PART_BYTES, from - least))
      from -= part.length
      await handle.read(part, 0, part.length, from)
      rest = Buffer.concat([part, rest])
      for (let end = rest.lastIndexOf(10); end !== -1; end = rest.lastIndexOf(10)) {
        yield rest.subarray(end + 1)
        rest = rest.subarray(0, end)
      }
    }
    if (from === 0) yield rest
  } finally {
    await handle.close()
  }
}

/** A line, where it is whole: the last one can be written yet. */
function parsed(line: Buffer): Line {
  try {
    return (JSON.parse(line.toString()) as Line | null) ?? {}
  } catch {
    return {}
  }
}

function textOf(said: string | Block[] = ''): string {
  return typeof said === 'string' ? said : said.map(({ text = '' }) => text).join('')
}

/** What the model thought, empty where Claude Code does not tell; `null` for a line of anything else. */
function thoughtOf({ message }: Line): string | null {
  const blocks = Array.isArray(message?.content) ? message.content : []
  if (blocks.length === 0 || blocks.some(({ type }) => type !== 'thinking')) return null
  return blocks.map(({ thinking = '' }) => thinking).join('\n\n')
}

/** Whether what the model thought is a note to the user, by what signs it (see `isNote` in the plugin). */
function isNote({ message }: Line): boolean {
  const [{ signature = '' } = {}] = Array.isArray(message?.content) ? message.content : []
  return Buffer.from(signature.slice(0, 64), 'base64').includes('narration')
}

/** What Claude Code says of Hoot's plugin where that took the conversation back (see `rewind` there). */
const TAKEN_BACK = /^hoot-chat: (?:rewound|cleared) the conversation$/

/** A row that Claude Code shows but does not list, or how long a turn took, as the window has that; `null` for any other line. */
function unlistedRow(line: Line, at: number): ChatViewRow | null {
  const { uuid: id = '', content = '', attachment, rendered, durationMs = 0 } = line
  switch (line.subtype ?? attachment?.type) {
    case 'queued_command': {
      // A message the turn read as it ran, or what the model alone is told of something in the background.
      const isMessage = attachment?.commandMode === 'prompt'
      const text = isMessage ? textOf(attachment?.prompt) : (rendered?.[0]?.content ?? '')
      return text === '' ? null : { id, role: 'user', text, at }
    }
    case 'local_command':
      return content === '' ? null : { id, role: 'user', text: content, at }
    case 'informational':
      return content === '' || TAKEN_BACK.test(content.trim())
        ? null
        : { id, role: 'notice', text: content }
    case 'turn_duration':
      return durationMs < SHORT_TURN_MS
        ? null
        : { id: `ended:${id}`, role: 'ended', text: '', took: durationMs }
    default:
      return null
  }
}

/** What the end of a transcript has of a conversation that is not listed. */
export class ClaudeTranscript {
  /** When the rows of the user's side came, as the messages were sent. */
  private readonly sent = new Map<string, number>()
  /** When calls began and were done, by the same measure as the plugin's. */
  private readonly calls = new Map<string, { began: number; ended: number }>()
  /** What the model thought, and its notes to the user, by the rows that are listed without a word of them. */
  private readonly thoughts = new Map<string, ChatViewRow>()
  /** The one read last, until the line before it is, which tells when it began. */
  private lastThought: ChatViewRow | null = null
  /** What is not listed at all, by the listed row it came after. */
  private readonly unlisted = new Map<string, ChatViewRow[]>()
  /** The rows of that which were told with the listed ones. */
  private readonly told = new Set<string>()
  /** Chronological rank of each transcript line (earlier lines have smaller ranks). */
  private readonly order = new Map<string, number>()
  private seen = 0
  /** Ids of compact summary rows, which Claude Code may list before the rows it preserved. */
  private readonly compactions = new Set<string>()
  /** What was read of the lines after the one to read next: when calls ran, what came of them, and what is not listed. */
  private readonly started = new Map<string, number>()
  private readonly results = new Map<string, { at: number; isAsked: boolean }>()
  private later: ChatViewRow[] = []

  /** Reads as much of it as has `rows`, which a conversation is told from. */
  static async read(file: string, rows: readonly ChatViewRow[]): Promise<ClaudeTranscript> {
    const transcript = new ClaudeTranscript()
    const listed = rows.filter(({ role }) => role === 'user' || role === 'assistant')
    const sought = new Set(listed.map(({ id }) => id))
    if (sought.size === 0) return transcript
    try {
      for await (const line of linesFromEnd(file)) {
        sought.delete(transcript.take(parsed(line)))
        if (sought.size === 0 && transcript.lastThought === null) break
      }
    } catch (error) {
      // There is none before Claude Code has something to write in it.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error('Could not read a transcript of Claude Code:', error)
      }
    }
    return transcript
  }

  /** `rows` as the plugin would tell them had it been there all along: those told next, one time after the other. */
  complete(rows: readonly ChatViewRow[]): ChatViewRow[] {
    const ids = new Set(rows.map(({ id }) => id))
    // Claude Code puts preserved tail rows after the compact summary in its
    // active message list; restore each summary after the last earlier row it kept.
    const deferred = new Map<number, ChatViewRow[]>()
    const moved = new Set<number>()
    if (this.compactions.size > 0) {
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i]!
        if (!this.compactions.has(row.id)) continue
        const rank = this.order.get(row.id)
        if (rank === undefined) continue
        let target = -1
        for (let j = i + 1; j < rows.length; j += 1) {
          const other = this.order.get(rows[j]!.id)
          if (other !== undefined && other < rank) target = j
        }
        if (target === -1) continue
        moved.add(i)
        const list = deferred.get(target)
        if (list === undefined) deferred.set(target, [row])
        else list.push(row)
      }
      for (const list of deferred.values()) {
        if (list.length > 1) {
          list.sort((a, b) => (this.order.get(a.id) ?? 0) - (this.order.get(b.id) ?? 0))
        }
      }
    }
    const expand = (row: ChatViewRow): ChatViewRow[] => {
      if (this.told.has(row.id)) return []
      const { uses, role, text, at = this.sent.get(row.id) } = row
      const others = (this.unlisted.get(row.id) ?? []).filter(({ id }) => !ids.has(id))
      for (const { id } of others) this.told.add(id)
      const known = {
        ...row,
        ...(role === 'user' && text !== '' && at !== undefined && { at }),
        ...(uses && { uses: uses.map((use) => ({ ...this.calls.get(use.id), ...use })) }),
      }
      return [(role === 'assistant' && this.thoughts.get(row.id)) || known, ...others]
    }
    return rows.flatMap((row, index) => {
      if (moved.has(index)) return []
      const after = deferred.get(index)
      return after === undefined ? expand(row) : [...expand(row), ...after.flatMap(expand)]
    })
  }

  /** Takes in the line before the one taken in last, and gives the id of the row it is; empty for none. */
  private take(line: Line): string {
    const { type, uuid = '', toolUseId = '' } = line
    const at = Date.parse(line.timestamp ?? '')
    if (line.isSidechain === true || Number.isNaN(at)) return ''
    if (type === 'user' || type === 'assistant') this.takeThought(line, uuid, at)
    if (line.isMeta === true) return ''
    if (uuid !== '' && !this.order.has(uuid)) this.order.set(uuid, -(this.seen += 1))
    if (line.isCompactSummary === true && uuid !== '') this.compactions.add(uuid)
    if (type === 'call-started') this.started.set(toolUseId, at)
    else if (type === 'user' || type === 'assistant') this.takeListed(line, uuid, at)
    else {
      if (line.subtype === 'compact_boundary') {
        const anchor =
          line.compactMetadata?.preservedSegment?.anchorUuid ??
          line.compactMetadata?.preservedMessages?.anchorUuid
        if (anchor) this.compactions.add(anchor)
      }
      const row = unlistedRow(line, at)
      if (row !== null) this.later.unshift(row)
    }
    return uuid
  }

  private takeListed(line: Line, uuid: string, at: number): void {
    if (this.later.length > 0) this.unlisted.set(uuid, this.later)
    this.later = []
    if (line.type === 'user') this.sent.set(uuid, at)
    const { message, permissionDecision: allowed, toolInputStreamMs = 0 } = line
    const blocks = Array.isArray(message?.content) ? message.content : []
    for (const { type, id = '', tool_use_id: call = '' } of blocks) {
      if (type === 'tool_result' && allowed !== undefined) {
        this.results.set(call, { at, isAsked: allowed.source !== 'config' })
      }
      const result = type === 'tool_use' ? this.results.get(id) : undefined
      if (result === undefined) continue
      // It begins as the model starts to write it, or, where the user was asked, once they had answered.
      const began = result.isAsked ? this.started.get(id) : at - toolInputStreamMs
      if (began !== undefined) this.calls.set(id, { began, ended: result.at })
    }
  }

  /**
   * What the model thought began once what came before it was there, as in the
   * terminal: how long Claude Code says it thought leaves out how long the
   * model took to begin.
   */
  private takeThought(line: Line, uuid: string, at: number): void {
    const text = thoughtOf(line)
    // One it does not tell is part of the next.
    if (text?.trim() === '') return
    if (this.lastThought !== null) this.lastThought.began = at
    this.lastThought = null
    if (text === null) return
    if (isNote(line)) this.thoughts.set(uuid, { id: uuid, role: 'assistant', text })
    else {
      this.lastThought = { id: uuid, role: 'thought', text, ended: at }
      this.thoughts.set(uuid, this.lastThought)
    }
  }
}
