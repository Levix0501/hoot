import { CONTENTS, icon, styledRoot, SURFACE } from './look'
import { isExtensionOn } from './messages'
import { buttonPlace, cardPlace, roomAt, sideOf, type Point, type Size } from './place'
import type { Words } from './words'

/** How high a translation is at most, where there is room for more. */
const MAX_HEIGHT = 360

/** How long the button that copies says that it did, in milliseconds. */
const COPIED_MS = 1_500

const STYLE = `
  ${CONTENTS}
  /* Whatever the page has for elements it does not know. */
  :host {
    all: initial !important;
    position: absolute !important;
    top: 0 !important;
    left: 0 !important;
  }
  .offer, .card {
    position: absolute;
    animation: appear 0.1s ease-out;
  }
  @keyframes appear {
    from {
      opacity: 0;
      scale: 0.95;
    }
  }
  .offer {
    justify-content: center;
    width: 28px;
    padding: 0;
    box-shadow: 0 2px 8px rgb(0 0 0 / 24%);
    background: rgb(47 124 246);
    color: white;
  }
  .offer:hover {
    background: rgb(28 105 228);
  }
  .card {
    ${SURFACE}
    display: flex;
    align-items: flex-start;
    gap: 6px;
    box-sizing: border-box;
    width: max-content;
    max-width: min(400px, calc(100vw - 32px));
    padding: 8px;
  }
  p {
    flex: 1;
    min-width: 0;
    max-height: calc(var(--room) - 20px);
    margin: 2px 0 2px 6px;
    overflow-y: auto;
    overscroll-behavior: contain;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    user-select: text;
  }
  p:empty {
    display: none;
  }
  .copy {
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: 6px;
    background: none;
  }
  .spinner {
    flex: none;
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    margin: 5px;
    border: 1.5px solid;
    border-block-start-color: transparent;
    border-radius: 50%;
    opacity: 0.5;
    animation: turn 0.8s linear infinite;
  }
  @keyframes turn {
    to {
      rotate: 1turn;
    }
  }
`

const viewNow = (): Size => ({ width: innerWidth, height: innerHeight })
const sizeOf = ({ offsetWidth: width, offsetHeight: height }: HTMLElement): Size => ({
  width,
  height,
})

function button(className: string, run: () => void): HTMLButtonElement {
  const made = document.createElement('button')
  made.type = 'button'
  made.className = className
  made.addEventListener('click', run)
  return made
}

/** Copies a text, also in a page that is not secure, where there is no `navigator.clipboard`. */
function copy(text: string): boolean {
  const give = (event: ClipboardEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    event.clipboardData?.setData('text/plain', text)
  }
  window.addEventListener('copy', give, true)
  const isCopied = document.execCommand('copy')
  window.removeEventListener('copy', give, true)
  return isCopied
}

/** What is shown beside what the user selected in a page: a button that offers its translation, and then that. */
export class SelectionCard {
  /** The element of the page it is in. */
  readonly host = document.createElement('hoot-selection')
  private readonly root = styledRoot(this.host, STYLE)
  private readonly card = document.createElement('div')
  private readonly said = document.createElement('p')
  private readonly spinner = document.createElement('span')
  private range: Range | null = null
  private frame = 0

  /** `onGone` hears that the page took away what was selected, or that the extension was turned off. */
  constructor(private readonly onGone: () => void) {
    this.host.popover = 'manual'
    this.card.className = 'card'
    this.card.role = 'status'
    this.said.dir = 'auto'
    this.spinner.className = 'spinner'
    // What is selected stays so but for a press on the translation, which can be selected too.
    this.root.addEventListener('mousedown', (event) => {
      if (event.target !== this.said) event.preventDefault()
    })
    // The page takes a press on it for none beside what it shows itself, such as a menu of its own.
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      this.host.addEventListener(type, (event) => event.stopPropagation())
    }
  }

  get isShown(): boolean {
    return this.host.isConnected
  }

  /** Whether the translation is shown, or waited for, rather than offered. */
  get isOpen(): boolean {
    return this.card.isConnected
  }

  /** Offers the translation of what is selected at `range` with a button beside `end`, where the pointer left it. */
  offer(range: Range, end: Point | null, label: string, run: () => void): void {
    const offered = button('offer', run)
    offered.ariaLabel = label
    offered.append(icon('languages'))
    this.range = range
    this.put(offered)
    const box = range.getBoundingClientRect()
    const from = end ?? { x: box.right, y: box.bottom }
    const { x, y } = buttonPlace(from, sizeOf(offered), viewNow())
    this.follow(offered, ({ left, top }) => ({ x: x - box.left + left, y: y - box.top + top }))
  }

  /** Opens the card, which waits for the translation. */
  open(): void {
    const box = this.range!.getBoundingClientRect()
    const side = sideOf(box, viewNow())
    const height = Math.min(MAX_HEIGHT, roomAt(side, box, viewNow()))
    this.card.style.setProperty('--room', `${height}px`)
    this.said.textContent = ''
    this.card.replaceChildren(this.said, this.spinner)
    this.card.ariaBusy = 'true'
    this.put(this.card)
    this.follow(this.card, (now) => cardPlace(side, now, sizeOf(this.card), viewNow()))
  }

  /** Shows the translation, or as much of it as there is while it is not done. */
  show(translation: string, language: string, isDone: boolean, words: Words): void {
    this.said.lang = language
    this.said.textContent = translation
    if (!isDone) return
    const copying = button('copy', () => {
      if (!copy(translation)) return
      copying.replaceChildren(icon('check'))
      setTimeout(() => copying.replaceChildren(icon('copy')), COPIED_MS)
    })
    copying.ariaLabel = words.copy
    copying.append(icon('copy'))
    this.end(copying)
  }

  /** Shows why there is no translation, in the words of who said so. */
  fail(reason: string, words: Words, tryAgain: () => void): void {
    this.said.lang = ''
    this.said.textContent = words.selectionFailed
    if (reason !== '') {
      const why = document.createElement('small')
      why.textContent = reason
      this.said.append(why)
    }
    const again = button('again', tryAgain)
    again.textContent = words.tryAgain
    this.end(again)
  }

  /** Nothing more comes: `last` is what there is to do now. */
  private end(last: HTMLElement): void {
    this.card.replaceChildren(this.said, last)
    this.card.ariaBusy = 'false'
  }

  hide(): void {
    cancelAnimationFrame(this.frame)
    this.host.remove()
    this.root.replaceChildren()
  }

  private put(element: HTMLElement): void {
    this.root.replaceChildren(element)
    if (this.host.isConnected) return
    // A press beside a dialog that has the page to itself does nothing, and one beside a popover
    // closes that. Else beside the body, whose changes are followed as it is translated.
    const over = this.range!.startContainer.parentElement?.closest(':modal, :popover-open')
    ;(over ?? document.documentElement).append(this.host)
    this.host.showPopover()
  }

  /** Keeps an element where `place` has it by what is selected, wherever the page moves that. */
  private follow(element: HTMLElement, place: (selection: DOMRect) => Point): void {
    cancelAnimationFrame(this.frame)
    const move = () => {
      const selection = this.range!.getBoundingClientRect()
      if (!isExtensionOn() || (selection.width === 0 && selection.height === 0)) {
        this.onGone()
        return
      }
      const { x, y } = place(selection)
      element.style.left = `${Math.round(x + scrollX)}px`
      element.style.top = `${Math.round(y + scrollY)}px`
      this.frame = requestAnimationFrame(move)
    }
    move()
  }
}
