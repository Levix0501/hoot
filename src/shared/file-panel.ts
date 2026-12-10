/**
 * The width of the file panel's tree in CSS pixels: what it has until it is
 * resized, and how narrow and how wide dragging the panel's edge makes it.
 */
export const FILE_TREE_WIDTH = { default: 250, min: 200, max: 480 } as const

/**
 * The narrowest the panes get beside the file panel, which narrows to leave
 * them this, or half the main area in a narrower one.
 */
export const TERMINAL_MIN_WIDTH = 360

/** How the file panel was left: whether it is shown, and how wide its tree is. */
export interface FilePanelLayout {
  open: boolean
  treeWidth: number
}

/** `width` brought within `min` and `max`, in whole pixels; `min` when `max` is less. */
function clamp(width: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(width, max)))
}

/** The tree's `width` brought within its limits, in whole pixels; the default for a non-number. */
export function fileTreeWidthWithin(width: unknown): number {
  if (typeof width !== 'number' || !Number.isFinite(width)) return FILE_TREE_WIDTH.default
  return clamp(width, FILE_TREE_WIDTH.min, FILE_TREE_WIDTH.max)
}

/**
 * The width the tree takes when the panel's left edge, grabbed at `startX`
 * while the tree was `start` wide, is dragged to `x` in a page `pageWidth`
 * wide; `null` when the panel hides there. The tree keeps within its limits,
 * and narrow enough to leave the panes their narrowest width; dragged
 * narrower than half its narrowest width, it hides the panel.
 */
export function draggedPanelEdge(
  start: number,
  startX: number,
  x: number,
  pageWidth: number,
): number | null {
  // A tree shown narrower than its narrowest width, as in a page too narrow
  // for it, hides the panel only once dragged as far as from that width.
  if (Math.max(start, FILE_TREE_WIDTH.min) + startX - x < FILE_TREE_WIDTH.min / 2) return null
  // The room the panel has, its line at the left edge included.
  const room = pageWidth - Math.min(TERMINAL_MIN_WIDTH, pageWidth / 2) - 1
  return clamp(start + startX - x, FILE_TREE_WIDTH.min, Math.min(FILE_TREE_WIDTH.max, room))
}
