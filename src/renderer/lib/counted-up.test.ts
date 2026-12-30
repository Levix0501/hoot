// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useCountedUp } from './counted-up'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** A count that is known by now, with what shows of it every 50 ms of the next `ms` milliseconds. */
function start(count: number) {
  const { result, rerender } = renderHook((known: number) => useCountedUp(known), {
    initialProps: count,
  })
  const over = (ms: number) =>
    Array.from({ length: ms / 50 }, () => {
      act(() => vi.advanceTimersByTime(50))
      return result.current
    })
  return { result, known: rerender, over }
}

const steps = (shown: readonly number[]) => shown.slice(1).map((one, at) => one - shown[at]!)

it('goes up to what is known bit by bit, and rests there', () => {
  const { result, known, over } = start(0)
  known(100)
  expect(result.current).toBe(0)
  const shown = over(6_000)
  expect(Math.max(...steps(shown))).toBeLessThanOrEqual(4)
  expect(shown.at(-1)).toBe(100)
  expect(vi.getTimerCount()).toBe(0)
})

it('goes on without a leap or a stop as more is known', () => {
  const { known, over } = start(0)
  const shown = [100, 200, 300, 400].flatMap((count) => {
    known(count)
    return over(1_300)
  })
  // Once it goes.
  const paces = steps(shown.slice(8))
  expect(Math.min(...paces)).toBeGreaterThanOrEqual(1)
  expect(Math.max(...paces)).toBeLessThanOrEqual(6)
})

it('is what is known at first, and what is less, at once', () => {
  const { result, known, over } = start(1_200)
  expect(result.current).toBe(1_200)
  known(0)
  expect(result.current).toBe(0)
  known(100)
  expect(over(100).at(-1)).toBeLessThan(10)
})
