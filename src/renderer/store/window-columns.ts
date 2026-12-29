/**
 * The columns of the window: the sidebar, the session on the main area's left
 * side, the panes on its right one, as many as lie side by side, and the file
 * tree. A window too narrow for all of them has the first of these: the sidebar
 * while the user has it open, one of the two sides, the other beside it, and
 * the tree. So none gets narrower than it can be used, and which ones show
 * changes only with the window and with what the user opens.
 *
 * What there is no column for waits until there is. The two sides take turns
 * meanwhile (see `shownSides`), and the sidebar and the tree come out over the
 * main area when they are asked for (see `Floating`).
 */

import { FILE_TREE_WIDTH } from '../../shared/file-panel'
import { CARD_GAP, LEFT_MIN_WIDTH, PANES_MIN_WIDTH } from './row-sides'

/** How much wider a window has room for one more column, in CSS pixels. */
const COLUMN_STEP = 256

/**
 * How many columns a window `width` CSS pixels wide has room for: one, two
 * from 768 on, three from 1024, four from 1280, which it opens at, and one
 * more with every 256 beyond.
 */
export function windowColumns(width: number): number {
  return Math.max(1, Math.floor(width / COLUMN_STEP) - 1)
}

/** What is out over the main area for now, for want of a column. */
export type Floating = 'sidebar' | 'files'

/**
 * Whether a window with `columns` has one for the sidebar, or for the list of
 * the settings' pages in its place.
 */
export function sidebarDocks(columns: number): boolean {
  return columns >= 2
}

/** What shows of the page beside a sidebar that is out over it, the gap left of the sidebar included. */
const BESIDE_FLOATING = 56

/**
 * How much of the window's width the sidebar leaves the rest, in CSS pixels:
 * what the columns beside it need at their narrowest, with the gaps at their
 * right. It does not depend on what the row shown has open, so that the
 * sidebar keeps its width from row to row.
 */
export function besideSidebar(columns: number, treeOpen: boolean): number {
  if (!sidebarDocks(columns)) return BESIDE_FLOATING
  const panes = columns >= 3 ? PANES_MIN_WIDTH + CARD_GAP : 0
  const tree = columns >= 4 && treeOpen ? FILE_TREE_WIDTH.min + CARD_GAP : 0
  return LEFT_MIN_WIDTH + CARD_GAP + panes + tree
}
