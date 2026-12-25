import { parentPath, type FoundFile } from '../../shared/files'
import { searchable } from '../../shared/search'

/** How many files are listed. */
const MAX_LISTED = 50

/** A folder's files as they are looked through: each one's path, and that in lowercase. */
export type FileIndex = readonly { path: string; lower: string }[]

export function fileIndex(files: readonly string[]): FileIndex {
  return files.map((path) => ({ path, lower: searchable(path) }))
}

/** A file found, and where it comes among the others (see `rankOf`). */
interface Ranked {
  path: string
  rank: number
}

function compareRanked(a: Ranked, b: Ranked): number {
  return a.rank - b.rank || a.path.length - b.path.length || (a.path < b.path ? -1 : 1)
}

/** Where a file comes among those found: by its name being `words`, then by where they are in it. */
function rankOf(lower: string, words: readonly string[]): number | null {
  if (!words.every((word) => lower.includes(word))) return null
  const name = lower.slice(lower.lastIndexOf('/') + 1)
  if (name === words.join(' ')) return 0
  if (!words.every((word) => name.includes(word))) return 3
  return name.startsWith(words[0] ?? '') ? 1 : 2
}

/**
 * The files whose paths hold all of `words`, in lowercase: first the one
 * named so, then those whose names start with the first, then the others
 * whose names hold them all; of the ones alike, the shorter paths first.
 */
export function searchFiles(files: FileIndex, words: readonly string[]): string[] {
  const found: Ranked[] = []
  for (const { path, lower } of files) {
    const rank = rankOf(lower, words)
    if (rank === null) continue
    const file = { path, rank }
    if (found.length === MAX_LISTED && compareRanked(file, found.at(-1)!) > 0) continue
    found.push(file)
    found.sort(compareRanked)
    if (found.length > MAX_LISTED) found.pop()
  }
  return found.map(({ path }) => path)
}

/** What is typed or pasted to find a file by, as it is taken. */
export interface Typed {
  /** The words files are looked for by, in lowercase. */
  words: string[]
  /** Whether it is written as a path. */
  isPath: boolean
}

/** Reads what is typed or pasted to find a file by; `null` while that is nothing. */
export function readTyped(text: string): Typed | null {
  const line = text.trim()
  if (line === '') return null
  // As it was copied: in quotes, with a line and a column after it, or with a shell's backslashes.
  const plain = line
    .replace(/^(['"`])(.*)\1$/, '$2')
    .replace(/:\d*(?::\d*)?$/, '')
    .replace(/\\(?=\s)/g, '')
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
  return { words: searchable(plain).split(/\s+/).filter(Boolean), isPath: /[/\\]|^~/.test(line) }
}

/**
 * The files of a folder listed for what is typed, the likeliest first: the
 * one it leads to as a path (`file`), if any, then those it finds (see
 * `searchFiles`). Before anything is typed, those changed last, then the
 * others, the shorter paths first.
 */
export function listedFiles(
  typed: Typed | null,
  changed: readonly string[],
  files: FileIndex,
  file: FoundFile | null,
): FoundFile[] {
  const paths =
    typed === null ? [...changed, ...searchFiles(files, [])] : searchFiles(files, typed.words)
  const listed = [...new Set(paths)]
    .filter((path) => path !== file?.path)
    .map((path) => ({ path, folder: parentPath(path).replace(/\/$/, '') }))
  return (file === null ? listed : [file, ...listed]).slice(0, MAX_LISTED)
}
