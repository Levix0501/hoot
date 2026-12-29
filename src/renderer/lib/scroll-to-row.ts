/**
 * Scrolls `list`, and nothing around it, as little as shows `row`, one of its
 * rows, whole, clear of what stays at the list's ends, for which its scroll
 * padding leaves room.
 */
export function scrollToRow(list: Element, row: Element): void {
  const room = list.getBoundingClientRect()
  const at = row.getBoundingClientRect()
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(list)
  const top = room.top + (Number.parseFloat(scrollPaddingTop) || 0)
  const bottom = room.bottom - (Number.parseFloat(scrollPaddingBottom) || 0)
  if (at.top < top) list.scrollTop -= top - at.top
  else if (at.bottom > bottom) list.scrollTop += at.bottom - bottom
}
