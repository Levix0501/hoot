import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { watchOutputParsing } from '../../src/renderer/terminal/output-parsing'
import { GEIST_MONO, TERMINAL_FONT_FAMILY } from '../../src/renderer/terminal/terminal-font'
import { terminalTheme } from '../../src/renderer/terminal/themes'
import { applyCurrentUnicodeWidths } from '../../src/renderer/terminal/unicode-widths'
import type { AppMessage, PageMessage, PageOptions, TerminalKey } from '../src/terminal/messages'
import './style.css'

/**
 * The phone's terminal of a session: the desktop's xterm.js, set up as its
 * session terminals are, in a web view. The app gives it the session's
 * output and size, and what the user types in the app's own fields and
 * keys; it gives the app the room it has, and what the terminal sends.
 */

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(message: string): void }
    hootTerminal?: { receive(messages: AppMessage[]): void }
    hootOptions?: PageOptions
  }
}

/** Lines kept above the screen, as the desktop keeps them. */
const SCROLLBACK_LINES = 10_000

function post(message: PageMessage): void {
  window.ReactNativeWebView?.postMessage(JSON.stringify(message))
}

/** What the key sends, as xterm.js sends it for a keyboard's, with the cursor keys in the mode the program set. */
function keySequence(terminal: Terminal, key: TerminalKey): string {
  const cursor = terminal.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b['
  switch (key) {
    case 'escape':
      return '\x1b'
    case 'tab':
      return '\t'
    case 'backtab':
      return '\x1b[Z'
    case 'enter':
      return '\r'
    case 'backspace':
      return '\x7f'
    case 'interrupt':
      return '\x03'
    case 'up':
      return `${cursor}A`
    case 'down':
      return `${cursor}B`
    case 'right':
      return `${cursor}C`
    case 'left':
      return `${cursor}D`
  }
}

function start({ scheme, fontSize, windowsPty }: PageOptions): void {
  const theme = terminalTheme(scheme)
  document.documentElement.style.setProperty('--background', theme.background ?? '#000')
  const terminal = new Terminal({
    allowProposedApi: true,
    scrollback: SCROLLBACK_LINES,
    fontFamily: TERMINAL_FONT_FAMILY,
    fontSize,
    lineHeight: 1,
    cursorStyle: 'block',
    cursorBlink: false,
    // The terminal never takes the focus here, the app's own fields do: its cursor shows anyway.
    showCursorImmediately: true,
    cursorInactiveStyle: 'block',
    drawBoldTextInBrightColors: false,
    scrollbar: { width: 3 },
    vtExtensions: { kittyKeyboard: false },
    theme,
    ...(windowsPty && { windowsPty, reflowCursorLine: true }),
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  applyCurrentUnicodeWidths(terminal)
  const parsingOutput = watchOutputParsing(terminal)
  const element = document.getElementById('terminal')!
  terminal.open(element)
  // The app's own fields take the typing: the system keyboard does not open for the terminal.
  terminal.textarea?.setAttribute('inputmode', 'none')

  /** Until the screen the computer kept has been written: what the terminal sends answers it. */
  let hydrating = true
  const send = (data: string, binary: boolean) => {
    // Answers to the queries in the output, which the computer's own terminal gives.
    if (hydrating || parsingOutput()) return
    post({ type: 'input', data, binary })
  }
  terminal.onData((data) => send(data, false))
  terminal.onBinary((data) => send(data, true))

  let lastRoom = ''
  const measure = () => {
    const room = fit.proposeDimensions()
    if (room === undefined || Number.isNaN(room.cols) || Number.isNaN(room.rows)) return
    const key = `${room.cols}x${room.rows}`
    if (key === lastRoom) return
    lastRoom = key
    post({ type: 'room', cols: room.cols, rows: room.rows })
  }
  /**
   * While the keyboard takes room, the terminal keeps its size and shows its
   * bottom rows, unless the cursor is above them: then the rows that end with
   * the cursor's.
   */
  const place = () => {
    const screen = terminal.element
    if (screen === undefined) return
    const room = element.clientHeight
    const height = screen.offsetHeight
    let offset = 0
    if (height > room && terminal.rows > 0) {
      offset = height - room
      const buffer = terminal.buffer.active
      const row = buffer.baseY + buffer.cursorY - buffer.viewportY
      const cell = height / terminal.rows
      if (row >= 0 && row < terminal.rows && row * cell < offset) {
        offset = Math.max(0, (row + 1) * cell - room)
      }
    }
    screen.style.transform = offset === 0 ? '' : `translateY(${-offset}px)`
  }
  terminal.onCursorMove(place)
  terminal.onScroll(place)
  terminal.onResize(place)

  new ResizeObserver(() => {
    measure()
    place()
  }).observe(element)

  window.hootTerminal = {
    receive(messages) {
      for (const message of messages) {
        switch (message.type) {
          case 'reset':
            hydrating = true
            terminal.reset()
            terminal.clear()
            if (message.size !== null) terminal.resize(message.size.cols, message.size.rows)
            break
          case 'write':
            terminal.write(message.data)
            break
          case 'resize':
            terminal.resize(message.cols, message.rows)
            break
          case 'hydrated':
            // Once xterm.js has read what was written so far.
            terminal.write('', () => {
              hydrating = false
            })
            break
          case 'paste':
            terminal.paste(message.text)
            break
          case 'key':
            terminal.input(keySequence(terminal, message.key), true)
            break
          case 'scheme': {
            const changed = terminalTheme(message.scheme)
            terminal.options.theme = changed
            document.documentElement.style.setProperty('--background', changed.background ?? '#000')
            break
          }
          case 'scroll-to-bottom':
            terminal.scrollToBottom()
            break
        }
      }
    },
  }
  measure()
  post({ type: 'ready' })
}

const options: PageOptions = window.hootOptions ?? {
  scheme: 'dark',
  fontSize: 12,
  windowsPty: null,
}
// Cells are measured with the font the terminal opens with.
void document.fonts
  .load(`${options.fontSize}px "${GEIST_MONO}"`)
  .catch(() => undefined)
  .then(() => start(options))
