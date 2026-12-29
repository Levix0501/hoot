import { describe, expect, it } from 'vitest'
import { isOnScrollbar } from './scrollbars'

/** 200 by 100 with a border of 1px, at (50, 20) in the window, with scrollbars of 10px where it scrolls. */
const scroller = ({ down = false, sideways = false }) => ({
  getBoundingClientRect: () => ({ left: 50, top: 20 }) as DOMRect,
  clientLeft: 1,
  clientTop: 1,
  clientWidth: down ? 188 : 198,
  clientHeight: sideways ? 88 : 98,
  scrollWidth: sideways ? 900 : down ? 188 : 198,
  scrollHeight: down ? 900 : sideways ? 88 : 98,
})

describe('isOnScrollbar', () => {
  it('is at the right of what scrolls up and down', () => {
    expect(isOnScrollbar(scroller({ down: true }), 238, 60)).toBe(false)
    expect(isOnScrollbar(scroller({ down: true }), 239, 60)).toBe(true)
    expect(isOnScrollbar(scroller({ down: true }), 248, 60)).toBe(true)
    expect(isOnScrollbar(scroller({ down: true }), 100, 118)).toBe(false)
  })

  it('is under what scrolls sideways', () => {
    expect(isOnScrollbar(scroller({ sideways: true }), 100, 108)).toBe(false)
    expect(isOnScrollbar(scroller({ sideways: true }), 100, 109)).toBe(true)
    expect(isOnScrollbar(scroller({ sideways: true }), 248, 60)).toBe(false)
  })

  it('is nowhere on what has nothing to scroll', () => {
    expect(isOnScrollbar(scroller({}), 249, 119)).toBe(false)
  })
})
