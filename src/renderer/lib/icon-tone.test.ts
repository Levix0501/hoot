import { expect, it } from 'vitest'
import { iconTone } from './icon-tone'

type Pixel = readonly [red: number, green: number, blue: number, alpha: number]

const EMPTY: Pixel = [0, 0, 0, 0]
const INK: Pixel = [24, 23, 23, 255]
const PAPER: Pixel = [250, 250, 250, 255]
const BLUE: Pixel = [30, 90, 240, 255]

/** An icon of so many pixels of each kind. */
const icon = (...parts: [Pixel, number][]) =>
  parts.flatMap(([pixel, count]) => Array.from({ length: count }, () => pixel).flat())

it('tells an icon of ink or of white alone, on nothing', () => {
  expect(iconTone(icon([EMPTY, 40], [INK, 60]))).toBe('dark')
  expect(iconTone(icon([EMPTY, 40], [PAPER, 60]))).toBe('light')
  // With edges that are half there.
  expect(iconTone(icon([EMPTY, 30], [[90, 90, 90, 100], 10], [INK, 60]))).toBe('dark')
})

it('leaves one with colors, both shades, or a background of its own', () => {
  expect(iconTone(icon([EMPTY, 40], [INK, 30], [BLUE, 30]))).toBeNull()
  expect(iconTone(icon([EMPTY, 40], [INK, 30], [PAPER, 30]))).toBeNull()
  expect(iconTone(icon([INK, 100]))).toBeNull()
  expect(iconTone(icon([EMPTY, 100]))).toBeNull()
})
