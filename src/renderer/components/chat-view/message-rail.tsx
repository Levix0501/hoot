import './message-rail.css'
import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react'
import { picturesOf } from '../../../shared/chat-view-pictures'
import { quotesOf } from '../../lib/chat-quotes'
import { sharesInSight, type Exchange } from '../../lib/exchanges'
import { markdownHtml } from '../../lib/markdown-html'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'

/** The room above a message that the rail goes to, in CSS pixels, as above the first one. */
const ROOM = 20

/** The most of a message, and of an answer, that the card is made of: it shows a line of the one, and three of the other. */
const MOST = { message: 200, answer: 600 }

/** The messages of the user's in a conversation, one for each of its exchanges. */
function messagesIn(view: HTMLElement): HTMLElement[] {
  return [...view.querySelectorAll<HTMLElement>('[data-chat-message=read]')]
}

/**
 * Has the marks of a rail tell how much of what came of each message is in
 * sight in the conversation, as that scrolls and grows, and the rail, where it
 * is too long, show those that are.
 */
function follow(view: HTMLElement, marks: HTMLElement): () => void {
  let starts: number[] = []
  const tell = () => {
    const { scrollTop, scrollHeight, clientHeight } = view
    const shares = sharesInSight(starts, scrollHeight, scrollTop + ROOM, scrollTop + clientHeight)
    const all = shares.reduce((sum, share) => sum + share, 0)
    if (all > 0 && marks.closest('[data-near]') === null) {
      const middle = shares.reduce((sum, share, index) => sum + share * (index + 0.5), 0) / all
      marks.scrollTop = (middle / shares.length) * marks.scrollHeight - marks.clientHeight / 2
    }
    for (const [index, mark] of [...marks.children].entries()) {
      const { style } = mark as HTMLElement
      const seen = (shares[index] ?? 0).toFixed(2)
      if (style.getPropertyValue('--mark-seen') !== seen) style.setProperty('--mark-seen', seen)
    }
  }
  const resizes = new ResizeObserver(() => {
    starts = messagesIn(view).map((message) => message.offsetTop)
    tell()
  })
  resizes.observe(view)
  resizes.observe(view.firstElementChild!)
  view.addEventListener('scroll', tell, { passive: true })
  return () => {
    resizes.disconnect()
    view.removeEventListener('scroll', tell)
  }
}

const Mark = memo(function Mark({
  index,
  label,
  isNew,
  pointed,
  tabbable,
}: {
  index: number
  label: string
  /** Whether its message came in while the rail showed. */
  isNew: boolean
  pointed: boolean
  tabbable: boolean
}) {
  return (
    <button
      type="button"
      tabIndex={tabbable ? 0 : -1}
      className="message-mark flex shrink-0 cursor-pointer items-center outline-none"
      style={{ '--mark': index } as CSSProperties}
      aria-label={label}
      data-new={isNew || undefined}
      data-pointed={pointed || undefined}
    />
  )
})

/** The words of the start of a text in Markdown, each of its blocks on a line of its own. */
function wordsOf(markdown: string): string {
  const template = document.createElement('template')
  template.innerHTML = markdownHtml(markdown.slice(0, MOST.answer))
  return template.content.textContent.trim().replace(/\n\s*/g, '\n')
}

/** What a message says on one line, or the names of its pictures where it has no words. */
function lineOf(message: string): string {
  const { text, pictures } = picturesOf(message)
  const { quotes, rest } = quotesOf(text)
  const said = rest.trim() !== '' ? rest : quotes.join(' ')
  return (said === '' ? pictures.map((path) => path.split(/[\\/]/).at(-1)).join(' ') : said)
    .slice(0, MOST.message)
    .trim()
}

/** Puts the card beside a mark of the rail, as high as what it says: at once as it comes up, then sliding there. */
function place(card: HTMLElement, rail: HTMLElement, mark: Element): void {
  const comes = card.dataset.open === undefined
  const room = rail.getBoundingClientRect()
  const { top, height } = mark.getBoundingClientRect()
  const own = card.firstElementChild!.getBoundingClientRect().height
  const least = own / 2 + 8
  const middle = Math.max(least, Math.min(top + height / 2 - room.top, room.height - least))
  if (comes) card.style.transition = 'none'
  card.style.height = `${own}px`
  card.style.setProperty('--card-middle', `${middle}px`)
  if (!comes) return
  card.getBoundingClientRect()
  card.style.transition = ''
  card.dataset.open = ''
}

/**
 * The rail at the left of a conversation: a mark for each message of the
 * user's, those of what is in sight brighter. The marks reach out for the
 * pointer, and beside the one under it, a card shows the message and how its
 * answer starts. A click goes to the message, and dragging along the rail
 * goes from one to the next.
 */
export const MessageRail = memo(function MessageRail({
  exchanges,
  writing,
  view,
  onShow,
}: {
  exchanges: readonly Exchange[]
  /** What the agent is writing now, if it is. */
  writing: string | null
  view: RefObject<HTMLElement | null>
  /** Has the conversation show what is at `top` in it, at its own top, going there smoothly or at once. */
  onShow: (top: number, smooth: boolean) => void
}) {
  const { chatView } = useMessages()
  const rail = useRef<HTMLElement>(null)
  const marks = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  /** The mark that was pointed at last, and whether it still is. */
  const [{ at, near }, setPointed] = useState({ at: 0, near: false })
  /** How many marks it came up with. */
  const [initial] = useState(exchanges.length)
  /** Where the pointer is over the marks, from the top of the window, if it is. */
  const pointer = useRef<number | null>(null)
  /** The mark it holds, once it is pressed, and whether it went to another since. */
  const held = useRef<number | null>(null)
  const dragged = useRef(false)
  const lines = useMemo(() => exchanges.map(({ message }) => lineOf(message)), [exchanges])

  useLayoutEffect(() => follow(view.current!, marks.current!), [view])

  const exchange = exchanges[at]
  const answer = (at === exchanges.length - 1 ? writing : null) ?? exchange?.answer ?? ''
  const words = useMemo(() => wordsOf(answer), [answer])

  useLayoutEffect(() => {
    const box = card.current!
    if (!near) {
      delete box.dataset.open
      return
    }
    const resizes = new ResizeObserver(() => {
      const mark = marks.current!.children[at]
      if (mark !== undefined) place(box, rail.current!, mark)
    })
    resizes.observe(box.firstElementChild!)
    return () => resizes.disconnect()
  }, [at, near])

  const show = (index: number, smooth: boolean) => {
    const message = messagesIn(view.current!)[index]
    if (message !== undefined) onShow(message.offsetTop - ROOM, smooth)
    if (message !== undefined && smooth) flash(message)
  }

  /** Has the marks reach out for `spot`, counted in marks from the first on, and points at the one there. */
  const point = (spot: number): number => {
    const index = Math.max(0, Math.min(Math.floor(spot), exchanges.length - 1))
    rail.current!.style.setProperty('--rail-pointer', String(spot))
    // Taken in at once, so that they reach out from here, not from where the pointer left.
    if (!near) getComputedStyle(rail.current!).getPropertyValue('--rail-pointer')
    setPointed((last) => (last.near && last.at === index ? last : { at: index, near: true }))
    return index
  }
  const pointAt = (clientY: number): number => {
    pointer.current = clientY
    const list = marks.current!
    const { top, bottom } = list.getBoundingClientRect()
    const y = Math.max(top, Math.min(clientY, bottom - 1)) - top + list.scrollTop
    return point((y / list.scrollHeight) * exchanges.length)
  }
  const leave = () => {
    if (held.current === null) setPointed((last) => ({ ...last, near: false }))
  }

  const indexOf = (target: EventTarget): number =>
    [...marks.current!.children].findIndex((mark) => mark.contains(target as Node))

  const onPointerDown = (event: PointerEvent) => {
    const index = indexOf(event.target)
    if (event.button !== 0 || index === -1) return
    ;(event.target as Element).setPointerCapture(event.pointerId)
    held.current = pointAt(event.clientY)
    dragged.current = false
  }
  const onPointerMove = (event: PointerEvent) => {
    const index = pointAt(event.clientY)
    if (held.current === null || held.current === index) return
    held.current = index
    dragged.current = true
    show(index, false)
  }
  const onClick = (event: MouseEvent) => {
    const index = indexOf(event.target)
    if (index !== -1 && !dragged.current) show(index, true)
    dragged.current = false
  }

  const onFocus = (event: FocusEvent) => {
    if (event.target.matches(':focus-visible')) point(indexOf(event.target) + 0.5)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    const next = marks.current!.children[indexOf(event.target) + step]
    if (step === 0 || next === undefined) return
    event.preventDefault()
    ;(next as HTMLElement).focus()
  }

  return (
    <>
      <nav
        ref={rail}
        className="message-rail pointer-events-none absolute inset-y-0 z-10 flex items-center"
        aria-label={chatView.yourMessages}
        data-near={near || undefined}
        data-testid="chat-rail"
      >
        <div
          ref={marks}
          className="message-rail-marks pointer-events-auto flex max-h-[70%] touch-none flex-col overflow-y-auto overscroll-contain"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerLeave={() => {
            pointer.current = null
            leave()
          }}
          onLostPointerCapture={() => {
            held.current = null
          }}
          // As over the conversation, unless there is more of the rail itself.
          onWheel={(event) => {
            const { scrollHeight, clientHeight } = event.currentTarget
            if (scrollHeight <= clientHeight) view.current!.scrollBy(0, event.deltaY)
          }}
          onScroll={() => {
            if (pointer.current !== null) pointAt(pointer.current)
          }}
          // The keyboard stays where it is.
          onMouseDown={(event) => event.preventDefault()}
          onClick={onClick}
          onFocus={onFocus}
          onBlur={leave}
          onKeyDown={onKeyDown}
        >
          {exchanges.map(({ id }, index) => (
            <Mark
              key={id}
              index={index}
              label={lines[index]!}
              isNew={index >= initial}
              pointed={near && index === at}
              tabbable={index === Math.min(at, exchanges.length - 1)}
            />
          ))}
        </div>
      </nav>
      <div
        ref={card}
        className="message-card pointer-events-none absolute top-0 z-10 w-80 max-w-[calc(100%-4.5rem)] overflow-hidden rounded-lg bg-popover text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 select-none"
        aria-hidden
        data-testid="chat-rail-card"
      >
        <div className="flex flex-col gap-1 p-2.5">
          <p className="truncate">{lines[at]}</p>
          <p
            className={cn(
              'line-clamp-3 text-[0.8125rem]/5 whitespace-pre-line text-muted-foreground',
              words === '' && 'hidden',
            )}
          >
            {words}
          </p>
        </div>
      </div>
    </>
  )
})

/** Lights up a message until the conversation has come to it, and a moment more. */
function flash(message: HTMLElement): void {
  const lit = { backgroundColor: 'color-mix(in srgb, var(--foreground) 14%, transparent)' }
  const fades = { ...lit, offset: 0.35, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
  message.querySelector('[data-bubble]')?.animate([lit, fades, {}], 1_400)
}
