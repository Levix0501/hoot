/**
 * What an agent changed in its plan since the last version of it, shown in
 * the plan itself: the elements of its Markdown (see `markdownHtml`), with
 * what is new in an `ins`, and what is gone in an `s`, where it was.
 */
import type { ChatViewItem } from '../../shared/chat-view'

/** How many lines are new, and how many are gone; one that says something else is both. */
interface Counts {
  added: number
  removed: number
}

/** A plan with what changed in it, by the HTML of its blocks. */
export interface PlanChanges extends Counts {
  blocks: string[]
}

/** Which version of a plan one is, and the one before it. */
export interface PlanVersion {
  number: number
  before: string
}

/** An element of a plan with what changed in it. */
interface Part extends Counts {
  element: Element
}

/** What marks words as new, or as gone. */
type Mark = 'ins' | 's'

/** What has a line of its own, or starts with one. */
const LINES = 'p, h1, h2, h3, h4, h5, h6, li, th, td'
/** What an item of a list can have under its line. */
const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, ul, ol, pre, blockquote, table, hr'
/** What makes words stand out, which is no change of what they say. */
const EMPHASIS = 'strong, em, del'

/** How much two lines have in common at least that are taken for the same one, from 0 to 1, and two lists or the like, whose lines are looked at one by one. */
const SAME = { line: 0.5, block: 0.3 }
/** How many of the words of the shorter of two plans the other has at least, where that is another version of it. */
const SAME_PLAN = 0.5
/** A plan of up to so many lines is not cut short, however few of them changed. */
const SHORT_PLAN = 14
/** The most pairs that are looked at to tell what two versions have in common. */
const MOST_PAIRS = 1_000_000

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })

/** The words of a text, without what is between them. */
function wordsOf(text: string): string[] {
  return [...segmenter.segment(text)].filter((each) => each.isWordLike).map((each) => each.segment)
}

/** How many words two texts have in common, each as often as it is in both. */
function inCommon(before: readonly string[], now: readonly string[]): number {
  const left = new Map<string, number>()
  for (const word of before) left.set(word, (left.get(word) ?? 0) + 1)
  return now.filter((word) => {
    const count = left.get(word) ?? 0
    left.set(word, count - 1)
    return count > 0
  }).length
}

/** The words of the elements that were compared, each of which is with several others. */
const compared = new WeakMap<Element, string[]>()

function wordsIn(element: Element): string[] {
  const words = compared.get(element) ?? wordsOf(element.textContent)
  compared.set(element, words)
  return words
}

const isList = ({ localName }: Element) => localName === 'ul' || localName === 'ol'
const columnsIn = (table: Element) => table.querySelector('tr')?.childElementCount

/**
 * How much of what two elements say is the same, from 0 to 1, which is all of
 * it; 0 as well where it is too little for them to be the same one.
 */
function likeness(before: Element, now: Element): number {
  if (before.outerHTML === now.outerHTML) return 1
  if (before.localName !== now.localName && !(isList(before) && isList(now))) return 0
  if (now.localName === 'table' && columnsIn(before) !== columnsIn(now)) return 0
  const [old, words] = [wordsIn(before), wordsIn(now)]
  const same = inCommon(old, words)
  // One that says all that the other does, and more, may be far longer.
  const share = Math.max(
    (2 * same) / Math.max(old.length + words.length, 1),
    (0.8 * same) / Math.max(Math.min(old.length, words.length), 1),
  )
  const least = now.matches(`${LINES}, pre`) ? SAME.line : SAME.block
  return share < least ? 0 : share * 0.99
}

/**
 * Which of so many things are which of so many others, by their places, so
 * that they have as much in common as can be, in the same order.
 */
function matched(
  before: number,
  now: number,
  alike: (before: number, now: number) => number,
): [number, number][] {
  const least = Math.min(before, now)
  let start = 0
  while (start < least && alike(start, start) === 1) start += 1
  let end = 0
  while (end < least - start && alike(before - 1 - end, now - 1 - end) === 1) end += 1

  const [rows, columns] = [before - start - end, now - start - end]
  const pairs = Array.from({ length: start }, (_, at): [number, number] => [at, at])
  if (rows * columns <= MOST_PAIRS) {
    /** How much those from a row and a column on have in common at most. */
    const most = new Float64Array((rows + 1) * (columns + 1))
    const at = (row: number, column: number) => row * (columns + 1) + column
    const asOne = (row: number, column: number) => {
      const share = alike(start + row, start + column)
      return share === 0 ? 0 : share + most[at(row + 1, column + 1)]!
    }
    for (let row = rows - 1; row >= 0; row -= 1) {
      for (let column = columns - 1; column >= 0; column -= 1) {
        const others = [most[at(row + 1, column)]!, most[at(row, column + 1)]!]
        most[at(row, column)] = Math.max(asOne(row, column), ...others)
      }
    }
    let [row, column] = [0, 0]
    while (row < rows && column < columns && most[at(row, column)]! > 0) {
      const share = most[at(row, column)]!
      if (share === asOne(row, column)) {
        pairs.push([start + row, start + column])
        row += 1
        column += 1
      } else if (share === most[at(row + 1, column)]) row += 1
      else column += 1
    }
  }
  for (let left = end; left > 0; left -= 1) pairs.push([before - left, now - left])
  return pairs
}

const same = (before: string, now: string) => (before === now ? 1 : 0)

/** Two versions of something that is in order, from what is gone and new before the first that both have on. */
function* side<Thing>(
  before: readonly Thing[],
  now: readonly Thing[],
  alike: (before: Thing, now: Thing) => number,
): Generator<{ gone: readonly Thing[]; fresh: readonly Thing[]; both: [Thing, Thing] | null }> {
  const pairs = matched(before.length, now.length, (was, is) => alike(before[was]!, now[is]!))
  let [from, to] = [0, 0]
  for (const [was, is] of pairs) {
    const both: [Thing, Thing] = [before[was]!, now[is]!]
    yield { gone: before.slice(from, was), fresh: now.slice(to, is), both }
    ;[from, to] = [was + 1, is + 1]
  }
  yield { gone: before.slice(from), fresh: now.slice(to), both: null }
}

/** A piece of a line: a word, what is between two, or what is one thing, such as code or a link. */
interface Piece {
  says: string
  /** What is one thing; `null` for text. */
  whole: Element | null
  /** The emphasis it has, from the outside in: the same list for all of a text. */
  emphasis: readonly Element[]
}

function piecesOf(nodes: Iterable<Node>, emphasis: readonly Element[] = []): Piece[] {
  return [...nodes].flatMap((node): Piece[] => {
    if (!(node instanceof Element)) {
      const words = [...segmenter.segment(node.textContent ?? '')]
      return words.map(({ segment }) => ({ says: segment, whole: null, emphasis }))
    }
    if (node.matches(EMPHASIS)) return piecesOf(node.childNodes, [...emphasis, node])
    return [{ says: node.outerHTML, whole: node, emphasis }]
  })
}

/** The pieces of a line, without the white space at its end, as there is before a list under it. */
function linePieces(line: Iterable<Node>): Piece[] {
  const pieces = piecesOf(line)
  const last = pieces.findLastIndex(({ says }) => says.trim() !== '')
  return pieces.slice(0, last + 1)
}

/** Pieces that come one after the other, with their emphasis. */
function nodesOf(pieces: readonly Piece[]): Node[] {
  const nodes: Node[] = []
  /** The text that goes on in the next piece, if that is text of the same emphasis. */
  let last = null as { text: Text; emphasis: readonly Element[] } | null
  for (const { whole: thing, says, emphasis } of pieces) {
    if (thing === null && last?.emphasis === emphasis) {
      // As one text, in which a file can be named.
      last.text.data += says
      continue
    }
    const inner = thing?.cloneNode(true) ?? new Text(says)
    last = inner instanceof Text ? { text: inner, emphasis } : null
    const node = emphasis.reduceRight((within, each) => {
      const around = each.cloneNode(false)
      around.appendChild(within)
      return around
    }, inner)
    nodes.push(node)
  }
  return nodes
}

/** `nodes` with a mark; nothing for none. */
function marked(mark: Mark, nodes: readonly Node[]): Node[] {
  if (nodes.length === 0) return []
  const element = document.createElement(mark)
  element.append(...nodes)
  return [element]
}

/** Whether what is as it was between two changes is too little to be read by itself. */
function isSlight(pieces: readonly Piece[]): boolean {
  const letters = pieces.map(({ says }) => says.replace(/[^\p{L}\p{N}]/gu, ''))
  return letters.join('').length <= 2
}

/** A line with what changed in it, and whether anything did. */
function lineChanges(before: Iterable<Node>, now: Iterable<Node>): { nodes: Node[]; is: boolean } {
  const start: Piece[] = []
  const changes: { gone: Piece[]; fresh: Piece[]; kept: Piece[] }[] = []
  const alike = (was: Piece, is: Piece) => same(was.says, is.says)
  for (const { gone, fresh, both } of side(linePieces(before), linePieces(now), alike)) {
    const last = changes.at(-1)
    if (gone.length + fresh.length > 0) {
      if (last !== undefined && isSlight(last.kept)) {
        last.gone.push(...last.kept, ...gone)
        last.fresh.push(...last.kept, ...fresh)
        last.kept = []
      } else changes.push({ gone: [...gone], fresh: [...fresh], kept: [] })
    }
    if (both !== null) (changes.at(-1)?.kept ?? start).push(both[1])
  }
  const shown = changes.flatMap(({ gone, fresh, kept }) => [
    ...marked('s', nodesOf(gone)),
    ...marked('ins', nodesOf(fresh)),
    ...nodesOf(kept),
  ])
  return { nodes: [...nodesOf(start), ...shown], is: changes.length > 0 }
}

const saysSomething = (node: Node) =>
  node instanceof Element || (node.textContent ?? '').trim() !== ''

/** The line that `element` starts with, without the box of a task; empty where it is only around others. */
function lineOf(element: Element): Node[] {
  const nodes = [...element.childNodes]
  const block = nodes.findIndex((node) => node instanceof Element && node.matches(BLOCKS))
  const line = (block === -1 ? nodes : nodes.slice(0, block)).filter(
    (node) => !(node instanceof HTMLInputElement),
  )
  return line.some(saysSomething) ? line : []
}

const codeLines = (code: Element) => code.textContent.replace(/\n$/, '').split('\n')

/** How many lines an element has by itself; a row of a table is one. */
function ownLines(element: Element): number {
  if (element.localName === 'pre') return codeLines(element).length
  if (element.localName === 'tr') return 1
  if (element.matches('th, td') || !element.matches(LINES)) return 0
  return lineOf(element).length === 0 ? 0 : 1
}

/** How many lines there are in an element. */
function linesIn(element: Element): number {
  const all = [element, ...element.querySelectorAll('*')]
  return all.reduce((sum, each) => sum + ownLines(each), 0)
}

/** Code as a patch, each of whose lines says by its first character what it is. */
function patch(lines: readonly string[]): Element {
  const [block, code] = [document.createElement('pre'), document.createElement('code')]
  code.className = 'language-diff'
  code.textContent = `${lines.join('\n')}\n`
  block.append(code)
  return block
}

/** An element all of which is new, or gone. */
function whole(mark: Mark, element: Element): Part {
  const lines = linesIn(element)
  const counts = { added: mark === 'ins' ? lines : 0, removed: mark === 's' ? lines : 0 }
  // A place to put it in, so that code can be put in the place of code.
  const around = document.createElement('div')
  around.append(element.cloneNode(true))
  for (const each of around.querySelectorAll(LINES)) {
    const line = lineOf(each)
    const after = line.at(-1)?.nextSibling ?? null
    for (const node of marked(mark, line)) each.insertBefore(node, after)
    // It has no number among those there are now.
    if (mark === 's' && each.localName === 'li') each.setAttribute('data-gone', '')
  }
  for (const code of around.querySelectorAll('pre')) {
    code.replaceWith(patch(codeLines(code).map((line) => (mark === 'ins' ? '+' : '-') + line)))
  }
  return { element: around.firstElementChild!, ...counts }
}

/** Code with what changed in it, line by line. */
function codeChanges(before: Element, now: Element): Part {
  const lines: string[] = []
  const counts = { added: 0, removed: 0 }
  for (const { gone, fresh, both } of side(codeLines(before), codeLines(now), same)) {
    lines.push(...gone.map((line) => `-${line}`), ...fresh.map((line) => `+${line}`))
    if (both !== null) lines.push(` ${both[1]}`)
    counts.added += fresh.length
    counts.removed += gone.length
  }
  return { element: patch(lines), ...counts }
}

/** What is in an element, in this version and the one before, each with what changed in it. */
function partsOf(before: Iterable<Element>, now: Iterable<Element>, cuts: boolean): Part[] {
  const parts: Part[] = []
  for (const { gone, fresh, both } of side([...before], [...now], likeness)) {
    parts.push(...gone.map((each) => whole('s', each)), ...fresh.map((each) => whole('ins', each)))
    if (both !== null) parts.push(changesIn(both[0], both[1], cuts))
  }
  return parts
}

const isChanged = ({ added, removed }: Counts) => added + removed > 0

/** An element as it was, which stands back. */
function faint(element: Element): Element {
  let copy = element.cloneNode(true) as Element
  if (!copy.matches(`${LINES}, ul, ol, tr`)) {
    // Another is shown by a component of its own.
    const around = document.createElement('div')
    around.append(copy)
    copy = around
  }
  copy.setAttribute('data-same', '')
  return copy
}

/**
 * What shows of the parts of a plan, or of a list in it, with what is as it
 * was fainter. Where that `cuts` a long plan short, it is only what is beside
 * a change, the title that is under and the one of the plan, with a gap for
 * the rest.
 */
function shownOf(parts: readonly Part[], cuts: boolean): Element[] {
  const isTitle = (index: number) => /^h[1-6]$/.test(parts[index]!.element.localName)
  const isShown = parts.map((part, index) => {
    if (!cuts || [parts[index - 1], part, parts[index + 1]].some((each) => each && isChanged(each)))
      return true
    if (!isTitle(index)) return false
    const next = parts.findIndex((each, at) => at > index && (isChanged(each) || isTitle(at)))
    return index === 0 || (next !== -1 && isChanged(parts[next]!))
  })
  return parts.flatMap((part, index) => {
    if (isChanged(part)) return [part.element]
    // One alone takes no more room than its gap.
    if (isShown[index] || (isShown[index - 1] !== false && isShown[index + 1] !== false)) {
      return [faint(part.element)]
    }
    if (isShown[index - 1] === false) return []
    const gap = document.createElement(part.element.localName === 'li' ? 'li' : 'div')
    gap.setAttribute('data-gap', '')
    return [gap]
  })
}

const sumOf = (counts: readonly Counts[]): Counts => ({
  added: counts.reduce((sum, { added }) => sum + added, 0),
  removed: counts.reduce((sum, { removed }) => sum + removed, 0),
})

/** Puts `parts` at the end of what is in `element`. */
function filled(element: Element, parts: readonly Part[], cuts = false): Part {
  element.append(...shownOf(parts, cuts))
  return { element, ...sumOf(parts) }
}

/** An item of a list: what holds its line, which is a paragraph where its items are apart, and what is under that. */
function itemOf(item: Element): { holder: Element; line: Node[]; blocks: Element[] } {
  const first = item.firstElementChild
  const holder = first?.localName === 'p' && lineOf(item).length === 0 ? first : item
  const blocks = [...item.children].filter((each) => each !== holder && each.matches(BLOCKS))
  return { holder, line: lineOf(holder), blocks }
}

/** `element` with a line that says something else as one that is new and one that is gone. */
function ofLine(element: Element, is: boolean): Part {
  return { element, added: is ? 1 : 0, removed: is ? 1 : 0 }
}

/** An element that both versions have, with what changed in it. */
function changesIn(before: Element, now: Element, cuts: boolean): Part {
  const part = elementChanges(before, now, cuts)
  // As it is now where nothing is said otherwise.
  return isChanged(part) ? part : { ...part, element: now }
}

function elementChanges(before: Element, now: Element, cuts: boolean): Part {
  if (before.outerHTML === now.outerHTML) return ofLine(now, false)
  const copy = now.cloneNode(false) as Element
  switch (now.localName) {
    case 'pre':
      return codeChanges(before, now)
    case 'blockquote':
      return filled(copy, partsOf(before.children, now.children, false))
    case 'ul':
    case 'ol': {
      const parts = partsOf(before.children, now.children, cuts)
      let number = Number(now.getAttribute('start') ?? 1)
      for (const { element } of parts) {
        if (now.localName === 'ul' || element.hasAttribute('data-gone')) continue
        // What is gone, or cut, is between them.
        element.setAttribute('value', String(number))
        number += 1
      }
      return filled(copy, parts, cuts)
    }
    case 'li': {
      const [was, is] = [itemOf(before), itemOf(now)]
      const line = lineChanges(was.line, is.line)
      const box = is.holder.querySelector(':scope > input')
      const nodes = box === null ? line.nodes : [box.cloneNode(true), ...line.nodes]
      if (is.holder === now) copy.append(...nodes)
      else {
        const paragraph = document.createElement('p')
        paragraph.append(...nodes)
        copy.append(paragraph)
      }
      const rest = filled(copy, partsOf(was.blocks, is.blocks, false))
      return { element: copy, ...sumOf([ofLine(copy, line.is), rest]) }
    }
    case 'table': {
      const parts = ['thead', 'tbody'].map((name) => {
        const [was, is] = [before, now].map((table) => table.querySelectorAll(`${name} > tr`))
        return filled(document.createElement(name), partsOf(was!, is!, false))
      })
      copy.append(...parts.map(({ element }) => element))
      return { element: copy, ...sumOf(parts) }
    }
    case 'tr': {
      const changed = [...now.children].map((cell, index) => {
        const line = lineChanges(before.children[index]?.childNodes ?? [], cell.childNodes)
        const next = cell.cloneNode(false) as Element
        next.append(...line.nodes)
        copy.append(next)
        return line.is
      })
      return ofLine(copy, changed.includes(true))
    }
    default: {
      const line = lineChanges(before.childNodes, now.childNodes)
      copy.append(...line.nodes)
      return ofLine(copy, line.is)
    }
  }
}

/**
 * A plan with what changed in it since the version before, each by the
 * elements of its Markdown: all of it, or where it is long, what is around
 * its changes.
 */
export function planChanges(before: readonly Element[], now: readonly Element[]): PlanChanges {
  const cuts = now.reduce((sum, element) => sum + linesIn(element), 0) > SHORT_PLAN
  const plan = filled(document.createElement('div'), partsOf(before, now, cuts), cuts)
  const blocks = [...plan.element.children].map((element) => element.outerHTML)
  return { blocks, added: plan.added, removed: plan.removed }
}

/**
 * The plans of a conversation that are another version of the one before
 * them, which the user did not go by, each by the id of its item.
 */
export function planVersions(items: readonly ChatViewItem[]): ReadonlyMap<string, PlanVersion> {
  const versions = new Map<string, PlanVersion>()
  let last: { number: number; text: string; words: string[] } | null = null
  for (const item of items) {
    if (item.kind !== 'plan' || item.text === '') continue
    const { id, text } = item
    const words = wordsOf(text)
    let number = 1
    if (last !== null) {
      const least = Math.min(last.words.length, words.length) * SAME_PLAN
      if (inCommon(last.words, words) >= least) {
        number = last.number + 1
        versions.set(id, { number, before: last.text })
      }
    }
    last = item.approved ? null : { number, text, words }
  }
  return versions
}
