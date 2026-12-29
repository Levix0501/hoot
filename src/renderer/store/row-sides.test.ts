import { describe, expect, it } from 'vitest'
import {
  LEFT_MIN_WIDTH,
  dragsToFullView,
  panesWidths,
  shownSides,
  widthWithin,
  withSides,
  type RowSides,
} from './row-sides'

/** A folder's row with panes on the right, and what `changes` says of it. */
const row = (changes: Partial<Parameters<typeof shownSides>[1]> = {}) => ({
  folder: true,
  panes: 1,
  tree: false,
  zoomed: false,
  ...changes,
})

/** What `shownSides` says, by the names of what is on screen. */
const shown = (sides: RowSides | undefined, of: ReturnType<typeof row>, columns: number) => {
  const { left, right, tree, full } = shownSides(sides, of, columns)
  return [left && 'left', full && 'full', right && 'right', tree && 'tree']
    .filter(Boolean)
    .join(' ')
}

describe('shownSides', () => {
  it('shows both sides once there are panes on the right, and never the tree alone', () => {
    expect(shown(undefined, row(), 3)).toBe('left right')
    expect(shown({}, row({ panes: 0, tree: true }), 3)).toBe('left')
    expect(shown(undefined, row({ panes: 0 }), 3)).toBe('left')
  })

  it('leaves out the right side while the user has closed it', () => {
    const sides: RowSides = { closed: true }
    expect(shown(sides, row({ tree: true }), 3)).toBe('left')
    expect(shown(sides, row({ zoomed: true }), 1)).toBe('left')
  })

  it('gives the right side all the room in full view, but for the tree', () => {
    const sides: RowSides = { onRight: true, full: true }
    expect(shown(sides, row(), 3)).toBe('full right')
    expect(shown(sides, row({ tree: true }), 2)).toBe('full right tree')
    expect(shown(sides, row({ panes: 2, tree: true }), 3)).toBe('full right tree')
    expect(shown(sides, row({ panes: 0 }), 3)).toBe('left')
    expect(shown({ ...sides, closed: true }, row(), 3)).toBe('left')
  })

  it('gives a zoomed pane all the room, but for the tree', () => {
    expect(shown(undefined, row({ zoomed: true }), 3)).toBe('full right')
    expect(shown(undefined, row({ zoomed: true, tree: true }), 2)).toBe('full right tree')
    expect(shown(undefined, row({ zoomed: true, tree: true }), 1)).toBe('right')
    expect(shown(undefined, row({ zoomed: true, panes: 2, tree: true }), 2)).toBe('right tree')
  })

  it('has no full view where there is one column for the two sides', () => {
    const sides: RowSides = { onRight: true, full: true }
    expect(shown(sides, row({ tree: true }), 1)).toBe('right')
    expect(shown(sides, row({ panes: 2 }), 2)).toBe('right')
  })

  it('shows the side the user is on where there is one column for the two', () => {
    const onRight: RowSides = { onRight: true }
    expect(shown(undefined, row(), 1)).toBe('left')
    expect(shown(onRight, row(), 1)).toBe('right')
    expect(shown(onRight, row(), 2)).toBe('left right')
  })

  it('has the tree in the last column, and nowhere without one', () => {
    const onRight: RowSides = { onRight: true }
    expect(shown(onRight, row({ tree: true }), 3)).toBe('left right tree')
    expect(shown(onRight, row({ tree: true }), 2)).toBe('left right')
    expect(shown(onRight, row({ tree: true }), 1)).toBe('right')
    expect(shown(onRight, row({ panes: 0, tree: true }), 2)).toBe('left')
    expect(shown(onRight, row({ panes: 0, tree: true }), 1)).toBe('left')
  })

  it('counts a column for each pane beside another', () => {
    const onRight: RowSides = { onRight: true }
    expect(shown(onRight, row({ panes: 2 }), 3)).toBe('left right')
    expect(shown(onRight, row({ panes: 2 }), 2)).toBe('right')
    expect(shown(undefined, row({ panes: 2 }), 2)).toBe('left')
    expect(shown(onRight, row({ panes: 2, tree: true }), 3)).toBe('left right')
    expect(shown(onRight, row({ panes: 2, tree: true }), 4)).toBe('left right tree')
  })

  it('shows the right side alone in the row of no folder', () => {
    expect(shown({ closed: true }, row({ folder: false }), 1)).toBe('right')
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

describe('panesWidths', () => {
  it('leaves the left side its narrowest width, and the tree its own', () => {
    expect(panesWidths(1000, 0)).toEqual({ min: 320, max: 1000 - LEFT_MIN_WIDTH - 8 })
    expect(panesWidths(1100, 250)).toEqual({ min: 320, max: 1100 - LEFT_MIN_WIDTH - 8 - 258 })
  })

  it('asks for more where the panes need it, but for no more than there is', () => {
    expect(panesWidths(1000, 0, 480).min).toBe(480)
    expect(panesWidths(772, 0, 480)).toEqual({ min: 340, max: 340 })
    expect(panesWidths(300, 0)).toEqual({ min: 0, max: 0 })
  })

  it('brings a width within them', () => {
    const range = panesWidths(1000, 0)
    expect([10, 400, 5000].map((width) => widthWithin(width, range))).toEqual([320, 400, 568])
  })

  it('goes on to full view past half the narrowest width of the left side', () => {
    const range = panesWidths(1000, 0)
    const past = [0, LEFT_MIN_WIDTH / 2, LEFT_MIN_WIDTH / 2 + 1, LEFT_MIN_WIDTH]
    expect(past.map((more) => dragsToFullView(range.max + more, range))).toEqual([
      false,
      false,
      true,
      true,
    ])
  })
})
