import type { AfterRows } from '../shared/after-rows'
import type {
  ChatViewAsk,
  ChatViewContent,
  ChatViewRow,
  ChatViewSettings,
  ChatViewToolUse,
} from '../shared/chat-view'
import type { ContextFill } from '../shared/info-bar'
import { writtenInput } from '../shared/conversation-parts'

/**
 * What is known of a session's conversation, which the session's terminal
 * and Hoot's chat view both show: they look at it anew each time something
 * of it changed.
 */
export class Conversation {
  /** What was said and done, the first first; only ever more of it, until it goes back. */
  readonly rows: ChatViewRow[] = []
  /** How many times it went back (see `goBack`). */
  wentBack = 0
  /** What the agent thinks before it goes on, or thought just now, by the id the row of that is to have. */
  thought: ChatViewContent['thought'] = null
  /** The answer being written. */
  answer: AfterRows['answer'] = null
  /** The messages the agent has yet to read. */
  waiting: readonly string[] = []
  /** What the agent asks, the first first. */
  asks: readonly ChatViewAsk[] = []
  /** The turn that runs, by a number of its own; `null` at rest. */
  turn: number | null = null
  /** How the last turn went, once one did. */
  went: 'idle' | 'done' | 'error' = 'idle'
  /** What the agent calls the conversation. */
  title = ''
  /** Whether the agent takes messages by now. */
  isOpen = false
  /** Whether the agent is writing what came before down in short, to go on from. */
  isCompacting = false
  /** Current model, effort and permission mode reported by the session. */
  settings: ChatViewSettings | null = null
  /** Latest context window fill reported by the harness. */
  context: ContextFill | null = null

  /** The calls the agent writes, by their ids, each with what it is given, in JSON. */
  private readonly writes = new Map<string, { name: string; json: string; began: number }>()
  private turns = 0
  private thoughts = 0
  private answers = 0
  /** When the calls that run began, by their ids; those that ran while the user was asked something, once they had answered. */
  private readonly began = new Map<string, number>()
  private isTold = true
  private readonly listeners: (() => void)[] = []

  /** Has `look` run after each change, once for all there were at once. */
  onChange(look: () => void): void {
    this.listeners.push(look)
  }

  /** Something of it changed. */
  changed(): void {
    if (!this.isTold) return
    this.isTold = false
    setImmediate(() => {
      this.isTold = true
      for (const look of this.listeners) look()
    })
  }

  /** The calls being written, each with what of it is written so far. */
  get calls(): ChatViewToolUse[] {
    return [...this.writes]
      .filter(([, { name }]) => name !== '')
      .map(([id, { name, json, began }]) => ({ id, name, input: writtenInput(json), began }))
  }

  add(rows: readonly ChatViewRow[]): void {
    if (rows.length === 0) return
    // At rest it takes in what happened before.
    for (const row of rows) this.rows.push(this.turn === null ? row : this.timed(row))
    this.changed()
  }

  /** It is what it was before a message: that and all after it is gone. */
  goBack(before: string): void {
    const at = this.rows.findIndex(({ id }) => id === before)
    if (at !== -1) this.rows.splice(at)
    this.wentBack += 1
    this.isCompacting = false
    this.changed()
  }

  /**
   * A row of what happens now, with that as when what it tells of was done.
   * What was seen being written began with that, and goes by the same id.
   */
  private timed(row: ChatViewRow): ChatViewRow {
    const now = Date.now()
    if (row.role === 'thought' && this.thought !== null) {
      const { text: _text, ...known } = this.thought
      return { ...row, ended: now, ...known }
    }
    const uses = row.uses?.map((use) => {
      const began = this.writes.get(use.id)?.began ?? now
      this.writes.delete(use.id)
      this.began.set(use.id, began)
      return { ...use, began }
    })
    return {
      ...row,
      ...(uses && { uses }),
      ...(row.results && {
        results: row.results.map((result) => {
          const began = this.began.get(result.id)
          this.began.delete(result.id)
          return began === undefined ? result : { ...result, began, ended: now }
        }),
      }),
    }
  }

  /** The agent thinks on. */
  think(piece: string): void {
    const { ended, ...before } = this.thought ?? {
      id: `thought:${(this.thoughts += 1)}`,
      text: '',
      began: Date.now(),
    }
    // It did something else in between.
    const between = ended === undefined ? '' : '\n\n'
    this.thought = { ...before, text: before.text + between + piece }
    this.changed()
  }

  /** The agent writes on. */
  write(piece: string): void {
    this.hasThought()
    this.answer =
      this.answer === null
        ? { key: `answer:${(this.answers += 1)}`, text: piece }
        : { ...this.answer, text: this.answer.text + piece }
    this.changed()
  }

  /** The agent writes on what it calls a tool with. */
  call(id: string, name: string | undefined, piece: string): void {
    this.hasThought()
    const before = this.writes.get(id) ?? { name: '', json: '', began: Date.now() }
    this.writes.set(id, { ...before, name: name ?? before.name, json: before.json + piece })
    this.changed()
  }

  private hasThought(): void {
    if (this.thought !== null) this.thought = { ended: Date.now(), ...this.thought }
  }

  /** What the agent thought and wrote is among the rows, or came to nothing. */
  hasWritten(): void {
    this.thought = null
    this.answer = null
    this.changed()
  }

  /** So is what it called, or came to nothing: it writes anew, or no more. */
  writeAnew(): void {
    this.writes.clear()
    this.hasWritten()
  }

  /** The agent works, or is at rest again. */
  setBusy(isBusy: boolean): void {
    if (isBusy === (this.turn !== null)) return
    this.turn = isBusy ? (this.turns += 1) : null
    this.isCompacting = false
    if (isBusy) this.changed()
    else this.writeAnew()
  }

  ask(ask: ChatViewAsk): void {
    this.asks = [...this.asks, ask]
    this.changed()
  }

  /** What was asked waits for no answer any more. */
  settle(id: number): void {
    this.asks = this.asks.filter((ask) => ask.id !== id)
    // How long the user took to answer is not how long a call does.
    if (this.asks.length === 0) {
      for (const call of this.began.keys()) this.began.set(call, Date.now())
    }
    this.changed()
  }
}
