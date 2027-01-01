/**
 * Passages quoted from what an agent wrote in a chat. A message carries them
 * as Markdown blockquotes in front of what the user wrote, which every agent
 * reads, and the chat shows those quotes as such.
 */

/** A passage as it is quoted: line breaks as `\n`, no more than one empty line in a row, and nothing around it. */
export function quoteText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A passage as a Markdown blockquote, or nothing where it says nothing. */
export function quoteBlock(text: string): string {
  const quoted = quoteText(text)
  if (quoted === '') return ''
  return quoted
    .split('\n')
    .map((line) => (line.trim() === '' ? '>' : `> ${line}`))
    .join('\n')
}

/** What a line of a blockquote says; `null` where the line is not one. */
function quotedLine(line: string): string | null {
  const found = /^ {0,3}>(?: (.*)|())$/.exec(line)
  if (found === null) return null
  return found[1] ?? ''
}

/**
 * The passages a message opens with, each a blockquote of its own, and what
 * the message says after them. A message that opens otherwise is all `rest`.
 */
export function quotesOf(message: string): { quotes: string[]; rest: string } {
  const lines = message.replace(/\r\n?/g, '\n').split('\n')
  const quotes: string[] = []
  let at = 0
  while (at < lines.length) {
    if (quotedLine(lines[at]!) === null) break
    const block: string[] = []
    while (at < lines.length) {
      const line = quotedLine(lines[at]!)
      if (line === null) break
      block.push(line)
      at += 1
    }
    const text = quoteText(block.join('\n'))
    if (text !== '') quotes.push(text)
    // One empty line parts a quote from the next, or from what the message says.
    if (lines[at] === '') at += 1
  }
  if (quotes.length === 0) return { quotes, rest: message }
  return { quotes, rest: lines.slice(at).join('\n') }
}

/** A message that quotes `quotes`, in order, and then says `rest`. */
export function quotedMessage(quotes: readonly string[], rest: string): string {
  const blocks = quotes.map(quoteBlock).filter((block) => block !== '')
  if (blocks.length === 0) return rest
  const said = rest.replace(/^\n+/, '')
  return said === '' ? blocks.join('\n\n') : `${blocks.join('\n\n')}\n\n${said}`
}

/**
 * `message` with `passage` quoted after the quotes it already has. The same
 * passage is quoted once.
 */
export function withQuote(message: string, passage: string): string {
  const text = quoteText(passage)
  if (text === '') return message
  const { quotes, rest } = quotesOf(message)
  if (quotes.some((quote) => quoteText(quote) === text)) return message
  return quotedMessage([...quotes, text], rest)
}

/** `message` without the quote at `index`. */
export function withoutQuote(message: string, index: number): string {
  const { quotes, rest } = quotesOf(message)
  return quotedMessage(
    quotes.filter((_, at) => at !== index),
    rest,
  )
}

/** Text with every run of white space as one space, and where each of its characters is in `text`. */
export function foldedText(text: string): { text: string; at: number[] } {
  let folded = ''
  const at: number[] = []
  let spaced = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!
    if (/\s/.test(char)) {
      if (folded !== '' && !spaced) {
        folded += ' '
        at.push(index)
        spaced = true
      }
      continue
    }
    folded += char
    at.push(index)
    spaced = false
  }
  if (folded.endsWith(' ')) {
    folded = folded.slice(0, -1)
    at.pop()
  }
  return { text: folded, at }
}

/**
 * Where `passage` is in `text`, the last time, ignoring how white space runs.
 * `null` where it is not there.
 */
export function passageIn(text: string, passage: string): { start: number; end: number } | null {
  const needle = foldedText(passage).text
  if (needle === '') return null
  const hay = foldedText(text)
  const found = hay.text.lastIndexOf(needle)
  if (found === -1) return null
  const start = hay.at[found]!
  const last = hay.at[found + needle.length - 1]!
  return { start, end: last + 1 }
}
