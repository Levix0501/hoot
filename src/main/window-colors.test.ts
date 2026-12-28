import { describe, expect, it } from 'vitest'
import { windowBackground } from './window-colors'

describe('window colors', () => {
  it('give the window the color of its frame in each appearance', () => {
    expect(windowBackground(false)).toBe('#fafafa')
    expect(windowBackground(true)).toBe('#111111')
  })
})
