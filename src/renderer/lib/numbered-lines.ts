import { CUT } from '../../shared/conversation-parts'

/** The lines of a file, each with its number; an empty one where some are left out. */
export interface NumberedLines {
  numbers: string[]
  text: string
}

/** A text without what is left of the two lines in which it was cut. */
function withoutHalfLines(text: string): string {
  const at = text.indexOf(CUT)
  if (at === -1) return text
  const start = text.slice(0, text.lastIndexOf('\n', at - 1))
  return `${start}${CUT}${text.slice(text.indexOf('\n', at + CUT.length) + 1)}`
}

/**
 * The lines of a text that has their numbers in it, as an agent gets a file
 * to read, without what comes after the end of the last, which has a number
 * there too; `null` for any other text.
 */
export function numberedLines(text: string): NumberedLines | null {
  const numbers: string[] = []
  const lines: string[] = []
  for (const line of withoutHalfLines(text).split('\n')) {
    // Nothing is left of an empty line at the end but its number.
    const [, number, rest = ''] = /^\s*(\d+)(?:(?:\t|: )(.*)|:)?$/s.exec(line) ?? []
    if (number === undefined && line !== CUT.trim()) return null
    numbers.push(number ?? '')
    lines.push(number === undefined ? line : rest)
  }
  if (lines.length > 1 && lines.at(-1) === '') {
    lines.pop()
    numbers.pop()
  }
  return { numbers, text: lines.join('\n') }
}
