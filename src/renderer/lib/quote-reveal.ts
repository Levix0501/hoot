import { MAX_CHAT_VIEW_ROWS } from '../../shared/chat-view'
import { hasEarlier, showEarlier, useChatViews } from '../store/chat-view-store'
import { passageRange } from './quote-passage'

/** The name of the highlight a jump paints over the quoted passage. */
export const QUOTE_HIGHLIGHT = 'chat-quote'

/** How long the passage stays lit, in milliseconds. */
const LIT_MS = 1_600

/** What a conversation does to show a quoted passage. */
interface QuoteView {
  scroller: HTMLElement
  /** Shows what is `top` below the start of the conversation. */
  show: (top: number, smooth: boolean) => void
}

const views = new Map<string, QuoteView>()

/** The conversation of a session's chat, while it shows, which a quote jumps in. */
export function watchQuoted(sessionId: string, view: QuoteView | null): void {
  if (view === null) views.delete(sessionId)
  else views.set(sessionId, view)
}

/** The passages an agent wrote, which a quote can come from. */
const SOURCE = '[data-chat-quote]'

/**
 * The sources before `before`, the nearest first; all of them, from the last,
 * where `before` is not in the conversation.
 */
function sourcesBefore(scroller: HTMLElement, before: Element | null): HTMLElement[] {
  const all = [...scroller.querySelectorAll<HTMLElement>(SOURCE)]
  const found =
    before === null || !scroller.contains(before)
      ? all
      : all.filter(
          (source) =>
            (before.compareDocumentPosition(source) & Node.DOCUMENT_POSITION_PRECEDING) !== 0,
        )
  return found.toReversed()
}

/** The range of `passage` in the sources before `before`, if one has it. */
function rangeOf(scroller: HTMLElement, passage: string, before: Element | null): Range | null {
  for (const source of sourcesBefore(scroller, before)) {
    const range = passageRange(source, passage)
    if (range !== null) return range
  }
  return null
}

/** Lights `range` for a moment. */
function light(range: Range): void {
  if (typeof Highlight !== 'function' || !('highlights' in CSS)) return
  CSS.highlights.set(QUOTE_HIGHLIGHT, new Highlight(range))
  window.setTimeout(() => {
    if (CSS.highlights.get(QUOTE_HIGHLIGHT)?.has(range)) CSS.highlights.delete(QUOTE_HIGHLIGHT)
  }, LIT_MS)
}

/** Waits until a session's conversation has more rows than `rows`, or no longer can. */
function moreRows(sessionId: string, rows: number): Promise<void> {
  return new Promise((resolve) => {
    const stop = useChatViews.subscribe((state) => {
      const view = state.views[sessionId]
      const now = view?.content.rows?.length ?? 0
      if (view === undefined || now > rows || !hasEarlier(view) || now >= MAX_CHAT_VIEW_ROWS) {
        stop()
        resolve()
      }
    })
    window.setTimeout(() => {
      stop()
      resolve()
    }, 2_000)
  })
}

/**
 * Shows the passage a quote is of, in the conversation of `sessionId`, and
 * lights it. Looks further back where the conversation has not loaded that
 * far yet. `before` is the message the quote is in, so that a later showing
 * of the same words is not the one.
 */
export async function showQuoted(
  sessionId: string,
  passage: string,
  before: Element | null = null,
): Promise<void> {
  for (let tries = 0; tries < 12; tries += 1) {
    const view = views.get(sessionId)
    if (view === undefined) return
    const range = rangeOf(view.scroller, passage, before)
    if (range !== null) {
      const box = range.getBoundingClientRect()
      const scroller = view.scroller.getBoundingClientRect()
      const top = box.top - scroller.top + view.scroller.scrollTop - 24
      view.show(Math.max(0, top), true)
      light(range)
      return
    }
    const chat = useChatViews.getState().views[sessionId]
    if (chat === undefined || !hasEarlier(chat)) return
    const rows = chat.content.rows?.length ?? 0
    showEarlier(sessionId)
    await moreRows(sessionId, rows)
    // The rows are in the page once it has drawn them.
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
  }
}
