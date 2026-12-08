import { describe, expect, it } from 'vitest'
import { formatMemory } from './usage'

const MB = 1_024 ** 2
const GB = 1_024 ** 3

describe('formatMemory', () => {
  it('shows MB below 1000 MB, and GB with a decimal from there', () => {
    expect(formatMemory(0)).toBe('0 MB')
    expect(formatMemory(345.4 * MB)).toBe('345 MB')
    expect(formatMemory(999.4 * MB)).toBe('999 MB')
    // What would round to 1000 MB, and what would take four digits of MB.
    expect(formatMemory(999.6 * MB)).toBe('1.0 GB')
    expect(formatMemory(1_023.4 * MB)).toBe('1.0 GB')
    expect(formatMemory(3.04 * GB)).toBe('3.0 GB')
  })
})
