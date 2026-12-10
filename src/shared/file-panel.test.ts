import { describe, expect, it } from 'vitest'
import { draggedPanelEdge, fileTreeWidthWithin } from './file-panel'

// In a page 1000 pixels wide, the panes keep 360 of them, which leaves the
// tree up to 639 beside its line: more than its widest, 480.

describe('draggedPanelEdge', () => {
  it('follows the pointer within the tree limits', () => {
    expect(draggedPanelEdge(250, 500, 450, 1000)).toBe(300)
    expect(draggedPanelEdge(250, 500, 530, 1000)).toBe(220)
    expect(draggedPanelEdge(250, 500, 0, 4000)).toBe(480)
    expect(draggedPanelEdge(250, 500, 600, 1000)).toBe(200)
  })

  it('leaves the panes their narrowest width', () => {
    // 700 wide: the panes keep 350, the tree gets up to 349.
    expect(draggedPanelEdge(250, 500, 300, 700)).toBe(349)
  })

  it('hides the panel once dragged narrower than half the narrowest tree', () => {
    expect(draggedPanelEdge(250, 500, 650, 1000)).toBe(200)
    expect(draggedPanelEdge(250, 500, 651, 1000)).toBeNull()
    // A tree squeezed below its narrowest width counts from that width.
    expect(draggedPanelEdge(150, 500, 600, 1000)).toBe(200)
    expect(draggedPanelEdge(150, 500, 601, 1000)).toBeNull()
  })
})

describe('fileTreeWidthWithin', () => {
  it('keeps a width within the limits, and gives the default for a non-number', () => {
    expect(fileTreeWidthWithin(320.4)).toBe(320)
    expect(fileTreeWidthWithin(10)).toBe(200)
    expect(fileTreeWidthWithin(9000)).toBe(480)
    expect(fileTreeWidthWithin('wide')).toBe(250)
    expect(fileTreeWidthWithin(Number.NaN)).toBe(250)
  })
})
