import { describe, expect, it } from 'vitest'
import { changedPaths, nestedBelow } from './losses'

describe('changedPaths', () => {
  it('reads one path per changed file, leaving out the path a renamed file came from', () => {
    expect(changedPaths('')).toEqual([])
    expect(
      changedPaths(' M a.txt\0?? dir/\0R  new name.txt\0old name.txt\0A  b.txt\0 D c.txt\0'),
    ).toEqual(['a.txt', 'dir/', 'new name.txt', 'b.txt', 'c.txt'])
  })
})

describe('nestedBelow', () => {
  it('gives the inner members inside a member, relative to it', () => {
    const inner = ['inner', 'inner/deep', 'other']
    expect(nestedBelow('', inner)).toEqual(inner)
    expect(nestedBelow('inner', inner)).toEqual(['deep'])
    expect(nestedBelow('inner/deep', inner)).toEqual([])
    expect(nestedBelow('in', inner)).toEqual([])
  })
})
