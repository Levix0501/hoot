import { describe, expect, it } from 'vitest'
import { columnWidths, csvOf } from './tables'

describe('a table', () => {
  it('is a CSV file with quotes where a cell needs them', () => {
    expect(
      csvOf([
        ['Name', 'Says'],
        ['a, b', 'He said "no"\nand left'],
      ]),
    ).toBe('\uFEFFName,Says\r\n"a, b","He said ""no""\nand left"\r\n')
  })

  it('has columns as wide as what is in them, up to what is enough to read', () => {
    const [numbers, names, texts] = columnWidths([
      ['数量', 'Name', 'Says'],
      ['2', 'primary', '没有另外写颜色，跟以前一样'],
      ['14'],
    ])
    expect(numbers).toBe(2)
    expect(names).toBeCloseTo(3.85)
    expect(texts).toBe(7)
  })
})
