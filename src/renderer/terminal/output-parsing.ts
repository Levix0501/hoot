import type { Terminal } from '@xterm/xterm'

/** The part of xterm.js's terminal that parses its output, which its API leaves out. */
interface WithInputHandler {
  _core?: { _inputHandler?: { parse?: (...args: unknown[]) => unknown } }
}

/**
 * Notes when xterm.js parses a terminal's output, which is when it sends its
 * answers to the queries in it, such as for the cursor's position or the
 * device's attributes. All else it sends comes of the user's typing,
 * pasting, clicking or focusing. xterm.js has no API for it, so this wraps
 * the method its terminal parses output with; this module's test fails for
 * an xterm.js that parses elsewhere.
 */
export function watchOutputParsing(terminal: Terminal): () => boolean {
  // xterm.js names its internals with a leading underscore.
  // oxlint-disable-next-line no-underscore-dangle
  const handler = (terminal as unknown as WithInputHandler)._core?._inputHandler
  const parse = handler?.parse
  if (handler === undefined || parse === undefined) return () => false
  let depth = 0
  handler.parse = (...args: unknown[]) => {
    depth += 1
    try {
      return parse.apply(handler, args)
    } finally {
      depth -= 1
    }
  }
  return () => depth > 0
}
