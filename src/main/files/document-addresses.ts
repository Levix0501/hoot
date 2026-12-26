import { parse, postprocess, preprocess } from 'micromark'
import { gfm } from 'micromark-extension-gfm'
import { decodeString } from 'micromark-util-decode-string'
import {
  decodePart,
  entryReference,
  followReference,
  parentPath,
  referencePath,
  type EntryMove,
} from '../../shared/files'

/**
 * The addresses in a Markdown document that lead to other files: those of
 * its links and pictures, of the definitions that links name, and of the tags
 * written in HTML; not those in code. As entries of the folder move, the
 * document's, or what it leads to, its addresses change so that they lead
 * where they did.
 */

/** An address in a document. */
export interface DocumentAddress {
  /** Where it is in the document's text. */
  start: number
  end: number
  /** The address as it is written there. */
  written: string
  /**
   * What it is written in, which says what it can hold as it is: in Markdown
   * on its own (`bare`), or between `<` and `>` (`bracketed`), or in a tag.
   */
  form: 'bare' | 'bracketed' | 'html'
}

/** An HTML comment, whose tags count for nothing, or a tag. */
const COMMENT_OR_TAG = /<!--[\s\S]*?(?:-->|$)|<[A-Za-z](?:[^"'>]|"[^"]*"|'[^']*')*>/g
/** An attribute of a tag that holds an address, or for `srcset` several. */
const ATTRIBUTE = /\s((src|href|poster|srcset)\s*=\s*)("[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi
/** An address of a `srcset`, which the size it is for follows. */
const CANDIDATE = /((?:^|,)\s*)([^\s,]+)/g

/** The addresses in the tags of `html`, which starts at `offset` in its document. */
function htmlAddresses(html: string, offset: number): DocumentAddress[] {
  const found: DocumentAddress[] = []
  const add = (start: number, written: string) => {
    if (written !== '') found.push({ start, end: start + written.length, written, form: 'html' })
  }
  for (const { 0: tag, index: tagAt } of html.matchAll(COMMENT_OR_TAG)) {
    if (tag.startsWith('<!--')) continue
    for (const { 1: before = '', 2: name = '', 3: value = '', index: at } of tag.matchAll(
      ATTRIBUTE,
    )) {
      const quote = /^["']/.test(value) ? 1 : 0
      const held = value.slice(quote, value.length - quote)
      const start = offset + tagAt + at + 1 + before.length + quote
      if (name.toLowerCase() !== 'srcset') add(start, held)
      else {
        for (const candidate of held.matchAll(CANDIDATE)) {
          add(start + candidate.index + candidate[1]!.length, candidate[2]!)
        }
      }
    }
  }
  return found
}

/** The addresses in the Markdown document `text`, as GitHub reads it, in their order in it. */
export function documentAddresses(text: string): DocumentAddress[] {
  const found: DocumentAddress[] = []
  const tokens = parse({ extensions: [gfm()] })
    .document()
    .write(preprocess()(text, undefined, true))
  for (const [event, token] of postprocess(tokens)) {
    if (event !== 'enter') continue
    const start = token.start.offset
    const end = token.end.offset
    if (
      token.type === 'resourceDestinationString' ||
      token.type === 'definitionDestinationString'
    ) {
      const form = text[start - 1] === '<' ? 'bracketed' : 'bare'
      found.push({ start, end, written: text.slice(start, end), form })
    } else if (token.type === 'htmlFlow' || token.type === 'htmlText') {
      found.push(...htmlAddresses(text.slice(start, end), start))
    }
  }
  return found
}

/** What an address may come after, with the spaces before it, or in a quote the `>` of its next line. */
const ADDRESS_START = /(?:\]\(|\]:|\b(?:src|href|poster|(srcset))\s*=)[\s>]*/gi

/** A text as addresses are read: its escapes, and its `%xx`, stand for characters. */
function decoded(text: string): string {
  return decodeString(text).replace(/(?:%[\da-f]{2})+/gi, decodePart)
}

/**
 * Whether a document may have an address that `takes` takes, which is given
 * the text one may be in, to the end of its line: a quick look, which leaves
 * most documents unread.
 */
export function mayHaveAddress(text: string, takes: (text: string) => boolean): boolean {
  let looked = 0
  for (const { 0: start, 1: srcset, index } of text.matchAll(ADDRESS_START)) {
    const from = index + start.length
    // The addresses of a `srcset` can go on in the lines after it.
    const quote = srcset === undefined ? undefined : /^["']/.exec(text.slice(from, from + 1))?.[0]
    const end = text.indexOf(quote ?? '\n', from + 1)
    const to = end === -1 ? text.length : end
    if (to <= looked) continue
    looked = to
    if (takes(decoded(text.slice(from, to)))) return true
  }
  return false
}

/** The words of a name or of an address: its letters and digits, as the file system compares them. */
function wordsOf(text: string): string[] {
  return (
    text
      .normalize('NFC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  )
}

/**
 * Tells the texts that may have one of `names` in an address (see
 * {@link mayHaveAddress}), which has the words of the name however it is
 * written there.
 */
export function namesFinder(names: readonly string[]): (text: string) => boolean {
  const named = names.map(wordsOf)
  // One without words, or that reads as another itself, can be in any.
  if (named.some((words) => words.length === 0) || names.some((name) => decoded(name) !== name)) {
    return () => true
  }
  const firstWords = new Set(named.map((words) => words[0]))
  const lengths = [...new Set(named.map((words) => words.length))]
  const found = new Set(named.map((words) => words.join(' ')))
  return (text) => {
    const words = wordsOf(text)
    return words.some(
      (word, at) =>
        firstWords.has(word) &&
        lengths.some((length) => found.has(words.slice(at, at + length).join(' '))),
    )
  }
}

/** The characters a name cannot have in an address as they are, by what the address is written in. */
const RESERVED = {
  bare: /[\s\p{Cc}%?#:\\<>`]/gu,
  bracketed: /[\p{Cc}%?#:\\<>`]/gu,
  html: /[\s\p{Cc}%?#:\\<>`"'=&]/gu,
}

/** A name with every character encoded that an address may not have, `'` too, which can end one in HTML. */
function encoded(name: string): string {
  return encodeURIComponent(name).replaceAll("'", '%27')
}

/** Whether each parenthesis has its other one, without which a bare address would end there. */
function hasBalancedParentheses(address: string): boolean {
  let depth = 0
  for (const character of address) {
    if (character === '(') depth++
    if (character === ')' && --depth < 0) return false
  }
  return depth === 0
}

/** An address as it is once Markdown read it: its escapes stand for the characters after them. */
function read({ written, form }: Pick<DocumentAddress, 'written' | 'form'>): string {
  return form === 'html' ? written : decodeString(written)
}

/** An address as it is written in `form`, which {@link read} reads back. */
function write(address: string, form: DocumentAddress['form']): string {
  if (form === 'html') return address
  // A `|` would end the cell of a table.
  const written = address.replace(/\\(?=[!-/:-@[-`{-~]|$)|&(?=#?\w+;)|\|/g, '\\$&')
  if (form === 'bracketed') return written.replace(/[<>]/g, '\\$&')
  return (hasBalancedParentheses(address) ? written : written.replace(/[()]/g, '\\$&')).replace(
    /^</,
    '\\<',
  )
}

/**
 * A name as the file system compares it: every system but Linux takes names
 * that differ only in case, or in how an accent is made up, for the same one.
 */
function compared(name: string): string {
  return process.platform === 'linux' ? name : name.normalize('NFC').toLowerCase()
}

/** Whether the path `path` starts with `start`, both by their parts. */
function startsWith(path: readonly string[], start: readonly string[]): boolean {
  return start.every((part, index) => {
    const other = path[index]
    return other !== undefined && compared(part) === compared(other)
  })
}

function isSamePath(a: readonly string[] | null, b: readonly string[]): boolean {
  return a !== null && a.length === b.length && startsWith(a, b)
}

/** The parts of an entry's path. */
function partsOf(entry: string): string[] {
  return entry.split('/').filter(Boolean)
}

/** What an entry is told by: the same for every way to write its path that the file system takes. */
export function entryKey(entry: string): string {
  return partsOf(entry).map(compared).join('/')
}

/** Entries of a folder that moved, to be found by where they were. */
export class MovedEntries {
  private readonly moves: ReadonlyMap<string, EntryMove>

  /** `top` has the parts of the folder's path, from the root of its disk. */
  constructor(
    readonly top: readonly string[],
    moves: readonly EntryMove[],
  ) {
    this.moves = new Map(moves.map((move) => [entryKey(move.from), move]))
  }

  /** Whether an entry moved on its own, rather than with a folder it is in. */
  has(entry: string): boolean {
    return this.moves.has(entryKey(entry))
  }

  /** The place of what was at `place`, which is another when it moved. */
  follow(place: readonly string[]): readonly string[] {
    if (!startsWith(place, this.top)) return place
    const inTop = place.slice(this.top.length)
    let key = ''
    for (const [index, part] of inTop.entries()) {
      key += `${index === 0 ? '' : '/'}${compared(part)}`
      const move = this.moves.get(key)
      if (move !== undefined) return [...this.top, ...partsOf(move.to), ...inTop.slice(index + 1)]
    }
    return place
  }

  /** The path of the file that was at `file`. */
  pathOf(file: string): string {
    return this.follow([...this.top, ...partsOf(file)])
      .slice(this.top.length)
      .join('/')
  }
}

/**
 * The address that takes the place of `address` in the document that was at
 * `document.from` before the entries `moved` moved, and is at `document.to`
 * now, with the parts of the path it leads to; `null` when the one there does
 * as it is. It is written as the one there: from the top of the folder, or
 * from the document, with the names spelled the same, and the same query and
 * fragment. `earlier` is the address it was before an earlier move, which it
 * is again when that leads there.
 */
export function movedAddress(
  address: DocumentAddress,
  document: EntryMove,
  moved: MovedEntries,
  earlier?: string,
): { place: readonly string[]; written: string } | null {
  const { form } = address
  const { top } = moved
  const folderOf = (entry: string) => [...top, ...partsOf(parentPath(entry))]
  const asRead = read(address)
  const was = followReference(asRead, folderOf(document.from), top)
  if (was === null) return null
  const place = moved.follow(was)
  const after = folderOf(document.to)
  const leads = (written: string) =>
    isSamePath(followReference(read({ written, form }), after, top), place)
  const kept = earlier !== undefined && leads(earlier) ? earlier : address.written
  if (leads(kept)) return kept === address.written ? null : { place, written: kept }

  const path = referencePath(asRead)
  const fromTop = path.startsWith('/')
  // Some write every letter that is not ASCII as `%xx`, others as it is.
  const encodes = /%[89a-f][\da-f]/i.test(path)
  const spelled = new Map(path.split('/').map((step) => [compared(decodePart(step)), step]))
  const steps = entryReference([...(fromTop ? top : after), 'document'].join('/'), place.join('/'))
    .split('/')
    .map(
      (name) =>
        spelled.get(compared(name)) ??
        (encodes ? encoded(name) : name.replace(RESERVED[form], encoded)),
    )
  // With a `:` in it, the first name would be taken for a scheme.
  const fromHere = steps[0] !== '..' && (path.startsWith('./') || steps[0]!.includes(':'))
  const start = fromTop ? '/' : fromHere ? './' : ''
  const end = path.endsWith('/') ? '/' : ''
  const written = write(`${start}${steps.join('/')}${end}${asRead.slice(path.length)}`, form)
  // Not one that Markdown would read otherwise, such as one with a space.
  return leads(written) && !(form === 'bare' && /\s/.test(written)) ? { place, written } : null
}
