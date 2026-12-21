/**
 * The preload script of the pages of Hoot's browser tabs (see
 * `setUpBrowserTabs`). It runs in a world of its own beside the page's
 * scripts, which cannot reach it, and draws over the page what notes on it
 * need: while picking is on, a box around the element under the pointer,
 * which a click picks instead of the page getting it; a bubble beside the
 * element picked, where a note is written and Enter pins it; and a numbered
 * marker on each element noted, which opens its note again. All of it is in
 * a closed shadow root of an element of its own, styled there alone, so that
 * the page's styles do not reach it nor its styles the page. It tells the
 * window the notes as they change (see `BrowserMessage`).
 */
import { ipcRenderer } from 'electron'
import {
  BrowserMessage,
  type NotedElement,
  type PageNote,
  type ViewRect,
} from '../shared/browser-page'
import { describeElement } from './element-info'

/** A note pinned on the page: on an element, which may leave the page. */
interface Note {
  id: number
  element: Element
  info: NotedElement
  text: string
}

/** The note being written in the bubble: a new one, or a pinned one again (`pinned`). */
interface Draft {
  id: number
  element: Element
  info: NotedElement
  pinned: boolean
}

let annotating = false
let notes: Note[] = []
let draft: Draft | null = null
let hovered: Element | null = null
let lastId = 0
/**
 * While pictures of the notes' elements are taken, when nothing is drawn:
 * where the boxes of the page that showing them scrolled were scrolled to.
 */
let framing: Map<Element, { left: number; top: number }> | null = null

const BUBBLE_WIDTH = 288
const MARGIN = 8

const STYLE = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; font: 13px/18px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color-scheme: light; }
.box { position: fixed; box-sizing: border-box; border-radius: 3px; pointer-events: none; }
.hover { background: rgb(59 130 246 / 10%); box-shadow: 0 0 0 2px rgb(59 130 246); }
.noted { box-shadow: 0 0 0 1.5px rgb(59 130 246 / 70%); }
.marker { position: fixed; display: flex; align-items: center; justify-content: center; box-sizing: border-box; width: 18px; height: 18px; border: none; border-radius: 9px; padding: 0; margin: 0; background: rgb(59 130 246); color: white; font: 600 11px/1 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; font-variant-numeric: tabular-nums; box-shadow: 0 0 0 2px white, 0 1px 3px rgb(0 0 0 / 25%); cursor: pointer; pointer-events: auto; }
.marker:hover { background: rgb(37 99 235); }
.bubble { position: fixed; box-sizing: border-box; width: ${BUBBLE_WIDTH}px; display: flex; align-items: flex-start; gap: 8px; padding: 8px 6px 8px 10px; border-radius: 12px; background: white; color: oklch(0.226 0.007 258.365); box-shadow: 0 0 0 1px oklch(0.226 0.007 258.365 / 10%), 0 10px 15px -3px rgb(0 0 0 / 10%), 0 4px 6px -4px rgb(0 0 0 / 10%); pointer-events: auto; }
.bubble .marker { position: static; flex: none; margin-top: 1px; box-shadow: none; cursor: default; }
.bubble .marker:hover { background: rgb(59 130 246); }
textarea { flex: 1; min-width: 0; min-height: 20px; max-height: 160px; margin: 0; padding: 0; border: none; outline: none; resize: none; background: transparent; color: inherit; font: 14px/20px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; field-sizing: content; }
textarea::placeholder { color: oklch(0.226 0.007 258.365 / 49.5%); }
.delete { flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; margin: -2px 0; padding: 0; border: none; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
.delete:hover { background: oklch(0.226 0.007 258.365 / 5.3%); }
.delete svg { width: 16px; height: 16px; }
@media (prefers-color-scheme: dark) {
  .layer { color-scheme: dark; }
  .bubble { background: oklch(0.297 0 0); color: white; box-shadow: 0 0 0 1px oklch(1 0 0 / 10%), 0 10px 15px -3px rgb(0 0 0 / 30%), 0 4px 6px -4px rgb(0 0 0 / 30%); }
  textarea::placeholder { color: oklch(1 0 0 / 49.8%); }
  .delete:hover { background: oklch(1 0 0 / 7.8%); }
  .marker { box-shadow: 0 0 0 2px oklch(0.209 0 0), 0 1px 3px rgb(0 0 0 / 40%); }
}
`

/** Lucide's trash icon. */
const TRASH_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>'

/** The element the layer is in, which the page sees, and the layer, in its closed shadow root. */
const host = document.createElement('hoot-notes')
const shadow = host.attachShadow({ mode: 'closed' })
const layer = document.createElement('div')
layer.className = 'layer'
const sheet = new CSSStyleSheet()
sheet.replaceSync(STYLE)
shadow.adoptedStyleSheets = [sheet]
shadow.append(layer)
for (const [name, value] of [
  ['position', 'fixed'],
  ['inset', '0'],
  ['z-index', '2147483647'],
  ['pointer-events', 'none'],
  ['display', 'block'],
]) {
  host.style.setProperty(name!, value!, 'important')
}

const hoverBox = document.createElement('div')
hoverBox.className = 'box hover'
const pickedBox = document.createElement('div')
pickedBox.className = 'box hover'

const bubble = document.createElement('div')
bubble.className = 'bubble'
const bubbleMarker = document.createElement('span')
bubbleMarker.className = 'marker'
const field = document.createElement('textarea')
field.rows = 1
field.placeholder = 'Add a note'
field.spellcheck = false
const deleteButton = document.createElement('button')
deleteButton.type = 'button'
deleteButton.className = 'delete'
deleteButton.setAttribute('aria-label', 'Delete Note')
deleteButton.innerHTML = TRASH_ICON
bubble.append(bubbleMarker, field, deleteButton)

/** The markers and outlines drawn for the notes, by note. */
const drawn = new Map<number, { marker: HTMLButtonElement; outline: HTMLDivElement }>()

/** Puts the layer in the page, again if the page took it out. */
function attach(): void {
  if (!host.isConnected) document.documentElement?.append(host)
}

/** The notes as the window is told them: the pinned ones, with the bubble's text where it is one of them, then the bubble's new one. */
function told(): PageNote[] {
  const text = (note: Note) =>
    draft?.pinned === true && draft.id === note.id ? field.value : note.text
  const all = notes.map((note) => ({ id: note.id, text: text(note), element: note.info }))
  if (draft !== null && !draft.pinned && field.value.trim() !== '') {
    all.push({ id: draft.id, text: field.value, element: draft.info })
  }
  return all
}

let lastTold = '[]'

/** Tells the window the notes, when they changed. */
function tell(): void {
  const now = told()
  const text = JSON.stringify(now)
  if (text === lastTold) return
  lastTold = text
  ipcRenderer.sendToHost(BrowserMessage.notes, now)
}

/** The number a note shows: its place among the pinned notes, or after them for a new one. */
function numberOf(id: number): number {
  const index = notes.findIndex((note) => note.id === id)
  return index === -1 ? notes.length + 1 : index + 1
}

/** Pins the bubble's note: adds it, changes it, or, emptied, takes it away; then closes the bubble. */
function commit(): void {
  if (draft === null) return
  const text = field.value.trim()
  const current = draft
  if (current.pinned) {
    notes =
      text === ''
        ? notes.filter((note) => note.id !== current.id)
        : notes.map((note) => (note.id === current.id ? { ...note, text } : note))
  } else if (text !== '') {
    notes = [...notes, { id: current.id, element: current.element, info: current.info, text }]
  }
  closeBubble()
}

/** Closes the bubble, leaving the notes as they are pinned. */
function closeBubble(): void {
  draft = null
  bubble.remove()
  pickedBox.remove()
  field.value = ''
  tell()
  update()
}

/** Opens the bubble on an element: its note's, when it has one, or a new note's. */
function openBubble(element: Element): void {
  commit()
  const note = notes.find((candidate) => candidate.element === element)
  if (note !== undefined) {
    draft = { id: note.id, element, info: note.info, pinned: true }
    field.value = note.text
  } else {
    lastId += 1
    draft = { id: lastId, element, info: describeElement(element), pinned: false }
    field.value = ''
  }
  bubbleMarker.textContent = String(numberOf(draft.id))
  deleteButton.style.display = draft.pinned ? '' : 'none'
  attach()
  layer.append(pickedBox, bubble)
  update()
  field.focus({ preventScroll: true })
  field.setSelectionRange(field.value.length, field.value.length)
}

function setAnnotating(on: boolean, tellWindow: boolean): void {
  if (annotating === on) return
  annotating = on
  if (!on) {
    hovered = null
    hoverBox.remove()
    commit()
  }
  if (tellWindow) ipcRenderer.sendToHost(BrowserMessage.annotating, on)
  update()
}

/** Places a box over an element's border box, as it lies in the view now. */
function place(box: HTMLElement, rect: DOMRect): void {
  box.style.left = `${rect.left}px`
  box.style.top = `${rect.top}px`
  box.style.width = `${rect.width}px`
  box.style.height = `${rect.height}px`
}

/** Whether a box lies at least partly in the view. */
function inView(rect: DOMRect): boolean {
  return (
    rect.width + rect.height > 0 &&
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < innerHeight &&
    rect.left < innerWidth
  )
}

/** Draws what notes need over the page as it lies now: run each frame while anything is drawn. */
function draw(): void {
  if (framing !== null) return
  const seen = new Set<number>()
  notes.forEach((note, index) => {
    seen.add(note.id)
    let parts = drawn.get(note.id)
    if (parts === undefined) {
      const marker = document.createElement('button')
      marker.type = 'button'
      marker.className = 'marker'
      marker.addEventListener('click', (event) => {
        event.preventDefault()
        openBubble(note.element)
      })
      const outline = document.createElement('div')
      outline.className = 'box noted'
      parts = { marker, outline }
      drawn.set(note.id, parts)
    }
    const { marker, outline } = parts
    marker.textContent = String(index + 1)
    marker.setAttribute('aria-label', `Note ${index + 1}`)
    const rect = note.element.isConnected ? note.element.getBoundingClientRect() : null
    if (rect === null || !inView(rect)) {
      marker.remove()
      outline.remove()
      return
    }
    marker.style.left = `${Math.max(2, rect.left - 9)}px`
    marker.style.top = `${Math.max(2, rect.top - 9)}px`
    if (marker.parentNode !== layer) layer.append(marker)
    if (annotating && draft?.id !== note.id) {
      place(outline, rect)
      if (outline.parentNode !== layer) layer.prepend(outline)
    } else outline.remove()
  })
  for (const [id, parts] of drawn) {
    if (seen.has(id)) continue
    parts.marker.remove()
    parts.outline.remove()
    drawn.delete(id)
  }
  const hoverRect =
    annotating && hovered !== null && hovered !== draft?.element && hovered.isConnected
      ? hovered.getBoundingClientRect()
      : null
  if (hoverRect === null) hoverBox.remove()
  else {
    place(hoverBox, hoverRect)
    if (hoverBox.parentNode !== layer) layer.append(hoverBox)
  }
  if (draft !== null) {
    const rect = draft.element.isConnected ? draft.element.getBoundingClientRect() : null
    if (rect === null) {
      closeBubble()
      return
    }
    place(pickedBox, rect)
    const height = bubble.offsetHeight
    const left = Math.max(12, Math.min(rect.left, innerWidth - BUBBLE_WIDTH - 12))
    let top = rect.bottom + MARGIN
    if (top + height > innerHeight - MARGIN) top = rect.top - MARGIN - height
    if (top < MARGIN) top = Math.max(MARGIN, innerHeight - height - 12)
    bubble.style.left = `${left}px`
    bubble.style.top = `${top}px`
  }
}

let frame = 0

/** Draws now, and goes on drawing each frame while anything is drawn. */
function update(): void {
  draw()
  const drawing = annotating || draft !== null || notes.length > 0
  if (drawing) attach()
  if (drawing && frame === 0) {
    const loop = () => {
      frame = 0
      if (!(annotating || draft !== null || notes.length > 0)) return
      draw()
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
  }
}

/** The element of the page an event is on: an SVG's drawing as a whole; `null` for the layer's own. */
function pageElement(event: Event): Element | null {
  const target = event.composedPath()[0]
  if (!(target instanceof Element) || target === host || target === document.documentElement) {
    return null
  }
  return target.closest('svg') ?? target
}

/** Enter, unless it confirms an input method's candidate or adds a line. */
function isSubmit(event: KeyboardEvent): boolean {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229
}

// The bubble's own keys, and the text typed in it, are kept from the page:
// its keyboard shortcuts would take them otherwise.
for (const type of ['keydown', 'keyup', 'keypress', 'beforeinput', 'input']) {
  window.addEventListener(
    type,
    (event) => {
      if (event.target !== host) return
      event.stopImmediatePropagation()
      if (type === 'input') tell()
      if (type !== 'keydown' || !(event instanceof KeyboardEvent)) return
      if (isSubmit(event)) {
        event.preventDefault()
        commit()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        closeBubble()
      }
    },
    true,
  )
}

// Escape leaves picking, once no bubble is open.
window.addEventListener(
  'keydown',
  (event) => {
    if (event.key !== 'Escape' || !annotating || draft !== null || event.target === host) return
    event.preventDefault()
    event.stopImmediatePropagation()
    setAnnotating(false, true)
  },
  true,
)

// While picking, the element under the pointer is boxed.
window.addEventListener(
  'pointermove',
  (event) => {
    if (!annotating) return
    const element = pageElement(event)
    if (element === hovered) return
    hovered = element
    draw()
  },
  true,
)
window.addEventListener('mouseout', (event) => {
  if (event.relatedTarget !== null || hovered === null) return
  hovered = null
  draw()
})

// A press elsewhere on the page pins the bubble's note, as Enter does.
window.addEventListener(
  'pointerdown',
  (event) => {
    if (draft !== null && !annotating && pageElement(event) !== null) commit()
  },
  true,
)

// While picking, presses on the page pick its elements rather than reach them.
for (const type of [
  'pointerdown',
  'mousedown',
  'pointerup',
  'mouseup',
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
  'touchstart',
  'touchend',
]) {
  window.addEventListener(
    type,
    (event) => {
      if (!annotating) return
      const element = pageElement(event)
      if (element === null) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (type === 'click' && (event as MouseEvent).button === 0) openBubble(element)
    },
    true,
  )
}

// A press on the layer's own buttons goes no further into the page.
for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
  host.addEventListener(type, (event) => event.stopPropagation())
}

deleteButton.addEventListener('click', (event) => {
  event.preventDefault()
  if (draft === null) return
  const id = draft.id
  notes = notes.filter((note) => note.id !== id)
  closeBubble()
})

/** Waits until what changed on the page has been drawn on screen. */
function painted(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 30)))
  })
}

/** Whether an element lies wholly in the view with the margin a picture of it takes around it. */
function framed(rect: DOMRect): boolean {
  return (
    rect.left - MARGIN >= 0 &&
    rect.top - MARGIN >= 0 &&
    rect.right + MARGIN <= innerWidth &&
    rect.bottom + MARGIN <= innerHeight
  )
}

/** Where an element lies in the view, with a margin around it, within the view. */
function frameOf(element: Element): ViewRect | null {
  const rect = element.getBoundingClientRect()
  if (!inView(rect)) return null
  const left = Math.max(0, rect.left - MARGIN)
  const top = Math.max(0, rect.top - MARGIN)
  const right = Math.min(innerWidth, rect.right + MARGIN)
  const bottom = Math.min(innerHeight, rect.bottom + MARGIN)
  return right > left && bottom > top
    ? { x: left, y: top, width: right - left, height: bottom - top }
    : null
}

/** The boxes around an element, which scrolling it into view may scroll: its ancestors, across shadow roots. */
function boxesAround(element: Element): Element[] {
  const boxes: Element[] = []
  let box = element.parentElement ?? ownerOf(element)
  while (box !== null) {
    boxes.push(box)
    box = box.parentElement ?? ownerOf(box)
  }
  return boxes
}

/** The element whose shadow root an element is at the top of, if any. */
function ownerOf(element: Element): Element | null {
  const root = element.getRootNode()
  return root instanceof ShadowRoot ? root.host : null
}

/**
 * Shows a note's element for its picture, scrolled to the middle of the view
 * unless it lies wholly in it already, or, with `null`, puts the page back:
 * the page and every box in it scrolled to where they were.
 */
async function frameNote(id: number | null): Promise<ViewRect | null> {
  if (id === null) {
    if (framing !== null) {
      for (const [box, { left, top }] of [...framing].toReversed()) {
        box.scrollTo({ left, top, behavior: 'instant' })
      }
      framing = null
      host.style.setProperty('display', 'block', 'important')
      update()
    }
    return null
  }
  const element = [...notes, ...(draft === null ? [] : [draft])].find(
    (note) => note.id === id,
  )?.element
  if (element === undefined || !element.isConnected) return null
  if (framing === null) {
    framing = new Map()
    host.style.setProperty('display', 'none', 'important')
  }
  if (!framed(element.getBoundingClientRect())) {
    for (const box of boxesAround(element)) {
      if (!framing.has(box)) framing.set(box, { left: box.scrollLeft, top: box.scrollTop })
    }
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  }
  await painted()
  return frameOf(element)
}

ipcRenderer.on(BrowserMessage.annotate, (_event, on: unknown) => setAnnotating(on === true, false))
ipcRenderer.on(BrowserMessage.clearNotes, () => {
  notes = []
  draft = null
  bubble.remove()
  pickedBox.remove()
  field.value = ''
  setAnnotating(false, false)
  tell()
  update()
})
ipcRenderer.on(BrowserMessage.frameNote, (_event, request: unknown, id: unknown) => {
  void frameNote(typeof id === 'number' ? id : null).then(
    (rect) => ipcRenderer.sendToHost(BrowserMessage.reply, request, rect),
    () => ipcRenderer.sendToHost(BrowserMessage.reply, request, null),
  )
})

// A page starts with no notes, also one the window had notes on before it loaded again.
ipcRenderer.sendToHost(BrowserMessage.notes, [])
