import { describe, expect, it } from 'vitest'
import {
  activateTab,
  browserTab,
  changesTab,
  dividers,
  dividerToMove,
  dropSide,
  equalize,
  fileTab,
  focusedPane,
  focusPane,
  hasOpenedTabs,
  isNewTab,
  layoutTabs,
  leastWidth,
  movedDivider,
  neighborPane,
  newLayout,
  newTabTab,
  openTab,
  paneBoxes,
  paneColumns,
  paneOf,
  paneOrder,
  placeTab,
  removePane,
  removeTab,
  renameTabs,
  resizeSplit,
  sessionTab,
  shownTab,
  splitPane,
  stopZoom,
  tabProject,
  tabShownAfter,
  tabsInRange,
  tabTarget,
  toggleZoom,
  treePanes,
  withOpenTabs,
  withTreePane,
  type PaneLayout,
} from './pane-layout'

const a = sessionTab('a')
const b = sessionTab('b')
const c = sessionTab('c')
const f = fileTab('/G', 'src/f.ts')
/** New tabs in a row of the project at `/G`. */
const n = newTabTab('1', '/G')
const m = newTabTab('2', '/G')

/** A layout of one pane `p1` holding `tabs`, the first shown. */
function onePane(...tabs: ReturnType<typeof sessionTab>[]): PaneLayout {
  return tabs.reduce(
    (layout, tab) => placeTab(layout, tab, 'p1', undefined, false),
    newLayout('p1'),
  )
}

/** `[p1 | p2]`, `p1` holding a and `p2` holding b, `p2` focused. */
function twoPanes(): PaneLayout {
  return placeTab(splitPane(onePane(a), 'p1', 'right', 'p2'), b, 'p2')
}

describe('tabs', () => {
  it("names sessions, files, a worktree's changes and new tabs apart", () => {
    expect(tabTarget(sessionTab('s:1'))).toEqual({ kind: 'session', key: 's:1' })
    expect(tabTarget(fileTab('/G', 'a/session:b'))).toEqual({
      kind: 'file',
      folder: '/G',
      path: 'a/session:b',
    })
    expect(tabTarget(changesTab('C:\\G'))).toEqual({ kind: 'changes', projectRoot: 'C:\\G' })
    expect(tabTarget(newTabTab('7', 'C:\\G'))).toEqual({
      kind: 'new-tab',
      id: '7',
      projectRoot: 'C:\\G',
    })
    expect([a, f, changesTab('/G'), n].map(isNewTab)).toEqual([false, false, false, true])
  })

  it('name the project of what is open in the layout alone', () => {
    expect([changesTab('/G'), n].map(tabProject)).toEqual(['/G', '/G'])
    expect([a, f, browserTab('1')].map(tabProject)).toEqual([null, null, null])
  })
})

describe('openTab', () => {
  it('puts a tab in the place of the new tab its pane shows', () => {
    const layout = openTab(activateTab(onePane(a, n, b), n), c, 'p1')
    expect(layout.panes.p1).toEqual({ tabs: [a, c, b], active: c })
    expect(openTab(onePane(n), c, 'p1').panes.p1).toEqual({ tabs: [c], active: c })
  })

  it('puts it last where a tab that is not new shows, leaving new ones behind it', () => {
    expect(openTab(onePane(a, n), c, 'p1').panes.p1).toEqual({ tabs: [a, n, c], active: c })
    expect(openTab(newLayout('p1'), c, 'p1').panes.p1).toEqual({ tabs: [c], active: c })
  })

  it('takes the place of the new tab with a tab the row has already', () => {
    // One of the pane's own stays where it is.
    expect(openTab(activateTab(onePane(a, b, n), n), a, 'p1').panes.p1).toEqual({
      tabs: [a, b],
      active: a,
    })
    // One of another pane leaves that, which goes with its last tab.
    const layout = openTab(placeTab(twoPanes(), n, 'p2', 0), a, 'p2')
    expect(paneOrder(layout)).toEqual(['p2'])
    expect(layout.panes.p2).toEqual({ tabs: [a, b], active: a })
  })

  it('adds a new tab beside the ones there are', () => {
    expect(openTab(onePane(n), m, 'p1').panes.p1).toEqual({ tabs: [n, m], active: m })
    expect(openTab(onePane(n), n, 'p1')).toEqual(onePane(n))
  })

  it('focuses the pane, and leaves the layout without it', () => {
    const layout = openTab(twoPanes(), c, 'p1')
    expect(focusedPane(layout)).toBe('p1')
    expect(layout.panes.p1).toEqual({ tabs: [a, c], active: c })
    expect(openTab(layout, f, 'p3')).toBe(layout)
  })
})

describe('placeTab', () => {
  it('adds a tab at the end, or at an index, and shows the first one placed', () => {
    const layout = placeTab(onePane(a, b), c, 'p1', 1, false)
    expect(layout.panes.p1).toEqual({ tabs: [a, c, b], active: a })
    expect(placeTab(layout, c, 'p1').panes.p1!.active).toBe(c)
  })

  it('moves a tab within its pane as arrayMove does', () => {
    expect(placeTab(onePane(a, b, c), a, 'p1', 2).panes.p1!.tabs).toEqual([b, c, a])
    expect(placeTab(onePane(a, b, c), c, 'p1', 0).panes.p1!.tabs).toEqual([c, a, b])
  })

  it('moves a tab to another pane, which a pane left without tabs leaves', () => {
    const moved = placeTab(twoPanes(), b, 'p1', 0)
    expect(paneOrder(moved)).toEqual(['p1'])
    expect(moved.panes.p1).toEqual({ tabs: [b, a], active: b })
    expect(moved.root).toEqual({ kind: 'pane', id: 'p1' })
  })

  it('leaves the same layout when nothing changes', () => {
    const layout = onePane(a, b)
    expect(placeTab(layout, b, 'p1', 1, false)).toBe(layout)
  })
})

describe('removeTab', () => {
  it('shows the tab after the one taken out, or the one before', () => {
    const layout = activateTab(onePane(a, b, c), b)
    expect(removeTab(layout, b).panes.p1).toEqual({ tabs: [a, c], active: c })
    const last = activateTab(onePane(a, b, c), c)
    expect(removeTab(last, c).panes.p1!.active).toBe(b)
    expect(removeTab(layout, a).panes.p1!.active).toBe(b)
  })

  it('takes out a pane left without tabs, but not the only one or the one kept', () => {
    expect(paneOrder(removeTab(twoPanes(), b))).toEqual(['p1'])
    expect(paneOrder(removeTab(twoPanes(), b, 'p2'))).toEqual(['p1', 'p2'])
    expect(removeTab(onePane(a), a).panes.p1).toEqual({ tabs: [], active: null })
  })
})

describe('tabsInRange', () => {
  it('names the other tabs of the pane, those right of one, or all of them', () => {
    const layout = onePane(a, b, c, f)
    expect(tabsInRange(layout, b, 'others')).toEqual([c, f, a])
    expect(tabsInRange(layout, b, 'right')).toEqual([c, f])
    expect(tabsInRange(layout, b, 'all')).toEqual([b, c, f, a])
  })

  it('names the tab the pane shows last, wherever it is', () => {
    const layout = activateTab(onePane(a, b, c, f), c)
    expect(tabsInRange(layout, a, 'others')).toEqual([b, f, c])
    expect(tabsInRange(layout, a, 'right')).toEqual([b, f, c])
    expect(tabsInRange(layout, c, 'all')).toEqual([a, b, f, c])
  })

  it('names none beside the only tab, and none right of the last one', () => {
    expect(tabsInRange(onePane(a), a, 'others')).toEqual([])
    expect(tabsInRange(onePane(a, b), b, 'right')).toEqual([])
  })

  it("leaves other panes' tabs alone, and names none for a tab no pane holds", () => {
    const layout = placeTab(twoPanes(), c, 'p2')
    expect(tabsInRange(layout, a, 'others')).toEqual([])
    expect(tabsInRange(layout, b, 'all')).toEqual([b, c])
    expect(tabsInRange(layout, f, 'all')).toEqual([])
  })
})

describe('renameTabs', () => {
  const g = fileTab('/G', 'lib/f.ts')
  const toLib = (tab: ReturnType<typeof fileTab>) => (tab === f ? g : tab)

  it('gives tabs their new names where they are, shown or not', () => {
    const split = placeTab(splitPane(placeTab(onePane(a), f, 'p1'), 'p1', 'right', 'p2'), b, 'p2')
    const renamed = renameTabs(split, toLib)
    expect(renamed.panes.p1).toEqual({ tabs: [a, g], active: g })
    expect(renamed.panes.p2).toBe(split.panes.p2)
    expect(renamed.recent).toBe(split.recent)
    const hidden = renameTabs(activateTab(placeTab(onePane(a), f, 'p1'), a), toLib)
    expect(hidden.panes.p1).toEqual({ tabs: [a, g], active: a })
  })

  it('leaves the same layout when no tab changes', () => {
    const layout = onePane(a, b)
    expect(renameTabs(layout, toLib)).toBe(layout)
  })
})

describe('splitPane', () => {
  it('splits a pane in two halves, focusing the new one', () => {
    const layout = splitPane(onePane(a), 'p1', 'bottom', 'p2')
    expect(layout.root).toEqual({
      kind: 'split',
      axis: 'column',
      children: [
        { kind: 'pane', id: 'p1' },
        { kind: 'pane', id: 'p2' },
      ],
      sizes: [0.5, 0.5],
    })
    expect(focusedPane(layout)).toBe('p2')
    expect(paneOrder(splitPane(onePane(a), 'p1', 'left', 'p2'))).toEqual(['p2', 'p1'])
  })

  it('adds to a split laid out the same way, halving the pane split', () => {
    const layout = splitPane(twoPanes(), 'p2', 'right', 'p3')
    expect(layout.root).toMatchObject({ axis: 'row', sizes: [0.5, 0.25, 0.25] })
    expect(paneOrder(layout)).toEqual(['p1', 'p2', 'p3'])
  })

  it('nests a split laid out the other way', () => {
    const layout = splitPane(twoPanes(), 'p1', 'top', 'p3')
    expect(layout.root).toMatchObject({
      axis: 'row',
      children: [
        { kind: 'split', axis: 'column' },
        { kind: 'pane', id: 'p2' },
      ],
    })
    expect(paneOrder(layout)).toEqual(['p3', 'p1', 'p2'])
  })

  it('stops a zoom', () => {
    const zoomed = toggleZoom(twoPanes())
    expect(zoomed.zoomed).toBe('p2')
    expect(splitPane(zoomed, 'p2', 'right', 'p3').zoomed).toBeNull()
  })
})

describe('removePane', () => {
  it('gives its room to the pane before it, or after it when it was first', () => {
    const three = resizeSplit(splitPane(twoPanes(), 'p2', 'right', 'p3'), [], [0.2, 0.3, 0.5])
    expect(removePane(three, 'p2').root).toMatchObject({ sizes: [0.5, 0.5] })
    expect(removePane(three, 'p1').root).toMatchObject({ sizes: [0.5, 0.5] })
    expect(removePane(three, 'p3').root).toMatchObject({ sizes: [0.2, 0.8] })
  })

  it('gives a split of one pane way to the pane, joining splits laid out alike', () => {
    // [p1 | [p3 / p2]] without p3 is [p1 | p2]; [p1 | [p3 / [p2 | p4]]] without p3 is [p1 | p2 | p4].
    const nested = splitPane(twoPanes(), 'p2', 'top', 'p3')
    expect(removePane(nested, 'p3').root).toEqual(twoPanes().root)
    const deeper = splitPane(nested, 'p2', 'right', 'p4')
    expect(paneOrder(removePane(deeper, 'p3'))).toEqual(['p1', 'p2', 'p4'])
    expect(removePane(deeper, 'p3').root).toMatchObject({ axis: 'row', sizes: [0.5, 0.25, 0.25] })
  })

  it('keeps the only pane, and forgets a removed one', () => {
    expect(removePane(onePane(a), 'p1').panes.p1).toBeDefined()
    const layout = removePane(twoPanes(), 'p2')
    expect(layout.recent).toEqual(['p1'])
    expect(layout.panes.p2).toBeUndefined()
  })
})

describe('boxes and dividers', () => {
  it('lays panes out by their shares', () => {
    const layout = splitPane(twoPanes(), 'p2', 'bottom', 'p3')
    expect(Object.fromEntries(paneBoxes(layout))).toEqual({
      p1: { x: 0, y: 0, width: 0.5, height: 1 },
      p2: { x: 0.5, y: 0, width: 0.5, height: 0.5 },
      p3: { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
    })
    expect(
      dividers(layout).map(({ path, index, axis, position }) => [path, index, axis, position]),
    ).toEqual([
      [[], 0, 'row', 0.5],
      [[1], 0, 'column', 0.5],
    ])
  })

  it('shows the zoomed pane alone, without dividers', () => {
    const zoomed = toggleZoom(twoPanes())
    expect([...paneBoxes(zoomed).keys()]).toEqual(['p2'])
    expect(dividers(zoomed)).toEqual([])
    expect(toggleZoom(zoomed).zoomed).toBeNull()
  })

  it('zooms the only pane too, over what is beside the panes', () => {
    const zoomed = toggleZoom(onePane(a))
    expect(zoomed.zoomed).toBe('p1')
    expect(stopZoom(zoomed)).toEqual(onePane(a))
    const layout = twoPanes()
    expect(stopZoom(layout)).toBe(layout)
  })
})

describe('movedDivider', () => {
  const room = { width: 1000, height: 600 }
  const min = { width: 200, height: 100 }

  it('moves a divider by pixels', () => {
    expect(movedDivider(twoPanes(), [], 0, [0.5, 0.5], 100, room, min)).toEqual([0.6, 0.4])
  })

  it('leaves each side the room its panes need', () => {
    expect(movedDivider(twoPanes(), [], 0, [0.5, 0.5], 400, room, min)).toEqual([0.8, 0.2])
    // p2 split side by side needs 400px.
    const three = splitPane(splitPane(onePane(a), 'p1', 'right', 'p2'), 'p2', 'bottom', 'p3')
    const nested = splitPane(three, 'p3', 'right', 'p4')
    expect(movedDivider(nested, [], 0, [0.5, 0.5], 300, room, min)).toEqual([0.6, 0.4])
  })

  it('keeps a side that is smaller than it may be from shrinking further, not from growing', () => {
    expect(movedDivider(twoPanes(), [], 0, [0.15, 0.85], -50, room, min)).toEqual([0.15, 0.85])
    expect(movedDivider(twoPanes(), [], 0, [0.15, 0.85], 100, room, min)).toEqual([0.25, 0.75])
    expect(movedDivider(twoPanes(), [], 0, [0.85, 0.15], 50, room, min)).toEqual([0.85, 0.15])
  })

  it('stays without room for both sides', () => {
    expect(
      movedDivider(twoPanes(), [], 0, [0.5, 0.5], 50, { width: 300, height: 600 }, min),
    ).toEqual([0.5, 0.5])
    expect(movedDivider(twoPanes(), [0], 0, [0.5, 0.5], 50, room, min)).toBeNull()
  })
})

describe('leastWidth', () => {
  const min = { width: 240, height: 160 }

  it('adds up panes side by side, and takes the widest of those one above the other', () => {
    expect(leastWidth(onePane(a), min)).toBe(240)
    expect(leastWidth(twoPanes(), min)).toBe(480)
    // [p1 | [p2 / p3]]
    const column = placeTab(splitPane(twoPanes(), 'p2', 'bottom', 'p3'), c, 'p3')
    expect(leastWidth(column, min)).toBe(480)
    expect(leastWidth(placeTab(splitPane(column, 'p3', 'right', 'p4'), f, 'p4'), min)).toBe(720)
  })

  it('is that of the zoomed pane, which shows alone', () => {
    expect(leastWidth(toggleZoom(twoPanes()), min)).toBe(240)
  })
})

describe('paneColumns', () => {
  it('counts the panes side by side, where the most are', () => {
    expect(paneColumns(onePane(a))).toBe(1)
    expect(paneColumns(splitPane(onePane(a), 'p1', 'bottom', 'p2'))).toBe(1)
    expect(paneColumns(twoPanes())).toBe(2)
    // [p1 | [p2 / [p3 | p4]]]
    const column = placeTab(splitPane(twoPanes(), 'p2', 'bottom', 'p3'), c, 'p3')
    expect(paneColumns(column)).toBe(2)
    expect(paneColumns(placeTab(splitPane(column, 'p3', 'right', 'p4'), f, 'p4'))).toBe(3)
  })

  it('is one for a zoomed pane, which shows alone', () => {
    expect(paneColumns(toggleZoom(twoPanes()))).toBe(1)
  })
})

describe('equalize', () => {
  it('evens every split, or the one at a path', () => {
    const layout = resizeSplit(
      resizeSplit(splitPane(twoPanes(), 'p2', 'bottom', 'p3'), [], [0.3, 0.7]),
      [1],
      [0.9, 0.1],
    )
    expect(equalize(layout).root).toMatchObject({
      sizes: [0.5, 0.5],
      children: [{}, { sizes: [0.5, 0.5] }],
    })
    expect(equalize(layout, [1]).root).toMatchObject({
      sizes: [0.3, 0.7],
      children: [{}, { sizes: [0.5, 0.5] }],
    })
    const even = equalize(layout)
    expect(equalize(even)).toBe(even)
  })
})

describe('neighborPane', () => {
  // [p1 | [p2 / p3]]
  const layout = splitPane(twoPanes(), 'p2', 'bottom', 'p3')

  it('finds the pane beside an edge', () => {
    expect(neighborPane(layout, 'p2', 'left')).toBe('p1')
    expect(neighborPane(layout, 'p2', 'down')).toBe('p3')
    expect(neighborPane(layout, 'p3', 'up')).toBe('p2')
    expect(neighborPane(layout, 'p1', 'up')).toBeNull()
    expect(neighborPane(layout, 'p3', 'right')).toBeNull()
  })

  it('picks the one sharing most of the edge, then the one focused last', () => {
    expect(neighborPane(layout, 'p1', 'right')).toBe('p3')
    expect(neighborPane(focusPane(layout, 'p2'), 'p1', 'right')).toBe('p2')
    const uneven = resizeSplit(layout, [1], [0.7, 0.3])
    expect(neighborPane(focusPane(uneven, 'p3'), 'p1', 'right')).toBe('p2')
  })
})

describe('dividerToMove', () => {
  it('takes the divider after the pane, or before the last one, in the nearest split that way', () => {
    const layout = splitPane(twoPanes(), 'p2', 'bottom', 'p3')
    expect(dividerToMove(layout, 'p1', 'right')).toEqual({ path: [], index: 0 })
    expect(dividerToMove(layout, 'p3', 'left')).toEqual({ path: [], index: 0 })
    expect(dividerToMove(layout, 'p3', 'up')).toEqual({ path: [1], index: 0 })
    expect(dividerToMove(layout, 'p1', 'up')).toBeNull()
  })
})

describe('focus', () => {
  it('keeps the panes in the order they were focused', () => {
    const layout = focusPane(splitPane(twoPanes(), 'p2', 'right', 'p3'), 'p1')
    expect(layout.recent).toEqual(['p1', 'p3', 'p2'])
    expect(focusPane(layout, 'p1')).toBe(layout)
    expect(focusPane(layout, 'nope')).toBe(layout)
  })

  it('shows a tab and focuses its pane', () => {
    const layout = activateTab(twoPanes(), a)
    expect(focusedPane(layout)).toBe('p1')
    expect(paneOf(layout, b)).toBe('p2')
  })

  it('stops the zoom of another pane', () => {
    expect(focusPane(toggleZoom(twoPanes()), 'p1').zoomed).toBeNull()
    expect(focusPane(toggleZoom(twoPanes()), 'p2').zoomed).toBe('p2')
  })
})

describe('withOpenTabs', () => {
  it('drops tabs that closed and adds the ones missing to the focused pane', () => {
    const layout = withOpenTabs(twoPanes(), [a, f])!
    expect(paneOrder(layout)).toEqual(['p1'])
    expect(layout.panes.p1).toEqual({ tabs: [a, f], active: a })
  })

  it('drops panes without tabs, and gives up once nothing is left', () => {
    const empty = splitPane(onePane(a), 'p1', 'right', 'p2')
    expect(paneOrder(withOpenTabs(empty, [a])!)).toEqual(['p1'])
    expect(withOpenTabs(onePane(a), [])).toBeNull()
  })

  it('adds no tab for a session, which has one only once it was shown', () => {
    expect(withOpenTabs(newLayout('p1'), [b, c])).toBeNull()
    const layout = onePane(a)
    expect(withOpenTabs(layout, [a, b])).toBe(layout)
  })

  it('keeps the tabs of changes and new ones, open there alone', () => {
    const own = [changesTab('/G'), n]
    const layout = onePane(own[0]!, a, own[1]!)
    expect(withOpenTabs(layout, [a])).toBe(layout)
    expect(layoutTabs(withOpenTabs(layout, [f])!)).toEqual([...own, f])
    expect(layoutTabs(withOpenTabs(layout, [])!)).toEqual(own)
    expect(withOpenTabs(removeTab(onePane(n), n), [])).toBeNull()
  })
})

describe('shownTab', () => {
  it('is the tab the focused pane shows', () => {
    expect(shownTab(twoPanes())).toBe(b)
    expect(shownTab(focusPane(twoPanes(), 'p1'))).toBe(a)
    expect(shownTab(activateTab(onePane(a, b, c), c))).toBe(c)
  })

  it('is none while that pane has no tab', () => {
    expect(shownTab(newLayout('p1'))).toBeNull()
    expect(shownTab(splitPane(twoPanes(), 'p2', 'bottom', 'p3'))).toBeNull()
  })
})

describe('treePanes', () => {
  /** A file in `p1` and another in `p2` below it, which is focused. */
  const twoFiles = placeTab(
    splitPane(onePane(f, a), 'p1', 'bottom', 'p2'),
    fileTab('/G', 'src/g.ts'),
    'p2',
  )

  it('are those that show a file, the one focused last first', () => {
    expect([onePane(n), onePane(a), onePane(f)].map(treePanes)).toEqual([[], [], ['p1']])
    expect(treePanes(twoFiles)).toEqual(['p2', 'p1'])
    expect(treePanes(focusPane(twoFiles, 'p1'))).toEqual(['p1', 'p2'])
    expect(treePanes(activateTab(twoFiles, a))).toEqual(['p2'])
  })

  it('start with the one the tree was in', () => {
    const kept = withTreePane(twoFiles)
    expect(treePanes(focusPane(kept, 'p1'))).toEqual(['p2', 'p1'])
    expect(treePanes(removePane(kept, 'p2'))).toEqual(['p1'])
  })

  it('are only those on screen while one is zoomed', () => {
    expect(treePanes(toggleZoom(twoFiles))).toEqual(['p2'])
    expect(treePanes(toggleZoom(activateTab(twoFiles, a)))).toEqual([])
  })
})

describe('withTreePane', () => {
  it('keeps the pane as others show files, and until another one takes the tree', () => {
    const kept = withTreePane(onePane(f, a))
    expect(kept.tree).toBe('p1')
    const split = placeTab(splitPane(kept, 'p1', 'bottom', 'p2'), fileTab('/G', 'src/g.ts'), 'p2')
    expect(withTreePane(split)).toBe(split)
    expect(split.tree).toBe('p1')
    expect(withTreePane(activateTab(split, a)).tree).toBe('p2')
  })

  it('leaves a layout without a file as it is, and one with a zoomed pane', () => {
    const terminals = twoPanes()
    expect(withTreePane(terminals)).toBe(terminals)
    const kept = withTreePane(onePane(f))
    const zoomed = toggleZoom(
      placeTab(splitPane(kept, 'p1', 'bottom', 'p2'), fileTab('/G', 'src/g.ts'), 'p2'),
    )
    expect(withTreePane(zoomed)).toBe(zoomed)
  })
})

describe('hasOpenedTabs', () => {
  it('is false for nothing or a single new tab, and true for anything else', () => {
    expect(hasOpenedTabs(null)).toBe(false)
    expect(hasOpenedTabs(onePane(n))).toBe(false)
    expect(hasOpenedTabs(onePane(n, m))).toBe(true)
    expect(hasOpenedTabs(onePane(f))).toBe(true)
    expect(hasOpenedTabs(onePane(a))).toBe(true)
  })
})

describe('tabShownAfter', () => {
  it("shows what the closed tab's pane shows next", () => {
    const before = activateTab(onePane(a, b, c), b)
    expect(tabShownAfter(before, removeTab(before, b), b)).toBe(c)
  })

  it('shows what the pane focused last shows once the pane has gone', () => {
    const before = placeTab(splitPane(twoPanes(), 'p2', 'bottom', 'p3'), c, 'p3')
    const after = removeTab(before, c)
    expect(paneOrder(after)).toEqual(['p1', 'p2'])
    expect(tabShownAfter(before, after, c)).toBe(b)
  })

  it('shows nothing once no pane is left', () => {
    expect(tabShownAfter(onePane(a), null, a)).toBeNull()
    expect(tabShownAfter(undefined, undefined, a)).toBeNull()
  })
})

describe('dropSide', () => {
  it('splits off the side whose edge is nearest, wherever in the pane', () => {
    expect(dropSide(5, 50, 100, 100)).toBe('left')
    expect(dropSide(45, 50, 100, 100)).toBe('left')
    expect(dropSide(55, 50, 100, 100)).toBe('right')
    expect(dropSide(50, 45, 100, 100)).toBe('top')
    expect(dropSide(50, 55, 100, 100)).toBe('bottom')
    expect(dropSide(20, 5, 100, 100)).toBe('top')
    expect(dropSide(11, 80, 100, 100)).toBe('left')
  })

  it('parts the pane along its diagonals, whatever its shape', () => {
    // Nearer to the top than to the left in pixels, nearer to the left in proportion.
    expect(dropSide(100, 50, 1000, 200)).toBe('left')
    expect(dropSide(300, 50, 1000, 200)).toBe('top')
    expect(dropSide(900, 150, 1000, 200)).toBe('right')
    expect(dropSide(500, 150, 1000, 200)).toBe('bottom')
  })

  it('takes left, right, top and bottom in that order for a point as near to two edges', () => {
    expect(dropSide(50, 50, 100, 100)).toBe('left')
    expect(dropSide(25, 25, 100, 100)).toBe('left')
    expect(dropSide(75, 25, 100, 100)).toBe('right')
    expect(dropSide(25, 75, 100, 100)).toBe('left')
    expect(dropSide(75, 75, 100, 100)).toBe('right')
  })
})
