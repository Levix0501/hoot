import type { ToolCall, ToolPart } from '../../shared/chat-view'
import { perFile } from '../../shared/conversation-parts'
import type { Messages } from '../../shared/i18n/messages'
import { withoutColors } from './colored-text'
import { markdownHtml } from './markdown-html'
import { isThought, purposeOf, stepText, thoughtTitle, type ShownItem, type Step } from './steps'

/** How many matches one session collects at most, so that a single letter stays responsive in a long conversation. */
export const MAX_MATCHES = 5_000

/** How far below the top of the conversation a match has to stay, clear of the floating find bar and sticky headers. */
export const TOP_CLEARANCE = 72

/** How far above the bottom of the conversation it has to stay, clear of the fade there. */
export const BOTTOM_CLEARANCE = 48

/** How long a collapsible panel takes to open (`UNFOLDS`), plus a frame, before the position of a match is checked again. */
export const REVEAL_SETTLE_MS = 340

/** What a conversation's items are to open to show the active match when find steps onto folded text. */
export interface FindReveal {
  itemId: string
  stepId: string | null
  /** A new value each time, so that a panel opens again. */
  nonce: number
}

interface FindMatchBase {
  itemId: string
  stepId: string | null
  /** Which match this is of its unit: the item, or a step within it. */
  occurrence: number
}

/** Text that is in the DOM now, and the range it spans. */
export interface DomFindMatch extends FindMatchBase {
  kind: 'dom'
  range: Range
}

/** Text that is folded away, which a pure extractor found. */
export interface FoldedFindMatch extends FindMatchBase {
  kind: 'folded'
}

export type FindMatch = DomFindMatch | FoldedFindMatch

/** What a scan of the conversation found. */
export interface FindScan {
  matches: FindMatch[]
  capped: boolean
}

/** What the folded text of a step needs to be said the way the step says it. */
export interface FoldedContext {
  folder: string
  words: Messages['chatView']
}

/** Which parts of an item are folded away now. */
export interface FoldedOptions {
  /** Whether a `Steps` run is collapsed; true unless told otherwise. */
  groupClosed?: boolean
  /** Ids of the step rows whose body is collapsed while an open run shows them. */
  closedSteps?: ReadonlySet<string>
  /** Whether a plan is collapsed; true unless told otherwise. */
  planClosed?: boolean
  /** Whether a compacted summary is collapsed; true unless told otherwise. */
  compactedClosed?: boolean
}

/** What a scan walks. */
export interface FindScanInput {
  /** The conversation scroller, or anything around `[data-find-item]` elements. */
  root: ParentNode
  /** Conversation items by id, for the text that folds away. */
  models?: ReadonlyMap<string, ShownItem>
  query: string
  context?: FoldedContext
  limit?: number
}

/** The query as it is matched: trimmed, and lowercased; empty for none. */
export function findQuery(query: string): string {
  return query.trim().toLowerCase()
}

/** The starts of the non-overlapping occurrences of lowercased `needle` in lowercased `text`. */
function occurrencesIn(lowerText: string, needle: string): number[] {
  const found: number[] = []
  if (needle === '') return found
  let from = 0
  for (;;) {
    const at = lowerText.indexOf(needle, from)
    if (at === -1) break
    found.push(at)
    from = at + needle.length
  }
  return found
}

/** How many times `query` occurs in the text of one block. */
export function countInText(text: string, query: string): number {
  const needle = findQuery(query)
  if (needle === '') return 0
  return occurrencesIn(text.toLowerCase(), needle).length
}

/** The unit key of an item or one of its steps. */
function unitKey(itemId: string, stepId: string | null): string {
  return `${itemId}\u0000${stepId ?? '\u0001'}`
}

/* -------------------------------------------------------------------------- */
/* Folded text                                                                 */
/* -------------------------------------------------------------------------- */

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
}

/** The characters that HTML entities stand for. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body.startsWith('#')) {
      const code =
        body[1] === 'x' || body[1] === 'X'
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole
  })
}

const BLOCK_TAG_PATTERN =
  'p|div|li|h[1-6]|tr|th|td|pre|blockquote|dt|dd|hr|section|table|ul|ol|thead|tbody|figure|figcaption'

/** What HTML shows as text, one block on each line. */
function htmlText(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(new RegExp(`</?(?:${BLOCK_TAG_PATTERN})\\b[^>]*>`, 'gi'), '\n')
      .replace(/<[^>]*>/g, ''),
  )
}

/** A text without its whitespace runs, as normal HTML shows it. */
function collapsed(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** Markdown as the blocks of text it shows, with code blocks keeping their spaces and lines. */
function markdownBlocks(markdown: string): string[] {
  const html = markdownHtml(markdown)
  const blocks: string[] = []
  const pushNormal = (part: string) => {
    for (const line of htmlText(part).split('\n')) {
      const text = collapsed(line)
      if (text !== '') blocks.push(text)
    }
  }
  let last = 0
  for (const match of html.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi)) {
    const at = match.index ?? 0
    pushNormal(html.slice(last, at))
    const code = decodeEntities(match[1]!.replace(/<[^>]*>/g, ''))
    for (const line of code.split('\n')) if (line.trim() !== '') blocks.push(line)
    last = at + match[0].length
  }
  pushNormal(html.slice(last))
  return blocks
}

/** Plain multiline text as lines that keep their spaces, as in code and output. */
function plainLines(text: string): string[] {
  return text.split('\n').filter((line) => line.trim() !== '')
}

/** A plain single-line text as HTML shows it. */
function plainLine(text: string): string[] {
  const line = collapsed(text)
  return line === '' ? [] : [line]
}

/** What a tool was given as a value, the way `ToolParts`'s `Input` shows it. */
function valueText(value: unknown): string {
  if (typeof value === 'string') return value
  const line = JSON.stringify(value)
  return line.length <= 80 ? line : JSON.stringify(value, null, 2)
}

/** The lines a file edit shows in a unified diff: each unchanged line once, with removed and added lines. */
function unifiedEditLines(before: string, after: string): string[] {
  const oldLines = before === '' ? [] : before.split('\n')
  const newLines = after === '' ? [] : after.split('\n')
  let start = 0
  while (
    start < oldLines.length &&
    start < newLines.length &&
    oldLines[start] === newLines[start]
  ) {
    start += 1
  }
  let oldEnd = oldLines.length
  let newEnd = newLines.length
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd -= 1
    newEnd -= 1
  }
  const prefix = oldLines.slice(0, start)
  const suffix = oldLines.slice(oldEnd)
  const a = oldLines.slice(start, oldEnd)
  const b = newLines.slice(start, newEnd)
  if (a.length === 0 && b.length === 0) return plainLines([...prefix, ...suffix].join('\n'))
  if (a.length * b.length > 1_000_000) {
    return plainLines([...prefix, ...a, ...b, ...suffix].join('\n'))
  }
  const cols = b.length + 1
  const lcs = new Uint32Array((a.length + 1) * cols)
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      lcs[i * cols + j] =
        a[i - 1] === b[j - 1]
          ? lcs[(i - 1) * cols + j - 1]! + 1
          : Math.max(lcs[(i - 1) * cols + j]!, lcs[i * cols + j - 1]!)
    }
  }
  const middle: string[] = []
  let i = a.length
  let j = b.length
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      middle.push(a[i - 1]!)
      i -= 1
      j -= 1
      continue
    }
    const up = i > 0 ? lcs[(i - 1) * cols + j]! : -1
    const left = j > 0 ? lcs[i * cols + j - 1]! : -1
    if (i > 0 && (j === 0 || up >= left)) {
      middle.push(a[i - 1]!)
      i -= 1
    } else {
      middle.push(b[j - 1]!)
      j -= 1
    }
  }
  return plainLines([...prefix, ...middle.toReversed(), ...suffix].join('\n'))
}

const PATCH_HEADER =
  /^(?:diff --git |index [0-9a-f]+\.\.|old mode |new mode |deleted file mode |new file mode |rename (?:from|to) |copy (?:from|to) |similarity index |--- |\+\+\+ |Binary files )/

/** The content lines a unified patch shows, without file headers, hunk markers or leading diff signs. */
function patchLines(patch: string): string[] {
  const lines: string[] = []
  let inHunk = false
  let sawHeader = false
  for (const raw of patch.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      inHunk = false
      sawHeader = true
      continue
    }
    if (raw.startsWith('\\ No newline at end of file')) continue
    if (/^@@ .* @@/.test(raw)) {
      inHunk = true
      continue
    }
    if (!inHunk && PATCH_HEADER.test(raw)) {
      sawHeader = true
      continue
    }
    const line =
      (inHunk || sawHeader) && (raw.startsWith('+') || raw.startsWith('-') || raw.startsWith(' '))
        ? raw.slice(1)
        : raw
    if (line.trim() !== '') lines.push(line)
  }
  return lines
}

/** Whether a part is of the text of the file a call is about. */
function isOfFile({ kind }: ToolPart): boolean {
  return kind === 'code' || kind === 'edit' || kind === 'patch'
}

/** One part of a call as text blocks, the way the card shows it. */
function partBlocks(part: ToolPart, headerHasPurpose: boolean, blocks: string[]): void {
  switch (part.kind) {
    case 'command':
      if (
        part.purpose !== undefined &&
        part.purpose !== '' &&
        !headerHasPurpose &&
        !part.text.includes(part.purpose)
      ) {
        blocks.push(...plainLine(part.purpose))
      }
      blocks.push(...plainLines(part.text))
      break
    case 'code':
      blocks.push(...plainLines(part.text))
      break
    case 'input':
      for (const [name, value] of Object.entries(part.input)) {
        if (value === undefined) continue
        blocks.push(...plainLines(name))
        blocks.push(...plainLines(valueText(value)))
      }
      break
    case 'edit':
      blocks.push(...unifiedEditLines(part.before, part.after))
      break
    case 'patch':
      blocks.push(...patchLines(part.patch))
      break
    case 'output':
      blocks.push(...plainLines(withoutColors(part.text)))
      break
    case 'prose':
      blocks.push(...markdownBlocks(part.text))
      break
    case 'todos':
      for (const todo of part.todos) blocks.push(...plainLine(todo.text))
      break
    case 'pages':
      for (const page of part.pages) {
        blocks.push(
          ...plainLine(page.title),
          ...plainLine(page.address),
          ...plainLine(page.excerpt),
        )
      }
      break
  }
}

/** What the parts of a call show as text, in the order that the card shows them. */
function callBlocks(call: ToolCall, headerHasPurpose: boolean): string[] {
  const blocks: string[] = []
  const command = call.parts.find((part) => part.kind === 'command')
  if (command !== undefined) {
    partBlocks(command, headerHasPurpose, blocks)
    const output = call.parts.find((part) => part.kind === 'output')
    if (output !== undefined) partBlocks(output, headerHasPurpose, blocks)
    for (const part of call.parts) {
      if (part === command || part === output) continue
      partBlocks(part, headerHasPurpose, blocks)
    }
    return blocks
  }
  const files = perFile(call)
  for (const each of files) showCallParts(each, files.length > 1, blocks)
  if (files.length > 1) {
    for (const part of call.parts) partBlocks(part, purposeOf(call) !== '', blocks)
  }
  return blocks
}

/** Adds what one file of a call shows to `into`, its parts before the rest when it is one of several. */
function showCallParts(each: ToolCall, isOneOfSeveral: boolean, into: string[]): void {
  const header = purposeOf(each) !== ''
  if (each.file === null) {
    for (const part of each.parts) partBlocks(part, header, into)
    return
  }
  const own = each.parts.filter(isOfFile)
  const rest = each.parts.filter((part) => !isOfFile(part))
  if (own.length === 0 && !isOneOfSeveral) {
    for (const part of rest) partBlocks(part, header, into)
    return
  }
  for (const part of own) partBlocks(part, header, into)
  for (const part of rest) partBlocks(part, header, into)
}

/** The body of a step as text blocks, without its header line. */
function stepBodyBlocks(step: Step, headerHasPurpose: boolean): string[] {
  if (isThought(step)) return markdownBlocks(step.text)
  return callBlocks(step, headerHasPurpose)
}

/** What the header line of a step says when its run is open, which is what a step row shows. */
function headerText(step: Step, context?: FoldedContext): string[] {
  const purpose = purposeOf(step)
  if (purpose !== '') return plainLine(purpose)
  if (context === undefined) {
    if (isThought(step)) return plainLine(thoughtTitle(step))
    return plainLine(step.subject || step.file || step.name)
  }
  return plainLine(stepText(step, context.folder, context.words))
}

/** The matches `query` has in the text that `item` folds away, by its options. */
export function foldedMatchesOf(
  item: ShownItem,
  query: string,
  options: FoldedOptions = {},
  context?: FoldedContext,
): FoldedFindMatch[] {
  const needle = findQuery(query)
  if (needle === '') return []
  const matches: FoldedFindMatch[] = []
  const add = (stepId: string | null, blocks: readonly string[]) => {
    let occurrence = 0
    for (const block of blocks) {
      for (let count = occurrencesIn(block.toLowerCase(), needle).length; count > 0; count -= 1) {
        matches.push({ kind: 'folded', itemId: item.id, stepId, occurrence })
        occurrence += 1
      }
    }
  }
  if (item.kind === 'steps') {
    const groupClosed = options.groupClosed ?? true
    if (groupClosed) {
      if (item.steps.length === 1) {
        const only = item.steps[0]!
        const purposeInHeader = only.status === 'running' && purposeOf(only) !== ''
        add(only.id, stepBodyBlocks(only, purposeInHeader))
      } else {
        for (const step of item.steps) {
          add(step.id, [
            ...headerText(step, context),
            ...stepBodyBlocks(step, purposeOf(step) !== ''),
          ])
        }
      }
    } else if (options.closedSteps !== undefined) {
      for (const step of item.steps) {
        if (!options.closedSteps.has(step.id)) continue
        add(step.id, stepBodyBlocks(step, purposeOf(step) !== ''))
      }
    }
  } else if (item.kind === 'plan') {
    if (options.planClosed ?? true) add(null, markdownBlocks(item.text))
  } else if (item.kind === 'compacted') {
    if ((options.compactedClosed ?? true) && item.summary !== '') {
      add(null, markdownBlocks(item.summary))
    }
  }
  return matches
}

/* -------------------------------------------------------------------------- */
/* DOM walking                                                                 */
/* -------------------------------------------------------------------------- */

const SKIP_SELECTOR = '[data-find-ignore], [aria-hidden="true"], [inert], [hidden], .sr-only'

const BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'LI',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'TR',
  'TH',
  'TD',
  'PRE',
  'BLOCKQUOTE',
  'DT',
  'DD',
  'BR',
  'HR',
  'SECTION',
])

const IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE'])

const SVG_NS = 'http://www.w3.org/2000/svg'

/** What a Mermaid card shown as a diagram listens for to switch to its source. */
export const MERMAID_REVEAL_EVENT = 'hoot:find-reveal-mermaid'

/** The source a Mermaid card keeps, whether shown as a diagram or still loading. */
function mermaidSourceOf(card: Element): string {
  if (card.hasAttribute('data-find-mermaid')) {
    return card.querySelector('[data-find-mermaid-source]')?.textContent ?? ''
  }
  return card.querySelector('code')?.textContent ?? card.textContent ?? ''
}

/** The Mermaid cards under `scope` whose diagram is shown or pending load and whose source contains lowercased `needle`. */
function mermaidCardsMatching(scope: ParentNode, needle: string): HTMLElement[] {
  const cards: HTMLElement[] = []
  if (needle === '') return cards
  for (const card of scope.querySelectorAll<HTMLElement>(
    '[data-find-mermaid], [data-find-mermaid-pending]',
  )) {
    if (card.closest('[hidden], [aria-hidden="true"], [inert]') !== null) continue
    if (mermaidSourceOf(card).toLowerCase().includes(needle)) cards.push(card)
  }
  return cards
}

/**
 * Has every Mermaid card under `scope` whose source matches `query` switch to
 * its source view, so that find can highlight the match in its text. Returns
 * whether any card was asked to.
 */
export function revealMermaidMatches(scope: Element, query: string): boolean {
  const cards = mermaidCardsMatching(scope, findQuery(query))
  for (const card of cards) card.dispatchEvent(new CustomEvent(MERMAID_REVEAL_EVENT))
  return cards.length > 0
}

function shouldSkip(element: Element): boolean {
  if (IGNORED_TAGS.has(element.tagName) || element.namespaceURI === SVG_NS) return true
  return element.matches(SKIP_SELECTOR)
}

function isBlock(element: Element): boolean {
  return BLOCK_TAGS.has(element.tagName) || element.hasAttribute('data-line')
}

/** Whether what is inside `element` keeps spaces as written (`pre`, `pre-wrap`, or `break-spaces`; not `pre-line`). */
function keepsWhitespace(element: Element | null, cache: WeakMap<Element, boolean>): boolean {
  if (element === null) return false
  const cached = cache.get(element)
  if (cached !== undefined) return cached
  let result = false
  if (element.tagName === 'PRE') {
    result = true
  } else {
    try {
      const { whiteSpace } = getComputedStyle(element)
      result = whiteSpace === 'pre' || whiteSpace === 'pre-wrap' || whiteSpace === 'break-spaces'
    } catch {
      result = false
    }
  }
  cache.set(element, result)
  return result
}

/** One text node's contribution to a run, with where each normalized character starts and ends in it. */
interface Piece {
  node: Text
  norm: string
  starts: number[]
  ends: number[]
  normStart: number
  collapsedLast: boolean
}

interface Run {
  text: string
  pieces: Piece[]
  lastCollapsedSpace: boolean
}

function normalPiece(raw: string): { norm: string; starts: number[]; ends: number[] } {
  let norm = ''
  const starts: number[] = []
  const ends: number[] = []
  let at = 0
  while (at < raw.length) {
    if (/\s/.test(raw[at]!)) {
      let end = at + 1
      while (end < raw.length && /\s/.test(raw[end]!)) end += 1
      norm += ' '
      starts.push(at)
      ends.push(end)
      at = end
    } else {
      norm += raw[at]!
      starts.push(at)
      ends.push(at + 1)
      at += 1
    }
  }
  return { norm, starts, ends }
}

function literalPiece(raw: string): { norm: string; starts: number[]; ends: number[] } {
  const starts: number[] = []
  const ends: number[] = []
  for (let at = 0; at < raw.length; at += 1) {
    starts.push(at)
    ends.push(at + 1)
  }
  return { norm: raw, starts, ends }
}

interface WalkState {
  matches: FindMatch[]
  limit: number
  needle: string
  itemId: string
  counts: Map<string, number>
  capped: boolean
  stopped: boolean
  stepId: string | null
  run: Run | null
  inPre: boolean
  whitespaceCache: WeakMap<Element, boolean>
}

function addDomMatch(state: WalkState, range: Range, stepId: string | null): void {
  if (state.matches.length >= state.limit) {
    state.capped = true
    state.stopped = true
    return
  }
  const key = unitKey(state.itemId, stepId)
  const occurrence = state.counts.get(key) ?? 0
  state.counts.set(key, occurrence + 1)
  state.matches.push({ kind: 'dom', itemId: state.itemId, stepId, occurrence, range })
}

function locate(piece: Piece, index: number): { offset: number; rawEnd: number } | null {
  const within = index - piece.normStart
  if (within < 0 || within >= piece.norm.length) return null
  return { offset: piece.starts[within]!, rawEnd: piece.ends[within]! }
}

/** Maps indices in `text.toLowerCase()` back to `text` when case folding changes string length (such as Turkish `İ`). */
function lowerIndexMap(text: string): { starts: number[]; ends: number[] } {
  const starts: number[] = []
  const ends: number[] = []
  let at = 0
  for (const ch of text) {
    const next = at + ch.length
    const folded = ch.toLowerCase()
    for (let each = 0; each < folded.length; each += 1) {
      starts.push(at)
      ends.push(next - 1)
    }
    at = next
  }
  return { starts, ends }
}

function flushRun(state: WalkState): void {
  const run = state.run
  state.run = null
  if (run === null || run.text === '') return
  const lower = run.text.toLowerCase()
  const indexMap = lower.length === run.text.length ? null : lowerIndexMap(run.text)
  let from = 0
  while (!state.stopped) {
    const at = lower.indexOf(state.needle, from)
    if (at === -1) break
    const end = at + state.needle.length
    const normStart = indexMap === null ? at : indexMap.starts[at]!
    const normEnd = indexMap === null ? end - 1 : indexMap.ends[end - 1]!
    const startPiece = pieceAt(run, normStart)
    const endPiece = pieceAt(run, normEnd)
    const startPos = locate(startPiece, normStart)
    const endPos = locate(endPiece, normEnd)
    if (startPos !== null && endPos !== null) {
      const doc = startPiece.node.ownerDocument
      const range = doc.createRange()
      range.setStart(startPiece.node, startPos.offset)
      range.setEnd(endPiece.node, endPos.rawEnd)
      addDomMatch(state, range, state.stepId)
    }
    from = end
  }
}

function pieceAt(run: Run, index: number): Piece {
  for (let at = run.pieces.length - 1; at >= 0; at -= 1) {
    const piece = run.pieces[at]!
    if (index >= piece.normStart) return piece
  }
  return run.pieces[0]!
}

function appendText(state: WalkState, node: Text): void {
  const raw = node.data
  if (raw === '') return
  let run = state.run
  if (run === null) {
    run = { text: '', pieces: [], lastCollapsedSpace: false }
    state.run = run
  }
  if (state.inPre || keepsWhitespace(node.parentElement, state.whitespaceCache)) {
    const mapped = literalPiece(raw)
    run.pieces.push({ node, ...mapped, normStart: run.text.length, collapsedLast: false })
    run.text += raw
    run.lastCollapsedSpace = false
    return
  }
  const mapped = normalPiece(raw)
  let { norm, starts, ends } = mapped
  if (run.lastCollapsedSpace && norm.startsWith(' ')) {
    norm = norm.slice(1)
    starts = starts.slice(1)
    ends = ends.slice(1)
  }
  if (norm === '') return
  const collapsedLast = norm.endsWith(' ')
  run.pieces.push({ node, norm, starts, ends, normStart: run.text.length, collapsedLast })
  run.text += norm
  run.lastCollapsedSpace = collapsedLast
}

/** Counts matches in a diagram card's hidden source at its place in the document order. */
function addMermaidMatches(state: WalkState, source: Element): void {
  flushRun(state)
  const count = occurrencesIn((source.textContent ?? '').toLowerCase(), state.needle).length
  if (count === 0) return
  const key = unitKey(state.itemId, state.stepId)
  let occurrence = state.counts.get(key) ?? 0
  for (let each = 0; each < count; each += 1) {
    if (state.matches.length >= state.limit) {
      state.capped = true
      state.stopped = true
      break
    }
    state.matches.push({ kind: 'folded', itemId: state.itemId, stepId: state.stepId, occurrence })
    occurrence += 1
  }
  state.counts.set(key, occurrence)
}

function walkElement(state: WalkState, element: Element): void {
  if (state.stopped) return
  if (element.hasAttribute('data-find-mermaid-source')) {
    addMermaidMatches(state, element)
    return
  }
  if (shouldSkip(element)) return
  const tag = element.tagName
  if (tag === 'BR' || tag === 'HR') {
    flushRun(state)
    return
  }
  if (element.localName === 'diffs-container' && element.shadowRoot !== null) {
    flushRun(state)
    const previousPre = state.inPre
    state.inPre = true
    for (const column of element.shadowRoot.querySelectorAll('[data-content]')) {
      for (const child of column.childNodes) walkNode(state, child)
      flushRun(state)
    }
    state.inPre = previousPre
    return
  }
  const block = isBlock(element)
  if (block) flushRun(state)
  const step = element.getAttribute('data-find-step')
  const previousStep = state.stepId
  const previousPre = state.inPre
  if (tag === 'PRE') state.inPre = true
  if (step !== null) {
    flushRun(state)
    state.stepId = step
  }
  for (const child of element.childNodes) {
    walkNode(state, child)
    if (state.stopped) break
  }
  if (step !== null) {
    flushRun(state)
    state.stepId = previousStep
  }
  state.inPre = previousPre
  if (block) flushRun(state)
}

function walkNode(state: WalkState, node: Node): void {
  if (state.stopped) return
  if (node.nodeType === 3) appendText(state, node as Text)
  else if (node.nodeType === 1) walkElement(state, node as Element)
}

/** What the DOM of one item matches, with how many matches each of its units has. */
function collectDomMatches(
  element: HTMLElement,
  itemId: string,
  needle: string,
  matches: FindMatch[],
  limit: number,
  whitespaceCache: WeakMap<Element, boolean>,
): { capped: boolean; counts: Map<string, number> } {
  const state: WalkState = {
    matches,
    limit,
    needle,
    itemId,
    counts: new Map(),
    capped: false,
    stopped: false,
    stepId: null,
    run: null,
    inPre: false,
    whitespaceCache,
  }
  walkElement(state, element)
  flushRun(state)
  return { capped: state.capped, counts: state.counts }
}

/** Which of an item's collapsibles are closed now, by the attributes Base UI puts on them. */
function foldedOptionsFor(item: ShownItem, element: HTMLElement): FoldedOptions {
  if (item.kind === 'steps') {
    const root = element.matches('[data-testid="chat-steps"]')
      ? element
      : (element.querySelector<HTMLElement>('[data-testid="chat-steps"]') ?? element)
    if (!root.hasAttribute('data-open')) return { groupClosed: true }
    if (item.steps.length <= 1) return { groupClosed: false }
    const open = new Set<string>()
    for (const row of root.querySelectorAll('[data-find-step]')) {
      if (!row.hasAttribute('data-open')) continue
      const id = row.getAttribute('data-find-step')
      if (id !== null) open.add(id)
    }
    const closedSteps = new Set(item.steps.filter(({ id }) => !open.has(id)).map(({ id }) => id))
    return { groupClosed: false, closedSteps }
  }
  if (item.kind === 'plan') {
    const root = element.matches('[data-testid="chat-plan"]')
      ? element
      : (element.querySelector<HTMLElement>('[data-testid="chat-plan"]') ?? element)
    return { planClosed: !root.hasAttribute('data-open') }
  }
  if (item.kind === 'compacted') return { compactedClosed: !element.hasAttribute('data-open') }
  return {}
}

/** Finds `query` in the conversation under `root`, in strict item order: DOM first, then what each item folds away. */
export function scanChatFind({
  root,
  models,
  query,
  context,
  limit = MAX_MATCHES,
}: FindScanInput): FindScan {
  const needle = findQuery(query)
  if (needle === '') return { matches: [], capped: false }
  const matches: FindMatch[] = []
  const whitespaceCache = new WeakMap<Element, boolean>()
  let capped = false
  for (const element of root.querySelectorAll<HTMLElement>('[data-find-item]')) {
    const itemId = element.getAttribute('data-find-item')
    if (itemId === null) continue
    const dom = collectDomMatches(element, itemId, needle, matches, limit, whitespaceCache)
    if (dom.capped) {
      capped = true
      break
    }
    const model = models?.get(itemId)
    if (model === undefined) continue
    const folded = foldedMatchesOf(model, query, foldedOptionsFor(model, element), context)
    for (const match of folded) {
      if (matches.length >= limit) {
        capped = true
        break
      }
      const key = unitKey(itemId, match.stepId)
      matches.push({
        ...match,
        occurrence: match.occurrence + (dom.counts.get(key) ?? 0),
      })
    }
    if (capped) break
  }
  return { matches, capped }
}

/** The item element with `itemId` under `root`, if one is mounted. */
export function findItemElement(root: ParentNode, itemId: string): HTMLElement | null {
  for (const element of root.querySelectorAll<HTMLElement>('[data-find-item]')) {
    if (element.getAttribute('data-find-item') === itemId) return element
  }
  return null
}

/** The step element with `stepId` under `root`, if one is mounted. */
export function findStepElement(root: ParentNode, stepId: string): HTMLElement | null {
  for (const element of root.querySelectorAll<HTMLElement>('[data-find-step]')) {
    if (element.getAttribute('data-find-step') === stepId) return element
  }
  return null
}

/** Whether what was folded away for `itemId` and `stepId` has opened into the DOM, and any Mermaid card matched by `query` shows its source. */
export function revealMounted(
  root: Element,
  itemId: string,
  stepId: string | null,
  query = '',
): boolean {
  const item = findItemElement(root, itemId)
  if (item === null) return false
  let scope: Element = item
  if (stepId !== null) {
    const step =
      item.getAttribute('data-find-step') === stepId ? item : findStepElement(item, stepId)
    if (step === null) return false
    if (!step.hasAttribute('data-open') && !step.hasAttribute('data-disabled')) return false
    scope = step
  } else if (item.hasAttribute('data-closed')) {
    return false
  }
  for (const host of scope.querySelectorAll('diffs-container')) {
    if (host.shadowRoot === null || host.shadowRoot.querySelector('[data-line]') === null) {
      return false
    }
  }
  revealMermaidMatches(scope, query)
  return mermaidCardsMatching(scope, findQuery(query)).length === 0
}

/* -------------------------------------------------------------------------- */
/* Active match                                                                */
/* -------------------------------------------------------------------------- */

/** The match to start at: the first at or below the viewport top with room for the find bar, or else the first. */
export function pickInitialIndex(tops: readonly number[], viewportTop: number): number {
  if (tops.length === 0) return -1
  const threshold = viewportTop + TOP_CLEARANCE
  const found = tops.findIndex((top) => top >= threshold)
  return found === -1 ? 0 : found
}

/** Whether the point at `offset` in `nodeA` comes before, at, or after the point in `nodeB`. */
function comparePoints(nodeA: Node, offsetA: number, nodeB: Node, offsetB: number): number | null {
  if (nodeA === nodeB) return Math.sign(offsetA - offsetB)
  const position = nodeA.compareDocumentPosition(nodeB)
  if ((position & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) return -1
  if ((position & Node.DOCUMENT_POSITION_PRECEDING) !== 0) return 1
  return null
}

function rangesOverlap(a: Range, b: Range): boolean {
  try {
    if (a.startContainer.getRootNode() !== b.startContainer.getRootNode()) return false
    const start = comparePoints(a.startContainer, a.startOffset, b.endContainer, b.endOffset)
    const end = comparePoints(a.endContainer, a.endOffset, b.startContainer, b.startOffset)
    return start !== null && end !== null && start < 0 && end > 0
  } catch {
    return false
  }
}

/** The match in `matches` with the same item, step and occurrence as `previous`, if there is one. */
export function findSameMatch(previous: FindMatch, matches: readonly FindMatch[]): number {
  let same = -1
  for (let at = 0; at < matches.length; at += 1) {
    const match = matches[at]!
    if (
      match.itemId !== previous.itemId ||
      match.stepId !== previous.stepId ||
      match.occurrence !== previous.occurrence
    ) {
      continue
    }
    if (match.kind === previous.kind) return at
    if (same === -1) same = at
  }
  return same
}

/** Which match stays active as the query is refined: one that overlaps the previous, or sits at the same item and offset. */
export function keepActiveIndex(previous: FindMatch | null, next: readonly FindMatch[]): number {
  if (previous === null || next.length === 0) return -1
  if (previous.kind === 'dom') {
    for (let at = 0; at < next.length; at += 1) {
      const match = next[at]!
      if (match.kind === 'dom' && rangesOverlap(previous.range, match.range)) return at
    }
  }
  return findSameMatch(previous, next)
}

/** The next match `delta` steps away, wrapping around. */
export function stepIndex(active: number, delta: number, count: number): number {
  if (count <= 0) return -1
  if (active < 0) return delta >= 0 ? 0 : count - 1
  return (((active + delta) % count) + count) % count
}

/* -------------------------------------------------------------------------- */
/* Revealing                                                                   */
/* -------------------------------------------------------------------------- */

/** The edges of a rectangle in the viewport. */
export interface RectEdges {
  top: number
  bottom: number
  left: number
  right: number
}

/** How far something scrolls, and how much of it shows. */
export interface ScrollState {
  scrollTop: number
  scrollLeft: number
  scrollHeight: number
  clientHeight: number
  scrollWidth: number
  clientWidth: number
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high))
}

/** Where an inner scrollable box scrolls to center `rect` in it, or `null` when it needs to stay where it is. */
export function innerScrollTarget(
  box: RectEdges,
  rect: RectEdges,
  scroll: ScrollState,
): { scrollTop: number; scrollLeft: number } | null {
  let { scrollTop, scrollLeft } = scroll
  let moves = false
  if (scroll.scrollHeight > scroll.clientHeight) {
    const delta = (rect.top + rect.bottom) / 2 - (box.top + box.bottom) / 2
    const next = clamp(scrollTop + delta, 0, scroll.scrollHeight - scroll.clientHeight)
    if (Math.abs(next - scrollTop) >= 1) {
      scrollTop = next
      moves = true
    }
  }
  if (scroll.scrollWidth > scroll.clientWidth) {
    const delta = (rect.left + rect.right) / 2 - (box.left + box.right) / 2
    const next = clamp(scrollLeft + delta, 0, scroll.scrollWidth - scroll.clientWidth)
    if (Math.abs(next - scrollLeft) >= 1) {
      scrollLeft = next
      moves = true
    }
  }
  return moves ? { scrollTop, scrollLeft } : null
}

/** Where the conversation scrolls to bring `rect` into its safe band, or `null` when it is already there. */
export function outerScrollTarget(
  box: RectEdges,
  rect: RectEdges,
  scroll: { scrollTop: number; scrollHeight: number; clientHeight: number },
): number | null {
  if (rect.top >= box.top + TOP_CLEARANCE && rect.bottom <= box.bottom - BOTTOM_CLEARANCE) {
    return null
  }
  const height = box.bottom - box.top
  const target = Math.max(
    0,
    scroll.scrollTop + rect.top - box.top - Math.max(TOP_CLEARANCE, height * 0.35),
  )
  return Math.min(target, Math.max(0, scroll.scrollHeight - scroll.clientHeight))
}

function parentAcross(node: Element): Element | null {
  if (node.parentElement !== null) return node.parentElement
  const root = node.getRootNode()
  if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) return root.host
  return null
}

function isScrollableOverflow(value: string): boolean {
  return value === 'auto' || value === 'scroll' || value === 'overlay'
}

/** Scrolls any inner scrollable box around `range`, then the conversation, so that the range shows below the find bar. */
export function revealRange(
  scroller: HTMLElement,
  range: Range,
  show: (top: number, smooth: boolean) => void,
  smooth: boolean,
): void {
  const start = range.startContainer
  const startElement = start instanceof Element ? start : start.parentElement
  if (startElement === null) return
  const ancestors: HTMLElement[] = []
  let current: Element | null = startElement
  while (current !== null && current !== scroller) {
    if (current instanceof HTMLElement) ancestors.push(current)
    current = parentAcross(current)
  }
  if (current !== scroller) return
  for (const ancestor of ancestors) {
    const { scrollHeight, clientHeight, scrollWidth, clientWidth } = ancestor
    if (scrollHeight <= clientHeight && scrollWidth <= clientWidth) continue
    let style: CSSStyleDeclaration
    try {
      style = getComputedStyle(ancestor)
    } catch {
      continue
    }
    const canY = scrollHeight > clientHeight && isScrollableOverflow(style.overflowY)
    const canX = scrollWidth > clientWidth && isScrollableOverflow(style.overflowX)
    if (!canY && !canX) continue
    const target = innerScrollTarget(
      ancestor.getBoundingClientRect(),
      range.getBoundingClientRect(),
      {
        scrollTop: ancestor.scrollTop,
        scrollLeft: ancestor.scrollLeft,
        scrollHeight: canY ? scrollHeight : clientHeight,
        clientHeight,
        scrollWidth: canX ? scrollWidth : clientWidth,
        clientWidth,
      },
    )
    if (target === null) continue
    if (canY) ancestor.scrollTop = target.scrollTop
    if (canX) ancestor.scrollLeft = target.scrollLeft
  }
  const target = outerScrollTarget(
    scroller.getBoundingClientRect(),
    range.getBoundingClientRect(),
    {
      scrollTop: scroller.scrollTop,
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
    },
  )
  if (target !== null) show(target, smooth)
}
