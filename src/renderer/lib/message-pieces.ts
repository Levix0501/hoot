import { browserLink } from '../../shared/links'
import { fileMention, withMentions, type FileMention } from './file-mentions'

/** A piece of a message of the user's. */
export type MessagePiece =
  | { kind: 'words'; text: string }
  /** What it has done by its name, or in the shell. */
  | { kind: 'command'; text: string }
  /** What stands between backquotes. */
  | { kind: 'code'; text: string }
  | { kind: 'page'; text: string; address: string }
  /** What can be a file, with how the message writes that. */
  | { kind: 'file'; text: string; mention: FileMention }
  /** A folder that was picked after an at sign, whose path ends with a slash. */
  | { kind: 'folder'; text: string; path: string }

/** A longer message is words alone: what is pasted there, as a log is, can name files without end. */
const MOST_READ = 20_000

/** The name of a command that a message starts with, or all of one for the shell. */
const COMMAND = /^(?:\/[a-z][\w:.-]*(?=\s|$)|! .*$)/is

/** What no address and no path goes on with. */
const ENDS = '\\s\'"`，。；：、！？“”'
/** What the sentence around them has after them. */
const AFTER = /[.,;:!?)\]}）】》」』’…]+$/

const PIECES = new RegExp(
  [
    '`(?<code>[^`\\n]+)`',
    // A path in quotes, as the terminal and the message box have that of a file with a space in it.
    `@?(?:'(?<single>[^'\\n]{1,1024})'|"(?<double>(?:\\\\.|[^"\\\\\\n]){1,1024})")`,
    `(?<page>https?://[^<>${ENDS}]+)`,
    // One that says which folder it starts from, or comes after an at sign.
    `(?<![^\\s(（「【《“‘：，。；、])(?:@?(?<path>(?:~|\\.{1,2}|[A-Za-z]:)?[\\\\/](?:\\\\.|[^\\\\${ENDS}])+)|@(?<named>[^@${ENDS}]+))`,
  ].join('|'),
  'g',
)

/** A path that Windows has, in which a backslash stands for itself. */
const OF_WINDOWS = /^(?:[A-Za-z]:|\\\\)/

/** A path without the backslashes that a shell takes away. */
function unquoted(path: string): string {
  return OF_WINDOWS.test(path) ? path : path.replace(/\\(.)/g, '$1')
}

/** What was found, up to where it ends; `null` where it is words after all. */
function pieceOf({ 0: found, groups = {} }: RegExpExecArray): MessagePiece | null {
  const { code, single, double, page, path, named } = groups
  if (code !== undefined) return { kind: 'code', text: found }
  const inQuotes = single ?? (double === undefined ? undefined : unquoted(double))
  if (inQuotes !== undefined) {
    if (found.startsWith('@') && inQuotes.endsWith('/')) {
      return { kind: 'folder', text: found, path: inQuotes }
    }
    // After an at sign, it is one of the session's folder, also with a space in it.
    const mention =
      fileMention(inQuotes) ?? (found.startsWith('@') ? fileMention(`./${inQuotes}`) : null)
    return mention === null ? null : { kind: 'file', text: found, mention }
  }
  const text = found.replace(AFTER, '')
  if (page !== undefined) {
    const address = browserLink(text)
    return address === null ? null : { kind: 'page', text, address }
  }
  const at = path === undefined ? named!.replace(AFTER, '') : unquoted(path.replace(AFTER, ''))
  if (text.startsWith('@') && at.endsWith('/')) return { kind: 'folder', text, path: at }
  const mention = fileMention(at)
  return mention === null ? null : { kind: 'file', text, mention }
}

/** Words, with the files they may name apart from the rest. */
function wordsIn(text: string): MessagePiece[] {
  return withMentions(text).map((part) =>
    typeof part === 'string'
      ? { kind: 'words', text: part }
      : { kind: 'file', text: `${part.path}${part.place}`, mention: part },
  )
}

/** A message, with what of it shows otherwise than its words apart from those: all of its pieces make up all of it. */
export function messagePieces(message: string): MessagePiece[] {
  if (message.length > MOST_READ) return [{ kind: 'words', text: message }]
  const pieces: MessagePiece[] = []
  const [command = ''] = COMMAND.exec(message) ?? []
  if (command !== '') pieces.push({ kind: 'command', text: command })
  /** Where the words start that are yet to be put among them. */
  let from = command.length
  PIECES.lastIndex = from
  for (let found = PIECES.exec(message); found !== null; found = PIECES.exec(message)) {
    const piece = pieceOf(found)
    if (piece === null) {
      PIECES.lastIndex = found.index + 1
      continue
    }
    if (found.index > from) pieces.push(...wordsIn(message.slice(from, found.index)))
    pieces.push(piece)
    from = found.index + piece.text.length
    PIECES.lastIndex = from
  }
  if (from < message.length) pieces.push(...wordsIn(message.slice(from)))
  return pieces
}
