/** Whether an icon is all of one shade that is lost on a background like it, with nothing behind it. */
export type IconTone = 'dark' | 'light' | null

/** How much of what is there may be otherwise, as what an edge blurs into. */
const REST = 0.05

/** The tone of an icon, by its pixels: four numbers of up to 255 each, for red, green, blue and how solid it is. */
export function iconTone(pixels: ArrayLike<number>): IconTone {
  let empty = 0
  let solid = 0
  let dark = 0
  let light = 0
  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3]!
    if (alpha < 32) empty += 1
    // The edges are as dark as what they are between.
    if (alpha < 160) continue
    solid += 1
    const color = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!]
    const most = Math.max(...color)
    const least = Math.min(...color)
    if (most - least > 24) continue
    if (most < 80) dark += 1
    if (least > 205) light += 1
  }
  // One that is a shape in a box of its own has its own background.
  if (solid === 0 || empty < pixels.length / 4 / 10) return null
  if (dark >= solid * (1 - REST)) return 'dark'
  return light >= solid * (1 - REST) ? 'light' : null
}
