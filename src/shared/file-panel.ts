/**
 * The width of the file tree in CSS pixels: what it has until it is resized,
 * and how narrow and how wide dragging its edge makes it.
 */
export const FILE_TREE_WIDTH = { default: 250, min: 200, max: 480 } as const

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
 * The width the tree takes when its edge is dragged to where it would be
 * `width` wide, with room for a tree `most` wide; `null` where it hides,
 * dragged narrower than half its narrowest width.
 */
export function draggedTreeWidth(width: number, most: number): number | null {
  if (width < FILE_TREE_WIDTH.min / 2) return null
  return clamp(width, FILE_TREE_WIDTH.min, Math.min(FILE_TREE_WIDTH.max, most))
}
