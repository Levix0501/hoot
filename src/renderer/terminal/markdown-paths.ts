/** A Markdown file named in a line of a terminal. */
export interface MarkdownPathMatch {
  /** Where the name starts in the line, and where it ends (after a line and column, if any). */
  start: number
  end: number
  /** The file's path as the line names it, without the line and column. */
  path: string
}

/** What a name may be made of: anything but white space, quotes, brackets and `=`. */
const NAME = String.raw`[^\s'"\x60<>()[\]{}|=]`
/** A line, and a column, after the name: `README.md:12:3`. */
const POSITION = String.raw`(?::\d+(?::\d+)?)?`
const EXTENSION = String.raw`\.(?:md|markdown)`
/**
 * What may follow a name: the end of the line, white space, a quote, a
 * closing bracket, a comma or a semicolon, or a punctuation mark that ends a
 * sentence, which is not part of the name (`README.md.` but not `.md.bak`).
 */
const END = String.raw`(?=$|[\s'"\x60>)\]},;|]|[:.!?](?=$|[\s'"\x60>)\]}]))`

/**
 * A name standing alone: at the start of the line or after white space, a
 * quote, a bracket, `=` or `,`, up to what may follow it.
 */
const BARE = new RegExp(
  String.raw`(?<=^|[\s'"\x60<(\[{=,|])(${NAME}*?${EXTENSION})(${POSITION})${END}`,
  'gi',
)
/** A name in quotes or backticks, which may hold spaces: `'My Notes.md'`. */
const QUOTED = new RegExp(String.raw`(['"\x60])([^'"\x60]*?${EXTENSION})(${POSITION})\1`, 'gi')

/**
 * The Markdown files a line of a terminal may name, as Claude Code names a
 * file it wrote: `docs/plan.md`, `./notes.md:12`, `~/notes/todo.md`,
 * `/Users/me/README.md` or `C:\notes\todo.md`, alone or in quotes, brackets
 * or backticks. Which name files, only the files on disk say. Web
 * addresses, which open in the browser, are left out.
 */
export function markdownPathsIn(line: string): MarkdownPathMatch[] {
  const matches: MarkdownPathMatch[] = []
  for (const match of line.matchAll(BARE)) {
    const [, path = '', position = ''] = match
    matches.push({ start: match.index, end: match.index + path.length + position.length, path })
  }
  for (const match of line.matchAll(QUOTED)) {
    const [, , path = '', position = ''] = match
    const start = match.index + 1
    // One already found without its quotes.
    if (matches.some((found) => found.start === start && found.path === path)) continue
    matches.push({ start, end: start + path.length + position.length, path })
  }
  return matches
    .filter((match) => !match.path.includes('://'))
    .toSorted((a, b) => a.start - b.start)
}
