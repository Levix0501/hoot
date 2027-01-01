/**
 * Whether a point of the window is on a scrollbar of `element`: between what
 * shows of its content and its edge, at a side it scrolls along. What happens
 * on a scrollbar happens on the element that scrolls.
 */
export function isOnScrollbar(
  element: Pick<
    Element,
    | 'getBoundingClientRect'
    | 'clientLeft'
    | 'clientTop'
    | 'clientWidth'
    | 'clientHeight'
    | 'scrollWidth'
    | 'scrollHeight'
  >,
  x: number,
  y: number,
): boolean {
  const { left, top } = element.getBoundingClientRect()
  return (
    (element.scrollHeight > element.clientHeight &&
      x >= left + element.clientLeft + element.clientWidth) ||
    (element.scrollWidth > element.clientWidth &&
      y >= top + element.clientTop + element.clientHeight)
  )
}
