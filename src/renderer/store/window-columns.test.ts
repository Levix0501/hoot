import { describe, expect, it } from 'vitest'
import { FILE_TREE_WIDTH } from '../../shared/file-panel'
import { SIDEBAR_WIDTH } from '../../shared/sidebar-width'
import { CARD_GAP, FILE_MIN_WIDTH, LEFT_MIN_WIDTH, PANES_MIN_WIDTH } from './row-sides'
import { besideSidebar, sidebarDocks, windowColumns } from './window-columns'

/** The widths at which a window gets a column more, up to the one it opens at. */
const BREAKPOINTS = { two: 768, three: 1024, four: 1280 }

/** The narrowest a pane gets with the file tree next to its file. */
const FILE_WITH_TREE = FILE_MIN_WIDTH + FILE_TREE_WIDTH.min

describe('windowColumns', () => {
  it('has one column in the smallest window, and four in the one that opens', () => {
    expect([480, 767].map(windowColumns)).toEqual([1, 1])
    expect([768, 1023].map(windowColumns)).toEqual([2, 2])
    expect([1024, 1279].map(windowColumns)).toEqual([3, 3])
    expect([1280, 1535].map(windowColumns)).toEqual([4, 4])
  })

  it('goes on in a wide window, which more panes side by side fill', () => {
    expect([1536, 1792, 2560].map(windowColumns)).toEqual([5, 6, 9])
  })
})

describe('besideSidebar', () => {
  it('leaves each column that a window can have beside the sidebar its narrowest width', () => {
    const left = LEFT_MIN_WIDTH + CARD_GAP
    const panes = PANES_MIN_WIDTH + CARD_GAP
    const withTree = FILE_WITH_TREE + CARD_GAP
    expect(besideSidebar(2, true)).toBe(left)
    expect(besideSidebar(3, true)).toBe(left + panes)
    expect(besideSidebar(4, false)).toBe(left + panes)
    expect(besideSidebar(4, true)).toBe(left + withTree)
    expect(besideSidebar(9, true)).toBe(left + withTree)
  })

  it('leaves a strip of the page where the sidebar is over it', () => {
    expect(sidebarDocks(windowColumns(767))).toBe(false)
    expect(besideSidebar(1, false)).toBe(56)
  })

  it('has room for a sidebar in every window that has a column for it', () => {
    for (const width of Object.values(BREAKPOINTS)) {
      const columns = windowColumns(width)
      expect(sidebarDocks(columns)).toBe(true)
      expect(width - besideSidebar(columns, true)).toBeGreaterThanOrEqual(SIDEBAR_WIDTH.min)
    }
  })

  it('has room for the two sides without one', () => {
    const left = LEFT_MIN_WIDTH + CARD_GAP
    expect(BREAKPOINTS.two - 2 * CARD_GAP).toBeGreaterThanOrEqual(left + PANES_MIN_WIDTH)
    expect(BREAKPOINTS.three - 2 * CARD_GAP).toBeGreaterThanOrEqual(left + FILE_WITH_TREE)
  })
})
