/**
 * Scrolls `list`, and nothing around it, as little as shows `row`, one of its
 * rows, whole, clear of what stays at the list's top, for which its scroll
 * padding leaves room.
 */
export function scrollToRow(list: Element, row: Element): void {
  const room = list.getBoundingClientRect()
  const at = row.getBoundingClientRect()
  const top = room.top + (Number.parseFloat(getComputedStyle(list).scrollPaddingTop) || 0)
  if (at.top < top) list.scrollTop -= top - at.top
  else if (at.bottom > room.bottom) list.scrollTop += at.bottom - room.bottom
}
