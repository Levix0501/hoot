import { describe, expect, it } from 'vitest'
import { systemMemory } from './system-memory'

describe('systemMemory', () => {
  it('counts what macOS can take back at once as free, as Activity Monitor does, and is in bytes', () => {
    const info = {
      total: 24 * 1_024 ** 2,
      free: 1_024 ** 2,
      fileBacked: 4 * 1_024 ** 2,
      purgeable: 1_024,
    }
    expect(systemMemory(info, 'darwin')).toEqual({
      total: 24 * 1_024 ** 3,
      used: (19 * 1_024 ** 2 - 1_024) * 1_024,
    })
    expect(systemMemory({ total: 16 * 1_024 ** 2, free: 6 * 1_024 ** 2 }, 'win32')).toEqual({
      total: 16 * 1_024 ** 3,
      used: 10 * 1_024 ** 3,
    })
    expect(systemMemory({ ...info, free: 25 * 1_024 ** 2 }, 'darwin').used).toBe(0)
  })
})
