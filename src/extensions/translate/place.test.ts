import { describe, expect, it } from 'vitest'
import { buttonPlace, cardPlace, roomAt, sideOf } from './place'

const VIEW = { width: 900, height: 600 }
const CARD = { width: 400, height: 100 }
const BUTTON = { width: 28, height: 28 }

const selected = (top: number, bottom: number, left = 100) => ({ top, bottom, left })

/** Where the card is for a selection, with the side it is at. */
function cardFor(selection: ReturnType<typeof selected>) {
  const side = sideOf(selection, VIEW)
  return { side, ...cardPlace(side, selection, CARD, VIEW) }
}

describe('the place of a translation', () => {
  it('is below what is selected, where it starts', () => {
    expect(cardFor(selected(100, 120))).toEqual({ side: 'below', x: 100, y: 128 })
  })

  it('is above it where there is more room, once there is little below', () => {
    expect(cardFor(selected(300, 330))).toMatchObject({ side: 'below' })
    expect(cardFor(selected(480, 500))).toEqual({ side: 'above', x: 100, y: 372 })
    // As little above.
    expect(cardFor(selected(150, 400))).toMatchObject({ side: 'below' })
  })

  it('is over what fills the view, at its end', () => {
    expect(cardFor(selected(-200, 900))).toEqual({ side: 'over', x: 100, y: 484 })
  })

  it('stays in the view at either side', () => {
    expect(cardFor(selected(100, 120, 800)).x).toBe(484)
    expect(cardFor(selected(100, 120, 2)).x).toBe(16)
    // In one that is narrower than it, it starts there.
    expect(cardPlace('below', selected(100, 120), CARD, { width: 300, height: 600 }).x).toBe(16)
  })

  it('has as much room as there is up to the edge of the view', () => {
    expect(roomAt('below', selected(100, 120), VIEW)).toBe(456)
    expect(roomAt('above', selected(480, 500), VIEW)).toBe(456)
    expect(roomAt('over', selected(-200, 900), VIEW)).toBe(568)
  })
})

describe('the place of the button', () => {
  it('is beside where the pointer left the selection, clear of it', () => {
    expect(buttonPlace({ x: 200, y: 100 }, BUTTON, VIEW)).toEqual({ x: 208, y: 108 })
  })

  it('is above it at the end of the view', () => {
    expect(buttonPlace({ x: 200, y: 580 }, BUTTON, VIEW)).toEqual({ x: 208, y: 544 })
  })

  it('stays in the view when the pointer did not', () => {
    expect(buttonPlace({ x: 950, y: 900 }, BUTTON, VIEW)).toEqual({ x: 856, y: 556 })
    expect(buttonPlace({ x: -80, y: -60 }, BUTTON, VIEW)).toEqual({ x: 16, y: 16 })
  })
})
