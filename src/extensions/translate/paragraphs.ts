/** Finds what there is to translate in a page, and puts translations into it. */
import { tagOf, type Part } from './tags'

/** The element a translation is in, beside what it translates. */
export const TRANSLATION = 'hoot-translation'

/** What stays as it is in a translation: code, a picture, a formula, or a link that is all about one. */
interface Kept {
  kept: Element
  /** What tells what it is; `null` when nothing does. */
  telling: string | null
}

/** Any other link, whose words alone are in a translation, as those of the other elements are. */
interface Link {
  link: Element
  pieces: Piece[]
}

type Piece = string | Kept | Link

/** Text in a page that reads as one: a paragraph, a heading, an item of a list, the cell of a table. */
export interface Paragraph {
  /** The innermost element that has all of it. */
  parent: Element
  /** The last node of it in there, which what is added to it comes after. */
  last: ChildNode
  /** What an agent is given of it. */
  text: string
  /** Its words alone, without what stays as it is. */
  words: string
  /** What stays as it is, by the numbers of the tags in `text` (see `tagOf`). */
  kept: Element[]
  /** The link that it is, such as the title of an article in a list, with one to its site behind it or not. */
  link: Element | null
}

/** What is not read, nor anything in it: what is no text, what a page is operated with, and what says so. */
const UNREAD = [
  'script, style, noscript, template, textarea, select, input, iframe, frame, object, embed',
  'audio, video, canvas, svg, img, picture, pre, nav',
  // That of the page, rather than of something in it.
  'footer:not(:is(article, main, section, aside, blockquote, figure, dialog, li) footer)',
  ...[
    'navigation',
    'contentinfo',
    'menu',
    'menubar',
    'toolbar',
    'tablist',
    'search',
    'textbox',
  ].map((role) => `[role="${role}"]`),
  '[contenteditable]:not([contenteditable="false"]), [translate="no"], .notranslate',
  // What a text cites.
  'ol.references, [role="doc-bibliography"]',
  TRANSLATION,
].join()

/** What is left out of the paragraph it is in. */
const LEFT_OUT = [
  'script, style, noscript, template, textarea, select, input, iframe, object, embed',
  'audio, video, rt, rp, wbr',
  // The link with which a wiki has what is below a heading edited.
  '.mw-editsection',
  TRANSLATION,
].join()

const BUTTON = 'button, [role="button"]'

/** A formula, by the elements that those who draw them in pages use. */
const FORMULA = 'math, mjx-container, .katex, .MathJax, .mwe-math-element'

const PICTURE = 'img, picture, svg, canvas'

const CODE = 'code, kbd, samp, var, tt, [translate="no"], .notranslate'

const DATE = 'time, relative-time'

/** What may be translated however short it is, as it is hardly a button's label. */
const HEADING = 'h1, h2, h3, h4, h5, h6, [role="heading"]'
const TEXT = `${HEADING}, p, li, dt, dd, td, th, caption, figcaption, blockquote, summary`

/** What a page is about, where it says so. */
const CONTENT = 'main, article, [role="main"]'

/** What an element is to the paragraph it is in; a button is none of it, and read by itself. */
type Role = 'left out' | 'button' | 'same' | 'read'

interface Look {
  /** Whether it is shown within lines of text. */
  inline: boolean
  /** Whether it is shown at a place of its own, out of what is around it. */
  apart: boolean
  hidden: boolean
  role: Role
}

const isText = (node: Node): node is Text => node.nodeType === Node.TEXT_NODE
const isElement = (node: Node): node is Element => node.nodeType === Node.ELEMENT_NODE
const isBlank = (node: Node): boolean => isText(node) && node.data.trim() === ''
export const isBreak = (node: Node | null | undefined): boolean =>
  node?.nodeName.toLowerCase() === 'br'

/** A mark such as [1], which leads to a note. */
function isNote(element: Element): boolean {
  return (
    element.matches('sup') &&
    /^\s*(?:\[[^\]]{1,12}\]|\d{1,3})\s*$/.test(element.textContent) &&
    (element.querySelector('a') ?? element.closest('a')) !== null
  )
}

/** An icon that is a word in a font of icons, or a sign beside a heading, such as #, often a link to it. */
function isSign(element: Element, { fontFamily }: CSSStyleDeclaration): boolean {
  // The first alone, as many pages name a font of symbols among those to fall back to.
  if (/^[^,]*(?:icon|icomoon|symbol|awesome|glyph)/i.test(fontFamily)) return true
  const text = element.textContent.trim()
  if (element.ariaHidden === 'true' && /^\S*$/.test(text)) return true
  return element.matches('a') && element.closest(HEADING) !== null && !/[\p{L}\p{N}]/u.test(text)
}

/** Whether an element is there for screen readers alone, as the names of a page's parts often are. */
function isUnseen(element: Element, { position }: CSSStyleDeclaration): boolean {
  if (position !== 'absolute') return false
  const { width, height } = element.getBoundingClientRect()
  return width <= 1 && height <= 1
}

/** Whether a link looks like a button. */
function isBoxed(link: Element): boolean {
  const { borderTopStyle, backgroundColor } = getComputedStyle(link)
  return borderTopStyle !== 'none' || backgroundColor !== 'rgba(0, 0, 0, 0)'
}

/** Whether a picture is part of a line of text rather than one to look at. */
function isSmall(picture: Element, { fontSize }: CSSStyleDeclaration): boolean {
  const { height } = picture.getBoundingClientRect()
  return height > 0 && height <= 2 * Number.parseFloat(fontSize)
}

function roleOf(element: Element, style: CSSStyleDeclaration): Role {
  if (element.matches(FORMULA) || isBreak(element)) return 'same'
  if (element.matches(PICTURE)) return isSmall(element, style) ? 'same' : 'left out'
  if (element.matches(LEFT_OUT) || isNote(element)) return 'left out'
  if (isSign(element, style) || isUnseen(element, style)) return 'left out'
  if (element.matches(BUTTON)) return 'button'
  return element.matches(CODE) ? 'same' : 'read'
}

/** The most an agent is told of what stays as it is, in characters. */
const MAX_TELLING = 200

/** What tells an agent what an element is that stays as it is: code itself, a formula's source, a picture's name. */
function tellingOf(element: Element): string | null {
  const picture = element.matches('img') ? element : element.querySelector('img')
  const text = element.matches(FORMULA)
    ? (element.querySelector('annotation')?.textContent ?? picture?.getAttribute('alt'))
    : element.matches(PICTURE)
      ? picture?.getAttribute('alt')
      : element.textContent
  return text?.replace(/\s+/g, ' ').trim().slice(0, MAX_TELLING) || null
}

const letters = (text: string): number => text.match(/\p{L}/gu)?.length ?? 0

const IDEOGRAPH = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/gu

/** How much a text says, in Latin characters: one of Chinese or Japanese says more. */
const lengthOf = (text: string): number => text.length + 2 * (text.match(IDEOGRAPH)?.length ?? 0)

/** How much the text in an element says. */
const lengthIn = (element: Element): number =>
  lengthOf(element.textContent.replace(/\s+/g, ' ').trim())

/** The length from which a text is hardly a label or the name of a place to go. */
const SENTENCE = 40

/** How long the links in a list are, about, when they lead to articles rather than make a menu. */
const TITLE = 30

/** Reads the paragraphs of a page as it is now. */
export class Reader {
  private readonly looks = new Map<Element, Look>()
  private readonly menus = new Map<Element, boolean>()
  /** Whether the page says what it is about. */
  private readonly saysContent = document.querySelector(CONTENT) !== null

  /** `onHidden` is given what is not shown, whose paragraphs may be once it is. */
  constructor(private readonly onHidden: (element: Element) => void) {}

  /** The paragraphs in an element; `null` now and then, so that the page can go on in between. */
  *paragraphs(root: Element): Generator<Paragraph | null> {
    const unread = root.closest(UNREAD)
    // A page that is not to be translated as a whole is when the user asks for it.
    if (unread !== null && unread !== document.body && unread !== document.documentElement) return
    if (!this.isRead(root)) return
    const left = [root]
    for (let element = left.pop(); element !== undefined; element = left.pop()) {
      yield null
      const runs: ChildNode[][] = [[]]
      const inside: Element[] = []
      for (const node of element.childNodes) {
        if (isText(node)) runs.at(-1)!.push(node)
        if (!isElement(node)) continue
        const { hidden, apart, inline, role } = this.look(node)
        const isWithin = hidden || apart || (inline && (role !== 'read' || !this.hasBlocks(node)))
        // Two line breaks, one after the other, are as good as a new paragraph.
        if (isWithin && !(isBreak(node) && isBreak(lastOf(runs.at(-1)!)))) {
          runs.at(-1)!.push(node)
        } else runs.push([])
        if (!this.isRead(node) || node.matches(UNREAD)) continue
        if (hidden) this.onHidden(node)
        else if (apart || role === 'button' || !isWithin) inside.push(node)
      }
      for (const run of runs) {
        const paragraph = this.paragraph(element, run)
        if (paragraph !== null) yield paragraph
      }
      left.push(...inside.toReversed())
    }
  }

  private look(element: Element): Look {
    const known = this.looks.get(element)
    if (known !== undefined) return known
    const style = getComputedStyle(element)
    const { display, position } = style
    const look: Look = {
      hidden: display === 'none',
      apart: position === 'absolute' || position === 'fixed' || style.float !== 'none',
      inline: /^(?:inline|contents|ruby|math)/.test(display),
      role: roleOf(element, style),
    }
    this.looks.set(element, look)
    return look
  }

  /** Whether there may be paragraphs in an element. */
  private isRead(element: Element): boolean {
    const { role } = this.look(element)
    return role === 'read' || role === 'button'
  }

  /** Whether something in an element that is shown within lines is not. */
  private hasBlocks(element: Element): boolean {
    for (const child of element.children) {
      const { hidden, apart, inline, role } = this.look(child)
      if (hidden || apart || role !== 'read') continue
      if (!inline || this.hasBlocks(child)) return true
    }
    return false
  }

  /** Whether a node takes room in the line it is in. */
  private isShown(node: Node): boolean {
    if (!isElement(node)) return isText(node) && !isBlank(node)
    const { hidden, apart } = this.look(node)
    return !hidden && !apart
  }

  /** Whether a node is part of what a paragraph says. */
  private counts(node: Node): boolean {
    if (!this.isShown(node)) return false
    return !isElement(node) || (this.isOf(this.look(node).role) && !isBreak(node))
  }

  private isOf(role: Role): boolean {
    return role !== 'left out' && role !== 'button'
  }

  /** What `nodes`, one after the other in `container`, say, when that is worth a translation. */
  private paragraph(container: Element, nodes: readonly ChildNode[]): Paragraph | null {
    let parent = container
    let within = nodes
    // Down to where its translation looks as it does, unless that parts it from what follows.
    for (;;) {
      const counting = within.filter((node) => this.counts(node))
      if (counting.length === 0) return null
      const [only] = counting
      if (counting.length > 1 || !isElement(only!)) break
      if (only.matches(DATE)) return null
      if (!this.takesLines(only)) break
      if (within.findLast((node) => this.isShown(node)) !== only) break
      parent = only
      within = Array.from(only.childNodes)
    }
    const pieces = trimmed(this.pieces(within, parent))
    const words = wordsOf(pieces)
    const links = pieces.filter((piece) => typeof piece === 'object' && 'link' in piece)
    const linked = links.map((link) => wordsOf(link.pieces))
    if (!this.isWorth(container, parent, linked, words)) return null
    const kept: Element[] = []
    return {
      parent,
      last: lastOf(within.filter((node) => !isBreak(node)))!,
      text: textOf(pieces, kept),
      words,
      kept,
      link: letters(linked.join('')) === letters(words) ? links[0]!.link : null,
    }
  }

  /** Whether what is added to an element comes in a line below the text that is in there. */
  private takesLines(element: Element): boolean {
    return (
      this.look(element).role === 'read' && !/flex|grid/.test(getComputedStyle(element).display)
    )
  }

  private pieces(nodes: Iterable<Node>, parent: Element): Piece[] {
    const pieces: Piece[] = []
    const add = (piece: Piece) => {
      const last = pieces.at(-1)
      if (typeof piece === 'string' && typeof last === 'string') pieces[pieces.length - 1] += piece
      else if (piece !== '') pieces.push(piece)
    }
    const keepsLines = /^(?:pre|break-spaces)/.test(getComputedStyle(parent).whiteSpace)
    for (const node of nodes) {
      if (isText(node)) add(keepsLines ? node.data : node.data.replace(/\s+/g, ' '))
      if (!isElement(node)) continue
      const { hidden, apart, role } = this.look(node)
      if (hidden || apart || !this.isOf(role)) continue
      if (role === 'same') {
        add({ kept: node, telling: tellingOf(node) })
        continue
      }
      const inside = this.pieces(node.childNodes, node)
      const [only] = inside
      if (node.localName !== 'a') inside.forEach(add)
      else if (inside.length === 1 && typeof only === 'object') add({ ...only, kept: node })
      else if (inside.length > 0) add({ link: node, pieces: inside })
    }
    return pieces
  }

  /** Whether a paragraph is to be translated, by its words and those of its links. */
  private isWorth(
    container: Element,
    parent: Element,
    links: readonly string[],
    words: string,
  ): boolean {
    if (!/\p{L}{2}/u.test(words) || isName(words) || isCutOff(container) || isCutOff(parent)) {
      return false
    }
    // The links of a menu, one beside the other.
    if (links.length > 2 && letters(links.join('')) > 0.65 * letters(words)) return false
    if (lengthOf(words) >= SENTENCE) return true
    const holder = parent.closest(TEXT)
    if (holder === null) return false
    if (holder.matches(HEADING)) return true
    if (parent.closest(BUTTON) !== null) return false
    if (this.saysContent && holder.closest(CONTENT) === null) return false
    const link = parent.closest('a')
    if (link === null && links[0] !== words) return true
    if (link !== null && isBoxed(link)) return false
    return holder.localName === 'li' ? !this.isMenu(holder.parentElement!) : /\s/.test(words)
  }

  /** Whether a list has places to go, by their names, and no more. */
  private isMenu(list: Element): boolean {
    const known = this.menus.get(list)
    if (known !== undefined) return known
    const links = [...list.querySelectorAll('a')].map(lengthIn)
    const linked = links.reduce((sum, length) => sum + length, 0)
    const isMenu = linked > 0.65 * lengthIn(list) && linked < TITLE * links.length
    this.menus.set(list, isMenu)
    return isMenu
  }
}

/** The last of some nodes that is more than space. */
function lastOf(nodes: readonly ChildNode[]): ChildNode | undefined {
  return nodes.findLast((node) => !isBlank(node))
}

/** Whether a word by itself is a name, such as of a file, a site or a person's account. */
function isName(words: string): boolean {
  return /^\S+$/.test(words) && /[\p{L}\d][._/@:#]+[\p{L}\d]|^[@#/]|\p{Ll}\p{Lu}/u.test(words)
}

/** Whether the text of an element is cut off where there is no more room. */
function isCutOff(element: Element): boolean {
  const { textOverflow, whiteSpace, overflowX } = getComputedStyle(element)
  return textOverflow !== 'clip' && overflowX !== 'visible' && whiteSpace === 'nowrap'
}

/** What a paragraph says without what stays as it is. */
function wordsOf(pieces: readonly Piece[]): string {
  return pieces
    .map((piece) => {
      if (typeof piece === 'string') return piece
      return 'link' in piece ? wordsOf(piece.pieces) : ' '
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Without the space and the line breaks at its ends. */
function trimmed(pieces: Piece[]): Piece[] {
  const isEdge = (piece: Piece | undefined): boolean =>
    typeof piece === 'string'
      ? piece.trim() === ''
      : piece !== undefined && 'kept' in piece && isBreak(piece.kept)
  let [from, to] = [0, pieces.length]
  while (from < to && isEdge(pieces[from])) from += 1
  while (from < to && isEdge(pieces[to - 1])) to -= 1
  const kept = pieces.slice(from, to)
  const [first] = kept
  if (typeof first === 'string') kept[0] = first.trimStart()
  const last = kept.at(-1)
  if (typeof last === 'string') kept[kept.length - 1] = last.trimEnd()
  return kept
}

/** What an agent is given of a paragraph, where what stays as it is gets its number as it is put into `kept`. */
function textOf(pieces: readonly Piece[], kept: Element[]): string {
  return pieces
    .map((piece) => {
      if (typeof piece === 'string') return piece
      return 'link' in piece
        ? textOf(piece.pieces, kept)
        : tagOf(kept.push(piece.kept), piece.telling)
    })
    .join('')
}

/** An element of the page's own code, which would run in a copy too. */
const isCustom = (element: Element): boolean =>
  element.localName.includes('-') && element.matches(':defined')

/** A copy of an element of the page, with all that is in it. */
function copyOf(element: Element): Element {
  if ([element, ...element.querySelectorAll('*')].some(isCustom)) {
    const plain = document.createElement('span')
    plain.className = element.className
    plain.textContent = element.textContent
    return plain
  }
  const copy = element.cloneNode(true) as Element
  for (const one of [copy, ...copy.querySelectorAll('[id]')]) one.removeAttribute('id')
  return copy
}

/** The nodes of the translation of a paragraph, with copies of what stays as it is in there. */
export function translationNodes(parts: readonly Part[], { kept, link }: Paragraph): Node[] {
  const nodes = parts.map((part) =>
    typeof part === 'string' ? document.createTextNode(part) : copyOf(kept[part - 1]!),
  )
  if (link === null) return nodes
  const copy = link.cloneNode() as Element
  copy.removeAttribute('id')
  copy.append(...nodes)
  return [copy]
}
