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
  /** Whether the user is on the right side, or was as they left the row. */
  readonly onRight?: boolean
}

/** Which of a row's sides are on screen. */
export interface ShownSides {
  readonly left: boolean
  readonly right: boolean
}

/** What of a row's right side the main area has room for beside the left one, each at its narrowest. */
export interface RightFits {
  readonly tree: boolean
  readonly panes: boolean
  readonly both: boolean
}

/**
 * Which of a row's sides are on screen. The right one is while the user has
 * not closed it and there is something in it: panes, or the file tree. A
 * zoomed pane leaves the left one no room, and where what is on the right
 * does not fit beside the left one, the side the user is on shows alone.
 */
export function shownSides(
  sides: RowSides | undefined,
  row: {
    /** Whether the row is a folder's. */
    folder: boolean
    panes: boolean
    tree: boolean
    zoomed: boolean
  },
  fits: RightFits,
): ShownSides {
  if (!row.folder) return { left: false, right: true }
  if (sides?.closed === true || !(row.panes || row.tree)) return { left: true, right: false }
  if (row.zoomed) return { left: false, right: true }
  if (row.panes && row.tree ? fits.both : row.panes ? fits.panes : fits.tree) {
    return { left: true, right: true }
  }
  const onRight = sides?.onRight === true
  return { left: !onRight, right: onRight }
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

/** The narrowest the left side gets beside the right one. */
export const LEFT_MIN_WIDTH = 352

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

/** What of the right side fits beside the left one in a main area `width` wide, a file tree being `treeMin` wide or more. */
export function rightFits(width: number, treeMin: number): RightFits {
  const room = width - LEFT_MIN_WIDTH
  const tree = CARD_GAP + treeMin
  const panes = CARD_GAP + PANES_MIN_WIDTH
  return { tree: room >= tree, panes: room >= panes, both: room >= panes + tree }
}
