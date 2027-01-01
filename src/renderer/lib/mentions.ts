import { parentPath, type FolderListing, type FoundFile } from '../../shared/files'
import { searchable } from '../../shared/search'
import { fileIndex, listedFiles, readTyped, type FileIndex } from './file-search'

/**
 * What a path cannot have in it, or at its end, to go without quotes: a
 * message is read up to there (see `messagePieces`).
 */
const NEEDS_QUOTES = /[\s'`@，。；：、！？“”]|[.,;:!?)\]}）】》」』’…]$/

/** How a message names a file or a folder of its session's folder, by its path there: `@src/app.ts`, in quotes where it has to be. */
export function mentionText(path: string): string {
  return NEEDS_QUOTES.test(path) ? `@"${path}"` : `@${path}`
}

/**
 * An at sign that starts a mention, with what is typed after it: at the start
 * of a line, after a space or an opening bracket, or in a text that is written
 * without spaces. Elsewhere it is a part of a word, as in an email address.
 */
const TYPED =
  /(?:^|[\s([{'"\p{Ps}\p{Pi}，。；：、！？…）】》」』”’\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}])@([^\s@]*)$/u

/** A place in a file, which is typed once the file is named. */
const PLACE = /:\d[\d:-]*$/

/** What is typed of a mention right before the caret, and where its at sign is in `before`; `null` where none is. */
export function typedMention(before: string): { query: string; start: number } | null {
  const query = TYPED.exec(before)?.[1]
  if (query === undefined || PLACE.test(query)) return null
  return { query, start: before.length - query.length - 1 }
}

/** The files of a folder and the folders they are in, to look through: a folder's path ends with a slash. */
export function mentionIndex(files: readonly string[]): FileIndex {
  // No message can name a path with a quote in it.
  const named = files.filter((path) => !path.includes('"'))
  const folders = new Set<string>()
  for (const path of named) {
    for (let at = parentPath(path); at !== '' && !folders.has(at); at = parentPath(at)) {
      folders.add(at)
    }
  }
  // Without the slash, so that they are found by their names, and what is in them once it is typed.
  const found = [...folders].map((path) => ({ path, lower: searchable(path.slice(0, -1)) }))
  return [...found, ...fileIndex(named)]
}

/** The files and folders listed for what is typed of a mention, the likeliest first (see `listedFiles`). */
export function listedMentions(
  query: string,
  { changed }: Pick<FolderListing, 'changed'>,
  index: FileIndex,
): FoundFile[] {
  const named = changed.filter((path) => !path.includes('"'))
  return listedFiles(readTyped(query), named, index, null)
}

/** What a path goes on with, so that it is another one: `@src/app.tsx` does not name `src/app.ts`. */
const GOES_ON = /^(?:[\w/\\-]|\.\w)/

/** A line of a message, with what it names of the paths `picked` apart from its words. */
export function withPicked(
  line: string,
  picked: ReadonlySet<string>,
): (string | { path: string })[] {
  const parts: (string | { path: string })[] = []
  let from = 0
  for (let at = line.indexOf('@'); at !== -1; at = line.indexOf('@', at + 1)) {
    if (at < from || (at > 0 && !/\s/.test(line[at - 1]!))) continue
    let longest = ''
    for (const path of picked) {
      const text = mentionText(path)
      const isNamed = line.startsWith(text, at) && !GOES_ON.test(line.slice(at + text.length))
      if (isNamed && path.length > longest.length) longest = path
    }
    if (longest === '') continue
    if (at > from) parts.push(line.slice(from, at))
    parts.push({ path: longest })
    from = at + mentionText(longest).length
  }
  if (from < line.length) parts.push(line.slice(from))
  return parts
}
