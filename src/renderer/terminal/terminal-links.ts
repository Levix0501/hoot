import { WebLinksAddon } from '@xterm/addon-web-links'
import type { IBufferRange, ILink, Terminal } from '@xterm/xterm'
import { hasPrimaryModifier } from '../../shared/shortcuts'
import { api } from '../lib/api'
import { markdownPathsIn } from './markdown-paths'

/**
 * Opens the http and https links in a session's terminal in the default
 * browser when the click holds ⌘ on macOS or Ctrl on Windows, as in VS Code's
 * terminal: those a program marks as links with OSC 8, as Claude Code does,
 * and web addresses in plain text. A plain click on a link selects text or
 * reaches the program, as anywhere else. `target` gives the address to open
 * for a link (see `remoteLinkTarget`), and `openInHoot`, given the link as
 * the terminal shows it and that address, opens it in Hoot instead when it
 * says it did. xterm.js's own handler for OSC 8 links would ask in a dialog
 * and then call `window.open`, which the main process refuses.
 */
export function connectLinks(
  terminal: Terminal,
  target: (link: string) => string = (link) => link,
  openInHoot: (link: string, address: string) => boolean = () => false,
): void {
  const open = (event: MouseEvent, link: string) => {
    if (!hasPrimaryModifier(event, api.primaryModifier)) return
    const address = target(link)
    if (!openInHoot(link, address)) api.openExternalLink(address)
  }
  terminal.options.linkHandler = { activate: open }
  terminal.loadAddon(new WebLinksAddon(open))
}

/** How many rows a line wrapped across is read over, either side of the row looked at. */
const MAX_WRAPPED_ROWS = 20

/** A line of the terminal's buffer as text, and the cell each of its characters is in. */
interface BufferText {
  text: string
  /** For each UTF-16 unit of `text`: its cell's row and column, from 0, and the cell's width. */
  cells: { row: number; column: number; width: number }[]
}

/** The text of the line the row `row` of the buffer is part of, with the rows it wraps across. */
function lineAround(terminal: Terminal, row: number): BufferText {
  const buffer = terminal.buffer.active
  let first = row
  while (first > row - MAX_WRAPPED_ROWS && buffer.getLine(first)?.isWrapped === true) first--
  let last = row
  while (last < row + MAX_WRAPPED_ROWS && buffer.getLine(last + 1)?.isWrapped === true) last++
  const read: BufferText = { text: '', cells: [] }
  const cell = buffer.getNullCell()
  for (let at = first; at <= last; at++) {
    const line = buffer.getLine(at)
    if (line === undefined) break
    for (let column = 0; column < line.length; column++) {
      line.getCell(column, cell)
      const width = cell.getWidth()
      // The second half of a wide character.
      if (width === 0) continue
      const chars = cell.getChars() || ' '
      read.text += chars
      for (let unit = 0; unit < chars.length; unit++) read.cells.push({ row: at, column, width })
    }
  }
  return read
}

/** The cells the text from `start` to `end` takes, as xterm.js gives a link's. */
function rangeOf(read: BufferText, start: number, end: number): IBufferRange | null {
  const first = read.cells[start]
  const last = read.cells[end - 1]
  if (first === undefined || last === undefined) return null
  return {
    start: { x: first.column + 1, y: first.row + 1 },
    end: { x: last.column + last.width, y: last.row + 1 },
  }
}

/** The Markdown files a session's terminal names. */
export interface NamedMarkdownFiles {
  /** The full path of the file `name` names, or `null` when it names none. */
  find(name: string): Promise<string | null>
  /** Opens one for the session, by its full path. */
  open(file: string): void
}

/**
 * Makes the Markdown files a session's terminal names links, which open in
 * Hoot when clicked with ⌘ held (Ctrl on Windows), as a web address opens in
 * the browser. Only names of files on disk are links. Where names overlap,
 * as a quoted path with spaces and its last part, the longest that names a
 * file is the link.
 */
export function connectMarkdownLinks(terminal: Terminal, files: NamedMarkdownFiles): void {
  terminal.registerLinkProvider({
    provideLinks(row, callback) {
      const read = lineAround(terminal, row - 1)
      const matches = markdownPathsIn(read.text)
      if (matches.length === 0) {
        callback(undefined)
        return
      }
      const finds = matches.map((match) => files.find(match.path).catch(() => null))
      void Promise.all(finds).then((found) => {
        const named = matches
          .map((match, index) => ({ ...match, file: found[index] ?? null }))
          .filter((match) => match.file !== null)
          .toSorted((a, b) => b.end - b.start - (a.end - a.start))
        const links: ILink[] = []
        const taken: { start: number; end: number }[] = []
        for (const match of named) {
          if (taken.some((other) => match.start < other.end && other.start < match.end)) continue
          const range = rangeOf(read, match.start, match.end)
          if (range === null) continue
          taken.push(match)
          const file = match.file!
          links.push({
            range,
            text: read.text.slice(match.start, match.end),
            activate: (event) => {
              if (hasPrimaryModifier(event, api.primaryModifier)) files.open(file)
            },
          })
        }
        callback(links.length > 0 ? links : undefined)
      })
    },
  })
}
