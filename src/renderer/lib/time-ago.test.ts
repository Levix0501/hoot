import { describe, expect, it } from 'vitest'
import { timeAgo } from './time-ago'

const MINUTE = 60_000

describe('timeAgo', () => {
  it('says now under a minute, then whole minutes, hours and days', () => {
    const now = 100 * 24 * 60 * MINUTE
    expect(timeAgo(now - 59_999, now)).toBe('now')
    expect(timeAgo(now - MINUTE, now)).toBe('1m')
    expect(timeAgo(now - 59 * MINUTE - 59_999, now)).toBe('59m')
    expect(timeAgo(now - 60 * MINUTE, now)).toBe('1h')
    expect(timeAgo(now - 24 * 60 * MINUTE + 1, now)).toBe('23h')
    expect(timeAgo(now - 24 * 60 * MINUTE, now)).toBe('1d')
    expect(timeAgo(now - 45 * 24 * 60 * MINUTE, now)).toBe('45d')
  })

  it('says now of a time to come', () => {
    expect(timeAgo(5 * MINUTE, 0)).toBe('now')
  })
})
