import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { TERMINAL_FONT_SIZE } from '../../shared/fonts'
import { messages } from '../../shared/i18n/messages'
import {
  watchProgramStatus,
  type ProgramState,
  type ProgramStatusWatch,
} from '../../shared/program-status'
import type { WindowsPty } from '../../shared/windows-pty'
import { watchOutputParsing } from './output-parsing'
import { connectClipboard } from './terminal-clipboard'
import { TERMINAL_FONT_FAMILY } from './terminal-font'
import { connectLinks, connectMarkdownLinks, type NamedMarkdownFiles } from './terminal-links'
import { terminalTheme, type ColorScheme } from './themes'
import { applyCurrentUnicodeWidths } from './unicode-widths'

/** Lines kept above the visible screen for scrolling back. */
export const SCROLLBACK_LINES = 10_000

/** Width of the terminal's scrollbar, in CSS pixels: the room every scrollbar has (scrollbars.css). */
const SCROLLBAR_WIDTH = 10

export interface SessionTerminal {
  terminal: Terminal
  fit: FitAddon
  /** What the programs in the terminal report of their status. */
  programStatus: ProgramStatusWatch
  /**
   * Whether xterm.js parses the session's output now: what it sends then
   * answers the queries in that output, and is none of the user's input.
   */
  parsingOutput: () => boolean
}

export function systemColorScheme(): ColorScheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** How a session's terminal is set up, besides its colors. */
export interface SessionTerminalOptions {
  /** Its size, when the session has one already. */
  size?: { cols: number; rows: number }
  /** The font family stack to draw the terminal with; defaults to `TERMINAL_FONT_FAMILY`. */
  fontFamily?: string
  /** The font size in CSS pixels; defaults to that of `TERMINAL_FONT_SIZE`. */
  fontSize?: number
  /** The pseudo terminal the session runs in, on Windows; `null` elsewhere. */
  windowsPty: WindowsPty | null
  /** The address to open for a link clicked in it (see `connectLinks`). */
  linkTarget?: (link: string) => string
  /** Opens a link clicked in it in Hoot, when it says it did (see `connectLinks`). */
  openInHoot?: (link: string, address: string) => boolean
  /**
   * The Markdown files named in it, which open when clicked (see
   * `connectMarkdownLinks`); none is a link without it.
   */
  markdownFiles?: NamedMarkdownFiles
  /**
   * When the output it parses now arrived, in milliseconds since the Unix
   * epoch (see `ProgramStatusWatchOptions.arrivedAt`).
   */
  arrivedAt?: () => number
}

/**
 * Creates the terminal for a session. It exists before it is shown so that
 * xterm.js keeps any output that arrives before the terminal is on screen.
 * `programStatusChanged` is called with what the session's light shows of
 * what the programs in it report of their status whenever that changes.
 */
export function createSessionTerminal(
  scheme: ColorScheme,
  programStatusChanged: (status: ProgramState | null) => void,
  {
    size,
    fontFamily = TERMINAL_FONT_FAMILY,
    fontSize = TERMINAL_FONT_SIZE.default,
    windowsPty,
    linkTarget,
    openInHoot,
    markdownFiles,
    arrivedAt,
  }: SessionTerminalOptions,
): SessionTerminal {
  // What screen readers call the field its input goes to.
  Terminal.strings.promptLabel = messages().sessions.terminalInput
  const terminal = new Terminal({
    allowProposedApi: true,
    ...(size ? { cols: size.cols, rows: size.rows } : {}),
    scrollback: SCROLLBACK_LINES,
    fontFamily,
    fontSize,
    // The font's own line height, without extra spacing between lines.
    lineHeight: 1,
    cursorStyle: 'block',
    cursorBlink: true,
    // Bold text keeps its color instead of switching to the bright one.
    drawBoldTextInBrightColors: false,
    macOptionClickForcesSelection: true,
    scrollbar: { width: SCROLLBAR_WIDTH },
    // Keys reach programs with their usual encoding: programs cannot turn on
    // the kitty keyboard protocol.
    vtExtensions: { kittyKeyboard: false },
    theme: terminalTheme(scheme),
    // On Windows, sessions run in node-pty's ConPTY, which reflows its own
    // screen when the terminal is resized, the line with the cursor included,
    // and leaves the terminal to reflow its screen the same way: set up as VS
    // Code sets up its terminals with that ConPTY.
    ...(windowsPty && { windowsPty, reflowCursorLine: true }),
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  connectClipboard(terminal)
  connectLinks(terminal, linkTarget, openInHoot)
  if (markdownFiles) connectMarkdownLinks(terminal, markdownFiles)
  applyCurrentUnicodeWidths(terminal)
  return {
    terminal,
    fit,
    programStatus: watchProgramStatus(terminal, programStatusChanged, { arrivedAt }),
    parsingOutput: watchOutputParsing(terminal),
  }
}

export function setTerminalColorScheme({ terminal }: SessionTerminal, scheme: ColorScheme): void {
  terminal.options.theme = terminalTheme(scheme)
}

/** Updates a terminal's font family and size, clearing its glyph atlas so it redraws cleanly. */
export function setTerminalFont(
  { terminal }: SessionTerminal,
  fontFamily: string,
  fontSize: number,
): void {
  let changed = false
  if (terminal.options.fontFamily !== fontFamily) {
    terminal.options.fontFamily = fontFamily
    changed = true
  }
  if (terminal.options.fontSize !== fontSize) {
    terminal.options.fontSize = fontSize
    changed = true
  }
  if (changed) terminal.clearTextureAtlas()
}

/** Stops sending keyboard input once the session's process has ended. */
export function setTerminalInputEnabled({ terminal }: SessionTerminal, enabled: boolean): void {
  terminal.options.disableStdin = !enabled
  terminal.options.cursorBlink = enabled
}
