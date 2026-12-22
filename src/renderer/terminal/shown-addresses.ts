import type { Terminal } from '@xterm/xterm'
import { isLoopbackLink } from '../../shared/browser'

/** How long after a terminal's output its screen is read, in milliseconds. */
const READ_DELAY_MS = 3_000

/** How many of a terminal's last lines are read when its addresses are asked for. */
const LINES_READ = 2_000

/** The most addresses kept of a terminal: past them, those shown longest ago go. */
const MAX_ADDRESSES = 50

/** The longest address kept, in characters. */
const MAX_LENGTH = 2_000

/**
 * An address of this computer's in a line, up to what cannot be part of it:
 * white space, a quote, a bracket, or a character no address has as it is,
 * such as a full-width comma.
 */
const ADDRESS =
  /https?:\/\/(?:(?:[a-z\d-]+\.)*localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|\[::1?\])(?::\d{1,5})?(?![\w-]|[.:]\w)(?:[/?#][^\s'"`<>()[\]{}|\\^\u0080-\uffff]*)?/gi

/** What ends a sentence, or marks text in Markdown, after an address. */
const AFTER = /[.,;:!?*_~]+$/

/** The addresses that stand for every address of the computer a server listens at, which no page opens. */
const ANY_ADDRESS: ReadonlySet<string> = new Set(['0.0.0.0', '[::]'])

/**
 * The addresses of this computer's a line names, as a program prints that of
 * a server it started, or an agent tells it: `http://localhost:5173/`.
 */
export function loopbackAddressesIn(line: string): string[] {
  return [...line.matchAll(ADDRESS)].flatMap(([match]) => {
    const link = match.replace(AFTER, '')
    if (link.length > MAX_LENGTH || !isLoopbackLink(link)) return []
    const url = new URL(link)
    if (ANY_ADDRESS.has(url.hostname)) url.hostname = 'localhost'
    return [url.href]
  })
}

/** The server an address is of: any address of the computer's own is the same one. */
function serverOf(address: string): string {
  const url = new URL(address)
  const host = url.hostname.endsWith('.localhost') ? url.hostname : 'localhost'
  return `${url.protocol}//${host}:${url.port}`
}

/**
 * Follows the addresses of this computer's that a session's terminal shows,
 * one for each server, the shortest it showed, as that of its first page. A
 * program that takes the whole screen, as Claude Code does, keeps no lines
 * above it, so the screen is read a moment after the terminal's output, as
 * well as its last lines when they are asked for. Returns what gives them,
 * the one shown last first.
 */
export function watchShownAddresses(terminal: Terminal): () => string[] {
  /** By server, the one shown last at the end. */
  const shown = new Map<string, string>()
  let timer: ReturnType<typeof setTimeout> | null = null

  const read = (lines: number) => {
    const buffer = terminal.buffer.active
    let text = ''
    const take = () => {
      for (const address of loopbackAddressesIn(text)) {
        const server = serverOf(address)
        const known = shown.get(server)
        shown.delete(server)
        shown.set(server, known !== undefined && known.length <= address.length ? known : address)
      }
    }
    for (let row = Math.max(0, buffer.length - lines); row < buffer.length; row++) {
      const line = buffer.getLine(row)
      if (line === undefined) break
      if (!line.isWrapped) {
        take()
        text = ''
      }
      text += line.translateToString(true)
    }
    take()
    for (const server of shown.keys()) {
      if (shown.size <= MAX_ADDRESSES) break
      shown.delete(server)
    }
  }

  terminal.onWriteParsed(() => {
    timer ??= setTimeout(() => {
      timer = null
      read(terminal.rows)
    }, READ_DELAY_MS)
  })
  // Goes with the terminal.
  terminal.loadAddon({ activate: () => {}, dispose: () => clearTimeout(timer ?? undefined) })

  return () => {
    read(LINES_READ)
    return [...shown.values()].toReversed()
  }
}
