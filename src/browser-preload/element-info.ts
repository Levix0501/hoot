import type { NotedElement } from '../shared/browser-page'

/** How much of an element's text a note quotes. */
const MAX_TEXT = 48

/** How many elements, the one noted included, its place in the page names at most. */
const MAX_DEPTH = 4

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
  return name === undefined || !/^[A-Za-z_-][\w-]*$/.test(name) ? null : name
}

/** An element's id, when a selector can name it as it is and no other element has it. */
function uniqueId(element: Element): string | null {
  const { id } = element
  if (id === '' || !/^[A-Za-z_-][\w-]*$/.test(id)) return null
  return element.ownerDocument.querySelectorAll(`#${id}`).length === 1 ? id : null
}

/** An element as one step of a selector: its tag, with its id or its first class. */
function step(element: Element): string {
  const tag = element.tagName.toLowerCase()
  const id = uniqueId(element)
  if (id !== null) return `${tag}#${id}`
  const name = firstClass(element)
  return name === null ? tag : `${tag}.${name}`
}

/**
 * Where an element is in its page: its step and those of the elements it is
 * in, up to one with an id, the body, or four steps in all; a step without
 * an id or a class says which of its kind it is among its siblings.
 */
function selectorOf(element: Element): string {
  const parts: string[] = []
  let node: Element | null = element
  while (node !== null && node !== document.body && node !== document.documentElement) {
    let part = step(node)
    const parent: Element | null = node.parentElement
    if (part === node.tagName.toLowerCase() && parent !== null) {
      const same = [...parent.children].filter((child) => child.tagName === node!.tagName)
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`
    }
    parts.unshift(part)
    if (part.includes('#') || parts.length === MAX_DEPTH) break
    node = parent
  }
  return parts.join(' > ')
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
