import { describe, expect, it } from 'vitest'
import { draggedTreeWidth, fileTreeWidthWithin } from './file-panel'

describe('draggedTreeWidth', () => {
  it('follows the edge within the limits', () => {
    expect(draggedTreeWidth(300, 1000)).toBe(300)
    expect(draggedTreeWidth(300.4, 1000)).toBe(300)
    expect(draggedTreeWidth(900, 1000)).toBe(480)
    expect(draggedTreeWidth(150, 1000)).toBe(200)
  })

  it('leaves what is beside the tree its room, but never goes below 200', () => {
    expect(draggedTreeWidth(450, 349)).toBe(349)
    expect(draggedTreeWidth(450, 120)).toBe(200)
  })

  it('hides the tree once dragged narrower than half its narrowest width', () => {
    expect(draggedTreeWidth(100, 1000)).toBe(200)
    expect(draggedTreeWidth(99, 1000)).toBeNull()
    expect(draggedTreeWidth(-40, 1000)).toBeNull()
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
