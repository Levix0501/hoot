import { PassThrough } from 'node:stream'
import readline, { type Interface, type Key } from 'node:readline'
import type { AskCard, ChatViewAsk, ChatViewItem, ChatViewRow, ToolPart } from '../shared/chat-view'
import type { AcpWords } from '../shared/acp-session'
import { deepSeekAskCard, deepSeekItems } from '../shared/deepseek-conversation'
import { firstLine, perFile, plain } from '../shared/conversation-parts'
import type { Conversation } from './conversation'
import type { Session } from './session'

/** How an ACP agent's rows and asks are formatted for the fallback terminal view. */
export interface TerminalReader {
  items(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[]
  askCard(ask: ChatViewAsk): AskCard
}

const DEFAULT_READER: TerminalReader = {
  items: deepSeekItems,
  askCard: deepSeekAskCard,
}

/** What stands for a line break in what the user writes, which is one line to the terminal. */
const LINE_BREAK = '⏎'
/** How many rows of a conversation gone on with are shown of what came before. */
const ROWS_BEFORE = 200
/** How many lines are shown of what a call that failed gave back. */
const FAILED_LINES = 5
/** Takes all there is away, with what was scrolled out of sight. */
const CLEAR = '\x1b[H\x1b[2J\x1b[3J'
/** Within how long a second Ctrl+C ends the session. */
const TWICE_MS = 1_000

/** A text as it can be written to the terminal: nothing in it is taken for more than that. */
function safe(text: string): string {
  // oxlint-disable-next-line no-control-regex
  return plain(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '')
}

function dim(text: string): string {
  return `\x1b[2m${safe(text)}\x1b[22m`
}

function bold(text: string): string {
  return `\x1b[1m${safe(text)}\x1b[22m`
}

/** The lines of a text, each after `sign`; none for one without any. */
function signed(sign: string, text: string): string[] {
  return text === '' ? [] : text.split('\n').map((line) => `${sign} ${line}`)
}

/** What there is to see of a call, as lines. */
function partText(part: ToolPart): string {
  switch (part.kind) {
    case 'edit':
      return [...signed('-', part.before), ...signed('+', part.after)].join('\n')
    case 'patch':
      return part.patch
    case 'input':
      return JSON.stringify(part.input, null, 2)
    case 'todos':
      return part.todos.map(({ text }) => `- ${text}`).join('\n')
    case 'pages':
      return part.pages.map(({ title, address }) => `${title} ${address}`).join('\n')
    default:
      return part.text
  }
}

/**
 * The session's terminal, for an agent that has none of its own: what is
 * said and done, one under the other, and below it the line the user writes
 * in, which also answers what the agent asks. It takes a text pasted, as
 * Hoot puts one in, and a return after it, as any agent's does.
 */
export class Terminal {
  private readonly line: Interface
  private prompt = ''
  /** The first of the conversation's rows it shows, and the first it has yet to show; `Infinity` for none so far. */
  private from = Infinity
  private next = Infinity
  /** How many times the conversation had gone back by then. */
  private wentBack = 0
  /** What it asks the user now, with the answers they gave of it so far. */
  private asking: { ask: ChatViewAsk; card: AskCard; answers: Record<string, string> } | null = null
  /** What is being pasted. */
  private pasted: string[] | null = null
  private stoppedAt = 0

  constructor(
    private readonly conversation: Conversation,
    private readonly session: Session,
    private readonly words: AcpWords,
    private readonly tty: Pick<NodeJS.Process, 'stdin' | 'stdout'> = process,
    private readonly reader: TerminalReader = DEFAULT_READER,
  ) {
    const { stdin, stdout } = tty
    // The keys come from `press`, which knows of a paste and takes some for itself.
    this.line = readline.createInterface({
      input: new PassThrough(),
      output: stdout,
      terminal: true,
      prompt: '',
    })
    if (stdin.isTTY) stdin.setRawMode(true)
    // An Escape by itself is told from the start of another key by what follows, or does not.
    readline.emitKeypressEvents(stdin, { escapeCodeTimeout: 50 } as unknown as Interface)
    stdin.on('keypress', (text: string | undefined, key: Key) => this.press(text, key))
    // Takes pastes as such.
    stdout.write('\x1b[?2004h')
    conversation.onChange(() => this.look())
    this.look()
  }

  /** What the user is writing. */
  get text(): string {
    return this.line.line.replaceAll(LINE_BREAK, '\n')
  }

  set text(text: string) {
    this.line.write(null, { ctrl: true, name: 'e' })
    this.line.write(null, { ctrl: true, name: 'u' })
    this.type(text)
  }

  /** Leaves the terminal as it was, with this as its last words. */
  end(words = ''): void {
    this.erase()
    this.tty.stdout.write(`\x1b[?2004l${words === '' ? '' : `${safe(words)}\n`}`)
  }

  private type(text: string): void {
    const line = safe(text.replace(/\r\n?/g, '\n')).replace(/\t/g, '  ')
    if (line !== '') this.line.write(line.replaceAll('\n', LINE_BREAK))
  }

  private press(text: string | undefined, key: Key): void {
    if (key.name === 'paste-start') this.pasted = []
    else if (key.name === 'paste-end') {
      const { pasted } = this
      this.pasted = null
      this.type((pasted ?? []).join(''))
    } else if (this.pasted !== null) this.pasted.push(key.sequence ?? text ?? '')
    else if (key.ctrl && key.name === 'c') this.interrupt()
    else if (key.ctrl && key.name === 'd' && this.line.line === '') this.session.quit()
    else if (key.name === 'escape') void this.stop()
    else if (key.name === 'enter' || (key.name === 'return' && key.meta)) this.type('\n')
    else if (key.name === 'return') this.submit()
    // Would stop this process, or complete nothing.
    else if ((key.ctrl && key.name === 'z') || key.name === 'tab') return
    else this.line.write(text as string, key)
  }

  private interrupt(): void {
    const now = Date.now()
    if (this.conversation.turn !== null) void this.stop()
    else if (this.line.line !== '') this.text = ''
    else if (now - this.stoppedAt < TWICE_MS) return this.session.quit()
    this.stoppedAt = now
  }

  /** Stops the turn that runs; what the agent had yet to read is there to be sent again. */
  private async stop(): Promise<void> {
    if (this.conversation.turn === null) return
    const unread = await this.session.stop()
    if (unread.length > 0) this.text = [...unread, this.text].filter(Boolean).join('\n\n')
  }

  private submit(): void {
    const { text } = this
    if (text.trim() === '') return
    if (this.asking !== null) {
      if (this.answer(text.trim())) this.text = ''
      return
    }
    ;(this.line as unknown as { history: string[] }).history.unshift(this.line.line)
    this.text = ''
    void this.session.send(text.trim())
  }

  /** Takes an answer to what is asked, and tells whether it is one. */
  private answer(words: string): boolean {
    const { ask, card, answers } = this.asking!
    if (card.kind === 'questions') {
      const { question, options, several } = card.questions[Object.keys(answers).length]!
      const numbers = words.split(/[\s,]+/).map((number) => options[Number(number) - 1]?.label)
      const picked =
        numbers.every((label) => label !== undefined) && (several || numbers.length === 1)
      answers[question] = picked ? numbers.join(', ') : words
      if (Object.keys(answers).length < card.questions.length) this.show(this.question())
      else this.session.answer(ask, { allow: true, answers })
      return true
    }
    if (/^(?:1|y|yes)$/i.test(words)) this.session.answer(ask, { allow: true })
    else if (/^(?:2|n|no)$/i.test(words)) this.session.answer(ask, { allow: false })
    else if (card.kind === 'plan') this.session.changePlan(ask, words)
    else return false
    return true
  }

  /** Takes the line the user writes in away, for something to be shown in its place. */
  private erase(): void {
    const { stdout } = this.tty
    readline.moveCursor(stdout, 0, -this.line.getCursorPos().rows)
    readline.cursorTo(stdout, 0)
    readline.clearScreenDown(stdout)
  }

  /** Shows a text above the line the user writes in. */
  private show(text: string): void {
    this.erase()
    this.tty.stdout.write(text)
    this.line.setPrompt(this.prompt)
    // It draws the line anew where the cursor is, and not where it was.
    ;(this.line as unknown as { prevRows: number }).prevRows = 0
    this.line.prompt(true)
  }

  private look(): void {
    const { rows, wentBack, asks, isOpen } = this.conversation
    let text = ''
    if (this.wentBack !== wentBack) {
      this.wentBack = wentBack
      // It shows what is left anew, and what is asked.
      text = CLEAR
      this.next = Infinity
      this.asking = null
    }
    if (isOpen) {
      if (this.next === Infinity) {
        this.from = Math.min(this.from, Math.max(0, rows.length - ROWS_BEFORE))
        this.next = this.from
      }
      text += rows
        .slice(this.next)
        .map((row) => this.rowText(row))
        .join('')
      this.next = rows.length
    }
    const [ask] = asks
    if (ask?.id !== this.asking?.ask.id) {
      this.asking = ask === undefined ? null : { ask, card: this.reader.askCard(ask), answers: {} }
      if (this.asking !== null) text += this.askText(this.asking.card)
    }
    const prompt = this.promptText()
    if (text === '' && prompt === this.prompt) return
    this.prompt = prompt
    this.show(text)
  }

  private rowText(row: ChatViewRow): string {
    const text = safe(row.text).trimEnd()
    switch (row.role) {
      case 'user': {
        const failed = (row.results ?? []).filter(({ isError }) => isError)
        const errors = failed.map(
          (result) => `${dim(result.text.trim().split('\n').slice(0, FAILED_LINES).join('\n'))}\n`,
        )
        return `${text === '' ? '' : `\n${bold(`> ${text}`)}\n`}${errors.join('')}`
      }
      case 'assistant': {
        const calls = this.reader.items([row], true).flatMap((item) => {
          if (item.kind === 'plan') return [{ name: 'Plan', subject: firstLine(item.text) }]
          if (item.kind === 'questions') {
            return item.questions.map(({ question }) => ({
              name: 'Question',
              subject: firstLine(question),
            }))
          }
          return item.kind === 'calls' ? item.calls.flatMap(perFile) : []
        })
        const lines = calls.map(({ name, subject }) => `• ${safe(name)} ${dim(subject)}\n`)
        return `${text === '' ? '' : `\n${text}\n\n`}${lines.join('')}`
      }
      case 'stopped':
        return `${dim(this.words.stopped)}\n`
      case 'compacted':
        return `${dim(this.words.compacted)}\n`
      case 'notice':
        return `${dim(text)}\n`
      case 'output':
        return `${text}\n`
      case 'thought':
      case 'ended':
        return ''
    }
  }

  private askText(card: AskCard): string {
    switch (card.kind) {
      case 'plan':
        return `\n${safe(card.plan ?? '')}\n\n`
      case 'questions':
        return this.question()
      case 'approval':
        return card.calls
          .map(({ name, subject, parts }) => {
            const said = parts
              .flatMap((part) => [
                ...(part.kind === 'command' && part.purpose ? [`# ${part.purpose}`] : []),
                partText(part),
              ])
              .map(safe)
              .filter((part) => part !== subject)
            return `\n${bold(name)} ${safe(subject)}\n${said.map((part) => `${part}\n`).join('')}`
          })
          .join('')
    }
  }

  /** The question to answer next. */
  private question(): string {
    const { card, answers } = this.asking!
    if (card.kind !== 'questions') return ''
    const { question, options, current } = card.questions[Object.keys(answers).length]!
    const lines = options.map(({ label, description }, index) => {
      const name = label === current ? bold(label) : safe(label)
      return `  ${index + 1}. ${name} ${dim(description)}\n`
    })
    return `\n${bold(question)}\n${lines.join('')}`
  }

  private promptText(): string {
    const { conversation, words } = this
    const card = this.asking?.card
    const lines = conversation.waiting.map((text) => dim(`> ${firstLine(text)}`))
    if (!conversation.isOpen) lines.push(dim(`${words.starting}…`))
    else if (card?.kind === 'approval') lines.push(`1. ${words.allow}  2. ${words.deny}`)
    else if (card?.kind === 'plan') lines.push(`1. ${words.approvePlan}  2. ${words.keepPlanning}`)
    else if (card === undefined && conversation.turn !== null) lines.push(dim(`${words.working}…`))
    return [...lines, '> '].join('\n')
  }
}
