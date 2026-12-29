import type { ChatViewAsk, ChatViewRow } from '../shared/chat-view'

/**
 * What is known of a session's conversation, which the session's terminal
 * and Hoot's chat view both show: they look at it anew each time something
 * of it changed.
 */
export class Conversation {
  /** What was said and done, the first first; only ever more of it. */
  readonly rows: ChatViewRow[] = []
  /** The answer being written, by a number of its own. */
  answer: { id: number; text: string } | null = null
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

  private turns = 0
  private answers = 0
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

  add(rows: readonly ChatViewRow[]): void {
    if (rows.length === 0) return
    for (const row of rows) this.rows.push(row)
    this.changed()
  }

  /** The agent wrote on; `null` where it begins anew, or what it wrote is among the rows. */
  write(piece: string | null): void {
    if (piece === null) this.answer = null
    else if (this.answer === null) this.answer = { id: (this.answers += 1), text: piece }
    else this.answer = { ...this.answer, text: this.answer.text + piece }
    this.changed()
  }

  /** The agent works, or is at rest again. */
  setBusy(isBusy: boolean): void {
    if (isBusy === (this.turn !== null)) return
    this.turn = isBusy ? (this.turns += 1) : null
    if (!isBusy) this.answer = null
    this.changed()
  }

  ask(ask: ChatViewAsk): void {
    this.asks = [...this.asks, ask]
    this.changed()
  }

  /** What was asked waits for no answer any more. */
  settle(id: number): void {
    this.asks = this.asks.filter((ask) => ask.id !== id)
    this.changed()
  }
}
