/**
 * The two sides of the main area. A folder's row (see `tabStrip`) has on the
 * left the session of one of the agents there, or the page that one is
 * started from, and on the right its tabs, in their panes (see
 * `pane-layout.ts`), with the folder's file tree at their end. The row of no
 * folder has the right side alone.
 */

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

/** Which of a row's sides are on screen, and whether the file tree is at the end of the right one. */
export interface ShownSides {
  readonly left: boolean
  readonly right: boolean
  readonly tree: boolean
  /** Whether the right side has the left one's room too, though both have a column. */
  readonly full: boolean
}

/**
 * Which of a row's sides are on screen in a main area that has `columns` of
 * the window's (see `window-columns.ts`), and whether the file tree is. The
 * right side is while the user has not closed it and there are panes in it.
 * Each pane beside another takes a column of its own. Where there are too few
 * for the panes beside the left side, the side the user is on shows alone. In
 * full view, the right one does, and with a zoomed pane, that pane of it. The
 * tree has the column that is left, if any, while it follows a shown file tab.
 */
export function shownSides(
  sides: RowSides | undefined,
  row: {
    /** Whether the row is a folder's. */
    folder: boolean
    /** How many of its panes lie side by side, while none is zoomed; none without tabs. */
    panes: number
    /** Whether the file tree wants to show: open and following a shown file tab. */
    tree: boolean
    zoomed: boolean
  },
  columns: number,
): ShownSides {
  const onlyRight = { left: false, right: true, tree: false, full: false }
  if (!row.folder) return onlyRight
  const onlyLeft = { left: true, right: false, tree: false, full: false }
  if (sides?.closed === true || row.panes === 0) return onlyLeft
  const both = columns >= 1 + row.panes
  if (sides?.full === true || row.zoomed) {
    const panes = row.zoomed ? 1 : row.panes
    return { ...onlyRight, tree: row.tree && columns >= 1 + panes, full: both }
  }
  if (both) {
    return { left: true, right: true, tree: row.tree && columns >= 2 + row.panes, full: false }
  }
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

/** The share of the main area's width that the panes of the right side have until they are resized. */
export const PANES_SHARE = 0.4

/** The widths that something can have, in CSS pixels. */
export interface WidthRange {
  readonly min: number
  readonly max: number
}

/**
 * The widths that the panes of the right side can have in a main area `width`
 * wide, beside the left side and a file tree `treeWidth` wide, which is 0
 * where it does not show: `least` or more, unless there is less room.
 */
export function panesWidths(
  width: number,
  treeWidth: number,
  least: number = PANES_MIN_WIDTH,
): WidthRange {
  const tree = treeWidth > 0 ? treeWidth + CARD_GAP : 0
  const max = Math.max(0, width - LEFT_MIN_WIDTH - CARD_GAP - tree)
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
