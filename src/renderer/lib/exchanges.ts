import type { ChatViewItem } from '../../shared/chat-view'

/** A message of the user's in a conversation, with what the agent answered. */
export interface Exchange {
  /** The id of the message's item. */
  id: string
  message: string
  /** What the agent wrote last before the user's next message, its plan too, in Markdown; empty where it wrote nothing. */
  answer: string
}

/** The exchanges of a conversation; what the agent wrote before the user's first message is of none. */
export function exchangesOf(items: readonly ChatViewItem[]): Exchange[] {
  const exchanges: Exchange[] = []
  for (const item of items) {
    const last = exchanges.at(-1)
    if (item.kind === 'message') exchanges.push({ id: item.id, message: item.text, answer: '' })
    else if ((item.kind === 'prose' || item.kind === 'plan') && last !== undefined) {
      last.answer = item.text || last.answer
    }
  }
  return exchanges
}

/**
 * How much shows of each of the parts of a page that start at `starts`, one
 * after the other, the last up to `end`, while the page shows from `from` to
 * `to`: from 0, for none of it, to 1, for all of it, or as much as there is
 * room for.
 */
export function sharesInSight(
  starts: readonly number[],
  end: number,
  from: number,
  to: number,
): number[] {
  return starts.map((start, index) => {
    const stop = starts[index + 1] ?? end
    const most = Math.min(stop - start, to - from)
    const shown = Math.min(stop, to) - Math.max(start, from)
    return most <= 0 ? 0 : Math.max(0, shown / most)
  })
}
