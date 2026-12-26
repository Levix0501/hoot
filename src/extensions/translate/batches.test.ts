import { describe, expect, it } from 'vitest'
import { batches } from './batches'

const texts = (...lengths: number[]) =>
  lengths.map((length, index) => `${index}`.padEnd(length, '.'))

const same = (count: number, length: number) =>
  texts(...Array.from({ length: count }, () => length))

const lengths = (asked: string[][]) => asked.map((batch) => batch.map((text) => text.length))
const sizes = (asked: string[][]) => asked.map((batch) => batch.length)

describe('batches', () => {
  it('spreads the texts over the questions there can be, in order, by how long they are', () => {
    const asked = batches(same(12, 100), 4)
    expect(sizes(asked)).toEqual([3, 3, 3, 3])
    expect(asked.flat()).toEqual(same(12, 100))
    expect(sizes(batches(same(12, 100), 2))).toEqual([6, 6])
    expect(lengths(batches(texts(400, 700, 300, 10, 10, 30, 300, 300, 200), 4))).toEqual([
      [400],
      [700],
      [300, 10, 10, 30, 300],
      [300, 200],
    ])
  })

  it('asks for short ones at once rather than for each alone', () => {
    expect(sizes(batches(same(8, 10), 4))).toEqual([8])
    expect(sizes(batches(same(4, 100), 4))).toEqual([2, 2])
    expect(sizes(batches(same(1, 100), 4))).toEqual([1])
  })

  it('leaves for later what the questions have no room for', () => {
    expect(sizes(batches(same(100, 10), 4))).toEqual([20, 20, 20, 20])
    expect(sizes(batches(same(20, 900), 2))).toEqual([2, 2])
    // One longer than a question can be is one of its own.
    expect(sizes(batches(same(3, 5_000), 2))).toEqual([1, 1])
  })

  it('asks for nothing without texts, or while no question can be asked', () => {
    expect(batches([], 4)).toEqual([])
    expect(batches(same(3, 100), 0)).toEqual([])
  })
})
