import type { WindowsPty } from '../../../src/shared/windows-pty'

/**
 * What the app and the terminal's web view (`mobile/terminal`) tell each
 * other.
 */

/** A key of the row below the terminal. */
export type TerminalKey =
  | 'escape'
  | 'tab'
  | 'backtab'
  | 'interrupt'
  | 'up'
  | 'down'
  | 'left'
  | 'right'

/** How the terminal is set up, before the page loads. */
export interface PageOptions {
  scheme: 'light' | 'dark'
  fontSize: number
  windowsPty: WindowsPty | null
  /** What screen readers call the field its input goes to. */
  inputLabel: string
}

/** What the app tells the terminal. */
export type AppMessage =
  /** The session's screen anew: cleared, at the size the computer's terminal has, if known. */
  | { type: 'reset'; size: { cols: number; rows: number } | null }
  | { type: 'write'; data: string }
  | { type: 'resize'; cols: number; rows: number }
  /** What the computer kept of the screen has been written. */
  | { type: 'hydrated' }
  | { type: 'key'; key: TerminalKey }
  | { type: 'scheme'; scheme: 'light' | 'dark' }
  | { type: 'scroll-to-bottom' }
  /** The system keyboard comes up for the terminal, or goes. */
  | { type: 'focus' }
  | { type: 'blur' }

/** What the terminal tells the app. */
export type PageMessage =
  | { type: 'ready' }
  /** The cells the terminal has room for. */
  | { type: 'room'; cols: number; rows: number }
  /** What the terminal sends the session's program. */
  | { type: 'input'; data: string; binary: boolean }
