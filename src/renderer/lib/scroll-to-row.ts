/** Scrolls `list`, and nothing around it, as little as shows `row`, one of its rows, whole. */
export function scrollToRow(list: Element, row: Element): void {
  const room = list.getBoundingClientRect()
  const at = row.getBoundingClientRect()
  if (at.top < room.top) list.scrollTop -= room.top - at.top
  else if (at.bottom > room.bottom) list.scrollTop += at.bottom - room.bottom
}
