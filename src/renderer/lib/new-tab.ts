import { shownAddress, typedAddress } from '../../shared/browser'
import { parentPath, type FoundFile } from '../../shared/files'
import { messages } from '../../shared/i18n/messages'
import { searchable } from '../../shared/search'
import { getTool } from '../../shared/tools'
import type { AgentChoice } from './agent-choices'

/** What the `+` of a pane opens there, as its panel lists it, or what stands in the place of the agents. */
export type NewTabItem =
  /** A session of an agent. */
  | { kind: 'agent'; agent: AgentChoice }
  | { kind: 'terminal' }
  /** A browser tab to type an address in. */
  | { kind: 'browser' }
  /** A page, with what serves it, where that is known. */
  | { kind: 'page'; url: string; by: string | null }
  /** A file, by its path as its tab has it, with the folder it is in as it is shown. */
  | { kind: 'file'; path: string; folder: string }
  /** The Agents page, while no agent of this computer's can start a session. */
  | { kind: 'set-up' }
  /** Not to pick: that the agents are being checked for, or that another computer has none. */
  | { kind: 'checking' }
  | { kind: 'no-agents' }

/** How many of the pages served now are offered. */
const MAX_PAGES = 3

/** How many rows Browser, the pages and the files make at least, given the files for it. */
const MIN_ROWS = 6

/** How many files found by their names are listed. */
const MAX_FOUND = 8

/** Tells the items of a panel apart. */
export function itemKey(item: NewTabItem): string {
  switch (item.kind) {
    case 'agent':
      return `agent:${item.agent.id}`
    case 'page':
      return `page:${item.url}`
    case 'file':
      return `file:${item.path}`
    default:
      return item.kind
  }
}

/** Whether an item can be picked. */
export function canPick(item: NewTabItem): boolean {
  return item.kind !== 'checking' && item.kind !== 'no-agents'
}

/** The words typed text is looked for in. */
function wordsOf(item: NewTabItem): string {
  switch (item.kind) {
    case 'agent': {
      const { harness, name, model, effort } = item.agent
      return `${name} ${getTool(harness).label} ${model ?? ''} ${effort ?? ''}`
    }
    case 'terminal':
      return messages().newTab.words.terminal
    case 'browser':
      return messages().newTab.words.browser
    case 'page':
      return `${shownAddress(item.url)} ${item.by ?? ''}`
    case 'file':
      return item.path
    default:
      return ''
  }
}

/** A file of the panel's folder, by its path there. */
function fileItem(path: string): NewTabItem {
  return { kind: 'file', path, folder: parentPath(path).replace(/\/$/, '') }
}

/**
 * What is offered beside the sessions that can start: Browser, the pages
 * served now, and as many of the files changed last as go beside the
 * `sessions` rows of those, or a few more than those rows when they are few.
 */
export function pagesAndFiles(
  pages: readonly { url: string; by: string }[],
  changed: readonly string[],
  sessions: number,
): NewTabItem[] {
  const served = pages
    .slice(0, MAX_PAGES)
    .map(({ url, by }) => ({ kind: 'page' as const, url, by }))
  const room = Math.max(MIN_ROWS, sessions) - 1 - served.length
  return [{ kind: 'browser' }, ...served, ...changed.slice(0, room).map(fileItem)]
}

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
  return name.startsWith(words[0]!) ? 1 : 2
}

/**
 * The files whose paths hold all of `words`, in lowercase: first the one
 * named so, then those whose names start with the first, then the others
 * whose names hold them all; of the ones alike, the shorter paths first.
 */
export function searchFiles(files: FileIndex, words: readonly string[]): string[] {
  if (words.length === 0) return []
  const found: Ranked[] = []
  for (const { path, lower } of files) {
    const rank = rankOf(lower, words)
    if (rank === null) continue
    const file = { path, rank }
    if (found.length === MAX_FOUND && compareRanked(file, found.at(-1)!) > 0) continue
    found.push(file)
    found.sort(compareRanked)
    if (found.length > MAX_FOUND) found.pop()
  }
  return found.map(({ path }) => path)
}

/** What is typed or pasted in the panel's field, as it is taken. */
export interface Typed {
  /** The words files and the items offered are looked for by, in lowercase. */
  words: string[]
  /** The address it may be; `null` when it can be none. */
  url: string | null
  /** Whether it is an address and nothing else: with its scheme, or of this computer or an IP address. */
  isAddress: boolean
  /** Whether it is written as a path. */
  isPath: boolean
}

/** Reads what is typed or pasted in the panel's field; `null` while it is empty. */
export function readTyped(text: string): Typed | null {
  const line = text.trim()
  if (line === '') return null
  const url = typedAddress(line)
  // As it was copied: in quotes, with a line and a column after it, or with a shell's backslashes.
  const plain = line
    .replace(/^(['"`])(.*)\1$/, '$2')
    .replace(/:\d*(?::\d*)?$/, '')
    .replace(/\\(?=\s)/g, '')
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
  const isAddress = /^https?:/i.test(line) || url?.startsWith('http:') === true
  return {
    words: searchable(plain).split(/\s+/).filter(Boolean),
    url,
    isAddress,
    isPath: !isAddress && /[/\\]|^~/.test(line),
  }
}

/**
 * Whether what may name the site at `url` is rather the path of a file here
 * mistyped: it starts in a folder there is, or is but a name that ends as
 * others do, as `bagde.tsx` does where there are files in `.tsx`.
 */
function isMistypedPath(url: string, files: FileIndex): boolean {
  const { hostname, pathname } = new URL(url)
  if (pathname !== '/') return files.some(({ lower }) => lower.startsWith(`${hostname}/`))
  const ending = hostname.slice(hostname.lastIndexOf('.'))
  return files.some(({ lower }) => lower.endsWith(ending))
}

/**
 * What the panel lists for what is typed, the likeliest first. For an
 * address, the pages served now that it starts to name, then its own. For
 * anything else, the file it leads to as a path (`file`), the items offered
 * that match it, the files of the folder it finds, and when there is no such
 * file, the page of the site it may name, such as `example.com`; not while
 * that is not known yet (`file` is `undefined`), nor for a path mistyped.
 */
export function typedItems(
  { words, url, isAddress }: Typed,
  offered: readonly NewTabItem[],
  files: FileIndex,
  file: FoundFile | null | undefined,
): NewTabItem[] {
  const page: NewTabItem[] = url === null ? [] : [{ kind: 'page', url, by: null }]
  if (isAddress) {
    const started = url === null ? null : shownAddress(url)
    const pages = offered.filter(
      (item) =>
        item.kind === 'page' && started !== null && shownAddress(item.url).startsWith(started),
    )
    return unique([...pages, ...page])
  }
  const matching = offered.filter((item) => {
    const text = searchable(wordsOf(item))
    return canPick(item) && words.every((word) => text.includes(word))
  })
  const items: NewTabItem[] = [
    ...(file ? [{ kind: 'file' as const, ...file }] : []),
    ...matching,
    ...searchFiles(files, words).map(fileItem),
  ]
  const isSite =
    url !== null &&
    file === null &&
    !items.some((item) => item.kind === 'file') &&
    !isMistypedPath(url, files)
  return unique(isSite ? [...items, ...page] : items)
}

/**
 * The item an arrow key goes to from `active`, `null` for none, over columns
 * of items next to each other: up and down around its column, from none to
 * the first one's ends; left and right to the same row of the next column,
 * from none to the outer one's first. `null` when the key goes nowhere, as
 * left and right in a single column.
 */
export function itemAfter(
  key: string,
  active: NewTabItem | null,
  columns: readonly (readonly NewTabItem[])[],
): NewTabItem | null {
  const down = key === 'ArrowDown'
  const right = key === 'ArrowRight'
  const at = active === null ? -1 : columns.findIndex((column) => column.includes(active))
  if (down || key === 'ArrowUp') {
    const column = (columns[Math.max(at, 0)] ?? []).filter(canPick)
    const row = at === -1 ? (down ? -1 : 0) : column.indexOf(active!)
    return column.at((row + (down ? 1 : -1)) % column.length) ?? null
  }
  if ((right || key === 'ArrowLeft') && columns.length > 1) {
    const to = at === -1 ? (right ? columns.length - 1 : 0) : at + (right ? 1 : -1)
    const column = columns[to]
    if (column === undefined) return null
    const row = at === -1 ? 0 : columns[at]!.indexOf(active!)
    const beside = Math.min(row, column.length - 1)
    return column.slice(beside).find(canPick) ?? column.slice(0, beside).findLast(canPick) ?? null
  }
  return null
}

function unique(items: readonly NewTabItem[]): NewTabItem[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = itemKey(item)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
