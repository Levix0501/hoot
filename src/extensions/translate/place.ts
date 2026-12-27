/** Where what is shown beside a selection goes in the view of its page, in CSS pixels. */

export interface Box {
  left: number
  top: number
  bottom: number
}

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

/** How far it stays from the selection, and from the edges of the view, where there may be a scroll bar. */
const GAP = 8
const MARGIN = 16

/** With this much room below a selection its translation goes there, whatever there is above. */
const ENOUGH_ROOM = 240

/** With less room than this at either side it goes over the selection. */
const LEAST_ROOM = 120

/** Where a translation is: at a side of what was selected, or over it at the end of the view, which that fills. */
export type Side = 'below' | 'above' | 'over'

/** How high a translation can be at a side of a selection. */
export function roomAt(side: Side, { top, bottom }: Box, view: Size): number {
  if (side === 'below') return view.height - bottom - GAP - MARGIN
  if (side === 'above') return top - GAP - MARGIN
  return view.height - 2 * MARGIN
}

export function sideOf(selection: Box, view: Size): Side {
  const below = roomAt('below', selection, view)
  const above = roomAt('above', selection, view)
  if (below >= ENOUGH_ROOM) return 'below'
  if (Math.max(below, above) < LEAST_ROOM) return 'over'
  return above > below ? 'above' : 'below'
}

/** What starts at `at` and is `size` long, moved to stay in a view `length` long. */
const within = (at: number, size: number, length: number): number =>
  Math.max(MARGIN, Math.min(at, length - size - MARGIN))

/** The place of the top left corner of a translation. */
export function cardPlace(side: Side, selection: Box, card: Size, view: Size): Point {
  const y = {
    below: selection.bottom + GAP,
    above: selection.top - GAP - card.height,
    over: view.height - MARGIN - card.height,
  }[side]
  return { x: within(selection.left, card.width, view.width), y }
}

/** The place of the top left corner of a button beside `end`, where the pointer left the selection, maybe out of view. */
export function buttonPlace(end: Point, button: Size, view: Size): Point {
  const below = end.y + GAP
  const isRoomBelow = below + button.height + MARGIN <= view.height
  const y = isRoomBelow ? below : end.y - GAP - button.height
  return {
    x: within(end.x + GAP, button.width, view.width),
    y: within(y, button.height, view.height),
  }
}
