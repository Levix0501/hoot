import { describe, expect, it } from 'vitest'
import { fittingScale, inRoom, LARGEST_SCALE, nextScale, scaledAt } from './picture-view'

const ROOM = { width: 1_000, height: 600 }
const MIDDLE = { x: 0, y: 0 }

describe('a picture shown large', () => {
  it('fits the room, but is never shown larger than it is', () => {
    expect(fittingScale({ width: 2_000, height: 600 }, ROOM)).toBe(0.5)
    expect(fittingScale({ width: 500, height: 2_400 }, ROOM)).toBe(0.25)
    expect(fittingScale({ width: 64, height: 64 }, ROOM)).toBe(1)
  })

  it('stays in the middle of a side it does not fill, and covers one it does', () => {
    const wide = { width: 2_000, height: 300 }
    expect(inRoom({ x: 5_000, y: 80, scale: 1 }, wide, ROOM)).toEqual({ x: 500, y: 0, scale: 1 })
    expect(inRoom({ x: -5_000, y: -80, scale: 1 }, wide, ROOM)).toEqual({
      x: -500,
      y: 0,
      scale: 1,
    })
  })

  it('is never smaller than it fits, nor larger than the last step', () => {
    const picture = { width: 2_000, height: 600 }
    expect(inRoom({ ...MIDDLE, scale: 0.1 }, picture, ROOM).scale).toBe(0.5)
    expect(inRoom({ ...MIDDLE, scale: 100 }, picture, ROOM).scale).toBe(LARGEST_SCALE)
  })

  it('keeps what is under the pointer there as it is zoomed', () => {
    const picture = { width: 4_000, height: 4_000 }
    const point = { x: 120, y: -90 }
    const before = { x: 40, y: 25, scale: 1 }
    const after = scaledAt(before, 2, point, picture, ROOM)
    /** What of the picture is at a point, in its own pixels from its middle. */
    const at = ({ x, y, scale }: typeof before) => [(point.x - x) / scale, (point.y - y) / scale]
    expect(after.scale).toBe(2)
    expect(at(after)).toEqual(at(before))
  })

  it('comes back to the middle once it is zoomed out until it fits', () => {
    const picture = { width: 2_000, height: 1_200 }
    const off = { x: 400, y: 250, scale: 1 }
    expect(scaledAt(off, 0.1, { x: 300, y: 10 }, picture, ROOM)).toEqual({ x: 0, y: 0, scale: 0.5 })
  })

  it('goes through round scales with the buttons, down to where it fits', () => {
    expect(nextScale(0.37, true, 0.37)).toBe(0.5)
    expect(nextScale(1, true, 0.37)).toBe(1.5)
    expect(nextScale(LARGEST_SCALE, true, 0.37)).toBe(LARGEST_SCALE)
    expect(nextScale(1.5, false, 0.37)).toBe(1)
    expect(nextScale(0.5, false, 0.37)).toBe(0.37)
    expect(nextScale(0.37, false, 0.37)).toBe(0.37)
    // A scale a pinch left next to a step does not stay there.
    expect(nextScale(0.999, true, 0.37)).toBe(1.5)
  })
})
