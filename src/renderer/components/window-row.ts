import type { CSSProperties } from 'react'

/**
 * What belongs to a card right below the window's top row is in that row,
 * above the card: the title of the session on the main area's left side, and
 * the tabs of the panes at the top of the right one. It is placed by the
 * card's edges, so that it goes along as the card slides and is resized, and
 * keeps clear of what the row has at its two ends (see `WindowNavigation`).
 * In full view, where one of the two sides has all the room, the session's
 * entry is where its title was, and the tabs come after it (see `MainHeader`).
 */

const ROW_START = '--window-row-start'
const ROW_END = '--window-row-end'
const FULL_VIEW_START = '--window-row-full-view'

const cardName = (card: string) => `--card-${card}`

/** The styles that have others placed by the start of the row, by its end, and by a card named `card`. */
export const ROW_START_ANCHOR: CSSProperties = { anchorName: ROW_START }
export const ROW_END_ANCHOR: CSSProperties = { anchorName: ROW_END }
export const cardAnchor = (card: string): CSSProperties => ({ anchorName: cardName(card) })

/** The left side's card, by its name; that of a pane goes by the pane's id. */
export const LEFT_SIDE_CARD = 'left-side'

/**
 * The least room that the tabs of a pane have in the row, in CSS pixels: that
 * of a tab and the `+`, and where some are files, of the buttons a file has
 * beside them.
 */
export const TABS_MIN_WIDTH = 150
export const FILE_TABS_MIN_WIDTH = 210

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
 * Where what full view has before the tabs is: from where the title of the
 * left side starts, as far as it leaves the tabs their least room.
 */
export const FULL_VIEW_START_PLACE: CSSProperties = {
  anchorName: FULL_VIEW_START,
  left: startOf(LEFT_SIDE_CARD),
  right: `calc(anchor(${ROW_END} left, 0px) + ${FILE_TABS_MIN_WIDTH}px)`,
}

/**
 * Where tabs are, above the card named `card`. Those of a card at the row's
 * end (`atEnd`) leave the room that the end takes: always as much, so that
 * they keep their widths while the card slides out of the window with them.
 */
export function tabsPlace(card: string, atEnd: boolean): CSSProperties {
  const right = `anchor(${cardName(card)} right, 0px)`
  return {
    left: `max(${startOf(card)}, anchor(${FULL_VIEW_START} right, 0px))`,
    right: atEnd ? `calc(${right} + anchor-size(${ROW_END} width, 0px))` : right,
  }
}
