/**
 * What an agent warns the user of in its terminal alone: a setting that has
 * no effect, a hook that failed, a request it is about to try again. Claude
 * Code, OpenCode and Pi tell nothing that runs in them, or beside them, of
 * it, so the chat of their sessions has it from the terminal. There it is
 * told by how it is drawn, as the user tells it: by its mark, its color and
 * its place. What it says does not matter, so that what a later version of
 * the agent warns of shows as well.
 *
 * How much the model wrote, Claude Code says there alone too; while it
 * thinks to itself, nothing else tells that it goes on. So it does with the
 * modes the user can have it go by its plan in, which depend on their
 * account and on how the session was started.
 */
import type { IBufferCell, IBufferLine, IMarker, Terminal } from '@xterm/xterm'
import type { ChatViewNotice, ChatViewTool, PlanMode } from '../../shared/chat-view'

type Level = ChatViewNotice['level']

/** How far a color has to be from grey to say something. */
const COLORED = 40
/** What red, green and blue can be in the cube that 216 of the 256 colors make. */
const CUBE = [0, 95, 135, 175, 215, 255]

/**
 * What the color of a character says: yellow warns, and red is for what went
 * wrong, in whichever shade the agent's theme has them.
 */
function levelOf(cell: IBufferCell): Level | null {
  const color = cell.getFgColor()
  let parts = [(color >> 16) & 255, (color >> 8) & 255, color & 255]
  if (cell.isFgPalette()) {
    if (color < 16) return color % 8 === 3 ? 'warning' : color % 8 === 1 ? 'error' : null
    if (color > 231) return null
    parts = [36, 6, 1].map((step) => CUBE[Math.floor((color - 16) / step) % 6]!)
  } else if (!cell.isFgRGB()) return null
  const [red, green, blue] = parts as [number, number, number]
  const most = Math.max(red, green, blue)
  const range = most - Math.min(red, green, blue)
  if (range < COLORED || most === blue) return null
  const hue = most === red ? ((green - blue) / range) * 60 : 120 + ((blue - red) / range) * 60
  if (hue >= 25 && hue <= 70) return 'warning'
  return hue >= -25 && hue <= 12 ? 'error' : null
}

/** What is in a row, in its column, with what its color says. */
interface Cell {
  x: number
  chars: string
  level: Level | null
}

const isBlank = (cell: Cell | undefined) => cell === undefined || cell.chars.trim() === ''

const textOf = (cells: readonly Cell[]) => cells.map(({ chars }) => chars).join('')

/** `cells` without the spaces around them. */
function trimmed(cells: readonly Cell[]): Cell[] {
  const from = cells.findIndex((cell) => !isBlank(cell))
  return from === -1 ? [] : cells.slice(from, cells.findLastIndex((cell) => !isBlank(cell)) + 1)
}

/** A row of a terminal. */
class Row {
  /** What it says, without the spaces after it. */
  readonly text: string
  /** The column that starts in; -1 where it says nothing. */
  readonly start: number
  private readonly line: IBufferLine

  constructor(line: IBufferLine) {
    this.line = line
    this.text = line.translateToString(true).trimEnd()
    this.start = this.text.search(/\S/)
  }

  /** What it says from a column on, without the spaces around it. */
  cells(from = 0): Cell[] {
    const cells: Cell[] = []
    for (let x = from; x < this.line.length; x += 1) {
      const cell = this.line.getCell(x)!
      // Not the other half of a wide one.
      if (cell.getWidth() > 0)
        cells.push({ x, chars: cell.getChars() || ' ', level: levelOf(cell) })
    }
    return trimmed(cells)
  }

  /** What the color it starts in says. */
  get level(): Level | null {
    return this.start === -1 ? null : levelOf(this.line.getCell(this.start)!)
  }

  /** Whether all of it is on a background of its own. */
  get isRaised(): boolean {
    return this.isOnBackground(0) && this.isOnBackground(this.line.length - 1)
  }

  /** Whether there is something in its middle, on a background of its own, that lies over it. */
  get isCovered(): boolean {
    const { length } = this.line
    let from = 0
    while (from < length && !this.isOnBackground(from)) from += 1
    let to = length - 1
    while (to > from && !this.isOnBackground(to)) to -= 1
    return from > 0 && from < to && Math.abs(from + to + 1 - length) <= 2
  }

  private isOnBackground(x: number): boolean {
    return this.line.getCell(x)?.isBgDefault() === false
  }
}

/** How many columns may be free at the end of a row in which the next word had no room. */
const SPARE = 5

/**
 * What is between two rows of a text: a line break where the first had room
 * for the next word, with as many spaces after it as the second is in from
 * `left`; else the text went on there, in the middle of a word where that is
 * longer than a row.
 */
function between(row: Cell[], next: Cell[], left: number, columns: number): string {
  const end = row.at(-1)!.x + 1
  const word = /^\S*/.exec(textOf(next))![0].length
  if (end + 1 + word <= columns - SPARE) return `\n${' '.repeat(Math.max(next[0]!.x - left, 0))}`
  return end >= columns - SPARE && !row.some(isBlank) ? '' : ' '
}

/** A text that takes these rows of a terminal of so many columns, as one. */
function joined(rows: readonly Cell[][], columns: number): Cell[] {
  const lines = rows.filter((row) => row.length > 0)
  return lines.flatMap((line, index) => {
    if (index === 0) return line
    const chars = between(lines[index - 1]!, line, lines[0]![0]!.x, columns)
    return chars === '' ? line : [{ x: line[0]!.x, chars, level: null }, ...line]
  })
}

/** The notice these rows are: its text, in the color it starts with, and what follows in others. */
function noticeOf(rows: readonly Cell[][], columns: number): ChatViewNotice {
  const all = joined(rows, columns)
  const level = all[0]?.level ?? null
  const other = all.findIndex((cell) => !isBlank(cell) && cell.level !== level)
  const text = trimmed(other === -1 ? all : all.slice(0, other))
  return {
    level: level ?? 'warning',
    text: textOf(text),
    detail: other === -1 ? '' : textOf(all.slice(text.length)),
  }
}

/** The notice that starts in row `y`, from a column on, and goes on in the rows after it that `goesOn` holds for. */
function noticeAt(
  rows: readonly Row[],
  y: number,
  from: number,
  columns: number,
  goesOn: (row: Row) => boolean,
): ChatViewNotice {
  const end = rows.findIndex((row, at) => at > y && !goesOn(row))
  const more = rows.slice(y + 1, end === -1 ? rows.length : end)
  return noticeOf([rows[y]!.cells(from), ...more.map((row) => row.cells())], columns)
}

/** What a terminal shows of what its agent warns of. */
interface Shown {
  /** What it warned of as it started, above the conversation. */
  began: ChatViewNotice[]
  /** Whether that is in sight from its top on, so that it is all there is. */
  isWhole: boolean
  /** What it warned of in the conversation before the user's last message, as far as that is in sight. */
  before: ChatViewNotice[]
  /** What it warned of there since. */
  since: ChatViewNotice[]
  /**
   * What that comes after, by its words: the message, or, where that is out
   * of sight, the row above the first of it; empty where neither is in sight.
   */
  after: string
  /** Whether what is in sight of the conversation is its end. */
  isEnd: boolean
  /** What it warns of beside the conversation, for as long as that holds. */
  now: ChatViewNotice[]
  /** How many tokens it says that the model wrote so far in the turn, where it does. */
  written?: number
  /** The modes it has the user pick from now to go by the plan in. */
  offered?: PlanMode[]
}

/** The rows of a terminal, the first of them that is on its screen, and how many columns it has. */
type Reader = (rows: readonly Row[], screen: number, columns: number) => Shown

/** Sorts what was said in the conversation, by the row each starts in, around the user's last message, which row `message` is. */
function around(
  message: number,
  rows: readonly Row[],
  said: ReadonlyMap<number, ChatViewNotice>,
): Pick<Shown, 'before' | 'since' | 'after'> {
  const since = [...said].filter(([y]) => y > message)
  const above = rows.slice(0, since[0]?.[0] ?? 0).findLast(({ text }) => text !== '')
  const { text = '' } = rows[message] ?? above ?? {}
  return {
    before: [...said].filter(([y]) => y < message).map(([, notice]) => notice),
    since: since.map(([, notice]) => notice),
    // The mark before the words may blink.
    after: text.replace(/^[^\p{L}\p{N}]+/u, ''),
  }
}

/** The first row of Claude Code's logo, which its name is beside, or above in a narrow terminal. */
const CLAUDE_LOGO = /^(?: ?[\u2580-\u259f]+ +| {5,})Claude Code v\d/
/** Claude Code's spinner, each of whose shapes is a character of its own. */
const CLAUDE_SPINNER = /^[·✢✳✶✻✽*∗●] \S/
/** What that says of how much the model wrote, as in `✻ Baking… (1m 3s · ↓ 3.1k tokens · thinking)`. */
const CLAUDE_WRITTEN = / [↑↓] (\d+(?:\.\d+)?)([km]?) tokens\b/

/**
 * What Claude Code warns of has a `⚠` before it: at the very left, under its
 * logo, as it started, and under the input box for as long as it holds. In
 * the conversation it has a `∷` there, whose color says what it is; what is
 * wrong with a hook is where that ran.
 */
const readClaude: Reader = (rows, screen, columns) => {
  const logo = rows.findLastIndex(({ text }) => CLAUDE_LOGO.test(text))
  const message = rows.findLastIndex((row) => row.isRaised)
  const began: ChatViewNotice[] = []
  const said = new Map<number, ChatViewNotice>()
  for (const [y, row] of rows.entries()) {
    if (y > logo && row.text.startsWith('⚠')) {
      began.push(noticeAt(rows, y, 1, columns, ({ start }) => start === 2))
    } else if (row.text.startsWith('∷') && row.level !== null) {
      const goesOn = ({ start, text }: Row) => start === 2 && !text.startsWith('  ⎿')
      said.set(y, { ...noticeAt(rows, y, 1, columns, goesOn), level: row.level })
    } else if (/^ {2}⎿.*\bhook\b/.test(row.text)) {
      const [first] = row.cells(3)
      if (first === undefined || first.level === null) continue
      said.set(
        y,
        noticeAt(rows, y, 3, columns, ({ start }) => start >= first.x),
      )
    }
  }
  // Scrolled up, it has a button over the last row of the conversation, which leads to its end.
  const isEnd = !rows.slice(screen).some((row) => row.isCovered)
  return {
    began,
    isWhole: logo !== -1,
    ...around(message, rows, said),
    isEnd,
    now: besideClaudeInput(rows, screen, columns),
    written: writtenInClaude(rows.slice(screen)),
    offered: offeredByClaude(rows.slice(screen)),
  }
}

/** What Claude Code asks as it is to go by its plan, over the ways to say yes and no. */
const CLAUDE_ASKS_PLAN = /^\s*Would you like to proceed\?$/
/** What each way to say yes to that is called, by the mode Claude Code goes on in. */
const CLAUDE_MODES: readonly (readonly [RegExp, PlanMode])[] = [
  [/\bauto mode\b/i, 'auto'],
  [/\bauto-accept edits\b/i, 'acceptEdits'],
  [/\bbypass permissions\b/i, 'bypassPermissions'],
  [/\bmanually approve\b/i, 'default'],
]

/** The modes Claude Code has the user pick from to go by its plan in, on a screen of these rows, in its order. */
function offeredByClaude(rows: readonly Row[]): PlanMode[] {
  const asks = rows.findLastIndex(({ text }) => CLAUDE_ASKS_PLAN.test(text))
  if (asks === -1) return []
  const ways = rows.slice(asks + 1).filter(({ text }) => /^\W*\d\. Yes\b/.test(text))
  return ways.flatMap(({ text }) => CLAUDE_MODES.find(([says]) => says.test(text))?.[1] ?? [])
}

/** How many tokens Claude Code says that the model wrote so far in the turn, at least, on a screen of these rows. */
function writtenInClaude(rows: readonly Row[]): number | undefined {
  const spinner = rows.findLast(({ text }) => CLAUDE_SPINNER.test(text))
  const said = CLAUDE_WRITTEN.exec(spinner?.text ?? '')
  if (said === null) return undefined
  const unit = { '': 1, k: 1_000, m: 1_000_000 }[said[2] as '' | 'k' | 'm']
  const tokens = Math.round(Number(said[1]) * unit)
  // From a thousand on, it rounds them to one decimal.
  return unit === 1 ? tokens : Math.max(unit, tokens - unit / 20)
}

/**
 * What Claude Code warns of beside its input box: under it, with a `⚠`
 * before it; at the right end of a row next to it; and in its spinner, that
 * it is about to try a request again.
 */
function besideClaudeInput(
  rows: readonly Row[],
  screen: number,
  columns: number,
): ChatViewNotice[] {
  const isLine = ({ text }: Row) => text.startsWith('──')
  const bottom = rows.findLastIndex(isLine)
  const top = rows.findLastIndex((row, y) => y < bottom && isLine(row))
  // Not while something else takes its place, as what Claude Code asks: that starts further in.
  if (top < screen || !/^[^\p{L}\p{N}\s]/u.test(rows[top + 1]!.text)) return []

  const now: ChatViewNotice[] = []
  const spinner = rows.slice(screen, top).findLast(({ text }) => CLAUDE_SPINNER.test(text))
  if (spinner?.level === 'error') {
    const notice = noticeOf([spinner.cells(1)], columns)
    // It is as red while nothing comes for long, with what it does, and how long, after it.
    if (!notice.text.endsWith('…') || notice.detail.startsWith(' ·')) now.push(notice)
  }
  for (const [y, row] of rows.entries()) {
    if (y !== top - 1 && y <= bottom) continue
    if (y > bottom && row.text.startsWith('  ⚠')) {
      now.push(noticeAt(rows, y, 3, columns, ({ start }) => start === 4))
      continue
    }
    const cells = row.cells()
    const gap = cells.findLastIndex((cell, at) => isBlank(cell) && isBlank(cells[at - 1]))
    const last = cells.slice(gap + 1)
    // Not the mode, which has a mark before it.
    if (!last[0]?.level || !/^\p{L}/u.test(last[0].chars)) continue
    if (last.at(-1)!.x >= columns - SPARE) now.push(noticeOf([last], columns))
  }
  return now
}

/** How Pi starts to say what is wrong. */
const PI_MARK = /^ (?:Warning|Error): /
/** The heading of what Pi loaded, or of what is wrong with it. */
const PI_HEADING = /^\[[^\]]+\]$/
const PI_WRONG = /\b(?:warnings|conflicts|issues|errors)\]$/i

/**
 * Pi has `Warning:` or `Error:` before what it warns of, all in one color.
 * What is wrong with what it loads it lists as it starts, each kind under a
 * heading of its own.
 */
const readPi: Reader = (rows, _screen, columns) => {
  const logo = rows.findIndex(({ text }) => text.startsWith(' ▀▀█'))
  const head = logo === -1 ? rows.findIndex(({ text }) => PI_HEADING.test(text)) : logo
  // What the user wrote is on a background of its own, and what a tool did.
  const first = rows.findIndex((row) => row.isRaised)
  const last = rows.findLastIndex((row) => row.isRaised)
  const began: ChatViewNotice[] = []
  const said = new Map<number, ChatViewNotice>()
  for (const [y, row] of rows.entries()) {
    const { text, level } = row
    if (level === null) continue
    const isStart = head !== -1 && head <= y && (first === -1 || y < first)
    const mark = PI_MARK.exec(text)?.[0].length
    if (mark !== undefined) {
      const goesOn = (next: Row) =>
        next.level === level && next.start > 0 && !PI_MARK.test(next.text)
      const notice = noticeAt(rows, y, mark, columns, goesOn)
      if (isStart) began.push(notice)
      else said.set(y, notice)
    } else if (isStart && PI_HEADING.test(text) && PI_WRONG.test(text)) {
      // Also a longer line that went on at the very left.
      const isList = (next: Row) =>
        next.start !== 1 &&
        (next.start !== 0 || (next.level !== null && !PI_HEADING.test(next.text)))
      const { text: listed, detail } = noticeAt(rows, y, 0, columns, isList)
      began.push({ level, text: listed.replace(/^\[(.*)\]/, '$1'), detail })
    }
  }
  return {
    began,
    isWhole: logo !== -1,
    ...around(last, rows, said),
    isEnd: true,
    now: [],
  }
}

/**
 * OpenCode warns for a moment in a box at the right, over whatever is there,
 * between two lines in the color of what it says: what it is about, if it
 * says that, with a button beside it; and after an empty row, what it is.
 */
const readOpenCode: Reader = (rows) => {
  const boxes: { left: number; right: number; level: Level; lines: Cell[][] }[] = []
  let isOpen = false
  for (const row of rows) {
    const cells = row.text.includes('┃') ? row.cells() : []
    const lines = cells.filter(({ chars, level }) => chars === '┃' && level !== null)
    const [left, right] = lines.slice(-2)
    let box = isOpen ? boxes.at(-1) : undefined
    isOpen = left !== undefined && right !== undefined && left.level === right.level
    if (!isOpen) continue
    if (box?.left !== left!.x || box.right !== right!.x) {
      box = { left: left!.x, right: right!.x, level: left!.level!, lines: [] }
      boxes.push(box)
    }
    box.lines.push(trimmed(cells.filter(({ x }) => x > left!.x && x < right!.x)))
  }
  const now = boxes.map(({ right, level, lines: all }) => {
    // Not how many others wait, which come after it.
    const lines = all.filter((line) => !/^\+\d+ more$/.test(textOf(line)))
    const [first = [], ...others] = lines.slice(lines.findIndex((line) => line.length > 0))
    const gap = first.findIndex((cell, at) => isBlank(cell) && isBlank(first[at + 1]))
    const said = [gap === -1 ? first : first.slice(0, gap), ...others]
    const empty = said.findIndex((line) => line.length === 0)
    const [about, more] = empty === -1 ? [said, []] : [said.slice(0, empty), said.slice(empty)]
    const detail = textOf(joined(more, right))
    return { level, text: textOf(joined(about, right)), detail: detail && `\n${detail}` }
  })
  return { began: [], isWhole: false, before: [], since: [], after: '', isEnd: true, now }
}

/** Codex tells what it warns of to all that connect to it (see `CodexChats` in the main process). */
const READERS: Partial<Record<ChatViewTool, Reader>> = {
  claude: readClaude,
  opencode: readOpenCode,
  pi: readPi,
}

/** What an agent warns of in its terminal, as its chat is told whenever that changed. */
export interface TerminalNotices extends Pick<Shown, 'began' | 'now'> {
  /**
   * What it warned of in the conversation since the user's last message, or,
   * before that, for the first time; `null` while that is what was told last.
   */
  said: ChatViewNotice[] | null
}

/** Follows what the agent in a terminal warns of; see `watchNotices`. */
export interface NoticeWatch {
  /**
   * The agent in the terminal is one of `tool` now, or gone for `null`, so
   * that what the terminal shows by then is of none that comes after it.
   */
  follow(tool: ChatViewTool | null): void
  /** Ends it, as the terminal goes. */
  stop(): void
}

/** How long a terminal shows the same before that counts: it may get what it shows in parts. */
const SETTLED_MS = 250

/** What a notice says, however it is broken into rows. */
const sayingOf = ({ text, detail }: ChatViewNotice) => (text + detail).replace(/\s+/g, '')

/**
 * Follows what the agent in a terminal warns of there, how many tokens it
 * says that the model wrote, and in which modes it can go by its plan.
 */
export function watchNotices(
  terminal: Terminal,
  tell: (notices: TerminalNotices) => void,
  tellWritten: (tokens: number) => void,
  tellOffered: (modes: PlanMode[]) => void,
): NoticeWatch {
  let read: Reader | undefined
  let timer: ReturnType<typeof setTimeout> | null = null
  /** The first row to read: what scrolled out above it was read, and stays as it is. */
  let from: IMarker | undefined
  let before = ''
  let told: Pick<Shown, 'began' | 'now'> = { began: [], now: [] }
  /** What was told last of what it warned of in the conversation, and what that came after. */
  let toldSaid = { said: '[]', after: '' }
  /** What it warned of in the conversation so far; `null` until the terminal was read once. */
  let heard: Set<string> | null = null
  let toldWritten: number | undefined
  let toldOffered = ''

  const readFrom = (above: number) => {
    from?.dispose()
    from = terminal.registerMarker(-above)
  }

  const look = () => {
    timer = null
    if (read === undefined) return
    const { active } = terminal.buffer
    const isNormal = active.type === 'normal'
    const first = isNormal ? Math.max(from?.line ?? 0, 0) : 0
    const rows = Array.from({ length: active.length - first }, (_, y) => {
      return new Row(active.getLine(first + y)!)
    })
    const {
      written,
      offered = [],
      ...shown
    } = read(rows, Math.max(active.baseY - first, 0), terminal.cols)
    // At once, as the user may answer it at once.
    if (offered.join() !== toldOffered) {
      toldOffered = offered.join()
      tellOffered(offered)
    }
    // It changes all the time, while the rest is to settle.
    if (written !== undefined && written !== toldWritten) {
      toldWritten = written
      tellWritten(written)
    }
    const seen = JSON.stringify(shown)
    if (seen !== before) {
      before = seen
      timer = setTimeout(look, SETTLED_MS)
      return
    }
    if (isNormal && active.baseY > first) readFrom(active.cursorY)

    const start = new Set(told.began.map(sayingOf))
    const more = shown.began.filter((notice) => !start.has(sayingOf(notice)))
    // One of a turn the user wrote in again is before their last message as it comes.
    const known = (heard ??= new Set(shown.before.map(sayingOf)))
    const fresh = shown.before.filter((notice) => !known.has(sayingOf(notice)))
    // Not what it warned of as it started, once only that is left in sight of the start.
    const said = [...fresh, ...shown.since].filter((notice) => !start.has(sayingOf(notice)))
    for (const notice of said) known.add(sayingOf(notice))
    const next = { began: shown.isWhole ? shown.began : [...told.began, ...more], now: shown.now }
    // The same may be wrong again with what the user wrote next.
    const nextSaid = { said: JSON.stringify(said), after: shown.after || toldSaid.after }
    const isSaid =
      !shown.isEnd ||
      (nextSaid.said === toldSaid.said && (said.length === 0 || nextSaid.after === toldSaid.after))
    if (isSaid && JSON.stringify(next) === JSON.stringify(told)) return
    told = next
    if (!isSaid) toldSaid = nextSaid
    tell({ ...next, said: isSaid ? null : said })
  }

  const stop = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    read = undefined
  }

  terminal.onWriteParsed(() => {
    if (read !== undefined) timer ??= setTimeout(look, SETTLED_MS)
  })

  return {
    follow(tool) {
      stop()
      if (tool === null) {
        if (terminal.buffer.active.type === 'normal') readFrom(0)
        return
      }
      read = READERS[tool]
      before = ''
      told = { began: [], now: [] }
      toldSaid = { said: '[]', after: '' }
      heard = null
      toldOffered = ''
      if (read !== undefined) timer = setTimeout(look, 0)
    },
    stop,
  }
}
