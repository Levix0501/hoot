/** How a picture shown large lies in the room there is for it, as it is zoomed and moved. */

export interface Size {
  width: number
  height: number
}

/** A point in the room, in CSS pixels from its middle. */
export interface Point {
  x: number
  y: number
}

/** Where the middle of a picture is in the room, and how many CSS pixels each of its own takes. */
export interface PictureView extends Point {
  scale: number
}

/** The scales the buttons go through, between the one a picture fits at and the last of these. */
const SCALES = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8]

export const LARGEST_SCALE = SCALES.at(-1)!

/** The largest scale a picture shows whole at: no larger than it is. */
export function fittingScale(picture: Size, room: Size): number {
  return Math.min(1, room.width / picture.width, room.height / picture.height)
}

/**
 * `view` as near to what it is as leaves none of the room empty that the
 * picture could fill: it stays in the middle of a side it does not.
 */
export function inRoom({ x, y, scale }: PictureView, picture: Size, room: Size): PictureView {
  const held = Math.min(LARGEST_SCALE, Math.max(fittingScale(picture, room), scale))
  const along = (at: number, length: number, space: number) => {
    const most = (length * held - space) / 2
    return most <= 0 ? 0 : Math.min(most, Math.max(-most, at))
  }
  return {
    x: along(x, picture.width, room.width),
    y: along(y, picture.height, room.height),
    scale: held,
  }
}

/** `view` at another scale, with what is at `point` still there. */
export function scaledAt(
  view: PictureView,
  scale: number,
  point: Point,
  picture: Size,
  room: Size,
): PictureView {
  const { scale: held } = inRoom({ ...view, scale }, picture, room)
  const times = held / view.scale
  return inRoom(
    {
      x: point.x + (view.x - point.x) * times,
      y: point.y + (view.y - point.y) * times,
      scale: held,
    },
    picture,
    room,
  )
}

/** The scale a button goes to from `scale`: the next larger one, or the next smaller one, down to where the picture fits. */
export function nextScale(scale: number, larger: boolean, fitting: number): number {
  if (larger) return SCALES.find((step) => step > scale * 1.01) ?? LARGEST_SCALE
  return Math.max(fitting, SCALES.findLast((step) => step < scale * 0.99) ?? fitting)
}
