import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { watchOutputParsing } from '../../src/renderer/terminal/output-parsing'
import { GEIST_MONO, TERMINAL_FONT_FAMILY } from '../../src/renderer/terminal/terminal-font'
import { terminalTheme } from '../../src/renderer/terminal/themes'
import { applyCurrentUnicodeWidths } from '../../src/renderer/terminal/unicode-widths'
import { drawWithWebgl } from '../../src/renderer/terminal/webgl-renderer'
import type { AppMessage, PageMessage, PageOptions, TerminalKey } from '../src/terminal/messages'
import './style.css'

/**
 * The phone's terminal of a session: the desktop's xterm.js, set up as its
 * session terminals are, in a web view. The app gives it the session's
 * output and size, and the keys of its own row; it gives the app the room
 * it has, and what the terminal sends: what the user types on the system
 * keyboard, which comes up with the app's key only, and the clicks of their
 * taps.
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

/** What xterm.js's touch gestures (`src/browser/scrollable/touch.ts`) tell the terminal's screen. */
const TAP = '-xterm-gesturetap'
const LONG_PRESS = '-xterm-gesturecontextmenu'

interface Gesture extends Event {
  pageX: number
  pageY: number
}

/**
 * Clicks where the user tapped, for a program that takes the mouse's clicks:
 * the browser makes none of a touch xterm.js takes for its gestures. The
 * terminal takes no focus from it, as it does from a mouse's press: the
 * keyboard would come up with it.
 */
function click(terminal: Terminal, target: Element, { pageX, pageY }: Gesture): void {
  const field = terminal.textarea
  // Shadows the field's own focus while xterm.js handles the click.
  if (field !== undefined) field.focus = () => undefined
  try {
    for (const type of ['mousedown', 'mouseup']) {
      target.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          view: window,
          detail: 1,
          // The page does not scroll: where it was tapped is where it shows.
          clientX: pageX,
          clientY: pageY,
          button: 0,
          buttons: type === 'mousedown' ? 1 : 0,
        }),
      )
    }
  } finally {
    if (field !== undefined) Reflect.deleteProperty(field, 'focus')
  }
}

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

function start({ scheme, fontSize, windowsPty, inputLabel }: PageOptions): void {
  const theme = terminalTheme(scheme)
  document.documentElement.style.setProperty('--background', theme.background ?? '#000')
  Terminal.strings.promptLabel = inputLabel
  const terminal = new Terminal({
    allowProposedApi: true,
    scrollback: SCROLLBACK_LINES,
    fontFamily: TERMINAL_FONT_FAMILY,
    fontSize,
    lineHeight: 1,
    cursorStyle: 'block',
    cursorBlink: false,
    // Its cursor shows also while the keyboard is down, as the terminal does not have the focus then.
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
  drawWithWebgl({ terminal }, () => measure())

  // A tap clicks there for a program that takes clicks, as Claude Code's Jump
  // to bottom does, and leaves the keyboard as it is; a long press pastes,
  // with the system's Paste button.
  const screen = terminal.element!.querySelector('.xterm-screen')!
  screen.addEventListener(TAP, (event) => {
    if (terminal.modes.mouseTrackingMode !== 'none') click(terminal, screen, event as Gesture)
  })
  screen.addEventListener(LONG_PRESS, () => {
    void navigator.clipboard
      ?.readText()
      .then((text) => {
        if (text !== '') terminal.paste(text)
      })
      .catch(() => undefined)
  })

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
  /** The height the terminal has room for, and its own, as last laid out. */
  let roomHeight = 0
  let height = 0
  /**
   * While the keyboard takes room, the terminal keeps its size and shows its
   * bottom rows, unless the cursor is above them: then the rows that end with
   * the cursor's. It reads no layout, as it runs as the terminal scrolls.
   */
  const place = () => {
    const shown = terminal.element
    if (shown === undefined) return
    let offset = 0
    if (height > roomHeight && terminal.rows > 0) {
      offset = height - roomHeight
      const buffer = terminal.buffer.active
      const row = buffer.baseY + buffer.cursorY - buffer.viewportY
      const cell = height / terminal.rows
      if (row >= 0 && row < terminal.rows && row * cell < offset) {
        offset = Math.max(0, (row + 1) * cell - roomHeight)
      }
    }
    const transform = offset === 0 ? '' : `translateY(${-offset}px)`
    if (shown.style.transform !== transform) shown.style.transform = transform
  }
  terminal.onCursorMove(place)
  terminal.onScroll(place)

  const observer = new ResizeObserver(() => {
    roomHeight = element.clientHeight
    height = terminal.element?.offsetHeight ?? 0
    measure()
    place()
  })
  observer.observe(element)
  // Its own height changes with its rows.
  observer.observe(terminal.element!)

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
          case 'focus':
            terminal.focus()
            break
          case 'blur':
            terminal.blur()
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
  inputLabel: 'Terminal input',
}
// Cells are measured with the font the terminal opens with.
void document.fonts
  .load(`${options.fontSize}px "${GEIST_MONO}"`)
  .catch(() => undefined)
  .then(() => start(options))
