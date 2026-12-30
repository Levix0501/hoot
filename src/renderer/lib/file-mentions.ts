import { isFileName } from '../../shared/files'

/** A file that an agent names, as it writes it. */
export interface FileMention {
  path: string
  /** The place in it that is written after its path: `:12`, `:12:3`, `:12-20` or `#L12`; empty where none is. */
  place: string
  /** The line that starts at, from 1. */
  line: number | null
}

const PLACE = String.raw`:\d+(?:[:-]\d+)*|#L\d+(?:C\d+)?(?:-L?\d+(?:C\d+)?)?`
const PLACE_AT_END = new RegExp(`(?:${PLACE})$`)

/** Longer paths are none. */
const MAX_LENGTH = 1_024

/** What a path that can have spaces in it starts with: what else has some is no path, as `npm test`. */
const FROM_FOLDER = /^(?:~|\.{1,2}|[A-Za-z]:)?[\\/]/

/** What the address of anything else starts with, such as `https:` or `node:`; not a drive. */
const SCHEME = /^[A-Za-z][\w+.-]+:/

/** The path in the address of a file: `/tmp/My Notes.md` for `file:///tmp/My%20Notes.md`. */
function pathOfAddress(address: string): string {
  const path = address.replace(/^file:\/\//i, '')
  // Without the slash before a drive.
  return path.replace(/^\/(?=[A-Za-z]:)/, '')
}

/** The file that `text` names, all of it; `null` where it can name none. Whether it is there is another matter. */
export function fileMention(text: string): FileMention | null {
  if (text.length > MAX_LENGTH) return null
  const place = PLACE_AT_END.exec(text)?.[0] ?? ''
  const path = text.slice(0, text.length - place.length)
  if (SCHEME.test(path) || /\p{Cc}/u.test(path)) return null
  if (/\s/.test(path) && !FROM_FOLDER.test(path)) return null
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
  if (/^\.*$/.test(name) || (name === path && !isFileName(name))) return null
  const line = /\d+/.exec(place)
  return { path, place, line: line === null ? null : Number(line[0]) }
}

/** The file that a link of Markdown leads to, by its address there; `null` for any other link. */
export function linkedFile(address: string): FileMention | null {
  let path = pathOfAddress(address)
  try {
    path = decodeURI(path)
  } catch {
    // It has a percent sign of its own.
  }
  return fileMention(path)
}

/** The path of a file in the middle of a text: with an extension, which few other words have. */
const IN_TEXT = new RegExp(
  String.raw`(?<![\w\\/.:@~%#-])(?:~|\.{1,2}|[A-Za-z]:)?[\\/]?(?:[\w@.+[\]-]+[\\/])*[\w@.+[\]-]*\w\.[A-Za-z][\w-]*(?:${PLACE})?(?![\w\\/])`,
  'g',
)

/** A text, with the files it may name apart from the rest of it. */
export function withMentions(text: string): (string | FileMention)[] {
  const parts: (string | FileMention)[] = []
  let at = 0
  for (const { 0: found, index } of text.matchAll(IN_TEXT)) {
    const mention = fileMention(found)
    if (mention === null) continue
    if (index > at) parts.push(text.slice(at, index))
    parts.push(mention)
    at = index + found.length
  }
  if (at < text.length) parts.push(text.slice(at))
  return parts
}

/** What a path that says where it starts begins with: any other can leave out folders too. */
const WHOLE = /^(?:~|[\\/]|\.\.[\\/]|[A-Za-z]:[\\/])/

const inSlashes = (path: string) => path.replaceAll('\\', '/')

/**
 * The one of the files `used` that is meant by `name`, a name alone or the end
 * of a path; `null` where none is, or several could be.
 */
export function usedAs(name: string, used: readonly string[]): string | null {
  if (WHOLE.test(name)) return null
  const end = `/${inSlashes(name).replace(/^\.\//, '')}`
  const [file, ...others] = new Set(used.filter((path) => inSlashes(path).endsWith(end)))
  return others.length === 0 ? (file ?? null) : null
}
