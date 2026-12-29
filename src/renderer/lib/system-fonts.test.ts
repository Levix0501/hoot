import { describe, expect, it } from 'vitest'
import { extractFontFamilies } from './system-fonts'

describe('extractFontFamilies', () => {
  it('deduplicates, trims, drops internal dot-prefixed names, and sorts case-insensitively', () => {
    expect(
      extractFontFamilies([
        { family: 'Menlo' },
        { family: '  Inter  ' },
        { family: 'Menlo' },
        { family: '.SF NS' },
        { family: '' },
        { family: '   ' },
        { family: 'arial' },
        { family: 'PingFang SC' },
      ]),
    ).toEqual(['arial', 'Inter', 'Menlo', 'PingFang SC'])
  })
})
