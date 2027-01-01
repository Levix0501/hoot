import { QuoteDownIcon } from '@hugeicons/core-free-icons'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { picturesOf, withPictures } from '../../../shared/chat-view-pictures'
import { quoteText, withQuote } from '../../lib/chat-quotes'
import { useMessages } from '../../lib/messages'
import { chatField, setChatDraft, useChatViews } from '../../store/chat-view-store'
import { Icon } from '../icon'

/** A passage selected in what the agent wrote. */
interface Passage {
  text: string
  left: number
  top: number
}

/** The passage selected in `root`, if it is in one thing the agent wrote. */
function passageIn(root: HTMLElement): Passage | null {
  const selection = window.getSelection()
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  const node = range.commonAncestorContainer
  const source = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(
    '[data-chat-quote]',
  )
  if (
    source === null ||
    source === undefined ||
    !root.contains(source) ||
    !source.contains(range.endContainer)
  ) {
    return null
  }
  const text = quoteText(selection.toString())
  if (text === '') return null
  const rect = range.getBoundingClientRect()
  const bounds = root.getBoundingClientRect()
  if (rect.bottom < bounds.top || rect.top > bounds.bottom) return null
  return {
    text,
    left: Math.min(Math.max(rect.left, bounds.left + 8), bounds.right - 8),
    top: Math.max(rect.top, bounds.top + 8),
  }
}

/** Puts `passage` in the message of `place`, and has the message box take the keyboard. */
function quoteInto(place: string, passage: string): void {
  const draft = useChatViews.getState().drafts[place] ?? ''
  const { text, pictures } = picturesOf(draft)
  setChatDraft(place, withPictures(withQuote(text, passage), pictures))
  window.getSelection()?.removeAllRanges()
  chatField(place)?.focus({ preventScroll: true })
}

/**
 * Quote, beside text selected in what the agent wrote in a chat. It puts the
 * passage in the message box, in front of what is written there.
 */
export function QuoteSelection({
  root,
  place,
  enabled,
}: {
  root: RefObject<HTMLElement | null>
  place: string
  enabled: boolean
}) {
  const { chatView } = useMessages()
  const [passage, setPassage] = useState<Passage | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const dismissed = useRef('')
  if (!enabled && passage !== null) setPassage(null)

  useEffect(() => {
    if (!enabled) return
    const page = root.current
    const read = () => {
      if (page === null) return
      const found = passageIn(page)
      if (found === null || found.text === dismissed.current) {
        setPassage(null)
        return
      }
      dismissed.current = ''
      setPassage(found)
    }
    const settle = (event: Event) => {
      if (event.target instanceof Node && box.current?.contains(event.target)) return
      read()
    }
    const changed = () => {
      const selection = window.getSelection()
      if (selection === null || selection.isCollapsed) {
        dismissed.current = ''
        setPassage(null)
      }
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || page === null) return
      const text = passageIn(page)?.text ?? ''
      if (text === '') return
      dismissed.current = text
      setPassage(null)
      event.stopPropagation()
    }
    document.addEventListener('pointerup', settle)
    document.addEventListener('keyup', settle)
    document.addEventListener('selectionchange', changed)
    document.addEventListener('keydown', escape, true)
    page?.addEventListener('scroll', read, true)
    return () => {
      document.removeEventListener('pointerup', settle)
      document.removeEventListener('keyup', settle)
      document.removeEventListener('selectionchange', changed)
      document.removeEventListener('keydown', escape, true)
      page?.removeEventListener('scroll', read, true)
    }
  }, [enabled, root])

  if (!enabled || passage === null) return null
  return (
    <div
      ref={box}
      className="fixed z-50 -translate-y-full pb-1.5"
      style={{ left: passage.left, top: passage.top }}
      data-testid="chat-quote-offer"
    >
      <button
        type="button"
        className="flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-popover px-2.5 text-[0.8125rem] text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          quoteInto(place, passage.text)
          setPassage(null)
        }}
      >
        <Icon icon={QuoteDownIcon} className="size-3.5" />
        {chatView.quote}
      </button>
    </div>
  )
}
