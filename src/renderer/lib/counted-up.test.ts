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

/** A count that is known by now, with what shows of it over the next tenths of a second. */
function start(count: number) {
  const { result, rerender } = renderHook((known: number) => useCountedUp(known, 500), {
    initialProps: count,
  })
  const over = (tenths: number) =>
    Array.from({ length: tenths }, () => {
      act(() => vi.advanceTimersByTime(100))
      return result.current
    })
  return { result, known: rerender, over }
}

it('goes up to what is known bit by bit, and no further', () => {
  const { result, known, over } = start(0)
  known(100)
  expect(result.current).toBe(0)
  expect(over(7)).toEqual([20, 40, 60, 80, 100, 100, 100])
})

it('goes on from where it is as more is known', () => {
  const { known, over } = start(0)
  known(100)
  expect(over(2)).toEqual([20, 40])
  known(200)
  expect(over(6)).toEqual([72, 104, 136, 168, 200, 200])
})

it('is what is known at first, and what is less, at once', () => {
  const { result, known, over } = start(1_200)
  expect(result.current).toBe(1_200)
  known(0)
  expect(result.current).toBe(0)
  expect(over(2)).toEqual([0, 0])
})
