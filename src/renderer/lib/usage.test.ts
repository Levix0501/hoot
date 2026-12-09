import { describe, expect, it } from 'vitest'
import { formatGigabytes } from './usage'

const GB = 1_024 ** 3

describe('formatGigabytes', () => {
  it('shows GB with a decimal, as 1024³ bytes', () => {
    expect(formatGigabytes(0)).toBe('0.0GB')
    expect(formatGigabytes(0.36 * GB)).toBe('0.4GB')
    expect(formatGigabytes(20.61 * GB)).toBe('20.6GB')
    expect(formatGigabytes(128 * GB)).toBe('128.0GB')
  })
})
