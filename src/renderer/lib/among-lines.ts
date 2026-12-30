import type { Modifier } from '@dnd-kit/core'

/** Moves a dragged line up and down only, among the lines it is one of and in sight. */
export const amongLines: Modifier = ({
  transform,
  draggingNodeRect: line,
  containerNodeRect: lines,
  scrollableAncestorRects: [list],
}) => {
  if (line === null || lines === null || list === undefined) return { ...transform, x: 0 }
  const top = Math.max(lines.top, list.top)
  const bottom = Math.min(lines.bottom, list.bottom)
  const y = Math.max(top - line.top, Math.min(bottom - line.bottom, transform.y))
  return { ...transform, x: 0, y }
}
