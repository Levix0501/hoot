import { describe, expect, it } from 'vitest'
import { FILE_TREE_WIDTH } from '../../shared/file-panel'
import {
  activateTab,
  fileTab,
  newLayout,
  placeTab,
  sessionTab,
  splitPane,
  toggleZoom,
  withTreePane,
  type PaneLayout,
  type PaneTab,
  type Side,
} from './pane-layout'
import {
  FILE_MIN_WIDTH,
  LEFT_MIN_WIDTH,
  dragsToFullView,
  leastWithTree,
  panesWidths,
  shownSides,
  treePlace,
  widthWithin,
  withSides,
  type RowSides,
  type SideWidths,
} from './row-sides'

/** A folder's row with panes on the right, and what `changes` says of it. */
const row = (changes: Partial<Parameters<typeof shownSides>[1]> = {}) => ({
  folder: true,
  panes: 1,
  zoomed: false,
  ...changes,
})

/** What `shownSides` says, by the names of what is on screen. */
const shown = (sides: RowSides | undefined, of: ReturnType<typeof row>, columns: number) => {
  const { left, right, full } = shownSides(sides, of, columns)
  return [left && 'left', full && 'full', right && 'right'].filter(Boolean).join(' ')
}

describe('shownSides', () => {
  it('shows both sides once there are panes on the right', () => {
    expect(shown(undefined, row(), 3)).toBe('left right')
    expect(shown(undefined, row({ panes: 0 }), 3)).toBe('left')
  })

  it('leaves out the right side while the user has closed it', () => {
    const sides: RowSides = { closed: true }
    expect(shown(sides, row(), 3)).toBe('left')
    expect(shown(sides, row({ zoomed: true }), 1)).toBe('left')
  })

  it('gives the side the user is on all the room in full view', () => {
    const sides: RowSides = { onRight: true, full: true }
    expect(shown(sides, row(), 2)).toBe('full right')
    expect(shown(sides, row({ panes: 2 }), 3)).toBe('full right')
    expect(shown({ ...sides, onRight: false }, row(), 2)).toBe('left full')
  })

  it('has no full view without tabs, or while the user has closed the right side', () => {
    const sides: RowSides = { onRight: true, full: true }
    expect(shown(sides, row({ panes: 0 }), 3)).toBe('left')
    expect(shown({ ...sides, closed: true }, row(), 3)).toBe('left')
  })

  it('has a zoomed pane in full view', () => {
    const onRight: RowSides = { onRight: true }
    expect(shown(onRight, row({ zoomed: true }), 2)).toBe('full right')
    expect(shown(undefined, row({ zoomed: true }), 2)).toBe('left full')
    expect(shown(onRight, row({ zoomed: true }), 1)).toBe('right')
    expect(shown(onRight, row({ zoomed: true, panes: 2 }), 2)).toBe('right')
  })

  it('has no full view where there is one column for the two sides', () => {
    const sides: RowSides = { onRight: true, full: true }
    expect(shown(sides, row(), 1)).toBe('right')
    expect(shown({ ...sides, onRight: false }, row(), 1)).toBe('left')
    expect(shown(sides, row({ panes: 2 }), 2)).toBe('right')
  })

  it('shows the side the user is on where there is one column for the two', () => {
    const onRight: RowSides = { onRight: true }
    expect(shown(undefined, row(), 1)).toBe('left')
    expect(shown(onRight, row(), 1)).toBe('right')
    expect(shown(onRight, row(), 2)).toBe('left right')
  })

  it('counts a column for each pane beside another', () => {
    const onRight: RowSides = { onRight: true }
    expect(shown(onRight, row({ panes: 2 }), 3)).toBe('left right')
    expect(shown(onRight, row({ panes: 2 }), 2)).toBe('right')
    expect(shown(undefined, row({ panes: 2 }), 2)).toBe('left')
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
  it('leaves the left side its narrowest width', () => {
    expect(panesWidths(1000)).toEqual({ min: 320, max: 1000 - LEFT_MIN_WIDTH - 8 })
  })

  it('asks for more where the panes need it, but for no more than there is', () => {
    expect(panesWidths(1000, 480).min).toBe(480)
    expect(panesWidths(772, 480)).toEqual({ min: 340, max: 340 })
    expect(panesWidths(300)).toEqual({ min: 0, max: 0 })
  })

  it('brings a width within them', () => {
    const range = panesWidths(1000)
    expect([10, 400, 5000].map((width) => widthWithin(width, range))).toEqual([320, 400, 568])
  })

  it('goes on to full view past half the narrowest width of the left side', () => {
    const range = panesWidths(1000)
    const past = [0, LEFT_MIN_WIDTH / 2, LEFT_MIN_WIDTH / 2 + 1, LEFT_MIN_WIDTH]
    expect(past.map((more) => dragsToFullView(range.max + more, range))).toEqual([
      false,
      false,
      true,
      true,
    ])
  })
})

const terminal = sessionTab('a')
const file = fileTab('/G', 'src/f.ts')
const readme = fileTab('/G', 'README.md')

/** A layout of one pane `p1` holding `tabs`, the last shown. */
const onePane = (...tabs: PaneTab[]): PaneLayout =>
  tabs.reduce((layout, tab) => placeTab(layout, tab, 'p1'), newLayout('p1'))

/** `layout` with a pane `id` split off a side of the pane `from`, which shows `tab` and is focused. */
const split = (layout: PaneLayout, from: string, side: Side, id: string, tab: PaneTab) =>
  placeTab(splitPane(layout, from, side, id), tab, id)

/** The main area at which panes across it just have room for a file and the tree beside the left side. */
const ENOUGH = LEFT_MIN_WIDTH + 8 + FILE_MIN_WIDTH + FILE_TREE_WIDTH.min

describe('leastWithTree', () => {
  it('has the panes make room for the tree where one across them holds a file, whatever it shows', () => {
    const least = FILE_MIN_WIDTH + 250
    expect(leastWithTree(onePane(terminal, file), 250, 1200)).toBe(least)
    expect(leastWithTree(onePane(file, terminal), 250, 1200)).toBe(least)
    expect(leastWithTree(split(onePane(file), 'p1', 'bottom', 'p2', terminal), 250, 1200)).toBe(
      least,
    )
  })

  it('leaves them as they are without a file, and with one in a pane beside another', () => {
    expect(leastWithTree(onePane(terminal), 250, 1200)).toBe(0)
    expect(leastWithTree(split(onePane(file), 'p1', 'right', 'p2', terminal), 250, 1200)).toBe(0)
  })

  it('leaves them as they are in a main area too narrow for the tree', () => {
    expect(leastWithTree(onePane(file), 250, ENOUGH - 1)).toBe(0)
    expect(leastWithTree(onePane(file), 250, ENOUGH)).toBe(FILE_MIN_WIDTH + 250)
  })
})

describe('treePlace', () => {
  const both = { left: true, right: true, full: false }
  const alone = { left: false, right: true, full: true }
  const wide: SideWidths = { main: 1200, panes: 610 }
  const narrow: SideWidths = { main: 900, panes: 360 }
  const open = { open: true, floating: false }

  /** The pane the tree is in, with a `~` while it is out over the file. */
  const place = (layout: PaneLayout | null, sides = both, tree = open, widths = wide) => {
    const at = treePlace(layout, sides, tree, widths)
    return at === null ? null : `${at.paneId}${at.docked ? '' : '~'}`
  }

  it('has the tree next to a file shown, and nowhere without one', () => {
    expect(place(onePane(terminal, file))).toBe('p1')
    expect(place(activateTab(onePane(terminal, file), terminal))).toBeNull()
    expect(place(onePane(terminal))).toBeNull()
    expect(place(null)).toBeNull()
  })

  it('has it nowhere while it is closed, or the right side is', () => {
    expect(place(onePane(file), both, { open: false, floating: false })).toBeNull()
    expect(place(onePane(file), { left: true, right: false, full: false })).toBeNull()
  })

  it('follows the file from the pane at the top to the one at the bottom', () => {
    expect(place(split(onePane(file), 'p1', 'bottom', 'p2', terminal))).toBe('p1')
    expect(place(split(onePane(terminal), 'p1', 'bottom', 'p2', file))).toBe('p2')
  })

  it('stays in its pane as another shows a file, and goes there once its own does not', () => {
    const first = withTreePane(onePane(terminal, file))
    const two = split(first, 'p1', 'bottom', 'p2', readme)
    expect(place(two)).toBe('p1')
    expect(place(activateTab(two, terminal))).toBe('p2')
  })

  it('is next to the file of a zoomed pane, and gone while a terminal is zoomed', () => {
    const two = split(onePane(file), 'p1', 'bottom', 'p2', terminal)
    expect(place(toggleZoom(two), alone)).toBeNull()
    expect(place(toggleZoom(activateTab(two, file)), alone)).toBe('p1')
  })

  it('needs room for both in a pane beside another, which gets no wider for it', () => {
    const two = split(onePane(terminal), 'p1', 'right', 'p2', file)
    const each = FILE_MIN_WIDTH + FILE_TREE_WIDTH.min
    expect(place(two, both, open, { main: 2000, panes: 2 * each + 8 })).toBe('p2')
    expect(place(two, both, open, { main: 2000, panes: 2 * each + 6 })).toBeNull()
    expect(place(two, alone, open, { main: 2 * each + 8, panes: 0 })).toBe('p2')
  })

  it('passes over its own pane without room for it', () => {
    const top = withTreePane(onePane(file))
    const three = split(split(top, 'p1', 'bottom', 'p2', readme), 'p1', 'right', 'p3', terminal)
    expect(three.tree).toBe('p1')
    expect(place(three)).toBe('p2')
  })

  it('is out over the file where it was asked for without room', () => {
    const asked = { open: true, floating: true }
    expect(place(onePane(file), both, open, narrow)).toBeNull()
    expect(place(onePane(file), both, asked, narrow)).toBe('p1~')
    expect(place(onePane(file), both, asked, wide)).toBe('p1')
    expect(place(onePane(terminal), both, asked, narrow)).toBeNull()
  })

  it('is next to the file while the widths are not known yet', () => {
    expect(place(onePane(file), both, open, { main: 0, panes: 0 })).toBe('p1')
  })
})
