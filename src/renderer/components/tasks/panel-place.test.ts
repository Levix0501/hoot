import { describe, expect, it } from 'vitest'
import { panelPlace, type Box } from './panel-place'

/** A page as wide and high as the Tasks page of a 1360 by 860 window beside the sidebar. */
const page = { width: 1080, height: 860 }
/** Where its top row ends, less the panel's edge. */
const ceiling = 40
/** A row of the work list, on the page's right half. */
const row = (top: number): Box => ({ left: 553, top, width: 515, height: 32 })
/** A panel's contents as high as `height`, at most as high as there is room for. */
const contents = (height: number) => (_width: number, most: number) => Math.min(height, most)
const unmeasured = () => {
  throw new Error('a panel with its agent is as high as the page')
}

describe('panelPlace', () => {
  it('puts a panel with its agent over the row and what lies left of it, down to the bottom', () => {
    expect(panelPlace(row(50), page, ceiling, true, unmeasured)).toEqual({
      left: 8,
      top: 44,
      width: 1066,
      room: 808,
      agentWidth: 539,
    })
  })

  it('moves a panel with its agent up from a row too low for its least height', () => {
    const place = panelPlace(row(500), page, ceiling, true, unmeasured)
    expect(place.top).toBe(852 - 560)
    expect(place.room).toBe(560)
  })

  it('gives a panel with its agent the page from its top row down when the page is low', () => {
    const low = { width: 1080, height: 500 }
    expect(panelPlace(row(400), low, ceiling, true, unmeasured)).toMatchObject({
      top: ceiling,
      room: 492 - ceiling,
    })
  })

  it('spans a page with too little room left of the row, the issue taking at most its share', () => {
    const narrow = { width: 700, height: 860 }
    const listed: Box = { left: 12, top: 50, width: 676, height: 32 }
    expect(panelPlace(listed, narrow, ceiling, true, unmeasured)).toMatchObject({
      left: 8,
      width: 684,
      agentWidth: 342,
    })
    const wide = { width: 1200, height: 860 }
    const half: Box = { left: 300, top: 50, width: 888, height: 32 }
    expect(panelPlace(half, wide, ceiling, true, unmeasured)).toMatchObject({
      width: 1184,
      agentWidth: 784,
    })
  })

  it('puts a panel without its agent over the row, as high as its contents', () => {
    let asked: [number, number] | null = null
    const place = panelPlace(row(200), page, ceiling, false, (width, most) => {
      asked = [width, most]
      return 300
    })
    expect(asked).toEqual([527, 852 - ceiling])
    expect(place).toEqual({ left: 547, top: 194, width: 527, room: 852 - 194, agentWidth: 0 })
  })

  it('moves a panel without its agent up as far as its contents need, no higher than the top row', () => {
    expect(panelPlace(row(700), page, ceiling, false, contents(300)).top).toBe(852 - 300)
    expect(panelPlace(row(700), page, ceiling, false, contents(2000))).toMatchObject({
      top: ceiling,
      room: 852 - ceiling,
    })
  })

  it('keeps below the top row the panel of a row scrolled partly under it', () => {
    expect(panelPlace(row(30), page, ceiling, false, contents(200)).top).toBe(ceiling)
    expect(panelPlace(row(30), page, ceiling, true, unmeasured).top).toBe(ceiling)
  })
})
