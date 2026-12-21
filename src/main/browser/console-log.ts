import { STATUS_CODES } from 'node:http'
import { CONSOLE_LEVELS, type ConsoleLevel, type HootConsoleMessage } from '../../shared/hoot-cli'

/**
 * The most messages a page's log keeps of its errors and warnings, and as
 * many of its other messages: a page that logs much does not push its
 * errors out. The oldest go first.
 */
export const KEPT_MESSAGES = 500

/** The longest message kept, in UTF-16 code units: a longer one is cut, with an ellipsis. */
export const MESSAGE_LENGTH = 2_000

/** The levels a log lists unless asked for every message. */
const PROBLEMS: readonly ConsoleLevel[] = ['error', 'warning']

interface Entry extends HootConsoleMessage {
  /** Its place among every message the log took. */
  order: number
}

/**
 * What a browser tab's page logged since it loaded, as Chrome's console
 * shows it: a message logged again right after itself, from the same place,
 * counts once more rather than again.
 */
export class ConsoleLog {
  private problems: Entry[] = []
  private others: Entry[] = []
  /** How many errors and warnings, and how many other messages, went for newer ones. */
  private gone = { problems: 0, others: 0 }
  private last: Entry | null = null
  private taken = 0

  add(level: ConsoleLevel, message: string, source: string | null): void {
    const text =
      message.length > MESSAGE_LENGTH ? `${message.slice(0, MESSAGE_LENGTH - 1)}…` : message
    const { last } = this
    if (last !== null && last.level === level && last.text === text && last.source === source) {
      last.count += 1
      return
    }
    const entry: Entry = { level, text, source, count: 1, order: this.taken++ }
    this.last = entry
    const problem = PROBLEMS.includes(level)
    const entries = problem ? this.problems : this.others
    entries.push(entry)
    if (entries.length > KEPT_MESSAGES) {
      entries.shift()
      if (problem) this.gone.problems += 1
      else this.gone.others += 1
    }
  }

  /** Forgets every message, as the page loads again. */
  clear(): void {
    this.problems = []
    this.others = []
    this.gone = { problems: 0, others: 0 }
    this.last = null
  }

  /**
   * The last `limit` messages, oldest first: errors and warnings, or with
   * `all` every message; and how many earlier ones of those are left out,
   * kept or not.
   */
  list(all: boolean, limit: number): { messages: HootConsoleMessage[]; earlier: number } {
    const entries = all
      ? [...this.problems, ...this.others].toSorted((a, b) => a.order - b.order)
      : this.problems
    const listed = entries.slice(Math.max(0, entries.length - limit))
    const gone = this.gone.problems + (all ? this.gone.others : 0)
    return {
      messages: listed.map(({ level, text, source, count }) => ({ level, text, source, count })),
      earlier: gone + entries.length - listed.length,
    }
  }
}

/** A level of a message as Electron gives it, or `null` for one it does not name. */
export function consoleLevel(level: unknown): ConsoleLevel | null {
  return CONSOLE_LEVELS.find((candidate) => candidate === level) ?? null
}

/** Where a page logged a message: the script's address, and the line when it is given. */
export function messageSource(script: string, line: number): string | null {
  if (script === '') return null
  return line > 0 ? `${script}:${line}` : script
}

/** What Chrome's console says of a resource the server answered with an error status. */
export function failedResponseText(statusCode: number): string {
  const reason = STATUS_CODES[statusCode]
  return (
    `Failed to load resource: the server responded with a status of ${statusCode}` +
    (reason === undefined ? '' : ` (${reason})`)
  )
}

/** What Chrome's console says of a resource that could not load, by Chromium's error, such as `net::ERR_CONNECTION_REFUSED`. */
export function failedRequestText(error: string): string {
  return `Failed to load resource: ${error}`
}
