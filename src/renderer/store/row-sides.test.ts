import { describe, expect, it } from 'vitest'
import {
  LEFT_MIN_WIDTH,
  panesWidths,
  rightFits,
  shownSides,
  widthWithin,
  withSides,
  type RowSides,
} from './row-sides'

/** What fits in a wide main area, in one with room for panes but not the tree as well, and in a narrow one. */
const wide = { tree: true, panes: true, both: true }
const middle = { tree: true, panes: true, both: false }
const narrow = { tree: false, panes: false, both: false }

/** A folder's row with panes on the right, and what `changes` says of it. */
const row = (changes: Partial<Parameters<typeof shownSides>[1]> = {}) => ({
  folder: true,
  panes: true,
  tree: false,
  zoomed: false,
  ...changes,
})

describe('shownSides', () => {
  it('shows both sides once there is something on the right', () => {
    expect(shownSides(undefined, row(), wide)).toEqual({ left: true, right: true })
    expect(shownSides({}, row({ panes: false, tree: true }), wide)).toEqual({
      left: true,
      right: true,
    })
    expect(shownSides(undefined, row({ panes: false }), wide)).toEqual({ left: true, right: false })
  })

  it('leaves out the right side while the user has closed it', () => {
    const sides: RowSides = { closed: true }
    expect(shownSides(sides, row({ tree: true }), wide)).toEqual({ left: true, right: false })
    expect(shownSides(sides, row({ zoomed: true }), narrow)).toEqual({ left: true, right: false })
  })

  it('gives a zoomed pane all the room', () => {
    expect(shownSides(undefined, row({ zoomed: true }), wide)).toEqual({ left: false, right: true })
  })

  it('shows the side the user is on where both do not fit', () => {
    const onRight: RowSides = { onRight: true }
    expect(shownSides(undefined, row(), narrow)).toEqual({ left: true, right: false })
    expect(shownSides(onRight, row(), narrow)).toEqual({ left: false, right: true })
    // The panes fit beside the left side, but not with the tree.
    expect(shownSides(onRight, row(), middle)).toEqual({ left: true, right: true })
    expect(shownSides(onRight, row({ tree: true }), middle)).toEqual({ left: false, right: true })
    expect(shownSides(onRight, row({ panes: false, tree: true }), middle)).toEqual({
      left: true,
      right: true,
    })
  })

  it('shows the right side alone in the row of no folder', () => {
    expect(shownSides({ closed: true }, row({ folder: false }), narrow)).toEqual({
      left: false,
      right: true,
    })
  })
})

describe('withSides', () => {
  const rows = { '/G': { left: 'a', closed: true } }

  it('keeps what it does not change, and the rows as they are when it changes nothing', () => {
    expect(withSides(rows, '/G', { closed: false })).toEqual({ '/G': { left: 'a', closed: false } })
    expect(withSides(rows, '/H', { left: null })).toEqual({ ...rows, '/H': { left: null } })
    expect(withSides(rows, '/G', { left: 'a' })).toBe(rows)
  })

  it('takes a row out', () => {
    expect(withSides(rows, '/G', null)).toEqual({})
    expect(withSides(rows, '/H', null)).toBe(rows)
  })
})

describe('rightFits', () => {
  it('asks for each part at its narrowest, with a gap before it, beside the left side', () => {
    expect(rightFits(559, 200)).toEqual({ tree: false, panes: false, both: false })
    expect(rightFits(560, 200)).toEqual({ tree: true, panes: false, both: false })
    expect(rightFits(680, 200)).toEqual({ tree: true, panes: true, both: false })
    expect(rightFits(888, 200)).toEqual({ tree: true, panes: true, both: true })
  })
})

describe('panesWidths', () => {
  it('leaves the left side its narrowest width, and the tree its own', () => {
    expect(panesWidths(1000, 0)).toEqual({ min: 320, max: 1000 - LEFT_MIN_WIDTH - 8 })
    expect(panesWidths(1000, 250)).toEqual({ min: 320, max: 1000 - LEFT_MIN_WIDTH - 8 - 258 })
  })

  it('asks for more where the panes need it, but for no more than there is', () => {
    expect(panesWidths(1000, 0, 480).min).toBe(480)
    expect(panesWidths(700, 0, 480)).toEqual({ min: 340, max: 340 })
    expect(panesWidths(300, 0)).toEqual({ min: 0, max: 0 })
  })

  it('brings a width within them', () => {
    const range = panesWidths(1000, 0)
    expect([10, 400, 5000].map((width) => widthWithin(width, range))).toEqual([320, 400, 640])
  })
})
