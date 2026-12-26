import { describe, expect, it } from 'vitest'
import { SessionSizes } from './session-sizes'

describe('the sizes of sessions several windows show', () => {
  it('give a session the size of the one window that shows it', () => {
    const sizes = new SessionSizes()
    expect(sizes.sizeOf('a')).toBeUndefined()
    expect(sizes.want('a', 'window', { cols: 120, rows: 40 })).toEqual({ cols: 120, rows: 40 })
    // The same again changes nothing.
    expect(sizes.want('a', 'window', { cols: 120, rows: 40 })).toBeNull()
    expect(sizes.want('a', 'window', { cols: 100, rows: 40 })).toEqual({ cols: 100, rows: 40 })
    expect(sizes.sizeOf('a')).toEqual({ cols: 100, rows: 40 })
  })

  it('give it the fewest columns and the fewest rows any of them has room for', () => {
    const sizes = new SessionSizes()
    sizes.want('a', 'window', { cols: 120, rows: 40 })
    expect(sizes.want('a', 'macbook:1', { cols: 90, rows: 50 })).toEqual({ cols: 90, rows: 40 })
    // More room in one window does not grow it past the other's.
    expect(sizes.want('a', 'window', { cols: 200, rows: 60 })).toEqual({ cols: 90, rows: 50 })
    expect(sizes.want('a', 'window', { cols: 210, rows: 60 })).toBeNull()
    // Another session is sized apart.
    expect(sizes.want('b', 'macbook:1', { cols: 60, rows: 20 })).toEqual({ cols: 60, rows: 20 })
    expect(sizes.sizeOf('a')).toEqual({ cols: 90, rows: 50 })
  })

  it('give it the room of those left once a window no longer shows it, and keep its size once none does', () => {
    const sizes = new SessionSizes()
    sizes.want('a', 'window', { cols: 120, rows: 40 })
    sizes.want('a', 'macbook:1', { cols: 90, rows: 30 })
    expect(sizes.leave('a', 'macbook:1')).toEqual({ cols: 120, rows: 40 })
    expect(sizes.isShown('a')).toBe(true)
    // Not a viewer of it any more, nor ever.
    expect(sizes.leave('a', 'macbook:1')).toBeNull()
    expect(sizes.leave('a', 'mini:2')).toBeNull()
    expect(sizes.leave('a', 'window')).toBeNull()
    expect(sizes.isShown('a')).toBe(false)
    expect(sizes.sizeOf('a')).toEqual({ cols: 120, rows: 40 })
    // Shown again, as before.
    expect(sizes.want('a', 'macbook:1', { cols: 120, rows: 40 })).toBeNull()
  })

  it('let a computer that went stop holding back every session it showed', () => {
    const sizes = new SessionSizes()
    sizes.want('a', 'window', { cols: 120, rows: 40 })
    sizes.want('b', 'window', { cols: 100, rows: 30 })
    sizes.want('c', 'window', { cols: 80, rows: 24 })
    sizes.want('a', 'macbook:1', { cols: 90, rows: 30 })
    sizes.want('b', 'macbook:1', { cols: 90, rows: 30 })
    sizes.want('c', 'macbook:1', { cols: 100, rows: 40 })
    // Only those it held back change.
    expect(sizes.leaveAll('macbook:1')).toEqual([
      ['a', { cols: 120, rows: 40 }],
      ['b', { cols: 100, rows: 30 }],
    ])
    expect(sizes.leaveAll('macbook:1')).toEqual([])
  })

  it('forget a session that closed', () => {
    const sizes = new SessionSizes()
    sizes.want('a', 'window', { cols: 120, rows: 40 })
    sizes.forget('a')
    expect(sizes.sizeOf('a')).toBeUndefined()
    expect(sizes.leaveAll('window')).toEqual([])
    expect(sizes.want('a', 'window', { cols: 120, rows: 40 })).toEqual({ cols: 120, rows: 40 })
  })
})
