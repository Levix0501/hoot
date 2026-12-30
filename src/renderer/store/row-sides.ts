/**
 * The two sides of the main area. A folder's row (see `tabStrip`) has on the
 * left the session of one of the agents there, or the page that one is
 * started from, and on the right its tabs, in their panes (see
 * `pane-layout.ts`), one of which has the folder's file tree next to its file
 * (see `treePlace`). The row of no folder has the right side alone.
 */

import { FILE_TREE_WIDTH } from '../../shared/file-panel'
import { isFileTab, paneBoxes, treePanes, type Box, type PaneLayout } from './pane-layout'

/** What is kept of a row's two sides, besides the panes of the right one. */
export interface RowSides {
  /**
   * The session on the left, by its tab key (see `tabKey`); `null` for the
   * page that one is started from. Without it, nothing was picked for the
   * left yet, and the first session open in the row is there.
   */
  readonly left?: string | null
  /** Whether the user closed the right side, what is open in it staying open. */
  readonly closed?: boolean
  /** Whether the user put the right side in full view: it has the left one's room too. */
  readonly full?: boolean
  /** Whether the user is on the right side, or was as they left the row. */
  readonly onRight?: boolean
}

/** Which of a row's sides are on screen. */
export interface ShownSides {
  readonly left: boolean
  readonly right: boolean
  /** Whether the right side has the left one's room too, though both have a column. */
  readonly full: boolean
}

/**
 * Which of a row's sides are on screen in a main area that has `columns` of
 * the window's (see `window-columns.ts`). The right side is while the user has
 * not closed it and there are panes in it. Each pane beside another takes a
 * column of its own. Where there are too few for the panes beside the left
 * side, the side the user is on shows alone. In full view, the right one does,
 * and with a zoomed pane, that pane of it.
 */
export function shownSides(
  sides: RowSides | undefined,
  row: {
    /** Whether the row is a folder's. */
    folder: boolean
    /** How many of its panes lie side by side, while none is zoomed; none without tabs. */
    panes: number
    zoomed: boolean
  },
  columns: number,
): ShownSides {
  const onlyRight = { left: false, right: true, full: false }
  if (!row.folder) return onlyRight
  const onlyLeft = { left: true, right: false, full: false }
  if (sides?.closed === true || row.panes === 0) return onlyLeft
  const both = columns >= 1 + row.panes
  if (sides?.full === true || row.zoomed) return { ...onlyRight, full: both }
  if (both) return { left: true, right: true, full: false }
  return sides?.onRight === true ? onlyRight : onlyLeft
}

/** The rows with what `changes` says of the sides of the row `strip`; without the row's for `null`. */
export function withSides(
  rows: Readonly<Record<string, RowSides>>,
  strip: string,
  changes: RowSides | null,
): Readonly<Record<string, RowSides>> {
  const { [strip]: before, ...others } = rows
  if (changes === null) return before === undefined ? rows : others
  const keys = Object.keys(changes) as (keyof RowSides)[]
  if (before !== undefined && keys.every((key) => before[key] === changes[key])) return rows
  return { ...rows, [strip]: { ...before, ...changes } }
}

/** The gap between the cards of the main area, where the handles that resize them are, in CSS pixels. */
export const CARD_GAP = 8

/** The narrowest the left side gets beside the right one: some 50 columns of a terminal. */
export const LEFT_MIN_WIDTH = 424

/** The narrowest the panes of the right side get beside the left one. */
export const PANES_MIN_WIDTH = 320

/** The narrowest a file gets next to the file tree. */
export const FILE_MIN_WIDTH = 360

/** The share of the main area's width that the panes of the right side have until they are resized. */
export const PANES_SHARE = 0.4

/** The widths that something can have, in CSS pixels. */
export interface WidthRange {
  readonly min: number
  readonly max: number
}

/**
 * The widths that the panes of the right side can have in a main area `width`
 * wide, beside the left side: `least` or more, unless there is less room.
 */
export function panesWidths(width: number, least: number = PANES_MIN_WIDTH): WidthRange {
  const max = Math.max(0, width - LEFT_MIN_WIDTH - CARD_GAP)
  return { min: Math.min(least, max), max }
}

/** `width` brought within `range`. */
export function widthWithin(width: number, { min, max }: WidthRange): number {
  return Math.max(min, Math.min(width, max))
}

/**
 * Whether the right side goes into full view as the edge between the two sides
 * is dragged to where its panes would be `width` wide, of the widths in
 * `range` (see `panesWidths`): once the left side would have less than half
 * its narrowest width.
 */
export function dragsToFullView(width: number, { max }: WidthRange): boolean {
  return width - max > LEFT_MIN_WIDTH / 2
}

/** How wide the main area is, and the panes of its right side together, in CSS pixels. */
export interface SideWidths {
  readonly main: number
  readonly panes: number
}

/** Whether a pane has the panes' whole width: none is beside it. */
function isAcross(box: Box): boolean {
  return box.width > 1 - 1e-6
}

/** How wide the pane at `box` is in panes `width` wide together, less half of each gap beside it. */
function paneWidth(box: Box, width: number): number {
  const gaps = Number(box.x > 1e-6) + Number(box.x + box.width < 1 - 1e-6)
  return box.width * width - (gaps * CARD_GAP) / 2
}

/** Whether a pane `width` wide has room for the file tree next to its file, both at their narrowest. */
function treeFits(width: number): boolean {
  return width >= FILE_MIN_WIDTH + FILE_TREE_WIDTH.min
}

/**
 * How wide the panes have to be together, beside the left side, for an open
 * file tree `treeWidth` wide: as much as a file and the tree next to it take
 * where one pane across all of them holds a file, whichever of its tabs it
 * shows, so that the two sides keep their widths as tabs switch. 0 without
 * such a pane, and in a main area too narrow for the tree.
 */
export function leastWithTree(layout: PaneLayout, treeWidth: number, mainWidth: number): number {
  if (!treeFits(panesWidths(mainWidth).max)) return 0
  const holdsFile = [...paneBoxes(layout)].some(
    ([id, box]) => isAcross(box) && layout.panes[id]?.tabs.some(isFileTab) === true,
  )
  return holdsFile ? FILE_MIN_WIDTH + treeWidth : 0
}

/**
 * Whether the pane `paneId` has room for the file tree next to its file, beside
 * the left side (`left`) or without it. Across all of the panes, it is as wide
 * as they get with the tree (see `leastWithTree`). It has while the widths are
 * not known yet.
 */
export function treeDocks(
  layout: PaneLayout,
  paneId: string,
  left: boolean,
  { main, panes }: SideWidths,
): boolean {
  const box = paneBoxes(layout).get(paneId)
  if (box === undefined) return false
  if (main === 0) return true
  if (!left) return treeFits(paneWidth(box, main))
  return treeFits(isAcross(box) ? panesWidths(main).max : paneWidth(box, panes))
}

/** Where the file tree is on screen: the pane, and whether it is next to the file there or out over it. */
export interface TreePlace {
  readonly paneId: string
  readonly docked: boolean
}

/**
 * Where a row's file tree is on screen, with the row's sides as `sides` says:
 * in the pane of one of the files shown (see `treePanes`). While it is open,
 * that is the first of them with room for it, next to the file; and where it is
 * asked for (`floating`) in one without, it is out over the file there. `null`
 * while it is not on screen.
 */
export function treePlace(
  layout: PaneLayout | null,
  sides: ShownSides,
  tree: { readonly open: boolean; readonly floating: boolean },
  widths: SideWidths,
): TreePlace | null {
  if (layout === null || !sides.right) return null
  const panes = treePanes(layout)
  const docks = (paneId: string) => treeDocks(layout, paneId, sides.left, widths)
  if (tree.floating && panes[0] !== undefined && !docks(panes[0])) {
    return { paneId: panes[0], docked: false }
  }
  const paneId = tree.open ? panes.find(docks) : undefined
  return paneId === undefined ? null : { paneId, docked: true }
}
