import type { NotedElement } from '../shared/browser-page'

/** How much of an element's text a note quotes. */
const MAX_TEXT = 48

/** How many elements, the one noted included, its place in the page names, unless it takes more to tell it apart. */
const USUAL_DEPTH = 4

/** A class or an id that a selector can name as it is. */
const PLAIN_NAME = /^-?[A-Za-z_][\w-]*$/

let canvas: CanvasRenderingContext2D | null | undefined

/** A context of a 1×1 canvas, which turns any CSS color into its bytes. */
function colorCanvas(): CanvasRenderingContext2D | null {
  if (canvas === undefined) {
    const element = document.createElement('canvas')
    element.width = 1
    element.height = 1
    canvas = element.getContext('2d', { willReadFrequently: true })
  }
  return canvas
}

/** A CSS color as `#rrggbb`, with its opacity when it is not opaque; `null` when it is fully transparent. */
function hex(color: string): string | null {
  const context = colorCanvas()
  if (context === null) return color
  context.clearRect(0, 0, 1, 1)
  context.fillStyle = '#000'
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data
  if (a === 0) return null
  const value = `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`
  return a < 255 ? `${value} ${Math.round((a / 255) * 100)}%` : value
}

/** An element's first class, unless it is one a selector could not name as it is, as Tailwind's `hover:bg-x`. */
function firstClass(element: Element): string | null {
  const name = element.classList[0]
  return name === undefined || !PLAIN_NAME.test(name) ? null : name
}

/** What a selector looks for an element in: its page, or the shadow root it is in. */
function rootOf(element: Element): Document | ShadowRoot {
  return element.getRootNode() as Document | ShadowRoot
}

/** An element's id, when a selector can name it as it is and no other element there has it. */
function uniqueId(element: Element): string | null {
  const { id } = element
  if (!PLAIN_NAME.test(id)) return null
  return rootOf(element).querySelectorAll(`#${id}`).length === 1 ? id : null
}

/** An element as one step of a selector: its tag, with its id or its first class. */
function step(element: Element): string {
  const tag = CSS.escape(element.localName)
  const id = uniqueId(element)
  if (id !== null) return `${tag}#${id}`
  const name = firstClass(element)
  return name === null ? tag : `${tag}.${name}`
}

/** An element's step, with which of its kind it is among its siblings where the step matches another of them too. */
function stepAmongSiblings(element: Element): string {
  const part = step(element)
  const siblings = [...(element.parentNode?.children ?? [])]
  if (siblings.filter((sibling) => sibling.matches(part)).length < 2) return part
  const kind = siblings.filter((sibling) => sibling.tagName === element.tagName)
  return `${part}:nth-of-type(${kind.indexOf(element) + 1})`
}

/**
 * Where an element is in its page, as a selector that matches it alone: its
 * step and those of the elements it is in, up to one with an id, the body, or
 * four steps in all, and further up while the selector matches others too.
 * For one in a shadow root, where the root's host is comes first, then `>>>`
 * and where it is in the root.
 */
function selectorOf(element: Element): string {
  const root = rootOf(element)
  const parts: string[] = []
  const alone = () => root.querySelectorAll(parts.join(' > ')).length === 1
  let node: Element | null = element
  while (node !== null && node !== document.documentElement) {
    const enough = node === document.body || parts.length >= USUAL_DEPTH
    if (enough && parts.length > 0 && alone()) break
    const part = stepAmongSiblings(node)
    parts.unshift(part)
    if (part.includes('#')) break
    node = node.parentElement
  }
  if (!(root instanceof ShadowRoot)) return parts.join(' > ')
  if (!alone()) parts.unshift(':host')
  return `${selectorOf(root.host)} >>> ${parts.join(' > ')}`
}

/** An element's text as a note quotes it: on one line, shortened; a field's value or placeholder. */
function textOf(element: Element): string {
  const text =
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.value || element.placeholder
      : element instanceof HTMLImageElement
        ? element.alt
        : element instanceof HTMLElement
          ? element.innerText
          : (element.textContent ?? '')
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > MAX_TEXT ? `${flat.slice(0, MAX_TEXT - 1)}…` : flat
}

/** A few of an element's computed styles: its colors, its font, its padding and its corners. */
function stylesOf(element: Element): string {
  const style = getComputedStyle(element)
  const parts: string[] = []
  const color = hex(style.color)
  if (color !== null) parts.push(`color ${color}`)
  const background = hex(style.backgroundColor)
  if (background !== null) parts.push(`background ${background}`)
  if (!(element instanceof SVGElement) && !(element instanceof HTMLImageElement)) {
    const family = (style.fontFamily.split(',')[0] ?? '').replaceAll('"', '').trim()
    parts.push(`${style.fontSize}/${style.lineHeight} ${family} ${style.fontWeight}`)
  }
  if (style.padding !== '0px') parts.push(`padding ${style.padding}`)
  if (style.borderRadius !== '0px') parts.push(`radius ${style.borderRadius}`)
  return parts.join(' · ')
}

/** What a note on an element tells of it. */
export function describeElement(element: Element): NotedElement {
  const rect = element.getBoundingClientRect()
  return {
    label: step(element),
    text: textOf(element),
    selector: selectorOf(element),
    size: `${Math.round(rect.width)}×${Math.round(rect.height)}`,
    styles: stylesOf(element),
  }
}
