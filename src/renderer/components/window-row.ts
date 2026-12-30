import type { CSSProperties } from 'react'

/**
 * What belongs to a card right below the window's top row is in that row,
 * above the card: the title of the session on the main area's left side, and
 * the tabs of the panes at the top of the right one. It is placed by the
 * card's edges, so that it goes along as the card slides and is resized, and
 * keeps clear of what the row has at its two ends (see `WindowNavigation`).
 */

const ROW_START = '--window-row-start'
const ROW_END = '--window-row-end'

const cardName = (card: string) => `--card-${card}`

/** The styles that have others placed by the start of the row, by its end, and by a card named `card`. */
export const ROW_START_ANCHOR: CSSProperties = { anchorName: ROW_START }
export const ROW_END_ANCHOR: CSSProperties = { anchorName: ROW_END }
export const cardAnchor = (card: string): CSSProperties => ({ anchorName: cardName(card) })

/** The left side's card, by its name; that of a pane goes by the pane's id. */
export const LEFT_SIDE_CARD = 'left-side'

/** From where in the row what is above the card named `card` starts. */
const startOf = (card: string) =>
  `max(anchor(${cardName(card)} left, 0px), anchor(${ROW_START} right, 0px))`

/** Where a title is, above the card named `card`. */
export function titlePlace(card: string): CSSProperties {
  return {
    left: startOf(card),
    right: `max(anchor(${cardName(card)} right, 0px), anchor(${ROW_END} left, 0px))`,
  }
}

/**
 * Where tabs are, above the card named `card`. Those of a card at the row's
 * end (`atEnd`) leave the room that the end takes: always as much, so that
 * they keep their widths while the card slides out of the window with them.
 */
export function tabsPlace(card: string, atEnd: boolean): CSSProperties {
  const right = `anchor(${cardName(card)} right, 0px)`
  return {
    left: startOf(card),
    right: atEnd ? `calc(${right} + anchor-size(${ROW_END} width, 0px))` : right,
  }
}
