/**
 * The height in CSS pixels of the sidebar's Issues group, which sits at the
 * sidebar's bottom: what it has until it is resized, and how low dragging its
 * top edge makes it.
 */
export const ISSUES_GROUP_HEIGHT = { default: 340, min: 120 } as const

/**
 * How low the rows above the Issues group, which scroll, get as the group is
 * made higher, or as the window is made lower, in CSS pixels.
 */
export const SIDEBAR_ROWS_MIN_HEIGHT = 120

/**
 * `height` brought within the Issues group's limits, in whole pixels: no
 * lower than its lowest, and no higher than `highest`, the room the sidebar
 * has for it; the default height for a value that is not a number.
 */
export function issuesGroupHeightWithin(height: unknown, highest = Infinity): number {
  if (typeof height !== 'number' || !Number.isFinite(height)) return ISSUES_GROUP_HEIGHT.default
  return Math.round(Math.max(ISSUES_GROUP_HEIGHT.min, Math.min(height, highest)))
}

/**
 * The height the Issues group takes when its top edge, grabbed at `startY`
 * while the group was `startHeight` high, is dragged to `y`, in a sidebar
 * with room for it to be `highest` high at most.
 */
export function draggedIssuesGroupHeight(
  startHeight: number,
  startY: number,
  y: number,
  highest: number,
): number {
  return issuesGroupHeightWithin(startHeight + startY - y, highest)
}
